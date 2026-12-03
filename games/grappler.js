/*
 * Grappler
 *
 * Batman climbing. Two climbers (red and blue) scale three brown towers, one
 * on each wall, sixteen stages of three floors each. Walking along a floor,
 * a climber who reaches a grapnel ring fires a grappling line: "^" winches
 * them up a floor, ">" / "<" swings them across to the next wall. On the
 * way: gaps to fall through, windows where a goon leans out, goons throwing
 * barrels (crates bounce them down a floor), and at the top the Joker by the
 * ACE CHEMICALS sign, lobbing barrels. Touching a goon knocks him out;
 * touching anything else sends both climbers back to the stage's start.
 * The view climbs a stage once both climbers have reached it. As in the
 * original there is no end: the "SKIP TO" buttons jump to any stage.
 *
 * Input: px (where you are along the front wall) for a climber on the
 * front tower, pz (depth) for one on a side tower. Players 1 and 2 only.
 */
IGB.register('grappler', function GrapplerGame(stage, playersMeta) {

	const self = this;
	const art = IGB.art;
	const A = IGB.assetBase + 'assets/grappler/';   // (from GitHub Pages inside the hub artifact, which can't hold them: core/igb.js)

	/* ---------- the old layout ---------- */

	// The old game drew each wall 1728 x 1080 and scaled the lot to the
	// window; here the whole thing is drawn in those units, scaled to 1600.
	let W = 1728;
	let H = 1080;
	let GRID = 150;
	let LEVEL = 300;
	const K = IGB.W / W;
	const TOWER_W = 1350;
	const TOWER_PAD = 100;           // battower: padding-bottom
	const FONT = 'Parkinsans';

	// The old page's font, from Google Fonts as it was there.
	if (!document.querySelector('link[data-grappler]')) {
		$('<link rel="stylesheet" data-grappler href="https://fonts.googleapis.com/css2?family=Parkinsans:wght@300..800&display=swap">')
			.on('load', () => { if (document.fonts) document.fonts.load(`800 100px ${FONT}`).catch(() => {}); })
			.appendTo('head');
	} else if (document.fonts) document.fonts.load(`800 100px ${FONT}`).catch(() => {});

	const IMG = {
		city: A + 'bat-cityscape-brown.png',
		red: A + 'climb-avatar-red.png',
		blue: A + 'climb-avatar-blue.png',
		grapple: A + 'climb-avatar-grapple.png',
		grappleBlue: A + 'climb-avatar-grapple-blue.png',
		goon: A + 'climb-goon.png',
		joker: A + 'climb-joker.png',
	};
	IGB.preload(Object.values(IMG));

	/* ---------- the game, as it was ---------- */

	const FPS = 50;
	const BARRELSPEED = 3.75

	let SCAFFOLD = [
		['NNNNYNNNN','NYNNNNNYN','NNNNYNNNN'],
		['NNNNNNNNN','NYYYYYYYN','NNNNNNNNN'],
		['NNNNNNNNN','NYYYYYYYN','NNNNNNNNN'],
	]

	let fall = [
		['YYNNNNNYY','YYYYYYYYY','YYNNNNNYY'],
		['YNNNNNNNY','YYYYYYYYY','YNNNNNNNY'],
		['NNNNNNNNN','NNNNNNNNN','NNNNNNNNN'],
	]

	let data = 
	[
		['------>--','----J----','--<------'],
		['----^----','  -----  ','----^----'],
		['--^------','<--CC--->','------^--'],

		['-B-----{-','-^--}--B-','<--W-----'],
		['-------->','--B----->','-----{--^'],
		['-CC---^--','---------','---------'],

		['--}-^----','<-B----{-','<-}----B-'],
		['^--------','<-----B--','<-------^'],
		['---------','---------','---^--CC-'],

		['--B---{->','--B---{->','--B---{-^'],
		['^--------','<--------','<--------'],
		['---------','---C-C-->','-------^-'],

		['-----W-->','B--{^}--B','<--W-----'],
		['^--W-----','<--B-B-->','-----W--^'],
		['-C------>','----^----','<------C-'],

		['^-}------','<------->','------{-^'],
		['---W---->','---{^}---','<----W---'],
		['^--------','<--CC--->','--------^'],

		['---------','}---^---{','---------'],
		['---------','--^---^--','---------'],
		['C----W-->','----^----','<--W----C'],

		['^}-----B-','---------','-B-----{^'],
		['-B------^','---------','^------B-'],
		['^--------','<-CC---->','--------^'],
		
		['---------','--^------','<--W-----'],
		['------{->','-------->','------{-^'],
		['^--------','<-}------','<------CC'],

		['---------','------{->','--------^'],
		['---------','^-}------','<--------'],
		['---------','---------','CC---W--^'],
		
		['---------','---------','-^-}-----'],
		['---------','-----W-->','--------^'],
		['---------','^--W---CC','---------'],

		['---------','-B----{-^','---------'],
		['---------','^--------','---------'],
		['---------','----^--CC','---------'],

		['---------','--B---{-^','---------'],
		['---------','^--------','---------'],
		['---------','--^----CC','---------'],

		['---------','---W----^','---------'],
		['---------','^--W-W---','---------'],
		['---------','CC---W--^','---------'],

		['---------','^--W-----','---------'],
		['---------','-----W--^','---------'],
		['---------','^--W---CC','---------'],

		['---------','-------^-','---------'],
		['---------','--^------','---------'],
		['---------','-CC---^--','---------'],
	]

	let audio = stage.audio();
	audio.add('music', A + 'climb-music.mp3', 0.5, true, true);
	audio.add('hook', A + 'climb-hook.mp3', 1);
	audio.add('winch', A + 'climb-winch.mp3', 0.2);
	audio.add('arm', A + 'climb-arm.mp3', 0.5);

	audio.add('bounce', A + 'climb-bounce.mp3', 0.2);

	audio.add('warning', A + 'fight-warning.mp3', 0.2);
	audio.add('pow', A + 'fight-pow-last.mp3', 0.5);
	audio.add('hit', A + 'fight-hit.mp3', 0.2);
	audio.add('boom', 'assets/riddler/riddler-boom.mp3', 0.5);

	let towers = [];
	let windows = [];
	let grapnels = [];
	let boxes = [];
	let throwers = [];
	let barrels = [];
	let climbers = [];

	let joker;

	const FLOORSPERSTAGE = 3;
	let iStage = 0;

	// What the three towers' DOM held: the cells of every floor, and the
	// things appended to the floors themselves (joker, sign, barrels,
	// climbers, markers, grapple lines) or to the game (barrels in flight).
	let cells = [];          // cells[t][l][n]
	let signs = [];          // { t, l }
	let barrelEls = [];      // { t, l } or { game: true }, left, bottom, visible
	let overlays = 0;        // batoverlay: one per die() until respawn
	const tower = { bottom: 0 };   // every battower's css bottom (they move together)

	for (var t = 0; t < 3; t++) {
		towers[t] = { t: t };
	}

	// The "SKIP TO" buttons stay DOM, laid out in the old units.
	const $frame = $('<div>').appendTo(stage.$ui).css({
		position: 'absolute', left: 0, top: 0, width: W * 3 + 'px', height: H + 'px',
		transform: `scale(${K})`, 'transform-origin': 'top left',
		'text-align': 'center',
		'font-family': `${FONT}, sans-serif`, 'font-weight': 800,
	});
	let $skips = $('<div>').appendTo($frame).css({
		position: 'absolute', left: 0, bottom: '100px', width: W + 'px',
		'text-align': 'center', 'z-index': 100, 'font-size': '30px', color: 'white',
	}).append('<span>SKIP TO</span>');

	for (var i = 0; i < data.length / 3; i++) {
		$('<button>').appendTo($skips).text(i + 1).data('iStage', i).click(skipTo).css({
			font: 'inherit', width: '100px', height: '100px', color: 'inherit',
			border: 'none', background: 'rgba(255,255,255,0.1)', margin: '10px',
			'pointer-events': 'auto', cursor: 'pointer',
		});
	}

	let interval;

	function getXForT(n, t) {
		if (t == 0) return -1 + players[n].pxFrontToBack * 11;
		if (t == 1) return -1 + players[n].pxSideToSide * 11;
		if (t == 2) return -1 + (1 - players[n].pxFrontToBack) * 11;
	}

	// Move a thing to floor l of tower t, as $el.appendTo(towers[t].$ls[l])
	// did: to a floor that doesn't exist, it stays where it was.
	function appendTo(el, t, l) {
		if (!data[l]) return;
		el.game = false;
		el.lt = t;
		el.ll = l;
		el.order = ++appendCount;
	}
	let appendCount = 0;

	let tx = 0;
	function tick() {

		//ITERATE WINDOWS
		for (var n in windows) {
			windows[n].tick = (windows[n].tick + 1) % (FPS * 3);
			if (windows[n].tick == FPS) windows[n].peak = true;
			if (windows[n].tick == FPS * 2) windows[n].attack = true;
			if (windows[n].tick == 0) windows[n].peak = windows[n].attack = false;
		}

		//ITERATE THROWERS
		for (var n in throwers) {

			if (throwers[n].dead || throwers[n].iStage != iStage) continue;

			throwers[n].tick = (throwers[n].tick + 1) % (FPS * 4);

			if (throwers[n].tick == FPS) {
				throwers[n].$barrel = newBarrelEl();
				appendTo(throwers[n].$barrel, throwers[n].t, throwers[n].y);
				throwers[n].$barrel.left = throwers[n].x * GRID;
				throwers[n].$barrel.bottom = 100;
			}
			if (throwers[n].tick == FPS * 2) {
				throwers[n].$barrel.bottom = 0;
				barrels.push({
					dir: throwers[n].dir,
					$el: throwers[n].$barrel,
					t: throwers[n].t,
					x: throwers[n].x,
					y: throwers[n].y,
					iStage: throwers[n].iStage,
				});
			}
		}


		// ITERATE BARRELS
		for (var n in barrels) {

			barrels[n].x += BARRELSPEED / FPS * barrels[n].dir;
			barrels[n].$el.left = barrels[n].x * GRID;

			for (var b in boxes) {
				if (boxes[b].t == barrels[n].t && boxes[b].y == barrels[n].y) {
					let dx = Math.abs(barrels[n].x - boxes[b].x);
					if (dx < 0.5) {
						barrels[n].dir *= -1;
						barrels[n].y++;
						barrels[n].x = boxes[b].x + 0.5 * barrels[n].dir;
						appendTo(barrels[n].$el, barrels[n].t, barrels[n].y);
						barrels[n].$el.bottom = LEVEL;
						$(barrels[n].$el)
							.animate({ bottom: 0 }, 200)
							.animate({ bottom: 30 }, 100)
							.animate({ bottom: 0 }, 100);

						boxes[b].$el.bottom = 10;
						$(boxes[b].$el).animate({ bottom: 0 }, 100);

						if (barrels[n].iStage == iStage) {

							audio.play('bounce', true);
							stage.timeout(function () {
								audio.play('bounce', true);
							}, 200)
						}
					}
				}
			}

			if (barrels[n].x < 0 || barrels[n].x > 9) barrels[n].$el.visible = false;
		}

		let iMinStage = 9999;

		for (var c in climbers) {

			climbers[c].xWas = climbers[c].x;

			// MOVE
			climbers[c].x = getXForT(c, climbers[c].t);
			if (climbers[c].x < 0.2) climbers[c].x = 0.2;
			if (climbers[c].x > 8.8) climbers[c].x = 8.8;

			if (climbers[c].iStage == iStage) {
				// FALL
				if (!climbers[c].isTransit) {
					let ix = Math.floor(climbers[c].x);
					if (fall[climbers[c].y] && fall[climbers[c].y][climbers[c].t][ix] == 'Y') fallDown(climbers[c]);
				}

				// HIT GRAPPLES
				for (var n in grapnels) collideWith(climbers[c], grapnels[n], grapple);

				// HIT WINDOWS
				for (var n in windows) if (windows[n].tick > FPS * 2) collideWith(climbers[c], windows[n]);

				// HIT THROWERS
				for (var n in throwers) collideWith(climbers[c], throwers[n], kill);

				// HIT BARRELS
				for (var n in barrels) collideWith(climbers[c], barrels[n]);
			}

			if (climbers[c].xWas != climbers[c].x) climbers[c].dir = (climbers[c].xWas > climbers[c].x) ? -1 : 1;

			// RENDER CLIMBERS and GRAPPLE LINES
			climbers[c].$el.left = climbers[c].x * GRID + climbers[c].ox;
			// (oy starts undefined; the old css() ignored the NaN and left it at 0)
			if (isFinite(climbers[c].oy)) climbers[c].$el.bottom = climbers[c].oy;
			climbers[c].$el.scaleX = climbers[c].dir;
			climbers[c].$marker.left = climbers[c].x * GRID;

			let dx = (climbers[c].grapshot.x - climbers[c].x) * GRID - climbers[c].ox;
			let dy = (climbers[c].grapshot.y - climbers[c].y) * GRID + climbers[c].oy - 150;
			let d = Math.hypot(dx, dy);
			let r = Math.atan2(dy, dx) + Math.PI;

			const shot = climbers[c].grapshot.$el;
			const css = {
				left: climbers[c].grapshot.x * GRID - dx * (1 - climbers[c].grapshot.deploy),
				top: -dy * (1 - climbers[c].grapshot.deploy),
				rotate: r,
				width: d * climbers[c].grapshot.deploy,
			};
			for (const k in css) if (isFinite(css[k])) shot[k] = css[k];

			climbers[c].iStage = Math.floor((data.length - climbers[c].y - 1) / FLOORSPERSTAGE);
			iMinStage = Math.min(iMinStage, climbers[c].iStage);
		}

		let iNewStage = iMinStage;
		if (iNewStage != iStage) {
			iStage = iNewStage;
			$(tower).animate({ bottom: -iStage * FLOORSPERSTAGE * LEVEL });
		}




		//JOKER LOGIC
		if (iStage == joker.iStage) {

			let man = climbers[joker.iTarget % climbers.length];

			if (!joker.isPow && !man.isTransit && !joker.isThrowing) {
				tx = man.x + (man.t - 1) * 10;
				let dxJoker = joker.x - tx;
				let dJoker = dxJoker > 0 ? -1 : 1;
				joker.dir = dJoker;

				if (dxJoker > 1 || dxJoker < -1) joker.x += dJoker * 0.1;
				if (joker.x < 2.5) joker.x = 2.5;
				if (joker.x > 6.5) joker.x = 6.5;

				joker.$el.left = joker.x * GRID;
				joker.$el.scaleX = joker.dir;
			}

			if (!joker.isPow && joker.y == man.y && joker.t == man.t) {
				let dx = Math.abs(joker.x - (man.x + man.ox / GRID));
				if (dx < 1) doPow();
			}

			joker.n++;

			let timePerThrow = 3 - joker.pow * 0.5;

			if (!joker.isThrowing && !joker.isPow && !man.isTransit && (joker.n - joker.nThrow) > FPS * timePerThrow) {
				//THROW BARREL
				joker.isThrowing = true;
				joker.nThrow = joker.n;
				joker.iTarget++;

				let x = man.x;

				if (man.t != 1) {
					let dir = (man.t == 0) ? -1 : 1;
					let extra = (2 - man.y);


					if (man.t == 0) x = data[0][0].length - 0.5;
					if (man.t == 2) x = 0.5;

					x += extra * dir;
				}



				let target = { t: man.t, x: x, y: man.y };

				let ptTarget = getGlobalGameXY(target);
				let ptJoker = getGlobalGameXY(joker);
				ptJoker.y += 150;


				let $barrel = newBarrelEl();
				$barrel.game = true;
				$barrel.order = ++appendCount;


				let tx = ptTarget.x - ptJoker.x;
				let dir = tx > 0 ? 1 : -1;
				let time = Math.abs(tx) / W * 500 + 800;
				let ptA = { x: (ptJoker.x + ptTarget.x) / 2, y: ptJoker.y + 300 };
				let ptB = { x: (ptJoker.x + ptTarget.x) / 2, y: ptTarget.y + 500 };

				audio.play('warning', true);

				$barrel.left = ptJoker.x;
				$barrel.bottom = ptJoker.y;


				$({ amt: 0 }).delay(500).animate({ amt: 1 }, { duration: time, step: function (amt) {

					let pt = getPtOnBezier(amt, ptJoker, ptA, ptB, ptTarget);
					$barrel.left = pt.x;
					$barrel.bottom = pt.y;
				}, complete: function () {

					joker.isThrowing = false;

					//add joker barrel to array

					audio.stop('warning');
					audio.play('bounce', true);

					appendTo($barrel, target.t, target.y);
					barrels.push({
						dir: dir,
						$el: $barrel,
						t: target.t,
						x: target.x,
						y: target.y,

					});

					$barrel.bottom = 0;
					$barrel.left = target.x * GRID;
					$($barrel).animate({ bottom: 50 }, { duration: 50, ease: 'linear' }).animate({ bottom: 0 }, { duration: 200, ease: 'linear' });

				} })

			}
		}
	}

	function newBarrelEl() {
		const el = { game: false, lt: 0, ll: 0, left: 0, bottom: 0, visible: true, order: 0 };
		barrelEls.push(el);
		return el;
	}

	function collideWith(climber, thing, fn) {
		if (!thing.dead &&
			!climber.isTransit &&
			climber.t == thing.t &&
			climber.y == thing.y &&
			Math.abs(climber.x - thing.x) < 0.5) {

			if (fn) {
				fn(climber, thing);
			} else {
				die();
			}
		}
	}

	function fallDown(man) {
		man.isTransit = true;
		man.y++;
		appendTo(man.$el, man.t, man.y);
		appendTo(man.$marker, man.t, man.y);
		man.oy = LEVEL;
		$(man).animate({ oy: 0 }, {
			easing: 'linear',
			duration: 300,
			complete: function () {
				man.isTransit = false;
			} });
	}

	function grapple(man, trigger) {

		man.isTransit = true;

		let ptWas = getGlobalGameXY(man);

		if (trigger.dir == '>') man.t = trigger.t + 1;
		if (trigger.dir == '<') man.t = trigger.t - 1;
		if (trigger.dir == '^') man.y = trigger.y - 1;
		if (trigger.dir == '^') man.oy = LEVEL;

		man.x = getXForT(man.n, man.t);

		let tx = trigger.x;
		if (trigger.dir == '>') tx = 0.5;
		if (trigger.dir == '<') tx = 8.5;



		if (trigger.dir == '>' && man.iStage == joker.iStage) tx = 1.5;
		if (trigger.dir == '<' && man.iStage == joker.iStage) tx = 7.5;

		let ptNow = getGlobalGameXY(man);

		man.ox = ptWas.x - ptNow.x;
		man.oy = ptWas.y - ptNow.y;

		appendTo(man.$el, man.t, man.y);
		appendTo(man.$marker, man.t, man.y);

		let dist = Math.abs(man.ox);
		let extra = dist > 1 ? 500 : 0;

		man.grapshot.x = tx;
		man.grapshot.y = man.y;
		man.grapshot.t = man.t;

		appendTo(man.grapshot.$el, man.grapshot.t, man.grapshot.y);
		man.grapshot.$el.visible = true;

		man.$el.pose = 'grapple';

		man.grapshot.deploy = 0;
		$(man.grapshot).animate({ deploy: 1 }, 200);
		audio.play('hook', true);

		$(man).delay(300).animate({ ox: 0, oy: 0 }, {
			duration: 500 + extra,
			start: function () {
				audio.play('winch', true);
			},
			complete: function () {
				audio.stop('winch', true);
				audio.play('arm', true);
				man.$el.pose = 'idle';
				man.grapshot.$el.visible = false;
				man.isTransit = false;
			} });


	}

	function kill(climber, thing) {
		thing.$el.visible = false;
		if (thing.$barrel) thing.$barrel.visible = false;
		thing.dead = true;
		audio.play('pow', true);
		audio.play('boom', true);
	}

	function die() {
		audio.play('hit', true);
		audio.play('boom', true);
		self.turnOnOff(false);

		overlays++;

		stage.timeout(respawn, 1500);

	}

	function getPtOnBezier(t, p0, p1, p2, p3) {
		var cX = 3 * (p1.x - p0.x),
			bX = 3 * (p2.x - p1.x) - cX,
			aX = p3.x - p0.x - cX - bX;

		var cY = 3 * (p1.y - p0.y),
			bY = 3 * (p2.y - p1.y) - cY,
			aY = p3.y - p0.y - cY - bY;

		var x = (aX * Math.pow(t, 3)) + (bX * Math.pow(t, 2)) + (cX * t) + p0.x;
		var y = (aY * Math.pow(t, 3)) + (bY * Math.pow(t, 2)) + (cY * t) + p0.y;

		return { x: x, y: y };
	};


	function getGlobalGameXY(thing) {
		let x = thing.t * W + 0.5 * W - data[0][0].length * GRID / 2 + thing.x * GRID;
		let sy = data.length - parseInt(thing.y) - 1 - iStage * 3;
		let y = sy * LEVEL + 100;
		return { x: x, y: y };
	}

	function doPow() {

		joker.pow++;
		joker.isPow = true;
		joker.$el.pose = 'pow';

		audio.play('pow', true);
		audio.play('boom', true);



		stage.timeout(function () {
			joker.$el.pose = 'idle';
			joker.isPow = false;

		}, 2000);
	}


	function onClick() {
		audio.play('music');
	}
	$(document).on('click.grappler', onClick);


	let dirtyTracking = false;

	let players = [{ pxSideToSide: 0.5, pxFrontToBack: 0.5 }, { pxSideToSide: 0.5, pxFrontToBack: 0.5 }]

	self.setPlayers = function (p) {
		for (var n in players) {
			// (before the tracker reports, or with one player, a field can be
			// missing: keep the last position, as the old css() ignored NaN)
			if (!p[n]) continue;
			if (isFinite(p[n].px)) players[n].pxSideToSide = p[n].px;
			if (isFinite(p[n].pz)) players[n].pxFrontToBack = p[n].pz;
		}
		dirtyTracking = true;
	}

	self.turnOnOff = function (b) {
		clearInterval(interval);
		if (b) interval = stage.interval(tick, 1000 / FPS);
	}

	function respawn() {

		overlays = 0;

		self.turnOnOff(false);

		// towers[t].$el.empty(): everything on the floors goes; barrels still
		// in flight from the Joker (in the game, not a tower) stay
		barrelEls = barrelEls.filter((el) => el.game);
		signs.length = 0;

		windows.length = 0;
		grapnels.length = 0;
		boxes.length = 0;
		throwers.length = 0;
		barrels.length = 0;
		climbers.length = 0;

		for (var t = 0; t < 3; t++) cells[t] = [];

		for (var l in data) {

			l = +l;
			let iStageForLevel = Math.floor((data.length - l - 1) / FLOORSPERSTAGE);

			for (var t = 0; t < data[l].length; t++) {

				cells[t][l] = [];

				for (var n = 0; n < data[l][t].length; n++) {

					let type = data[l][t][n];

					let $g = { type: type, n: n, things: [] };
					cells[t][l][n] = $g;

					if (fall[l] && fall[l][t][n] == 'Y') {
						$g.fall = true;
					}

					if (SCAFFOLD[l] && SCAFFOLD[l][t][n] == 'Y') {
						$g.scaffold = true;
					}

					if (fall[l - 1] && fall[l - 1][t][n] == 'Y') {
						$g.fall = true;
					}


					if (type == 'C' && iStage == iStageForLevel) {

						$g.things.push({ kind: 'checkpoint', n: climbers.length, visible: true });

						const man = {
							n: climbers.length,
							dir: 1, t: t, x: n + 0.5, ox: 0, y: l,
							$el: { n: climbers.length, left: 0, bottom: 0, scaleX: 1, pose: undefined, visible: false },
							$marker: { n: climbers.length, left: 0, visible: true },
							grapshot: { $el: { left: 0, top: 0, rotate: 0, width: 0, visible: false } },
							iStage: iStageForLevel,
						};
						appendTo(man.$el, t, l);
						appendTo(man.$marker, t, l);
						man.$el.left = man.$marker.left = man.x * GRID;
						man.$el.visible = true;
						climbers.push(man);
						tower.bottom = -iStage * FLOORSPERSTAGE * LEVEL;
					}

					if (type == 'J') {
						joker = {
							iStage: iStageForLevel,
							iTarget: 0,
							n: 0,
							nThrow: 0,
							pow: 0,
							dir: 1,
							t: t,
							x: n + 0.5,
							ox: 0,
							y: l,
							$el: { left: (n + 0.5) * GRID, scaleX: 1, pose: undefined, lt: t, ll: l } };
						signs.push({ t: t, l: l });
					}
					if (type == '}' || type == '{') {
						let dir = type == '}' ? 1 : -1;
						const $el = { kind: 'thrower', dir: dir, visible: true };
						$g.things.push($el);
						throwers.push({
							iStage: iStageForLevel, tick: 0, t: t, x: n + 0.5, y: l, dir: dir,
							$el: $el,
						});
					}
					if (type == 'B') {
						const $el = { kind: 'box', bottom: 0, visible: true };
						$g.things.push($el);
						boxes.push({ t: t, x: n + 0.5, y: l, $el: $el });
					}
					if (type == 'W') {
						const w = { t: t, tick: 0, x: n + 0.5, y: l, peak: false, attack: false };
						$g.window = w;
						windows.push(w);
					}
					if (type == '^' || type == '>' || type == '<') {
						const $el = { kind: 'grapnel', type: type, visible: true };
						$g.things.push($el);
						grapnels.push({ dir: type, t: t, x: n + 0.5, y: l, $el: $el });
					}


				}
			}
		}


		//tick();

		self.turnOnOff(true);

	}

	respawn();

	function skipTo() {
		iStage = $(this).data('iStage');
		$skips.hide();
		respawn(iStage);
	}

	/* ---------- drawing (the old DOM, painted in its stacking order) ---------- */

	const towerLeft = (t) => t * W + (W - TOWER_W) / 2;
	const levelTop = (l) => H - tower.bottom - TOWER_PAD - (data.length - l) * LEVEL;

	// background-size: 100% on a w x h box: the image at width w, repeated down
	function bgImage(ctx, src, x, y, w, h) {
		const img = art.ready(src);
		if (!img) return;
		const ih = w * img.naturalHeight / img.naturalWidth;
		ctx.save();
		ctx.beginPath();
		ctx.rect(x, y, w, h);
		ctx.clip();
		for (let yy = y; yy < y + h; yy += ih) ctx.drawImage(img, x, yy, w, ih);
		ctx.restore();
	}

	// which floors can be seen (the rest are off the top or bottom)
	function levelVisible(l) {
		const top = levelTop(l);
		return top < H + 400 && top + LEVEL > -400;
	}

	function drawCell(ctx, t, l, g) {
		const x = towerLeft(t) + g.n * GRID;
		const y = levelTop(l);
		const first = l == 0;
		const bTop = g.scaffold ? 20 : (first || g.fall) ? 0 : 2;
		if (!first && !g.fall) ctx.fillStyle = '#422413', ctx.fillRect(x, y, GRID, LEVEL);
		if (g.scaffold) {
			ctx.fillStyle = '#333';
			ctx.fillRect(x, y, GRID, 20);
			ctx.fillRect(x, y, 20, LEVEL);
			ctx.fillRect(x + GRID - 20, y, 20, LEVEL);
		} else if (bTop) {
			ctx.fillStyle = 'white';
			ctx.fillRect(x, y, GRID, bTop);
		}
		// batwindow: white, a goon peeking (faint) then leaning out
		if (g.window) {
			const wx = x + 20, wy = y + bTop + 50, ww = GRID - 40, wh = LEVEL - 100 - bTop - 50;
			ctx.fillStyle = 'white';
			ctx.fillRect(wx, wy, ww, wh);
			if (g.window.peak) {
				const ix = wx + 2, iy = wy + 2, iw = ww - 4, ih = wh - 4;
				ctx.save();
				ctx.beginPath();
				ctx.rect(ix, iy, iw, ih);
				ctx.clip();
				if (g.window.attack) bgImage(ctx, IMG.goon, ix - iw * 0.5, iy + 10, iw * 2, 200);
				else {
					ctx.globalAlpha = 0.5;
					bgImage(ctx, IMG.goon, ix + 30, iy + 40, 130, 200);
				}
				ctx.restore();
			}
		}
		// batgrid:nth-of-type(even):after
		if (g.n % 2 == 1 && !g.fall && !first) {
			ctx.fillStyle = 'rgba(255,255,255,0.05)';
			ctx.fillRect(x + 20, y + bTop + 50, GRID - 40, LEVEL - 100 - bTop - 50);
		}
	}

	function drawThing(ctx, t, l, g, thing) {
		if (!thing.visible) return;
		const cx = towerLeft(t) + g.n * GRID + GRID / 2;
		const by = levelTop(l) + LEVEL;
		if (thing.kind == 'checkpoint') {
			// 80 x 200, a red (blue) fade, rounded top with a thin white edge
			const col = thing.n == 1 ? '0,0,255' : '255,0,0';
			const x = cx - 40, y = by - 202;
			ctx.save();
			ctx.globalAlpha *= 0.5;
			ctx.beginPath();
			art.roundRectPath(ctx, x, y, 80, 202, [40, 40, 0, 0]);
			art.roundRectPath(ctx, x, y + 2, 80, 200, [{ x: 40, y: 38 }, { x: 40, y: 38 }, 0, 0]);
			ctx.fillStyle = 'white';
			ctx.fill('evenodd');
			ctx.beginPath();
			art.roundRectPath(ctx, x, y + 2, 80, 200, [{ x: 40, y: 38 }, { x: 40, y: 38 }, 0, 0]);
			ctx.fillStyle = art.linear(ctx, 0, y + 2, 0, by, [`rgba(${col},1)`, `rgba(${col},0)`]);
			ctx.fill();
			ctx.restore();
		} else if (thing.kind == 'thrower') {
			ctx.save();
			ctx.translate(cx, by);
			ctx.scale(thing.dir, 1);
			bgImage(ctx, IMG.goon, -70, -220, 140, 220);
			ctx.restore();
		} else if (thing.kind == 'box') {
			const y = by - thing.bottom - 80;
			ctx.fillStyle = 'white';
			ctx.fillRect(cx - 40, y, 80, 80);
			ctx.fillStyle = 'black';
			ctx.fillRect(cx - 38, y + 2, 76, 76);
		} else if (thing.kind == 'grapnel') {
			ctx.save();
			ctx.strokeStyle = 'white';
			ctx.lineWidth = 2;
			ctx.beginPath();
			ctx.arc(cx, by - 120, 49, 0, Math.PI * 2);
			ctx.stroke();
			ctx.translate(cx, by - 120);
			ctx.rotate((thing.type == '>' ? 45 : thing.type == '<' ? -135 : -45) * Math.PI / 180);
			ctx.fillStyle = 'white';
			ctx.fillRect(-15, -15, 30, 2);
			ctx.fillRect(13, -15, 2, 30);
			ctx.restore();
		}
	}

	function drawBarrel(ctx, el) {
		if (!el.visible) return;
		let x, by;
		if (el.game) {
			x = el.left;
			by = H - el.bottom;
		} else {
			x = towerLeft(el.lt) + el.left;
			by = levelTop(el.ll) + LEVEL - el.bottom;
		}
		ctx.beginPath();
		ctx.arc(x, by - 40, 40, 0, Math.PI * 2);
		ctx.fillStyle = 'white';
		ctx.fill();
		ctx.beginPath();
		ctx.arc(x, by - 40, 38, 0, Math.PI * 2);
		ctx.fillStyle = 'red';
		ctx.fill();
	}

	function drawJoker(ctx) {
		const el = joker.$el;
		const x = towerLeft(joker.t) + el.left;
		const by = levelTop(joker.y) + LEVEL;
		ctx.save();
		ctx.translate(x, by);
		const pow = el.pose == 'pow';
		ctx.scale(pow ? 1 : el.scaleX, 1);
		if (pow) {
			// "POW!" in a red box above him
			ctx.font = `800 60px ${FONT}, sans-serif`;
			const m = ctx.measureText('POW!');
			const asc = m.fontBoundingBoxAscent || 48, desc = m.fontBoundingBoxDescent || 14;
			const h = asc + desc;
			ctx.fillStyle = 'red';
			ctx.fillRect(-100, -240 - h, 200, h);
			ctx.fillStyle = 'white';
			ctx.textAlign = 'center';
			ctx.textBaseline = 'alphabetic';
			ctx.fillText('POW!', 0, -240 - h + asc);
		}
		ctx.beginPath();
		art.roundRectPath(ctx, -65, -200, 130, 200, [50, 50, 0, 0]);
		ctx.clip();
		bgImage(ctx, IMG.joker, -65, -200, 130, 200);
		ctx.restore();
	}

	function drawSign(ctx, s) {
		const left = towerLeft(s.t), cx = left + TOWER_W / 2;
		const bottom = levelTop(s.l) + LEVEL;
		ctx.save();
		ctx.fillStyle = 'white';
		ctx.textAlign = 'center';
		ctx.textBaseline = 'alphabetic';
		art.setShadow(ctx, { color: 'white', blur: 50 });
		// h1: 400px, line-height 0, its box's top 150 above the sign's bottom
		ctx.font = `800 400px ${FONT}, sans-serif`;
		let m = ctx.measureText('ACE');
		let asc = m.fontBoundingBoxAscent || 380, desc = m.fontBoundingBoxDescent || 100;
		ctx.fillText('ACE', cx, bottom - 150 + (asc - desc) / 2);
		// h2: 80px, letter-spacing 30px, line-height 80, just below the sign
		ctx.font = `800 80px ${FONT}, sans-serif`;
		ctx.letterSpacing = '30px';
		m = ctx.measureText('CHEMICALS');
		asc = m.fontBoundingBoxAscent || 76; desc = m.fontBoundingBoxDescent || 20;
		ctx.fillText('CHEMICALS', cx, bottom + 40 + (asc - desc) / 2);
		ctx.restore();
	}

	function drawMarker(ctx, m) {
		const x = towerLeft(m.lt) + m.left;
		const by = levelTop(m.ll) + LEVEL;
		ctx.beginPath();
		ctx.moveTo(x - 20, by - 245);
		ctx.lineTo(x + 20, by - 245);
		ctx.lineTo(x, by - 215);
		ctx.closePath();
		ctx.fillStyle = m.n == 1 ? 'blue' : 'red';
		ctx.fill();
	}

	function drawShot(ctx, s) {
		if (!s.visible) return;
		ctx.save();
		ctx.translate(towerLeft(s.lt) + s.left, levelTop(s.ll) + s.top);
		ctx.rotate(s.rotate);
		ctx.fillStyle = 'white';
		ctx.beginPath();
		ctx.arc(0, 0, 20, 0, Math.PI * 2);
		ctx.fill();
		ctx.fillRect(0, -5, Math.max(0, s.width), 10);
		ctx.restore();
	}

	function drawClimber(ctx, man) {
		const el = man.$el;
		if (!el.visible) return;
		const x = towerLeft(el.lt) + el.left;
		const by = levelTop(el.ll) + LEVEL - el.bottom;
		let src = man.n == 1 ? IMG.blue : IMG.red;
		if (el.pose == 'grapple') src = man.n == 1 ? IMG.grappleBlue : IMG.grapple;
		ctx.save();
		ctx.translate(x, by);
		ctx.scale(el.scaleX, 1);
		bgImage(ctx, src, -65, -200, 130, 200);
		ctx.restore();
	}

	const byOrder = (a, b) => a.order - b.order;

	self.draw = function (ctx) {
		ctx.save();
		ctx.scale(K, K);

		// batgame: the cityscape, background-size 33.3%
		art.tile(ctx, IMG.city, 0, 0, W * 3, H, W * 3 * 0.333);

		// z-index auto: the floors' cells, windows and all
		for (let t = 0; t < 3; t++) {
			for (let l = 0; l < data.length; l++) {
				if (!levelVisible(l)) continue;
				for (const g of cells[t][l]) drawCell(ctx, t, l, g);
			}
		}

		const levelBarrels = barrelEls.filter((el) => !el.game).sort(byOrder);
		const shots = climbers.map((c) => c.grapshot.$el).filter((s) => s.visible).sort(byOrder);
		const markers = climbers.map((c) => c.$marker).sort(byOrder);

		// z-index 1: the sign, the markers, the grapple lines
		for (const s of signs) drawSign(ctx, s);
		for (let t = 0; t < 3; t++) {
			for (let l = 0; l < data.length; l++) {
				for (const m of markers) if (m.lt == t && m.ll == l) drawMarker(ctx, m);
				for (const s of shots) if (s.lt == t && s.ll == l) drawShot(ctx, s);
			}
		}

		// z-index 2: checkpoints, goons, crates, grapnels; then the Joker and
		// the barrels on each floor; then barrels in flight
		for (let t = 0; t < 3; t++) {
			for (let l = 0; l < data.length; l++) {
				if (!levelVisible(l)) continue;
				for (const g of cells[t][l]) for (const thing of g.things) drawThing(ctx, t, l, g, thing);
				if (joker && joker.t == t && joker.y == l) drawJoker(ctx);
				for (const el of levelBarrels) if (el.lt == t && el.ll == l) drawBarrel(ctx, el);
			}
		}
		for (const el of barrelEls) if (el.game) drawBarrel(ctx, el);

		// z-index 10: the climbers, then the red flash of a fall
		const men = climbers.slice().sort((a, b) => a.$el.lt - b.$el.lt || a.$el.ll - b.$el.ll || a.$el.order - b.$el.order);
		for (const man of men) drawClimber(ctx, man);
		for (let i = 0; i < overlays; i++) {
			ctx.fillStyle = 'rgba(255,0,0,0.5)';
			ctx.fillRect(0, 0, W * 3, H);
		}

		ctx.restore();
	};

	self.fini = function () {
		$(document).off('click.grappler', onClick);
	};
});
