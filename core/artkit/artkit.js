/*
 * IGB Art Kit (artkit.html?game=<id>): every picture a game draws with, where each sprite is cut
 * from its sheet, and the game's scene layout, for an artist to change.
 *
 * A game opts in with games/<id>-art.js (see games/grub-o-tron-art.js): DATA (the committed art
 * and layout, JSON), META (what everything is, for people), and helpers to keep the artist's
 * unsaved changes in this browser. Changes here are kept at once and the game, open in another
 * tab, starts again with them. SAVE TO PROJECT writes them into games/<id>-art.js in the
 * igb-proto folder (pick it once), ready to commit; DOWNLOAD hands over the same file.
 */
import { store } from '../studio/store.js';

const params = new URLSearchParams(location.search);
const GAME = params.get('game') || 'grub-o-tron';
const PATH = `games/${GAME}-art.js`;
const $ = (s, el = document) => el.querySelector(s);
const h = (tag, attrs = {}, ...kids) => {
	const e = document.createElement(tag);
	for (const [k, v] of Object.entries(attrs)) {
		if (k === 'class') e.className = v;
		else if (k === 'style') e.style.cssText = v;
		else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
		else if (v !== false && v != null) e.setAttribute(k, v === true ? '' : v);
	}
	for (const k of kids.flat()) if (k != null && k !== false) e.append(k.nodeType ? k : document.createTextNode(k));
	return e;
};
const clone = (o) => JSON.parse(JSON.stringify(o));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

let M;              // the game's art module
let ov = {};        // the artist's changes, laid over M.DATA
let cur;            // M.DATA with them
let skin = localStorage.getItem('artkit-skin') || 'outlined';
let page = location.hash.slice(1) || null;
const channel = new BroadcastChannel('igb-art');

/* ---------- changes ---------- */

const getAt = (o, path) => path.reduce((a, k) => (a == null ? undefined : a[k]), o);
function setAt(o, path, v) {
	let a = o;
	for (let i = 0; i < path.length - 1; i++) a = a[path[i]] = a[path[i]] && typeof a[path[i]] === 'object' && !Array.isArray(a[path[i]]) ? a[path[i]] : {};
	a[path[path.length - 1]] = v;
}
function delAt(o, path) {
	const stack = [o];
	let a = o;
	for (let i = 0; i < path.length - 1; i++) { a = a && a[path[i]]; if (!a) return; stack.push(a); }
	delete a[path[path.length - 1]];
	for (let i = path.length - 2; i >= 0; i--) if (Object.keys(stack[i + 1]).length === 0) delete stack[i][path[i]];
}
const changed = (path) => getAt(ov, path) !== undefined;
let saveTimer = 0;
function set(path, v, quiet) {
	if (same(v, getAt(M.DATA, path))) delAt(ov, path); else setAt(ov, path, clone(v));
	cur = M.merge(M.DATA, ov);
	clearTimeout(saveTimer);
	saveTimer = setTimeout(persist, 350);
	paintStatus();
	if (!quiet) render();
}
async function persist() {
	await M.writeOverrides(Object.keys(ov).length ? ov : null);
	channel.postMessage({ game: GAME });
}
// a picture, a sheet's boxes, a skin's screens, or one layout number: one change each
function countChanges() {
	let n = 0;
	for (const sk of Object.values(ov.images || {})) n += Object.keys(sk).length;
	for (const sh of Object.values(ov.sheets || {})) n += Object.keys(sh).filter((k) => k !== 'screens').length + Object.keys(sh.screens || {}).length;
	n += Object.keys(ov.layout || {}).length;
	return n;
}
function paintStatus() {
	const n = countChanges();
	$('#status').innerHTML = n ? `<b>${n} change${n > 1 ? 's' : ''}</b> not saved into the project · showing in the game on this computer` : 'No changes: this is the game as committed';
	$('#discard').disabled = !n;
	for (const a of document.querySelectorAll('#nav a')) {
		const dot = a.querySelector('.dot');
		const on = a.dataset.paths && a.dataset.paths.split('|').some((p) => changed(p.split('.')));
		if (on && !dot) a.append(h('span', { class: 'dot' }));
		if (!on && dot) dot.remove();
	}
}
function toast(msg, ms = 3500) {
	const t = $('#toast');
	t.innerHTML = msg;
	t.classList.add('on');
	clearTimeout(t.timer);
	t.timer = setTimeout(() => t.classList.remove('on'), ms);
}

/* ---------- pictures ---------- */

