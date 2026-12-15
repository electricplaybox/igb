/*
 * Rubik's Escape (10 minutes)
 *
 * A cube floats in deep space. It scrambles itself, slowly, then quickly,
 * then frantically, until every sticker is a broken, glitching mess. Then
 * the camera dives into one of its pieces, and the gamebox IS that piece:
 * its three walls are the inside of a cubie. The front wall is the piece's
 * own sticker, seen from inside. Each room has one puzzle, spread over
 * all three walls (a panel on each, the puzzle's pieces running across them).
 *
 *   solve it      the piece is fixed: zoom out, its stickers snap to flat,
 *                 clean colour with a pulse, and zoom straight back in
 *   doors         doors lead into the neighbouring pieces. Stand in a door's zone
 *                 together (more than half of you) to go through it
 *   the clock     each room has its own limit (75 seconds); run out and the
 *                 puzzle reboots, a fresh one
 *   escape        fix all 26 pieces and the cube solves itself, turning
 *                 back the way it scrambled, and you've escaped. The quicker,
 *                 the bigger the ESCAPE BONUS
 *
 * The cube is a full 3 x 3 x 3: 26 pieces you can see, 26 rooms (the core
 * in the middle is sealed). Corners have three doors, edges four, centres
 * five, in any of the six directions: LEFT, RIGHT, BACK, FRONT, UP, DOWN.
 * A room's front wall is its piece's own sticker where it has a sideways
 * one (the top and bottom centres you drop into through the ceiling or
 * floor). The puzzles are quick ones, fresh ones every room, and the clock
 * holds while each fixed piece is celebrated. No tutorial: the ten minutes
 * start and the visors are checked over the whole cube, then it scrambles.
 *
 * Input: px / pz (pz is 1 at the front wall) for the doors and the floor
 * puzzle; taps on any wall for the rest (only from within reach of the spot).
 * Drawn in three.js (lib/three/walls.js): one wall rig for the cosmos and
 * the rooms, the puzzles in 2D over the front wall.
 */
import * as THREE from '../../lib/three/three.module.min.js';
import { createWallComposer, createWallRig, environmentFromShader, canvasTexture, toScreen } from '../../lib/three/walls.js';

