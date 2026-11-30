/*
 * Dream Catcher (10 minutes)
 *
 * A cute village at night. Everyone in it is asleep, and their dreams drift
 * up out of the cottages and hang glowing over the lanes. Catch them by
 * walking past: each one you catch follows you, like a snake's tail.
 *
 *   dreams       walk past one to catch it; it joins the end of your tail
 *   hourglasses  walk up to one to pour your whole tail in and bank it. The
 *                longer the tail, the bigger the bonus (CHAIN x1.5, x2, x3).
 *                The dream-glow fills the bottom bulb in each banker's colour
 *   stealing     run through someone else's tail: it's cut there, and every
 *                dream behind the cut is yours
 *   houses       you can't walk through the houses, hedges or trees: walk into
 *                one and your catcher stops at it and slides along it while you
 *                go on without it (a dotted line joins you): come back round
 *   bridges      the front wall is Moonlight Square, where the hourglasses
 *                are. A bridge from its front-left corner leads into Willow
 *                Lane, on the left wall; one from its front-right corner into
 *                Bramble Row, on the right. They're full of cottages, so full of dreams, but
 *                they've no hourglass: bring the dreams home across a bridge
 *   showers      every so often one village has a DREAM SHOWER
 *
 * At the end the hourglasses flip over, the sun comes up, the lights go out,
 * the villagers wake and step outside, and the birds come.
 *
 * Drawn in 3D (three.js), after Temple of Coins: each wall shows one village,
 * mostly top-down through a camera pitched 60 degrees. The floor maps 1:1 to
 * the village you're in (px across, pz from the front wall), with the same
 * forgiving EDGE by each wall, except that each village finishes level with
 * the front of its bridge landings (rows 0 and 1 are forest), so the room's
 * front-to-back maps onto rows 2 to 15. The three villages are separate
 * clearings in one forest; you're
 * in one at a time. Each bridge lands two squares in from both the front
 * and the side wall, in the front-left (or front-right) corner of the room:
 * stand on the landing and your catcher crosses into that side wall's
 * village at the very same spot on the floor. It's the same spot seen from
 * both walls, near the seam and clear of the top of each picture: upper
 * left of the square on the front wall, upper right of Willow Lane on the
 * left wall (upper left of Bramble Row on the right), each bridge's deck
 * running toward the seam. Step on and your catcher dashes off along the
 * bridge, tail streaming, and dashes in along the next village's bridge to
 * where you stand. Step off the landing, then back on, to cross back. Seen from a side wall, that
 * village's columns run along the wall (left wall: pz from its left edge;
 * right wall: 1 - pz) and its rows run out from it (nearest the wall is the
 * top of the picture): the room's own axes, seen from that side.
 *
 * Input: px / pz only (pz is 1 at the front wall).
 */
import * as THREE from '../lib/three/three.module.min.js';
import { createWallComposer, canvasTexture, environmentFromShader, toScreen } from '../lib/three/walls.js';
import { mergeGeometries } from '../lib/three/addons/utils/BufferGeometryUtils.js';