const imgCache = new Map();
function loadImg(url) {
	if (!url) return Promise.resolve(null);
	if (!imgCache.has(url)) imgCache.set(url, new Promise((ok) => { const im = new Image(); im.onload = () => ok(im); im.onerror = () => ok(null); im.src = url; }));
	return imgCache.get(url);
}
const kb = (url) => Math.round((url.length - url.indexOf(',') - 1) * 0.75 / 1024);
const fmt = (url) => (url.match(/^data:image\/(\w+)/) || [, '?'])[1].replace('jpeg', 'jpg');
function download(name, blobOrUrl) {
	const a = h('a', { href: typeof blobOrUrl === 'string' ? blobOrUrl : URL.createObjectURL(blobOrUrl), download: name });
	document.body.append(a); a.click(); a.remove();
}
// a dropped or picked file, made into a data URL like the game's own: webp if it has any
// transparency, jpg if not; stretched to fit when asked, never over 2400 px
async function encode(file, fit) {
	const url = await new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(file); });
	const im = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('That file isn\'t a picture this browser can read')); i.src = url; });
	let w = im.naturalWidth, ht = im.naturalHeight;
	if (fit) { w = fit.w; ht = fit.h; }
	const k = Math.min(1, 2400 / Math.max(w, ht));
	w = Math.round(w * k); ht = Math.round(ht * k);
	const c = h('canvas', { width: w, height: ht });
	const x = c.getContext('2d', { willReadFrequently: true });
	x.drawImage(im, 0, 0, w, ht);
	const d = x.getImageData(0, 0, w, ht).data;
	let alpha = false;
	for (let i = 3; i < d.length; i += 4) if (d[i] < 250) { alpha = true; break; }
	return c.toDataURL(alpha ? 'image/webp' : 'image/jpeg', alpha ? 0.9 : 0.88);
}
// replace a picture: checks it keeps the old one's proportions (sheets and rings rely on them)
async function replace(path, file) {
	try {
		const old = await loadImg(getAt(cur, path) || getAt(cur, ['images', 'painted', path[2]]));
		const im = await loadImg(URL.createObjectURL(file));
		let fit = null;
		if (old && im) {
			const a0 = old.naturalWidth / old.naturalHeight, a1 = im.naturalWidth / im.naturalHeight;
			if (Math.abs(a1 / a0 - 1) > 0.015) {
				const yes = confirm(`This picture is ${im.naturalWidth} × ${im.naturalHeight}, a different shape from the one it replaces (${old.naturalWidth} × ${old.naturalHeight}).\n\nOK: stretch it to fit that shape (best for sheets, rings and signs, whose boxes and sizes are worked out from it).\nCancel: keep it as it is.`);
				if (yes) fit = { w: old.naturalWidth, h: old.naturalHeight };
			}
		}
		set(path, await encode(file, fit));
		toast('Replaced. The game picks it up straight away.');
	} catch (e) { toast(e.message); }
}
function pickFile(fn) {
	const i = h('input', { type: 'file', accept: 'image/*' });
	i.onchange = () => i.files[0] && fn(i.files[0]);
	i.click();
}
function dropTarget(el, fn) {
	el.addEventListener('dragover', (e) => { e.preventDefault(); el.classList.add('drop'); });
	el.addEventListener('dragleave', () => el.classList.remove('drop'));
	el.addEventListener('drop', (e) => { e.preventDefault(); el.classList.remove('drop'); const f = e.dataTransfer.files[0]; if (f) fn(f); });
}

/* ---------- the navigation ---------- */

function itemId(it) { return it.sheet ? 'sheet-' + it.sheet : 'image-' + it.image; }
function itemPaths(it) {
	const k = it.sheet || it.image;
	return [`images.painted.${k}`, `images.outlined.${k}`].concat(it.sheet ? [`sheets.${k}`] : []).concat(it.tile ? [`layout.${it.tile}`] : []).join('|');
}
function buildNav() {
	const nav = $('#nav');
	nav.innerHTML = '';
	for (const g of M.META.groups) {
		nav.append(h('h4', {}, g.title));
		for (const it of g.items) {
			const id = itemId(it);
			const thumb = h('img', { alt: '' });
			loadImg(cur.images[skin][it.sheet || it.image] || cur.images.painted[it.sheet || it.image]).then((im) => { if (im) thumb.src = im.src; });
			nav.append(h('a', { 'data-id': id, 'data-paths': itemPaths(it), class: page === id ? 'on' : '', onclick: () => go(id) }, thumb, it.title));
		}
	}
	nav.append(h('h4', {}, 'Scene'));
	nav.append(h('a', { 'data-id': 'layout', 'data-paths': 'layout', class: page === 'layout' ? 'on' : '', onclick: () => go('layout') }, h('span', { class: 'ico' }, '⌗'), 'Scene layout'));
	paintStatus();
}
function go(id) {
	page = id;
	history.replaceState(null, '', '#' + id);
	for (const a of document.querySelectorAll('#nav a')) a.classList.toggle('on', a.dataset.id === id);
	$('#view').scrollTop = 0;
	render();
}
function findItem(id) {
	for (const g of M.META.groups) for (const it of g.items) if (itemId(it) === id) return it;
	return null;
}

/* ---------- a picture: both skins side by side ---------- */

let tiled = false;
function renderImage(it) {
	const v = $('#view');
	v.innerHTML = '';
	v.append(h('h2', {}, it.title), h('p', { class: 'note' }, it.note || ''));
	if (it.tile) {
		v.append(h('div', { class: 'row', style: 'margin:-6px 0 14px' },
			h('label', { class: 'row' }, h('input', { type: 'checkbox', checked: tiled, onchange: (e) => { tiled = e.target.checked; render(); } }), ' See it tiled (3 × 3), to check the joins'),
			h('span', { style: 'width:18px' }),
			numField(['layout', it.tile], findLayoutField(it.tile))));
	}
	const cards = h('div', { class: 'cards' });
	for (const sk of ['painted', 'outlined']) cards.append(imageCard(it, sk));
	v.append(cards);
}
function imageCard(it, sk) {
	const key = it.sheet || it.image, path = ['images', sk, key];
	const url = getAt(cur, path);
	const pic = h('div', { class: 'pic' + (tiled ? ' tiled' : '') });
	if (url && tiled && it.tile) { pic.style.backgroundImage = `url(${url})`; pic.style.backgroundSize = '33.34% auto'; pic.style.backgroundPosition = '0 0'; }
	else if (url) pic.append(h('img', { src: url, alt: '' }));
	else pic.append(h('div', { class: 'none' }, sk === 'outlined' ? 'No outlined drawing of its own: in the outlined skin the game ' + (['glass', 'neonFission', 'neonOpen'].includes(key) ? 'uses the painted one as it is.' : 'inks and flattens the painted one itself.') : 'None'));
	const info = h('div', { class: 'info' }, url ? `${fmt(url)} · ${kb(url)} KB` : '');
	if (url) loadImg(url).then((im) => { if (im) info.textContent = `${im.naturalWidth} × ${im.naturalHeight} · ${fmt(url)} · ${kb(url)} KB`; });
	const card = h('div', { class: 'card' },
		h('h3', {}, sk === 'painted' ? 'Painted skin' : 'Outlined skin', changed(path) ? h('span', { class: 'changed' }, '● changed') : null),
		pic, info,
		h('div', { class: 'row' },
			h('button', { onclick: () => pickFile((f) => replace(path, f)) }, url ? 'Replace…' : 'Add…'),
			url ? h('button', { onclick: () => download(`${GAME}-${key}-${sk}.${fmt(url)}`, url) }, 'Download') : null,
			changed(path) ? h('button', { onclick: () => set(path, getAt(M.DATA, path)) }, 'Undo change') : null,
			sk === 'outlined' && url && !getAt(M.DATA, path) ? null : null),
		h('div', { class: 'hint', style: 'margin-top:8px' }, 'Or drop a picture on this card.'));
	dropTarget(card, (f) => replace(path, f));
	return card;
}

