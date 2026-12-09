// Every flat three-wall screenshot in a folder, shown in 3D on the walls of a gamebox room.
//   node gamebox-shots.mjs [inDir] [outDir]
// (default: out/rubiks-escape-shots -> out/rubiks-escape-shots-3d), 1920 x 1080 PNGs.
import fs from 'node:fs';
import path from 'node:path';
import { serve, browser, openPage, PROJECT } from './harness.mjs';

const IN = path.resolve(process.argv[2] || path.join(PROJECT, 'tools/out/rubiks-escape-shots'));
const OUT = path.resolve(process.argv[3] || IN + '-3d');
fs.mkdirSync(OUT, { recursive: true });
const server = await serve(PROJECT);
const b = await browser();
const { page } = await openPage(b, { width: 1920, height: 1080 });
await page.goto(`${server.url}/tools/pages/gamebox-shot.html`);
await page.waitForFunction(() => window.ready, null, { timeout: 20000 });
for (const f of fs.readdirSync(IN).filter((f) => f.endsWith('.png')).sort()) {
	const url = 'data:image/png;base64,' + fs.readFileSync(path.join(IN, f)).toString('base64');
	await page.evaluate((u) => window.render(u), url);
	await page.screenshot({ path: path.join(OUT, f) });
	console.log('wrote', path.join(OUT, f));
}
await b.close();
server.close();
