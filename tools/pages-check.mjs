// Load the hub's `page:` entries (legacy.html games, 2024 sketches) and
// report page errors, failed requests and whether anything drew.
//
//   node pages-check.mjs [base]     base defaults to http://localhost:4377/
//
// Serve a checkout of the repo (these pages live only there) at the base.
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { PROJECT } from './harness.mjs';

const BASE = process.argv[2] || 'http://localhost:4377/';
const IGB = {};
new Function('IGB', fs.readFileSync(path.join(PROJECT, 'games/manifest.js'), 'utf8'))(IGB);
const pages = IGB.manifest.flatMap((f) => f.games.filter((g) => g.page).map((g) => ({ ...g, folder: f.folder })));

const browser = await chromium.launch({ channel: 'chrome', args: ['--autoplay-policy=no-user-gesture-required'] });
const results = [];
for (const g of pages) {
	const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
	const errors = [], failed = [];
	page.on('pageerror', (e) => errors.push(String(e.message).split('\n')[0]));
	page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text().slice(0, 160)); });
	page.on('response', (r) => { if (r.status() >= 400) failed.push(r.status() + ' ' + decodeURIComponent(r.url().replace(BASE, ''))); });
	page.on('requestfailed', (r) => { if (!/fonts\.g|google/.test(r.url())) failed.push('FAIL ' + r.url().replace(BASE, '')); });
	let status = 'ok';
	try {
		const res = await page.goto(BASE + encodeURI(g.page), { waitUntil: 'load', timeout: 20000 });
		if (!res || res.status() >= 400) status = 'HTTP ' + (res && res.status());
		await page.waitForTimeout(3000);
		await page.mouse.click(800, 450);
		await page.waitForTimeout(1500);
	} catch (e) { status = 'load: ' + e.message.split('\n')[0]; }
	// did anything draw? visible elements with size, canvases, and (legacy) the game's mount
	const drew = await page.evaluate(() => {
		let n = 0;
		for (const el of document.body ? document.body.querySelectorAll('*') : []) {
			const r = el.getBoundingClientRect();
			if (r.width > 20 && r.height > 20 && getComputedStyle(el).visibility !== 'hidden') n++;
		}
		const mframe = document.querySelector('mframe');
		return { boxes: n, canvases: document.querySelectorAll('canvas').length, mframe: mframe ? mframe.children.length : null };
	}).catch(() => ({}));
	const shot = path.join(PROJECT, 'tools/out/pages', g.id + '.jpg');
	fs.mkdirSync(path.dirname(shot), { recursive: true });
	await page.screenshot({ path: shot, type: 'jpeg', quality: 60 }).catch(() => {});
	results.push({ id: g.id, folder: g.folder, page: g.page, status, errors: [...new Set(errors)].slice(0, 4), failed: [...new Set(failed)].sort((a, b) => (b.startsWith('404') - a.startsWith('404'))).slice(0, 6), ...drew });
	await page.close();
}
await browser.close();
for (const r of results) {
	const bad = r.status !== 'ok' || r.errors.length || r.failed.length || (r.mframe === 0);
	console.log(`${bad ? 'XX' : 'ok'} ${r.id.padEnd(26)} boxes=${r.boxes} canvas=${r.canvases}${r.mframe !== null ? ' mframe=' + r.mframe : ''} ${r.status}`);
	for (const e of r.errors) console.log('     err  ' + e);
	for (const f of r.failed) console.log('     miss ' + f);
}