/* ---------- a sheet: its sprites' boxes and TV screens, dragged about ---------- */

const sheetUi = { zoom: 0, sel: null };   // sel: { box: i }, { box: i, screen: j } or { box: i, cut: true }
function renderSheet(it) {
	const name = it.sheet, sh = cur.sheets[name], hasScreens = !!sh.screens, hasCuts = !!sh.cuts;
	const imgPath = ['images', skin, name];
	const url = getAt(cur, imgPath) || cur.images.painted[name];
	const v = $('#view');
	v.innerHTML = '';
	v.append(h('h2', {}, it.title), h('p', { class: 'note' }, it.note + ' The boxes are shared by both skins' + (hasScreens ? '; the screens are each skin\'s own, as drawn.' : '.') + (hasCuts ? ' Every head is drawn clear of its body: the yellow line is where the game splits head from body, so it must run through the empty gap between them (nothing of the figure crossing it). Lift is how far (in sheet px) the game brings the head down to sit it on its shoulders: this skin\'s own, as the two drawings leave different gaps.' : '') + ' Drag a box, a corner or a cut line to change it (arrow keys nudge the selected one, Shift for 10 px).'));
	const main = h('div', { class: 'sheetMain' });
	const side = h('div', { class: 'side' });
	v.append(h('div', { class: 'sheet' }, main, side));

	// tools
	const sheetChanged = changed(imgPath) || changed(['sheets', name]);
	main.append(h('div', { class: 'row', style: 'margin-bottom:8px' },
		h('b', {}, (skin === 'painted' ? 'Painted' : 'Outlined') + ' sheet'), changed(imgPath) ? h('span', { style: 'color:var(--yellow)' }, '● picture changed') : null,
		h('button', { class: 'small', onclick: () => pickFile((f) => replace(imgPath, f)) }, 'Replace picture…'),
		h('button', { class: 'small', onclick: () => download(`${GAME}-${name}-${skin}.${fmt(url)}`, url) }, 'Download'),
		h('button', { class: 'small', onclick: () => guides(it, url), title: 'The sheet with every box and screen drawn on it, to paint over' }, 'Download with guides'),
		changed(imgPath) ? h('button', { class: 'small', onclick: () => set(imgPath, getAt(M.DATA, imgPath)) }, 'Undo picture') : null,
		changed(['sheets', name]) ? h('button', { class: 'small', onclick: () => set(['sheets', name], getAt(M.DATA, ['sheets', name])) }, 'Undo boxes') : null,
		h('span', { class: 'grow' }),
		h('span', { class: 'hint' }, 'Zoom'),
		...[['Fit', 0], ['50%', 0.5], ['100%', 1], ['200%', 2]].map(([t, z]) => h('button', { class: 'small' + (sheetUi.zoom === z ? ' primary' : ''), onclick: () => { sheetUi.zoom = z; render(); } }, t))));
	main.append(h('div', { class: 'legend' }, h('span', {}, h('i', { style: 'border-color:#fc1992' }), 'sprite box (stands on its bottom edge)'), hasScreens ? h('span', {}, h('i', { style: 'border-color:#2ae8ff' }), 'TV screen (gets a face)') : null, hasCuts ? h('span', {}, h('i', { style: 'border-color:#ffd23a' }), 'head / body cut') : null));
	const stage = h('div', { class: 'stage' });
	main.append(stage);
	dropTarget(stage, (f) => replace(imgPath, f));
	void sheetChanged;

	const cv = h('canvas');
	stage.append(cv);
	const ctx = cv.getContext('2d');
	let im = null, Z = 1;
	const boxes = clone(sh.boxes);
	const screens = hasScreens ? clone(sh.screens[skin]) : null;
	const perSkinLift = hasCuts && sh.lifts && !Array.isArray(sh.lifts);   // (lifts: one list, or each skin's own)
	const cuts = hasCuts ? clone(sh.cuts) : null, lifts = hasCuts ? clone((perSkinLift ? sh.lifts[skin] : sh.lifts) || sh.cuts.map(() => 0)) : null;
	const fitZoom = () => (sheetUi.zoom || Math.min(1.5, (stage.clientWidth - 4) / sh.w));
	function draw() {
		Z = fitZoom();
		cv.width = Math.round(sh.w * Z); cv.height = Math.round(sh.h * Z);
		ctx.clearRect(0, 0, cv.width, cv.height);
		if (im) ctx.drawImage(im, 0, 0, cv.width, cv.height);
		const rect = (r, col, on, label) => {
			const [x0, y0, x1, y1] = r.map((n) => n * Z);
			ctx.lineWidth = on ? 3 : 1.5;
			ctx.strokeStyle = col;
			ctx.setLineDash(on ? [] : [6, 4]);
			ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
			ctx.setLineDash([]);
			if (on) { ctx.fillStyle = col; for (const [hx, hy] of [[x0, y0], [x1, y0], [x0, y1], [x1, y1]]) ctx.fillRect(hx - 5, hy - 5, 10, 10); }
			if (label) {
				ctx.font = '600 12px system-ui'; const w = ctx.measureText(label).width + 8;
				ctx.fillStyle = col; ctx.fillRect(x0, y1, w, 17); ctx.fillStyle = '#fff'; ctx.fillText(label, x0 + 4, y1 + 13);
			}
		};
		boxes.forEach((b, i) => rect(b, '#fc1992', sheetUi.sel && sheetUi.sel.box === i && sheetUi.sel.screen == null, (i + 1) + ' ' + (it.names[i] || '')));
		if (screens) screens.forEach((list, i) => list.forEach((r, j) => rect(r, '#2ae8ff', sheetUi.sel && sheetUi.sel.box === i && sheetUi.sel.screen === j)));
		if (cuts) cuts.forEach((y, i) => {
			const b = boxes[i], on = sheetUi.sel && sheetUi.sel.box === i && sheetUi.sel.cut;
			ctx.strokeStyle = '#ffd23a'; ctx.lineWidth = on ? 3 : 1.5; ctx.setLineDash(on ? [] : [8, 4]);
			ctx.beginPath(); ctx.moveTo(b[0] * Z, y * Z); ctx.lineTo(b[2] * Z, y * Z); ctx.stroke(); ctx.setLineDash([]);
			if (on) { ctx.fillStyle = '#ffd23a'; ctx.fillRect((b[0] + b[2]) / 2 * Z - 6, y * Z - 6, 12, 12); }
		});
	}
	loadImg(url).then((i) => { im = i; draw(); drawThumbs(); });
	requestAnimationFrame(draw);

	// dragging
	const at = (e) => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) / Z, (e.clientY - r.top) / Z]; };
	const selRect = () => (sheetUi.sel && !sheetUi.sel.cut ? (sheetUi.sel.screen != null ? screens[sheetUi.sel.box][sheetUi.sel.screen] : boxes[sheetUi.sel.box]) : null);
	function hit(x, y) {
		const tol = 7 / Z, r0 = selRect();
		if (r0) {
			const cs = [[0, 1], [2, 1], [0, 3], [2, 3]];
			for (const [cx, cy] of cs) if (Math.abs(x - r0[cx]) < tol && Math.abs(y - r0[cy]) < tol) return { sel: sheetUi.sel, corner: [cx, cy] };
		}
		const inside = (r) => x >= r[0] && x <= r[2] && y >= r[1] && y <= r[3];
		if (cuts) for (let i = 0; i < cuts.length; i++) if (Math.abs(y - cuts[i]) < tol && x >= boxes[i][0] && x <= boxes[i][2]) return { sel: { box: i, cut: true } };
		if (screens) for (let i = 0; i < screens.length; i++) for (let j = 0; j < screens[i].length; j++) if (inside(screens[i][j])) return { sel: { box: i, screen: j } };
		for (let i = boxes.length - 1; i >= 0; i--) if (inside(boxes[i])) return { sel: { box: i } };
		return null;
	}
	let drag = null;
	cv.addEventListener('pointerdown', (e) => {
		const [x, y] = at(e), k = hit(x, y);
		if (!k) { sheetUi.sel = null; draw(); paintSide(); return; }
		sheetUi.sel = k.sel;
		drag = { x, y, corner: k.corner, start: k.sel.cut ? cuts[k.sel.box] : clone(selRect()) };
		cv.setPointerCapture(e.pointerId);
		draw(); paintSide();
	});
	cv.addEventListener('pointermove', (e) => {
		const [x, y] = at(e);
		if (!drag) { const k = hit(x, y); cv.style.cursor = k ? (k.corner ? 'nwse-resize' : k.sel.cut ? 'ns-resize' : 'move') : 'default'; return; }
		if (sheetUi.sel.cut) { cuts[sheetUi.sel.box] = drag.start + Math.round(y - drag.y); draw(); paintNums(); return; }
		const r = selRect(), s0 = drag.start, dx = Math.round(x - drag.x), dy = Math.round(y - drag.y);
		if (drag.corner) { r[drag.corner[0]] = s0[drag.corner[0]] + dx; r[drag.corner[1]] = s0[drag.corner[1]] + dy; }
		else { r[0] = s0[0] + dx; r[2] = s0[2] + dx; r[1] = s0[1] + dy; r[3] = s0[3] + dy; }
		draw(); paintNums();
	});
	cv.addEventListener('pointerup', () => { if (drag) { drag = null; commit(); } });
	function commit() {
		for (const r of boxes.concat(screens ? screens.flat() : [])) { if (r[0] > r[2]) [r[0], r[2]] = [r[2], r[0]]; if (r[1] > r[3]) [r[1], r[3]] = [r[3], r[1]]; }
		set(['sheets', name, 'boxes'], boxes, true);
		if (screens) set(['sheets', name, 'screens', skin], screens, true);
		if (cuts) { set(['sheets', name, 'cuts'], cuts, true); set(perSkinLift ? ['sheets', name, 'lifts', skin] : ['sheets', name, 'lifts'], lifts, true); }
		draw(); drawThumbs(); paintSide(true);
	}
	keyHandler = (e) => {
		if (sheetUi.sel && sheetUi.sel.cut && e.target.tagName !== 'INPUT') {
			const n = e.shiftKey ? 10 : 1, d = { ArrowUp: -n, ArrowDown: n }[e.key];
			if (d) { e.preventDefault(); cuts[sheetUi.sel.box] += d; commit(); }
			return;
		}
		const r = selRect();
		if (!r || e.target.tagName === 'INPUT') return;
		const n = e.shiftKey ? 10 : 1, d = { ArrowLeft: [-n, 0], ArrowRight: [n, 0], ArrowUp: [0, -n], ArrowDown: [0, n] }[e.key];
		if (d) { e.preventDefault(); r[0] += d[0]; r[2] += d[0]; r[1] += d[1]; r[3] += d[1]; commit(); }
		if ((e.key === 'Delete' || e.key === 'Backspace') && sheetUi.sel.screen != null && screens[sheetUi.sel.box].length > 1) { screens[sheetUi.sel.box].splice(sheetUi.sel.screen, 1); sheetUi.sel = { box: sheetUi.sel.box }; commit(); }
	};

	// the sprites, listed
	const thumbs = [], numsEls = [], cutEls = [];
	function drawThumbs() {
		boxes.forEach((b, i) => {
			const c = thumbs[i]; if (!c || !im) return;
			const x = c.getContext('2d'), kx = im.naturalWidth / sh.w, ky = im.naturalHeight / sh.h;
			const bw = b[2] - b[0], bh = b[3] - b[1], k = Math.min(c.width / bw, c.height / bh);
			x.clearRect(0, 0, c.width, c.height);
			x.drawImage(im, b[0] * kx, b[1] * ky, bw * kx, bh * ky, (c.width - bw * k) / 2, c.height - bh * k, bw * k, bh * k);
		});
	}
	function numRow(r, onCommit) {
		const ins = ['x0', 'y0', 'x1', 'y1'].map((lab, q) => h('input', { type: 'number', value: r[q], onchange: (e) => { r[q] = Math.round(+e.target.value || 0); onCommit(); } }));
		numsEls.push([r, ins]);
		return h('div', { class: 'nums' }, ...['x0', 'y0', 'x1', 'y1'].map((l) => h('label', {}, l)), ...ins);
	}
	function paintNums() {
		for (const [r, ins] of numsEls) ins.forEach((inp, q) => { if (document.activeElement !== inp) inp.value = r[q]; });
		for (const [arr, i, inp] of cutEls) if (document.activeElement !== inp) inp.value = arr[i];
	}
	function paintSide(keepScroll) {
		const top = side.scrollTop;
		side.innerHTML = '';
		thumbs.length = 0; numsEls.length = 0; cutEls.length = 0;
		boxes.forEach((b, i) => {
			const c = h('canvas', { width: 128, height: 128 });
			thumbs[i] = c;
			const on = sheetUi.sel && sheetUi.sel.box === i;
			const body = h('div', { style: 'flex:1;min-width:0' }, h('b', {}, `${i + 1}. ${it.names[i] || ''}`), numRow(b, commit));
			if (cuts) {   // (where the head comes off, and how far it was raised on the sheet)
				const num = (arr, lab) => { const inp = h('input', { type: 'number', value: arr[i], onchange: (e) => { arr[i] = Math.round(+e.target.value || 0); commit(); } }); cutEls.push([arr, i, inp]); return [h('label', {}, lab), inp]; };
				body.append(h('div', { class: 'nums', style: 'grid-template-columns:auto 1fr auto 1fr;align-items:center;margin-top:4px' }, ...num(cuts, 'head cut y'), ...num(lifts, 'lift')));
			}
			if (screens) {
				screens[i].forEach((r, j) => body.append(h('div', { class: 'scr' }, h('div', { class: 'hint' }, `screen ${screens[i].length > 1 ? j + 1 : ''} (${skin})`,
					screens[i].length > 1 ? h('button', { class: 'small', style: 'margin-left:6px;padding:0 6px', onclick: (e) => { e.stopPropagation(); screens[i].splice(j, 1); sheetUi.sel = { box: i }; commit(); } }, '×') : null), numRow(r, commit))));
				body.append(h('button', { class: 'small', style: 'margin-top:5px', onclick: (e) => { e.stopPropagation(); const w = (b[2] - b[0]) * 0.3; const cx = (b[0] + b[2]) / 2; screens[i].push([Math.round(cx - w / 2), b[1] + 20, Math.round(cx + w / 2), Math.round(b[1] + 20 + w * 0.75)]); sheetUi.sel = { box: i, screen: screens[i].length - 1 }; commit(); } }, '+ screen'));
			}
			side.append(h('div', { class: 'sprite' + (on ? ' on' : ''), onclick: () => { sheetUi.sel = { box: i }; draw(); paintSide(true); } }, c, body));
		});
		drawThumbs();
		if (keepScroll) side.scrollTop = top;
	}
	paintSide();
	resizeHandler = draw;
}
// the sheet with its guides drawn on, for an artist to paint over
async function guides(it, url) {
	const sh = cur.sheets[it.sheet], im = await loadImg(url);
	const c = h('canvas', { width: im.naturalWidth, height: im.naturalHeight }), x = c.getContext('2d');
	const k = im.naturalWidth / sh.w;
	x.drawImage(im, 0, 0);
	x.lineWidth = Math.max(2, 3 * k);
	x.font = `600 ${Math.round(22 * k)}px system-ui`;
	sh.boxes.forEach((b, i) => { x.strokeStyle = x.fillStyle = '#fc1992'; x.strokeRect(b[0] * k, b[1] * k, (b[2] - b[0]) * k, (b[3] - b[1]) * k); x.fillText(`${i + 1} ${it.names[i] || ''}`, b[0] * k + 4, b[3] * k - 6); });
	if (sh.screens) for (const list of sh.screens[skin]) for (const r of list) { x.strokeStyle = '#2ae8ff'; x.strokeRect(r[0] * k, r[1] * k, (r[2] - r[0]) * k, (r[3] - r[1]) * k); }
	if (sh.cuts) sh.cuts.forEach((y, i) => { const b = sh.boxes[i]; x.strokeStyle = '#ffd23a'; x.beginPath(); x.moveTo(b[0] * k, y * k); x.lineTo(b[2] * k, y * k); x.stroke(); });
	c.toBlob((b) => download(`${GAME}-${it.sheet}-${skin}-guides.png`, b));
}