IGB.register('dream-catcher', function DreamCatcher(stage, playersMeta) {

	const self = this;
	const { W, H } = IGB;
	const WIDTH = IGB.WIDTH || W * 3;
	const art = IGB.art;
	const SECONDS = 600;
	const TITLE_FONT = 'Knewave';
	const FONT = 'Lexend';
	const INK = '#0c0a24';
	const MOON = '#ffe9a8';
	const LILAC = '#d6b8ff';

	/* ---------- tuning ---------- */

	const N = 16;                 // a village is N x N squares
	const SIZE = 12;              // world units across (the whole room)
	const CS = SIZE / N;
	const HALF = SIZE / 2;
	const EDGE = 0.12;            // this much of the room by each side wall is already the village's edge
	const EDGE_Z = 0.24;          // ...and by the front and back
	const Z0 = 2;                 // the villages start at this row: rows 0 and 1, in front of the bridges, are forest
	const ZF = -HALF + Z0 * CS;   // ...so this is a village's front edge, level with the front of the bridge landings
	const RUN = 0.4;              // seconds to run each half of a bridge (off one, onto the next)
	const LX = 40;                // how far apart the villages' islands are (the cameras never see each other's)
	const R = 0.2;                // a catcher's radius (for the cottages)
	const BONK_GRACE = 0.15;      // seconds against a cottage before it counts (tracking jitters)
	const DIZZY = 1.4;            // seconds dizzy after a bump
	const PICK_R = 0.44;          // how near a dream to catch it
	const CUT_R = 0.3;            // how near another's tail to cut it
	const CUT_SAFE = 1.2;         // seconds a cut tail can't be cut again
	const BANK_R = 1.1;           // how near an hourglass to bank
	const SEG = 0.44;             // the spacing of a tail (room for each little cloud)
	const DREAM = 10, SWEET = 30; // what a dream is worth, and a golden sweet dream
	const SWEET_CHANCE = 0.12;
	const DREAM_EVERY = 9;        // seconds between a cottage's dreams (on average)
	const SHOWER_EVERY = 70;      // a dream shower this often
	const SHOWER_LEN = 14;
	const CHAINS = [[15, 3], [10, 2], [5, 1.5]];   // tail length: bonus multiplier

	/* ---------- the villages ---------- */
	// H a terrace house (one square: a row of them is a terrace)   Gg/gg an hourglass (2 x 2)
	// # hedge   T tree   L lamp post   , flowers   B bridge landing (step on to cross)   b the bridge's deck over the island
	// ~ forest (rows 0 and 1, in front of the bridges: the villages finish level with them)
	// Columns run left to right across the room; row 0 is by the front wall.

	const MAPS = [
		{ name: 'WILLOW LANE', short: 'WILLOW', map: [
			'~~~~~~~~~~~~~~~~',
			'~~~~~~~~~~~~~~~~',
			'  BB            ',
			'  BB            ',
			'      L     L   ',
			'H     HH    HH  ',
			'H     HH    HH  ',
			'H  ,  HH    HH  ',
			'                ',
			'H     HH    HH  ',
			'H     HH    HH  ',
			'H  T  HH  T HH  ',
			'H     HH    HH  ',
			'                ',
			' HHHH   HHHH   ,',
			'      ,         ',
		] },
		{ name: 'MOONLIGHT SQUARE', short: 'SQUARE', map: [
			'~~~~~~~~~~~~~~~~',
			'~~~~~~~~~~~~~~~~',
			'bbBB   L    BBbb',
			'bbBB   Gg   BBbb',
			'       gg       ',
			' L  HHHHHHHH  L ',
			'                ',
			' HHH        HHH ',
			' H    T  T    H ',
			' H  ,      ,  H ',
			' HHH        HHH ',
			'       Gg       ',
			'  L    gg    L  ',
			' HHHHH    HHHHH ',
			'                ',
			'  ,    ,,    ,  ',
		] },
		{ name: 'BRAMBLE ROW', short: 'BRAMBLE', map: [
			'~~~~~~~~~~~~~~~~',
			'~~~~~~~~~~~~~~~~',
			'            BB  ',
			'   L        BB  ',
			'                ',
			'  HH      HH   H',
			'  HH      HH   H',
			'  HH  L   HH   H',
			'  HH  HH  HH   H',
			'      HH       H',
			' ,    HH    ,  H',
			'      HH        ',
			'  T          T  ',
			'  HHHHH  HHHHH  ',
			'                ',
			'    ,   ,   ,   ',
		] },
	];
	const FRONT = 1;

	const ROOFS = [0xc8553d, 0x3d6fb6, 0x7a4fa8, 0x3e8f6b, 0xd99a3a, 0xb84a7a];
	const WALLS = [0xf3e6cc, 0xf2d4d0, 0xd6e2f0, 0xe8f0d4];
	const DREAM_COLS = ['#d6b8ff', '#ffb8e0', '#9ee8ff', '#a8ffd0', '#ffd0a8', '#c0c8ff'];
	const DREAM_EMOJI = ['🦄', '🍰', '🌈', '🐱', '🎈', '🍭', '🚀', '🐶', '🏰', '🍕', '🦋', '🐳', '🎠', '🧁', '🐰', '🍩', '🌻', '🐢'];
	const SWEET_EMOJI = ['👑', '💖', '🌟'];
	const PYJAMAS = [0x9ec5ff, 0xffb3c7, 0xb8f0c0, 0xfff0a0, 0xd0b0ff];
	const SKIN = [0xf6d0b0, 0xe0a980, 0xb87a54, 0x8a5636, 0xffe0c8];

	const SKY = {
		night: { top: '#050820', hor: '#1c2558' },
		dawn: { top: '#3b3f8c', hor: '#ff9a72' },
		day: { top: '#5ab0ff', hor: '#ffe8b8' },
	};

	/* ---------- little helpers ---------- */

	const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
	const lerp = (a, b, k) => a + (b - a) * k;
	const between = (v, a, b) => clamp((v - a) / (b - a), 0, 1);
	const pick = (a) => a[Math.floor(Math.random() * a.length)];
	const rand = (a, b) => a + Math.random() * (b - a);
	const cellX = (c) => -HALF + (c + 0.5) * CS;
	const cellZ = (r) => -HALF + (r + 0.5) * CS;
	const colOf = (x) => clamp(Math.floor((x + HALF) / CS), 0, N - 1);
	const rowOf = (z) => clamp(Math.floor((z + HALF) / CS), 0, N - 1);
	const inGrid = (c, r) => c >= 0 && r >= 0 && c < N && r < N;
	const colour = (n) => (window.PLAYER_COLORS && PLAYER_COLORS[n]) || '#ffffff';
	const easeOut = (k) => 1 - Math.pow(1 - clamp(k, 0, 1), 3);
	const easeInOut = (k) => { k = clamp(k, 0, 1); return k * k * (3 - 2 * k); };
	const mixHex = (a, b, k) => '#' + new THREE.Color(a).lerp(new THREE.Color(b), k).getHexString();
	function skyAt(k) {
		// 0 night, 0.5 dawn, 1 morning
		const a = k < 0.5 ? SKY.night : SKY.dawn, b = k < 0.5 ? SKY.dawn : SKY.day, u = k < 0.5 ? k * 2 : (k - 0.5) * 2;
		return { top: mixHex(a.top, b.top, u), hor: mixHex(a.hor, b.hor, u) };
	}

	/* ---------- state ---------- */

	let count = 0;
	let scores = [];
	let latest = [];
	const cat = [];               // the catchers
	let dreams = [];
	let floaters = [];
	let banner = null;
	let phase = 'off';            // 'tutorial', 'intro', 'play', 'dawn' or 'off'
	let t = 0;
	let dawnT = -1;               // seconds into the morning (-1: still night)
	let shower = { maze: -1, t: 0, next: SHOWER_EVERY * 0.6 };
	const tut = { moved: [], picked: [], banked: [], crossed: [] };

	/* ---------- the show ---------- */

	const show = new Showtime(stage, {
		id: 'dream-catcher',
		seconds: SECONDS,
		players: () => count,
		scores: () => scores,
		music: false,
		theme: { accent: '#b88cff', accent2: '#ff9ad6', gold: MOON, sky: ['#050820', '#1c2558'], glow: 'rgba(184,140,255,0.35)' },
		rivals: ['THE NIGHT OWLS', 'SWEET DREAMERS', 'THE SANDMEN', 'PILLOW FIGHT CLUB', 'THE SNOOZERS', 'MOONBEAMS', 'FORTY WINKS', 'THE NIGHTCAPS'],
		drawAvatar(ctx, n, x, y, scale) { drawCatcher2D(ctx, n, x, y, 130 * scale); },
		menu: { restart: () => resetRound() },
	});

	const everyone = (fn) => count > 0 && cat.every((e, i) => fn(i));
	const enough = (arr) => arr.filter(Boolean).length >= Math.min(count, 3);
	const TUTORIAL = [
		{ caption: 'WALK AROUND: YOU ARE YOUR DREAM CATCHER', min: 2, max: 10, did: () => everyone((i) => tut.moved[i] > 1.5) },
		{ caption: 'WALK PAST THE GLOWING DREAMS TO CATCH THEM', min: 2, max: 25, did: () => enough(tut.picked) },
		{ caption: 'TAKE YOUR TAIL TO AN HOURGLASS TO BANK IT', min: 2, max: 25, did: () => enough(tut.banked) },
		{ caption: 'STAND IN A FRONT CORNER TO CROSS THE BRIDGE THERE', min: 2, max: 25, did: () => enough(tut.crossed) },
		{ caption: 'RUN THROUGH SOMEONE\'S TAIL TO STEAL IT!', min: 3.5, max: 3.5, did: () => true },
		{ caption: 'YOU CAN\'T WALK THROUGH HOUSES: GO ROUND THEM', min: 3.5, max: 3.5, did: () => true },
	];

	show.sequence([
		{ id: 'squad', length: Infinity },
		show.beats.titleDrop(),
		show.beats.clockIntro(),
		show.beats.visors(),
		show.beats.tutorial({
			steps: TUTORIAL,
			enter() {
				phase = 'tutorial';
				tut.moved = []; tut.picked = []; tut.banked = []; tut.crossed = [];
				seedDreams();
			},
			update(dt) { tick(dt); },
		}),
		{
			id: 'intro',
			length: 5.5,
			enter() { phase = 'intro'; resetRound(true); popUp(); },
			update(dt) { tick(dt); },
			draw(ctx, bt) {
				show.onWalls(ctx, function (c) {
					show.slam(c, 'CATCH THE DREAMS.', W / 2, 250, 88, bt - 0.3, { font: TITLE_FONT, exact: true, fill: LILAC });
					show.slam(c, 'BANK THEM IN THE HOURGLASS.', W / 2, 360, 66, bt - 1.1, { font: TITLE_FONT, exact: true, fill: MOON });
					show.slam(c, 'CUT TAILS TO STEAL THEM!', W / 2, 460, 66, bt - 1.9, { font: TITLE_FONT, exact: true, fill: '#ff8ac8' });
				});
			},
		},
		{
			id: 'play',
			length: Infinity,
			enter() {
				if (phase !== 'intro') resetRound(true);
				phase = 'play';
				banner = { title: 'GOODNIGHT, VILLAGE', sub: 'CATCH EVERY DREAM YOU CAN', t: 0 };
			},
			update(dt) {
				tick(dt);
				show.record(t, latest.slice(0, count));
			},
			draw(ctx) { drawBanner(ctx); },
		},
		show.beats.timeUp({ enter() { phase = 'off'; banner = null; } }),
		{
			id: 'dawn',
			length: 12,
			enter() {
				phase = 'dawn';
				dawnT = 0;
				show.camera.wide(0.8);
				startDawn();
			},
			update(dt, bt) {
				show.blackout = 0.96 * (1 - easeOut(bt / 1.4));
				tick(dt);
				if (show.cue(1.6)) { show.fx('whooshLong', 0.6); show.fx('charge', 0.4); }
				if (show.cue(3.0)) show.fx('roundClear', 0.5);
				if (show.cue(5.2)) show.fx('wake', 0.7);
				if (show.cue(6.2)) show.fx('fanfare', 0.5);
				for (const s of [6.6, 7.1, 7.4, 8.2, 8.6, 9.5]) if (show.cue(s)) show.fx('glint', 0.35, 1.6 + Math.random() * 0.8);
			},
			draw(ctx, bt) {
				if (bt > 6) {
					const a = clamp((11.6 - bt) / 0.6, 0, 1);
					show.onWalls(ctx, function (c) {
						show.slam(c, 'GOOD MORNING!', W / 2, 330, 120, bt - 6, { font: TITLE_FONT, exact: true, fill: '#ffd36a', alpha: a });
					});
				}
			},
		},
		show.beats.scores(),
		show.beats.rank(),
		show.beats.team(),
		show.beats.board(),
		show.beats.replay(),
		show.beats.rate(),
		show.beats.end({
			enter() { IGB.complete(scoresToRewards(scores)); },
		}),
	]);

	/* ---------- flow ---------- */

	function initGame(n) {
		count = n;
		scores = new Array(n).fill(0);
		for (let i = 0; i < n; i++) {
			cat.push({
				maze: FRONT, x: 0, z: 0, seen: false, face: 0, walk: 0, path: [], tail: [],
				dizzy: 0, wallT: 0, armed: true, cutSafe: 0, snip: 0, crossT: 0, bankFlash: 0,
			});
			buildCatcher(i);
		}
		seedDreams();
		popUp();
		show.go('title');
	}

	function resetRound(quiet) {
		scores = scores.map(() => 0);
		for (const d of dreams) removeDream(d);
		dreams = [];
		for (const e of cat) { e.tail = []; e.maze = FRONT; e.path = []; e.dizzy = 0; e.armed = true; e.run = null; }
		for (const m of mazes) for (const h of m.hourglasses) h.reset();
		shower = { maze: -1, t: 0, next: SHOWER_EVERY * 0.6 };
		dawnT = -1;
		seedDreams();
		if (!quiet) banner = { title: 'GOODNIGHT, VILLAGE', sub: '', t: 0 };
	}

	// a few dreams out already, so nobody waits
	function seedDreams() {
		for (const m of mazes) for (const h of m.cottages) if (Math.random() < 7 / m.cottages.length) spawnDream(m, h, true);
	}

	/* ---------- every tick ---------- */

	function tick(dt) {
		if (show.paused) return;
		t += dt;
		const live = phase === 'tutorial' || phase === 'play';
		if (banner) banner.t += dt;
		if (dawnT >= 0) dawnT += dt;
		stepCatchers(dt, live);
		if (live) stepSpawns(dt);
		stepDreams(dt);
		for (const m of mazes) for (const h of m.hourglasses) h.step(dt);
		for (const f of floaters) f.t += dt;
		floaters = floaters.filter((f) => f.t < 1.6);
	}

	function stepCatchers(dt, live) {
		for (let i = 0; i < count; i++) {
			const e = cat[i];
			const p = latest[i];
			if (!p) { e.seen = false; continue; }
			const span = (v, m) => clamp((v - m) / (1 - m * 2), 0, 1);
			const tx = (span(p.px, EDGE) - 0.5) * SIZE;
			const tz = ZF + (1 - span(p.pz, EDGE_Z)) * (HALF - ZF);   // (pz is 1 at the front wall: the village's front edge, ZF, level with the bridges)
			if (!e.seen) { e.x = tx; e.z = tz; pushOut(mazes[e.maze], e); e.seen = true; e.path = [{ x: e.x, z: e.z }]; }
			let dx, dz;
			if (e.run) {
				// running the bridge: out along this one, then in along the next to where they stand
				const r = e.run;
				r.t += dt;
				let nx, nz;
				if (r.t < RUN) { const u = r.t / RUN; nx = lerp(r.sx, r.ex, u); nz = lerp(r.sz, r.ez, u); }
				else {
					if (!r.over) { r.over = true; arrive(i, r); }
					const u = easeOut((r.t - RUN) / RUN);
					nx = lerp(r.ix, tx, u); nz = lerp(r.iz, tz, u);
					if (r.t >= RUN * 2) e.run = null;
				}
				dx = nx - e.x; dz = nz - e.z;
				e.x = nx; e.z = nz;
			} else {
				// the hotspot follows the player, but can't go through a house, hedge or tree: it
				// stops at the edge and slides along it, drifting away from the player until they
				// come back round
				const k = 1 - Math.exp(-dt * 24);
				let mx = (tx - e.x) * k, mz = (tz - e.z) * k;
				const len = Math.hypot(mx, mz), cap = 7 * dt;
				if (len > cap) { mx *= cap / len; mz *= cap / len; }
				const n = Math.max(1, Math.ceil(Math.hypot(mx, mz) / 0.06));
				const ox = e.x, oz = e.z;
				for (let s = 0; s < n; s++) { e.x += mx / n; e.z += mz / n; pushOut(mazes[e.maze], e); }
				dx = e.x - ox; dz = e.z - oz;
			}
			e.tx = tx; e.tz = tz;
			const step = Math.hypot(dx, dz);
			if (step > 0.004) e.face = Math.atan2(dx, dz);
			e.walk += step * 9;
			tut.moved[i] = (tut.moved[i] || 0) + step;
			// the path the tail follows (newest first)
			const last = e.path[0];
			if (!last || Math.hypot(e.x - last.x, e.z - last.z) > 0.05) e.path.unshift({ x: e.x, z: e.z });
			const keep = Math.ceil(((e.tail.length + 2) * SEG) / 0.05) + 10;
			if (e.path.length > keep) e.path.length = keep;
			e.dizzy = Math.max(0, e.dizzy - dt);
			e.cutSafe = Math.max(0, e.cutSafe - dt);
			e.snip = Math.max(0, e.snip - dt);
			e.crossT = Math.max(0, e.crossT - dt);
			e.bankFlash = Math.max(0, e.bankFlash - dt);
			const m = mazes[e.maze];
			// the bridges
			const c = colOf(e.x), r = rowOf(e.z);
			const to = m.bridgeTo[r][c];
			if (e.run) continue;
			if (to < 0) e.armed = true;
			else if (e.armed && phase !== 'off') { cross(i, to); continue; }
			if (!live) continue;
			// dreams
			for (const d of dreams) {
				if (d.maze !== e.maze || d.owner !== -1 || !d.catchable || d.state === 'pop') continue;
				if (Math.hypot(d.x - e.x, d.z - e.z) < PICK_R) {
					d.owner = i;
					d.state = 'tail';
					e.tail.push(d);
					tut.picked[i] = true;
					show.fx('pop', 0.35, 1 + Math.min(0.9, e.tail.length * 0.05));
					if (d.sweet) float(e.maze, d.x, d.z, 'SWEET DREAM!', MOON, 0.9);
				}
			}
			// cutting someone's tail
			if (e.snip <= 0) {
				for (let j = 0; j < count; j++) {
					const o = cat[j];
					if (j === i || !o.seen || o.run || o.maze !== e.maze || o.cutSafe > 0 || !o.tail.length) continue;
					const k2 = o.tail.findIndex((d) => Math.hypot(d.x - e.x, d.z - e.z) < CUT_R);
					if (k2 < 0) continue;
					const stolen = o.tail.splice(k2);
					for (const d of stolen) d.owner = i;
					e.tail.push(...stolen);
					o.cutSafe = CUT_SAFE;
					o.snip = 1.0;
					e.cutSafe = Math.max(e.cutSafe, 0.6);
					float(e.maze, e.x, e.z, 'SNIP! +' + stolen.length, colour(i), 1.1);
					show.fx('swordSwish', 0.5);
					show.fx('kaching', 0.4);
				}
			}
			// the hourglasses
			if (e.tail.length) for (const h of m.hourglasses) if (Math.hypot(h.x - e.x, h.z - e.z) < BANK_R) { bank(i, h); break; }
		}
	}

	// keep a point (x, z) out of the houses, hedges and trees: pushed out of any it's in or
	// touching, so it slides along their edges
	function pushOut(m, p) {
		for (let pass = 0; pass < 2; pass++) {
			const c0 = colOf(p.x), r0 = rowOf(p.z);
			for (let r = r0 - 1; r <= r0 + 1; r++) {
				for (let c = c0 - 1; c <= c0 + 1; c++) {
					if (!inGrid(c, r) || !m.block[r][c]) continue;
					const half = CS * (m.block[r][c] === 'tree' ? 0.3 : 0.5);
					const cx = cellX(c), cz = cellZ(r);
					const qx = clamp(p.x, cx - half, cx + half), qz = clamp(p.z, cz - half, cz + half);
					const ddx = p.x - qx, ddz = p.z - qz, d = Math.hypot(ddx, ddz);
					if (d >= R) continue;
					if (d > 1e-5) { p.x = qx + ddx / d * R; p.z = qz + ddz / d * R; continue; }
					// (inside it: out by the nearest side)
					const outs = [[cx - half - R - p.x, 0], [cx + half + R - p.x, 0], [0, cz - half - R - p.z], [0, cz + half + R - p.z]];
					outs.sort((a, b) => Math.hypot(a[0], a[1]) - Math.hypot(b[0], b[1]));
					p.x += outs[0][0]; p.z += outs[0][1];
				}
			}
		}
	}

	// onto a bridge: the catcher dashes off along it (their tail streaming behind),
	// and in along the next village's bridge to where they're standing
	function cross(i, to) {
		const e = cat[i];
		const from = e.maze;
		const out = mazes[from].pads.find((p) => p.to === to);
		const into = mazes[to].pads.find((p) => p.to === from);
		float(from, e.x, e.z, '→ ' + mazes[to].name, colour(i), 0.8);
		e.armed = false;
		e.run = { t: 0, to, sx: e.x, sz: e.z, ex: out.ex, ez: out.ez, ix: into.ex, iz: into.ez };
		show.fx('whoosh', 0.5);
	}
	function arrive(i, r) {
		const e = cat[i];
		e.maze = r.to;
		e.x = r.ix; e.z = r.iz;
		e.path = [{ x: e.x, z: e.z }];
		for (const d of e.tail) { d.maze = r.to; d.x = e.x; d.z = e.z; d.y = 0.5; }
		tut.crossed[i] = true;
		show.fx('whoosh', 0.4, 1.3);
		show.fx('glint', 0.4);
	}

	function chainOf(n) {
		for (const [len, k] of CHAINS) if (n >= len) return k;
		return 1;
	}

	function bank(i, h) {
		const e = cat[i];
		const n = e.tail.length;
		const k = chainOf(n);
		const value = Math.round(e.tail.reduce((s, d) => s + d.value, 0) * k);
		scores[i] += value;
		e.tail.forEach(function (d, j) {
			d.state = 'bank';
			d.owner = -2;
			d.t = -j * 0.05;
			d.sx = d.x; d.sy = d.y; d.sz = d.z;
			d.to = h;
		});
		e.tail = [];
		h.add(i, value);
		float(h.maze, h.x, h.z, '+' + value, colour(i), 1.3);
		if (k > 1) float(h.maze, h.x, h.z - 0.5, 'CHAIN ×' + k + '!', MOON, 1.0);
		e.bankFlash = 0.6;
		tut.banked[i] = true;
		show.fx('bonus', 0.5);
		show.fx('glint', 0.6);
	}

	/* ---------- dreams ---------- */

	function stepSpawns(dt) {
		const late = phase === 'play' ? 1 + 0.6 * (1 - show.timeLeft() / SECONDS) : 2.5;
		if (phase === 'play') {
			shower.next -= dt;
			if (shower.maze >= 0) { shower.t -= dt; if (shower.t <= 0) shower.maze = -1; }
			if (shower.next <= 0 && show.timeLeft() > SHOWER_LEN + 5) {
				shower.next = SHOWER_EVERY;
				shower.maze = pick([0, 2, 0, 2, 1]);
				shower.t = SHOWER_LEN;
				banner = { title: 'DREAM SHOWER!', sub: 'IN ' + mazes[shower.maze].name, t: 0 };
				show.fx('roundStart', 0.6);
			}
		}
		for (const m of mazes) {
			const showering = shower.maze === m.idx;
			const cap = showering ? 26 : 14;   // (dreams hanging free in a village at once)
			for (const h of m.cottages) {
				h.next -= dt * late * (showering ? 4 : 1);
				if (h.next > 0) continue;
				h.next = DREAM_EVERY * m.cottages.length / 10 * rand(0.6, 1.4);   // (ten cottages' worth of dreams a village, however many houses)
				const free = dreams.filter((d) => d.maze === m.idx && d.owner === -1).length;
				if (free < cap) spawnDream(m, h);
			}
		}
	}

	function freeSpot(m, h) {
		const busy = (s) => dreams.some((d) => d.maze === m.idx && d.owner === -1 && Math.hypot(d.x - s.x, d.z - s.z) < 0.4);
		const opts = (h ? h.spots : m.spots).filter((s) => !busy(s));
		return opts.length ? pick(opts) : null;
	}

	function spawnDream(m, h, now) {
		const s = freeSpot(m, h);
		if (!s) return null;
		const sweet = Math.random() < SWEET_CHANCE;
		const d = {
			maze: m.idx, owner: -1, state: 'rise', t: now ? 9 : 0, catchable: !!now,
			hx: s.x, hz: s.z, sx: h.x, sy: h.top, sz: h.z, x: now ? s.x : h.x, y: now ? 0.5 : h.top, z: now ? s.z : h.z,
			value: sweet ? SWEET : DREAM, sweet, col: sweet ? '#ffe28a' : pick(DREAM_COLS), emoji: pick(sweet ? SWEET_EMOJI : DREAM_EMOJI), seed: Math.random() * 6,
		};
		d.mesh = makeDreamMesh(d);
		scene.add(d.mesh);
		dreams.push(d);
		return d;
	}

	// back into the air, to settle somewhere else in the village (or fade, if it's full)
	function scatter(d) {
		const m = mazes[d.maze];
		const s = freeSpot(m);
		d.owner = -1;
		d.catchable = false;
		if (!s || dawnT >= 0) { d.state = 'pop'; d.t = 0; return; }
		d.state = 'scatter';
		d.t = 0;
		d.sx = d.x; d.sy = d.y; d.sz = d.z;
		d.hx = s.x; d.hz = s.z;
	}

	function removeDream(d) { scene.remove(d.mesh); if (d.mesh.userData.dispose) d.mesh.userData.dispose(); }

	function stepDreams(dt) {
		// where each tail's dreams belong: back along their catcher's path
		for (let i = 0; i < count; i++) {
			const e = cat[i];
			if (!e.tail.length) continue;
			let want = SEG, acc = 0, k = 0;
			let prev = { x: e.x, z: e.z };
			const targets = [];
			for (let j = 0; j < e.path.length && k < e.tail.length; j++) {
				const p = e.path[j];
				const seg = Math.hypot(p.x - prev.x, p.z - prev.z);
				while (k < e.tail.length && acc + seg >= want) {
					const u = seg ? (want - acc) / seg : 0;
					targets.push({ x: lerp(prev.x, p.x, u), z: lerp(prev.z, p.z, u) });
					k++;
					want += SEG;
				}
				acc += seg;
				prev = p;
			}
			while (targets.length < e.tail.length) targets.push(targets.length ? targets[targets.length - 1] : { x: e.x, z: e.z });
			e.tail.forEach(function (d, j) {
				const f = 1 - Math.exp(-dt * 12);
				d.x = lerp(d.x, targets[j].x, f);
				d.z = lerp(d.z, targets[j].z, f);
				d.y = lerp(d.y, 0.48 + Math.sin(t * 3 + j * 0.6) * 0.05, f);
			});
		}
		for (const d of dreams) {
			d.t += dt;
			if (d.state === 'rise') {
				// up out of the roof, over, and down to hang above the lane
				const k = easeInOut(d.t / 1.8);
				d.x = lerp(d.sx, d.hx, k);
				d.z = lerp(d.sz, d.hz, k);
				d.y = lerp(d.sy, 0.5, k) + Math.sin(k * Math.PI) * 1.0;
				if (d.t > 1.0) d.catchable = true;
				if (d.t > 1.8) d.state = 'float';
			} else if (d.state === 'scatter') {
				const k = easeInOut(d.t / 1.4);
				d.x = lerp(d.sx, d.hx, k);
				d.z = lerp(d.sz, d.hz, k);
				d.y = lerp(d.sy, 0.5, k) + Math.sin(k * Math.PI) * 1.8;
				if (d.t > 1.0) d.catchable = true;
				if (d.t > 1.4) d.state = 'float';
			} else if (d.state === 'float') {
				d.x = d.hx; d.z = d.hz;
				d.y = 0.5 + Math.sin(t * 2 + d.seed) * 0.07;
			} else if (d.state === 'bank') {
				// poured into the hourglass's top
				const k = easeInOut(Math.max(0, d.t) / 0.6);
				d.x = lerp(d.sx, d.to.x, k);
				d.z = lerp(d.sz, d.to.z, k);
				d.y = lerp(d.sy, 2.0, k) + Math.sin(k * Math.PI) * 0.6;
				if (d.t > 0.6) d.dead = true;
			} else if (d.state === 'pop') {
				d.y += dt * 1.2;
				if (d.t > 1.2) d.dead = true;
			}
		}
		for (const d of dreams) if (d.dead) removeDream(d);
		dreams = dreams.filter((d) => !d.dead);
	}

	function float(maze, x, z, text, fill, size = 1) {
		floaters.push({ maze, x, z, text, fill, size, t: 0 });
	}

	/* ---------- the morning ---------- */

	function startDawn() {
		// unbanked dreams fade with the night
		for (const e of cat) {
			if (e.tail.length) float(e.maze, e.x, e.z, 'FADED AWAY…', '#c8c8ff', 0.8);
			for (const d of e.tail) { d.state = 'pop'; d.t = 0; d.owner = -1; d.catchable = false; }
			e.tail = [];
		}
		for (const d of dreams) if (d.state !== 'bank') { d.state = 'pop'; d.t = -Math.random() * 1.5; d.catchable = false; }
		banner = null;
		for (const m of mazes) {
			for (const h of m.hourglasses) h.flipAt = 1.6;
			for (const h of m.cottages) { h.outAt = rand(1.6, 4.2); h.wakeAt = rand(4.6, 6.2); }
			m.lamps.forEach((l) => { l.outAt = rand(2.2, 3.4); });
		}
	}

	/* ---------- 3D ---------- */

	const renderer = new THREE.WebGLRenderer({ antialias: false });
	renderer.toneMapping = THREE.ACESFilmicToneMapping;
	renderer.toneMappingExposure = 1.0;
	renderer.shadowMap.enabled = true;
	renderer.shadowMap.type = THREE.PCFSoftShadowMap;
	$(renderer.domElement).css({ position: 'absolute', left: 0, top: 0, width: WIDTH + 'px', height: H + 'px' }).appendTo(stage.$bg);
	let post = null;
	function resize() {
		const k = Math.min(IGB.scale * IGB.pixelRatio, IGB.maxK);
		renderer.setPixelRatio(1);
		renderer.setSize(Math.round(WIDTH * k), Math.round(H * k), false);
		if (post) post.setSize();
	}
	const unlisten = IGB.onResize(resize);
	resize();

	const scene = new THREE.Scene();
	scene.background = new THREE.Color(SKY.night.top);
	post = createWallComposer(renderer, scene, { strength: 0, radius: 0, threshold: 1, fxaa: true });
	post.bloom.enabled = false;   // (no bloom at all: everything keeps a sharp edge)
	const envTex = environmentFromShader(renderer, `
		vec3 envColor(vec3 d) {
			float up = d.y * 0.5 + 0.5;
			vec3 c = mix(vec3(0.08, 0.08, 0.14), vec3(0.35, 0.42, 0.7), up);
			c += vec3(1.0, 0.8, 0.6) * pow(max(0.0, 1.0 - abs(d.y)), 6.0) * 0.4;
			return c;
		}
	`);
	scene.environment = envTex;
	scene.environmentIntensity = 0.35;

	// the moon (and, in the morning, the sun): one light over all three islands
	const hemi = new THREE.HemisphereLight(0x6f86d6, 0x1a1a30, 0.9);
	scene.add(hemi);
	const moon = new THREE.DirectionalLight(0xbcd0ff, 1.15);
	moon.position.set(0, 16, -7);
	moon.castShadow = true;
	moon.shadow.mapSize.set(4096, 1024);
	Object.assign(moon.shadow.camera, { left: -LX - 9, right: LX + 9, top: 11, bottom: -11, near: 1, far: 50 });
	moon.shadow.bias = -0.0006;
	scene.add(moon);
	scene.add(moon.target);
	const NIGHT_LIGHT = { hemiSky: new THREE.Color(0x6f86d6), hemiGround: new THREE.Color(0x1a1a30), hemi: 0.9, sun: new THREE.Color(0xbcd0ff), sunI: 1.15, pos: new THREE.Vector3(0, 16, -7), env: 0.35, exp: 1.0 };
	const DAY_LIGHT = { hemiSky: new THREE.Color(0xcfe6ff), hemiGround: new THREE.Color(0x6a8a4a), hemi: 1.35, sun: new THREE.Color(0xffd9a8), sunI: 2.6, pos: new THREE.Vector3(0, 9, 14), env: 0.85, exp: 1.08 };
	const DAWN_LIGHT = { hemiSky: new THREE.Color(0xa58ad0), hemiGround: new THREE.Color(0x40304a), hemi: 1.0, sun: new THREE.Color(0xff9a6a), sunI: 1.6, pos: new THREE.Vector3(0, 5, 15), env: 0.5, exp: 1.02 };

	/* textures, painted */

	function noiseFill(c, w, h, base, spread, n, seed) {
		let s = seed;
		const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
		c.fillStyle = base;
		c.fillRect(0, 0, w, h);
		for (let i = 0; i < n; i++) {
			const v = (rnd() - 0.5) * spread;
			c.fillStyle = v > 0 ? `rgba(255,255,230,${v})` : `rgba(0,20,10,${-v})`;
			const r = 1 + rnd() * 3;
			c.fillRect(rnd() * w, rnd() * h, r, r);
		}
	}
	const TEX = {};
	TEX.dot = canvasTexture(64, 64, function (c, w) {
		c.clearRect(0, 0, w, w);
		c.fillStyle = 'white';
		c.beginPath(); c.arc(w / 2, w / 2, w * 0.42, 0, Math.PI * 2); c.fill();
	});
	TEX.soft = canvasTexture(128, 128, function (c, w) {
		const g = c.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
		g.addColorStop(0, 'rgba(255,255,255,1)');
		g.addColorStop(0.4, 'rgba(255,255,255,0.45)');
		g.addColorStop(1, 'rgba(255,255,255,0)');
		c.fillStyle = g;
		c.fillRect(0, 0, w, w);
	});
	TEX.ring = canvasTexture(256, 256, function (c, w) {
		c.clearRect(0, 0, w, w);
		c.strokeStyle = 'white';
		c.lineWidth = 10;
		c.setLineDash([22, 14]);
		c.beginPath(); c.arc(w / 2, w / 2, w * 0.44, 0, Math.PI * 2); c.stroke();
	});
	TEX.bank = canvasTexture(64, 64, function (c, w) {
		noiseFill(c, w, w, '#6a4a2a', 0.2, 300, 3);
	});
	TEX.planks = canvasTexture(256, 256, function (c, w) {
		noiseFill(c, w, w, '#8a5a32', 0.25, 3000, 9);
		c.strokeStyle = 'rgba(40,20,8,0.7)';
		c.lineWidth = 4;
		for (let x = 0; x <= w; x += 32) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, w); c.stroke(); }
	});
	TEX.planks.wrapS = TEX.planks.wrapT = THREE.RepeatWrapping;
	// the island's sides: the edges of a stack of pages (it's a pop-up book)
	TEX.grassSide = canvasTexture(256, 64, function (c, w, h) {
		c.fillStyle = '#efe5cf';
		c.fillRect(0, 0, w, h);
		for (let y = 3; y < h; y += 3) { c.fillStyle = y % 6 ? 'rgba(120,95,60,0.18)' : 'rgba(255,255,255,0.5)'; c.fillRect(0, y, w, 1); }
		c.fillStyle = '#3f7a3a';
		c.fillRect(0, 0, w, 5);
	});
	TEX.grassSide.wrapS = THREE.RepeatWrapping;
	TEX.grassSide.repeat.set(6, 1);

	// a village's ground: grass on a faint grid, and one paving stone a square wherever you can walk (the grid the map is laid out on)
	function groundTexture(m) {
		return canvasTexture(2048, 2048, function (c, w) {
			noiseFill(c, w, w, '#3f7a3a', 0.25, 90000, 17 + m.idx);
			const s = w / N;
			let k = 7 + m.idx * 101;
			const rnd = () => ((k = (k * 1103515245 + 12345) >>> 0) / 4294967296);
			// the grid, faint over the grass, so every square of the floor reads
			c.strokeStyle = 'rgba(10,30,10,0.08)';
			c.lineWidth = 2;
			for (let i = 0; i <= N; i++) {
				c.beginPath(); c.moveTo(i * s, 0); c.lineTo(i * s, w); c.stroke();
				c.beginPath(); c.moveTo(0, i * s); c.lineTo(w, i * s); c.stroke();
			}
			// a paving stone on every square you can walk on: one stone a square, set in dark mortar
			const lane = (ch) => ' LBbGg'.includes(ch);
			for (let r = 0; r < N; r++) for (let q = 0; q < N; q++) {
				if (!lane(m.rows[r][q])) continue;
				c.fillStyle = '#c4ad86';   // (sandy joints, barely darker than the stones)
				c.fillRect(q * s, r * s, s, s);
			}
			const round = (x, y, ww, hh, rr) => {
				c.beginPath();
				c.moveTo(x + rr, y); c.lineTo(x + ww - rr, y); c.quadraticCurveTo(x + ww, y, x + ww, y + rr);
				c.lineTo(x + ww, y + hh - rr); c.quadraticCurveTo(x + ww, y + hh, x + ww - rr, y + hh);
				c.lineTo(x + rr, y + hh); c.quadraticCurveTo(x, y + hh, x, y + hh - rr);
				c.lineTo(x, y + rr); c.quadraticCurveTo(x, y, x + rr, y);
				c.closePath();
			};
			for (let r = 0; r < N; r++) for (let q = 0; q < N; q++) {
				const ch = m.rows[r][q];
				if (!lane(ch)) continue;
				const g = s * 0.03, x = q * s + g, y = r * s + g, ss = s - g * 2, rr = s * 0.13;
				const plaza = ch === 'G' || ch === 'g', landing = ch === 'B';
				const v = (rnd() - 0.5) * 8;
				const base = plaza ? [228, 210, 172] : landing ? [214, 196, 200] : [216, 196, 156];
				c.fillStyle = `rgb(${base[0] + v | 0},${base[1] + v | 0},${base[2] + v * 0.8 | 0})`;
				round(x, y, ss, ss, rr);
				c.fill();
				// lit from the top left: a pale edge there, a dark one bottom right
				c.save();
				round(x, y, ss, ss, rr);
				c.clip();
				c.lineWidth = s * 0.05;
				c.strokeStyle = 'rgba(255,245,220,0.12)';
				c.beginPath(); c.moveTo(x, y + ss); c.lineTo(x, y); c.lineTo(x + ss, y); c.stroke();
				c.strokeStyle = 'rgba(120,90,50,0.12)';
				c.beginPath(); c.moveTo(x + ss, y); c.lineTo(x + ss, y + ss); c.lineTo(x, y + ss); c.stroke();
				// speckles and a hairline crack or two
				// sand grains
				for (let i = 0; i < 60; i++) {
					c.fillStyle = `rgba(${rnd() > 0.5 ? '255,240,210' : '150,115,70'},${0.05 + rnd() * 0.07})`;
					c.fillRect(x + rnd() * ss, y + rnd() * ss, 1.5 + rnd() * 2, 1.5 + rnd() * 2);
				}
				if (rnd() < 0.1) {
					c.strokeStyle = 'rgba(120,90,50,0.15)';
					c.lineWidth = 1.5;
					let cx = x + rnd() * ss, cy = y + rnd() * ss;
					c.beginPath(); c.moveTo(cx, cy);
					for (let j = 0; j < 4; j++) { cx += (rnd() - 0.5) * s * 0.3; cy += (rnd() - 0.5) * s * 0.3; c.lineTo(cx, cy); }
					c.stroke();
				}
				c.restore();
			}
			// the hourglass plazas: a carved ring across their four stones
			for (const h of m.hgCells) {
				const x = (h.c + 1) * s, y = (h.r + 1) * s;
				c.strokeStyle = 'rgba(150,120,80,0.35)';
				c.lineWidth = 5;
				c.beginPath(); c.arc(x, y, s * 0.8, 0, Math.PI * 2); c.stroke();
			}
			// the page it's printed on: paper fibres over everything
			for (let i = 0; i < 60000; i++) {
				c.fillStyle = rnd() < 0.5 ? 'rgba(255,250,235,0.07)' : 'rgba(70,50,20,0.05)';
				c.fillRect(rnd() * w, rnd() * w, 2 + rnd() * 6, 1.5);
			}
			// flower beds
			for (let r = 0; r < N; r++) for (let q = 0; q < N; q++) {
				if (m.rows[r][q] !== ',') continue;
				for (let i = 0; i < 14; i++) {
					c.fillStyle = pick(['#ffb8e0', '#fff1a0', '#d6b8ff', '#ffffff', '#ff8a8a']);
					c.beginPath(); c.arc(q * s + s / 8 + rnd() * s * 0.75, r * s + s / 8 + rnd() * s * 0.75, (4 + rnd() * 3) * s / 64, 0, Math.PI * 2); c.fill();
				}
			}
		});
	}

	const MAT = {
		bank: new THREE.MeshStandardMaterial({ map: TEX.grassSide, roughness: 0.95 }),
		planks: new THREE.MeshStandardMaterial({ map: TEX.planks, roughness: 0.8 }),
		wood: new THREE.MeshStandardMaterial({ color: 0x6a4424, roughness: 0.75 }),
		darkWood: new THREE.MeshStandardMaterial({ color: 0x3a2414, roughness: 0.75 }),
		iron: new THREE.MeshStandardMaterial({ color: 0x22242c, roughness: 0.5, metalness: 0.5 }),
		chimney: new THREE.MeshStandardMaterial({ color: 0x8a5a4a, roughness: 0.9 }),
		door: new THREE.MeshStandardMaterial({ color: 0x5a3420, roughness: 0.7 }),
		leaf: new THREE.MeshStandardMaterial({ color: 0x2f6a3a, roughness: 0.85 }),
		leaf2: new THREE.MeshStandardMaterial({ color: 0x3f8a46, roughness: 0.85 }),
		hedge: new THREE.MeshStandardMaterial({ color: 0x2c5e34, roughness: 0.9 }),
		trunk: new THREE.MeshStandardMaterial({ color: 0x5a3a22, roughness: 0.9 }),
		glass: new THREE.MeshPhysicalMaterial({ color: 0xcfe0ff, roughness: 0.05, metalness: 0, transparent: true, opacity: 0.22, clearcoat: 1, depthWrite: false, side: THREE.DoubleSide }),
		brass: new THREE.MeshStandardMaterial({ color: 0xc89a4a, metalness: 0.8, roughness: 0.3 }),
		nightSand: new THREE.MeshStandardMaterial({ color: 0x8a90d0, emissive: 0x5a60c0, emissiveIntensity: 0.6, roughness: 0.6 }),
		glow: new THREE.MeshBasicMaterial({ map: TEX.soft, color: new THREE.Color(0.7, 0.45, 0.15), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
		shadow: new THREE.MeshBasicMaterial({ map: TEX.soft, color: 0x000000, transparent: true, opacity: 0.55, depthWrite: false }),
		white: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5 }),
		dark: new THREE.MeshStandardMaterial({ color: 0x14101a, roughness: 0.5 }),
	};
	const GEO = {
		shadow: new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
		glow: new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
		roof: new THREE.CylinderGeometry(0.74, 0.74, 1.5, 3).rotateZ(Math.PI / 2).rotateX(-Math.PI / 2),
		dream: new THREE.SphereGeometry(0.1, 16, 12),
		bubble: new THREE.SphereGeometry(0.17, 20, 14),
		win: new THREE.PlaneGeometry(0.16, 0.18),
	};

	// the lake round the islands: it holds the sky, the stars and the moon
	const lakeU = {
		uTime: { value: 0 },
		uTop: { value: new THREE.Color(SKY.night.top) },
		uHor: { value: new THREE.Color(SKY.night.hor) },
		uStars: { value: 1 },
		uGlint: { value: new THREE.Color(0.6, 0.7, 1.0) },
	};
	const lake = new THREE.Mesh(new THREE.PlaneGeometry(220, 80).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
		uniforms: lakeU,
		vertexShader: `
			varying vec3 vW;
			void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }
		`,
		fragmentShader: `
			uniform float uTime; uniform vec3 uTop; uniform vec3 uHor; uniform float uStars; uniform vec3 uGlint;
			varying vec3 vW;
			float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
			void main() {
				vec2 p = vW.xz;
				float rip = sin(p.x * 1.7 + uTime * 0.8 + sin(p.y * 0.9) * 1.5) * sin(p.y * 1.3 - uTime * 0.6) * 0.5 + 0.5;
				float far = clamp(-p.y / 30.0 + 0.4, 0.0, 1.0);
				vec3 c = mix(uHor, uTop, 0.35 + 0.4 * far + 0.12 * rip) * 0.6;
				vec2 g = floor(p * 2.5);
				vec2 fr = fract(p * 2.5) - 0.5;
				float h = hash(g);
				vec2 off = (vec2(hash(g + 1.3), hash(g + 2.7)) - 0.5) * 0.6;
				float star = step(0.9, h) * smoothstep(0.1, 0.0, length(fr - off));
				star *= 0.55 + 0.45 * sin(uTime * (1.5 + h * 3.0) + h * 40.0);
				c += vec3(1.7, 1.7, 2.0) * star * uStars;
				c += uGlint * pow(rip, 10.0) * 0.35;
				gl_FragColor = vec4(c, 1.0);
			}
		`,
	}));
	lake.position.y = -0.45;
	scene.add(lake);

	/* the pop-up book: everything standing in the villages is a paper cutout,
	   a white paper edge round it, standing on a hinge at its foot, leaning
	   back a little, turned to face its own wall. When a village appears they
	   all lie flat, then fold up, one after another, with a springy overshoot. */

	const LEAN = 0.38;                                   // how far back every cutout leans (radians)
	const FACE = [Math.PI / 2, 0, -Math.PI / 2];         // turn a cutout by this to face village m's camera
	const NEAR = [[1, 0], [0, 1], [-1, 0]];              // toward village m's camera, in its own x, z
	const PAPER = '#fbf5e6';
	const pops = [];                                     // { pivot, delay }: the cutouts that fold up
	let popAt = -99;                                     // when the villages last began to pop up (rt)
	const backOut = (k) => { k = clamp(k, 0, 1); const c1 = 1.9, c3 = c1 + 1; return 1 + c3 * Math.pow(k - 1, 3) + c1 * Math.pow(k - 1, 2); };
	const hinge = (delay, lean = LEAN) => {
		const k = (rt - popAt - delay) / 0.55;
		return k <= 0 ? -Math.PI / 2 + 0.02 : lerp(-Math.PI / 2 + 0.02, -lean, backOut(k));
	};
	function popUp() { popAt = rt; show.fx('whoosh', 0.35, 0.8); }

	// a picture cut out of paper: draw(ctx, w, h) paints it (leave `edge` px clear round it),
	// then a white paper border is laid round its outline, with a faint shadow line outside that
	function paperTex(pw, ph, draw, edge = 9) {
		const mk = () => { const k = document.createElement('canvas'); k.width = pw; k.height = ph; return k; };
		const art = mk(), sil = mk(), dim = mk();
		draw(art.getContext('2d'), pw, ph);
		for (const [cv, fill] of [[sil, PAPER], [dim, 'rgba(60,40,20,0.45)']]) {
			const x = cv.getContext('2d');
			x.drawImage(art, 0, 0);
			x.globalCompositeOperation = 'source-in';
			x.fillStyle = fill;
			x.fillRect(0, 0, pw, ph);
		}
		return canvasTexture(pw, ph, function (c) {
			c.clearRect(0, 0, pw, ph);
			for (let i = 0; i < 20; i++) { const a = i / 20 * Math.PI * 2; c.drawImage(dim, Math.cos(a) * (edge + 2), Math.sin(a) * (edge + 2)); }
			for (let i = 0; i < 20; i++) { const a = i / 20 * Math.PI * 2; c.drawImage(sil, Math.cos(a) * edge, Math.sin(a) * edge); }
			c.drawImage(art, 0, 0);
			// paper fibres over it all
			c.globalCompositeOperation = 'source-atop';
			for (let i = 0; i < pw * ph / 220; i++) {
				c.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(80,60,30,0.05)';
				c.fillRect(Math.random() * pw, Math.random() * ph, 1 + Math.random() * 3, 1);
			}
		});
	}
	function cutoutMesh(tex, w, h, extra = {}) {
		const mat = new THREE.MeshStandardMaterial(Object.assign({ map: tex, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.95 }, extra));
		const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h).translate(0, h / 2, 0), mat);
		mesh.castShadow = true;
		return mesh;
	}
	// stand a cutout up at (x, z) in a village, facing its wall, on a hinge that folds up
	// (turn: the parent's own turn, for a cutout on something already turned, like a bridge)
	function standee(parent, x, z, maze, obj, delay, turn = 0, lean = LEAN) {
		const face = new THREE.Group();
		face.position.set(x, 0, z);
		face.rotation.y = FACE[maze] - turn;
		const pivot = new THREE.Group();
		pivot.rotation.x = -lean;
		pivot.add(obj);
		face.add(pivot);
		parent.add(face);
		if (delay !== null) pops.push({ pivot, delay, lean });
		return { face, pivot };
	}
	const popDelay = (x, z) => 0.1 + Math.hypot(x, z) / HALF * 0.5 + Math.random() * 0.12;

	// the pictures
	const ink = (c, w) => { c.strokeStyle = INK; c.lineWidth = w; c.lineJoin = 'round'; c.lineCap = 'round'; };
	// a terrace house: folded white paper, like a paper lantern house. A box with
	// its gable to the wall, a pitched roof with a scalloped trim along the gable,
	// and windows cut out of the paper, lit warm from inside (the paper itself
	// glows a little too). One mesh a house: its faces share a texture atlas
	// (the gable on the left half, a side wall top right, plain paper bottom
	// right) and an emissive atlas (the window panes white), so the light can go
	// out house by house at dawn.
	const HOUSE = {
		w: CS * 0.94, d: CS * 0.84, rise: CS * 0.5,          // across, front to back, the roof's rise
		heights: [0.62, 0.86, 1.08],                         // the walls' heights: three sizes, patterned along a terrace
		over: 0.05, roofT: 0.025, scallop: 0.028,            // the roof's overhang and thickness; the scallops' radius
		glow: 2.4,                                           // how bright the windows are at night
		paper: '#f5f0e6',
	};
	const ATLAS = 512;
	const houseAtlas = {};
	function houseTextures(variant, hi, sideVariant) {
		const key = variant + '|' + hi + '|' + sideVariant;
		if (houseAtlas[key]) return houseAtlas[key];
		const w = HOUSE.w, h = HOUSE.heights[hi], top = h + HOUSE.rise, d = HOUSE.d;
		const A = ATLAS, FW = A / 2, FH = A, SW = A / 2, SH = A / 2;
		// window shapes in a face's own units (x across from its middle, y up from the ground)
		const arch = (c, X, Y, x, y, ww, hh) => {   // an arched pane, its foot at (x, y)
			c.beginPath();
			c.moveTo(X(x - ww / 2), Y(y)); c.lineTo(X(x - ww / 2), Y(y + hh - ww / 2));
			c.ellipse(X(x), Y(y + hh - ww / 2), (X(x + ww / 2) - X(x - ww / 2)) / 2, Math.abs(Y(y + hh) - Y(y + hh - ww / 2)), 0, Math.PI, 0);
			c.lineTo(X(x + ww / 2), Y(y)); c.closePath();
		};
		const rect = (c, X, Y, x, y, ww, hh) => { c.beginPath(); c.rect(X(x - ww / 2), Y(y + hh), X(x + ww / 2) - X(x - ww / 2), Y(y) - Y(y + hh)); };
		// what's cut in a face: [shape, x, y, w, h, bars] (bars: 'cross', 'grid', 'fan', 'mid')
		const storeys = h > 0.75 ? 2 : 1;
		const sh = h / storeys;
		const front = [];
		for (let k = 0; k < storeys; k++) {
			const y0 = k * sh + sh * 0.2;
			if (variant === 0) { front.push(['arch', -w * 0.18, y0, w * 0.2, sh * 0.58, 'mid'], ['arch', w * 0.18, y0, w * 0.2, sh * 0.58, 'mid']); }
			else if (variant === 1) { front.push(['arch', 0, y0, w * 0.46, sh * 0.62, 'fan']); }
			else front.push(['rect', 0, y0 + sh * 0.06, w * 0.36, sh * 0.42, 'cross']);
		}
		if (variant === 2 || storeys === 1) front.push(['round', 0, h + HOUSE.rise * 0.32, w * 0.16, w * 0.16, 'cross']);   // (a little window in the gable)
		const side = [];
		for (let k = 0; k < storeys; k++) {
			const y0 = k * sh + sh * 0.2;
			if (sideVariant) side.push(['arch', -d * 0.2, y0, d * 0.18, sh * 0.55, 'mid'], ['arch', d * 0.2, y0, d * 0.18, sh * 0.55, 'mid']);
			else side.push(['arch', 0, y0, d * 0.22, sh * 0.6, 'mid']);
		}
		function paint(c, lit) {
			// the paper (or, for the glow, the dim light through it)
			c.fillStyle = lit ? '#1c1610' : HOUSE.paper;
			c.fillRect(0, 0, A, A);
			if (!lit) for (let i = 0; i < 2600; i++) { c.fillStyle = Math.random() < 0.5 ? 'rgba(255,255,255,0.35)' : 'rgba(120,100,70,0.06)'; c.fillRect(Math.random() * A, Math.random() * A, 1 + Math.random() * 3, 1); }
			const face = (list, ox, oy, fw, fh, spanW, spanH, midX) => {
				const X = (x) => ox + (x + spanW / 2) / spanW * fw, Y = (y) => oy + (spanH - y) / spanH * fh;
				for (const [shape, x, y, ww, hh, bars] of list) {
					if (shape === 'arch') arch(c, X, Y, x, y, ww, hh);
					else if (shape === 'rect') rect(c, X, Y, x, y, ww, hh);
					else { c.beginPath(); c.ellipse(X(x), Y(y), (X(x + ww / 2) - X(x - ww / 2)) / 2, Math.abs(Y(y + hh / 2) - Y(y - hh / 2)) / 2, 0, 0, Math.PI * 2); }
					c.fillStyle = lit ? '#ffffff' : '#ffe9b8';
					c.fill();
					// the paper bars left across the window
					c.strokeStyle = lit ? '#000' : HOUSE.paper;
					c.lineWidth = Math.max(2, fw * 0.025);
					c.beginPath();
					const cx = X(x), top2 = shape === 'round' ? Y(y + hh / 2) : Y(y + hh), bot = shape === 'round' ? Y(y - hh / 2) : Y(y);
					if (bars === 'cross' || bars === 'grid' || bars === 'mid' || bars === 'fan') { c.moveTo(cx, top2); c.lineTo(cx, bot); }
					if (bars === 'cross') { const my = (top2 + bot) / 2; c.moveTo(X(x - ww / 2), my); c.lineTo(X(x + ww / 2), my); }
					if (bars === 'fan') {
						const sy = Y(y + hh - ww / 2);
						for (const f of [0.33, 0.66]) { c.moveTo(X(x - ww / 2), Y(y + (hh - ww / 2) * f)); c.lineTo(X(x + ww / 2), Y(y + (hh - ww / 2) * f)); }
						for (const a of [Math.PI * 0.25, Math.PI * 0.75]) { c.moveTo(cx, sy); c.lineTo(cx + Math.cos(a) * (X(x + ww / 2) - cx), sy - Math.sin(a) * (sy - top2)); }
						c.moveTo(X(x - ww / 2), sy); c.lineTo(X(x + ww / 2), sy);
					}
					if (bars === 'mid') { const my = shape === 'arch' ? Y(y + hh - ww / 2) : (top2 + bot) / 2; c.moveTo(X(x - ww / 2), my); c.lineTo(X(x + ww / 2), my); }
					c.stroke();
				}
				// a door, cut but closed (on the gable face): its outline, and a lit fanlight over it
				if (midX !== undefined) {
					const dw = w * 0.2, dh = Math.min(0.32, h * 0.42);
					c.strokeStyle = lit ? '#000' : 'rgba(110,95,70,0.55)';
					c.lineWidth = Math.max(2, fw * 0.02);
					c.strokeRect(X(midX - dw / 2), Y(dh), X(midX + dw / 2) - X(midX - dw / 2), Y(0) - Y(dh));
				}
			};
			face(front, 0, 0, FW, FH, w, top, variant === 2 ? 0 : undefined);
			// (fold lines: the gable's sloped edges, faintly)
			if (!lit) {
				c.strokeStyle = 'rgba(120,100,70,0.25)'; c.lineWidth = 2;
				const X = (x) => (x + w / 2) / w * FW, Y = (y) => (top - y) / top * FH;
				c.beginPath(); c.moveTo(X(-w / 2), Y(h)); c.lineTo(X(0), Y(top)); c.lineTo(X(w / 2), Y(h)); c.stroke();
			}
			face(side, A / 2, 0, SW, SH, d, h);
		}
		const map = canvasTexture(A, A, (c) => paint(c, false));
		const emi = canvasTexture(A, A, (c) => paint(c, true));
		map.anisotropy = emi.anisotropy = 8;
		return (houseAtlas[key] = { map, emi });
	}
	// the folded paper house's geometry (its foot at the origin, its gable toward +z)
	const houseGeoCache = {};
	function houseGeometry(hi) {
		if (houseGeoCache[hi]) return houseGeoCache[hi];
		const w = HOUSE.w, h = HOUSE.heights[hi], rise = HOUSE.rise, d = HOUSE.d, top = h + rise;
		const uvTo = (g, f) => { const uv = g.attributes.uv, pos = g.attributes.position; for (let i = 0; i < uv.count; i++) { const [u, v] = f(i, pos, uv); uv.setXY(i, u, v); } return g; };
		const plain = (g) => uvTo(g, () => [0.75, 0.25]);
		const parts = [];
		const shape = new THREE.Shape([new THREE.Vector2(-w / 2, 0), new THREE.Vector2(w / 2, 0), new THREE.Vector2(w / 2, h), new THREE.Vector2(0, top), new THREE.Vector2(-w / 2, h)]);
		// the gable, and the back
		parts.push(uvTo(new THREE.ShapeGeometry(shape), (i, p) => [(p.getX(i) + w / 2) / w * 0.5, p.getY(i) / top]).translate(0, 0, d / 2));
		parts.push(plain(new THREE.ShapeGeometry(shape)).rotateY(Math.PI).translate(0, 0, -d / 2));
		// the sides
		for (const s of [-1, 1]) parts.push(uvTo(new THREE.PlaneGeometry(d, h), (i, p, uv) => [0.5 + uv.getX(i) * 0.5, 0.5 + uv.getY(i) * 0.5]).rotateY(s * Math.PI / 2).translate(s * w / 2, h / 2, 0));
		// the roof, each slope a thin slab overhanging the walls, and the scallops along the gable's edge
		const a = Math.atan2(rise, w / 2);
		const ox = HOUSE.over * Math.cos(a), oy = HOUSE.over * Math.sin(a);
		const L = Math.hypot(w / 2 + ox, rise + oy);
		for (const s of [-1, 1]) {
			const p0 = new THREE.Vector2(s * (w / 2 + ox), h - oy), p1 = new THREE.Vector2(0, top);
			const mid = p0.clone().add(p1).multiplyScalar(0.5);
			const ny = Math.cos(a);   // (the slope's outward normal: out by s sin a, up by cos a)
			const slab = plain(new THREE.BoxGeometry(L, HOUSE.roofT, d + HOUSE.over * 2));
			slab.rotateZ(-s * a).translate(mid.x + s * Math.sin(a) * HOUSE.roofT / 2, mid.y + ny * HOUSE.roofT / 2, 0);
			parts.push(slab);
			const n = Math.max(3, Math.round(L / (HOUSE.scallop * 2.1)));
			const phi = s < 0 ? a : -a;   // (along the edge, left to right)
			for (let k = 0; k < n; k++) {
				const u = (k + 0.5) / n;
				const x = lerp(p0.x, p1.x, u), y = lerp(p0.y, p1.y, u);
				const disc = plain(new THREE.CircleGeometry(HOUSE.scallop, 6, phi + Math.PI, Math.PI));
				parts.push(disc.translate(x, y, d / 2 + HOUSE.over + 0.002));
			}
		}
		const g = mergeGeometries(parts);
		return (houseGeoCache[hi] = g);
	}
	const folkTexCache = {};
	const folkTex = (pj, skin) => {
		const key = pj + '|' + skin;
		return folkTexCache[key] || (folkTexCache[key] = { down: paperTex(120, 180, villagerArt(pj, skin, false), 7), up: paperTex(120, 180, villagerArt(pj, skin, true), 7) });
	};

	function villagerArt(pj, skin, up) {
		return function (c, w, h) {
			const x = w / 2, foot = h - 14;
			const pjs = '#' + new THREE.Color(pj).getHexString(), sk = '#' + new THREE.Color(skin).getHexString();
			// arms (down, or stretched up over the head)
			ink(c, 22);
			c.beginPath();
			if (up) { c.moveTo(x - 22, foot - 74); c.lineTo(x - 34, foot - 134); c.moveTo(x + 22, foot - 74); c.lineTo(x + 34, foot - 134); }
			else { c.moveTo(x - 24, foot - 74); c.lineTo(x - 34, foot - 30); c.moveTo(x + 24, foot - 74); c.lineTo(x + 34, foot - 30); }
			c.stroke();
			c.strokeStyle = pjs; c.lineWidth = 12;
			c.stroke();
			ink(c, 5);
			c.fillStyle = pjs;
			c.beginPath(); c.moveTo(x - 26, foot); c.lineTo(x - 24, foot - 80); c.quadraticCurveTo(x, foot - 92, x + 24, foot - 80); c.lineTo(x + 26, foot); c.closePath(); c.fill(); c.stroke();
			c.strokeStyle = 'rgba(255,255,255,0.5)'; c.lineWidth = 4;
			for (let k = 1; k < 4; k++) { c.beginPath(); c.moveTo(x - 24, foot - k * 20); c.lineTo(x + 24, foot - k * 20); c.stroke(); }
			ink(c, 5);
			c.fillStyle = sk;
			c.beginPath(); c.arc(x, foot - 104, 22, 0, Math.PI * 2); c.fill(); c.stroke();
			// the nightcap, and sleepy eyes
			c.fillStyle = pjs;
			c.beginPath(); c.moveTo(x - 22, foot - 112); c.quadraticCurveTo(x + 4, foot - 150, x + 34, foot - 126); c.lineTo(x + 20, foot - 116); c.closePath(); c.fill(); c.stroke();
			c.fillStyle = 'white'; c.beginPath(); c.arc(x + 36, foot - 124, 7, 0, Math.PI * 2); c.fill(); c.stroke();
			c.beginPath(); c.arc(x - 8, foot - 102, 4, 0, Math.PI); c.moveTo(x + 12, foot - 102); c.arc(x + 8, foot - 102, 4, 0, Math.PI); c.stroke();
		};
	}
	// trees are drawn pale: each one's tint gives it its green
	TEX.pine = paperTex(220, 300, function (c, w, h) {
		ink(c, 6);
		c.fillStyle = '#c8a888'; c.fillRect(w / 2 - 12, h - 70, 24, 56); c.strokeRect(w / 2 - 12, h - 70, 24, 56);
		c.fillStyle = '#eef4e6';
		for (const [y, half] of [[h - 60, 90], [h - 130, 70], [h - 195, 50]]) {
			c.beginPath(); c.moveTo(w / 2 - half, y); c.lineTo(w / 2, y - 100); c.lineTo(w / 2 + half, y); c.closePath(); c.fill(); c.stroke();
		}
	});
	TEX.round = paperTex(240, 280, function (c, w, h) {
		ink(c, 6);
		c.fillStyle = '#c8a888'; c.fillRect(w / 2 - 13, h - 90, 26, 76); c.strokeRect(w / 2 - 13, h - 90, 26, 76);
		const puffs = [[w / 2, h - 150, 70], [w / 2 - 50, h - 120, 46], [w / 2 + 52, h - 124, 48], [w / 2 + 10, h - 196, 50]];
		c.fillStyle = INK;
		for (const [x, y, r] of puffs) { c.beginPath(); c.arc(x, y, r + 3, 0, Math.PI * 2); c.fill(); }
		c.fillStyle = '#eef4e0';
		for (const [x, y, r] of puffs) { c.beginPath(); c.arc(x, y, r - 3, 0, Math.PI * 2); c.fill(); }
	});
	const LEAVES = [0x4f9a52, 0x3f8a5a, 0x5aa64a, 0x3c7d4a];
	TEX.hedge = paperTex(200, 120, function (c, w, h) {
		ink(c, 6);
		c.fillStyle = '#4a8a46';
		c.beginPath();
		c.moveTo(14, h - 12);
		c.lineTo(14, h - 60);
		for (let k = 0; k < 4; k++) { const x0 = 14 + k * (w - 28) / 4, x1 = 14 + (k + 1) * (w - 28) / 4; c.quadraticCurveTo((x0 + x1) / 2, h - 118, x1, h - 60); }
		c.lineTo(w - 14, h - 12); c.closePath(); c.fill(); c.stroke();
	});
	TEX.lamp = paperTex(90, 300, function (c, w, h) {
		ink(c, 6);
		c.fillStyle = '#2a2c36';
		c.fillRect(w / 2 - 6, 80, 12, h - 94); c.strokeRect(w / 2 - 6, 80, 12, h - 94);
		c.fillRect(w / 2 - 20, h - 26, 40, 14); c.strokeRect(w / 2 - 20, h - 26, 40, 14);
		c.beginPath(); c.moveTo(w / 2 - 26, 30); c.lineTo(w / 2, 12); c.lineTo(w / 2 + 26, 30); c.closePath(); c.fill(); c.stroke();
		c.strokeRect(w / 2 - 20, 30, 40, 48);
		c.fillStyle = '#ffe39a'; c.fillRect(w / 2 - 17, 33, 34, 42);
	});
	TEX.flowers = paperTex(140, 70, function (c, w, h) {
		for (let k = 0; k < 6; k++) {
			const x = 22 + k * 19, y = h - 22 - (k % 2) * 12;
			c.strokeStyle = '#2f6a3a'; c.lineWidth = 4; c.beginPath(); c.moveTo(x, h - 10); c.lineTo(x, y); c.stroke();
			ink(c, 3);
			c.fillStyle = ['#ffb8e0', '#fff1a0', '#d6b8ff', '#ffffff', '#ff8a8a', '#a8e0ff'][k];
			c.beginPath(); c.arc(x, y, 9, 0, Math.PI * 2); c.fill(); c.stroke();
		}
	});

	/* the villages */

	// (the hourglasses' shape: see buildHourglass)
	const HG = { y0: 0.16, bulb: 0.62, r: 0.42, neck: 0.06 };
	const bulbR = (u) => HG.neck + (HG.r - HG.neck) * Math.pow(Math.cos(clamp(u, 0, 1) * Math.PI / 2), 0.7);

	const mazes = MAPS.map(function (def, idx) {
		const rows = def.map.map((s) => (s + ' '.repeat(N)).slice(0, N));
		if (def.map.some((s) => s.length !== N) || def.map.length !== N) console.warn('dream-catcher: map', def.name, 'is not', N, 'x', N);
		const m = {
			idx, name: def.name, short: def.short, rows, cx: (idx - 1) * LX,
			block: rows.map(() => new Array(N).fill(null)),
			bridgeTo: rows.map(() => new Array(N).fill(-1)),
			cottages: [], hourglasses: [], hgCells: [], lamps: [], spots: [], bridges: [], windows: [],
			group: new THREE.Group(),
		};
		m.group.position.x = m.cx;
		scene.add(m.group);
		rows.forEach(function (s, r) {
			[...s].forEach(function (ch, c) {
				if (ch === 'H' || ch === 'h') m.block[r][c] = 'house';
				else if (ch === '#') m.block[r][c] = 'hedge';
				else if (ch === 'T') m.block[r][c] = 'tree';
				if (ch === 'B') {
					m.bridgeTo[r][c] = idx === FRONT ? (c < N / 2 ? 0 : 2) : FRONT;
					m.bridges.push({ c, r });
				}
				if (ch === 'G') m.hgCells.push({ c, r });
			});
		});
		buildVillage(m);
		return m;
	});

	function buildVillage(m) {
		const g = m.group;
		// the island
		const groundMat = new THREE.MeshStandardMaterial({ map: groundTexture(m), roughness: 0.9 });
		groundMat.map.anisotropy = 8;
		const deep = HALF - ZF + 0.6;
		const isl = new THREE.Mesh(new THREE.BoxGeometry(SIZE + 0.6, 1.0, deep), [MAT.bank, MAT.bank, groundMat, MAT.bank, MAT.bank, MAT.bank]);
		isl.position.set(0, -0.5, (ZF + HALF) / 2);
		isl.receiveShadow = true;
		g.add(isl);
		// (the top's texture covers SIZE + 0.6: scale it so the squares line up)
		groundMat.map.repeat.set((SIZE + 0.6) / SIZE, deep / SIZE);
		groundMat.map.offset.set(-0.3 / SIZE, -0.3 / SIZE);
		groundMat.map.wrapS = groundMat.map.wrapT = THREE.ClampToEdgeWrapping;
		// the free squares next to cottages, where dreams can hang
		const walkable = (c, r) => inGrid(c, r) && !m.block[r][c] && m.bridgeTo[r][c] < 0 && !'Ggb~'.includes(m.rows[r][c]);
		for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
			const ch = m.rows[r][c];
			const x = cellX(c), z = cellZ(r);
			if (ch === 'H') buildCottage(m, c, r);
			else if (ch === 'G') buildHourglass(m, c, r);
			else if (ch === 'T') buildTree(g, x, z, m);
			else if (ch === '#') buildHedge(g, x, z, m);
			else if (ch === 'L') buildLamp(m, x, z);
			else if (ch === ',') buildFlowers(g, x, z, m);
		}
		for (const h of m.cottages) {
			for (let r = h.r - 1; r <= h.r + 1; r++) for (let c = h.c - 1; c <= h.c + 1; c++) {
				if (walkable(c, r)) h.spots.push({ x: cellX(c), z: cellZ(r) });
			}
			for (const sp of h.spots) if (!m.spots.some((q) => q.x === sp.x && q.z === sp.z)) m.spots.push(sp);
		}
		// the bridges: a 2 x 2 landing in a corner by the front wall, the floor's
		// sweet spot at a seam, and the bridge off it toward that seam: sideways
		// off the square (into the side wall), up off a side village (into the
		// front wall). Seen from either wall, it's in the corner beside the other.
		m.pads = [];
		const pads = {};
		for (const b of m.bridges) (pads[b.c < N / 2 ? -1 : 1] = pads[b.c < N / 2 ? -1 : 1] || []).push(b);
		for (const key of Object.keys(pads)) {
			const cells = pads[key], side = +key;
			const x0 = Math.min(...cells.map((b) => cellX(b.c))) - CS / 2, x1 = Math.max(...cells.map((b) => cellX(b.c))) + CS / 2;
			const z0 = Math.min(...cells.map((b) => cellZ(b.r))) - CS / 2, z1 = Math.max(...cells.map((b) => cellZ(b.r))) + CS / 2;
			const front = m.idx === FRONT;
			const pad = { to: m.bridgeTo[cells[0].r][cells[0].c], x: (x0 + x1) / 2, z: (z0 + z1) / 2 };
			// (the far end of the bridge, in the village's own x, z: where a runner leaves and arrives)
			if (front) { pad.ex = side * (HALF + 5.5); pad.ez = pad.z; } else { pad.ex = pad.x; pad.ez = -(HALF + 5.5); }
			m.pads.push(pad);
			// a group whose +x runs out along the bridge, from the island's edge (the landing is a little way in)
			const bg = new THREE.Group();
			const depth = front ? x1 - x0 : z1 - z0, wide = front ? z1 - z0 : x1 - x0;
			const inset = front ? (side < 0 ? x0 + HALF : HALF - x1) : z0 + HALF;
			if (front) { bg.position.set(side * HALF, 0, pad.z); bg.rotation.y = side < 0 ? Math.PI : 0; }
			else { bg.position.set(pad.x, 0, -HALF); bg.rotation.y = Math.PI / 2; }
			const len = 5.5;
			const deck = new THREE.Mesh(new THREE.BoxGeometry(inset + depth + len, 0.08, wide), MAT.planks.clone());
			deck.material.map = TEX.planks.clone();
			deck.material.map.repeat.set(inset + depth + len, 1);
			deck.material.map.needsUpdate = true;
			deck.position.set((len - depth - inset) / 2, 0.04, 0);
			deck.receiveShadow = true;
			deck.castShadow = true;
			bg.add(deck);
			for (const z of [-wide / 2 + 0.05, wide / 2 - 0.05]) {
				const rail = new THREE.Mesh(new THREE.BoxGeometry(len - 0.3, 0.05, 0.05), MAT.wood);
				rail.position.set(0.3 + (len - 0.3) / 2, 0.36, z);
				rail.castShadow = true;
				bg.add(rail);
				for (let k = 0; k <= 5; k++) {
					const post = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.36, 0.06), MAT.wood);
					post.position.set(0.3 + k * (len - 0.3) / 5, 0.2, z);
					post.castShadow = true;
					bg.add(post);
				}
				// a lantern each side at the island end
				buildLamp(m, -inset + 0.1, z + (z < 0 ? -0.12 : 0.12), bg, 0.7);
			}
			// a glowing ring round the landing, and an arch over the way out, so it reads as a door to the next village
			const ring = new THREE.Mesh(new THREE.PlaneGeometry(depth, wide).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: TEX.ring, color: new THREE.Color(1.2, 1.0, 2.0), transparent: true, opacity: 0.7, depthWrite: false, blending: THREE.AdditiveBlending }));
			ring.position.set(-inset - depth / 2, 0.1, 0);
			bg.add(ring);
			const arch = new THREE.Mesh(new THREE.TorusGeometry(wide / 2 + 0.05, 0.04, 8, 32, Math.PI), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 1.3, 2.4) }));
			arch.rotation.y = Math.PI / 2;
			arch.position.set(-inset + 0.05, 0.08, 0);
			bg.add(arch);
			m.bridgeArches = (m.bridgeArches || []).concat([arch]);
			g.add(bg);
		}
		// fireflies
		const FLIES = 46;
		const pos = new Float32Array(FLIES * 3), cols = new Float32Array(FLIES * 3);
		const geo = new THREE.BufferGeometry();
		geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
		geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
		const fliesMat = new THREE.PointsMaterial({ size: 0.07, map: TEX.dot, alphaTest: 0.5, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true });
		const flies = new THREE.Points(geo, fliesMat);
		flies.frustumCulled = false;
		g.add(flies);
		m.flies = { points: flies, mat: fliesMat, seeds: Array.from({ length: FLIES }, () => ({ x: rand(-HALF - 1, HALF + 1), z: rand(-HALF - 1, HALF + 1), y: rand(0.4, 1.8), a: Math.random() * 9, s: rand(0.3, 0.9), r: rand(0.3, 1.2) })) };
	}

	function buildCottage(m, c, r) {
		const x = cellX(c), z = cellZ(r);
		const near = NEAR[m.idx];
		// which terrace it's in: the run of houses across this wall's picture (along x on the
		// front wall, along z on a side wall); its heights and windows run in a pattern along it
		const along = m.idx === FRONT ? [1, 0] : [0, 1];
		const isH = (cc, rr) => inGrid(cc, rr) && m.rows[rr][cc] === 'H';
		let k = 0;
		while (isH(c - along[0] * (k + 1), r - along[1] * (k + 1))) k++;
		const sc = c - along[0] * k, sr = r - along[1] * k;
		const seed = (sc * 7 + sr * 13 + m.idx * 5) >>> 0;
		const hi = [1, 2, 1, 0][(k + seed) % 4];          // (middling, tall, middling, short: a skyline)
		const variant = (k + (seed >> 1)) % 3, sideVariant = (k + seed) % 2;
		const t = houseTextures(variant, hi, sideVariant);
		const mat = new THREE.MeshStandardMaterial({ map: t.map, emissiveMap: t.emi, emissive: new THREE.Color(1.0, 0.74, 0.42), emissiveIntensity: HOUSE.glow, roughness: 0.95, side: THREE.DoubleSide });
		const house = new THREE.Mesh(houseGeometry(hi), mat);
		house.castShadow = true;
		house.receiveShadow = true;
		// (it stands upright, its middle on its square; it folds up off the page like the rest)
		const st = standee(m.group, x, z, m.idx, house, popDelay(x, z), 0, 0);
		// (no pool of light on the ground in front: the windows are the only light; kept off the scene, for the dawn code)
		const glow = new THREE.Mesh(GEO.glow, MAT.glow.clone());
		// the sleeper, who'll fold up out of the door in the morning (only where the front opens on a lane)
		let villager = null;
		const fc = c + near[0], fr = r + near[1];
		if (inGrid(fc, fr) && !m.block[fr][fc] && m.rows[fr][fc] !== '~') {
			const ft = folkTex(pick(PYJAMAS), pick(SKIN));
			const vMesh = cutoutMesh(ft.down, 0.34, 0.51);
			const vx = x + near[0] * (HOUSE.d / 2 + 0.06), vz = z + near[1] * (HOUSE.d / 2 + 0.06);
			const v = standee(m.group, vx, vz, m.idx, vMesh, null);
			v.face.visible = false;
			villager = { face: v.face, pivot: v.pivot, mat: vMesh.material, down: ft.down, up: ft.up, x: vx, z: vz };
		}
		m.cottages.push({ c, r, x, z, mesh: st.face, mat, glow, near, villager, spots: [], next: rand(0, DREAM_EVERY), zzz: Math.random() * 3, snore: Math.random() < 0.22, top: HOUSE.heights[hi] + HOUSE.rise, outAt: 99, wakeAt: 99 });
	}

	function buildTree(g, x, z, m) {
		const pine = Math.random() < 0.5;
		const s = rand(0.85, 1.1);
		const t = cutoutMesh(pine ? TEX.pine : TEX.round, 0.8 * s, (pine ? 1.1 : 1.0) * s, { color: new THREE.Color(pick(LEAVES)) });
		standee(g, x, z, m.idx, t, popDelay(x, z));
	}
	function buildHedge(g, x, z, m) {
		standee(g, x, z, m.idx, cutoutMesh(TEX.hedge, CS * 1.05, CS * 0.63), popDelay(x, z));
	}
	function buildFlowers(g, x, z, m) {
		standee(g, x, z, m.idx, cutoutMesh(TEX.flowers, 0.5, 0.25), popDelay(x, z));
	}
	function buildLamp(m, x, z, parent, scale = 1) {
		const post = cutoutMesh(TEX.lamp, 0.3, 1.0);
		const holder = new THREE.Group();
		holder.add(post);
		// the light: a glowing bulb in the lantern, and its halo (they fold up with it)
		const bulbMat = new THREE.SpriteMaterial({ map: TEX.soft, color: new THREE.Color(3.0, 2.2, 1.0), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
		const bulb = new THREE.Sprite(bulbMat);
		bulb.scale.setScalar(0.2);
		bulb.position.set(0, 0.82, 0.03);
		const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX.soft, color: new THREE.Color(1.6, 1.2, 0.5), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
		halo.scale.setScalar(0.75);
		halo.position.copy(bulb.position);
		bulb.visible = halo.visible = false;   // (no soft glows: the lantern's pane is drawn lit)
		holder.add(bulb, halo);
		holder.scale.setScalar(scale);
		const host = parent || m.group;
		const st = standee(host, x, z, m.idx, holder, popDelay(x, z), parent ? parent.rotation.y : 0);
		const glow = new THREE.Mesh(GEO.glow, MAT.glow.clone());
		glow.material.color.setRGB(0.8, 0.6, 0.25);
		glow.scale.setScalar(2.0 * scale);
		glow.position.set(x, 0.025, z);
		// (no pool of light on the ground: kept off the scene, for the dawn code)
		const lamp = { group: st.face, bulbMat, glow, halo, outAt: 99 };
		m.lamps.push(lamp);
		return lamp;
	}

	// an hourglass: two glass bulbs in a brass-and-wood frame. The night's sand
	// drains from the top as the clock runs; banked dreams fill the bottom in
	// layers of their catchers' colours.
	function buildHourglass(m, c, r) {
		const x = cellX(c) + CS / 2, z = cellZ(r) + CS / 2;
		const outer = new THREE.Group();
		outer.position.set(x, 0, z);
		const g = new THREE.Group();   // (this is what flips: about its middle)
		const mid = HG.y0 + HG.bulb;
		g.position.y = mid;
		outer.add(g);
		const base = new THREE.Mesh(new THREE.CylinderGeometry(0.56, 0.6, 0.14, 24), MAT.darkWood);
		base.position.y = -HG.bulb - 0.09;
		const top = base.clone();
		top.position.y = HG.bulb + 0.09;
		g.add(base, top);
		for (let k = 0; k < 3; k++) {
			const a = k / 3 * Math.PI * 2;
			const post = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, HG.bulb * 2 + 0.1, 8), MAT.brass);
			post.position.set(Math.cos(a) * 0.5, 0, Math.sin(a) * 0.5);
			g.add(post);
		}
		const pts = [];
		for (let k = 0; k <= 16; k++) { const u = k / 16; pts.push(new THREE.Vector2(bulbR(u), -HG.bulb + u * HG.bulb)); }
		for (let k = 1; k <= 16; k++) { const u = k / 16; pts.push(new THREE.Vector2(bulbR(1 - u), u * HG.bulb)); }
		const glass = new THREE.Mesh(new THREE.LatheGeometry(pts, 28), MAT.glass);
		glass.renderOrder = 3;
		g.add(glass);
		g.traverse((k) => { if (k.isMesh && k !== glass) k.castShadow = true; });
		// the night's sand, in the top bulb
		const nightSand = new THREE.Mesh(new THREE.BufferGeometry(), MAT.nightSand);
		g.add(nightSand);
		// the trickle through the neck
		const stream = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 1, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.2, 1.2, 2.0), transparent: true, opacity: 0.6 }));
		g.add(stream);
		const layers = new THREE.Group();
		g.add(layers);
		// the bank ring on the ground
		const ring = new THREE.Mesh(new THREE.PlaneGeometry(BANK_R * 2, BANK_R * 2).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: TEX.ring, color: new THREE.Color(1.6, 1.4, 2.4), transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending }));
		ring.position.y = 0.03;
		outer.add(ring);
		const glow = new THREE.Mesh(GEO.glow, MAT.glow.clone());
		glow.material.color.setRGB(0.5, 0.4, 0.9);
		glow.scale.setScalar(3.0);
		glow.position.y = 0.02;
		outer.add(glow);
		const sh = new THREE.Mesh(GEO.shadow, MAT.shadow);
		sh.scale.setScalar(1.6);
		sh.position.y = 0.015;
		outer.add(sh);
		m.group.add(outer);
		const h = {
			maze: m.idx, x, z, outer, g, layers, nightSand, stream, ring, glow, deposits: [], total: 0, pour: 0, flipAt: -1, flip: 0, burst: null, sandS: -1,
			reset() {
				this.deposits = []; this.total = 0; this.flip = 0; this.flipAt = -1; this.g.rotation.z = 0; this.rebuild();
				if (this.burst) { this.burst.pts.parent.remove(this.burst.pts); this.burst = null; }
			},
			add(i, value) {
				const last = this.deposits[this.deposits.length - 1];
				if (last && last.i === i) last.v += value; else this.deposits.push({ i, v: value });
				this.total += value;
				this.pour = 1;
				this.rebuild();
			},
			// the dream-glow, in layers, as high as the total says (it never quite fills)
			rebuild() {
				for (const k of [...this.layers.children]) { k.geometry.dispose(); k.material.dispose(); this.layers.remove(k); }
				const fill = 0.92 * (1 - Math.exp(-this.total / 1800));
				let at = 0;
				for (const d of this.deposits) {
					const hgt = fill * d.v / Math.max(1, this.total);
					if (hgt < 0.002) { at += hgt; continue; }
					const u0 = at, u1 = at + hgt;
					const col = new THREE.Color(colour(d.i));
					const mesh = new THREE.Mesh(new THREE.CylinderGeometry(bulbR(u1) * 0.9, bulbR(u0) * 0.9, hgt * HG.bulb, 20), new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 0.9, roughness: 0.5 }));
					mesh.position.y = -HG.bulb + (u0 + u1) / 2 * HG.bulb;
					this.layers.add(mesh);
					at = u1;
				}
				this.fillTop = at;
			},
			// the night's sand, a cone in the top bulb, s (0..1) of the way up
			setNight(s) {
				s = Math.round(s * 100) / 100;
				if (s === this.sandS) return;
				this.sandS = s;
				this.nightSand.geometry.dispose();
				const hh = Math.max(0.001, s * 0.85);
				this.nightSand.geometry = new THREE.CylinderGeometry(bulbR(1 - hh) * 0.9, HG.neck * 0.9, hh * HG.bulb, 20);
				this.nightSand.position.y = hh * HG.bulb / 2;
				this.nightSand.visible = s > 0.01;
			},
			step(dt) {
				this.pour = Math.max(0, this.pour - dt * 1.5);
				if (this.flipAt >= 0 && dawnT >= this.flipAt) this.flip = Math.min(1, (dawnT - this.flipAt) / 1.4);
			},
		};
		h.rebuild();
		h.setNight(1);
		m.hourglasses.push(h);
		return h;
	}

		// a dream: a little puffy paper cloud with something dreamt in it (an emoji), a cutout
	// facing its wall (in a tail, a ring in its catcher's colour behind it)
	const cloudTex = {};
	function cloudTexture(emoji, hex) {
		const key = emoji + hex;
		if (cloudTex[key]) return cloudTex[key];
		const tint = new THREE.Color(hex);
		const fill = '#' + new THREE.Color(1, 1, 1).lerp(tint, 0.35).getHexString();
		const edge = '#' + tint.clone().multiplyScalar(0.62).getHexString();
		const shade = '#' + new THREE.Color(1, 1, 1).lerp(tint, 0.6).getHexString();
		const tex = paperTex(512, 400, function (c, w, h) {
			c.scale(2, 2); w = 256; h = 200;   // (drawn at twice the size: crisp)
			c.translate(w / 2, h / 2); c.scale(0.86, 0.86); c.translate(-w / 2, -h / 2);   // (room for the paper edge)
			const puffs = [[128, 108, 62], [72, 120, 44], [186, 118, 46], [100, 80, 42], [158, 76, 44], [128, 138, 52], [44, 136, 28], [214, 134, 28]];
			const shape = (grow) => { c.beginPath(); for (const [x, y, r] of puffs) { c.moveTo(x + r + grow, y); c.arc(x, y, r + grow, 0, Math.PI * 2); } };
			c.fillStyle = edge;
			shape(7); c.fill();
			c.fillStyle = shade;
			shape(0); c.fill();
			// lit from above: the top of each puff paler
			c.save();
			shape(0); c.clip();
			c.fillStyle = fill;
			for (const [x, y, r] of puffs) { c.beginPath(); c.arc(x - r * 0.12, y - r * 0.16, r * 0.88, 0, Math.PI * 2); c.fill(); }
			c.restore();
			c.font = '84px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
			c.textAlign = 'center';
			c.textBaseline = 'middle';
			c.fillText(emoji, 128, 112);
		}, 16);
		tex.anisotropy = 8;
		cloudTex[key] = tex;
		return tex;
	}
	function makeDreamMesh(d) {
		const g = new THREE.Group();
		const col = new THREE.Color(d.col);
		// a paper cloud cutout, hung facing its wall, leaning back a little like everything else
		const mat = new THREE.MeshBasicMaterial({ map: cloudTexture(d.emoji, d.col), alphaTest: 0.5, transparent: true, side: THREE.DoubleSide });
		const cloud = new THREE.Mesh(new THREE.PlaneGeometry(0.66, 0.66 * 200 / 256), mat);
		cloud.renderOrder = 4;
		const face = new THREE.Group();
		const pivot = new THREE.Group();
		pivot.rotation.x = -LEAN * 0.6;
		// (in a tail: a crisp ring in the catcher's colour behind it)
		const ring = new THREE.Mesh(new THREE.RingGeometry(0.3, 0.37, 40), new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide }));
		ring.position.z = -0.01;
		ring.visible = false;
		pivot.add(cloud, ring);
		face.add(pivot);
		g.add(face);
		const sh = new THREE.Mesh(GEO.shadow, MAT.shadow);
		sh.scale.setScalar(0.38);
		g.userData = { cloud, mat, face, pivot, ring, col, shadow: sh };
		scene.add(sh);
		g.userData.dispose = () => { scene.remove(sh); mat.dispose(); ring.material.dispose(); };
		return g;
	}

	// the catchers: a round body in their colour, a nightcap, and a little net
	const cMeshes = [];
	// the catchers: cutouts too (their picture from the show's screens, with a net), on a stand that hops as they walk
	function buildCatcher(n) {
		const col = new THREE.Color(colour(n));
		const tex = paperTex(230, 270, function (c, w, h) {
			ink(c, 6);
			c.beginPath(); c.moveTo(w / 2 + 30, h - 70); c.lineTo(w - 44, 70); c.stroke();
			c.strokeStyle = '#d8ccff'; c.lineWidth = 6;
			c.beginPath(); c.arc(w - 40, 46, 24, 0, Math.PI * 2); c.stroke();
			drawCatcher2D(c, n, w / 2 - 10, h - 14, 175);
		}, 8);
		const body = cutoutMesh(tex, 0.56, 0.66);
		const face = new THREE.Group();
		const pivot = new THREE.Group();
		pivot.rotation.x = -LEAN;
		pivot.add(body);
		face.add(pivot);
		const ring = new THREE.Mesh(new THREE.RingGeometry(0.24, 0.3, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: col.clone().multiplyScalar(1.8), transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthWrite: false }));
		ring.position.y = 0.015;
		const glow = new THREE.Mesh(GEO.glow, new THREE.MeshBasicMaterial({ map: TEX.soft, color: col.clone().multiplyScalar(0.5), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
		glow.scale.setScalar(1.3);
		glow.position.y = 0.012;
		const root = new THREE.Group();
		root.add(face, ring);   // (no glow under them: just the ring)
		// the string through the tail, in their colour
		const line = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: col.clone().multiplyScalar(1.6), transparent: true, opacity: 0.7 }));
		line.frustumCulled = false;
		scene.add(line);
		// where they're standing, faintly, in the villages they aren't in
		const marks = MAPS.map(() => {
			const k = new THREE.Mesh(new THREE.RingGeometry(0.18, 0.24, 28).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.35, depthWrite: false }));
			k.position.y = 0.02;
			scene.add(k);
			return k;
		});
		root.userData = { face, pivot, body, ring, line, marks, flip: 1 };
		root.visible = false;
		scene.add(root);
		cMeshes[n] = root;
	}

	// birds, for the morning
	const birds = [];
	function buildBird() {
		const g = new THREE.Group();
		const mat = new THREE.MeshStandardMaterial({ color: pick([0x3a4a6a, 0x6a4a3a, 0x2a2a3a, 0xc85a3a]), roughness: 0.7 });
		const body = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), mat);
		body.scale.set(0.8, 0.8, 1.5);
		const head = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6), mat);
		head.position.set(0, 0.03, 0.1);
		const beak = new THREE.Mesh(new THREE.ConeGeometry(0.015, 0.05, 5).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xffb030 }));
		beak.position.set(0, 0.03, 0.15);
		g.add(body, head, beak);
		const wings = [];
		for (const s of [-1, 1]) {
			const p = new THREE.Group();
			const w = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.01, 0.08), mat);
			w.position.x = s * 0.09;
			p.add(w);
			p.position.x = s * 0.03;
			g.add(p);
			wings.push({ p, s });
		}
		g.traverse((k) => { if (k.isMesh) k.castShadow = true; });
		g.visible = false;
		scene.add(g);
		return { g, wings };
	}
	mazes.forEach(function (m) {
		for (let k = 0; k < 8; k++) {
			const b = buildBird();
			b.maze = m.idx;
			b.delay = 4.6 + k * 0.25 + Math.random() * 0.6;
			b.lane = rand(-HALF + 1, HALF - 1);
			b.y = rand(1.8, 3.0);
			b.dir = Math.random() < 0.5 ? 1 : -1;
			b.speed = rand(2.2, 3.2);
			b.phase = Math.random() * 6;
			birds.push(b);
		}
	});

	/* the forest between the villages: woods right up to each village's edge,
	   with a path on from every bridge off into the trees */

	const EDGE_W = HALF + 0.3;    // the woods start right at a village's edge (its island: HALF + a little rim, ZF - the rim at the front)
	const EDGE_F = ZF - 0.3;
	const REACH = LX / 2;         // each village's share of the woods, either side of it
	TEX.forest = canvasTexture(512, 512, function (c, w) {
		noiseFill(c, w, w, '#2a4a2a', 0.3, 16000, 41);
		let k = 9;
		for (let i = 0; i < 90; i++) {
			k = (k * 1103515245 + 12345) >>> 0;
			c.fillStyle = `rgba(${k % 2 ? '90,70,40' : '20,40,20'},0.25)`;
			c.beginPath(); c.arc(k % w, (k >>> 9) % w, 6 + (k >>> 20) % 18, 0, Math.PI * 2); c.fill();
		}
	});
	TEX.forest.wrapS = TEX.forest.wrapT = THREE.RepeatWrapping;
	const forestMat = new THREE.MeshStandardMaterial({ map: TEX.forest, roughness: 0.95 });
	const pathMat = new THREE.MeshStandardMaterial({ color: 0x8a6a48, roughness: 0.95 });
	const forestPaths = [];
	function forestBox(x0, x1, z0, z1) {
		const m = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, 1, z1 - z0), forestMat.clone());
		m.material.map = TEX.forest.clone();
		m.material.map.repeat.set((x1 - x0) / 6, (z1 - z0) / 6);
		m.material.map.needsUpdate = true;
		m.position.set((x0 + x1) / 2, -0.55, (z0 + z1) / 2);
		m.receiveShadow = true;
		scene.add(m);
	}
	for (const m of mazes) {
		const cx = m.cx;
		forestBox(cx - REACH, cx + REACH, -44, EDGE_F);
		forestBox(cx - REACH, cx + REACH, EDGE_W, 44);
		forestBox(cx - REACH, cx - EDGE_W, EDGE_F, EDGE_W);
		forestBox(cx + EDGE_W, cx + REACH, EDGE_F, EDGE_W);
		// a path on from each bridge's far end
		for (const pad of m.pads) {
			const front = m.idx === FRONT;
			const side = pad.x < 0 ? -1 : 1;
			const x = front ? cx + side * (HALF + 5.5) : cx + pad.x, z = front ? pad.z : -(HALF + 5.5);
			const dx = front ? side : 0, dz = front ? 0 : -1;
			const len = 16;
			const path = new THREE.Mesh(new THREE.BoxGeometry(front ? len : 1.3, 0.04, front ? 1.3 : len), pathMat);
			path.position.set(x + dx * len / 2, -0.03, z + dz * len / 2);
			path.receiveShadow = true;
			scene.add(path);
			forestPaths.push({ x, z, dx, dz, len });
		}
	}
	// the trees: paper cutouts too, pines and round ones (two instanced meshes),
	// each turned to face its village's wall; they pop up after the village does
	const forest = { meshes: [], trees: [] };
	{
		const spots = [];
		let k = 1234;
		const rnd = () => ((k = (k * 1664525 + 1013904223) >>> 0) / 4294967296);
		const nearPath = (x, z) => forestPaths.some((p) => {
			const u = clamp((x - p.x) * p.dx + (z - p.z) * p.dz, -6, p.len);   // (and back under the bridge's deck)
			return Math.hypot(x - (p.x + p.dx * u), z - (p.z + p.dz * u)) < 1.15;
		});
		for (const m of mazes) {
			for (let i = 0; i < 1100; i++) {
				const x = m.cx + (rnd() * 2 - 1) * REACH, z = (rnd() * 2 - 1) * 24;
				// (clear of the village, and further clear on the side nearest its camera, so no tree hides the near lanes)
				const near = NEAR[m.idx];
				const lx = x - m.cx;
				const gapX0 = near[0] < 0 ? 1.6 : 0.4, gapX1 = near[0] > 0 ? 1.6 : 0.4, gapZ1 = near[1] > 0 ? 1.6 : 0.4;
				if (lx > -EDGE_W - gapX0 && lx < EDGE_W + gapX1 && z > EDGE_F - 0.4 && z < EDGE_W + gapZ1) continue;
				if (nearPath(x, z)) continue;
				spots.push({ x, z, m: m.idx, pine: rnd() < 0.55, s: 1.1 + rnd() * 0.8, tint: rnd(), delay: 0.5 + Math.hypot(lx, z) * 0.04 + rnd() * 0.2 });
			}
		}
		const plane = (w, h) => new THREE.PlaneGeometry(w, h).translate(0, h / 2, 0);
		const pineMesh = new THREE.InstancedMesh(plane(0.8, 1.1), new THREE.MeshStandardMaterial({ map: TEX.pine, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.95 }), spots.filter((t) => t.pine).length);
		const roundMesh = new THREE.InstancedMesh(plane(0.86, 1.0), new THREE.MeshStandardMaterial({ map: TEX.round, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.95 }), spots.filter((t) => !t.pine).length);
		const col = new THREE.Color();
		let ip = 0, ir = 0;
		for (const t of spots) {
			t.mesh = t.pine ? pineMesh : roundMesh;
			t.i = t.pine ? ip++ : ir++;
			t.mesh.setColorAt(t.i, col.set(pick(LEAVES)).offsetHSL((t.tint - 0.5) * 0.05, 0, (t.tint - 0.5) * 0.12));
		}
		forest.trees = spots;
		forest.meshes = [pineMesh, roundMesh];
		for (const im of forest.meshes) { im.castShadow = true; im.frustumCulled = false; scene.add(im); }
	}
	const _m4 = new THREE.Matrix4(), _qy = new THREE.Quaternion(), _qx = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3();
	const _ax = new THREE.Vector3(1, 0, 0), _ay = new THREE.Vector3(0, 1, 0);
	let forestStill = false;
	function stepForest() {
		// (only while they're folding up; then they stand still)
		const busy = rt - popAt < 3.2;
		if (!busy && forestStill) return;
		for (const t of forest.trees) {
			_qy.setFromAxisAngle(_ay, FACE[t.m]);
			_qx.setFromAxisAngle(_ax, busy ? hinge(t.delay) : -LEAN);
			_qy.multiply(_qx);
			_m4.compose(_p.set(t.x, -0.05, t.z), _qy, _s.set(t.s, t.s, t.s));
			t.mesh.setMatrixAt(t.i, _m4);
		}
		for (const im of forest.meshes) im.instanceMatrix.needsUpdate = true;
		forestStill = !busy;
	}

	/* the cameras: one a wall, each looking down on its own village */

	const PITCH = 60 * Math.PI / 180;
	const FOV = 36;
	const FWD = [new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 0, -1), new THREE.Vector3(1, 0, 0)];
	const cams = FWD.map(function (f, i) {
		const cam = new THREE.PerspectiveCamera(FOV, W / H, 0.5, 140);
		fitCamera(cam, f, new THREE.Vector3((i - 1) * LX, 0, 0));
		return cam;
	});
	// After Temple of Coins: the village's near edge just above the score
	// capsules, its far edge just under the clock.
	function fitCamera(cam, f, centre) {
		const near = f.clone().multiplyScalar(-HALF).add(centre), far = f.clone().multiplyScalar(HALF).add(centre);
		const dir = new THREE.Vector3(f.x * Math.cos(PITCH), -Math.sin(PITCH), f.z * Math.cos(PITCH));
		const place = (d, aim) => {
			const target = f.clone().multiplyScalar(aim).add(centre);
			cam.position.copy(target).addScaledVector(dir, -d);
			cam.lookAt(target);
			cam.updateMatrixWorld();
		};
		const y = (v) => v.clone().project(cam).y;
		const TOP = 0.8, BOTTOM = -0.78;
		let lo = 4, hi = 90;
		for (let i = 0; i < 40; i++) {
			const d = (lo + hi) / 2;
			let a = -HALF, b = HALF;
			for (let j = 0; j < 40; j++) {
				const aim = (a + b) / 2;
				place(d, aim);
				if ((y(near) + y(far)) / 2 > (TOP + BOTTOM) / 2) a = aim; else b = aim;
			}
			place(d, (a + b) / 2);
			if (y(far) - y(near) > TOP - BOTTOM) lo = d; else hi = d;
		}
	}
	function views() {
		const w = renderer.domElement.width, h = renderer.domElement.height;
		return cams.map((camera, i) => {
			const x0 = Math.round(i * w / 3), x1 = Math.round((i + 1) * w / 3);
			return { camera, x: x0, y: 0, width: x1 - x0, height: h };
		});
	}
	const _v = new THREE.Vector3();
	// a point in village m (its own x, z) on its wall
	function proj(m, x, y, z) {
		_v.set(mazes[m].cx + x, y, z);
		return toScreen(_v, cams[m], m * W, 0, W, H) || { x: m * W + W / 2, y: H / 2 };
	}

	/* every frame: the 3D catches up with the game */

	let rt = 0;
	const tmpC = new THREE.Color();
	function lightAt(k) {
		// 0 night, 0.5 dawn, 1 morning
		const a = k < 0.5 ? NIGHT_LIGHT : DAWN_LIGHT, b = k < 0.5 ? DAWN_LIGHT : DAY_LIGHT, u = easeInOut(k < 0.5 ? k * 2 : (k - 0.5) * 2);
		hemi.color.copy(a.hemiSky).lerp(b.hemiSky, u);
		hemi.groundColor.copy(a.hemiGround).lerp(b.hemiGround, u);
		hemi.intensity = lerp(a.hemi, b.hemi, u);
		moon.color.copy(a.sun).lerp(b.sun, u);
		moon.intensity = lerp(a.sunI, b.sunI, u);
		moon.position.copy(a.pos).lerp(b.pos, u);
		scene.environmentIntensity = lerp(a.env, b.env, u);
		renderer.toneMappingExposure = lerp(a.exp, b.exp, u);
	}
	const dawnK = () => (dawnT < 0 ? 0 : easeInOut(between(dawnT, 1.4, 7.5)));

	function update3D(dt) {
		rt += dt;
		const dk = dawnK();
		const sky = skyAt(dk);
		scene.background.set(sky.top);
		lakeU.uTime.value = rt;
		lakeU.uTop.value.set(sky.top);
		lakeU.uHor.value.set(sky.hor);
		lakeU.uStars.value = 0;
		lakeU.uGlint.value.setRGB(lerp(0.6, 1.6, dk), lerp(0.7, 1.2, dk), lerp(1.0, 0.7, dk));
		lightAt(dk);
		// the cutouts folding up
		if (rt - popAt < 3) { for (const p of pops) p.pivot.rotation.x = hinge(p.delay, p.lean); pops.settled = false; }
		else if (!pops.settled) { for (const p of pops) p.pivot.rotation.x = -p.lean; pops.settled = true; }
		stepForest();

		for (const m of mazes) {
			// windows, and the lamps
			for (const h of m.cottages) {
				const out = dawnT < 0 ? 0 : between(dawnT, h.outAt, h.outAt + 0.25);
				const flick = dawnT < 0 ? 1 + Math.sin(rt * 3 + h.c * 7) * 0.04 : 1;
				h.mat.emissiveIntensity = HOUSE.glow * (1 - out) * flick;
				h.glow.material.opacity = (1 - out);
				// the villagers fold up out of the door, step out, stretch and wave
				const v = h.villager;
				if (!v) continue;
				if (dawnT >= h.wakeAt) {
					const k = dawnT - h.wakeAt;
					v.face.visible = true;
					v.pivot.rotation.x = lerp(-Math.PI / 2 + 0.02, -LEAN, backOut(k / 0.5));
					const walk = easeOut((k - 0.4) / 0.6);
					v.face.position.set(v.x + h.near[0] * walk * 0.45, Math.abs(Math.sin(k * 9)) * 0.03 * (k > 0.4 && k < 1 ? 1 : 0), v.z + h.near[1] * walk * 0.45);
					const stretch = between(k, 1.2, 1.4) * (1 - between(k, 2.3, 2.5));
					v.mat.map = stretch > 0.5 || k > 2.6 ? v.up : v.down;
					v.pivot.scale.y = 1 + stretch * 0.14;
					v.pivot.rotation.z = k > 2.6 ? Math.sin(k * 9) * 0.12 : 0;
				} else v.face.visible = false;
			}
			for (const l of m.lamps) {
				const out = dawnT < 0 ? 0 : between(dawnT, l.outAt, l.outAt + 0.2);
				const f = (1 - out) * (1 + Math.sin(rt * 5 + l.group.position.x * 3) * 0.03);
				l.bulbMat.color.setRGB(lerp(0.3, 3.0, f), lerp(0.28, 2.2, f), lerp(0.25, 1.0, f));
				l.glow.material.opacity = f;
				l.halo.material.opacity = f;
			}
			if (m.bridgeArches) for (const a of m.bridgeArches) a.material.color.setRGB(1.6 + Math.sin(rt * 2) * 0.3, 1.3, 2.4 + Math.sin(rt * 2) * 0.3);
			// fireflies
			const F = m.flies;
			const pa = F.points.geometry.attributes.position, ca = F.points.geometry.attributes.color;
			const fade = 1 - between(dk, 0.05, 0.4);
			F.seeds.forEach(function (s, k) {
				const a = rt * s.s + s.a;
				pa.setXYZ(k, s.x + Math.sin(a) * s.r, s.y + Math.sin(a * 1.7) * 0.25, s.z + Math.cos(a * 0.8) * s.r);
				const b = Math.max(0, Math.sin(rt * (1.3 + s.s) + s.a * 3)) * fade;
				ca.setXYZ(k, 1.8 * b, 2.2 * b, 0.5 * b);
			});
			pa.needsUpdate = true;
			ca.needsUpdate = true;
			// the hourglasses
			for (const h of m.hourglasses) {
				h.setNight(dawnT >= 0 ? 0 : (phase === 'play' ? show.timeLeft() / SECONDS : 1));
				const flip = easeInOut(h.flip);
				h.g.rotation.z = flip * Math.PI;
				h.outer.position.y = Math.sin(flip * Math.PI) * 0.5;
				const top = -HG.bulb + (h.fillTop || 0) * HG.bulb;
				h.stream.visible = flip < 0.05 && (h.sandS > 0.01 || h.pour > 0);
				h.stream.scale.y = Math.max(0.01, -top);
				h.stream.position.y = top / 2;
				h.stream.material.opacity = 0.35 + h.pour * 0.6;
				h.ring.material.opacity = dawnT >= 0 ? 0.6 * (1 - between(dawnT, 1, 2)) : 0.45 + Math.sin(rt * 3) * 0.15 + h.pour * 0.4;
				h.ring.rotation.y = rt * 0.3;
				h.glow.material.opacity = 0.7 + h.pour + (dawnT >= 0 ? between(dawnT, 2.8, 3.2) * (1 - between(dawnT, 3.4, 6)) * 2 : 0);
				// a burst of the banked dreams set free, as it lands upside down
				if (h.flip >= 1 && !h.burst && h.total > 0) h.burst = makeBurst(h);
				if (h.burst) stepBurst(h.burst, dt);
			}
		}

		// dreams
		for (const d of dreams) {
			const u = d.mesh.userData;
			const pop = d.state === 'pop' ? Math.max(0, 1 - Math.max(0, d.t) / 1.2) : 1;
			const appear = d.state === 'rise' ? easeOut(d.t / 0.5) : 1;
			const shrink = d.state === 'bank' ? 1 - easeInOut(Math.max(0, d.t) / 0.6) * 0.7 : 1;
			const s = (d.sweet ? 1.3 : 1) * appear * shrink * (0.8 + pop * 0.2) * (1 + Math.sin(rt * 4 + d.seed) * 0.06);
			d.mesh.scale.setScalar(Math.max(0.001, s));
			d.mesh.position.set(mazes[d.maze].cx + d.x, d.y, d.z);
			const owned = d.owner >= 0;
			u.ring.visible = owned && pop > 0.5;
			if (owned) u.ring.material.color.set(colour(d.owner));
			u.mat.opacity = pop;
			u.face.rotation.y = FACE[d.maze];
			u.pivot.rotation.z = Math.sin(rt * 1.5 + d.seed) * 0.1;   // (a gentle rock as it drifts)
			u.shadow.position.set(mazes[d.maze].cx + d.x, 0.015, d.z);
			u.shadow.visible = d.state !== 'pop' && d.state !== 'bank';
		}

		// catchers
		for (let i = 0; i < count; i++) {
			const e = cat[i], m = cMeshes[i];
			if (!m) continue;
			m.visible = e.seen;
			const u = m.userData;
			u.marks.forEach((k, w) => { k.visible = e.seen && w !== e.maze; k.position.set(mazes[w].cx + e.x, 0.02, e.z); });
			if (!e.seen) { u.line.visible = false; continue; }
			const cx = mazes[e.maze].cx;
			m.position.set(cx + e.x, 0, e.z);
			// facing this village's wall; flipped to face the way they're going across it
			const right = [[0, -1], [1, 0], [0, 1]][e.maze];
			const across = Math.sin(e.face) * right[0] + Math.cos(e.face) * right[1];
			if (Math.abs(across) > 0.3) u.flip = Math.sign(across);
			u.face.rotation.y = FACE[e.maze] + (e.dizzy > 0 ? rt * 12 : 0);   // (dizzy: the paper spins)
			u.body.scale.set(1.35 * u.flip, 1.35, 1.35);
			u.pivot.position.y = Math.abs(Math.sin(e.walk)) * 0.06;
			u.pivot.rotation.z = e.run ? -u.flip * 0.35 : e.dizzy > 0 ? 0 : Math.sin(e.walk) * 0.1;   // (leaning into a dash, rocking as they walk)
			u.ring.scale.setScalar(1.35 * (1 + e.bankFlash * 1.2));
			u.ring.material.opacity = e.cutSafe > 0 && Math.sin(rt * 20) > 0 ? 0.3 : 0.9;
			// the tail's string
			if (e.tail.length) {
				const pts = [new THREE.Vector3(cx + e.x, 0.35, e.z)].concat(e.tail.map((d) => new THREE.Vector3(cx + d.x, d.y, d.z)));
				u.line.geometry.setFromPoints(pts);
				u.line.visible = true;
			} else u.line.visible = false;
		}

		// birds
		for (const b of birds) {
			const k = dawnT < 0 ? -1 : dawnT - b.delay;
			b.g.visible = k > 0;
			if (k <= 0) continue;
			const span = HALF + 4;
			let x = -span + ((k * b.speed) % (span * 2));
			x *= b.dir;
			const fwd = b.maze === FRONT ? [b.dir, 0] : [0, b.dir];   // (across each wall's picture)
			const px = b.maze === FRONT ? x : b.lane + Math.sin(k + b.phase) * 0.5;
			const pz = b.maze === FRONT ? b.lane + Math.sin(k + b.phase) * 0.5 : x;
			b.g.position.set(mazes[b.maze].cx + px, b.y + Math.sin(k * 3 + b.phase) * 0.15, pz);
			b.g.rotation.y = Math.atan2(fwd[0], fwd[1]);
			const flap = Math.sin(k * 18 + b.phase) * 0.8;
			for (const w of b.wings) w.p.rotation.z = w.s * flap;
		}
	}

	// a burst of colourful sparks, rising out of an hourglass as it lands
	function makeBurst(h) {
		const n = 60;
		const pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
		const geo = new THREE.BufferGeometry();
		geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
		geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
		const pts = new THREE.Points(geo, new THREE.PointsMaterial({ size: 0.08, map: TEX.dot, alphaTest: 0.5, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
		pts.frustumCulled = false;
		const parts = [];
		const cols = h.deposits.length ? h.deposits.map((d) => new THREE.Color(colour(d.i))) : [new THREE.Color(LILAC)];
		for (let k = 0; k < n; k++) {
			const c = pick(cols);
			parts.push({ x: 0, y: 1.4, z: 0, vx: rand(-1, 1), vy: rand(1.5, 3.5), vz: rand(-1, 1), c });
		}
		pts.position.set(h.x, 0, h.z);
		mazes[h.maze].group.add(pts);
		return { pts, parts, t: 0 };
	}
	function stepBurst(b, dt) {
		b.t += dt;
		const pa = b.pts.geometry.attributes.position, ca = b.pts.geometry.attributes.color;
		const fade = Math.max(0, 1 - b.t / 4);
		b.parts.forEach(function (p, k) {
			p.vy -= dt * 0.8;
			p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
			pa.setXYZ(k, p.x, p.y, p.z);
			ca.setXYZ(k, p.c.r * 2 * fade, p.c.g * 2 * fade, p.c.b * 2 * fade);
		});
		pa.needsUpdate = true;
		ca.needsUpdate = true;
	}

	/* ---------- drawing (every animation frame) ---------- */

	let last;
	self.draw = function (ctx, time) {
		const now = (time || performance.now()) / 1000;
		const dt = last === undefined ? 0 : Math.min(0.05, Math.max(0, now - last));
		last = now;
		update3D(show.paused ? 0 : dt);
		post.render(views());
		show.frame(ctx, dt, drawWorld);
	};

	const label = (ctx, str, x, y, size, fill, alpha = 1) => art.text(ctx, str, x, y, { size, weight: 800, font: FONT, fill, outline: INK, outlineWidth: Math.max(4, size * 0.18), alpha });

	// no sky at night (just the woods); at dawn a warm wash over every wall's far edge, and the sun
	function drawSky(ctx, w) {
		const dk = dawnK();
		if (dk <= 0) return;
		const sky = skyAt(dk);
		const x0 = w * W, BAND = 112;
		const g = ctx.createLinearGradient(0, 0, 0, BAND);
		const a = Math.round(between(dk, 0, 0.4) * 255).toString(16).padStart(2, '0');
		g.addColorStop(0, sky.hor + a);
		g.addColorStop(1, sky.hor + '00');
		ctx.fillStyle = g;
		ctx.fillRect(x0, 0, W, BAND);
		if (dk > 0.15) {
			// the sun, rising
			const sy = lerp(150, 50, easeOut(between(dk, 0.15, 0.9)));
			const sx = x0 + W * 0.28;
			const glow = ctx.createRadialGradient(sx, sy, 0, sx, sy, 120);
			glow.addColorStop(0, 'rgba(255,240,180,0.9)');
			glow.addColorStop(1, 'rgba(255,180,100,0)');
			ctx.fillStyle = glow;
			ctx.fillRect(sx - 120, Math.max(0, sy - 120), 240, 240);
			ctx.fillStyle = '#fff3c0';
			ctx.beginPath(); ctx.arc(sx, sy, 30, 0, Math.PI * 2); ctx.fill();
		}
	}

	// words over the 3D, on every wall
	function drawWorld(ctx) {
		if (!count && phase === 'off') {
			for (let w = 0; w < 3; w++) drawSky(ctx, w);
			return;
		}
		const playing = phase === 'tutorial' || phase === 'play';
		for (let w = 0; w < 3; w++) {
			const m = mazes[w];
			ctx.save();
			ctx.beginPath();
			ctx.rect(w * W, 0, W, H);
			ctx.clip();
			drawSky(ctx, w);
			// sleepers' Zzz, over the roofs
			if (dawnT < 0) {
				for (const h of m.cottages) {
					if (!h.snore) continue;
					const k = ((rt * 0.35 + h.zzz) % 1);
					const p = proj(w, h.x + 0.1 + k * 0.4, h.top + 0.1 + k * 1.0, h.z);
					label(ctx, 'z', p.x, p.y, 18 + k * 16, '#c8d4ff', Math.sin(k * Math.PI) * 0.75);
				}
			}
			if (playing || phase === 'intro') {
				// the village's name, and who's in it
				const here = cat.map((e, i) => i).filter((i) => cat[i].seen && cat[i].maze === w);
				const nx = w * W + W * [0.2, 0.27, 0.8][w];   // (between the clock and the corner without a bridge)
				art.text(ctx, m.name, nx, 40, { size: 28, weight: 800, font: TITLE_FONT, fill: w === FRONT ? MOON : LILAC, outline: INK, outlineWidth: 6 });
				here.forEach((i, k) => art.circle(ctx, nx + (k - (here.length - 1) / 2) * 28, 74, 10, { fill: colour(i), stroke: INK, lineWidth: 3 }));
				if (shower.maze === w) label(ctx, 'DREAM SHOWER! ' + Math.ceil(shower.t), nx, 104, 22, Math.sin(rt * 8) > 0 ? '#ff9ad6' : MOON);
				// the bridges
				for (const pad of m.pads) {
					const p = proj(w, pad.x, 1.1, pad.z);
					label(ctx, 'TO ' + mazes[pad.to].short, p.x, p.y, 22, w === FRONT ? LILAC : MOON, 0.9);
				}
				// the hourglasses
				for (const h of m.hourglasses) {
					const p = proj(w, h.x, 1.9, h.z);
					label(ctx, 'BANK HERE', p.x, p.y, 24, MOON, 0.85 + Math.sin(rt * 3) * 0.15);
				}
			}
			// each catcher: what they carry, their state
			for (let i = 0; i < count; i++) {
				const e = cat[i];
				if (!e.seen) continue;
				if (e.maze !== w) {
					if (!playing) continue;
					const p = proj(w, e.x, 0.3, e.z);
					label(ctx, mazes[e.maze].short, p.x, p.y, 16, colour(i), 0.55);
					continue;
				}
				const p = proj(w, e.x, 0.95, e.z);
				// held back by a house: a dotted line from the hotspot to where they're really standing
				if (playing && e.tx !== undefined && !e.run && Math.hypot(e.tx - e.x, e.tz - e.z) > 0.45) {
					const a = proj(w, e.x, 0.05, e.z), b = proj(w, e.tx, 0.05, e.tz);
					ctx.save();
					ctx.setLineDash([10, 12]);
					ctx.lineDashOffset = -rt * 40;
					ctx.lineWidth = 6;
					ctx.strokeStyle = colour(i);
					ctx.globalAlpha = 0.8;
					ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
					ctx.setLineDash([]);
					ctx.beginPath(); ctx.arc(b.x, b.y, 16, 0, Math.PI * 2); ctx.stroke();
					ctx.restore();
					label(ctx, 'GO ROUND!', a.x, a.y - 70, 22, colour(i), 0.6 + Math.sin(rt * 8) * 0.3);
				}
				if (!e.tail.length) continue;
				const k = chainOf(e.tail.length);
				label(ctx, String(e.tail.length) + (k > 1 ? '  ×' + k : ''), p.x, p.y, 28, k > 1 ? MOON : 'white');
			}
			// numbers rising
			for (const f of floaters) {
				if (f.maze !== w) continue;
				const p = proj(w, f.x, 0.9 + f.t * 0.9, f.z);
				label(ctx, f.text, p.x, p.y, 30 * f.size, f.fill, clamp(2 - f.t * 1.4, 0, 1));
			}
			ctx.restore();
		}
	}

	function drawBanner(ctx) {
		if (!banner || banner.t > 3.4) return;
		const a = clamp((3.4 - banner.t) / 0.5, 0, 1);
		show.onWalls(ctx, function (c) {
			show.slam(c, banner.title, W / 2, 300, 88, banner.t, { font: TITLE_FONT, exact: true, fill: LILAC, alpha: a });
			if (banner.sub) show.slam(c, banner.sub, W / 2, 395, 46, banner.t - 0.4, { fill: 'white', alpha: a });
		});
	}

	// the catcher, flat, for the show's screens
	function drawCatcher2D(ctx, n, x, y, size) {
		const r = size * 0.36;
		const cy = y - r * 1.05;
		art.circle(ctx, x, y - 2, r * 0.9, { fill: 'rgba(0,0,0,0.25)' });
		art.circle(ctx, x, cy, r, { fill: colour(n), stroke: INK, lineWidth: Math.max(3, size * 0.04) });
		ctx.save();
		ctx.fillStyle = colour(n);
		ctx.strokeStyle = INK;
		ctx.lineWidth = Math.max(3, size * 0.04);
		ctx.beginPath();
		ctx.moveTo(x - r * 0.8, cy - r * 0.55);
		ctx.quadraticCurveTo(x - r * 0.1, cy - r * 2.0, x + r * 1.1, cy - r * 1.3);
		ctx.lineTo(x + r * 0.8, cy - r * 0.55);
		ctx.closePath();
		ctx.fill(); ctx.stroke();
		ctx.fillStyle = 'white';
		ctx.beginPath(); ctx.ellipse(x, cy - r * 0.55, r * 0.9, r * 0.2, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
		ctx.beginPath(); ctx.arc(x + r * 1.1, cy - r * 1.3, r * 0.2, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
		ctx.restore();
		for (const s of [-1, 1]) {
			art.circle(ctx, x + s * r * 0.33, cy + r * 0.05, r * 0.2, { fill: 'white', stroke: INK, lineWidth: 2 });
			art.circle(ctx, x + s * r * 0.33, cy + r * 0.08, r * 0.09, { fill: INK });
		}
	}

	/* ---------- input ---------- */

	self.setPlayers = function (players) {
		latest = players;
	};

	/* ---------- debug ---------- */

	if (show.menu && show.menu.drow) {
		const $row = show.menu.drow('DREAMS');
		show.menu.dbutton('SHOWER', function () {
			if (!count) return;
			if (show.beat !== 'play') show.go('play');
			shower.next = 0;
		}, LILAC).appendTo($row);
		show.menu.dbutton('DAWN', function () {
			if (!count) return;
			if (show.beat !== 'play') show.go('play');
			show.setTimeLeft(3);
		}, '#ffd36a').appendTo($row);
	}

	self.state = () => Object.assign(show.state(), {
		scores: scores.slice(),
		phase,
		mazes: cat.map((e) => e.maze),
		tails: cat.map((e) => e.tail.length),
		dreams: mazes.map((m) => dreams.filter((d) => d.maze === m.idx && d.owner === -1).length),
		banked: mazes.map((m) => m.hourglasses.map((h) => h.total)),
		dawn: dawnT,
	});

	self.test = {
		skipTo(id) { show.go(id); },
		jump(id) { show.go(id); },
	};

	self.fini = function () {
		unlisten();
		show.fini();
		post.dispose();
		envTex.dispose();
		renderer.dispose();
		renderer.forceContextLoss();
	};

	show.go('squad');
	if (playersMeta) stage.timeout(() => initGame(playersMeta.length));
	else show.pickPlayers(initGame);
});
