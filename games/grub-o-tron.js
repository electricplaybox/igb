/*
 * Fission Chips (id grub-o-tron, its first name)
 *
 * The last fast-food joint after the end of the world. The players are its
 * cyborg cooks (part survivor, part kitchen robot: a whisk for an arm, a
 * fryer for a belly), and the customers are the mutants who crawl in from
 * the wasteland demanding food nobody should eat.
 *
 * Every wall is a side-on view of its stretch of the kitchen: a counter
 * right across it, its devices standing on it.
 *   LEFT WALL    THE OLD WAYS: the CHOPPER, FRYER, GRILLER and SOAKER
 *   FRONT WALL   the GRABBER (a teleport hatch: ingredients beam in, left),
 *                the mutants behind the counter, each with a SERVER in
 *                front (middle), and the BINNER (a void chute, right)
 *   RIGHT WALL   THE NEW WAYS: the CRUSHER, MUTATOR, WARPER and FREEZER
 * Each player's cook stands along the bottom of every wall, rising into
 * view as they walk over to it (so near a corner, they're on two walls).
 *
 * To use a device, walk to it and tap it: a tap only counts for a player
 * close enough to reach that spot, and their cook acts it out.
 *   the GRABBER   tap with empty hands: grab what's beamed in
 *   a device      tap holding food: it goes in; tap when it's done to take it
 *   the SERVER    tap a mutant holding what it ordered: you hand it over
 *   the BINNER    tap holding anything: gone
 * Working the devices:
 *   CHOPPER   tap, again and again
 *   FRYER     cooks by itself; take it out while it's golden, or it burns
 *   GRILLER   cooks by itself, but tap it to flip when it says FLIP!
 *   SOAKER    stay in front of it and sway from side to side
 *   CRUSHER   squat in front of it (or tap)
 *   MUTATOR   tap when the needle's in the green
 *   WARPER    cooks by itself into another dimension, and comes back in a
 *             portal on some other wall: go and tap it
 *   FREEZER   stay in front of it and hold still
 * Burnt food left sitting starts a fire (tap it out, or it spreads). Every
 * device is named for what it does, and the hint over each cook is the same
 * thing in two words: GRAB IT, FRY IT, SOAK IT, SERVE IT, BIN IT.
 *
 * Score: a finished dish pays everyone who had a hand in it (grabbed it,
 * worked it, carried it, served it) its price plus a tip for speed. The
 * shifts ramp over the ten minutes: more windows, longer recipes, less
 * patience, and from the second shift, trouble (grease fires, a jammed
 * grabber, dimensional leaks, the Overlord's feast).
 *
 * Drawn in 3D (three.js), each wall through its own orthographic camera,
 * a little above the counter; the words, tickets and prompts are 2D over it.
 *
 * Input: px / pz (where you are along each wall and how near it; pz is 1 at
 * the front wall), py (squats), movement (sway, hold still) and touches on
 * the walls, from players near enough to reach that spot.
 */
import * as THREE from '../lib/three/three.module.min.js';
import { createWallComposer, createWallRig, canvasTexture, environmentFromShader, toScreen } from '../lib/three/walls.js';
import { mergeGeometries } from '../lib/three/addons/utils/BufferGeometryUtils.js';

IGB.register('grub-o-tron', function GrubOTron(stage, playersMeta) {

	const self = this;
	const { W, H } = IGB;
	const WIDTH = IGB.WIDTH || W * 3;
	const art = IGB.art;
	const SECONDS = 600;
	const FONT = 'Rubik';
	const INK = '#0b0d0c';

	/* ---------- tuning ---------- */

	// Where on each wall things happen (along it, 0..1): the outer eighth at
	// each end of every wall is left empty, and on the side walls so is the
	// back quarter of the room (the left wall's along runs back to front, the
	// right wall's front to back). The side walls' four devices share what's left.
	const ACTIVE = [[0.25, 0.875], [0.125, 0.875], [0.125, 0.75]];
	const SLOT_W = (ACTIVE[0][1] - ACTIVE[0][0]) / 4;          // a side-wall device's share of its wall
	const slotAlong = (w, k) => ACTIVE[w][0] + (k + 0.5) * SLOT_W;
	const REACH = { out: 0.25, along: 0.2 };   // a touch counts for a player this near the wall (room widths) and this near the spot along it
	const FRONT_L = ACTIVE[1][0] * W, FRONT_R = ACTIVE[1][1] * W;   // the front wall's active stretch (world px across it):
	const HATCH = FRONT_L, CHUTE = FRONT_R;   // (the mutants' windows span it)
	// the food hatches (each ingredient its own place to grab it from) and the BINNER, in
	// among the tools on the side walls; the front wall is the three delivery windows
	const DISPENSERS = [{ ing: 'spud', wall: 0, slot: 0 }, { ing: 'mutato', wall: 0, slot: 2 }, { ing: 'slop', wall: 2, slot: 1 }];
	const BIN = { wall: 2, slot: 3 };
	const WINDOWS = 3;
	const CHOP_TAPS = 6;
	const SALT_TAPS = 4;          // (shakes of the salter)
	const JAM_TAPS = 6;
	const ACT_TIME = 0.6;         // how long a cook takes to act out a tap
	const FRY = { cook: 5, burn: 6 };              // seconds to golden, then golden this long
	const GRILL = { flipAt: 2.2, flipBy: 5.2, cook: 7.5, burn: 6.5 };
	const STIR_NEED = 1.0;        // room widths of swaying, in all
	const PRESS = { squats: 3, tap: 0.15, down: 0.62, up: 0.5 };
	const INJECT = { period: 1.6, zone: 0.11, lockout: 0.7 };
	const WARP_TIME = 4;
	const CRYO = { need: 3, still: 0.12, thaw: 0.15 };   // seconds held still; slower than this (room widths a second) is still
	const FIRE = { hp: 5, after: 6, spread: 12 };       // taps to put out; seconds burnt food sits before it lights; and before a fire spreads
	const PATIENCE = { 0: 999, 1: 66, 2: 78, 3: 105, 4: 140 };
	const PRICE = { 0: 20, 1: 20, 2: 40, 3: 75, 4: 150 };
	const STREAK = { every: 5, bonus: 50 };
	const MAX_PORTALS = 6;

	// the shifts, by the clock (seconds left when each starts)
	const SHIFTS = [
		{ from: 600, name: 'BREAKFAST SPUDS', windows: 2, tiers: [1], gap: 6, patience: 1.0 },
		{ from: 450, name: 'LUNCHTIME MELTDOWN', windows: 3, tiers: [1, 1, 2], gap: 4.5, patience: 0.95, every: 75 },
		{ from: 300, name: 'HAPPY HOUR HALF-LIFE', windows: 3, tiers: [1, 2, 2, 3], gap: 3.5, patience: 0.9, every: 55 },
		{ from: 150, name: 'MIDNIGHT FALLOUT FRY-UP', windows: 4, tiers: [2, 2, 3, 3], gap: 2.5, patience: 0.85, every: 40, vip: true },
	];

	/* ---------- the menu ---------- */

	const INGS = {
		spud: { name: 'GLOW SPUD', short: 'SPUD', colour: '#ffe12a', glow: '#fff27a' },
		mutato: { name: 'MUTATO', short: 'MUTATO', colour: '#a44aff', glow: '#d08aff' },
		slop: { name: 'SLOP', short: 'SLOP', colour: '#7aff3a', glow: '#c8ff8a' },   // (was slime dip: the user asked for slop)
		roach: { name: 'RAD-ROACH', short: 'ROACH', colour: '#b07a3a', glow: '#9dff3a' },
		eel: { name: 'SEWER EEL', short: 'EEL', colour: '#6a46a0', glow: '#c48aff' },
		shroom: { name: 'GLOWSHROOM', short: 'SHROOM', colour: '#2ad8c9', glow: '#3af2ff' },
		ooze: { name: 'OOZE CUBE', short: 'OOZE', colour: '#8ae04a', glow: '#e9ff4a' },
		eye: { name: 'LAB EYEBALL', short: 'EYEBALL', colour: '#f2f0e6', glow: '#ff2d8f' },
		tentacle: { name: 'TENTACLE', short: 'TENTACLE', colour: '#e8708f', glow: '#ff9ac0' },
	};

	const STATIONS = [
		// (four tools, each named for what it does, mixed in with the food hatches along both side walls)
		{ kind: 'chop', wall: 0, slot: 1, name: 'CHOPPER', adj: 'CHIPPED', colour: '#ff3b3b' },
		{ kind: 'fry', wall: 0, slot: 3, name: 'FRYER', adj: 'FRIED', colour: '#ff9a1a' },
		{ kind: 'salt', wall: 2, slot: 0, name: 'SALTER', adj: 'SALTED', colour: '#2ae8ff' },
		{ kind: 'warp', wall: 2, slot: 2, name: 'WARPER', adj: 'WARPED', colour: '#4a6aff' },
	];
	const KIND = {};
	for (const d of STATIONS) KIND[d.kind] = d;

	// tier, name, parts: [ingredient, ...stations in order]. All of it fancy, radioactive chips:
	// spuds and mutatos chopped and fried, salted, warped; a bowl of slop on the side
	const RECIPES = [
		{ tier: 1, name: 'GLOW CHIPS', parts: [['spud', 'chop', 'fry']] },
		{ tier: 1, name: 'PURPLE MUTATO CHIPS', parts: [['mutato', 'chop', 'fry']] },
		{ tier: 1, name: 'A NUKED SPUD', parts: [['spud', 'fry']] },
		{ tier: 1, name: 'MUTATO FROM ELSEWHERE', parts: [['mutato', 'warp']] },
		{ tier: 2, name: 'SALT & SCREAMER CHIPS', parts: [['spud', 'chop', 'fry', 'salt']] },
		{ tier: 2, name: 'QUANTUM CHIPS', parts: [['spud', 'chop', 'fry', 'warp']] },
		{ tier: 2, name: 'FANCY MUTATO FRIES', parts: [['mutato', 'chop', 'fry', 'salt']] },
		{ tier: 2, name: 'INTERDIMENSIONAL WEDGES', parts: [['mutato', 'chop', 'warp', 'fry']] },
		{ tier: 3, name: 'CHIPS \'N\' SLOP', parts: [['spud', 'chop', 'fry'], ['slop']] },
		{ tier: 3, name: 'DOUBLE MUTANT FRIES', parts: [['spud', 'chop', 'fry'], ['mutato', 'chop', 'fry']] },
		{ tier: 3, name: 'LOADED FALLOUT FRIES', parts: [['mutato', 'chop', 'fry', 'salt'], ['slop', 'warp']] },
	];
	const FEAST = { tier: 4, name: 'THE OVERLORD\'S MEGA BUCKET', parts: [['spud', 'chop', 'fry', 'salt'], ['mutato', 'chop', 'warp', 'fry'], ['slop']] };
	const PRACTICE = { tier: 0, name: 'CHIPS, ANY WAY YOU LIKE', parts: [['*', '*']] };

	// The customers: flat painted characters from the user's sheet (2026-12-01, the user asked:
	// "use these characters in place of the 3D customers"), cut-outs standing in the 3D kitchen.
	// sprite: which figure on the sheet (CUSTOMER_SHEET below)
	const TYPES = [   // (the TV-headed line-up, 2026-12-10: the user asked; phos: the colour of their screen's face)
		{ id: 'herald', name: 'BROTHER STATIC', skin: '#e8a83a', sprite: 0, phos: '#ffb84a' },
		{ id: 'wrench', name: 'LIL\' WRENCH', skin: '#e8d8c0', sprite: 1, phos: '#7aff7a' },
		{ id: 'brick', name: 'BIG RED', skin: '#e0583a', sprite: 2, phos: '#ffb84a' },
		{ id: 'hood', name: 'THE BLUE HOOD', skin: '#6a9ac8', sprite: 3, phos: '#7ad8ff' },
		{ id: 'nana', name: 'NANA CHANNEL', skin: '#f0a040', sprite: 4, phos: '#7aff7a' },
		{ id: 'saint', name: 'SAINT SIGNAL', skin: '#f0e0c0', sprite: 6, phos: '#ffe08a' },
		{ id: 'enforcer', name: 'THE ENFORCER', skin: '#9a9a9a', sprite: 7, phos: '#7ad8ff' },
		{ id: 'sparky', name: 'SPARKY', skin: '#e8b84a', sprite: 8, phos: '#9dff6a' },
	];
	// each figure's box on the sheet: the user's line-up, each figure cut out on its own
	// (three overlapped) and set in a row, 2037 × 636 px ([x0, y0, x1, y1]); the embedded copy is
	// 1528 px wide. Source: tools/out/customers-lineup-src.webp, the cut-outs customers-lineup.webp.
	const SHEET = { w: 2037, y0: 0, h: 636 };
	const SPRITES = [[10, 10, 257, 626], [267, 10, 451, 494], [461, 10, 686, 475], [696, 10, 859, 485], [869, 10, 1122, 383], [1132, 10, 1378, 557], [1388, 10, 1598, 501], [1608, 10, 1817, 461], [1827, 10, 2027, 503]];
	// the dark screens on their TV heads, in the same px (the many-headed one has four)
	const SCREENS = [[[138, 183, 216, 255]], [[335, 75, 407, 127]], [[556, 36, 648, 106]], [[767, 46, 849, 110]], [[960, 70, 1050, 142]], [[1230, 134, 1310, 194], [1300, 50, 1370, 116], [1142, 70, 1208, 128], [1228, 18, 1282, 64]], [[1466, 81, 1554, 159]], [[1693, 21, 1781, 103]], [[1891, 93, 1985, 177]]];
	// The machines, the food heaps and the food itself: flat low-poly sprites in the characters'
	// style, drawn by ChatGPT (2026-12-01, the user asked), two 4×2 sheets (source 1774 × 887 px;
	// boxes [x0, y0, x1, y1] in those px; the embedded copies are 1100 px wide). Originals in
	// tools/out/fc-sprites.
	const PROP_SHEETS = {
		dev: { w: 1774, h: 887, url: 'data:image/webp;base64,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',
			// chopper, fryer, salter, warper, binner, spud heap, mutato heap, slop bowl
			boxes: [[31, 23, 410, 433], [473, 24, 852, 430], [951, 23, 1252, 429], [1346, 12, 1753, 430], [48, 465, 375, 879], [459, 537, 854, 868], [898, 518, 1304, 868], [1352, 520, 1752, 873]] },
		food: { w: 1774, h: 887, url: 'data:image/webp;base64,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',
			// spud, mutato, slop, spud sticks, mutato sticks, spud chips in a cone, mutato chips in a cone, burnt
			boxes: [[76, 149, 366, 411], [515, 98, 822, 411], [948, 92, 1264, 410], [1371, 142, 1729, 413], [44, 590, 403, 857], [536, 492, 803, 857], [972, 498, 1245, 857], [1395, 489, 1705, 856]] },
	};
	const DEV_SPRITE = { chop: 0, fry: 1, salt: 2, warp: 3, bin: 4, spud: 5, mutato: 6, slop: 7 };
	// A prop sprite: always facing whichever wall's camera is drawing it, standing on its bottom
	// edge, `tall` high (its own units); one texture view per box, sharing the sheet's image
	const propTex = {}, propViews = {};
	function propSprite(sheet, i, tall, tint) {
		const sh = PROP_SHEETS[sheet], b = sh.boxes[i];
		if (!propTex[sheet]) {
			propViews[sheet] = [];
			propTex[sheet] = new THREE.TextureLoader().load(sh.url, () => propViews[sheet].forEach((t) => { t.needsUpdate = true; }));
			propTex[sheet].colorSpace = THREE.SRGBColorSpace;
		}
		const key = sheet + i + (tint || '');
		if (!propViews[key]) {
			const t = propTex[sheet].clone();
			t.colorSpace = THREE.SRGBColorSpace;
			t.offset.set(b[0] / sh.w, 1 - b[3] / sh.h);
			t.repeat.set((b[2] - b[0]) / sh.w, (b[3] - b[1]) / sh.h);
			t.anisotropy = 4;
			if (propTex[sheet].image) t.needsUpdate = true;
			propViews[sheet].push(t);
			const mat = new THREE.SpriteMaterial({ map: t, alphaTest: 0.5, transparent: false });
			if (tint) mat.color.set(tint);
			propViews[key] = mat;
		}
		const sp = new THREE.Sprite(propViews[key]);
		sp.center.set(0.5, 0);
		sp.scale.set(tall * (b[2] - b[0]) / (b[3] - b[1]), tall, 1);
		return sp;
	}
	const CUSTOMER_SHEET = 'data:image/webp;base64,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';
	// (the old human mutants, blob/cyclops/mold/pigeon/skull/squid/fungus, are still in MUTANT_3D, unused)
	const HELLO = [
		'I HAVE FOUR STOMACHS AND THEY ALL WANT CHIPS', 'MAKE THEM GLOW', 'EXTRA RADIATION ON MINE', 'CRISPY. CRUNCHY. CONTAMINATED.',
		'MY OTHER HEAD WANTS FRIES TOO', 'I WALKED HERE FROM THE CRATER FOR THESE', 'IS THE SALT RADIOACTIVE? GOOD', 'DO YOU TAKE BOTTLE TEETH?',
		'I\'LL KNOW IF THEY\'RE FRESH', 'HURRY, I\'M STILL MUTATING', 'I SMELL FEAR. AND FRYER OIL.', 'CHIPS, CHROME-PEOPLE. NOW.',
	];
	const YUM = [
		'MY THIRD STOMACH SINGS', 'TASTES LIKE THE OLD WORLD', 'I CAN SEE SOUNDS NOW', 'FIVE STARS. FIVE EYES.',
		'I GREW A NEW TONGUE FOR THIS', 'DELICIOUSLY ILLEGAL', 'IT BIT ME BACK. PERFECT.', 'WORTH THE RADIATION',
	];
	const GRR = [
		'ZERO STARS. NEGATIVE STARS.', 'I\'LL EAT THE CHAIR INSTEAD', 'I\'M TELLING THE WARLORD', 'MY HEADS ARE LEAVING',
		'THE WASTELAND HAS BETTER SERVICE', 'I\'LL HAUNT YOUR FRYER',
	];
	const NOPE = ['THAT\'S NOT WHAT I ORDERED!', 'DO I LOOK LIKE I EAT THAT?', 'WRONG! READ THE TICKET!', 'NOPE. NOT TODAY.'];


	/* ---------- helpers ---------- */

	const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
	const lerp = (a, b, k) => a + (b - a) * k;
	const pick = (list) => list[Math.floor(Math.random() * list.length)];
	const colourOf = (i) => (window.PLAYER_COLORS || [])[i] || '#fff';
	function hex(c) {
		const m = /^#?([0-9a-f]{6})$/i.exec(c);
		if (!m) return [255, 255, 255];
		const n = parseInt(m[1], 16);
		return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
	}
	function mix(a, b, k) {
		const x = hex(a), y = hex(b);
		return 'rgb(' + x.map((v, i) => Math.round(lerp(v, y[i], k))).join(',') + ')';
	}
	// a little seeded random, so the grime is the same every time
	function seeded(seed) {
		let s = seed >>> 0;
		return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
	}

	/* ---------- state ---------- */

	let count = 0;
	let scores = [];
	let latest = [];
	const chefs = [];
	let stations = [];
	const customers = [null, null, null, null];
	const slotWait = [0, 0, 0, 0];
	let disp = [];                // the food hatches: each its ingredient, jammed or not
	let binFlash = 0;
	let portals = [];
	let floaters = [];
	let ripples = [];
	let banner = null;
	let phase = 'off';            // 'tutorial', 'intro', 'play' or 'off'
	let shiftNo = 0;
	let eventIn = 0;
	let vipPending = false;
	let served = 0, walkouts = 0, streak = 0, bonus = 0, burns = 0;
	let t = 0;
	let nextId = 1;
	const tut = { held: [], put: [], served: 0, moved: [] };

	/* ---------- the show ---------- */

	const show = new Showtime(stage, {
		id: 'grub-o-tron',
		seconds: SECONDS,
		players: () => count,
		scores: () => scores,
		bonus: () => bonus,
		bonusLabel: 'STREAK BONUS',
		music: false,
		theme: { accent: '#FC1992', accent2: '#9E00FF', gold: '#e9ff4a', sky: ['#0d0016', '#200033'], glow: 'rgba(252,25,146,0.35)' },
		rivals: ['THE SCRAP SQUAD', 'BUNKER 9 BUTCHERS', 'TOXIC TASTERS', 'CHROME CHEFS', 'THE GREASE GHOULS', 'MEAT MACHINES', 'RUST BUCKETS', 'WASTELAND WAITERS'],
		drawAvatar(ctx, n, x, y, scale, pose) { drawChef(ctx, n, x, y, 120 * scale, { pose }); },
		menu: { restart: () => { clearKitchen(); show.go('play'); } },
	});

	const TUTORIAL = [
		{ caption: 'WALK TO A FOOD HATCH AND TAP IT', min: 2, max: 30, did: () => chefs.filter((c, i) => tut.held[i]).length >= Math.min(count, 3) },
		{ caption: 'TAKE IT TO A STATION AND TAP IT', min: 2, max: 30, did: () => chefs.filter((c, i) => tut.put[i]).length >= Math.min(count, 3) },
		{ caption: 'COOK IT, THEN TAP A MUTANT', min: 3, max: 45, did: () => tut.served >= Math.min(count, 3) },
	];

	show.sequence([
		{ id: 'squad', length: Infinity },
		show.beats.titleDrop(),
		show.beats.clockIntro(),
		show.beats.visors(),
		show.beats.tutorial({
			steps: TUTORIAL,
			enter() {
				clearKitchen();
				phase = 'tutorial';
				slotWait.splice(0, 4, 0.5, 1, 1.5, 99);
				tut.held = []; tut.put = []; tut.served = 0; tut.moved = [];
			},
			update(dt) { tick(dt); },
		}),
		{
			id: 'intro',
			length: 5,
			enter() { clearKitchen(); phase = 'intro'; scores = scores.map(() => 0); },
			update(dt, bt) { tick(dt); introT = bt; },
			draw(ctx, bt) {
				show.onWalls(ctx, function (c) {
					// (the name in the title's own lettering: neon tubes, then a drip)
					show.slam(c, 'FISSION CHIPS', W / 2, 250, 84, bt - 0.3, { font: 'Monoton', exact: true, fill: '#c8ff5a' });
					show.slam(c, 'IS OPEN!', W / 2, 360, 96, bt - 0.8, { font: 'Rubik Wet Paint', exact: true, fill: '#FC1992' });
					show.slam(c, 'FANCY RADIOACTIVE CHIPS. MADE TO ORDER.', W / 2, 470, 58, bt - 1.5, { fill: 'white' });
				});
			},
		},
		{
			id: 'play',
			length: Infinity,
			enter() {
				if (!stations.length || !disp.length) clearKitchen();   // (jumped straight here, past the tutorial and intro: set the kitchen up)
				phase = 'play';
				shiftNo = -1;
				slotWait.splice(0, 4, 0.8, 2.5, 4, 5);
			},
			update(dt) {
				tick(dt);
				show.record(t, latest.slice(0, count));
			},
			draw(ctx) { drawBanner(ctx); },
		},
		show.beats.timeUp({ enter() { phase = 'off'; banner = null; } }),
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

	// For testing: ?play in the URL skips the picker, title, clock intro and tutorial and goes
	// straight into play (?play=4 for four players; three by default), e.g. index.html?play#grub-o-tron
	const PLAY_NOW = new URLSearchParams(window.location.search).get('play');

	function initGame(n) {
		count = n;
		scores = new Array(n).fill(0);
		for (let i = 0; i < n; i++) {
			chefs.push({ wall: 1, along: (i + 1) / (n + 1), dist: 0.5, x: W + (i + 1) / (n + 1) * W, drawWall: 1, held: null, speed: 0, moved: 0, prev: null, down: false, station: null, work: 0, bob: Math.random() * 6 });
		}
		clearKitchen();   // (the kitchen's there from the start, whichever beat the show goes to)
		show.go(PLAY_NOW === null ? 'title' : 'play');
	}

	function clearKitchen() {
		stations = STATIONS.map((d) => Object.assign({}, d, {
			x0: d.wall * W + (slotAlong(d.wall, d.slot) - SLOT_W / 2) * W, item: null, state: 'idle', t: 0, prog: 0, doneT: 0, burntT: 0,
			fire: 0, fireT: 0, douse: 0, chopT: 0, flipped: false, lock: 0, hit: 0, glow: 0, shake: 0, paddle: 0,
		}));
		for (let k = 0; k < 4; k++) { customers[k] = null; slotWait[k] = 1 + k; }
		disp = DISPENSERS.map((d) => ({ ing: d.ing, jam: 0, shake: 0, flash: 0 }));
		portals = [];
		floaters = [];
		banner = null;
		vipPending = false;
		served = walkouts = streak = bonus = burns = 0;
		for (const c of chefs) c.held = null;
	}

	/* ---------- every frame (in the tutorial, the intro and play) ---------- */

	function tick(dt) {
		t += dt;
		for (let i = 0; i < count; i++) readChef(i, dt);
		stepStations(dt);
		stepCustomers(dt);
		stepPortals(dt);
		stepFx(dt);
		if (phase === 'play') stepShift(dt);
	}

	// where a player is, seen from each wall: how far along it, how near
	function wallsOf(p) {
		return { along: [p.pz, p.px, 1 - p.pz], dist: [p.px, 1 - p.pz, 1 - p.px] };
	}

	function readChef(i, dt) {
		const p = latest[i];
		const c = chefs[i];
		if (!p) return;
		const { along, dist } = wallsOf(p);
		c.alongs = along.map((a) => clamp(a, 0, 1));
		c.dists = dist.map((d) => clamp(d, 0, 1));
		let best = 0;
		for (let w = 1; w < 3; w++) if (c.dists[w] < c.dists[best]) best = w;
		c.wall = best;   // (the wall they're nearest: where their floating words go)
		c.along = c.alongs[best];
		c.dist = c.dists[best];
		const moved = c.prev ? Math.hypot(p.px - c.prev.px, p.pz - c.prev.pz) : 0;
		c.prev = { px: p.px, pz: p.pz };
		c.moved = moved;
		if (dt > 0) c.speed = lerp(c.speed, moved / dt, Math.min(1, dt * 5));
		c.x = best * W + c.along * W;
		// the side-wall device they're standing at, if any (the soaker and the freezer work by being there)
		c.station = null;
		for (const s of stations) {
			const d = c.dists[s.wall];
			if (d < REACH.out && Math.abs(c.alongs[s.wall] - slotAlong(s.wall, s.slot)) < SLOT_W / 2 + 0.02 && (!c.station || d < c.dists[c.station.wall])) c.station = s;
		}
		c.work = Math.max(0, c.work - dt * 2);
		if (c.act) { c.act.t += dt; if (c.act.t > ACT_TIME) c.act = null; }
		// a squat: down past PRESS.down, back up past PRESS.up
		if (typeof p.py === 'number') {
			if (!c.down && p.py > PRESS.down) c.down = true;
			else if (c.down && p.py < PRESS.up) { c.down = false; pump(i); }
		}
	}

	// a cook acts out what their tap did (the avatar matches the action)
	function doing(i, kind) {
		if (i !== undefined && chefs[i]) chefs[i].act = { kind, t: 0 };
	}

	const chefsAt = (s) => chefs.map((c, i) => i).filter((i) => chefs[i].station === s);

	/* ---------- the stations ---------- */

	function stepStations(dt) {
		for (const s of stations) {
			s.glow = Math.max(0, s.glow - dt * 2);
			s.shake = Math.max(0, s.shake - dt * 3);
			s.hit = Math.max(0, s.hit - dt * 5);
			s.lock = Math.max(0, s.lock - dt);
			if (s.fire > 0) {
				s.fireT += dt;
				if (s.fireT > FIRE.spread) { s.fireT = 0; spread(s); }
				continue;
			}
			if (!s.item) continue;
			s.t += dt;
			const here = chefsAt(s);
			if (s.state === 'work') {
				if (s.kind === 'fry' && s.t >= FRY.cook) finish(s);
				else if (s.kind === 'grill') {
					if (!s.flipped && s.t > GRILL.flipBy) burn(s);
					else if (s.flipped && s.t >= GRILL.cook) finish(s);
				} else if (s.kind === 'stir') {
					for (const i of here) {
						if (chefs[i].moved > 0.002) { s.prog += chefs[i].moved / STIR_NEED; s.paddle += chefs[i].moved * 20; credit(s, i); chefs[i].work = 1; }
					}
					if (s.prog >= 1) finish(s);
				} else if (s.kind === 'cryo') {
					const still = here.filter((i) => chefs[i].speed < CRYO.still);
					if (still.length) { s.prog += dt / CRYO.need; for (const i of still) credit(s, i); }
					else s.prog = Math.max(0, s.prog - dt * CRYO.thaw);
					if (s.prog >= 1) finish(s);
				} else if (s.kind === 'warp' && s.t >= WARP_TIME) finish(s);   // (back from elsewhere: take it from the warper)
			} else if (s.state === 'done') {
				s.doneT += dt;
				if (s.kind === 'fry' && s.doneT > FRY.burn) burn(s);
				if (s.kind === 'grill' && s.doneT > GRILL.burn) burn(s);
			} else if (s.state === 'burnt') {
				s.burntT += dt;
				if (s.burntT > FIRE.after) ignite(s);
			}
		}
	}

	function credit(s, i) { if (s.item && !s.item.by.includes(i)) s.item.by.push(i); }

	function finish(s) {
		s.item.steps.push(s.kind);
		s.state = 'done';
		s.doneT = 0;
		s.glow = 1;
		show.fx('glint', 0.6);
		float(s.ui.x, s.ui.prompt - 36, s.kind === 'fry' ? 'GOLDEN!' : 'DONE!', '#9dff3a', 44);
	}

	function burn(s) {
		s.item.burnt = true;
		s.state = 'burnt';
		s.burntT = 0;
		burns++;
		show.fx('fizzle', 0.7);
		float(s.ui.x, s.ui.prompt - 36, 'BURNT!', '#ff4a32', 50);
	}

	function ignite(s) {
		s.fire = 1;
		s.fireT = 0;
		s.douse = 0;
		s.item = null;
		s.state = 'idle';
		show.fx('fireball', 0.8);
		show.shake = Math.max(show.shake, 0.25);
		float(s.ui.x, s.ui.prompt - 36, 'FIRE!', '#ff4a32', 64);
	}

	function spread(s) {
		const next = stations.filter((o) => o.wall === s.wall && Math.abs(o.slot - s.slot) === 1 && o.fire <= 0);
		if (next.length) ignite(pick(next));
	}

	function pump(i) {
		const s = chefs[i].station;
		if (!s || s.kind !== 'press' || s.fire > 0 || s.state !== 'work') return;
		s.prog += 1 / PRESS.squats;
		s.hit = 1;
		credit(s, i);
		chefs[i].work = 1;
		show.fx('stomp', 0.6);
		if (s.prog >= 0.999) finish(s);
	}

	// A tap on a device, from the players in reach of it (nearest first)
	function tapStation(s, hit) {
		const say = (text, fill, size) => float(s.ui.x, s.ui.prompt - 40, text, fill || '#ffffff', size || 34);
		if (s.fire > 0) {
			s.fire--;
			s.shake = 1;
			doing(hit[0], 'douse');
			show.fx('whoosh', 0.6, 1.4);
			if (s.fire <= 0) { say('PUT OUT!', '#8fdcff', 50); show.fx('skip', 0.5); }
			return;
		}
		if (!s.item) {
			const i = hit.find((k) => chefs[k].held && !chefs[k].held.burnt && !chefs[k].held.steps.includes(s.kind) && chefs[k].held.steps.length < 3);
			if (i === undefined) {
				const j = hit.find((k) => chefs[k].held);
				if (j === undefined) say('GRAB IT FIRST');
				else if (chefs[j].held.burnt) say('BIN IT', '#ff4a32');
				else if (chefs[j].held.steps.includes(s.kind)) say('ALREADY ' + s.adj);
				else say('SERVE IT');
				return;
			}
			const item = chefs[i].held;
			chefs[i].held = null;
			Object.assign(s, { item, state: 'work', t: 0, prog: 0, doneT: 0, burntT: 0, flipped: false, lock: 0 });
			credit(s, i);
			tut.put[i] = true;
			doing(i, 'put');
			show.fx('tap', 0.8);
			if (s.kind === 'warp') show.fx('charge', 0.5);
			return;
		}
		if (s.state === 'done' || s.state === 'burnt') {
			const i = hit.find((k) => !chefs[k].held);
			if (i === undefined) { say('HANDS FULL!'); return; }
			chefs[i].held = s.item;
			if (!s.item.burnt && !s.item.by.includes(i)) s.item.by.push(i);
			s.item = null;
			s.state = 'idle';
			doing(i, 'take');
			show.fx('lockIn', 0.6);
			return;
		}
		// working it
		const i = hit[0];
		chefs[i].work = 1;
		if (s.kind === 'chop') {
			s.prog += 1 / CHOP_TAPS;
			s.hit = 1;
			credit(s, i);
			doing(i, 'chop');
			show.fx('swordSwish', 0.5, 0.9 + Math.random() * 0.3);
			show.fx('thud', 0.35, 1.5);
			if (s.prog >= 0.999) finish(s);
		} else if (s.kind === 'inject') {
			if (s.lock > 0) return;
			doing(i, 'jab');
			if (Math.abs(needle(s) - 0.5) < INJECT.zone) {
				credit(s, i);
				say('PERFECT DOSE!', '#d04dff', 44);
				show.fx('correct', 0.6);
				finish(s);
			} else {
				s.lock = INJECT.lockout;
				s.shake = 1;
				say('SPLORT!', '#ff2d8f', 50);
				show.fx('wrong', 0.6);
			}
		} else if (s.kind === 'grill') {
			if (!s.flipped && s.t >= GRILL.flipAt) {
				s.flipped = true;
				s.hit = 1;
				credit(s, i);
				doing(i, 'flip');
				say('FLIPPED!', '#ffc21a', 46);
				show.fx('whoosh', 0.5);
			} else say(s.flipped ? 'SIZZLING...' : 'NOT YET!');
		} else if (s.kind === 'salt') {
			s.prog += 1 / SALT_TAPS;
			s.hit = 1;
			credit(s, i);
			doing(i, 'jab');
			show.fx('pop', 0.4, 1.4 + Math.random() * 0.3);
			show.fx('skip', 0.25, 2);
			if (s.prog >= 0.999) finish(s);
		} else if (s.kind === 'press') {
			s.prog += PRESS.tap;
			s.hit = 0.6;
			credit(s, i);
			doing(i, 'pump');
			show.fx('thud', 0.4);
			if (s.prog >= 0.999) finish(s);
		} else if (s.kind === 'stir') say('STAY AND SWAY!', '#9dff3a');
		else if (s.kind === 'cryo') say('STAY STILL!', '#8fdcff');
		else if (s.kind === 'warp') say('IT\'S ELSEWHERE...', '#3af2ff');
		else say('WAIT FOR GOLDEN...', '#ffc21a');
	}

	// the injector's needle, 0..1 and back
	function needle(s) {
		const k = (s.t / INJECT.period) % 1;
		return 1 - Math.abs(k * 2 - 1);
	}

	/* ---------- the hatch, the chute and the portals ---------- */

	// what a dimensional leak spills: mostly what the tickets need
	function chooseIng() {
		const need = [];
		for (const c of customers) if (c && c.state === 'wait') for (const part of c.parts) if (!part.filled && part.ing !== '*') need.push(part.ing);
		return need.length && Math.random() < 0.8 ? pick(need) : pick(DISPENSERS).ing;
	}

	// A food hatch: tap with empty hands and you've got its ingredient
	function tapDispenser(k, hit) {
		const d = disp[k], ui = DISP_UI[k];
		const say = (text, fill, size) => float(ui.x, ui.prompt - 40, text, fill || '#ffffff', size || 30);
		if (d.jam > 0) {
			d.jam--;
			d.shake = 1;
			doing(hit[0], 'douse');
			show.fx('thud', 0.6);
			if (d.jam <= 0) { say('UNJAMMED!', '#9dff3a', 40); show.fx('allSet', 0.4); }
			return;
		}
		const i = hit.find((n) => !chefs[n].held);
		if (i === undefined) { say('HANDS FULL!'); return; }
		chefs[i].held = { id: nextId++, ing: d.ing, steps: [], burnt: false, by: [i] };
		tut.held[i] = true;
		d.flash = 1;
		doing(i, 'grab');
		show.fx('pop', 0.7);
		say(INGS[d.ing].short, INGS[d.ing].colour, 30);
	}

	function tapBinner(hit) {
		const i = hit.find((n) => chefs[n].held);
		if (i === undefined) { float(BIN_UI.x, BIN_UI.prompt - 40, 'NOTHING TO BIN', '#ffffff', 28); return; }
		chefs[i].held = null;
		doing(i, 'bin');
		binFlash = 1;
		show.fx('whooshLong', 0.5, 0.7);
		float(BIN_UI.x, BIN_UI.prompt - 40, pick(['INTO THE VOID', 'GONE FOREVER', 'THE VOID SAYS THANKS']), '#d04dff', 30);
	}

	// The warper sends food somewhere else: it comes back in a portal hanging just in front of some wall's counter
	function spawnPortal(item, from) {
		let wall, along, tries = 0;
		do {
			wall = Math.floor(Math.random() * 3);
			// (between two devices, or two delivery windows)
			along = wall === 1 ? (HATCH + colW(WINDOWS) * (1 + Math.floor(Math.random() * (WINDOWS - 1)))) / W : ACTIVE[wall][0] + SLOT_W * (1 + Math.floor(Math.random() * 3));
			tries++;
		} while (tries < 30 && ((wall === from.wall && Math.abs(along - slotAlong(from.wall, from.slot)) < 0.15) || portals.some((p) => p.wall === wall && Math.abs(p.along - along) < 0.12)));
		const q = wallPoint(wall, along, PORTAL_D);
		const sp = proj(wall, q.x, PORTAL_Y, q.z);
		portals.push({ item, wall, along, x3: q.x, z3: q.z, t: 0, x: sp.x, y: sp.y });
		if (portals.length > MAX_PORTALS) portals.shift();
		show.fx('reveal', 0.5, 0.8);
		float(from.ui.x, from.ui.prompt - 40, 'IT\'S... SOMEWHERE ELSE!', '#3af2ff', 36);
	}

	function stepPortals(dt) {
		for (const p of portals) {
			p.t += dt;
			const sp = proj(p.wall, p.x3, PORTAL_Y, p.z3);
			p.x = sp.x;
			p.y = sp.y;
		}
	}

	function tapPortal(p, hit) {
		const i = hit.find((n) => !chefs[n].held);
		if (i === undefined) { float(p.x, p.y - 100, 'HANDS FULL!', '#ffffff', 34); return; }
		chefs[i].held = p.item;
		if (!p.item.by.includes(i)) p.item.by.push(i);
		portals.splice(portals.indexOf(p), 1);
		doing(i, 'grab');
		show.fx('pop', 0.8, 0.8);
		float(p.x, p.y - 80, 'GOT IT!', '#3af2ff', 40);
	}

	/* ---------- the customers ---------- */

	const windowsNow = () => WINDOWS;   // (always the three delivery windows)
	const colW = (n) => (CHUTE - HATCH) / n;
	const colX = (k, n) => W + HATCH + colW(n) * (k + 0.5);

	function stepCustomers(dt) {
		const n = windowsNow();
		for (let k = 0; k < 4; k++) {
			const c = customers[k];
			if (!c) {
				if (k < n && (phase === 'tutorial' || phase === 'play')) {
					slotWait[k] -= dt;
					if (slotWait[k] <= 0) { customers[k] = newCustomer(k, n); murmur(customers[k], 6 + customers[k].parts.reduce((a, p) => a + p.steps.length + 1, 0)); }
				}
				continue;
			}
			c.age += dt;
			c.x = lerp(c.x, colX(k, n), Math.min(1, dt * 6));
			c.stateT += dt;
			if (c.sayT > 0) c.sayT -= dt;
			if (c.state === 'wait') {
				if (phase === 'play' && custArrived(c)) c.left -= dt;
				if (c.left <= 0) walkout(c);
			} else if ((c.state === 'eat' && c.stateT > 2.6) || (c.state === 'angry' && c.stateT > 2.4)) {
				c.state = 'leave';
				c.stateT = 0;
			} else if (c.state === 'leave' && c.stateT > custLeaveT(c)) {
				customers[k] = null;
				slotWait[k] = phase === 'tutorial' ? 1 : (shiftNo >= 0 ? SHIFTS[shiftNo].gap : 4) * (0.7 + Math.random() * 0.6);
			}
		}
	}

	// The customers come up from the city on the lift outside, walk in through the front door
	// and along to their window; leaving, the same way back out and down (the user asked).
	// Their patience only starts to run once they're at the window.
	const WALK_V = 2.8, RISE = 0.6;   // (how fast they walk; how long the lift takes)
	function custPath(c) {
		const qp = wallPoint(1, (c.x - W) / W, QUEUE_D);
		// (straight from the lift to their spot, through the wide door: the user asked)
		const sx = clamp(qp.x * 0.25, -LIFT.r * 0.6, LIFT.r * 0.6);
		return [[LIFT.x + sx, LIFT.z], [qp.x, qp.z]];
	}
	const pathLen = (pts) => pts.reduce((a, p, i) => i ? a + Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0, 0);
	const custWalkT = (c) => pathLen(custPath(c)) / WALK_V;
	const custArrived = (c) => c.age >= RISE + custWalkT(c);
	const custLeaveT = (c) => custWalkT(c) + RISE;
	// where a customer is: { x, y (sunk below the floor on the lift), z, yaw, walk (distance walked) }
	function custPlace(c) {
		const pts = custPath(c), L = pathLen(pts);
		let d, y = 0, back = false;
		if (c.state === 'leave') {
			const t = c.stateT * WALK_V;
			back = true;
			if (t < L) d = L - t; else { d = 0; y = -Math.min(1, (t - L) / WALK_V / RISE) * 2.6; }
		} else if (c.age < RISE) { d = 0; y = -(1 - c.age / RISE) * 2.6; }
		else d = Math.min(L, (c.age - RISE) * WALK_V);
		if (d >= L && !back) { const q = pts[pts.length - 1]; return { x: q[0], y, z: q[1], yaw: faceEye(q[0], q[1]), walking: false, walk: L }; }
		// along the path
		let i = 1, run = d;
		for (; i < pts.length; i++) { const seg = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); if (run <= seg || i === pts.length - 1) break; run -= seg; }
		const a = pts[i - 1], b = pts[i], seg = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, k = Math.min(1, run / seg);
		const dx = (b[0] - a[0]) / seg, dz = (b[1] - a[1]) / seg;
		const walking = y === 0 && (back ? d > 0 : d < L);
		return { x: a[0] + (b[0] - a[0]) * k, y, z: a[1] + (b[1] - a[1]) * k, yaw: back ? Math.atan2(-dx, -dz) : Math.atan2(dx, dz), walking, walk: back ? L - d : d };
	}

	function newCustomer(k, n) {
		let recipe;
		const shift = SHIFTS[Math.max(0, shiftNo)];
		if (phase === 'tutorial') recipe = PRACTICE;
		else if (vipPending) { recipe = FEAST; vipPending = false; }
		else {
			const tier = pick(shift.tiers);
			const open = RECIPES.filter((r) => r.tier === tier && !customers.some((c) => c && c.recipe === r));
			recipe = pick(open.length ? open : RECIPES.filter((r) => r.tier === tier));
		}
		const types = TYPES.filter((ty) => !customers.some((c) => c && c.type === ty));
		const type = recipe === FEAST ? { id: 'overlord', name: 'THE OVERLORD', skin: '#e8d0a0', sprite: 5, phos: '#7ad8ff' } : pick(types.length ? types : TYPES);
		const patience = PATIENCE[recipe.tier] * (phase === 'tutorial' ? 1 : shift.patience);
		show.fx('joinWall', 0.5);
		if (recipe === FEAST) show.fx('villainReveal', 0.6);
		return {
			k, type, recipe, patience, left: patience, age: 0, x: colX(k, n), state: 'wait', stateT: 0, doorX: (Math.random() * 2 - 1) * (DOOR_W / 2 - 0.6),
			parts: recipe.parts.map((p) => ({ ing: p[0], steps: p.slice(1), filled: false, item: null })),
			by: [], say: recipe === FEAST ? 'I HUNGER. BRING THE FEAST.' : pick(HELLO), sayT: 2.4, seed: Math.random() * 100,
			voice: recipe === FEAST ? 70 : 110 + Math.random() * 170,   // (each mutant's murmur its own pitch)
		};
	}

	const sameSteps = (a, b) => a.length === b.length && a.every((s, i) => s === b[i]);
	function fits(item, part) {
		if (!item || item.burnt || (part.ing !== '*' && item.ing !== part.ing) || part.filled) return false;
		return part.steps[0] === '*' ? item.steps.length > 0 : sameSteps(item.steps, part.steps);
	}

	function tapCustomer(k, hit) {
		const cu = customers[k];
		if (!cu || cu.state !== 'wait') return;
		for (const i of hit) {
			const item = chefs[i].held;
			const part = item && cu.parts.find((pt) => fits(item, pt));
			if (!part) continue;
			part.filled = true;
			part.item = item;
			chefs[i].held = null;
			for (const n of item.by.concat([i])) if (!cu.by.includes(n)) cu.by.push(n);
			doing(i, 'serve');
			show.fx('lockIn', 0.7);
			if (cu.parts.every((pt) => pt.filled)) complete(cu);
			else { cu.say = 'AND THE REST?'; cu.sayT = 1.6; murmur(cu, 4); }
			return;
		}
		const holder = hit.find((i) => chefs[i].held);
		if (holder !== undefined) {
			cu.say = chefs[holder].held.burnt ? 'IS THAT... CHARCOAL?' : pick(NOPE);
			murmur(cu, 5, 'cross');
			cu.sayT = 1.8;
			show.fx('buzz', 0.5);
		} else if (cu.sayT <= 0) {
			cu.say = 'WELL? I\'M WAITING.';
			murmur(cu, 4);
			cu.sayT = 1.4;
		}
	}

	function complete(c) {
		c.state = 'eat';
		c.stateT = 0;
		c.say = pick(YUM);
		murmur(c, 5, 'happy');
		c.sayT = 2.6;
		show.fx('kaching', 0.8);
		if (phase === 'tutorial') { tut.served++; return; }
		const price = PRICE[c.recipe.tier];
		const tip = Math.round(price * 0.5 * clamp(c.left / c.patience, 0, 1));
		for (const i of c.by) {
			scores[i] += price + tip;
			const o = overChef(i);
			float(o.x, o.y, '+' + (price + tip), colourOf(i), 52);
		}
		float(c.x, queueAt(c.k, windowsNow()).say - 70, tip > 0 ? 'TIP +' + tip : 'SERVED', '#e9ff4a', 40);
		served++;
		streak++;
		if (streak % STREAK.every === 0) {
			bonus += STREAK.bonus;
			setBanner(streak + ' IN A ROW!', 'STREAK BONUS +' + STREAK.bonus, '#e9ff4a');
			show.fx('bonus', 0.7);
		}
		if (c.recipe === FEAST) { show.confetti(120); setBanner('THE OVERLORD IS PLEASED', 'FOR NOW...', '#9dff3a'); }
	}

	function walkout(c) {
		c.state = 'angry';
		c.stateT = 0;
		c.say = pick(GRR);
		murmur(c, 6, 'cross');
		c.sayT = 2.4;
		streak = 0;
		walkouts++;
		show.fx('roundFail', 0.35);
		float(c.x, queueAt(c.k, windowsNow()).say - 70, 'WALKOUT!', '#ff4a32', 46);
	}

	/* ---------- the shifts and their trouble ---------- */

	function shiftAt(left) {
		let n = 0;
		for (let k = 0; k < SHIFTS.length; k++) if (left <= SHIFTS[k].from) n = k;
		return n;
	}

	function stepShift(dt) {
		const n = shiftAt(show.timeLeft());
		if (n !== shiftNo) {
			shiftNo = n;
			setBanner('SHIFT ' + (n + 1), SHIFTS[n].name, '#9dff3a');
			show.label('SHIFT ' + (n + 1));
			show.fx('roundStart', 0.7);
			eventIn = SHIFTS[n].every ? SHIFTS[n].every * 0.5 : 0;
		}
		const shift = SHIFTS[shiftNo];
		if (!shift.every) return;
		eventIn -= dt;
		if (eventIn <= 0) {
			trouble(pick(shift.vip && !vipPending && !customers.some((c) => c && c.recipe === FEAST) ? ['fire', 'jam', 'leak', 'vip', 'vip'] : ['fire', 'jam', 'leak']));
			eventIn = shift.every * (0.8 + Math.random() * 0.4);
		}
	}

	function trouble(kind) {
		if (kind === 'fire') {
			const free = stations.filter((s) => s.fire <= 0);
			if (free.length) ignite(pick(free));
			setBanner('GREASE FIRE!', 'TAP IT TO PUT IT OUT', '#ff4a32');
			show.fx('alarm', 0.5);
		} else if (kind === 'jam') {
			const d = pick(disp);
			d.jam = JAM_TAPS;
			d.shake = 1;
			setBanner('THE ' + INGS[d.ing].short + ' HATCH JAMMED!', 'TAP IT TO FIX IT', '#ffc21a');
			show.fx('alarm', 0.5);
		} else if (kind === 'leak') {
			const warp = stations.find((s) => s.kind === 'warp');
			for (let n = 0; n < 3; n++) spawnPortal({ id: nextId++, ing: chooseIng(), steps: [], burnt: false, by: [] }, warp);
			setBanner('DIMENSIONAL LEAK!', 'FREE FOOD IN THE PORTALS', '#3af2ff');
		} else if (kind === 'vip') {
			vipPending = true;
			setBanner('THE OVERLORD APPROACHES', 'SERVE ITS FEAST FOR A FORTUNE', '#d04dff');
			show.fx('villainReveal', 0.5);
		}
	}

	/* ---------- taps ---------- */

	// who a touch could be: the players near enough that spot on that wall to
	// reach it (the simulator's touching player first, if they're in reach), nearest first
	function hitters(at) {
		const wall = clamp(Math.floor(at.x / W), 0, 2);
		const a = at.x / W - wall;
		let flagged = -1;
		for (let i = 0; i < count; i++) {
			const p = latest[i];
			if (p && p.wallChange !== undefined && p.wallChange !== null && p.wallChange !== false) { p.wallChange = null; if (flagged < 0) flagged = i; }
		}
		const near = [];
		for (let i = 0; i < count; i++) {
			const p = latest[i];
			if (!p) continue;
			const { along, dist } = wallsOf(p);
			if (dist[wall] > REACH.out || Math.abs(along[wall] - a) > REACH.along) continue;
			near.push({ i, d: (i === flagged ? -1 : 0) + Math.abs(along[wall] - a) + dist[wall] });
		}
		near.sort((x, y) => x.d - y.d);
		return near.map((n) => n.i);
	}

	// A tap does whatever's drawn under it, for a player who's walked over and can reach it
	function tap(at) {
		if (!at || !count || (phase !== 'tutorial' && phase !== 'play')) return;
		if (show.paused) return;
		ripples.push({ x: at.x, y: at.y, t: 0 });
		const wall = clamp(Math.floor(at.x / W), 0, 2);
		const lx = at.x - wall * W;
		const hit = hitters(at);
		if (!hit.length) { float(at.x, at.y - 40, 'WALK OVER HERE', '#ffffff', 28); return; }
		const portal = portals.find((p) => p.wall === wall && Math.abs(p.x - at.x) < 110 && Math.abs(p.y - at.y) < 130);
		if (portal) { tapPortal(portal, hit); return; }
		if (wall === 1) {
			if (lx < FRONT_L || lx >= FRONT_R) return;   // (the empty ends)
			tapCustomer(clamp(Math.floor((lx - HATCH) / colW(windowsNow())), 0, windowsNow() - 1), hit);
			return;
		}
		const slot = [0, 1, 2, 3].find((k) => Math.abs(lx / W - slotAlong(wall, k)) < SLOT_W / 2);
		if (slot === undefined) return;
		const s = stations.find((o) => o.wall === wall && o.slot === slot);
		const k = DISPENSERS.findIndex((d) => d.wall === wall && d.slot === slot);
		if (s) tapStation(s, hit);
		else if (k >= 0) tapDispenser(k, hit);
		else if (BIN.wall === wall && BIN.slot === slot) tapBinner(hit);
	}

	stage.$el.on('click.grub-o-tron', (e) => tap(IGB.toWorld(e)));

	/* ---------- floating words, ripples, banners ---------- */

	function float(x, y, text, fill, size) {
		floaters.push({ x, y, text, fill, size: size || 40, t: 0 });
		if (floaters.length > 40) floaters.shift();
	}

	function setBanner(text, sub, fill) { banner = { text, sub, fill, t: 0 }; }

	function stepFx(dt) {
		for (const f of floaters) f.t += dt;
		floaters = floaters.filter((f) => f.t < 1.5);
		for (const r of ripples) r.t += dt;
		ripples = ripples.filter((r) => r.t < 0.5);
		if (banner) { banner.t += dt; if (banner.t > 3.2) banner = null; }
	}

	function drawBanner(ctx) {
		if (!banner) return;
		const b = banner;
		ctx.save();
		ctx.globalAlpha = clamp((3.2 - b.t) / 0.4, 0, 1);
		show.onWalls(ctx, function (c) {
			show.slam(c, b.text, W / 2, 330, 110, b.t, { fill: b.fill });
			if (b.sub) show.slam(c, b.sub, W / 2, 445, 52, b.t - 0.3, { fill: 'white' });
		});
		ctx.restore();
	}

	/* ---------- 3D: one kitchen, all the way round ---------- */

	// One kitchen wraps round the room: the three walls look out from one
	// eye in the middle (createWallRig: one camera a wall, 90° apart, so they
	// meet seamlessly), at counters standing just beyond where the cooks can
	// reach. The room is the kitchen's floor: a player's cook stands where they
	// stand, carried further out as they near a wall (as GrooveWood's avatars
	// are), so each cook shows on the one wall it's in front of. A device sits
	// on its wall where the player stands to use it: a wall's along maps to the
	// same spot on screen at every depth (wallPoint). The outer eighth of every
	// wall is left empty (lockers and crates), and so is the back quarter of
	// each side wall; the devices share what's left.
	const EYE = 1.25;              // the walls look out from this high
	const AV_MAX = 2.45;           // the trays stand this far out, in front of the wall their player is nearest
	const CT = { y: 0.92, d: 3.1, deep: 0.7 };   // the counters: their top, how far out their front edge is, how deep they are
	const DEV_D = CT.d + 0.32;     // the devices stand this far out, on the counter
	const BACK = 4.3;              // the walls behind the counters (the front one's further, behind the window)
	const FRONT_BACK = 5.4;
	const QUEUE_D = 4.5;           // the mutants wait this far out, behind the front counter
	const MS = 0.4;                // the devices' machines, at kitchen size
	const PITCH = 0;               // (the walls look straight out)
	// a point on wall w, `along` it (0..1, as the tracking measures), `d` out from the middle
	function wallPoint(w, along, d) {
		if (w === 0) return { x: -d, z: (0.5 - along) * 2 * d };
		if (w === 1) return { x: (along - 0.5) * 2 * d, z: -d };
		return { x: d, z: (along - 0.5) * 2 * d };
	}
	const HOP_TIME = 0.5;   // (seconds to swing round to another wall)
	const faceEye = (x, z) => Math.atan2(-x, -z);   // (the yaw that turns a thing's front, +z, to the middle)
	const ISLAND = { y: CT.y };    // (the devices stand on the counters)
	// the front counter: a food hatch for each ingredient, then the binner
	const DISP_ALONG = DISPENSERS.map((d) => slotAlong(d.wall, d.slot));
	const BIN_ALONG = slotAlong(BIN.wall, BIN.slot);
	const SALT_Y = 1.0;   // (the SALTER's shaker hangs this high: low, the user asked)
	const ITEM_AT = { salt: 0.38, chop: 1.42, fry: 0.92, grill: 0.72, stir: 1.02, press: 0.5, inject: 0.62, warp: 0.7, cryo: 0.5 };   // an item's height on each device (its own units)
	const PORTAL_Y = CT.y + 0.15, PORTAL_D = CT.d + 0.32;   // warped food lands on a counter, in a ring of light

	const renderer = new THREE.WebGLRenderer({ antialias: false });   // (the composer multisamples)
	renderer.toneMapping = THREE.NeutralToneMapping;   // (keeps the colours bright)
	renderer.toneMappingExposure = 0.88;
	renderer.shadowMap.enabled = true;
	renderer.shadowMap.type = THREE.PCFShadowMap;   // (crisp shadows: dramatic, low poly)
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
	scene.background = new THREE.Color(0x07040e);
	post = createWallComposer(renderer, scene, { strength: 0.32, radius: 0.4, threshold: 1.0, cap: 1.6, fxaa: true });   // (a little glow on the neon, no more; FXAA, not multisampling: far quicker)
	// what the shiny plastic reflects: a bright candy-coloured room, a strip light overhead
	const ENV_SHADER = `
		vec3 envColor(vec3 d) {
			float up = d.y * 0.5 + 0.5;
			vec3 c = mix(vec3(0.55, 0.42, 0.62), vec3(0.72, 0.84, 1.0), up);
			c += vec3(1.0, 0.55, 0.35) * pow(max(0.0, dot(d, normalize(vec3(-1.0, 0.3, 0.2)))), 4.0) * 0.6;
			c += vec3(0.3, 0.9, 0.85) * pow(max(0.0, dot(d, normalize(vec3(1.0, 0.3, 0.2)))), 4.0) * 0.6;
			c += vec3(1.0, 0.98, 0.95) * pow(max(0.0, d.y), 16.0) * 2.0;
			return c * 0.8;
		}
	`;
	const envTex = environmentFromShader(renderer, ENV_SHADER);
	scene.environment = envTex;
	scene.environmentIntensity = 0.12;   // (little fill: dramatic light, deep shadows)

	const walls = createWallRig({ fov: 64, aspect: W / H, near: 0.05, far: 700 })   // (far: the city out there);
	walls.rig.position.set(0, EYE, 0);
	scene.add(walls.rig);
	const cams = walls.cameras;
	for (const c of cams) c.updateMatrixWorld();
	const views = () => walls.views(renderer.domElement.width, renderer.domElement.height);
	// where a point in the kitchen lands on a wall (world pixels)
	const _v = new THREE.Vector3();
	function proj(wall, x, y, z) {
		_v.set(x, y, z);
		return toScreen(_v, cams[wall], wall * W, 0, W, H) || { x: wall * W + W / 2, y: H / 2, inside: false };
	}
	// a device's words: its sign over it, its prompt and bar under that, its middle
	function uiAt(wall, along, d) {
		const p = wallPoint(wall, along, d);
		return { x: proj(wall, p.x, 0, p.z).x, prompt: proj(wall, p.x, CT.y + 0.95, p.z).y, top: proj(wall, p.x, CT.y + 0.4, p.z).y };
	}
	for (const d of STATIONS) {
		const a = slotAlong(d.wall, d.slot);
		const p = wallPoint(d.wall, a, DEV_D);
		d.sx = p.x;
		d.sz = p.z;
		d.ui = uiAt(d.wall, a, DEV_D);
	}
	const DISP_UI = DISPENSERS.map((d, k) => uiAt(d.wall, DISP_ALONG[k], DEV_D));
	const BIN_UI = uiAt(BIN.wall, BIN_ALONG, DEV_D);
	// the mutants' windows: where the k-th of n stands, and where their words go
	function queueAt(k, n) {
		const a = (HATCH + colW(n) * (k + 0.5)) / W;
		const p = wallPoint(1, a, QUEUE_D);
		return { a, x: p.x, z: p.z, ticket: proj(1, p.x, 2.75, p.z).y, say: proj(1, p.x, 1.9, p.z).y, serve: proj(1, (a - 0.5) * 2 * CT.d, CT.y + 0.12, -CT.d).y - 18 };
	}

	/* ---------- 3D: helpers ---------- */

	// shiny plastic, by default: a clear coat over it
	const std = (color, rough = 0.5, metal = 0.1, extra) => new THREE.MeshPhysicalMaterial(Object.assign({ color, roughness: rough, metalness: metal, clearcoat: rough < 0.7 ? 0.4 : 0, clearcoatRoughness: 0.3 }, extra));
	const glowMat = (color, k = 2, extra) => { const m = new THREE.MeshBasicMaterial(Object.assign({ color }, extra)); m.color.multiplyScalar(k); return m; };
	function mesh(geo, mat, parent, x = 0, y = 0, z = 0) {
		const m = new THREE.Mesh(geo, mat);
		m.position.set(x, y, z);
		if (parent) parent.add(m);
		return m;
	}
	// a box with rounded edges and corners, smoothly shaded (its six faces keep their own materials)
	function roundBox(w, h, d, r, k = 3) {
		const seg = 2 * k + 1;
		const g = new THREE.BoxGeometry(1, 1, 1, seg, seg, seg);
		const pos = g.attributes.position, nor = g.attributes.normal;
		const half = [w / 2, h / 2, d / 2], inner = half.map((v) => v - r);
		const map = (v, a) => { const i = Math.round((v + 0.5) * seg); return i <= k ? -half[a] + r * (i / k) : inner[a] + r * ((i - k - 1) / k); };
		const p = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
		for (let j = 0; j < pos.count; j++) {
			p.set(map(pos.getX(j), 0), map(pos.getY(j), 1), map(pos.getZ(j), 2));
			c.set(clamp(p.x, -inner[0], inner[0]), clamp(p.y, -inner[1], inner[1]), clamp(p.z, -inner[2], inner[2]));
			n.subVectors(p, c);
			if (n.lengthSq() < 1e-12) n.set(nor.getX(j), nor.getY(j), nor.getZ(j)); else n.normalize();
			p.copy(c).addScaledVector(n, r);
			pos.setXYZ(j, p.x, p.y, p.z);
			nor.setXYZ(j, n.x, n.y, n.z);
		}
		g.computeBoundingSphere();
		return g;
	}
	// Low poly (the user asked): every curved thing in few facets, flat shaded, flat colours
	const LOW = { ring: 9, rows: 12, tubeR: 6, tubeL: 10, box: 12, cyl: 8, sph: 8 };
	const BOX = (w, h, d) => { const m = Math.min(w, h, d); return m >= 0.1 ? roundBox(w, h, d, Math.min(0.09, m * 0.16), 1) : new THREE.BoxGeometry(w, h, d); };
	const CYL = (rt, rb, h, seg = 32, open = false) => new THREE.CylinderGeometry(rt, rb, h, Math.min(seg, LOW.cyl), 1, open);
	const SPH = (r, seg = 28) => new THREE.SphereGeometry(r, Math.min(seg, LOW.sph), Math.max(4, Math.round(Math.min(seg, LOW.sph) * 0.7)));
	const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);
	// a rod from a to b
	function limb(parent, a, b, r, mat, seg = 8) {
		_a.set(a[0], a[1], a[2]);
		_b.set(b[0], b[1], b[2]);
		const m = new THREE.Mesh(CYL(r, r, _a.distanceTo(_b), seg), mat);
		m.position.copy(_a).add(_b).multiplyScalar(0.5);
		m.quaternion.setFromUnitVectors(_up, _b.clone().sub(_a).normalize());
		parent.add(m);
		return m;
	}
	// a machine in its colour: its plain parts (not its lights, glass or pictures) tinted toward it
	function tint(obj, colour, k = 0.6) {
		const c = new THREE.Color(colour);
		obj.traverse((o) => {
			if (!o.isMesh || !o.material.isMeshStandardMaterial || o.material.map || o.material.transparent) return;
			o.material = o.material.clone();
			o.material.color.lerp(c, k);
		});
		return obj;
	}

	// Fold everything under a group that never moves into one mesh per material: far fewer draws
	function bake(group) {
		group.updateMatrixWorld(true);
		const inv = group.matrixWorld.clone().invert();
		const byMat = new Map();
		group.traverse((o) => {
			if (!o.isMesh || Array.isArray(o.material)) return;   // (a mesh of many materials stays as it is)
			const geo = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
			for (const name of Object.keys(geo.attributes)) if (!['position', 'normal', 'uv'].includes(name)) geo.deleteAttribute(name);
			if (!geo.attributes.normal) geo.computeVertexNormals();
			if (!geo.attributes.uv) geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2));
			geo.morphAttributes = {};
			geo.clearGroups();
			geo.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld));
			if (!byMat.has(o.material)) byMat.set(o.material, { geos: [], meshes: [], cast: false, receive: false });
			const b = byMat.get(o.material);
			b.cast ||= o.castShadow;
			b.receive ||= o.receiveShadow;
			b.geos.push(geo);
			b.meshes.push(o);
		});
		for (const [mat, b] of byMat) {
			if (b.meshes.length < 2) continue;
			const merged = mergeGeometries(b.geos, false);
			if (!merged) continue;   // (couldn't: left as they were)
			for (const o of b.meshes) o.removeFromParent();
			const m = new THREE.Mesh(merged, mat);
			m.castShadow = b.cast;
			m.receiveShadow = b.receive;
			group.add(m);
		}
		return group;
	}

	// Low poly materials: faceted (flat shading), no clear coat or fine surface maps, and a
	// picture map turned into its own average colour (labels, glass and signs keep theirs; so
	// does anything marked userData.keepMap; glowing vein maps stay)
	const lowDone = new WeakSet();
	const avgColour = (img) => {
		try {
			const c = document.createElement('canvas'); c.width = c.height = 8;
			const x = c.getContext('2d'); x.drawImage(img, 0, 0, 8, 8);
			const d = x.getImageData(0, 0, 8, 8).data; let r = 0, g = 0, b = 0, n = 0;
			for (let i = 0; i < d.length; i += 4) { const a = d[i + 3] / 255; r += d[i] * a; g += d[i + 1] * a; b += d[i + 2] * a; n += a; }
			return n ? new THREE.Color().setRGB(r / n / 255, g / n / 255, b / n / 255, THREE.SRGBColorSpace) : null;
		} catch (e) { return null; }
	};
	function lowMat(m) {
		if (!m || lowDone.has(m)) return;
		lowDone.add(m);
		if (!m.isMeshStandardMaterial) return;
		m.flatShading = true;
		m.metalness *= 0.5; m.roughness = Math.max(m.roughness, 0.45);   // (matte-ish facets, each catching the light its own way)
		if (m.isMeshPhysicalMaterial) { m.clearcoat = 0; m.sheen = 0; m.clearcoatMap = m.clearcoatRoughnessMap = null; }
		m.roughnessMap = m.metalnessMap = m.normalMap = m.bumpMap = null;
		if (m.map && !m.transparent && !m.userData.keepMap && m.map.image) {
			const avg = avgColour(m.map.image);
			if (avg) { m.color.multiply(avg); m.map = null; }
		}
		m.needsUpdate = true;
	}
	function lowPoly(root) {
		root.traverse((o) => { if (o.isMesh) (Array.isArray(o.material) ? o.material : [o.material]).forEach(lowMat); });
	}

	function shadows(obj, cast = true) {
		obj.traverse((o) => {
			if (!o.isMesh) return;
			const lit = !o.material.isMeshBasicMaterial && !o.material.transparent;
			o.castShadow = cast && lit;
			o.receiveShadow = lit;
		});
		return obj;
	}
	function tex(w, h, paint, rx = 1, ry = 1) {
		const t = canvasTexture(w, h, paint);
		t.wrapS = t.wrapT = THREE.RepeatWrapping;
		t.repeat.set(rx, ry);
		t.anisotropy = 4;
		return t;
	}
	// the camera's way back: what faces it, faces the players
	const TOWARD = new THREE.Vector3(0, Math.sin(PITCH), Math.cos(PITCH));
	const faceCam = (m) => m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), TOWARD);

	/* ---------- 3D: textures ---------- */

	const TEX = {};
	TEX.hazard = tex(128, 32, function (c) {
		c.fillStyle = '#302a52';
		c.fillRect(0, 0, 128, 32);
		c.fillStyle = '#d9b51a';
		for (let x = -32; x < 160; x += 32) { c.beginPath(); c.moveTo(x, 32); c.lineTo(x + 16, 32); c.lineTo(x + 32, 0); c.lineTo(x + 16, 0); c.fill(); }
	}, 14, 1);
	TEX.wood = tex(256, 256, function (c) {
		c.fillStyle = '#a5703e';
		c.fillRect(0, 0, 256, 256);
		for (let r = 120; r > 0; r -= 9) { c.strokeStyle = `rgba(80,40,10,${0.25 + (r % 18 ? 0.1 : 0.25)})`; c.lineWidth = 3; c.beginPath(); c.arc(128, 128, r, 0, Math.PI * 2); c.stroke(); }
		c.strokeStyle = 'rgba(30,15,5,0.8)';
		c.lineWidth = 3;
		for (let n = 0; n < 9; n++) { const a = n * 0.7; c.beginPath(); c.moveTo(128 + Math.cos(a) * 20, 128 + Math.sin(a) * 20); c.lineTo(128 + Math.cos(a) * 110, 128 + Math.sin(a) * 110); c.stroke(); }
	});
	TEX.swirl = canvasTexture(256, 256, function (c) {
		c.fillStyle = '#000';
		c.fillRect(0, 0, 256, 256);
		c.translate(128, 128);
		for (let n = 0; n < 420; n++) {
			const a = n * 0.31, r = Math.sqrt(n / 420) * 124;
			c.fillStyle = n % 3 ? 'rgba(58,242,255,0.9)' : 'rgba(255,45,143,0.9)';
			c.beginPath();
			c.arc(Math.cos(a + r * 0.05) * r, Math.sin(a + r * 0.05) * r, 1 + (n % 4) * 0.6, 0, Math.PI * 2);
			c.fill();
		}
		for (let k = 0; k < 5; k++) {
			c.strokeStyle = k % 2 ? 'rgba(208,77,255,0.6)' : 'rgba(58,242,255,0.5)';
			c.lineWidth = 6;
			c.beginPath();
			for (let s = 0; s < 60; s++) { const a = k * 1.256 + s * 0.12, r = s * 2; c.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
			c.stroke();
		}
	});
	TEX.swirl.center.set(0.5, 0.5);
	TEX.soft = canvasTexture(64, 64, function (c) {
		const g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
		g.addColorStop(0, 'rgba(255,255,255,1)');
		g.addColorStop(0.5, 'rgba(255,255,255,0.45)');
		g.addColorStop(1, 'rgba(255,255,255,0)');
		c.fillStyle = g;
		c.fillRect(0, 0, 64, 64);
	});
	TEX.crt = canvasTexture(256, 176, function (c) {
		c.fillStyle = '#04200a';
		c.fillRect(0, 0, 256, 176);
		c.fillStyle = '#9dff3a';
		c.fillRect(60, 46, 34, 34);
		c.fillRect(162, 46, 34, 34);
		const pts = [[56, 116], [86, 140], [116, 116], [146, 140], [176, 116], [204, 128]];
		c.strokeStyle = '#9dff3a';
		c.lineWidth = 10;
		c.beginPath();
		pts.forEach(([x, y], k) => (k ? c.lineTo(x, y) : c.moveTo(x, y)));
		c.stroke();
		for (let y = 0; y < 176; y += 4) { c.fillStyle = 'rgba(0,0,0,0.35)'; c.fillRect(0, y, 256, 2); }
	});
	// a neon sign: white tubes, a halo of colour
	function signTex(text, colour, font) {
		return canvasTexture(1024, 192, function (c) {
			c.clearRect(0, 0, 1024, 192);
			// (its lettering, shrunk to fit the sign)
			const face = font ? `"${font}"` : FONT;
			c.font = `800 118px ${face}, sans-serif`;
			const size = Math.min(118, 118 * 940 / Math.max(1, c.measureText(text).width));
			c.font = `800 ${size}px ${face}, sans-serif`;
			c.textAlign = 'center';
			c.textBaseline = 'middle';
			c.lineJoin = 'round';
			c.shadowColor = colour;
			c.shadowBlur = 28;
			c.strokeStyle = colour;
			c.lineWidth = 16;
			c.strokeText(text, 512, 100);
			c.shadowBlur = 0;
			c.fillStyle = '#ffffff';
			c.fillText(text, 512, 100);
		});
	}

	/* ---------- 3D: shared materials ---------- */

	const MAT = {
		hazard: std(0xffffff, 0.45, 0, { map: TEX.hazard }),
		counterFront: std(0xff7ab8, 0.35, 0.05),
		counterTop: std(0xffffff, 0.25, 0.05),
		steel: std(0xe2e8f0, 0.2, 0.85),
		darkSteel: std(0x5a5ab0, 0.35, 0.15),
		black: std(0x1a1630, 0.45, 0.1),
		rust: std(0xff7a5a, 0.45, 0.1),
		pipe: std(0x3fd0c0, 0.3, 0.3),
		wood: std(0xe0904a, 0.55, 0),
		woodTop: std(0xffffff, 0.55, 0, { map: TEX.wood }),
		beige: std(0xfff0cc, 0.3, 0.05),
		glass: std(0xd8f2ff, 0.05, 0, { transparent: true, opacity: 0.28, depthWrite: false, side: THREE.DoubleSide }),
		rubber: std(0x3a3458, 0.8, 0),
		cream: std(0xfff4dc, 0.5, 0),
		white: std(0xffffff, 0.35, 0),
	};

	// each room's colours: its floor's checks, its wall's tiles, the floor round the grid
	// (one look for the whole kitchen, every wall the same: muted, dark slate-green
	// tiles, so the devices, the food and the neon carry the colour)
	const KITCHEN = { wall: ['#084a30', '#0a5638'],   // (deep emerald wall tiles: the user asked for emerald, then darker)
		edge: 0x161c1a, counter: 0x2a2230, light: 0xffd8b0 };
	// glossy wall tiles in two colours, the odd crack and drip
	function wallTex(a, b) {
		return tex(512, 512, function (c) {
			const rnd = seeded(b.charCodeAt(3) * 3);
			c.fillStyle = mix(a, '#000000', 0.3);
			c.fillRect(0, 0, 512, 512);
			for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
				const col = y % 2 ? a : b;   // (no pale band any more: the user asked)
				c.fillStyle = mix(col, '#ffffff', rnd() * 0.05);
				c.beginPath();
				c.roundRect(x * 64 + 3, y * 64 + 3, 58, 58, 8);
				c.fill();
				c.fillStyle = 'rgba(255,255,255,0.07)';
				c.fillRect(x * 64 + 8, y * 64 + 7, 30, 6);
			}
			for (let n = 0; n < 5; n++) { c.strokeStyle = 'rgba(10,14,12,0.4)'; c.lineWidth = 2; c.beginPath(); let x = rnd() * 512, y = rnd() * 512; c.moveTo(x, y); for (let k = 0; k < 4; k++) { x += (rnd() - 0.5) * 50; y += rnd() * 40; c.lineTo(x, y); } c.stroke(); }
			for (let n = 0; n < 6; n++) { c.fillStyle = 'rgba(120,255,80,0.1)'; c.fillRect(rnd() * 512, rnd() * 200, 4, 40 + rnd() * 120); }
		}, 9, 3);
	}
	/* ---------- 3D: the kitchen ---------- */

	const room = new THREE.Group();
	scene.add(room);
	const sets = [room, room, room];   // (one kitchen: every wall's things in it)
	const fans = [];
	const signs = [];
	const sunbeams = { mats: [], motes: null, box: null };   // (the light streaming in at the window: see buildRoom)

	// Stainless steel kitchen counters (the user asked, after a photo): a brushed-steel worktop
	// with a rolled front edge and an upstand at the back, over a cabinet raised on legs, its
	// front a run of modules: hinged doors with bar handles, pairs of drawers, open nooks with a
	// shelf and a few pans in them, and now and then a control panel. Brushed grain runs along
	// it all; the panels sit proud of a darker carcass, so the gaps between them read.
	let brushedSteel = null;
	function steelMats() {
		if (!brushedSteel) {
			// (flat steel: one even colour, no brushed grain or smudges: the user asked)
			const steel = (k = 1, extra) => new THREE.MeshPhysicalMaterial(Object.assign({ color: new THREE.Color(0.78 * k, 0.8 * k, 0.83 * k), roughness: 0.38, metalness: 0.75, envMapIntensity: 1.3 }, extra));
			brushedSteel = {
				top: steel(1.05),
				panel: steel(1),
				carcass: steel(0.55),
				handle: new THREE.MeshPhysicalMaterial({ color: 0xe8eef2, roughness: 0.12, metalness: 1, envMapIntensity: 1.8 }),
				dark: std(0x141518, 0.6, 0.3),
				screen: glowMat(0x7ad8ff, 1.2),
				led: glowMat(0xff5a3a, 2),
			};
		}
		return brushedSteel;
	}
	// one counter, in its own group (its front +z), len long; seed: which run of modules
	function buildCounter(cg, len, seed) {
		const M = steelMats(), rnd = seeded(seed);
		const D = CT.deep, Hh = CT.y, LEGS = 0.11, TOP = 0.045;
		const front = D / 2 - 0.035;   // (the carcass's face)
		// the worktop: a slab with a rolled front edge, and an upstand along the back
		mesh(BOX(len + 0.03, TOP, D + 0.04), M.top, cg, 0, Hh - TOP / 2, 0.01).receiveShadow = true;
		const lip = mesh(CYL(0.022, 0.022, len + 0.03, 16), M.top, cg, 0, Hh - 0.02, D / 2 + 0.03);
		lip.rotation.z = Math.PI / 2;
		mesh(BOX(len + 0.03, 0.09, 0.025), M.top, cg, 0, Hh + 0.045, -D / 2 + 0.0125);
		// the carcass, on legs with adjustable feet
		const bodyH = Hh - TOP - LEGS;
		mesh(BOX(len - 0.02, bodyH, 0.03), M.carcass, cg, 0, LEGS + bodyH / 2, -D / 2 + 0.05).castShadow = true;   // (its back; each module brings its own body: the nooks stay hollow)
		const nLegs = Math.max(2, Math.round(len / 0.9) + 1);
		for (let i = 0; i < nLegs; i++) for (const z of [front - 0.04, -D / 2 + 0.06]) {
			const x = -len / 2 + 0.06 + (len - 0.12) * i / (nLegs - 1);
			mesh(CYL(0.022, 0.022, LEGS - 0.03, 12), M.panel, cg, x, (LEGS - 0.03) / 2 + 0.03, z);
			mesh(CYL(0.03, 0.034, 0.03, 12), M.dark, cg, x, 0.015, z);
		}
		// the front: a few wide plain doors across, now and then a pair of drawers (simple: the user asked)
		const kinds = [];
		const n = Math.max(1, Math.round((len - 0.02) / 1.3));
		for (let i = 0; i < n; i++) kinds.push({ kind: rnd() < 0.25 ? 'drawers' : 'door', w: (len - 0.02) / n });
		const G = 0.012, fy0 = LEGS + 0.012, fh = bodyH - 0.024;
		let x = -(len - 0.02) / 2;
		const panel = (cx, cy, w, h) => mesh(superBox(w, h, 0.022, 0.12, 0.12, 0.12, 12), M.panel, cg, cx, cy, front + 0.011);
		const bar = (cx, cy, l, vertical) => {   // (a round bar handle on two posts)
			const b = mesh(CYL(0.011, 0.011, l, 12), M.handle, cg, cx, cy, front + 0.058);
			if (!vertical) b.rotation.z = Math.PI / 2;
			for (const s of [-1, 1]) { const post = mesh(CYL(0.008, 0.008, 0.035, 8), M.handle, cg, cx + (vertical ? 0 : s * l * 0.42), cy + (vertical ? s * l * 0.42 : 0), front + 0.04); post.rotation.x = Math.PI / 2; }
		};
		for (const { kind, w } of kinds) {
			const cx = x + w / 2, pw = w - G, cy = fy0 + fh / 2;
			if (kind !== 'nook') mesh(BOX(w, bodyH, D - 0.04), M.carcass, cg, cx, LEGS + bodyH / 2, -0.02).castShadow = true;   // (the module's body, darker, behind its panels)
			else { mesh(BOX(w, 0.02, D - 0.07), M.carcass, cg, cx, LEGS + 0.01, -0.035); mesh(BOX(w, 0.03, D - 0.07), M.carcass, cg, cx, Hh - TOP - 0.015, -0.035); }
			if (kind === 'door') {
				panel(cx, cy, pw, fh);
				bar(cx + (rnd() < 0.5 ? -1 : 1) * (pw / 2 - 0.05), cy + fh * 0.12, fh * 0.45, true);
			} else if (kind === 'doors') {
				for (const s of [-1, 1]) { panel(cx + s * w / 4, cy, w / 2 - G, fh); bar(cx + s * 0.04, cy + fh * 0.12, fh * 0.4, true); }
			} else if (kind === 'drawers') {
				const dh = fh / 2;
				for (let k = 0; k < 2; k++) { const dy = fy0 + dh / 2 + k * dh; panel(cx, dy, pw, dh - G); bar(cx, dy + dh * 0.22, pw * 0.55, false); }
			} else if (kind === 'controls') {
				panel(cx, cy, pw, fh);
				mesh(BOX(Math.min(0.14, pw * 0.6), 0.16, 0.012), M.dark, cg, cx, cy + fh * 0.22, front + 0.026);
				mesh(new THREE.PlaneGeometry(Math.min(0.1, pw * 0.45), 0.05), M.screen, cg, cx, cy + fh * 0.27, front + 0.0335);
				for (let k = 0; k < 3; k++) mesh(SPH(0.008, 8), M.led, cg, cx - 0.03 + k * 0.03, cy + fh * 0.17, front + 0.034);
				for (let k = 0; k < 2; k++) { const knob = mesh(CYL(0.02, 0.022, 0.025, 16), M.dark, cg, cx - 0.035 + k * 0.07, cy - fh * 0.05, front + 0.035); knob.rotation.x = Math.PI / 2; }
			} else {   // (an open nook: a dark recess with a shelf, a stack of pans and a pot on it)
				const nw = pw - 0.03;
				mesh(BOX(nw, fh - 0.03, 0.01), M.dark, cg, cx, cy, front - 0.3);
				for (const s of [-1, 1]) mesh(BOX(0.012, fh, 0.32), M.panel, cg, cx + s * (pw / 2 - 0.006), cy, front - 0.14);
				mesh(BOX(pw, 0.015, 0.32), M.panel, cg, cx, cy, front - 0.14);
				mesh(BOX(pw, 0.02, 0.32), M.panel, cg, cx, fy0 + 0.01, front - 0.14);
				mesh(BOX(pw, 0.02, 0.32), M.panel, cg, cx, fy0 + fh - 0.01, front - 0.14);
				for (let k = 0; k < 3; k++) mesh(CYL(0.1 - k * 0.012, 0.09 - k * 0.012, 0.035, 20), M.handle, cg, cx - nw * 0.2, fy0 + 0.04 + k * 0.035, front - 0.13);
				mesh(CYL(0.08, 0.08, 0.13, 20), M.panel, cg, cx + nw * 0.2, cy + 0.075, front - 0.14);
			}
			x += w;
		}
	}

	// the kitchen's height: tall enough that the tiles reach the top of the screen on every wall
	// (the side walls, nearest, show up to about 3.9 m; the user asked)
	const ROOM_H = 5;

	/* ---------- 3D: the diner, the megastructure it hangs off, the city below ---------- */

	// The kitchen is a dystopian diner (the user asked): glass all round it between a band of
	// tiles below and above, chrome mullions, a neon strip along the top of its walls; outside,
	// a fluted steel shell with its name in neon on the roof, jutting out on a concrete slab and
	// struts from the face of a vast brutalist megastructure, high over a future city: towers
	// full of lit windows, neon signs and billboards, flying traffic, smog thick in the streets,
	// a low sun in a dirty sunset. The city is unlit shader work, instanced (a few draws).
	const WY0 = 1.15, WY1 = 3.25;     // the band of glass round the diner: from this high to this
	const DINER_Z = 7;                // the diner's back: the face of the megastructure
	const SHELL_T = 0.3;                 // the diner's walls: this thick
	const STREET = -70;               // the city's streets, far below
	const STRIP_Y = 3.6, STRIP_COL = '#ff2d9a';   // the neon along the top of the walls
	const FRONT_BAY = 2 * BACK / 5;   // the front glass: five panes
	const DOOR_W = 3 * FRONT_BAY;     // the door: the middle three bays, wide open (the user asked)
	const SUN_DIR = new THREE.Vector3(0.12, 0.17, -1).normalize();   // (low, out past the front glass)
	const city = { traffic: null, door: null };
	const LANDING = { hw: 3.0, z1: -9.6 };   // the landing out front of the door: half its width, how far out it goes
	const LIFT = { x: 0, z: -8.4, r: 0.6 };   // the lift pad on it: the customers come up on it from the city, and go back down
	const uSun = { value: SUN_DIR };
	const IDQ = new THREE.Quaternion();

	function checkerTex(rx, ry) {
		return tex(256, 256, function (c) {
			const rnd = seeded(5);
			for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
				c.fillStyle = (i + j) % 2 ? '#d8d2c0' : '#141216';
				c.fillRect(i * 64, j * 64, 64, 64);
			}
			for (let n = 0; n < 160; n++) {   // (grime)
				c.fillStyle = `rgba(40,30,20,${0.05 + rnd() * 0.12})`;
				c.beginPath(); c.arc(rnd() * 256, rnd() * 256, 2 + rnd() * 14, 0, Math.PI * 2); c.fill();
			}
			c.strokeStyle = 'rgba(0,0,0,0.5)'; c.lineWidth = 2;
			for (let i = 0; i <= 4; i++) { c.beginPath(); c.moveTo(i * 64, 0); c.lineTo(i * 64, 256); c.moveTo(0, i * 64); c.lineTo(256, i * 64); c.stroke(); }
		}, rx, ry);
	}
	// stainless steel fluting, in bands (the diner's shell, outside)
	const flutedTex = () => tex(64, 256, function (c) {
		c.fillStyle = '#9aa0aa'; c.fillRect(0, 0, 64, 256);
		for (let y = 0; y < 256; y += 16) { c.fillStyle = '#d6dbe2'; c.fillRect(0, y, 64, 6); c.fillStyle = '#5c616b'; c.fillRect(0, y + 13, 64, 3); }
		c.fillStyle = '#0e8f8a'; c.fillRect(0, 96, 64, 40);   // (a teal stripe round it)
		c.fillStyle = '#ff2d9a'; c.fillRect(0, 140, 64, 6);
	});
	// the glass: barely there, a little dirt along the bottom, streaks
	const glassTex = tex(256, 256, function (c) {
		c.fillStyle = 'rgba(150,200,230,0.07)'; c.fillRect(0, 0, 256, 256);
		const g = c.createLinearGradient(0, 256, 0, 170);
		g.addColorStop(0, 'rgba(60,50,40,0.35)'); g.addColorStop(1, 'rgba(60,50,40,0)');
		c.fillStyle = g; c.fillRect(0, 170, 256, 86);
		const rnd = seeded(12);
		for (let n = 0; n < 26; n++) { c.fillStyle = `rgba(200,220,240,${0.04 + rnd() * 0.05})`; c.fillRect(rnd() * 256, rnd() * 120, 1 + rnd() * 3, 40 + rnd() * 120); }
	});
	const glassMat = () => new THREE.MeshBasicMaterial({ map: glassTex, transparent: true, depthWrite: false, side: THREE.DoubleSide });
	const chrome = std(0xdfe4ea, 0.18, 1);

	// the three walls of the diner: tiles inside below and above the glass, a steel shell outside,
	// chrome mullions between the panes (the front's middle pane slides: the camera comes in there)
	function buildDinerWalls(g, wallMat) {
		const shellMat = std(0xffffff, 0.3, 0.8, { map: flutedTex() });
		const upperMat = std(0xffffff, 0.3, 0.8, { map: flutedTex() });
		const sides = [
			{ a: [-BACK, DINER_Z], b: [-BACK, -FRONT_BACK], n: [1, 0], bays: 8 },
			{ a: [-BACK, -FRONT_BACK], b: [BACK, -FRONT_BACK], n: [0, 1], bays: 5, front: true },
			{ a: [BACK, -FRONT_BACK], b: [BACK, DINER_Z], n: [-1, 0], bays: 8 },
		];
		for (const sd of sides) {
			const len = Math.hypot(sd.b[0] - sd.a[0], sd.b[1] - sd.a[1]);
			const mx = (sd.a[0] + sd.b[0]) / 2, mz = (sd.a[1] + sd.b[1]) / 2;
			const rot = Math.atan2(sd.n[0], sd.n[1]);   // (turns a plane's front, +z, into the diner)
			const [nx, nz] = sd.n;
			const place = (m, out, y) => { m.position.set(mx - nx * out, y, mz - nz * out); m.rotation.y = rot; g.add(m); m.receiveShadow = true; return m; };
			// tiles inside, under the glass and over it
			// (the front's lower band stops either side of the door, in its middle bay)
			const lower = (geo, mat, out, y, w0 = len) => {
				if (!sd.front) return place(new THREE.Mesh(geo(w0), mat(w0)), out, y);
				const w = (w0 - DOOR_W) / 2;
				for (const sx of [-1, 1]) place(new THREE.Mesh(geo(w), mat(w)), out, y).position.x = sx * (DOOR_W / 2 + w / 2);
			};
			lower((w) => new THREE.PlaneGeometry(w, WY0), (w) => wallMat(w, WY0), 0, WY0 / 2);
			place(new THREE.Mesh(new THREE.PlaneGeometry(len, ROOM_H - WY1), wallMat(len, ROOM_H - WY1)), 0, (WY1 + ROOM_H) / 2);
			// the shell outside: fluted steel, thick enough to close the corners
			const L2 = len + 2 * (SHELL_T + 0.02);
			lower((w) => new THREE.BoxGeometry(w, WY0 + 0.6, SHELL_T), () => shellMat, 0.02 + SHELL_T / 2, (WY0 - 0.6) / 2, L2);
			place(new THREE.Mesh(new THREE.BoxGeometry(L2, ROOM_H + 0.5 - WY1, SHELL_T), upperMat), 0.02 + SHELL_T / 2, (WY1 + ROOM_H + 0.5) / 2);
			// chrome: a rail top and bottom of the glass, a mullion between each pane
			lower((w) => BOX(w, 0.1, SHELL_T + 0.06), () => chrome, SHELL_T / 2, WY0);
			place(new THREE.Mesh(BOX(len, 0.1, SHELL_T + 0.06), chrome), SHELL_T / 2, WY1);
			const bay = len / sd.bays;
			for (let i = 1; i < sd.bays; i++) {
				if (sd.front && Math.abs(i * bay - len / 2) < DOOR_W / 2 - 0.05) continue;   // (none across the door)
				const m = place(new THREE.Mesh(BOX(0.09, WY1 - WY0, SHELL_T * 0.6), chrome), SHELL_T * 0.4, (WY0 + WY1) / 2);
				m.position.x += (sd.b[0] - sd.a[0]) / len * (i * bay - len / 2);
				m.position.z += (sd.b[1] - sd.a[1]) / len * (i * bay - len / 2);
			}
			// the glass (the front's left in two, round the sliding pane)
			const gh = WY1 - WY0, gy = (WY0 + WY1) / 2;
			if (!sd.front) { place(new THREE.Mesh(new THREE.PlaneGeometry(len, gh), glassMat()), SHELL_T * 0.55, gy); continue; }
			for (const sx of [-1, 1]) {
				const w = BACK - DOOR_W / 2;
				const m = place(new THREE.Mesh(new THREE.PlaneGeometry(w, gh), glassMat()), SHELL_T * 0.55, gy);
				m.position.x = sx * (DOOR_W / 2 + w / 2);
			}
			// the door, in the middle bay (the user asked): glass doors that slide apart for the
			// customers walking in and out (and for the camera, flying in at the start); its frame
			// down to the floor, a header across, glass over it, a chrome threshold
			const DH = 2.5;
			for (const sx of [-1, 1]) place(new THREE.Mesh(BOX(0.09, WY0 + 0.02, SHELL_T * 0.6), chrome), SHELL_T * 0.4, WY0 / 2).position.x = sx * DOOR_W / 2;
			place(new THREE.Mesh(BOX(DOOR_W, 0.1, SHELL_T + 0.06), chrome), SHELL_T / 2, DH).position.x = 0;
			place(new THREE.Mesh(new THREE.PlaneGeometry(DOOR_W, WY1 - DH), glassMat()), SHELL_T * 0.55, (DH + WY1) / 2).position.x = 0;
			place(new THREE.Mesh(new THREE.BoxGeometry(DOOR_W, 0.605, SHELL_T + 0.02), chrome), 0.02 + SHELL_T / 2, -0.2975).position.x = 0;
			// sliding doors across the wide opening: four glass leaves, two each side, the inner
			// ones running past the outer as they part (they stack behind the fixed glass); shut when
			// no one's using them
			const door = { leaves: [], open: 0 };
			const lw = DOOR_W / 4 + 0.03, lh = DH - 0.06;
			for (const sx of [-1, 1]) for (const inner of [true, false]) {
				const leaf = new THREE.Group();
				const x0 = sx * (inner ? DOOR_W / 8 : DOOR_W * 3 / 8);
				leaf.position.set(x0, (DH - 0.05) / 2, -FRONT_BACK + (inner ? 0.1 : 0.04));
				room.add(leaf);
				mesh(new THREE.PlaneGeometry(lw, lh), glassMat(), leaf);
				for (const x of [-lw / 2, lw / 2]) mesh(new THREE.BoxGeometry(0.06, lh, 0.05), chrome, leaf, x, 0, 0);
				for (const y of [-lh / 2, lh / 2]) mesh(new THREE.BoxGeometry(lw, 0.06, 0.05), chrome, leaf, 0, y, 0);
				mesh(new THREE.BoxGeometry(lw, 0.16, 0.05), chrome, leaf, 0, -lh / 2 + 0.08, 0);   // (a kick plate)
				door.leaves.push({ leaf, x0, run: sx * (inner ? DOOR_W / 2 - 0.08 : DOOR_W / 4 - 0.04) });
			}
			city.door = door;
		}
	}

	// outside the diner: its roof (and its name in neon on top), a band of neon round the roofline
	function buildOutside() {
		const g = new THREE.Group();
		room.add(g);
		const xo = BACK + SHELL_T, zf = -(FRONT_BACK + SHELL_T), top = ROOM_H + 0.5;
		const roof = mesh(new THREE.PlaneGeometry(2 * xo, DINER_Z - zf), std(0x24222a, 0.85, 0.1), g, 0, top, (DINER_Z + zf) / 2);
		roof.rotation.x = -Math.PI / 2;
		const rnd = seeded(8);
		for (let n = 0; n < 4; n++) mesh(BOX(0.8 + rnd() * 1.2, 0.5 + rnd() * 0.6, 0.8 + rnd() * 1), std(0x55585e, 0.6, 0.5), g, -3 + rnd() * 6, top + 0.35, 1 + rnd() * 4);
		// the roof sign: on two steel legs, facing out over the city
		for (const x of [-2.6, 2.6]) mesh(new THREE.BoxGeometry(0.12, 1.6, 0.12), MAT.darkSteel, g, x, top + 0.8, zf + 0.6);
		mesh(new THREE.BoxGeometry(6.2, 0.1, 0.1), MAT.darkSteel, g, 0, top + 0.4, zf + 0.6);
		buildNeonSign(0, top + 1.05, zf + 0.5, Math.PI, [{ text: 'FISSION', colour: '#9dff3a' }, { text: 'CHIPS', colour: '#ff2d9a' }], null, 3);
		// neon round the roofline and along the slab's edge
		const cyan = glowMat(new THREE.Color('#3af2ff'), 2.2), pink = glowMat(new THREE.Color(STRIP_COL), 2.4);
		const ring = (y, mat, r, out) => {
			const pts = [[-xo - out, y, DINER_Z], [-xo - out, y, zf - out], [xo + out, y, zf - out], [xo + out, y, DINER_Z]];
			for (let i = 1; i < pts.length; i++) limb(g, pts[i - 1], pts[i], r, mat, 8);
			for (const q of [pts[1], pts[2]]) mesh(SPH(r, 8), mat, g, q[0], q[1], q[2]);
		};
		ring(top - 0.12, pink, 0.04, 0.04);
		ring(-0.4, cyan, 0.035, 0.04);
		// the landing out front: a chrome rail round it; the lift pad, a neon ring round it, its
		// shaft's rails running down to the streets
		const lz0 = zf - 0.02, hw = LANDING.hw, lz1 = LANDING.z1, RH = 1.0;
		for (const [a, b] of [[[-hw + 0.05, RH, lz0], [-hw + 0.05, RH, lz1 + 0.05]], [[-hw + 0.05, RH, lz1 + 0.05], [hw - 0.05, RH, lz1 + 0.05]], [[hw - 0.05, RH, lz1 + 0.05], [hw - 0.05, RH, lz0]]]) {
			limb(g, a, b, 0.03, chrome, 10);
			const len = Math.hypot(b[0] - a[0], b[2] - a[2]);
			for (let d = 0; d <= len + 0.01; d += len / Math.max(1, Math.round(len / 1.1))) limb(g, [a[0] + (b[0] - a[0]) * d / len, 0, a[2] + (b[2] - a[2]) * d / len], [a[0] + (b[0] - a[0]) * d / len, RH, a[2] + (b[2] - a[2]) * d / len], 0.022, chrome, 8);
			limb(g, [a[0], RH * 0.5, a[2]], [b[0], RH * 0.5, b[2]], 0.015, chrome, 8);
		}
		mesh(CYL(LIFT.r, LIFT.r, 0.03, 40), std(0x2a2c34, 0.35, 0.8), g, LIFT.x, -0.005, LIFT.z);
		const lr = mesh(new THREE.TorusGeometry(LIFT.r + 0.03, 0.025, 8, 48), cyan, g, LIFT.x, 0.015, LIFT.z);
		lr.rotation.x = Math.PI / 2;
		for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) mesh(new THREE.BoxGeometry(0.08, -0.6 - STREET, 0.08), MAT.darkSteel, g, LIFT.x + dx * (LIFT.r - 0.05), (STREET - 0.6) / 2, LIFT.z + dz * (LIFT.r - 0.05));
		bake(g);
	}

	// the neon strip along the top of the diner's walls (the user asked): a pink tube on a slim
	// sharp-edged steel ledge, black clips holding it, its light washing the tiles round it.
	// Bright and crisp in itself: it doesn't lean on the bloom.
	function buildNeonStrip() {
		const g = new THREE.Group();
		room.add(g);
		const off = 0.08;
		const ax = BACK - off, az = -(FRONT_BACK - off), zb = DINER_Z;
		const pts = [[-ax, STRIP_Y, zb], [-ax, STRIP_Y, az], [ax, STRIP_Y, az], [ax, STRIP_Y, zb]];
		const glass = glowMat(new THREE.Color(STRIP_COL), 2.4);
		const core = glowMat(new THREE.Color(STRIP_COL).lerp(new THREE.Color('#ffffff'), 0.6), 3.2);
		const ledge = std(0x1a1820, 0.3, 0.7);
		const _d = new THREE.Vector3();
		for (let i = 1; i < pts.length; i++) {
			const a = pts[i - 1], b = pts[i];
			limb(g, a, b, 0.028, glass, 12);
			limb(g, a, b, 0.012, core, 6);
			const dx = b[0] - a[0], dz = b[2] - a[2], len = Math.hypot(dx, dz);
			const nx = dz / len, nz = -dx / len;   // (toward the wall)
			const sh = mesh(new THREE.BoxGeometry(len + 0.24, 0.025, 0.14), ledge, g, (a[0] + b[0]) / 2 + nx * 0.02, STRIP_Y - 0.05, (a[2] + b[2]) / 2 + nz * 0.02);
			sh.rotation.y = Math.atan2(-dz, dx);
			_d.set(dx, 0, dz).normalize();
			for (let d = 0.35; d < len; d += 0.75) {
				const cl = mesh(CYL(0.036, 0.036, 0.03, 10), MAT.black, g, a[0] + dx * d / len, STRIP_Y, a[2] + dz * d / len);
				cl.quaternion.setFromUnitVectors(_up, _d);
			}
		}
		for (const q of [pts[1], pts[2]]) mesh(SPH(0.028, 10), glass, g, q[0], q[1], q[2]);
		// its light on the tiles above and below it
		const wash = canvasTexture(4, 128, (c) => {
			const gr = c.createLinearGradient(0, 0, 0, 128);
			gr.addColorStop(0, 'rgba(255,45,154,0)'); gr.addColorStop(0.42, 'rgba(255,45,154,0.55)'); gr.addColorStop(0.5, 'rgba(255,120,200,1)');
			gr.addColorStop(0.58, 'rgba(255,45,154,0.55)'); gr.addColorStop(1, 'rgba(255,45,154,0)');
			c.fillStyle = gr; c.fillRect(0, 0, 4, 128);
		});
		const wm = new THREE.MeshBasicMaterial({ map: wash, transparent: true, opacity: 0.4, blending: THREE.AdditiveBlending, depthWrite: false });
		const fl = FRONT_BACK + DINER_Z;
		for (const [x, z, w, ry] of [[-BACK + 0.012, (DINER_Z - FRONT_BACK) / 2, fl, Math.PI / 2], [0, -FRONT_BACK + 0.012, 2 * BACK, 0], [BACK - 0.012, (DINER_Z - FRONT_BACK) / 2, fl, -Math.PI / 2]]) {
			const m = mesh(new THREE.PlaneGeometry(w, 0.7), wm, g, x, STRIP_Y, z);
			m.rotation.y = ry;
			m.renderOrder = 3;
		}
		bake(g);
	}

	// the sky and the smog: one colour for each way you look, shared by everything out there
	const CITY_GLSL = `
		uniform vec3 uSun;
		float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
		vec3 skyCol(vec3 d) {
			float h = d.y, s = max(0.0, dot(d, uSun));
			vec3 c = mix(vec3(0.95, 0.36, 0.28), vec3(0.40, 0.11, 0.30), smoothstep(0.0, 0.16, h));
			c = mix(c, vec3(0.06, 0.02, 0.13), smoothstep(0.12, 0.6, h));
			c = mix(c, vec3(1.0, 0.6, 0.28), pow(s, 8.0) * 0.75 * (1.0 - smoothstep(0.0, 0.4, h)));
			c += vec3(1.0, 0.7, 0.4) * pow(s, 90.0) * 0.6;
			c = mix(c, vec3(0.30, 0.11, 0.16), 1.0 - smoothstep(-0.12, 0.0, h));   // (under the horizon: smog)
			return c;
		}
		vec3 haze(vec3 col, vec3 wp, float k) {
			vec3 v = wp - cameraPosition;
			float d = length(v);
			vec3 dir = v / d;
			float f = 1.0 - exp(-d * 0.0075);
			f = max(f, (1.0 - smoothstep(${STREET}.0, ${STREET + 34}.0, wp.y)) * clamp(d / 50.0, 0.0, 1.0) * 0.85);   // (the smog lies thick down in the streets)
			return mix(col, skyCol(vec3(dir.x, max(dir.y, 0.0) * 0.4, dir.z)), clamp(f * k, 0.0, 1.0));
		}
	`;
	const OUT_FRAG = `
		gl_FragColor = vec4(col, 1.0);
		#include <tonemapping_fragment>
		#include <colorspace_fragment>
	`;
	const INST_VERT = `
		varying vec3 vW; varying vec3 vN; varying vec3 vS;
		void main() {
			mat4 m = modelMatrix * instanceMatrix;
			vec4 w = m * vec4(position, 1.0);
			vW = w.xyz; vN = normalize(mat3(m) * normal); vS = instanceColor;
			gl_Position = projectionMatrix * viewMatrix * w;
		}`;
	// towers: dark glass and steel, a grid of windows, some lit (vS: seed, how many lit, colour seed)
	const TOWER_FRAG = CITY_GLSL + `
		varying vec3 vW; varying vec3 vN; varying vec3 vS;
		void main() {
			vec3 n = normalize(vN);
			float sunF = max(0.0, dot(n, uSun));
			vec3 col = vec3(0.03, 0.026, 0.05) + vec3(0.30, 0.12, 0.08) * sunF * sunF + vec3(0.05, 0.02, 0.07) * max(0.0, n.y);
			if (abs(n.y) < 0.5) {
				float u = abs(n.x) > 0.5 ? vW.z : vW.x;
				vec2 cell = vec2(u / 1.4, (vW.y - ${STREET}.0) / 3.3);
				vec2 id = floor(cell), f = fract(cell);
				float win = step(0.2, f.x) * step(f.x, 0.8) * step(0.22, f.y) * step(f.y, 0.78);
				float lit = step(h21(id + vec2(vS.x * 97.0 + n.x * 13.0, n.z * 7.0)), vS.y);
				float pick = h21(id * 1.31 + vS.z * 50.0);
				vec3 wc = pick < 0.5 ? vec3(1.0, 0.68, 0.32) : pick < 0.72 ? vec3(0.5, 0.85, 1.0) : pick < 0.88 ? vec3(1.0, 0.36, 0.7) : vec3(0.62, 1.0, 0.42);
				wc *= 0.55 + 0.45 * h21(id + 3.7);
				vec2 fw = fwidth(cell);
				float tiny = smoothstep(0.2, 0.55, max(fw.x, fw.y));   // (far off, the grid gives way to its average: no shimmer)
				col = mix(col, vec3(0.025, 0.035, 0.06) + vec3(0.16, 0.07, 0.06) * sunF, win * (1.0 - tiny) * 0.7);
				col += mix(wc, vec3(0.72, 0.5, 0.36), tiny) * mix(win * lit, 0.36 * vS.y, tiny) * 0.9;
			}
			col = haze(col, vW, 1.0);
		` + OUT_FRAG + `}`;
	// raw concrete: board marks, panel joints, rain stains, deep slit windows (vS.y > 0), the low sun warm on it
	const CONCRETE_FRAG = CITY_GLSL + `
		varying vec3 vW; varying vec3 vN; varying vec3 vS;
		void main() {
			vec3 n = normalize(vN);
			float sunF = max(0.0, dot(n, uSun));
			bool flat_ = abs(n.y) > 0.5;
			float u = flat_ ? vW.x : (abs(n.x) > 0.5 ? vW.z : vW.x);
			float v = flat_ ? vW.z : vW.y;
			vec2 pc = vec2(u / 6.0, v / 3.0);
			vec3 con = vec3(0.34, 0.32, 0.31) * (0.85 + 0.15 * h21(floor(pc) + vS.x * 9.0));
			vec2 fw = fwidth(vec2(u, v));
			float tiny = smoothstep(0.05, 0.2, max(fw.x, fw.y));
			con *= 1.0 - 0.06 * step(0.5, fract(v / 0.3)) * (1.0 - tiny);   // (board marks)
			con *= 1.0 - 0.3 * h21(vec2(floor(u / 0.7), floor(v / 3.0) + vS.x)) * fract(v / 3.0);   // (stains running down)
			vec2 ed = (0.5 - abs(fract(pc) - 0.5)) * vec2(6.0, 3.0);
			con *= 1.0 - 0.45 * (1.0 - step(0.04, min(ed.x, ed.y))) * (1.0 - tiny);   // (joints)
			vec3 col = con * (vec3(0.16, 0.14, 0.2) + vec3(1.0, 0.62, 0.42) * sunF * 0.9 + vec3(0.12, 0.08, 0.14) * max(0.0, n.y));
			if (!flat_ && vS.y > 0.0) {
				vec2 cell = vec2(u / 3.0, (v - ${STREET}.0) / 4.0);
				vec2 id = floor(cell), f = fract(cell);
				float slit = step(0.08, f.x) * step(f.x, 0.92) * step(0.55, f.y) * step(f.y, 0.75);
				float lit = step(h21(id + vS.z * 31.0 + n.x * 5.0), vS.y);
				vec2 fc = fwidth(cell);
				float tn = smoothstep(0.2, 0.55, max(fc.x, fc.y));
				col = mix(col, vec3(0.02, 0.02, 0.03), slit * (1.0 - tn) * 0.85);
				col += vec3(1.0, 0.66, 0.3) * 0.75 * mix(slit * lit, 0.17 * vS.y, tn);
			}
			col = haze(col, vW, 1.0);
		` + OUT_FRAG + `}`;
	// neon: its own colour, cutting through the smog
	const NEON_FRAG = CITY_GLSL + `
		varying vec3 vW; varying vec3 vN; varying vec3 vS;
		void main() { vec3 col = haze(vS, vW, 0.6);
		` + OUT_FRAG + `}`;
	const cityMat = (frag) => new THREE.ShaderMaterial({ uniforms: { uSun }, vertexShader: INST_VERT, fragmentShader: frag });

	const _m4 = new THREE.Matrix4(), _p3 = new THREE.Vector3(), _s3 = new THREE.Vector3(), _c3 = new THREE.Color();
	// boxes, one draw: { x, z, w, d, y0, y1, c: [r, g, b] (what the shader's told), q (a turn) }
	function instanced(frag, list) {
		const im = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), cityMat(frag), list.length);
		list.forEach((b, i) => {
			_p3.set(b.x, (b.y0 + b.y1) / 2, b.z);
			_s3.set(b.w, b.y1 - b.y0, b.d);
			im.setMatrixAt(i, _m4.compose(_p3, b.q || IDQ, _s3));
			im.setColorAt(i, _c3.setRGB(b.c[0], b.c[1], b.c[2]));
		});
		im.instanceMatrix.needsUpdate = true;
		im.instanceColor.needsUpdate = true;
		im.frustumCulled = false;
		scene.add(im);
		return im;
	}

	function buildCity() {
		const rnd = seeded(77);
		// the sky
		const sky = new THREE.Mesh(new THREE.SphereGeometry(600, 48, 24), new THREE.ShaderMaterial({
			uniforms: { uSun },
			vertexShader: 'varying vec3 vD; void main() { vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
			fragmentShader: CITY_GLSL + `varying vec3 vD; void main() {
				vec3 d = normalize(vD);
				vec3 col = skyCol(d);
				col = mix(col, vec3(1.0, 0.86, 0.62), smoothstep(0.99955, 0.9997, dot(d, uSun)));   // (the sun: a hard disc)
				col *= 1.0 - 0.18 * smoothstep(0.02, 0.0, abs(d.y - 0.05 - 0.02 * sin(d.x * 9.0))) * step(0.0, d.y);   // (a band of smog across it)
			` + OUT_FRAG + `}`,
			side: THREE.BackSide, depthWrite: false,
		}));
		sky.renderOrder = -10;
		sky.frustumCulled = false;
		scene.add(sky);

		// the megastructure: a vast concrete mass the diner hangs off, its face toward the city
		const conc = [];
		const C = (x, z, w, d, y0, y1, lit, q) => conc.push({ x, z, w, d, y0, y1, q, c: [rnd(), lit, rnd()] });
		const TOP = 92;
		C(0, DINER_Z + 45, 340, 90, STREET - 2, TOP, 0.22);
		C(0, DINER_Z + 55, 290, 70, TOP, TOP + 12, 0.18);   // (stepped back at the top)
		C(0, DINER_Z + 62, 210, 50, TOP + 12, TOP + 26, 0.2);
		C(20, DINER_Z + 66, 110, 34, TOP + 26, TOP + 52, 0.25);
		C(-60, DINER_Z + 70, 30, 24, TOP + 26, TOP + 70, 0.2);
		const clear = (x0, x1, y0, y1) => x0 < 15 && x1 > -15 && y0 < 22 && y1 > -34;   // (round the diner: kept clear)
		for (let n = 0, tries = 0; n < 46 && tries < 400; tries++) {   // (great blocks jutting out of its face)
			const w = 10 + rnd() * 24, h = 5 + rnd() * 11, dd = 3 + rnd() * 11;
			const x = (rnd() * 2 - 1) * 160, y = STREET + 6 + rnd() * (TOP - STREET - 12);
			if (clear(x - w / 2, x + w / 2, y, y + h)) continue;
			C(x, DINER_Z - dd / 2 + 0.5, w, dd + 1, y, y + h, 0.25);
			n++;
		}
		for (let k = 0; k < 6; k++) for (const sx of [-1, 1]) C(sx * (22 + k * 26), DINER_Z - 2, 1.8, 5, STREET - 2, TOP, 0);   // (fins up its face)
		// the diner's footing: a slab under it, struts down to the face
		C(0, (DINER_Z - FRONT_BACK - SHELL_T - 0.8) / 2, 2 * (BACK + SHELL_T + 0.8), DINER_Z + FRONT_BACK + SHELL_T + 0.8, -1.5, -0.6, 0);
		const lz0 = -(FRONT_BACK + SHELL_T + 0.02), lz1 = LANDING.z1;   // (the landing out front of the door, where the lift comes up)
		C(0, (lz0 + lz1) / 2, 2 * LANDING.hw, lz0 - lz1, -0.6, -0.02, 0);
		const _a3 = new THREE.Vector3(), _b3 = new THREE.Vector3();
		for (const sx of [-1, 1]) for (const [za, yb] of [[-4.6, -17], [-0.5, -11]]) {
			_a3.set(sx * 3.4, -1.4, za); _b3.set(sx * 3.4, yb, DINER_Z + 0.5);
			const len = _a3.distanceTo(_b3), mid = _a3.clone().add(_b3).multiplyScalar(0.5);
			const q = new THREE.Quaternion().setFromUnitVectors(_up, _b3.clone().sub(_a3).normalize());
			C(mid.x, mid.z, 0.9, 0.9, mid.y - len / 2, mid.y + len / 2, 0, q);
		}
		instanced(CONCRETE_FRAG, conc);

		// the city: towers on a jittered grid, out in front of the megastructure and either side of it
		const towers = [], neon = [];
		const NEON = ['#ff2d9a', '#3af2ff', '#ffd23a', '#9dff3a', '#b04dff', '#ff7a1a'].map((h) => new THREE.Color(h));
		const N = (x, z, w, d, y0, y1, col, k = 1.6) => neon.push({ x, z, w, d, y0, y1, c: [col.r * k, col.g * k, col.b * k] });
		const pathCap = (x, z, w, d) => (Math.abs(x) < 8 + w / 2 && z - d / 2 < -6 && z + d / 2 > -56) ? -10 : Infinity;   // (nothing tall where the camera flies in)
		const T = (x, z, w, d, y0, y1, lit) => towers.push({ x, z, w, d, y0, y1, c: [rnd(), lit, rnd()] });
		const signs = [];
		const R = 210, CELL = 15;
		for (let gx = -R; gx <= R; gx += CELL) for (let gz = -R; gz <= R; gz += CELL) {
			if (rnd() < 0.1) continue;   // (a gap: a plaza, a canal of smog)
			const x = gx + (rnd() - 0.5) * 5, z = gz + (rnd() - 0.5) * 5;
			const w = 5 + rnd() * 7, d = 5 + rnd() * 7;
			if (z + d / 2 > -12 && Math.abs(x) - w / 2 < 178) continue;   // (the megastructure's there)
			let top = STREET + 25 + rnd() * 70;
			if (rnd() < 0.2) top += 50 + rnd() * 110;   // (the ones that rise high over everything)
			const cap = pathCap(x, z, w, d);
			top = Math.min(top, cap);
			const lit = 0.12 + rnd() * 0.42;
			T(x, z, w, d, STREET, top, lit);
			// set back once or twice toward the top
			let tw = w, td = d, y = top;
			for (let k = 0; k < 2 && top > STREET + 40 && rnd() < 0.45; k++) {
				tw *= 0.55 + rnd() * 0.25; td *= 0.55 + rnd() * 0.25;
				const hh = Math.min(6 + rnd() * 20, cap - y);
				if (hh < 2) break;
				T(x, z, tw, td, y, y + hh, lit);
				y += hh;
			}
			if (top < STREET + 22) continue;
			// neon: on the face turned most toward the diner
			const col = NEON[Math.floor(rnd() * NEON.length)];
			const alongX = Math.abs(z) > Math.abs(x);   // (the face turned to the middle runs along x)
			const fx = alongX ? x : x - Math.sign(x) * (w / 2 + 0.35), fz = alongX ? z - Math.sign(z) * (d / 2 + 0.35) : z;
			const r = rnd();
			if (r < 0.35) {   // (a tall sign down a corner)
				const sh = 5 + rnd() * 12, y1 = top - 2 - rnd() * 10, off = (rnd() < 0.5 ? -1 : 1) * ((alongX ? w : d) / 2 - 1);
				N(fx + (alongX ? off : 0), fz + (alongX ? 0 : off), alongX ? 1 : 0.3, alongX ? 0.3 : 1, y1 - sh, y1, col);
			} else if (r < 0.6) {   // (its crown outlined)
				const t = 0.28;
				N(x, z - d / 2, w + t, t, top - t, top, col); N(x, z + d / 2, w + t, t, top - t, top, col);
				N(x - w / 2, z, t, d + t, top - t, top, col); N(x + w / 2, z, t, d + t, top - t, top, col);
			} else if (r < 0.75) {   // (bands across it)
				for (let k = 0, y = top - 3 - rnd() * 6; k < 3; k++, y -= 4 + rnd() * 3) N(fx, fz, alongX ? w * 0.9 : 0.2, alongX ? 0.2 : d * 0.9, y - 0.35, y, col);
			} else if (r < 0.9) signs.push({ fx, fz, alongX, x, z, w, d, top });   // (a billboard)
			if (top > STREET + 120) {   // (a mast, a warning light on it)
				T(x, z, 0.3, 0.3, y, y + 6, 0);
				N(x, z, 0.4, 0.4, y + 6, y + 6.5, new THREE.Color('#ff2020'), 2);
			}
		}
		// far off, megatowers in the smog
		for (let k = 0; k < 7; k++) {
			const a = -Math.PI / 2 + (rnd() * 2 - 1) * 1.1, dist = 260 + rnd() * 80;
			const x = Math.cos(a) * dist, z = Math.sin(a) * dist, w = 24 + rnd() * 30, top = 140 + rnd() * 220;
			T(x, z, w, w * (0.6 + rnd() * 0.6), STREET, top, 0.3);
			T(x, z, w * 0.5, w * 0.4, top, top + 30 + rnd() * 50, 0.3);
		}
		instanced(TOWER_FRAG, towers);
		instanced(NEON_FRAG, neon);

		// billboards: crisp neon words on black, a few big ones on the megastructure's face
		const WORDS = [['OBEY', '#ff2d9a'], ['MUTATE', '#9dff3a'], ['GLOW UP', '#3af2ff'], ['RAD COLA', '#ffd23a'], ['CONSUME', '#ff7a1a'], ['NO EXIT', '#b04dff'], ['CHIPS', '#ff2d9a'], ['BUY MORE', '#3af2ff']];
		const atlas = canvasTexture(1024, 512, (c) => {
			c.fillStyle = '#05030a'; c.fillRect(0, 0, 1024, 512);
			WORDS.forEach(([word, col], i) => {
				const x = (i % 2) * 512, y = Math.floor(i / 2) * 128;
				c.strokeStyle = col; c.lineWidth = 6; c.strokeRect(x + 10, y + 10, 492, 108);
				c.fillStyle = col; c.font = '900 80px Impact, "Arial Black", sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
				c.fillText(word, x + 256, y + 68, 460);
			});
		});
		atlas.anisotropy = 4;
		const boards = [];
		const board = (x, y, z, w, h, ry, i) => {
			const gq = new THREE.PlaneGeometry(w, h);
			const uv = gq.attributes.uv, u0 = (i % 2) * 0.5, v1 = 1 - Math.floor(i / 2) * 0.25;
			for (let k = 0; k < uv.count; k++) uv.setXY(k, u0 + uv.getX(k) * 0.5, v1 - 0.25 + uv.getY(k) * 0.25);
			gq.rotateY(ry);
			gq.translate(x, y, z);
			boards.push(gq);
		};
		for (const s of signs) {
			const bw = Math.min(14, (s.alongX ? s.w : s.d) * 0.9), y = s.top - 4 - rnd() * 10;
			const ry = s.alongX ? (s.z > 0 ? Math.PI : 0) : (s.x > 0 ? -Math.PI / 2 : Math.PI / 2);   // (facing the middle)
			board(s.fx, y, s.fz, bw, bw / 4, ry, Math.floor(rnd() * WORDS.length));
		}
		for (const [x, y, i] of [[-48, 28, 0], [52, 44, 5], [-110, 8, 4], [96, -12, 3]]) board(x, y, DINER_Z - 0.4, 32, 8, Math.PI, i);   // (on the megastructure, facing out)
		if (boards.length) {
			const bm = new THREE.Mesh(mergeGeometries(boards, false), new THREE.ShaderMaterial({
				uniforms: { uSun, uMap: { value: atlas } },
				vertexShader: 'varying vec3 vW; varying vec2 vUv; void main() { vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
				fragmentShader: CITY_GLSL + `uniform sampler2D uMap; varying vec3 vW; varying vec2 vUv; void main() {
					vec3 col = haze(texture2D(uMap, vUv).rgb * 1.5, vW, 0.6);
				` + OUT_FRAG + `}`,
				side: THREE.DoubleSide,
			}));
			bm.frustumCulled = false;
			scene.add(bm);
		}

		// flying traffic: lanes of lights crossing the city, headlights one way, tail lights the other
		const cars = [], CN = 300;
		const cp = new Float32Array(CN * 3), cc = new Float32Array(CN * 3);
		const lanes = Array.from({ length: 16 }, () => ({ alongX: rnd() < 0.5, c: (rnd() * 2 - 1) * 170, y: 14 + rnd() * 70, dir: rnd() < 0.5 ? 1 : -1, v: 12 + rnd() * 18 }));
		for (let i = 0; i < CN; i++) {
			const l = lanes[i % lanes.length], fwd = rnd() < 0.5;
			cars.push({ l, p: (rnd() * 2 - 1) * 220, side: fwd ? 1.5 : -1.5, dir: fwd ? l.dir : -l.dir });
			const col = fwd ? [1, 0.9, 0.7] : [1, 0.12, 0.08];
			cc.set(col, i * 3);
		}
		const tg = new THREE.BufferGeometry();
		tg.setAttribute('position', new THREE.BufferAttribute(cp, 3));
		tg.setAttribute('color', new THREE.BufferAttribute(cc, 3));
		const traffic = new THREE.Points(tg, new THREE.PointsMaterial({ size: 0.9, sizeAttenuation: true, vertexColors: true }));
		traffic.frustumCulled = false;
		scene.add(traffic);
		city.traffic = { cars, pos: cp, geo: tg };
		stepCity(0);
	}
	// (every frame: the traffic flows; the front pane slides open for the camera, and shut after)
	function stepCity(dt) {
		const t = city.traffic;
		if (t) {
			t.cars.forEach((c, i) => {
				c.p += c.dir * c.l.v * dt;
				if (c.p > 220) c.p -= 440; else if (c.p < -220) c.p += 440;
				const o = c.l.c + c.side;
				t.pos[i * 3] = c.l.alongX ? c.p : o;
				t.pos[i * 3 + 1] = c.l.y;
				t.pos[i * 3 + 2] = c.l.alongX ? o : c.p;
			});
			t.geo.attributes.position.needsUpdate = true;
		}
		if (city.door) {   // (open while someone's near it, or the camera's coming in)
			const d = city.door;
			// (only someone walking through, close by: not the customers standing at their windows)
			let want = cam.k > 0 && cam.k < 1;
			for (const c of customers) if (c && c.moving && Math.abs(c.pz + FRONT_BACK + 0.1) < 1.6 && Math.abs(c.px) < DOOR_W / 2 + 0.5) want = true;
			d.open = clamp(d.open + (want ? 2.6 : -1.3) * dt, 0, 1);
			const e = d.open * d.open * (3 - 2 * d.open);
			for (const l of d.leaves) l.leaf.position.x = l.x0 + l.run * e;
		}
	}

	// The camera at the start: out over the city, looking out across it (during the picker, the
	// sting and the title), drifting; then it pulls back, through the front door (it slides
	// open), over the counter, into its place in the diner to begin. Quick play goes
	// straight in.
	const CAM_OUT = new Set(['squad', 'sting', 'title']);
	const CAM_PULL = 6;
	const camPath = new THREE.CatmullRomCurve3([[0, 9, -42], [0, 6.5, -26], [0, 3.4, -12], [0, 2.0, -6.2], [0, 1.95, -4.4], [0, 1.6, -2], [0, EYE, 0]].map(([x, y, z]) => new THREE.Vector3(x, y, z)), false, 'centripetal');
	const cam = { k: 1, beat: null };
	function stepCamera(dt) {
		const b = show.beat;
		if (b !== cam.beat) {
			cam.beat = b;
			if (CAM_OUT.has(b)) cam.k = 0;
			else if (cam.k === 0 && b === 'play') cam.k = 1;   // (quick play, ?play: straight in)
		}
		if (!CAM_OUT.has(b) && cam.k < 1) cam.k = Math.min(1, cam.k + dt / CAM_PULL);
		const k = cam.k, e = k * k * k * (k * (k * 6 - 15) + 10);
		camPath.getPointAt(e, walls.rig.position);
		walls.rig.position.x += Math.sin(rt * 0.21) * 0.8 * (1 - e);
		walls.rig.position.y += Math.sin(rt * 0.33) * 0.3 * (1 - e);
	}

	function buildRoom() {
		const look = KITCHEN;
		const g = new THREE.Group();   // (what never moves: baked into a few meshes at the end)
		room.add(g);
		// the floor (black and white diner tiles, grimy), the ceiling: just the diner's own, out
		// to the megastructure behind (from out over the city you'd see any more sticking out)
		const fl = FRONT_BACK + DINER_Z;
		const floor = mesh(new THREE.PlaneGeometry(2 * BACK, fl), std(0xffffff, 0.42, 0.05, { map: checkerTex(2 * BACK / 1.2, fl / 1.2) }), g, 0, 0, (DINER_Z - FRONT_BACK) / 2);
		floor.material.userData.keepMap = true;   // (the diner's checks stay, even low poly)
		floor.rotation.x = -Math.PI / 2;
		floor.receiveShadow = true;
		const ceil = mesh(new THREE.PlaneGeometry(2 * BACK, fl), std(0x14181a, 0.8, 0), g, 0, ROOM_H, (DINER_Z - FRONT_BACK) / 2);
		ceil.rotation.x = Math.PI / 2;
		// the walls: glass all round (a diner, the user asked), tiles below it and above it
		const wallMat = (w, h) => { const t = wallTex(look.wall[0], look.wall[1]); t.repeat.set(w / 2, h / 2); return std(0xffffff, 0.35, 0, { map: t }); };
		buildDinerWalls(g, wallMat);
		// the counters: one along each wall's active stretch, and the empty ends
		for (let w = 0; w < 3; w++) {
			const [a0, a1] = ACTIVE[w];
			const p0 = wallPoint(w, a0, CT.d + CT.deep / 2), p1 = wallPoint(w, a1, CT.d + CT.deep / 2);
			const len = Math.hypot(p1.x - p0.x, p1.z - p0.z);
			const cg = new THREE.Group();
			cg.position.set((p0.x + p1.x) / 2, 0, (p0.z + p1.z) / 2);
			cg.rotation.y = [Math.PI / 2, 0, -Math.PI / 2][w];   // (its front, +z, toward the room)
			g.add(cg);
			buildCounter(cg, len, 101 + w * 37);   // (stainless steel cabinets: the user asked)
			// (the empty ends of each wall are left clear: their crates and lockers went, the user asked)
		}
		// the sun streams in at the front glass; outside, the diner's shell, the megastructure, the city
		buildSunbeams(-BACK + 0.1, BACK - 0.1, WY0 + 0.05, WY1 - 0.05);
		buildOutside();
		buildNeonStrip();
		buildCity();
		// the neon signs: high on the side walls, facing into the kitchen (the user asked; now hung in the glass)
		// (both in real bent neon tubes, steady, no flicker: the user asked)
		buildNeonSign(-(BACK - 0.05), 2.88, 0, Math.PI / 2, [{ text: 'FISSION', colour: '#9dff3a' }, { text: 'CHIPS', colour: '#ff2d9a' }], 0xb8ff7a);
		buildNeonSign(BACK - 0.05, 2.88, 0, -Math.PI / 2, [{ text: 'OPEN', colour: '#ff2d9a' }, { text: '25/8', colour: '#ffd23a' }], 0xff8ac8);
		// light: a warm wash from overhead, a glow over each wall's counter
		// (the side ones hung in toward the middle, so they light the counters without a hot
		// spot of glow on the middle of the side walls: the user asked)
		for (const [x, z, k] of [[-1.0, 0.2, 8], [0, -2.6, 9], [1.0, 0.2, 8]]) {
			const l = new THREE.PointLight(look.light, k * 1.35, 7, 2);   // (pools of light, falling off fast)
			l.position.set(x, 3.0, z);
			room.add(l);
		}
		// a rim of neon light on the mutants, from the window behind them
		const rim = new THREE.PointLight(0xc06bff, 5, 4.5, 1.6);
		rim.position.set(0, 2.3, -(QUEUE_D + 0.7));
		room.add(rim);
		bake(g);
	}
	buildRoom();

	// A sign in real neon: each letter bent from glass tube, glowing (bright enough to bloom),
	// its words side by side on one line, straight on the wall (no backing board), the tubes'
	// ends sleeved in black where they go into it, and a soft halo of their light on the wall
	// behind. Steady: no flicker.
	// (The letters: strokes in a box a unit tall, x from 0 to the letter's width.)
	function neonLetter(ch) {
		const L = (...pts) => ({ pts });   // (a polyline)
		const arc = (cx, cy, rx, ry, a0, a1, n = 18) => ({ pts: Array.from({ length: n + 1 }, (_, i) => { const a = a0 + (a1 - a0) * i / n; return [cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]; }) });
		const D = Math.PI / 180;
		switch (ch) {
			case 'F': return { w: 0.55, strokes: [L([0, 0], [0, 1], [0.55, 1]), L([0, 0.53], [0.42, 0.53])] };
			case 'I': return { w: 0.06, strokes: [L([0.03, 0], [0.03, 1])] };
			case 'S': return { w: 0.58, strokes: [{ pts: [...arc(0.29, 0.75, 0.27, 0.25, 15 * D, 270 * D, 16).pts, ...arc(0.29, 0.25, 0.29, 0.25, 90 * D, -165 * D, 16).pts.slice(1)] }] };
			case 'O': return { w: 0.62, strokes: [arc(0.31, 0.5, 0.31, 0.5, 0, Math.PI * 2, 28)] };
			case 'N': return { w: 0.6, strokes: [L([0, 0], [0, 1], [0.6, 0], [0.6, 1])] };
			case 'C': return { w: 0.58, strokes: [arc(0.32, 0.5, 0.32, 0.5, 40 * D, 320 * D, 24)] };
			case 'H': return { w: 0.58, strokes: [L([0, 0], [0, 1]), L([0.58, 0], [0.58, 1]), L([0, 0.5], [0.58, 0.5])] };
			case 'E': return { w: 0.52, strokes: [L([0.52, 1], [0, 1], [0, 0], [0.52, 0]), L([0, 0.52], [0.42, 0.52])] };
			case '2': return { w: 0.58, strokes: [{ pts: [...arc(0.29, 0.72, 0.27, 0.27, 160 * D, -35 * D, 16).pts, [0.02, 0], [0.58, 0]] }] };
			case '5': return { w: 0.58, strokes: [{ pts: [[0.55, 1], [0.07, 1], [0.04, 0.56], ...arc(0.3, 0.33, 0.28, 0.33, 120 * D, -150 * D, 18).pts] }] };
			case '/': return { w: 0.4, strokes: [L([0, 0], [0.4, 1])] };
			case '8': return { w: 0.58, strokes: [arc(0.29, 0.76, 0.23, 0.24, 0, Math.PI * 2, 22), arc(0.29, 0.26, 0.29, 0.26, 0, Math.PI * 2, 24)] };
			case 'P': return { w: 0.55, strokes: [{ pts: [[0, 0], [0, 1], [0.3, 1], ...arc(0.3, 0.74, 0.25, 0.26, 90 * D, -90 * D, 14).pts.slice(1), [0, 0.48]] }] };
			default: return { w: 0.4, strokes: [] };
		}
	}
	// x, y, z: where on its wall; turn: to face into the kitchen; wordList: [{ text, colour }]
	// on one line; spillColour: the light it throws on the counter below
	function buildNeonSign(x, y, z, turn, wordList, spillColour, scale = 1) {
		const sign = new THREE.Group();
		sign.position.set(x, y, z);
		sign.rotation.y = turn;
		sign.scale.setScalar(scale);
		room.add(sign);
		// (one line, the words side by side, the user asked)
		const H = 0.3, R = 0.013, GAP = 0.2, WORD = 0.7;
		const words = wordList.map((wd) => Object.assign({}, wd));
		for (const wd of words) { wd.letters = [...wd.text].map(neonLetter); wd.width = wd.letters.reduce((a, l) => a + l.w * H, 0) + GAP * H * (wd.letters.length - 1); }
		const widest = words.reduce((a, wd) => a + wd.width, 0) + WORD * H;
		const halo = [];
		let cx = -widest / 2;
		for (const wd of words) {
			const glass = glowMat(new THREE.Color(wd.colour), 2.6);
			const core = glowMat(new THREE.Color(wd.colour).lerp(new THREE.Color('#ffffff'), 0.55), 3.2);   // (the hot white-ish heart of the tube)
			for (const l of wd.letters) {
				for (const st of l.strokes) {
					const pts = st.pts.map(([px, py]) => new THREE.Vector3(cx + px * H, (py - 0.5) * H + 0.03, 0.06));
					halo.push({ pts, colour: wd.colour });
					const path = new THREE.CurvePath();
					for (let i = 1; i < pts.length; i++) path.add(new THREE.LineCurve3(pts[i - 1], pts[i]));
					const segs = Math.max(8, pts.length * 3);
					mesh(new THREE.TubeGeometry(path, segs, R, 8, false), glass, sign);
					mesh(new THREE.TubeGeometry(path, segs, R * 0.45, 6, false), core, sign);
					for (let i = 1; i < pts.length - 1; i++) mesh(SPH(R, 8), glass, sign, pts[i].x, pts[i].y, pts[i].z);   // (round the bends)
					for (const e of [pts[0], pts[pts.length - 1]]) {   // (black sleeves where the tube goes into the board)
						const sl = mesh(CYL(R * 1.35, R * 1.35, 0.06, 10), MAT.black, sign, e.x, e.y, 0.03);
						sl.rotation.x = Math.PI / 2;
					}
				}
				cx += (l.w + GAP) * H;
			}
			cx += (WORD - GAP) * H;
		}
		// (no backing board: the tubes go straight into the wall, the user asked; this is just the halo's size)
		const bw = widest + 0.3, bh = 0.5;
		// the halo: the tubes' light, blurred, on the wall round them
		const PX = 200, cw = Math.ceil((bw + 0.8) * PX), ch = Math.ceil((bh + 0.8) * PX);
		const haloTex = canvasTexture(cw, ch, (c) => {
			c.lineCap = c.lineJoin = 'round';
			for (const pass of [[34, 0.35], [12, 0.6]]) for (const hs of halo) {
				c.strokeStyle = hs.colour; c.globalAlpha = pass[1]; c.lineWidth = 10; c.shadowColor = hs.colour; c.shadowBlur = pass[0];
				c.beginPath();
				hs.pts.forEach((v, i) => { const px = cw / 2 + v.x * PX, py = ch / 2 - (v.y + 0.03) * PX; if (i) c.lineTo(px, py); else c.moveTo(px, py); });
				c.stroke();
			}
		});
		const glow = mesh(new THREE.PlaneGeometry(bw + 0.8, bh + 0.8), new THREE.MeshBasicMaterial({ map: haloTex, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }), sign, 0, -0.03 + 0.03, 0.017);
		glow.renderOrder = 3;
		// and real light from it, falling on the counters below (none for the one outside)
		if (spillColour === null) return sign;
		const spill = new THREE.PointLight(spillColour, 1.6, 3.2, 1.6);
		spill.position.set(0, -0.2, 0.5);
		sign.add(spill);
		return sign;
	}

	// Light streaming in at the window: the low sun outside, falling down and in across the
	// kitchen. A warm spotlight from out there, its light shaped to the window by an unseen
	// wall around the opening (so the floor gets a window of light, the mutants' shadows in
	// it); soft shafts of light through the air, brighter in streaks, slowly shifting; and
	// dust turning over in them.
	function buildSunbeams(x0, x1, y0 = 0.45, y1 = 2.75) {
		const zW = -FRONT_BACK + 0.05;
		// the unseen wall round the window: it only casts shadows
		const mask = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
		const wallW = 2 * BACK;
		for (const [cx, cy, w, h] of [[(x0 - BACK) / 2 - 0.05, ROOM_H / 2, x0 + BACK, ROOM_H], [(x1 + BACK) / 2 + 0.05, ROOM_H / 2, BACK - x1, ROOM_H], [0, (y1 + ROOM_H) / 2, wallW, ROOM_H - y1], [0, y0 / 2, wallW, y0]]) {
			const b = mesh(new THREE.BoxGeometry(Math.max(0.01, w), Math.max(0.01, h), 0.04), mask, room, cx, cy, zW - 0.12);
			b.castShadow = true;
			b.renderOrder = -1;
		}
		const sunCol = new THREE.Color(0xffc98a);
		const sun = new THREE.SpotLight(sunCol, 120, 16, 0.62, 0.35, 1.2);   // (strong, a harder edge: dramatic)
		sun.position.set(0.6, 4.6, zW - 3.2);
		sun.target.position.set(-0.2, 0, 1.2);
		sun.castShadow = true;
		sun.shadow.mapSize.set(1024, 1024);
		sun.shadow.bias = -0.0006;
		sun.shadow.normalBias = 0.03;
		room.add(sun, sun.target);
		// the shafts: frustums from the window opening, out along the sun's way, each its own
		// slice of the window; drawn added on, fading with distance, soft at their edges
		const dir = new THREE.Vector3().subVectors(sun.target.position, sun.position).normalize();
		const shaftMat = () => new THREE.ShaderMaterial({
			uniforms: { uColor: { value: sunCol.clone() }, uAmount: { value: 0.5 }, uTime: { value: 0 }, uSeed: { value: Math.random() * 10 } },
			vertexShader: `
				attribute float aLen; attribute float aCross;
				varying float vLen; varying float vCross; varying vec3 vN; varying vec3 vV;
				void main() {
					vLen = aLen; vCross = aCross;
					vec4 mv = modelViewMatrix * vec4(position, 1.0);
					vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz);
					gl_Position = projectionMatrix * mv;
				}`,
			fragmentShader: `
				uniform vec3 uColor; uniform float uAmount; uniform float uTime; uniform float uSeed;
				varying float vLen; varying float vCross; varying vec3 vN; varying vec3 vV;
				void main() {
					float face = pow(abs(dot(vN, vV)), 1.6);                     // (soft at the edges, seen side-on)
					float along = smoothstep(0.0, 0.06, vLen) * pow(1.0 - vLen, 1.7);   // (from the window, fading out)
					float streak = 0.55 + 0.45 * sin(vCross * 37.0 + uSeed + uTime * 0.23) * sin(vCross * 13.0 - uTime * 0.17 + uSeed);
					float a = uAmount * face * along * streak;
					gl_FragColor = vec4(uColor * a, a);
				}`,
			transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
		});
		function shaft(ax, bx, ay, by, len, spread, amount) {
			const near = [[ax, ay], [bx, ay], [bx, by], [ax, by]].map(([x, y]) => new THREE.Vector3(x, y, zW));
			const mid = near.reduce((v, q) => v.add(q), new THREE.Vector3()).multiplyScalar(0.25);
			const far = near.map((q) => q.clone().sub(mid).multiplyScalar(spread).add(mid).addScaledVector(dir, len));
			const pos = [], lenA = [], crossA = [];
			for (let k = 0; k < 4; k++) {
				const a = near[k], b = near[(k + 1) % 4], c = far[(k + 1) % 4], d = far[k];
				for (const [v, l, cr] of [[a, 0, k], [b, 0, k + 1], [c, 1, k + 1], [a, 0, k], [c, 1, k + 1], [d, 1, k]]) { pos.push(v.x, v.y, v.z); lenA.push(l); crossA.push(cr / 4); }
			}
			const geo = new THREE.BufferGeometry();
			geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
			geo.setAttribute('aLen', new THREE.Float32BufferAttribute(lenA, 1));
			geo.setAttribute('aCross', new THREE.Float32BufferAttribute(crossA, 1));
			geo.computeVertexNormals();
			const mat = shaftMat();
			mat.uniforms.uAmount.value = amount * 1.4;
			const m = new THREE.Mesh(geo, mat);
			m.renderOrder = 5;
			m.frustumCulled = false;
			room.add(m);
			sunbeams.mats.push({ mat, base: amount * 1.4, seed: Math.random() * 6 });
		}
		const span = x1 - x0;
		shaft(x0, x1, y0, y1, 7.5, 1.35, 0.16);   // (the whole window's glow)
		const rnd = seeded(41);
		for (let k = 0; k < 6; k++) {   // (and brighter shafts within it)
			const c = x0 + span * (0.08 + rnd() * 0.84), w = span * (0.03 + rnd() * 0.07);
			const t = y0 + (y1 - y0) * (0.3 + rnd() * 0.6), h = (y1 - y0) * (0.12 + rnd() * 0.3);
			shaft(c - w / 2, c + w / 2, t - h, t, 6 + rnd() * 2, 1.2 + rnd() * 0.3, 0.22 + rnd() * 0.18);
		}
		// dust in the light: motes drifting through the shafts, catching it
		const N = 260, mp = new Float32Array(N * 3), seeds = [];
		for (let i = 0; i < N; i++) {
			const u = Math.random(), base = new THREE.Vector3(x0 + Math.random() * span, y0 + Math.random() * (y1 - y0), zW).addScaledVector(dir, 0.3 + u * 5.5);
			seeds.push({ base, ph: Math.random() * 6, sp: 0.2 + Math.random() * 0.5 });
			mp.set([base.x, base.y, base.z], i * 3);
		}
		const mg = new THREE.BufferGeometry();
		mg.setAttribute('position', new THREE.BufferAttribute(mp, 3));
		const motes = new THREE.Points(mg, new THREE.PointsMaterial({ map: TEX.soft, color: 0xffe2b8, size: 0.035, sizeAttenuation: true, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending }));
		motes.frustumCulled = false;
		room.add(motes);
		sunbeams.motes = { motes, seeds, pos: mp };
	}
	// (every frame: the shafts breathe and shift; the dust turns over)
	function stepSunbeams(t) {
		for (const s of sunbeams.mats) {
			s.mat.uniforms.uTime.value = t;
			s.mat.uniforms.uAmount.value = s.base * (0.82 + 0.18 * Math.sin(t * 0.35 + s.seed) * Math.sin(t * 0.21 + s.seed * 2));
		}
		const d = sunbeams.motes;
		if (!d) return;
		d.seeds.forEach((q, i) => {
			const a = t * q.sp + q.ph;
			d.pos[i * 3] = q.base.x + Math.sin(a) * 0.12;
			d.pos[i * 3 + 1] = q.base.y + Math.sin(a * 0.7 + 1) * 0.1;
			d.pos[i * 3 + 2] = q.base.z + Math.cos(a * 0.8) * 0.12;
		});
		d.motes.geometry.attributes.position.needsUpdate = true;
	}
	function paintSigns() {
		for (const s of signs) {
			if (s.m.material.map) s.m.material.map.dispose();
			s.m.material.map = signTex(s.text, s.colour, s.font);
			s.m.material.color.setScalar(s.k);
			s.m.material.needsUpdate = true;
		}
	}
	paintSigns();
	if (document.fonts) Promise.all([`800 100px ${FONT}`, '100px "Monoton"'].map((f) => document.fonts.load(f))).then(paintSigns).catch(() => {});

	// the key light, from overhead behind the eye, its shadow over the whole kitchen
	// (dramatic, the user asked: a dim cool fill, a strong warm key raking in from high to one
	// side, and the city's neon rimming everything through the side glass, magenta and cyan)
	scene.add(new THREE.HemisphereLight(0x5a4a90, 0x140a10, 0.18));
	const sun = new THREE.DirectionalLight(0xffd2a0, 3.8);
	sun.position.set(3.5, 8, 3.5);
	for (const [x, col] of [[-1, 0xff3aa8], [1, 0x3ad8ff]]) {
		const rim = new THREE.DirectionalLight(col, 1.3);
		rim.position.set(x * 8, 2.5, -1.5);
		rim.target.position.set(0, 1, -1);
		scene.add(rim, rim.target);
	}
	sun.target.position.set(0, 0, -1);
	scene.add(sun, sun.target);
	sun.castShadow = true;
	sun.shadow.mapSize.set(2048, 2048);
	Object.assign(sun.shadow.camera, { left: -7, right: 7, top: 7, bottom: -7, near: 1, far: 30 });
	sun.shadow.camera.updateProjectionMatrix();
	sun.shadow.bias = -0.0004;
	sun.shadow.normalBias = 0.02;

	/* ---------- 3D: the stations ---------- */

	const STATION_3D = {
		// the CHOPPER: a heavy steel chamber, a square hopper on top, and down inside it two
		// toothed drums churning against each other (they spin up hard as it's fed); a dark
		// window in its front glowing from within, a chute below, a motor on its side
		chop(g, p) {
			const body = new THREE.Group();
			g.add(body);
			p.body = body;
			const steel = std(0xb8c0c6, 0.3, 0.85);
			const dark = std(0x2a2c32, 0.45, 0.5);
			mesh(superBox(1.9, 1.0, 1.3, 0.25, 0.2, 0.25, 32), steel, body, 0, 0.5, 0);
			mesh(BOX(1.96, 0.1, 1.36), MAT.hazard, body, 0, 0.2, 0);
			// the hopper: a square funnel, open at the top, down into the chamber
			const hopper = mesh(lathe([[0.62, 0.98], [0.66, 0.98], [1.06, 1.62], [1.0, 1.62]], 4, 8), std(0x9aa2a8, 0.35, 0.8, { side: THREE.DoubleSide }), body, 0, 0, 0);
			hopper.rotation.y = Math.PI / 4;
			// the drums: two of them, side by side, turning against each other, rows of teeth on each
			p.drums = [];
			const toothMat = std(0xe6ecef, 0.15, 1);
			const drumMat = std(0x55595f, 0.35, 0.8);
			for (const zz of [-0.16, 0.16]) {
				const drum = new THREE.Group();
				drum.position.set(0, 1.04, zz);
				body.add(drum);
				const core = mesh(CYL(0.15, 0.15, 0.8, 20), drumMat, drum);
				core.rotation.z = Math.PI / 2;
				for (let r = 0; r < 6; r++) for (let t = 0; t < 8; t++) {
					const a = t / 8 * Math.PI * 2 + r * 0.4 + (zz > 0 ? 0.2 : 0);
					const tooth = mesh(new THREE.ConeGeometry(0.05, 0.16, 6), toothMat, drum, -0.33 + r * 0.132, Math.sin(a) * 0.2, Math.cos(a) * 0.2);
					tooth.quaternion.setFromUnitVectors(_up, new THREE.Vector3(0, Math.sin(a), Math.cos(a)));
				}
				p.drums.push(drum);
			}
			// a glow from down in the chamber, under the drums
			p.maw = mesh(new THREE.PlaneGeometry(0.86, 0.86), glowMat(0xff3b2a, 1.2, { transparent: true, opacity: 0.8 }), body, 0, 1.005, 0);
			p.maw.rotation.x = -Math.PI / 2;
			// the front: a dark window glowing from within, rivets round it, a chute below
			const win = mesh(superBox(0.9, 0.36, 0.06, 0.3, 0.3, 0.3, 20), std(0x120808, 0.05, 0.3, { clearcoat: 1, clearcoatRoughness: 0 }), body, -0.25, 0.6, 0.64);
			win.castShadow = false;
			p.window = mesh(new THREE.PlaneGeometry(0.8, 0.27), glowMat(0xff3b2a, 0.5, { transparent: true, opacity: 0.6 }), body, -0.25, 0.6, 0.675);
			for (const [rx, ry] of [[-0.68, 0.76], [0.18, 0.76], [-0.68, 0.44], [0.18, 0.44]]) mesh(SPH(0.03, 8), steel, body, rx, ry, 0.66);
			const chute = mesh(BOX(0.42, 0.08, 0.36), dark, body, 0.55, 0.34, 0.72);
			chute.rotation.x = 0.35;
			// the motor: a finned drum on its right flank, a belt guard
			const motor = new THREE.Group();
			motor.position.set(1.05, 0.62, -0.05);
			body.add(motor);
			const mc = mesh(CYL(0.26, 0.26, 0.42, 24), dark, motor);
			mc.rotation.z = Math.PI / 2;
			for (let f = 0; f < 5; f++) { const fin = mesh(CYL(0.29, 0.29, 0.025, 24), steel, motor, -0.15 + f * 0.075, 0, 0); fin.rotation.z = Math.PI / 2; }
			p.fan = mesh(BOX(0.04, 0.4, 0.06), steel, motor, 0.24, 0, 0);
		},
		fry(g, p) {
			mesh(BOX(2.2, 0.86, 1.3), MAT.steel, g, 0, 0.43, 0);
			mesh(BOX(2.3, 0.08, 1.4), MAT.darkSteel, g, 0, 0.88, 0);
			p.oilMat = std(0xffc94a, 0.1, 0.2, { emissive: 0xff8a10, emissiveIntensity: 0.2 });
			const oil = mesh(new THREE.PlaneGeometry(1.95, 1.05), p.oilMat, g, 0, 0.9, 0);
			oil.rotation.x = -Math.PI / 2;
			limb(g, [0.75, 0.95, 0.35], [1.25, 1.55, 0.45], 0.05, MAT.black);
			const basket = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1.1, 0.32, 0.7)), new THREE.LineBasicMaterial({ color: 0x9aa4a2 }));
			basket.position.set(0, 0.86, 0);
			g.add(basket);
			mesh(BOX(0.7, 0.32, 0.04), MAT.black, g, 0, 0.45, 0.66);
			p.display = mesh(new THREE.PlaneGeometry(0.5, 0.16), glowMat(0xffc21a, 1.6), g, 0, 0.47, 0.685);
			p.light = new THREE.PointLight(0xffa030, 0, 4, 2);
			p.light.position.set(0, 1.5, 0.2);
			g.add(p.light);
		},
		grill(g, p) {
			mesh(BOX(2.4, 0.5, 1.3), MAT.black, g, 0, 0.25, 0);
			mesh(BOX(2.4, 0.9, 0.1), MAT.darkSteel, g, 0, 0.7, -0.62);
			p.glow = glowMat(0xff6a1a, 0.3);
			const coals = mesh(new THREE.PlaneGeometry(2.2, 1.1), p.glow, g, 0, 0.505, 0);
			coals.rotation.x = -Math.PI / 2;
			for (let n = 0; n < 11; n++) mesh(BOX(0.05, 0.05, 1.15), MAT.darkSteel, g, -1.05 + n * 0.21, 0.56, 0);
			for (let n = 0; n < 4; n++) {
				const k = mesh(CYL(0.08, 0.08, 0.08, 14), MAT.steel, g, -0.8 + n * 0.53, 0.25, 0.68);
				k.rotation.x = Math.PI / 2;
			}
			p.light = new THREE.PointLight(0xff5a1a, 0, 4, 2);
			p.light.position.set(0, 1.2, 0.2);
			g.add(p.light);
		},
		stir(g, p) {
			const pot = mesh(CYL(0.95, 0.78, 1.0, 32, true), std(0x30363a, 0.35, 0.85, { side: THREE.DoubleSide }), g, 0, 0.5, 0);
			pot.castShadow = true;
			mesh(new THREE.CircleGeometry(0.78, 32), MAT.black, g, 0, 0.02, 0).rotation.x = -Math.PI / 2;
			const rim = mesh(new THREE.TorusGeometry(0.95, 0.06, 10, 40), MAT.steel, g, 0, 1.0, 0);
			rim.rotation.x = Math.PI / 2;
			p.sludge = std(0x5aa82a, 0.15, 0.1, { emissive: 0x6aff2a, emissiveIntensity: 0.5 });
			const s = mesh(new THREE.CircleGeometry(0.9, 32), p.sludge, g, 0, 0.9, 0);
			s.rotation.x = -Math.PI / 2;
			const burner = mesh(new THREE.TorusGeometry(0.6, 0.05, 8, 32), glowMat(0xff6a1a, 1.5), g, 0, 0.04, 0);
			burner.rotation.x = Math.PI / 2;
			const paddle = new THREE.Group();
			paddle.position.set(0, 0.9, 0);
			g.add(paddle);
			mesh(BOX(0.09, 1.7, 0.09), MAT.wood, paddle, 0, 0.45, 0);
			mesh(BOX(0.32, 0.4, 0.06), MAT.wood, paddle, 0, -0.3, 0);
			p.paddle = paddle;
		},
		press(g, p) {
			for (const x of [-1.05, 1.05]) mesh(BOX(0.26, 2.0, 0.3), MAT.darkSteel, g, x, 1.0, 0);
			mesh(BOX(2.5, 0.38, 0.5), MAT.hazard, g, 0, 2.05, 0);
			mesh(BOX(1.9, 0.22, 1.1), MAT.black, g, 0, 0.11, 0);
			p.rod = mesh(CYL(0.13, 0.13, 1, 16), MAT.steel, g, 0, 1.5, 0);
			p.plate = mesh(BOX(1.6, 0.2, 1.0), std(0x6e7472, 0.35, 0.85), g, 0, 1.3, 0);
			p.beacon = mesh(SPH(0.13, 14), glowMat(0xe9ff4a, 2), g, 0, 2.36, 0);
		},
		inject(g, p) {
			mesh(BOX(1.6, 0.24, 1.1), MAT.black, g, 0, 0.12, 0);
			mesh(CYL(0.66, 0.66, 1.5, 32, true), MAT.glass, g, 0, 1.0, 0);
			p.fluid = std(0x9a2ad0, 0.1, 0.1, { emissive: 0xc04dff, emissiveIntensity: 0.9, transparent: true, opacity: 0.55, depthWrite: false });
			mesh(CYL(0.6, 0.6, 0.62, 32), p.fluid, g, 0, 0.55, 0);
			mesh(BOX(1.1, 0.2, 1.1), MAT.darkSteel, g, 0, 1.82, 0);
			mesh(CYL(0.14, 0.14, 0.5, 16), glowMat(0xd04dff, 1.6), g, 0, 2.15, 0);
			p.needle = mesh(CYL(0.025, 0.005, 0.7, 8), MAT.steel, g, 0, 1.45, 0);
			p.light = new THREE.PointLight(0xc04dff, 3, 3.5, 2);
			p.light.position.set(0, 1.2, 0.5);
			g.add(p.light);
		},
		warp(g, p) {
			mesh(BOX(2.35, 1.35, 1.25), MAT.beige, g, 0, 0.675, 0);
			mesh(BOX(1.6, 1.05, 0.06), MAT.darkSteel, g, -0.3, 0.7, 0.63);
			p.window = glowMat(0xffffff, 0.5, { map: TEX.swirl });
			mesh(new THREE.PlaneGeometry(1.45, 0.92), p.window, g, -0.3, 0.7, 0.665);
			mesh(BOX(0.5, 1.05, 0.05), MAT.darkSteel, g, 0.85, 0.7, 0.63);
			for (const y of [0.98, 0.62]) {
				const k = mesh(CYL(0.12, 0.12, 0.08, 16), MAT.steel, g, 0.85, y, 0.7);
				k.rotation.x = Math.PI / 2;
			}
			p.dial = mesh(BOX(0.03, 0.12, 0.02), glowMat(0x3af2ff, 2), g, 0.85, 0.98, 0.75);
			p.light = new THREE.PointLight(0x3af2ff, 0, 4, 2);
			p.light.position.set(-0.3, 0.8, 1.0);
			g.add(p.light);
		},
		// the salter: a giant shaker on an arm over a pad, glowing salt when it's shaken
		salt(g, p) {
			mesh(BOX(1.7, 0.2, 1.1), MAT.black, g, 0, 0.1, 0);
			mesh(CYL(0.55, 0.55, 0.06, 32), MAT.steel, g, 0, 0.23, 0);
			// (a low stand and a smaller shaker: it was too tall, the user said)
			mesh(BOX(0.16, 1.35, 0.16), MAT.darkSteel, g, 0.95, 0.675, -0.4);
			mesh(BOX(1.0, 0.12, 0.12), MAT.darkSteel, g, 0.45, 1.3, -0.4);
			const shaker = new THREE.Group();
			shaker.position.set(0, SALT_Y, 0);
			shaker.scale.setScalar(0.72);
			g.add(shaker);
			mesh(CYL(0.34, 0.34, 0.85, 28), std(0xe8f4ff, 0.3, 0.1), shaker, 0, 0.25, 0);
			mesh(new THREE.SphereGeometry(0.34, 28, 12, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), MAT.steel, shaker, 0, -0.18, 0);
			for (let n = 0; n < 7; n++) { const a = n / 7 * Math.PI * 2; mesh(SPH(0.03, 6), glowMat(0xd8ffd0, 1.6), shaker, Math.cos(a) * 0.16, -0.47, Math.sin(a) * 0.16); }
			mesh(CYL(0.38, 0.38, 0.08, 28), MAT.steel, shaker, 0, 0.7, 0);
			p.shaker = shaker;
		},
		cryo(g, p) {
			mesh(CYL(0.85, 0.95, 0.12, 32), std(0x8aa8b8, 0.2, 0.8), g, 0, 0.06, 0);
			const ring = mesh(new THREE.TorusGeometry(0.8, 0.04, 8, 40), glowMat(0x8fdcff, 1.8), g, 0, 0.13, 0);
			ring.rotation.x = Math.PI / 2;
			mesh(BOX(0.16, 1.9, 0.16), MAT.darkSteel, g, 1.05, 0.95, -0.45);
			const gun = new THREE.Group();
			gun.position.set(0.85, 1.75, -0.3);
			gun.rotation.z = 0.9;
			g.add(gun);
			mesh(CYL(0.22, 0.26, 0.8, 18), std(0x5a7a8a, 0.35, 0.8), gun, 0, 0, 0);
			mesh(CYL(0.12, 0.2, 0.3, 18), MAT.steel, gun, 0, -0.5, 0);
			p.nozzle = mesh(new THREE.TorusGeometry(0.12, 0.035, 8, 20), glowMat(0x8fdcff, 2), gun, 0, -0.66, 0);
			p.nozzle.rotation.x = Math.PI / 2;
			p.light = new THREE.PointLight(0x8fdcff, 0, 4, 2);
			p.light.position.set(0, 1.0, 0.4);
			g.add(p.light);
		},
	};

	// the 3D for each device's state
	const station3d = {};
	function buildStations() {
		for (const s of STATIONS) {
			const g = new THREE.Group();
			g.position.set(s.sx, CT.y + 0.02, s.sz);
			g.rotation.y = faceEye(s.sx, s.sz);
			g.scale.setScalar(MS);
			sets[s.wall].add(g);
			const p = { g };
			STATION_3D[s.kind](g, p);
			tint(g, s.colour);
			// (its picture now: a sprite; the 3D's meshes hidden, its lights still glowing)
			g.traverse((o) => { if (o.isMesh) o.visible = false; });
			p.sprite = propSprite('dev', DEV_SPRITE[s.kind], 0.7 / MS);
			g.add(p.sprite);
			p.fire = new THREE.Group();
			g.add(p.fire);
			p.flames = [];
			for (let n = 0; n < 9; n++) {
				const f = mesh(new THREE.ConeGeometry(0.2, 0.9, 10), glowMat(n % 3 ? 0xff6a10 : 0xffd23a, 2.2, { transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending }), p.fire, -0.9 + n * 0.22, 0.9, (n % 3 - 1) * 0.3);
				p.flames.push(f);
			}
			shadows(g);
			station3d[s.kind] = p;
		}
	}
	buildStations();

	/* ---------- 3D: the food hatches, the binner ---------- */

	// An icon (the same picture the order tickets use) and a name, painted
	// straight onto a wall or a machine: on a clear texture, the paint a little
	// worn, a few runs under the letters
	function labelTex(text, colour, key, rnd) {
		return canvasTexture(512, 384, function (c, cw, ch) {
			c.clearRect(0, 0, cw, ch);
			simpleIcon(c, key, cw / 2, 152, 104);   // (room all round for its pool of dark)
			c.font = `800 ${text.length > 7 ? 68 : 80}px ${FONT}, sans-serif`;
			c.textAlign = 'center';
			c.textBaseline = 'middle';
			// (the name on a soft oval pool of dark fading out from its middle, like the icon's: the user asked)
			const tw = Math.min(cw - 24, c.measureText(text).width), rx = Math.min(cw / 2, tw / 2 + 50), ry = 56;
			c.save();
			c.translate(cw / 2, 326);
			c.scale(1, ry / rx);
			const pool = c.createRadialGradient(0, 0, 0, 0, 0, rx);
			pool.addColorStop(0, 'rgba(4,2,10,0.85)');
			pool.addColorStop(0.6, 'rgba(4,2,10,0.6)');
			pool.addColorStop(1, 'rgba(4,2,10,0)');
			c.fillStyle = pool;
			c.beginPath(); c.arc(0, 0, rx, 0, Math.PI * 2); c.fill();
			c.restore();
			c.fillStyle = ICON_COLOUR[key] || colour;
			c.fillText(text, cw / 2, 326, cw - 24);
			// (runs of paint from the bottoms of the letters)
			for (let n = 0; n < 5; n++) c.fillRect(70 + rnd() * (cw - 140), 356, 3 + rnd() * 3, 6 + rnd() * 22);
			// (worn: specks of the wall showing through)
			c.globalCompositeOperation = 'destination-out';
			for (let n = 0; n < 160; n++) { c.fillStyle = `rgba(0,0,0,${0.3 + rnd() * 0.7})`; c.beginPath(); c.arc(rnd() * cw, rnd() * ch, 0.6 + rnd() * 3.2, 0, Math.PI * 2); c.fill(); }
		});
	}
	// (painted once everything's defined, the food pictures included, and again once the lettering's loaded)
	const paintJobs = [];
	function paintMat(make) {
		const m = std(0xffffff, 0.75, 0, { transparent: true, opacity: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, emissive: 0xffffff, emissiveIntensity: 0.25 });
		paintJobs.push(function () {
			if (m.map) m.map.dispose();
			const tex = make();
			Object.assign(m, { map: tex, emissiveMap: tex, opacity: 1 });
			m.needsUpdate = true;
		});
		return m;
	}

	// Each ingredient is a pile of it, heaped on the counter (no shelf of it on the wall
	// above any more: the user asked). Built on the first frame: the food's models are
	// defined further down.
	const disp3d = DISPENSERS.map(function ({ ing, wall }, k) {
		const a = DISP_ALONG[k];
		const p = wallPoint(wall, a, DEV_D);
		const g = new THREE.Group();
		g.position.set(p.x, CT.y + 0.01, p.z);
		g.rotation.y = faceEye(p.x, p.z);
		room.add(g);
		return { g, ing, built: false };
	});
	function buildPiles() {
		disp3d.forEach(function (d3, k) {
			if (d3.built) return;
			d3.built = true;
			d3.g.add(propSprite('dev', DEV_SPRITE[d3.ing], 0.5));   // (a heap of it: a sprite)
		});
	}
	const bin3d = (function () {
		const p = wallPoint(BIN.wall, BIN_ALONG, DEV_D);
		const g = new THREE.Group();
		g.position.set(p.x, CT.y + 0.01, p.z);
		g.rotation.y = faceEye(p.x, p.z);
		room.add(g);
		mesh(BOX(0.52, 0.62, 0.46), std(0x4a2a7a, 0.35, 0.2), g, 0, 0.31, 0);
		mesh(BOX(0.56, 0.05, 0.5), MAT.steel, g, 0, 0.63, 0);
		mesh(new THREE.CircleGeometry(0.16, 40), new THREE.MeshBasicMaterial({ color: 0x0a0418 }), g, 0, 0.42, 0.232);
		const swirl = mesh(new THREE.CircleGeometry(0.15, 40), glowMat(0xffffff, 1.1, { map: TEX.swirl, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }), g, 0, 0.42, 0.234);
		mesh(new THREE.TorusGeometry(0.165, 0.018, 10, 40), glowMat(0xd04dff, 1.4), g, 0, 0.42, 0.236);
		tint(g, '#d04dff', 0.5);
		g.traverse((o) => { if (o.isMesh) o.visible = false; });   // (a sprite now)
		const sp = propSprite('dev', DEV_SPRITE.bin, 0.62);
		g.add(sp);
		return { g, swirl, sp };
	})();

	/* ---------- 3D: the names, painted on the walls; the delivery plates ---------- */

	// Over every slot on the side walls (tool, food hatch or binner), its icon
	// (the same as on the tickets) big, and its name under it, painted straight
	// onto the tiles behind it
	const slotPaint = STATIONS.map((st) => [st.wall, st.slot, st.name, st.colour, st.kind])
		.concat(DISPENSERS.map((d) => [d.wall, d.slot, INGS[d.ing].short, INGS[d.ing].glow, d.ing]))
		.concat([[BIN.wall, BIN.slot, 'BINNER', '#d04dff', 'bin']]);
	for (const [w, slot, name, colour, key] of slotPaint) {
		const rnd = seeded(w * 4 + slot + 7);
		const p = wallPoint(w, slotAlong(w, slot), BACK - 0.01);
		const m = mesh(new THREE.PlaneGeometry(0.92, 0.69), paintMat(() => labelTex(name, colour, key, seeded(w * 4 + slot + 7))), room, p.x, 2.15, p.z);
		m.rotation.set(0, [Math.PI / 2, 0, -Math.PI / 2][w], (rnd() - 0.5) * 0.05);
	}
	// the three delivery windows: a serving plate and a bell on the counter in front of
	// each (no SERVE painted under them any more: the user asked)
	for (let k = 0; k < WINDOWS; k++) {
		const a = (HATCH + colW(WINDOWS) * (k + 0.5)) / W;
		const p = wallPoint(1, a, CT.d + 0.3);
		mesh(CYL(0.22, 0.2, 0.025, 40), MAT.steel, room, p.x, CT.y + 0.015, p.z).receiveShadow = true;
		const b = wallPoint(1, a + 0.05, CT.d + 0.45);
		mesh(new THREE.SphereGeometry(0.06, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), std(0xe9c04a, 0.2, 1), room, b.x, CT.y + 0.01, b.z);
		mesh(SPH(0.012, 8), std(0xe9c04a, 0.2, 1), room, b.x, CT.y + 0.075, b.z);
	}

	/* ---------- 3D: food ---------- */

	// each ingredient, about 0.6 across, sitting on y = 0
	const ING_3D = {
		spud(g, mat, glow) {
			const body = mesh(SPH(0.22, 24), mat, g, 0, 0.17, 0);
			body.scale.set(1.35, 0.8, 1);
			for (const [x, y, z, r] of [[0.16, 0.2, 0.08, 0.1], [-0.15, 0.22, -0.06, 0.09], [0.02, 0.27, 0.1, 0.08]]) mesh(SPH(r, 14), mat, g, x, y, z);
			for (const [x, y, z] of [[-0.1, 0.3, 0.12], [0.18, 0.22, -0.12], [0.05, 0.13, 0.22], [-0.22, 0.14, 0.05]]) mesh(SPH(0.03, 8), glow, g, x, y, z);
		},
		mutato(g, mat) {
			const body = mesh(SPH(0.22, 24), mat, g, 0, 0.17, 0);
			body.scale.set(1.3, 0.85, 1);
			for (const [x, y, z, r] of [[0.15, 0.22, 0.05, 0.1], [-0.16, 0.2, -0.05, 0.09]]) mesh(SPH(r, 14), mat, g, x, y, z);
			for (const x of [-0.11, 0, 0.11]) {
				mesh(SPH(0.055, 12), MAT.white, g, x, 0.25, 0.16);
				const pu = mesh(SPH(0.028, 10), MAT.black, g, x, 0.25, 0.16);
				pu.position.addScaledVector(TOWARD, 0.04);
			}
		},
		// slop: a dented tin bowl heaped with lumpy, glistening goop, chunks in it, a bubble
		// or two glowing, a dribble over the rim and a ladle stuck in
		slop(g, mat, glow) {
			const tin = std(0x8a9290, 0.35, 0.85);
			const bowl = mesh(sculpt(lathe([[0.12, 0], [0.16, 0.01], [0.2, 0.08], [0.23, 0.17], [0.235, 0.19], [0.22, 0.19], [0.19, 0.1], [0.14, 0.03], [0, 0.03]], 40, 24), (p) => -0.012 * Math.max(0, Math.sin(p.x * 18 + 1) * Math.sin(p.z * 15)) ), tin, g);
			bowl.material.side = THREE.DoubleSide;
			const goop = mesh(sculpt(new THREE.SphereGeometry(0.21, 40, 20, 0, Math.PI * 2, 0, Math.PI / 2), (p) => lumpy(p, 6) * 0.018 + Math.sin(p.x * 30) * Math.sin(p.z * 27) * 0.006), mat, g, 0, 0.15, 0);
			goop.scale.y = 0.55;
			const chunk = std(0x4a6a2a, 0.6, 0);
			for (const [x, z, r] of [[0.07, 0.04, 0.035], [-0.08, -0.03, 0.03], [0.0, -0.09, 0.025], [-0.03, 0.08, 0.028]]) { const c = mesh(superBox(r * 2, r * 1.4, r * 1.8, 0.5, 0.5, 0.5, 12), chunk, g, x, 0.25 - Math.hypot(x, z) * 0.35, z); c.rotation.set(x * 9, z * 7, x * 5); }
			for (const [x, z, r] of [[0.05, -0.05, 0.022], [-0.06, 0.06, 0.016], [0.1, 0.07, 0.012]]) mesh(SPH(r, 10), glow, g, x, 0.255 - Math.hypot(x, z) * 0.4, z);
			tube(g, [[0.2, 0.2, 0.05], [0.235, 0.17, 0.07], [0.245, 0.1, 0.08], [0.24, 0.05, 0.08]], 0.02, 0.012, mat, 8, 14);
			tube(g, [[-0.04, 0.2, 0.0], [-0.12, 0.32, -0.04], [-0.2, 0.42, -0.07]], 0.012, 0.012, tin, 8, 12);
			const scoop = mesh(SPH(0.045, 14), tin, g, -0.03, 0.2, 0.01);
			scoop.scale.y = 0.5;
		},
		roach(g, mat, glow) {
			const leg = MAT.black;
			for (let n = 0; n < 3; n++) for (const side of [-1, 1]) {
				const z = -0.14 + n * 0.14;
				limb(g, [side * 0.12, 0.12, z], [side * 0.3, 0.14, z - 0.04], 0.018, leg);
				limb(g, [side * 0.3, 0.14, z - 0.04], [side * 0.36, 0.0, z + 0.02], 0.016, leg);
			}
			const body = mesh(SPH(0.2, 20), mat, g, 0, 0.13, 0);
			body.scale.set(0.95, 0.55, 1.45);
			mesh(SPH(0.095, 14), mat, g, 0, 0.12, 0.3);
			limb(g, [-0.04, 0.16, 0.36], [-0.14, 0.3, 0.56], 0.01, leg);
			limb(g, [0.04, 0.16, 0.36], [0.14, 0.3, 0.56], 0.01, leg);
			for (const [x, z] of [[-0.08, -0.05], [0.07, 0.08], [0.02, -0.18]]) mesh(SPH(0.035, 8), glow, g, x, 0.23, z);
		},
		eel(g, mat, glow) {
			const pts = [];
			for (let n = 0; n <= 10; n++) pts.push(new THREE.Vector3(-0.36 + n * 0.072, 0.09, Math.sin(n * 0.9) * 0.12));
			mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 32, 0.075, 10), mat, g);
			const head = pts[pts.length - 1];
			mesh(SPH(0.1, 14), mat, g, head.x + 0.04, 0.1, head.z);
			mesh(SPH(0.03, 8), glow, g, head.x + 0.07, 0.16, head.z + 0.05);
			for (let n = 1; n < 10; n += 2) mesh(SPH(0.028, 6), glow, g, pts[n].x, 0.16, pts[n].z);
		},
		shroom(g, mat, glow) {
			mesh(CYL(0.08, 0.11, 0.26, 14), MAT.cream, g, 0, 0.13, 0);
			const cap = mesh(new THREE.SphereGeometry(0.27, 22, 10, 0, Math.PI * 2, 0, Math.PI / 2), mat, g, 0, 0.22, 0);
			cap.scale.set(1, 0.85, 1);
			for (const [x, y, z] of [[-0.12, 0.38, 0.08], [0.1, 0.4, -0.06], [0.04, 0.33, 0.18], [-0.04, 0.42, -0.14]]) mesh(SPH(0.04, 8), glow, g, x, y, z);
			mesh(SPH(0.02, 6), MAT.black, g, -0.04, 0.15, 0.09);
			mesh(SPH(0.02, 6), MAT.black, g, 0.04, 0.15, 0.09);
		},
		ooze(g, mat, glow) {
			const jelly = mat.clone();
			jelly.transparent = true;
			jelly.opacity = 0.82;
			jelly.emissive = new THREE.Color(0x4a8a10);
			jelly.emissiveIntensity = 0.4;
			jelly.roughness = 0.08;
			const cube = mesh(BOX(0.44, 0.4, 0.44), jelly, g, 0, 0.2, 0);
			cube.userData.wobble = true;
			for (const [x, y, z] of [[0.08, 0.14, 0.05], [-0.1, 0.26, -0.06], [0.02, 0.3, 0.1]]) mesh(SPH(0.04, 8), glow, g, x, y, z);
			mesh(SPH(0.03, 8), MAT.black, g, -0.09, 0.27, 0.22);
			mesh(SPH(0.03, 8), MAT.black, g, 0.09, 0.27, 0.22);
		},
		eye(g, mat) {
			mesh(SPH(0.24, 24), mat, g, 0, 0.24, 0);
			const iris = mesh(new THREE.CircleGeometry(0.11, 24), std(0xff2d8f, 0.3, 0, { emissive: 0xff2d8f, emissiveIntensity: 0.4 }), g, 0, 0.24, 0);
			iris.position.addScaledVector(TOWARD, 0.235);
			faceCam(iris);
			const pupil = mesh(new THREE.CircleGeometry(0.05, 20), MAT.black, g, 0, 0.24, 0);
			pupil.position.addScaledVector(TOWARD, 0.238);
			faceCam(pupil);
		},
		tentacle(g, mat) {
			const pts = [];
			for (let n = 0; n <= 16; n++) {
				const a = n * 0.42, r = 0.3 - n * 0.016;
				pts.push(new THREE.Vector3(Math.cos(a) * r, 0.08 + n * 0.012, Math.sin(a) * r));
			}
			const curve = new THREE.CatmullRomCurve3(pts);
			const geo = new THREE.TubeGeometry(curve, 48, 0.075, 10);
			// (taper it: thinner towards the tip)
			const pos = geo.attributes.position;
			const tmp = new THREE.Vector3();
			for (let i = 0; i < pos.count; i++) {
				const k = Math.floor(i / 11) / 48;
				const c = curve.getPointAt(Math.min(1, k));
				tmp.fromBufferAttribute(pos, i).sub(c).multiplyScalar(1 - k * 0.75).add(c);
				pos.setXYZ(i, tmp.x, tmp.y, tmp.z);
			}
			geo.computeVertexNormals();
			mesh(geo, mat, g);
			for (let n = 1; n < 14; n += 2) mesh(SPH(0.026, 6), MAT.white, g, pts[n].x * 0.8, pts[n].y + 0.06, pts[n].z * 0.8);
		},
	};

	const itemCache = new Map();
	const keyOf = (item) => item.ing + ':' + item.steps.join(',') + (item.burnt ? ':burnt' : '');
	// A food item: its sprite (raw, cut into sticks, fried in a cone, or burnt), tinted golden if
	// it's fried whole, cyan if warped; salt as glinting specks over it
	function buildItem(item) {
		const has = (k) => item.steps.includes(k);
		const root = new THREE.Group(), inner = new THREE.Group();
		root.add(inner);
		const ingK = { spud: 0, mutato: 1, slop: 2 }[item.ing] ?? 0, chop = has('chop') && item.ing !== 'slop', fried = has('fry');
		const idx = item.burnt ? 7 : chop ? (fried ? 5 + Math.min(ingK, 1) : 3 + Math.min(ingK, 1)) : ingK;
		const tintC = item.burnt ? null : has('warp') ? '#a8f0ff' : fried && !chop ? '#e8b060' : null;
		inner.add(propSprite('food', idx, chop && fried ? 0.62 : 0.45, tintC));
		if (has('salt') && !item.burnt) for (let n = 0; n < 12; n++) mesh(SPH(0.016, 4), glowMat(0xeaffd8, 1.8), root, (Math.random() - 0.5) * 0.3, 0.3 + Math.random() * 0.25, 0.12);
		root.userData = { warp: false, burnt: item.burnt };
		return root;
	}
	function buildItem3D(item) {   // (the 3D food: dormant)
		const has = (k) => item.steps.includes(k);
		const ing = INGS[item.ing];
		let colour = new THREE.Color(ing.colour);
		if (has('fry')) colour.lerp(new THREE.Color(0xc8892b), 0.65);
		if (has('grill')) colour.lerp(new THREE.Color(0x4a2410), 0.35);
		if (has('cryo')) colour.lerp(new THREE.Color(0xbfe8ff), 0.45);
		if (item.burnt) colour = new THREE.Color(0x120e0c);
		const mat = std(colour, has('cryo') || has('fry') ? 0.25 : 0.45, 0.05);
		mat.emissive.copy(colour).lerp(new THREE.Color(0xffffff), 0.15);   // (a faint glow of its own colour, so food reads in the dark)
		mat.emissiveIntensity = 0.35;
		if (has('inject')) { mat.emissive.set(0xb03aff); mat.emissiveIntensity = 0.45; }
		if (has('warp')) { mat.emissive.set(0x1ad8ff); mat.emissiveIntensity = 0.55; }
		if (item.burnt) { mat.emissive.set(0x3a1000); mat.emissiveIntensity = 0.4; mat.roughness = 0.95; }
		const glow = glowMat(item.burnt ? 0x2a1a10 : ing.glow, 1.8);
		const root = new THREE.Group();
		const inner = new THREE.Group();
		root.add(inner);
		if (has('chop')) {
			// chips: a heap of sticks, or once they're fried, a bundle stood up in a paper cone
			const rnd = seeded(item.ing.length * 13 + item.steps.length);
			const fried = has('fry');
			if (fried) {
				mesh(CYL(0.2, 0.13, 0.3, 24, true), std(0xd8263a, 0.5, 0, { side: THREE.DoubleSide }), inner, 0, 0.15, 0);
				mesh(new THREE.TorusGeometry(0.2, 0.012, 6, 24), std(0xf4f0e6, 0.5, 0), inner, 0, 0.3, 0).rotation.x = Math.PI / 2;
			}
			for (let n = 0; n < 11; n++) {
				const stick = mesh(BOX(0.055, 0.055, 0.36), mat, inner, 0, 0, 0);
				if (fried) { stick.position.set((rnd() - 0.5) * 0.2, 0.32 + rnd() * 0.08, (rnd() - 0.5) * 0.16); stick.rotation.set(Math.PI / 2 + (rnd() - 0.5) * 0.5, 0, (rnd() - 0.5) * 0.5); }
				else { stick.position.set((rnd() - 0.5) * 0.3, 0.04 + (n % 3) * 0.05, (rnd() - 0.5) * 0.25); stick.rotation.set(0, rnd() * Math.PI, 0); }
			}
		} else {
			const g = new THREE.Group();
			ING_3D[item.ing](g, mat, glow);
			inner.add(g);
		}
		if (has('salt') && !item.burnt) for (let n = 0; n < 16; n++) mesh(SPH(0.014, 6), glowMat(0xeaffd8, 1.8), root, (Math.random() - 0.5) * 0.3, 0.3 + Math.random() * 0.2, (Math.random() - 0.5) * 0.25);
		if (has('grill') && !item.burnt) for (let n = -1; n <= 1; n++) {
			const st = mesh(BOX(0.5, 0.015, 0.035), MAT.black, inner, 0, item.ing === 'eye' ? 0.47 : 0.27, n * 0.12);
			st.rotation.y = 0.5;
		}
		if (has('stir')) {
			mesh(CYL(0.44, 0.3, 0.22, 24, true), std(0x5a6360, 0.35, 0.7, { side: THREE.DoubleSide }), root, 0, 0.11, 0);
			mesh(CYL(0.3, 0.3, 0.02, 24), std(0x5a6360, 0.35, 0.7), root, 0, 0.01, 0);
			const s = mesh(new THREE.CircleGeometry(0.41, 24), std(0x5aa82a, 0.15, 0, { emissive: 0x6aff2a, emissiveIntensity: 0.4 }), root, 0, 0.18, 0);
			s.rotation.x = -Math.PI / 2;
			inner.position.y = 0.1;
			inner.scale.setScalar(0.8);
		}
		if (has('press')) {
			inner.scale.multiplyScalar(0.6);
			const cage = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(0.52, 0.52, 0.52)), new THREE.LineBasicMaterial({ color: new THREE.Color(0xe9ff4a).multiplyScalar(2) }));
			cage.position.y = 0.26;
			root.add(cage);
		}
		if (has('inject') && !item.burnt) {
			mesh(SPH(0.09, 14), MAT.white, root, 0.17, 0.36, 0.06);
			mesh(SPH(0.045, 10), glowMat(0xd04dff, 1.6), root, 0.17, 0.36, 0.06).position.addScaledVector(TOWARD, 0.07);
		}
		if (has('cryo')) {
			mesh(BOX(0.66, 0.56, 0.66), std(0xcff0ff, 0.05, 0.1, { transparent: true, opacity: 0.38, depthWrite: false }), root, 0, 0.28, 0);
			const edge = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(0.66, 0.56, 0.66)), new THREE.LineBasicMaterial({ color: new THREE.Color(0xdff6ff).multiplyScalar(1.6) }));
			edge.position.y = 0.28;
			root.add(edge);
		}
		if (has('fry') && !item.burnt) for (let n = 0; n < 7; n++) mesh(SPH(0.025, 6), std(0xe8b04a, 0.6, 0), root, Math.cos(n * 2.1) * 0.28, 0.02, Math.sin(n * 2.7) * 0.25);
		root.userData = { warp: has('warp'), burnt: item.burnt };   // (its first child is the food itself)
		return shadows(root);
	}
	function itemView(item) {
		const key = keyOf(item);
		if (!itemCache.has(key)) itemCache.set(key, buildItem(item));
		const v = itemCache.get(key).clone();
		v.userData = Object.assign({}, itemCache.get(key).userData, { key });
		return v;
	}
	// keep a holder's item on show: holder.view follows holder's item; views not touched this frame go
	const itemsLive = new Set();
	const itemsShown = new Set();   // (every held item's view on show: swept each frame)
	function syncItem(holder, item, parent, x, y, z, s) {
		const key = item ? keyOf(item) : '';
		if (holder.view && (holder.viewKey !== key || holder.view.parent !== parent)) { holder.view.removeFromParent(); itemsShown.delete(holder.view); holder.view = null; }
		holder.viewKey = key;
		if (!item) return null;
		if (!holder.view) { holder.view = itemView(item); parent.add(holder.view); itemsShown.add(holder.view); }
		holder.view.position.set(x, y, z);
		holder.view.scale.setScalar(s || 1);
		itemsLive.add(holder.view);
		return holder.view;
	}

	/* ---------- 3D: the mutants ---------- */

	// Moulded shapes, not balls: bodies turned on a lathe from a smooth profile,
	// surfaces pushed and pulled into lumps, limbs as tapering tubes, eyes under
	// lids, mouths cut out as bevelled slabs.

	// (vertices that share a place share a normal: no creases at seams and poles)
	function smoothSeams(geo) {
		const pos = geo.attributes.position, nor = geo.attributes.normal;
		const at = new Map();
		for (let i = 0; i < pos.count; i++) {
			const key = Math.round(pos.getX(i) * 1e4) + ',' + Math.round(pos.getY(i) * 1e4) + ',' + Math.round(pos.getZ(i) * 1e4);
			if (!at.has(key)) at.set(key, []);
			at.get(key).push(i);
		}
		const n = new THREE.Vector3(), s = new THREE.Vector3();
		for (const list of at.values()) {
			if (list.length < 2) continue;
			s.set(0, 0, 0);
			for (const i of list) s.add(n.fromBufferAttribute(nor, i));
			s.normalize();
			for (const i of list) nor.setXYZ(i, s.x, s.y, s.z);
		}
		nor.needsUpdate = true;
		return geo;
	}
	// a body turned on a lathe: a smooth curve through [radius, height] points, bottom to top
	function lathe(prof, seg = 44, n = 48) {
		const nReq = n;
		seg = Math.min(seg, LOW.ring); n = Math.min(n, LOW.rows);   // (low poly: the user asked)
		const pts = new THREE.SplineCurve(prof.map(([r, y]) => new THREE.Vector2(r, y))).getPoints(n);
		for (const p of pts) p.x = Math.max(0, p.x);
		pts[0].x = Math.max(0, prof[0][0]);
		pts[pts.length - 1].x = Math.max(0, prof[prof.length - 1][0]);
		const geo = new THREE.LatheGeometry(pts, seg);
		geo.pts = pts;
		geo.nReq = nReq;
		return smoothSeams(geo);
	}
	// a point on a lathed body's surface (profile point i, turned to angle a), and its outward normal
	function onLathe(geo, i, a) {
		const p = geo.pts;
		i = Math.round(i * (p.length - 1) / (geo.nReq || p.length - 1));   // (asked for in the profile's full count; it's fewer now)
		const q = p[i], t0 = p[Math.max(0, i - 1)], t1 = p[Math.min(p.length - 1, i + 1)];
		const dr = t1.x - t0.x, dy = t1.y - t0.y, l = Math.hypot(dr, dy) || 1;
		return {
			pos: new THREE.Vector3(Math.sin(a) * q.x, q.y, Math.cos(a) * q.x),
			normal: new THREE.Vector3(Math.sin(a) * dy / l, -dr / l, Math.cos(a) * dy / l).normalize(),
		};
	}
	// push a surface in and out along its normals: fn(position, normal) → distance
	function sculpt(geo, fn) {
		const pos = geo.attributes.position, nor = geo.attributes.normal;
		const v = new THREE.Vector3(), n = new THREE.Vector3();
		for (let i = 0; i < pos.count; i++) {
			v.fromBufferAttribute(pos, i);
			n.fromBufferAttribute(nor, i);
			v.addScaledVector(n, fn(v, n));
			pos.setXYZ(i, v.x, v.y, v.z);
		}
		geo.computeVertexNormals();
		return smoothSeams(geo);
	}
	// a tapering tube through points: tentacles, arms, beaks
	function tube(parent, pts, r0, r1, mat, rs = 12, ts = 28) {
		rs = Math.min(rs, LOW.tubeR); ts = Math.min(ts, LOW.tubeL);
		const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(p[0], p[1], p[2])));
		const geo = new THREE.TubeGeometry(curve, ts, 1, rs, false);
		const pos = geo.attributes.position, c = new THREE.Vector3(), v = new THREE.Vector3();
		for (let i = 0; i <= ts; i++) {
			curve.getPointAt(i / ts, c);
			const u = i / ts, r = lerp(r0, r1, u) * (u < 0.08 ? 0.75 + u / 0.08 * 0.25 : 1);
			for (let j = 0; j <= rs; j++) {
				const k = i * (rs + 1) + j;
				v.fromBufferAttribute(pos, k).sub(c).multiplyScalar(r).add(c);
				pos.setXYZ(k, v.x, v.y, v.z);
			}
		}
		geo.computeVertexNormals();
		const m = mesh(smoothSeams(geo), mat, parent);
		const end = curve.getPointAt(1);
		mesh(SPH(r1, 12), mat, parent, end.x, end.y, end.z);   // (its rounded tip)
		return m;
	}
	// a low moulded dome sitting on a surface: pustules, spots, studs
	function blister(parent, pos, normal, r, mat, tall = 0.5) {
		const m = mesh(lathe([[0, -r * 0.2], [r, -r * 0.1], [r * 0.85, r * tall * 0.6], [0, r * tall]], 20, 16), mat, parent, pos.x, pos.y, pos.z);
		m.quaternion.setFromUnitVectors(_up, normal);
		return m;
	}
	// a flat shape, bevelled into a moulded slab
	function slab(shape, depth, bevel, mat, parent) {
		const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel * 0.8, bevelSegments: 3, curveSegments: 20 });
		geo.translate(0, 0, -depth / 2);
		return mesh(geo, mat, parent);
	}
	// a mouth: a crescent, smiling (or frowning), set into the face
	// A mouth: the dark inside, a hint of teeth along the top, and lips round it (fuller
	// below) in the skin, flushed; the whole of it works when they talk.
	function grin(parent, x, y, z, w, h, frown, mat) {
		const mouth = new THREE.Group();
		mouth.position.set(x, y, z);
		if (frown) mouth.rotation.z = Math.PI;
		parent.add(mouth);
		const s = new THREE.Shape();
		s.moveTo(-w / 2, 0);
		s.quadraticCurveTo(0, -h * 2, w / 2, 0);
		s.quadraticCurveTo(0, -h * 0.5, -w / 2, 0);
		slab(s, 0.02, Math.min(0.03, w * 0.08), mat || MOUTH, mouth);
		const q = (y0, cy, n = 14) => Array.from({ length: n + 1 }, (_, i) => { const t = i / n, x0 = -w / 2 + w * t; return [x0 * 1.04, (1 - t) * (1 - t) * 0 + 2 * (1 - t) * t * cy + t * t * 0 + y0, 0.012 - Math.abs(t - 0.5) * 0.02]; });
		const lipMat = partSink ? partSink.lip : MOUTH;
		if (partSink) {
			tube(mouth, q(0.004, -h * 0.5), Math.max(0.007, h * 0.28), Math.max(0.005, h * 0.2), lipMat, 8, 18);   // (the upper lip)
			tube(mouth, q(-0.004, -h * 2.15), Math.max(0.009, h * 0.36), Math.max(0.005, h * 0.22), lipMat, 8, 18);   // (the lower, fuller)
			for (let k = -2; k <= 2; k++) mesh(BOX(w * 0.1, h * 0.35, 0.01), TEETH, mouth, k * w * 0.11, -h * 0.55 - Math.abs(k) * h * 0.12, 0.006);
		}
		if (partSink) partSink.mouths.push(mouth);   // (building a mutant: it talks with this)
		return mouth;
	}
	const TEETH = std(0xf2ead2, 0.3, 0, { clearcoat: 0.6 });
	const NOSTRIL = std(0x2a0e12, 0.7, 0);
	// a mouth's inside: dark, wet, a little red
	const MOUTH = std(0x2a0a14, 0.25, 0, { clearcoat: 1, clearcoatRoughness: 0.1 });
	let partSink = null;   // (while a mutant is built: where its eyes and mouths are listed)
	// An eye: a wet white ball, a coloured iris and a pupil that turn together to look at
	// things (eye.look), a glint, and lids in the skin (droop: how heavy the upper lid hangs),
	// the upper one blinking (eye.lid). The whites glow a little, to read white in the dim kitchen.
	const EYE_WHITE = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.3, emissive: 0xfff4ee, emissiveIntensity: 0.45, clearcoat: 1, clearcoatRoughness: 0.02 });
	const irisMats = {};
	const irisMat = (hex) => irisMats[hex] || (irisMats[hex] = new THREE.MeshPhysicalMaterial({ color: hex, roughness: 0.35, emissive: hex, emissiveIntensity: 0.35, clearcoat: 1, clearcoatRoughness: 0.02 }));
	const PUPIL = new THREE.MeshPhysicalMaterial({ color: 0x050308, roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0 });
	const cap = (r, ang) => { const gm = new THREE.SphereGeometry(r, 28, 10, 0, Math.PI * 2, 0, ang); gm.rotateX(Math.PI / 2); return gm; };   // (a cap of a sphere, facing +z)
	function eyeBall(g, x, y, z, r, lid, droop = 0.25) {
		const eg = new THREE.Group();
		eg.position.set(x, y, z);
		g.add(eg);
		mesh(SPH(r, 24), EYE_WHITE, eg);
		const look = new THREE.Group();
		eg.add(look);
		mesh(cap(r * 1.004, 0.62), irisMat(partSink ? partSink.iris : '#ffb21f'), look);
		mesh(cap(r * 1.008, 0.27), PUPIL, look);
		mesh(SPH(r * 0.13, 8), MAT.white, look, r * 0.3, r * 0.32, r * 0.93);   // (the glint)
		const eye = { look, lid: null, open: 0, droop };
		if (lid) {
			const up = new THREE.Group();
			eg.add(up);
			mesh(new THREE.SphereGeometry(r * 1.12, 28, 12, 0, Math.PI * 2, 0, Math.PI * 0.5), lid, up);
			eye.lid = up;
			eye.open = -0.55 + droop * 0.7;   // (the lid's angle, open: tipped back, showing the eye)
			up.rotation.x = eye.open;
			const low = mesh(new THREE.SphereGeometry(r * 1.1, 28, 8, 0, Math.PI * 2, Math.PI * 0.74, Math.PI * 0.26), lid, eg);
			low.rotation.x = -0.35;
		}
		if (partSink) partSink.eyes.push(eye);
		return look;
	}
	// a smooth little noise for lumps: sines at odd angles
	const lumpy = (p, k = 1) => (Math.sin(p.x * 4.1 * k + 1.3) * Math.sin(p.y * 3.7 * k + 0.4) + Math.sin(p.z * 5.3 * k + p.x * 2.1 * k) * 0.6 + Math.sin(p.y * 7.9 * k + p.z * 3.3 * k) * 0.3);

	// Mutant humans. They share a body: a torso in their clothes, shoulders and arms with
	// hands resting forward, a neck, and a head sculpted with a brow, cheekbones, sockets
	// and a chin, a nose and ears. Then each kind mutates it.
	const CLOTH = (hex, rough = 0.75) => std(hex, rough, 0);
	const BUTTON = std(0xe8dcc0, 0.3, 0.1, { clearcoat: 0.8 });
	// a human head: o = { w (width), long (taller), lumps, sockets (false: no eye sockets), nose, ears }
	function humanHead(parent, skin, o = {}) {
		const w = o.w || 1, long = o.long || 1;
		const gauss = (a, s) => Math.exp(-(a * a) / (s * s));
		const geo = sculpt(lathe([[0, -0.32], [0.13, -0.3], [0.2, -0.22], [0.24, -0.08], [0.26, 0.08], [0.24, 0.22], [0.16, 0.32], [0, 0.35]], 48, 40), (p, n) => {
			const front = Math.pow(Math.max(0, n.z), 1.5), ax = Math.abs(p.x);
			let d = 0.026 * gauss(p.y - 0.085, 0.03) * gauss(p.x, 0.16) * front;   // (the brow)
			d += 0.022 * gauss(ax - 0.13, 0.05) * gauss(p.y + 0.05, 0.05) * front;   // (cheekbones)
			if (o.sockets !== false) d -= 0.03 * gauss(ax - 0.085, 0.045) * gauss(p.y - 0.02, 0.04) * front;   // (eye sockets)
			d += 0.02 * gauss(p.y + 0.27, 0.05) * gauss(p.x, 0.07) * front;   // (the chin)
			d -= 0.015 * gauss(ax - 0.2, 0.06) * gauss(p.y + 0.18, 0.08);   // (the jaw's hollow)
			d -= 0.008 * gauss(ax - 0.06 - (p.y + 0.1) * -0.35, 0.012) * gauss(p.y + 0.12, 0.06) * front;   // (the folds from nose to mouth)
			d += 0.01 * gauss(p.y + 0.215, 0.025) * gauss(p.x, 0.05) * front;   // (the dip and swell under the lip)
			d -= 0.008 * gauss(ax - 0.215, 0.03) * gauss(p.y - 0.1, 0.06);   // (the temples)
			if (o.lumps) d += lumpy(p, 3) * 0.012 * o.lumps;
			return d;
		});
		const h = mesh(geo, skin, parent);
		h.scale.set(0.9 * w, long, 1);
		if (o.nose !== false) {
			const nose = mesh(superBox(0.055, 0.11, 0.075, 0.55, 0.35, 0.5, 24), skin, parent, 0, -0.06, 0.245);
			nose.rotation.x = -0.28;
			for (const s of [-1, 1]) mesh(SPH(0.0095, 8), NOSTRIL, parent, s * 0.016, -0.108, 0.268).scale.set(1.3, 0.7, 1);   // (nostrils)
			for (const s of [-1, 1]) mesh(SPH(0.02, 12), skin, parent, s * 0.03, -0.098, 0.252);   // (the wings of the nose)
		}
		if (o.ears !== false) for (const s of [-1, 1]) {
			const ear = mesh(superBox(0.035, 0.11, 0.075, 0.6, 0.5, 0.5, 20), skin, parent, s * 0.235 * w, 0, -0.01);
			ear.rotation.y = s * 0.35;
			const inner = mesh(superBox(0.012, 0.07, 0.04, 0.6, 0.5, 0.5, 14), NOSTRIL, parent, s * (0.235 * w + 0.016), 0.005, 0.0);
			inner.rotation.y = s * 0.35;
		}
		// the eyebrows: arched strokes of hair over the eyes (one across for a single eye)
		if (o.brows !== false && partSink) {
			const hair = partSink.hairMat;
			const sides = o.unibrow ? [0] : [-1, 1];
			for (const s of sides) {
				const b = new THREE.Group();
				b.position.set(s * 0.088, 0.105, 0.232);
				parent.add(b);
				const span = o.unibrow ? 0.14 : 0.06;
				tube(b, [[-span, -0.008, -0.01], [-span * 0.3, 0.006, 0.004], [span * 0.4, 0.006, 0.004], [span, -0.01, -0.012]], 0.012, 0.007, hair, 8, 14);
				b.userData.side = s || 1;
				partSink.brows.push({ g: b, side: s, y: b.position.y });
			}
		}
		return h;
	}
	// a body: the torso in its clothes (shoulder width, belly), a neck, two arms with hands
	// resting forward (sleeves in the cloth unless bare). Returns the shoulder points.
	function humanBody(g, skin, cloth, o = {}) {
		const sh = o.shoulders || 0.4, belly = o.belly || 0;
		const gauss = (a, sd) => Math.exp(-(a * a) / (sd * sd));
		const torso = mesh(sculpt(lathe([[0, 0.35], [0.34, 0.37], [0.36 + belly * 0.5, 0.7], [0.33 + belly * 0.3, 0.92], [0.36 + belly * 0.2, 1.1], [sh + 0.02, 1.3], [sh - 0.04, 1.45], [0.15, 1.55], [0, 1.56]], 44, 40),
			(p, n) => {
				const front = Math.max(0, n.z), back = Math.max(0, -n.z), ax = Math.abs(p.x);
				let d = belly * 0.12 * gauss(p.y - 0.8, 0.2) * front;
				if (!o.bare || belly < 0.5) d += 0.03 * gauss(ax - 0.14, 0.08) * gauss(p.y - 1.24, 0.08) * front;   // (the chest)
				d += 0.02 * gauss(ax - 0.15, 0.08) * gauss(p.y - 1.28, 0.1) * back;   // (shoulder blades)
				d -= 0.012 * gauss(p.x, 0.02) * gauss(p.y - 1.25, 0.12) * back;   // (the spine)
				if (!o.bare) d += lumpy(p, 5) * 0.004;   // (the cloth's creases)
				return d;
			}), cloth, g);
		torso.scale.z = 0.66;
		// the neck, set into the shoulders; a collar round it in the cloth
		mesh(lathe([[0.125, 0], [0.11, 0.08], [0.098, 0.18], [0.1, 0.25]], 24, 10), skin, g, 0, 1.5, 0.01);
		if (!o.bare) {
			const collar = mesh(new THREE.TorusGeometry(0.125, 0.026, 10, 28), cloth, g, 0, 1.54, 0.01);
			collar.rotation.x = Math.PI / 2 - 0.15;
			collar.scale.set(1, 0.85, 1);
		}
		// buttons down the front (on the slimmer ones)
		if (!o.bare && belly < 0.3 && o.buttons !== false) for (let k = 0; k < 4; k++) {
			const b = mesh(CYL(0.016, 0.016, 0.012, 12), BUTTON, g, 0, 1.18 - k * 0.15, 0.238 + (k > 1 ? -0.008 : 0));
			b.rotation.x = Math.PI / 2;
		}
		if (o.arms !== false) for (const s of [-1, 1]) {
			const sleeve = o.bare ? skin : cloth;
			// a round shoulder, the upper arm, the forearm out toward the counter, a cuff
			mesh(SPH(0.11, 20), sleeve, g, s * (sh - 0.04), 1.38, 0).scale.set(1, 0.85, 0.95);
			tube(g, [[s * (sh - 0.02), 1.4, 0], [s * (sh + 0.1), 1.12, 0.06], [s * (sh + 0.1), 1.0, 0.16]], 0.088, 0.072, sleeve, 14, 20);
			const fore = o.bareForearm || o.bare ? skin : sleeve;
			tube(g, [[s * (sh + 0.1), 1.0, 0.16], [s * (sh - 0.02), 0.95, 0.32], [s * (sh - 0.1), 0.94, 0.44]], 0.068, 0.055, fore, 14, 18);
			if (!o.bare && !o.bareForearm) { const cuff = mesh(new THREE.TorusGeometry(0.056, 0.012, 8, 20), sleeve, g, s * (sh - 0.1), 0.94, 0.44); cuff.lookAt(g.localToWorld(new THREE.Vector3(s * (sh - 0.2), 0.94, 0.56))); }
			// the hand: a palm resting on the counter's edge, four fingers curled over it, a thumb
			const hand = new THREE.Group();
			hand.position.set(s * (sh - 0.12), 0.925, 0.49);
			hand.rotation.y = -s * 0.3;
			g.add(hand);
			mesh(superBox(0.09, 0.034, 0.09, 0.5, 0.4, 0.5, 18), skin, hand, 0, 0, 0);
			for (let f = 0; f < 4; f++) {
				const fx = (f - 1.5) * 0.022, lenK = [0.85, 1, 0.95, 0.75][f];
				tube(hand, [[fx, 0.004, 0.035], [fx, 0.004, 0.035 + 0.04 * lenK], [fx, -0.012, 0.035 + 0.062 * lenK], [fx, -0.034, 0.035 + 0.07 * lenK]], 0.0115, 0.0085, skin, 8, 12);
			}
			tube(hand, [[-s * 0.04, 0, 0.0], [-s * 0.065, 0.004, 0.03], [-s * 0.072, -0.004, 0.06]], 0.013, 0.009, skin, 8, 10);
		}
		return torso;
	}
	// a shirt collar and tie down the chest
	function shirtAndTie(g, tieHex, y = 1.3) {
		const shirt = new THREE.Shape();
		shirt.moveTo(-0.13, 0.22); shirt.lineTo(0.13, 0.22); shirt.lineTo(0, -0.2); shirt.lineTo(-0.13, 0.22);
		const s1 = slab(shirt, 0.02, 0.015, CLOTH(0xf0ece4, 0.6), g);
		s1.position.set(0, y, 0.235);
		s1.rotation.x = -0.18;
		if (!tieHex) return;
		const tie = new THREE.Shape();
		tie.moveTo(-0.03, 0.2); tie.lineTo(0.03, 0.2); tie.lineTo(0.055, -0.12); tie.lineTo(0, -0.2); tie.lineTo(-0.055, -0.12); tie.lineTo(-0.03, 0.2);
		const t1 = slab(tie, 0.02, 0.012, std(tieHex, 0.45, 0), g);
		t1.position.set(0, y - 0.02, 0.255);
		t1.rotation.x = -0.18;
	}
	const topHat = (parent, felt, band, x, y, z, k = 1) => {
		const hat = new THREE.Group();
		hat.position.set(x, y, z);
		hat.scale.setScalar(k);
		parent.add(hat);
		mesh(lathe([[0, -0.01], [0.32, -0.01], [0.34, 0.02], [0.2, 0.035], [0.19, 0.18], [0.2, 0.36], [0.19, 0.4], [0, 0.4]]), felt, hat);
		mesh(CYL(0.197, 0.192, 0.06, 32), band, hat, 0, 0.07, 0);
		return hat;
	};

	// a head of its own (an animal's, a thing's) in a group on the neck
	function animalHead(g, y, z) { const h = new THREE.Group(); h.position.set(0, y, z); g.add(h); return h; }
	const MUTANT_3D = {
		// Blobbo & Blobba: conjoined twins, one great lumpy body, a bald head each, glowing boils
		blob(g, skin, m) {
			const body = humanBody(g, skin, skin, { shoulders: 0.5, belly: 0.9, bare: true });
			body.material = skin;
			const vestMat = CLOTH(0x4a3a6a);
			for (const s of [-1, 1]) {   // (a tiny vest that can't close: a panel each side)
				const vest = new THREE.Shape();
				vest.moveTo(s * 0.1, 0.3); vest.lineTo(s * 0.34, 0.3); vest.lineTo(s * 0.36, -0.25); vest.lineTo(s * 0.12, -0.3); vest.lineTo(s * 0.1, 0.3);
				const v = slab(vest, 0.03, 0.015, vestMat, g);
				v.position.set(0, 1.08, 0.3);
				v.rotation.x = -0.2;
			}
			m.heads = [];
			for (const x of [-0.27, 0.27]) {
				const h = new THREE.Group();
				h.position.set(x, 1.75, 0);
				h.rotation.z = x * 0.6;
				g.add(h);
				humanHead(h, skin, { lumps: 1.5, w: 1.05 });
				eyeBall(h, -0.085, 0.02, 0.2, 0.052, skin, x < 0 ? 0.6 : 0.15);
				eyeBall(h, 0.085, 0.02, 0.2, 0.052, skin, x < 0 ? 0.6 : 0.15);
				grin(h, 0, -0.16, 0.235, 0.13, 0.035, x < 0);
				m.heads.push(h);
			}
			const glow = glowMat(0xb8ff6a, 1.5);
			for (const [x, y, r] of [[-0.25, 0.9, 0.05], [0.18, 0.7, 0.04], [0.32, 1.05, 0.035], [-0.05, 1.2, 0.03], [0.05, 0.55, 0.04]]) blister(g, new THREE.Vector3(x, y, 0.36), new THREE.Vector3(x * 0.6, 0, 1).normalize(), r, glow, 0.8);
		},
		// Sir Oculus: a gentleman in a frock coat, one great eye in the middle of his face, a monocle, a moustache, a top hat
		cyclops(g, skin) {
			const coat = CLOTH(0x5a3ab8);
			humanBody(g, skin, coat, { shoulders: 0.38 });
			shirtAndTie(g, 0xc02a2a);
			const head = new THREE.Group();
			head.position.set(0, 1.9, 0.02);
			g.add(head);
			humanHead(head, skin, { sockets: false, long: 1.05, unibrow: true });
			const socket = mesh(SPH(0.12, 24), std(0x2a1020, 0.6, 0), head, 0, 0.03, 0.17);
			socket.scale.set(1, 0.85, 0.5);
			eyeBall(head, 0, 0.03, 0.17, 0.11, skin, 0.45);
			const mono = mesh(new THREE.TorusGeometry(0.135, 0.012, 10, 36), std(0xe9c04a, 0.2, 1), head, 0, 0.03, 0.29);
			faceCam(mono);
			for (const s of [-1, 1]) tube(head, [[0, -0.12, 0.26], [s * 0.06, -0.13, 0.27], [s * 0.12, -0.1, 0.24], [s * 0.15, -0.05, 0.22]], 0.02, 0.006, std(0x2a1a14, 0.6, 0), 8, 14);
			grin(head, 0, -0.19, 0.235, 0.1, 0.025, true);
			topHat(head, std(0x16141e, 0.45, 0.2), std(0x8a1a2a, 0.5, 0), 0.02, 0.3, -0.02, 0.85).rotation.z = -0.12;
		},
		// Gary (a mould): a worker in overalls, half his head lost under a heaving growth of mould, eyes in it
		mold(g, skin) {
			const rnd = seeded(7);
			humanBody(g, skin, CLOTH(0x6a7a3a), { shoulders: 0.4, bareForearm: true });
			const tag = mesh(BOX(0.14, 0.07, 0.015), std(0xf4f0e0, 0.6, 0), g, -0.15, 1.32, 0.245);
			tag.rotation.x = -0.15;
			const head = new THREE.Group();
			head.position.set(0, 1.88, 0.02);
			g.add(head);
			humanHead(head, skin, {});
			eyeBall(head, -0.085, 0.02, 0.2, 0.05, skin, 0.5);
			grin(head, -0.04, -0.16, 0.235, 0.1, 0.025, true);
			// the growth: a lumpy mass over his right side and crown, spreading down onto his shoulder
			const dark = skin.clone();
			dark.color.multiplyScalar(0.55);
			const bumps = [];
			for (let k = 0; k < 9; k++) bumps.push({ c: new THREE.Vector3(0.6 + rnd() * 0.5, rnd() * 1.2 - 0.2, rnd() * 0.8 - 0.2).normalize(), a: 0.08 + rnd() * 0.1, k: 5 + rnd() * 5 });
			const geo = new THREE.SphereGeometry(1, 56, 40);
			const pos = geo.attributes.position, v = new THREE.Vector3();
			for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i); const d = v.clone().normalize(); v.multiplyScalar(0.18 + bumps.reduce((acc, b) => acc + b.a * Math.exp(-(1 - d.dot(b.c)) * b.k), 0) + lumpy(d, 2) * 0.01); pos.setXYZ(i, v.x, v.y, v.z); }
			geo.computeVertexNormals();
			smoothSeams(geo);
			const growth = mesh(geo, dark, head, 0.1, 0.06, 0.0);
			growth.scale.set(1, 1.1, 1);
			const lump2 = mesh(SPH(0.16, 24), dark, g, 0.3, 1.45, 0.02);
			lump2.scale.set(1.2, 0.7, 1);
			for (const [x, y, z, r] of [[0.14, 0.05, 0.2, 0.045], [0.22, 0.17, 0.12, 0.032], [0.08, 0.2, 0.17, 0.028], [0.3, 1.5 - 1.88, 0.12, 0.03]]) eyeBall(head, x, y, z, r, dark, rnd());
			const spore = glowMat(0xe9ff4a, 1.3);
			for (let k = 0; k < 8; k++) { const d = new THREE.Vector3(0.5 + rnd() * 0.6, rnd() - 0.3, 0.4 + rnd() * 0.5).normalize(); blister(head, d.clone().multiplyScalar(0.27).add(new THREE.Vector3(0.1, 0.06, 0)), d, 0.018 + rnd() * 0.015, spore, 0.8); }
		},
		// Executive Pigeon: a businessman whose face has gone bird: a hooked beak, round eyes set wide, feather tufts, an iridescent neck
		pigeon(g, skin, m) {
			const suit = CLOTH(0x2a4ab0);
			humanBody(g, skin, suit, { shoulders: 0.4 });
			shirtAndTie(g, 0xc02a2a);
			mesh(lathe([[0.1, -0.02], [0.15, 0.06], [0.13, 0.16], [0.1, 0.2]], 32, 14), std(0x4ab09a, 0.2, 0.6, { side: THREE.DoubleSide }), g, 0, 1.55, 0.01);
			const head = new THREE.Group();
			head.position.set(0, 1.88, 0.05);
			g.add(head);
			humanHead(head, skin, { nose: false, sockets: false, ears: false, w: 1.05, brows: false });
			eyeBall(head, -0.13, 0.04, 0.17, 0.05, skin, 0.35);
			eyeBall(head, 0.13, 0.04, 0.17, 0.05, skin, 0.35);
			tube(head, [[0, -0.02, 0.22], [0, -0.05, 0.33], [0, -0.12, 0.41]], 0.07, 0.012, std(0xe8a83c, 0.35, 0), 14, 18);
			mesh(superBox(0.09, 0.03, 0.09, 0.5, 0.5, 0.5, 16), std(0xd8933a, 0.4, 0), head, 0, -0.1, 0.27);
			for (let k = 0; k < 5; k++) { const f = mesh(new THREE.ConeGeometry(0.025, 0.12, 8), skin, head, (k - 2) * 0.04, 0.34, -0.02 - Math.abs(k - 2) * 0.02); f.rotation.set(-0.3, 0, (k - 2) * 0.3); }
			m.head = head;
		},
		// Lil' Doomskull: a kid in a hazmat suit, a skull for a face with green fire in the sockets, under a glass dome
		skull(g, skin) {
			const suit = CLOTH(0xff8a1a, 0.55);
			const kid = new THREE.Group();
			kid.scale.setScalar(0.85);
			kid.position.y = 0.15;
			g.add(kid);
			humanBody(kid, skin, suit, { shoulders: 0.34 });
			mesh(BOX(0.18, 0.06, 0.02), std(0x1a1a1a, 0.4, 0), kid, 0, 1.2, 0.235).rotation.x = -0.1;
			for (const x of [-0.06, 0.06]) mesh(SPH(0.018, 8), glowMat(x < 0 ? 0xff4a32 : 0x9dff3a, 2), kid, x, 1.2, 0.25);
			const head = new THREE.Group();
			head.position.set(0, 1.93, 0.02);
			head.scale.setScalar(1.18);
			kid.add(head);
			humanHead(head, skin, { nose: false, ears: false, brows: false });
			const socket = new THREE.Shape();
			socket.absellipse(0, 0, 0.05, 0.042, 0, Math.PI * 2);
			for (const x of [-0.085, 0.085]) {
				const s = slab(socket, 0.02, 0.012, std(0x0a0608, 0.6, 0), head);
				s.position.set(x, 0.02, 0.215);
				s.rotation.y = x * 2.2;
				blister(head, new THREE.Vector3(x, 0.02, 0.235), new THREE.Vector3(0, 0, 1), 0.018, glowMat(0x9dff3a, 2.4), 0.9);
			}
			const nose = new THREE.Shape();
			nose.moveTo(0, 0.025); nose.lineTo(0.022, -0.022); nose.lineTo(-0.022, -0.022); nose.lineTo(0, 0.025);
			slab(nose, 0.01, 0.008, std(0x0a0608, 0.6, 0), head).position.set(0, -0.07, 0.245);
			for (let n = -3; n <= 3; n++) mesh(BOX(0.026, 0.04, 0.02), MAT.white, head, n * 0.028, -0.16, 0.23 - Math.abs(n) * 0.008);
			mesh(lathe([[0.3, -0.05], [0.36, 0.1], [0.36, 0.3], [0.24, 0.5], [0, 0.56]], 40, 32), MAT.glass, head, 0, -0.06, 0);
			mesh(CYL(0.31, 0.32, 0.05, 32), MAT.steel, head, 0, -0.33, 0);
		},
		// Mrs. Tentacles: a lady in a frock and pearls, her hair in curlers, tentacles for arms and a beard of them at her chin
		squid(g, skin, m) {
			const dress = CLOTH(0xd04a8a, 0.7);
			humanBody(g, skin, dress, { shoulders: 0.36, arms: false });
			for (let k = 0; k < 9; k++) { const a = (k - 4) * 0.22; mesh(SPH(0.022, 10), std(0xfff8f0, 0.15, 0.1, { clearcoat: 1 }), g, Math.sin(a) * 0.14, 1.5 - Math.cos(a) * 0.07 + 0.07, 0.12 + Math.cos(a) * 0.03); }
			m.arms = [];
			for (const s of [-1, 1]) for (let j = 0; j < 2; j++) {
				const arm = new THREE.Group();
				arm.position.set(s * 0.36, 1.36 - j * 0.12, 0.02);
				g.add(arm);
				tube(arm, [[0, 0, 0], [s * 0.12, -0.15, 0.08], [s * 0.1, -0.38, 0.22], [s * 0.0, -0.45, 0.4], [-s * 0.06, -0.38, 0.5]], 0.075 - j * 0.015, 0.016, skin, 12, 32);
				m.arms.push(arm);
			}
			const head = new THREE.Group();
			head.position.set(0, 1.88, 0.02);
			g.add(head);
			humanHead(head, skin, {});
			eyeBall(head, -0.085, 0.02, 0.2, 0.055, skin, 0.55);
			eyeBall(head, 0.085, 0.02, 0.2, 0.055, skin, 0.55);
			grin(head, 0, -0.14, 0.24, 0.11, 0.03, false, std(0xc02a6a, 0.35, 0, { clearcoat: 1 }));
			for (let k = -2; k <= 2; k++) tube(head, [[k * 0.035, -0.2, 0.2], [k * 0.04, -0.3, 0.22], [k * 0.05, -0.4, 0.2], [k * 0.07, -0.44, 0.24]], 0.022, 0.006, skin, 8, 16);
			const curler = std(0x7ad8ff, 0.4, 0.1);
			for (const [x, y, z] of [[-0.14, 0.3, 0.02], [0, 0.35, -0.02], [0.14, 0.3, 0.02], [-0.08, 0.28, -0.16], [0.08, 0.28, -0.16]]) { const c = mesh(CYL(0.045, 0.045, 0.12, 18), curler, head, x, y, z); c.rotation.z = Math.PI / 2; }
		},
		// Dude Shroom: a surfer in a loud shirt, a great mushroom cap growing out of his head, shades, a lazy grin
		fungus(g, skin) {
			humanBody(g, skin, CLOTH(0xff7a1a, 0.7), { shoulders: 0.4, bareForearm: true });
			for (const [x, y] of [[-0.2, 1.2], [0.15, 1.0], [0.25, 1.35], [-0.1, 0.8], [0.05, 1.3]]) { const f = mesh(superBox(0.08, 0.08, 0.02, 0.5, 0.5, 0.5, 12), std(0x2ae8ff, 0.6, 0), g, x, y, 0.3); f.rotation.z = x * 3; }
			const head = new THREE.Group();
			head.position.set(0, 1.86, 0.02);
			g.add(head);
			humanHead(head, skin, {});
			const capGeo = sculpt(lathe([[0.18, 0.18], [0.4, 0.17], [0.6, 0.22], [0.66, 0.3], [0.58, 0.45], [0.36, 0.62], [0, 0.68]]), (p) => { const r = Math.hypot(p.x, p.z); return Math.sin(Math.atan2(p.z, p.x) * 6) * 0.025 * clamp((r - 0.4) / 0.25, 0, 1); });
			const capMat = std(0xe0573a, 0.45, 0, { clearcoat: 0.6 });
			mesh(capGeo, capMat, head);
			mesh(new THREE.RingGeometry(0.18, 0.6, 40, 1), std(0xd8c8a8, 0.8, 0, { side: THREE.DoubleSide }), head, 0, 0.175, 0).rotation.x = Math.PI / 2;
			for (const [i, a, r] of [[30, -0.7, 0.08], [38, 0.3, 0.07], [27, 0.9, 0.07], [34, 2.4, 0.08], [44, -2.0, 0.06], [24, -1.6, 0.06]]) { const sp = onLathe(capGeo, i, a); blister(head, sp.pos, sp.normal, r, MAT.white, 0.35); }
			const lens = new THREE.Shape();
			lens.absellipse(0, 0, 0.06, 0.035, 0, Math.PI * 2);
			for (const x of [-0.085, 0.085]) { const l = slab(lens, 0.01, 0.01, std(0x080808, 0.05, 0.9), head); l.position.set(x, 0.03, 0.245); l.rotation.y = x * 1.6; }
			mesh(BOX(0.06, 0.012, 0.012), std(0x080808, 0.05, 0.9), head, 0, 0.035, 0.255);
			grin(head, 0.02, -0.16, 0.235, 0.12, 0.03, false);
			const mini = mesh(lathe([[0, 0], [0.06, 0.01], [0.07, 0.05], [0.03, 0.08], [0, 0.085]], 20, 12), capMat, g, -0.33, 1.47, 0);
			mini.scale.setScalar(1.2);
		},
		// ---- animal- and thing-headed humans (the user asked: a fish head, a horse head, a mushroom head…) ----
		// Captain Gills: a fish's head on a man in a yellow oilskin: big round eyes on its sides, a mouth that gapes, a fin along its top
		fish(g, skin, m) {
			humanBody(g, skin, CLOTH(0xffc21a, 0.55), { shoulders: 0.4 });
			const head = animalHead(g, 1.9, 0.04);
			head.rotation.x = -0.35;   // (snout up a little)
			const body = mesh(lathe([[0, -0.28], [0.15, -0.24], [0.22, -0.06], [0.21, 0.1], [0.15, 0.24], [0.08, 0.31], [0.05, 0.33]], 20, 14), skin, head, 0, 0, 0.02);
			body.rotation.x = Math.PI / 2;   // (lying along its look, snout forward)
			body.scale.set(0.62, 1, 1.05);
			const belly = mesh(SPH(0.16, 10), std(0xe8eef0, 0.5, 0), head, 0, -0.1, 0.08);
			belly.scale.set(0.75, 0.5, 1.2);
			eyeBall(head, -0.115, 0.05, 0.1, 0.065, null);
			eyeBall(head, 0.115, 0.05, 0.1, 0.065, null);
			const mouth = new THREE.Group();   // (the lips: a ring, opening and closing as it talks)
			mouth.position.set(0, -0.02, 0.33);
			head.add(mouth);
			mesh(new THREE.TorusGeometry(0.05, 0.022, 6, 10), std(0xd47a8a, 0.45, 0), mouth);
			mesh(new THREE.CircleGeometry(0.05, 10), MOUTH, mouth, 0, 0, -0.01);
			m.mouths.push(mouth);
			const finMat = std(0xff6a3a, 0.5, 0, { side: THREE.DoubleSide });
			const fin = new THREE.Shape();
			fin.moveTo(0, 0); fin.lineTo(0.12, 0.2); fin.lineTo(0.2, 0.06); fin.lineTo(0.32, 0.1); fin.lineTo(0.3, 0); fin.lineTo(0, 0);
			const df = slab(fin, 0.012, 0.006, finMat, head);
			df.position.set(0, 0.16, 0.12); df.rotation.y = -Math.PI / 2;
			for (const s of [-1, 1]) {   // (gills, and a little fin behind each)
				for (let k = 0; k < 3; k++) { const gl = mesh(BOX(0.012, 0.16 - k * 0.03, 0.02), std(0x2a3a48, 0.6, 0), head, s * 0.135, -0.02, -0.04 - k * 0.045); gl.rotation.z = s * 0.15; }
				const pf = new THREE.Shape(); pf.moveTo(0, 0); pf.lineTo(0.14, 0.05); pf.lineTo(0.12, -0.06); pf.lineTo(0, 0);
				const p = slab(pf, 0.01, 0.005, finMat, head); p.position.set(s * 0.12, -0.08, -0.12); p.rotation.y = s > 0 ? Math.PI * 0.85 : Math.PI * 0.15;
			}
			const capMat = std(0x1a2a5a, 0.6, 0);   // (a captain's cap)
			mesh(CYL(0.13, 0.12, 0.07, 10), capMat, head, 0, 0.24, -0.06);
			mesh(CYL(0.1, 0.1, 0.012, 10), std(0x111111, 0.4, 0), head, 0, 0.21, 0.02).scale.set(1, 1, 0.8);
		},
		// Neigh-than: a horse's head on a man in a tweed jacket: a long muzzle, big nostrils, buck teeth, a mane down his neck
		horse(g, skin, m) {
			humanBody(g, skin, CLOTH(0x7a6a44), { shoulders: 0.42 });
			shirtAndTie(g, 0x2a8a3a);
			const head = animalHead(g, 1.96, 0.02);
			head.rotation.x = 0.5;   // (muzzle down and forward)
			mesh(superBox(0.28, 0.3, 0.32, 0.4, 0.4, 0.4), skin, head, 0, 0.1, -0.02);
			mesh(superBox(0.22, 0.21, 0.46, 0.45, 0.45, 0.45), skin, head, 0, 0.0, 0.24);
			const nose = std(0x3a2418, 0.55, 0);
			mesh(superBox(0.23, 0.17, 0.14, 0.5, 0.5, 0.5), nose, head, 0, -0.01, 0.45);
			for (const s of [-1, 1]) mesh(SPH(0.028, 6), NOSTRIL, head, s * 0.06, 0.03, 0.515);
			eyeBall(head, -0.14, 0.14, 0.08, 0.045, skin, 0.45);
			eyeBall(head, 0.14, 0.14, 0.08, 0.045, skin, 0.45);
			for (const s of [-1, 1]) { const e = mesh(new THREE.ConeGeometry(0.05, 0.16, 5), skin, head, s * 0.09, 0.3, -0.07); e.rotation.set(-0.3, 0, s * -0.25); }
			const jaw = new THREE.Group();   // (the lower lip and a row of big teeth: they work as he talks)
			jaw.position.set(0, -0.1, 0.4);
			head.add(jaw);
			mesh(superBox(0.18, 0.05, 0.16, 0.5, 0.5, 0.5), nose, jaw, 0, -0.01, 0);
			for (let k = -1; k <= 1; k++) mesh(BOX(0.05, 0.05, 0.02), TEETH, jaw, k * 0.055, 0.035, 0.07);
			m.mouths.push(jaw);
			for (let k = 0; k < 7; k++) { const tuft = mesh(BOX(0.05, 0.12, 0.09), m.hairMat, head, 0, 0.26 - k * 0.06, -0.12 - k * 0.04); tuft.rotation.x = -0.4 - k * 0.1; }
		},
		// Dude Shroom: a surfer in a loud shirt whose whole head is a mushroom: a pale stalk of a face under a great spotted cap
		shroom(g, skin, m) {
			humanBody(g, skin, CLOTH(0xff7a1a, 0.7), { shoulders: 0.4, bareForearm: true });
			for (const [x, y] of [[-0.2, 1.2], [0.15, 1.0], [0.25, 1.35], [-0.1, 0.8], [0.05, 1.3]]) { const f = mesh(superBox(0.08, 0.08, 0.02, 0.5, 0.5, 0.5, 12), std(0x2ae8ff, 0.6, 0), g, x, y, 0.3); f.rotation.z = x * 3; }
			const head = animalHead(g, 1.82, 0.02);
			mesh(lathe([[0.13, -0.12], [0.17, -0.02], [0.18, 0.12], [0.16, 0.24], [0.15, 0.3]], 12, 10), skin, head);
			const capMat = std(0xe0473a, 0.45, 0);
			const capGeo = lathe([[0.12, 0.3], [0.36, 0.28], [0.5, 0.32], [0.52, 0.4], [0.44, 0.52], [0.26, 0.64], [0, 0.68]], 14, 12);
			mesh(capGeo, capMat, head);
			mesh(new THREE.RingGeometry(0.15, 0.48, 14, 1), std(0xd8c8a8, 0.8, 0, { side: THREE.DoubleSide }), head, 0, 0.3, 0).rotation.x = Math.PI / 2;
			for (const [x, y, z, r] of [[0.2, 0.55, 0.2, 0.07], [-0.24, 0.5, 0.18, 0.06], [0, 0.64, 0.05, 0.06], [0.36, 0.42, -0.1, 0.05], [-0.34, 0.44, -0.12, 0.06], [0.05, 0.5, 0.32, 0.05]]) {
				const sp = mesh(SPH(r, 6), MAT.white, head, x, y, z);
				sp.scale.set(1, 0.4, 1);
				sp.lookAt(head.localToWorld(new THREE.Vector3(x * 2, y * 2 - 0.3, z * 2)));
			}
			eyeBall(head, -0.07, 0.12, 0.155, 0.042, skin, 0.5);
			eyeBall(head, 0.07, 0.12, 0.155, 0.042, skin, 0.5);
			grin(head, 0, -0.01, 0.17, 0.1, 0.028, false);
		},
		// Executive Pigeon: a pigeon's head on a man in a suit: round and grey, orange eyes on its sides, a little beak, a shimmering neck
		bird(g, skin, m) {
			humanBody(g, skin, CLOTH(0x2a4ab0), { shoulders: 0.4 });
			shirtAndTie(g, 0xc02a2a);
			mesh(lathe([[0.1, -0.02], [0.15, 0.06], [0.14, 0.18], [0.12, 0.26]], 10, 6), std(0x4ab09a, 0.3, 0.4), g, 0, 1.55, 0.01);
			const head = animalHead(g, 1.92, 0.06);
			mesh(superBox(0.3, 0.3, 0.36, 0.55, 0.45, 0.55), skin, head, 0, 0, 0);
			mesh(new THREE.ConeGeometry(0.045, 0.16, 5), std(0x3a3434, 0.5, 0), head, 0, -0.02, 0.24).rotation.x = Math.PI / 2;
			mesh(SPH(0.045, 6), MAT.white, head, 0, 0.02, 0.17).scale.set(1, 0.6, 1);   // (the cere)
			eyeBall(head, -0.13, 0.04, 0.07, 0.045, skin, 0.2);
			eyeBall(head, 0.13, 0.04, 0.07, 0.045, skin, 0.2);
			const beak = new THREE.Group();   // (the lower beak: it opens as it coos)
			beak.position.set(0, -0.06, 0.18);
			head.add(beak);
			mesh(new THREE.ConeGeometry(0.03, 0.1, 5), std(0x3a3434, 0.5, 0), beak, 0, 0, 0.03).rotation.x = Math.PI / 2;
			m.mouths.push(beak);
			m.head = head;
		},
		// Mr. Croakley: a frog's head on a waiter: wide and flat, great eyes bulging up on top, a wide mouth, a throat that swells
		frog(g, skin, m) {
			humanBody(g, skin, CLOTH(0x1a1a24), { shoulders: 0.38 });
			const bow = new THREE.Shape(); bow.moveTo(0, 0); bow.lineTo(0.08, 0.04); bow.lineTo(0.08, -0.04); bow.lineTo(0, 0); bow.lineTo(-0.08, 0.04); bow.lineTo(-0.08, -0.04); bow.lineTo(0, 0);
			slab(bow, 0.02, 0.01, std(0xd02a2a, 0.5, 0), g).position.set(0, 1.5, 0.15);
			const head = animalHead(g, 1.86, 0.04);
			mesh(superBox(0.46, 0.22, 0.38, 0.45, 0.6, 0.45), skin, head, 0, 0, 0.02);
			const throat = mesh(SPH(0.15, 8), std(0xe8e0a0, 0.6, 0), head, 0, -0.11, 0.06);
			throat.scale.set(1.2, 0.6, 1);
			m.throat = throat;
			for (const s of [-1, 1]) {
				mesh(SPH(0.085, 8), skin, head, s * 0.13, 0.11, 0.06);
				eyeBall(head, s * 0.13, 0.13, 0.1, 0.065, skin, 0.4);
				mesh(SPH(0.012, 4), NOSTRIL, head, s * 0.04, 0.06, 0.21);
			}
			grin(head, 0, -0.035, 0.205, 0.32, 0.02, false);
		},
		// Mrs. Tentacles: an octopus's head on a lady in a frock and pearls: a great soft mantle with curlers in it, droopy eyes, tentacles round her mouth and for arms
		octo(g, skin, m) {
			humanBody(g, skin, CLOTH(0xd04a8a, 0.7), { shoulders: 0.36, arms: false });
			for (let k = 0; k < 9; k++) { const a = (k - 4) * 0.22; mesh(SPH(0.022, 6), std(0xfff8f0, 0.3, 0.1), g, Math.sin(a) * 0.14, 1.5 - Math.cos(a) * 0.07 + 0.07, 0.12 + Math.cos(a) * 0.03); }
			m.arms = [];
			for (const s of [-1, 1]) for (let j = 0; j < 2; j++) {
				const arm = new THREE.Group();
				arm.position.set(s * 0.36, 1.36 - j * 0.12, 0.02);
				g.add(arm);
				tube(arm, [[0, 0, 0], [s * 0.12, -0.15, 0.08], [s * 0.1, -0.38, 0.22], [s * 0.0, -0.45, 0.4], [-s * 0.06, -0.38, 0.5]], 0.075 - j * 0.015, 0.016, skin, 12, 32);
				m.arms.push(arm);
			}
			const head = animalHead(g, 1.86, 0.02);
			const mantle = mesh(lathe([[0.16, -0.14], [0.23, 0.0], [0.27, 0.2], [0.25, 0.4], [0.16, 0.56], [0, 0.62]], 12, 10), skin, head, 0, 0, -0.04);
			mantle.rotation.x = -0.35;
			eyeBall(head, -0.12, 0.02, 0.15, 0.06, skin, 0.65);
			eyeBall(head, 0.12, 0.02, 0.15, 0.06, skin, 0.65);
			grin(head, 0, -0.1, 0.19, 0.08, 0.025, false, std(0xc02a6a, 0.35, 0));
			for (let k = -3; k <= 3; k++) tube(head, [[k * 0.04, -0.12, 0.14], [k * 0.05, -0.24, 0.17], [k * 0.06, -0.36, 0.14], [k * 0.08, -0.42, 0.2]], 0.026, 0.006, skin, 6, 10);
			const curler = std(0x7ad8ff, 0.4, 0.1);
			for (const [x, y, z] of [[-0.14, 0.42, 0.0], [0, 0.5, -0.06], [0.14, 0.42, 0.0], [-0.08, 0.34, -0.2], [0.08, 0.34, -0.2]]) { const c = mesh(CYL(0.045, 0.045, 0.12, 8), curler, head, x, y, z); c.rotation.z = Math.PI / 2; }
		},
		// Gary (a telly): a worker in overalls with an old television for a head: his face glowing on its screen, rabbit-ear aerials, knobs down its side
		telly(g, skin, m) {
			humanBody(g, skin, CLOTH(0x6a7a3a), { shoulders: 0.4, bareForearm: true });
			const tag = mesh(BOX(0.14, 0.07, 0.015), std(0xf4f0e0, 0.6, 0), g, -0.15, 1.32, 0.245);
			tag.rotation.x = -0.15;
			const head = animalHead(g, 1.92, 0.02);
			const plastic = std(0xb89a6a, 0.55, 0.1);
			mesh(superBox(0.5, 0.38, 0.4, 0.2, 0.2, 0.2), plastic, head, 0, 0, -0.02);
			mesh(BOX(0.36, 0.28, 0.04), std(0x101418, 0.4, 0.2), head, -0.04, 0, 0.17);
			const screen = new THREE.MeshBasicMaterial({ color: new THREE.Color(0x0a3a30) });
			mesh(new THREE.PlaneGeometry(0.32, 0.24), screen, head, -0.04, 0, 0.192);
			const face = glowMat(0x7affc8, 1.6);
			for (const x of [-0.1, 0.02]) mesh(new THREE.PlaneGeometry(0.05, 0.06), face, head, x, 0.04, 0.194);
			const mouth = new THREE.Group();
			mouth.position.set(-0.04, -0.06, 0.194);
			head.add(mouth);
			mesh(new THREE.PlaneGeometry(0.14, 0.03), face, mouth);
			m.mouths.push(mouth);
			for (let k = 0; k < 2; k++) { const kn = mesh(CYL(0.025, 0.025, 0.03, 8), std(0x2a2420, 0.5, 0.2), head, 0.19, 0.06 - k * 0.09, 0.19); kn.rotation.x = Math.PI / 2; }
			for (const s of [-1, 1]) { limb(head, [s * 0.04, 0.19, -0.04], [s * 0.2, 0.46, -0.08], 0.008, MAT.steel, 5); mesh(SPH(0.018, 5), MAT.steel, head, s * 0.2, 0.46, -0.08); }
		},
		// The Overlord: a robed bulk with gold shoulders, his skull gone, a vast ridged brain throbbing where it was, a crown turning above
		overlord(g, skin, m) {   // (dormant: the Overlord is a cut-out now, see spriteModel)
			const robe = CLOTH(0x7a3ad0, 0.6);
			humanBody(g, skin, robe, { shoulders: 0.5, belly: 0.4 });
			const gold = std(0xe9c04a, 0.25, 1);
			for (const s of [-1, 1]) { const pad = mesh(lathe([[0, -0.05], [0.22, -0.05], [0.2, 0.08], [0.1, 0.14], [0, 0.15]], 32, 16), gold, g, s * 0.45, 1.42, 0); pad.rotation.z = -s * 0.5; }
			const head = new THREE.Group();
			head.position.set(0, 1.85, 0.02);
			g.add(head);
			humanHead(head, skin, { long: 0.9 });
			eyeBall(head, -0.085, 0.02, 0.2, 0.055, skin, 0.5);
			eyeBall(head, 0.085, 0.02, 0.2, 0.055, skin, 0.5);
			grin(head, 0, -0.17, 0.23, 0.13, 0.03, true);
			const bgeo = new THREE.SphereGeometry(0.55, 72, 54);
			smoothSeams(bgeo);
			const brain = mesh(sculpt(bgeo, (p) => 0.035 * Math.abs(Math.sin(p.x * 16 + Math.sin(p.y * 10) * 2) * Math.sin(p.y * 15 + Math.sin(p.z * 12) * 2)) - 0.09 * Math.exp(-p.x * p.x / 0.002) * Math.max(0, p.y / 0.55)),
				std(0xe88aa8, 0.3, 0, { emissive: 0x501030, emissiveIntensity: 0.4, clearcoat: 0.8 }), head, 0, 0.42, -0.04);
			brain.scale.set(1, 0.75, 0.95);
			m.brain = brain;
			const crown = new THREE.Group();
			crown.position.set(0, 0.95, -0.04);
			head.add(crown);
			mesh(lathe([[0.36, -0.07], [0.4, -0.05], [0.41, 0.04], [0.38, 0.09], [0.35, 0.07]], 40, 16), gold, crown);
			for (let n = 0; n < 7; n++) { const a = n / 7 * Math.PI * 2; const sp = mesh(lathe([[0.05, 0], [0.04, 0.08], [0.015, 0.2], [0, 0.22]], 14, 10), gold, crown, Math.sin(a) * 0.38, 0.06, Math.cos(a) * 0.38); sp.rotation.set(Math.cos(a) * 0.15, 0, -Math.sin(a) * 0.15); }
			blister(crown, new THREE.Vector3(0, 0.01, 0.41), new THREE.Vector3(0, 0, 1), 0.06, glowMat(0xff2d8f, 2), 0.8);
			m.crown = crown;
		},
	};

	const mutantModels = {};
	function mutantModel(type, c) {
		const kept = mutantModels[type.id];
		if (kept && customers.some((o) => o && o !== c && o.model === kept)) return spriteModel(type);   // (two of a kind in at once: the second gets its own)
		return kept || (mutantModels[type.id] = spriteModel(type));
	}
	// A customer as a cut-out: their figure from the sheet on a card standing on its feet, always
	// turned to the camera (never mirrored), lit by the kitchen and glowing a little
	// so they read; the glow goes red when they're cross, green when they eat (m.skin: the update
	// sets its emissive like the 3D ones'). Casts a shadow.
	const sheetTex = new THREE.TextureLoader().load(CUSTOMER_SHEET);   // (decoded up front, so no one turns up blank)
	sheetTex.colorSpace = THREE.SRGBColorSpace;
	sheetTex.anisotropy = 4;
	const PX_M = 0.0062;   // (bigger again for the TV-headed line-up, the user asked)   // (sheet pixels to metres, before the customer's scale: ~500 px of person, 2.45 m; bigger, the user asked)
	// The customers' screens: each TV head gets a glowing pixel-art face laid over the dark
	// screen in the painting, a grid of fat pixels in its own phosphor colour, that they emote
	// with (the user asked): idle eyes that look about and blink, a mouth that works as they
	// talk, ^ ^ when they're happy, slanted brows when cross, wide eyes and a sweat drop in a
	// panic, "..." on the way in; flicking now and then to a pixel icon (chips when they order,
	// a heart, a lightning bolt, a !). The many-headed one runs icons and static on its other screens.
	const ICONS = {
		heart: ['.##.##.', '#######', '#######', '.#####.', '..###..', '...#...'],
		bolt: ['...##', '..##.', '.####', '..##.', '.##..', '##...'],
		bang: ['##', '##', '##', '##', '..', '##'],
		chips: ['#.#.#', '#.#.#', '#####', '#####', '.###.', '.###.'],
		skull: ['.###.', '#####', '#.#.#', '#####', '.#.#.'],
	};
	const SCREEN_COLS = 16;
	function addScreens(sprite, b, big, rects, w) {
		const out = [];
		for (const r of rects) {
			const sw = r[2] - r[0], sh = r[3] - r[1], inset = 0.08;
			const cols = SCREEN_COLS, rows = Math.max(8, Math.round(SCREEN_COLS * sh / sw));
			const cv = document.createElement('canvas');
			cv.width = cols; cv.height = rows;
			const tex = new THREE.CanvasTexture(cv);
			tex.magFilter = tex.minFilter = THREE.NearestFilter;
			tex.generateMipmaps = false;
			tex.colorSpace = THREE.SRGBColorSpace;
			const mat = new THREE.MeshBasicMaterial({ map: tex });
			mat.color.setScalar(1.45);   // (bright: it glows, and catches the bloom)
			const geo = new THREE.PlaneGeometry(sw * (1 - 2 * inset) * PX_M * big, sh * (1 - 2 * inset) * PX_M * big);
			const pane = mesh(geo, mat, sprite, ((r[0] + r[2]) / 2 - b[0]) * PX_M * big - w / 2, (b[3] - (r[1] + r[3]) / 2) * PX_M * big, 0.012);
			pane.castShadow = false;
			out.push({ ctx: cv.getContext('2d'), tex, cols, rows, key: '' });
		}
		return out;
	}
	// draw one screen: mode (a face or an icon), its colour, the time, where it's looking (-1..1)
	function drawScreen(sc, mode, colour, t, look, blink) {
		const c = sc.ctx, W = sc.cols, R = sc.rows;
		c.fillStyle = '#050c08';
		c.fillRect(0, 0, W, R);
		c.fillStyle = colour;
		const P = (x, y, w = 1, h = 1) => c.fillRect(Math.round(x), Math.round(y), w, h);
		const cx = W / 2, ey = Math.round(R * 0.36), my = Math.round(R * 0.7), lx = Math.round(look);
		const exL = cx - 5 + lx, exR = cx + 3 + lx;
		const eyes = () => { if (blink) { P(exL, ey + 1, 2, 1); P(exR, ey + 1, 2, 1); } else { P(exL, ey, 2, 2); P(exR, ey, 2, 2); } };
		if (ICONS[mode]) {   // (an icon, centred, in fat pixels)
			const bm = ICONS[mode], s = Math.max(1, Math.floor(Math.min((W - 2) / bm[0].length, (R - 2) / bm.length)));
			const ox = Math.round((W - bm[0].length * s) / 2), oy = Math.round((R - bm.length * s) / 2);
			bm.forEach((line, y) => [...line].forEach((ch, x) => { if (ch === '#') P(ox + x * s, oy + y * s, s, s); }));
		} else if (mode === 'static') {
			for (let y = 0; y < R; y++) for (let x = 0; x < W; x++) if (Math.random() < 0.35) { c.globalAlpha = 0.3 + Math.random() * 0.7; P(x, y); }
			c.globalAlpha = 1;
		} else if (mode === 'dots') {
			for (let k = 0; k < 3; k++) { c.globalAlpha = Math.floor(t * 3) % 3 === k ? 1 : 0.3; P(cx - 5 + k * 4, R / 2 - 1, 2, 2); }
			c.globalAlpha = 1;
		} else if (mode === 'happy') {
			for (const ex of [exL, exR]) { P(ex, ey + 1); P(ex + 1, ey); P(ex + 2, ey + 1); }
			P(cx - 3, my - 1); P(cx - 2, my, 4, 1); P(cx + 2, my - 1);
		} else if (mode === 'angry') {
			P(exL - 1, ey - 2); P(exL, ey - 1); P(exL + 1, ey - 1);
			P(exR + 2, ey - 2); P(exR + 1, ey - 1); P(exR, ey - 1);
			P(exL, ey, 2, 1); P(exR, ey, 2, 1);
			const open = Math.floor(t * 8) % 2;
			P(cx - 3, my + 1); P(cx - 2, my, 4, 1 + open); P(cx + 2, my + 1);
		} else if (mode === 'panic') {
			for (const ex of [exL - 1, exR - 1]) { P(ex, ey - 1, 3, 1); P(ex, ey + 1, 3, 1); P(ex, ey, 1, 1); P(ex + 2, ey, 1, 1); }
			for (let k = 0; k < 6; k++) P(cx - 3 + k, my + (k % 2));
			P(W - 3, ey - 1); P(W - 3, ey); P(W - 4, ey + 1, 3, 1);   // (a sweat drop)
		} else if (mode === 'talk') {
			eyes();
			if (Math.floor(t * 8) % 2) { P(cx - 2, my - 1, 4, 1); P(cx - 2, my + 1, 4, 1); P(cx - 2, my, 1, 1); P(cx + 1, my, 1, 1); } else P(cx - 2, my, 4, 1);
		} else {   // (idle)
			eyes();
			P(cx - 2, my, 4, 1);
		}
		sc.tex.needsUpdate = true;
	}
	// what a customer's screens show this moment
	function emote(m, c, angry, panic, talking, look, t) {
		if (!m.screens || !m.screens.length) return;
		if (c.state === 'eat') c.glad = true;
		else if (c.state === 'angry') c.glad = false;
		const flick = (a, b, every) => (Math.floor(t / every) % 3 === 2 ? b : a);   // (mostly a, sometimes b)
		let mode, colour = c.type.phos || '#7aff7a';
		if (c.state === 'wait' && !custArrived(c)) mode = 'dots';
		else if (c.state === 'eat') { mode = flick('happy', 'heart', 0.45); if (mode === 'heart') colour = '#ff6aa8'; }
		else if (c.state === 'angry' || (c.state === 'leave' && c.glad === false)) { mode = flick('angry', c.state === 'angry' ? 'bolt' : 'skull', 0.4); colour = '#ff4a3a'; }
		else if (c.state === 'leave') mode = 'happy';
		else if (panic) { mode = flick('panic', 'bang', 0.3); colour = '#ffd23a'; }
		else if (talking) mode = c.age < 4 ? flick('talk', 'chips', 0.5) : 'talk';
		else mode = 'idle';
		m.blinkS = (m.blinkS ?? 2) - 1 / 30;
		const blink = (t % 3.7) < 0.12;
		const bucket = mode === 'static' ? Math.floor(t * 12) : Math.floor(t * 8);
		m.screens.forEach((sc, i) => {
			let md = mode, col = colour;
			if (i > 0) {   // (the others: an icon for the mood, static, the face again)
				md = [null, panic ? 'bang' : c.state === 'eat' ? 'heart' : angry ? 'bolt' : 'chips', 'static', mode, 'dots'][Math.min(4, i)];
				if (md === 'heart') col = '#ff6aa8';
				if (md === 'bolt') col = '#ff4a3a';
			}
			const key = md + col + Math.round(look) + (blink ? 'b' : '') + (['talk', 'angry', 'dots', 'static'].includes(md) || ICONS[mode] ? bucket : '');
			if (key === sc.key) return;
			sc.key = key;
			drawScreen(sc, md, col, t, look, blink);
		});
	}

	function spriteModel(type) {
		const b = SPRITES[type.sprite != null ? type.sprite : 5];
		const big = type.id === 'overlord' ? 1.15 : 1;
		const w = (b[2] - b[0]) * PX_M * big, h = (b[3] - b[1]) * PX_M * big;
		const geo = new THREE.PlaneGeometry(w, h);
		geo.translate(0, h / 2, 0);
		const uv = geo.attributes.uv, u0 = b[0] / SHEET.w, u1 = b[2] / SHEET.w, vt = 1 - (b[1] - SHEET.y0) / SHEET.h, vb = 1 - (b[3] - SHEET.y0) / SHEET.h;
		for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + uv.getX(i) * (u1 - u0), vb + uv.getY(i) * (vt - vb));
		const mat = new THREE.MeshLambertMaterial({ map: sheetTex, emissive: 0xffffff, emissiveMap: sheetTex, emissiveIntensity: 0.35, alphaTest: 0.5, side: THREE.DoubleSide });
		mat.userData.glow = 0xffffff;
		const g = new THREE.Group();
		const card = new THREE.Group();
		g.add(card);
		const sprite = mesh(geo, mat, card);
		sprite.castShadow = true;
		const screens = addScreens(sprite, b, big, SCREENS[type.sprite != null ? type.sprite : 5] || [], w);
		return { g, card, sprite, skin: mat, screens, eyes: [], mouths: [], brows: [], blink: 1 };
	}
	// legs, to walk in on: trousers, shoes, swinging from the hips (they only ever stood behind the counter)
	const TROUSERS = std(0x2a2433, 0.8, 0), SHOES = std(0x141216, 0.45, 0.2);
	function withLegs(m) {
		m.legs = [];
		for (const s of [-1, 1]) {
			const hip = new THREE.Group();
			hip.position.set(s * 0.13, 0.44, 0);
			m.g.add(hip);
			mesh(CYL(0.1, 0.075, 0.42, 16), TROUSERS, hip, 0, -0.21, 0);
			mesh(superBox(0.13, 0.07, 0.25, 0.5, 0.4, 0.5, 14), SHOES, hip, 0, -0.405, 0.045);
			shadows(hip);
			m.legs.push(hip);
		}
		return m;
	}
	// Each kind's skin: how wet it is, the colour its veins glow and its irises.
	const SKIN = {
		blob: { wet: 1, glow: '#b8ff6a', iris: '#ffd23a', hair: '#3a3020' },
		cyclops: { wet: 0.25, glow: '#b07aff', iris: '#3af2ff', hair: '#d8d0c0' },
		mold: { wet: 0.7, glow: '#e9ff4a', iris: '#ff3ad8', hair: '#5a4a2a' },
		pigeon: { wet: 0, glow: '#6ab8ff', iris: '#ff7a1a', hair: '#5a6070' },
		skull: { wet: 0.3, glow: '#9dff3a', iris: '#9dff3a' },
		squid: { wet: 1, glow: '#ff6ac8', iris: '#7aff3a', hair: '#8a3a5a' },
		fungus: { wet: 0.15, glow: '#ffb03a', iris: '#ffb03a', hair: '#e8c070' },
		overlord: { wet: 0.5, glow: '#ff2d8f', iris: '#ff2d8f', hair: '#3a2a1a' },
		fish: { wet: 1, glow: '#3af2ff', iris: '#ffd23a' },
		horse: { wet: 0.1, glow: '#ff9a3a', iris: '#3a2010', hair: '#1e120c' },
		shroom: { wet: 0.2, glow: '#ffb03a', iris: '#3a8aff' },
		bird: { wet: 0, glow: '#b07aff', iris: '#ff7a1a' },
		frog: { wet: 1, glow: '#e9ff4a', iris: '#ffb21f' },
		octo: { wet: 1, glow: '#ff6ac8', iris: '#7aff3a' },
		telly: { wet: 0.3, glow: '#7affc8', iris: '#7affc8' },
	};
	// Mutant skin, painted: the colour mottled in big soft patches, freckled and pored, with
	// veins branching across it; the veins glow (the emissive map) in the kind's colour.
	function skinMat(type) {
		const k = SKIN[type.id] || { wet: 0.4, glow: '#9dff3a' };
		const rnd = seeded(type.id.length * 97 + type.id.charCodeAt(0));
		const S = 512, base = new THREE.Color(type.skin);
		const hex = (c) => '#' + c.getHexString();
		const veins = [];
		for (let v = 0; v < 7; v++) {   // (each vein a wandering line that forks)
			const pts = [[rnd() * S, rnd() * S]];
			let a = rnd() * Math.PI * 2;
			for (let j = 0; j < 26; j++) { a += (rnd() - 0.5) * 0.9; const [px, py] = pts[pts.length - 1]; pts.push([px + Math.cos(a) * 12, py + Math.sin(a) * 12]); }
			veins.push({ pts, w: 1.5 + rnd() * 2.5, fork: Math.floor(6 + rnd() * 14) });
		}
		const drawVeins = (c, style, wk) => {
			c.strokeStyle = style; c.lineCap = 'round'; c.lineJoin = 'round';
			for (const v of veins) {
				c.lineWidth = v.w * wk;
				c.beginPath(); v.pts.forEach(([px, py], j) => (j ? c.lineTo(px, py) : c.moveTo(px, py))); c.stroke();
				c.lineWidth = v.w * wk * 0.55;
				c.beginPath(); v.pts.slice(v.fork).forEach(([px, py], j) => (j ? c.lineTo(px + j * 3, py - j * 4) : c.moveTo(px, py))); c.stroke();
			}
		};
		const blots = Array.from({ length: 26 }, () => [rnd() * S, rnd() * S, 30 + rnd() * 110, rnd() < 0.5 ? 1 : -1]);
		const specks = Array.from({ length: 900 }, () => [rnd() * S, rnd() * S, 0.6 + rnd() * 2.2, rnd()]);
		const map = canvasTexture(S, S, (c) => {
			c.fillStyle = hex(base); c.fillRect(0, 0, S, S);
			for (const [bx, by, br, sgn] of blots) {
				const gr = c.createRadialGradient(bx, by, 0, bx, by, br);
				const tone = sgn > 0 ? base.clone().lerp(new THREE.Color('#ffffff'), 0.18) : base.clone().multiplyScalar(0.72);
				gr.addColorStop(0, hex(tone)); gr.addColorStop(1, 'rgba(0,0,0,0)');
				c.fillStyle = gr; c.globalAlpha = 0.55; c.fillRect(bx - br, by - br, br * 2, br * 2); c.globalAlpha = 1;
			}
			drawVeins(c, hex(base.clone().multiplyScalar(0.6)), 1.6);
			for (const [px, py, pr, t] of specks) { c.fillStyle = t < 0.8 ? 'rgba(0,0,0,0.18)' : 'rgba(255,255,255,0.16)'; c.beginPath(); c.arc(px, py, pr, 0, Math.PI * 2); c.fill(); }
		});
		const glow = canvasTexture(S, S, (c) => {
			c.fillStyle = '#000'; c.fillRect(0, 0, S, S);
			c.shadowColor = '#fff'; c.shadowBlur = 6;
			drawVeins(c, '#ffffff', 0.8);
		});
		for (const t of [map, glow]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(2, 2); t.anisotropy = 4; }
		const mat = new THREE.MeshPhysicalMaterial({
			color: 0xffffff, map, roughness: 0.62 - k.wet * 0.45, metalness: 0,
			emissive: k.glow, emissiveMap: glow, emissiveIntensity: 0.4,
			sheen: 0.8, sheenColor: base.clone().lerp(new THREE.Color('#ffffff'), 0.5), sheenRoughness: 0.5,
			clearcoat: k.wet, clearcoatRoughness: 0.08,
		});
		mat.userData = { glow: k.glow };
		return mat;
	}
	function buildMutant(type) {
		const g = new THREE.Group();
		const skin = skinMat(type);
		const lip = skin.clone();
		lip.color.set(0xd48a8a);
		lip.emissiveIntensity = 0;
		const m = { g, skin, lip, hairMat: std((SKIN[type.id] || {}).hair || '#2a1a14', 0.8, 0), eyes: [], mouths: [], brows: [], iris: (SKIN[type.id] || {}).iris || '#ffb21f', blink: 1 + Math.random() * 3 };
		partSink = m;
		try { MUTANT_3D[type.id](g, skin, m); } finally { partSink = null; }
		// cloth and the like: a soft sheen on the matte things they wear (their own materials only)
		const shared = new Set(Object.values(MAT).concat([EYE_WHITE, PUPIL, MOUTH, TEETH, NOSTRIL, BUTTON, skin, lip]));
		g.traverse((o) => {
			const mt = o.material;
			if (!o.isMesh || !mt || shared.has(mt) || !mt.isMeshPhysicalMaterial || mt.emissiveMap || mt.metalness > 0.4 || mt.transparent) return;
			if (mt.roughness >= 0.35) { mt.sheen = 0.6; mt.sheenRoughness = 0.6; mt.sheenColor = mt.color.clone().lerp(new THREE.Color('#ffffff'), 0.4); }
		});
		shadows(g);
		return m;
	}

	/* ---------- 3D: the players: little walking robots with a plate on their heads ---------- */

	// A small biped in moulded white plastic over black servo blocks: a loaf of a
	// head with one big ringed camera eye, a boxy torso, servo hips and knees,
	// chunky feet. The accents are the player's colour. A plate rides flat on top
	// of the head; what they're carrying sits on it. They walk where their player walks.
	// The robot's tuning: its proportions, its walk and its finish. The ROBOT LAB (debug panel,
	// or ?lab in the URL) edits these, keeps them in this browser (and the game uses them
	// here too) and copies them as JSON: paste that in here to bake them in.
	const ROBOT_TUNED = {   // (the user's tuning from the lab, 2026-11-26)
		scale: 0.8,       // the whole robot
		leg: 0.06,        // thigh and shin length (very stubby)
		head: 1, torso: 1, eye: 1, plate: 1.3,   // sizes of the parts
		neckTilt: -0.24,  // the neck's set (back, here); the head is set back upright on it
		step: 0.2,        // one step's length (before scaling)
		knee: 1.99,       // how far a knee folds through a swing
		lift: 0.6,        // how far a thigh lifts through a swing
		reach: 1.09,      // how far the legs swing (1: a step's worth)
		sway: 3, twist: 1.84, lean: 1.55,   // the hips' side to side and turn with each step; leaning into a walk
		rust: 0,          // how much rust (0: none, 2: lots)
		gloss: 1,         // the clear coat (0: none, 1: mirror)
		metal: 0.47,      // how metallic the paint is
		trim: 0.78,       // the trim's shade of the colour (1: the same, lower: deeper)
	};
	const LAB_KEY = 'fission-robot-lab';
	const RB = Object.assign({}, ROBOT_TUNED, (function () { try { return JSON.parse(localStorage.getItem(LAB_KEY)) || {}; } catch { return {}; } })());
	const hipY = () => 0.12 + RB.leg * 2;   // hip height standing (feet 0.12 tall at the ankle)
	// Shiny paint in the player's colour, rusting through: blotches of rust with drips running
	// down from them, and pitting. Three maps share the one pattern: the colour, how rough
	// it is (the paint glossy, the rust dull) and where the clear coat is (none on the rust).
	function rustyPaint(col, seed) {
		const rnd = seeded(seed);
		const spots = [];
		for (let k = 0; k < Math.round(9 * RB.rust); k++) spots.push({ x: rnd(), y: rnd(), r: 0.04 + rnd() * 0.1, bits: Array.from({ length: 14 }, () => [rnd() - 0.5, rnd() - 0.5, 0.25 + rnd() * 0.6]), drip: rnd() < 0.7 ? 0.1 + rnd() * 0.35 : 0 });
		const pits = Array.from({ length: Math.round(220 * RB.rust) }, () => [rnd(), rnd(), 0.5 + rnd() * 1.6]);
		const S = 256;
		const pattern = (c, base, rust, edge) => {
			c.fillStyle = base;
			c.fillRect(0, 0, S, S);
			for (const sp of spots) {
				const x = sp.x * S, y = sp.y * S, r = sp.r * S;
				// the drip first, under the blotch: a streak running down, fading
				if (sp.drip) {
					const g = c.createLinearGradient(0, y, 0, y + sp.drip * S);
					g.addColorStop(0, rust); g.addColorStop(1, 'rgba(0,0,0,0)');
					c.fillStyle = g;
					c.fillRect(x - r * 0.25, y, r * 0.5, sp.drip * S);
				}
				// the blotch: a ragged cluster, a lighter rim round a dark core
				c.fillStyle = edge;
				for (const b of sp.bits) { c.beginPath(); c.arc(x + b[0] * r * 2, y + b[1] * r * 2, b[2] * r * 1.15, 0, Math.PI * 2); c.fill(); }
				c.fillStyle = rust;
				for (const b of sp.bits) { c.beginPath(); c.arc(x + b[0] * r * 1.7, y + b[1] * r * 1.7, b[2] * r * 0.85, 0, Math.PI * 2); c.fill(); }
			}
			c.fillStyle = rust;
			for (const [px, py, pr] of pits) { c.beginPath(); c.arc(px * S, py * S, pr, 0, Math.PI * 2); c.fill(); }
		};
		const hex = '#' + col.getHexString();
		const map = canvasTexture(S, S, (c) => {
			pattern(c, hex, '#5a240e', '#a4501e');
			// (a faint sheen of wear over the paint)
			const g = c.createLinearGradient(0, 0, S, S);
			g.addColorStop(0, 'rgba(255,255,255,0.08)'); g.addColorStop(1, 'rgba(0,0,0,0.12)');
			c.fillStyle = g;
			c.fillRect(0, 0, S, S);
		});
		const rough = canvasTexture(S, S, (c) => pattern(c, '#262626', '#f0f0f0', '#b8b8b8'), false);
		const coat = canvasTexture(S, S, (c) => pattern(c, '#ffffff', '#000000', '#303030'), false);
		for (const t of [map, rough, coat]) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; }
		return new THREE.MeshPhysicalMaterial({ color: 0xffffff, map, roughness: 1, roughnessMap: rough, metalness: RB.metal, clearcoat: RB.gloss, clearcoatMap: coat, clearcoatRoughness: 0.05 + (1 - RB.gloss) * 0.3, envMapIntensity: 1.6 });
	}

	// A moulded block: a superellipsoid, boxy round the sides and as round on top (eTop) or
	// flat underneath (eBot) as you like; small e is boxy, 1 is a ball. Smooth, seamless normals.
	function sgnpow(v, e) { return Math.sign(v) * Math.pow(Math.abs(v), e); }   // (a declaration: the stations use superBox as the game loads, before this line)
	function superBox(w, h, d, eTop = 0.3, eBot = 0.3, eSide = 0.3, seg = 40) {
		seg = Math.min(seg, LOW.box);
		const geo = new THREE.SphereGeometry(1, seg, Math.round(seg * 0.75));
		const pos = geo.attributes.position;
		for (let i = 0; i < pos.count; i++) {
			const vx = pos.getX(i), vy = clamp(pos.getY(i), -1, 1), vz = pos.getZ(i);
			const lat = Math.asin(vy), lon = Math.atan2(vz, vx), e1 = vy >= 0 ? eTop : eBot;
			const cl = sgnpow(Math.cos(lat), e1);
			pos.setXYZ(i, cl * sgnpow(Math.cos(lon), eSide) * w / 2, sgnpow(Math.sin(lat), e1) * h / 2, cl * sgnpow(Math.sin(lon), eSide) * d / 2);
		}
		geo.computeVertexNormals();
		return smoothSeams(geo);
	}

	function buildTray(n) {
		const col = new THREE.Color(colourOf(n));
		const g = new THREE.Group();
		const p = { g };
		const shell = rustyPaint(col, 17 + n * 31);   // (once white plastic: now their colour, glossy and rusting)
		const trim = std(col.clone().multiplyScalar(RB.trim), 0.18, 0.35, { clearcoat: 1, clearcoatRoughness: 0.04 });   // (a deeper shade of it)
		const servo = std(0x17161c, 0.32, 0.35, { clearcoat: 0.4, clearcoatRoughness: 0.25 });   // (black servo cases, a little sheen)
		const servoCap = std(0x2a2932, 0.45, 0.2);
		const horn = std(0xb4bac4, 0.22, 0.9);
		const screw = std(0xd8dde4, 0.15, 1);
		const rubber = std(0x1e1c22, 0.85, 0);
		const label = std(0xeceae4, 0.6, 0);
		const wire = std(0x101014, 0.4, 0.1);
		const glowCol = glowMat(col, 2.2);
		const B = (w, h, d, mat, parent, x, y, z, e = 0.22) => mesh(superBox(w, h, d, e, e, e, 24), mat, parent, x, y, z);
		// a servo: a rounded black case, a darker cap, a silver output horn with four screws, a white label
		function servoBlock(parent, w, h, d, x, y, z, side = 1) {
			const s = new THREE.Group();
			s.position.set(x, y, z);
			parent.add(s);
			B(w, h, d, servo, s, 0, 0, 0);
			B(w * 1.02, h * 0.18, d * 1.02, servoCap, s, 0, h * 0.42, 0, 0.3);
			const hornAt = new THREE.Group();
			hornAt.position.set(side * (w / 2 + 0.004), h * 0.25, 0);
			hornAt.rotation.z = Math.PI / 2;
			s.add(hornAt);
			mesh(CYL(Math.min(d, h) * 0.34, Math.min(d, h) * 0.34, 0.012, 24), horn, hornAt);
			for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2 + 0.6; mesh(CYL(0.0045, 0.0045, 0.016, 8), screw, hornAt, Math.cos(a) * Math.min(d, h) * 0.22, 0, Math.sin(a) * Math.min(d, h) * 0.22); }
			const l = mesh(new THREE.PlaneGeometry(w * 0.5, h * 0.3), label, s, 0, -h * 0.1, d / 2 + 0.002);
			l.castShadow = false;
			return s;
		}
		// screw heads round a panel's corners
		const screws = (parent, w, h, x, y, z) => { for (const sx of [-1, 1]) for (const sy of [-1, 1]) mesh(CYL(0.006, 0.006, 0.006, 10), screw, parent, x + sx * w / 2, y + sy * h / 2, z).rotation.x = Math.PI / 2; };

		// (nothing on the floor under them: the user asked; their own shadow grounds them)

		// the hips: a servo chassis (p.hips rises and falls with the gait; the legs hang from it)
		const hips = new THREE.Group();
		hips.position.y = hipY();
		g.add(hips);
		p.hips = hips;
		B(0.26, 0.085, 0.15, servo, hips, 0, 0.025, 0);
		B(0.2, 0.03, 0.12, servoCap, hips, 0, 0.07, 0, 0.3);

		// the legs: a hip servo, a moulded knee cap over the knee servo, a shin servo, a chunky foot
		p.legs = [-1, 1].map(function (s) {
			const hip = new THREE.Group();
			hip.position.set(s * 0.085, -0.01, 0);
			hips.add(hip);
			servoBlock(hip, 0.07, RB.leg + 0.03, 0.085, 0, -RB.leg / 2 + 0.005, 0, s);
			const knee = new THREE.Group();
			knee.position.y = -RB.leg;
			hip.add(knee);
			const cap = mesh(superBox(0.1, 0.11, 0.07, 0.5, 0.35, 0.35, 28), shell, knee, s * 0.008, 0.012, 0.045);
			cap.rotation.x = -0.15;
			mesh(CYL(0.007, 0.007, 0.01, 10), screw, knee, s * 0.008, 0.02, 0.083).rotation.x = Math.PI / 2;
			servoBlock(knee, 0.062, RB.leg, 0.075, 0, -RB.leg / 2, -0.005, -s);
			const ankle = new THREE.Group();
			ankle.position.y = -RB.leg;
			knee.add(ankle);
			const ah = mesh(CYL(0.028, 0.028, 0.08, 20), horn, ankle);
			ah.rotation.z = Math.PI / 2;
			// the foot: a moulded shoe in the paint, a rubber sole with a lip of trim, a toe bumper
			mesh(superBox(0.11, 0.065, 0.19, 0.45, 0.15, 0.32, 28), shell, ankle, 0, -0.058, 0.03);
			mesh(superBox(0.118, 0.022, 0.198, 0.2, 0.2, 0.3, 24), trim, ankle, 0, -0.088, 0.03);
			mesh(superBox(0.114, 0.018, 0.194, 0.2, 0.2, 0.3, 24), rubber, ankle, 0, -0.106, 0.03);
			mesh(superBox(0.1, 0.035, 0.03, 0.5, 0.5, 0.5, 20), rubber, ankle, 0, -0.075, 0.125);
			return { hip, knee, ankle };
		});

		// everything above the hips leans as one (p.upper)
		const upper = new THREE.Group();
		upper.position.y = 0.07;
		hips.add(upper);
		p.upper = upper;
		// the torso: a moulded shell, a grille and a status light on its chest, screws, side vents
		const body = new THREE.Group();
		body.scale.setScalar(RB.torso);
		upper.add(body);
		mesh(superBox(0.28, 0.2, 0.22, 0.38, 0.25, 0.3, 36), shell, body, 0, 0.11, 0);
		const chest = new THREE.Group();
		chest.position.set(0, 0.11, 0.108);
		body.add(chest);
		B(0.15, 0.1, 0.02, servo, chest, -0.02, 0, 0, 0.3);
		for (let k = 0; k < 3; k++) B(0.1, 0.012, 0.012, servoCap, chest, -0.035, 0.03 - k * 0.028, 0.011, 0.5);
		p.led = mesh(SPH(0.013, 12), glowCol.clone(), chest, 0.045, 0.025, 0.012);
		screws(chest, 0.2, 0.15, 0, 0, 0.004);
		for (const sx of [-1, 1]) for (let k = 0; k < 3; k++) B(0.012, 0.012, 0.11, servo, body, sx * 0.14, 0.15 - k * 0.03, -0.01, 0.5);
		servoBlock(body, 0.08, 0.1, 0.09, 0.07, 0.2, -0.04, 1);
		// a loom of wires round the back, from the neck down into the hips
		tube(body, [[-0.05, 0.25, -0.06], [-0.11, 0.18, -0.12], [-0.12, 0.05, -0.1], [-0.08, -0.04, -0.06]], 0.007, 0.007, wire, 6, 18);
		tube(body, [[-0.04, 0.25, -0.05], [-0.09, 0.17, -0.13], [-0.1, 0.06, -0.12], [-0.06, -0.04, -0.07]], 0.006, 0.006, trim, 6, 18);

		// the neck: two servo blocks with a cable loop, leaning forward a touch
		const neck = new THREE.Group();
		neck.position.set(0, 0.215 * RB.torso, 0.03);
		neck.rotation.x = RB.neckTilt;
		upper.add(neck);
		servoBlock(neck, 0.065, 0.1, 0.075, 0, 0.05, 0, 1);
		servoBlock(neck, 0.06, 0.08, 0.07, 0, 0.13, 0.005, -1);
		tube(neck, [[-0.035, 0.17, -0.02], [-0.075, 0.1, -0.05], [-0.06, 0.02, -0.03], [-0.03, -0.01, -0.02]], 0.006, 0.006, wire, 6, 14);

		// the head (p.head): a moulded loaf, round on top and flat beneath, its brow overhanging a
		// recessed dark face; a band of trim round its base; a camera eye off to one side
		const head = new THREE.Group();
		head.position.set(0, 0.185, 0.02);
		neck.add(head);
		head.scale.setScalar(RB.head);
		p.head = head;
		mesh(superBox(0.42, 0.26, 0.44, 0.34, 0.18, 0.32, 48), shell, head, 0, 0.14, 0);   // (its top flat enough for the plate to sit on)
		mesh(superBox(0.44, 0.04, 0.46, 0.2, 0.2, 0.32, 40), trim, head, 0, 0.02, 0);
		const face = mesh(superBox(0.34, 0.17, 0.06, 0.45, 0.3, 0.3, 32), std(0x2a2c34, 0.25, 0.4, { clearcoat: 0.8, clearcoatRoughness: 0.1 }), head, 0, 0.115, 0.205);
		face.scale.z = 0.8;
		mesh(superBox(0.36, 0.035, 0.07, 0.5, 0.5, 0.4, 28), shell, head, 0, 0.215, 0.205);   // (the brow, over the face)
		// panel seams and screws on the shell
		for (const sx of [-1, 1]) {
			B(0.004, 0.17, 0.3, servo, head, sx * 0.212, 0.13, -0.02, 0.5);
			mesh(CYL(0.008, 0.008, 0.01, 10), screw, head, sx * 0.214, 0.06, 0.15).rotation.z = Math.PI / 2;
			mesh(CYL(0.008, 0.008, 0.01, 10), screw, head, sx * 0.214, 0.06, -0.17).rotation.z = Math.PI / 2;
		}
		// the side fins, in trim
		const ear = new THREE.Shape();
		ear.moveTo(0, 0); ear.quadraticCurveTo(0.09, 0.02, 0.1, 0.1); ear.lineTo(0.07, 0.11); ear.quadraticCurveTo(0.06, 0.04, 0, 0.03); ear.lineTo(0, 0);
		for (const s of [-1, 1]) {
			const e = slab(ear, 0.014, 0.008, trim, head);
			e.position.set(s * 0.222, 0.0, -0.08);
			e.rotation.y = -s * Math.PI / 2;
		}
		// the eye: a lens barrel standing out of the face, a ring of trim, a chrome bezel,
		// dark glass with a glowing iris deep inside and a glint across it
		const eye = new THREE.Group();
		eye.position.set(0.07, 0.115, 0.232);
		eye.scale.setScalar(RB.eye);
		head.add(eye);
		const barrel = mesh(CYL(0.062, 0.066, 0.045, 36), servo, eye, 0, 0, 0.01);
		barrel.rotation.x = Math.PI / 2;
		mesh(new THREE.TorusGeometry(0.06, 0.016, 14, 40), trim, eye, 0, 0, 0.034);
		mesh(new THREE.TorusGeometry(0.043, 0.006, 10, 36), horn, eye, 0, 0, 0.04);
		const glass = mesh(lathe([[0, 0.012], [0.03, 0.009], [0.042, 0]], 32, 10), std(0x05060a, 0.02, 0.6, { clearcoat: 1, clearcoatRoughness: 0, envMapIntensity: 2 }), eye, 0, 0, 0.03);
		glass.rotation.x = Math.PI / 2;
		p.iris = mesh(new THREE.RingGeometry(0.008, 0.02, 24), glowMat(0x7ad8ff, 1.8, { side: THREE.DoubleSide }), eye, 0, 0, 0.037);
		mesh(new THREE.CircleGeometry(0.007, 12), MAT.white, eye, 0.016, 0.016, 0.044);
		mesh(new THREE.CircleGeometry(0.004, 10), MAT.white, eye, -0.012, -0.01, 0.043);
		p.eyes = [eye];

		// the plate: a white china plate resting right on top of the head, a band of their
		// colour round its rim to say whose robot it is
		const HEAD_TOP = 0.27;   // (the head block's top: 0.14 + 0.26 / 2)
		const plate = new THREE.Group();
		plate.position.set(0, HEAD_TOP - 0.012 * RB.plate - 0.003, 0);   // (its foot right down on the top of the head, a touch sunk in, whatever the plate's size)
		plate.scale.setScalar(RB.plate);
		head.add(plate);
		p.plate = plate;
		const china = std(0xfbfaf6, 0.12, 0, { clearcoat: 1, clearcoatRoughness: 0.03 });
		mesh(lathe([[0, 0.004], [0.1, 0.004], [0.11, 0], [0.12, 0.004], [0.2, 0.012], [0.26, 0.036], [0.285, 0.05], [0.28, 0.056], [0.255, 0.046], [0.19, 0.024], [0, 0.02]], 56, 30), china, plate, 0, 0.012, 0);
		const band = std(col, 0.18, 0.05, { clearcoat: 1, clearcoatRoughness: 0.03, emissive: col, emissiveIntensity: 0.12 });
		mesh(lathe([[0.212, 0.039], [0.24, 0.05], [0.268, 0.062], [0.284, 0.068], [0.279, 0.0695], [0.262, 0.0625], [0.236, 0.0515], [0.21, 0.0405]], 64, 12), band, plate, 0, 0, 0);
		p.hold = new THREE.Group();
		p.hold.position.y = 0.04;
		plate.add(p.hold);

		shadows(g);
		g.scale.setScalar(RB.scale);
		p.phase = Math.random() * 6;
		p.stride = 0;
		return p;
	}

	// A robot's body for a moment: its walk (the legs turning over with the ground covered),
	// a pose for what it's doing, its head held upright, its eye and chest light. The game
	// and the ROBOT LAB both drive it. o: { dt, time, clock (real seconds), i, speed (m/s),
	// held, act ({ kind, t }), working (a station's kind, or null), onStep(k) }.
	function animateBot(m, o) {
		const { dt, time, i, speed } = o;
		// walking: the legs turn over with the ground covered (half a cycle a step), so the
		// feet plant instead of sliding; the stride opens up as they get going
		m.stride = lerp(m.stride, clamp(speed / 0.8, 0, 1), 1 - Math.exp(-dt * 12));
		m.phase += Math.min(Math.PI * speed * dt / (RB.step * RB.scale), 32 * dt);
		if (m.stride < 0.05) m.phase = Math.round(m.phase / Math.PI) * Math.PI;   // (stopped: feet together)
		// a footstep each time a foot comes down (its phase passing a quarter turn), once moving
		const plant = Math.floor((m.phase - Math.PI / 2) / Math.PI);
		if (m.plant !== undefined && plant !== m.plant && m.stride > 0.15 && o.onStep) o.onStep(m.stride);
		m.plant = plant;
		const st = m.stride, ph = m.phase;
		// a pose for what they're doing: lean in, dip the head, squat, shake
		let lean = (0.04 + st * 0.12) * RB.lean, nod = 0, squat = 0, shake = 0;
		if (o.held) nod -= 0.04;   // (head up, carefully: there's food on it)
		if (o.working === 'stir') { lean = 0.25; shake = Math.sin(time * 8) * 0.12; }
		const a = o.act;
		if (a) {
			const u = clamp(a.t / ACT_TIME, 0, 1), pulse = Math.sin(u * Math.PI);
			if (a.kind === 'chop') { lean = 0.3; nod = Math.abs(Math.sin(u * Math.PI * 3)) * 0.45; }
			else if (a.kind === 'grab' || a.kind === 'take' || a.kind === 'put' || a.kind === 'serve') { lean = lerp(lean, 0.38, pulse); nod = 0.35 * pulse; squat = 0.06 * pulse; }
			else if (a.kind === 'bin') { lean = lerp(lean, 0.5, pulse); nod = 0.5 * pulse; }
			else if (a.kind === 'flip' || a.kind === 'jab') { lean = 0.25; nod = 0.4 * pulse; }
			else if (a.kind === 'pump') { squat = 0.12 * pulse; }
			else if (a.kind === 'douse') { lean = 0.2; shake = Math.sin(a.t * 40) * 0.2; }
		}
		// each leg: sin(q) is where its foot is (back -1 .. forward +1); while cos(q) > 0 it's
		// swinging forward through the air, knee folding up to clear the floor, then reaching
		// out nearly straight to plant; on the ground it stays straight and pushes back
		const LEG = RB.leg;
		const th = Math.acos(clamp(1 - squat / (2 * LEG), -1, 1));   // (knees bent for a squat)
		const reach = Math.asin(clamp(RB.step / (4 * LEG), 0, 0.9)) * st * RB.reach;   // (the hip's swing either way)
		let lowest = 0;
		for (let j = 0; j < 2; j++) {
			const L = m.legs[j], q = ph + j * Math.PI, air = Math.max(0, Math.cos(q));
			const hf = th + reach * Math.sin(q) + air * RB.lift * st;                // (thigh, forward of straight down)
			const kf = 2 * th + 0.08 * st + Math.pow(air, 1.5) * RB.knee * st;      // (knee, folded back)
			L.hip.rotation.x = -hf;
			L.knee.rotation.x = kf;
			L.ankle.rotation.x = hf - kf - air * 0.25 * st * Math.sin(q);           // (foot level; toes down as it lifts)
			lowest = Math.max(lowest, LEG * Math.cos(hf) + LEG * Math.cos(hf - kf));
		}
		// the hips ride on whichever leg is down, so they bob as it straightens under them
		m.hips.position.y = 0.12 + lowest + Math.sin(time * 2.4) * 0.004 * (1 - st);
		m.hips.rotation.z = Math.sin(ph) * 0.07 * st * RB.sway + shake * 0.3;
		m.hips.rotation.y = Math.sin(ph) * 0.12 * st * RB.twist;   // (a little twist with each step)
		const ease = Math.min(1, dt * 14);
		m.upper.rotation.x = lerp(m.upper.rotation.x, lean, ease);
		m.upper.rotation.z = lerp(m.upper.rotation.z, -Math.sin(ph) * 0.05 * st * RB.sway + shake, ease);
		// the head sits upright whatever the body's doing (it only tips for a nod): it takes
		// back the neck's forward set, the lean, and the hips' and body's sway
		m.head.rotation.x = lerp(m.head.rotation.x, nod - m.upper.rotation.x - RB.neckTilt, ease);
		m.head.rotation.z = -(m.upper.rotation.z + m.hips.rotation.z);
		// (turning, the head lags a beat behind the body, then catches up)
		const yawRate = m.prevYaw === undefined ? 0 : Math.atan2(Math.sin(m.yaw - m.prevYaw), Math.cos(m.yaw - m.prevYaw)) / Math.max(dt, 0.001);
		m.prevYaw = m.yaw;
		m.headLag = lerp(m.headLag || 0, clamp(-yawRate * 0.07, -0.5, 0.5), Math.min(1, dt * 8));
		m.headLook = lerp(m.headLook || 0, st > 0.2 ? 0 : Math.sin(time * 0.7 + i) * 0.25, Math.min(1, dt * 3));
		m.head.rotation.y = m.headLook + m.headLag;
		// the chest light breathes; the iris opens wide while they're busy
		m.led.scale.setScalar(0.75 + 0.35 * (0.5 + 0.5 * Math.sin(o.clock * 3 + i * 1.7)));
		const wide = a || o.working ? 1.35 : o.held ? 1.1 : 1;
		m.iris.scale.setScalar(lerp(m.iris.scale.x, wide, Math.min(1, dt * 8)));
		m.eyes.forEach((e) => { e.scale.y = (o.clock + i * 0.7) % 3.5 < 0.12 ? 0.2 : 1; });
	}

	/* ---------- 3D: portals, the manager, particles ---------- */

	const ringsLive = new Set(), ringPool = [];
	function buildPortal() {
		const g = new THREE.Group();
		const face = new THREE.Group();
		face.rotation.x = -PITCH;
		g.add(face);
		const disc = mesh(new THREE.CircleGeometry(0.6, 40), glowMat(0xffffff, 0.9, { map: TEX.swirl, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }), face);
		const r1 = mesh(new THREE.TorusGeometry(0.64, 0.06, 10, 48), glowMat(0x3af2ff, 2.4), face);
		const r2 = mesh(new THREE.TorusGeometry(0.74, 0.03, 8, 48), glowMat(0xff2d8f, 2.4), face);
		const hold = new THREE.Group();
		g.add(hold);
		return { g, disc, r1, r2, hold };
	}

	const manager = (function () {
		const g = new THREE.Group();
		sets[1].add(g);
		mesh(CYL(0.06, 0.06, 6, 10), MAT.black, g, 0, 3.7, -0.2);
		mesh(BOX(2.1, 1.55, 1.3), std(0x5a605c, 0.45, 0.6), g, 0, 0, 0);
		mesh(BOX(1.9, 1.3, 0.06), MAT.black, g, 0, 0, 0.66);
		mesh(new THREE.PlaneGeometry(1.75, 1.18), glowMat(0xffffff, 1.6, { map: TEX.crt }), g, 0, 0, 0.7);
		for (const x of [-0.5, 0.5]) limb(g, [x, 0.77, 0], [x * 1.6, 1.4, 0], 0.025, MAT.steel);
		mesh(SPH(0.07, 10), glowMat(0xff2d8f, 2), g, -0.8, 1.42, 0);
		mesh(SPH(0.07, 10), glowMat(0x9dff3a, 2), g, 0.8, 1.42, 0);
		g.visible = false;
		return shadows(g);
	})();

	const parts3 = [];
	function puff(wall, x, y, z, o) {
		let p = parts3.find((q) => !q.alive);
		if (!p) {
			if (parts3.length >= 160) return;
			p = { s: new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX.soft, transparent: true, depthWrite: false })) };
			parts3.push(p);
		}
		Object.assign(p, { alive: true, age: 0, life: o.life || 1, vx: o.vx || 0, vy: o.vy === undefined ? 0.6 : o.vy, vz: o.vz || 0, s0: o.size || 0.3, s1: o.grow || (o.size || 0.3) * 2.2, a: o.alpha || 0.6 });
		p.s.material.color.set(o.color || 0x777777);
		if (o.glow) p.s.material.color.multiplyScalar(o.glow);
		p.s.material.blending = o.add ? THREE.AdditiveBlending : THREE.NormalBlending;
		p.s.position.set(x, y, z);
		p.s.visible = true;
		sets[wall].add(p.s);
	}
	function stepPuffs(dt) {
		for (const p of parts3) {
			if (!p.alive) continue;
			p.age += dt;
			const k = p.age / p.life;
			if (k >= 1) { p.alive = false; p.s.visible = false; continue; }
			p.s.position.x += p.vx * dt;
			p.s.position.y += p.vy * dt;
			p.s.position.z += p.vz * dt;
			p.s.scale.setScalar(lerp(p.s0, p.s1, k));
			p.s.material.opacity = p.a * (k < 0.15 ? k / 0.15 : 1 - (k - 0.15) / 0.85);
		}
	}
	const rates = {};
	// fn() about `per` times a second
	function every(key, per, dt, fn) {
		rates[key] = (rates[key] || Math.random()) + dt * per;
		while (rates[key] >= 1) { rates[key] -= 1; fn(); }
	}
	const rnd1 = () => Math.random() - 0.5;
	const smoke = (w, x, y, z, k = 1) => puff(w, x + rnd1() * 0.4, y, z + rnd1() * 0.3, { color: 0xc8c0d8, size: 0.3 * k, grow: 1.1 * k, life: 2.2, vy: 0.7, vx: rnd1() * 0.2, alpha: 0.45 });

	/* ---------- 3D: every frame ---------- */

	const chefs3 = [];
	let introT = 0;
	let rt = 0;   // (real time, for what moves whatever the game's doing)

	let lowT = 0;
	function update3D(dt) {
		if ((lowT -= dt) <= 0 || rt < 0.1) { lowT = 0.2; lowPoly(scene); }   // (low poly: whatever's been built since)
		itemsLive.clear();
		for (const f of fans) f.rotation.z -= dt * 7;
		stepSunbeams(rt);
		for (const s of signs) {
			const flick = Math.sin(rt * 23 + s.seed * 5) > -0.94 && Math.sin(rt * 2.7 + s.seed) > -0.97;
			s.m.material.color.setScalar(flick ? s.k : 0.25);
		}

		// the stations
		for (const s of stations) {
			const p = station3d[s.kind];
			const w = s.wall, cx = s.sx, cz = s.sz;
			const hot = s.state === 'work' || s.state === 'done';
			const k = s.kind;
			if (k === 'chop') {
				// the drums churn: idling, faster with food in, flat out on a tap; the chamber shudders
				const spin = (1.2 + (s.state === 'work' ? 3 : 0) + s.hit * 28) * dt;
				p.drums[0].rotation.x += spin;
				p.drums[1].rotation.x -= spin;
				p.fan.rotation.x += spin * 3;
				p.body.position.x = s.hit * Math.sin(rt * 90) * 0.03;
				p.body.rotation.z = s.hit * Math.sin(rt * 70) * 0.015;
				const heat = s.state === 'work' ? 0.6 + s.hit * 0.8 : 0.25;
				p.maw.material.opacity = 0.35 + heat * 0.5;
				p.window.material.opacity = 0.25 + heat * 0.6 + Math.sin(rt * 23) * 0.05 * heat;
				if (s.hit > 0.5) every('chop-bits', 30, dt, () => puff(w, cx + rnd1() * 0.3 * MS, ISLAND.y + MS * 1.6, cz + rnd1() * 0.2 * MS, { color: s.item ? INGS[s.item.ing].colour : 0xffe12a, size: 0.035, grow: 0.02, life: 0.5, vy: 1.6, vx: rnd1() * 1.4, vz: rnd1() * 0.8, glow: 1.4, alpha: 1 }));
			}
			else if (k === 'fry') {
				p.oilMat.emissiveIntensity = s.item ? (s.state === 'burnt' ? 0.15 : 0.9 + Math.sin(rt * 9) * 0.1) : 0.25;
				p.light.intensity = s.item && s.state !== 'burnt' ? 5 : 0;
				p.display.material.color.set(s.state === 'burnt' ? 0xff3020 : hot ? 0xffc21a : 0x333333).multiplyScalar(1.6);
				if (hot) every('fry', 14, dt, () => puff(w, cx + rnd1() * 1.6 * MS, ISLAND.y + MS * 0.95, cz + rnd1() * 0.8 * MS, { color: 0xfff0b0, size: 0.06, grow: 0.12, life: 0.5, vy: 0.5, glow: 1.5, add: true, alpha: 0.8 }));
				if (hot) every('fry-steam', 3, dt, () => smoke(w, cx, ISLAND.y + MS * 1.0, cz, 0.8));
			} else if (k === 'grill') {
				p.glow.color.set(0xff6a1a).multiplyScalar(s.item && s.state !== 'burnt' ? 1.8 + Math.sin(rt * 12) * 0.3 : 0.3);
				p.light.intensity = s.item && s.state !== 'burnt' ? 6 + Math.sin(rt * 17) * 1.5 : 0;
				if (s.state === 'work') {
					every('grill', 4, dt, () => smoke(w, cx, ISLAND.y + MS * 0.8, cz, 0.9));
					every('grill-spark', 8, dt, () => puff(w, cx + rnd1() * 2 * MS, ISLAND.y + MS * 0.6, cz + rnd1(), { color: 0xffa040, size: 0.05, grow: 0.03, life: 0.7, vy: 1.4, vx: rnd1(), glow: 2, add: true, alpha: 1 }));
				}
			} else if (k === 'stir') {
				p.paddle.rotation.z = Math.sin(s.paddle) * 0.45;
				p.paddle.rotation.x = Math.cos(s.paddle * 0.7) * 0.2;
				every('stir', s.item ? 6 : 1.5, dt, () => puff(w, cx + rnd1() * 1.3 * MS, ISLAND.y + MS * 0.92, cz + rnd1() * 0.9 * MS, { color: 0x9dff3a, size: 0.08, grow: 0.2, life: 0.6, vy: 0.2, glow: 1.4, add: true, alpha: 0.8 }));
			} else if (k === 'press') {
				const kk = s.state === 'work' ? s.prog : s.state === 'done' ? 1 : 0;
				const y = lerp(1.62, 0.78, kk) - s.hit * 0.12;
				p.plate.position.y = y;
				p.rod.position.y = (y + 1.86) / 2;
				p.rod.scale.y = 1.86 - y;
				p.beacon.material.color.set(0xe9ff4a).multiplyScalar(s.state === 'work' && Math.sin(rt * 10) > 0 ? 3 : 0.4);
			} else if (k === 'inject') {
				p.needle.position.y = s.state === 'work' ? 1.25 + Math.sin(rt * 4) * 0.05 : 1.55;
				p.fluid.emissiveIntensity = s.lock > 0 ? 2.5 : 0.9;
				every('inject', 4, dt, () => puff(w, cx + rnd1() * 0.9 * MS, ISLAND.y + MS * 0.3, cz + rnd1() * 0.6 * MS, { color: 0xe0a0ff, size: 0.05, grow: 0.08, life: 1.1, vy: 0.9, glow: 1.5, add: true, alpha: 0.8 }));
			} else if (k === 'warp') {
				const on = s.state === 'work';
				TEX.swirl.rotation = rt * (on ? 6 : 0.8);
				p.window.color.setScalar(on ? 2.4 : 0.55);
				p.light.intensity = on ? 7 : 0;
				p.dial.rotation.z = -rt * (on ? 8 : 0.3);
			} else if (k === 'salt') {
				p.shaker.rotation.z = Math.sin(rt * 34) * 0.3 * s.hit;
				p.shaker.position.y = SALT_Y + s.hit * 0.1;
				if (s.hit > 0.4) every('salt', 24, dt, () => puff(w, cx + rnd1() * 0.3 * MS, ISLAND.y + MS * 1.0, cz + rnd1() * 0.3 * MS, { color: 0xd8ffd0, size: 0.025, grow: 0.015, life: 0.6, vy: -0.9, glow: 2, add: true, alpha: 1 }));
			} else if (k === 'cryo') {
				const on = s.state === 'work';
				p.light.intensity = on ? 5 : 0.5;
				p.nozzle.material.color.set(0x8fdcff).multiplyScalar(on ? 3 : 1.2);
				if (on) every('cryo', 22, dt, () => puff(w, cx + 0.55 + rnd1() * 0.2 * MS, ISLAND.y + MS * 1.25, cz - 0.1, { color: 0xd8f4ff, size: 0.12, grow: 0.5, life: 0.7, vx: -1.0 + rnd1() * 0.4 * MS, vy: -1.1, vz: 0.3, alpha: 0.55, glow: 1.3 }));
			}
			// the food in it
			const item = s.kind === 'warp' && s.state === 'work' ? null : s.item;   // (warping food is elsewhere until it's back)
			const v = syncItem(s, item, p.g, 0, 0.55 + (s.state === 'done' ? 0.06 + Math.sin(rt * 5) * 0.05 : 0), 0.9, 1.3);   // (in front of the machine's sprite)
			// the machine's sprite: shuddering when tapped, throbbing as it works
			if (p.sprite) {
				const base = 0.7 / MS, bw = p.sprite.userData.w || (p.sprite.userData.w = p.sprite.scale.x);
				const throb = s.state === 'work' ? Math.sin(rt * 14) * 0.025 : 0;
				p.sprite.position.x = s.hit * Math.sin(rt * 80) * 0.06;
				p.sprite.scale.set(bw * (1 + s.hit * 0.06 - throb), base * (1 - s.hit * 0.05 + throb), 1);
			}
			if (v && k === 'fry' && s.state === 'work') v.position.y -= 0.12;
			if (v && k === 'chop' && s.state === 'work') v.position.y -= s.prog * 0.25;   // (sinking into the teeth)
			if (v && k === 'press') v.scale.y = 1.3 * (1 - (s.state === 'work' ? s.prog : 1) * 0.35);
			if (s.state === 'burnt') every('burnt-' + k, 3, dt, () => smoke(w, cx, ISLAND.y + MS * 1.0, cz, 1.1));
			// fire
			p.fire.visible = s.fire > 0;
			if (s.fire > 0) {
				p.flames.forEach((f, n) => {
					const ph = rt * 9 + n * 1.7;
					f.scale.set(1, 0.8 + Math.sin(ph) * 0.35 + (n % 3) * 0.2, 1);
					f.position.y = 0.9 + f.scale.y * 0.3;
				});
				every('fire-' + k, 7, dt, () => smoke(w, cx, ISLAND.y + MS * 1.6, cz, 1.6));
				every('ember-' + k, 10, dt, () => puff(w, cx + rnd1() * 2 * MS, ISLAND.y + MS * 0.8, cz + rnd1(), { color: 0xffa040, size: 0.06, grow: 0.03, life: 1.0, vy: 1.8, vx: rnd1() * 0.6 * MS, glow: 2.2, add: true, alpha: 1 }));
			}
		}

		// the food piles: one jumps when it's grabbed from; a jammed one rattles; and the binner
		buildPiles();
		disp3d.forEach((d3, k) => {
			const d = disp[k];
			if (!d) return;
			d.flash = Math.max(0, d.flash - dt * 2.5);
			d.shake = Math.max(0, d.shake - dt * 3);
			const jam = d.jam > 0 ? 0.015 * Math.sin(rt * 50) : 0;
			d3.g.scale.set(1 + d.flash * 0.12, 1 - d.flash * 0.1 + d.flash * 0.2 * Math.sin(d.flash * 9), 1 + d.flash * 0.12);
			d3.g.children.forEach((c) => { c.position.x = jam * 3 + (d.shake ? rnd1() * 0.04 * d.shake : 0); });
		});
		binFlash = Math.max(0, binFlash - dt * 2);
		bin3d.swirl.rotation.z = -rt * (2.5 + binFlash * 10);
		bin3d.g.scale.setScalar(1 + binFlash * 0.12);

		// the mutants
		const n = windowsNow();
		for (let k = 0; k < 4; k++) {
			const c = customers[k];
			if (!c) continue;
			if (!c.model) { c.model = mutantModel(c.type, c); sets[1].add(c.model.g); }
			const m = c.model;
			const qa = (c.x - W) / W;
			const qp = wallPoint(1, qa, QUEUE_D);
			const pl = custPlace(c);
			c.px = pl.x; c.pz = pl.z; c.moving = pl.walking;
			const panic = c.state === 'wait' && c.left / c.patience < 0.25;
			const ph = pl.walk / 0.32 * Math.PI;   // (the stride)
			m.g.position.set(pl.x + (panic ? Math.sin(rt * 45) * 0.03 : 0), pl.y + (pl.walking ? Math.abs(Math.sin(ph)) * 0.035 : Math.sin(rt * 2 + c.seed) * 0.03), pl.z);
			if (c.yaw === undefined) c.yaw = pl.yaw;
			c.yaw += Math.atan2(Math.sin(pl.yaw - c.yaw), Math.cos(pl.yaw - c.yaw)) * Math.min(1, dt * 9);   // (turning, not snapping)
			m.g.rotation.y = c.yaw;
			if (m.card) {   // (a cut-out: always square to the camera, never flipped (the user asked); waddling as they walk; bobbing as they talk)
				const toCam = faceEye(pl.x, pl.z);
				m.card.rotation.y = toCam - c.yaw;
				m.sprite.rotation.z = pl.walking ? Math.sin(ph) * 0.07 : 0;
				m.sprite.scale.y = c.sayT > 0 && c.state !== 'leave' ? 1 + Math.abs(Math.sin(rt * 14 + c.seed)) * 0.035 : 1;
			}
			if (m.legs) m.legs.forEach((h, j) => { h.rotation.x = lerp(h.rotation.x, pl.walking ? Math.sin(ph) * 0.5 * (j ? 1 : -1) : 0, Math.min(1, dt * 14)); });
			const sq = c.state === 'eat' ? Math.sin(c.stateT * 12) * 0.06 : 0;
			const sc = Math.min(0.85, colW(n) / W * 2 * QUEUE_D / 1.7) * (c.recipe === FEAST ? 1.1 : 1);   // (as wide as its window)
			m.g.scale.set(sc * (1 + sq), sc * (1 - sq), sc);
			const angry = c.state === 'angry' || panic;
			// breathing; the veins glowing in a slow pulse, red and fast when cross, bright when eating
			const breathe = 1 + Math.sin(rt * 1.7 + c.seed) * 0.012;
			m.g.scale.y *= breathe;
			m.skin.emissive.set(angry ? 0xff2a10 : c.state === 'eat' ? 0x7aff4a : m.skin.userData.glow);
			m.skin.emissiveIntensity = angry ? 1.4 + Math.sin(rt * 10) * 0.6 : c.state === 'eat' ? 1.8 : 0.35 + Math.sin(rt * 2 + c.seed) * 0.15;
			// the eyes: on the nearest robot at the front, else on us; blinking now and then;
			// narrowed when cross, wide when panicking
			let tx = 0, ty = EYE, tz = 0, best = Infinity;
			for (const r of chefs3) if (r && r.g.visible && r.wallAt === 1 && r.x !== undefined) { const dd = Math.abs(r.x - qp.x); if (dd < best) { best = dd; tx = r.x; ty = 0.8; tz = r.z; } }
			const my = 1.6 * sc, dx = tx - pl.x, dz = tz - pl.z;
			const yawOff = clamp(Math.atan2(Math.sin(Math.atan2(dx, dz) - m.g.rotation.y), Math.cos(Math.atan2(dx, dz) - m.g.rotation.y)), -0.6, 0.6);
			const pitchOff = clamp(Math.atan2(ty - my, Math.hypot(dx, dz)), -0.5, 0.4);
			m.blink -= dt;
			if (m.blink < -0.14) m.blink = 1.8 + Math.random() * 3.5;
			const shut = m.blink < 0 ? 1 : 0;
			for (const e of m.eyes) {
				e.look.rotation.y = lerp(e.look.rotation.y, yawOff, Math.min(1, dt * 6));
				e.look.rotation.x = lerp(e.look.rotation.x, -pitchOff, Math.min(1, dt * 6));
				if (e.lid) e.lid.rotation.x = lerp(e.lid.rotation.x, shut ? 1.5 : angry ? e.open + 0.55 : panic ? e.open - 0.25 : e.open, Math.min(1, dt * (shut ? 40 : 12)));
			}
			const talking = c.sayT > 0 && c.state !== 'leave';
			// the eyebrows: knitted down and in when cross, shot up in a panic, lifting as they talk
			for (const b of m.brows) {
				const s2 = b.side || 1;
				b.g.rotation.z = lerp(b.g.rotation.z, angry ? -s2 * 0.4 : panic ? s2 * 0.25 : 0, Math.min(1, dt * 10));
				b.g.position.y = lerp(b.g.position.y, b.y + (angry ? -0.014 : panic ? 0.02 : talking ? Math.abs(Math.sin(rt * 7 + c.seed)) * 0.008 : 0), Math.min(1, dt * 10));
			}
			emote(m, c, angry, panic, talking, clamp(yawOff / 0.3, -1, 1), rt + c.seed);
			// the mouth: working while they talk
			for (const mo of m.mouths) mo.scale.y = lerp(mo.scale.y, talking ? 0.6 + Math.abs(Math.sin(rt * 15 + c.seed)) * 1.4 : angry ? 0.7 : 1, Math.min(1, dt * 18));
			if (m.heads) m.heads.forEach((h, j) => { h.rotation.z = (j ? 0.16 : -0.16) + Math.sin(rt * 2.2 + j * 2) * 0.08; h.position.y = 1.75 + Math.sin(rt * 3 + j * 2) * 0.03; });
			if (m.head) { m.head.position.z = 0.05 + Math.max(0, Math.sin(rt * 6)) * 0.06; }   // (the pigeon's head, bobbing)
			if (m.brain) m.brain.scale.set(1 + Math.sin(rt * 3) * 0.02, 0.75 + Math.sin(rt * 3) * 0.02, 0.95);
			if (m.arms) m.arms.forEach((a, j) => { a.rotation.z = Math.sin(rt * 3 + j) * 0.25; a.rotation.x = Math.cos(rt * 2.4 + j) * 0.2; });
			if (m.crown) m.crown.rotation.y = rt * 0.6;
			// what's been handed over so far, on the counter in front of them
			c.parts.forEach((part, j) => {
				const tp = wallPoint(1, qa, CT.d + 0.3);
				const off = (j - (c.parts.length - 1) / 2) * 0.32;
				syncItem(part, part.filled && c.state !== 'leave' ? part.item : null, sets[1], tp.x + off, CT.y + 0.03, tp.z, 0.4);
			});
		}
		// (mutants gone: their models go too)
		for (const m of Object.values(mutantModels)) if (m.g.parent && !customers.some((c) => c && c.model === m)) m.g.removeFromParent();

		// the trays: one each, where their player stands (carried further out near a wall)
		for (let i = 0; i < count; i++) {
			const c = chefs[i];
			if (!chefs3[i]) { const m = buildTray(i); room.add(m.g); m.holder = {}; chefs3[i] = m; }
			const m = chefs3[i];
			const p = latest[i];
			m.g.visible = !!p && phase !== 'off';
			if (!m.g.visible) continue;
			const time = t + (c.bob || 0);
			// (tracking arrives about 20 times a second; glide between its updates rather than jump)
			// Binary: shown only on the wall their player is nearest (a little sticky),
			// always at the full standard distance out (AV_MAX), at their place along it;
			// when they're nearer another wall, they jump straight there
			const wp = wallsOf(p);
			let wallNow = m.wallAt ?? 1;
			for (let w = 0; w < 3; w++) if (wp.dist[w] < wp.dist[wallNow] - 0.08) wallNow = w;
			const jumped = wallNow !== m.wallAt;
			m.wallAt = wallNow;
			const tq = wallPoint(wallNow, clamp(wp.along[wallNow], 0.02, 0.98), AV_MAX);
			// (tracking arrives about 20 times a second; glide between its updates along the wall)
			const k = 1 - Math.exp(-dt * 20);
			if (m.x === undefined) { m.x = tq.x; m.z = tq.z; m.vx = m.vz = 0; }
			// facing that wall, back to us
			const fx = wallNow === 0 ? -9 : wallNow === 2 ? 9 : 0, fz = wallNow === 1 ? -9 : 0;
			// changing walls: a smooth swing round the room, eased in and out, from where they were
			if (jumped && m.yaw !== undefined) m.hop = { u: 0, a: Math.atan2(m.z, m.x), r: Math.hypot(m.x, m.z), yaw: m.yaw };
			const ox = m.x, oz = m.z;
			let lift = 0;
			if (m.hop && m.hop.u < 1) {
				const h = m.hop;
				h.u = Math.min(1, h.u + dt / HOP_TIME);
				const e = h.u * h.u * h.u * (h.u * (h.u * 6 - 15) + 10);   // (smootherstep)
				const ta = Math.atan2(tq.z, tq.x), a = h.a + Math.atan2(Math.sin(ta - h.a), Math.cos(ta - h.a)) * e;
				const r = lerp(h.r, Math.hypot(tq.x, tq.z), e);
				m.x = Math.cos(a) * r;
				m.z = Math.sin(a) * r;
				lift = Math.sin(e * Math.PI) * 0.04;
			} else {
				m.x = lerp(m.x, tq.x, k);
				m.z = lerp(m.z, tq.z, k);
			}
			m.vx = lerp(m.vx || 0, (m.x - ox) / Math.max(dt, 0.001), 1 - Math.exp(-dt * 6));
			m.vz = lerp(m.vz || 0, (m.z - oz) / Math.max(dt, 0.001), 1 - Math.exp(-dt * 6));
			m.g.position.set(m.x, lift, m.z);
			// facing: the way they're walking; standing, the wall, turned a little
			// toward where they last came from, so their eye shows in profile
			const speed = Math.hypot(m.vx, m.vz);
			const wallYaw = Math.atan2(fx - m.x, fz - m.z);
			if (speed > 0.35) {
				const across = Math.cos(wallYaw) * m.vx - Math.sin(wallYaw) * m.vz;   // (+: turning more would face the way they went)
				if (Math.abs(across) > 0.2) m.side = Math.sign(across);
			}
			const want = speed > 0.35 ? Math.atan2(m.vx, m.vz) : wallYaw + (m.side || 1) * 0.75;
			m.yaw = m.yaw === undefined ? want : m.yaw + Math.atan2(Math.sin(want - m.yaw), Math.cos(want - m.yaw)) * (1 - Math.exp(-dt * (m.hop && m.hop.u < 1 ? 14 : 7)));
			m.g.rotation.y = m.yaw;
			animateBot(m, {
				dt, time, clock: rt, i, speed, held: !!c.held, act: c.act,
				working: c.station && c.station.state === 'work' ? c.station.kind : null,
				onStep: (k) => { if (phase !== 'off') footstep(i, wallNow, k); },
			});
			// what they're carrying, riding on the plate, turned to face the middle
			const hv = syncItem(m.holder, c.held, m.hold, 0, 0, 0, 0.46);
			if (hv) hv.rotation.y = faceEye(m.x, m.z) - m.yaw + Math.sin(rt * 1.5) * 0.3;
			if (c.held && c.held.burnt) every('held-smoke-' + i, 2, dt, () => smoke(0, m.x, 1.0, m.z, 0.35));
		}

		// the portals
		for (const p of portals) {
			if (!p.ring) { p.ring = ringPool.pop() || buildPortal(); sets[p.wall].add(p.ring.g); ringsLive.add(p.ring); }
			const v = p.ring;
			const grow = Math.min(1, p.t * 3) * (1 + Math.sin(p.t * 5) * 0.05);
			// (the ring lies flat on the counter; the food sits in it)
			v.g.position.set(p.x3, CT.y + 0.01, p.z3);
			v.g.scale.setScalar(grow * 0.45);
			v.g.rotation.y = faceEye(p.x3, p.z3);
			v.disc.parent.rotation.x = -Math.PI / 2;
			v.disc.parent.position.y = 0.02;
			v.disc.rotation.z = -p.t * 3;
			v.r1.rotation.z = p.t * 1.5;
			v.r2.rotation.z = -p.t * 2.2;
			const iv = syncItem(p, p.item, v.hold, 0, 0.03, 0, 0.9);
			if (iv) iv.rotation.y = 0.4;
			every('portal-' + p.item.id, 4, dt, () => puff(p.wall, p.x3 + rnd1() * 0.4, CT.y + 0.1, p.z3 + rnd1() * 0.2, { color: Math.random() < 0.5 ? 0x3af2ff : 0xff2d8f, size: 0.06, grow: 0.02, life: 0.8, vy: 0, vx: rnd1() * 0.5, glow: 2, add: true, alpha: 1 }));
		}
		for (const r of ringsLive) if (!portals.some((p) => p.ring === r)) { r.g.removeFromParent(); ringsLive.delete(r); ringPool.push(r); }   // (kept for the next portal)

		// the manager comes down on its cable for the intro
		manager.visible = phase === 'intro';
		if (manager.visible) {
			const k = clamp(introT / 0.9, 0, 1);
			manager.scale.setScalar(0.45);
			manager.position.set(0, lerp(4.5, 1.7, 1 - Math.pow(1 - k, 3)) + Math.sin(rt * 2.4) * 0.03, -2.4);
			manager.rotation.z = Math.sin(rt * 1.7) * 0.05;
		}

		// spinning, warping, wobbling food; views no one holds any more go
		for (const v of itemsShown) {
			if (!itemsLive.has(v)) { v.removeFromParent(); itemsShown.delete(v); continue; }
			if (v.userData.warp) v.children[0].rotation.z = Math.sin(rt * 3 + v.id) * 0.25;
		}
		stepPuffs(dt);
	}

	/* ---------- the 2D layer: words over the kitchen ---------- */

	let last;
	self.draw = function (ctx, time) {
		const now = (time || performance.now()) / 1000;
		const dt = last === undefined ? 0 : Math.min(0.05, Math.max(0, now - last));
		last = now;
		rt += dt;
		update3D(show.paused ? 0 : dt);
		stepCamera(show.paused ? 0 : dt);
		stepCity(show.paused ? 0 : dt);
		post.render(views());
		show.frame(ctx, dt, cam.k >= 1 ? drawWorld : () => {});   // (the kitchen's words only once the camera's in)
	};

	// where a point in the kitchen shows: the wall it's on, and where on it (null if none sees it)
	function onWall(x, y, z) {
		for (let w = 0; w < 3; w++) {
			const p = proj(w, x, y, z);
			if (p.inside) return p;
		}
		return null;
	}

	function drawWorld(ctx) {
		for (const s of stations) drawStationUI(ctx, s);
		drawFrontUI(ctx);
		for (const p of portals) art.text(ctx, 'GRAB IT', p.x, p.y + 70, { size: 26, weight: 800, font: FONT, fill: '#3af2ff', outline: INK, outlineWidth: 5 });
		// over each tray: what it's carrying
		for (let i = 0; i < count; i++) {
			const c = chefs[i], m = chefs3[i];
			if (!latest[i] || !m || !m.g.visible || m.x === undefined) continue;
			const at = onWall(m.x, 1.2, m.z);
			if (!at) continue;
			const y = at.y;
			if (c.held) {
				const h = c.held, chips = h.steps.includes('chop');
				const label = [h.burnt ? 'BURNT' : ''].concat(h.steps.filter((st) => st !== 'chop').map((st) => KIND[st].adj).reverse(), [INGS[h.ing].short + (chips ? ' CHIPS' : '')]).filter(Boolean).join(' ');
				art.text(ctx, label, at.x, y, { size: 22, weight: 800, font: FONT, fill: h.burnt ? '#ff4a32' : INGS[h.ing].colour, outline: INK, outlineWidth: 5 });
			}
		}
		for (const r of ripples) art.circle(ctx, r.x, r.y, 20 + r.t * 160, { stroke: 'white', lineWidth: 6, alpha: 1 - r.t / 0.5 });
		for (const f of floaters) {
			const k = f.t / 1.5;
			art.text(ctx, f.text, f.x, f.y - k * 90, { size: f.size * (k < 0.1 ? 0.6 + k * 4 : 1), weight: 800, font: FONT, fill: f.fill, outline: INK, outlineWidth: 6, alpha: 1 - Math.max(0, k - 0.7) / 0.3 });
		}
	}

	// where a cook's floating words go: over their head
	function overChef(i) {
		const c = chefs[i], m = chefs3[i];
		return (m && m.x !== undefined && onWall(m.x, 1.35, m.z)) || { x: c.x, y: 500 };
	}

	function bar(ctx, x, y, w, k, colour, back) {
		art.roundRect(ctx, x - w / 2 - 4, y - 13, w + 8, 26, 13, { fill: INK });
		art.roundRect(ctx, x - w / 2, y - 9, w, 18, 9, { fill: back || '#2a302e' });
		if (k > 0) art.roundRect(ctx, x - w / 2, y - 9, Math.max(18, w * clamp(k, 0, 1)), 18, 9, { fill: colour });
	}

	function prompt(ctx, x, y, text, fill, pulse) {
		const s = pulse ? 1 + Math.sin(rt * 10) * 0.06 : 1;
		art.text(ctx, text, x, y, { size: 24 * s, weight: 800, font: FONT, fill, outline: INK, outlineWidth: 5 });
	}

	function drawStationUI(ctx, s) {
		const { x: cx, prompt: py } = s.ui;
		const by = py + 32;
		if (s.fire > 0) prompt(ctx, cx, py, 'FIRE! TAP ×' + s.fire, '#ff4a32', true);
		else if (s.state === 'done') {
			prompt(ctx, cx, py, 'READY! TAP', '#9dff3a', true);
			if (s.kind === 'fry' || s.kind === 'grill') bar(ctx, cx, by, 160, 1 - s.doneT / (s.kind === 'fry' ? FRY.burn : GRILL.burn), '#ff4a32');
		} else if (s.state === 'burnt') prompt(ctx, cx, py, 'BURNT! TAP', '#ff4a32', true);
		else if (s.state === 'work') {
			const hint = {
				chop: ['TAP TAP TAP!', s.prog],
				fry: ['FRYING...', s.t / FRY.cook],
				grill: [!s.flipped && s.t >= GRILL.flipAt ? 'FLIP! TAP' : s.flipped ? 'SIZZLING...' : 'SEARING...', s.flipped ? s.t / GRILL.cook : Math.min(s.t, GRILL.flipAt) / GRILL.cook],
				stir: ['STAY AND SWAY', s.prog],
				press: ['SQUAT OR TAP', s.prog],
				inject: ['TAP IN THE GREEN', -1],
				warp: ['WARPING...', s.t / WARP_TIME],
				cryo: ['STAY STILL', s.prog],
				salt: ['SHAKE: TAP TAP!', s.prog],
			}[s.kind];
			const urgent = s.kind === 'grill' && !s.flipped && s.t >= GRILL.flipAt;
			prompt(ctx, cx, py, hint[0], urgent ? '#ff4a32' : s.colour, urgent || ['chop', 'salt', 'stir', 'press', 'cryo', 'inject'].includes(s.kind));
			if (hint[1] >= 0) bar(ctx, cx, by, 160, hint[1], s.colour);
			if (s.kind === 'inject') {   // the dial: a needle that sweeps, a green band to hit
				const y = by + 4;
				art.roundRect(ctx, cx - 95, y - 20, 190, 40, 20, { fill: INK });
				art.roundRect(ctx, cx - 86, y - 12, 172, 24, 12, { fill: '#3a1a2a' });
				art.rect(ctx, cx - 86 + 172 * (0.5 - INJECT.zone), y - 12, 172 * INJECT.zone * 2, 24, { fill: '#3cdc7a' });
				const nx = cx - 86 + 172 * needle(s);
				art.poly(ctx, [[nx, y + 18], [nx - 10, y - 20], [nx + 10, y - 20]], { fill: s.lock > 0 ? '#ff4a32' : 'white', stroke: INK, lineWidth: 3 });
			}
		}
	}

	// A mutant's order, in a speech bubble by its head: each part a row of icons
	// (the food, then each tool in turn), ticked off as it's handed over; how
	// patient it still is along the bottom
	const BROW = 66;
	const ORDER_TOP = 160;   // (the clock hangs from the top of every wall, its label under it)
	function drawOrder(ctx, c, x, headY, w) {
		const rows = c.parts.length;
		const h = 46 + rows * BROW + 18;
		const y = Math.max(ORDER_TOP, headY - h - 26);   // (always below the clock and its label)
		const bob = Math.sin(rt * 2 + c.seed) * 3;
		ctx.save();
		ctx.translate(x, y + bob);
		const panic = c.state === 'wait' && c.left / c.patience < 0.25;
		if (panic) ctx.translate(Math.sin(rt * 40) * 2, 0);
		const edge = c.recipe === FEAST ? '#ffd23a' : panic ? '#ff4a32' : '#a44aff';
		art.roundRect(ctx, -w / 2 + 4, 6, w, h, 22, { fill: 'rgba(0,0,0,0.4)' });
		art.roundRect(ctx, -w / 2, 0, w, h, 22, { fill: '#1c1628', stroke: edge, lineWidth: 4 });
		// (its tail, down to the mutant's head)
		art.poly(ctx, [[-18, h - 3], [10, h - 3], [-14, h + 26]], { fill: '#1c1628' });
		art.line(ctx, [[-18, h], [-14, h + 26], [10, h]], { stroke: edge, lineWidth: 4 });
		art.text(ctx, c.recipe.name, 0, 25, { size: c.recipe.name.length > 20 ? 18 : 21, weight: 800, font: FONT, fill: '#ffd8f0' });
		for (let r = 0; r < rows; r++) {
			const part = c.parts[r];
			const ry = 46 + r * BROW + BROW / 2;
			const steps = part.steps[0] === '*' ? ['*'] : part.steps;
			const gap = 66;
			let px = -(steps.length * gap) / 2;
			if (part.filled) art.roundRect(ctx, -w / 2 + 8, ry - BROW / 2 + 4, w - 16, BROW - 8, 12, { fill: 'rgba(122,255,58,0.18)' });
			if (part.ing === '*') art.text(ctx, 'ANY', px, ry, { size: 20, weight: 800, font: FONT, fill: '#ffd8f0' });
			else simpleIcon(ctx, part.ing, px, ry, 26);
			for (const st of steps) {
				px += gap;
				art.text(ctx, '›', px - gap / 2, ry, { size: 30, weight: 800, font: FONT, fill: '#6a5a8a' });
				if (st === '*') art.text(ctx, 'ANY', px, ry, { size: 20, weight: 800, font: FONT, fill: '#ffd8f0' });
				else simpleIcon(ctx, st, px, ry, 26);
			}
			if (part.filled) art.text(ctx, '✓', w / 2 - 24, ry, { size: 32, weight: 800, font: FONT, fill: '#7aff3a' });
		}
		const k = clamp(c.left / c.patience, 0, 1);
		if (c.patience < 900) {
			art.roundRect(ctx, -w / 2 + 16, h - 14, w - 32, 6, 3, { fill: '#3a3048' });
			art.roundRect(ctx, -w / 2 + 16, h - 14, (w - 32) * k, 6, 3, { fill: k > 0.5 ? '#7aff3a' : k > 0.25 ? '#ffc21a' : '#ff4a32' });
		}
		ctx.restore();
	}

	// A mutant's murmur: a run of gibberish syllables in its own voice (a buzzy
	// tone through a shifting vowel filter), as it says its order or answers back
	let voiceCtx = null;
	function voice() {
		try {
			if (!voiceCtx) voiceCtx = new (window.AudioContext || window.webkitAudioContext)();
			if (voiceCtx.state === 'suspended') voiceCtx.resume();
			return voiceCtx;
		} catch { return null; }
	}
	function murmur(c, n, mood) {
		if (!c) return;
		if (c.say) n = Math.max(n, Math.round(c.say.replace(/[^A-Z]/gi, '').length / 2.5));   // (as long as what it says)
		const ac = voice();
		if (!ac) return;
		const out = ac.createGain();
		out.gain.value = 0.45;
		out.connect(ac.destination);
		const base = (c.voice || 160) * (mood === 'happy' ? 1.25 : mood === 'cross' ? 0.8 : 1);
		let at = ac.currentTime + 0.03;
		for (let k = 0; k < n; k++) {
			const len = 0.055 + Math.random() * 0.07;
			const f = base * (0.85 + Math.random() * 0.4) * (k === n - 1 && mood !== 'cross' ? 1.15 : 1);
			const o = ac.createOscillator();
			o.type = 'sawtooth';
			o.frequency.setValueAtTime(f, at);
			o.frequency.linearRampToValueAtTime(f * (0.9 + Math.random() * 0.25), at + len);
			const vowel = ac.createBiquadFilter();
			vowel.type = 'bandpass';
			vowel.frequency.setValueAtTime(450 + Math.random() * 1300, at);
			vowel.Q.value = 3.5;
			const g = ac.createGain();
			g.gain.setValueAtTime(0.0001, at);
			g.gain.exponentialRampToValueAtTime(1, at + 0.012);
			g.gain.exponentialRampToValueAtTime(0.0001, at + len);
			o.connect(vowel).connect(g).connect(out);
			o.start(at);
			o.stop(at + len + 0.02);
			at += len + 0.02 + (Math.random() < 0.18 ? 0.09 : 0);
		}
	}

	// A robot's footstep: the whirr of a servo swinging the leg, then a metal foot coming down
	// (a clank of filtered noise on a low thump). Each robot a little different in pitch, panned
	// toward the wall it's on; lighter at a stroll, heavier at a run.
	const STEP_VOLUME = 0.35;   // (kept quiet: under everything else)
	let noiseBuf = null;
	function footstep(i, wall, k, force) {
		const ac = voice();
		if (!ac || (show.paused && !force)) return;
		if (!noiseBuf) {
			noiseBuf = ac.createBuffer(1, ac.sampleRate * 0.3, ac.sampleRate);
			const d = noiseBuf.getChannelData(0);
			for (let j = 0; j < d.length; j++) d[j] = Math.random() * 2 - 1;
		}
		const t0 = ac.currentTime + 0.005, pitch = 1 + ((i * 0.137) % 0.3) - 0.15 + (Math.random() - 0.5) * 0.08;
		const out = ac.createGain();
		out.gain.value = (0.18 + 0.22 * k) * STEP_VOLUME;
		let dest = ac.destination;
		if (ac.createStereoPanner) { const pan = ac.createStereoPanner(); pan.pan.value = [-0.7, 0, 0.7][wall] || 0; pan.connect(dest); dest = pan; }
		out.connect(dest);
		const env = (node, a, len, peak) => { const g = ac.createGain(); g.gain.setValueAtTime(0.0001, t0 + a); g.gain.exponentialRampToValueAtTime(peak, t0 + a + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t0 + a + len); node.connect(g).connect(out); return g; };
		// the servo: a short rising whine
		const whir = ac.createOscillator();
		whir.type = 'square';
		whir.frequency.setValueAtTime(520 * pitch, t0);
		whir.frequency.exponentialRampToValueAtTime(860 * pitch, t0 + 0.07);
		const wf = ac.createBiquadFilter();
		wf.type = 'bandpass'; wf.frequency.value = 1400 * pitch; wf.Q.value = 2;
		whir.connect(wf);
		env(wf, 0, 0.08, 0.12);
		whir.start(t0); whir.stop(t0 + 0.1);
		// the foot down: a clank (noise through a ringing band) and a thump
		const n = ac.createBufferSource();
		n.buffer = noiseBuf;
		n.playbackRate.value = pitch;
		const nf = ac.createBiquadFilter();
		nf.type = 'bandpass'; nf.frequency.value = 2600 * pitch; nf.Q.value = 9;
		n.connect(nf);
		env(nf, 0.07, 0.09, 1.4);
		n.start(t0 + 0.07); n.stop(t0 + 0.2);
		const thump = ac.createOscillator();
		thump.type = 'sine';
		thump.frequency.setValueAtTime(150 * pitch, t0 + 0.07);
		thump.frequency.exponentialRampToValueAtTime(55, t0 + 0.16);
		env(thump, 0.07, 0.1, 0.9);
		thump.start(t0 + 0.07); thump.stop(t0 + 0.2);
	}

	function drawFrontUI(ctx) {
		disp.forEach((d, k) => { if (d.jam > 0) prompt(ctx, DISP_UI[k].x, DISP_UI[k].prompt, 'JAMMED! TAP ×' + d.jam, '#ffc21a', true); });
		const n = windowsNow();
		const cw = colW(n);
		for (let k = 0; k < n; k++) {
			const c = customers[k];
			if (!c) continue;
			const q = queueAt(k, n);
			const x = W + HATCH + cw * k + cw / 2;
			if (c.state === 'wait' && custArrived(c)) drawOrder(ctx, c, x + 36, q.ticket, Math.min(300, cw - 30));
			if (c.sayT > 0 && c.say && c.state !== 'wait') drawSpeech(ctx, c.say, x, Math.max(ORDER_TOP + 60, q.ticket - 50), Math.min(400, cw - 10), c.state === 'angry' ? '#ff4a32' : '#7aff3a');
			else if (c.sayT > 0 && c.say && c.age > 2.4) drawSpeech(ctx, c.say, x - 90, q.say, 300, '#ffd8f0');
		}
	}

	/* ---------- 2D: tickets, speech ---------- */

	function drawSpeech(ctx, text, x, y, w, fill) {
		ctx.font = `800 34px ${FONT}`;
		const words = text.split(' ');
		const lines = [];
		let line = '';
		for (const word of words) {
			const test = line ? line + ' ' + word : word;
			if (ctx.measureText(test).width > w - 30 && line) { lines.push(line); line = word; } else line = test;
		}
		lines.push(line);
		const h = lines.length * 40 + 24;
		art.roundRect(ctx, x - w / 2, y - h / 2, w, h, 14, { fill, stroke: INK, lineWidth: 4 });
		art.poly(ctx, [[x - 14, y + h / 2 - 2], [x + 14, y + h / 2 - 2], [x, y + h / 2 + 18]], { fill, stroke: INK, lineWidth: 4 });
		art.rect(ctx, x - 13, y + h / 2 - 6, 26, 6, { fill });
		art.text(ctx, lines.join('\n'), x, y, { size: 34, weight: 800, font: FONT, fill: INK, lineHeight: 40 });
	}

	// The icons: line work in the thing's own colour of the rainbow (no black, no white),
	// the same on the walls and on the tickets
	// (a tool's colour, a food's colour: its machine, its icon and its name are all that colour)
	const ICON_COLOUR = { bin: '#ff3ad8', serve: '#ff7aa8' };
	for (const k of Object.keys(INGS)) ICON_COLOUR[k] = INGS[k].colour;
	for (const st of STATIONS) ICON_COLOUR[st.kind] = st.colour;
	// (each icon sits on a soft round pool of dark, fading out from its middle, so it stands out
	// from whatever's behind: the user asked, a gradient rather than following its shape)
	function simpleIcon(ctx, key, x, y, r) {
		ctx.save();
		ctx.translate(x, y);
		ctx.scale(r / 20, r / 20);
		const pool = ctx.createRadialGradient(0, 0, 0, 0, 0, 28);
		pool.addColorStop(0, 'rgba(4,2,10,0.85)');
		pool.addColorStop(0.55, 'rgba(4,2,10,0.6)');
		pool.addColorStop(1, 'rgba(4,2,10,0)');
		ctx.fillStyle = pool;
		ctx.beginPath(); ctx.arc(0, 0, 28, 0, Math.PI * 2); ctx.fill();
		iconLines(ctx, key, ICON_COLOUR[key] || '#ffe12a', 2.6);
		ctx.restore();
	}
	function iconLines(ctx, key, col, lw) {
		const st = { stroke: col, lineWidth: lw, lineCap: 'round', lineJoin: 'round' };
		art.circle(ctx, 0, 0, 19, st);
		const blob = () => art.ellipse(ctx, 0, 1, 11, 8, st);
		if (key === 'spud') { blob(); art.circle(ctx, -4, -1, 1.6, st); art.circle(ctx, 4, 3, 1.4, st); }
		else if (key === 'mutato') { blob(); for (const ex of [-5, 0, 5]) art.circle(ctx, ex, ex ? 1 : -2, 2, st); }
		else if (key === 'slop') {   // (a bowl heaped with lumpy goop, a drip over its lip)
			ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.lineJoin = ctx.lineCap = 'round';
			ctx.beginPath(); ctx.moveTo(-12, 0); ctx.quadraticCurveTo(-11, 11, 0, 11); ctx.quadraticCurveTo(11, 11, 12, 0); ctx.closePath(); ctx.stroke();
			ctx.beginPath(); ctx.moveTo(-10, 0); ctx.quadraticCurveTo(-9, -7, -4, -6); ctx.quadraticCurveTo(-1, -12, 4, -8); ctx.quadraticCurveTo(10, -8, 10, 0); ctx.stroke();
			ctx.beginPath(); ctx.moveTo(11, 1); ctx.quadraticCurveTo(13, 4, 12.5, 7); ctx.stroke();
		}
		else if (key === 'chop') { art.poly(ctx, [[-11, -8], [3, -8], [3, 4], [-11, 4]], st); art.line(ctx, [[3, -2], [12, -2]], st); }
		else if (key === 'fry') for (const dx of [-7, 0, 7]) art.line(ctx, [[dx, 10], [dx - 3, 4], [dx + 3, -3], [dx, -10]], st);
		else if (key === 'salt') { art.poly(ctx, [[-6, -2], [6, -2], [6, 10], [-6, 10]], st); art.ellipse(ctx, 0, -4, 6, 3, st); for (const [dx, dy] of [[-4, -11], [0, -13], [4, -11]]) art.circle(ctx, dx, dy, 1.1, st); }
		else if (key === 'warp') { art.circle(ctx, 0, 0, 10, st); art.line(ctx, [[0, 0], [4, -2], [5, 3], [0, 6], [-5, 2], [-4, -5], [3, -8]], st); }
		else if (key === 'bin') { art.poly(ctx, [[-7, -4], [7, -4], [5, 10], [-5, 10]], st); art.line(ctx, [[-10, -7], [10, -7]], st); art.line(ctx, [[-2, -1], [-2, 7]], st); art.line(ctx, [[2, -1], [2, 7]], st); }
		else if (key === 'serve') { ctx.beginPath(); ctx.arc(0, 4, 10, Math.PI, 0); ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.stroke(); art.line(ctx, [[-13, 5], [13, 5]], st); art.circle(ctx, 0, -8, 2, st); }
	}

	/* ---------- 2D: the trays, for the results screens ---------- */

	// A player's tray robot, feet (its puck) at (x, y), h tall. o: { pose: 'stand' | 'cheer' | 'win' }
	// The robot in 2D, for Showtime's results: walking on the spot, waving its head when it cheers
	function drawChef(ctx, n, x, y, h, o) {
		o = o || {};
		const col = colourOf(n);
		const k = h / 100;
		const time = performance.now() / 1000 + n;
		const cheer = o.pose === 'cheer' || o.pose === 'win';
		const ph = time * (cheer ? 9 : 4);
		const bob = cheer ? Math.abs(Math.sin(ph)) * 5 : Math.abs(Math.sin(ph)) * 1.5;
		ctx.save();
		ctx.translate(x, y);
		ctx.scale(k, k);
		const line = { stroke: INK, lineWidth: 2.5 };
		art.ellipse(ctx, 0, -2, 22, 5, { fill: col, alpha: 0.4 });
		// legs: black servo blocks, white knees, chunky feet in their colour
		for (const j of [0, 1]) {
			const sx = j ? 7 : -7, sw = Math.sin(ph + j * Math.PI) * (cheer ? 4 : 2), up = Math.max(0, Math.cos(ph + j * Math.PI)) * (cheer ? 5 : 2);
			art.roundRect(ctx, sx - 4 + sw * 0.5, -40 - bob, 8, 20, 2, { fill: '#1c1b22', ...line });
			art.roundRect(ctx, sx - 4 + sw, -22 - up, 8, 16, 2, { fill: '#1c1b22', ...line });
			art.roundRect(ctx, sx - 5 + sw * 0.7, -26 - up * 0.6, 10, 8, 3, { fill: col, ...line });
			art.roundRect(ctx, sx - 6 + sw, -8 - up, 14, 7, 3, { fill: col, ...line });
		}
		ctx.translate(0, -bob);
		// hips, torso, neck
		art.roundRect(ctx, -13, -46, 26, 8, 2, { fill: '#1c1b22', ...line });
		art.roundRect(ctx, -13, -64, 26, 19, 5, { fill: col, ...line });
		art.rect(ctx, 1, -72, 7, 10, { fill: '#1c1b22', ...line });
		// the head: a loaf with a coloured band, one ringed eye; tilting about when cheering
		ctx.save();
		ctx.translate(2, -74);
		ctx.rotate(cheer ? Math.sin(time * 7) * 0.2 : Math.sin(time * 1.3) * 0.05);
		art.roundRect(ctx, -18, -22, 36, 22, 10, { fill: col, ...line });
		art.roundRect(ctx, -19, -4, 38, 5, 2, { fill: col, ...line });
		art.circle(ctx, 8, -12, 6.5, { fill: col, ...line });
		art.circle(ctx, 8, -12, 3.5, { fill: '#0c0c12' });
		art.circle(ctx, 9.2, -13.2, 1.1, { fill: '#ffffff' });
		// the plate on top
		art.ellipse(ctx, 0, -25, 22, 4.5, { fill: '#fbfaf6', ...line });
		art.ellipse(ctx, 0, -25, 22, 4.5, { stroke: col, lineWidth: 3 });
		ctx.restore();
		ctx.restore();
	}

	/* ---------- the ROBOT LAB ---------- */

	// A workbench for the players' robot: the robot on its own, full window, under the
	// kitchen's light, with a counter behind it for scale. Sliders for its shape, its walk and
	// its finish; buttons to make it act; walk it about, hold food, change its colour, look
	// from any side. What you change is kept in this browser (localStorage, LAB_KEY) and the
	// game uses it too; COPY gives it as JSON to bake into ROBOT_TUNED. Open it from the debug
	// panel (ROBOT ▸ ROBOT LAB) or with ?lab in the URL.
	const LAB_SLIDERS = [
		['SHAPE', [['scale', 'size', 0.4, 1.6, 0.01], ['leg', 'leg length', 0.06, 0.24, 0.005], ['head', 'head', 0.6, 1.6, 0.01], ['torso', 'torso', 0.6, 1.6, 0.01], ['eye', 'eye', 0.5, 2, 0.01], ['plate', 'plate', 0.5, 1.6, 0.01], ['neckTilt', 'neck lean', -0.4, 0.6, 0.01]]],
		['WALK', [['step', 'step length', 0.08, 0.4, 0.005], ['reach', 'leg swing', 0, 2, 0.01], ['knee', 'knee fold', 0, 2.2, 0.01], ['lift', 'thigh lift', 0, 0.6, 0.01], ['sway', 'hip sway', 0, 3, 0.01], ['twist', 'hip twist', 0, 3, 0.01], ['lean', 'lean', 0, 3, 0.01]]],
		['FINISH', [['rust', 'rust', 0, 2.5, 0.05], ['gloss', 'gloss', 0, 1, 0.01], ['metal', 'metal', 0, 1, 0.01], ['trim', 'trim shade', 0.2, 1.2, 0.01]]],
	];
	const LAB_LIVE = new Set(['step', 'reach', 'knee', 'lift', 'sway', 'twist', 'lean']);   // (the rest rebuild the robot)
	let labOpen = false;
	function openLab() {
		if (labOpen) return;
		labOpen = true;
		const pausedHere = !show.paused;
		if (pausedHere) show.pause(true);
		const ui = { speed: 0.6, mode: 'along', colour: 0, hold: false, stir: false, sound: true, view: 'game' };
		let act = null;
		const font = 'Rubik, sans-serif';
		const $lab = $('<fission-lab>').css({ position: 'fixed', inset: 0, zIndex: 5000, display: 'flex', background: '#0b0812', fontFamily: font, color: '#e8e2f2', userSelect: 'none' })
			.on('click mousedown pointerdown keydown', (e) => e.stopPropagation()).appendTo('body');
		const $view = $('<div>').css({ position: 'relative', flex: 1, minWidth: 0, cursor: 'grab' }).appendTo($lab);
		const $panel = $('<div>').css({ width: '340px', flex: 'none', overflowY: 'auto', padding: '16px 18px 24px', boxSizing: 'border-box', background: '#15101f', borderLeft: '2px solid #2c2140', fontSize: '13px' }).appendTo($lab);
		$('<div>').text('ROBOT LAB').css({ fontSize: '22px', fontWeight: 800, letterSpacing: '3px', color: '#FC1992', margin: '0 0 2px' }).appendTo($panel);
		$('<div>').text('Changes save in this browser and show in the game. COPY to bake them in.').css({ color: '#9a8fb0', margin: '0 0 12px', lineHeight: 1.35 }).appendTo($panel);
		const head = (t) => $('<div>').text(t).css({ margin: '16px 0 6px', fontWeight: 700, letterSpacing: '2px', color: '#9fb6d8', fontSize: '12px' }).appendTo($panel);
		const btn = (t, fn, $to, on) => $('<button>').text(t).css({ margin: '0 6px 6px 0', padding: '6px 11px', borderRadius: '16px', border: '2px solid ' + (on ? '#FC1992' : '#4a3d66'), background: on ? '#3a1430' : '#1d1729', color: '#e8e2f2', fontFamily: font, fontSize: '12px', fontWeight: 700, cursor: 'pointer' }).on('click', fn).appendTo($to || $panel);
		const row = () => $('<div>').css({ display: 'flex', flexWrap: 'wrap' }).appendTo($panel);
		const toggles = [];
		const toggle = (t, key, $to) => { const b = btn(t, () => { ui[key] = !ui[key]; paintToggles(); }, $to); toggles.push([b, () => ui[key]]); return b; };
		const choice = (key, val, t, $to) => { const b = btn(t, () => { ui[key] = val; paintToggles(); }, $to); toggles.push([b, () => ui[key] === val]); return b; };
		const paintToggles = () => { for (const [b, on] of toggles) b.css({ borderColor: on() ? '#FC1992' : '#4a3d66', background: on() ? '#3a1430' : '#1d1729' }); };

		// moving it about
		head('MOVE');
		const mv = row();
		choice('mode', 'still', 'STAND', mv); choice('mode', 'along', 'ALONG THE COUNTER', mv); choice('mode', 'circle', 'IN A CIRCLE', mv); choice('mode', 'treadmill', 'ON THE SPOT', mv);
		slider('speed', 'walk speed (m/s)', 0, 3, 0.05, ui);
		head('ACT');
		const ac = row();
		for (const k of ['grab', 'put', 'serve', 'chop', 'bin', 'flip', 'jab', 'pump', 'douse']) btn(k.toUpperCase(), () => { act = { kind: k, t: 0 }; }, ac);
		const tg = row();
		toggle('HOLD FOOD', 'hold', tg); toggle('STIR', 'stir', tg); toggle('FOOTSTEPS', 'sound', tg);
		head('COLOUR');
		const cr = row();
		for (let n = 0; n < 6; n++) { const b = choice('colour', n, String(n + 1), cr); b.css({ color: colourOf(n) }); b.on('click', () => rebuild()); }
		head('LOOK FROM');
		const vr = row();
		for (const [v, t] of [['game', 'THE GAME'], ['side', 'SIDE'], ['three', '3/4'], ['front', 'FRONT'], ['back', 'BACK'], ['head', 'HEAD UP CLOSE']]) choice('view', v, t, vr).on('click', () => setView(v));
		// the tuning
		for (const [title, list] of LAB_SLIDERS) { head(title); for (const [key, label, lo, hi, stepBy] of list) slider(key, label, lo, hi, stepBy, RB); }
		head('KEEP');
		const kr = row();
		btn('COPY', () => { const txt = JSON.stringify(RB, null, '\t'); (navigator.clipboard ? navigator.clipboard.writeText(txt) : Promise.reject()).then(() => note('Copied: paste it into ROBOT_TUNED'), () => { $out.text(txt).show(); note('Select and copy the JSON below'); }); }, kr);
		btn('RESET', () => { Object.assign(RB, ROBOT_TUNED); save(); $panel.find('input[type=range]').each(function () { const k = this.dataset.key; if (k in RB) { this.value = RB[k]; $(this).trigger('input'); } }); rebuild(); note('Back to the baked-in tuning'); }, kr);
		btn('CLOSE', close, kr).css({ borderColor: '#9dff3a' });
		const $note = $('<div>').css({ color: '#9dff3a', minHeight: '18px', margin: '6px 0' }).appendTo($panel);
		const $out = $('<pre>').css({ display: 'none', whiteSpace: 'pre-wrap', userSelect: 'text', fontSize: '11px', background: '#0b0812', padding: '8px', borderRadius: '8px' }).appendTo($panel);
		let noteT = 0;
		function note(t) { $note.text(t); clearTimeout(noteT); noteT = setTimeout(() => $note.text(''), 3000); }
		function save() { try { localStorage.setItem(LAB_KEY, JSON.stringify(RB)); } catch { /* (not kept) */ } }
		function slider(key, label, lo, hi, stepBy, obj) {
			const $r = $('<label>').css({ display: 'grid', gridTemplateColumns: '108px 1fr 44px', alignItems: 'center', gap: '8px', margin: '3px 0' }).appendTo($panel);
			$('<span>').text(label).css({ color: '#c8bedc' }).appendTo($r);
			const $in = $('<input type=range>').attr({ min: lo, max: hi, step: stepBy }).val(obj[key]).css({ width: '100%', accentColor: '#FC1992' }).appendTo($r);
			$in[0].dataset.key = obj === RB ? key : '';
			const $v = $('<span>').text((+obj[key]).toFixed(2)).css({ textAlign: 'right', fontVariantNumeric: 'tabular-nums', color: '#fff' }).appendTo($r);
			$in.on('input', function () {
				obj[key] = +this.value;
				$v.text((+this.value).toFixed(2));
				if (obj !== RB) return;
				save();
				if (!LAB_LIVE.has(key)) rebuildSoon();
			});
		}
		paintToggles();

		// the scene: the kitchen's light and reflections, a floor, a counter behind for scale
		const lr = new THREE.WebGLRenderer({ antialias: true });
		lr.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
		lr.toneMapping = THREE.NeutralToneMapping;
		lr.toneMappingExposure = 0.9;
		lr.shadowMap.enabled = true;
		lr.shadowMap.type = THREE.PCFSoftShadowMap;
		$(lr.domElement).css({ display: 'block', width: '100%', height: '100%' }).appendTo($view);
		const ls = new THREE.Scene();
		ls.background = new THREE.Color(0x120d1a);
		ls.environment = environmentFromShader(lr, ENV_SHADER);
		ls.environmentIntensity = 0.35;
		ls.add(new THREE.HemisphereLight(0x8a94c0, 0x3a2418, 0.55));
		const sun = new THREE.DirectionalLight(0xfff2e0, 2.6);
		sun.position.set(1.5, 4, 3);
		sun.castShadow = true;
		sun.shadow.mapSize.set(2048, 2048);
		Object.assign(sun.shadow.camera, { left: -2.5, right: 2.5, top: 2.5, bottom: -2.5, near: 0.5, far: 12 });
		sun.shadow.bias = -0.0004;
		sun.shadow.normalBias = 0.02;
		ls.add(sun);
		const warm = new THREE.PointLight(KITCHEN.light, 3, 6, 1.4);
		warm.position.set(-1, 2.6, 0.5);
		ls.add(warm);
		const floor = mesh(new THREE.PlaneGeometry(12, 12), std(0x1f2725, 0.5, 0.05), ls, 0, 0, 0);
		floor.rotation.x = -Math.PI / 2;
		floor.receiveShadow = true;
		const grid = new THREE.GridHelper(12, 48, 0x3a4a44, 0x26302d);
		grid.position.y = 0.002;
		ls.add(grid);
		const CZ = -(CT.d - AV_MAX) - CT.deep / 2;   // (the counter, as far behind as in the kitchen)
		const counterG = new THREE.Group();
		counterG.position.set(0, 0, CZ);
		ls.add(counterG);
		buildCounter(counterG, 3.2, 211);
		const cam = new THREE.PerspectiveCamera(40, 1, 0.02, 40);

		// the robot
		let bot = null, held = null;
		function rebuild() {
			if (bot) ls.remove(bot.g);
			bot = buildTray(ui.colour);
			bot.holder = {};
			ls.add(bot.g);
			held = null;
		}
		let soon = 0;
		function rebuildSoon() { clearTimeout(soon); soon = setTimeout(rebuild, 120); }
		rebuild();

		// the camera: drag to orbit, wheel to zoom; or a set view
		const orbit = { yaw: 0.6, pitch: 0.25, dist: 2.2, y: 0.45 };
		function setView(v) {
			ui.view = v;
			paintToggles();
			if (v === 'side') Object.assign(orbit, { yaw: Math.PI / 2, pitch: 0.08, dist: 2, y: 0.42 });
			else if (v === 'three') Object.assign(orbit, { yaw: 0.7, pitch: 0.22, dist: 2.1, y: 0.45 });
			else if (v === 'front') Object.assign(orbit, { yaw: 0, pitch: 0.1, dist: 1.9, y: 0.45 });
			else if (v === 'back') Object.assign(orbit, { yaw: Math.PI, pitch: 0.18, dist: 1.9, y: 0.45 });
			else if (v === 'head') Object.assign(orbit, { yaw: 0.45, pitch: 0.12, dist: 0.8, y: 0.85 });
		}
		let drag = null;
		$view.on('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, yaw: orbit.yaw, pitch: orbit.pitch }; $view.css('cursor', 'grabbing'); if (ui.view === 'game') { setView('back'); drag.yaw = orbit.yaw; drag.pitch = orbit.pitch; } ui.view = 'orbit'; paintToggles(); });
		$(window).on('pointermove.fission-lab', (e) => { if (!drag) return; orbit.yaw = drag.yaw - (e.clientX - drag.x) * 0.008; orbit.pitch = clamp(drag.pitch + (e.clientY - drag.y) * 0.006, -0.3, 1.4); });
		$(window).on('pointerup.fission-lab', () => { drag = null; $view.css('cursor', 'grab'); });
		$view.on('wheel', (e) => { e.preventDefault(); orbit.dist = clamp(orbit.dist * Math.exp(e.originalEvent.deltaY * 0.001), 0.4, 6); if (ui.view === 'game') { setView('back'); } ui.view = 'orbit'; paintToggles(); });
		function placeCamera() {
			if (ui.view === 'game') {   // (as the game sees it: from the eye in the middle, the counter beyond)
				cam.fov = 64;
				cam.position.set(bot.g.position.x * 0.3, EYE, AV_MAX);
				cam.lookAt(bot.g.position.x * 0.3, EYE, CZ - 3);
			} else {
				cam.fov = 40;
				const c = Math.cos(orbit.pitch), tx = bot.g.position.x, tz = bot.g.position.z;
				cam.position.set(tx + Math.sin(orbit.yaw) * c * orbit.dist, orbit.y + Math.sin(orbit.pitch) * orbit.dist, tz + Math.cos(orbit.yaw) * c * orbit.dist);
				cam.lookAt(tx, orbit.y, tz);
			}
			cam.updateProjectionMatrix();
		}
		function fit() {
			const w = $view.width(), h = $view.height();
			if (!w || !h) return;
			lr.setSize(w, h, false);
			cam.aspect = w / h;
		}
		const ro = new ResizeObserver(fit);
		ro.observe($view[0]);
		fit();

		// every frame: move it, pose it, draw it
		let last = performance.now(), clock = 0, s = 0, raf = 0;
		const pos = { x: 0, z: 0, dir: 1 };
		function frame(now) {
			raf = requestAnimationFrame(frame);
			const dt = Math.min(0.05, (now - last) / 1000);
			last = now;
			clock += dt;
			const m = bot;
			const ox = pos.x, oz = pos.z;
			let face = Math.PI;   // (standing: facing the counter, back to the eye, as in the game)
			if (ui.mode === 'along') {
				pos.x += pos.dir * ui.speed * dt;
				if (Math.abs(pos.x) > 1.1) { pos.x = Math.sign(pos.x) * 1.1; pos.dir = -pos.dir; }
				pos.z = 0;
			} else if (ui.mode === 'circle') {
				s += ui.speed * dt / 0.7;
				pos.x = Math.sin(s) * 0.7;
				pos.z = Math.cos(s) * 0.7 - 0.2;
			} else if (ui.mode === 'still') { pos.x = lerp(pos.x, 0, Math.min(1, dt * 3)); pos.z = lerp(pos.z, 0, Math.min(1, dt * 3)); }
			const vx = (pos.x - ox) / Math.max(dt, 1e-3), vz = (pos.z - oz) / Math.max(dt, 1e-3);
			const moving = ui.mode === 'treadmill' ? ui.speed : Math.hypot(vx, vz);
			if (ui.mode !== 'treadmill' && moving > 0.05) face = Math.atan2(vx, vz);
			else if (ui.mode === 'treadmill') face = Math.PI / 2;
			m.yaw = m.yaw === undefined ? face : m.yaw + Math.atan2(Math.sin(face - m.yaw), Math.cos(face - m.yaw)) * (1 - Math.exp(-dt * 7));
			m.g.position.set(pos.x, 0, pos.z);
			m.g.rotation.y = m.yaw;
			if (act) { act.t += dt; if (act.t > ACT_TIME) act = null; }
			animateBot(m, { dt, time: clock, clock, i: ui.colour, speed: ui.mode === 'still' ? Math.hypot(vx, vz) : moving, held: ui.hold, act, working: ui.stir ? 'stir' : null, onStep: (k) => { if (ui.sound) footstep(ui.colour, 1, k, true); } });
			// food on the plate
			if (ui.hold && !held) { held = itemView({ ing: 'spud', steps: ['chop', 'fry'], burnt: false }); held.scale.setScalar(0.46); m.hold.add(held); }
			if (!ui.hold && held) { held.removeFromParent(); held = null; }
			if (held) held.rotation.y = Math.sin(clock * 1.5) * 0.3;
			placeCamera();
			lr.render(ls, cam);
		}
		raf = requestAnimationFrame(frame);

		function close() {
			cancelAnimationFrame(raf);
			ro.disconnect();
			$(window).off('.fission-lab');
			lr.dispose();
			lr.forceContextLoss();
			$lab.remove();
			labOpen = false;
			// the game's robots: built again with the new tuning
			for (let i = 0; i < chefs3.length; i++) if (chefs3[i]) { chefs3[i].g.removeFromParent(); chefs3[i] = null; }
			if (pausedHere) show.pause(false);
		}
		stage.own(() => { if (labOpen) close(); });
	}

	/* ---------- input ---------- */

	self.setPlayers = function (players) {
		latest = players;
	};

	/* ---------- debug: straight to a shift, or some trouble ---------- */

	if (show.menu && show.menu.drow) {
		const $shifts = show.menu.drow('SHIFTS');
		SHIFTS.forEach(function (sh, n) {
			show.menu.dbutton('SHIFT ' + (n + 1), function () {
				if (!count) return;
				if (show.beat !== 'play') show.go('play');
				show.setTimeLeft(sh.from - 1);
			}, '#9dff3a').appendTo($shifts);
		});
		show.menu.dbutton('ROBOT LAB', openLab, '#FC1992').appendTo(show.menu.drow('ROBOT'));
		const $trouble = show.menu.drow('TROUBLE');
		for (const kind of ['fire', 'jam', 'leak', 'vip']) {
			show.menu.dbutton(kind.toUpperCase(), function () { if (phase === 'play') trouble(kind); }, '#ff4a32').appendTo($trouble);
		}
	}

	self.state = () => Object.assign(show.state(), {
		scores: scores.slice(),
		phase, shift: shiftNo, served, walkouts, streak, bonus, burns,
		held: chefs.map((c) => c.held && { ing: c.held.ing, steps: c.held.steps.slice(), burnt: c.held.burnt }),
		stations: stations.map((s) => ({ kind: s.kind, state: s.state, item: s.item && s.item.ing, fire: s.fire })),
		customers: customers.map((c) => c && { recipe: c.recipe.name, state: c.state, left: Math.round(c.left) }),
		portals: portals.length,
	});

	self.test = { skipTo(id) { show.go(id); }, buildCustomers() { return TYPES.map((t) => { spriteModel(t); return t.id; }); } };   // (jump to any beat: tools/icon-shots.mjs; build every kind of customer once, to check them)

	self.fini = function () {
		stage.$el.off('.grub-o-tron');
		unlisten();
		show.fini();
		post.dispose();
		envTex.dispose();
		renderer.dispose();
		renderer.forceContextLoss();
		if (voiceCtx && voiceCtx.state !== 'closed') voiceCtx.close();
	};

	// the painted names and pictures, now that the food's drawing is defined (and again once the lettering's loaded)
	const paintAll = () => { for (const job of paintJobs) job(); };
	paintAll();
	if (document.fonts) document.fonts.load(`800 60px ${FONT}`).then(paintAll).catch(() => {});

	show.go('squad');
	if (playersMeta) stage.timeout(() => initGame(playersMeta.length));
	else if (PLAY_NOW !== null) stage.timeout(() => initGame(clamp(+PLAY_NOW || 3, 1, 6)));   // (no picker either)
	if (new URLSearchParams(window.location.search).has('lab')) stage.timeout(openLab, 300);   // (?lab: straight into the ROBOT LAB)
	else show.pickPlayers(initGame);
});