/* ---------- the scene layout ---------- */

function findLayoutField(key) {
	for (const [, list] of M.META.layout) for (const f of list) if (f[0] === key) return f;
	return [key, key, 0, 10, 0.01];
}
function numField(path, f) {
	const [key, label, lo, hi, step, note] = f;
	const val = getAt(cur, path);
	const lab = h('label', { class: changed(path) ? 'changed' : '', title: changed(path) ? `Committed: ${getAt(M.DATA, path)}` : '' }, label);
	const num = h('input', { type: 'number', min: lo, max: hi, step, value: val });
	const rng = h('input', { type: 'range', min: lo, max: hi, step, value: val });
	const put = (v, final) => { v = +v; if (!isFinite(v)) return; num.value = v; rng.value = v; set(path, v, !final); lab.className = changed(path) ? 'changed' : ''; if (!final) drawPlans && drawPlans(); };
	num.onchange = () => put(num.value, true);
	rng.oninput = () => put(rng.value, false);
	rng.onchange = () => put(rng.value, true);
	void key;
	return h('div', { class: 'field', style: 'min-width:260px' }, lab, num, rng, note ? h('small', {}, note) : null);
}
let drawPlans = null;
function renderLayout() {
	const v = $('#view');
	v.innerHTML = '';
	v.append(h('h2', {}, 'Scene layout'), h('p', { class: 'note' }, 'The kitchen from above and from the side, in metres, drawn from the numbers on the right. Drag a machine or a food hatch to another slot on the side counters (they swap), or drag the lift pad. Changes show in the game straight away.'));
	const plan = h('canvas', { height: 620 }), elev = h('canvas', { height: 360 });
	const fields = h('div', { class: 'fields' });
	v.append(h('div', { class: 'layout' }, h('div', { class: 'plans' }, h('div', { class: 'hint' }, 'FROM ABOVE: the front window at the top'), plan, h('div', { class: 'hint' }, 'FROM THE SIDE: sizes against the counter (the customer stands behind the front counter)'), elev), fields));
	for (const [title, list] of M.META.layout) {
		fields.append(h('h4', {}, title));
		for (const f of list) fields.append(numField(['layout', f[0]], f));
	}
	fields.append(h('h4', {}, 'Counter stretches (0–1 along each wall)'));
	['Left wall (back → front)', 'Front wall (left → right)', 'Right wall (front → back)'].forEach((t, w) => {
		const r = h('div', { class: 'field' }, h('label', { class: changed(['layout', 'active']) ? 'changed' : '' }, t));
		const a = cur.layout.active[w];
		const pair = h('div', { class: 'row' }, ...[0, 1].map((q) => h('input', { type: 'number', min: 0, max: 1, step: 0.005, value: a[q], style: 'width:62px', onchange: (e) => { const act = clone(cur.layout.active); act[w][q] = Math.max(0, Math.min(1, +e.target.value)); set(['layout', 'active'], act); } })));
		r.append(pair);
		fields.append(r);
	});
	changed(['layout']) && fields.append(h('button', { style: 'margin-top:12px', onclick: () => set(['layout'], getAt(M.DATA, ['layout'])) }, 'Undo every layout change'));

	const sprites = {};
	Promise.all(['dev', 'robots', 'customers'].map((n) => loadImg(cur.images[skin][n] || cur.images.painted[n]).then((im) => { sprites[n] = im; }))).then(() => drawPlans());

	// the game's own geometry (as in the game: wallPoint, slotAlong)
	const wallPoint = (w, along, d) => (w === 0 ? { x: -d, z: (0.5 - along) * 2 * d } : w === 1 ? { x: (along - 0.5) * 2 * d, z: -d } : { x: d, z: (along - 0.5) * 2 * d });
	const slotAlong = (L, w, k) => L.active[w][0] + (k + 0.5) * (L.active[w][1] - L.active[w][0]) / 4;
	let view = null, dragging = null;
	function planXf(L) {
		const W = plan.clientWidth, H = plan.height;
		plan.width = W;
		const x0 = -L.back - 0.6, x1 = L.back + 0.6, z0 = Math.min(L.landingZ1, L.liftZ - L.liftR) - 0.6, z1 = L.back + 0.6;
		const k = Math.min(W / (x1 - x0), H / (z1 - z0));
		const ox = (W - (x1 - x0) * k) / 2 - x0 * k, oz = (H - (z1 - z0) * k) / 2 - z0 * k;
		return { k, P: (x, z) => [ox + x * k, oz + z * k], inv: (px, py) => ({ x: (px - ox) / k, z: (py - oz) / k }) };
	}
	drawPlans = function () {
		const L = cur.layout, x = plan.getContext('2d');
		const V = (view = planXf(L)), P = V.P, k = V.k;
		x.clearRect(0, 0, plan.width, plan.height);
		const poly = (pts, fill, stroke, lw = 1) => { x.beginPath(); pts.forEach((p, i) => (i ? x.lineTo : x.moveTo).call(x, ...P(p.x, p.z))); x.closePath(); if (fill) { x.fillStyle = fill; x.fill(); } if (stroke) { x.strokeStyle = stroke; x.lineWidth = lw; x.stroke(); } };
		const text = (t, p, col = '#9a8fb0', size = 11, align = 'center') => { x.fillStyle = col; x.font = `600 ${size}px system-ui`; x.textAlign = align; x.fillText(t, ...P(p.x, p.z)); };
		// the landing and lift, out front
		poly([{ x: -L.landingHW, z: -L.frontBack }, { x: L.landingHW, z: -L.frontBack }, { x: L.landingHW, z: L.landingZ1 }, { x: -L.landingHW, z: L.landingZ1 }], '#1c1830', '#3a3050');
		text('LANDING', { x: -L.landingHW + 0.15, z: L.landingZ1 + 0.4 }, '#6a5f80', 11, 'left');
		x.beginPath(); x.arc(...P(L.liftX, L.liftZ), L.liftR * k, 0, Math.PI * 2); x.fillStyle = '#2a1f45'; x.fill(); x.strokeStyle = '#ffe12a'; x.lineWidth = 2; x.stroke();
		text('LIFT', { x: L.liftX, z: L.liftZ + 0.08 }, '#ffe12a');
		// the floor and walls
		poly([{ x: -L.back, z: -L.frontBack }, { x: L.back, z: -L.frontBack }, { x: L.back, z: L.back }, { x: -L.back, z: L.back }], '#16121f', '#6a5f80', 2);
		x.setLineDash([8, 6]); poly([{ x: -L.back, z: -L.frontBack }, { x: L.back, z: -L.frontBack }], null, '#2ae8ff', 3); x.setLineDash([]);
		text('FRONT WINDOW', { x: 0, z: -L.frontBack - 0.15 }, '#2ae8ff');
		text(`megastructure ${L.dinerZ} m behind ↓`, { x: 0, z: L.back + 0.4 }, '#6a5f80');
		// where the players stand
		x.setLineDash([3, 5]); poly([{ x: -L.avMax, z: -L.avMax }, { x: L.avMax, z: -L.avMax }, { x: L.avMax, z: L.avMax }, { x: -L.avMax, z: L.avMax }], null, '#4a3d66'); x.setLineDash([]);
		text('PLAYERS', { x: 0, z: 0 }, '#4a3d66', 13);
		// the counters
		for (let w = 0; w < 3; w++) {
			const [a0, a1] = L.active[w], d0 = L.counterOut, d1 = L.counterOut + L.counterDeep;
			poly([wallPoint(w, a0, d0), wallPoint(w, a1, d0), wallPoint(w, a1, d1), wallPoint(w, a0, d1)], '#3a3446', '#000', 2);
		}
		// the customers' windows, behind the front counter
		const A1 = L.active[1];
		for (let q = 0; q < M.META.windows; q++) {
			const p = wallPoint(1, A1[0] + (A1[1] - A1[0]) * (q + 0.5) / M.META.windows, L.queueD);
			x.beginPath(); x.arc(...P(p.x, p.z), 0.28 * k, 0, Math.PI * 2); x.fillStyle = '#5a2a4a'; x.fill();
			text('CUSTOMER', { x: p.x, z: p.z - 0.36 }, '#ff7aa8', 10);
		}
		// the machines and hatches in their slots
		for (let w of [0, 2]) for (let s = 0; s < 4; s++) { const p = wallPoint(w, slotAlong(L, w, s), L.counterOut + L.devOut); x.beginPath(); x.arc(...P(p.x, p.z), 3, 0, Math.PI * 2); x.fillStyle = '#4a3d66'; x.fill(); }
		for (const [id, [wall, slot]] of Object.entries(L.slots)) {
			const [label, col, sheet, idx] = M.META.slots[id];
			const p = dragging && dragging.id === id ? dragging.at : wallPoint(wall, slotAlong(L, wall, slot), L.counterOut + L.devOut);
			const [px, py] = P(p.x, p.z), r = 0.36 * k;
			x.beginPath(); x.arc(px, py, r, 0, Math.PI * 2); x.fillStyle = '#0d0a14'; x.fill(); x.strokeStyle = col; x.lineWidth = 3; x.stroke();
			const im = sprites[sheet], sh = cur.sheets[sheet], b = sh && sh.boxes[idx];
			if (im && b) {
				const kx = im.naturalWidth / sh.w, ky = im.naturalHeight / sh.h, bw = b[2] - b[0], bh = b[3] - b[1], kk = (r * 1.5) / Math.max(bw, bh);
				x.drawImage(im, b[0] * kx, b[1] * ky, bw * kx, bh * ky, px - bw * kk / 2, py - bh * kk / 2, bw * kk, bh * kk);
			}
			x.fillStyle = col; x.font = '700 11px system-ui'; x.textAlign = 'center'; x.fillText(label, px, py + r + 13);
		}
		drawElev();
	};
	function drawElev() {
		const L = cur.layout, x = elev.getContext('2d');
		const W = (elev.width = elev.clientWidth), H = elev.height;
		const span = 6.4, top = Math.max(L.roomH, L.custTop) + 0.3, k = Math.min(W / span, (H - 24) / top), ox = 20, oy = H - 14;
		const P = (m, y) => [ox + m * k, oy - y * k];
		x.clearRect(0, 0, W, H);
		const band = (y0, y1, fill) => { x.fillStyle = fill; x.fillRect(ox, oy - y1 * k, span * k, (y1 - y0) * k); };
		const line = (y, col, label, dash) => { x.setLineDash(dash || []); x.strokeStyle = col; x.lineWidth = 1.5; x.beginPath(); x.moveTo(...P(0, y)); x.lineTo(...P(span, y)); x.stroke(); x.setLineDash([]); x.fillStyle = col; x.font = '600 11px system-ui'; x.textAlign = 'right'; x.fillText(`${label} ${y.toFixed(2)} m`, ...P(span - 0.05, y + 0.05)); };
		band(0, L.roomH, '#16121f');
		band(L.glassY0, L.glassY1, '#14263a');
		x.fillStyle = '#4a7aa0'; x.font = '600 11px system-ui'; x.textAlign = 'left'; x.fillText('GLASS', ...P(0.1, L.glassY1 - 0.15));
		line(L.roomH, '#6a5f80', 'ceiling');
		line(L.stripY, '#ff2d9a', 'neon strip');
		line(L.eye, '#2ae8ff', 'camera', [6, 5]);
		line(L.custTop, '#ff7aa8', 'tallest customer', [3, 4]);
		// the counter, a machine and a heap on it, a robot in front, a customer to one side
		x.fillStyle = '#3a3446'; x.fillRect(...P(0.3, L.counterY), 3.0 * k, L.counterY * k);
		x.fillStyle = '#000'; x.fillRect(...P(0.3, L.counterY), 3.0 * k, 3);
		const sprite = (sheet, i, m, y, tall) => {
			const im = sprites[sheet], sh = cur.sheets[sheet], b = sh.boxes[i];
			if (!im) return;
			const kx = im.naturalWidth / sh.w, ky = im.naturalHeight / sh.h, bw = b[2] - b[0], bh = b[3] - b[1], w = tall * bw / bh;
			x.drawImage(im, b[0] * kx, b[1] * ky, bw * kx, bh * ky, ...P(m - w / 2, y + tall), w * k, tall * k);
		};
		sprite('dev', 1, 1.0, L.counterY, L.devTall);
		sprite('dev', 5, 2.4, L.counterY, L.heapTall);
		// the robot (with its round shadow)
		x.fillStyle = 'rgba(0,0,0,0.8)'; x.beginPath(); x.ellipse(...P(1.8, 0.02), L.botShadowR * k, 5, 0, 0, Math.PI * 2); x.fill();
		sprite('robots', 0, 1.8, 0, L.robotH);
		// the tallest customer, as tall as the game lets it stand
		const cs = cur.sheets.customers;
		let ti = 0; cs.boxes.forEach((b, i) => { if (b[3] - b[1] > cs.boxes[ti][3] - cs.boxes[ti][1]) ti = i; });
		const ch = Math.min((cs.boxes[ti][3] - cs.boxes[ti][1]) * L.custScale, L.custTop);
		sprite('customers', 0, 4.6, 0, Math.min((cs.boxes[0][3] - cs.boxes[0][1]) * L.custScale, L.custTop));
		sprite('customers', 4, 5.7, 0, Math.min((cs.boxes[4][3] - cs.boxes[4][1]) * L.custScale, L.custTop));
		void ch;
		x.fillStyle = '#9a8fb0'; x.textAlign = 'center'; x.font = '600 11px system-ui';
		x.fillText('machine + heap on the counter', ...P(1.8, L.counterY + Math.max(L.devTall, L.heapTall) + 0.12));
		x.fillText('robot', ...P(1.8, -0.2)); x.fillText('customers', ...P(5.15, -0.2));
		x.strokeStyle = '#33284a'; x.beginPath(); x.moveTo(...P(0, 0)); x.lineTo(...P(span, 0)); x.stroke();
	}
	// dragging machines between slots, and the lift
	const pt = (e) => { const r = plan.getBoundingClientRect(); return view.inv(e.clientX - r.left, e.clientY - r.top); };
	plan.addEventListener('pointerdown', (e) => {
		const p = pt(e), L = cur.layout;
		for (const [id, [wall, slot]] of Object.entries(L.slots)) {
			const q = wallPoint(wall, slotAlong(L, wall, slot), L.counterOut + L.devOut);
			if (Math.hypot(q.x - p.x, q.z - p.z) < 0.4) { dragging = { id, at: p }; plan.setPointerCapture(e.pointerId); return; }
		}
		if (Math.hypot(L.liftX - p.x, L.liftZ - p.z) < L.liftR) { dragging = { lift: true, dx: L.liftX - p.x, dz: L.liftZ - p.z }; plan.setPointerCapture(e.pointerId); }
	});
	plan.addEventListener('pointermove', (e) => {
		if (!dragging) return;
		const p = pt(e);
		if (dragging.lift) { const L = clone(cur.layout); set(['layout', 'liftX'], +(p.x + dragging.dx).toFixed(2), true); set(['layout', 'liftZ'], +(p.z + dragging.dz).toFixed(2), true); void L; }
		else dragging.at = p;
		drawPlans();
	});
	plan.addEventListener('pointerup', (e) => {
		if (!dragging) return;
		const d = dragging; dragging = null;
		if (d.lift) { render(); return; }
		// the nearest slot on a side counter: whatever was there swaps into this one's old place
		const p = pt(e), L = cur.layout;
		let best = null;
		for (const w of [0, 2]) for (let s = 0; s < 4; s++) { const q = wallPoint(w, slotAlong(L, w, s), L.counterOut + L.devOut); const dd = Math.hypot(q.x - p.x, q.z - p.z); if (!best || dd < best.d) best = { w, s, d: dd }; }
		const slots = clone(L.slots), from = slots[d.id];
		if (best && best.d < 1.2 && !(best.w === from[0] && best.s === from[1])) {
			const other = Object.keys(slots).find((k) => slots[k][0] === best.w && slots[k][1] === best.s);
			if (other) slots[other] = from;
			slots[d.id] = [best.w, best.s];
			set(['layout', 'slots'], slots);
			toast(`${M.META.slots[d.id][0]} moved` + (other ? `; ${M.META.slots[other][0]} took its place` : '') + '.');
		} else drawPlans();
	});
	requestAnimationFrame(() => drawPlans());
	resizeHandler = () => drawPlans();
}

