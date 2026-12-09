// Rubik's Escape: a series of screenshots through the game (all three walls side by side),
// saved to out/rubiks-escape-shots/NN-name.png.
//
//   node rubiks-escape-shots.mjs
import fs from 'node:fs';
import path from 'node:path';
import { serve, browser, openPage, sleep, PROJECT } from './harness.mjs';

const OUT = path.join(PROJECT, 'tools/out/rubiks-escape-shots');
fs.mkdirSync(OUT, { recursive: true });
const server = await serve(PROJECT);
const b = await browser();
const { page } = await openPage(b, { width: 3000, height: 625 });
await page.goto(`${server.url}/index.html?players=4#rubiks-escape`);
await page.waitForFunction(() => window.IGB && IGB.current && IGB.current.test, null, { timeout: 20000 });
await sleep(1500);
let n = 0;
// (the hub's side panel, the auto-complete button and the left rail of game buttons are hidden)
const tidy = () => page.evaluate(() => {
	document.querySelectorAll('igb-side').forEach((e) => e.style.setProperty('display', 'none', 'important'));
	for (const e of document.querySelectorAll('button, div')) if (/^AUTO\s*COMPLETE$/i.test((e.innerText || '').trim())) e.style.setProperty('visibility', 'hidden', 'important');
	for (const [x, y] of [[40, 230], [40, 175]]) {
		let e = document.elementFromPoint(x * innerWidth / 2576, y * innerHeight / 537), keep = null;
		while (e && e !== document.body && e.getBoundingClientRect().width < 160) { keep = e; e = e.parentElement; }
		if (keep && keep.tagName !== 'CANVAS') keep.style.setProperty('visibility', 'hidden', 'important');
	}
});
const shot = async (name) => {
	await tidy();
	const el = await page.$('igb-world');
	const file = path.join(OUT, String(++n).padStart(2, '0') + '-' + name + '.png');
	await el.screenshot({ path: file });
	console.log('wrote', file);
};
const T = (js, a) => page.evaluate(js, a);
page.on('pageerror', (e) => console.log('PAGE ERROR', e.message));

await T(() => IGB.current.test.skipTo('opening'));
await sleep(2600); await shot('opening-cube');
await T(() => IGB.current.test.skipTo('scramble'));
await sleep(2500); await shot('scramble');
await sleep(3300); await shot('glitched-cube');
await sleep(5700); await shot('first-room');
for (const ty of ['pipes', 'path', 'lights', 'picross', 'flow', 'tubes', 'rotate', 'mirror']) {
	await T((t) => { IGB.current.test.type(t); IGB.current.test.half(); }, ty);
	await sleep(1400); await shot('puzzle-' + ty);
}
await T(() => { IGB.current.test.colour('#ff7a1a'); IGB.current.test.solve(); });
await sleep(1150); await shot('solved');
await sleep(2500); await shot('room-fixed-doors-open');
await sleep(1750); await shot('zoomed-out-doors');
// the core: the black cube
await T(() => IGB.current.test.boss());
await sleep(2200); await shot('boss');
const hit = () => T(() => { IGB.current.test.tap(2400, 520); });
for (let k = 0; k < 3; k++) { await hit(); await sleep(120); }
await sleep(1600); await shot('boss-glitches');
console.log('boss', JSON.stringify(await T(() => IGB.current.state().room)));
await T(() => { IGB.current.test.scores([1460, 1310, 1180, 1040]); IGB.current.test.escape(); });
await sleep(1600); await shot('restoring-the-cube');
// (the cube solved: caught as CUBE SOLVED! / YOU ESCAPED show, before the scores take over)
await page.waitForFunction(() => IGB.current.state().finaleT > 2.6, null, { timeout: 30000, polling: 100 });
await shot('cube-solved');
await page.waitForFunction(() => IGB.current.state().beat === 'team', null, { timeout: 30000, polling: 100 });
await sleep(4000); await shot('team-total');
await b.close();
server.close();
