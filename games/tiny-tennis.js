/*
 * Tiny Tennis
 *
 * A little tennis match on a court tipped back in perspective on the front
 * wall, under a stadium sky that spans all three walls. Player 1 is the
 * near tennis player (red headband) and walks about the near half of the
 * court; the computer plays the far end (blue), tracking the ball and
 * swinging whenever it comes close. Swing the racket forward, faster than
 * you are walking, to hit the ball back; a missed ball serves again from
 * the far end. There is no score and no end, as in the original. The file
 * also carries the old football mode (six players kicking a ball between
 * two goals), switched off by typeGame as it was.
 *
 * The old game was a CSS 3D scene (perspective 1728 on a 1728 x 1080 box
 * scaled into the front wall, the court a plane tipped back by rotateX, the
 * players, rackets, ball and net standing up off it as planes tipped back
 * the other way). Here that projection is done by hand: the court's
 * texture is laid onto the screen one thin row at a time, and everything
 * standing on it (or lying on it) is drawn flat through the affine map at
 * its foot, far things first.
 *
 * Input: px / pz of player 1 (where the near player stands). The racket was
 * the seventh tracked object (p[6]); on this platform the seventh slot is a
 * seventh person, so the racket is in player 1's hand (beside them) and a
 * quick step forward towards the front wall is the swing. A click on the front
 * wall also swings, and the mouse over it moves the near player, as the old
 * page's own mouse handlers did.
 */
