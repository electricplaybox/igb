// Packs every menu icon named in games/manifest.js into one spritesheet,
// assets/icons/sheet.webp, so the menu loads one small file instead of one
// big picture per game. Each icon is cut to the centre square (as the menu's
// `cover` showed it) and drawn 160 x 160: the most the menu ever draws one
// (124px, about 150 pixels on the box walls). The sheet's map is written into
// the IGB.iconSheet block at the end of games/manifest.js, and the launcher
// draws each icon from its cell (an icon missing from the sheet loads its own
// file, so rebuild after adding or changing one).
//
//   node tools/icon-sheet.mjs
//
// The icons named in the manifest (assets/icons/<id>.png etc.) stay the
// editable sources; the hub only needs the sheet.
import fs from 'node:fs';
import path from 'node:path';
import { browser, PROJECT } from './harness.mjs';

const CELL = 160;   // an icon's size in the sheet
const PAD = 2;      // its edge pixels repeated round it, so a scaled icon never picks up its neighbour's
const QUALITY = 0.88;

const MANIFEST = path.join(PROJECT, 'games/manifest.js');
const START = '// <icon-sheet> (written by tools/icon-sheet.mjs: don\'t edit by hand)';
const END = '// </icon-sheet>';

let manifest = fs.readFileSync(MANIFEST, 'utf8');
const icons = [...new Set([...manifest.matchAll(/\bicon: '([^']+)'/g)].map((m) => m[1]))]
	.filter((p) => !/^(https?:)?\/\//.test(p));
const TYPES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', svg: 'image/svg+xml', gif: 'image/gif' };
const sources = icons.map((p) => {
	const type = TYPES[path.extname(p).slice(1).toLowerCase()];
	if (!type) throw new Error('not a picture: ' + p);
	return { path: p, url: `data:${type};base64,` + fs.readFileSync(path.join(PROJECT, p)).toString('base64') };
});

const cols = Math.ceil(Math.sqrt(sources.length));
const rows = Math.ceil(sources.length / cols);

const b = await browser();
const page = await b.newPage();
await page.setContent('<html><body></body></html>');
const webp = await page.evaluate(async ({ sources, cols, rows, CELL, PAD, QUALITY }) => {
	const T = CELL + PAD * 2;
	const sheet = document.createElement('canvas');
	sheet.width = cols * T;
	sheet.height = rows * T;
	const ctx = sheet.getContext('2d');
	ctx.imageSmoothingQuality = 'high';
	const cell = document.createElement('canvas');
	cell.width = cell.height = CELL;
	const cx = cell.getContext('2d');
	cx.imageSmoothingQuality = 'high';
	for (let i = 0; i < sources.length; i++) {
		const img = new Image();
		img.src = sources[i].url;
		await img.decode();
		const w = img.naturalWidth || CELL, h = img.naturalHeight || CELL, m = Math.min(w, h);
		cx.clearRect(0, 0, CELL, CELL);
		cx.drawImage(img, (w - m) / 2, (h - m) / 2, m, m, 0, 0, CELL, CELL);   // (the centre square, as `cover` showed it)
		const x = (i % cols) * T, y = Math.floor(i / cols) * T;
		ctx.drawImage(cell, x + PAD, y + PAD);
		// (its edges and corners repeated into the padding)
		ctx.drawImage(cell, 0, 0, CELL, 1, x + PAD, y, CELL, PAD);
		ctx.drawImage(cell, 0, CELL - 1, CELL, 1, x + PAD, y + PAD + CELL, CELL, PAD);
		ctx.drawImage(cell, 0, 0, 1, CELL, x, y + PAD, PAD, CELL);
		ctx.drawImage(cell, CELL - 1, 0, 1, CELL, x + PAD + CELL, y + PAD, PAD, CELL);
		for (const [sx, sy, dx, dy] of [[0, 0, 0, 0], [CELL - 1, 0, PAD + CELL, 0], [0, CELL - 1, 0, PAD + CELL], [CELL - 1, CELL - 1, PAD + CELL, PAD + CELL]])
			ctx.drawImage(cell, sx, sy, 1, 1, x + dx, y + dy, PAD, PAD);
	}
	return sheet.toDataURL('image/webp', QUALITY).split(',')[1];
}, { sources, cols, rows, CELL, PAD, QUALITY });
await b.close();

const out = path.join(PROJECT, 'assets/icons/sheet.webp');
fs.writeFileSync(out, Buffer.from(webp, 'base64'));

// The map, in the manifest's own IGB.iconSheet block.
const cells = sources.map((s, i) => `\t\t'${s.path}': [${i % cols}, ${Math.floor(i / cols)}],`).join('\n');
const block = `${START}
IGB.iconSheet = {
	file: 'assets/icons/sheet.webp',
	cell: ${CELL}, pad: ${PAD}, cols: ${cols}, rows: ${rows},
	cells: {
${cells}
	},
};
${END}`;
const at = manifest.indexOf(START);
manifest = at >= 0 ? manifest.slice(0, at) + block + manifest.slice(manifest.indexOf(END) + END.length) : manifest.replace(/\n*$/, '\n\n' + block + '\n');
fs.writeFileSync(MANIFEST, manifest);
console.log(`wrote assets/icons/sheet.webp: ${sources.length} icons, ${cols} x ${rows}, ${fs.statSync(out).size} bytes`);
