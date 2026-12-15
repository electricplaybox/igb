/*
 * The launcher: the menu of prototypes, and the frame a game runs in.
 *
 *   index.html                    the menu
 *   index.html#coconut-climbers   straight into a game
 *   index.html?coconut-climbers   the same (an old display name such as
 *                                 ?Coconut%20Climbers works too)
 *
 * Games switch in place: the running game is stopped through its stage
 * (timers, sounds and DOM go with it) and the next one starts. Links use
 * #id rather than reloading, so it also works inside a published artifact,
 * whose frame never sees the query string.
 */
$(function () {

	const $igb = $('igb');
	const $world = $('igb-world');
	const $menu = $('igb-menu');
	const $log = $('igb-log');

	let game;          // the running game
	let gameKey;       // its id, for the restart button
	let starting = 0;  // bumped on every switch, so a slow load can't land late

	/* ---------- scaling ---------- */

	function resize() {
		const scale = window.innerWidth / IGB.WIDTH;
		$igb.css({ height: IGB.H * scale + 'px' });
		$world.css({ transform: `scale(${scale})` });
		IGB.setScale(scale);
	}
	$(window).on('resize', resize);
	resize();

	/* ---------- logging ---------- */

	const lines = [];
	function log(...args) {
		lines.unshift(args.join(' '));
		lines.length = Math.min(lines.length, 10);
		$log.html(lines.join('<br>'));
	}
	IGB.log = log;

	/* ---------- menu ---------- */

	// The home screen is a row of folders (games/manifest.js); a folder opens
	// at #folder=<slug> to show its games. A game's home button comes back to
	// its folder.

	const slug = (name) => name.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
	const findFolder = (key) => IGB.manifest.find((f) => slug(f.folder) === key);
	const folderOf = (entry) => entry && IGB.manifest.find((f) => f.folder === entry.folder);

	// Pages of their own (manifest `page:`) live on GitHub Pages, not in the hub
	// artifact: anywhere else, they load from there.
	const PAGES = 'https://electricplaybox.github.io/igb/';
	const onPages = location.host === 'electricplaybox.github.io';
	const remote = (path) => (/^(https?:)?\/\//.test(path) ? path : (onPages ? '' : PAGES) + encodeURI(path));
	const iconOf = (entry) => entry.icon && (entry.page ? remote(entry.icon) : entry.icon);

	function icon(entry) {
		const $icon = $('<igb-icon>');
		const src = iconOf(entry);
		const sheet = IGB.iconSheet, cell = sheet && sheet.cells[entry.icon];
		if (cell) {
			// (its cell of the spritesheet, scaled to whatever size the icon is drawn: see tools/icon-sheet.mjs)
			const T = sheet.cell + sheet.pad * 2, W = sheet.cols * T, H = sheet.rows * T;
			$icon.css({
				'background-image': `url("${sheet.file}")`,
				'background-size': `${W / sheet.cell * 100}% ${H / sheet.cell * 100}%`,
				'background-position': `${(cell[0] * T + sheet.pad) / (W - sheet.cell) * 100}% ${(cell[1] * T + sheet.pad) / (H - sheet.cell) * 100}%`,
			});
		}
		else if (src) $icon.css('background-image', `url("${src}")`);
		else $icon.text(entry.name.replace(/[^A-Za-z0-9 ]/g, '').split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase());
		return $icon;
	}

	function app(entry) {
		const $app = $('<a class="app">').attr('href', '#' + entry.id);
		// (a page opens straight from its link: in place on GitHub Pages, in a new tab elsewhere)
		if (entry.page) $app.addClass('page').attr({ href: remote(entry.page), title: 'Opens ' + entry.page, target: onPages ? null : '_blank' });
		icon(entry).appendTo($app);
		$('<igb-label>').text(entry.name).appendTo($app);
		return $app;
	}

	// The folders, built once: each a tinted tile holding its first few games' icons.
	function buildRoot() {
		if ($menu.children('igb-folder').length) return;
		const $row = $('<igb-folder>').appendTo($menu);
		for (const folder of IGB.manifest) {
			const $f = $('<a class="app folder">').attr({ href: '#folder=' + slug(folder.folder), 'data-folder': slug(folder.folder) }).css('--tint', folder.color || '#ffffff').appendTo($row);
			const $tile = $('<igb-icon>').appendTo($f);
			const games = folder.games.filter((g) => g.id && !g.hidden);   // (not its section labels, nor hidden games)
			for (const entry of games.slice(0, 9)) icon(entry).appendTo($tile);
			$('<igb-label>').text(folder.folder).appendTo($f);
			$('<igb-count>').text(games.length).appendTo($f);
		}
	}

	// An open folder, as on a phone: its tile grows into a frosted panel that
	// fills the front wall, its name above it and its games inside, the other
	// folders blurred behind. A tap outside the panel shrinks it back into its tile.
	const OPEN = { maxWidth: 1460, top: 120, bottom: 960, radius: 64, border: 4 };   // the open panel's limits on the front wall (world units): it's only as big as its games need
	const GROW = 380;   // ms
	let $open = null;

	function tileBox(key) {
		const $icon = $menu.find(`.app.folder[data-folder="${key}"] > igb-icon`);
		if (!$icon.length) return { left: 714, top: 414, width: 172, height: 172 };
		const el = $icon[0], parent = $menu[0];
		let left = 0, top = 0;
		for (let n = el; n && n !== parent; n = n.offsetParent) { left += n.offsetLeft; top += n.offsetTop; }
		return { left, top, width: el.offsetWidth, height: el.offsetHeight };
	}

	function openFolder(folder) {
		const key = slug(folder.folder);
		if ($open && $open.data('key') === key) return;
		closeFolder(true);
		const from = tileBox(key);
		$menu.addClass('open');
		const $wrap = $('<igb-open>').data('key', key).css('--tint', folder.color || '#ffffff').appendTo($menu);
		$('<igb-open-name>').text(folder.folder).appendTo($wrap);
		const $panel = $('<igb-panel>').css({ left: from.left, top: from.top, width: from.width, height: from.height, borderRadius: 36 }).appendTo($wrap);
		const $inner = $('<igb-panel-inner>').appendTo($panel);
		if (folder.note) $('<p>').text(folder.note).appendTo($inner);
		const $grid = $('<igb-folder>').toggleClass('many', folder.games.length > 14).appendTo($inner);
		for (const g of folder.games) {
			if (g.section) $('<igb-section>').text(g.section).appendTo($grid);
			else if (!g.hidden) app(IGB.find(g.id)).appendTo($grid);
		}
		// as many columns as its biggest group needs (up to the wall's width), and as tall as that makes it
		// (too tall for the wall at that size: smaller icons, and fit again)
		let most = 0, run = 0;
		for (const g of folder.games) { if (g.section) run = 0; else if (!g.hidden) most = Math.max(most, ++run); }
		const pad = parseFloat($inner.css('padding-left')) + parseFloat($inner.css('padding-right'));
		let w, h;
		for (const smaller of [false, true]) {
			$grid.toggleClass('huge', smaller).css('width', '');
			const itemW = $grid.children('.app').first().outerWidth(true);
			const cols = Math.max(1, Math.min(most, Math.floor((OPEN.maxWidth - pad - 2 * OPEN.border) / itemW)));
			$grid.css('width', cols * itemW);
			$inner.children('p').css('max-width', cols * itemW);
			w = Math.ceil($inner.outerWidth()) + 2 * OPEN.border;
			h = Math.ceil($inner.outerHeight()) + 2 * OPEN.border;
			if (h <= OPEN.bottom - OPEN.top) break;
		}
		h = Math.min(OPEN.bottom - OPEN.top, h);
		const to = { left: Math.round(800 - w / 2), top: Math.round(Math.max(OPEN.top, (OPEN.top + OPEN.bottom) / 2 - h / 2)), width: w, height: h };
		$wrap.find('igb-open-name').css('top', to.top - 92);
		$panel[0].offsetWidth;   // (start from the tile)
		$panel.css({ left: to.left, top: to.top, width: to.width, height: to.height, borderRadius: Math.min(OPEN.radius, h / 4) });
		$wrap.addClass('shown');
		$open = $wrap;
	}

	function closeFolder(now) {
		if (!$open) return;
		const $wrap = $open;
		$open = null;
		$menu.removeClass('open');
		if (now) { $wrap.remove(); return; }
		const to = tileBox($wrap.data('key'));
		$wrap.removeClass('shown');
		$wrap.find('igb-panel').css({ left: to.left, top: to.top, width: to.width, height: to.height, borderRadius: 36 });
		setTimeout(() => $wrap.remove(), GROW);
	}

	// (a tap outside the open panel closes it)
	$menu.on('click', 'igb-open', function (e) {
		if ($(e.target).closest('igb-panel').length) return;
		e.preventDefault();
		history.pushState(null, '', location.pathname + location.search);
		document.title = 'IGB Prototypes';
		closeFolder();
	});

	function showMenu(folder) {
		stopGame();
		starting++;
		clearTimeout(loadingTimer);
		$loading.hide();
		document.title = (folder ? folder.folder + ' · ' : '') + 'IGB Prototypes';
		$igb.addClass('home');
		$menu.show();
		buildRoot();
		if (folder) openFolder(folder);
		else closeFolder();
	}

	// A page of its own, reached by its #id: in place on GitHub Pages,
	// otherwise in a new tab (the artifact's frame can't go there), leaving
	// its folder open here.
	function openPage(entry) {
		const url = remote(entry.page);
		if (onPages) { location.replace(url); return; }
		window.open(url, '_blank', 'noopener');
		const folder = folderOf(entry);
		history.replaceState(null, '', '#' + (folder ? 'folder=' + slug(folder.folder) : ''));
		showMenu(folder);
	}

	/* ---------- running a game ---------- */

	// While a game loads: the walls black, a wheel turning in the middle of each.
	const $loading = $('<igb-loading>').hide().appendTo($world);
	for (let wall = 0; wall < 3; wall++) $('<igb-wheel>').css({ left: (wall + 0.5) * IGB.W + 'px' }).appendTo($loading);
	let loadingTimer = 0, holds = 0, held = null;
	// A game that puts up a first screen of its own (Showtime: the squad pick or the
	// sting) holds the black until that's showing: IGB.holdLoading() gives the
	// function to call then. (Six seconds at most.)
	IGB.holdLoading = function () {
		holds++;
		let done = false;
		return function () {
			if (done) return;
			done = true;
			if (--holds <= 0 && held) { const go = held; held = null; go(); }
		};
	};
	function loading(on) {
		clearTimeout(loadingTimer);
		if (on) { holds = 0; held = null; $loading.removeClass('done').show().appendTo($world); return; }   // (last, over the stage the game is about to add)
		if (holds > 0) {   // (the game's first screen isn't up yet: wait for it)
			held = () => loading(false);
			loadingTimer = setTimeout(() => { holds = 0; const go = held; held = null; if (go) go(); }, 6000);
			return;
		}
		// (fades once the game has drawn its first frame; on timers, so it goes even where frames are held back)
		loadingTimer = setTimeout(() => {
			$loading.addClass('done');
			announceReady();   // (the game's first screen is up)
			loadingTimer = setTimeout(() => $loading.hide(), 300);
		}, 80);
	}

	function stopGame() {
		if (game) IGB.stop(game);
		game = undefined;
		gameKey = undefined;
		IGB.current = undefined;
	}

	async function launch(key) {
		const entry = IGB.find(key);
		if (!entry) {
			log(`No game called "${key}"`);
			showMenu();
			return;
		}
		if (entry.page) { openPage(entry); return; }
		stopGame();
		const token = ++starting;
		$menu.hide();
		$igb.removeClass('home');
		document.title = entry.name + ' · IGB';
		loading(true);
		try {
			const started = await IGB.start(entry.id, $world, squad());
			if (token !== starting) { IGB.stop(started); return; }   // switched away while it loaded
			game = started;
			gameKey = entry.id;
			IGB.current = game;   // for poking at from the console
			log(entry.name);
			IGB.version(entry.id).then((v) => { if (v && gameKey === entry.id) log(entry.name + ' ' + v); });   // (its version, from GitHub)
		} catch (err) {
			console.error(err);
			log('Could not start ' + entry.name + ': ' + err.message);
		}
		if (token === starting) loading(false);
	}

	IGB.players.onUpdate(function (players) {
		if (game && game.setPlayers) game.setPlayers(players);
	});

	// The squad the gamebox's session gives (index.html?players=N, from the
	// host), so a game skips its own player picker; none at a desk.
	function squad() {
		const n = parseInt(new URLSearchParams(window.location.search).get('players'), 10);
		if (!(n > 0)) return undefined;
		return Array.from({ length: Math.min(n, 6) }, (_, i) => ({ name: 'P' + (i + 1) }));
	}

	// A game played on its own just reports its rewards (and, in the gamebox,
	// tells the host: its scores go to the session).
	IGB.handleComplete(function (rewards) {
		console.log('Game complete, rewards:', rewards);
		log('Complete. Rewards: ' + (rewards || []).join(', '));
		if (window.vuplex) {
			let scores = null;
			try { scores = game && game.state ? game.state().scores || null : null; } catch (e) { /* (no state) */ }
			window.vuplex.postMessage({ type: 'complete', game: gameKey || null, rewards: rewards || [], scores });
		}
	});

	/* ---------- routing ---------- */

	// Tell the host (window.vuplex: Vuplex, or the Electron host's stand-in) once something's
	// on the walls (the menu, or a game's first screen) and taps will land on it: it hands
	// the walls over then, not when the last icon has downloaded. (Once; a host that comes
	// later gets it when it does.)
	let readySent = false;
	function announceReady() {
		if (readySent) return;
		if (!window.vuplex) { window.addEventListener('vuplexready', announceReady, { once: true }); return; }
		readySent = true;
		window.vuplex.postMessage({ type: 'ready', game: gameKey || null });
	}

	function route(key) {
		const m = /^folder=(.*)$/.exec(key || '');
		if (m) showMenu(findFolder(m[1]));
		else if (key) launch(key);
		else showMenu();
		if (!key || m) requestAnimationFrame(() => requestAnimationFrame(announceReady));   // (the menu: drawn by the frame after next)
	}

	window.addEventListener('hashchange', function () {
		route(decodeURIComponent(window.location.hash.slice(1)));
	});

	/* ---------- chrome ---------- */

	// (back to the game's folder)
	$('[btn=home]').on('click', function () {
		const folder = folderOf(IGB.find(gameKey));
		const hash = folder ? '#folder=' + slug(folder.folder) : '';
		if (window.location.hash !== hash) window.location.hash = hash;   // hashchange shows the menu
		else showMenu(folder);
	});
	$('[btn=refresh]').on('click', function () {
		if (gameKey) launch(gameKey);
	});
	// IGB Studio: edit this game's 3D scenes (the hub artifact has no room for it: there, the GitHub Pages copy)
	$('[btn=studio]').on('click', function (e) {
		e.stopPropagation();
		const here = /^(localhost|127\.0\.0\.1|electricplaybox\.github\.io)(:|$)/.test(location.host);
		window.open((here ? 'studio.html' : 'https://electricplaybox.github.io/igb/studio.html') + (gameKey ? '?game=' + encodeURIComponent(gameKey) : ''), 'igb-studio');
	});
	// (the game's debug options, where it has them: a Showtime game opens them on its right wall)
	$('[btn=debug]').on('click', function (e) {
		e.stopPropagation();
		if (IGB.debug) IGB.debug();
	});

	// A ripple wherever you click, so touches show up on recordings.
	$(document).on('click', function (e) {
		$('<igb-ripple>').appendTo('body').css({ left: e.pageX, top: e.pageY })
			.animate({ width: '5vw', height: '5vw', opacity: 0 }, 500, function () { $(this).remove(); });
	});

	/* ---------- go ---------- */

	IGB.players.start($('igb-simulator'));
	log('Vuplex is ' + (window.vuplex ? 'ready' : 'not ready'));
	IGB.version().then((v) => { if (v) log('Hub ' + v); });   // (the hub's version, from GitHub)

	// The seams between the walls, over every game; gone in the real gamebox.
	for (const x of [IGB.W, 2 * IGB.W]) $('<igb-seam>').css({ left: x + 'px' }).appendTo($world);
	const inBox = () => {
		$igb.toggleClass('vuplex', !!window.vuplex);
		$('igb-simulator').css('display', window.vuplex ? 'none' : '');   // (in the box, the desk simulator's empty frame would catch taps over the walls)
	};
	inBox();
	window.addEventListener('vuplexready', inBox);


	// The right-hand column, on the right wall's edge: the controls, the
	// readouts under them, and (Showtime's) debug options under those, each
	// stacked under the one before.
	const $side = $('<igb-side>').appendTo($igb).append($('igb-controls'));

	// The readouts panel, under the controls on the right: the frame rate and
	// resolution (the page's size in device pixels, and the biggest canvas a
	// game is drawing into), then the log.
	(function readouts() {
		const $panel = $('<igb-readout>').appendTo($side);
		const $s = $('<igb-stats>').text('-- fps').appendTo($panel);
		// RES: tap to step down through the resolutions (IGB.setRes), to speed a slow game up
		const resLabel = () => 'RES ' + (IGB.res ? IGB.res + '\u00d7' + Math.round(IGB.res * IGB.H / IGB.WIDTH) : 'AUTO') + ' \u25b8';
		const $res = $('<button igb-res title="Render resolution: tap for the next one down (lower is faster)">').text(resLabel()).appendTo($panel);
		$res.on('click', function (e) {
			e.stopPropagation();
			const steps = IGB.RES_STEPS, i = steps.indexOf(IGB.res);
			IGB.setRes(steps[(i + 1) % steps.length]);
			$res.text(resLabel());
			IGB.log && IGB.log('render ' + (IGB.res ? IGB.res + ' wide' : 'auto'));
		});
		$log.appendTo($panel);
		let frames = 0, since = performance.now();
		(function tick(now) {
			frames++;
			if (now - since >= 500) {
				const fps = Math.round(frames * 1000 / (now - since));
				frames = 0; since = now;
				const dpr = window.devicePixelRatio || 1;
				let big = null;
				for (const c of document.getElementsByTagName('canvas')) if (c.getClientRects().length && (!big || c.width * c.height > big.width * big.height)) big = c;
				$s.text(fps + ' fps\npage   ' + Math.round(innerWidth * dpr) + '\u00d7' + Math.round(innerHeight * dpr) + (big ? '\nrender ' + big.width + '\u00d7' + big.height : ''));
			}
			requestAnimationFrame(tick);
		})(performance.now());
	})();

	buildRoot();

	const first = decodeURIComponent(window.location.hash.slice(1))
		|| decodeURIComponent(window.location.search.slice(1).split('&').filter((p) => !p.includes('='))[0] || '');   // (not ?players=N)
	route(first);
});