/* ---------- saving ---------- */

// the art file's text: the module as it is, with DATA (and the artist's changes) written in
function formatData(d) {
	let js = JSON.stringify(d, null, '\t').replace(/\[\s*(-?[\d.]+(?:,\s*-?[\d.]+)*)\s*\]/g, (m, a) => '[' + a.split(/,\s*/).join(', ') + ']');
	for (let k = 0; k < 3; k++) js = js.replace(/\[\s*((?:\[[^[\]]*\](?:,\s*)?)+)\s*\]/g, (m, a) => '[' + a.replace(/\],\s*\[/g, '], [') + ']');
	return js;
}
async function artFile() {
	const text = await store.readText(PATH);
	const a = text.indexOf('/*ART-DATA*/'), b = text.indexOf('/*END-ART-DATA*/');
	if (a < 0 || b < a) throw new Error(`${PATH} has lost its ART-DATA markers`);
	return text.slice(0, a + 12) + '\n' + formatData(cur) + '\n' + text.slice(b);
}
async function save() {
	try {
		if (!store.connected) await store.connect();
		await store.write(PATH, await artFile());
		// served from this same folder? then the file now holds the changes: clear them here
		const local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
		if (local) { ov = {}; await M.writeOverrides(null); channel.postMessage({ game: GAME }); }
		toast(`Saved into <b>${store.name}/${PATH}</b>. Commit and push it to share it with the team.` + (local ? '' : ' Your changes stay showing here until the pushed version is live.'), 6000);
		paintStatus();
	} catch (e) { if (e.name !== 'AbortError') toast(e.message, 6000); }
}