IGB.register('rubiks-escape', function RubiksEscape(stage, playersMeta) {

	const self = this;
	const { W, H } = IGB;
	const WIDTH = IGB.WIDTH || W * 3;
	const art = IGB.art;
	const SECONDS = 600;
	const ROOM_LIMIT = 75;        // seconds for a room's puzzle before it reboots
	const ROOMS = 26;             // the pieces you can see (the core is sealed)
	const TITLE_FONT = 'Bungee';
	const FONT = 'Lexend';
	const INK = '#07061a';
	const CYAN = '#5ff4ff';
	const MAGENTA = '#ff3df0';
	const GOLD = '#ffd21a';

	/* ---------- tuning: the cinematics ---------- */

	const OPEN_LEN = 3.4;         // the opening, out of deep space (quick: a rush in and a hit)
	const OPEN_HIT = 2.4;         // when the camera lands on the cube
	const SCRAMBLE = { slow: [3, 0.4], fast: [8, 0.15], frantic: [26, 0.04] };   // moves, seconds each (about 3.5 s in all)
	const SCRAMBLE_LEN = 6.2;
	const DIVE_LEN = 2.6;         // from the orbit into the first piece
	const ARRIVE_FRONT = 0.85;     // in through the sticker, turning round to face it
	const ARRIVE_SIDE = 0.5;      // in through a door
	const SOLVED_LEN = 2.0;       // SOLVED!, and the walls slide open like barn doors, before the zoom out
	const DOOR = [0.35, 1.55];    // when the doors slide (seconds into SOLVED)
	const OUT_LEN = 1.6;          // out through the sticker, turning to see the cube
	const PULSE_LEN = 1.4;
	const COLOUR_LEN = 2.2;       // fixed: the walls flood with the piece's colours, staying in the room        // the piece snaps to flat colour
	const IN_LEN = 0.9;          // and straight back in
	const TRAVEL_LEN = 0.9;       // through a door
	const VOTE_HOLD = 1.1;        // seconds in a door's zone, together, to go through

	/* ---------- little helpers ---------- */

	const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
	const lerp = (a, b, t) => a + (b - a) * t;
	const between = (t, a, b) => clamp((t - a) / (b - a), 0, 1);
	const easeOut = (t) => 1 - Math.pow(1 - t, 3);
	const easeIn = (t) => t * t * t;
	const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
	const rand = (a, b) => a + Math.random() * (b - a);
	const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
	const shuffle = (arr) => { for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; } return arr; };
	const hash = (n) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
	const fmt = (s) => { s = Math.max(0, Math.ceil(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };

	// the stickers, by the way their face points on the solved cube
	const FACE = {
		px: '#e8283a', nx: '#ff7a1a',    // red, orange
		py: '#f4f4f0', ny: '#ffd21a',    // white, yellow
		pz: '#16c060', nz: '#1f6bff',    // green, blue
	};
	const GLITCH = ['#ff3df0', '#5ff4ff', '#e8283a', '#ffd21a', '#16c060', '#1f6bff', '#ffffff', '#ff7a1a', '#0a0a12'];
	const dirKey = (v) => (v[0] ? (v[0] > 0 ? 'px' : 'nx') : v[1] ? (v[1] > 0 ? 'py' : 'ny') : (v[2] > 0 ? 'pz' : 'nz'));
	const slotKey = (s) => s.join(',');
	const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

	/* ---------- state ---------- */

	let count = 0;
	let scores = [];
	let latest = [];
	let phase = 'off';            // 'tutorial', 'play' or 'off'
	let t = 0;
	let rt = 0;                   // seconds of 3D (for the shaders)
	let escaped = false;
	let finishedAt = 0;           // seconds left on the clock when the cube was solved
	let rooms = {};               // by slot key
	let here = null;              // the room we're in
	let unused = [];              // the puzzles not yet given a room
	let roomState = 'off';        // 'arrive' 'puzzle' 'solved' 'out' 'pulse' 'in' 'nav' 'travel'
	let rs = 0;                   // seconds in the room state
	let travel = null;            // { dir, to }
	let vote = { dir: null, hold: 0 };
	let heldLeft = null;          // the clock, held while a piece is celebrated
	let flash = 0;                // white over everything
	let glitchFx = 0;             // glitch bars over everything
	let shake3 = 0;               // the 3D camera's shake
	let banner = null;
	let scrambled = false;
	let scrambleHistory = [];
	let finaleT = -1;             // seconds since the cube was solved, in the finale

	/* ---------- the show ---------- */

	const show = new Showtime(stage, {
		id: 'rubiks-escape',
		seconds: SECONDS,
		players: () => count,
		scores: () => scores,
		bonus: () => (escaped ? Math.round(finishedAt) * 5 : 0),
		bonusLabel: 'ESCAPE BONUS',
		music: false,
		theme: { accent: CYAN, accent2: MAGENTA, gold: GOLD, sky: ['#04021a', '#1b0d3a'], glow: 'rgba(95,244,255,0.3)' },
		rivals: ['THE SPEEDCUBERS', 'CORNER CUTTERS', 'MIDDLE LAYER', 'THE TWISTERS', 'SIX SIDES', 'SCRAMBLED EGGS', 'GOD\'S NUMBER', 'THE ALGORITHMS'],
		menu: { restart: () => restartRun(), canRestart: () => show.beat === 'play' },
		hideHud: () => show.beat !== 'visors',   // (no player score capsules, except at the visor check, where they show each player's visor: the game clock stays at the top)
	});

	show.sequence([
		{ id: 'squad', length: Infinity },
		show.beats.sting(),
		{
			id: 'opening',
			length: OPEN_LEN,
			enter() { setShot(openingShot()); },
			update(dt, bt) {
				lightK = easeInOut(between(bt, 0.3, 2.2));
				stickerDim = easeInOut(between(bt, 0.5, 2.3));
				if (show.cue(0.05)) show.fx('riser', 0.5, 1, OPEN_HIT);
				if (show.cue(OPEN_HIT - 1.1)) show.fx('whooshLong', 0.7, 0.9);
				if (show.cue(OPEN_HIT)) {
					show.fx('villainReveal', 0.8); show.fx('boom', 0.6);
					flash = 0.55; shake3 = 1;
					for (const c of cubies) c.pulse = 1;
					shock(new THREE.Vector3(), '#9fe8ff', 15);
					burst(new THREE.Vector3(), GLITCH.slice(0, 7), 90, 5);
				}
			},
			draw(ctx, bt) {
				const bar = 120 * (1 - easeInOut(between(bt, OPEN_HIT, OPEN_HIT + 0.7)));
				const a = between(bt, 0.1, 0.5) * (1 - between(bt, 1.6, 2.1));
				show.onWalls(ctx, function (c, w) {
					if (bar > 0) { c.fillStyle = '#000'; c.fillRect(0, 0, W, bar); c.fillRect(0, H - bar, W, bar); }
					if (w === 1 && a > 0) spaced(c, 'SOMEWHERE IN DEEP SPACE', W / 2, H - 200, 38, 'rgba(220,235,255,' + a + ')', 16);
				});
			},
		},
		show.beats.titleDrop({ enter() { ensureLit(); } }),
		// the ten minutes start, and the visors are checked, over the whole cube; then it breaks
		show.beats.clockIntro({ enter() { ensureLit(); } }),
		show.beats.visors(),
		{
			id: 'scramble',
			length: SCRAMBLE_LEN,
			enter() { ensureLit(); startScramble(); },
			update(dt, bt) {
				// the spin builds as the moves speed up
				const sp = SCRAMBLE.slow[0] * SCRAMBLE.slow[1], fa = sp + SCRAMBLE.fast[0] * SCRAMBLE.fast[1], fr = fa + SCRAMBLE.frantic[0] * SCRAMBLE.frantic[1];
				const g0 = 0.6 + fr - 0.8;   // the glitch takes hold in the last of the frantic turns
				cubeSpin = 0.3 + 1.6 * between(bt, sp, fr) - 1.5 * between(bt, fr + 0.6, fr + 2.5);
				orbit.distT = bt < fr + 1.2 ? 6.8 : ORBIT_D;
				for (const c of cubies) c.glitchT = between(bt, g0 + c.delay, g0 + c.delay + 0.5);
				shake3 = Math.max(shake3, 0.15 * between(bt, fa, fr) + 0.5 * between(bt, g0, g0 + 1) * (1 - between(bt, g0 + 1.4, g0 + 2.4)));
				if (bt > g0) glitchFx = Math.max(glitchFx, 0.7 * (1 - between(bt, g0 + 1.2, g0 + 2.6)));
				if (show.cue(sp + 0.1)) show.fx('charge', 0.3);
				if (show.cue(fa)) show.fx('rumble', 0.6);
				if (show.cue(g0 + 0.9)) { show.fx('villainReveal', 0.9); show.fx('alarm', 0.35); flash = 0.5; }
			},
			draw(ctx, bt) {
				const at = SCRAMBLE_LEN - 2.6;
				if (bt < at) return;
				const a = 1 - between(bt, SCRAMBLE_LEN - 0.4, SCRAMBLE_LEN);
				show.onWalls(ctx, function (c) {
					show.slam(c, 'THE CUBE IS BROKEN', W / 2, 300, 104, bt - at, { font: TITLE_FONT, exact: true, fill: MAGENTA, alpha: a });
					show.slam(c, 'FIX EVERY PIECE TO ESCAPE', W / 2, 420, 58, bt - at - 0.8, { font: TITLE_FONT, exact: true, fill: CYAN, alpha: a });
				});
			},
		},
		{
			id: 'dive',
			length: DIVE_LEN,
			enter() {
				phase = 'off';
				ensureScrambled();
				ensureLit();
				if (!here) beginRun();
				setShot(flyInShot(here, DIVE_LEN, true));
				show.fx('whooshLong', 0.6);
			},
			update(dt, bt) {
				if (show.cue(1.4)) show.fx('charge', 0.4);
				if (show.cue(DIVE_LEN - 0.25)) show.fx('whoosh', 0.7, 0.7);
			},
		},
		{
			id: 'play',
			length: Infinity,
			enter() {
				ensureScrambled();
				ensureLit();
				if (!here) beginRun();
				phase = 'play';
				enterRoom(here, 'sticker');
			},
			update(dt) {
				t += dt;
				tickRoom(dt);
				show.record(t, latest.slice(0, count));
			},
			draw(ctx) { drawBanner(ctx); },
		},
		show.beats.timeUp({ enter() { phase = 'off'; roomState = 'off'; banner = null; } }),
		{
			id: 'finale',
			length: 40,
			holdClock: true,
			done: () => (escaped ? finaleT > 4.6 : show.bt > 6.5),
			enter() { startFinale(); },
			update(dt, bt) { tickFinale(dt, bt); },
			draw(ctx, bt) { drawFinale(ctx, bt); },
		},
		// (no player scores or rankings: straight to the team's result)
		show.beats.team(),
		show.beats.board(),
		show.beats.replay(),
		show.beats.rate(),
		show.beats.end({
			enter() { IGB.complete(scoresToRewards(scores)); },
		}),
	]);

	/* ---------- the 3D: the renderer and the rig ---------- */

	const renderer = new THREE.WebGLRenderer({ antialias: false });
	renderer.toneMapping = THREE.ACESFilmicToneMapping;
	renderer.toneMappingExposure = 1.05;
	$(renderer.domElement).css({ position: 'absolute', left: 0, top: 0, width: WIDTH + 'px', height: H + 'px' }).appendTo(stage.$bg);
	let post = null;
	function resize() {
		const k = Math.min(IGB.scale * IGB.pixelRatio, IGB.maxK || 1);
		renderer.setPixelRatio(1);
		renderer.setSize(Math.round(WIDTH * k), Math.round(H * k), false);
		if (post) post.setSize();
	}
	const unlisten = IGB.onResize(resize);
	resize();

	const scene = new THREE.Scene();
	scene.background = new THREE.Color('#020108');
	post = createWallComposer(renderer, scene, { strength: 0.75, radius: 0.55, threshold: 0.92, fxaa: true });
	const wallRig = createWallRig({ near: 0.05, far: 2400 });
	const rig = wallRig.rig;
	rig.rotation.order = 'YXZ';
	scene.add(rig);
	const ORIGIN = new THREE.Vector3();
	const ROOM_O = new THREE.Vector3(0, -300, 0);   // where the rooms are built (well away from the cube)
	const IDENT = new THREE.Quaternion();

	const envTex = environmentFromShader(renderer, `
		vec3 envColor(vec3 d) {
			float up = d.y * 0.5 + 0.5;
			vec3 c = mix(vec3(0.02, 0.01, 0.06), vec3(0.10, 0.06, 0.25), up);
			c += vec3(0.3, 0.9, 1.2) * pow(max(0.0, dot(d, normalize(vec3(-0.6, 0.4, 0.5)))), 10.0) * 1.6;
			c += vec3(1.2, 0.3, 1.0) * pow(max(0.0, dot(d, normalize(vec3(0.7, 0.2, -0.4)))), 8.0) * 1.1;
			c += vec3(1.0) * pow(max(0.0, dot(d, normalize(vec3(0.3, 0.9, 0.4)))), 40.0) * 4.0;
			return c;
		}
	`);
	scene.environment = envTex;

	/* the cosmos */

	const skyU = { uTime: { value: 0 } };
	const sky = new THREE.Mesh(new THREE.SphereGeometry(1500, 64, 32), new THREE.ShaderMaterial({
		uniforms: skyU,
		side: THREE.BackSide,
		depthWrite: false,
		vertexShader: 'varying vec3 vDir; void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
		fragmentShader: `
			varying vec3 vDir; uniform float uTime;
			float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
			float noise(vec3 x) {
				vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
				return mix(mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
					mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
			}
			float fbm(vec3 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a * noise(p); p *= 2.03; a *= 0.5; } return s; }
			void main() {
				vec3 d = normalize(vDir);
				float n = fbm(d * 2.2 + vec3(0.0, 0.0, uTime * 0.01));
				float m = fbm(d * 4.5 + 7.3);
				vec3 c = vec3(0.004, 0.002, 0.016);
				c += vec3(0.26, 0.05, 0.46) * smoothstep(0.42, 0.85, n) * 0.9;
				c += vec3(0.02, 0.32, 0.5) * smoothstep(0.5, 0.9, m) * smoothstep(0.35, 0.7, n) * 0.9;
				c += vec3(0.7, 0.2, 0.45) * pow(smoothstep(0.55, 0.95, n * m * 1.6), 2.0) * 0.8;
				float band = exp(-pow(dot(d, normalize(vec3(0.3, 1.0, 0.2))) * 4.0, 2.0));
				c += vec3(0.16, 0.12, 0.26) * band * fbm(d * 8.0) * 1.2;
				vec3 g = d * 240.0; vec3 cell = floor(g); float h = hash(cell);
				if (h > 0.982) {
					vec3 cp = cell + 0.5 + (vec3(hash(cell + 1.0), hash(cell + 2.0), hash(cell + 3.0)) - 0.5) * 0.6;
					float tw = 0.7 + 0.3 * sin(uTime * 2.0 + h * 90.0);
					c += vec3(0.9, 0.95, 1.0) * smoothstep(0.35, 0.0, length(g - cp)) * tw * (h - 0.982) * 110.0;
				}
				gl_FragColor = vec4(c, 1.0);
			}
		`,
	}));
	sky.renderOrder = -10;
	sky.frustumCulled = false;
	scene.add(sky);

	// stars near enough to rush past (so a flight has some speed to it)
	const starTex = canvasTexture(64, 64, (c) => {
		const g = c.createRadialGradient(32, 32, 0, 32, 32, 32);
		g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.2, 'rgba(255,255,255,0.85)'); g.addColorStop(1, 'rgba(255,255,255,0)');
		c.fillStyle = g; c.fillRect(0, 0, 64, 64);
	});
	{
		const n = 4200, pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
		const tint = [[1, 1, 1], [0.6, 0.85, 1.4], [1.4, 0.7, 1.2], [1.2, 1.1, 0.8]];
		for (let i = 0; i < n; i++) {
			const v = new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize().multiplyScalar(13 + Math.pow(Math.random(), 1.6) * 420);
			pos.set([v.x, v.y, v.z], i * 3);
			const k = pick(tint), b = rand(0.6, 1.6);
			col.set([k[0] * b, k[1] * b, k[2] * b], i * 3);
		}
		const geo = new THREE.BufferGeometry();
		geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
		geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
		const stars = new THREE.Points(geo, new THREE.PointsMaterial({ size: 0.45, map: starTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, vertexColors: true, sizeAttenuation: true }));
		stars.frustumCulled = false;
		scene.add(stars);
	}

	scene.add(new THREE.HemisphereLight(0x8a7cff, 0x100820, 0.35));
	const keyLight = new THREE.DirectionalLight(0xffffff, 0); keyLight.position.set(4, 7, 6); scene.add(keyLight);
	const rimLight = new THREE.DirectionalLight(0x5ff4ff, 0); rimLight.position.set(-6, 2, -5); scene.add(rimLight);
	const rimLight2 = new THREE.DirectionalLight(0xff3df0, 0); rimLight2.position.set(6, -3, -4); scene.add(rimLight2);
	let lightK = 0;               // 0 dark, 1 lit (the opening brings it up)
	let stickerDim = 0;

	/* the cube */

	// The scrambled look: a hypercolour gradient, slowly flowing through space and
	// time (a function of world position, so it runs on across surfaces).
	const GLITCH_GLSL = `
		vec3 hyper(vec3 p, float t) {
			float a = sin(p.x * 1.1 + t * 0.23)
				+ sin(p.y * 1.6 - t * 0.17 + sin(p.z * 0.9 + t * 0.13) * 1.5)
				+ sin((p.x - p.z) * 0.8 + t * 0.19)
				+ 0.6 * sin(length(p.xz) * 2.2 - t * 0.29);
			float h = a * 0.18 + t * 0.03;
			vec3 c = 0.5 + 0.5 * cos(6.2831853 * (h + vec3(0.0, 0.33, 0.67)));
			return pow(c, vec3(1.4)) * 1.1;
		}
	`;
	const STICKER_VS = 'varying vec2 vUv; varying vec3 vN; varying vec3 vW; void main() { vUv = uv; vN = normalize(mat3(modelMatrix) * normal); vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }';
	const STICKER_FS = `
		uniform vec3 uColor; uniform float uGlitch, uTime, uSeed, uPulse, uDim;
		varying vec2 vUv; varying vec3 vN; varying vec3 vW;
		${GLITCH_GLSL}
		float sdRound(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
		void main() {
			vec2 p = vUv - 0.5;
			if (sdRound(p, vec2(0.5), 0.13) > 0.0) discard;
			float light = 0.7 + 0.4 * max(0.0, dot(normalize(vN), normalize(vec3(0.45, 0.8, 0.55))));
			vec3 base = uColor * light;
			base += vec3(0.16) * smoothstep(0.32, 0.0, length((p - vec2(-0.16, 0.2)) * vec2(1.0, 2.2)));
			vec3 c = mix(base, hyper(vW * 1.3 + vec3(uSeed * 0.07, uSeed * 0.05, -uSeed * 0.06), uTime) * 1.15 * light, uGlitch);
			c *= (1.0 + uPulse * 2.6) * uDim;
			gl_FragColor = vec4(c, 1.0);
		}
	`;
	function stickerMat(hex, seed) {
		return new THREE.ShaderMaterial({
			uniforms: { uColor: { value: new THREE.Color(hex) }, uGlitch: { value: 0 }, uTime: { value: 0 }, uSeed: { value: seed }, uPulse: { value: 0 }, uDim: { value: 0 } },
			vertexShader: STICKER_VS, fragmentShader: STICKER_FS,
		});
	}

	const cubeG = new THREE.Group();
	scene.add(cubeG);
	const bodyGeo = new THREE.BoxGeometry(0.97, 0.97, 0.97);
	const bodyMat = new THREE.MeshStandardMaterial({ color: 0x0a0a10, roughness: 0.26, metalness: 0.25 });
	const stickerGeo = new THREE.PlaneGeometry(0.84, 0.84);
	const cubies = [];
	for (const x of [-1, 0, 1]) for (const y of [-1, 0, 1]) for (const z of [-1, 0, 1]) {
		const g = new THREE.Group();
		g.position.set(x, y, z);
		const inner = new THREE.Group();
		g.add(inner);
		inner.add(new THREE.Mesh(bodyGeo, bodyMat));
		const c = { g, inner, home: [x, y, z], stickers: [], glitch: 0, glitchT: 0, pulse: 0, pop: 0, delay: Math.random() * 0.7, seed: Math.random() * 100 };
		for (const d of [[x, 0, 0], [0, y, 0], [0, 0, z]]) {
			if (!d[0] && !d[1] && !d[2]) continue;   // (only faces on the outside have stickers)
			const key = dirKey(d);
			const mat = stickerMat(FACE[key], c.seed + c.stickers.length * 7.1);
			const m = new THREE.Mesh(stickerGeo, mat);
			const n = new THREE.Vector3(d[0], d[1], d[2]);
			m.position.copy(n).multiplyScalar(0.494);
			m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
			inner.add(m);
			c.stickers.push({ mesh: m, mat, key, n });
		}
		cubeG.add(g);
		cubies.push(c);
	}
	let cubeYaw = 0.4, cubeSpin = 0.25, spinBoost = 0, cubeMode = 'spin';

	// the minimap: while you're inside, a little black wireframe of the 3 x 3 x 3 cube floats in
	// front of the right wall, low on its left, always the same way round (the cube as it sits
	// in space, seen from the front right and a little above), the piece you're in solid
	const miniG = new THREE.Group();
	miniG.position.copy(ROOM_O).add(new THREE.Vector3(0.95, -0.3, -0.57));
	miniG.scale.setScalar(0.064);
	{
		const D = new THREE.Vector3(7.2, 6.2, 9.6);
		const yaw = -Math.PI / 2 - Math.atan2(D.x, D.z), tilt = Math.atan2(D.y, Math.hypot(D.x, D.z));
		miniG.rotation.set(0, yaw, tilt, 'ZYX');
	}
	miniG.visible = false;
	scene.add(miniG);
	{
		const bar = new THREE.BoxGeometry(1, 1, 1), black = new THREE.MeshBasicMaterial({ color: 0x000000 }), T = 0.035;
		for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) {
			const u = a - 1.5, v = b - 1.5;
			for (const [pos, size] of [[[0, u, v], [3 + T, T, T]], [[u, 0, v], [T, 3 + T, T]], [[u, v, 0], [T, T, 3 + T]]]) {
				const m = new THREE.Mesh(bar, black);
				m.position.set(...pos); m.scale.set(...size);
				miniG.add(m);
			}
		}
	}
	const miniMark = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.9, 0.9), new THREE.MeshBasicMaterial({ color: 0xffffff }));
	miniG.add(miniMark);

	/* the cube's turns */

	const AX = ['x', 'y', 'z'];
	let moves = [];               // queued: { axis, layer, dir, dur }
	let move = null;              // turning now
	const history = [];           // every turn made, in order
	function startMove(m) {
		const pivot = new THREE.Group();
		cubeG.add(pivot);
		for (const c of cubies) if (Math.round(c.g.position.getComponent(m.axis)) === m.layer) pivot.attach(c.g);
		move = Object.assign({ t: 0, pivot }, m);
		if (m.dur > 0.5) show.fx('slide', 0.5, 0.7);
		else if (m.dur > 0.2) { show.fx('slide', 0.35, 1.2); show.fx('clockTock', 0.4); }
		else show.fx('clockTick', 0.5, 0.8 + Math.random() * 0.6);
	}
	const _m4 = new THREE.Matrix4();
	function endMove() {
		const pv = move.pivot;
		pv.rotation.set(0, 0, 0);
		pv.rotation[AX[move.axis]] = move.dir * Math.PI / 2;
		pv.updateMatrixWorld(true);
		for (const g of pv.children.slice()) {
			cubeG.attach(g);
			g.position.set(Math.round(g.position.x), Math.round(g.position.y), Math.round(g.position.z));
			_m4.makeRotationFromQuaternion(g.quaternion);
			const e = _m4.elements;
			for (let i = 0; i < 16; i++) e[i] = Math.round(e[i]);
			g.quaternion.setFromRotationMatrix(_m4);
		}
		cubeG.remove(pv);
		history.push({ axis: move.axis, layer: move.layer, dir: move.dir, dur: move.dur });
		move = null;
	}
	function stepMoves(dt) {
		let guard = 100;
		while (dt > 0 && guard-- > 0) {
			if (!move) {
				if (!moves.length) return;
				startMove(moves.shift());
			}
			const use = Math.min(dt, move.dur - move.t);
			move.t += use;
			dt -= use;
			move.pivot.rotation[AX[move.axis]] = move.dir * Math.PI / 2 * easeInOut(move.t / move.dur);
			if (move.t >= move.dur - 1e-6) endMove(); else break;
		}
	}
	function finishMoves() {
		if (move) endMove();
		while (moves.length) { const m = moves.shift(); move = Object.assign({ t: 0, pivot: new THREE.Group() }, m); cubeG.add(move.pivot); for (const c of cubies) if (Math.round(c.g.position.getComponent(m.axis)) === m.layer) move.pivot.attach(c.g); endMove(); }
	}
	function startScramble() {
		if (scrambled || moves.length || move) return;
		const list = [];
		let last = -1;
		for (const [kind, [n, dur]] of Object.entries(SCRAMBLE)) {
			for (let i = 0; i < n; i++) {
				let axis;
				do { axis = Math.floor(Math.random() * 3); } while (axis === last);
				last = axis;
				list.push({ axis, layer: pick([-1, 0, 1]), dir: Math.random() < 0.5 ? -1 : 1, dur, kind });
			}
		}
		moves = list;
		history.length = 0;
	}
	function ensureScrambled() {
		if (scrambled) return;
		startScramble();
		finishMoves();
		scrambleHistory = history.slice();
		for (const c of cubies) { c.glitchT = 1; c.glitch = 1; }
		scrambled = true;
		buildRooms();
	}
	function ensureLit() { lightK = 1; stickerDim = 1; }

	/* bursts: shock rings and flying bits */

	const ringGeo = new THREE.RingGeometry(0.93, 1, 96);
	const rings = [0, 1, 2, 3, 4].map(() => {
		const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
		m.visible = false;
		m.frustumCulled = false;
		scene.add(m);
		return { m, t: 9, life: 1, to: 6 };
	});
	function shock(pos, hex, size = 6, delay = 0) {
		return;   // (no pulses: the user asked for them gone)
		const r = rings.find((q) => q.t > q.life) || rings[0];
		r.m.position.copy(pos);
		r.m.material.color.set(hex).multiplyScalar(4);
		r.t = -delay; r.life = 1.1; r.to = size;
	}
	const BITS = 200;
	const bitMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.08, 0.08, 0.08), new THREE.MeshBasicMaterial({ color: 0xffffff }), BITS);
	bitMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
	bitMesh.frustumCulled = false;
	scene.add(bitMesh);
	const bits = Array.from({ length: BITS }, () => ({ t: 9, life: 1, p: new THREE.Vector3(), v: new THREE.Vector3(), spin: new THREE.Vector3(), r: new THREE.Euler() }));
	const _col = new THREE.Color(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _mm = new THREE.Matrix4();
	for (let i = 0; i < BITS; i++) { bitMesh.setColorAt(i, _col.set('#ffffff')); bitMesh.setMatrixAt(i, _mm.makeScale(0, 0, 0)); }
	let bitNext = 0;
	function burst(pos, hexes, n = 40, speed = 3) {
		for (let k = 0; k < n; k++) {
			const i = bitNext++ % BITS, b = bits[i];
			b.t = 0; b.life = rand(0.8, 1.8);
			b.p.copy(pos);
			b.v.set(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize().multiplyScalar(speed * rand(0.4, 1.2));
			b.spin.set(rand(-8, 8), rand(-8, 8), rand(-8, 8));
			bitMesh.setColorAt(i, _col.set(pick(hexes)).multiplyScalar(3));
		}
		bitMesh.instanceColor.needsUpdate = true;
	}

	/* the rooms: the inside of a piece, in real 3D */

	// A room is a module of real geometry: each of its six walls is a recess in black plastic
	// (rounded, lit by a light in the room's middle), its back a pane in the piece's colour
	// (the hypercolour while it's broken). A wall with a neighbour beyond it has a square hole
	// through its pane (a short tunnel to the next room's pane, back to back), closed by a
	// cover until the room is cleared. The rooms next door are built too, where they really
	// are, so you see straight into them through the holes, and walking through a door is a
	// real move into the next room.
	const RY = 0.625;    // the room's half height (each wall's camera sees exactly one opening)
	const DEPTH = 0;   // (no recesses: each room is a plain box in the gamebox's own proportions)
	const ROOM_S = 1.3;   // ...but a bigger floor than the gamebox's (the same height), so floor and ceiling show
	const WALL_T = 0.05; // half the thickness between two rooms' panes (the tunnel through a door)
	const LIP = 0, CORNER = 0.002;   // (square corners)
	const HOLE = 0.86;   // a door's size (square)
	// the doors behind you, up and down have no wall you can see, so their holes are cut into walls
	// you can: up and down at the top and foot of the front wall, back at the back edge of each
	// side wall; each a short tunnel to the next room's colour
	const PHOLE = 0.4;   // (back, at the back of each side wall; up and down only from outside, through the ceiling and floor)
	const PORTAL_SPOTS = { up: [], down: [], back: [] };   // (none: up, down and back are reached from outside, in the zoomed-out view)
	const FACES = {
		front: { v: [0, 0, -1], rot: [0, 0, 0], d0: ROOM_S, hw: ROOM_S, hh: RY },
		back: { v: [0, 0, 1], rot: [0, Math.PI, 0], d0: ROOM_S, hw: ROOM_S, hh: RY },
		left: { v: [-1, 0, 0], rot: [0, Math.PI / 2, 0], d0: ROOM_S, hw: ROOM_S, hh: RY },
		right: { v: [1, 0, 0], rot: [0, -Math.PI / 2, 0], d0: ROOM_S, hw: ROOM_S, hh: RY },
		up: { v: [0, 1, 0], rot: [Math.PI / 2, 0, 0], d0: RY, hw: ROOM_S, hh: ROOM_S },
		down: { v: [0, -1, 0], rot: [-Math.PI / 2, 0, 0], d0: RY, hw: ROOM_S, hh: ROOM_S },
	};
	// how far apart two rooms' middles are, through a face
	const pitchOf = (name) => 2 * (FACES[name].d0 + DEPTH + WALL_T);
	const roundRectPath = (p, hw, hh, r) => {
		p.moveTo(-hw + r, -hh); p.lineTo(hw - r, -hh); p.quadraticCurveTo(hw, -hh, hw, -hh + r);
		p.lineTo(hw, hh - r); p.quadraticCurveTo(hw, hh, hw - r, hh); p.lineTo(-hw + r, hh);
		p.quadraticCurveTo(-hw, hh, -hw, hh - r); p.lineTo(-hw, -hh + r); p.quadraticCurveTo(-hw, -hh, -hw + r, -hh);
		return p;
	};
	const squareHole = (s, r = 0.04) => roundRectPath(new THREE.Path(), s / 2, s / 2, r);
	function frameGeo(hw, hh) {
		const shape = new THREE.Shape();
		// (the plastic runs on past the opening, so the walls' frames close up the room's corners)
		const o = DEPTH + WALL_T + 0.05;
		shape.moveTo(-hw - o, -hh - o); shape.lineTo(hw + o, -hh - o); shape.lineTo(hw + o, hh + o); shape.lineTo(-hw - o, hh + o); shape.lineTo(-hw - o, -hh - o);
		shape.holes.push(roundRectPath(new THREE.Path(), hw - LIP, hh - LIP, CORNER));
		return new THREE.ExtrudeGeometry(shape, { depth: DEPTH, bevelEnabled: false, curveSegments: 8 });
	}
	// the cube's black seams: thin bands of plastic round every edge of a recess (where its back meets
	// its sides, and round its rim where it meets the next wall), everything else one coloured surface
	const SEAM = 0.045;   // (each side's band: a seam is two of them)
	const PANEL_R = 0.14;   // the rounding of each coloured panel's corners, inside its seams
	function seamRing(ow, oh, orr, iw, ih, ir, depth) {
		const shape = roundRectPath(new THREE.Shape(), ow, oh, orr);
		shape.holes.push(roundRectPath(new THREE.Path(), iw, ih, ir));
		return new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 8 });
	}
	const seamGeo = (hw, hh) => ({
		back: seamRing(hw + 0.01, hh + 0.01, CORNER + 0.01, hw - SEAM, hh - SEAM, PANEL_R, 0.003),
	});
	function paneGeo(hw, hh, holes) {
		const shape = roundRectPath(new THREE.Shape(), hw + 0.004, hh + 0.004, CORNER);
		for (const h of holes) { const p = squareHole(h.s); p.curves.forEach((c) => { for (const k of ['v0', 'v1', 'v2']) if (c[k]) { c[k].x += h.x; c[k].y += h.y; } }); shape.holes.push(p); }
		return new THREE.ShapeGeometry(shape, 8);
	}
	// each panel stands a little proud of its seams: a raised slab, its edges (and its doors' edges)
	// chamfered down to the wall. (ExtrudeGeometry's caps are the shape; its middle flares out by
	// RAISE_B, so the shape is inset by that, and its holes opened out by it, so the base lands just
	// inside the seams and just clear of each door.) Placed at the pane: its back half is behind it.
	const RAISE_T = 0.016, RAISE_B = 0.018;
	function raisedGeo(hw, hh, holes) {
		const w = hw - SEAM - RAISE_B - 0.006, h = hh - SEAM - RAISE_B - 0.006;
		const shape = roundRectPath(new THREE.Shape(), w, h, Math.max(0.01, PANEL_R - RAISE_B));
		for (const o of holes) { const p = squareHole(o.s + 2 * RAISE_B + 0.01, 0.04); p.curves.forEach((c) => { for (const k of ['v0', 'v1', 'v2']) if (c[k]) { c[k].x += o.x; c[k].y += o.y; } }); shape.holes.push(p); }
		return new THREE.ExtrudeGeometry(shape, { depth: 0, bevelEnabled: true, bevelThickness: RAISE_T, bevelSize: RAISE_B, bevelSegments: 1, curveSegments: 8 });
	}
	const tunnelGeos = {};
	function tunnelGeo(size, depth) {
		const key = size + ':' + depth;
		if (!tunnelGeos[key]) {
			const shape = roundRectPath(new THREE.Shape(), size / 2 + 0.05, size / 2 + 0.05, 0.05);
			shape.holes.push(squareHole(size));
			tunnelGeos[key] = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 6 });
		}
		return tunnelGeos[key];
	}
	const coverGeo = (size) => new THREE.ShapeGeometry(roundRectPath(new THREE.Shape(), size / 2 + 0.01, size / 2 + 0.01, 0.04), 6);
	const GEO = { wallSeam: seamGeo(ROOM_S, RY), flatSeam: seamGeo(ROOM_S, ROOM_S), cover: coverGeo(HOLE), pcover: coverGeo(PHOLE) };
	const PLASTIC = new THREE.MeshStandardMaterial({ color: 0x08080b, roughness: 0.55, metalness: 0, envMapIntensity: 0.35 });
	// a room's walls: real lit surfaces in the room's colour (the hypercolour while it's broken, and
	// the flood of colour as it's fixed), a standard material with the colour worked out per point
	const wallMat = () => {
		const U = { uColor: { value: new THREE.Color('#ffffff') }, uGlitch: { value: 1 }, uTime: { value: 0 }, uWipe: { value: 0 }, uDark: { value: 0 }, uRoomO: { value: new THREE.Vector3() } };
		// (and a second, for the panels' bevelled edges: the same colour, lit up brighter)
		const make = (edge) => {
		const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, metalness: 0, side: THREE.FrontSide });   // (from outside, the near walls fall away)
		m.onBeforeCompile = (sh) => {
			Object.assign(sh.uniforms, U);
			sh.vertexShader = 'varying vec3 vWP;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n\tvWP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
			sh.fragmentShader = 'uniform float uGlitch, uTime, uWipe, uDark; uniform vec3 uColor, uRoomO; varying vec3 vWP; float wipeEdge;\n' + GLITCH_GLSL + '\n' + sh.fragmentShader
				.replace('#include <color_fragment>', `#include <color_fragment>
					vec3 lp = vWP - uRoomO;
					float field = (length(lp) - 0.9) / 0.85 + 0.06 * sin(lp.x * 7.0 + lp.y * 5.0 + lp.z * 6.0);
					float gl = uGlitch * (1.0 - smoothstep(field - 0.04, field + 0.04, uWipe));
					float lum = dot(uColor, vec3(0.3, 0.55, 0.15));   // (pale colours, white most of all, toned down further so they don't bloom)
					// (the core, the black cube's lair: the same hypercolour, but deep and dark, slowly throbbing)
					vec3 hy = hyper(lp * 1.4, uTime * mix(1.0, 0.5, uDark));
					hy *= mix(0.3, 0.055 + 0.02 * sin(uTime * 1.6), uDark);
					diffuseColor.rgb = mix(uColor * mix(0.72, 0.42, smoothstep(0.55, 0.95, lum)), hy, gl);
					wipeEdge = exp(-pow((uWipe - field) * 14.0, 2.0)) * step(0.001, uWipe) * step(uWipe, 1.2);`)
				.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n\ttotalEmissiveRadiance += diffuseColor.rgb * ' + (edge ? '0.75 + vec3(0.07)' : '0.08') + ' + vec3(1.2) * wipeEdge;');
		};
		m.customProgramCacheKey = () => edge ? 'rubiks-wall-edge' : 'rubiks-wall';
		return m;
		};
		const m = make(false), e = make(true);
		return { uniforms: U, wall: m, flat: m, edge: e, dispose() { m.dispose(); e.dispose(); } };
	};
	// a door into a room that's still broken: a see-through veil of its rainbow across the opening
	const VEIL = new THREE.ShaderMaterial({
		uniforms: { uTime: { value: 0 } },
		vertexShader: 'varying vec3 vW; varying vec2 vUv; void main() { vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
		fragmentShader: 'uniform float uTime; varying vec3 vW; varying vec2 vUv;\n' + GLITCH_GLSL + '\nvoid main() { vec3 c = hyper(vW * 1.6, uTime * 1.6); float e = 1.0 - smoothstep(0.32, 0.5, max(abs(vUv.x - 0.5), abs(vUv.y - 0.5))); gl_FragColor = vec4(c * 0.85, 0.5 + 0.25 * (1.0 - e)); }',
		transparent: true, depthWrite: false, side: THREE.DoubleSide,
	});
	// the black cube (the core's boss), in 3D: 27 black pieces, hypercolour light bleeding out
	// through the seams from a glowing heart, and on its front face two glowing white eyes (no
	// pupils, no mouth). It hangs in the room in front of whichever wall it's on (bossSync)
	const bossG = new THREE.Group(), bossBody = new THREE.Group(), bossPieces = [];
	bossG.visible = false;
	bossG.add(bossBody);
	scene.add(bossG);
	{
		const heart = new THREE.ShaderMaterial({
			uniforms: VEIL.uniforms,
			vertexShader: 'varying vec3 vW; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
			fragmentShader: 'uniform float uTime; varying vec3 vW;\n' + GLITCH_GLSL + '\nvoid main() { gl_FragColor = vec4(hyper(vW * 3.0, uTime * 2.0) * 1.6, 1.0); }',
		});
		bossBody.add(new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.9, 0.9), heart));
		const pieceGeo = new THREE.BoxGeometry(0.29, 0.29, 0.29);
		for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) {
			const m = new THREE.Mesh(pieceGeo, new THREE.MeshStandardMaterial({ color: '#040406', roughness: 0.45, metalness: 0.2, envMapIntensity: 0.2, emissive: '#ffffff', emissiveIntensity: 0 }));
			m.position.set(x * 0.315, y * 0.315, z * 0.315);
			m.userData.home = m.position.clone();
			m.userData.spin = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(6);
			bossBody.add(m); bossPieces.push(m);
		}
		// the face: glowing white (over-bright, so it blooms)
		const glow = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 2.6, 2.6), toneMapped: false, side: THREE.DoubleSide });
		const eye = (sx) => {
			// an angry eye: its top slanting down toward the middle of the face
			const sh = new THREE.Shape();
			sh.moveTo(-0.11 * sx, -0.055); sh.lineTo(0.1 * sx, -0.055); sh.lineTo(0.1 * sx, 0.015); sh.lineTo(-0.11 * sx, 0.075); sh.closePath();
			const m = new THREE.Mesh(new THREE.ShapeGeometry(sh), glow);
			m.position.set(-0.19 * sx, 0.08, 0.475);
			return m;
		};
		const eyes = [eye(1), eye(-1)];
		eyes.forEach((m) => bossBody.add(m));
		Object.assign(bossG.userData, { eyes });   // (no mouth: just the eyes)
		// its hands: a black cube each, their edges glowing hypercolour, floating either side
		const handMat = new THREE.MeshStandardMaterial({ color: '#040406', roughness: 0.45, metalness: 0.2, envMapIntensity: 0.2, emissive: '#ffffff', emissiveIntensity: 0 });
		const block = (g, w, h, d, x, y, z) => {
			const geo = new THREE.BoxGeometry(w, h, d), m = new THREE.Mesh(geo, handMat);
			m.position.set(x, y, z); g.add(m);
			const e = new THREE.LineSegments(new THREE.EdgesGeometry(geo), heart); e.position.copy(m.position); g.add(e);
		};
		const hands = [-1, 1].map((sx) => {
			const g = new THREE.Group();
			block(g, 0.32, 0.32, 0.32, 0, 0, 0);   // (each fist: one black cube)
			g.userData.side = sx;
			bossG.add(g);
			return g;
		});
		bossG.userData.hands = hands;
		bossG.userData.handMat = handMat;
	}
	const _bv = new THREE.Vector3(), _bc = new THREE.Vector3(), _bA = new THREE.Vector3(), _bB = new THREE.Vector3();
	// a point in the room, d in front of the eye, that shows at (x, y) on the puzzle layer; and the
	// world size there of px pixels
	function onWall(x, y, d, out) {
		const w = clamp(Math.floor(x / W), 0, 2), camI = wallRig.cameras[w], cx = wallX(w);
		// (the puzzle layer is drawn scaled FILL about each wall's middle)
		const sx = cx + (x - cx) * FILL, sy = PB.y + (y - PB.y) * FILL;
		out.set((sx - cx) / (W / 2), -(sy - H / 2) / (H / 2), 0.5).unproject(camI);
		camI.getWorldPosition(_bc);
		out.sub(_bc).normalize().multiplyScalar(d).add(_bc);
		return 2 * d * Math.tan(THREE.MathUtils.degToRad(camI.fov / 2)) * FILL / H;   // (world units a pixel)
	}
	// the rubble: a knocked-off piece leaves the cube for the room (room-local), tumbles to the floor,
	// bounces and settles there; it stays on the floor (until it heals back into the cube)
	const rubbleG = new THREE.Group();   // (added to roomG once that exists: rubbleStep)
	const _rw = new THREE.Vector3(), _rq = new THREE.Quaternion();
	function homePiece(m) {
		const u = m.userData;
		bossBody.add(m);
		m.position.copy(u.home); m.rotation.set(0, 0, 0); m.scale.setScalar(1); m.visible = true;
		u.off = false; u.back = false; u.rest = false;
		m.material.emissiveIntensity = 0;
	}
	function knockPiece(m) {
		const u = m.userData;
		rubbleG.attach(m);   // (keeping where it is, and its size)
		u.off = true; u.rest = false; u.back = false;
		bossG.getWorldPosition(_rw); rubbleG.worldToLocal(_rw);
		const out = m.position.clone().sub(_rw); out.y = Math.max(out.y, 0); out.normalize();
		u.vel = out.multiplyScalar(1.1 + Math.random() * 0.6).add(new THREE.Vector3(0, 1.0 + Math.random() * 0.5, 0));
		u.av = new THREE.Vector3(rand(-9, 9), rand(-9, 9), rand(-9, 9));
		m.material.emissiveIntensity = 1.5;
	}
	function rubbleStep(dt) {
		if (!rubbleG.parent) roomG.add(rubbleG);
		rubbleG.visible = !!(here && here.core && cam.room);
		for (const m of rubbleG.children.slice()) {
			const u = m.userData, half = 0.145 * m.scale.x;
			m.material.emissiveIntensity = Math.max(0, m.material.emissiveIntensity - dt * 2);
			if (u.back) {
				// healed: it flies back up into its place in the cube
				u.bt = Math.min(1, u.bt + dt / 0.45);
				const k = easeInOut(u.bt);
				bossBody.localToWorld(_rw.copy(u.home)); rubbleG.worldToLocal(_rw);
				m.position.lerpVectors(u.from, _rw, k); m.position.y += Math.sin(k * Math.PI) * 0.35;
				bossBody.getWorldQuaternion(_rq); m.quaternion.slerpQuaternions(u.fromQ, _rq, k);
				m.material.emissiveIntensity = 2 * Math.sin(k * Math.PI);
				if (u.bt >= 1) homePiece(m);
				continue;
			}
			if (u.rest) continue;
			u.vel.y -= 6 * dt;
			m.position.addScaledVector(u.vel, dt);
			m.rotation.x += u.av.x * dt; m.rotation.y += u.av.y * dt; m.rotation.z += u.av.z * dt;
			// (the walls: bounce off them)
			for (const ax of ['x', 'z']) {
				const lim = ROOM_S - half;
				if (Math.abs(m.position[ax]) > lim) { m.position[ax] = Math.sign(m.position[ax]) * lim; u.vel[ax] *= -0.4; }
			}
			// (the floor: bounce, lose speed, and once slow, settle flat on a face)
			if (m.position.y < -RY + half) {
				m.position.y = -RY + half;
				if (Math.abs(u.vel.y) > 0.6) { u.vel.y *= -0.32; u.vel.x *= 0.6; u.vel.z *= 0.6; u.av.multiplyScalar(0.5); if (u.vel.y > 0.5) show.fx('tap', 0.25, 0.6 + Math.random() * 0.3); }
				else {
					u.rest = true;
					const q = (v) => Math.round(v / (Math.PI / 2)) * (Math.PI / 2);
					m.rotation.set(q(m.rotation.x), m.rotation.y, q(m.rotation.z));
				}
			}
		}
	}
	function bossSync() {
		const _dt = Math.min(0.05, Math.max(0, rt - (bossSync.last || rt))); bossSync.last = rt;
		rubbleStep(_dt);
		const st = here && here.type === 'boss' && here.p;
		bossG.visible = !!(st && cam.room && phase === 'play' && !here.solved && zoomK < 0.01 && (roomState === 'puzzle' || roomState === 'arrive'));
		if (bossG.visible) rig.updateMatrixWorld(true);
		if (!bossG.visible) return;
		const P = PUZ.boss, p = P.pos(st);
		const d = 0.9;
		let per = onWall(p.x, p.y, d, _bv);
		if (p.dash) {
			// (round the corner: along the arc between the two walls' spots, at the same distance)
			const pa = onWall(p.dash.a.x, p.dash.a.y, d, _bA), pb = onWall(p.dash.b.x, p.dash.b.y, d, _bB);
			_bA.sub(_bc); _bB.sub(_bc);
			_bv.lerpVectors(_bA, _bB, p.dash.f).normalize().multiplyScalar(d).add(_bc);
			_bv.y += Math.sin(p.dash.f * Math.PI) * 0.06;
			per = lerp(pa, pb, p.dash.f);
		}
		bossG.position.copy(_bv);
		bossG.lookAt(_bc);
		// (its size: S pixels tall on the wall)
		const size = per * P.S * 0.82;
		const appear = roomState === 'arrive' ? between(rs, arriveLen * 0.4, arriveLen) : 1;
		bossG.scale.setScalar(Math.max(0.001, size * p.k * appear * (1 + 0.08 * st.hurt)));
		// alive: it sways, and a hit jolts it; a little shaken as it darts about
		const jolt = st.hurt * 0.25 + (st.mode === 'warp' ? 0.05 : 0);
		bossBody.rotation.set(0.32 + Math.sin(rt * 1.1) * 0.12 + rand(-jolt, jolt), -0.45 + Math.sin(rt * 0.8) * 0.18 + rand(-jolt, jolt), Math.sin(rt * 1.3) * 0.05);
		const dead = st.hp <= 0 ? st.dead : 0;
		// (a new fight: every piece back, and a fresh order to knock them off in: the pieces you can
		// see first, top and sides, then the back; the front face, with its eyes, last; its middle, very last)
		if (bossSync.st !== st) {
			bossSync.st = st;
			const score = (m) => { const h = m.userData.home; return h.length() < 0.1 ? 9 : (h.z > 0.2 ? 3 : 0) + (h.y > 0.2 || Math.abs(h.x) > 0.2 ? 0 : 1) + Math.random(); };
			bossSync.order = bossPieces.slice().sort((a, b) => score(a) - score(b));
			for (const m of bossPieces) homePiece(m);
		}
		// one piece knocked off a hit (every last one when it dies); healed, the last one goes back
		const knocked = st.hp <= 0 ? bossSync.order.length : Math.max(0, Math.min(bossSync.order.length - 1, st.max - st.hp));
		bossSync.order.forEach((m, i) => {
			const u = m.userData, off = i < knocked;
			if (off && !u.off) knockPiece(m);
			else if (!off && u.off && !u.back) { u.back = true; u.bt = 0; u.from = m.position.clone(); u.fromQ = m.quaternion.clone(); }
		});
		for (const m of bossPieces) if (!m.userData.off) m.material.emissiveIntensity = st.hurt * 1.5;
		// the hands: bobbing either side, flinching when hit; drawn back, shaking, to wind up a punch;
		// the punching fist flies out at the wall (at you), then pulls back; dropping when it dies
		bossG.userData.handMat.emissiveIntensity = st.hurt * 1.5 + (st.mode === 'wind' ? 0.6 * between(st.t, 0, PUZ.boss.WIND) : 0);
		for (const h of bossG.userData.hands) {
			const sx = h.userData.side, puncher = sx === st.fist;
			const wind = st.mode === 'wind' ? easeInOut(between(st.t, 0, PUZ.boss.WIND)) : 0;
			const shut = st.mode === 'shut' ? 1 : 0;
			let x = sx * (0.92 + st.hurt * 0.15), y = -0.12 + Math.sin(rt * 2.2 + sx) * 0.06 - dead * dead * 2.5, z = 0.12;
			let rx = -0.3 + dead * 2, ry = sx * (0.3 + Math.sin(rt * 1.7) * 0.1), rz = sx * (-0.2 + st.hurt * 0.5) + dead * sx * 3;
			// winding up: both fists back and up, the punching one furthest, trembling
			x += sx * 0.15 * wind; y += 0.25 * wind; z -= (puncher ? 0.7 : 0.3) * wind;
			x += rand(-1, 1) * 0.03 * wind; y += rand(-1, 1) * 0.03 * wind;
			rx -= 0.8 * wind;
			// the punch: out at the wall, fast; then back (over the stun)
			const out = puncher ? (st.mode === 'punch' ? Math.pow(between(st.t, 0, PUZ.boss.PUNCH), 2) : st.mode === 'gloat' ? 1 - easeInOut(between(st.t, 0.15, 0.7)) : 0) : 0;
			if (out > 0) { x = lerp(x, sx * 0.25, out); y = lerp(y, 0, out); z = lerp(z, 2.6, out); rx = lerp(rx, 0, out); ry = lerp(ry, 0, out); rz = lerp(rz, 0, out); }
			y += shut * 0.1;
			h.position.set(x, y, z);
			h.rotation.set(rx, ry, rz);
			h.visible = dead < 0.9;
		}
		bossBody.children[0].visible = dead < 0.3;   // (its heart goes out as it falls apart)
		// eyes: wide open (its weak spot) or shut to glowing slits; gone as it dies
		const open = st.mode === 'open' && !dead ? Math.min(1, st.t / 0.15) : 0;
		for (const e of bossG.userData.eyes) { e.scale.y = 0.15 + 0.85 * open; e.visible = !dead; }
	}
	const roomG = new THREE.Group();
	roomG.position.copy(ROOM_O);
	roomG.visible = false;
	scene.add(roomG);
	// one room's module, its middle at offset (room-local)
	function buildModule(room, offset) {
		const g = new THREE.Group();
		g.position.copy(offset);
		const mat = wallMat();
		mat.uniforms.uColor.value.set(room.main);
		mat.uniforms.uRoomO.value.copy(ROOM_O).add(offset);
		const covers = {};   // dir: [cover meshes]
		const map = roomDirs(room.slot);
		const exits = {};
		for (const name in FACES) { const nb = neighbourOf(room.slot, map[name]); if (nb) exits[name] = nb; }
		const addCover = (dir, m) => { (covers[dir] = covers[dir] || []).push(m); };
		const sides = [];
		for (const name in FACES) {
			const f = FACES[name], flat = name === 'up' || name === 'down', fmat = flat ? mat.flat : mat.wall;
			const holes = [];
			if (exits[name]) holes.push({ x: 0, y: 0, s: HOLE, dir: name });
			for (const dir in PORTAL_SPOTS) if (exits[dir]) for (const [face, x, y] of PORTAL_SPOTS[dir]) if (face === name) holes.push({ x, y, s: PHOLE, dir, portal: true });
			const fg = new THREE.Group();
			fg.rotation.set(...f.rot);
			const sg = flat ? GEO.flatSeam : GEO.wallSeam;
			const seam = new THREE.Mesh(sg.back, PLASTIC);   // (a black band round the side: the seams between sides)
			seam.position.z = -f.d0;
			fg.add(seam);
			const pane = new THREE.Mesh(paneGeo(f.hw, f.hh, holes), fmat);
			pane.position.z = -f.d0 - DEPTH;
			fg.add(pane);
			const raised = new THREE.Mesh(raisedGeo(f.hw, f.hh, holes), [fmat, mat.edge]);   // (its face; its bevelled edges, brighter)
			pane.add(raised);
			pane.userData.raised = raised;
			for (const h of holes) {
				// the tunnel: through to the next room's pane, or (a portal) a short way to its colour
				// (it sits wholly behind the pane, its rim hidden, so a covered door can't be seen at all)
				const deep = h.portal ? 0.26 : 2 * WALL_T - 0.002;
				const tunnel = new THREE.Mesh(tunnelGeo(h.s, deep), PLASTIC);
				tunnel.position.set(h.x, h.y, -f.d0 - DEPTH - deep - 0.001);
				fg.add(tunnel);
				if (h.portal) {
					const to = exits[h.dir];
					const end = new THREE.Mesh(new THREE.PlaneGeometry(h.s + 0.02, h.s + 0.02), new THREE.MeshBasicMaterial({ color: new THREE.Color(to.solved ? to.main : '#1a1a26') }));
					end.position.set(h.x, h.y, -f.d0 - DEPTH - deep + 0.001);
					fg.add(end);
				}
				const to = exits[h.dir];
				if (!h.portal && to && !to.solved) {
					const veil = new THREE.Mesh(new THREE.PlaneGeometry(h.s, h.s), VEIL);
					veil.position.set(h.x, h.y, -f.d0 - WALL_T);
					fg.add(veil);
				}
				// the wall across a door: four strips round a square opening that grows as it opens
				const cover = new THREE.Group();
				cover.userData.s = h.s + 2 * RAISE_B + 0.03;
				for (let k = 0; k < 4; k++) cover.add(new THREE.Mesh(UNIT_PLANE, fmat));
				setOpening(cover, 0);
				cover.position.set(h.x, h.y, -f.d0 - DEPTH + RAISE_T + 0.003);
				fg.add(cover);
				addCover(h.dir, cover);
			}
			g.add(fg);
			sides.push({ name, f, flat, fg, seam, pane, holes });
		}
		const light = new THREE.PointLight(0xffffff, 1.4, 4.5, 1.2);
		g.add(light);
		roomG.add(g);
		return { g, mat, covers, room, sides, cubeK: 0 };
	}
	let modules = [];
	const UNIT_PLANE = new THREE.PlaneGeometry(1, 1);
	// a door's cover with an opening of fraction a (0 shut, 1 wide open) in its middle
	function setOpening(cover, a) {
		const S = cover.userData.s, o = S * a, t = (S - o) / 2;
		const [top, bot, lft, rgt] = cover.children;
		top.scale.set(S, t, 1); top.position.set(0, S / 2 - t / 2, 0);
		bot.scale.set(S, t, 1); bot.position.set(0, -S / 2 + t / 2, 0);
		lft.scale.set(t, Math.max(o, 0.0001), 1); lft.position.set(-S / 2 + t / 2, 0, 0);
		rgt.scale.set(t, Math.max(o, 0.0001), 1); rgt.position.set(S / 2 - t / 2, 0, 0);
		cover.visible = a < 0.999;
		cover.userData.a = a;
	}
	// a room on its way to a perfect cube (k 0 to 1): its walls rebuilt taller, so their doors stay
	// square, and its ceiling and floor carried out to meet them
	const EXPLODE = 0;   // (no exploding: the sides stay put)
	function reshape(m, k) {
		if (Math.abs(m.cubeK - k) < 0.003 && !(k === 0 && m.cubeK !== 0) && !(k === 1 && m.cubeK !== 1)) return;
		m.cubeK = k;
		const hh = lerp(RY, ROOM_S, k);
		for (const sd of m.sides) {
			// (each side flies out from the middle, so the exploded cube's sides and doors stand apart)
			const v = sd.f.v, out = (sd.flat ? hh - RY : 0) + EXPLODE * k;
			sd.fg.position.set(v[0] * out, v[1] * out, v[2] * out);
			if (sd.flat) continue;
			sd.pane.geometry.dispose();
			sd.pane.geometry = paneGeo(sd.f.hw, hh, sd.holes);
			sd.pane.userData.raised.geometry.dispose();
			sd.pane.userData.raised.geometry = raisedGeo(sd.f.hw, hh, sd.holes);
			if (sd.seam.geometry !== GEO.wallSeam.back) sd.seam.geometry.dispose();
			sd.seam.geometry = k === 0 ? GEO.wallSeam.back : seamGeo(sd.f.hw, hh).back;
		}
	}   // the room you're in first, then the rooms next door
	// every other room, very faint (seen once the camera draws back out of a cleared room)
	const ghostG = new THREE.Group();
	roomG.add(ghostG);
	const GHOST_BOX = new THREE.BoxGeometry(2 * ROOM_S, 2 * RY, 2 * ROOM_S);
	function layoutGhosts(room) {
		ghostG.children.slice().forEach((o) => { ghostG.remove(o); o.material.dispose(); });
		const map = roomDirs(room.slot);
		for (const key in rooms) {
			const r = rooms[key];
			if (r === room) continue;
			const d = [0, 1, 2].map((i) => r.slot[i] - room.slot[i]);
			const off = new THREE.Vector3();
			for (const name in FACES) { const k = dot3(map[name], d); if (k > 0) off.addScaledVector(V(FACES[name].v), k * pitchOf(name)); }
			const col = new THREE.Color(r.solved && !r.core ? r.main : '#9a98b8');
			const fill = new THREE.Mesh(GHOST_BOX, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0, depthWrite: false }));
			fill.position.copy(off);
			fill.userData.ghost = 0.045;   // (no wireframe: just a faint glassy box)
			ghostG.add(fill);
		}
	}
	function layoutRooms(room) {
		layoutGhosts(room);
		for (const m of modules) { roomG.remove(m.g); m.mat.dispose(); m.g.traverse((o) => { if (o.geometry && !Object.values(GEO).includes(o.geometry) && !Object.values(GEO.wallSeam).concat(Object.values(GEO.flatSeam)).includes(o.geometry) && !Object.values(tunnelGeos).includes(o.geometry) && o.geometry !== UNIT_PLANE) o.geometry.dispose(); if (o.material && o.material.isMeshBasicMaterial) o.material.dispose(); }); }
		modules = [buildModule(room, new THREE.Vector3())];
		const map = roomDirs(room.slot);
		for (const name in FACES) {
			const nb = neighbourOf(room.slot, map[name]);
			if (!nb) continue;
			const v = FACES[name].v, p = pitchOf(name);
			const m = buildModule(nb, new THREE.Vector3(v[0] * p, v[1] * p, v[2] * p));
			m.back = Object.keys(FACES).find((n) => dot3(FACES[n].v, v) === -1);   // (its wall facing back into this room)
			modules.push(m);
		}
	}
	// which way each of a room's faces points in the cube, for the piece at slot s: the
	// front wall faces out of the cube along z (so you look out through the sticker)
	// A room faces out through its piece's sideways sticker (along z if it has one,
	// else along x); the top and bottom centres have only an up or down one, so they
	// face along z (into a neighbour) and you drop in through the ceiling or floor.
	// E is the sticker you fly in and out through; entry, the face of the room it is.
	function roomFrame(s) {
		if (s[2]) return { F: [0, 0, s[2]], E: [0, 0, s[2]], entry: 'front' };
		if (s[0]) return { F: [s[0], 0, 0], E: [s[0], 0, 0], entry: 'front' };
		return { F: [0, 0, 1], E: [0, s[1], 0], entry: s[1] > 0 ? 'up' : 'down' };
	}
	// Every room faces the same way in the cube: you always look along -z (the way you dived in),
	// +x on your right, so the cube never turns round you as you go, and the minimap matches
	const VIEW_F = [0, 0, -1];
	function roomDirs(s) {
		const F = VIEW_F, R = [-F[2], 0, F[0]];
		return { front: F, back: F.map((v) => -v), right: R, left: R.map((v) => -v), up: [0, 1, 0], down: [0, -1, 0] };
	}
	const neighbourOf = (s, w) => {
		const n = s.map((v, k) => v + w[k]);
		return n.some((v) => Math.abs(v) > 1) ? null : rooms[slotKey(n)];   // (the core is a room too)
	};
	const slotPos = (s) => new THREE.Vector3(s[0], s[1], s[2]);
	const V = (a) => new THREE.Vector3(a[0], a[1], a[2]);

	function buildRooms() {
		rooms = {};
		for (const c of cubies) {
			const s = [0, 1, 2].map((k) => Math.round(c.g.position.getComponent(k)));
			// the core, in the very middle: a room you can walk into from any face's centre piece and
			// out to any of them. The black cube lurks here: beat it (a battle, not a puzzle) and the
			// core is a way through
			if (s.every((v) => v === 0)) {
				rooms[slotKey(s)] = { slot: s, cubie: c, colors: {}, main: '#2a2840', core: true, solved: false, type: 'boss', p: null, left: ROOM_LIMIT, limit: ROOM_LIMIT, pane: 0, visited: false };
				continue;
			}
			const colors = {};
			for (const st of c.stickers) {
				const n = st.n.clone().applyQuaternion(c.g.quaternion);
				colors[dirKey([Math.round(n.x), Math.round(n.y), Math.round(n.z)])] = FACE[st.key];
			}
			rooms[slotKey(s)] = { slot: s, cubie: c, colors, main: colors[dirKey(roomFrame(s).E)], solved: false, type: null, p: null, left: ROOM_LIMIT, limit: ROOM_LIMIT, pane: 1, visited: false };
		}
	}
	function exitsOf(room) {
		const map = roomDirs(room.slot), out = [];
		for (const name of ['left', 'right', 'back', 'front', 'up', 'down']) {
			const w = map[name];
			if (dot3(room.slot, w) > 0) continue;
			const to = neighbourOf(room.slot, w);
			if (to) out.push({ dir: name, to });
		}
		return out;
	}
	function setupRoom(room) {
		doorVis = room.solved ? 1 : 0;
		layoutRooms(room);
	}

	/* ---------- the camera ---------- */

	const cam = { room: false, pos: new THREE.Vector3(-42, 18, 96), yaw: 0, pitch: 0 };
	let shot = null;
	const setShot = (fn) => { shot = fn; };
	const look = (from, to) => { const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z; return { yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)) }; };
	const angLerp = (a, b, k) => { const d = ((((b - a + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI; return a + d * k; };
	const faceYaw = (F) => Math.atan2(-F.x, -F.z);
	const pointAt = (to) => { const l = look(cam.pos, to); cam.yaw = l.yaw; cam.pitch = l.pitch; };
	const ORBIT_D = 8.4, ORBIT_H = 2.0;
	const orbit = { yaw: 0.45, dist: ORBIT_D, height: ORBIT_H, speed: 0.07, distT: ORBIT_D, heightT: ORBIT_H };
	function orbitStep(dt) {
		orbit.dist += (orbit.distT - orbit.dist) * Math.min(1, dt * 1.4);
		orbit.height += (orbit.heightT - orbit.height) * Math.min(1, dt * 1.4);
		orbit.yaw += orbit.speed * dt;
	}
	const orbitPos = (out) => out.set(Math.sin(orbit.yaw) * orbit.dist, orbit.height, Math.cos(orbit.yaw) * orbit.dist);
	const PITCH_MAX = Math.PI / 2 - 0.02;

	// before the opening: far out, the cube a speck
	setShot(() => { cam.room = false; cam.pos.set(-42, 18, 96); pointAt(ORIGIN); });

	function idleShot() {
		return (dt) => { cam.room = false; orbitStep(dt); orbitPos(cam.pos); pointAt(ORIGIN); };
	}
	// in from deep space, rushing then settling into the orbit
	function openingShot() {
		let s = 0;
		const A = new THREE.Vector3(-42, 18, 96), B = new THREE.Vector3(40, 3, 34), end = new THREE.Vector3();
		orbit.yaw = 0.2; orbit.dist = orbit.distT = ORBIT_D; orbit.height = orbit.heightT = ORBIT_H;
		return (dt) => {
			s += dt;
			cam.room = false;
			const u = between(s, 0.05, OPEN_HIT);
			const k = 1 - Math.pow(1 - u, 2.6);
			if (s > OPEN_HIT) orbitStep(dt);
			orbitPos(end);
			const a = (1 - k) * (1 - k), b = 2 * (1 - k) * k, c = k * k;
			cam.pos.set(a * A.x + b * B.x + c * end.x, a * A.y + b * B.y + c * end.y, a * A.z + b * B.z + c * end.z);
			pointAt(ORIGIN);
		};
	}
	// the piece's frame in the world: P its middle, E the sticker we go through, F the room's front, R its right
	function frameOf(room) {
		const f = roomFrame(room.slot), F = V(f.F);
		return { P: slotPos(room.slot), E: V(f.E), F, R: new THREE.Vector3(-F.z, 0, F.x), vertical: f.E[1] !== 0 };
	}
	// from wherever the camera is, round to face the piece and in through its sticker
	function flyInShot(room, len, staged) {
		let s = 0;
		const from = { pos: cam.pos.clone(), yaw: cam.yaw, pitch: cam.pitch };
		const q0 = cubeG.quaternion.clone();
		const { P, E, F, R, vertical } = frameOf(room);
		const stageAt = P.clone().multiplyScalar(0.4).addScaledVector(E, 5.5).add(new THREE.Vector3(0, vertical ? 0 : 1.2, 0)).addScaledVector(vertical ? F : R, vertical ? 1.6 : 0.8);
		const face = P.clone().addScaledVector(E, 0.5);
		const t1 = staged ? len * 0.48 : 0;
		// the last of the approach: square on to the sticker
		const endYaw = vertical ? faceYaw(F) : faceYaw(E.clone().negate()), endPitch = vertical ? -E.y * PITCH_MAX : 0;
		return (dt) => {
			s += dt;
			cam.room = false;
			if (staged) { cubeMode = 'still'; cubeG.quaternion.copy(q0).slerp(IDENT, easeInOut(between(s, 0, t1))); }
			if (s < t1) {
				const u = easeInOut(s / t1);
				cam.pos.lerpVectors(from.pos, stageAt, u);
				const l = look(cam.pos, P);
				cam.yaw = angLerp(from.yaw, l.yaw, u);
				cam.pitch = lerp(from.pitch, l.pitch, u);
			} else {
				const u = between(s, t1, len);
				const a = staged ? stageAt : from.pos;
				cam.pos.lerpVectors(a, face, easeIn(u));
				const l = look(a, P);
				const k0 = staged ? 0 : 1;   // (from a free pose: swing round quickly first)
				const sw = easeOut(Math.min(1, u * 2.2));
				const yawA = k0 ? angLerp(from.yaw, l.yaw, sw) : l.yaw, pitA = k0 ? lerp(from.pitch, l.pitch, sw) : l.pitch;
				const sq = easeInOut(between(u, 0.45, 1));
				cam.yaw = angLerp(yawA, endYaw, sq);
				cam.pitch = lerp(pitA, endPitch, sq);
				flash = Math.max(flash, between(s, len - 0.3, len));
			}
		};
	}
	// inside: in through the sticker, turning to face the front wall
	function arriveEntryShot(face) {
		let s = 0;
		return (dt) => {
			s += dt;
			cam.room = true;
			const u = between(s, 0, ARRIVE_FRONT);
			if (face === 'front') {
				cam.pos.set(0, 0, lerp(-0.9, 0, easeOut(u)));
				cam.yaw = angLerp(Math.PI * 0.999, 0, easeInOut(u));
				cam.pitch = 0;
			} else {
				const sg = face === 'up' ? 1 : -1;
				cam.pos.set(0, sg * RY * 0.85 * (1 - easeOut(u)), 0);
				cam.yaw = 0;
				cam.pitch = -sg * PITCH_MAX * (1 - easeInOut(u));
			}
		};
	}
	// inside: in through a door (from its face, to the middle)
	function arriveSideShot(face) {
		let s = 0;
		const v = FACES[face].v, from = new THREE.Vector3(v[0] * 0.85, v[1] * RY * 0.85, v[2] * 0.85);
		return (dt) => {
			s += dt;
			cam.room = true;
			cam.pos.copy(from).multiplyScalar(1 - easeOut(between(s, 0, ARRIVE_SIDE)));
			cam.yaw = 0;
			cam.pitch = 0;
		};
	}
	function travelShot(face) {
		let s = 0;
		const v = FACES[face].v, p = pitchOf(face), to = new THREE.Vector3(v[0] * p, v[1] * p, v[2] * p);
		return (dt) => {
			s += dt;
			cam.room = true;
			cam.pos.copy(to).multiplyScalar(easeInOut(between(s, 0, TRAVEL_LEN)));
			cam.yaw = 0;
			cam.pitch = 0;
		};
	}
	// standing in the middle of the room (after walking in through a door)
	const holdShot = () => () => { cam.room = true; cam.pos.set(0, 0, 0); cam.yaw = 0; cam.pitch = 0; };
	// out through the sticker, then turning round to see the whole cube, drifting
	function outShot(room) {
		let s = 0;
		const { P, E, F, R, vertical } = frameOf(room);
		const face = P.clone().addScaledVector(E, 0.52);
		const far = P.clone().multiplyScalar(0.45).addScaledVector(E, 7.4).add(new THREE.Vector3(0, vertical ? 0 : 1.8, 0)).addScaledVector(vertical ? F : R, vertical ? 3 : 1.6);
		const aim = P.clone().multiplyScalar(0.55);
		const IN = 0.55;
		const sg = vertical ? E.y : 0;
		const startYaw = faceYaw(F), startPitch = sg * PITCH_MAX;
		let drift = 0;
		return (dt) => {
			s += dt;
			if (s < IN) {
				cam.room = true;
				if (vertical) {
					cam.pitch = sg * PITCH_MAX * easeInOut(between(s, 0, 0.3));
					cam.pos.set(0, sg * RY * 1.1 * easeIn(between(s, 0.2, IN)), 0);
				} else {
					cam.pos.set(0, 0, -1.08 * easeIn(s / IN));
					cam.pitch = 0;
				}
				cam.yaw = 0;
				flash = Math.max(flash, between(s, IN - 0.15, IN) * 0.9);
				return;
			}
			cam.room = false;
			const u = between(s, IN, OUT_LEN);
			drift += dt * 0.07;
			const p = face.clone().lerp(far, easeOut(u));
			p.sub(aim).applyAxisAngle(new THREE.Vector3(0, 1, 0), drift).add(aim);
			cam.pos.copy(p);
			const l = look(cam.pos, aim);
			const w = easeInOut(between(s, IN, IN + 0.8));
			cam.yaw = angLerp(startYaw, l.yaw, w);
			cam.pitch = lerp(startPitch, l.pitch, w);
		};
	}
	// the finale: from wherever it is to a wide orbit, quickening
	function finaleShot() {
		let s = 0;
		if (cam.room) { cam.room = false; flash = 1; orbit.yaw = 0.3; orbit.dist = ORBIT_D + 1; orbit.height = ORBIT_H; orbitPos(cam.pos); pointAt(ORIGIN); }
		orbit.yaw = Math.atan2(cam.pos.x, cam.pos.z);
		orbit.dist = Math.max(4, Math.hypot(cam.pos.x, cam.pos.z));
		orbit.height = cam.pos.y;
		orbit.distT = ORBIT_D + 0.8; orbit.heightT = ORBIT_H + 0.4;
		const y0 = cam.yaw, p0 = cam.pitch;
		return (dt) => {
			s += dt;
			cam.room = false;
			orbit.speed = 0.08 + 0.3 * between(s, 0.5, 4);
			orbitStep(dt);
			orbitPos(cam.pos);
			const l = look(cam.pos, ORIGIN), k = easeInOut(between(s, 0, 1.2));
			cam.yaw = angLerp(y0, l.yaw, k);
			cam.pitch = lerp(p0, l.pitch, k);
		};
	}
	// once a room is cleared, the camera draws back out behind and above it, to see the whole room
	// and all its doors (the near walls cut away), the other rooms faint round it
	let zoomT = 0, zoomK = 0;
	// (and as it draws back, the room grows tall into a perfect cube, the rooms round it too)
	const CUBE_Y = ROOM_S / RY;
	const cubeY = () => lerp(1, CUBE_Y, zoomK);
	const ZOOM_POS = new THREE.Vector3(0, 2.3, 3.55), ZOOM_AIM = new THREE.Vector3(0, -0.2, 0);
	const ZOOM_LOOK = look(ZOOM_POS, ZOOM_AIM);
	const _zp = new THREE.Vector3();
	function applyCam() {
		rig.position.copy(cam.pos);
		let pitch = cam.pitch, yaw = cam.yaw;
		if (cam.room && zoomK > 0) {
			rig.position.lerp(ZOOM_POS, zoomK);
			pitch = lerp(cam.pitch, ZOOM_LOOK.pitch, zoomK);
			yaw = angLerp(cam.yaw, ZOOM_LOOK.yaw, zoomK);
		}
		if (cam.room) rig.position.add(ROOM_O);
		const sh = shake3 * 0.012;
		rig.rotation.set(pitch + (sh ? rand(-sh, sh) : 0), yaw + (sh ? rand(-sh, sh) : 0), sh ? rand(-sh, sh) * 0.5 : 0, 'YXZ');
		roomG.visible = cam.room;
		bossSync();
	}

	/* ---------- the puzzles ---------- */

	// One puzzle a room, spread over all three walls: a panel on each wall, and the
	// puzzle's pieces laid out across them (a grid's columns run on from wall to wall).
	const PB = { y: H / 2, s: 500 };   // each wall's panel: the middle of its square, and its size
	const wallX = (w) => w * W + W / 2;
	const RAINBOW = ['#e8283a', '#ff7a1a', '#ffd21a', '#16c060', '#1f9bff', '#1f4bff', '#9b3dff', '#ff3db4'];
	const ECHO_COLS = [FACE.px, FACE.nx, FACE.ny, FACE.pz, FACE.nz, FACE.py];
	// where along and how far out from wall w a player is (0 at the wall)
	const along = (p, w) => (w === 0 ? p.pz : w === 1 ? p.px : 1 - p.pz);
	const away = (p, w) => (w === 0 ? p.px : w === 1 ? 1 - p.pz : 1 - p.px);

	// a grid C columns wide (a third of them on each wall) and R rows high
	function mgeom(C, R, size = PB.s) {
		const c = C / 3, cell = size / Math.max(c, R);
		return { c, cell, y0: PB.y - R * cell / 2, x0: (w) => wallX(w) - c * cell / 2 };
	}
	function mHit(x, y, C, R, size) {
		const g = mgeom(C, R, size), w = clamp(Math.floor(x / W), 0, 2);
		const col = Math.floor((x - g.x0(w)) / g.cell), row = Math.floor((y - g.y0) / g.cell);
		return col < 0 || col >= g.c || row < 0 || row >= R ? -1 : row * C + w * g.c + col;
	}
	function mPos(i, C, R, size) {
		const g = mgeom(C, R, size), r = Math.floor(i / C), gc = i % C, w = Math.floor(gc / g.c), col = gc % g.c;
		return { x: g.x0(w) + (col + 0.5) * g.cell, y: g.y0 + (r + 0.5) * g.cell, cell: g.cell, w };
	}
	// a step of a path from square a to b, if it crosses from one wall to the next: a bridge, a
	// straight band at its row's height, over the gap between the two walls' panels
	function crossing(a, b, C, R, style, out) {
		const pa = mPos(a, C, R), pb = mPos(b, C, R);
		if (pa.w === pb.w) return;
		out.push(Object.assign({ y: pa.y, wa: Math.min(pa.w, pb.w) }, style));
	}
	function mEach(C, R, fn, size) { for (let i = 0; i < C * R; i++) { const q = mPos(i, C, R, size); fn(i, q.x, q.y, q.cell, q.w); } }

	// One Line's boards: built from a 3 x 4 block on each wall, each picked from every way through
	// such a block (in at its left in one row, out at its right in another, or ending in it) that
	// misses a few scattered squares; so the blacked-out squares spread out, and a line always exists
	const OL_BW = 4;
	const ONE_LINE_BLOCKS = (() => {
		const out = [], n = 3 * OL_BW;
		const nb = (i) => { const r = Math.floor(i / OL_BW), c = i % OL_BW, o = []; if (r > 0) o.push(i - OL_BW); if (r < 2) o.push(i + OL_BW); if (c > 0) o.push(i - 1); if (c < OL_BW - 1) o.push(i + 1); return o; };
		for (let H = 0; H < (1 << n); H++) {
			const holes = [...Array(n).keys()].filter((i) => H & (1 << i));
			if (holes.length > OL_BW || holes.some((i) => nb(i).some((q) => holes.includes(q)))) continue;
			const need = n - holes.length, hs = new Set(holes);
			for (let a = 0; a < 3; a++) {
				const s = a * OL_BW;
				if (hs.has(s)) continue;
				const seen = new Set([s]), exits = new Set();
				let ends = false;
				const walk = (c) => {
					if (seen.size === need) { ends = true; if (c % OL_BW === OL_BW - 1) exits.add(Math.floor(c / OL_BW)); return; }
					for (const q of nb(c)) if (!hs.has(q) && !seen.has(q)) { seen.add(q); walk(q); seen.delete(q); }
				};
				walk(s);
				for (const b of exits) out.push({ a, b, holes });
				if (ends) out.push({ a, b: 'end', holes });
			}
		}
		return out;
	})();
	function oneLineBoard() {
		const C = 12, R = 3, NB = C / OL_BW;
		for (;;) {
			let row = Math.floor(Math.random() * R);
			const start = row * C, holes = [];
			let ok = true;
			for (let b = 0; b < NB && ok; b++) {
				const opts = ONE_LINE_BLOCKS.filter((o) => o.a === row && (b === NB - 1 ? o.b === 'end' : o.b !== 'end'));
				if (!opts.length) { ok = false; break; }
				const o = opts[Math.floor(Math.random() * opts.length)];
				for (const h of o.holes) holes.push(Math.floor(h / OL_BW) * C + OL_BW * b + (h % OL_BW));
				row = o.b;
			}
			if (!ok) continue;
			const hs = new Set(holes);
			if (holes.length < 7 || holes.length > 12) continue;
			if (holes.some((h) => h % C < C - 1 && hs.has(h + 1))) continue;   // (no two gaps touching across a block's edge)
			return { C, R, open: new Set([...Array(C * R).keys()].filter((i) => !hs.has(i))), line: [start], hot: 0 };
		}
	}
	const nbGrid = (i, C, R) => { const r = Math.floor(i / C), c = i % C, out = []; if (r > 0) out.push(i - C); if (r < R - 1) out.push(i + C); if (c > 0) out.push(i - 1); if (c < C - 1) out.push(i + 1); return out; };
	function flipCross(on, i, glow) { for (const j of [i, ...nbGrid(i, 12, 4)]) { on[j] = !on[j]; if (glow) glow[j] = 1; } }
	const slideDone = (t) => t.every((v, i) => v === (i === 8 ? 0 : i + 1));
	const rotMask = (m) => ((m << 1) | (m >> 3)) & 15;
	const BIT = { N: 1, E: 2, S: 4, W: 8 };
	const OPP = { 1: 4, 4: 1, 2: 8, 8: 2 };
	const PC = 9, PR = 3;   // the pipes: 9 columns (3 a wall), 3 rows
	function pipeWalk(r, c, seen, path) {
		path.push([r, c]); seen.add(r * PC + c);
		if (c === PC - 1 && path.length >= 11) return true;
		for (const [dr, dc] of shuffle([[0, 1], [1, 0], [-1, 0], [0, 1], [0, -1]])) {
			const nr = r + dr, nc = c + dc;
			if (nr < 0 || nr >= PR || nc < 0 || nc >= PC || seen.has(nr * PC + nc)) continue;
			if (pipeWalk(nr, nc, seen, path)) return true;
		}
		path.pop(); seen.delete(r * PC + c);
		return false;
	}
	const bitTo = (a, b) => (b[0] < a[0] ? BIT.N : b[0] > a[0] ? BIT.S : b[1] > a[1] ? BIT.E : BIT.W);
	function pipeFlow(st) {
		const lit = new Set(), start = st.r0 * PC;
		if (!(st.m[start] & BIT.W)) return lit;
		const q = [start];
		lit.add(start);
		while (q.length) {
			const i = q.shift(), r = Math.floor(i / PC), c = i % PC;
			for (const b of [1, 2, 4, 8]) {
				if (!(st.m[i] & b)) continue;
				const nr = r + (b === 1 ? -1 : b === 4 ? 1 : 0), nc = c + (b === 2 ? 1 : b === 8 ? -1 : 0);
				if (nr < 0 || nr >= PR || nc < 0 || nc >= PC) continue;
				const j = nr * PC + nc;
				if (lit.has(j) || !(st.m[j] & OPP[b])) continue;
				lit.add(j); q.push(j);
			}
		}
		return lit;
	}
	const shiftRow = (g, r, dir = 1) => { const a = g.slice(r * 3, r * 3 + 3); for (let k = 0; k < 3; k++) g[r * 3 + k] = a[(k - dir + 3) % 3]; };
	const shiftCol = (g, c, dir = 1) => { const a = [g[c], g[3 + c], g[6 + c]]; for (let k = 0; k < 3; k++) g[k * 3 + c] = a[(k - dir + 3) % 3]; };
	// the twist: on each wall a grid of squares, 3 wide and 5 high: the wall's column of three
	// stickers in the middle, a left and right arrow beside each, an up arrow above and a down arrow below
	const TW = { c: 116, get y0() { return PB.y + 30 - 2.5 * this.c; } };
	const twPos = (i) => ({ x: wallX(i % 3), y: TW.y0 + (Math.floor(i / 3) + 1.5) * TW.c, cell: TW.c });
	const shiftArrows = () => {
		const out = [], c = TW.c;
		for (let w = 0; w < 3; w++) {
			const x = wallX(w);
			out.push({ kind: 'col', n: w, dir: -1, x, y: TW.y0 + 0.5 * c });
			out.push({ kind: 'col', n: w, dir: 1, x, y: TW.y0 + 4.5 * c });
			for (let r = 0; r < 3; r++) {
				const y = TW.y0 + (r + 1.5) * c;
				out.push({ kind: 'row', n: r, dir: -1, x: x - c, y });
				out.push({ kind: 'row', n: r, dir: 1, x: x + c, y });
			}
		}
		return out;
	};
	const trackedPlayers = () => latest.slice(0, count).map((p, i) => (p ? { p, i } : null)).filter(Boolean);
	function newSpots() {
		const need = clamp(count, 1, 5), out = [];
		for (let tries = 0; out.length < need && tries < 500; tries++) {
			const s = { x: rand(0.16, 0.84), z: rand(0.16, 0.84) };
			if (out.every((o) => Math.hypot(o.x - s.x, o.z - s.z) > 0.28)) out.push(s);
		}
		return out;
	}

	// floor puzzles: a FG x FG grid over the room, inset a little from the walls (row 0 at the back)
	const FG = 5, FIN = 0.08;
	const floorCentre = (i) => ({ px: FIN + ((i % FG) + 0.5) / FG * (1 - 2 * FIN), pz: FIN + (Math.floor(i / FG) + 0.5) / FG * (1 - 2 * FIN) });
	// the cell a player stands in (with some give: they stay in their cell until well into the next)
	function floorCell(p, prev) {
		const fx = (p.px - FIN) / (1 - 2 * FIN) * FG, fz = (p.pz - FIN) / (1 - 2 * FIN) * FG;
		if (prev >= 0) { const cx = prev % FG, cz = Math.floor(prev / FG); if (Math.abs(fx - cx - 0.5) < 0.72 && Math.abs(fz - cz - 0.5) < 0.72) return prev; }
		const cx = Math.floor(fx), cz = Math.floor(fz);
		return cx < 0 || cz < 0 || cx >= FG || cz >= FG ? -1 : cz * FG + cx;
	}
	// the floor seen from each wall, a square drawn per cell, and the players on it
	function drawFloor(ctx, cell) {
		const S = 440;
		for (let w = 0; w < 3; w++) {
			const x0 = wallX(w) - S / 2, y0 = PB.y - S / 2 + 4;
			floorPlan(ctx, x0, y0, S);
			const s = S / FG * (1 - 2 * FIN) - 8;
			for (let i = 0; i < FG * FG; i++) { const c = floorCentre(i); cell(i, x0 + along(c, w) * S, y0 + away(c, w) * S, s); }
			planPlayers(ctx, x0, y0, S, w);
		}
	}
	// the floor in perspective from wall w: along (0..1 across the wall) and away (0 at the wall, the
	// far edge, 1 at the back of the room, the near edge), and a height above the floor
	function floorPersp(w) {
		const cx = wallX(w), WN = 820, HN = 1200, HY = PB.y - 950, Z = (b) => 1 + (1 - b) * 0.6;   // (gentle perspective: the far edge 1 / 1.6 of the near)
		const at = (a, b, h = 0) => { const z = Z(b); return { x: cx + (a - 0.5) * WN / z, y: HY + (HN - h * 600) / z }; };
		return {
			at,
			// (no platform: the tiles float on the wall; just which side is the wall)
			platform(ctx) {
			},
			// each player a little cube standing on the floor, in their colour
			players(ctx) {
				const list = trackedPlayers().map((q) => ({ q, a: clamp(along(q.p, w), 0, 1), b: clamp(away(q.p, w), 0, 1) })).sort((m, n) => m.b - n.b);
				for (const { q, a, b } of list) drawCube(ctx, at, a, b, PLAYER_COLORS[q.i % PLAYER_COLORS.length]);
			},
		};
	}
	// a little cube on the floor at (a, b) of a perspective view: its far side, the side facing
	// the middle, the near face and the top, each a shade of its colour
	function drawCube(ctx, at, a, b, col) {
		const e = 0.045, h = 0.12;
		const A = [a - e, b - e], B = [a + e, b - e], C = [a + e, b + e], D = [a - e, b + e];
		const P = (c, up) => at(c[0], c[1], up ? h : 0);
		const face = (pts, dark) => {
			ctx.beginPath(); pts.forEach((p, k) => (k ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.closePath();
			ctx.fillStyle = col; ctx.fill();
			if (dark) { ctx.fillStyle = 'rgba(0,0,0,' + dark + ')'; ctx.fill(); }
		};
		ctx.save();
		// its shadow
		const s0 = at(a - e * 1.3, b - e * 1.3), s1 = at(a + e * 1.3, b + e * 1.3);
		ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.beginPath(); ctx.ellipse((s0.x + s1.x) / 2, (s0.y + s1.y) / 2 + 4, Math.abs(s1.x - s0.x) / 2, Math.abs(s1.y - s0.y) / 2 + 4, 0, 0, Math.PI * 2); ctx.fill();
		if (a < 0.5) face([P(B), P(C), P(C, 1), P(B, 1)], 0.38);
		else face([P(A), P(D), P(D, 1), P(A, 1)], 0.38);
		face([P(D), P(C), P(C, 1), P(D, 1)], 0.2);
		face([P(A, 1), P(B, 1), P(C, 1), P(D, 1)], 0);
		ctx.restore();
	}
	// picture cross: a 5 x 5 grid on each wall, its numbers to the left and above
	const pcGeom = (w) => ({ cell: 66, x0: wallX(w) - 2.5 * 66 + 50, y0: PB.y - 2.5 * 66 + 60 });
	const PICS = [
		['01010', '11111', '11111', '01110', '00100'], ['00100', '00100', '11111', '00100', '00100'], ['00100', '01110', '10101', '00100', '00100'],
		['00100', '01110', '11111', '01110', '00100'], ['11111', '10001', '10101', '10001', '11111'], ['00100', '01110', '11111', '01010', '01110'],
		['10001', '01010', '00100', '01010', '10001'], ['01110', '10001', '10001', '10001', '01110'], ['11100', '11100', '11111', '00111', '00111'],
	];
	// turn the picture / jigsaw swap: one picture over all three walls, 9 x 3 pieces of 150
	const PIC_S = 450;
	function makePicture() {
		// no words or shapes: just colour, running round the room in hue and from light at the
		// top to dark at the bottom, so every piece has one place and one way up; faint stripes
		// run on from piece to piece
		const c = document.createElement('canvas');
		c.width = 1350; c.height = 450;
		const g = c.getContext('2d');
		const h0 = Math.random() * 360;
		const bg = g.createLinearGradient(0, 0, 1350, 0);
		for (let k = 0; k <= 6; k++) bg.addColorStop(k / 6, 'hsl(' + ((h0 + k * 50) % 360) + ', 90%, 52%)');
		g.fillStyle = bg; g.fillRect(0, 0, 1350, 450);
		const shade = g.createLinearGradient(0, 0, 0, 450);
		shade.addColorStop(0, 'rgba(255,255,255,0.5)'); shade.addColorStop(0.5, 'rgba(255,255,255,0)'); shade.addColorStop(1, 'rgba(0,0,0,0.55)');
		g.fillStyle = shade; g.fillRect(0, 0, 1350, 450);
		g.fillStyle = 'rgba(255,255,255,0.12)';
		for (let k = -10; k < 30; k++) { g.beginPath(); g.moveTo(k * 70, 0); g.lineTo(k * 70 + 35, 0); g.lineTo(k * 70 - 415, 450); g.lineTo(k * 70 - 450, 450); g.fill(); }
		return c;
	}

	const PUZ = {
		lights: {
			name: 'LIGHTS ON', caption: 'LIGHT UP EVERY STICKER, ON ALL THREE WALLS. A TAP FLIPS A + SHAPE',
			make() {
				let on;
				do { on = new Array(48).fill(true); for (const c of shuffle([...Array(48).keys()]).slice(0, 3 + (Math.random() < 0.5 ? 1 : 0))) flipCross(on, c); } while (on.every(Boolean));
				return { on, glow: new Array(48).fill(0) };
			},
			tap(st, x, y, who) {
				const c = mHit(x, y, 12, 4);
				if (c < 0) return;
				flipCross(st.on, c, st.glow);
				award(who, 3);
				show.fx('tap', 0.7, 0.9 + Math.random() * 0.2);
			},
			update(st, dt) { for (let i = 0; i < 48; i++) st.glow[i] = Math.max(0, st.glow[i] - dt * 3); },
			done: (st) => st.on.every(Boolean),
			draw(ctx, st, col) { mEach(12, 4, (i, x, y, s) => sticker2D(ctx, x, y, s, col, { glitch: !st.on[i], seed: i * 3.3, lit: st.glow[i] })); },
		},
		echo: {
			name: 'ECHO', caption: 'WATCH THE STICKERS LIGHT UP ROUND THE ROOM, THEN TAP THEM BACK IN ORDER',
			make() { return { round: 0, seq: this.seq(5), mode: 'show', t: -0.9, shown: 0, idx: 0, lit: new Array(6).fill(0) }; },
			seq(n) { const s = []; while (s.length < n) { const k = Math.floor(Math.random() * 6); if (k !== s[s.length - 1]) s.push(k); } return s; },
			beep(k) { show.fx('climb', 0.55, [1, 1.12, 1.26, 1.33, 1.5, 1.68][k]); },
			update(st, dt) {
				for (let i = 0; i < 6; i++) st.lit[i] = Math.max(0, st.lit[i] - dt * 2.4);
				st.t += dt;
				if (st.mode !== 'show') return;
				if (st.shown < st.seq.length && st.t >= st.shown * 0.75) { const k = st.seq[st.shown++]; st.lit[k] = 1; this.beep(k); }
				else if (st.shown >= st.seq.length && st.t >= st.shown * 0.75 + 0.1) { st.mode = 'input'; st.idx = 0; }
			},
			tap(st, x, y, who) {
				if (st.mode !== 'input') return;
				const c = mHit(x, y, 3, 2);
				if (c < 0) return;
				st.lit[c] = 1;
				if (st.seq[st.idx] === c) {
					this.beep(c);
					award(who, 4);
					if (++st.idx >= st.seq.length) {
						st.round++;
						show.fx('correct', 0.6);
						if (st.round < 1) { st.seq = this.seq(5); st.mode = 'show'; st.t = -1.1; st.shown = 0; }
						else st.mode = 'done';
					}
				} else {
					show.fx('wrong', 0.4);
					st.mode = 'show'; st.t = -1.3; st.shown = 0;
				}
			},
			done: (st) => st.round >= 1,
			draw(ctx, st) {
				const msg = st.mode === 'show' ? 'WATCH...' : st.mode === 'input' ? 'YOUR TURN' : 'DONE!';
				for (let w = 0; w < 3; w++) {
					label(ctx, msg, wallX(w), PB.y + 272, 36, st.mode === 'input' ? GOLD : 'white');
				}
				// (solid black squares; each one's colour shows only as it flashes, from nothing to full)
				mEach(3, 2, (i, x, y, s) => sticker2D(ctx, x, y, s * 0.92, ECHO_COLS[i], { lit: st.lit[i], face: st.lit[i] }));
			},
		},
		pipes: {
			name: 'POWER LINE', caption: 'TAP TO TURN THE PIPES. RUN THE SPARK ROUND ALL THREE WALLS TO THE CORE',
			make() {
				for (;;) {
					const r0 = Math.floor(Math.random() * PR), path = [];
					if (!pipeWalk(r0, 0, new Set(), path)) continue;
					const sol = new Array(PC * PR).fill(0);
					path.forEach((p, k) => {
						let m = k === 0 ? BIT.W : bitTo(p, path[k - 1]);
						m |= k === path.length - 1 ? BIT.E : bitTo(p, path[k + 1]);
						sol[p[0] * PC + p[1]] = m;
					});
					for (let i = 0; i < sol.length; i++) if (!sol[i]) sol[i] = pick([5, 10, 3, 6, 12, 9, 7, 11, 13, 14]);
					const st = { r0, r1: path[path.length - 1][0], sol, m: sol.slice(), lag: new Array(sol.length).fill(0) };
					// (scrambled: but only a few turns from solved, so it's quick)
					const onPath = new Set(path.map((p) => p[0] * PC + p[1]));
					for (let i = 0; i < sol.length; i++) {
						const n = onPath.has(i) ? (Math.random() < 0.55 ? 1 + Math.floor(Math.random() * 3) : 0) : Math.floor(Math.random() * 4);
						for (let k = 0; k < n; k++) st.m[i] = rotMask(st.m[i]);
					}
					if (!PUZ.pipes.done(st)) return st;
				}
			},
			tap(st, x, y, who) {
				const c = mHit(x, y, PC, PR);
				if (c < 0) return;
				st.m[c] = rotMask(st.m[c]);
				st.lag[c] -= Math.PI / 2;
				award(who, 2);
				show.fx('tap', 0.6, 1.2);
			},
			update(st, dt) { for (let i = 0; i < st.lag.length; i++) st.lag[i] *= Math.max(0, 1 - dt * 14); },
			bridges(st, col) {
				const lit = pipeFlow(st), out = [], cell = mgeom(PC, PR).cell;
				for (let w = 0; w < 2; w++) for (let r = 0; r < PR; r++) {
					const a = r * PC + w * 3 + 2, b = a + 1;
					if (!((st.m[a] & BIT.E) && (st.m[b] & BIT.W))) continue;
					const on = lit.has(a) && lit.has(b);
					crossing(a, b, PC, PR, { color: on ? col : '#0b0b12', width: cell * 0.2, glow: on }, out);
				}
				return out;
			},
			done(st) { const lit = pipeFlow(st), end = st.r1 * PC + PC - 1; return lit.has(end) && !!(st.m[end] & BIT.E); },
			draw(ctx, st, col) {
				const lit = pipeFlow(st), g = mgeom(PC, PR);
				const end = st.r1 * PC + PC - 1, live = lit.has(end) && (st.m[end] & BIT.E);
				mEach(PC, PR, (i, x, y, s) => {
					ctx.fillStyle = 'rgba(255,255,255,0.06)';
					tileRect(ctx, x - s / 2 + 5, y - s / 2 + 5, s - 10, s - 10); ctx.fill();
					ctx.save();
					ctx.translate(x, y); ctx.rotate(st.lag[i]);
					const on = lit.has(i);
					// black pipes, square ended, with no joint at the middle (a square fills the turn); lit, the room's colour
					const lw = s * 0.2;
					ctx.fillStyle = on ? col : '#0b0b12';
					if (on) { ctx.shadowColor = col; ctx.shadowBlur = 18; }
					ctx.beginPath();
					ctx.rect(-lw / 2, -lw / 2, lw, lw);
					for (const [b, dx, dy] of [[1, 0, -1], [2, 1, 0], [4, 0, 1], [8, -1, 0]]) if (st.m[i] & b) {
						if (dx) ctx.rect(dx > 0 ? 0 : -s / 2, -lw / 2, s / 2, lw);
						else ctx.rect(-lw / 2, dy > 0 ? 0 : -s / 2, lw, s / 2);
					}
					ctx.fill();
					ctx.restore();
				});
				// where a row runs on round the corner to the next wall: joined (both ends turned to meet),
				// its pipe runs on out of the panel (and bridges over to the next: see bridges); else arrows
				for (let w = 0; w < 2; w++) for (let r = 0; r < PR; r++) {
					const a = r * PC + w * 3 + 2, b = a + 1, on = lit.has(a) && lit.has(b) && (st.m[a] & BIT.E) && (st.m[b] & BIT.W);
					const y = g.y0 + (r + 0.5) * g.cell;
					if ((st.m[a] & BIT.E) && (st.m[b] & BIT.W)) {
						const lw = g.cell * 0.2, xa = g.x0(w) + 3 * g.cell, xb = g.x0(w + 1);
						ctx.save();
						ctx.fillStyle = on ? col : '#0b0b12';
						if (on) { ctx.shadowColor = col; ctx.shadowBlur = 18; }
						ctx.fillRect(xa, y - lw / 2, xb - xa, lw);
						ctx.restore();
						continue;
					}
					for (const [x, dir] of [[g.x0(w) + 3 * g.cell + 36, 1], [g.x0(w + 1) - 36, 1]]) {
						ctx.fillStyle = on ? col : 'rgba(255,255,255,0.3)';
						ctx.beginPath(); ctx.moveTo(x - 22 * dir, y - 30); ctx.lineTo(x + 22 * dir, y); ctx.lineTo(x - 22 * dir, y + 30); ctx.fill();
					}
				}
				const sy = g.y0 + (st.r0 + 0.5) * g.cell, ey = g.y0 + (st.r1 + 0.5) * g.cell;
				// the start and the end: a whole tile each, just off the grid, a square in its middle and a
				// pipe running from it into the grid (the start always lit; the end once the spark reaches it)
				const endTile = (x, y, dir, on, fill) => {
					const s = g.cell, lw = s * 0.2, q = s * 0.34;
					ctx.fillStyle = 'rgba(255,255,255,0.06)';
					tileRect(ctx, x - s / 2 + 5, y - s / 2 + 5, s - 10, s - 10); ctx.fill();
					ctx.save();
					if (on) { ctx.shadowColor = fill; ctx.shadowBlur = 18; }
					ctx.fillStyle = on ? fill : '#0b0b12';
					ctx.beginPath();
					ctx.rect(dir > 0 ? x : x - s / 2, y - lw / 2, s / 2, lw);
					ctx.rect(x - q / 2, y - q / 2, q, q);
					ctx.fill();
					ctx.restore();
				};
				endTile(g.x0(0) - g.cell / 2, sy, 1, true, col);
				endTile(g.x0(2) + 3.5 * g.cell, ey, -1, live, col);
			},
		},
		shift: {
			name: 'TWIST', caption: 'TURN THE ROWS (ROUND THE ROOM) AND COLUMNS TO MATCH THE PATTERN',
			make() {
				const cols = shuffle(Object.values(FACE)).slice(0, 3);
				const target = [0, 1, 2, 0, 1, 2, 0, 1, 2];   // a colour a wall
				let g;
				do { g = target.slice(); for (let k = 0; k < 3; k++) { const n = Math.floor(Math.random() * 3); if (Math.random() < 0.5) shiftRow(g, n); else shiftCol(g, n); } } while (PUZ.shift.done({ g }));
				return { g, target, cols, hot: null, hotT: 0 };
			},
			tap(st, x, y, who) {
				const a = shiftArrows().find((q) => Math.abs(q.x - x) < TW.c / 2 && Math.abs(q.y - y) < TW.c / 2);
				if (!a) return;
				const old = st.g.slice();
				if (a.kind === 'row') shiftRow(st.g, a.n, a.dir); else shiftCol(st.g, a.n, a.dir);
				// the line slides along: each sticker out one way, the next in from the other
				st.anim = { cells: a.kind === 'row' ? [a.n * 3, a.n * 3 + 1, a.n * 3 + 2] : [a.n, a.n + 3, a.n + 6], old, axis: a.kind === 'row' ? 'x' : 'y', dir: a.dir, t: 0 };
				st.hot = a; st.hotT = 1;
				award(who, 3);
				show.fx('slide', 0.45, 1.3);
			},
			update(st, dt) {
				st.hotT = Math.max(0, st.hotT - dt * 3);
				if (st.anim && (st.anim.t += dt / 0.28) >= 1) st.anim = null;
			},
			// (any colour on any wall: each wall's column just has to be one colour)
			done: (st) => !st.anim && [0, 1, 2].every((c) => st.g[c] === st.g[3 + c] && st.g[c] === st.g[6 + c]),
			draw(ctx, st) {
				const A = st.anim, e = A ? easeInOut(A.t) : 1;
				for (let i = 0; i < 9; i++) {
					const { x, y, cell: s } = twPos(i);
					if (!A || !A.cells.includes(i)) { sticker2D(ctx, x, y, s, st.cols[st.g[i]]); continue; }
					const ox = A.axis === 'x' ? A.dir * s : 0, oy = A.axis === 'y' ? A.dir * s : 0;
					ctx.save();
					ctx.beginPath(); ctx.rect(x - s / 2, y - s / 2, s, s); ctx.clip();
					sticker2D(ctx, x + ox * e, y + oy * e, s, st.cols[A.old[i]]);
					sticker2D(ctx, x - ox * (1 - e), y - oy * (1 - e), s, st.cols[st.g[i]]);
					ctx.restore();
				}
				for (const a of shiftArrows()) {
					const hot = st.hot && st.hot.kind === a.kind && st.hot.n === a.n && st.hot.dir === a.dir ? st.hotT : 0;
					sticker2D(ctx, a.x, a.y, TW.c, hot ? '#ffffff' : 'rgba(255,255,255,0.28)');
					ctx.fillStyle = hot ? INK : 'white';
					ctx.beginPath();
					if (a.kind === 'row') { const d = a.dir; ctx.moveTo(a.x - 18 * d, a.y - 26); ctx.lineTo(a.x + 22 * d, a.y); ctx.lineTo(a.x - 18 * d, a.y + 26); }
					else { const d = a.dir; ctx.moveTo(a.x - 26, a.y - 18 * d); ctx.lineTo(a.x, a.y + 22 * d); ctx.lineTo(a.x + 26, a.y - 18 * d); }
					ctx.fill();
				}
			},
		},
		pairs: {
			name: 'PAIRS', caption: 'TAP TWO STICKERS AT A TIME TO FIND EVERY MATCHING PAIR, WALL TO WALL',
			make() { return { cards: shuffle([0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5]), up: [], got: new Array(12).fill(false), wait: 0, flip: new Array(12).fill(0) }; },
			update(st, dt) {
				for (let i = 0; i < 12; i++) { const k = st.got[i] || st.up.includes(i) ? 1 : 0; const step = dt / 0.32; st.flip[i] = k > st.flip[i] ? Math.min(k, st.flip[i] + step) : Math.max(k, st.flip[i] - step); }   // (a card turns over in about a third of a second)
				if (st.wait > 0) { st.wait -= dt; if (st.wait <= 0) st.up = []; }
			},
			tap(st, x, y, who) {
				const c = mHit(x, y, 6, 2);
				if (c < 0 || st.got[c] || st.up.includes(c)) return;
				if (st.up.length >= 2) { st.up = []; st.wait = 0; }
				st.up.push(c);
				show.fx('pick', 0.5);
				if (st.up.length === 2) {
					const [a, b] = st.up;
					if (st.cards[a] === st.cards[b]) { st.got[a] = st.got[b] = true; st.up = []; award(who, 10); show.fx('correct', 0.6); }
					else { st.wait = 1.2; show.fx('wrong', 0.25); }
				}
			},
			done: (st) => st.got.every(Boolean),
			draw(ctx, st) {
				mEach(6, 2, (i, x, y, s) => {
					// turning over: squeezed edge-on at the half way, lifted a little and a touch bigger as it turns
					const f = easeInOut(st.flip[i]), sx = Math.abs(Math.cos(Math.PI * f)), up = Math.sin(Math.PI * f);
					ctx.save(); ctx.translate(x, y - up * 14); ctx.scale(Math.max(0.02, sx) * (1 + up * 0.1), 1 + up * 0.1);
					if (f < 0.5) cardBack(ctx, s * 0.92);
					else { sticker2D(ctx, 0, 0, s * 0.92, '#f4f4f0', { lit: st.got[i] ? 0.4 : 0 }); symbol(ctx, st.cards[i], 0, 0, s * 0.26); }
					ctx.restore();
				});
			},
		},
		floorlights: {
			name: 'FLOOR FLIP', caption: 'EVERY SQUARE YOU STEP ONTO FLIPS ITS LIGHT. LIGHT THE WHOLE FLOOR', floor: true, limit: 80,
			make() {
				const on = new Array(FG * FG).fill(true);
				for (const i of shuffle([...Array(FG * FG).keys()]).slice(0, 5 + Math.floor(Math.random() * 3))) on[i] = false;
				return { on, cells: {}, glow: new Array(FG * FG).fill(0) };
			},
			update(st, dt) {
				for (let i = 0; i < st.glow.length; i++) st.glow[i] = Math.max(0, st.glow[i] - dt / 0.45);   // (a tile's flip: 1 just flipped, down to 0 landed)
				for (const q of trackedPlayers()) {
					const was = st.cells[q.i] === undefined ? -2 : st.cells[q.i];
					const now = floorCell(q.p, was);
					st.cells[q.i] = now;
					if (was === -2 || now === was || now < 0) continue;
					st.on[now] = !st.on[now];
					st.glow[now] = 1;
					if (st.on[now]) award(q.i, 3);
					show.fx(st.on[now] ? 'pop' : 'tap', 0.5, st.on[now] ? 1.2 : 0.8);
				}
			},
			done: (st) => st.on.every(Boolean),
			draw(ctx, st, col) {
				// the floor in perspective, seen from each wall: light tiles and black ones, flipping over as they change
				for (let w = 0; w < 3; w++) {
					const P3 = floorPersp(w);
					P3.platform(ctx, col);
					// (the tiles mid-flip last, so they rise over their neighbours)
					const order = [...Array(FG * FG).keys()].sort((a, b) => (st.glow[a] > 0) - (st.glow[b] > 0));
					for (const i of order) {
						const c = floorCentre(i), half = (1 - 2 * FIN) / FG / 2 - 0.006;
						const ca = along({ px: c.px, pz: c.pz }, w), cb = away({ px: c.px, pz: c.pz }, w);
						const f = 1 - st.glow[i], th = Math.PI * f;          // flipping over about its across-the-wall axis
						const face = f < 0.5 ? !st.on[i] : st.on[i];
						// turning about its middle, lifted so it never dips below the floor: the far edge rises up and over
						const db = half * Math.cos(th), hf = st.glow[i] > 0 ? 2 * half * Math.sin(th) : 0;
						const pts = [P3.at(ca - half, cb - db, hf), P3.at(ca + half, cb - db, hf), P3.at(ca + half, cb + db, 0), P3.at(ca - half, cb + db, 0)];
						const shade = 0.55 + 0.45 * Math.abs(Math.cos(th));
						ctx.save();
						ctx.beginPath(); pts.forEach((p, k) => (k ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.closePath();
						if (face) { ctx.fillStyle = 'rgb(' + Math.round(244 * shade) + ',' + Math.round(242 * shade) + ',' + Math.round(236 * shade) + ')'; ctx.shadowColor = 'rgba(255,255,255,0.7)'; ctx.shadowBlur = 14; }
						else ctx.fillStyle = '#08080d';
						ctx.fill();
						ctx.shadowBlur = 0;
						ctx.restore();
					}
					P3.players(ctx);
				}
			},
		},
		glass: {
			name: 'SAFE PATH', caption: 'WATCH THE SAFE PATH LIGHT UP ON THE FLOOR, THEN WALK IT FROM THE BACK. ONE WRONG STEP AND IT STARTS AGAIN', floor: true, limit: 80,
			make() {
				let path;
				do {
					path = [Math.floor(Math.random() * FG)];
					let side = 0;
					while (Math.floor(path[path.length - 1] / FG) < FG - 1) {
						const i = path[path.length - 1], cx = i % FG;
						const opts = [i + FG];
						if (side < 2) { if (cx > 0 && !path.includes(i - 1)) opts.push(i - 1, i - 1); if (cx < FG - 1 && !path.includes(i + 1)) opts.push(i + 1, i + 1); }
						const n = pick(opts);
						side = n === i + FG ? 0 : side + 1;
						path.push(n);
					}
				} while (path.length < FG + 2);
				return { path, prog: 0, mode: 'show', t: -0.6, cells: {}, fail: 0, vis: new Array(FG * FG).fill(false), was: new Array(FG * FG).fill(false), flip: new Array(FG * FG).fill(0) };
			},
			update(st, dt) {
				st.t += dt;
				st.fail = Math.max(0, st.fail - dt * 2);
				for (let i = 0; i < st.flip.length; i++) st.flip[i] = Math.max(0, st.flip[i] - dt / 0.45);
				if (st.mode === 'show') { if (st.t > st.path.length * 0.42 + 1.2) { st.mode = 'walk'; st.prog = 0; } return; }
				for (const q of trackedPlayers()) {
					const was = st.cells[q.i] === undefined ? -2 : st.cells[q.i];
					const now = floorCell(q.p, was);
					st.cells[q.i] = now;
					if (was === -2 || now === was || now < 0) continue;
					const go = () => { st.prog++; award(q.i, 6); show.fx('climb', 0.55, 1 + st.prog * 0.06); };
					const fail = () => { st.mode = 'show'; st.t = -0.8; st.prog = 0; st.fail = 1; show.fx('wrong', 0.5); show.fx('fall', 0.4); };
					if (st.prog === 0) { if (Math.floor(now / FG) === 0) (now === st.path[0] ? go : fail)(); continue; }
					const last = st.path[st.prog - 1];
					if (now === st.path[st.prog]) go();
					else if (nbGrid(last, FG, FG).includes(now) && !st.path.slice(0, st.prog).includes(now)) fail();
				}
			},
			done: (st) => st.prog >= st.path.length,
			draw(ctx, st, col) {
				const shown = st.mode === 'show' ? Math.max(0, Math.min(st.path.length, Math.floor(st.t / 0.42) + 1)) : 0;
				// the floor in perspective from each wall, as in Floor Flip: black tiles, flipping over to
				// light up as the path is shown and walked (and back again when it's hidden)
				const half = (1 - 2 * FIN) / FG / 2 - 0.006;
				const lit = [], newest = [];
				for (let i = 0; i < FG * FG; i++) {
					const k = st.path.indexOf(i);
					lit[i] = (k >= 0 && k < shown) || (k >= 0 && k < st.prog);
					newest[i] = lit[i] && (st.mode === 'show' ? k === shown - 1 : k === st.prog - 1);
					if (lit[i] !== st.vis[i]) { st.was[i] = st.vis[i]; st.vis[i] = lit[i]; st.flip[i] = 1; }
				}
				const order = [...Array(FG * FG).keys()].sort((m, n) => (st.flip[m] > 0) - (st.flip[n] > 0));
				for (let w = 0; w < 3; w++) {
					const P3 = floorPersp(w);
					P3.platform(ctx, col);
					for (const i of order) {
						const c = floorCentre(i), ca = along(c, w), cb = away(c, w);
						const f = 1 - st.flip[i], th = Math.PI * f;
						const face = f < 0.5 ? st.was[i] : lit[i];
						const db = half * Math.cos(th), hf = st.flip[i] > 0 ? 2 * half * Math.sin(th) : 0;
						const pts = [P3.at(ca - half, cb - db, hf), P3.at(ca + half, cb - db, hf), P3.at(ca + half, cb + db, 0), P3.at(ca - half, cb + db, 0)];
						const shade = 0.55 + 0.45 * Math.abs(Math.cos(th));
						ctx.save();
						ctx.beginPath(); pts.forEach((p, j) => (j ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y))); ctx.closePath();
						if (face) { ctx.fillStyle = newest[i] && f >= 0.5 ? '#ffffff' : col; ctx.shadowColor = col; ctx.shadowBlur = 18; }
						else ctx.fillStyle = st.fail > 0 ? 'rgba(255,64,96,' + (0.15 + 0.5 * st.fail) + ')' : '#08080d';
						ctx.fill();
						ctx.shadowBlur = 0;
						if (shade < 1) { ctx.fillStyle = 'rgba(0,0,0,' + (1 - shade) + ')'; ctx.fill(); }
						ctx.restore();
					}
					P3.players(ctx);
				}
				for (let w = 0; w < 3; w++) label(ctx, st.mode === 'show' ? 'WATCH THE PATH...' : 'WALK IT!', wallX(w), PB.y - 262, 26, st.mode === 'show' ? 'white' : GOLD);
			},
		},
		flow: {
			name: 'CONNECT', caption: 'JOIN EACH PAIR OF DOTS. TAP A DOT, THEN THE SQUARES NEXT TO ITS LINE TO DRAW IT ROUND THE ROOM',
			make() {
				const C = 12, R = 4, wallOf = (i) => Math.floor((i % C) / 4);
				for (;;) {
					const used = new Set(), sol = [];
					for (let k = 0; k < 4; k++) {
						for (let a = 0; a < 60; a++) {
							const start = Math.floor(Math.random() * C * R);
							if (used.has(start)) continue;
							const p = [start], len = 4 + Math.floor(Math.random() * 6);
							while (p.length < len) {
								const n = shuffle(nbGrid(p[p.length - 1], C, R)).find((q) => !used.has(q) && !p.includes(q));
								if (n === undefined) break;
								p.push(n);
							}
							if (p.length >= 4) { p.forEach((q) => used.add(q)); sol.push(p); break; }
						}
					}
					if (sol.length === 4 && sol.filter((p) => wallOf(p[0]) !== wallOf(p[p.length - 1])).length >= 2)
						return { sol, ends: sol.map((p) => [p[0], p[p.length - 1]]), lines: sol.map(() => []), cols: [FACE.px, FACE.nz, FACE.ny, FACE.pz] };
				}
			},
			complete(st, k) { const L = st.lines[k]; return L.length > 1 && st.ends[k].includes(L[L.length - 1]) && L[L.length - 1] !== L[0]; },
			tap(st, x, y, who) {
				const c = mHit(x, y, 12, 4);
				if (c < 0) return;
				const dotK = st.ends.findIndex((e) => e.includes(c));
				// extending a line onto its own partner dot completes it
				for (let k = 0; k < 4; k++) {
					const L = st.lines[k];
					if (L.length && !this.complete(st, k) && nbGrid(L[L.length - 1], 12, 4).includes(c) && !L.includes(c) && (dotK < 0 || dotK === k)) {
						for (let j = 0; j < 4; j++) if (j !== k) { const at = st.lines[j].indexOf(c); if (at >= 0) st.lines[j] = st.lines[j].slice(0, at); }
						L.push(c);
						award(who, 2);
						show.fx(this.complete(st, k) ? 'correct' : 'tap', 0.6, 1 + L.length * 0.03);
						return;
					}
				}
				if (dotK >= 0) { st.lines[dotK] = [c]; show.fx('pick', 0.5); return; }
				for (let k = 0; k < 4; k++) { const at = st.lines[k].indexOf(c); if (at >= 0) { st.lines[k] = st.lines[k].slice(0, at + 1); show.fx('tap', 0.4, 0.8); return; } }
			},
			done(st) { for (let k = 0; k < 4; k++) if (!this.complete(st, k)) return false; return true; },
			draw(ctx, st) {
				const pos = [];
				mEach(12, 4, (i, x, y, s) => { pos[i] = [x, y, s]; ctx.fillStyle = 'rgba(255,255,255,0.06)'; tileRect(ctx, x - s / 2 + 4, y - s / 2 + 4, s - 8, s - 8); ctx.fill(); });
				st.lines.forEach((L, k) => {
					if (L.length < 2) return;
					ctx.save();
					ctx.strokeStyle = st.cols[k]; ctx.lineWidth = pos[0][2] * 0.32; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
					if (this.complete(st, k)) { ctx.shadowColor = st.cols[k]; ctx.shadowBlur = 24; }
					ctx.beginPath();
					L.forEach((i, j) => { const [x, y] = pos[i]; if (!j) ctx.moveTo(x, y); else ctx.lineTo(x, y); });   // (on round the corner too: see bridges)
					ctx.stroke();
					ctx.restore();
				});
				st.ends.forEach((e, k) => e.forEach((i) => { const [x, y, s] = pos[i], q = s * 0.56; ctx.fillStyle = st.cols[k]; ctx.fillRect(x - q / 2, y - q / 2, q, q); }));   // (the dots: squares)
			},
			bridges(st) {
				const out = [], cell = mgeom(12, 4).cell;
				st.lines.forEach((L, k) => { for (let j = 1; j < L.length; j++) crossing(L[j - 1], L[j], 12, 4, { color: st.cols[k], width: cell * 0.32, glow: this.complete(st, k) }, out); });
				return out;
			},
		},
		mirror: {
			name: 'MIRROR', caption: 'MAKE THE RIGHT WALL A MIRROR OF THE LEFT, AND THE FRONT WALL MIRROR ITSELF',
			make() {
				let on, fixed;
				do {
					on = new Array(48).fill(false); fixed = new Array(48).fill(false);
					for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) {
						on[r * 12 + c] = Math.random() < 0.45; fixed[r * 12 + c] = true;          // the left wall: the pattern
						if (c < 2) { on[r * 12 + 4 + c] = Math.random() < 0.5; fixed[r * 12 + 4 + c] = true; }   // the front's left half
					}
				} while (PUZ.mirror.done({ on }));
				return { on, fixed, glow: new Array(48).fill(0) };
			},
			tap(st, x, y, who) {
				const c = mHit(x, y, 12, 4, 440);
				if (c < 0) return;
				if (st.fixed[c]) { show.fx('wrong', 0.25); return; }
				st.on[c] = !st.on[c];
				st.glow[c] = 1;
				award(who, 2);
				show.fx('tap', 0.6, st.on[c] ? 1.2 : 0.9);
			},
			update(st, dt) { for (let i = 0; i < 48; i++) st.glow[i] = Math.max(0, st.glow[i] - dt * 3); },
			done(st) {
				for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) {
					if (st.on[r * 12 + 8 + c] !== st.on[r * 12 + (3 - c)]) return false;
					if (c >= 2 && st.on[r * 12 + 4 + c] !== st.on[r * 12 + 4 + (3 - c)]) return false;
				}
				return true;
			},
			draw(ctx, st, col) {
				mEach(12, 4, (i, x, y, s) => {
					ctx.save();
					if (st.fixed[i]) ctx.globalAlpha *= 0.85;
					sticker2D(ctx, x, y, s, col, { glitch: !st.on[i], seed: i * 2.1, lit: st.glow[i] });
					ctx.restore();
				}, 440);
				const g = mgeom(12, 4, 440);
				ctx.save(); ctx.shadowColor = CYAN; ctx.shadowBlur = 24; ctx.fillStyle = CYAN;
				ctx.fillRect(wallX(1) - 4, g.y0 - 20, 8, 4 * g.cell + 40);
				ctx.restore();
				label(ctx, 'COPY THIS ▶', wallX(0), g.y0 + 4 * g.cell + 34, 24, '#cfd6ff');
				label(ctx, '◀ MIRROR IT HERE', wallX(2), g.y0 + 4 * g.cell + 34, 24, GOLD);
				label(ctx, 'MIRROR THE LEFT HALF ▶', wallX(1), g.y0 + 4 * g.cell + 34, 24, GOLD);
			},
		},
		odd: {
			name: 'ODD ONE OUT', caption: 'ONE STICKER ON EACH WALL IS DIFFERENT FROM THE OTHER WALLS. FIND ALL THREE',
			make() { return Object.assign({ round: 0, wrong: -1, wrongT: 0 }, this.deal(0)); },
			deal(round) {
				const base = Array.from({ length: 25 }, () => pick(Object.values(FACE)));
				const odd = [0, 1, 2].map(() => Math.floor(Math.random() * 25));
				const alt = odd.map((i) => (round ? RAINBOW.find((q) => q !== base[i] && Math.random() < 0.3) || RAINBOW[2] : pick(Object.values(FACE).filter((q) => q !== base[i]))));
				return { base, odd, alt, found: [false, false, false] };
			},
			tap(st, x, y, who) {
				const c = mHit(x, y, 15, 5, 450);
				if (c < 0) return;
				const w = Math.floor((c % 15) / 5), i = Math.floor(c / 15) * 5 + (c % 5);
				if (st.found[w]) return;
				if (i === st.odd[w]) {
					st.found[w] = true;
					award(who, 10);
					show.fx('correct', 0.6);
					if (st.found.every(Boolean)) st.round = 1;
				} else { st.wrong = c; st.wrongT = 1; show.fx('wrong', 0.35); }
			},
			update(st, dt) { st.wrongT = Math.max(0, st.wrongT - dt * 2.5); },
			done: (st) => st.round >= 1,
			draw(ctx, st) {
				mEach(15, 5, (c, x, y, s) => {
					const w = Math.floor((c % 15) / 5), i = Math.floor(c / 15) * 5 + (c % 5);
					const odd = i === st.odd[w];
					sticker2D(ctx, x, y, s, odd ? st.alt[w] : st.base[i]);
					// found: a tick on it
					if (odd && st.found[w]) {
						ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
						for (const [col, lw] of [['#000000', s * 0.2], ['#ffffff', s * 0.11]]) {
							ctx.strokeStyle = col; ctx.lineWidth = lw;
							ctx.beginPath(); ctx.moveTo(x - s * 0.24, y + s * 0.02); ctx.lineTo(x - s * 0.06, y + s * 0.2); ctx.lineTo(x + s * 0.26, y - s * 0.18); ctx.stroke();
						}
						ctx.restore();
					}
					if (c === st.wrong && st.wrongT > 0) { ctx.save(); ctx.globalAlpha *= st.wrongT; ctx.fillStyle = 'rgba(255,64,96,0.7)'; tileRect(ctx, x - s * 0.45, y - s * 0.45, s * 0.9, s * 0.9); ctx.fill(); ctx.restore(); }
				}, 450);
			},
		},
		path: {
			name: 'ONE LINE', caption: 'DRAW ONE LINE THROUGH EVERY OPEN SQUARE: TAP THE SQUARE NEXT TO ITS END. TAP THE LINE TO GO BACK',
			make: () => oneLineBoard(),
			tap(st, x, y, who) {
				const c = mHit(x, y, st.C, st.R);
				if (c < 0 || !st.open.has(c)) return;
				const at = st.line.indexOf(c);
				if (at >= 0) { st.line = st.line.slice(0, at + 1); show.fx('tap', 0.4, 0.8); return; }
				if (!nbGrid(st.line[st.line.length - 1], st.C, st.R).includes(c)) { show.fx('wrong', 0.25); return; }
				st.line.push(c);
				award(who, 2);
				show.fx('tap', 0.6, 1 + st.line.length * 0.02);
			},
			done: (st) => st.line.length === st.open.size,
			draw(ctx, st, col) {
				const pos = [];
				mEach(st.C, st.R, (i, x, y, s) => {
					pos[i] = [x, y, s];
					if (!st.open.has(i)) { sticker2D(ctx, x, y, s, '#0b0b12'); return; }   // (blacked out)
					ctx.fillStyle = st.line.includes(i) ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.06)';
					tileRect(ctx, x - s / 2 + 5, y - s / 2 + 5, s - 10, s - 10); ctx.fill();
				});
				ctx.save();
				// the line: in the room's colour and glowing (like the lit pipes), square at its ends and corners
				ctx.strokeStyle = col; ctx.lineWidth = pos[0][2] * 0.22; ctx.lineCap = 'square'; ctx.lineJoin = 'miter'; ctx.shadowColor = col; ctx.shadowBlur = 18;
				ctx.beginPath();
				st.line.forEach((i, j) => { const [x, y] = pos[i]; if (!j) ctx.moveTo(x, y); else ctx.lineTo(x, y); });   // (on round the corner too: see bridges)
				ctx.stroke();
				ctx.restore();
				const [sx, sy, ss] = pos[st.line[0]];
				// the start and the line's end: squares in the line's colour, the end gently pulsing
				ctx.fillStyle = col;
				const q0 = ss * 0.42; ctx.fillRect(sx - q0 / 2, sy - q0 / 2, q0, q0);
				const [ex, ey, es] = pos[st.line[st.line.length - 1]];
				const q1 = es * (0.4 + 0.06 * Math.sin(rt * 8)); ctx.fillRect(ex - q1 / 2, ey - q1 / 2, q1, q1);
			},
			bridges(st, col) {
				const out = [], cell = mgeom(st.C, st.R).cell;
				for (let j = 1; j < st.line.length; j++) crossing(st.line[j - 1], st.line[j], st.C, st.R, { color: col, width: cell * 0.22, glow: true }, out);
				return out;
			},
		},
		picross: {
			name: 'PICTURE CROSS', caption: 'FILL SQUARES SO EVERY ROW AND COLUMN MATCHES ITS NUMBERS. A PICTURE ON EACH WALL', limit: 90,
			make() {
				const pics = shuffle(PICS.slice()).slice(0, 3).map((p) => p.join('').split('').map((ch) => ch === '1'));
				return { pics, grid: [0, 1, 2].map(() => new Array(25).fill(false)) };
			},
			tap(st, x, y, who) {
				const w = clamp(Math.floor(x / W), 0, 2), g = pcGeom(w);
				const cx = Math.floor((x - g.x0) / g.cell), cy = Math.floor((y - g.y0) / g.cell);
				if (cx < 0 || cy < 0 || cx > 4 || cy > 4) return;
				const i = cy * 5 + cx;
				st.grid[w][i] = !st.grid[w][i];
				award(who, 2);
				show.fx('tap', 0.6, st.grid[w][i] ? 1.2 : 0.85);
			},
			done: (st) => st.pics.every((p, w) => p.every((v, i) => v === st.grid[w][i])),
			draw(ctx, st, col) {
				const runs = (arr) => { const out = []; let n = 0; for (const v of arr) { if (v) n++; else if (n) { out.push(n); n = 0; } } if (n) out.push(n); return out.length ? out : [0]; };
				for (let w = 0; w < 3; w++) {
					const g = pcGeom(w), pic = st.pics[w], grid = st.grid[w];
					const solvedWall = pic.every((v, i) => v === grid[i]);
					for (let i = 0; i < 25; i++) {
						const x = g.x0 + (i % 5) * g.cell, y = g.y0 + Math.floor(i / 5) * g.cell;
						ctx.fillStyle = grid[i] ? col : 'rgba(255,255,255,0.07)';
						tileRect(ctx, x + 3, y + 3, g.cell - 6, g.cell - 6); ctx.fill();
					}
					for (let r = 0; r < 5; r++) {
						const want = runs(pic.slice(r * 5, r * 5 + 5)), have = runs(grid.slice(r * 5, r * 5 + 5));
						const ok = want.join() === have.join();
						art.text(ctx, want.join('  '), g.x0 - 18, g.y0 + (r + 0.5) * g.cell, { size: 30 / FILL, weight: 800, font: FONT, fill: '#000000', alpha: ok ? 0.35 : 1, align: 'right' });
					}
					for (let c = 0; c < 5; c++) {
						const colOf = (a) => [0, 1, 2, 3, 4].map((r) => a[r * 5 + c]);
						const want = runs(colOf(pic)), ok = want.join() === runs(colOf(grid)).join();
						want.forEach((n, j) => label(ctx, String(n), g.x0 + (c + 0.5) * g.cell, g.y0 - 20 - (want.length - 1 - j) * 32, 30 / FILL, null, { alpha: ok ? 0.35 : 1 }));
					}
					if (solvedWall) label(ctx, 'DONE!', wallX(w), PB.y + 280, 28, GOLD);
				}
			},
		},
		rotate: {
			name: 'TURN THE PICTURE', caption: 'EVERY PIECE OF THE PICTURE IS TURNED. TAP A PIECE TO TURN IT UNTIL THE PICTURE IS WHOLE',
			make() {
				const rot = new Array(27).fill(0);
				for (const i of shuffle([...Array(27).keys()]).slice(0, 13)) rot[i] = 1 + Math.floor(Math.random() * 3);
				return { pic: makePicture(), rot, a: rot.slice(), d: rot.slice() };
			},
			tap(st, x, y, who) {
				const c = mHit(x, y, 9, 3, PIC_S);
				if (c < 0) return;
				st.rot[c] = (st.rot[c] + 1) % 4; st.a[c]++;
				award(who, 2);
				show.fx('slide', 0.4, 1.6);
			},
			update(st, dt) { for (let i = 0; i < 27; i++) st.d[i] += (st.a[i] - st.d[i]) * Math.min(1, dt * 12); },
			done: (st) => st.rot.every((v) => v === 0),
			draw(ctx, st) {
				mEach(9, 3, (i, x, y, s) => {
					ctx.save(); ctx.translate(x, y); ctx.rotate(st.d[i] * Math.PI / 2);
					const sx = (i % 9) * 150, sy = Math.floor(i / 9) * 150;
					tileRect(ctx, -s / 2 + 2, -s / 2 + 2, s - 4, s - 4); ctx.clip();
					ctx.drawImage(st.pic, sx, sy, 150, 150, -s / 2 + 2, -s / 2 + 2, s - 4, s - 4);
					ctx.restore();
				}, PIC_S);
			},
		},
		swap: {
			name: 'JIGSAW SWAP', caption: 'THE PICTURE IS SHUFFLED ROUND THE ROOM. TAP TWO PIECES TO SWAP THEM',
			make() {
				const order = [...Array(27).keys()];
				let moved = 0;
				while (moved < 6) { const a = Math.floor(Math.random() * 27), b = Math.floor(Math.random() * 27); if (a === b) continue; [order[a], order[b]] = [order[b], order[a]]; moved++; }
				if (this.done({ order })) return this.make();
				const disp = order.map((src, i) => { const q = mPos(i, 9, 3, PIC_S); return { x: q.x, y: q.y }; });
				return { pic: makePicture(), order, sel: -1, disp };
			},
			tap(st, x, y, who) {
				const c = mHit(x, y, 9, 3, PIC_S);
				if (c < 0) return;
				if (st.sel < 0) { st.sel = c; show.fx('pick', 0.5); return; }
				if (st.sel !== c) {
					const a = st.sel;
					[st.order[a], st.order[c]] = [st.order[c], st.order[a]];
					award(who, 3);
					show.fx('slide', 0.5, 1.3);
				}
				st.sel = -1;
			},
			update(st, dt) {
				st.order.forEach((src, i) => { const q = mPos(i, 9, 3, PIC_S), d = st.disp[src], k = Math.min(1, dt * 10); d.x += (q.x - d.x) * k; d.y += (q.y - d.y) * k; });
			},
			// each wall must show one whole third of the picture, its pieces in place; which third goes on
			// which wall doesn't matter
			done: (st) => [0, 1, 2].every((w) => {
				const first = st.order[w * 3], sw = Math.floor((first % 9) / 3);
				for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) if (st.order[r * 9 + w * 3 + c] !== r * 9 + sw * 3 + c) return false;
				return true;
			}),
			draw(ctx, st) {
				const s = mgeom(9, 3, PIC_S).cell;
				st.order.forEach((src) => {
					const d = st.disp[src];
					ctx.save(); tileRect(ctx, d.x - s / 2 + 2, d.y - s / 2 + 2, s - 4, s - 4); ctx.clip();
					ctx.drawImage(st.pic, (src % 9) * 150, Math.floor(src / 9) * 150, 150, 150, d.x - s / 2 + 2, d.y - s / 2 + 2, s - 4, s - 4);
					ctx.restore();
				});
				if (st.sel >= 0) {
					const q = mPos(st.sel, 9, 3, PIC_S);
					ctx.save(); ctx.globalAlpha *= 0.4 + 0.15 * Math.sin(rt * 10); ctx.fillStyle = 'white';
					tileRect(ctx, q.x - s / 2 + 2, q.y - s / 2 + 2, s - 4, s - 4); ctx.fill();
					ctx.restore();
				}
			},
		},
		snapshot: {
			name: 'SNAPSHOT', caption: 'A PATTERN FLASHES ROUND THE ROOM. REMEMBER IT, THEN TAP IT BACK. THREE MISSES AND IT FLASHES AGAIN',
			make() { return Object.assign({ round: 0 }, this.deal(10)); },
			deal(n) { return { pat: new Set(shuffle([...Array(48).keys()]).slice(0, n)), found: new Set(), mode: 'show', t: -0.4, strikes: 0, wrong: -1, wrongT: 0 }; },
			update(st, dt) {
				st.t += dt;
				st.wrongT = Math.max(0, st.wrongT - dt * 2.5);
				if (st.mode === 'show' && st.t > 3) st.mode = 'input';
			},
			tap(st, x, y, who) {
				if (st.mode !== 'input') return;
				const c = mHit(x, y, 12, 4);
				if (c < 0 || st.found.has(c)) return;
				if (st.pat.has(c)) {
					st.found.add(c);
					award(who, 4);
					show.fx('pop', 0.55, 1 + st.found.size * 0.05);
					if (st.found.size === st.pat.size) { show.fx('correct', 0.6); st.round = 1; }
				} else {
					st.wrong = c; st.wrongT = 1;
					show.fx('wrong', 0.4);
					if (++st.strikes >= 3) { st.mode = 'show'; st.t = 0; st.strikes = 0; st.found = new Set(); }
				}
			},
			done: (st) => st.round >= 1,
			draw(ctx, st, col) {
				// solid black squares; the pattern flashes up on them, from nothing to bright and glowing, and
				// back to nothing; the ones you've found stay, in the room's colour
				const flashK = st.mode === 'show' ? clamp(st.t / 0.3, 0, 1) * clamp((3 - st.t) / 0.3, 0, 1) : 0;
				mEach(12, 4, (i, x, y, s) => {
					const flash = st.pat.has(i) ? flashK : 0, found = st.mode !== 'show' && st.found.has(i);
					ctx.save();
					if (flash > 0) { ctx.shadowColor = '#ffffff'; ctx.shadowBlur = 50 * flash; }
					sticker2D(ctx, x, y, s, flash > 0 ? '#ffffff' : col, { face: found ? 1 : flash });
					if (flash > 0) { ctx.shadowBlur = 0; ctx.globalAlpha *= flash * (0.35 + 0.15 * Math.sin(rt * 10)); ctx.fillStyle = col; tileRect(ctx, x - s * 0.45, y - s * 0.45, s * 0.9, s * 0.9); ctx.fill(); }
					ctx.restore();
					if (i === st.wrong && st.wrongT > 0) { ctx.save(); ctx.globalAlpha *= st.wrongT; ctx.fillStyle = 'rgba(255,64,96,0.7)'; tileRect(ctx, x - s * 0.45, y - s * 0.45, s * 0.9, s * 0.9); ctx.fill(); ctx.restore(); }
				});
			},
		},
		// the core's battle: a malevolent black cube, hypercolour light bleeding from its edges, with
		// glowing eyes and blocky fists. Hit it anywhere: each hit knocks off one of its pieces. Three
		// hits and it reels away to another wall; too slow, and it winds up and punches the wall it's
		// on, stunning everyone for a few seconds (no taps), then darts away
		boss: {
			name: 'THE BLACK CUBE', boss: true, caption: 'HIT THE BLACK CUBE TO KNOCK ITS PIECES OFF. TOO SLOW, AND IT PUNCHES THE WALL AND STUNS YOU',
			make: () => ({ hp: 14, max: 14, wall: 1, ox: 0, oy: 0, mode: 'open', t: 0, hits: 0, hurt: 0, hops: [], hop: 0, ht: 0, look: [0, 0], dead: 0, stun: 0, fist: 1, crack: null }),
			S: 270,
			WIND: 0.75, PUNCH: 0.16, STUN: 3,
			// where it is now (its middle); k, its size (always whole now). Darting from one spot to
			// the next ('warp'), a dash round a corner to the next wall gives dash: the two ends and how
			// far along, for bossSync to swing it round the room between them
			HOP: 0.2, PAUSE: 0.14,
			spot: (s) => ({ x: wallX(s.wall) + s.ox, y: 525 + s.oy }),
			pos(st) {
				if (st.mode === 'warp' && st.hops[st.hop]) {
					const h = st.hops[st.hop], a = this.spot(h.from), b = this.spot(h.to), f = easeInOut(between(st.ht, 0, this.HOP));
					const at = { x: lerp(a.x, b.x, f), y: lerp(a.y, b.y, f) - Math.sin(f * Math.PI) * 40, k: 1 };
					if (h.from.wall !== h.to.wall) at.dash = { a, b, f };
					return at;
				}
				const calm = st.mode === 'wind' || st.mode === 'punch' ? 0.2 : 1;   // (it plants itself to punch)
				const o = this.spot(st);
				return { x: o.x + Math.sin(rt * 0.9) * 40 * calm, y: o.y + Math.sin(rt * 1.7) * 18 * calm, k: 1 };
			},
			openFor: (st) => 2.6 - 1.0 * (1 - st.hp / st.max),
			tap(st, x, y, who) {
				if (st.hp <= 0) return;
				if (st.stun > 0) return;   // (stunned: nobody can do a thing)
				const p = this.pos(st);
				st.look = [clamp((x - p.x) / 400, -1, 1), clamp((y - p.y) / 300, -1, 1)];
				if (Math.abs(x - p.x) < this.S * 0.65 && Math.abs(y - p.y) < this.S * 0.65) {
					if (st.mode === 'open' || st.mode === 'wind') {
						st.hp--; st.hits++; st.hurt = 1;
						award(who, 6);
						shake3 = Math.max(shake3, 0.35);
						show.fx('bossHit', 0.55, 0.9 + Math.random() * 0.25);
						if (st.hp <= 0) { flash = 0.6; shake3 = 1; show.fx('boom', 0.7); show.fx('villainReveal', 0.6, 0.7); }
						else if (st.hits >= 3) { st.mode = 'shut'; st.t = 0; }   // (three hits, even mid wind-up: it reels away)
					} else show.fx('wrong', 0.25, 1.3);
				}
			},
			update(st, dt) {
				st.t += dt;
				st.hurt = Math.max(0, st.hurt - dt * 4);
				st.stun = Math.max(0, st.stun - dt);
				if (st.hp <= 0) { st.dead += dt; return; }
				if (st.mode === 'open' && st.t > this.openFor(st)) {
					// too slow: it winds up a punch
					st.mode = 'wind'; st.t = 0; st.fist = Math.random() < 0.5 ? -1 : 1;
					show.fx('charge', 0.5, 0.8); show.fx('villainReveal', 0.4, 1.2);
				} else if (st.mode === 'wind' && st.t > this.WIND) { st.mode = 'punch'; st.t = 0; show.fx('whoosh', 0.7, 1.3); }
				else if (st.mode === 'punch' && st.t > this.PUNCH) {
					// it hits the wall: everyone's stunned
					st.mode = 'gloat'; st.t = 0; st.stun = this.STUN;
					const p = this.pos(st);
					st.crack = { x: p.x + st.fist * 70, y: p.y, wall: st.wall, seed: Math.random() * 1000 };
					flash = 0.7; shake3 = 1.4; glitchFx = Math.max(glitchFx, 0.6);
					show.fx('boom', 0.8); show.fx('bossHit', 0.7, 0.6); show.fx('alarm', 0.3);
				} else if (st.mode === 'gloat' && st.t > this.STUN - 0.3) { this.leave(st); }
				else if (st.mode === 'shut' && st.t > 0.5) { this.leave(st); }
				else if (st.mode === 'warp') {
					// darting: each hop a quick dash, then a beat's pause, then the next
					st.ht += dt;
					if (st.ht >= this.HOP + this.PAUSE) {
						Object.assign(st, { wall: st.hops[st.hop].to.wall, ox: st.hops[st.hop].to.ox, oy: st.hops[st.hop].to.oy });
						st.hop++; st.ht = 0;
						if (st.hop >= st.hops.length) { st.mode = 'open'; st.t = 0; st.hits = 0; show.fx('charge', 0.35, 1.4); }
						else show.fx('whoosh', 0.4, 1.5 + Math.random() * 0.3);
					}
				}
				// its eyes drift back to the room
				st.look = st.look.map((v) => v * Math.max(0, 1 - dt * 1.5));
			},
			shatter(c) {
				let sd = c.seed;
				const rnd = () => ((sd = (sd * 9301 + 49297) % 233280) / 233280);
				const NR = 16, rings = [0, 70, 170, 300, 470, 680, 940, 1250, 1700];
				const ang = []; for (let i = 0; i < NR; i++) ang.push((i + 0.2 + rnd() * 0.6) / NR * Math.PI * 2);
				const pt = (i, k) => { const r = rings[k] * (k ? 0.82 + rnd() * 0.36 : 0), a = ang[i % NR] + (k ? (rnd() - 0.5) * 0.12 : 0); return [c.x + Math.cos(a) * r, c.y + Math.sin(a) * r]; };
				const grid = rings.map((_, k) => ang.map((_, i) => pt(i, k)));
				const out = [];
				for (let k = 0; k < rings.length - 1; k++) for (let i = 0; i < NR; i++) {
					const j = (i + 1) % NR;
					const pts = k === 0 ? [[c.x, c.y], grid[1][i], grid[1][j]] : [grid[k][i], grid[k + 1][i], grid[k + 1][j], grid[k][j]];
					const cx = pts.reduce((a, p) => a + p[0], 0) / pts.length, cy = pts.reduce((a, p) => a + p[1], 0) / pts.length;
					// (when it drops out: the ones at the fist first, then outwards, ring by ring, over the stun)
					const r = Math.hypot(cx - c.x, cy - c.y);
					const fall = 0.35 + (this.STUN - 1.3) * Math.min(1, Math.max(0, r / 950 + (rnd() - 0.5) * 0.08));
					out.push({ pts, cx, cy, r, tint: (0.02 + rnd() * 0.1).toFixed(3), fall, spin: (rnd() - 0.5) * 2.4, drift: (rnd() - 0.5) * 120 });
				}
				return out;
			},
			leave(st) {
				// two or three quick dashes, each to a new spot on its wall or round the corner to the
				// next (left and right are both next to the front, not to each other), ending up on
				// another wall than it started on
				const start = st.wall, n = 2 + Math.floor(Math.random() * 2);
				let cur = { wall: st.wall, ox: st.ox, oy: st.oy };
				const next = (w) => (w === 1 ? (Math.random() < 0.5 ? 0 : 2) : 1);
				st.hops = [];
				for (let i = 0; i < n; i++) {
					const last = i === n - 1;
					const wall = last && cur.wall === start ? next(cur.wall) : !last && Math.random() < 0.5 ? cur.wall : next(cur.wall);
					const to = { wall, ox: (Math.random() * 2 - 1) * 300, oy: (Math.random() * 2 - 1) * 110 };
					st.hops.push({ from: cur, to });
					cur = to;
				}
				st.mode = 'warp'; st.t = 0; st.hop = 0; st.ht = 0;
				show.fx('whoosh', 0.45, 1.5); show.fx('villainReveal', 0.3, 1.4);
			},
			done: (st) => st.hp <= 0 && st.dead > 1.2,
			// (no health bar: each hit knocks one of its pieces off; the cube and its fists are 3D, bossSync.
			// Here only the punch: the wall it hit, cracked, and everyone STUNNED for a moment)
			draw() {},
			// (over each whole wall, not just its puzzle's opening)
			overlay(ctx, st) {
				const c = st.crack, k = st.stun / this.STUN;
				if (!c || k <= 0) return;
				// the crack: the whole wall it hit shatters into facets, each with a bevelled edge (lit
				// on the side facing up-left, shadowed opposite), spreading out from the fist, fading as
				// the stun wears off
				if (!c.facets) c.facets = this.shatter(c);
				const age = this.STUN - st.stun;
				ctx.save();
				ctx.beginPath(); ctx.rect(c.wall * W, 0, W, H); ctx.clip();
				ctx.lineJoin = 'round';
				for (const f of c.facets) {
					if (age * 4200 < f.r) continue;   // (the break races out from the fist)
					// one by one, as the stun runs down, each facet drops away: falling, turning, fading
					const ft = age - f.fall;
					if (ft > 0.9) continue;
					ctx.save();
					if (ft > 0) {
						ctx.globalAlpha *= 1 - ft / 0.9;
						ctx.translate(f.cx + f.drift * ft, f.cy + 60 * ft + 900 * ft * ft);
						ctx.rotate(f.spin * ft);
						ctx.translate(-f.cx, -f.cy);
					}
					const P = f.pts, n = P.length, cx = f.cx, cy = f.cy;
					ctx.beginPath(); P.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath();
					ctx.fillStyle = 'rgba(255,255,255,' + f.tint + ')'; ctx.fill();
					// the bevel: a band round the inside of each edge, shaded by which way it faces
					const B = 9;
					const inn = P.map(([x, y]) => { const dx = cx - x, dy = cy - y, d = Math.hypot(dx, dy) || 1, t = Math.min(B, d * 0.4) / d; return [x + dx * t, y + dy * t]; });
					for (let i = 0; i < n; i++) {
						const j = (i + 1) % n, [ax, ay] = P[i], [bx, by] = P[j];
						let nx = by - ay, ny = -(bx - ax); const nl = Math.hypot(nx, ny) || 1; nx /= nl; ny /= nl;
						if (nx * (cx - ax) + ny * (cy - ay) < 0) { nx = -nx; ny = -ny; }   // (pointing into the facet)
						const lit = nx * 0.6 + ny * 0.8;   // (light from the top left)
						ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.lineTo(inn[j][0], inn[j][1]); ctx.lineTo(inn[i][0], inn[i][1]); ctx.closePath();
						ctx.fillStyle = lit > 0 ? 'rgba(255,255,255,' + (0.18 + 0.5 * lit).toFixed(3) + ')' : 'rgba(0,0,0,' + (0.15 - 0.45 * lit).toFixed(3) + ')';
						ctx.fill();
					}
					// and the crack itself, dark, round it
					ctx.beginPath(); P.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath();
					ctx.strokeStyle = 'rgba(0,0,0,0.75)'; ctx.lineWidth = 3; ctx.stroke();
					ctx.restore();
				}
				ctx.restore();
				// everyone stunned: the walls dim, and the word, with its count
				ctx.save();
				ctx.fillStyle = 'rgba(0,0,0,' + (0.35 * Math.min(1, k * 3)) + ')';
				ctx.fillRect(0, 0, W * 3, H);
				ctx.restore();
				for (let w = 0; w < 3; w++) {
					const wob = Math.sin(rt * 14) * 6 * k;
					show.slam(ctx, 'STUNNED!', wallX(w) + wob, 380, 110, this.STUN - st.stun, { font: TITLE_FONT, exact: true, plain: true, fill: '#ffffff' });
					label(ctx, String(Math.ceil(st.stun)), wallX(w), 470, 64, '#ffffff', { keepFill: true });
				}
			},
		},
		tubes: {
			name: 'COLOUR SORT', caption: 'TAP A STACK TO LIFT ITS TOP STICKER, THEN ANOTHER TO DROP IT (ON ITS OWN COLOUR, OR AN EMPTY ONE). ONE COLOUR A STACK',
			make() {
				const cols = shuffle(Object.values(FACE)).slice(0, 4);
				let stacks;
				do {
					const tiles = shuffle([0, 1, 2, 3].flatMap((k) => [k, k, k, k]));
					stacks = [0, 1, 2, 3].map((k) => tiles.slice(k * 4, k * 4 + 4)).concat([[], []]);
				} while (stacks.some((s) => s.length === 4 && s.every((v) => v === s[0])));
				// (the empty stacks go one on each side wall, so things travel round the room)
				stacks = [stacks[0], stacks[4], stacks[1], stacks[2], stacks[5], stacks[3]];
				return { cols, stacks, sel: -1, lift: 0, liftJ: -1, fly: null };
			},
			at: (j) => ({ x: wallX(Math.floor(j / 2)) + (j % 2 ? 125 : -125), y: PB.y }),
			// where tile k of stack j sits
			spot(j, k) { const p = this.at(j); return { x: p.x, y: p.y + 160 - k * 100 }; },
			tap(st, x, y, who) {
				const j = [0, 1, 2, 3, 4, 5].find((k) => { const p = this.at(k); return Math.abs(x - p.x) < 95 && Math.abs(y - p.y) < 250; });
				if (j === undefined) return;
				st.fly = null;   // (a tap mid-flight lands it at once)
				if (st.sel < 0) { if (st.stacks[j].length) { st.sel = j; st.liftJ = j; show.fx('pick', 0.5); } return; }
				if (st.sel === j) { st.sel = -1; return; }
				const from = st.stacks[st.sel], to = st.stacks[j], v = from[from.length - 1];
				if (to.length < 4 && (!to.length || to[to.length - 1] === v)) {
					// it flies over from where it was held, in an arc, landing on top
					const a = this.spot(st.sel, from.length - 1), b = this.spot(j, to.length);
					to.push(from.pop());
					st.fly = { v, j, x0: a.x, y0: a.y - 60 * st.lift, x1: b.x, y1: b.y, t: 0 };
					st.lift = 0;
					award(who, 3);
					show.fx('lockIn', 0.5);
				} else show.fx('wrong', 0.35);
				st.sel = -1;
			},
			update(st, dt) {
				const want = st.sel >= 0 ? 1 : 0;
				st.lift += (want - st.lift) * Math.min(1, dt * 14);
				if (st.fly && (st.fly.t += dt / 0.38) >= 1) st.fly = null;
			},
			done: (st) => !st.fly && st.stacks.every((s) => !s.length || (s.length === 4 && s.every((v) => v === s[0]))),
			draw(ctx, st) {
				const T = 100;
				const tile = (x, y, rot, v) => { ctx.save(); ctx.translate(x, y); ctx.rotate(rot); sticker2D(ctx, 0, 0, T, st.cols[v]); ctx.restore(); };
				st.stacks.forEach((s, j) => {
					const p = this.at(j);
					// (each stack stands on a flat base)
					ctx.fillStyle = st.sel === j ? 'white' : 'rgba(255,255,255,0.3)';
					ctx.fillRect(p.x - 60, p.y + 2 * T + 22, 120, 10);
					s.forEach((v, k) => {
						const top = k === s.length - 1;
						if (top && st.fly && st.fly.j === j) return;   // (still on its way)
						const q = this.spot(j, k), l = top && j === st.liftJ ? st.lift : 0;
						// lifted: up a little, and tilted
						tile(q.x, q.y - 60 * l, 0.16 * l, v);
					});
				});
				if (st.fly) {
					const f = st.fly, e = easeInOut(f.t);
					tile(lerp(f.x0, f.x1, e), lerp(f.y0, f.y1, e) - Math.sin(Math.PI * e) * 140, 0.16 * (1 - e) + Math.sin(Math.PI * e) * 0.25, f.v);
				}
			},
		},
	};
	const TYPES = Object.keys(PUZ).filter((k) => !PUZ[k].boss);   // (the boss lives only in the core)
	// the one line each puzzle shows: only what you need to know
	const HINTS = {
		lights: 'TAP TO FLIP A + SHAPE. LIGHT THEM ALL', echo: 'WATCH, THEN TAP THEM IN THE SAME ORDER',
		pipes: 'TURN THE PIPES TO JOIN THE SPARK TO THE CORE', boss: 'HIT THE CUBE BEFORE IT PUNCHES! EACH HIT KNOCKS A PIECE OFF', shift: 'ONE COLOUR PER WALL',
		pairs: 'FIND THE PAIRS', floorlights: 'STEP ON SQUARES TO FLIP THEM. LIGHT THEM ALL',
		glass: 'WATCH THE PATH, THEN WALK IT FROM THE BACK', flow: 'TAP A DOT, THEN THE SQUARES TO JOIN ITS PAIR',
		mirror: 'MIRROR THE PATTERN', odd: 'FIND THE ODD STICKER ON EACH WALL', path: 'ONE LINE THROUGH EVERY SQUARE',
		picross: 'FILL SQUARES TO MATCH THE NUMBERS', rotate: 'TAP TO TURN THE PIECES', swap: 'TAP TWO PIECES TO SWAP THEM',
		snapshot: 'REMEMBER THE PATTERN, THEN TAP IT', tubes: 'SORT: ONE COLOUR PER STACK',
	};
	// each wall's part of the puzzle is drawn bigger, about the wall's middle, to fill its panel
	const FILL = 1.02;

	/* ---------- the run: rooms, doors, the escape ---------- */

	function initGame(n) {
		count = n;
		scores = new Array(n).fill(0);
		show.go('sting');
	}

	function beginRun() {
		ensureScrambled();
		escaped = false;
		finishedAt = 0;
		unused = shuffle(TYPES.slice());
		for (const k in rooms) Object.assign(rooms[k], { solved: false, type: rooms[k].core ? 'boss' : null, p: null, visited: false, pane: 1, doorsRolled: false });
		for (const c of cubies) c.glitchT = 1;
		// the first room: the centre piece of the face turned toward the camera, so the dive goes
		// straight in through the sticker in front of us (no swinging round the cube)
		const d = cam.room ? new THREE.Vector3(0, 0, 1) : cam.pos;
		const face = [0, 0, 1];   // (the front face's centre: diving in along -z, the way every room faces)
		here = rooms[slotKey(face)];
		t = 0;
	}

	function restartRun() {
		scores = scores.map(() => 0);
		heldLeft = null;
		here = null;
		beginRun();
		if (cam.room) { cam.room = false; flash = 1; orbitPos(cam.pos); pointAt(ORIGIN); }
		cubeG.quaternion.identity();
		show.go('dive');
	}

	// into a room: 'sticker' (in through its sticker, from outside the cube) or the face of the door you came through
	let arriveLen = ARRIVE_FRONT;
	// a room's puzzle: one not used in the last few rooms
	let recent = [];
	function pickType() {
		const ty = pick(TYPES.filter((q) => !recent.includes(q)));
		recent = recent.concat(ty).slice(-3);
		return ty;
	}
	function enterRoom(room, from) {
		here = room;
		setupRoom(room);
		if (!room.solved && !room.p) {
			room.type = room.type || pickType();
			room.p = PUZ[room.type].make();
			room.limit = PUZ[room.type].limit || ROOM_LIMIT;
			room.left = room.limit;
		}
		room.visited = true;
		vote = { dir: null, hold: 0 };
		toState('arrive');
		arriveLen = from === 'sticker' ? ARRIVE_FRONT : ARRIVE_SIDE;
		// in through the sticker: the face of the room it is (diving in, that's the back wall, so
		// you go straight in, still facing the same way)
		let entry = from;
		if (from === 'sticker') {
			const E = roomFrame(room.slot).E, map = roomDirs(room.slot);
			entry = Object.keys(map).find((n) => dot3(map[n], E) === 1) || 'back';
		}
		if (from === 'door') { arriveLen = 0.35; setShot(holdShot()); }
		else {
			if (entry === 'back' || entry === 'left' || entry === 'right') arriveLen = ARRIVE_SIDE;
			setShot(entry === 'front' || entry === 'up' || entry === 'down' ? arriveEntryShot(entry) : arriveSideShot(entry));
		}
	}

	function toState(s) {
		roomState = s;
		rs = 0;
		if (s === 'puzzle') {
			banner = null;
			show.fx('roundStart', 0.6);
		}
		if (s === 'nav') {
			banner = null;
			show.fx('reveal', 0.5);
			// (where everyone already stands doesn't count: a player only votes for a door once
			// they've walked into its zone after the doors appear)
			vote = { dir: null, hold: 0, start: {} };
			for (const q of trackedPlayers()) vote.start[q.i] = zoneOf(q.p);
		}
	}

	const solvedCount = () => Object.values(rooms).filter((r) => r.solved && !r.core).length;

	const SETTLE = 0.6;
	let settle = 0;
	function solveRoom() {
		here.solved = true;
		for (let i = 0; i < count; i++) award(i, here.type === 'boss' ? 300 : 100);
		flash = 0.25;
		banner = null;
		toState('solved');
	}

	function rebootRoom() {
		here.p = PUZ[here.type].make();
		here.left = here.limit;
		glitchFx = 1; shake3 = 0.6;
		show.fx('roundFail', 0.6);
		show.fx('alarm', 0.3);
		banner = { title: 'REBOOTED!', sub: 'TOO SLOW: A FRESH PUZZLE', t: 0, warn: true };
	}

	// staying in the room: the piece is fixed, and its colours sweep across every wall
	function colourPiece(room) {
		room.cubie.glitchT = 0;
		room.cubie.glitch = 0;
		flash = Math.max(flash, 0.3);
		shake3 = 0.5;
		show.fx('whooshLong', 0.6, 0.8);
		show.fx('fanfare', 0.5);
	}

	function pulsePiece(room) {
		const c = room.cubie, P = slotPos(room.slot);
		c.glitchT = 0;
		c.glitch = Math.min(c.glitch, 0.5);
		c.pulse = 1.2;
		c.pop = 1;
		shock(P, room.main, 5);
		shock(P, '#ffffff', 8, 0.12);
		burst(P, Object.values(room.colors), 50, 2.6);
		flash = Math.max(flash, 0.35);
		shake3 = 0.5;
		show.fx('reveal', 0.6);
	}

	function tickRoom(dt) {
		rs += dt;
		// the clock holds while a piece is celebrated
		if (roomState === 'solved' || roomState === 'colour' || roomState === 'out' || roomState === 'pulse' || roomState === 'in') {
			if (heldLeft === null) heldLeft = show.timeLeft();
			show.setTimeLeft(heldLeft);
		} else heldLeft = null;
		// (the walls stay scrambled until the colour floods in)
		if (here) here.pane = here.solved && roomState !== 'solved' && roomState !== 'colour' ? 0 : 1;
		switch (roomState) {
			case 'arrive':
				if (rs >= arriveLen - 0.05) toState(here.solved ? 'nav' : 'puzzle');
				break;
			case 'puzzle': {
				// (no time limit on a room: the game clock is the only clock)
				const P = PUZ[here.type];
				if (P.update) P.update(here.p, dt);
				// (solved only once it has stayed solved long enough for the last move's animation, a
				// flip, slide or flight, to finish: the longest any puzzle's tween runs is under 0.5 s)
				settle = P.done(here.p) ? settle + dt : 0;
				if (settle >= SETTLE) { settle = 0; solveRoom(); }
				break;
			}
			case 'solved':
				if (rs >= SOLVED_LEN) { toState('colour'); colourPiece(here); }
				break;
			case 'colour':
				if (rs >= COLOUR_LEN) {
					if (solvedCount() >= ROOMS) { escaped = true; finishedAt = heldLeft !== null ? heldLeft : show.timeLeft(); show.go('finale'); return; }
					toState('nav');
				}
				break;
			case 'out':
				if (rs >= OUT_LEN) { toState('pulse'); pulsePiece(here); }
				break;
			case 'pulse':
				if (rs >= PULSE_LEN) {
					if (solvedCount() >= ROOMS) { escaped = true; finishedAt = heldLeft !== null ? heldLeft : show.timeLeft(); show.go('finale'); return; }
					toState('in');
					setShot(flyInShot(here, IN_LEN, false));
					show.fx('whoosh', 0.7, 0.8);
				}
				break;
			case 'in':
				if (rs >= IN_LEN) enterRoom(here, 'sticker');
				break;
			case 'nav':
				// (doors open with a tap: navTap; walking into a zone does nothing)
				break;
			case 'travel':
				// (you've walked right into the next room: it becomes this one, seamlessly)
				if (rs >= TRAVEL_LEN) enterRoom(travel.to, 'door');
				break;
		}
	}

	// where to stand for each door (floor 0..1, pz 1 at the front wall)
	const HATCH = { up: { x: 0.5, z: 0.64 }, down: { x: 0.5, z: 0.38 }, r: 0.12 };
	function zoneOf(p) {
		if (!p) return null;
		if (p.px < 0.22) return 'left';
		if (p.px > 0.78) return 'right';
		if (p.pz < 0.2) return 'back';
		if (p.pz > 0.82) return 'front';
		if (Math.hypot(p.px - HATCH.up.x, p.pz - HATCH.up.z) < HATCH.r) return 'up';
		if (Math.hypot(p.px - HATCH.down.x, p.pz - HATCH.down.z) < HATCH.r) return 'down';
		return null;
	}
	const zoneFor = (dir) => dir;
	function stepVote(dt) {
		const exits = exitsOf(here), who = trackedPlayers();
		const tally = {};
		const start = vote.start || {};
		for (const q of who) {
			const z = zoneOf(q.p);
			if (z !== start[q.i]) start[q.i] = undefined;   // (moved: from now on, where they stand counts)
			if (z && start[q.i] === undefined) tally[z] = (tally[z] || 0) + 1;
		}
		vote.start = start;
		const need = Math.max(1, Math.ceil(who.length / 2));
		let best = null;
		for (const e of exits) { const n = tally[zoneFor(e.dir)] || 0; if (n >= need && (!best || n > best.n)) best = { e, n }; }
		if (best && vote.dir === best.e.dir) vote.hold += dt;
		else if (best) { vote.dir = best.e.dir; vote.hold = dt; show.fx('lockIn', 0.4); }
		else { vote.hold = Math.max(0, vote.hold - dt * 2); if (vote.hold <= 0) vote.dir = null; }
		if (vote.dir && vote.hold >= VOTE_HOLD) goThrough(vote.dir);
	}
	function goThrough(dir) {
		const e = exitsOf(here).find((q) => q.dir === dir);
		if (!e || roomState !== 'nav') return false;
		travel = { dir: e.dir, to: e.to };
		toState('travel');
		setShot(travelShot(e.dir));
		show.fx('whoosh', 0.8, 1.1);
		return true;
	}
	// choosing a door by touch: a side wall's door itself, or a door's zone on the front wall's map
	const NAV_S = 470, navMap = () => ({ x0: wallX(1) - NAV_S / 2, y0: PB.y - NAV_S / 2 + 20, S: NAV_S });
	// the doors that point where no wall shows (behind you, up, down): round portals on the walls;
	// back at the back edge of each side wall, up at the top of the front wall, down at its foot
	const PORTAL_R = 120;
	const portals = () => {
		const out = [];
		for (const e of exitsOf(here)) {
			// (where each portal hole is seen: a face-local spot on the pane, 1 + DEPTH away)
			for (const [face, x, y] of PORTAL_SPOTS[e.dir] || []) {
				const w = face === 'left' ? 0 : face === 'right' ? 2 : 1, d = ROOM_S;   // (the walls are ROOM_S away)
				out.push({ e, x: wallX(w) + (x / d) * (W / 2), y: H / 2 - (y / d) / RY * (H / 2) });
			}
		}
		return out;
	};
	// drawn back out, the way back: an arrow button at the foot of the front wall, pointing back
	const BACK_BTN = { x: wallX(1), y: H - 92, w: 170, h: 120 };
	const hasBack = () => !!(here && exitsOf(here).some((e) => e.dir === 'back'));
	function drawBackButton(ctx) {
		if (zoomK < 0.05 || doorVis < 0.01 || !hasBack()) return;
		const b = BACK_BTN;
		ctx.save();
		ctx.globalAlpha *= zoomK * doorVis;
		ctx.beginPath(); ctx.roundRect(b.x - b.w / 2, b.y - b.h / 2, b.w, b.h, 26);
		ctx.fillStyle = 'rgba(8,8,14,0.85)'; ctx.fill();
		// (into a room that's still broken: the button wears its shifting rainbow, like the doors' veils)
		const to = exitsOf(here).find((e) => e.dir === 'back').to;
		if (!to.solved) {
			const t = performance.now() / 1000, gr = ctx.createLinearGradient(b.x - b.w / 2, b.y - b.h / 2, b.x + b.w / 2, b.y + b.h / 2);
			for (let k = 0; k <= 6; k++) gr.addColorStop(k / 6, 'hsl(' + ((k * 60 + t * 40) % 360) + ', 85%, 58%)');
			ctx.save(); ctx.globalAlpha *= 0.8; ctx.fillStyle = gr; ctx.fill(); ctx.restore();
		}
		perspArrow(ctx, b.x, b.y, Math.PI, 84, 78, 1.5);
		ctx.restore();
	}
	function navTap(at) {
		if (zoomK > 0.5 && hasBack() && Math.abs(at.x - BACK_BTN.x) < BACK_BTN.w / 2 + 30 && Math.abs(at.y - BACK_BTN.y) < BACK_BTN.h / 2 + 30) { goThrough('back'); return; }
		if (zoomK > 0.5) {
			// drawn back out: the door nearest the tap
			let best = null;
			for (const q of zoomDoors()) { const d = Math.hypot(at.x - q.x, at.y - q.y); if (d < 190 && (!best || d < best.d)) best = { d, q }; }
			if (!best || !goThrough(best.q.e.dir)) show.fx('wrong', 0.25);
			return;
		}
		const p = portals().find((q) => Math.hypot(at.x - q.x, at.y - q.y) < PORTAL_R + 30);
		if (p) { goThrough(p.e.dir); return; }
		const w = clamp(Math.floor(at.x / W), 0, 2);
		// the side walls: their door; the front wall: its door, if it has one (the iris in the middle)
		const dir = w === 0 ? 'left' : w === 2 ? 'right' : Math.hypot(at.x - wallX(1), at.y - H / 2) < 280 ? 'front' : null;
		if (!dir || !goThrough(dir)) show.fx('wrong', 0.25);
	}
	let doorVis = 0;   // (how far the doors have appeared: they come in as the room's colour floods in)
	// an arrow seen in perspective: from its tail to its tip it narrows (tip < 1: pointing away,
	// into the wall, ceiling or floor) or widens (tip > 1: coming toward you); angle 0 points up
	function perspArrow(ctx, x, y, angle, len, w, tip) {
		const s = (t) => 1 + (tip - 1) * t, L = len / 2, y1 = L - len * 0.55, sw = w * 0.22, hw = w * 0.5;
		const t1 = 0.55;
		const pts = [[-sw * s(0), L], [-sw * s(t1), y1], [-hw * s(t1), y1], [0, -L], [hw * s(t1), y1], [sw * s(t1), y1], [sw * s(0), L]];
		ctx.save();
		ctx.translate(x, y); ctx.rotate(angle);
		ctx.beginPath(); pts.forEach(([px, py], k) => (k ? ctx.lineTo(px, py) : ctx.moveTo(px, py))); ctx.closePath();
		ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.save(); ctx.translate(0, 6); ctx.fill(); ctx.restore();
		ctx.fillStyle = '#ffffff'; ctx.fill();
		ctx.restore();
	}
	// (drawn back out: where each of this room's doors is seen, on whichever wall shows it)
	function zoomDoors() {
		const out = [], c0 = _zp.copy(ROOM_O);
		const centre = (() => { for (let i = 0; i < 3; i++) { const q = toScreen(c0, wallRig.cameras[i], i * W, 0, W, H); if (q && q.inside) return q; } return null; })();
		for (const e of exitsOf(here)) {
			if (e.dir === 'back') continue;   // (the way back is a button, not a door seen in the cube)
			const f = FACES[e.dir], dd = (f.v[1] ? f.d0 * cubeY() : f.d0) + EXPLODE * zoomK, p = _zp.set(f.v[0] * dd, f.v[1] * dd, f.v[2] * dd).add(ROOM_O);
			for (let i = 0; i < 3; i++) {
				const q = toScreen(p, wallRig.cameras[i], i * W, 0, W, H);
				if (q && q.inside) { out.push({ e, x: q.x, y: q.y, cx: centre ? centre.x : q.x, cy: centre ? centre.y : q.y }); break; }
			}
		}
		return out;
	}
	function drawPortals(ctx) {
		if (doorVis <= 0.01) return;
		if (zoomK > 0.05) {
			for (const q of zoomDoors()) {
				const dx = q.x - q.cx, dy = q.y - q.cy;
				const ang = Math.hypot(dx, dy) < 30 ? (q.e.dir === 'back' ? Math.PI : 0) : Math.atan2(dx, -dy);
				ctx.save();
				ctx.globalAlpha *= doorVis * zoomK;
				perspArrow(ctx, q.x, q.y, ang, 90, 76, 0.6);
				ctx.restore();
			}
			if (zoomK > 0.95) return;
		}
		ctx.save();
		ctx.globalAlpha *= 1 - zoomK;
		for (const q of portals()) {
			const to = q.e.to, d = q.e.dir;
			ctx.save();
			ctx.globalAlpha *= doorVis;
			// which way it goes: up and down away from you, back toward you (it widens as it comes)
			if (d === 'up') perspArrow(ctx, q.x, q.y, 0, 80, 70, 0.5);
			else if (d === 'down') perspArrow(ctx, q.x, q.y, Math.PI, 80, 70, 0.5);
			else perspArrow(ctx, q.x, q.y, q.x < W ? -Math.PI / 2 : Math.PI / 2, 80, 50, 1.6);
			ctx.restore();
		}
		// the doors in the walls: an arrow on each, pointing on through it
		for (const e of exitsOf(here)) {
			const w = e.dir === 'left' ? 0 : e.dir === 'right' ? 2 : e.dir === 'front' ? 1 : -1;
			if (w < 0) continue;
			ctx.save();
			ctx.globalAlpha *= doorVis;
			perspArrow(ctx, wallX(w), H / 2 + 20, 0, 170, 140, 0.45);
			ctx.restore();
		}
		ctx.restore();
	}

	function award(i, n) { if (i >= 0 && i < count) scores[i] += n; }

	/* the finale */

	function startFinale() {
		phase = 'off';
		roomState = 'off';
		banner = null;
		finaleT = -1;
		setShot(finaleShot());
		cubeMode = 'still';
		if (escaped) {
			for (const c of cubies) { c.glitchT = 0; }
			// the cube turns back the way it was scrambled, frantic first, then slower
			moves = scrambleHistory.slice().reverse().map((m) => ({ axis: m.axis, layer: m.layer, dir: -m.dir, dur: m.dur * 1.05 }));
			moves.forEach((m, i) => { if (i === 0) m.delay = 0.8; });
		}
	}
	let finaleWait = 0;
	function tickFinale(dt, bt) {
		if (!escaped) {
			cubeMode = 'spin'; cubeSpin = 0.6;
			for (const c of cubies) if (!rooms[slotKeyOf(c)] || !rooms[slotKeyOf(c)].solved) c.glitchT = 1;
			glitchFx = Math.max(glitchFx, 0.25 + 0.25 * Math.sin(bt * 9));
			if (show.cue(0.4)) { show.fx('villainReveal', 0.8); shake3 = 0.8; }
			return;
		}
		if (bt < 0.8) { finaleWait = 0; moves.length && stepMoves(0); }
		if (finaleT < 0 && bt > 1.2 && !move && !moves.length) {
			finaleT = 0;
			for (const c of cubies) { c.pulse = 1.6; c.pop = 1; }
			shock(ORIGIN, '#ffffff', 16); shock(ORIGIN, CYAN, 12, 0.15); shock(ORIGIN, MAGENTA, 20, 0.3);
			burst(ORIGIN, Object.values(FACE), 200, 6);
			flash = 0.9; shake3 = 1.2;
			show.fx('fanfare', 0.7); show.fx('boom', 0.7); show.fx('party', 0.5);
			show.confetti(260);
		}
		if (finaleT >= 0) finaleT += dt;
	}
	const slotKeyOf = (c) => slotKey([0, 1, 2].map((k) => Math.round(c.g.position.getComponent(k))));

	/* ---------- every frame: the 3D catches up ---------- */

	function update3D(dt) {
		rt += dt;
		skyU.uTime.value = rt;
		if (show.beat === 'finale' && escaped && show.bt < 0.8) { /* (a breath before the turns) */ } else stepMoves(dt);
		if (shot) shot(dt);
		else idleShot()(dt);

		// the cube spins on its own, except when we fly into it
		spinBoost = Math.max(0, spinBoost - dt * 1.5);
		if (cubeMode === 'spin') {
			cubeYaw += dt * (cubeSpin + spinBoost);
			cubeG.rotation.set(0.42 + Math.sin(rt * 0.37) * 0.12, cubeYaw, Math.sin(rt * 0.23) * 0.08);
		}
		keyLight.intensity = 2.6 * lightK;
		rimLight.intensity = 2.2 * lightK;
		rimLight2.intensity = 1.6 * lightK;
		scene.environmentIntensity = 0.12 + 0.88 * lightK;

		for (const c of cubies) {
			c.glitch += (c.glitchT - c.glitch) * Math.min(1, dt * (c.glitchT < c.glitch ? 7 : 3));
			c.pulse = Math.max(0, c.pulse - dt * 1.3);
			c.pop = Math.max(0, c.pop - dt * 1.8);
						c.inner.position.set(0, 0, 0);
			c.inner.scale.setScalar(1);
			for (const s of c.stickers) {
				const u = s.mat.uniforms;
				u.uGlitch.value = c.glitch;
				u.uPulse.value = 0;   // (no pulses)
				u.uTime.value = rt;
				u.uDim.value = stickerDim;
			}
		}

		for (const r of rings) {
			r.t += dt;
			const on = r.t >= 0 && r.t <= r.life;
			r.m.visible = on;
			if (!on) continue;
			const u = r.t / r.life;
			r.m.scale.setScalar(lerp(0.4, r.to, easeOut(u)));
			r.m.material.opacity = Math.pow(1 - u, 1.5);
			r.m.lookAt(rig.position);
		}
		let anyBit = false;
		for (let i = 0; i < BITS; i++) {
			const b = bits[i];
			if (b.t > b.life) continue;
			anyBit = true;
			b.t += dt;
			b.p.addScaledVector(b.v, dt);
			b.v.multiplyScalar(Math.max(0, 1 - dt * 0.8));
			b.r.x += b.spin.x * dt; b.r.y += b.spin.y * dt; b.r.z += b.spin.z * dt;
			const k = b.t > b.life ? 0 : 1 - Math.pow(b.t / b.life, 2);
			_q.setFromEuler(b.r);
			_s.setScalar(k);
			bitMesh.setMatrixAt(i, _mm.compose(b.p, _q, _s));
		}
		if (anyBit) bitMesh.instanceMatrix.needsUpdate = true;

		// the room you're in, and the rooms next door
		if (cam.room && here && modules.length) {
			VEIL.uniforms.uTime.value = rt;
			const wipe = roomState === 'colour' ? easeInOut(between(rs, 0, 1.5)) * 1.25 : 0;
			const cv = Math.max(0.001, 1 - doorVis);
			modules.forEach((m, k) => {
				const u = m.mat.uniforms;
				u.uTime.value = rt;
				u.uColor.value.set(m.room.main);
				u.uGlitch.value = k === 0 ? here.pane : (m.room.solved ? 0 : 1);
				u.uWipe.value = k === 0 ? wipe : 0;
				u.uDark.value = m.room.core && !m.room.solved ? 1 : 0;
				for (const name in m.covers) {
					// this room's doors open as it's cleared; next door, only the door back to here
					const open = k === 0 || name === m.back ? cv : 1;
					// (the door grows open: its opening widens from nothing to the whole door)
					const a = easeOut(1 - open);
					for (const c of m.covers[name]) if (Math.abs((c.userData.a ?? -1) - a) > 0.002) setOpening(c, a);
				}
			});
		}

		// (the doors come in a beat into the colour flood, once most of the walls have turned)
		if (here) doorVis += ((here.solved && roomState !== 'solved' && !(roomState === 'colour' && rs < 1.2) ? 1 : 0) - doorVis) * Math.min(1, dt * 2.5);
		const zoomOn = !!(here && here.solved && roomState === 'nav' && phase === 'play');
		zoomT = clamp(zoomT + (zoomOn ? dt / 1.6 : -dt / 0.7), 0, 1);
		zoomK = easeInOut(zoomT);
		modules.forEach((m, k) => { if (k > 0) m.g.visible = zoomK < 0.35; });
		if (modules[0]) { reshape(modules[0], zoomK); for (const sd of modules[0].sides) if (sd.name === 'back') sd.fg.visible = zoomK < 0.02; }
		ghostG.scale.set(1, cubeY(), 1);
		ghostG.visible = zoomK > 0.01;
		for (const o of ghostG.children) { o.material.opacity = o.userData.ghost * zoomK; }
		shake3 = Math.max(0, shake3 - dt * 1.6);
		applyCam();
	}

	/* ---------- drawing (every animation frame) ---------- */

	let last, iconMode = false;
	self.draw = function (ctx, time) {
		if (iconMode) { update3D(0); post.render(wallRig.views(renderer.domElement.width, renderer.domElement.height)); return; }
		const now = (time || performance.now()) / 1000;
		const dt = last === undefined ? 0 : Math.min(0.05, Math.max(0, now - last));
		last = now;
		const step = show.paused ? 0 : dt;
		update3D(step);
		flash = Math.max(0, flash - step * 2.2);
		glitchFx = Math.max(0, glitchFx - step * 1.2);
		if (escaped) show.setTimeLeft(finishedAt);   // (the clock stops when you escape)
		const views = wallRig.views(renderer.domElement.width, renderer.domElement.height);
		miniG.visible = false;   // (no minimap)
		if (miniG.visible) {
			miniMark.position.set(here.slot[0], here.slot[1], here.slot[2]);
			miniMark.material.color.set(here.core ? '#ffffff' : here.main);
		}
		post.render(views);
		show.frame(ctx, dt, drawWorld);
		stepAuto();
	};

	// (all the text in the rooms is plain black: the fill a caller asks for is ignored)
	const label = (ctx, str, x, y, size, fill, o = {}) => art.text(ctx, str, x, y, Object.assign({ size, weight: 800, font: FONT }, o, { fill: o.keepFill ? fill : '#000000', outline: null, outlineWidth: 0 }));   // (black, unless asked: the boss's dark room needs white)
	function spaced(ctx, str, x, y, size, fill, gap) {
		ctx.save();
		ctx.font = `500 ${size}px ${FONT}`;
		ctx.fillStyle = fill;
		ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
		const widths = [...str].map((ch) => ctx.measureText(ch).width + gap);
		let cx = x - (widths.reduce((a, b) => a + b, 0) - gap) / 2;
		[...str].forEach((ch, i) => { ctx.fillText(ch, cx, y); cx += widths[i]; });
		ctx.restore();
	}
	function fitLabel(ctx, str, x, y, size, fill, maxW, o = {}) {
		ctx.save(); ctx.font = `800 ${size}px ${FONT}`;
		const w = ctx.measureText(str).width; ctx.restore();
		label(ctx, str, x, y, w > maxW ? size * maxW / w : size, fill, o);
	}

	function glitchFill(ctx, x, y, w, h, seed) {
		const t = rt * 0.035 + seed * 0.137;
		const g = ctx.createLinearGradient(x, y, x + w, y + h);
		for (let k = 0; k <= 3; k++) {
			const hue = (((t + k * 0.12 + 0.06 * Math.sin(rt * 0.4 + seed + k * 1.7)) % 1) + 1) % 1 * 360;
			g.addColorStop(k / 3, 'hsl(' + hue.toFixed(1) + ', 95%, 56%)');
		}
		ctx.fillStyle = g;
		ctx.fillRect(x, y, w, h);
	}
	// tiles are slightly rounded squares
	const TILE_R = 0.1;   // corner radius, a share of the tile
	function tileRect(ctx, x, y, w, h) { ctx.beginPath(); ctx.roundRect(x, y, w, h, Math.min(w, h) * TILE_R); }
	// a tile: a flat sticker on the cube's black plastic (neighbouring tiles' plastic meets, so a
	// grid of them has the black seams of a cube's face); lit, it brightens
	// (face: how much of its coloured face shows, 0 none (just its black back) to 1)
	function sticker2D(ctx, x, y, s, fill, { glitch = false, seed = 0, lit = 0, face = 1 } = {}) {
		ctx.fillStyle = '#08080c';
		ctx.beginPath(); ctx.roundRect(x - s * 0.51, y - s * 0.51, s * 1.02, s * 1.02, s * 0.06); ctx.fill();
		if (face <= 0) return;
		const w = s * 0.84;
		ctx.save();
		ctx.globalAlpha *= Math.min(1, face);
		// (an unlit or hidden tile is flat black: tiles never use the hypercolour)
		ctx.fillStyle = glitch ? '#0b0b12' : fill;
		tileRect(ctx, x - w / 2, y - w / 2, w, w); ctx.fill();
		if (lit > 0) { ctx.save(); ctx.globalAlpha *= lit * 0.45; ctx.fillStyle = 'white'; ctx.fill(); ctx.restore(); }
		ctx.restore();
	}
	// the back of a Pairs card: black, with the game's logo (RUBIK'S in the cube's colours, ESCAPE under it)
	function cardBack(ctx, s) {
		sticker2D(ctx, 0, 0, s, '#0b0b12');
		// diagonal stripes in the cube's colours across it
		const w = s * 0.9;
		ctx.save();
		tileRect(ctx, -w / 2, -w / 2, w, w); ctx.clip();
		// (edge to edge: no black between them; each a hair wider, so no seam shows)
		const band = w / 7, cols = ['#e8283a', '#ff7a1a', '#ffd21a', '#16c060', '#1f6bff', '#f4f4f0'];
		for (let k = -16; k < 16; k++) {
			ctx.fillStyle = cols[((k % 6) + 6) % 6];
			ctx.beginPath(); ctx.moveTo(k * band - w, -w); ctx.lineTo(k * band - w + band + 0.6, -w); ctx.lineTo(k * band + band + 0.6, w); ctx.lineTo(k * band, w); ctx.closePath(); ctx.fill();
		}
		ctx.restore();
		// the logo, small, in the middle, straight on the stripes (no badge): each letter outlined
		// dark so it reads against stripes of its own colour
		ctx.save();
		ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
		ctx.lineJoin = 'round'; ctx.strokeStyle = '#0b0b12';
		let size = s * 0.09;
		ctx.font = size + 'px Bungee, Impact, sans-serif';
		const parts = [['R', '#e8283a'], ['U', '#ff7a1a'], ['B', '#ffd21a'], ['I', '#16c060'], ['K', '#1f6bff'], ["'S", '#f4f4f0']];
		const full = parts.map((q) => q[0]).join(''), wide = ctx.measureText(full).width;
		if (wide > s * 0.58) { size *= s * 0.58 / wide; ctx.font = size + 'px Bungee, Impact, sans-serif'; }
		let x = -ctx.measureText(full).width / 2;
		ctx.lineWidth = size * 0.22;
		{ let x2 = x; for (const [ch] of parts) { ctx.strokeText(ch, x2, -s * 0.05); x2 += ctx.measureText(ch).width; } }
		for (const [ch, col] of parts) { ctx.fillStyle = col; ctx.fillText(ch, x, -s * 0.05); x += ctx.measureText(ch).width; }
		ctx.textAlign = 'center';
		ctx.font = (size * 0.95) + 'px Bungee, Impact, sans-serif';
		ctx.lineWidth = size * 0.22;
		ctx.strokeText('ESCAPE', 0, s * 0.06);
		ctx.fillStyle = '#5ff4ff';
		ctx.fillText('ESCAPE', 0, s * 0.06);
		ctx.restore();
	}
	function symbol(ctx, k, x, y, r) {
		const col = [FACE.px, FACE.nx, '#e0a800', FACE.pz, FACE.nz, '#9b3dff'][k];
		ctx.save(); ctx.fillStyle = col; ctx.beginPath();
		if (k === 0) ctx.arc(x, y, r, 0, Math.PI * 2);
		else if (k === 1) { ctx.moveTo(x, y - r); ctx.lineTo(x + r, y + r * 0.8); ctx.lineTo(x - r, y + r * 0.8); }
		else if (k === 2) ctx.rect(x - r * 0.85, y - r * 0.85, r * 1.7, r * 1.7);
		else if (k === 3) for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.45 : r * 1.1; ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
		else if (k === 4) { ctx.moveTo(x, y - r * 1.1); ctx.lineTo(x + r * 0.8, y); ctx.lineTo(x, y + r * 1.1); ctx.lineTo(x - r * 0.8, y); }
		else { const q = r * 0.36; ctx.rect(x - q, y - r, q * 2, r * 2); ctx.rect(x - r, y - q, r * 2, q * 2); }
		ctx.closePath(); ctx.fill(); ctx.restore();
	}
	function panel(ctx, x, y, w, h, edge) {
		ctx.save();
		ctx.fillStyle = 'rgba(4,3,16,0.86)';
		ctx.beginPath(); ctx.roundRect(x, y, w, h, 30); ctx.fill();
		ctx.shadowColor = edge; ctx.shadowBlur = 34;
		ctx.strokeStyle = edge; ctx.lineWidth = 5; ctx.stroke();
		ctx.restore();
	}
	// the room's floor seen from above: the front wall at the top
	function floorPlan(ctx, x0, y0, S) {
		ctx.save();
		ctx.fillStyle = 'rgba(255,255,255,0.05)'; ctx.fillRect(x0, y0, S, S);
		ctx.strokeStyle = 'rgba(255,255,255,0.12)'; ctx.lineWidth = 2;
		for (let i = 1; i < 8; i++) { ctx.beginPath(); ctx.moveTo(x0 + i * S / 8, y0); ctx.lineTo(x0 + i * S / 8, y0 + S); ctx.moveTo(x0, y0 + i * S / 8); ctx.lineTo(x0 + S, y0 + i * S / 8); ctx.stroke(); }
		ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.lineWidth = 8;
		ctx.beginPath(); ctx.moveTo(x0, y0 + S); ctx.lineTo(x0, y0); ctx.lineTo(x0 + S, y0); ctx.lineTo(x0 + S, y0 + S); ctx.stroke();
		ctx.restore();
	}
	function planPlayers(ctx, x0, y0, S, w = 1) {
		for (const q of trackedPlayers()) {
			const x = x0 + clamp(along(q.p, w), 0, 1) * S, y = y0 + clamp(away(q.p, w), 0, 1) * S;
			ctx.fillStyle = PLAYER_COLORS[q.i % PLAYER_COLORS.length]; ctx.fillRect(x - 15, y - 15, 30, 30);
		}
	}

	// the little cube map: which pieces are fixed, and where you are
	// the cube's three layers side by side (top, middle, bottom), a square a piece
	function drawMini(ctx, cx, cy, k) {
		const gap = k * 1.1, gw = k * 3, x0 = cx - (gw * 3 + gap * 2) / 2;
		const fr = Math.floor(rt * 8);
		[1, 0, -1].forEach((y, li) => {
			const gx = x0 + li * (gw + gap);
			label(ctx, ['TOP', 'MIDDLE', 'BOTTOM'][li], gx + gw / 2, cy - gw / 2 - 30, 24, '#9aa3c8');
			for (let z = -1; z <= 1; z++) for (let x = -1; x <= 1; x++) {
				const px = gx + (x + 1.5) * k, py = cy + z * k;
				const room = rooms[slotKey([x, y, z])];
				if (!room) { art.circle(ctx, px, py, k * 0.18, { fill: '#3a1240' }); continue; }   // (the core)
				if (room.solved) sticker2D(ctx, px, py, k, room.main);
				else {
					ctx.save(); ctx.globalAlpha *= 0.75;
					sticker2D(ctx, px, py, k, '#222', { glitch: true, seed: x * 5 + y * 7 + z * 11 });
					ctx.restore();
				}
				if (room === here) {
					ctx.save();
					ctx.strokeStyle = 'white'; ctx.lineWidth = 6; ctx.shadowColor = 'white'; ctx.shadowBlur = 20;
					ctx.globalAlpha *= 0.6 + 0.4 * Math.sin(rt * 8);
					ctx.beginPath(); ctx.roundRect(px - k / 2 - 4, py - k / 2 - 4, k + 8, k + 8, k * 0.22); ctx.stroke();
					ctx.restore();
				}
			}
		});
		label(ctx, solvedCount() + ' / ' + ROOMS + ' FIXED', cx, cy + gw / 2 + 50, 40, 'white');
	}

	function drawWorld(ctx) {
		if (phase === 'play' && here && cam.room) drawRoom(ctx);
		if (glitchFx > 0.01) drawGlitchBars(ctx, glitchFx);
		if (flash > 0.01) { ctx.save(); ctx.fillStyle = 'rgba(255,255,255,' + Math.min(1, flash) + ')'; ctx.fillRect(0, 0, WIDTH, H); ctx.restore(); }
	}

	// a hypercolour wash over every wall (the scramble taking hold, a reboot)
	function drawGlitchBars(ctx, k) {
		ctx.save();
		ctx.globalAlpha = Math.min(0.55, k * 0.55);
		for (let w = 0; w < 3; w++) glitchFill(ctx, w * W, 0, W, H, w * 2.3);
		ctx.restore();
	}

	function drawRoom(ctx) {
		const a = roomState === 'arrive' ? between(rs, arriveLen * 0.5, arriveLen) : roomState === 'travel' || roomState === 'out' ? 1 - between(rs, 0, 0.25) : 1;
		if (a <= 0) return;
		ctx.save();
		ctx.globalAlpha = a;
		if (roomState === 'colour' || roomState === 'nav' || (here.solved && roomState !== 'solved' && roomState !== 'out')) drawBackButton(ctx);   // (no arrows on the doors: the holes themselves are the doors; but the way back is a button)
		else if (here.p) drawPuzzle(ctx);
		ctx.restore();
	}

	// the room's puzzle: a panel and its header on every wall, the puzzle laid out across them
	// Each wall's puzzle is on a door: a solid panel over the back of that wall's alcove,
	// hung from a rail. Fixed, the doors roll aside like barn doors (the left wall's
	// toward the back, the others the other way), into the wall, opening up the piece.
	function drawPuzzle(ctx) {
		const P = PUZ[here.type], col = here.main;
		const solved = roomState === 'solved';
		const open = !here.solved ? 0 : solved ? easeInOut(between(rs, DOOR[0], DOOR[1])) : 1;
		if (solved && rs >= DOOR[0] && !here.doorsRolled) { here.doorsRolled = true; show.fx('curtain', 0.7, 0.8); show.fx('rumble', 0.5, 1.4); show.fx('slide', 0.5, 0.6); }
		// the door covers the back of its wall's alcove exactly (seen at 1 / (1 + DEPTH) of the wall)
		// (the pane, inside its black lip, seen 1 + DEPTH away)
		const pw = W / ROOM_S, ph = H / ROOM_S, py0 = (H - ph) / 2;   // (the wall, ROOM_S away)
		for (let w = 0; w < 3; w++) {
			const cx = wallX(w), px0 = w * W + (W - pw) / 2;
			const dir = w === 0 ? -1 : 1, dx = dir * open * (pw + 30);
			if (open >= 1) continue;
			// the wall's puzzle, sliding aside (clipped to the opening, so it rolls away into the wall)
			ctx.save();
			ctx.beginPath(); ctx.rect(px0, py0, pw, ph); ctx.clip();
			ctx.translate(dx, 0);
			// the room's time along the top, and the one instruction
			if (!here.solved) fitLabel(ctx, HINTS[here.type] || '', cx, py0 + 72, 30, here.type === 'boss' ? '#ffffff' : '#000000', pw - 100, { outline: null, outlineWidth: 0, keepFill: here.type === 'boss' });
			// the puzzle, this wall's part of it, scaled about the wall's middle
			ctx.save();
			ctx.beginPath(); ctx.rect(px0, py0 + 10, pw, ph - 10); ctx.clip();
			if (here.solved) ctx.globalAlpha *= 1 - between(rs, 0.1, 0.5) * 0.5;
			ctx.translate(cx, PB.y); ctx.scale(FILL, FILL); ctx.translate(-cx, -PB.y);
			P.draw(ctx, here.p, col);
			ctx.restore();
			ctx.restore();
		}
		// paths that cross to the next wall bridge the gap between the panels, round the corner
		// (drawn everywhere but over the panels: the panels draw their own parts)
		if (P.bridges && open < 1) {
			ctx.save();
			ctx.beginPath(); ctx.rect(0, 0, W * 3, H);
			for (let w = 0; w < 3; w++) ctx.rect(w * W + (W - pw) / 2, py0, pw, ph);
			ctx.clip('evenodd');
			ctx.globalAlpha *= (1 - open) * (here.solved ? 1 - between(rs, 0.1, 0.5) * 0.5 : 1);
			for (const b of P.bridges(here.p, col)) {
				const y = PB.y + (b.y - PB.y) * FILL;
				ctx.save();
				if (b.glow) { ctx.shadowColor = b.color; ctx.shadowBlur = 18; }
				ctx.fillStyle = b.color;
				ctx.fillRect(wallX(b.wa), y - b.width * FILL / 2, W, b.width * FILL);
				ctx.restore();
			}
			ctx.restore();
		}
		if (P.overlay && !here.solved) P.overlay(ctx, here.p);
		if (solved) for (let w = 0; w < 3; w++) show.slam(ctx, here.type === 'boss' ? 'DEFEATED!' : 'SOLVED!', wallX(w), PB.y, 130, rs, { font: TITLE_FONT, exact: true, plain: true, fill: '#000000', alpha: 1 - between(rs, DOOR[0] + 0.3, DOOR[1]) });
	}

	function drawNav(ctx) {
		const exits = exitsOf(here);
		const has = (d) => exits.find((e) => e.dir === d);
		label(ctx, 'PICK A DOOR', wallX(1), 168, 60, CYAN, { font: TITLE_FONT, weight: 400 });
		fitLabel(ctx, 'TAP A DOOR ON THE MAP, OR TAP A SIDE WALL', wallX(1), 222, 28, 'white', W - 260);
		const { S, x0, y0 } = navMap();
		panel(ctx, x0 - 40, y0 - 50, S + 80, S + 80, CYAN);
		floorPlan(ctx, x0, y0, S);
		const zone = (d, path, lx, ly, arrow) => {
			const e = has(d);
			ctx.save();
			path();
			if (e) {
				ctx.clip();
				if (e.to.solved) { ctx.fillStyle = e.to.main; ctx.globalAlpha *= 0.55; ctx.fillRect(x0, y0, S, S); }
				else { ctx.fillStyle = 'rgba(11,11,18,0.6)'; ctx.fillRect(x0, y0, S, S); }
			} else { ctx.fillStyle = 'rgba(0,0,0,0.45)'; ctx.fill(); }
			ctx.restore();
			if (e && vote.dir === e.dir) { ctx.save(); path(); ctx.strokeStyle = 'white'; ctx.lineWidth = 8 + 6 * Math.sin(rt * 14); ctx.stroke(); ctx.restore(); }
			if (!e && (d === 'up' || d === 'down')) return;   // (no hatch there: just floor)
			const small = d === 'up' || d === 'down' || d === 'front' || d === 'back';
			label(ctx, e ? arrow : 'NO DOOR', lx, ly - (e ? 11 : 0), e ? (small ? 24 : 28) : 18, e ? 'white' : '#6b7088');
			if (e) label(ctx, e.to.solved ? 'FIXED' : 'BROKEN', lx, ly + 15, 17, e.to.solved ? 'white' : MAGENTA);
		};
		const L = 0.22, B = 0.2, Fz = 0.18;
		zone('left', () => { ctx.beginPath(); ctx.rect(x0, y0, S * L, S); }, x0 + S * L / 2, y0 + S * 0.5, '◀ LEFT');
		zone('right', () => { ctx.beginPath(); ctx.rect(x0 + S * (1 - L), y0, S * L, S); }, x0 + S * (1 - L / 2), y0 + S * 0.5, 'RIGHT ▶');
		zone('back', () => { ctx.beginPath(); ctx.rect(x0 + S * L, y0 + S * (1 - B), S * (1 - 2 * L), S * B); }, x0 + S * 0.5, y0 + S * (1 - B / 2), '▼ BACK');
		zone('front', () => { ctx.beginPath(); ctx.rect(x0 + S * L, y0, S * (1 - 2 * L), S * Fz); }, x0 + S * 0.5, y0 + S * Fz / 2, '▲ FRONT');
		for (const d of ['up', 'down']) {
			const h = HATCH[d], hx = x0 + h.x * S, hy = y0 + (1 - h.z) * S;
			zone(d, () => { ctx.beginPath(); ctx.arc(hx, hy, HATCH.r * S, 0, Math.PI * 2); }, hx, hy, d === 'up' ? '⇧ UP' : '⇩ DOWN');
		}
		if (vote.dir) {
			const k = clamp(vote.hold / VOTE_HOLD, 0, 1);
			ctx.fillStyle = 'rgba(255,255,255,0.2)'; ctx.fillRect(x0, y0 + S + 18, S, 12);
			ctx.fillStyle = GOLD; ctx.fillRect(x0, y0 + S + 18, S * k, 12);
		}
		// the side walls: the doors on them
		const side = (w, d) => {
			const e = has(d), cx = w * W + W / 2;
			if (e) {
				label(ctx, d === 'left' ? '◀ GO LEFT' : 'GO RIGHT ▶', cx, 230, 64, 'white', { font: TITLE_FONT, weight: 400 });
				label(ctx, 'TAP THIS WALL', cx, 300, 30, '#cfd6ff');
				label(ctx, e.to.solved ? 'THAT PIECE IS FIXED' : 'THAT PIECE IS BROKEN', cx, 820, 34, e.to.solved ? 'white' : MAGENTA);
			}
		};
		side(0, 'left');
		side(2, 'right');
		// the door behind you: shown at the back edge of each side wall
		if (has('back')) {
			const e = has('back');
			label(ctx, '◀ BACK', 170, 900, 38, e.to.solved ? 'white' : MAGENTA);
			label(ctx, 'BACK ▶', W * 3 - 170, 900, 38, e.to.solved ? 'white' : MAGENTA);
		}
	}

	function drawPulse(ctx) {
		const n = solvedCount();
		const a = 1 - between(rs, COLOUR_LEN - 0.4, COLOUR_LEN);
		show.onWalls(ctx, function (c) {
			show.slam(c, 'PIECE FIXED!', W / 2, 420, 110, rs - 0.5, { font: TITLE_FONT, exact: true, fill: 'white', alpha: a });
		});
	}

	function drawBanner(ctx) {
		if (!banner) return;
		banner.t += 1 / 60;
		const age = banner.t;
		if (age > 2.6) { banner = null; return; }
		if (!banner.warn) return;   // (puzzle names show in the room itself)
		const a = 1 - between(age, 2.1, 2.6);
		for (let w = 0; w < 3; w++) show.slam(ctx, banner.title, wallX(w), PB.y - 40, 110, age, { font: TITLE_FONT, exact: true, plain: true, fill: '#000000', alpha: a });
		for (let w = 0; w < 3; w++) show.slam(ctx, banner.sub, wallX(w), PB.y + 60, 40, age - 0.3, { exact: true, plain: true, fill: '#000000', alpha: a });
	}

	function drawFinale(ctx, bt) {
		show.onWalls(ctx, function (c, w) {
			if (escaped) {
				if (finaleT < 0) {
					if (w === 1) spaced(c, 'RESTORING THE CUBE', W / 2, 820, 36, 'rgba(220,235,255,' + (0.5 + 0.5 * Math.sin(bt * 6)) + ')', 12);
					return;
				}
				show.slam(c, 'CUBE SOLVED!', W / 2, 250, 120, finaleT - 0.3, { font: TITLE_FONT, exact: true, fill: GOLD });
				show.slam(c, 'YOU ESCAPED', W / 2, 370, 70, finaleT - 1.0, { font: TITLE_FONT, exact: true, fill: CYAN });
				show.slam(c, 'WITH ' + fmt(finishedAt) + ' TO SPARE', W / 2, 455, 44, finaleT - 1.6, { exact: true, fill: 'white' });
			} else {
				show.slam(c, 'THE CUBE WINS', W / 2, 280, 116, bt - 0.4, { font: TITLE_FONT, exact: true, fill: MAGENTA });
				show.slam(c, solvedCount() + ' OF ' + ROOMS + ' PIECES FIXED', W / 2, 400, 54, bt - 1.2, { exact: true, fill: 'white' });
			}
		});
	}

	/* ---------- input ---------- */

	self.setPlayers = function (players) {
		latest = players;
	};

	// taps: on any wall. Every touch counts (the puzzles are all within reach by design; gating
	// on tracking dropped real touches); the nearest player gets the points.
	// Along a wall: left wall pz, front px, right 1 - pz; out from it: px, 1 - pz, 1 - px
	function reachable(x) {
		const w = clamp(Math.floor(x / W), 0, 2), u = (x - w * W) / W, who = trackedPlayers();
		if (!who.length) return { ok: true, i: -1 };
		let best = null;
		for (const q of who) {
			const d = Math.abs(along(q.p, w) - u) + Math.max(0, away(q.p, w) - 0.25);
			if (!best || d < best.d) best = { d, i: q.i, near: Math.abs(along(q.p, w) - u) < 0.3 && away(q.p, w) < 0.45 };
		}
		return { ok: best.near, i: best.i };
	}
	function tap(at) {
		if (!at || at.x < 0 || at.x > 3 * W) return;
		if (show.paused) return;
		if (phase === 'play' && roomState === 'nav' && here) { navTap(at); return; }
		if (phase !== 'play' || roomState !== 'puzzle' || !here || here.solved) return;
		const r = reachable(at.x);
		const P = PUZ[here.type];
		const w = clamp(Math.floor(at.x / W), 0, 2), cx = wallX(w);
		const x = cx + (at.x - cx) / FILL, y = PB.y + (at.y - PB.y) / FILL;
		if (P.tap) P.tap(here.p, clamp(x, w * W + 1, (w + 1) * W - 1), y, r.i);
	}
	stage.$el.on('pointerdown.rubiks-escape', (e) => tap(IGB.toWorld(e)));

	/* ---------- debug ---------- */

	// off the box: an AUTOCOMPLETE button beside the controls (right-hand column) that finishes
	// the room's puzzle, shown only while one is being played
	let $auto = null, autoShown = false;
	if (!window.vuplex && document.querySelector('igb-side')) {
		$auto = $('<button type="button">AUTO<br>COMPLETE</button>').css({
			pointerEvents: 'auto', cursor: 'pointer', border: 0, color: '#07061a', background: CYAN,
			font: '800 calc(20 * var(--u)) Lexend, sans-serif', lineHeight: 1.1, letterSpacing: '0.04em',
			padding: 'calc(16 * var(--u)) calc(14 * var(--u))', borderRadius: 'calc(18 * var(--u)) 0 0 calc(18 * var(--u))',
		}).hide().appendTo('igb-side');
		$auto.on('pointerdown mousedown', (e) => e.stopPropagation()).on('click', (e) => {
			e.stopPropagation();
			if (show.beat === 'play' && roomState === 'puzzle' && here && !here.solved) solveRoom();
		});
	}
	function stepAuto() {
		if (!$auto) return;
		const want = show.beat === 'play' && roomState === 'puzzle' && !show.paused;
		if (want !== autoShown) { autoShown = want; $auto.toggle(want); }
	}

	if (show.menu && show.menu.drow) {
		const $row = show.menu.drow('CUBE');
		show.menu.dbutton('SOLVE ROOM', function () {
			if (show.beat !== 'play' || roomState !== 'puzzle') return;
			solveRoom();
		}, CYAN).appendTo($row);
		show.menu.dbutton('LAST ROOM', function () {
			if (show.beat !== 'play') return;
			for (const k in rooms) if (rooms[k] !== here) rooms[k].solved = true;
			for (const c of cubies) if (c !== here.cubie) c.glitchT = 0;
		}, MAGENTA).appendTo($row);
	}

	self.state = () => Object.assign(show.state(), {
		scores: scores.slice(),
		phase,
		roomState, bossMode: here && here.type === 'boss' && here.p ? here.p.mode + (here.p.stun > 0 ? ':stun' : '') : null,
		room: here ? { slot: here.slot, type: here.type, solved: here.solved, left: here.left } : null,
		fixed: solvedCount(),
		escaped,
		finaleT,
	});

	self.test = {
		enter(key, from = 'sticker') { if (rooms[key]) enterRoom(rooms[key], from); },
		door(dir) { return goThrough(dir); },
		// for the menu icon (tools/rubiks-escape-icon.mjs): the whole solved cube, lit, square on the front wall, nothing else drawn
		icon() {
			iconMode = true;
			ensureLit();
			post.bloom.strength = 0.18;
			stage.$ui.hide();
			cubeMode = 'still';
			cubeG.rotation.set(Math.atan(1 / Math.SQRT2), -Math.PI / 4, 0, 'XYZ');
			for (const c of cubies) { c.glitch = c.glitchT = 0; c.pulse = 0; c.pop = 0; }
			setShot(() => { cam.room = false; cam.pos.set(0, 0, 6.4); cam.yaw = 0; cam.pitch = 0; });
		},
		tap(x, y) { tap({ x, y }); return self.state().scores; },
		type(ty) { if (here && !here.solved) { here.type = ty; here.p = PUZ[ty].make(); here.limit = here.left = PUZ[ty].limit || ROOM_LIMIT; } },
		skipTo(id) { show.go(id); },
		jump(id) { show.go(id); },
		solve() { if (roomState === 'puzzle') solveRoom(); },
		// for screenshots (tools/rubiks-escape-shots.mjs): this room's puzzle about half done
		half() {
			if (!here || !here.p) return;
			const st = here.p;
			switch (here.type) {
				case 'lights': for (let i = 0; i < 48; i++) if (i % 12 < 6 || (i % 12 < 9 && Math.floor(i / 12) < 2)) st.on[i] = true; break;
				case 'pipes': for (let i = 0; i < st.m.length; i++) if (i % PC < 5) st.m[i] = st.sol[i]; break;
				case 'flow': st.lines[0] = st.sol[0].slice(); st.lines[1] = st.sol[1].slice(); st.lines[2] = st.sol[2].slice(0, 2); break;
				case 'path': {
					// (a line through every square, found by search, then cut in half)
					const seen = [st.line[0]];
					const go = () => {
						if (seen.length === st.open.size) return true;
						const free = (c) => nbGrid(c, st.C, st.R).filter((q) => st.open.has(q) && !seen.includes(q));
						for (const q of free(seen[seen.length - 1]).sort((a, b) => free(a).length - free(b).length)) { seen.push(q); if (go()) return true; seen.pop(); }
						return false;
					};
					if (go()) st.line = seen.slice(0, Math.ceil(seen.length / 2));
					break;
				}
				case 'mirror':
					for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) {
						if (r < 3 && c < 3) st.on[r * 12 + 8 + c] = st.on[r * 12 + (3 - c)];
						if (c >= 2 && r < 2) st.on[r * 12 + 4 + c] = st.on[r * 12 + 4 + (3 - c)];
					}
					break;
				case 'picross': st.grid[0] = st.pics[0].slice(); for (let i = 0; i < 12; i++) st.grid[1][i] = st.pics[1][i]; break;
				case 'rotate': for (let i = 0; i < 27; i++) if (i % 9 < 5) { st.rot[i] = 0; st.a[i] = st.d[i] = Math.round(st.a[i] / 4) * 4; } break;
				case 'tubes': st.stacks = [[0, 0, 0, 0], [2], [1, 1, 1, 1], [2, 3, 2], [3], [3, 2, 3]]; break;
			}
		},
		// for screenshots: every piece fixed, straight to the escape
		escape() {
			for (const r of Object.values(rooms)) r.solved = true;
			escaped = true;
			finishedAt = show.timeLeft();
			show.go('finale');
		},
		// for screenshots: this room's colour (a sticker colour, e.g. '#ff8a1f')
		colour(hex) { if (here) here.main = hex; },
		// for screenshots: walk into the core and meet the black cube
		boss() { const core = Object.values(rooms).find((r) => r.core); if (core) enterRoom(core, 'door'); },
		scores(arr) { arr.forEach((v, i) => { if (i < count) scores[i] = v; }); },
	};

	self.fini = function () {
		if ($auto) $auto.remove();
		stage.$el.off('.rubiks-escape');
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
