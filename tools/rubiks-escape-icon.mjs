// Rubik's Escape's menu icon: the game's own 3D cube, solved and lit, in deep space,
// captured from the front wall and saved as assets/icons/rubiks-escape.png (256 x 256).
//
//   node rubiks-escape-icon.mjs
import fs from 'node:fs';
import path from 'node:path';
import { serve, browser, openPage, sleep, PROJECT } from './harness.mjs';

const server = await serve(PROJECT);
const b = await browser();
const { page } = await openPage(b, { width: 3600, height: 750 });
await page.goto(`${server.url}/index.html?players=3#rubiks-escape`);
await page.waitForFunction(() => window.IGB && IGB.current && IGB.current.test, null, { timeout: 20000 });
await sleep(1500);
await page.evaluate(() => { IGB.current.test.skipTo('opening'); IGB.current.test.icon(); });
await sleep(2500);
// the front wall's middle, square
const box = await page.evaluate(() => {
	const r = document.querySelector('igb-world').getBoundingClientRect();
	const w = r.width / 3, s = r.height * 0.86;
	return { x: r.left + w * 1.5 - s / 2, y: r.top + (r.height - s) / 2, width: s, height: s };
});
const shot = await page.screenshot({ clip: box });
const url = await page.evaluate(async (b64) => {
	const img = new Image();
	img.src = 'data:image/png;base64,' + b64;
	await img.decode();
	const c = document.createElement('canvas');
	c.width = c.height = 256;
	const ctx = c.getContext('2d');
	ctx.imageSmoothingQuality = 'high';
	ctx.drawImage(img, 0, 0, 256, 256);
	return c.toDataURL('image/png');
}, shot.toString('base64'));
const out = path.join(PROJECT, 'assets/icons/rubiks-escape.png');
fs.writeFileSync(out, Buffer.from(url.split(',')[1], 'base64'));
console.log('wrote', out);
await b.close();
server.close();
