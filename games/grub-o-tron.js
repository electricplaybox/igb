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
	const TYPES = [
		{ id: 'stag', name: 'STAG PARTY', skin: '#c8804a', sprite: 0 },
		{ id: 'fox', name: 'MS. FOXGLOVE', skin: '#f08a3a', sprite: 1 },
		{ id: 'owl', name: 'THE HOOTMASTER', skin: '#5a7ab0', sprite: 2 },
		{ id: 'frog', name: 'MR. CROAKLEY', skin: '#b8d43a', sprite: 3 },
		{ id: 'shark', name: 'SHARKY PETE', skin: '#5a86b8', sprite: 4 },
		{ id: 'bunny', name: 'BUNNY BAO', skin: '#f0b0a0', sprite: 5 },
		{ id: 'beak', name: 'THE BEAKED ONE', skin: '#8a5ab0', sprite: 6 },
	];
	// each figure's box on the original sheet (2000 × 667 px: [x0, y0, x1, y1]); the embedded copy is
	// rows 24–656 of it, scaled to 1400 px wide
	const SHEET = { w: 2000, y0: 24, h: 632 };
	const SPRITES = [[41, 28, 270, 649], [340, 119, 543, 649], [626, 120, 801, 650], [907, 123, 1094, 651], [1161, 125, 1401, 650], [1475, 56, 1672, 649], [1754, 143, 1976, 650]];
	const CUSTOMER_SHEET = 'data:image/webp;base64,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dLE4nT9hmW3LU8cp2bZtl0qO47qu53lU23Vse6ZYLBZnioUVfjqu2q7rOm6lU911XNfzPPLvuU5peLWRkFp5teh4FZ5TnBz8/bOtPbnOP4su1XSdB2+3zunasOfE1eHJokPERM6NbkD4ByAAqaxn9//2xOVKzUz05PDLOz/55rcbN++OPc4XbZdqek7h+oYUIEy0qzBTcj2K1HMdp39FeO8NTU7bJcdxHLfSI4+i9FznYuMSyP7oeVSba2utmSo917GHN1ZBOO9P2k5116vqOpUln7bvmYndGQjjuURMRMysNVOITERkX2sJlH7lvuN6rutVUlDPc13XqXQdx3Ed13UcxykNLJbAlDRs3v/J4SNHjhz54uixr06cPPn1iePHjvr84sgXR44cPrR/BSACA6nW9vaOjsWLOzoWdy5dtnz1hs1b39i5a8977+/bt/+jjw9+evjz6ocPHz782eHPukUyQr1+5c8rly9drP7rr7/8+uvF3y5d/v3SpYsXf/314sVLly7+tN0KQQgAUkKq6ikrk23KNc9rmb+gfXFnV8/ylb2r17/46o5de/bu23/g4MHPNimzbbo1Onr//r2RkeGh27dvD90ZGR19MPbw4fj4w7Gxe8NDgzcHbg4ODg0Od/tAx88jIyN3h4eHh0dG7t0fvX/v3r2Rkbt3742OjT18OF714djYg9GR4du/rzAT0ut+ujddcooP+3/Yv6WrtUFJKbu+Gsnbrue6rv3k+u5cOpWyGud1bdj3w62C48w8PNerAlUFIJXVtuPn8RnXIyKncOfgXKWsbEt75/J1W94+cOJi//Dow/GJyYmxf4+vtCDMCwC77o2Mjj189OjxxOTk5OPHExOPJiYeT04+efLk6dOnTyYfT4yP3R8eOrdUhSMg1+45ePTkmR9/On/hwq8XL13+8+q1v/v6B27fHR17+HBs7MFo5YPKsbGxhw8fjn2bWQKNn/x9/fpfV//88+rVv/66du2vv/7662rVK39c/v3SpUu/XfzleLeMYO3xH8+f/+ncTz+d//nChZ9/Pn/+/Lkffzjz3elvT506derkyRMnvjp+/Njxr44dPfrFkc8O7luZAgzXdn5kdHT0/r2RkXsjI8N3747cG/X7oOro/ft3z84JItTKY2fP/XTu3LlzP/74448/nb9w8ffLl3+/dOm33367ePG3i79cOP/TuZ/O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';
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
		const type = recipe === FEAST ? { id: 'overlord', name: 'THE OVERLORD', skin: '#a8b08a', sprite: 6 } : pick(types.length ? types : TYPES);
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
			const rnd = seeded(k * 53 + 11);
			const raw = { ing: d3.ing, steps: [], burnt: false };
			const piece = (s) => { const v = itemView(raw); v.userData = {}; v.scale.setScalar(s); return v; };   // (not a held item: never swept)
			// the heap: a wide bottom layer, fewer on top, one at the peak
			const heap = new THREE.Group();
			d3.g.add(heap);
			for (let n = 0; n < 12; n++) {
				const layer = n < 7 ? 0 : n < 11 ? 1 : 2;
				const ang = rnd() * Math.PI * 2, rad = [0.3, 0.16, 0][layer] * (0.6 + rnd() * 0.4);
				const v = piece(0.42);
				v.position.set(Math.cos(ang) * rad, layer * 0.1, Math.sin(ang) * rad * 0.7);
				v.rotation.set((rnd() - 0.5) * 0.4, rnd() * 6, (rnd() - 0.5) * 0.4);
				heap.add(v);
			}
			shadows(heap);
			bake(heap);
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
		shadows(g);
		return { g, swirl };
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
	function buildItem(item) {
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
	const PX_M = 0.0049;   // (sheet pixels to metres, before the customer's scale: ~500 px of person, 2.45 m; bigger, the user asked)
	function spriteModel(type) {
		const b = SPRITES[type.sprite != null ? type.sprite : 6];
		const big = type.id === 'overlord' ? 1.3 : 1;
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
		return { g, card, sprite, skin: mat, eyes: [], mouths: [], brows: [], blink: 1 };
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
			const v = syncItem(s, item, p.g, 0, ITEM_AT[k] + (s.state === 'done' ? 0.06 + Math.sin(rt * 5) * 0.05 : 0), 0, 1.3);
			if (v && k === 'fry' && s.state === 'work') v.position.y -= 0.12;
			if (v && k === 'chop' && s.state === 'work') { v.position.y -= s.prog * 0.35; v.rotation.z = Math.sin(rt * 40) * 0.08 * s.hit; }   // (sinking into the teeth)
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
			d3.g.children.forEach((c, j) => { c.rotation.z = jam * (j % 2 ? 1 : -1) * 8 + (d.shake ? rnd1() * 0.2 * d.shake : 0); });
		});
		binFlash = Math.max(0, binFlash - dt * 2);
		bin3d.swirl.rotation.z = -rt * (2.5 + binFlash * 10);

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
