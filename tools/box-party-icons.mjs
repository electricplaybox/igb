// Draws menu icons for the Box Party games that had none (Minigame Score,
// Ball Spin, Boom Chain), flat, and saves them as 256 x 256 PNGs in
// assets/icons/.
//
//   node box-party-icons.mjs
import fs from 'node:fs';
import path from 'node:path';
import { browser, PROJECT } from './harness.mjs';

const b = await browser();
const page = await b.newPage();
await page.setContent('<html><body></body></html>');

const icons = await page.evaluate(() => {
	const S = 256;
	const out = {};
	function make(name, draw) {
		const c = document.createElement('canvas');
		c.width = c.height = S;
		const ctx = c.getContext('2d');
		draw(ctx);
		out[name] = c.toDataURL('image/png');
	}
	const circle = (ctx, x, y, r, fill) => { ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fillStyle = fill; ctx.fill(); };
	const ellipse = (ctx, x, y, rx, ry, fill, rot = 0) => { ctx.beginPath(); ctx.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2); ctx.fillStyle = fill; ctx.fill(); };
	const rrect = (ctx, x, y, w, h, r, fill) => { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); ctx.fillStyle = fill; ctx.fill(); };
	const lin = (ctx, x0, y0, x1, y1, stops) => { const g = ctx.createLinearGradient(x0, y0, x1, y1); stops.forEach((c, i) => g.addColorStop(i / (stops.length - 1), c)); return g; };
	const star = (ctx, x, y, r, fill) => {
		ctx.beginPath();
		for (let i = 0; i < 10; i++) {
			const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.45 : r;
			ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
		}
		ctx.closePath(); ctx.fillStyle = fill; ctx.fill();
	};
	const coin = (ctx, x, y, r) => {
		circle(ctx, x, y + r * 0.12, r, '#b8760a');
		circle(ctx, x, y, r, '#ffc93a');
		circle(ctx, x, y, r * 0.68, '#ffdf70');
		ctx.fillStyle = '#d99a14'; ctx.font = `900 ${r * 1.05}px Arial`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
		ctx.fillText('$', x, y + r * 0.05);
	};

	// Minigame Score: the podium, gold in the middle, coins raining on it.
	make('minigame-score', function (ctx) {
		ctx.fillStyle = lin(ctx, 0, 0, 0, S, ['#5b2bb5', '#2a0f63']);
		ctx.fillRect(0, 0, S, S);
		// spotlight
		const g = ctx.createRadialGradient(128, 40, 10, 128, 120, 170);
		g.addColorStop(0, 'rgba(255,255,255,0.35)'); g.addColorStop(1, 'rgba(255,255,255,0)');
		ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
		star(ctx, 46, 52, 13, '#fff3a8'); star(ctx, 212, 66, 10, '#fff3a8'); star(ctx, 190, 30, 7, '#ffffff');
		// blocks: 2nd, 1st, 3rd
		const blocks = [
			{ x: 26, w: 70, top: 150, fill: '#cfd8e6', side: '#9aa7ba', n: '2' },
			{ x: 93, w: 70, top: 118, fill: '#ffcf3a', side: '#d99a14', n: '1' },
			{ x: 160, w: 70, top: 172, fill: '#e59a5a', side: '#b8682c', n: '3' },
		];
		for (const k of blocks) {
			rrect(ctx, k.x, k.top, k.w, S - k.top + 10, 8, k.side);
			rrect(ctx, k.x, k.top, k.w, 16, 8, k.fill);
			rrect(ctx, k.x + 4, k.top + 12, k.w - 8, S - k.top, 6, k.fill);
			ctx.fillStyle = 'rgba(0,0,0,0.28)'; ctx.font = '900 46px Arial'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
			ctx.fillText(k.n, k.x + k.w / 2, k.top + 48);
		}
		coin(ctx, 128, 84, 22);
		coin(ctx, 62, 112, 15);
		coin(ctx, 196, 136, 15);
		coin(ctx, 92, 44, 11);
		coin(ctx, 168, 52, 12);
	});

	// Ball Spin: a basketball spinning on a fingertip, on the neon court.
	make('ball-spin', function (ctx) {
		ctx.fillStyle = lin(ctx, 0, 0, 0, S, ['#12052e', '#2a0b4f']);
		ctx.fillRect(0, 0, S, S);
		// neon court lines
		ctx.lineWidth = 6; ctx.strokeStyle = '#ff3df0'; ctx.shadowColor = '#ff3df0'; ctx.shadowBlur = 14;
		ctx.beginPath(); ctx.arc(128, 300, 150, Math.PI * 1.1, Math.PI * 1.9); ctx.stroke();
		ctx.strokeStyle = '#3cd6ff'; ctx.shadowColor = '#3cd6ff';
		ctx.beginPath(); ctx.moveTo(0, 206); ctx.lineTo(S, 206); ctx.stroke();
		ctx.shadowBlur = 0;
		// arm and finger, from the bottom
		ctx.fillStyle = '#f0b48a';
		ctx.beginPath(); ctx.moveTo(104, S); ctx.lineTo(150, S); ctx.lineTo(142, 168); ctx.lineTo(114, 168); ctx.closePath(); ctx.fill();
		rrect(ctx, 104, 196, 46, 18, 6, '#ff3b3b');   // wristband
		rrect(ctx, 112, 140, 32, 36, 12, '#f0b48a');   // fist
		rrect(ctx, 122, 104, 12, 44, 6, '#f0b48a');    // finger
		// spin streaks
		ctx.lineWidth = 5; ctx.lineCap = 'round'; ctx.strokeStyle = 'rgba(255,255,255,0.7)';
		ctx.beginPath(); ctx.arc(128, 66, 62, Math.PI * 0.85, Math.PI * 1.15); ctx.stroke();
		ctx.beginPath(); ctx.arc(128, 66, 62, Math.PI * 1.85, Math.PI * 2.15); ctx.stroke();
		// the ball, tilted
		circle(ctx, 128, 66, 46, '#f07a1c');
		const hl = ctx.createRadialGradient(112, 48, 4, 128, 66, 48);
		hl.addColorStop(0, 'rgba(255,255,255,0.35)'); hl.addColorStop(1, 'rgba(255,255,255,0)');
		circle(ctx, 128, 66, 46, hl);
		ctx.save();
		ctx.beginPath(); ctx.arc(128, 66, 46, 0, Math.PI * 2); ctx.clip();
		ctx.strokeStyle = '#3a1a06'; ctx.lineWidth = 4;
		ctx.translate(128, 66); ctx.rotate(-0.4);
		ctx.beginPath(); ctx.moveTo(-50, 0); ctx.lineTo(50, 0); ctx.stroke();
		ctx.beginPath(); ctx.moveTo(0, -50); ctx.lineTo(0, 50); ctx.stroke();
		ctx.beginPath(); ctx.ellipse(-46, 0, 26, 50, 0, -Math.PI / 2, Math.PI / 2); ctx.stroke();
		ctx.beginPath(); ctx.ellipse(46, 0, 26, 50, 0, Math.PI / 2, Math.PI * 1.5); ctx.stroke();
		ctx.restore();
	});

	// Boom Chain: white balls on the floor, a chain of bursts going off.
	make('boom-chain', function (ctx) {
		ctx.fillStyle = lin(ctx, 0, 0, 0, S, ['#7ccff5', '#bfe9fb']);
		ctx.fillRect(0, 0, S, 92);
		ctx.fillStyle = lin(ctx, 0, 92, 0, S, ['#7fc35a', '#4f9a35']);
		ctx.fillRect(0, 92, S, S - 92);
		// floor lines in perspective
		ctx.strokeStyle = 'rgba(255,255,255,0.18)'; ctx.lineWidth = 2;
		for (let i = -4; i <= 4; i++) { ctx.beginPath(); ctx.moveTo(128 + i * 20, 92); ctx.lineTo(128 + i * 70, S); ctx.stroke(); }
		const ball = (x, y, r) => {
			ellipse(ctx, x, y + r * 0.9, r * 0.9, r * 0.28, 'rgba(0,0,0,0.22)');
			circle(ctx, x, y, r, '#ffffff');
			circle(ctx, x - r * 0.3, y - r * 0.3, r * 0.3, 'rgba(255,255,255,0.9)');
			ctx.strokeStyle = 'rgba(40,60,90,0.25)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, r - 1, 0, Math.PI * 2); ctx.stroke();
		};
		const boom = (x, y, r) => {
			ctx.save(); ctx.translate(x, y);
			ctx.beginPath();
			for (let i = 0; i < 16; i++) { const a = i * Math.PI / 8, rr = i % 2 ? r * 0.62 : r; ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); }
			ctx.closePath(); ctx.fillStyle = '#ff5a1f'; ctx.fill();
			ctx.beginPath();
			for (let i = 0; i < 16; i++) { const a = i * Math.PI / 8 + 0.2, rr = i % 2 ? r * 0.4 : r * 0.7; ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); }
			ctx.closePath(); ctx.fillStyle = '#ffd23a'; ctx.fill();
			circle(ctx, 0, 0, r * 0.22, '#fff6c8');
			ctx.restore();
		};
		const ring = (x, y, r) => { ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 4; ctx.beginPath(); ctx.ellipse(x, y, r, r * 0.45, 0, 0, Math.PI * 2); ctx.stroke(); };
		// back row first
		ball(40, 116, 13); ball(214, 112, 12); ball(176, 128, 14);
		ring(96, 150, 50);
		boom(96, 134, 40);
		ball(30, 196, 20);
		boom(168, 176, 28);
		ring(168, 192, 34);
		ball(214, 222, 22);
		boom(120, 222, 20);
		ball(66, 240, 18);
	});
	return out;
});

for (const [name, url] of Object.entries(icons)) {
	const file = path.join(PROJECT, 'assets/icons', name + '.png');
	fs.writeFileSync(file, Buffer.from(url.split(',')[1], 'base64'));
	console.log('wrote', path.relative(PROJECT, file));
}
await b.close();
