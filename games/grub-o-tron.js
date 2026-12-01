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
	const CUSTOMER_SHEET = 'data:image/webp;base64,UklGRorQAQBXRUJQVlA4WAoAAAAQAAAAdwUAugEAQUxQSPXgAAARfyUgSVEWEZHN9mabZ555m23bzLZts9k2e2bPttm2zextZo83z7bNxoEQtpEgR+YPO3PbL4OImACV8o/Jd48/qn5WRavbVYeDKr2iVBHhcIjhi0STKqro4ya0uqmiRCs+4uAlDrPmdVxK1ciDIsaGyKbxtlKKphqlSu60tFrHH7WUDweqOByVq4/oUa9oL//7/7u2k2zb9zPn3iubEAgthHBFjJVuoSsiYu/KqZTT3nJiL5yUCxGDDZFTjDHUEEpM2Vl7jfH5/JFzzjHH+I65dnbAHyL6PwH+///3pSTbv/Vca2YzDCOKiIgiEn4hv5WZmWVmlpmZZWZmmZlmZmaZmWVmZpoRoYiIIiKiwzDs2Xu/Xmv+yC/726zN+T7f5/VDRP8nwP6DIGxJAwaDnb0E/u/Lmxb/bxu2alDTcP+vYQBSKiuTabBSEoAAYgcXEKisI5ghBb1vTYAZcLZEptt6t3389akTn769vqNBSQCxApyI+oMld+wtih07Owq1cM+vdyambccuPr1/9YOlaQUxG7K3LJw9RdO+YVdzTa3dkX0L04gTKuBDAKKeAUOKvUkHbybB3P15Zu2/cLZLzo7wJpxNKqYN2KpC88EJZu2f2bvcqWIkBAw2/TCD/SdZNL415ukQ3e/aESdhwPS9ZRdbVVBr/nYoDH5ysAGxMgPemgbbspp3fMrTodBIr4rZf1iGXHurRKFotg/Owf/LyjpadDkcTX29Cv/jwH8OkfP+cCksfrTLih9QAEIIJN9/4kQ4gFo5SqzDKn6VrQPLCjODz//HDsJL7Zj2witdaJXxQx4YIKVKW2mlFID/xw7CAGTbeZfCc/5ol0D8kMGANpXrWPPya69uXLm4KSUBGAT/4cQERCgytS/vcXjulUUKEECcMgOzPVtP3Rh7OjX1ZLTv5I6ujASMAfuPrJDt/7kUgfPrAoXKOoM122/69UjR8YiIiezxSztaDfJWVmArK/uh7TLr0OyTOTM0u7/5wtwjIuLq9OSnToX/+2RbWFArrzvEOrz8/gZpgub877wWAnGlrmQm+4cuBVPgrSvYwpJzT+Y9Yg6LeWiDgqg/nHv3sRD7dW0qnlsoTfFWYgBbJLC2jnvMOnT2zrahiggIgVihuePlEDme7INN8n8N0H0zAtyh3bsbWyNqya8OsQ6fnmy1IIJDoHpc0Oz6y0ZgThp5QeF/CTD45gP3WH3fbz/eYCsE2X1PiHXoTPb5ZojAAGTVGJ3zldOBedxf5kv8HzI0F9z1/Pr97ZaI7L7isI7AG9osAwFSNTTPndOYVkoiJs3ex0ImTQ+fkwD+vz+cTQNgLuCC/zo8X//Z9i0QILMvzzp0JvfRrkb4gRCAynXvOHru5x9PfLS1J6cQCFmwcvtzGzGX+6mC+F8ASwEy4awRch0WTIVU1w+PbWxsPHFpswWiFl+j8MhzRj+aIyECZNYevjpedBzHLjz4+9BKhSB5Mfv667mY+EL2fwWQgGxnj9H7/QZLmglq5dljIYTF0/u2QjK786z9lsu1mDyncHnrHAlfAmjfN1hwiJiZNVPxv21ZxGFt/4lFJs3c3ybxvwDmAGeLIHdODuyYpwDzwFp/pRhijOHwtS22OiCX/eWFQZVe/ur+TkvCF4CFv+RdItZVy1rT2PtzEINzfnGywN2u/yWwAYNlhG2OsUWSOl5yJk51KPNAbh9wiCTD0Y+sbHEAkAfyIdiT+fzk6LXjby7OKolKP4vOOy4x6xrlsvYe7G1AdJnvQmPm4aXqfwcAwADAgAH0wYAebH6wFYDoMr8RkX1xdUoaRja+Pu4QR5Lx+BfXtjxU5x2HtD+tnXMvPbe2t7NZAhKVwifmn7M9Yta1y2XN7oM3GhHd0UJYmvmfVvm/A10AsPEAYGaAbU6R4hlnMtFj/iBrJhrdkUNMgFhALTzyxCVmdk59e8eWR/YT2+UgNLyxQcG38Alr91OPWQcl59pqAIjG2jvhhvdLI/73wPIYbHMLQwVn9OgZZ60104P9rUAs4onU0pN5j1hXP/2znVsd6oURj3RAfvphgwQAESLkqn6XQ9Bs/zgXACJRa296YRF9ISH+dxBmZjCMwoRhIrZcsaVQoTUVfurNAGZA9uU/Z0j73Pjtrq0NoPm0TRzEvbJUQoSMzP4npEPliQ1pAIhCLjgb3pNX8L8Fm3QYtlrUXkdXZ/vqjiYJAHWH3OsDDmu/4akrtjQAtWmMdFB6+k4DRGhtF0ocjqZDORkRrNcLod1o//95YKsFDceohmZn7NDSlKw/ZPbccVn7P3RVgzMe1CTnf+9yEKari5QIb8WAp0PmC+0qGgHZco1CmvqgAeL/12FbLnPO+9DM+UsbGmS9IbvzkaeDHrnlDKhmWK+Mkg5Kzt4UIthwj0L7pzsiAGrnpC6HcqlDilk2zi6gd2ul7S/2oTWVBt/KStQTkNlz3+NAr3/yzACGAoCZoQ7I9gsOB2FvoA0idMjXHoVGgytT0QgB2Xy8pLUuB/t+jsIs66wjYFss3Xe1f6bC1wsU6geq7YuCy8FOfKWxM0CUqRnqlTHWQal4yIJASFBt39k6tIHlCgAiEarzksM6OI9tTM3CcAaDbNiMwMwwgALYelj7mP1ppuKZHol6geo4MeEQ68Dr97c4E7CJkq3nnBCudyuIkCGfOWtzeH8vrRDRQnaeGHdZlwOQd75Fzr62hlEbrBc9sPEY2nrEa0UdmOx/nsugLgBrxfm8Q2Es9q+dEWCiVO8d0kHJ2dcIETJky5kC6bCZzrdJQEQN2bq7L086KI1vlPhfuYmEGSzP1iWw1w6mybmxtRF1kVp3oeB4xCGEX+84c8AEdV4LYbhbAeFAth0pkA6dSvuyiIGAzKzce3mCg3g/5CT+/xmwLrpbKsfdEDQ5w3sWSMQNyG78u+gQsQ4xPn7xpg9dA6YI2c+LHIDtU40QoQJo+yZPOmxmevisEvGEtBYdtNmfponNaeD/lzEIg22pXOIwNNPEmZUpxANAFSC7+7ZLxDrU+NfLN30G69gUI/XyPeIgX2UkwgBk65cF0hGUfmkG4iEA1X2HOIDzQ6ucleGsgcG2VKxbuhyGZpr5e0sOiA4VQEV295jLOvR/7NucIckMwETJ1u/sAJpuL1bhqCVnpklHQPe3SojYIv1lifxpGt+hIDD72pzjzGRLFWgZC0lr9iZOd6QQmagBNB98QjrCF65sNmUZAQMmyNo2RgHY3tkQBlTrNwXSEVLp+wUQMZIvPiT2x/a5Jgnxf2OBzsnQNNPMuZUKscnsnfB0lEc/0J4ZGAw2PZBtF1xmX5r/7FTBIDtPThOHx2Rf61GxUgsuugE0PdqQlvi/GXAn5NrpcrlcDkdrsv9ZbyEesnX/BOlIj9+xijMDmyak3sxTAMrvsRAEcv63eeLQmLzCH88pIRAbCJnZVwjCzolWNRvDZgFn9SrEqyUdgSb3+oYGxEE1fz7uRnTy09vOGCYYgFz4h0Psi72+Dgl/kO1HCsQBmLXWrJmZyH54ojsFiDgjvX5YB6Ghl63ZmEcAy+BNluo9KkfB5Pz3Rg7RAIBqOzDpEkezfvf2LQ2k33rskS9N9vuWP6Dt66deBfugqYJDTETkTI9ffHMuIGKuWn/iAJrtM60S/zMxvMkIDUdYR6GZ3LEPGhEFAMjWoxMusY40zr+1Y+tCAJAdlykA09+dCr5av3zqcVUf459+eu764OiD0cErJ95elpEQ4QOhAJm9RQ6g6d4G9T8SexNS7htdjkQzla4vAiIQgJz3yaRLHBE3Hth5hgJMggBSr9ueP03THzf6gOz6oeARM2vt4+mHTZk5rYu6l/csnp9VEhChAwoIQ0CtHKIg7Hzd/D+TNx+j9TzraDS745sikp2npzxi1hGHh3edmcAmQQgB2Xqb2B+7fSukj46zeZeYtf+zbUpWKgkJACJ0yI7N7RKhoOWsE0TT4Gr1f2MW/8laR6PJPhCNXHKu4BLryOMf956ZmAHTICA/LZI/TcVjjagCPHO+6FEQ6muXgIgjrPX/PL24MoUQBKydjziQfTQn/4eBNymtuKl1uawjZe/XhgiAlZdtYtYxfPbKMw2YGcwAGKZBrboZhGlotYIQAmrxxaJHxKx9Mt3dKCFiidQrA44zc6lHIgy18h8KomloucT/LN6kLDfe11pHpOluWwVCUh/nPR3P52+YDGwGYEDHYDBYzYAPmTtcCqCpeGQeIJBe+ZPtEbMvpifvZWPTdLXkkjtzvl2GINDyjceBZj5S/wcGqR0TcZheg6rhZL4rUkxeuX0yNofogZkZrGYAqCFE+tlhDsA0uFEB6dVXZjxiZta1mYon5yrEJdfvEZFbPNGKMNKv5ikI8y+W/D8w1vtPdPTkvGNF0PqPq2N67JNnEjAYDLWhdg0155QTaPqrrEqv/cP2iIM4V1cpxCZ7iSqdiX1pBBNy6S3iIM5hhf8D03AoHwfvRK4KQgC67lFcTn2lgRtshgzdTrXwK4SAEALqxXvsTzONrml6fdAhrl6L6b8XLAiImFjHnQpyJl7PIIQlfW6g4Wfxf2EyJ4oxYO/KovDUxsnYzL+76mdTDMBgNQONrZYvCCHkwp+cQM6Xu4Yc4mCTe5ogYovUnqJX4dp9zysEQXbPFAUpfd0M8b+cOCuU/d6OgfZuPitDa9g5ExMx/GztjKJ6NJef+PPztS2pGlXRsH2c/Wnmp5Mea60DcOGrFhkWlEIw9fwYVfWm/+xR8Ae1YYBY++fBten/9egFzvLM+bUUBxrfripEGLkjxPEgwyPbtxTW7nlSLAyd3b4oBaACAlBLLlMgJl2TdU2mi8sURLiwep/PIFjXf9XILZ5douCv5bsZ1v7Z+TyH//UAzga1Xp27KByyKhDGgrOk4ymGAzu2FHbsL9qOPfPkxv7urETtzN4C+wuXaaQ3BREusq9d6X/NQhA57zxXIy//3RLpB9ZrE6QD0s2VCuJ/QYCzPl0DwQPbP80LS/Zciwt56nvbthTaD0+4nuc6njfyzeo5ChAApOq64XJURGPbJUS4yO0enSne26QCCFgHvGrMVDzXqXyo7r+IA/DE+4343w8zA+zsLuTqez7cge6QoLY8iM3i8XdgK8Fw4XkiYiby7JtHepsUAKiG1hNFioipcCAXFjLbh0qOU7q2GEFSrxQrmJk1Fb5uB6rJ3CdTpP2zd6FLQcxC8T8PAKivs794cdyF9h6+IAERCEDDvjzHJB6+Zba1YFjW5xFXkufcO72lY0nPht1HL951OBqm4tc5iHChXh+2Pc8tTWwMJDvHamitafpMczWorWOeDkgPX7AgZqFQKukAwEAQAP7XTm5/6oK9wnsNIQACzd/ZMQlHv7ANWw3WtntEFUzkzdz99fcbw4+LDnFE5P7ZI0Nb3me7RJ4zuiJYcx8RM+uqNP1uBkJAyPY/HQpAxTPNEph9QK3uARINuZ7WRgkB0wBKYZaCqgL4/67U7unoQZNzPAcgGNB+xdOxDKd+cmkDO7NEdSbn7J0mqmAmIsfxPCJi1pEy/bfRgggOIYCeX4suEZHb1xIs84PjR9PodguAbPmqSOyP3X/XKhgMAOoDWPr7iVTCLTr15+m3e1vSAAyBqpnO7csVZiHwPXsBgFkdrIO2D6bf2isQSC4foljExRPvbGFbDICaf86uwczETFwZUX5PFiI4Klt+zLtERJ73XQYIkv542pd2b66WUqp3JzzS/qn4QRYQpgYUKusi89nk7Y6Es3YXZiZv//jOyiYlABgi1XHgr761sxAAsmHeomXdS9vmWACQfICAAACBwLO67FHHy0CvgoAIlHrpUUyO3LgKOzOFAahGpp694hLV8BnNzI/tMhiqNB984lAVZ3c6AAD12jgx69ps/7I4nV19xyXtn/lau4SAsTIv9lh1AaQ3DRcLOxUSDMDC247r2PnhH3f35BQEDJBqe+9GfuZ6F8SsU2a7th+5+M/NwYFrPx18cYEFJBkACACQSqlUKp1Op5WSPgDM3nInXR+axl+zgAAAYL1TjMfJe86BTSo2C+gxGHrgDtJ6bpCI4sSXepQIjsrGvQ9KXhV6vCYVQm+/S340Fc5//v2gSzogPd4KCHOj6bv+D5ekYwch0H1xuuScbU44+WmRmFzHc8d/3b0sC9QZ1II3r9mO455tmXUg8/zp4Rm3ZNu24zjO1N8HnrGApALSjXNaO5av3bRt596PD332+dEvvzzy8Z4dWzb0dne05jJKAsBsrfm046WwPxOGbPycYhF/cQHsTBUGwCoFoDJ7JuJFX7fIMASQeuHWjOsRMZF7Y5Hyh4pFFxx/mhzHJdYB2fl+HoTBZe7s08krrzdLxEsAjYfHbce51ZNkAkDvkEeVnudO/Xd0ZRaoJ1irzk7YjufZBxtmG5i3a8h2XJeqeq5Tyv+9fV5CIdW5Yc+JX67fHBmbyBdmSo7jOJ7r2MX844ejwzevnvlke29HkyUBzMpyx+zgg+2T8yACVsw7G48X9zV2hoM6BACZOzhJFISj4NHtFoIJwNrwt+16VLV4OBeCnHO4GEATsQ7K1LdcCaM1/1wsOYVLr89TsQJyOx/arutN7QMSTACZAzYRV/U8enTulXYLdaNaPhp2HNcjevyKnGWkus/mXY+ImJiZmJg8N3+uK5VITfbYpOO4ruO4rkeVzERM5Hmu67oekVcY+f3krrWLmlLA7Aur+udO3KudEgiklv1DHF08fEeLMx5UA7nwlO1RfHTpUocMBqjey0WPao5stmQwZHY+CRImF/ZkYLaW32yP3NLo0bWNiA2A1OZ+2/U8ci41JpoQ6BzyiKowEzmj53e0pwHUAVTPl5OO4xF5zq0ezB4AQK27OO0Ss9aadSUzM9HMjyuQRFAb+mzHI9IhM1Ol8+TOpUOvdWYlZlkCmd0vRhea7qwNZf29OBz76vmwM5iuweqFWvKLTRSAo+DCh01AINn5m0213XOLFEJIPzcaXenCQinM1vqHQ8xExTuHV2YQDwBy+d8zHhGRO9arAMQA06X2F6vo6uTmr3zYnZUQiBeQ23Zj2vGIyHPtH3IQs0UASK2/MeMSsw7KZP+5QiJxADTtmXCJdLTMTJ6d/+fUG91ZCcymBObefTKOkKgsk2+nAQRJ78x70RV+cGFj9aL/TEZArfwzGEeg+eaaVLD5J4pEzFW8mXeyCEMtG4iM725Jw2yq9U+XWWtNNN33YbsC4jH/jO1SVXt/YzwMUyXQ9a9HzNon09T1j7stVI0NsODA3ZJLVd2ne61ZhVp+yXaJdZhUutgBJI0ZZNs5O7Ka7Ez0HVnXDMyq5IWPbCSpNwc7RzKACJI9Yns6avf3fY3VZAAMmDDADHUjve6eR0GYOTz7ZIuCP1iHnxJXrRjrVeEs/MONyjveCmF22XbdY13J5D65+EojgKgAZN6f9KjmxcUqFgAmK3OwSNqX1uw+/WNHi6xATCAXfjVecqmq5w2vV7MHAbSceOpSSJqmDmcBJA7UC4NuTLRmb3ro9No5Epg1CeDqv8UEFaBzOQkEkHPPOxTZ6GvbUJMNYLJQWV9mHVQlkN4x7FBVptrhaX78sgLgA9brBdJaVzCR80eLrEAQ2X45KhrsUcLwqu0G6ZpM7pNT6zIAopKbRj0iZq4YfSUdBxhssmXPILEOyOROnlvbGB9g2ZmC41ENvtgGMWsE1OujDhGHpN2R5xNJZj94EhutmZwHZ19qloDA7Ehg5dbXximDpusLlT8AWNTvcVT24RysavTbVKN63Vn1mLNnwqlZKtmlklPpeh6Houm3FgnAx+p+j7XWutr0l1Y4uX0TXjScP2DBfH97tbQmmhne2xLd/CsOce3C4YyMgU0Zmo4F05o9e/jz+SomkK0/TblU2+Oj2dmEbP7RJiLWIdPMCQtA4kC1/8Hx0Zq90sNzGxuA2ZLhnO8sPPBwTxWgAlXXjnk6YvpribTKYQBs6pB0AtnVm6u+/PLmzZs3v7xly+aXXtq85bXT0xSGdm4dXbfAkqiCzislXb3CG9kiUb2WEJBzPnvkUCRsn1sEYXiotuu+tNbkXN86R0WTOzRNXJvcqx3xmHKsvh+C1uQ41zeoeMglZ12P/JZeT80eALV+xCXi0Ni5tSx5BAD13LjW5XJctGYi++KWOQqzpebSB+cDZIH8iymICr87pimq/nUKtU28GaYRgPSpqqfSVtcFh8Jgskcu7OrJSQiBeV9MUw3NTO6VpQgGzPtgouRGwfbdnzekzScXXAuiyRs7ujwNRLB5yNO6FtPDTSrp5py2w2Dyps+1xQLNX+Y98j3RrWYTjXvzHhHr0LxHW1MAkkc2HrN1uVyOjdZM3sNjqzOYJWH1uqdjObLfSgc75EX1ZFsGYkukNmpLQEqV7r1e4hA0kesUbn+ztTOj5uwdI66lmYpHcrVQA7L96HjJpfDciRsHV+WUML9svRpIM9mDuzstICQs+KPEurKG/VkOSDShXrwThtbsTe5pRHSw9jz1iJmZuNrf2VmEwILTM0Ssw6PCgUYASBYBQHVdrSjHR2sme+ijLguzIQPWPvpSTGNOdg5nAX/S+pE4mscHGuSsBgBUpQQwS6haUbNh6y3iEJiJPM95dPXD9a8POqx9Tbya8gFUQHWfeup4RBySc//C9i4LgPkgW68E05roye87FiqEguyeAuuaVejPTpVwmHfcC0WT2/9cGtF1DxBVYWZiptJxpcQsovvPUrByZa3i183JBGvLlI6Z1kRPL73eDMyKmvPue61PBeh8ixRCCD8tN6Lh4tH5ErMYqGzbM6s3vLhxw9qlLdasQggfcs6uSQqhKjN5TwcHHdK+6eYyBE6t/XXKIyJmHSLbwyc3LbQkRCKqlstuCJqpNHZ+61wZhlrbRz4qmca3NyRdat04h6Jp5nxnZMgcKJLWWldorZkmt6YUgFkCsG7QZfZT9llj5ocFFUiWSuRO2zpumqk0euLZNGY/BjSX7Z9HkiqguW8xEKBrlCNxf12sADFLBaxF245d7BscGRkZvvXn2Q83LMxgFlEdAGTTkSccUiUzsfbvnM0Gymzud1hrZh2iN3n9wKqcBEQyQs675HAIWmv2Hp/f2ohAaD07wzoAO2fnJxugsqftcDQXv25GNMDq2x5X1Ob+3pYmS0kIzArkphGPtV8/5RrnFiaUwDOXPB1/ptL9DzvV7McMze7H56XowfpAG6dJR+jdWK0gZqcAVMehvrxLxEyVXnHi3xNbWhVmF5WQS846WpfDCs753SqI2nDd1SEyEzmjP77WlU0BIjFl88WwtObSw6PtCABr52PSQZmGVyUWBCAAmdp4JyRNE29YQASQmSNF0gHGfj1z/ODuLctbMwoCybd5NCKveLatChKoYfNYSOWq1cpV/WjN9PTyCw3ArMfQXv90SFCOMuXfDCDTu0sRsL63NQMxOwVk6vlLRY+1Xya3+OD8a1lgtiGgOv7m+NCtZTKAWvSXo4MzkzPx+652K6UAiATJ/Rye1mT/3QX4ANT6IYcDaS59oJBEgLSaFi5bu2XXoVOXxzkkTcNrolErhogDaCbyXKdUnPjnzL5XO1XivXiXQitXmf66RVZB4ghkDhYClAP6KvvSmujxsU6FWY+hvf6FWEQzfR6k6Ssvivy7GYhZS2brGOngTG7x4itzUE8wTBHk5jHS5Zg4Z3JBGncVKBiTO3lpe6uSEpVJkv2xFIGm0vdt0lfruaIXguaL2cSByszp2vDmZ2euDo4VSkSsQ2f3h4bwAGT25INpzUzkeURucXhHGokG4Nn+qPIHm2oASSPQdcXzVY7Wl2ayL66yEAgQEJhNWLN694kE5dB8NkjLL8Thlc4vgJilApmtQ6RDZXLHv1yaqqtpRuadcdZxOZUNoLquuBzIyw+eeWGuQu0ksb6xo2DKf7FA+sh8UnApDD3WnSxILd64+7u/RvNFx/U8j4g5Ak3FFxUiaL9gh1HJzOSOftgiRdK1n3P8aR3EfbTD8gMAiWJtGfFTjtqX1uTefrdZBas+ewCaC//nFFnkRqM/dPZ74fH1XjVLgYC1dYg4HK3Zs//b2aLqBTBMkkDTgam4uBdbAljvPPYCeYN7VzbBr0hQqKPFaLyJg82oAqRfGnMonJk3ZbI07hoslFzXcT0iZtYR0y9tYQGQzw06rENmpvG9OYmEgYAvAGjaVwhS6ccZXqt81JRKIhmEbPrUjk/Zn2bKH+1JwRdqCggIAYHkM6Dd9/tY5mG79CXXj3g69KdbLYhZCtJr+0mHz+Q9Pv18BrMLgfnfFDgedKvbn2z5vURB+PG+nJQ+RKJCfjIdhWZyx/Y0S1TtuWy7xDpMOpFBggCy7eNh2/GIiJlZRzbxZgqhoGLnQzckZuaH++dIJAcAZWWy2WyDAuAnvf4uhaB1uVzWWmsqXW6T8JvKLnx245ZXN6/tzKWQAJBLrrh1ojUVrryQASpQKaVSSqVSaatqOqWURGWCGTC77bnIAtp5FvD12gSFNnMiAzFbkc9cdDgCrZmKt/ctSwOzCYElX95+4jFHx4+2+FOv590g7JxdKFFTJC3U3qfRMLmj72cqZMuP0x6FxNfbkgXIvvxPkYiYmXX0ztX2cISAbDhWoNBofEcWEImJ1Pxn3/ns5HffnTy8c21rGhBCoFLOPWNzGDUpvy9dS8rG7rfOXBt+ODExfu/fH/f15mA+pNbf5Bo6bpq9O/sWKgDSyrV1rljzwsuv7Xj73b0fHjh0+PBnB/e/t2vHqxtW9yxpbbKUhEBCYfvnXixQZv2G9IV906F559shZi3zL9isI2aa/md3mwJmE2r+2nf/eELMkRX2K19zzjteEBrZoFBdJC6gdk1EopnJGd2oAGR3PXaIORw9uipBIABIa82pqdjQ5HYVDiBbLtthEY3uzQJAQgC5l07/+/BJoVCYmnww8P2bragpZWrrA4rA/XcFakjV+u6fY8WS47qu65SKE/980inNh8yOYi0dkQ6RvfET7Srb+dLeY+cu3/jv9t3RBw/HH008nnyaf/r0yeTkxPjI4I1LZ48d2LauI5dGQrWXfGudJT7L+FIn7NCGn1WzFuQ+mSYdPTljP6xLxc+mDJBq7rOf/POEIuLG/+5ISb8x4RH7o8n3G1BdJNJrY9Ewxhj+9eHVZnbnoY0Qs61/YwVLQ1QAMrej3ybWsVz8dg8yq977HulQmW5tzkoAIhnR+PLFCdvxqNJzndLUvztbq0HK5qPTHBqN77BQVarstj/yDhERMxMTkTP977YmwGhCQDZ8bXM8lIEM649/98Bzb5xcPz2fbywWITl2QwgbG/P1Y0eff+rX93zkXbvWgOUiAMiWs0WtyzrsS/P9yNxlh8Ph0S0KwOwE537zjRAdxBhOH/n+e1bgb8oByIYlW8+PecxRhL+/vRlq2i47xNo308V2VBfJtHE4IpIxHLq23ffHeYhMllLCC+9psDyqo+HZ8zMUj/jqZ7Y17ezcCy+9/Iq3v72rc9H8JksBUNm9M6RDZbr5coMERFLOO/DAISKuTeROnluqZDXV9QeFRc7RnKymcrvGHGLWPpnJGf2sEYDZhOy6SjW09keKxRg3Ti9CCDHEGGKMJCMjSUYORsYYQljM1/996Mkffeq9O1oTAokhhIB65hLp0GlwGeCj/bYX0tTHc+RsBe3HX1tEDyRjWH/20zsBXxOPStm0bN+1SYc4NL52x8pAs7I7T6z909NVKrkAqN6B6Mj4l9v2n45MVjeBG/9zAbrLREC2HhqlWDA889/f/tnvnj70wstHX3114tHY8PVfjn/wSu+ilb+xDtf75wULSAqo1h+LpAOzd/3FRiWllJBq+Y1SOFw40yJRVWbfH2cdnN2ZL9uUBABjCSGsTaMcBsVuMdcxLsJi/bVnfvWptYtyKSQI1Ip/KbxHryo/q5+QDtU51aowS8HqB/8RYmROZSBjOP7Y9ec0mwgBIQSg2raeGZxyQ1v/1o6h3dc91v6p+LFCosmuvykGDK+dZLpGhYPvbztAggiBxpdvlmJBhsgYYwghBmbWzOQURq/+OqnDdW6sTwECIhGh2k86pENkb3Bzo5IAINWqSzYHYy9/ol2iqkxtGGMdBnlTx1uUBITJ0XiowME4PCHd2F3k+7/d3pEBEkIA8sVhj8MqfmzJWuntxXCcv55RACBmJe/6/Twwbx4yhhfue9sKMEuoDai5q/b/S2EtHr1sYHb7BOuA7tUOJJtq/yMWozWYEI/dt7aEBFJrzk9zLHIyM7kcjndlvQWIpMScQ5PEYWj2rvemqwCpZb/kiQOQPXxkgUJ1Nfcc61CZvEc7MwqAyYTs/sOtoUPgtAyy+/j3PZ1ZBSAJBGRm9zhxOOycbkTt7AGHQxna2oCqsxDs3H8iRFdkPPn4TedJzC6EAJDZmeeQ4qEPNACatt39GycIP96SCgEhGksAqvV8/JSghPnvdzdLSAjM3X/HqQ+tNetwC+eXKEAkJazXxjwdMpW+b1HVgLYP/iuSL2fs3Is5ieoyve2xDpu96ytT0nCwtgxzEKZPkNZMxX9PbO2ao4AEEED2QJ7C0c6frT7mfkMByuWy1vrpriwqxewT2PG51wJz5yPjqz9Z3giYDqEKBPYhhFArh8LiG/fs2bN79+49e+48TEHowjwIIaoFVCnLamhozDblcjkLJpt70olf8tDiX9e2S0mgafOfTr2EPH2iE4BIjvafHAqLaeJFWUvmXvjVJmauwjT8TqelUFM1n3U4LE2TextNJ9D8+UwNXYXjxcllcoqjV49smC+RCLL9J5vD8Qa7fLT9GqBcxT7XIivEbBNAe+FdzyxitqJx/erbcwGTAQ2N2Wxjtql6NpttzNS00imllJIVwj+az1FYiyN/+9vTTz/9t2denLP2z2MvywoBCCDVsqRr2fLedZte27n34JETp06f+f7chYuXfjvdC5hLZg/ZHEzyI/WF41/fvpwEVOexYZuYmU3A4wfnSpGgsF4fIw5LM12wZA3IzJ6nRMzMVa7MlxK15bpR0qGzc3GxgjC87PjNqZGczESePX5l11ILxhMCatUfxKHQxHO1VM+NMOhKj8KsAwC2XXLDt/7w6kZknfT0+zUZhARAoL7cm0eOfHHk6LGvvjrx1VfHjx07evRI1c8/O7j/3Z3bt774bLMMln6/EFYMi24IMeqAztkFENUhU2u//6f/v1u3h++NTTzJF6ani8ViccaeKZxqM5eAbNgzTQHUrWD++N52OQnIeeuPXh7Oe8wcjuRpdG8LRKLMPTFDOnweW6Zqwdo1Wa2S/pwvUVvKfYUINA2vl4DhkN40lDhaMzOTO/Hne53KfAKZzY90OFPbJCCqbBgiHUSXR1+wAEAYGNUAQLPz2rsfPnxiEVktz/S9mQXCQEX9w9r9ZKpQmC4WizOVRb/T01P5yccPh08tSQURWH2HMzH2czSPvJQS1QFr44DtOlVdr9KtdBxncKUymIB65WkokruNFz+2tqSEgGps6Vy/97u+CTsE9TvxhrdlIZJl6XWPo7Df8rVzkrgmeVcX+Gr4zuYoJnemjSeQ2WXHRJImoypT6cm/+3KA4QDZeDjPoczstyQglUo1bB9nX+VyWeup9ywJQMweAZlq7v3yE88dW19E1szuo6OdCmEB1cmWG3bJcT2PQvU8z3PtS2tTCLLgZydXNzKjc6IZ1SDTW4aoqudRTc/zXLc0+Y6CMDcgV48R+1JiNmVhDKce3LO0BCABabW8cNGrK7r+YgoiUYEN90lHQV81Sn/EVM293u6r5aoTycyRbAIgc7bEiaQ1OaW+dgjjA+2nbQ6B3VPNaSs7v6Nrxdrj04HK9omcBCBMjDqAVG71B789Wt9YhBhZOdl9m3ISCFIVVj3U7keO6xERcaWuZN9E9sDmORL+MvsLJXLS/edUNcjcqyMucSUxMTNTVc+Z+b4FwuRQXbfYl9JdxcXLd82WFWqq5dc5JDotbLYgEib11pNINP3aIiFq7HpMRMRExOz2d8Kn6uh3I3G+y0lhfMhll12KiyaGPedkQyKklv3hhKD5+ss7j/54pX9oZGyKdADNlzsVADE7BGQqt+Sdn0eLHoUYY2T1ROMnn2mQCKMSMFQkZNs3RZeIiJm13yqamVlrPXFsSQp+BFYOBE88/XWzBIQQUG2HxjxirVmzzwpyb6yQwuxy7mXyU87phDEuDuxpl5SopnInirqup7ekE8c6WGI/5WplP9fbJYSo9vaER9WZ3MEeX12D0Xg/NSeAEHJ5n0OcRNp7vBkJIAC54rLDwbRTdEmHWtY0uFZBzA4BpOf1vvvzqKeNynTno2UWQgMM9cBaP1jBrCPkwtkVKfgAcmcWru6/3qgqoNoPP3KIdUCupPw7GRgO1mmPTEDGYx/ftqxEFWvDKNWXd2q+TJqGI56fsu9q3NdRISoa/BA5d1cH8CKhhEB6x6hLScTulTaIJASstf3MwaJ8tLcRYlYIyIbOV78ZyJM2LuUvbc5JmEg27puMTLPTt7lB+lGvH4+eCueeSQMC6pkzTzwKVsn2zwtgOEDumzEEF4/uapaZ6v6FdH3z6HYLCVYOWuVGhxSVADLvPvbjjm2SPmR7v6fDZ3JO5xJBoPnAhJdIhV3ppJBqw12Kkf3ZfDkbAGSqZeMXA3mXWRuYaeyrRSmEYZUJqKUX7Mg0e7deaUQFqva8EArJl6bp75cpQC09O+URcRjMQ1vSEMbbNOFH51ApJYSXPtguKwGg6ZNJXe+lX9tlwliHnPDKZa35Spuf9yd9Tbye8jP3SjTFzzJIBCGXnLMpKvVPRrlcLmu+2QWRjIDMvDMWo8kdc1TyAZALNp8cmibWsZcPzVw8t1YhNFQEa+MgEeuImIb3ZiVqz//dRqGxNH2uS6neCwWPiMMpHmiGMDoqOvqJI6DoJ85/uMxSG+57XG/0ZHcGyZJ6J+9Dh3KuGbWy+5/68SbftaSP9GmXo3j0ukoIpDbc9mInqb4vM8kBOfejGY6Ne+fzRQoJB5Xp2n1ptEi6Hr1opuJ/b2QQDmoSkI3vFyLTWnuT++YCQlTIxu+cjp402WeXrB8oeUQcCrs3OiAMB0Dlzjjkg0xgv4ppiOGlC5eXav/dpbrT1LdKIVHwwqgfHaisvU+sagJo+iTvx316oNEH5N7pKNz+lTIhBLIHn8ZEaapIV+RfUgkCNf+XEsdFs31xdRoJBiC3/shg3iHiSDQ4SnTK5NmDe5tDMlhNkAsuOcSRMY0fbJYABKBWHwr0TTP/3CMirhqMxnapJJDW3ulwOCQpjQMckvpiDHe2CQWZPVwg1nXPxSPNQIIIdP9LfrQOoPX0ZiVqzTlS8OPlj85R0kfvcAQ0c3IeEkN1X+FolJpFUi6pgKZrCyGSEgDU2r9djotmd3BLCkgqyOzzZ0aLrkfMUSi1R5R6vDI5k0eXZyDCAWCoCGrtrRhopumvFqcBINV7I0RnWmsm4qo6MBUOz4FIAMjeu9EpS3IfY3j8IiRUaucUsTYg39+YSpbmY0WOYqgFPuaeKJCfwvetflTTCSeCkZctiKREavMkR6EM6u1Rbx5JKjD1YUOSCMBaP+DFRjNPvtsMJFTmhUt5zyNiZtbxkER1PdHM8NFeBYRlAKqSmd0zFAea+m6ZkpCLvp+JzKoymmsGYudql0oG1XKJ2E9XYmo2ZmB48QaZSFA9t4i0EZzTOYkkSb9yPyxdLmv3iPTT+l3RV/H3JUrVkqmNo6GxfXK+Sg6B7HknPI0lqZz5lEvr/55VCaMyBwrx0UwP9mZkIkFtHnCIiCt1hMruhe6d3JCTgAirtxoBQDaeKlJ0TFS6uiGbmn9siplTksroGhyAvYH1CiIRZOqgHWjkOPYlD3H9gSYkEND1i8NcR+VyLc2T2xqSRGDe0WnyUa6uq/N/y3y1X7D9UGngWT9Qua8oHCb7r26JyqTA6j6KeeQ2h0po7RxogkiWVOcFJ0aaaXLvfIXkQXbLfZe4qo5SBZ04J+YrACLcPqtIQAA9f3ocldbM5N58p/PAY9I55UCHwjS+swEJAbXhUVgSqd4RZL5wuDeRGo9Psa7ncrlcrqHp8hIFJAagnrliU7VyTV1zcm8GojqApVdKvtzRLSklZa3UG3YYzJ7770tpJIlAw7ZHHJakHnlOkSiRGsxE91YqkSSAav2soGPN/ODjuRJJg+zOQSIdvaqjG8stCRE6DIaahBCwtozFQGvN9OiPCeIw1F9I6ypVK5iZ7CM5mRxt1ym04VEcoyGuf5qVEEgWNGydIF135XI1Ln6akskhBNIb+1xiX7qm/XW7qiWA5X2uv8l3LSVRK3vUC8ZMbrH/+QbUTArZ+MmxkCRSvhM0Og8XT2WRLLLhnfsUL61p4sNmiWRB084Rh3UC6PyBXBSTKHNHZ2KhtWYdrhfNmpmqMxN5ztUOQJi/RvZI0Rjxnw1zlAQEkgNq9d+s69yX5gddKlFgbbzrkB9dkydfzaAGALn6lj+v8HlWSQlIADK1dlgHZvKc/NlnFQQAkRwCauHP10OS/wH5oDubZMJYz931dOzp4e6sTBTk3hkh1ong/bNSmQ1y5Q0vJiFruBx7juO6nufOTAxf//nUkRfSEMmR2TpuDM4MfrU2pxSSA2j+uqijlIdy9Rr0SVYmiACsV/odj4ORc2KOFJUAIFMv3CX/M2da0kpJSAmo5m/tIMzkOg8OdyghBAQERHLAuvIvIRYjSXfKUvquFSI5AaR6/iCOphwK09B6BXMAQCHMtg27Op4l6Hbqo4zZBKzXRrl+lFpKkz1+4/ujn+x9fV1nS9ZSgEjEKiqV23zXHEz09OrO7mxKIhmA9La8Dl+9xcoBNN3flEKiQLYfHytxIOaxjRYgpVSpdLpxwfsTRMzENdy/1y1sbrJSKaWU9cEU+WLyHKdw98SzFiAERLICcnbbS6EUp4LGNiiRKKr1kss6wnLVEDTrGwuUUaws1m5/QFxv9MuDPSmzCcw9ZhtBhbhwbHN71kopVBUJIlVjz4EbRYMwERUGjz4/NwUkguz4g0LTIOVB++TSjy0yQQQEMOel7ydcZq39eWfmpdKZbEv3xrc/On5xzGX/VPjv9zNf7Xv9+c6W7PJBYl/04Mal03vW5CQgkhdAs/NHJ0KH9EKSCcrGnO7FFpkosvFQiXWE5ZohaLY/ysAYxdHe9HfScc1HT8UPczCc6rxc4jrR2DLuxfWNCjVFUgKqoe2FUyMzHkUmP1prZmZ34vedyzIKMF/ToQJHJqlIOZCmyZ0NSBABAcjchsM3Rota+9BaFz7efuDMldvjU7ZLrKsy62pMRJ7nFPOj/b/8XWLtl8bfmp+zlAQAgSTCypV/DLGHpAdWQ49flzAKijXunOQIyn5D0DzynIJZkA2z9x0OHBtOgOZ/VikYTSC9eZCMp9np39osEwQCgGxcuvXsyIzrEYdEB8yitWZmb/Lquz1NCoDRgA3DpMNWuitNvy9VSSJQqbLdm0/MaP+cz5dIh8has+aaWjMx+2I6364AWQUieYFm7Y6DFTBBuZTBudRmGEMZqPUDxDrscsAw3HNZw2RHe/2fQ9SJUvgwbTqZ3TXFxtPsjXzWqRIEypq77uO/xmYcl4h0dMrCbiatNZM72Xf4hbYGBZgLaLtkczykbOUw9OM9WSSOlCrdc4f8aWYdIbOuzqz90+QblkRNkUiz6/86j3TEanhyexpmQRmo9l8c0vWiOb8zhwRAs+/APDLmJSQ50HyjRZpNQDadLHJdcIzKaKapn1ZYUiYCoDLdO84MT3tERKy5rkgxMzPZ9379YG1zSgJmAuYdLbhhKasf72qPQtJAKtV81glQl+z80SGRaOn3PLYRmVxMeeSA+XyLhEhOzD9cYB16OTrNd97MwHho9/5iHuh/HHvV9aCLWxQMh2bvg/M4BSqjmaZ/3b0iI00HQMrsmgPXx0tExMysw9fYAQ33lCZncuDE1hYFGAiA2j3mUkhyozx6ck8DkByiCqSy3pik+jt2MKuSDLLzwZORI4tJJJWciaOpsFlBJCag3rxHup60e3O9guEg208+JV2XVTGfbjacAe3lT2wExlwcI0WjNVPp3leLlZkwACkzz7z72yNHR63y9MpMUzc+XpmBcQCotfddYl0/GplGNzpTqJogUilrxQ3i6k5dWZ9R1UQSq47fFxxfbnwOZnTP5SASE0j3DpGuL6ZLndJwsu1MkXQd16J5/CUFkwEwtDf/a30+X1RSiMyhcVw5Iq2Z7AvdEkaCmQFSye5DtwrEOmKVJ0lJHrRmcqdu7F8EGEcuOe8Q15FKcH5PY5IIAQGlrM2/TBLFyhicm7tyMqkgW79z6EBTQI9eUckBqI6zHteZ1k/eycBoaP44T7ruxWFH7g+NRjMAaLZ/4dkXX35l4vHk5NOn+XyhUChMT08Xi8VCoVAkg2hNztVeBSMBaGfNa4+OuppZJ4lmcu17r5hHNn85RRwaHaiM19ebShQB1dD77aRHxDFWFokK557JSEAksMydLmkvcp7jTAtEQgKQzUemWMdHh+39utBoyHwwQVx/qT3yoOnRegWTGboXXPuBmz60bfuON3fu3LX7/X3VP9y/f//BH54SR0dSlHQMmUrnW021euEHjt8taWYducrTl2aaudwNYZrM9ofEUdGVkjQVT1gySSBbtvfbnkfMkbUzkdP3ZlYByYPcnmmOR4XjKL8plSTWa+Ok64/vr1cwF6yNY6SN2icX3smcNJqZwdA0bZtKpdPpVNryn3nmT5sio2f2bi4DzGPAjlse+OeMR6wjl0dv5ObfbzQN0mv7iHUEg56YzvRofTpBkGo/MuoQMTOzPmZyJw4tSSUPGt8YZh1ufRzNpV/nQRgTpQRSK/8hIxT3pM2F1Np/iBNK08jGNAxnhq6sioDK2nLH4Wjomrl0bi6EkXZ9458nHWIduRxy2AuT098JYVZgyfkSa9YxrIYuLFKJgcz6HwpExGbQzJpo6vyqNBIGmc23PB1+XRxP919XyQHZ9oNNHBNSYnj0fU6aCvKZq45p6Ijt0/PNZ52AohKAaj70lNgcVPhAGcmsveTOJwpEHJVceWUq7LeMYx2YYh3PfCyjmSZ3WzIZAGvrjQKRNip7xUtrLSQK0mv/LLGJmJPtM+0wB2CGMum9k15cWJjv9KRhKNl2pkQcrFwul+vJM919UcJ4ZmkCojoAOf/rEhlDu8PrYCjDymXvDcwQJw6VfmqFMCvkujHW8VQBjuAo9v5dqhIBsvXAuOuRNiyTM7DVQoJA9f5ZIh1lLcxLw+sVhFlQANbGEZdiwmLO9wsVjIT5Xxc8ZubEKp2eIxPAAAERHIDs7vM4HFbApfMtEKZG0/Tc6QJTJJogppurlWGAeWddHU8ls4zGaE2FDxplAgDNxx87RGwazeQMbEgjOVTHBZvYOMzM9rdzIIyCInLZxRIFkqQ0ivSgeerLjDQRrPfGXapgf+XkYLrdq8wHAyDCgVrTRxwOJdEza5p4LWUuM6jcK78ViOtNvujxFgVhTFRVB4ocO+YsxDSw1jIfVOdpm5i1idkd3KKQEFDdvznESeENPyfNgcRcmHNm2iNiHUxpbsk51AzzoGHLiEtc04/WZV2dfRpKs/3FXBgve4VUGx5SSO6Jfp0PYXJAtrx7vUBUV/JFhaNZYU5UTa0eJx1DUYnMnMSMVDzVKk0H1XVhhrSp2bv/nIVEgOr40yXW0U4IFY/nIJIC2Z1PXWIOoGF/mp/uy2BqoNZcK3lUyUTElURMrJmpqkc+TaXp1nMKCSVQae0Z17pcH3tPtiizCQFYHXsGCh6zeZSFnB+XwDRq+R8exyKVBQeYk+nhGymYDarzB5t0tOrWookGXm4AYDyornMe6ajHkSzAItEbWi2TQ73Q53iBlFoBjW5QmBjVdn6q5Lie57mu61SW7GIhPzn+4P7I0MA/169eufzHlStX/vzz6tWrD8lUPPN1ViaVqJBt58kEZJ/JQRgfSD/z8VDRY+NkZe/OKiUMI1u/L5KOFWtl77c2abi2k9Oko1V/LZrd25syCSAXfl8kHaaoAuxm45DyuEcyEOaxXKntQ6UgZf/+NLvHG6cEAnL+wSfFYrGQzz+ZeHj3v6u//Xj62Kf7333r1Q0ru7uWLFrQ2jJ37ty58+a1tLTMXzPgmUrz2Ko0kgwLzpGuf6Y7z6kEEAIqu+nMI4/YfJT/IgPDyMyuCY+Tgcc2po0Ga9c46XioFk2lK71p46Hx/aekw1EB9mdioZBfjxigCmRBy9v3HLOUjmSmAwJA9p3+u7eu/3rm+OH9u1/ftHrZopY5TY0Zy0opCNSUUkqlUu1f2WQs7R3MyURb/IcBmGb2NMpEEAKy6cWz4y5xIE4MT59cBIMAgLReuu1SrOhZVNlffmcGBkNq/R3ShmMqnu9UMJy17R7p0JSHiXmYwjzXWmIBd4BlhrXpUpFIhylWyWMb5MS0vPbK6s7W5mwmrRCmqFJVtRzLE5uGmbmaHlydRpJ1XTeBc61dISEEYLW/fcNmDkROCTt/divjLDlfJI5H/UzXlilhsrYfShwXVuxN7M0YDo0fThKHJ6lHmUiKzNEV84b1zy0Ig/ZYB7lkZvnZAnEYlbp/tMKmAxBQGUshRFHbh7TeGPdYm5XzeZeYiLXWXPykQSbZyv/qi4mI3OFXFRIEMrP80DiFQDqT8rE38JyCMCgAmTuSd5OCxrZbMBjUgaekY8Ka2R1YqcwmsGDvsMMcBvskUsnMmMbS4WAvDGW5ALVg3z1iQ9D4LsswAmEK3z7U2lsem8b9ftv+7/smpj0iImegTSLB1t+pK+fxVNG2H384B4BIDqjs5gfh0BelXET3X7MgDAoA6c0PHEoInj7aIg0G1TPqcBLQyNqU4QQyz31f0BTF2Bx0FMK3suYxALACkI2b/3XYCEwXO5RBBAABIYQ/Ifyhtlxw0SFtWPa+m59pXrLh3dPXR6ddt7At0V4erSf30quvbtu+49UWCQgkh8xs6iMdcimOkrKQc3uLBWFUAN1XbDch2L3YqWAsAC2nSq6OCcer66Z0Zi5gOAGV2/FX0aNEOPJuaRhDr+UTAGRq1XcFzwiFVyxpEiEERKUfEbSWtD6xif1I0gTQb+1KKZnOLuh9/dCF4bM5icSSb03Ukfdfr0JVkZwAZGbDoMdhsQjHqjeFq1Jp/OseCWEYw4b/ignBXv9KBQhDA7DeHi9Rvag/WzkA3XlRQRgPUG0f9hWI64Zu4qnvzSDqEQW6VqI65Jy9/9lcf4WvswqG8QkRbg3ZuG2SWPvURPCNpQoAJABkO1c3QCQzALV/iuuGHuy0UFUkirRWX/VYR5qHOccwk+s49uNLO+cpCOOicfPfM24yPHrTAgBzdfxpE9eJhjOVy2VfXDzRIoX5AcjsqsN3ZjgW6pGkCsI/PwCgHswwDjAMGoBCAsiuP/+UuM7oyjKFZEF1qTYNeKzNQ4MrlYRfkdQArG9KWpfr4EfvN0EkLqS1aYB0xFmYPYHJK03cvnhye6uCMDFk18kJl4yi7jie2ZuVAISZAVh7Ch7rmNBf2Y93Y5USyQCJhp79t2coxlgs0V9c/975EAZEryHZygPNW3/Je1xX3ueNEhDLtIa19ran/ao/QapE0+iLaQmImomW/cVlXVYVztl2KRIXsDb0uxwVx7FgklMYPLmxq0lCmBmq4+ikSwZR/yjnt7kKgDCWnH/WJV13ckBT+xqRBEKgUuU2nR6bhxBjnKqXb2qtPpFlpAMBWEsO9Jeonkr7GpAsqC67zrvab3m4o8FKHm1v8JXcEGi+7mmtpQq8oTVSJC6Q3vqfSzp6P5IGyCtNXt46P6OMJQTmHxhx2RgaHkH96xUAYS61+ibpelFyMbZ/bYdIyApIq+XlX76wvhFqklRg8fCFmAJYDqCcEJDZni9HqKLCdgsQCTTnaF77LPumEuvg/AfZWYEQWHCzCit0+7oVkgVCwHpu0CGOAd0wxS0OftjRkDKZQPP2UTKEUtP4ya4sIMwNmXrhbmw4Pk3KoX0yDb6gEgI1pbJ23f6bl+YhVqVs4dgXV6xaDMDMDDbCvAjIVMdZr6LJDelkQfXUS6PkR/tKrqR4pEmKugfqg0DHaEWVbP/ckwISBWjYcs12SccziS7JuX+0M5M2m0DD1iEygtKTnO/nSwiTQS666HEsshbzTfbbGYiErAEp29mltz/+RujQEckkJSgpzJ+9GrXAkoEE6+n1AfX8La5ofFUaQOKoZy677EvXIMkhVsql080GmEII9DypG83O1WdV0rSfGsw7LjFzDEiKjtl9/OmidCqlJEwmoNYOeFx3GptCN1ZKYXRApt+cJANJaTxzugEiGeFTyqZt2933HokuNIKFYvj347dvt/phZoasLoTMnrTraaQzlUBy3ski6cDiYB8rZXJ+aZsNAJBrZ9zwVEpz6dcOhQQRgNXas+fEpcHJGYeYiCNzTYWznWmllOkE1IYbDhtrck8jTAfV9muJTcB0jWD3UhcSAioFqZSsBJq2nV3xv6FDemKe4RBOHvj87lWb0jEGeIDquce6Wtb/tSlAYNlsGXM42EQyO1eXSiSfAORrTgQMR44vYgnNpTMdMkkEIKVU2UUrt+7//srNB0+KtkOmmP55ZVopJSUMJ6C6Tj2l+lI++9R8CONJteaGy2bz/l2pIBIRWLxj85ru9uZso6VU2zbt6kU/WcQesozKqRM3jv39h7eeD2BSLMHQ60HO/4bqiX5vrkhOVKqufoeiCKdjNcxM7kDvbACAtS+SN7767adem5fQ9PSQhUQRqCpVpmXRs6/u+fy7K4MPJwsOcyQZa1r0bcxICYlKswmoRYfvkVE04PatVgkA2bB5lLjuWIKGX7cgElJ2nBm5ee38Vx/tenFZ67mrbTvb87voRGnMQTJuvP7kPdfubNGdFLMBWMfKA6mXR1nXkft9ViaObD1Z9MKL4dhTP30x1OSNbEwq+JWQas4Zl8KL/3f5jn0f+c6fj85DaJoev5BCgtRGpVRWQ27Riudf2X30p7/+78XXT6yHesIrb2bg03ACMrelr8T1o3y3tlgQZoeAAJDeNuBwPTCF45hIQzuaIJIS1pZJu2Tbxfzov79+7/O3feDqu16MrIjJ8fTLv7xr71qLrk2vMzX/sldXpS8yiQJAquzhxw6FFecvPf65d+z8yJ83XMUYO1yV6PF2lUiorlJWpql53vwFC9f953F43vmcUmpO9xvfDzwlrh5I8+XOJKqKSikBKzd/ce/mN9//coy5Xqa/Ph9m1mfTD2v12Wlic6jD+e2NEIkIZDZes7kedC0dIXv3dzZBJCWgmq84jut5xETrx47862//mDPREyUxoHP/1NYWC4CIM+DKHElrT5F1PJk5lOKHFhJGNb0x7hBzODR2/rXOBqCh93IpRjx6z2H2U9iXTiJAdb64eev2t/d8eOiLb878dOHijWnW4Rc+SQGQqqF15dtnh4qe57geBSscyiChaqJSpqyGxtbvmeqEri1vbKki1f7FYyKjhOKJrBRJAWvNTwXiOtDVdIREd97JQSSIVNsfExFxZQhhEehGSqOYylQaPrVpvgWIOMPcw7xC9Q5ybIiImdkPM/PUGyphVGZzX4k4HHp66ZV2S0IIpFf85MSHTm/5dtIjImaqtI9lZRLJFdfzhWJxxrZLjusREbEOnx9uU6gqpcp27zjxz/0p26Egmu73AolWFQBUahcRc1TMHAJNbkjZkgXm7BwhNoYYFxfalUhMQLV9NOZxPehyuawjJHd4YwYiQQE1/5xXoUN1pQRmnvnn01VNChCzQ8gF5xzW/tl2wnl8659r94mImDXX1Ez8cEMVJEd6+eWiV6EDsvYmL2ydpwAIIQTU4vMlrTke7pE5uc1n855HRExEzo/zFBIHmHO6REw1uVJHMfycrCIAQFm5zhc//2PU5SBcOtw4S4DqeRwdM/ln1lrzzDELy0YI2bT9tmsMMr6wPo3kEIDMvXWTiGMXNdHNTWmIBAUg0688IWJdB0yXpB4i7fYf6soqCYiYY7pSe56S9s+lC/dDcQ6tWNJ52HE8z/WImJlczyPPc4d6KyASQ8479NQlDkSaJ86+tiAtAYHqasXvLut42geyqXTLnn7Ho+p/LJAieTIHiqxrso6cbnRXq6mUVHNW/EZBNA2uVsCSQ7WG3z3S0fLTwdtDwyP3xsYfP8kXCsUZx3HcmbNtMnkA67kBqgvlia9/0YJAcggAquPkmENmKFdqzfbvSyVEwkDN+dENjY5IkVoz2Q/Ob5srpQREPQK+4ATpDSPM/piurr0XBhdeyaSsVx+MP56cnJx8NNzfPzz+6NGj8bHRnztlsjRsG3GIKAA5k9c/6ElJCQj4VEt/KnEsOP+mBanUwo/vzHjERNS/JHlgbbxPOr7s/bZI+YOUSllv5oPlD2Rhyx2iQqbSn88QR8L2iZXdPStWPrthy/a393yw/+PDx06cOn2yV0EsH7XsEmlzzB+6XAIiSQHI5q1XnnhsAl3N+2uVhEhYAKlXxiKjOIK9GkGSqXjn+5dbFarWhW90fXScdVj7p/yupQ85BMpvtKRs27Z9x863335rW+/SrrWvbH1t6ysvbezJQAAiOTp/mfGImVn7dCcu7Oy0EFxZPZfseIxvVAAgcy+ey3tERHdWqqSBWnvV0XH2LveklT9IyPSyfzUHYOd6NwAXmCpUVZm5ze9ORsJMd59VqJQqlbashkwm09iYbVRIovbvilx3lNgbnrlhhuSBTC/aefGxY4qy9n5ZAJE8Qi44Y4fGDrspHJREJcWNyauHVjcr1KwDZEEGAGYGP8h8PMHaP5cuLOoYDWVyTUpKlU5blpVOpxSkVKlUSiklAYjkQObgU5f8kT125rX5aUAEk+mG527H484KCUAAqbY914ue54xuSCNZoBb/WqBY8eMf189R/gCo3CkdmB7tULClilAbuncdPfjpeDTkfJuRgECllKq6lIBIXOSO5knX6QAlDoajn9sOiIQFBCCtJXsuPfHqT1ehe2uB5AGsLfci4PAQk5QS1196dHdXVgIQVYTxYTAPSK+9S9o/e7dfyrTfD2W8RwFSKaWkRG0ppQQgElSuvO14Pph4evDrrS0KgAhBpZr3jcfC+6tDAgIQQMMzR/4r2A+2WAkjF32Zd3VMy1U0zfR/0mXJINYuNwjTzLc5YKlIlUplcvMXdS7r6ursaGvOpNPztp5/kJ8YLLCOgmeOdzYqABAC/kXSAvMOTLhcL5TEka//8JIWInkgAKhs13uXJlyuN10ua032fpVIqu2MG1pyH1PT4omH7tibTSn4TAAYzKHsOO1yAJr8uMVqHw1ldKmCT1EV1UWSIHuw6FIlV1Kx79D6eZaEqBpEpee/94CiKJfL1eyz8wAhBIQQkM1rj/bf296QKJBtJ5+4FDMmKvYdWJ6RvmSq50kw99aKdpkAizbv+vjE2Us3bg4NDQ32X/v5xOFPv79fokodLef/Ob51WU5JBE4WQLaceuqSNmQMR+7e1cCSGoDV+tLRvjzVWSXTtXmJBOulBxyDjB0NnfrjJy61lJLJ4hG5zydJ+2fn+w4r3TGmQ+SRxX6EXwgBkZzA87ccrwoRORM/v9uRkQBECFKq7PM/TJKOAxc+bYDwCZnt2b06LRIUsvnTpx7r+LM31ffBohoSANS8W4HYm9wxAwxLQ23453G+aDuu53nkuU7JLhZtYh1HcopjN45tWdwAKJlUAFqPFIjZGIc/d15rSx1Iz+l5+9xoSWuiOpvsTSa14LxTD0xinB95ZFuLkjI5fEJtfejpgN7IpqyV7prgYMzDHSElKzD3ctGt4ml6ePb19kYFCJ9+pELr7lszpKOtNbEz7UsIqIyFBIGce6RArOuSvJkr7RKAlFJWNJ4jDkL2NxcCWBYArE1Djsesa7Nm1nElz/NKDy7sXznPUkrKRFLtZwqkTRnD01euNFhuQggoZS3efuZ23iUi5nrRVPrQQiJZr41yPTCJDGHmxocdlpwdoHrq+WHiAJT/cuGcBmttUYc5O2j+0i45nud67tSNj3sySkL49yHV/C1/ThPreNDdl1IBhABEgsrMR1Ok69ab2ZcFZC3r81IAzeT+eUWzPASEbNxxh1jXKxMR2UPndz8731JSyqSBXHBsmrQxF8/e2DSwTSAAmeveceafx7YXF2YO5v0yL2FQVabaz1L9kcTFK+8sSMmkA6SUFVJ1XnGCMPXtfOvwy9mdHAbfW5ZKPFg7x2zHcRz70cVdnZaUEEFrSJV59vSoQ6xjytM/dCgESFQ07X7Cun6Zbm1Iy1pSvTsdzLtzXQsASwOyaet9j+ulkslzi2OXD23uyKUVIBKl9cgT0uZ86WPbW2wKhBCQKpXr2Ha4z+EYMBMRMQdgd3glkCiiRm6XbQKtyZ26+HpbSgJAUgEq3TS/s2dV74qurrMl4gDk/Nf32L5/4LoOxf6mNyMTTq0eKDqOnb91fHNzWkKEWE1anfv+m3aIddTlGpqKP6/NIKmgtt8nXc9s/9Kh/GybJA7A3vhH2wYAloMQgMzsvkv1pLUmInLGrx17uasRSBA07p8kNsiLt65tHgQglVKZXU8oKmZ2i+N3pkPwnr6eMKiUmc69N8gMmokmzr/cqpIKgMou2/L5T32Dw8ND/f9ME+uA5DhEnldwQtFs/7tzgUo0tP8wbZcmrx98tklKQISm2rb+9qTkUHjlcjD27L7tWQkkEVR3n1NfmgoHm5WUEhWpzQ+D0dMvLRcByLl7xqm+tGYmcoujl9ZLCCwLWFtHibRB13+wc2UzASmV2jgWFRXHB345vP3lAS8YlQ4lj7Q6dvwy6ek6YUYi5/6Z5+epBAIEZOOKfVceTDtupUfEOigTETMTh6PJfXT62YxKLuT2jU2PX9zb06QkABGWmrfhh/u26xGxjswnk1caeb9dAskD2XXWIV3fTI/2NKlaL4yEMP3fs2UDmd39gOuskokmt0kgKaC23vFYh1qWNCRP8fB17aYBlVKqZ+960fCDzzYvm5+xst/OUABmcn9IJQogG1d+cHXSJa6P3Eze6LnNTUggqM7Dt4pERFxTx95zBt9rlxDJjNm2vhtHN81XAETYgJzz4tlR1yMi4gh0iMzk5s93qiRqPvKYdL2zM/SCUlJWWTsYRDMVv9VjywSq+f1JA2jNYy8mB9TKAYd0qOW64fxbbbvZWDMUDRe/acuklUql9z7hQOz+kU0SIN394T+TjkesjcrkzlzokEkDAKvP510i1vVMzsNTCxWSqXnbiUNr51kAIMIG0t2HBoseEVfq8Mo1yj40MznTp9pl4mDOvgmP606z07cspSqgVvZ5FGj6vtUOlgpUdm/BBPRXV2JAPX/dITYMD+7dVEg17+XfixwJ9a1Nq6obRyiYd7MFSAyklx68U3SJiA2jmfJ7M0gaw+r6Ow6xrncm+6fVKSQSLlzSqAARPpBatv/mtEtcXUdRriiXy2Ufmpm9p0fmwCTwgMzOey5pA1Dx24U1uv50g01+tgUAW5aoKlPzThQNUPw8B4hEhOq9ViTWMfAoJax/drZ5kMisODlSIh3p9MFmJStVT38IdK8tKQA5781rBY+ImVmbldm52imBhEF7/XWXtAnJvt6rkEQGCYjwATl/+/W8Q8yatWYdYdm3L83sjr6ahjkAGEohteWuQ2wAzfTkSLZa61mHOMi9G5oOloUAIKVU1qKvHa43HnspnRBIr73mkA47RqKSScYndrebA0A1rT0xXPJYR+r93Z2SEgDUwktBNLM3vkgmAmTjkj1XCh4xawMzje20IJK2fceTM6zNSO4/6ywkUVEg3brtSt4lZh15OaCPSvKur0zBGAagFFTvfx6xNqP36OWGCpn7dMYfM7l/vK3HJh7VAEClrIZMNje3d4DqjX5vB0QSIrX+msM67HIclJmMb9zVYBMAyOzar0c9Ih0tPdnbKFFVNp9ygtHD9iSAauo98p/LxNrM5HzXhsTBrgdOetqURP+ulphdqLmv/z7FxDqG5UiYit+0mQPlIJ/5zSY2BXu/dcuKzNZHHrG/4sc7YIBNXlWZapzX0fvSrg8OHj56/NQdN6pyuRxRcZ8FkYRIr7pSYl03yk9y8eC2TQCQXrrv5oxHrKMa3ZFT1dCwv0jBRhYkADKrDt2cIdaGZvbG1qtkAYBzPvfygoyh2futTQKzB2RWHx1zSMczGq1pfJcFk1hRqLZLJY+NobnwZTMAqI4/HD/M5PYtbwGbelTKhvnr3v7q4r/3n5Q8qmQdcbkyEhpaAcB8gHr+msvaQJJ45Kp2uQGAat9xreAS68jJHXqnVVZTWyaDeTdyCaBW/1si0sZmLhy1kDjNNU/PA5tDs32sVc4iGl8fKhFrI2i6+WwapjArA9nyWdFjZm1MuvuCkhIys2fcoxrM5I3vycCmH4BML3rz1MB40XE9qsocCx1p6ae5MhHk0ms26yjra/617Vh21rOnR0pEOoZMzsinc2W13nvEAcj92UICrB0l1gbz+nsBkSgGrH3zRIg63uVoNI3tVsBsAV0XZzzWhmD7RIuEMcpi7pFJj43Czs8dSgKy9dBEDWby7u1rhi0F1b776hPb9Yi4UpuQx3dYybDiiks62rJEn1n45L4Wy61596DtEut4klc42Skr5Nw/g2iyP0YCoPUiaYNT8f0MgIRp3/7swlm5HBV7I+vSwOwA1p4Jl7UpND3eqwAjlEZ297jHrGNfjkLTxAeNCoBqO5zXmplZa3tge7NMAqBhzblx2yOurs3IT95vkABgOLSdnyFtyCzx6GdmywyYe3jMIWIdV6aps60VUJ/ZgcY2AMJ81v5pgzENLZHJM7vrWIieyjHQ7J7vUrOF1ksl0vWiQ2RvuFMlAKwtQx6zjn25XC5HwKX/elGpmt+5UfTIK032fbjMkhDTD9XyyfCMS8SV2pxe3zJVgUlDy9fTHjObgTk4f+TSBokFueR43iFmHWOyz7QqALJ3mPyRd3ZeIsj1Q2yw4v4UkmfH/vUQGdty9ag0F47mZgly06TLMdKRafZOt5gPqveGyzr+5ai8mTNZCQBKLXjz86++2LtxPiREAsJafa7kEBFr09pHm6X5uk70P5pxiLhKuVyuK+YIL92ysrSgll2e8VjHnGZOt0lANh6aZj9Mo6tlEgi0/uSYi653ygTa88eNyKnRNLYpjdkAst8SGUXTk51pmE62fm+zNg85kzusCkiVbsg0KCWBJJBzXu8vusTM2rg8ui1jPJFqXrJh79FzVwbG8jaZKJ7ef9HSks+cL5GOPdPUsbkKUB0XPPZBEx9YEInQ+MGUwUa2pmTyXP38IsbJ0d7PixRmA713PdJGYffvTgmjAe3HiqzrsFw9Aib7n8VVICClBEQSwlr1zSQRMbM2sDfwvDIepISUKtO6fOO7V0iXtVlEhsO3zpBM6PxlhnUdspc/3CoB1XU+T1yF7b4dWUAkIdTq2+ZiHtvSKBMGuOtYiJweLnySmwUgc8wmNotm55tWabbMkUnSZnJur6hWVSQh0PjS1SKzNjWXzrcp0wkBQEoplcp+4dUdyREkw4kfXJBMaDlSIF2X5N1/KyWlsp75/M6US+TZI2fWZSASUraeJ2NpppvbrMS571Sxcrlco1w7BpqGnpezgMX/eTHTOjrN4+/lYC6g6b0C6VhrfC7N5Iys9iMSEFCtn4+RnnIqHmk2nxAAYMDFvwucxEDO4FqFBELjnkek65Sda4tUZdOqt46ePnNy/5qdLWxZIr27yMbSmsZ2zY0OE3PCiUa9HSWnSVIOTZdbkHhyj02x6y2jaWS7BUMBUGsHnXipl0kqcH+dD5EIqvd0gbXR2RvblgQGg5ld/9JEaD9lrdl9+qGVSN1/O7puqbArq5SUSlnNLfPnZiVgyxKQy0e0yenevlxk0wp8E40SNDJB/Tl0YZeFpMv96RFr42jveo8yWO/tuhiZS5M7ur6WSEKkn7sxw9pw5NxsT4JefOs0pzKAV/yuMYGg9heofti7viKtJABIiUpbnpC5n4kNpr2x95sRCabHZR0HjR5QCf63WyLRgA2T9aVseuaLeTCVkHN/oIpynCiRScrFng+RhLA297ukjUcP1yYEsOPvYTK0L3JvbVJJ1DHgxapc9qepcDhbrapYppCpXQUyGXsTn8xDFFMLHHfqSYPMWzquEq7ppE11QrEM39+iYChA7XCqlOOS7EgkIaxXbznEpiMa3m4lxjXHJ0TrWkzju5sgEhepnUWXY1Qul8v+2Bta6QtLBWrFHc0G0+xN7rOS5ONSdGQOqUOJJR90J5tYNegQ1wlVRrsXstJcLYMVdbmpQMveMYfYdDxzpVfJZAC2f/f0pOiyrkKP9mSlSKBFV12Kkw6kiY7l/IilCpn73myavCdvpBNkW4GioCTmksTS/G0Lkkx9XiA2E7sPVyuYSAgBieM21wkdrEsMNH/+wHaNx09/WJUCRELs+9Oc01Kp9aND8ySQOMD2SZd1zMr+mIZWKJlMAmp7SZudnJONSAohV49GM1yHvr81hQRr/cepN+Uoa03F+xc/nA9hZgB4bqRuWG5tUqilX+VtxzOdc3N3iwKABIBh9fNHwtRorXliz1wFkbxo/MWhWJWDaZo5lEks2TFmupndKkFaL3psKi793pFg6W15j1jX6wilaD3+3e7eOWmYSgjIBT/RLA/Lf5ooVhBzXalLKiye3JOVACCSALjo0ZNxWnTFxMEmiQSC6p3wOH5lf5quL0JNkTSNu4tsuPGVEImJzL6ZumF5fvpeBkmF1u8cYm0EMZkuLbKklBDmRsOuAtcL+7TkIFce+ObKwMOpkkfEdaPksJ7sslA1AQzNjS9tTI3W5acHWiQgEqjpU4d0rEPhJ5uTCUi/cpe00Zl+yyWJemaI4sBxLFgu19LUtzqFhFIbh0jXr9JGev2dCoDJhOrq1/Xbw2wP1iWDEKoh17Zs4+4vzl8dfjzthOhPY0PS04caDIFYnPu99cDpvd6mAJG8kCv6PF0P5bIv7X2ZTiJAruxz2SzSqOJuJRIEmUNFYn8sWC6Xy7V45uT8hELT8WmuP+Wgx5sUIIyO7LFS/bDMWGIIADLdkJ3f0fvi258/+NcXToToSk7s77KG8Ahc8acQSynVz3CXEolk7Zkkro9yuVyjrOlGC4QQCQOojvOONqykEXTnWSSKXNnncZyYcg1ND7cqJFNnH2kzzeyzpOmw4T7XT1EaW58Y1QEoCdmuXXLTl39zLE6Oe6UlMWz1468FFla6m+LrConUdqnEuo7K5Sr8aC2QPKrttK0Nx6VTc5NECFiv3SN3dMP0b4dKIqR2FNgEUgbvfKsShpftPztspIfPVRGJCqBBO7vyiVM1lUOiW0sTA+fvX4+FNNoHe19mZQJBPjfq1VHVKsU9FgQAkSiZfZNsOprcYSWLQO7Ak1COafSj2f4wgyRqPkUxUSYmaBTTrVUKhkNm96SZxjckUCXaD/w1RPqVm/EXpRHg4p1PBzrrltO6b7EUCZQ9WCQddz9al3V15+x8VCYJMlvHWBvv725lGhTDnE9eDFOl6fYaheSRvUOk6zpFopI0PdmTMZ7quUFGerwpmdDu/eNGpOdxOmSe3pM2gsvmo0fLKLcDmtgskTxyyWXi+tBBvYHViaNWXydtPOfoHACJIgRaPvdiKEZ60bpc1r6KR2AclIO166lJRrL93XxpOuQ+t9lExb0SgEhYoL38gdORNenQnGNNCYG1781jPhUtxvYXKnmQ3jJKOv7lsg5OE3tUBZIDubO2Nh4/3JwyD4oJrH3k8RNxSJKy0E1A98Ym8zhEy1mbTaW9/lUKZhNQ60fIQNq7mkseAJf88PVI52ksSBfbZUJc+qdQiUppujFPJk/uSLEedBhcPJsDIJITDTuLum7Vzcdk91KbBIRhgcgEVnZ/6Y+vhx71ZmENztU1VhKtHXZ0nZegx2+mjIeWn0omoifrVdIAcu49RzdYD4vSzV6VCGiuPxKYXXXx5HqJxFn6l8v1EKozsEwmCdTKPuZ6kSPnfHMiGbB93yd/dfD4PJAF6M+5st4CRNJCHSh45uBoto83mU5I691JNhC7p1sSR7Z++UZgrWJhnthuJcP2+9azqXwp7R3OJQ3UtgnWhqTC7kyCAF3XHdb1qcFsTOd7a5Rx4MIMaM+56N0femiu6eDiqU4FkbxYdMuhOlM/szLd6FCmQ+5kUZuYhjbIRAHQsH8yxGqK8/TBbDJc9sRGzCOnZfjKEpkUqCqQ+crRsVc5LPeHhckBtJwpUX1omE7tAxmToM/iCQDt7IEgMR/Zodv8qQ4FkbhAate0y3VGdpiZR9enDYfUq+NsJJ7+OgckSuNbjylysp1zrQkAiPc/H5hRjss82JpGMqCmar/BcVM3HKbbGxQEEgFyzqGnLukk4L+7pUH6gXiYAe17X2C/stGxd7BZQiQugPY/SmQEppd90PTeLMwmOy962szuQA9EkshNw8Scbvq3OxHw+eM55DoKXTzSmBCiRmrjY3NoevJ+AyCSwXpj1CFOBP10V0YkMHqbnQ9sDEyh86aCSFwA2PLIjYWURwMjRepyLXa/my+NhqZ9k1xfknLR1J4GJAdU+98e6wnnBxtlEsifzkMcpclwf18okSQy83HJIGyfnQuBJEB6dZ9DpJPBvdCGpAGa2fadF+/adfEnX46uJKoEHWhIJuuU7XF06maQpBwSVS6Xa9FAr4LBoNYNkDYUe791yMSAbD9NrA1ZDqnwTsp4ALLPhDg5Za3LVejeepUsbZc8XRflkNyBZUASQHaft4mI64p++eHGpEFD+/u/uv+hxw8ceOLFDfqWUsrlchB9piWZFt9zKCoNe6F6a2h+stNsTcdmuO44KMmfptHNqeTI7H9ijpDZOZpJgs5jiwkp+63Chd0NCSGEAIA1IxQ7slMOx5vYrJIhe2TSI2KdEM5hK1GQWrL7wj/eOLURurGechjXlsokSm8vuvGRl7HsnLKkuWBtGWdtzHFsn5yLhIDaMkba8HSxWZpPvRFCZFWMRLtn5gNJcqhoFHI+z0rAeMhsf+wSc1JoGmo3A3xALtjXX3AXIcRI/yrEoy8pJFDrjyUvKiXXQbfnG0wu/NkxmPb+W5kYiy56HJkkN+VyuRzGQIcyn3UsZlAiSVflEOjvbpUcAk3XXDaK93u7AjBxUKtvOBQXSdWUq1YpviGN4BPoPj3hEMUYWWOxpx9YCaTW33IoIo0cQYkeqbBBwVRQh/KkDcbFD1JIBDTue8o6anXkqBzCo+dShgPQen0RC5EZSHKIieWA1Xj8dSsxBOS6gqcNotl78KKS5mu/YhMxs46hKirX1Fpr70prUiD17C2biJmVFrO/bQISJ3PoqUfMOj7SCLpkPtJgKsjeR8QGych0aV4iQK7u9yJTv6dyIJ7e3WC+Z0cXHD+KeTiuHFBXJ/toDkiMxs+oLlhRDmn6YEZBTDtavnWIWLOOi+oo++PCG0gItX6ASLOu21E6sHe9M3GAjqslqie31zuUoWT7eTabponnFIwHIVvP2KwjlqtyzUDOqWZpOvVmPvhjfw8Hy4FrMP29TIrE6LzuUF3o8Mi51KqASUPz4QKxjq0kjtRwobJvrTXfaEoGdF1zWNdzmi7r4DS2USVO+s1Jj9h4PPGihJGQ2V8g1kZn53gTIGAyAMjtnSRtPk03OpXRAGROOHTHJGbTtXlyq0JCQG2fcNgs7I1tlFJMORo/mCRdpxrpqKw1O9tTSYDW046u81Jc3JdJnIUXPGLW0Y5ilc4xy1Dd/R5rw1N/FyrNBQBydZ/DsVFVz187efOuuEVYZuQYps6/2SCTovF4keqoHIZmsg+kjIbZDQcD69ToMgqqNV1cCPPB2jHGMeNowmTndItMGLXxLjHrqKeA/242EnJf2GS+6X1VYCwBoPGcTUZR6oh44rPNpAlg2Sh5YBrzqkA80JwQQOe/jmk00Z9zAXOhuf6P8+hMNSgDT+xKwXRA91VXx5qJmWNGfT0KiYK5X9ukYzgFTzZImAep5wbJDJIKsHc1ZzYA6oUnlAzceKCdug1PuQQTRVKkmH0M05/rUUAiyM0TLpuGvYc90mQ7f3U8VENWo7XWzsVW86m3JihehQKFUo5C09hWK2FW/Odx3FiJeyBlHqD9bJGYue7Um097U88p07X/5hHHhw6VyrHhH9snTu0qhsI+ek4hxZEn37QSoumoTfWidWiaZnamzYW1z7w+d0eJYld+OEJX0uNtCmYDms/YHCu+en6GQilHwcWjcxIFqfcKFAuyOs2XFkjzWO9MeCbQYD5yTuQMl96XpzjouuDoeOrtE2cdccKj8w7FrOHMHAUkQedfTl3psJzTcwBjnXfv8Xmgc/V2SLphFV1FV/d+ajWcwNJ+N1ZMx955EFK5HAFdWyoTZd4lYp0Qo+sVTKOWXveIE4BL/SslABhLdg65xKxjaIRwZ2O23FlPT/9AZyoJkNp83+P6idDp6zYWrN310Im66EZrXdZa67KuzaMvp2A2teFBvMjeteFPN6xyaJoevqCQHMDaSdIJQVMfZEyD5k+KVKHrXIn5vMf7GoyWOVIiYuYY6HK5rOstPrAGoy36i8wXJ19WEAmQPVQgzdp3uVwu1x9NvGEqmAHvfGw9TgPds312geEadj6JF49tWHX0KXEAHRnbBywIJEbj4VJisHN+vmGgnrtJzMzaHMpGxUsLDQbVO0Bc6Yc5LK3rjuHPu83WO5gAdI5AIgE6LpZIBzQDz5y0DGWd1RsPheWkafRlBaM1Hih4saK/e1ftuevFTdPFuQqJITr/8TguTFAlmgaflTCKnPOLy7r+NTKT1t7kDqsCZmr+qkBMNd1SMf/44dBEeLFUKnMcudlkSG1/lAS6L6uE8aG2jBKbSHu3281lhvauF0INGuAAK2Tv93ZptKajxVhx8auVa7ZdKlIQrXW5rKPkh+vTABJC7i+QroN+f1zYnzYKUlumdEzVTVCXlPIoFznn2iQAQ/X22w555DnT43f+vvjdkb3bX37xEtePUpn35D1pxArOGg8WuN7kYrJHwXyNR4qkjURPNyoYDDu++mqsK5ISq6T8e1kYDLnjM7Gi4TfWr3/l+GQYUduHcjIpYP1s15EkZ9r9eb40CGTnVR1PJXaU6kp7I5vT0lBo/Ozx1OT40I0LR3ZuXLWoJZexUqme27pulcrMG79tNlnLD3adqVuOvZ0p86nOv4nD0AZk5+OMwQzYcfcbVEdV0821Rmv6MlZsH+3dtPGVj0fjRzeWpWVCCGy+6XI9yRnfXasAc1gHivFQwXLlctkHTX/RbKwlR4/u3bqhp2N+owKEEICUu6frRg7CCyvjBPMNLP7T0bGXNKR+B/pEznzWK49ZB9NmpLMtJjNg57efEHECcemEMln206Kn40uTa5o3bd764R3iuPHk68khGl4dJU6OwvtN5oDsGWLDlQM413qUqTItWUspABDVIdU5Mlg8uVvFyDuwcsCLnSSOUjm+3ilhOMw5UgrBlHxjOWAwQ3PpF0Vi5phwQjSNtxtMZPYUKE4DberZza/vH6oD51tLAQmBzDtjHieFdn9oU8aQzd96FAu5Uy72xt+2pDCSEAICwjdky4iuVyUzezg3F8aSW0YpdunigApperhJGa/7BungZAg9vlWZDW3z13mKz5QyH7QMlnrxEXFsmE43yLZNrx8ZjZ/me22pxBDIvDFCHBP2MYXeeWCtMZDePEq6PtjrRfskt/hji4RIRqh1+XpRMvPHmyulsdTux/XV7ahI7EwftAwHbH0Ugn3PMQNPfWQZrlGLT01TAmn6bwnMJbv6vRjZeyQae7admiQdYrkcDRW3WMkhkN01RvGYQp54M2UK2fm7HReWUsaBsi8mr3B1i5Uc6b1encgJ83saYCbAOjRlBkpSrri+iEzOpXmms751gtGNk9NsBO382mo4SNV64iklUWGPgqmApq/t+NDIGgCNL5wv1AHT6bkJItCw/ZaXFPbJRmkGWHseexyP3iQOSxSprGGQVzi3JiORFLL5JEVSlg+WtM+0mAlA09dFg0h5Tv/x4JzYG1oOmK1lgHVQnjq4f8YQPNhjOkjV+cM0J492f202mNo2RvG53gEBteKSXRf9y2WSIPvafS8ZNN1YoIwAtfwfl+LUm6Ggj3I1cu4fXawkkqPzCkeiYz522KcSNNBrrAUXbSNwQMqx/q2P/b7o0dOt0miQG4oUiP5efcgxxeRrKRjM0FXL/qAE8gbahLGB9vN2bJzTzRDAyhtOCOVyVJomd6cTBdbrt1xOBJ5cn4YBgPlHi8S6zov4riBncPs8VE0GqOeHKBLn2MkQY8xDiSR7VOLJLmUkIeTSfxyOk0jlIIvE+bcvvvK7SXfmQIPZMoc1B2DOH1jyLWlDOEeajGYdmTmjk5edU1mTpV+5TzHh6X0ZAHLDMHGgcgzY+WVugggBWBv6PU4E+qSp7iAA9epdYl33Tspas3NlowVACIiEsHaNcyQ3v/jl7x94ZT2EmGOwR33qjmDndA4mglDPDnu+JKnQ4IiuEscx/OziWfv7D4qnW8y2pE8HZPb+Wd11wRSariyRRrOK3MW4qbcyevyqNJcAmo/ZHA89+WoKAqm3J0kHLcdB0/01EgkiBFIb/3E4AbS+2qnqDki1X/d03cut1t7VZVIkKrJfFSLhS5etzC5816ce/td6CNGN0jTdWSWNhNSWiWAqoURX8Yk9rbQ2Xfqjy2RQWycpCOUPtPRcMQaPvZSC0QQg2/+OmQarYvptHgwmgIWXShQLHlypAJk75XCAclUdvX3AShaB1Oo/XUoAfrJNob4AyOy7Nken/ing+y8pkajAgot2JPTrLqBpVy+86u4nj8eNWEIkNThm6k3LTA3vFEibQMmjYvi/965KafV8sTENgzWccDkA0X+92VU3zFHY32g89cwtThzytkphdMjeG0QcHdNvCyUgO/5m7b8cG/61LWEE0s8POpQAzpdW/Vlrbuno1M+SjkZfQMLI5f1OFExnL0J/e9779v/j5EaIFThnWmCk3KfFOpEjxiN3rEkAC7qN1nGTdBD7YFPj84PmcH5qNd+Gh3Wiiti72gizCaDtzKOSxxyRpq9zUqJhy0S96NFNCgkD66X/PDae1gMtEnUms8dt0lFreALKbO9LIWGeH4no1M6OAUCz4+r9B+f52CtSHMveP8vMNO9kKRidyFE4/qXtFVJBGBvylQIH4fE1VmbzXY/YDNrr7wZMtyOfOPR0J0wngJbtlycc4mjYOZCRkLnDpbopftaUMAJq3gm3LiRn+fV1p1aPMUek1AnQmi/OTRj12oTrizmId/S8zmBz3o2HQszEgkz3NgAmarvg+CufwmGNz7D+/fMVKoXBcifcIEyjz6Qb1nz73/2nxZJHzHVHEy9LowHIfDxNCcPOpQ7zCSDV/tqpvnw0lN9uAWrZn1Q39OfS5Fl9lepB3pg+S9WZzH1LEZXTS9BLWfP4apks1p68j7Jm+yn5I2f/9iSsvudwjuJM+d3SOADQ+ZcbL7KK+aO7q8FYkD3/ejrQyFKlrHk9G3d9+v31O5MzLtdb6WMFwGhzvrNNIHmip29mEkAIQOXWXY1odL2CVK89Il2zXC7HS09sV8kCueiHIuu69Kavzpf1pTaMmoJ0Y++zkCiNBwoucZWypvy5C3aAmd3bANhAM7vzRGBGFdLsfJ0GDCMArPzP5Zixgrh4+p01YCxr53gwvtMhAUhlZVu71+86+seYx3XFdD4rAZhswR+OAdR1w971DpUIQkBtuB3RrW4JZX1pc41y1Vg5J5uQJFCtn0+xTsSxNQr1JJvPlMxBH2VNVxcCSdJ8rFhL8+iBzi9mAhS3rcAw3Jy3f14F3chBwCwAsPFu/NinIY6TxoTw0o1KVhHGmnuqSMEG2xR8prLLvpyhOhvuMpxcPuhy3anfC03usWQiQCD3zUwk7PzRJqHm/cs6gN8Y0M1ulSBA1+kp1onI9ocNdYXmc6ZjjscvJ0vrGdslZtaanb6tc7OHigEKLzRIbf7fU4EZ1VtC0/gSwDxy+7gXP45RRo6N4fhXLGW4tp/tEPpbpB+ollMO15dX3GNJAAbbPEZUDxQzyAe7V7okjAdZqdYMUzT2D3OVVL1PdM1yPeR3ZgCBZAA6LxRJJwRdbKkroTY8iKgctBDZx7GBNP1kJUrH745LxETO6N42paz3CwGe9KbhjtcyaLgE01YIwCgCUPsLVDeSSConM2z8qqkazHWhxMGu5lQNISCw6Drp+iK3rxtGU+899eqBI4fkggZfawAgDA5IZc1pW9K5ZNH7eY6ECkeySqUPEIVXjo7dSx0SAjAfIFMvDpBOTB5dK1FPaDhUMg7L5ZcByaFW/ed4ROTlf9poAdLaE2Rs2YjvLeIopZbQn1swDID0iRLpOhzKnSM83ZGGNNsvwYguZP0IgVWj9cbe9CFLmcw6WiSOV9YheuTSoUYJAMYClNX23L7vrt6+OzRwz47oyR5Lphb8rrlauR40jb+qUGk6QGU3DZNO0OIHqq6EnH/JMQwzBihr5o8zyYHUxruO57ozt95tURCAtTvvzxta1A6YAdv/HDlWTujKfNMIIPOTWxcswwwxvLLBQqUw1wWHAjC5pzKymqjyapHrjdzBrpQEzATIll8cA7CHPnlmXwoAhJkBqOyaQ9fHZ1wiZibS0YxtTSu1YZzqip0fLQVAGB5Q8/beZZ2k3tlsfUE9P8gcgY4fi2mtvetLgMRYvWnEcZzpS89bEEIIWLv8sXu9RVYTFd1TdaJppEdCGBVA7g+X644kCzGGk+9YymwXnbODaCp9blUTlcCX5xNQ3JNT5lJL/0kae7/Z1NIDIzYzVTIzRzS0Ib2y7ZvzwAIqp2miqwKmUwsPPWadqDzQJevKZNPeYoLoSm/8NZUcs1vv2fbj73tSENXeCeD8moUftU0HKQcsMrnZQPP7qe44WGjjaDZltvO/C2Fmf9rf6g8W9VHpt+60oQCo1cOeATQgF6WDlrmAhjW/5om4uo6c+ntT7UV/jrEyd58ljQfZfvQx6YSd2JxCXQnZct7muLC0cmkdRM+cyiYFMPvQvemRXS2AqLF7yhc5pxSEjzmn6obtD1OAUQSwdLROSPYxsVD4ZX7abOeeKAabfiflb8eBwNqYnAe7sspY1tYJMgD7JMmB83kDIAyN3M5Bj1jHlb0/ulIrt/w7si7N/3QqQJhdLjg1zTpp7c/n1BlSG28Sx4OlJYm5a+jqzkAXkAgAZh+++9eOLCBqvVvwZx9BdVHR3c86AhZlOp2BMCqAlU885npiegGG0L8kZbbthwvBpt5Q/nYdmgIq/NBuruz7hagkeaBI9Xo4moEwdWrbkMM6vuz91G5t/26oL/9W2nSYcyjP2n+5XDafd6lDor5kdtdj4tA0B+iwiA5A+bfTiYCeL7stiNqw9gQo7pM+kHrjMUXAwvzPXAWjCOA5m8yjPOPrFQBhrrV9T4I92ewLuPJIbZqZybm7KW0mA5q/nCGOQr0euh06cE9kjaWeHXBZx5ick/Ot9/6dibVoupRTZkP2eJ51sLLx6N6WeoNqPVeiCEiKLtXrgsn5YV4iGID2sjYF4WtvgX3ld9aAEMicsHX9PFzfbJyXXc8gLBBD4R0pjTbbORHs0ToJP+2dx6aAqXAoZ6y2Hx2OoFx7SrR3Kmesucdt1rEqfTo3+7ljsZA88PgqaTQ0vlcgHbBc1XRc+CxVXwJQ6/5zORKnntgbXKeQBGbo9aOy+6f9Tb7pA+jsc+tHO4MHmwyjtntufcmP863hVl5+EIT53kpVDRXb7jlVna5w/lgmDSW7//IiKPt3QofsnmkBzIQX7pCOV3FPbsGv5xxWPaXPMyZD+tW7JQ6iy+WyNj67l1vqTADWjgfEdabBfLpcLutalD+YTQgzCL9A25bLjvY1c1xVEwKpHXmuI/b+6TLN245D9aU0FojUn1MQBmtWDwfSA13+zn/g5EaoTWvNNLbdgpnUC3cotHLIpPI5peJHjYZC5qStY5Z/pXH9wTCg7C6of4VCncCDXHbdpmCJyPRotUJ9CYE5R2ZIcx1pmAXLZe1n5rfFiZEuGw+NOeyHyT6uZBUAC350dIjx0TT2IsyS2v7IJua6Ug5pHMkTK1JGQ1c/cZCr7bUqd3z+4T8dnsfaWFPx63mmenMiboNVfZA2E+Ti2xQzb3xt9oN/k1RZD5rzB7L14hDIHix4HAIV8mw6TaV92boTWPCLQ/Wj1BJ+2XML/6yVCQSVO+uR9lf8BLVSm+9RGFVF0WHhA2UUgTlv/j1DdaYsyuG+ZQHGApqFl7xAP831h23n77rzSIiVaa3p1rPSTKmPp8MqR6WKnNNzjASktxXjxeze6Wr7dUGVdqG9vuUyNjDAl1oz4BLroEwPDn3pGI/50hIF1KZeHOH4KacHJrJHz77RigQSsum0xwEK78laTYcL4Tl1T2cMg+yG3wrEScCHs9Jo8773yB/pU9kAaFZvf30xBfk9aRgpc6oUljaXe6kdgIlyR1yOEzM7fR3rhzkNNLFDIS4GwOAHyOx7QiHQ6P6FO2fYdFqPbEwDqEug8SMnJpLUo7wJkpSrMHBoQ0sKIoGhsl+52p838ZqPZVcdri++0W4WAaglh+4RG0cZ9IWFymjZYx4H+TQtA2D2pfUwAZoutkgTNfOuenXCirxbz0oAMAyA9kte3OyLSz6engammW+aYoNhN+0XbOJAzl8vNaW3FMzHxc+y9SdkxyDFQYWZLEl57n/cm1WASGSZOeL4097oRqmqqa1jXr2NroVZhIBsfmOYuFw/zMMcfT0GM0PDJ64/Jt6rVJC17ywCp2BsjTJS+x0KT+soWDHT+La0gQSwfMCNGc2cXnHBI1kfkf3fuxkRG+uYF6BZM+gx64Cly6ssqTZNafPRlVZVH9J7n7BxlIN/aVGASGhpHSyxL/aGVklZReZO2lRvhTfTphECDS9c97hu6EXzvY0pgwHqPSeIsz2FoBc8UglzEPvjRhiofWaCmLVmrblqAmguftYkYweDg3XDsZv+fNMQTQG5D44uzyI2XQAwLys7JoI5p7vTgNr4hBNgfI0BBBaecdg4ytG/ECKxkf7A1v7onw5VLbVykFjXuXM0Zx4BtJ8vcJ0wD7PS5C7LYAbssClAcWOgZu8/FrEKImatuZb2+rsA86xsnPao0vNc1/M8j3S57EOHxrrZOd8aP4/AhnuxYmbv6b4DUzwBzsOT6zKQcTODl9n+KQpS/K5FAVBrHyWBc8BqJsBaN8RsHGV4vEomWGp30R/R5VYlJQCZ2ZUn5jqji+0wjwDaD46TOZipeCRjti3T7IeZJnuVH4G2ba85smCV03dLzOyDKb/LRKubh4buDN+53X/10vmz3506eXqAzae9f56JH2BmKPXCPU/HipyJdy84FayL+7fmlATiZQYzMzgwrH0xQ8zsx73YLSEEZM+o+TTzr81tfUK1XiTzMIO9O4XkUjsC/dCckoCUaskll3S98521JhJCWlv/KlAd0BE7v8w1GCCfmwwyssiPkAvvuOvTP18PNTA9PjLIRD40eX/lDIRsR/uijo721uamjJVOWfNOkvZtKBp7Wcl4wbqwUuvuUpyIyBndN0J6Av7qTKEyZn6x/etSkNtrFSqweJCSYPS5lfqgFvxOzObI751uSrJthQDe8SZVodSrY6Trf/JtwEQCmd6Tj6nuKDE703/LAGMZsHLUH9FAs/SB5v0vvPr6emSV9PTdwzaxH6bp5xWMY5ASkJWQUlptP3MC8NSedMx8AisHvRiR45F9+8tpbYKHmwx30glgf5WFEBUL/k0AzTMfrzX1ybY/iKJSeQ800AkklUi9NBnAOdCgAEBlfnTYAM5Jy0wCct7bfztcb0VpYrM0WsfNAN6VjJ/Upv71jUVkJdP7l10qkT/6ocVAQgj4TS/r0wEN5XzVpEy06CrFh0dOfPPn0F+XqRrrco6kpNG+rtC1eXQjqgg0X/ESQPON3S3qW3iNo5JHD5NbRII9/zBAaWeqQsruh6QNSNfnGUoAmd5fptlcXNybNphh7tUAztkGP3O/fjoPkXUylb6at+mWL63d+xsVTCQgfDw7EkRPkqZLCwwkMOdUnL5tn7t0w1s3NBtAU19Wmeyc4xVci662Q1TLXnCSQD+5pZmAxf9GpWRWU9buYSSX6r2r2dfMFlnF2kdG4Efd0lBCQHV+/pTYVNr9eo7RshcDzBxNo7bqvWWHyFrJ+6WleXeB2A/PnMiaSQhRQ22c4CDMwvoGu2IHlAOs7U58nHcboBq2P2JthKdLjLZ22K7gGs6pXC3r9EwieN9r61PPjlBcmD5GxbSmvzIJ1jXgj4vPSwlAdf5DbAJyt6ZgKiFk0/v3PGPpPxYZLXM2QOFD5cN6d8qpiL3+zob552xmH9ob7AYMJUSFlDsKyTCxMQVhWkB23ovPxHoF2XjWMwKTs91os/3Tvtj+JFMrdayYCPqpi5vqGl59HBeOdpdfnGAdN7RvnlpdIVO7plxtQubDjYCAoSCbtt1hY91aIWEw6ytiX093KllDNp92vHqYvQdr05nn/iVfVNiZMpeocsAOxlEUJ6C4OwMYRyDzTSkuPNgOYOE9XbsyOpmVBmvffOxvZr9VSx0qJMPRD7TVZd+fiUj5uglyQDtTSCrZesWfnuhRElAtVzw2xJU2AKYSUEv+NBY/3GqZLP2J4+/RFj/LBjyKNRV2WJmmbQ/ID3u/tUujKXnaCYFpnEZyTjRL4wgAq/+jCIj9zJzOAGq3ExOV8/7rUgbDmiHP34GGGgJ7JhOB1r+2htpyR13mODC7H/Z+aE6uub/5Yh7tVBJSbXzsaTPSSC8gzCW7rseJzqb2NZostbdIvkY3+FAvPqojZvacQ5kGa96xAvvQNPqqBWMJCKl+JwqBCZxK9n5vN5AAch8VOCy2bfLBk+8oyMZzOi4qE5m8iW0paSxDxxWHmJmrlY5kfbwxzuFI0pTwxm8urk22X/CYmeuHZIcOncGVQFI1nQsw1K6gUnNPOcRshvxbCgBMhe6+uNRYOpEzmXoj7+/mswrVlfXhtMc1kftjU0NKdV4o+bK/nW8wIWT6JhOHwMnRNPSsiQTQ9uMMh8I0eW7UDw2ullL1DPtQTWQi+3RWGazps0IVruKeba4BvDQajnqnJDx7JVCXWt5HzDrKPlZYLgdg7/FbKqmQPR3g31YFZT1/h1ibkUvHrAoYSq68ZS7vYrvJ5ObH/v7uriFV7nuHOLIaIvfqfCulrA2D7EN7t9ZJGAsC8x4w61D7OCETr8BEAqr3sh0G09Mvd0z4cc63KWXtLFSTw1JM7q1OJc2V2nyfqJam64t8rB9OiKOfbCqTG0aZdZSqplwulwNQ8ZsskFCNx9nfn81Kqpavpo2hvestAISp1Pp7sZE/HlwtDYb147683xf7aPvLJWa1zOQNd1opKRt3PWUfVPi00VwCsvspMYfCKWAm9jGzz0wC1rPnZygQuWOfL3qjyFyDix9mlGr+zqui6jQz5d+xFGAqtF90iGrx/eeAGr03KQwNTgbrcGr/al2Qb0ySiVTdHzsDXYmVOeT5If41m1Jqw6BL2pSUX4dKM4n0KxPm0pNbFQy26gFxLXLPLZDVlJp/rlRPmtl7uiGTklC5EzbX0vTvM8pgarNtLrKHJqkW048pQ0G1H75L/pidvu3NDe+7rGvSxHNKqeVDXFGeAK3ZvbxYQZga1q6nHjHr6tP7ZK3uv70oNBWa4+KpS5q61EfTpOtGHohYs2Zm1jS5VSVVw/sl9nUuY6nsZwVic9BnlrnQ8O6Urn/1Ut204n7LZD0jrP2cmldNqlTupE0Uq7LfzSoJpLqvM/uYei8Lc8l3XNdfueo00MzVTSdKXEPzf1kzCUA2bzg/QZpraj15blVGNh2hWuwNtEmldk0ZRNPDbQ3mEljWX2LWNb0fc7XaL7lhcILCkasqs067XDeSyvFEnri6JuebHJBM1ptFP8zfWpa16iaxNia7Q10AhKGaPpuJkXJpZBKdbZbGEugaYq7B5Bxp8jHnO5s4xmo0e87XzRVIrX9CtTT91WUwtF8qkpko/31Xat0Y1aInrYYSEFJmVn7y18Npx3Wd4uOBk6szAFrP1mJyvkpDZX/0dNVp0Pb3803W8Gne86GHVsgazWechDj50VXUJDNXuJ5YjkaGfbD3V6cEEim9reCH9Im0lftgirVBaGqPBWGquaedOElZVED/vcBkSwa0H/tgFjXSzecqWBE5vyxUAIRsPG2Tj0fbJEwlIJ85Z4fEjuph53JHSnVc82oxPWMqIQCgof25PYePf/X5vpeX5ZSEQMcf7GcvpOoZ5DqSpDE0sErCXPKFEcdPfruFatmjScAVn16r6/yDkRWpnB7rc6iGprHX0gmVevmpLz7WkFn+xGJKNDnXlgKmuvih4EddZ3d7lMEW9fma2p2plWq55NSXJqfvGVRVq667XIOd8w3mEkgt/rHIgdShJNZLTzelpcoes7kG8RYJYwkhIGXKsiwrLaUEALnmtq7JXn4z0PBWXtcux7HqH6Gf7k6ZS6DlO5d8OF/NrWF9OJMAmsPJBy9traorjvqg+yF+cnXGB08fbkootWnSD/P1nuyeo5FTyvRktzLW7serU5HHL1kwlmy/oWszTbzWUEst+sclZs3sDK+vhuzOCaqh6cFSgwmo5RftWuUArJmmX1OQmc+LVEt/oIxVHZVSonrmQJ5r0fQ7Ss0/7dadRjhncgYTamPRD/2xBBCVamchAZjmB64BakJ70zo9sMIaeuaPx1W01pqd3zpkMlk7p/1ots+u/W0+MexcWgAY6m1/jm6Ui0WKezIGa7vmg2hso1VL9ox4daa98a011IIzNtdgd1cK5hKw1v/lhVM3u59KyNZf7Fpan2gwXHVUlz39pGuzd71dre4nHyzE0UpM45s9ymDIXfXDwy/IanJbPjxtTCbvbzes1fZ5TpTWugpdH/KYWVel+5tVIsnWn1n7puKNp5xYpvHXLFO969kckpRBXWYt4n3ZZLKrvu6sSvnYMOlxfTHl98pqUGv7vBqaLreZTMDaOOCZh640yNTaIYe4Bl9qTgRRReYO29ovFQ7O2Z/XPlWWbqZ2NpgMO/Ps4+keVQ2vhmNYcvtvnLWVrXzDBasevGoz6xrFL7OJpDaO6YDs0tRoKp5oMdU1z+XSNNBPrdJcC674GliqqkFh+0z9FY+oGjK3/0kt79HLCiaT2R1DBhppV03vPfZD/7UniOr9j3yxd2vLL55ptHNyLkzW2Uc+7KNWNfn6lPGYb2/Z3qKuZscvp44nLxV8aBpel0og2fS1G8TE7N58DjDTza9OGvc/o4yFVn9/t9eQSn1MVG9c+jlbK/PuZC12f2oyGmTmuVsea611NU6B9+TlVNeloh9vZDmQFHLeKZt9aS7dm9axkRseXG0wAWu/U0u7l+dKASFEau+M6ZhurbdawKpudv9h8uy+oi/7q3lIHMglN3UC0NODqYhQS3Pn8do0fsToWoVkuNJWTUrVeNYAbl9LDbXoZ6eWprFewFwCkNbz16iangqa3tfQGeDB6mQQANTGMdZBic2j87ulyeTqCR801C6FEAKNRx3DEQ9vywDVvee5cZLGqSbNE672S2NbgcTBa3lOAudSc0TVtp9fdyBSg+PU4WCf0h6/KI0lF/7l69riVK3WgbrT7N3vhKiSen2M/DhfNJpMAEgv/XFam5Rp5mRuwYlpX2Nr6w1eBJC7SDrMcrlcgywj5dMI70IW5hJovkA+JlYpASHQet4rG43d0VcbAasczU2v+VBNmrR/90ImYQDIj+0kYLrVYah75oU0NkN3iDmevgZTQS676YP5ybs5WaPzoQkm10hUyrlnSuxD08BKBYMJQKqllzyTaHIut8/bn/fj3l9VbwY36uW8DrMcJ41gNj2+1Gip92e4VnGrhcplN0gbnUbezUDUPdpPn4ijRveppqD0ZFWyAJCpL90E0Ezja5SRZt8LVanL1Az5baaCVNufUC1N3s1NSgJSSrVmyuO6o8K2dJXU6iHy93Rfo+GgFp53jMLe0No5b064PrxbnaLe3GLueQqtXIul5MR5Kw1zCWwYpVql3ZkqG+9x2WT8ZF8zhAFm35rnUBZJE8H68wySJn2SkmH65RRMtPYTZ6J86ftrlTBV9nuXfTA5fy1UElKq1LYZ1wD2vkyV7IcF0r6dPzql6Xr+ddgkmp7syW0d88F0aa6od7jZPKkTgs/PM9ozAz6cvY0V8oO8Npp3vkUJE6z9KoyTsmkaNPUtSZ5TiaDJfi1tIqz93BF7JVf81xJzdQ2S9sM083FOVVjv2fWnyTmaq5ALzzkB6OE2BbPJ9SMlozDZZ1v86a8zBgA8QJ2hOAz2kHSjMXdWSZN19QeS1je2Nrp9IAUTNDv+xPElNBFTuxUSxjpNOkpJmoiZrSlh4tWvHk/QyB5lGDmOEpPZ/TIHU6V2FYN4j3dbSkqVOeJ4xLpuJu/H+RVq/ZAXgEvnWqTZUjsnHDIKu6Prdoy7pKsT71SoMwDmo3uCY5RYhtn09L4UDPbMTa5V2pWRkHLeNc9szhFlAmDXs3EcS2gS2Dk/J0lExXfEEWhCii+rGMFRe+eRkEujmI1F8jsahKnmnXE5ALmDPUoplTtlu3WnmS53SkCp3ZMu+9M0vDYFGEw2fDJlGpo5fmjS8zGzAqLenSC9r2QeJkhp7vlGc0G+9NBH8WVLQqplI2Q2+mWuNMK7XwzjJCmf/JV1uRxE0/jaRBGQ1pmEmHoxTo7R3vbPjSGOYG8pjht9p0eZCVBrBj3tj9lzvm1OKdVyoUhEXJmmf3sVoKxTM16g4qGc0VTjKdtjk2hmunNthrgG38zVnzlZ8odXFyxEZqL+uQbLnvJq8Xh3SkqZ2pRns/HYiymY4JZjcerKIXDpUAZJIqT1A+tEeLzeTM0NT63HmkrTxXnSVI0HJon9aGYmd/z1jJJz9ly49dim6u5uSgEqe8XxiP2xd7lLGUzIpgtO/YlSgma2i8Q12PlCGcEh1BujlCBDC4wFtX6cdHX2+lqVhMrssU1nn2o1QfuF05mUT5oA7V3vklguP+pkuL9CGgnXPH5iSIlMrKz4UQOMBKDrD5t1ILIvLVZQmZauLd/lQ23jO9JKqs67HgXR9GCbAmAqqLZ/iHTddRM0V61G9zbAAC4x72whTpLckMwy2AqYqvt3j6sxz5zISEC1nvZMRyOvKdTfjp+EcRocIusrB6LJPZlEgXUuMk7EzQ6YyPCuB49n4MiaxjYpU6XfmSAdiMmb3GNJqZSy3pyojZ98kFEq/VLBIw5kn2qU5hKqd5S53jRYyze7P8xPBEBtvu9wHCSS6noiM/wzD8LIsFZed0hXZabRrUpCqpU3KA7l6mmS3JR+aZGot+ayAy44QnJVDoftc23Jkvopkulk94+5hrriF/8eUDbWQ9eXSWEm2XKuFERXkHO+RQGQmY/y1RUON6VS1pulCq7GWmtm9m60KnMhtX2atSnKYVB+hwWRCE2fFlzWsUj0xhGXc4CJYL14xSFmZq2ZyTnfIQGktj6IQdlnHUyPtzQAdaG58lABpbCMpHLlINq783yyqHPGYmY/xZMZQ+35yYAmyD42ByYCkH7+HnEITHR3dQoA5p21Q6xs5vS8VDr9HnlERFwi9kmjz6QATNYex2RM1xdJwHgQwLxvZ7xIylU0Mo8ykWPcbzMAzIO574w4xD5HN1kA0Ph50Q9TKGXfKSrD9uBT4lpMfzyjgLram49UISWpt1g5CD3eqbBM5FlDMRMRM9fIf6QMtfuB4z1K5fgeudCIiR0Npmr6uMg6DKb8O1kAsnvArc75tS1lpfczVTp9RfIz3psGxGTtNUk5EFPxSAbmQ+WcY8WIylpTNY21P0qbCPP2jzgeUS37m2ZZ0XLB8eMUwiiHpDLsXF1/rESsNVd/eiArK5t96o1K5K8cJL8vvVRwxlRE00Ui5io0thWGuvhHJ0mNrEhS2j/PKEOpZX944RCVjjVLIP12wYu1eX93pizrE13hXT3wJBgwUdaB+lM+JrqzQcmEsN7Ph6ZraTp4YrMCAMNg/hcTDlEtci51K1T2DLk+eORmbFSGnCvrGhZf94hr0cizCqjqnLuPLzhWHOAIjpEG5KYcoHDAWi7fmsoePTvkEdUY6DXVhd8/NYqjNVhMkpjunZgDYWSol0YpFCJyf25XQPN3bt1pGupNWw2fV7gTu7Y+ImKq8WC5ZS7Z+KVnstLP7QmAqurVcVeHXoMSc3CMXOjBZ2QFjIJ5X+RdqlpB3Lc6LSvUqwXy4Z3/LQztTy7I7VuXUaltj2porZm+yzV1nfutkyETRyurt3IwLBH5hcchiaqJixfeee1vj4iqOOfbTbXz++uF1E+HGfLblZEgZOr9POmATNXdGysVZGcfUWTlPLaxoSH7VZXLSzeNUmUVvrMkJQGbJtX8PUUh1Taxp9F8EFXkmjsOR9Y7DT/NRU1zQH0w6ZBPtq+vthQqM0dcj2twfs+PoWh/3VLs3NySSavUvC+nSetqmh9vndWE5vyfro+jUpTQHSdVlN+Xhi1PKd8o6LBUFd3Z2Pn8dderxtMfZEx1wf7TVCLHyY1607xr7VIYCarhaDEIF/rzXpXB55RUm8Y9ZnWT25uyzWeYyJve27R+uIKr0vV5CoYCVOsljkBdN8zA5FzqUhIJgUVX7Gi0Ubw9Vg1hkBUTLvm0R/YvUBJVF97wiGpQ3/Lvw9EhqAgNbc2mlZKpzosuV1ahG3vaeoDm4kfnhaQkcpyG6G5yt1omkCvHwlG3Jn6wpeOFvgpm1vRwozLVhT+bJzBnDx0qAxc+aYCpMl/NEPuj0b2XbK/i7mYlM4eKVH/a/mHnto2/s0fe6PrGNUMeEVEFOeebTNZ+zRgsl3Wg/N7GKjCaQFU557tCaOUATFA9+V5lHGSPEXENZ+z0xkYlUVW9OO7WYueLtvMGoMl98yxVaW284zHrKpqKX1xBLQCad/41B0tw3CBdaH/jWwAsDUC1/M7hqab8B8teve0SETGzd7UVprr0sUD2MZ9UTFn6epTRdIA7L2wbcTzPdR5sV7L9umsCdmYKEwXPI/dSR+b5ESIirlI80qAAMVWL+w1AkmJGti93SFQKo6NGZt8j4ijKsaFHutqM2qYA1t73mJmIvNLwifWNUqJm41c2EVej0Q3NF0PS2h9JFmD6Z4mVqpAys+MOEVdjOviutqYbDs9jhkR1R5DMQg86IN1ZA9jyhGo4aBtp5vjqXfe9CiIqHrYAYaa3/Smy6IDkjunTLISpGo4WiQPcXN1x1nE91xl/S8lNj4j1BDJV9WaONFvbJohr0uO3lTTYskGKSuV6RZZ1OQCN77IAQBhOVENq0x2PmMMoRyCJVAXFwxaEEBXCGOmPZkhrZiL76tYWBb8d/7rEzKw1c+mX9jm/h6arURzMp+nOipRSSgKQze9NejU0n7r/XNQBAO1nXlvk0+A06MDO7x2wZYLUC2NhqD730iufTdZwR9bDWFcd9KIypMSRPNqjzGUdLATqX2ltnnI91320U1lfO6SNSZ4z8nJT6uNiLaLbzykYbPV9jmywWK8/9s4tBEQSVlOdvztEzOGVQxpPj3xng6wQEOZE80VXV3G+67EkfO+YIq498V7jvL/C0xVMLTGxUSkpUSlzRx67zNXCM1c1qGb2zVMhm/JxHDMrmuLRpoRRrZfqSdk03fnofJGqejPfzQWEkYGbX3GjUhwZ7aMpCCMDkGrXZBCvb2Vq7nXHdZ3Rram2QWJjMDv5kwsz1jnXh3OxUwHCyIBSW8YpLnJHUy8okYzVkP3M9qIpywNdet+3QpgWiwe9Kt7VNgX/jb94Pujv3nTbvxHoMczHha1KSdRs/7ZIuno8dk9bTXP+L+blWFk5JH78ZjpRhEDmw5KRJn7416niOeObFYSh2k+dpBsVEUfGMLBCmgtq82gQ+nelUp9MO47z72prQ8HT5qTipTWNVtsQMetqM0eaAcBMMmXtzRul7O9SBgaAJ7U57xERRyGSKkqfnN9hCfOsfEhVxrYoBFw+RlyTnGMtaslgjJhversv1XPL42pcHLiwqaXd/cRGYHX0oAPTrRVIGrVimE1U/HfMreI653IQppp9K0zD+OO7LIg4og6pVvUFGuhNqa7rtjNzZlHTFw4ZxBtYm2lIv1JirWs82moBECYGGns/vOWaQWPK5bJ+vFmYAQ5ENblwOJxyfOmVbnTAOMDax1W8M/ODNBy0/TzamFbLRwxA/gTw+hOqwdc+2NYAAciu/4jjoirKZR02XWiBWLKY87VdPwXZGct7VZz8Jpgre54jYpI8HX5GCcShRgBod/9mTgFur02rzI5J+/Hu3OKrjmZzONc70g25rzTpSmai/7qVqVTHgaGiRxwBq5HE8OBO2LIcWH1kox46ZvuIZTB7TyMCLv7LIWZdxbm2QKm1Y1HEloo7pEItgZYLLteYf+kcVCAEoFbfj0CPSZWXytB4ZlcqeVLr+4Oxh1WR7VClN326CcJYbbd05ElydGRtCoYyANh+93Fifw82p5XMHnl8eVlqx4TH2pzuv52W9ewQV9NM9tc5VJontWDnDZuIODaMBXvVWXxjdXmYdYAvnPTHCmlwDcwjsHy0ytT2TJBdk8S1nx5IK7VpwghvKSX9qE0Pa8WfXVyL9fJEZMwoN2UdIY0uh0gczP2oaBxmqu45V3ohDA2BlRPxkpt4YnvaaLMPHiby9+RtS0nZderdbOb0DJnEG+hqyLw3RboqE429powEa8O3Dx1iZtZRJtEFk8JP15aJ9Vz5z4Uv1lk80QxhoEUDHjPz9C5fAsheLHFturlaKfXaJJvgbX8CrT/V4h+uaCrJ7MpHQokZ5ahcLofm/JhLImvpDTKNZuYKb6ZvjWUuyK3FmMlLmB9skCZrdj3mEPuyT81NSWl1tKqlQy4xm4MGn8m0XnBJs2bWTDNnF0rzAFbX/jtFl5h1xAksXoVpPHDRUrHOeT86GaIb1sojG5SRms45zEzOibmyihAQAnLtONUi+9gcpaxdeW2Amd0pH5WpNwq1Dl7XogaBpoMzrGOuZK3LWpd1HdDj11QCyeaXBsJh3RWeN/3rBgVhrtTHrkmUEMPZuUqYbO3reX/s9fdYUkqlGnYUPGZtkKEea+190poriW5tSEMAwqhQ87ZdybvErCN3xkRJ4uF32XIF0F75l3nwwnrurjWSUO8WPGLyhjcpiAoAArnDpSq6YnS1kiqzf9oE9p50AHT+QzWev7mW5pNu/bB8RTkk/nUBRNIitfTIkKNDFKsnciZOP2MJcwONpyluKpIaw7+LFQyG5vpBh9kPTe7KKimlavnWJdYG9YaWN+wsENd4ujsrIQwLa9XX9x1i1jF0pMvad8/xDxmmADD4wbYPHwyR0QMrfrwtZSR09RExUenvtc2ZBoXqK28Q66pMdDIjpcp+YRuA7fetILmTdo0Xb1upZOEFipsclauHQk/XS5GoAFT73oESaRMxTV/Z1gxhtNarhmIcXyeNZQCw42iB/GhyLy5JSUCtv0WszclsX+tu2l8kJiYierSvERBmBVreueOyjukA3fcs7sckWB8cmBmwdtOfN2KM5VijBoqHGs2kXi54ROS5j/+9ePZ5WSXzcb6W5rs9ElDNZxwj7M8ESe+c5Bq3ViK7r9UP3ZQDMZP9TQYJgdq5LVfyHmsj89SBRWkIo4nuIVOF4h4AZjJ02zWD/pjGt6UUYH0wSTqG5HIsmNkrHJ2T2T3tEpHnupNvN0EYFrLxs0ekoxZFDbPKTnyotYkE3Bgwu+YP6yHEWIgVSlKf82OzkQQy3xQ9IiLXsacON8iKxdcd1tXZPtQAQLZc9AxA9seB1IujNZ67oa3kuSHWiUPF7ztkNJgaabW9fKXgkTY0TW5SEAYHhNj0hCNTJZHOSClMZWZoGg/avjS7v89RkAsvuxyH+7eJXWj2CocbUnM//vthfmpi4MRqBWFSQEDOP1TS0SuVlUpkPLwdkwE3BrRv+8FrG2nMwFqktS6Xqa/TTAJtX+Vdj4g8p3i4QUFKa3eBaum+Dlmx8LoRnCNNgdbdqXHw6jqgXh2LmxyVw2FNVPylO4VophSATLVsvfDQJdamZnuX6YAPbFNRX08by2AA8Mwt8kdPnk9JteEB6eiZf7/ixUIzU+FIg5LWok17P35rRRYQhoGcf3hSR6/6JJLxxN6pMMAco9n59ZdCGY6WByVofe85wEyq/dio7Xqeaw9uUlJKufBXIl3T3psGBLC4P0A5GFE8juYCrb9D1f6yr6lkd16bquzXlyZ3/JvulEwKAGre1rPjDjGbS3tHLJMBgDrrRiYPysP3F0iYyjrS2v2Y/dHhjMoesjkG5H50IT7TxzIApEpbKUCYFAJAavGxp2Q+id248ZFmImC+0e57qgwrKuvK/DvSTAJy3ivfDYyM3Dq7JSsBlX55nLgGXVsEIQSw7CZFVJigWHwZKLVllKv9ZhesCusLm+OlOsrlci22/9vdKoGEAJB+9sQ4MWuj08WcwVDZNEjaALmnepXBzADM/XyGffHZZqvrL4rF5Pof3XhopuKpJtQUZgUAtezbJ67x1O0wfGcbPMFghkxwhjuPBrrymeR+nTEVoJpXPP/cyrkKAGTumE265sTbVoVA14DnLziP9jmxOBZEZg5MVVvcu6MO2fSTmxDlasyXNjQCgEgCAGrOlhtF1qanoXbAbF15IygPe69LoxkgF5zOczXW5Nn7Mw1bx0nH4fqi75yYaJ451yyrCNMCSPecmXCITVX237N47GJzDptErP58nSWYWZIc6Op/tBpKAIBUCjU7b7hcg893SCEgBFYMUUQDF2Zi8dWclJTSh1pyxdVVj9+6UknLDdKxlicdkv4kgyoJCKi5L5x+QKxDLZeNMrXOXKhU2x2D6c8yZhMCaNl90yZiJiJ3/NtWq+W0HYvpj1tOOOSldLG1ijAtBNSzv007RDpe9FsO5dn3wtlEYt8LoQQrUdrwCmkogYBv5L1a4xvSgACAVx5GRFdPFmJxollJKSWgFCDV4lM2VwlP726sjvZhHWvVof3Rd7nkSK39ZrBAOtyyYUq7lNmsQx7Xn5RJ63PzpdkgILPrvxoqEdH0/V/eaE+nem85OoY8tmnukVJsnCvtRgKg2i4UXCKuK+J4hSO3N56AicDqp9eZrulgzcmXlKmEP+tbl2rMnGpCpYA6kI+G3Z8PT8WAna+rSdW9sXPu/A3np0hXxhPfXkUVSPU+YdNprbUf7V5rTwYAmc1Dtsc63LJp3FMZs83/2dP1R0rKM/CM4SohrdYNb+/e9mxbNq1U6mDR4xjQpcXNB2Zi495YUiHMozp/dIiZY0FmYmdkimPC3nj8m9vgaDKx68FYAz1weOb9DExVvVrXiFPD+6NbVgGaf7Y5muIX7z/lGKmWb8dHBocmHdKVvHhyX1NJwzY7XkzgWKKwdHBnqDchVMO2QZdYh1sul8vaqHSlxWzdffUgZWBeHt+sYDwhIFBVAmreFZfi4HzenHtvmqKX/5YBEAZq/qZIrIOWy+UYxUj5s8MUWjkUzv//TncwGAyoqbnuECth2TTn+JwkUDuLbjUe22Khulx+042GJvfsnIzFyRpd12dsx3GIuMrRO2awOrIfkY55DzP2jxLHxJvYqpIAMrf9occ63HKlNisPrZAwmNx0n6JR9lG5efpjKwlqApBqw2MvFpObG7O7CnHR7u3lgDBQ5sNp1gHLVaNiYozRG9551Y1XOPyeGvrrwezuf09SOl1sM5yoyJ12PGLWmme+zKKm9cYERXT3pa2PdAzcU/OqdfzuOK7nEWmtmfL3rsEqaTqpOWa57bcuuiHocKiwP50Ime13mHUE2jQTW5XJ0nsek9ZlU2n3h2zCZL9wPNbR840Oq/Gtqdh4I70mgto0qoOWo2EfE2MMoXR51VmbY8HBeOyuthrUc9GjIUnj8zGD8vHNVaYTABbfcIiYmelmj6zVfLRIOkr2/lm1eYyj08WjzVVk9uOC43lU1Xtw8HxYpar111pctW6Gl5xyiOOhZ05lE2Hlv54O3US6sL/BVAJA4/ECR6La6GorkBgCQOcNl+LgHs+lG9/Me24erDVS+0U3SDkySmJyDIvCN+1fTMeCCaf/e5s3Q69V1Fz3AlM1lmJuSaOkAnpsC2C+lcMOETGTfbTJR8dFh6NxLi/dMBodO5fXWRIV6plL+ZLjeh5Rse+t5qae7j4/RE6RqD6cY02fO8Qcgg7Tub4wAdB62tGRaGOqRulMs8laf7djRvriu70JsyvvsY7ho1dTKrMjNkzjL0jzIPvZtI7Z+BjDYmJ3bu8TioxiSnjo4mWDc+6dJyiRxTNojEYU96sEWDtaY3yDQk25btCLqHR2Ye9QdDTzsaUAQEqZ6trfNzr5ZOLOpfe6FKza1JphH0Tend/qZWJr0yehhOzdX2U+WNtGOQJTqreGd3WRybpvOqwj1HiSdKUnNyeL9aNDcaAb3Upar07GRdPEZmWe1At3qN4Yw2JkY3b7WEQcG8NT70QFBkNFu3/HYSWytHqUT90095SVAOvHKoi4f5GshR3jFKRc9kf2sZbufzVHVjrSICsASJVbvXXX7u3rOzIQ9YvUpsdcjZnsfzfv0fXBf3Vl37djQ/kdynyLLzo6IcrVeGS1uQReHo8XeyXRbXG3ShLZPeaxjmHxizkSqdVj5IRpclvKOOj6xeZAug7CjZ7G525HpHEv3dY6Q2Its9uPDim5FAupP4muz4kFantQ43zGh/qiGELZX/Gj5o4rrKNm92yjqgFIVQmIeobaUWBdjQo/r8+8wfXhHJ5rbS/Gx/68ERBGR+qtR5wwevINYwmR3jvlms05kk0Sa1eJdBzHXk5LqGfue040Pd1pmQbpTyZJx0qZ4plWq/t63I597Rw4MwBWEXb8cJ6FFTCDUnisPRZmqGr1qONV+T7lI3fRZe2/HCj/VlPbBeKotHu5WfqoKkSdpfbb1dh5fGyJpbaRx/Uwur4htXaSiDkW7F6Yb7y2X53EmTmkzJU7aVMUykbHdK41SRac94hjQFcWS0B1DceFaWq3ceSKYZfjJOVa7M2kWn/2wtLVNGbxxn3nOjMABsBqbfY9E3KwuPpzKUtxvYoDKlt+p0RVzmd8dAx5zMHKvsY2Nrb8EIeBxYEg6ltmTjpV2B3YlVNKbfXqgn6ap1Tng9ho+rdHmg2ZHeOkk8Y7lzUVsPiKE4Wy+b7RJRMD6qURj+NQOpQBoDpvx6fwXsYwaDnmUozUm+fYWqVyxxyOU9h48p2NuTNYvWg/fiJORWKCEjTtsWA2ASz8q0bfQlVDPZcn1tHcWp5pPulFRw/XqyCi3hoveKS1ZmdwYwZQarNTF4U9llQt/TF6sCVluMW/2Gw8Ddfg6+0wlVw35IVXDrWMMo08p5AY2SMFYh09P9osAcjFN10/75tGbRom0nEoJ2eJz85V0to7TTGKi9c/v83cGaymcx6MHFQivbCcfOjTTXFBNQKNX5c8YmZ6vCUtpUoroHGvExF7fy60sp86MSi8oaRRVO4GETMVzveiUr1g1wP19SgpG88SsY5J4VDWaFDvT1IC3V8rzQRYux97HE457GzqzVHW+umeTEIAWHHTYebovKsLUdHR7wQXzF7hQ8Og5SeHdYjlQOWAOcLil1ICLz4OTVdhejj+q4vgrvLmmlc5KE+SxJIp5XKt/sVxMINVDLl5yiXWzHR9TSbdvv3Veekll7xQtE8qnW5KWXviUDqSVTWEEeW8YSLynp5eqqqtL9aD/XWzhLQOObFh5/xCCXNBNl13k6RcLlfoJ6+lTJX7cpqiYbeYklPUr0tfNiWGtTtPsSgea6zS3hef6f2NRoF6YYJ1eNpnDE5+CRJYfi8CLTE9bjx7U7tcMLt3PiBvdFMuVxtbJ00n0Dbgka4sXdn+/ImRoXebX7zrcQjaV+GApdJv2jHwfl5QIUwJdE14rn1rT6tEtbWFehh/xZKQ6q1CbDTd7IW5ALlhmjiBZg40mqrt11K8mFUjM3g/tybGwgsuMevIeWyLqkDb9Xgwszt9wDDN50iHWK4Zp/jK9RLAgqtuaCGG9a9thy2XPU/F6StXKb6jEB1qUweK1TQ9HbeJHrx0IE9RTWyTKr11RkfO1P+MWeTGgjN99aUmiXriq50KEurF8Rg9fE0ZC0DmGLE2ouRC13LPtJiqp88h1hGwAo3jG90yIVIvjhDpGPL1pai64K+Sn4+NAvn8Qw6hXAcxPrNXAcieKcXo0G7YUgU+fJzDzujPPW4ZT6Cn3+Uqlcx0/GubWAfR/mlkvVTWxqk43NuYksKckO8UnxzvsSTqyvm0QQJSrRry4jP9acZYArJrgLUR1S3D3lp0fZmpXnrgEnMoWpfLerCusr73vEQyNB0qEMeBTmQBAaD1ainEckzkOYWDZsmedEIo19ZhMWcMv95ZYR2xYxNP/VdjS6b5ZchCB/RVrqDL2ZigIiCz9wn50Jovnnc5UFC3b5mU1rOPNEelaXJPBkY5NvJ+I/zWx9jzEgBU5/UYjb+ZNhag3pzWBimXI9A1a/DdDTCTeq9AxDqWJZjATE+3q2SQXX+58bBfk9VarpS8GGh72p55uj9jlBUPKW46ZHYOWhJAam+B4+JdbUfSLHyo/dbSBgxnpC0G3ZoE0HqmRLWY6NcBisp5dFfTrL7tOQ8zx+ZIk6x+sS2DAFPx8y7Pq5Cy7aJLMeHSL4sgjC0z31LC1OTJnYCJROZYiTgmpAOSEjPYHzckAtSr48Q6jo8WoXrLFTsW/x377tzRlUqYE/Kgw9GUa+kKHSEXtqYAQL3yiGJChR1KJCvUdtuX1toYWpfLOtDUaiAWVQNy5XWbuDp5hVNPo/vJeU2zsutZB+z8slDCHIacQpB87Di/16qAbP7GjguNv2GZrHVQJ5O2v0wbCa2XXSIdX7EIx3e01prONctEyJ50SMeRflE15l6Kx8WN299dImGStgFiHZbWuqz9lstlHendblWBlbe9eLB7PieSpuUcB9FlrQ1Ru0JXsrMrCSBXns07VNWZ+uEURcXTd29rmnb7nzx4/SuVSUwAEH7k2rwbN93Xo1Cl8WAxJuxeWizNBdn72Cw6Rt4vTWbquu0Rxyh/hwX5elsiqI5/iGNR3A0AAkDzJZtiwL+9vOfFLEyiXn3K4egwyzpa/muurLLoBsWD7m9C0si1gzoBy7qa91XaeAIQquNIf97xPHdm7MxLVyOjx3esNE278pgHuv+SYWrXWPPEiRnpTyxUt3Y+JY4FPXkzDYOpd+zYlKOqLOsoyuUgPLzIREi9/NgMxUd6UwLGQ3pbPh50uxuAQJVSDJgu7d7eLCHMiebTDmsjsvdNplrzeeY48NShXNIg89nTJKjJdL3NfJVo7NrxxffnvvtkS8eWcWIdLd29smnQNj93oGlqn2UmIQQA9eykQ76Yo3M3qxrqpfF4sHO9A8LcsE54cSnHIsJyKMXnlIkaDxaJzcdPtllIgDlfO6RjyO6pXIWooWPw2yuLJIzy7G3ShijuTVfLfKYpDvTHMpk4S/52EkTT6BqZCEIglZ3XOi9r5Q7bpKNlunoJOt8KDtg53QwYSgCqd8Ih9kGlkXxEzJOLZA3ZOxQPevqhBRhs/m8Un3LdlYPQHgsGmn/eIdbmK33cCAHDAc8OehwHyr+qqgk0X3ZicbI5DQAGOTClTTm+UaGq2k5x4Mk3LIiETe14TLFjzVw3nH87hWQQApWy9RLpaJnoqzUATfPF0w40X2+XJlvpj0q/bPiFo3rYXAtLrsXDu9EFCIN193Ni8ffNBhI9Ay4ngXemRUIYb9NDigPzQJsEhBAA5v7hcHTkHVQSgDBn5ooXFRHHhAd6aqDXiYN3tR1Jg5YzDodVLpdDYmbyiJmI60CXTmSBhBACANaOc2TO203PXadcjKxSgKEE5MpxP1S61mO9W4xGc7Fb1Wr9ORZE+yxDINe6keSi620memncSwJNV5aoBOj4Mx7e9w2oIgTm/enGwfnAMOi8x9FQJcfDO99Wa+HjONDtFdJQCE+uGqDYaaL8+d/vF1xi5vi5v8+HQFIIQO4rReZNPYduc8txeph8tcFky/1Q8fxKK/XMTYqG6E0lazR95VIcRhYAwhDIAfX6RFzK5bI2zdSraWFciP0zlARMd3rNJ5DZW6QYUH6r8jH/73i8VwXGkFundfhMTmH02okjD5hjUfwoi5pN/V4MuPiuZajwkdmXJx03Jh7omtPRu+WDe8QcOxp6BgCSQqD5GunIbrf34MqjLuz9WQhz9YyVvCrMpevrs5aVO17iaPSRhlqZT50YsH1UQRgcmY8Kcan3UErncjCQ+slLiEebZQKo3uFYDK2QPlr7YlHaY5jsJ25YzOQ8ufHllq7ml8coHo+2NQACQgikL3gcnaZzrckCtP3scGgRkv6lNaVSVtsNl+rg0eZEkWsfRudeyvU0e1+IDsg50SyNJWT3g5LHzJrJ/ntz1kpbrWedaJgvLlA1Wr5ziCOjmytgtjnf2smgK7R/6lsLEzUPEzFzAhT2IwFk04kSR8bub20ARLW2AS8O9m7DLPyZOFC5gql45/T2xVnLyrz1OB7cv1xBVAW+oFiMbFCJIuSmUYofEx9pTKlUunvU49gxFz5SSdJ4qKijJvtIuqfdfTDGcuxdXCRhrq57tkfMmtzrm5qstGXteEw6GvrvmRqq96ZLzBGxcyQLYbT5vzg6oZ/syQoDo2c6KexvZQJAvTRKkVHxyxxErfbBWBTfVjAJVvaTDoVLg8c3tqSVSluZD/IxudgGUes9h2LA0wezSBI0HLZJx59ol1JKpdZNesTM8dJc+i5TJ6ij43c3Mu/xVtl3yV9zSKPo35XKXOgcsV1iJqdvQ2M6nU539RFHNfpCSlZp2DXpxeBerzRcxzU3oZwLC2EgqB2UDJrcqyoJZPs5myJiuvViGqJmXPJvmEVtexAK09i3z89NSaWUSmePFOPhHGsGam2aiIV7eVGytP1NHD8me7NSUlnbp+vC+6tN1ked2HKfomJ3oAt9F/8xpEhUj5SmeWyTweTSEdvxyHMu9KZVKpVuPe2wjognd1mqSvvPJWLW0bL9RQbCbN0DZA6OlXfzeQgTN54i4iRgontzZQLA2j5KHAl793dkIQRqtPW50bE3tlGaBJnDUxxMc/HqpmaJqjLVct6JBed3pH2IjeNx0DSxJUlgbX1Kuh7ya5SCyn1a8ogoZsx0d7WqB9QB6+siR0X0dbbGhQdGSKJ6R0x/ZC7IrnszjufO/LIkJSGV2vmIdNQ8fSRTRb74wIuOBtdAGG7NXTYFE3GM+Om+rDBy23U3IZjyPRKmEwJy4VmHODxmevhBDhC10Xh4miIj5+8uGKX1ZzsELn7ZnYKoBtXV57GOw+h65WfvDMfCPWYlB9B82uG6mOhWEqrljEOVsXu8LV0HMKCKtj5XR+a9rmpclKRkjvDONkhDQciu+zMl5+nh+ahUS257OjrnQnOVhhMOEetoOb+vUZgdePGBKdh9fMfh2LDzdU4YGevGXI6iXLWI5Mh5QyWAgFw34jGHR493ZCB8Y+llJyqmJ/saIQAIEwKQvcOuDkozVzemIIQQNZ4fIx1H989FEqJG+jzpWNJwO5JDrRtlXQ/e3XYFqM4rJY+IOHbFg9nYwcYCXtLbChzdaAdqXPxnDquA1rfmGAuy635x5umJFgkByKb9JY6B+3e7khJo7fOII2K60SONt2XcEOyOHvp0Oj50uxtmkjunPD8cpFx7IuhQKhEw52SRmDkcpvznGQjfQMP2UY6InIudEsKUAFJbn3gB2Jv8qkuhihCi4tXJWLB9qgk1gLbRuBRflQlysFQXZP/UKAHV/ZftekTE8SKa+aYlboDBgCGYV6DlpBeDnzI1Vi55Og/HP35GwWCFh8cWSlSm1vdTDLQ31FOhnp+Mjqb3Z4Txtk0Ygib2z9tdoLjQ47dThmo4blOF1pqZiNlX2e8EaCY61ywTQEA9P+iSDokKX7QggACav7SjYWdoYwrCJI37iwHIvv5GDhB+kdo1zbEoHGzwobZRTNj9pjE5sv+RrkMuXV8nASC7bcR2vXDK5XJYzOROn2uPGQyAJcKRXDNAOnC5XC77ovweVaO97KCT0pbIUNHSkbHPF0qIiuavCvG4v1ZJKdP7itG5A8thvtcNwTNn29Xe+HgnmyGMjLl/OFxVM7n5qfqQDybXub5YIQnQ/KVDzBwCU/HMfCkCAytvUhRMDz/MQhgTAOZ8Y3vsh/M/r7Qg/KPhgK1DLZcD0ONdFkSNOWeI46Hpn/bk6C3VAzv9GxtQKTN77thuzIhKj37enI0DhpA4YIDB4ADC2vckBg9eQs3mfUezMCO/Yywhl/Z/0SYhqiz63WYdPTv/LK9IvT7pRsVTR5oSYJsh6PamTGp/gTgedLcbwtCdw1418orXjt6iuvDJ5E4NfNqKJBBQK0c9YuYgzFQ83yURTCBzMB8Bk32yHcIsrb865IcefdopRVA0HXPDKFcGGN2S8tEzQDouY6uTAtYh5jpw/t3SgOoyt2NoxiHm+JAz9ceujjTiYAYAhkSDoQc9HoHWX0oc3egmH/dtZGBW3hNZtQA6dy8ARCWQ2T1K0TENb8tUqDnHC1HRv70yAbY+MgI/OdBspfaMu8Rx4Im9ylTY9JQ0a01UGjjcveEOMfvRsXDK7D6+tn9FVkIkgkwfKXrBmGnmbLdCGAJLL1N4ZF/tlMKcACCX3vDl3trRCBFYzv+BgpWr++Nbq1UNpHY9jU9fZ2Is7Xcoduz8ucFCbWltvjbtUWyY7H/2L06hMjqMNAMA68JggKEcINc99GIwtgUQZoZmx5OMQyzBoyukubLNqoYAFhwrcVRMpb1zlKxUXRdKFAk7R3NIgFfHjUA/dlhWesVl2yOOjp0fFsFQUHtnSDMRjf+4bm7mlXFibSDS9PiX3cubFCASQq7scykY2ZdWpBCStX2awyL35ksKhlGrbpX89L/cCBFC+2/ByqHov7tQK/utreNa+tBKjM4zT8njeFHpz7UWAIgqkI0b/7S9EEJmmjizOgeIuPbYAACYbwDW/lIcJl6v0b7n5SR2mHf68wyEoQQqRU3IeWeLFA1T/rOMBCABqM7vZygKGu8GhPk2j5nAvdSRVko1bBgpxYC9/pXKWNlTDjF5j398bo5KZd+fIm2cGMJk3/ur56QkAJGIAGR6l+0FYXJ+eiYFASAEgczXMxwOe6Mb0xCGSb04UvKqsX1phYIIDrn0hg5Y9umPLyyEqLHqrhcXGliIpBAq+9IvTz3iGHHx6CIJCAghRAWQWnlpmuLARPlLG3OAiC+szwDAqlhwxSMdXf49VW31i6cjPTo/dEhzCQgIn5Cd51yKgnnm83kStVXPVZvCY/eMBWF+bHxggr9WppSUUmU+fOIQR0UTuy1AGBlov+J55PXvXphSSjUfs0NjrTHEcPR/t3VaSgIiMQGlthVd8sfk9K9Io2oosuuSx2EwjW23JGCY9PaHJY9Ya832qW4lwoRaeSuI1qEwnWzx0dXvxqWwW4nEBNLt714vMsWF+cnnzRIQPgGB9NrfPY6OiAb2dqQAEVsYuoauGQBzJzeNuRyO9jdzuFpz0UPBBd1cnYZISEC2ni1SeEz5I3MgfEA9+7tDodH99QASYP39+nP7u5UEACmbjzz1KKrC0bkQhoZad9u2hw53pqWEVIv/cDmArruNN5657+rzlAQgkhMV22cCef+uV6gqQoXqvuZxMHbvbLUAYdKKzP6nTgV79z5qlggntWmUA2ldRftzP876sPY8pnjY37ciMSAAmW7f1Zd3ORbs3Hw9J+GvEqrr0jRFxJ596+POFCDiiyGDwQCD+cscL3oxYOe0VQFcdcgFjW63IJITsv1UgUKjx4fnQ1StEIDquW5zSOx+25QMq4aiYiKOyP1ng0Lt9u9nImLn9y6IOoWhmPXW6Mjp3gyqqnUjpANXY60nHr3rihl6RbLI1FtBmGb2Z2QUAmrzw2BUurXFAoRpZO7rousRUal/SyMgwml4ezIMHUJpZ8oHWs94FAcaWKtEcqJqqnP3jSmKjql4cX0aIkyg+/sCR8Fk3zreZQExgqFrA12rILX1PoWhdRDvt0y1//p3YHmePDgHIjAEDMAkCaglZ20Ohyn/xQIpAkKtveJwGEze5HoJAOZb0keRMDkPB2eYo6DhLRkIIUQV9Wyfw1Gw92CzEnUJwAwolfv4wmstEkKIiu1TbJjDV80AWOICMr1rxiVi9sGTmxQiWjZAQWj6j00WhGErWn62Xc/zileeT0OEjMaPpkPRgWj6RVlLCNl9x+PoaPLdjKhXpMCNgBBCAFb3/oFpj5iZw+PJkbMr0hDhQnYcneDwyH14em0OEHHuGLo9VoUQyB6aphDKgahvbrXPHHXA9nftKhAAAQCGaYLqvmSHwjT5VStEcNVz1aFgXn7s3g9ZACIBWi97UbA7/ssra29SFPRwTwaiihAAGnaNUQRM+SONqBsYDEWA3HOdChCVQPqQY5pD+1rY8gUgrfftQCPP1BBhq+6bxP5o5FBnCkZqu2I7rlP4oUtChJY9YoejA40v9wVsv+cxR1U83YJEERCVgNVzsK/gUgTkHOhdoBCWAFovU0jMVLi8bR4AEWf0GWBmAGCVou1skcMISvfbKwy7H9qIxZzr3QoihErDNAmgYfsYB2JmKp1aqsKA2vBPiQPd/+zVF7skBCDMN/ecEx5TqX9PV0P2jEvhcf7oAil8Aug461J45F3phqhTGAwopSwFUR1o/J50SKznimZZZT4OpPtaI1s+zNq/+2Obgpnar9mOU7iwTIrwkTtRCikg051FAZoP5Ik5Ghp8QdUNkmqEmrP2xB2XiEMrPKsAEb7M/RoSEw0dXZ6REDEHALM+MwC1qDV/UQjlcpDJZdVmt7wSSvHo6xZEGAK90ySQ2nQvEHvkTX09T0KEifTKn4kD8E8LpQQgkhBNX9lhMdG9z5alpVIvTxKHRTMnWiX8CAHVe8cNjb2HvUrUKQwGszJCABC10XxDh8RNlgBk45GSF4AvNFQTYUM9OxZk5qMGGEgA6Lhh24UTnRJRzD/rxIG8v7IQfoHmw0+JmaMovptBUgEqu+Lr+w6FNrxARnQhFKbS8JfLs4CIPQwwmMEMMMBqRWrNHS9QcHrcDZiZYfbV46EMFXdmIKIAJmrLWBCe/OXqnVOLJMIRyOwtBWD6KgeIhETm42JITKW+rc0KgFr4l0chsXutW0EERMOHExQSU+HTNOqlQrSPcAh1/s8rsKyyXzsV2of3tZJVEBrWPg7A+dcVhDDUTOF8hxJRou2CGwMm70flT0B2nClSJO7frYBIZlSqli0X88zheJcyEFGi6ecwmCZ+eK5ZQdRhB7BBmAGoQsDa+4gj4uLpJoieZtfDG0XYuZCTYYhqNmHbHpE/di8ubu2epwARcmp7IYhzoAEiMVJvPuVQ2H18tDstUdHw8YwXDvO/61IQgdFytEihMJXOLpRARQBcPfvkfw5zfgxC9t4aIrwX8wFo/FlACCFgGOu8/rMrGhSRiy87cfDsozIIVNeFEjGHRmMvI6kAAQAyNf/NGzaHEef3o9T5EOjJ2ZfmKoj4A4AZYCmAVSIw90gxGrZ/6EQ1gdTqW5HQ1RUKItQqvYYpUm9OBil+3qikBICQ1JZ8ALLfSSeHkBsehEJO/66skqiUcuXZYTcMpsmNCiJEtF1yOQTynIEeBVE1DI7ktiKZhZNs7kWHiLVPzm+WqBThyVcKAXh4MYSZcdnvfrKnsbKYf2zSo6iY3PG3EUAAclWfTaGx/VkjRFJXA6TqPHzHDabwxkcAoET2XDCe+bZFAqIeYbAuBsxgBqAKgbYrXhTsXO1WEDVlw658BDzyggUgDADCYD1TjPR7T4NM7rZQVYQsN01SgMJWlSB4ZiAMyv+8OiNROzV319MQmCYPpCFCxXP3KBg59thbaQhU5hipjx3DaD2cWGi9GmhsRWTqraIOcH1eNZjn0rv3Nigk1IJd/xZcYo6Aye7b1hxICFjbhtzQ6EorRJJXAWTTmp+nAzEcvhKwkuEUPs5IiNjDDLBeWHo1AhtGKAKnf6OCQA2o1jMzofHkh40SEKFCAGYw2DRlPs4T+7u7UVURYWPDRJAnG2SStF6iQOzd2bcAvmX6tSfBmKaPzpNhZX8kDsKPzn65oxkiMYHcWY8Nwwm2+D/XH1P/QgmIKKH2OwHoXKYKhHlm5wJWGlCde/umiDg0cke/WgZABENm+yMvJG9oPZKtOiDV6jsc7M+XVpB/34Koz4GRqMh6ayI8t+9FC8Iv1PJLxCHlj86XECFDCIPBJhmQ2SOFALp/pYSACB/rH3GAidVIkoaTgdgdeq1JispaqW1Pg03d+71bIazMdy4FutSVa4BITACLbvhjjlE5FGYmupNMANB922H2d3GuEtEifcT1x96RVBUTA+YRMtN7+I5NHBLb/TvnK4hQkT1ZYK3LwWj0wyzEbBBQG+6F8OvzYEVl008hTL5TN3l7UIVA7shUSEx3X2kQAdGweZx0WZeDuRe7FaIAbKIBmTtZJO3/1w4FESVWjwUZWwaRIHKPzQG8P9YpiEr4eCvPAdg5s3qRgggZ2bMuMfujTxsAkZgA8Py4x5orialmGMzElUTMTMxal0NgJvIc276ZXKtHXH/aPZaVUVknKUDpTRjLLWRm1dH7FA5NnVhhQYSN9s/GQhneksPsQEBtGw8U51+bFULTeQ726I2UMWAYrEKg9SKFQl7fS2kEEcgcfMy6HMz7Z4VCZThCYMKEnPu9HYC+bJYimlX3g9zvSJbnnwSgodVpiNoQAkJaewuB8jstifBy54M526VI0IpdRY+ZmYg8+9Hgjb//6R8cdwN59kwxPzkx/nDswej9kZGR+w+LWgfyxodu9v1x4ftTJ/a3QCQxgBfGXGbt195rIbKzAejpCxBJD6iFX9nBylrzk6/bFET4at4PoVxZICFmC+9OBgonb2+K/cy6HECPb1UxwwCymAGwanI/hcLeyHMWRDC55Kyjy+VyAC59l5WRCJsuyNaLTgD7LQsRrRgJMtQKJAYgFwz5o7uvpyACQmU+K+qAdHulAkTIQMulCvaV70bCyOOOR0TkOWMXPtn8TEfH4s7uDyfYHzt9+9/dtf2VTS88t37tmmd7V/U+u+HArWDjb/V0dixsndc8JytFEgMSrz52tf8nm1VkjZeIfXn3VopZoMx+NBNMa77z3gIJESHUMdZal4Ncng8xa/i0ECgefTeKXQjGY1tiBqAvI2DoADBU0XyRQyDnv80KIkSkVv1HuqyD2CcyUU02gI6/vQCP1ykgmp6hAN6/cxNEQDb+TH5obGcWIrBq+toOUjrXDBE60PaXF2ikMWlSFx3Pcz3n7ncbWxtSqtLa/ihI8USzZaVTSilZU+U+dHTQ2z0KkFJKQCTWjrzH/oZ7optznbRv6l+CWQCyH81wMJ5625IiUuCwDvNyy+zB+tbWgf9yEazUz8H02Etxs/wwWF0tf4XAdH+zBREq1GsTOjDbX1YTCQsAsuuWR+yHBtoj674ZwLnSlChIfWT7oCcHmiCCyznnnABc/LQBQHhL+gPRFSRN5l/HcUojJ1c3K6WUhIS0dj0JMnUooyT8K+u1YgDmgWUKQkBAJDUkdk8HuTY/KsiWfmJ/f7TMDg6EQePrgKgOaJ7NyNwlL0BZx5/PSsmm86zL5QAPNsXMUAaDhhra/guh+Nu2DETIqq0/hJkjDRIQiVtl1V2PtV/nnCWjWtpPAS40JomA3DBRi6eOz0cYmHfFZX/0YEsqkp7hCu3X+zRx5g0X8wNHeixIVEoJ2fB+IQBN7kohqExvKgT6t1OJZIfEB8Ugpy0ZlWq/y76YfsjOEophjHRHJfA+h/HH/BggKTpusb9yWYevt6WQ/ami7G9sswLiBCuAFBgq6BjRgfnuegkRtpx/PRgVDzdIiOgxNZBSqfT6B/64eFhFBCzpC1D6oVFJJElHfw12ryyTYUC29XkB+Ea3DA9A7wOP/fHM9mQRAovu3TyyOqcAiIrKho+LxP5GN6tAUBvygfqSDzhgkz86mEZknQ/9kXPEmr3c6YxuD4VxpTUGCQm18kEgPvnxpty5kIQZYUi0GtH5MIR/e6JouRqSSFxkOnpW9q7e94Q0+xnfqhQAhAapOv5mf/aZRfPnNKrkgHVUcxXvwUsKECGge5j8MZ+Yg0jWT3gUYHxt4iz98JkGAEKIWjJzeCbIrdUyhLWT7E/zv7OBL5wA9nYVXc8jYmYfxd2p2QrTrfbodnkh8J+zh9SmvA505IPFZPZslbKv0U3mAKxj6NbQ85QD0a+tEBH8GcanFhIHsuvktb7+/0Zd1n55ZGNLc0aFh3SudU1/AG/kp++OfdCGhACAF2xm1kzTXzYBIgy5foy0P++tFAAR3sannmbt62YnRMJkcxIQNasgc8QmZl9/dVYIQFStkL0TAVjPCk55AfLPxWDNJBFrH082y1kAQuL+BdG9UQpBX10wa2h42w727DtgpZp+DONFYxiGDVbF6mIw73QuArRcCWH6UAIJ2dtnO55HrP0Xblw4c2RjQ0ipZ17/4MTP16d0QHLs4u3epBAAcv8SE5F3vUuGtXUyyNRqGc0rBdL++dK8pBEAhM9qjUcDsHe+BRU+K3rGAmj939JU4qXOuQEedMVgYz7Aw5WYvfw9X0a2tRjG9YWxQCLkPvE4gOYndxdD9lyF9n9vgznMAOsAMFTwohOsdKghAhlK8VBD8kAuv+EQM+uATF7p6cFsKED20/Ep2yUOopmcgR6RnFAfFojItbcpES7UrukgQwskIEIHtheDeF9aiRO84lgQ98ssIPwDcvEwBbm5TCWdbLgYpL9Nici2Foh9MA22zxL2T4dAf8yTIurNBQrG19tjkYhoOUmB3F9c4EQHvPucNIgBZgar5A0KNr1LhQfZcoVnB+i+7jKzDszkTWy3QhHI7J9yiFgHZ/fGEjPAh5C9Nx3Xc642ISy5rxTkdwsiCrHT5gDFbVIkP7In/DGVdqcDCcgFA8QBbnUnHhovB6CLLQoiqp1F9nelGWLWcqFZRYUNk2HcWDRraPuZA2hdvHe7j8DDa5VJejHo7gMOxJMvQ0SiZwmdVz3WITLR0OpUSOq1Jy6zDuVSK4zgFXOOF53S5HYR3hHPH9MJACICvOcEmVwxK8idDlJ8UUIEa74R6Oay5Jvzt8e+nG+apEAkQOqDEmufRN9mZjHf56JbNxEC/dMxW5CL/2AdNP+xFQc/hXBnjXkMgFUov2Ad6MGzUSCU6YNWEi26TGFd61AhyfWPwnLONCeJsLY+smf+WhJe41nyR9O7I1KHAo22YTYw71yQfA+CCTT+STrgQFfyzfuP/NmfNABRNRx2/DDRodTsxf0mKyNb+zCMvsWzBMhnbujAD29oyzWdD2FotTSQmcGf+i4YDXWKmBU+SqS230L7fq4U4WLJiBMOzXyWTRS56Op0/sMMRMiy7WqQ8ecisk56OmBfdlYw/7cgY22hpC56HKB/afK13iHWfvNvWxARI3vaC7ATswGB7P5iMCodzUT37GgY/y6ZLaiNI4G4/52tlfspKQAYvFmXmIN4NxYgZvkPEkhgwS8ciqbSwSzCAZr7HdahFPZYdQV3aDw8eW+NEqF1/Ufsb7hbQkSR+dENcsGaFbRdLRFrH95/OYgQcN6lIJ2JJ9tHA4xvtURkuR8DlLbMFj6cDsH+pAGRrRoJo79ztmDtfBzs4i4Uk9kfKYRnDVQncjdYB3V+axYRyFCe7Emk1p9D4vyrKiQB66Id0uNXU3XlH+qFwZ/mISzI3rsB9N8LVTRNlz32R8dSs4JF/zr+nPNWOGdnH+h6TNr38POp6OZdJD/ay6+DmBU07iuEUPwgHV3PUBgDS2cLDR8Xg53YUQ7ZH0K43TtbaL1NgezT2fAg0PInB5vclUgtP7IOlYZ7pQhLfl0MaXSdShbZ9vWulEBoG8c9f/Rjc0TzblAA5z01K1hyO4B9FEAY3zpB/luafCsLAfqXq+gWXA3woGcWM/22iq7rZgh8q2u2kD3uBGFn/5qDxu88DjS4arbQeT9Y8XMrAqDlajDv8c5EmvddOOxebg8PB6ZCGnxGJopAw+qlECEDqbfy/tj9PBONaB8k7b/wipwVdN1zWfuZ+UhAhCC/DjTQlXzrZ4h9/dUZnVzU5/kb6gRmBZkPpkOY2iqj6+jjEG53zxaaz3mBnm5f8fDtLKZ3PFjhAxVJ6/Vg9PjtRGo+SeHYJ7IIS4jtT8LhPxdJkaxQUoQMyOwXNmlf9k4lRZRY+cALMLZGitnAsxOeLyrsDOlYKcjN7qST6R0l0r4vLYwMsmeYtF/KH+mQmBW8H4xpcmMM2v6kEO70zBJk+18chO72wkH2mzBWzhY25wPx5HaJCGTbjRAmdyXSnGPh6Py+hgg2jId0tgX1AdQDhKeaz7sBipslooB6aZICDD0zG4DcNEX+nryMMKT83A4ymHRQ2c/cAL93RAXg3YI/TdO/b0ijMun2hvFgtYpu/qUQ9PDyWYJaNqgD9S2BOTg5e5FvTAcb34xI2vt0CLsTKXvIDYVHXkpF0D1EYTAdbqwbGEbADOgAZUIHALngb2JfevxZFU1613SQfzrVbCD1ph3gwWoRBuShGWJ/t59JNEC27B8l9sVTX7UoRJS5TuyPiSa/WN4gUZlkDe8F03qwW4nI5v7ohTCycrbQOx7IudDiIXPC08FWzBLU3plANLwaIoqO/hCe7E4nUeO+Eoehb/So8NB2PRTtvGeJukQWmBms2grVNRSA73YrEUnDRzPsj6+0zwrS+13Wvoa6QzpYDDLUk2xy/sFJTwfkwv6cRASA7JkIojXTTN+OhSmZdHtC4L4lMcidckO43zs7gNpcCMIzJ3MuvvJ4tpL+pMSBbvZEohYPhPFuIjW8Y4fC59qiyJ0PhQvblUG6Vcn0q5NBRqLKHnMCUN+KFGYB1pcU4MZChPNhkZiDIMlaD00QB9E0tjsngdAE0nucYFqTO/HT5pa0BJBg7xUDMf/VHoPsMSeEsfUSs4LMR16g6aPZSoZWq9lB5rgT7MYSEYUM5ekeK4nSb8yEwc6BJkSQPuaFMrFJoi7MABtbn2xYfcUh7e/hyojm/+Ro/zxztiuF5Gs4HeRic0h7C8Sa/dzuUSK5kTs4QTo4u6N7cxIAwgFafyLWITK5o9++NC+VZJkPgmm+0iaja/y8FELhw/kKyQfZ8qsOPPNNzsXXIUx+tkDOCtovUyD+sy0SLLsdwtRHmSRSW4uh5F9OAUBIAu+VQsm/2wTURz8S0GuGamRq/e8zxAHyzytEsvRqEM3FixtSSLzMuSDfZyFC2V3wmH0NPmMEVILsW2OkwyBn9IP5MoJnB1mHyzRz58TGOQpIKNl6shTC5VYVXeazMOj+ibUZAEmXem60HMi90u4h+wPpwN6jY10KiYfswSekA11ZgPAE5NrRYOxc7U0jeVqOOjpEGuhQFRAIZ3ORQ9D08FiXAmYD1tp+hzgA2Tsj2nSPgmj2xt5pARIudymAd7QhpDefBuo2BSpAw/ujng6VyX18enEqtPT7eR06kzN+dke7BSQR5n82QWEsiEH2hBOCJmfsxPosgGRru+DqwDzxyqqDeX+GwF7x6pZGIOFyeydIBxvbkUIUbzzlQJrdf7Y0ImHQ8PY9DsO7mJVVECf2pi5vzAKoHwxYD6qBWv27Q5p1AO94Vkay72kwzd7Yl21Jt+C6P3Y+TIf06kSQ0ZfSMAFQATLbHzocFjn5Mz1KhtR01glPa6aZh7+9syQFIGmQ2T/mkA5M955XiGzeBQpDM03f/uQZC0gwqI8KOkTvxzZEt6jfC4HIHtrdBCQZUm8MuRxMl650RKEOzYSguTTwRgOQJGjYes/TYdKDXhWF2u+EoskrTZ5fN0ehTgw2iIFKoXquOcQchOnvdonwkD1f4mBak/37cxkkF2TXuSJp397pZiAMbJ+kADT6bk7CBOYdyO176JAOiZnc6evPNQChdP5HUWhNbmnm7rFNLRaQKGja98SlENi72ikjAjr/C0drcmdGjvRmgaRCavM4hcGTr1tRAb2jFEwzk1s4266QXMhsvuuwDpGKR3IITbb85oShmR4fWgQkBzKv3PQ4FC7tz8rw0HQmJGZynZFv1uUk6iMVMMAMVUB1nndJh+iNPY8oFg2SDpXcO3tbFJBMaFj7p0Psjx6/KcM5MhOEKf91r4XEgZx/4LHLHJJmZvKcW2/lgDBenNBRk+e5Exf3rWxWEEgIIPPhI5eIg2kqnWxCNAJrxjgkzUSlO0eWNwIJtfK6y2Fo96dWRLalEIZmJuJLGywkFTKv9TmkQ/WGX7VCUytvu6FopuLvvRkgIZDZMeyyDpevL1cRLO0nHS4zk2uPfPN8TqEeMIBBb6guO8/ZpMOk0qEIoDZNhqSZCuc35xSSSM7ZM+gQ64DuYJdCCNYFJ4jWZA/v7bRQbwZXQKr71FNiHZrWzEzu46PtKQSTr+cjY2by3OK9c+8sn5cGkgBy/oECEetQKb+rEZEA22ZC05rJs++eWNuSQvJAzb1gczj8cJOMbD9xGJqZyRl5f1EaSQRkd4w4rMOlmSsrERIa3p70wtGavLsHlmQkEgDIvTVGrMOa3JcJDdg6EZbWrDV5zsgX6xohELvEASShHKqnu38ukQ6V6XJGhiayB5ywtGZ6dOKlFoWkQarr8KTHOjA5p9qAIJBt/3nBNFPx6ttLLNSTmbfM+t9niHXEzOT8vN5CsO3RVSeimaFzb61sTsN4kK1HnxKzDpluvSARzcekIyWi0bNbFzUgYSCb9xdZh0xnslE1fEcUSiVT4eK2hRaQNEDTrlFiHTJ7hdPzAQQD0HrG9nToZF/dt7o5DQiYDJAN794j1qE5v7WpkAD1RTG8SiavcOuDpWkA9QcYegxmKIJKqVKrzk0ThzWyKDws+J44NK1pZvj4c3MkgERA9dTyHyeJdYg09l4mCKBWPAxDa3YnftmxQAH15Brqlb9t0nEku3/bXACoC81M5D7+9/jry7ISMBggm/dPkg6fZ36cE03qW45GM1Fp9Pxb7RaQHAAybwyzDm1sJRBN8xXi0DSTM/rD6/PTAJIEyOy8Rzp0JufRrkYJIJhcecOh8DS7+ZtfbVuUQaW5ZPO7T4l1ePRoczocAJkrjo6YySv27V2WAeoDgwazIbiQKtP757TLOmQqPi8RluztJx0lU2n0uxfnKyA5ml7+q0Q6XHf4xRT8CahNBeIwtCbK//nuwjSQBMhsHXVZx5Pp0fEO5Q9qR2wqmcjND57aOkeaC5Bz9j4kHSU92daAKLLXotJaM9HUtY+6MkiQ9PpBT4fOzpHGiNpvs46SyXv6+wc9WYUkmff+BOkoyBnaImUgQKq3HrocgWYmL//v8S1LsgqAqZreGyHSUdiHc+EIYOFtNzImch5d3t2mUBeWNAxzIFV61Q8Fh0Lz3F3p0NSrY9FoTV7x9ql1TYD5UDW3Z8AmHTKVflokEaBhtx2WJnImftw2XwHGg/XGoEc6rkxPTy1TAGoJ+XqstGYmr3j/y24YLL3ltsuRaO/HDhlF60gMtGZynv6xez4SQ7WfLXF42vuvO6KeMYpEM5EzeXV/jwUkRuOB+x5HweTNXG1VYVhHCx5xBFprJm969NKh5xYoCJgIuX2PXNaReFeXqFAAuXY8Ms3M5Dn5a+9k6gpjAJRKr7yU94h1yEz0dbMEEAYyB6ei0kSe/eD8S80yEVTPt5MOhabp6aE5AWTzlx5RSFozlSb/3LPUAmAyoGX/uMscG800c229AlAD2PI4XlprJq/YtyENU6WW33BYR0v3t1tAWEBvPhZaMzn5C2vSSZHd95R0hDTzmUIEkC88iUhrzeRMD37cnYIxYGYo0LDzscs6GnJmDjaFoOb/UfJIR07kFMdvfLJhvgUYB2rtgEc6Grq/yQopvT3vxYGZvNKTrQp1gEGDYchgMKCAANTSH4seMXNImvn39pCAuefsyJiZPGfsu/VWAqR6r067RBwae6OvKPhrO0cRaE2uM3Vj37IUYC5gyclJj+OkmZwbi5Sv9Q84blprKt1Ym4KhsgemSEdV+LpZipAB+cYMxUNrpuLVXiQC5PrbpCP1+uZGAKR3FKLTmsmb/ndnK0zRLYCF5x1ijohKA8tDkMuGHOLotNbkuTNjF3dkDdSwe5J1RF7+/UYJAMGyBwsex4KJ3KsLgfiZJaQDVlblPi8QcRTU36MAIBCAzn8d4uhYM5XubrUMJ5B9vd92iYhC0+Re75D+Ov8kj4goLCbynOm7Hy2zYCzZ+n3BoXhpJvuTxiqo0n7Vix+zN322VcJIsv2CE13p6pII0odKsdFMxTPzAMP0pY85HNGjTiAsAJmP7DhozeQWrr2UMYgh36p+j6NzxjfLYKmNk15MNGvynNFtCsaZe8qOhpnI/qZZhSHQeqZIkekqTO6T7aouDGaw0aWgOm94xNEMP5+S4aiN4y4xR8fMVPqlw3CYs2+85HpExMwcEnv2wQx8QPYOeEREzOFwJbmOPfBWszQUrG3jDhGzjjXTjcUSEIAQADIH8/VAzr3NZoJcdzs6dkbWKyAUANnTTpych1vSADB5TddZR1RcF0nuhBMPzey6Y29nYI788uUHFI2ucPPvqGCNu4vEsWBmrTU5f3ZI08iuq150zm8LQwG6LtteXJhKpxvrIy+skNz2hKLRNPpSCKi09hQqOA7s3X0RZlMbhkqOR5WhMZHT1wn4SG0ecSuImcMiInKdkX0tMNTcYzNeBcdsYqOEqApALf/NjRszk5ffb5kJuydd5sgm37QACITSctEhjo9XPDk/CWTXWGT2W+ko5p1zY0Nk9/UmgHr7cQVH5BU+tYI1H3biwTVpclcGpnn+HuvI3IGeUIR8cbBEzBFxTe30t5ujNKxzFNmjHemQWs7aLlFMKP+hNFvuaMHxqhEzcxBmZiJypvf5snZPVKNQuCoRkedMfJSFgQC14rrjEVHc2H4LNQQAteSbkRIxx4rImzmVM5JUZ2dcZo6E2Z050oTKUJbciA8zkTP0fCJsnY6K3G+aAYQjgM6rDseHiiezMF7mcCEiZmYi+4emAIBc+CPFgX2S82cPYBSkdj6JhJmJyBvboGQISO0ac4iCsT/24Y73JkbrABNX6vCe7rFUKPKZf0seERFzWOyTyD5pGQ0dV0qu53leBREzsx9mJiLyPMf5KVULyBx8WoPYt2a/FeQ5t1anzANArR+swRGw7xqlXf4gF7x6drREzJEwM9fgKqWzc6WRGvtLLlEkzOw5P86XoQDA8gGHiDksDkhE7tO9agngPZsiYudKBypDWjfkxoOruP1d0ni570uko2P70txAqvsqEetI2TcRuQ93KcNkPrOjYGaqePJ6CBCwDk06RETMNbiSuFJrzQG9whYgGeTqRxRZ4UAwAJBqy8OS53keERFXaq25sgr7JiLnQtZsvXcc13Nd16tCzMy1mIk8z3Nd13H6c36yxwu1fHLgCnKLR5sRK3iiSq6ptWatuVJrzZVUm5m5WnFbAMj0/I3fjNrMmoMwcUBfxeNZmAiLxhyPiJlDY2by3CtLVAXC2DBcparmiInIs7+zpg/qM4c4qoFVMoKt4x5XRsXV6NGWFEzXcsnlynC4UjMzl661iCCp9beYdYQckIjIK57JmkU2fUc6fGaq6k7tUioY0PhNwXE9ImIiZuKqVMm1iWpor7g9KdSr0zU4vOLhBgnhT1RY+wsl13Vdj6ozM1VlZs1ETFSNKi4absOY47mVnldBRMxchZnIc12nsjS2SNRG8w9F1/MCEYXhOVc7Vax8VvRcdTxfpFlrzdW4ksixHdfzPKqsRvdW+xAVgEy3vvLNQ5dDICJmqlrBXMOZ2KUMBMjVT0oBWLMfriTy3H96UqG9PuoQUbUQiZmCOL81LoGGr11ijujO80qG9/ZkNfbDmllzTc2aq1fkdzUYb+E1r0KHyjW01qV/WhEk/dJdioCrEjERMVX3SldbpVmaLzKx5uo1uDrV9Jyp95QERKDmC9Mlx/E88u95nkehesU3EgLy7RJVZa3ZZxWuTsUjDRIQvlGZ2X3p6o2BoZEHjx4/mZq2PSLyXNdxPSJmCui5zk+NZtv02HFdx3Ec1/WqEdck8lzHKZXsUsnOdwvUkAsu2p7nedU88ioqmZiYqlCNoV4FA8l5x4puRW13euz6367HxFWJPHfwm3P/jj4pOo7nETEzk3u6WfoQQqBSWnM3ffvQIV/MM09nHI98cnVizy3+8YwETANAbi3YrkfEzKw1h0pEnjewKhwBYPeY7XoUmImJiKl2Fapwf88ugcYzFRweM7sjLyqEJcTevEtV2SdFWdiTAQzX0UdVmLkah6iZnUAC1iujRMSVgZiZwvTcUn+HWTDnwoztVC05juO4rlO1VCrZtYvTk+8pQASbf/LPa3/f+Pfff/v7B27dHh4df5zP56fyU1OFYrFYnKlq1555ujUx3iu5nk/Xq0qVnkdepTN9tAEAfAkBAaQacy3tnT2rn3vx5W07Pz568vT3Z8/9/Oula/8O3hkZuXd/dOzRk6nC9PT0dLE4nT9hmW3LU8cp2bZtl0qO47qu53lU23Vse6ZYLBZnioUVfjqu2q7rOm6lU911XNfzPPLvuU5peLWRkFp5teh4FZ5TnBz8/bOtPbnOP4su1XSdB2+3zunasOfE1eHJokPERM6NbkD4ByAAqaxn9//2xOVKzUz05PDLOz/55rcbN++OPc4XbZdqek7h+oYUIEy0qzBTcj2K1HMdp39FeO8NTU7bJcdxHLfSI4+i9FznYuMSyP7oeVSba2utmSo917GHN1ZBOO9P2k5116vqOpUln7bvmYndGQjjuURMRMysNVOITERkX2sJlH7lvuN6rutVUlDPc13XqXQdx3Ed13UcxykNLJbAlDRs3v/J4SNHjhz54uixr06cPPn1iePHjvr84sgXR44cPrR/BSACA6nW9vaOjsWLOzoWdy5dtnz1hs1b39i5a8977+/bt/+jjw9+evjz6ocPHz782eHPukUyQr1+5c8rly9drP7rr7/8+uvF3y5d/v3SpYsXf/314sVLly7+tN0KQQgAUkKq6ikrk23KNc9rmb+gfXFnV8/ylb2r17/46o5de/bu23/g4MHPNimzbbo1Onr//r2RkeGh27dvD90ZGR19MPbw4fj4w7Gxe8NDgzcHbg4ODg0Od/tAx88jIyN3h4eHh0dG7t0fvX/v3r2Rkbt3742OjT18OF714djYg9GR4du/rzAT0ut+ujddcooP+3/Yv6WrtUFJKbu+Gsnbrue6rv3k+u5cOpWyGud1bdj3w62C48w8PNerAlUFIJXVtuPn8RnXIyKncOfgXKWsbEt75/J1W94+cOJi//Dow/GJyYmxf4+vtCDMCwC77o2Mjj189OjxxOTk5OPHExOPJiYeT04+efLk6dOnTyYfT4yP3R8eOrdUhSMg1+45ePTkmR9/On/hwq8XL13+8+q1v/v6B27fHR17+HBs7MFo5YPKsbGxhw8fjn2bWQKNn/x9/fpfV//88+rVv/66du2vv/7662rVK39c/v3SpUu/XfzleLeMYO3xH8+f/+ncTz+d//nChZ9/Pn/+/Lkffzjz3elvT506derkyRMnvjp+/Njxr44dPfrFkc8O7luZAgzXdn5kdHT0/r2RkXsjI8N3747cG/X7oOro/ft3z84JItTKY2fP/XTu3LlzP/74448/nb9w8ffLl3+/dOm33367ePG3i79cOP/TuZ/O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';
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