IGB.register('tiny-tennis', function TinyTennisGame(stage, playersMeta) {

	const self = this;
	const art = IGB.art;
	const A = IGB.assetBase + 'assets/tiny-tennis/';   // (from GitHub Pages inside the hub artifact, which can't hold them: core/igb.js)

	/* ---------- the game, as it was ---------- */

	const W = 1728;
	const H = 1080;
	const rBall = 25;
	const rDude = 50;
	const hGoal = 400;
	const typeGame = 'tennis';

	/* ---------- the old page, in world units ---------- */

	const SIDE_W = IGB.WIDTH * 0.333;              // igbside: width 33.3%
	const S = SIDE_W / W;                          // $game scaled to the centre side's width
	const VW = IGB.WIDTH / 100;                    // 1vw
	const PERSPECTIVE = W;
	const TILT = (typeGame == 'tennis' ? 50 : 30) * Math.PI / 180;   // tinyfield rotateX; the stand-ups rotateX back
	const FIELD_H = typeGame == 'tennis' ? H * 2 : H;                // tinyfield height
	const MARGIN = typeGame == 'tennis' ? 200 : 0;                   // tinymarkings margin
	const COS = Math.cos(TILT);
	const SIN = Math.sin(TILT);

	const IMG = {
		stadium: A + 'bg-stadium.webp',
		grass: A + 'bg-grass.png',
		swoosh: A + 'swoosh.png',
		net: A + 'net-pattern.png',
		racket: A + 'tennis-racket.png',
		ball: A + (typeGame == 'tennis' ? 'tennis-ball.webp' : 'football.png'),
	};
	for (const k in IMG) IGB.image(IMG[k]);

	/* ---------- sounds ---------- */

	const audio = stage.audio();
	audio.add('music', A + 'music-funny-kids.mp3', 0.25, true);   // (the old page's <audio autoplay controls loop>, controls left out)
	audio.play('music');

	const sfx = {};
	if (typeGame == 'tennis') {
		audio.add('swoosh', A + 'tennis-swoosh.mp3');
		audio.add('bounce', A + 'tennis-bounce.mp3');
		audio.add('hit', A + 'tennis-hit.mp3');
		sfx.swoosh = () => audio.play('swoosh');
		sfx.bounce = () => audio.play('bounce');
		sfx.hit = () => audio.play('hit');
	}

	/* ---------- the CSS 3D projection ---------- */

	// A point of the court: (u, v) on tinyfield (u 0..W, v 0..FIELD_H), and
	// (bx, by) on a plane standing up from it there (rotateX(-TILT)), by
	// negative upwards. Returns tinygame's screen coordinates, or null
	// behind the eye.
	function project(u, v, bx, by) {
		// tinyfield: rotateX(TILT) translateY(-50px) scale(0.85), origin bottom centre
		const x = 0.85 * (u - W / 2 + bx);
		const y = 0.85 * (v - FIELD_H + by * COS) - 50;
		const z = -by * SIN;
		const X = x;
		const Y = y * COS - z * SIN;
		const Z = y * SIN + z * COS;
		// tinygame: perspective W, origin at its centre; the field's origin at (W/2, H)
		const d = PERSPECTIVE - Z;
		if (d <= 1) return null;
		const f = PERSPECTIVE / d;
		return { x: W / 2 + X * f, y: H / 2 + (H + Y - H / 2) * f };
	}

	// ctx set up so that drawing at (a, b) lands on the court at (u + a, v + b)
	// (stand = false) or on the plane standing at (u, v) at (a, b) (stand = true)
	function onPlane(ctx, u, v, stand, fn) {
		const o = stand ? project(u, v, 0, 0) : project(u, v, 0, 0);
		const pa = stand ? project(u, v, 1, 0) : project(u + 1, v, 0, 0);
		const pb = stand ? project(u, v, 0, 1) : project(u, v + 1, 0, 0);
		if (!o || !pa || !pb) return;
		ctx.save();
		ctx.transform(pa.x - o.x, pa.y - o.y, pb.x - o.x, pb.y - o.y, o.x, o.y);
		fn(ctx);
		ctx.restore();
	}

	// tinyplayarea sits at the bottom of the field
	const fieldV = (y) => FIELD_H - H + y;

	/* ---------- the court's texture (grass and markings) ---------- */

	const court = document.createElement('canvas');
	court.width = W;
	court.height = FIELD_H;
	let courtReady = false;

	function paintCourt() {
		const img = IGB.image(IMG.grass);
		if (!img.complete || !img.naturalWidth) return false;
		const c = court.getContext('2d');
		c.fillStyle = 'white';
		c.fillRect(0, 0, W, FIELD_H);
		// background-size: cover, from the top left
		const k = Math.max(W / img.naturalWidth, FIELD_H / img.naturalHeight);
		c.drawImage(img, 0, 0, img.naturalWidth * k, img.naturalHeight * k);
		// tinymarkings (inset by its margin): :before a 10px white border 5px in,
		// :after a 10px line down the middle, 10px from each end
		const l = MARGIN, t = MARGIN, w = W - MARGIN * 2, h = FIELD_H - MARGIN * 2;
		c.fillStyle = 'white';
		c.fillRect(l + 5, t + 5, w - 10, 10);
		c.fillRect(l + 5, t + h - 15, w - 10, 10);
		c.fillRect(l + 5, t + 5, 10, h - 10);
		c.fillRect(l + w - 15, t + 5, 10, h - 10);
		c.fillRect(l + w / 2 - 5, t + 10, 10, h - 20);
		return true;
	}

	// the court, laid on the screen in thin rows
	const ROW = 6;
	function drawCourt(ctx) {
		if (!courtReady) courtReady = paintCourt();
		if (!courtReady) return;
		for (let v0 = 0; v0 < FIELD_H; v0 += ROW) {
			const v1 = Math.min(FIELD_H, v0 + ROW);
			const a = project(0, v0, 0, 0), b = project(0, v1, 0, 0);
			const l = project(0, (v0 + v1) / 2, 0, 0), r = project(W, (v0 + v1) / 2, 0, 0);
			if (!a || !b || !l || !r) continue;
			ctx.drawImage(court, 0, v0, W, v1 - v0, l.x, a.y, r.x - l.x, b.y - a.y + 0.6);
		}
	}

	/* ---------- the old shared Meep (proto/js/shared/meep.js), as it drew ---------- */

	function OldMeep(color) {
		this.c = {
			h: 300, hHead: 140, wHead: 100, wArm: 10, wLeg: 10, wHeadband: 20, wMouth: 20, wFoot: 20,
			wBody: 50, hBody: 100, rEye: 8, yFootLeft: 0, yFootRight: 0, color: color ? color : 'red',
			r: 0, zHand: 100, zHandLeft: 0, zHandRight: 0,
		};
	}

	// its SVG, drawn with the origin between its feet
	OldMeep.prototype.draw = function (ctx) {
		const c = this.c;

		const yEye = -c.h + c.hHead / 2;
		const yMouth = -c.h + c.hHead / 3 * 2;
		const yBody = -c.h + c.hHead;

		const rHead = Math.min(c.wHead / 2, c.hHead / 2);
		const rBody = Math.min(c.wBody / 2, c.hBody / 2);

		const yHeadband = -c.h + rHead - c.wHeadband / 2;

		const yHip = -c.h + c.hHead + c.hBody - rBody / 2;
		const yShoulder = yBody + rBody;

		const yKneeLeft = (yHip + c.yFootLeft) / 2;
		const yKneeRight = (yHip + c.yFootRight) / 2;

		const oxKnee = c.wBody / 2;
		const oxHip = c.wBody / 4;

		const hArmLeft = c.hBody - rBody * 2 + c.yFootRight;
		const hArmRight = c.hBody - rBody * 2 + c.yFootLeft;

		const plane = 1 / 4;
		function rotateAround(cx, cy, dx, dy, r) {
			const dist = Math.sqrt(dx * dx + dy * dy);
			const rEnd = Math.atan2(dy, dx) + r;
			return { x: cx + Math.cos(rEnd) * dist, y: cy + Math.sin(rEnd) * (dist * plane) };
		}
		function makeSymmetrical(cx, cy, dx, dy, r) {
			return { left: rotateAround(cx, cy, -dx, dy, r), right: rotateAround(cx, cy, dx, dy, r) };
		}

		const shoulder = makeSymmetrical(0, yShoulder, c.wBody / 2, 0, c.r);
		const oxHand = c.wBody / 2 + 20;
		const oxElbow = oxHand * 1.5;
		const elbow = {
			left: rotateAround(0, yShoulder + hArmLeft / 2, -oxElbow, c.zHandLeft - 50, c.r),
			right: rotateAround(0, yShoulder + hArmRight / 2, oxElbow, c.zHandRight - 50, c.r),
		};
		const hand = {
			left: rotateAround(0, yShoulder + hArmLeft, -oxHand, c.zHandLeft, c.r),
			right: rotateAround(0, yShoulder + hArmRight, oxHand, c.zHandRight, c.r),
		};
		const hip = makeSymmetrical(0, yHip, c.wBody / 4, 0, c.r);
		const knee = {
			left: rotateAround(0, yKneeLeft, -oxKnee, 50, c.r),
			right: rotateAround(0, yKneeRight, oxKnee, 50, c.r),
		};
		const foot = {
			left: rotateAround(0, c.yFootLeft, -oxHip, 0, c.r),
			right: rotateAround(0, c.yFootRight, oxHip, 0, c.r),
		};

		const xEye = Math.cos(Math.PI / 3) * (c.wHead / 2);
		const zEye = Math.sin(Math.PI / 3) * (c.wHead / 2);
		const eye = {
			left: rotateAround(0, yEye, -xEye, zEye, c.r),
			right: rotateAround(0, yEye, xEye, zEye, c.r),
		};
		eye.left.rx = Math.max(0, rotateAround(0, yEye, -xEye + c.rEye, zEye, c.r).x - eye.left.x);
		eye.right.rx = Math.max(0, rotateAround(0, yEye, xEye + c.rEye, zEye, c.r).x - eye.right.x);

		const mouth = rotateAround(0, yMouth, 0, zEye, c.r);
		mouth.rx = Math.max(0, rotateAround(0, yMouth, c.wMouth / 2, zEye, c.r).x - mouth.x);

		ctx.save();
		ctx.lineCap = 'round';

		// (the neck path has no stroke colour: it never showed)
		art.roundRect(ctx, -c.wHead / 2, -c.h, c.wHead, c.hHead, rHead, { fill: 'white' });
		art.roundRect(ctx, -c.wBody / 2, yBody, c.wBody, c.hBody, rBody, { fill: 'white' });

		ctx.strokeStyle = 'white';
		const stroke = (w, fn) => { ctx.lineWidth = w; ctx.beginPath(); fn(); ctx.stroke(); };
		stroke(c.wArm, () => { ctx.moveTo(shoulder.left.x, shoulder.left.y); ctx.quadraticCurveTo(elbow.left.x, elbow.left.y, hand.left.x, hand.left.y); });
		stroke(c.wArm, () => { ctx.moveTo(shoulder.right.x, shoulder.right.y); ctx.quadraticCurveTo(elbow.right.x, elbow.right.y, hand.right.x, hand.right.y); });
		stroke(c.wArm / 2, () => { ctx.moveTo(hand.left.x, hand.left.y); ctx.lineTo(hand.left.x, hand.left.y - 7); });
		stroke(c.wArm / 2, () => { ctx.moveTo(hand.right.x, hand.right.y); ctx.lineTo(hand.right.x, hand.right.y - 7); });
		stroke(c.wLeg, () => { ctx.moveTo(hip.left.x, hip.left.y); ctx.quadraticCurveTo(knee.left.x, knee.left.y, foot.left.x, foot.left.y - c.wFoot / 2); });
		stroke(c.wLeg, () => { ctx.moveTo(hip.right.x, hip.right.y); ctx.quadraticCurveTo(knee.right.x, knee.right.y, foot.right.x, foot.right.y - c.wFoot / 2); });

		ctx.fillStyle = 'rgba(0,0,0,0.5)';
		for (const e of [eye.left, eye.right]) {
			if (e.rx > 0) { ctx.beginPath(); ctx.ellipse(e.x, e.y, e.rx, c.rEye, 0, 0, Math.PI * 2); ctx.fill(); }
		}
		if (mouth.rx > 0) {
			ctx.beginPath();
			ctx.moveTo(mouth.x - mouth.rx, mouth.y);
			ctx.quadraticCurveTo(mouth.x - mouth.rx, mouth.y + c.wMouth / 2, mouth.x, mouth.y + c.wMouth / 2);
			ctx.quadraticCurveTo(mouth.x + mouth.rx, mouth.y + c.wMouth / 2, mouth.x + mouth.rx, mouth.y);
			ctx.fill();
		}

		ctx.fillStyle = 'white';
		for (const f of [foot.left, foot.right]) {
			ctx.beginPath();
			ctx.arc(f.x, f.y, c.wFoot / 2, Math.PI, 0);
			ctx.quadraticCurveTo(f.x, f.y + 5, f.x - c.wFoot / 2, f.y);
			ctx.fill();
		}

		ctx.lineCap = 'butt';
		ctx.strokeStyle = c.color;
		stroke(c.wHeadband, () => { ctx.moveTo(-c.wHead / 2, yHeadband); ctx.quadraticCurveTo(0, yHeadband + 5, c.wHead / 2, yHeadband); });
		ctx.restore();
	};

	/* ---------- TinyBall ---------- */

	function TinyBall(x, y) {
		const ball = this;
		ball.x = x;
		ball.y = y;
		ball.z = 0;
		ball.sx = 0;
		ball.sy = 0;
		ball.sz = 0;
		ball.pulseRing = { opacity: 0 };   // (tinyballpulse)

		ball.pulse = function () {
			ball.pulseRing.opacity = 1;
			$(ball.pulseRing).animate({ opacity: 0 });
		};

		ball.redraw = function () {};   // (drawn every frame)
	}

	/* ---------- TinyDude ---------- */

	const COLORS = ['red', 'blue', 'green', 'purple', 'orange', 'yellow'];

	function TinyDude(x, y, n) {
		const dude = this;
		dude.n = n;
		dude.sx = 0;
		dude.sy = 0;
		dude.wx = 0;
		dude.wy = 0;
		dude.x = x;
		dude.y = y;
		dude.r = 0;
		dude.racketHistory = [];
		dude.history = [];
		dude.swing = false;
		dude.swinging = false;
		dude.dirHand = 1;
		dude.dirSwing = 1;
		dude.swooshes = [];

		const meep = new OldMeep(COLORS[n]);
		meep.c.wArm = 0.01;
		dude.meep = meep;

		dude.redraw = function () {

			meep.c.r = dude.r + Math.PI / 2;

			if (dude.racket) {

				dude.dirHand = (dude.racket.x > dude.x) ? 1 : -1;

				dude.$racket.left = dude.x + dude.dirHand * 50;
				dude.$racket.top = dude.y;

				let r = 120 * dude.dirHand;
				let rSwing = -20 * dude.dirHand;

				if (dude.yFacing == 1) {
					r = 45 * dude.dirHand;
					rSwing = 130 * dude.dirHand;
				}

				if (dude.swing && !dude.swinging) {

					dude.swinging = true;
					dude.dirSwing = dude.dirHand;

					dude.$racket.rotateTo(rSwing);

					const swoosh = { dir: dude.dirHand };
					dude.swooshes.push(swoosh);

					stage.timeout(function () {
						dude.swooshes.splice(dude.swooshes.indexOf(swoosh), 1);
						dude.swing = false;
						dude.swinging = false;
					}, 500);

				} else if (!dude.swinging) {
					dude.$racket.rotateTo(r);
				}
			}
		};

		dude.redraw(x, y);
	}

	// tinyracket, with tinyracketinner's rotation (transition: transform 0.1s)
	function TinyRacket() {
		const racketEl = this;
		racketEl.left = 0;
		racketEl.top = 0;
		racketEl.inner = { rot: 0 };
		let target = 0;
		racketEl.rotateTo = function (deg) {
			if (deg === target) return;
			target = deg;
			$(racketEl.inner).stop().animate({ rot: deg }, { duration: 100, easing: 'ease' });
		};
	}

	/* ---------- TinyFootball ---------- */

	let scoreLeft = 0;
	let scoreRight = 0;
	let headline = '';   // (the h1)

	const dudes = [];
	const playerCount = (typeGame == 'tennis') ? 2 : 6;
	while (dudes.length < playerCount) {
		const dude = new TinyDude(0, 0, dudes.length);
		dudes.push(dude);
	}

	let hasNet = false;
	if (typeGame == 'tennis') {
		dudes[0].r = Math.PI / 2;
		dudes[1].r = -Math.PI / 2;
		dudes[1].x = W / 2;
		dudes[1].y = -H * 0.6;
		hasNet = true;

		dudes[0].$racket = new TinyRacket();
		dudes[1].$racket = new TinyRacket();
	}

	let ball;
	const balls = [];

	function spawnBall() {

		ball = new TinyBall(W / 2, H / 2);

		if (typeGame == 'tennis') {
			ball.y = -H / 2;
			ball.sy = 25;
			ball.sx = -10 + Math.random() * 20;
			ball.z = 200;
			ball.sz = 10;
		}

		balls.push(ball);
	}

	spawnBall();

	let iDudeWas = -1;
	const gravity = -1;

	function tick() {

		const slowdown = (typeGame == 'football') ? 0.95 : 1;
		for (const b in balls) {
			balls[b].sx *= slowdown;
			balls[b].sy *= slowdown;
			balls[b].sz += gravity;
			balls[b].x += balls[b].sx;
			balls[b].y += balls[b].sy;
			balls[b].z += balls[b].sz;

			if (balls[b].z < 0) {
				balls[b].z = 0;
				balls[b].sz = -balls[b].sz;

				if (balls[b] == ball && sfx.bounce) sfx.bounce();   // (football has no sounds: the old line threw there)
			}

			balls[b].redraw();
		}

		if (typeGame == 'football') tickFootball();
		if (typeGame == 'tennis') tickTennis();
	}

	function tickTennis() {

		for (const i in dudes) {

			const dx = ball.x - (dudes[i].x + dudes[i].dirSwing * 150);
			const dy = ball.y - dudes[i].y;

			const ox = Math.abs(dx);
			const oy = Math.abs(dy);

			if (i == 1) {

				const m = fps / 2;
				dudes[i].x = (dudes[i].x * m + ball.x) / (m + 1);
				dudes[i].dirHand = dudes[i].dirSwing = (dudes[i].x < ball.x) ? 1 : -1;
				dudes[i].yFacing = 1;

				dudes[i].racket = { x: dudes[i].x + 100 * dudes[i].dirHand, y: dudes[i].y };

				if (!dudes[i].swinging && oy < (H * 0.1)) {

					dudes[i].swing = true;
					sfx.swoosh();
				}
			} else {

				dudes[i].history.push(dudes[i].y);
				while (dudes[i].history.length > fps / 5) dudes[i].history.shift();
				const dyDude = dudes[i].history[dudes[i].history.length - 1] - dudes[i].history[0];

				dudes[i].racketHistory.push(racket.y);
				while (dudes[i].racketHistory.length > fps / 5) dudes[i].racketHistory.shift();
				const dyRacket = dudes[i].racketHistory[dudes[i].racketHistory.length - 1] - dudes[i].racketHistory[0];

				// (the racket in player 1's hand moves with them: then their own step forward is the swing)
				const dy = racket.inHand ? dyRacket : dyRacket - dyDude;

				if (dy < -(H * 0.1) && !dudes[i].swing) {
					dudes[i].swing = true;
					sfx.swoosh();
				}

				dudes[i].yFacing = -1;
			}

			const yDirBall = (ball.sy > 0) ? 1 : -1;

			if (dudes[i].swinging && yDirBall != dudes[i].yFacing) {

				if (ox < (W * 0.2) && oy < (H * 0.2)) {
					// HIT!
					sfx.hit();

					const trajectory = dx;
					const upness = 22 - ball.z * 0.05;

					ball.pulse();
					ball.sx = trajectory * 0.1;
					ball.sy = 30 * dudes[i].yFacing;
					ball.sz = upness;
				}
			}

			dudes[i].redraw();
		}

		if (ball.y > H || ball.y < -H) spawnBall();
	}

	function tickFootball() {
		const isLeft = ball.x < rBall;
		const isRight = ball.x > (W - rBall);
		const isGoalish = ball.y > (H / 2 - hGoal / 2) && ball.y < (H / 2 + hGoal / 2);

		if ((isLeft || isRight) && isGoalish) {

			if (isLeft) scoreLeft++;
			if (isRight) scoreRight++;

			headline = 'GOAL!';
			stage.timeout(function () {
				headline = '';
			}, 750);

			spawnBall();

		} else if (isLeft) {
			ball.x = rBall;
			ball.sx = Math.abs(ball.sx);
		} else if (isRight) {
			ball.x = W - rBall;
			ball.sx = -Math.abs(ball.sx);
		}

		if (ball.y < (rBall)) {
			ball.y = rBall;
			ball.sy = Math.abs(ball.sy);
		} else if (ball.y > (H - rBall)) {
			ball.y = H - rBall;
			ball.sy = -Math.abs(ball.sy);
		}

		let dMin = rBall + rDude;
		let iDudeIs = -1;

		for (const i in dudes) {

			const dx = dudes[i].x - ball.x;
			const dy = dudes[i].y - ball.y;
			const d = Math.sqrt(dx * dx + dy * dy);

			const dxMove = dudes[i].wx - dudes[i].x;
			const dyMove = dudes[i].wy - dudes[i].y;
			const dMove = Math.sqrt(dxMove * dxMove + dyMove * dyMove);

			if (dMove > 30) {
				dudes[i].sx = dxMove;
				dudes[i].sy = dyMove;
				dudes[i].wx = dudes[i].x;
				dudes[i].wy = dudes[i].y;
				dudes[i].r = Math.atan2(dyMove, dxMove);
			}

			if (d < dMin) {
				iDudeIs = i;
				dMin = d;
			}

			dudes[i].redraw();
		}

		if (iDudeIs > -1) {

			const r = Math.atan2(dudes[iDudeIs].sy, dudes[iDudeIs].sx);

			ball.x = dudes[iDudeIs].x - Math.cos(r) * (rDude / 2);
			ball.y = dudes[iDudeIs].y - Math.sin(r) * (rDude / 2);

			ball.sx = ball.sy = 0;

			if (iDudeIs != iDudeWas) {
				dudes[iDudeIs].countdown = fps / 2;
			} else {
				dudes[iDudeIs].countdown--;
				if (dudes[iDudeIs].countdown <= 0) {

					ball.x = dudes[iDudeIs].x - Math.cos(r) * (rBall + rDude);
					ball.y = dudes[iDudeIs].y - Math.sin(r) * (rBall + rDude);

					ball.sx = -Math.cos(r) * 35;
					ball.sy = -Math.sin(r) * 35;

					iDudeIs = -1;
				}
			}
		}

		iDudeWas = iDudeIs;

		ball.redraw();
	}

	/* ---------- input ---------- */

	// (the game's own copy: the old one wrote x and y onto the launcher's player)
	const racket = { x: 0, y: 0, inHand: false };
	const tracked = (p) => p && isFinite(p.px) && isFinite(p.pz);

	self.setPlayers = function (players) {
		const p = players.slice();   // (a copy: trimming it below mustn't trim the launcher's own list)

		if (typeGame == 'tennis') {

			// The racket was the seventh tracked thing (p[6]). Here the seventh
			// slot is a seventh person (and sits idle in the middle of the room
			// otherwise), so the racket is in player 1's hand, as the old page's
			// mouse handler had it: beside them, and their step forward swings it.
			if (!tracked(p[0])) return;
			racket.x = p[0].px * W + 50;
			racket.y = H - p[0].pz * H;
			racket.inHand = true;

			dudes[0].racket = racket;

			p.length = 1;
		} else {
			p.length = 6;
		}

		for (let i = 0; i < p.length; i++) {
			if (!tracked(p[i])) continue;
			dudes[i].x = p[i].px * W;
			dudes[i].y = H - p[i].pz * H;
		}
	};

	// the old page's mouse handlers on tinygame (the front wall)
	function gamePoint(e) {
		const w = IGB.toWorld(e);
		const x = (w.x - SIDE_W) / S, y = w.y / S;
		return (x >= 0 && x <= W && y >= 0 && y <= H) ? { x, y } : null;
	}

	stage.$el.on('mousemove', function (e) {
		const g = gamePoint(e);
		if (!g) return;
		dudes[0].x = g.x;
		dudes[0].y = g.y;

		racket.x = dudes[0].x + 50;
		racket.y = dudes[0].y;
	});

	stage.$el.on('click', function (e) {
		if (stage.$ui[0].contains(e.target)) return;
		if (!gamePoint(e)) return;
		racket.y = racket.y - 200;
	});

	const fps = 50;
	stage.interval(tick, 1000 / fps);

	/* ---------- drawing ---------- */

	function drawFootprint(ctx, dude) {
		onPlane(ctx, dude.x, fieldV(dude.y), false, (ctx) => {
			ctx.rotate(dude.r + Math.PI);
			art.circle(ctx, 0, 0, rDude, { fill: 'white' });
			art.circle(ctx, 0, 0, rDude - 10, { fill: COLORS[dude.n] });
			if (typeGame != 'tennis') {
				ctx.translate(rDude * 1.5, 0);
				ctx.rotate(Math.PI / 4);
				ctx.fillStyle = 'white';
				ctx.fillRect(-rDude / 2, -rDude / 2, rDude, 10);
				ctx.fillRect(rDude / 2 - 10, -rDude / 2, 10, rDude);
			}
		});
	}

	function drawGoal(ctx, flip, color) {
		// 200 x hGoal at left -200, centred down the field; the second at left 100%, flipped
		onPlane(ctx, flip ? W : 0, FIELD_H / 2, false, (ctx) => {
			if (flip) ctx.scale(-1, 1);
			art.roundRect(ctx, -200, -hGoal / 2, 200, hGoal, [20, 0, 0, 20], { fill: 'white' });
			art.roundRect(ctx, -190, -hGoal / 2 + 10, 190, hGoal - 20, [10, 0, 0, 10], { fill: color });
		});
	}

	function drawAvatar(ctx, dude) {
		onPlane(ctx, dude.x, fieldV(dude.y), true, (ctx) => {
			dude.meep.draw(ctx);
			for (const s of dude.swooshes) {
				// tinyswoosh: 200 x 200, bottom 100, left 50 (or right 50, mirrored)
				if (s.dir == -1) { ctx.save(); ctx.scale(-1, 1); }
				art.image(ctx, IMG.swoosh, 50, -300, 200, 200);
				if (s.dir == -1) ctx.restore();
			}
		});
	}

	function drawRacket(ctx, r) {
		onPlane(ctx, r.left, fieldV(r.top), true, (ctx) => {
			art.ellipse(ctx, 0, -5, 50, 5, { fill: 'black', alpha: 0.2 });
			ctx.translate(0, -150);
			ctx.rotate(r.inner.rot * Math.PI / 180);
			art.image(ctx, IMG.racket, -50, -200, 100, 200);
		});
	}

	function drawBall(ctx, b) {
		onPlane(ctx, b.x, fieldV(b.y), true, (ctx) => {
			ctx.fillStyle = 'rgba(255,255,255,0.1)';
			ctx.fillRect(-32, -b.z, 64, b.z);
			art.image(ctx, IMG.ball, -32, -b.z - 64, 64, 64);
			if (b.pulseRing.opacity > 0) {
				ctx.save();
				ctx.globalAlpha *= b.pulseRing.opacity;
				ctx.strokeStyle = 'white';
				ctx.lineWidth = 10;
				ctx.beginPath();
				ctx.arc(0, -b.z - 32, 77, 0, Math.PI * 2);
				ctx.stroke();
				ctx.restore();
			}
		});
	}

	function drawNet(ctx) {
		// tinynet: across the field at its middle, 150 high, a white border on three sides
		onPlane(ctx, W / 2, FIELD_H / 2, true, (ctx) => {
			art.tile(ctx, IMG.net, -W / 2 + 10, -140, W - 20, 140, 600, 600);
			ctx.fillStyle = 'white';
			ctx.fillRect(-W / 2, -150, W, 10);
			ctx.fillRect(-W / 2, -140, 10, 140);
			ctx.fillRect(W / 2 - 10, -140, 10, 140);
		});
	}

	function drawScores(ctx) {
		// two tinyscores at the top of the centre side, either side of its middle
		const mid = SIDE_W * 1.5, w = 3 * VW, h = 1.5 * VW * 1.185, rr = 0.5 * VW;
		art.roundRect(ctx, mid - w, 0, w, h, [0, 0, 0, rr], { fill: 'red' });
		art.roundRect(ctx, mid, 0, w, h, [0, 0, rr, 0], { fill: 'blue' });
		const opts = { size: 1.5 * VW, font: 'Rubik', weight: 600, fill: 'white' };
		art.text(ctx, String(scoreLeft), mid - w / 2, h / 2, opts);
		art.text(ctx, String(scoreRight), mid + w / 2, h / 2, opts);
	}

	self.draw = function (ctx) {
		// .tinygamebg on the whole page: darkgreen under the stadium, its width, from the top
		art.rect(ctx, 0, 0, IGB.WIDTH, IGB.H, { fill: 'darkgreen' });
		art.image(ctx, IMG.stadium, 0, 0, IGB.WIDTH, IGB.WIDTH * 125 / 600);

		ctx.save();
		ctx.translate(SIDE_W, 0);
		ctx.scale(S, S);

		// lying on the court, in the old DOM order
		drawCourt(ctx);
		for (const d of dudes) drawFootprint(ctx, d);
		for (const b of balls) {
			onPlane(ctx, b.x, fieldV(b.y), false, (ctx) => art.circle(ctx, 0, 0, rBall, { fill: 'black', alpha: 0.5 }));
		}
		if (typeGame != 'tennis') { drawGoal(ctx, false, 'red'); drawGoal(ctx, true, 'blue'); }

		// standing on it, far first (the old DOM order between equals)
		const up = [];
		for (const d of dudes) up.push({ v: fieldV(d.y), fn: () => drawAvatar(ctx, d) });
		for (const d of dudes) if (d.$racket) up.push({ v: fieldV(d.$racket.top), fn: () => drawRacket(ctx, d.$racket) });
		for (const b of balls) up.push({ v: fieldV(b.y), fn: () => drawBall(ctx, b) });
		if (hasNet) up.push({ v: FIELD_H / 2, fn: () => drawNet(ctx) });
		up.forEach((o, k) => { o.k = k; });
		up.sort((a, b) => (a.v - b.v) || (a.k - b.k));
		for (const o of up) o.fn();

		// the h1
		if (headline) art.text(ctx, headline, W / 2, 200, { size: 100, font: 'Rubik', weight: 'bold', fill: 'white' });
		ctx.restore();

		drawScores(ctx);
	};

	self.fini = function () {
		for (const b of balls) $(b.pulseRing).stop(true);
		for (const d of dudes) if (d.$racket) $(d.$racket.inner).stop(true);
	};
});
