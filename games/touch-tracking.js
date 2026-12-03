/*
 * Touch & Track: a performance demo of the box's input, live. No show, no
 * players to pick: it just runs.
 *
 * Tracking (IGB.players):
 *   - on every wall, each player is a column of light where they stand along
 *     it, brighter and wider the nearer they are, with a glowing head at
 *     their height, a fading trail, and how far they are from that wall
 *   - a top-down map of the room at the top of the front wall: everyone's
 *     spot, trail and the way they face
 *   - JUMP / SQUAT pop up when someone's height leaves their usual
 *   - a small ring where they're looking, when the hats send rotation
 *
 * Touches (pointer events on the walls: the box's touches, the simulator's
 * clicks, a mouse):
 *   - a burst where each touch lands, a pulsing core and crosshair while it's
 *     held, its drag trail, rings as it lifts, and a blip on the map
 *   - each touch takes the colour of the player nearest it, joined to them
 *     by a line (white if no one is tracked)
 *
 * Under the map: players tracked, tracking updates a second, touches so far
 * and touches held now.
 */
IGB.register('touch-tracking', function TouchTracking(stage) {

	const self = this;
	const { W, H, WIDTH } = IGB;
	const P = IGB.players;
	const TAU = Math.PI * 2;
	const ROOM_M = 3.6;   // the room's width in metres (tracking -1..1)
	const WALL = ['LEFT', 'FRONT', 'RIGHT'];
	const MAP = { x: W * 1.5, y: 270, s: 200 };   // the map: centre and half-size
	const TRAIL_S = 1.6;   // seconds of trail

	const colourOf = (i) => PLAYER_COLORS[i % PLAYER_COLORS.length];

	// along each wall (0 at its left edge as you face it) and distance from it
	const along = (p, w) => [p.pz, p.px, 1 - p.pz][w];
	const away = (p, w) => [p.px, 1 - p.pz, 1 - p.px][w];

	/* ---------- what we remember ---------- */

	const track = [];   // per player slot: { trail: [{t, X, Z, py}], base, pops: [] }
	const touches = new Map();   // pointerId -> touch
	const done = [];    // lifted touches, still rippling out
	const bursts = [];  // touch-downs, bursting
	const blips = [];   // touches on the map
	let count = 0;
	let now = 0, last = 0;
	const updates = []; // times the tracking changed
	let sig = '';

	const tracked = () => P.list.map((p, i) => ({ p, i })).filter(({ p }) => p && p.X !== undefined && p.walls && (p.X || p.Y || p.Z));   // (a slot never filled sits at exactly 0, 0, 0)

	/* ---------- touches ---------- */

	function toWorld(e) {
		const r = stage.$el[0].getBoundingClientRect(), sc = IGB.scale;
		return { x: (e.clientX - r.left) / sc, y: (e.clientY - r.top) / sc };
	}

	// the player nearest a spot on a wall (in the room, by where they'd stand), or -1
	function nearest(x, y) {
		const w = Math.max(0, Math.min(2, Math.floor(x / W))), u = x / W - w;
		// that spot on the floor plan, in tracking units
		const spot = w === 0 ? { X: -1, Z: u * 2 - 1 } : w === 1 ? { X: u * 2 - 1, Z: 1 } : { X: 1, Z: 1 - u * 2 };
		let best = -1, bd = Infinity;
		for (const { p, i } of tracked()) {
			const d = Math.hypot(p.X - spot.X, p.Z - spot.Z);
			if (d < bd) { bd = d; best = i; }
		}
		return best;
	}

	function down(e) {
		const { x, y } = toWorld(e);
		if (x < 0 || x > WIDTH || y < 0 || y > H) return;
		if (touches.has(e.pointerId)) up(e);
		const t = { id: e.pointerId, x, y, x0: x, y0: y, t0: now, player: nearest(x, y), trail: [{ x, y, t: now }] };
		touches.set(e.pointerId, t);
		count++;
		bursts.push({ x, y, t0: now, player: t.player });
		blips.push({ wall: Math.floor(x / W), u: x / W - Math.floor(x / W), t0: now, player: t.player });
	}
	function move(e) {
		const t = touches.get(e.pointerId);
		if (!t) return;
		const { x, y } = toWorld(e);
		t.x = x; t.y = y;
		t.trail.push({ x, y, t: now });
	}
	function up(e) {
		const t = touches.get(e.pointerId);
		if (!t) return;
		touches.delete(e.pointerId);
		t.t1 = now;
		done.push(t);
	}

	const opts = { capture: true, passive: true };
	window.addEventListener('pointerdown', down, opts);
	window.addEventListener('pointermove', move, opts);
	window.addEventListener('pointerup', up, opts);
	window.addEventListener('pointercancel', up, opts);
	stage.own(() => {
		window.removeEventListener('pointerdown', down, opts);
		window.removeEventListener('pointermove', move, opts);
		window.removeEventListener('pointerup', up, opts);
		window.removeEventListener('pointercancel', up, opts);
	});

	/* ---------- drawing helpers ---------- */

	function text(ctx, s, x, y, size, fill, o = {}) {
		ctx.save();
		ctx.font = `${o.weight || 500} ${size}px ${o.mono ? '"Share Tech Mono", monospace' : 'Lexend, sans-serif'}`;
		ctx.textAlign = o.align || 'center';
		ctx.textBaseline = 'middle';
		if (o.glow) { ctx.shadowColor = o.glow; ctx.shadowBlur = o.blur || 16; }
		ctx.fillStyle = fill;
		ctx.fillText(s, x, y);
		ctx.restore();
	}

	function glowDot(ctx, x, y, r, colour, alpha = 1) {
		ctx.save();
		ctx.globalAlpha = alpha;
		const g = ctx.createRadialGradient(x, y, 0, x, y, r * 2.4);
		g.addColorStop(0, colour);
		g.addColorStop(0.35, colour);
		g.addColorStop(1, 'rgba(0,0,0,0)');
		ctx.globalCompositeOperation = 'lighter';
		ctx.fillStyle = g;
		ctx.beginPath(); ctx.arc(x, y, r * 2.4, 0, TAU); ctx.fill();
		ctx.globalCompositeOperation = 'source-over';
		ctx.fillStyle = 'white';
		ctx.globalAlpha = alpha * 0.9;
		ctx.beginPath(); ctx.arc(x, y, r * 0.38, 0, TAU); ctx.fill();
		ctx.restore();
	}

	function ring(ctx, x, y, r, colour, alpha, width) {
		ctx.save();
		ctx.globalAlpha = Math.max(0, alpha);
		ctx.strokeStyle = colour;
		ctx.lineWidth = width;
		ctx.shadowColor = colour;
		ctx.shadowBlur = 20;
		ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.stroke();
		ctx.restore();
	}

	/* ---------- the frame ---------- */

	function background(ctx) {
		ctx.fillStyle = '#070a12';
		ctx.fillRect(0, 0, WIDTH, H);
		// the floor line glow
		const g = ctx.createLinearGradient(0, H - 140, 0, H);
		g.addColorStop(0, 'rgba(60,90,160,0)');
		g.addColorStop(1, 'rgba(60,90,160,0.22)');
		ctx.fillStyle = g;
		ctx.fillRect(0, H - 140, WIDTH, 140);
		ctx.strokeStyle = 'rgba(255,255,255,0.045)';
		ctx.lineWidth = 2;
		for (let x = 0; x <= WIDTH; x += W / 10) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
		for (let y = 0; y <= H; y += H / 6.25) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(WIDTH, y); ctx.stroke(); }
		for (let w = 0; w < 3; w++) {
			ctx.strokeStyle = 'rgba(255,255,255,0.18)';
			ctx.beginPath(); ctx.moveTo(w * W, 0); ctx.lineTo(w * W, H); ctx.stroke();
			if (w !== 1) text(ctx, WALL[w], w * W + W / 2, 56, 34, 'rgba(255,255,255,0.28)', { weight: 600 });
		}
	}

	function stepTracking(list) {
		// how often the tracking changes
		const s = list.map(({ p }) => p.X.toFixed(4) + p.Y.toFixed(4) + p.Z.toFixed(4)).join('|');
		if (s !== sig) { sig = s; updates.push(now); }
		while (updates.length && updates[0] < now - 1) updates.shift();

		for (const { p, i } of list) {
			const k = track[i] || (track[i] = { trail: [], base: p.Y, pops: [], state: '' });
			const lastPt = k.trail[k.trail.length - 1];
			if (!lastPt || lastPt.X !== p.X || lastPt.Z !== p.Z || lastPt.py !== p.py) k.trail.push({ t: now, X: p.X, Z: p.Z, py: p.py });
			while (k.trail.length && k.trail[0].t < now - TRAIL_S) k.trail.shift();
			// jump / squat: the height against a slow average of it
			const dy = p.Y - k.base;
			const state = dy > 0.14 ? 'JUMP' : dy < -0.18 ? 'SQUAT' : '';
			if (state && state !== k.state) k.pops.push({ word: state + '!', t0: now });
			k.state = state;
			if (!state) k.base += (p.Y - k.base) * Math.min(1, (now - last) * 0.8);
			while (k.pops.length && now - k.pops[0].t0 > 1.2) k.pops.shift();
		}
	}

	function drawPlayers(ctx, list) {
		for (const { p, i } of list) {
			const c = colourOf(i), k = track[i];
			for (let w = 0; w < 3; w++) {
				const a = along(p, w), d = Math.max(0, Math.min(1, away(p, w)));
				const near = 1 - d;
				const x = (w + a) * W, hy = p.py * H;
				if (a < -0.05 || a > 1.05) continue;

				ctx.save();
				ctx.beginPath(); ctx.rect(w * W, 0, W, H); ctx.clip();

				// the column of light, floor to head
				const half = 30 + near * near * 110;
				const g = ctx.createLinearGradient(x - half, 0, x + half, 0);
				g.addColorStop(0, 'rgba(0,0,0,0)');
				g.addColorStop(0.5, c);
				g.addColorStop(1, 'rgba(0,0,0,0)');
				ctx.globalCompositeOperation = 'lighter';
				ctx.globalAlpha = 0.06 + near * near * 0.32;
				ctx.fillStyle = g;
				ctx.fillRect(x - half, hy, half * 2, H - hy);
				// the spot on the floor
				ctx.globalAlpha = 0.25 + near * 0.5;
				ctx.beginPath(); ctx.ellipse(x, H - 30, half * 1.2, 14 + near * 10, 0, 0, TAU); ctx.fill();
				ctx.globalCompositeOperation = 'source-over';
				ctx.globalAlpha = 1;

				// the trail of their head along this wall
				const tr = k.trail;
				if (tr.length > 1) {
					ctx.lineCap = 'round';
					ctx.lineJoin = 'round';
					for (let j = 1; j < tr.length; j++) {
						const f = 1 - (now - tr[j].t) / TRAIL_S;
						const q0 = { X: tr[j - 1].X, Z: tr[j - 1].Z }, q1 = { X: tr[j].X, Z: tr[j].Z };
						const a0 = [(q0.Z + 1) / 2, (q0.X + 1) / 2, 1 - (q0.Z + 1) / 2][w], a1 = [(q1.Z + 1) / 2, (q1.X + 1) / 2, 1 - (q1.Z + 1) / 2][w];
						ctx.strokeStyle = c;
						ctx.globalAlpha = Math.max(0, f) * (0.25 + near * 0.6);
						ctx.lineWidth = 4 + f * near * 10;
						ctx.beginPath();
						ctx.moveTo((w + a0) * W, tr[j - 1].py * H);
						ctx.lineTo((w + a1) * W, tr[j].py * H);
						ctx.stroke();
					}
					ctx.globalAlpha = 1;
				}

				// the head
				const r = 14 + near * near * 30;
				glowDot(ctx, x, hy, r, c, 0.45 + near * 0.55);
				// name and distance
				const la = 0.35 + near * 0.65;
				text(ctx, 'P' + (i + 1), x, hy - r - 34, 26 + near * 14, `rgba(255,255,255,${la})`, { weight: 700, glow: c });
				text(ctx, (d * ROOM_M).toFixed(1) + ' m', x, H - 70, 20 + near * 8, `rgba(255,255,255,${la * 0.8})`, { mono: true });

				// jump / squat
				for (const pop of k.pops) {
					const f = (now - pop.t0) / 1.2;
					ctx.globalAlpha = Math.max(0, 1 - f * f);
					text(ctx, pop.word, x, hy - r - 80 - f * 60, 34 + near * 20, 'white', { weight: 800, glow: c, blur: 24 });
					ctx.globalAlpha = 1;
				}
				ctx.restore();
			}
			// where they're looking
			if (p.gaze) {
				ring(ctx, p.gaze.at.x, p.gaze.at.y, 22, c, 0.8, 4);
				text(ctx, 'P' + (i + 1), p.gaze.at.x, p.gaze.at.y, 16, c, { weight: 700 });
			}
		}
	}

	function drawTouches(ctx, list) {
		const head = (player, x) => {
			const e = list.find((o) => o.i === player);
			if (!e) return null;
			const w = Math.max(0, Math.min(2, Math.floor(x / W)));
			return { x: (w + along(e.p, w)) * W, y: e.p.py * H };
		};

		// bursts where touches land
		for (let j = bursts.length - 1; j >= 0; j--) {
			const b = bursts[j], f = (now - b.t0) / 0.6;
			if (f > 1) { bursts.splice(j, 1); continue; }
			const c = b.player >= 0 ? colourOf(b.player) : 'white';
			ring(ctx, b.x, b.y, 30 + f * 150, c, 1 - f, 10 * (1 - f) + 2);
			ctx.save();
			ctx.globalAlpha = (1 - f) * 0.8;
			ctx.strokeStyle = 'white';
			ctx.lineWidth = 4;
			for (let s = 0; s < 8; s++) {
				const an = s / 8 * TAU, r0 = 40 + f * 90, r1 = 60 + f * 150;
				ctx.beginPath(); ctx.moveTo(b.x + Math.cos(an) * r0, b.y + Math.sin(an) * r0); ctx.lineTo(b.x + Math.cos(an) * r1, b.y + Math.sin(an) * r1); ctx.stroke();
			}
			ctx.restore();
		}

		// lifted touches: rings going out, their trail fading
		for (let j = done.length - 1; j >= 0; j--) {
			const t = done[j], f = (now - t.t1) / 0.9;
			if (f > 1) { done.splice(j, 1); continue; }
			const c = t.player >= 0 ? colourOf(t.player) : 'white';
			for (let n = 0; n < 3; n++) {
				const g = f - n * 0.12;
				if (g > 0) ring(ctx, t.x, t.y, 24 + g * 110, c, (1 - g) * 0.9, 5);
			}
			drawTrail(ctx, t, c, 1 - f);
		}

		// held touches
		for (const t of touches.values()) {
			const c = t.player >= 0 ? colourOf(t.player) : 'white';
			const w = Math.max(0, Math.min(2, Math.floor(t.x / W)));
			const held = now - t.t0;
			ctx.save();
			// the crosshair across that wall
			ctx.beginPath(); ctx.rect(w * W, 0, W, H); ctx.clip();
			ctx.strokeStyle = c;
			ctx.globalAlpha = 0.35;
			ctx.lineWidth = 2;
			ctx.setLineDash([10, 10]);
			ctx.beginPath(); ctx.moveTo(w * W, t.y); ctx.lineTo(w * W + W, t.y); ctx.moveTo(t.x, 0); ctx.lineTo(t.x, H); ctx.stroke();
			ctx.setLineDash([]);
			// a line to whoever it belongs to
			const h = head(t.player, t.x);
			if (h) {
				ctx.globalAlpha = 0.6;
				ctx.lineWidth = 3;
				ctx.beginPath(); ctx.moveTo(h.x, h.y); ctx.lineTo(t.x, t.y); ctx.stroke();
			}
			ctx.restore();
			drawTrail(ctx, t, c, 1);
			const pulse = 1 + 0.12 * Math.sin(held * 10);
			glowDot(ctx, t.x, t.y, 34 * pulse, c, 1);
			ring(ctx, t.x, t.y, 64 * pulse, c, 0.9, 5);
			// a ring filling round it as it's held
			ctx.save();
			ctx.strokeStyle = 'white';
			ctx.lineWidth = 6;
			ctx.lineCap = 'round';
			ctx.beginPath(); ctx.arc(t.x, t.y, 80, -Math.PI / 2, -Math.PI / 2 + Math.min(1, held / 1.5) * TAU); ctx.stroke();
			ctx.restore();
			const u = (t.x / W - w) * 2 - 1, v = 1 - t.y / H * 2;
			text(ctx, `${WALL[w][0]} ${u.toFixed(2)}, ${v.toFixed(2)}  ${held.toFixed(1)}s`, t.x, t.y + 112, 22, 'white', { mono: true, glow: 'black' });
		}
	}

	function drawTrail(ctx, t, c, alpha) {
		if (t.trail.length < 2) return;
		ctx.save();
		ctx.strokeStyle = c;
		ctx.globalAlpha = alpha * 0.8;
		ctx.lineWidth = 10;
		ctx.lineCap = 'round';
		ctx.lineJoin = 'round';
		ctx.shadowColor = c;
		ctx.shadowBlur = 16;
		ctx.beginPath();
		t.trail.forEach((q, j) => (j ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
		ctx.stroke();
		ctx.restore();
	}

	// the room from above: the back of the room at the bottom, the front wall at the top
	function drawMap(ctx, list) {
		const { x: cx, y: cy, s } = MAP;
		const mx = (X) => cx + X * s, my = (Z) => cy - Z * s;
		ctx.save();
		ctx.fillStyle = 'rgba(10,16,30,0.6)';
		ctx.strokeStyle = 'rgba(255,255,255,0.12)';
		ctx.lineWidth = 2;
		ctx.fillRect(cx - s, cy - s, s * 2, s * 2);
		for (let n = 1; n < 4; n++) {
			ctx.beginPath(); ctx.moveTo(cx - s + n * s / 2, cy - s); ctx.lineTo(cx - s + n * s / 2, cy + s); ctx.stroke();
			ctx.beginPath(); ctx.moveTo(cx - s, cy - s + n * s / 2); ctx.lineTo(cx + s, cy - s + n * s / 2); ctx.stroke();
		}
		// the three walls, bright; the back open
		ctx.strokeStyle = 'rgba(255,255,255,0.7)';
		ctx.lineWidth = 6;
		ctx.beginPath(); ctx.moveTo(cx - s, cy + s); ctx.lineTo(cx - s, cy - s); ctx.lineTo(cx + s, cy - s); ctx.lineTo(cx + s, cy + s); ctx.stroke();
		ctx.restore();
		text(ctx, 'FRONT', cx, cy - s - 24, 22, 'rgba(255,255,255,0.5)', { weight: 600 });
		text(ctx, 'LEFT', cx - s - 26, cy, 22, 'rgba(255,255,255,0.5)', { weight: 600 });
		text(ctx, 'RIGHT', cx + s + 32, cy, 22, 'rgba(255,255,255,0.5)', { weight: 600 });

		// touches, as blips on the walls
		for (let j = blips.length - 1; j >= 0; j--) {
			const b = blips[j], f = (now - b.t0) / 1;
			if (f > 1) { blips.splice(j, 1); continue; }
			const X = b.wall === 0 ? -1 : b.wall === 1 ? b.u * 2 - 1 : 1;
			const Z = b.wall === 0 ? b.u * 2 - 1 : b.wall === 1 ? 1 : 1 - b.u * 2;
			ring(ctx, mx(X), my(Z), 8 + f * 40, b.player >= 0 ? colourOf(b.player) : 'white', 1 - f, 4);
		}

		for (const { p, i } of list) {
			const c = colourOf(i), tr = track[i].trail;
			ctx.save();
			ctx.strokeStyle = c;
			ctx.lineCap = 'round';
			for (let j = 1; j < tr.length; j++) {
				ctx.globalAlpha = Math.max(0, 1 - (now - tr[j].t) / TRAIL_S) * 0.8;
				ctx.lineWidth = 5;
				ctx.beginPath(); ctx.moveTo(mx(tr[j - 1].X), my(tr[j - 1].Z)); ctx.lineTo(mx(tr[j].X), my(tr[j].Z)); ctx.stroke();
			}
			ctx.restore();
			const x = mx(p.X), y = my(p.Z);
			// the way they face
			if (p.look) {
				const l = Math.hypot(p.look.x, p.look.z) || 1;
				ctx.save();
				ctx.fillStyle = c;
				ctx.globalAlpha = 0.35;
				const an = Math.atan2(-p.look.z / l, p.look.x / l);
				ctx.beginPath(); ctx.moveTo(x, y); ctx.arc(x, y, 70, an - 0.4, an + 0.4); ctx.closePath(); ctx.fill();
				ctx.restore();
			}
			glowDot(ctx, x, y, 16, c, 1);
			text(ctx, 'P' + (i + 1), x, y - 34, 20, 'white', { weight: 700, glow: c });
		}
		if (!list.length) text(ctx, 'NO ONE TRACKED', cx, cy, 26, 'rgba(255,255,255,0.4)', { weight: 600 });

		// the numbers
		const hz = updates.length;
		const stats = [['TRACKED', list.length], ['UPDATES/S', hz], ['TOUCHES', count], ['HELD', touches.size]];
		stats.forEach(([label, v], n) => {
			const x = cx - s + (n + 0.5) * (s * 2 / stats.length);
			text(ctx, String(v), x, cy + s + 56, 46, 'white', { mono: true, glow: 'rgba(120,180,255,0.8)' });
			text(ctx, label, x, cy + s + 98, 18, 'rgba(255,255,255,0.5)', { weight: 600 });
		});
		text(ctx, 'TOUCH & TRACK', cx, H - 120, 30, 'rgba(255,255,255,0.35)', { weight: 700 });
	}

	self.draw = function (ctx, time) {
		now = (time || performance.now()) / 1000;
		if (!last) last = now;
		const list = tracked();
		stepTracking(list);
		background(ctx);
		drawMap(ctx, list);
		drawPlayers(ctx, list);
		drawTouches(ctx, list);
		last = now;
	};

	self.fini = function () {};
});