/* ---------- start ---------- */

let keyHandler = null, resizeHandler = null;
function render() {
	keyHandler = null; resizeHandler = null; drawPlans = null;
	if (page === 'layout') return renderLayout();
	const it = findItem(page);
	if (!it) return go(itemId(M.META.groups[0].items[0]));
	if (it.sheet) renderSheet(it); else renderImage(it);
}
function paintSkins() {
	for (const b of document.querySelectorAll('#skins button')) b.classList.toggle('on', b.dataset.skin === skin);
}
async function start() {
	try { M = await import(`../../${PATH}`); } catch (e) {
		$('#view').innerHTML = `<h2>No art file for “${GAME}”</h2><p class="note">This game hasn't been set up for the Art Kit: it needs ${PATH} (see games/grub-o-tron-art.js). ${e.message}</p>`;
		return;
	}
	ov = clone(M.OVERRIDES || {});
	cur = M.merge(M.DATA, ov);
	document.title = `${M.TITLE} · IGB Art Kit`;
	$('#gameTitle').textContent = M.TITLE;
	await store.restore();
	paintSkins();
	buildNav();
	render();
	for (const b of document.querySelectorAll('#skins button')) b.onclick = () => { skin = b.dataset.skin; localStorage.setItem('artkit-skin', skin); paintSkins(); buildNav(); render(); };
	$('#openGame').onclick = () => window.open(`index.html?play&skin=${skin}#${GAME}`, '_blank');
	$('#discard').onclick = async () => {
		if (!confirm(`Throw away all ${countChanges()} changes? They haven't been saved into the project.`)) return;
		ov = {}; cur = M.merge(M.DATA, ov); await persist(); buildNav(); render(); toast('Back to the game as committed.');
	};
	$('#download').onclick = async () => { try { download(`${GAME}-art.js`, new Blob([await artFile()], { type: 'text/javascript' })); } catch (e) { toast(e.message); } };
	$('#save').onclick = save;
	addEventListener('keydown', (e) => keyHandler && keyHandler(e));
	addEventListener('resize', () => resizeHandler && resizeHandler());
}
start();
