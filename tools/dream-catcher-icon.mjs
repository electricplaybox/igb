// Draws Dream Catcher's menu icon: a soft dream cloud on the night sky, with a
// moon and stars, flat, and saves it as a 256 x 256 PNG in assets/icons/.
//
//   node dream-catcher-icon.mjs
import fs from 'node:fs';
import path from 'node:path';
import { browser, PROJECT } from './harness.mjs';

const b = await browser();
const page = await b.newPage();
await page.setContent('<html><body></body></html>');

const url = await page.evaluate(() => {
	const S = 256;
	const c = document.createElement('canvas');
	c.width = c.height = S;
	const ctx = c.getContext('2d');
	const circle = (x, y, r, fill) => { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fillStyle = fill; ctx.fill(); };
	const star = (x, y, r, fill) => {
		ctx.beginPath();
		for (let i = 0; i < 8; i++) {
			const a = -Math.PI / 2 + i * Math.PI / 4, rr = i % 2 ? r * 0.38 : r;
			ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
		}
		ctx.closePath(); ctx.fillStyle = fill; ctx.fill();
	};

	// night sky
	const g = ctx.createLinearGradient(0, 0, 0, S);
	g.addColorStop(0, '#0c1238'); g.addColorStop(1, '#2a1a5e');
	ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);

	// stars
	star(38, 44, 9, '#ffe9a8'); star(214, 200, 7, '#ffe9a8'); star(150, 30, 6, '#ffffff');
	star(30, 206, 5, '#d6b8ff'); star(232, 112, 5, '#ffffff');
	[[78, 26], [108, 52], [22, 128], [196, 232], [120, 228], [240, 54]].forEach(([x, y]) => circle(x, y, 2.2, 'rgba(255,255,255,0.75)'));

	// crescent moon, upper right
	ctx.save();
	ctx.beginPath(); ctx.arc(196, 58, 30, 0, Math.PI * 2); ctx.clip();
	ctx.beginPath(); ctx.arc(196, 58, 30, 0, Math.PI * 2); ctx.moveTo(236, 48); ctx.arc(210, 48, 26, 0, Math.PI * 2, true);
	ctx.fillStyle = '#ffe9a8'; ctx.fill('evenodd');
	ctx.restore();

	// the cloud: shadow lobes, then the body, then a lighter top
	const lobes = [[78, 146, 36], [118, 120, 46], [166, 130, 40], [196, 156, 30], [54, 166, 26]];
	const base = [44, 150, 172, 44];
	ctx.save(); ctx.translate(0, 10);
	lobes.forEach(([x, y, r]) => circle(x, y, r, '#8a6bd6'));
	ctx.beginPath(); ctx.roundRect(base[0], base[1], base[2], base[3], 22); ctx.fillStyle = '#8a6bd6'; ctx.fill();
	ctx.restore();
	lobes.forEach(([x, y, r]) => circle(x, y, r, '#d6b8ff'));
	ctx.beginPath(); ctx.roundRect(base[0], base[1], base[2], base[3], 22); ctx.fillStyle = '#d6b8ff'; ctx.fill();
	// lit tops
	ctx.save();
	ctx.beginPath(); lobes.forEach(([x, y, r]) => { ctx.moveTo(x + r, y); ctx.arc(x, y, r, 0, Math.PI * 2); }); ctx.clip();
	lobes.forEach(([x, y, r]) => circle(x - r * 0.18, y - r * 0.22, r * 0.78, '#efe3ff'));
	ctx.restore();

	// sleepy face
	ctx.strokeStyle = '#3a2470'; ctx.lineWidth = 6; ctx.lineCap = 'round';
	ctx.beginPath(); ctx.arc(100, 160, 10, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
	ctx.beginPath(); ctx.arc(146, 160, 10, 0.15 * Math.PI, 0.85 * Math.PI); ctx.stroke();
	circle(84, 176, 8, 'rgba(255,140,200,0.55)'); circle(162, 176, 8, 'rgba(255,140,200,0.55)');

	// little zzz drifting up
	ctx.fillStyle = '#ffe9a8'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
	ctx.font = '900 26px Arial'; ctx.fillText('z', 206, 104);
	ctx.font = '900 18px Arial'; ctx.fillText('z', 226, 84);
	return c.toDataURL('image/png');
});

const file = path.join(PROJECT, 'assets/icons/dream-catcher.png');
fs.writeFileSync(file, Buffer.from(url.split(',')[1], 'base64'));
console.log('wrote', path.relative(PROJECT, file));
await b.close();
