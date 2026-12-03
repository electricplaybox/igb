/*
 * Driving
 *
 * Batman: the Batmobile races down a night road that curves through the
 * city. The front wall is the view from just behind the car (the road
 * spills across the side walls); the side walls carry "TAP TO FIRE EMP"
 * buttons. Leaning steers: the car strafes and turns towards the lean.
 * Chevrons on the road give a boost, bumping into traffic bogs the car down,
 * scraping the road's edge throws sparks. A tap anywhere fires an EMP down
 * the reticule that blows up whatever car it reaches (the white targets
 * carry arrows). As in the original there is no end: it just drives.
 *
 * The old game was a CSS 3D scene (perspective 400 on a 400 x 250 box
 * scaled up to the front wall, a camera turning with the car, the road as
 * ten reused tiles on a plane tipped flat). Here that projection is done by
 * hand: the ground (road tiles and chevrons) is laid onto the screen one
 * thin row at a time, each row through the affine map that is exact along
 * it; the boxes are drawn face by face as projected outlines, back faces
 * first; flat sprites stand up through the affine map at their centres.
 *
 * Input: x of the first player (lean left / right), taps (clicks on the
 * stage) to fire.
 */
IGB.register('batman-driving', function DrivingGame(stage, playersMeta) {

	const self = this;
	const art = IGB.art;
	const A = IGB.assetBase + 'assets/batman-driving/';   // (from GitHub Pages inside the hub artifact, which can't hold them: core/igb.js)

	/* ---------- the game, as it was ---------- */

	const FPS = 40;
	const W = 400;
	const H = 250;
	const GRID = 350;
	const WCAR = 0.4;
	const LCAR = 0.5;
	const HCAR = 0.15;

	const WROAD = 3.6;
	const SIGHT = 5;
	const STRAFE = 3;
	const SPEED = 6;
	const MISSILESPEED = 18;
	const BOOST = 1.5;

	const STEER = 35;
	const VISUAL = 50;

	const BOOSTTIME = FPS * 1;
	const MISSILETIME = FPS * 1.5;

	const PURPLE = '#230B39';

	/* ---------- the old page, in world units ---------- */

	const SIDE_W = IGB.WIDTH * 0.333;          // igbside: width 33.3%
	const SCALE = 1600 / W;                    // $game scaled to a third of the window
	const PERSPECTIVE = W;

	const IMG = {
		road: A + 'bat-road.png',
		skyline: A + 'bat-skyline.png',
		boost: A + 'bat-boost.png',
		arrow: A + 'bat-arrow.png',
		reticule: A + 'bat-reticule-square.png',
		steer: A + 'bat-steering-arrow.png',
		emp: A + 'bat-emp.gif',
		explode: A + 'explode-white.png',
	};
	for (const k in IMG) IGB.image(IMG[k]);

	/* ---------- sounds ---------- */

	const audio = stage.audio();
	audio.add('music', A + 'car-music.mp3', 0.3, true);
	audio.add('idle', A + 'car-idle.mp3', 1, true);
	audio.add('boost', A + 'car-boost.mp3', 0.3);
	audio.add('hit', A + 'car-hit.mp3', 0.3);
	audio.add('scrape', A + 'car-scrape.mp3', 1, true);
	audio.add('screech', A + 'car-screech.mp3', 1, true);
	audio.add('missile', A + 'car-missile.mp3', 1);
	audio.add('explode', A + 'car-explode.mp3', 1);
	audio.setVolume('scrape', 0);
	audio.setVolume('screech', 0);

	const sfx = {};
	for (const id of ['music', 'idle', 'boost', 'hit', 'scrape', 'screech', 'missile', 'explode']) sfx[id] = audio.get(id);

	// <audio autoplay loop>: music, idle, scrape and screech start at once
	// (or with the first tap, where the browser holds autoplay back)
	audio.play('music');
	audio.play('idle');
	audio.play('scrape');
	audio.play('screech');

	/* ---------- the road ---------- */

	const layers = [];        // the ten reused road tiles: { x, y, r, skew } in road units
	const LAYERS = 10;

	let cars = [];
	const boosts = [];

	for (var i = 0; i < 20; i++) {
		cars[i] = { progress: 40 + i * 15, lane: [0, 1, -1][Math.floor(Math.random() * 2)], speed: 0.5 };
	}

	cars.push({ isTarget: true, progress: 26, lane: -1, speed: 0.95 });
	cars.push({ isTarget: true, progress: 36, lane: 0, speed: 0.95 });
	cars.push({ isTarget: true, progress: 46, lane: 1, speed: 0.95 });

	for (var c in cars) {
		cars[c].el = {
			box: cars[c].isTarget ? { w: 0.2 * GRID, l: WCAR * GRID, h: 0.3 * GRID, color: 'white' }
				: { w: WCAR * GRID, l: WCAR * GRID, h: HCAR * 2 * GRID, color: 'black' },
			marker: !!cars[c].isTarget,
			x: 0, y: 0, r: 0,            // left / bottom (px) and rotate (deg) on the plane
			boom: null,                  // set by goBoom
			inPlane: true,
		};
	}

	let players = [];

	let curve = [{ x: 0, y: 0, r: 0 }];

	function getPosition(progress, lane) {

		let iSeg = Math.floor(progress);
		let iNext = iSeg + 1;
		let leftover = progress % 1;

		let x1 = curve[iSeg].x + Math.sin(curve[iSeg].r + Math.PI / 2) * lane;
		let y1 = curve[iSeg].y + Math.cos(curve[iSeg].r + Math.PI / 2) * lane;

		if (leftover == 0) {
			return {
				x: x1,
				y: y1,
				r: curve[iSeg].r,
			};
		}

		let x2 = curve[iNext].x + Math.sin(curve[iNext].r + Math.PI / 2) * lane;
		let y2 = curve[iNext].y + Math.cos(curve[iNext].r + Math.PI / 2) * lane;

		let x = x1 + (x2 - x1) * leftover;
		let y = y1 + (y2 - y1) * leftover;

		return {
			x: x,
			y: y,
			r: curve[iSeg].r,
		};
	}

	function add(deg) {
		let r = curve[curve.length - 1].r;
		let x = curve[curve.length - 1].x + Math.sin(r + deg);
		let y = curve[curve.length - 1].y + Math.cos(r + deg);

		curve[curve.length - 1].skew = deg;

		curve.push({ x: x, y: y, r: r + deg, skew: 0 });
	}

	function addStraight(count) {
		while (count--) add(0);
	}

	function addSlide(count, dir) {
		while (count--) add(0.05 * dir);
	}

	// (the original built 1000 segments once and threw on every tick once the
	// car, or the traffic, reached the end, about two and a half minutes in;
	// here the road keeps being built the same way, further ahead)
	function build(length) {
		while (curve.length < length) {

			let lanes = shuffleArray([-1, 0, 1]);

			boosts.push({ progress: curve.length + 10, lane: lanes.pop() });
			boosts.push({ progress: curve.length + 25, lane: lanes.pop() });
			boosts.push({ progress: curve.length + 40, lane: lanes.pop() });

			addStraight(50);

			addSlide(20, (Math.random() > 0.5 ? 1 : -1));
		}
		for (const b of boosts) if (!b.p) b.p = getPosition(b.progress, b.lane);
	}

	build(1000);

	for (var l = 0; l < LAYERS; l++) layers[l] = { x: 0, y: 0, r: 0, skew: 0 };

	let car = { x: 0, y: 1, r: 0 };

	let iProgress = 0;
	let iRender = 0;
	let boosting = 0;
	let bogging = 0;
	let missile = {};

	// what tick() left on the page for draw() to paint
	const view = {
		rVisual: 0, r: 0, txRelative: 0,
		tooFarLeft: false, tooFarRight: false,
		cx: 0, cy: 0, pxTracking: 0,
	};

	function dist(a, b) {
		return Math.hypot(b.x - a.x, b.y - a.y);
	}

	let was = new Date().getTime();
	function tick() {

		let now = new Date().getTime();
		let elapsed = (now - was) / 1000;
		was = now;

		// (undefined until a player is tracked: the old car.x went NaN and stayed there)
		let txRelative = players[0] && isFinite(players[0].x) ? players[0].x : 0;

		boosting--;
		bogging--;

		let modifier = (bogging > 0) ? 0.4 : (boosting > 0 ? BOOST : 1);

		sfx.screech.volume = (Math.abs(txRelative) || 0) * (modifier > 1 ? 0.2 : 0.1);   // (0 until a player is tracked)

		let forward = {
			x: Math.sin(car.r * Math.PI / 180) * SPEED * modifier * elapsed,
			y: Math.cos(car.r * Math.PI / 180) * SPEED * modifier * elapsed,
		};

		let oxStrafe = txRelative * STRAFE;

		let strafe = {
			x: Math.sin(car.r * Math.PI / 180 + 90) * oxStrafe * modifier * elapsed,
			y: Math.cos(car.r * Math.PI / 180 + 90) * oxStrafe * modifier * elapsed,
		};

		car.x += forward.x + strafe.x;
		car.y += forward.y + strafe.y;

		sfx.idle.volume = (bogging > 0) ? 0.2 : 0.3;

		if (dist(car, curve[iProgress]) > dist(car, curve[iProgress + 1])) iProgress++;

		let d = dist(car, curve[iProgress]);
		let rOffset = Math.atan2(car.x - curve[iProgress].x, car.y - curve[iProgress].y);
		let rRelative = rOffset + -curve[iProgress].r;

		let lane = Math.sin(rRelative) * d;
		let max = (WROAD / 2 - WCAR / 2);

		let r = STEER * txRelative;
		let rVisual = VISUAL * txRelative;

		let tooFarLeft = (lane < -max);
		let tooFarRight = (lane > max);

		if (tooFarLeft || tooFarRight) {

			car.x = curve[iProgress].x + Math.sin(rOffset) * max;
			car.y = curve[iProgress].y + Math.cos(rOffset) * max;

			if (tooFarLeft && r < 0) r = 0;
			if (tooFarRight && r > 0) r = 0;
		}

		build(Math.max(iProgress, ...cars.map((k) => k.progress)) + 80);

		while (iRender < (iProgress + LAYERS - 2)) {
			iRender++;
			let n = iRender % LAYERS;
			layers[n] = { x: curve[iRender].x, y: curve[iRender].y, r: curve[iRender].r, skew: curve[iRender].skew };
		}

		car.r += elapsed * r;

		if (tooFarLeft || tooFarRight) sfx.scrape.volume = 0.5;

		if (sfx.scrape.volume > 0.1) sfx.scrape.volume -= 0.05;
		else sfx.scrape.volume = 0;

		let cameraDistance = 0.5;
		let cx = Math.sin(car.r * Math.PI / 180) * cameraDistance;
		let cy = Math.cos(car.r * Math.PI / 180) * cameraDistance;

		let pxTracking = txRelative * W / 3;

		for (var c in cars) {
			cars[c].progress += SPEED * cars[c].speed * elapsed;
			cars[c].p = getPosition(cars[c].progress, cars[c].lane);

			cars[c].el.x = cars[c].p.x * GRID;
			cars[c].el.y = cars[c].p.y * GRID;
			cars[c].el.r = (cars[c].p.r) * 180 / Math.PI;
		}

		for (var b in boosts) if (dist(boosts[b].p, car) < 0.5) boosting = BOOSTTIME;
		for (var c in cars) {

			let d = dist(cars[c].p, car);

			if (d < WCAR) bogging = FPS / 2;
		}

		if (boosting == FPS) audio.play('boost');
		if (bogging == FPS / 2) audio.play('hit');

		if (missile.flying > 0 && missile.flying < MISSILETIME) {

			missile.x += Math.sin(missile.r * Math.PI / 180) * MISSILESPEED * elapsed;
			missile.y += Math.cos(missile.r * Math.PI / 180) * MISSILESPEED * elapsed;

			for (var c = 0; c < cars.length; c++) {
				if (dist(missile, cars[c].p) < 0.3) {
					missile.flying = 0;
					goBoom(cars[c]);
					cars.splice(c, 1);
					c--;
				}
			}

		} else {
			missile.x = car.x;
			missile.y = car.y;
			missile.r = car.r + r;
		}

		missile.flying--;

		Object.assign(view, { rVisual, r, txRelative, tooFarLeft, tooFarRight, cx, cy, pxTracking });
	}

	function goBoom(car) {
		car.el.box = null;
		car.el.marker = false;
		car.el.boom = { at: performance.now() };
		booms.push(car.el);
		audio.play('explode');
	}
	const booms = [];

	self.setPlayers = function (p) {
		players = p;
	};

	stage.interval(tick, 1000 / FPS);

	function fire() {
		audio.play('music');
		audio.play('idle');
		audio.play('scrape');
		audio.play('screech');

		missile.flying = MISSILETIME;
		audio.play('missile', true);
	}
	stage.$el.on('click', fire);

	/* ---------- the EMP gif, frame by frame ---------- */

	// A canvas shows only a GIF's first frame, so decode its frames where the
	// browser can (ImageDecoder); otherwise the first frame stands in.
	const emp = { frames: null, total: 0 };
	let alive = true;
	(async function () {
		if (!window.ImageDecoder || location.protocol === 'file:') return;
		try {
			const data = await (await fetch(IMG.emp)).arrayBuffer();
			const dec = new ImageDecoder({ data, type: 'image/gif' });
			await dec.tracks.ready;
			const count = dec.tracks.selectedTrack.frameCount;
			const frames = [];
			let t = 0;
			for (let n = 0; n < count; n++) {
				const { image } = await dec.decode({ frameIndex: n });
				const bmp = await createImageBitmap(image);
				const ms = Math.max(20, (image.duration || 100000) / 1000);
				image.close();
				frames.push({ bmp, from: t });
				t += ms;
			}
			dec.close();
			if (!alive) { frames.forEach((f) => f.bmp.close()); return; }
			emp.frames = frames;
			emp.total = t;
		} catch (e) { /* keep the first frame */ }
	})();

	function empImage(time) {
		if (emp.frames && emp.total) {
			const t = time % emp.total;
			let f = emp.frames[0];
			for (const g of emp.frames) if (g.from <= t) f = g;
			return f.bmp;
		}
		return art.ready(IMG.emp);
	}

	/* ---------- the road texture ---------- */

	// drivinglayer:after: GRID*WROAD x GRID*1.1, bat-road.png at 75% width,
	// centred and repeated. Painted once, at twice the size, into a buffer.
	const TEX = 2;
	const ROAD_W = GRID * WROAD;
	const ROAD_H = GRID * 1.1;
	let roadTex = null;
	function roadTexture() {
		if (roadTex) return roadTex;
		const img = art.ready(IMG.road);
		if (!img) return null;
		const cv = document.createElement('canvas');
		cv.width = Math.round(ROAD_W * TEX);
		cv.height = Math.round(ROAD_H * TEX);
		const g = cv.getContext('2d');
		g.scale(TEX, TEX);
		const tw = ROAD_W * 0.75;
		const th = tw * img.naturalHeight / img.naturalWidth;
		const x0 = (ROAD_W - tw) / 2;
		const y0 = (ROAD_H - th) / 2;
		for (let i = -1; i <= 1; i++) for (let j = -2; j <= 2; j++) g.drawImage(img, x0 + i * tw, y0 + j * th, tw, th);
		roadTex = cv;
		return cv;
	}

	/* ---------- the camera ---------- */

	// Coordinates on the plane are CSS px: x right, y down (forward is -y),
	// z up. The camera turns with the car (rotateY(car.r)) about the middle
	// of the 400 x 250 box, the plane lying flat with its origin half a grid
	// behind the car at the bottom middle of the box.
	let cam = null;
	function setCamera() {
		const a = car.r * Math.PI / 180;
		cam = {
			ca: Math.cos(a), sa: Math.sin(a),
			left: view.pxTracking,
			offX: (car.x - view.cx) * GRID,
			offY: (car.y - view.cy) * GRID,
		};
	}

	// plane (px, py, pz) -> the viewport's 3D space (before perspective)
	function toView(px, py, pz) {
		const X = px - cam.offX;
		const Z = py + cam.offY;
		return [cam.left + W / 2 + X * cam.ca + Z * cam.sa, H - pz, -X * cam.sa + Z * cam.ca];
	}

	function persp(v) {
		const s = PERSPECTIVE / (PERSPECTIVE - v[2]);
		return [W / 2 + (v[0] - W / 2) * s, H / 2 + (v[1] - H / 2) * s];
	}

	// a point on the ground at viewport (sx, sy) -> the plane
	function groundAt(sx, sy) {
		const s = (sy - H / 2) / (H / 2);
		const vz = PERSPECTIVE - PERSPECTIVE / s;
		const Xp = (sx - W / 2) / s - cam.left;
		const X = Xp * cam.ca - vz * cam.sa;
		const Z = Xp * cam.sa + vz * cam.ca;
		return [X + cam.offX, Z - cam.offY];
	}

	// A frame on the plane: a point at (x, y) px, rotated deg. Returns a
	// function from its local (x, y, z) to the view.
	function frame(x, y, deg) {
		const r = deg * Math.PI / 180, c = Math.cos(r), s = Math.sin(r);
		return (lx, ly, lz) => toView(x + lx * c - ly * s, y + lx * s + ly * c, lz);
	}

	const NEAR = 300;     // nothing nearer the eye than this is drawn (all of it is off screen)

	function clipNear(pts) {
		const out = [];
		for (let i = 0; i < pts.length; i++) {
			const a = pts[i], b = pts[(i + 1) % pts.length];
			const ina = a[2] <= NEAR, inb = b[2] <= NEAR;
			if (ina) out.push(a);
			if (ina !== inb) {
				const t = (NEAR - a[2]) / (b[2] - a[2]);
				out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, NEAR]);
			}
		}
		return out;
	}

	function fillPoly(ctx, viewPts, fill) {
		const pts = clipNear(viewPts);
		if (pts.length < 3) return;
		ctx.beginPath();
		pts.forEach((v, i) => {
			const p = persp(v);
			if (i) ctx.lineTo(p[0], p[1]); else ctx.moveTo(p[0], p[1]);
		});
		ctx.closePath();
		ctx.fillStyle = fill;
		ctx.fill();
	}

	// outline of a rounded rect in 2D; radii [tl, tr, br, bl], each { x, y }
	function roundRectPts(x, y, w, h, radii) {
		const N = 6;
		const pts = [];
		const corners = [
			[x, y, 1, 1, Math.PI],                 // tl
			[x + w, y, -1, 1, Math.PI * 1.5],      // tr
			[x + w, y + h, -1, -1, 0],             // br
			[x, y + h, 1, -1, Math.PI / 2],        // bl
		];
		corners.forEach(([cx0, cy0, sx, sy, a0], k) => {
			const rr = radii[k];
			if (!rr.x || !rr.y) { pts.push([cx0, cy0]); return; }
			const ox = cx0 + sx * rr.x, oy = cy0 + sy * rr.y;
			for (let n = 0; n <= N; n++) {
				const a = a0 + (n / N) * Math.PI / 2;
				pts.push([ox + Math.cos(a) * rr.x, oy + Math.sin(a) * rr.y]);
			}
		});
		return pts;
	}

	function ellipsePts(cx0, cy0, rx, ry, n = 24) {
		const pts = [];
		for (let i = 0; i < n; i++) {
			const a = (i / n) * Math.PI * 2;
			pts.push([cx0 + Math.cos(a) * rx, cy0 + Math.sin(a) * ry]);
		}
		return pts;
	}

	// An image (or part of one) on a flat rectangle uw x vh, placed by map(u, v) -> view.
	function drawSprite(ctx, img, src, map, uw, vh, alpha) {
		if (!img) return;
		const corners = [map(0, 0), map(uw, 0), map(0, vh), map(uw, vh)];
		if (corners.some((v) => v[2] > NEAR)) return;
		const c = persp(map(uw / 2, vh / 2));
		const u = persp(map(uw, vh / 2));
		const v = persp(map(uw / 2, vh));
		const a = (u[0] - c[0]) / (uw / 2), b = (u[1] - c[1]) / (uw / 2);
		const cc = (v[0] - c[0]) / (vh / 2), d = (v[1] - c[1]) / (vh / 2);
		ctx.save();
		if (alpha !== undefined) ctx.globalAlpha *= alpha;
		ctx.transform(a, b, cc, d, c[0] - a * uw / 2 - cc * vh / 2, c[1] - b * uw / 2 - d * vh / 2);
		if (src) ctx.drawImage(img, src[0], src[1], src[2], src[3], 0, 0, uw, vh);
		else ctx.drawImage(img, 0, 0, uw, vh);
		ctx.restore();
	}

	/* ---------- the ground ---------- */

	// rows one device pixel tall, on the pixel grid (the box's top is the canvas's)
	let STRIP = 0.5;

	// item: { img, M: [a, b, c, d], T: [x, y] }: plane = T + M (u, v), (u, v) in image px
	function drawGround(ctx, item) {
		const iw = item.img.width, ih = item.img.height;
		const [m00, m01, m10, m11] = item.M;
		const det = m00 * m11 - m01 * m10;
		const toImg = (p) => {
			const x = p[0] - item.T[0], y = p[1] - item.T[1];
			return [(m11 * x - m01 * y) / det, (-m10 * x + m00 * y) / det];
		};
		let lo = Infinity, hi = -Infinity, any = false;
		for (const [u, v] of [[0, 0], [iw, 0], [0, ih], [iw, ih]]) {
			const vw = toView(item.T[0] + m00 * u + m01 * v, item.T[1] + m10 * u + m11 * v, 0);
			if (vw[2] < -0.5) {
				any = true;
				const sy = persp(vw)[1];
				lo = Math.min(lo, sy); hi = Math.max(hi, sy);
			} else hi = H;
		}
		if (!any) return;
		lo = Math.max(lo, H / 2 + 0.01);
		hi = Math.min(hi, H);
		for (let n = Math.floor(lo / STRIP); n * STRIP < hi; n++) {
			const y = n * STRIP;
			const yc = Math.max(y + STRIP / 2, H / 2 + 0.01);
			const t0 = toImg(groundAt(0, yc));
			const t1 = toImg(groundAt(100, yc));
			const ta = toImg(groundAt(0, yc - 0.05));
			const tb = toImg(groundAt(0, yc + 0.05));
			// screen -> image: (u, v) = t0 + A (sx, sy - yc)
			const A00 = (t1[0] - t0[0]) / 100, A10 = (t1[1] - t0[1]) / 100;
			const A01 = (tb[0] - ta[0]) / 0.1, A11 = (tb[1] - ta[1]) / 0.1;
			const dA = A00 * A11 - A01 * A10;
			if (!isFinite(dA) || Math.abs(dA) < 1e-12) continue;
			const i00 = A11 / dA, i01 = -A01 / dA, i10 = -A10 / dA, i11 = A00 / dA;
			// screen = Ai ((u, v) - t0) + (0, yc)
			const e = -(i00 * t0[0] + i01 * t0[1]);
			const f = -(i10 * t0[0] + i11 * t0[1]) + yc;
			ctx.save();
			ctx.beginPath();
			ctx.rect(-W, y, W * 3, STRIP);
			ctx.clip();
			ctx.transform(i00, i10, i01, i11, e, f);
			ctx.drawImage(item.img, 0, 0);
			ctx.restore();
		}
	}

	function rot(r) {
		return [Math.cos(r), -Math.sin(r), Math.sin(r), Math.cos(r)];
	}
	function mul(a, b) {
		return [a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3], a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3]];
	}
	function apply(m, x, y) {
		return [m[0] * x + m[1] * y, m[2] * x + m[3] * y];
	}

	function groundItems() {
		const items = [];
		const tex = roadTexture();
		if (tex) {
			for (const ly of layers) {
				// rotate(r) skew(-skew), the tile's box from (-ROAD_W/2, -ROAD_H) to (ROAD_W/2, 0)
				const M = mul(mul(rot(ly.r), [1, Math.tan(-ly.skew || 0), 0, 1]), [1 / TEX, 0, 0, 1 / TEX]);
				const o = apply(M, -ROAD_W / 2 * TEX, -ROAD_H * TEX);
				items.push({ img: tex, M, T: [ly.x * GRID + o[0], -ly.y * GRID + o[1]] });
			}
		}
		const bi = art.ready(IMG.boost);
		if (bi) {
			// drivingboost:after: GRID square centred on the point, bat-boost.png at 50% width, centred
			const bw = GRID * 0.5, sc = bw / bi.naturalWidth, bh = bi.naturalHeight * sc;
			for (const b of boosts) {
				const M = mul(rot(b.p.r), [sc, 0, 0, sc]);
				const o = apply(rot(b.p.r), -bw / 2, -bh / 2);
				items.push({ img: bi, M, T: [b.p.x * GRID + o[0], -b.p.y * GRID + o[1]] });
			}
		}
		return items;
	}

	/* ---------- the boxes ---------- */

	// Box3D(w, l, h): the faces as functions from face (u, v) to box (x, y, z),
	// box y running down the plane (forward is -y), z up.
	function boxFaces(w, l, h) {
		return [
			{ name: 'bottom', fw: w, fh: l, at: (u, v) => [u, v, 0] },
			{ name: 'back', fw: w, fh: h, at: (u, v) => [u, 0, h - v] },
			{ name: 'left', fw: l, fh: h, at: (u, v) => [0, u, h - v] },
			{ name: 'right', fw: l, fh: h, at: (u, v) => [w, l - u, h - v] },
			{ name: 'front', fw: w, fh: h, at: (u, v) => [u, l, h - v] },
			{ name: 'top', fw: w, fh: l, at: (u, v) => [u, v, h] },
		];
	}

	const INNER_L = -WCAR / 2 * GRID, INNER_T = -LCAR / 2 * GRID;

	// One car: the black plate under it, then its box (back faces first).
	// extra(face, map) paints what sits on a face.
	function drawCarBox(ctx, f, box, colors, extra) {
		// drivingcarinner: black, translateZ(5px)
		fillPoly(ctx, [[0, 0], [WCAR * GRID, 0], [WCAR * GRID, LCAR * GRID], [0, LCAR * GRID]]
			.map(([x, y]) => f(INNER_L + x, INNER_T + y, 5)), 'black');
		if (!box) return;
		const toLocal = (p) => f(INNER_L + p[0], INNER_T + p[1], 15 + p[2]);   // box3D: translateZ(10px)
		const centre = toLocal([box.w / 2, box.l / 2, box.h / 2]);
		const eye = [W / 2, H / 2, PERSPECTIVE];
		const faces = boxFaces(box.w, box.l, box.h).map((fc) => {
			const mid = toLocal(fc.at(fc.fw / 2, fc.fh / 2));
			const out = [mid[0] - centre[0], mid[1] - centre[1], mid[2] - centre[2]];
			const look = [mid[0] - eye[0], mid[1] - eye[1], mid[2] - eye[2]];
			fc.front = out[0] * look[0] + out[1] * look[1] + out[2] * look[2] < 0;
			fc.depth = mid[2];
			fc.map = (u, v) => toLocal(fc.at(u, v));
			return fc;
		});
		faces.sort((a, b) => (a.front - b.front) || (a.depth - b.depth));
		for (const fc of faces) {
			const pts = roundRectPts(0, 0, fc.fw, fc.fh, Array(4).fill({ x: fc.fw * 0.25, y: fc.fh * 0.25 }));
			fillPoly(ctx, pts.map(([u, v]) => fc.map(u, v)), colors[fc.name] || box.color);
			if (extra) extra(fc);
		}
	}

	function sparkFrame(time) {
		return Math.floor((time % 500) / 500 * 6);   // frame6: 0.5s, steps(6), forever
	}

	// drivingspark: 150% x 250% of its face, bottom 0, left -25%
	function drawSpark(ctx, fc, time) {
		const img = art.ready(IMG.explode);
		if (!img) return;
		const w = fc.fw * 1.5, h = fc.fh * 2.5;
		const fw = img.naturalWidth / 7;
		const srcH = fw * h / w;           // background-size 700%: square frames, top part shown
		drawSprite(ctx, img, [sparkFrame(time) * fw, 0, fw, srcH],
			(u, v) => fc.map(-fc.fw * 0.25 + u, fc.fh - h + v), w, h);
	}

	/* ---------- drawing ---------- */

	self.draw = function (ctx) {
		const time = performance.now();

		// .drivingbg: bat-skyline.png at 33.3% of the page's width, repeated
		const tw = IGB.WIDTH * 0.333, th = tw * 1000 / 1600;
		for (let x = 0; x < IGB.WIDTH; x += tw) for (let y = 0; y < IGB.H; y += th) art.image(ctx, IMG.skyline, x, y, tw, th);

		setCamera();

		ctx.save();
		ctx.translate(SIDE_W, 0);
		ctx.scale(SCALE, SCALE);

		// the ground: road tiles (in their DOM order), then the chevrons
		STRIP = 1 / Math.max(0.25, art.px(ctx, 1));
		ctx.imageSmoothingQuality = 'high';
		for (const it of groundItems()) drawGround(ctx, it);

		// everything standing on it, far to near
		const groups = [];
		const anchor = (x, y) => toView(x, y, 0)[2];

		for (const c of cars) groups.push({ el: c.el });
		for (const el of booms) groups.push({ el });
		for (const g of groups) {
			const el = g.el;
			g.depth = anchor(el.x, -el.y);
			g.draw = () => {
				const f = frame(el.x, -el.y, el.r);
				if (el.boom) {
					// drivingboom: GRID x GRID/2 standing up, explode-white once (0.5s, steps(6), forwards)
					const img = art.ready(IMG.explode);
					if (!img) return;
					const k = Math.min(6, Math.floor((time - el.boom.at) / 500 * 6));
					const fw = img.naturalWidth / 7;
					drawSprite(ctx, img, [k * fw, 0, fw, fw / 2], (u, v) => f(u - GRID / 2, 0, GRID / 2 - v), GRID, GRID / 2);
					return;
				}
				// (drivingcar box3Dside.box3D-front:before / :after: every car has the tail lights)
				drawCarBox(ctx, f, el.box, {}, (fc) => { if (fc.name === 'front') drawRear(ctx, fc, false); });
				if (el.marker) {
					// drivingmarker: WCAR x 2 WCAR standing up, bat-arrow at 80%, top left
					const s = WCAR * GRID * 0.8;
					drawSprite(ctx, art.ready(IMG.arrow), null, (u, v) => f(-WCAR / 2 * GRID + u, 0, WCAR * 2 * GRID - v), s, s);
				}
			};
		}

		// the Batmobile
		const carDeg = car.r + view.rVisual;
		const cf = frame(car.x * GRID, -car.y * GRID, carDeg);
		groups.push({
			depth: anchor(car.x * GRID, -car.y * GRID),
			draw: () => drawCarBox(ctx, cf, { w: WCAR * GRID, l: LCAR * GRID, h: HCAR * GRID, color: 'black' },
				{ left: '#222', right: '#222' }, (fc) => {
					if (fc.name === 'front') drawRear(ctx, fc, true);
					if (fc.name === 'back' && bogging > FPS / 4) drawSpark(ctx, fc, time);
					if (fc.name === 'left' && view.tooFarLeft) drawSpark(ctx, fc, time);
					if (fc.name === 'right' && view.tooFarRight) drawSpark(ctx, fc, time);
				}),
		});

		// the reticule, at the end of the aim (rotateZ(-r/2) on the car)
		const af = frame(car.x * GRID, -car.y * GRID, carDeg - view.r * 0.5);
		groups.push({
			depth: af(0, -SIGHT * GRID, 0)[2],
			draw: () => drawSprite(ctx, art.ready(IMG.reticule), null,
				(u, v) => af(u - HCAR * GRID, -(SIGHT - HCAR) * GRID, HCAR * 2 * GRID - v), HCAR * 2 * GRID, HCAR * 2 * GRID),
		});

		// the EMP
		if (missile.flying > 0) {
			const mf = frame(missile.x * GRID, -missile.y * GRID, missile.r);
			const s = WCAR / 2 * GRID;
			groups.push({
				depth: anchor(missile.x * GRID, -missile.y * GRID),
				draw: () => drawSprite(ctx, empImage(time), null, (u, v) => mf(u - s / 2, 0, HCAR * GRID + s - v), s, s),
			});
		}

		groups.sort((a, b) => a.depth - b.depth);
		for (const g of groups) g.draw();

		// drivinghud: the steering arrows, flipped for a left lean
		const steer = art.ready(IMG.steer);
		if (steer) {
			const rAmt = Math.abs(view.txRelative);
			ctx.save();
			ctx.translate(W / 2, 0);
			ctx.scale(view.txRelative > 0 ? 1 : -1, 1);
			ctx.translate(-W / 2, 0);
			for (let a = 0; a < 5; a++) {
				if (rAmt > (a + 1) / (5 + 2)) ctx.drawImage(steer, W * 0.1 + a * 15, H - 30, W * 0.8, W * 0.8);
			}
			ctx.restore();
		}

		// drivinggame:before / :after, the red edges
		ctx.fillStyle = 'red';
		ctx.fillRect(0, 0, 1, H);
		ctx.fillRect(W - 1, 0, 1, H);
		ctx.restore();

		// drivingbtn, on each side wall
		const B = 240;
		for (const n of [0, 2]) {
			const cx0 = n * SIDE_W + SIDE_W / 2, cy0 = IGB.H / 2;
			const x = cx0 - B / 2, y = cy0 - B / 2;
			const e = empImage(time);
			if (e) ctx.drawImage(e, cx0 - B * 0.3, cy0 - B * 0.3, B * 0.6, B * 0.6);
			art.rect(ctx, x + 2.4, y + 2.4, B - 4.8, B - 4.8, { stroke: 'white', lineWidth: 4.8 });
			art.text(ctx, 'TAP TO FIRE EMP', cx0, y - 24, { size: 24, font: 'Rubik', weight: 600, fill: 'white' });
		}
	};

	// what a car's box3D-front carries: the tail lights (:before), the
	// Batmobile's thruster, the red slit (:after)
	function drawRear(ctx, fc, thruster) {
		const w = fc.fw, h = fc.fh;
		const m = (pts) => pts.map(([u, v]) => fc.map(u, v));
		const lh = h * 0.3, ly = h - 2 - lh;
		fillPoly(ctx, m(roundRectPts(2, ly, 15, lh, [{ x: 5, y: 5 }, { x: 0, y: 0 }, { x: 0, y: 0 }, { x: 5, y: 5 }])), 'red');
		fillPoly(ctx, m(roundRectPts(w - 17, ly, 15, lh, [{ x: 0, y: 0 }, { x: 5, y: 5 }, { x: 5, y: 5 }, { x: 0, y: 0 }])), 'red');

		if (thruster) drawThruster(ctx, fc, m);

		fillPoly(ctx, m(ellipsePts(w / 2, 2 + 2.5, w * 0.15, 2.5, 20)), 'red');
	}

	function drawThruster(ctx, fc, m) {
		const w = fc.fw, h = fc.fh;
		const d = HCAR * 0.7 * GRID;
		const boost = boosting > 0;
		const cxT = w / 2, cyT = h - d / 2;
		if (boost) {
			ctx.save();
			const p0 = persp(fc.map(cxT, cyT)), p1 = persp(fc.map(cxT + 10, cyT));
			ctx.shadowColor = 'red';
			ctx.shadowBlur = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) * art.px(ctx, 1);
			fillPoly(ctx, m(ellipsePts(cxT, cyT, d / 2, d / 2, 32)), 'red');
			ctx.restore();
		} else {
			fillPoly(ctx, m(ellipsePts(cxT, cyT, d / 2, d / 2, 32)), '#222');
		}
		fillPoly(ctx, m(ellipsePts(cxT, cyT, d / 2 - 5, d / 2 - 5, 32)), boost ? 'yellow' : 'red');
	}

	self.fini = function () {
		alive = false;
		stage.$el.off('click', fire);
		if (emp.frames) emp.frames.forEach((f) => f.bmp.close());
	};
});
