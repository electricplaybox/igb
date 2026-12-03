/*
 * Adventure
 *
 * A two-player side-scrolling story, shown across all three walls. Red walks
 * right along a black ledge through a forest, the view following the pair:
 * each character walks until it stands, relative to the view's centre, where
 * its player stands left to right in the room. Each player also has a ring
 * on the front wall that follows them 1:1 (left-right, front-back = up-down).
 * On the way: barriers carrying little mazes (put your ring on your coloured
 * start square of the big maze in the middle of the front wall and trace a
 * path over the white squares until all are covered), Blue joining in, chatty
 * captions, title cards ("THE FOLLOWER") and, once the last maze is done, a
 * tall black follower creeping up from behind: the forest music darkens as it
 * nears and if it reaches the hindmost player there's a jump scare. At the
 * pit, each player puts their ring on a dashed one, then walks it (and their
 * character, 1:1) across the gap to the next. After that the ledge just runs out: as in the original there is
 * no ending and no scores.
 *
 * Input: X and Z of the first two players (X left to right, Z back to front:
 * the ring's height on the front wall). Untracked players stay put.
 * As in the old page, moving the mouse over the walls also drives both
 * players (Blue just behind and to the left of Red), and the ▶ bottom left
 * starts the music if the browser held it back.
 */
IGB.register('adventure', function AdventureGame(stage, playersMeta) {

	const self = this;
	const art = IGB.art;
	const A = IGB.assetBase + 'assets/adventure/';   // (from GitHub Pages inside the hub artifact, which can't hold them: core/igb.js)

	// The old page's font, from Google Fonts as it was there.
	const FONT = 'Chakra Petch';
	if (!document.querySelector('link[data-adventure]')) {
		$('<link rel="stylesheet" data-adventure href="https://fonts.googleapis.com/css2?family=Chakra+Petch:wght@700&display=swap">')
			.on('load', () => { if (document.fonts) document.fonts.load(`700 96px "${FONT}"`).catch(() => {}); })
			.appendTo('head');
	} else if (document.fonts) document.fonts.load(`700 96px "${FONT}"`).catch(() => {});

	const IMG = {
		forest: A + 'bg-forest.jpg',
		death: A + 'anim-red.gif',
	};
	IGB.preload([IMG.forest]);

	// The old page was 100vw wide and 20.83vw high: one vw is 48 world units.
	const VW = IGB.WIDTH / 100;
	const PX = 1;    // one CSS px of the old page, seen at the world's full size

	const nowS = () => performance.now() / 1000;
	const t0 = nowS();

	/* ---------- the maze (AdventureMaze) ---------- */

	const AdventureMaze = function (puzzle, sfx) {

		let self = this;

		self.w = puzzle[0].length;
		self.h = puzzle.length;
		self.puzzle = puzzle;

		self.callback = function () {
			console.log("FINISHED!");
		};

		let cells = [];
		for (var r = 0; r < puzzle.length; r++) {
			cells[r] = [];
			for (var c = 0; c < puzzle[r].length; c++) {
				cells[r][c] = { n: -1, type: puzzle[r][c], shaded: undefined };
			}
		}
		self.cells = cells;

		let chains = [];

		self.setPlayerCursor = function (nPlayer, xGrid, yGrid) {
			xGrid /= (10 / self.w);
			yGrid /= (10 / self.h);

			let x = Math.floor(xGrid + self.w / 2);
			let y = Math.floor(yGrid + self.h / 2);

			if (!chains[nPlayer]) chains[nPlayer] = [];

			let type = puzzle[y] ? puzzle[y][x] : undefined;

			if (!chains[nPlayer].length && type == '' + nPlayer) {
				//it begins
				chains[nPlayer].push({ x: x, y: y });
				cells[y][x].n = nPlayer;
				repaint();
			} else if (chains[nPlayer].length) {

				let tip = chains[nPlayer][chains[nPlayer].length - 1];
				let prev = chains[nPlayer][chains[nPlayer].length - 2];

				let dx = Math.abs(tip.x - x);
				let dy = Math.abs(tip.y - y);
				let d = dx + dy;

				if (d == 1 && type == '+' && cells[y][x].n == -1) {
					//add to the chain
					chains[nPlayer].push({ x: x, y: y });
					cells[y][x].n = nPlayer;
					repaint();
				} else if (prev && x == prev.x && y == prev.y) {
					//backtrack chain
					let dump = chains[nPlayer].pop();
					cells[dump.y][dump.x].n = -1;
					repaint();
				}
			}
		};

		let nPaint = 0;
		function repaint() {
			nPaint++;
			sfx.pop(nPaint % sfx.pops);
			let isComplete = true;
			for (var r = 0; r < puzzle.length; r++) {
				for (var c = 0; c < puzzle[r].length; c++) {
					if (puzzle[r][c] == '+' && cells[r][c].n == -1) isComplete = false;
					cells[r][c].shaded = cells[r][c].n;
				}
			}

			if (isComplete) self.callback();
		}
	};

	/* ---------- the burst a cleared barrier leaves (AdventurePop) ---------- */

	const AdventurePop = function (x, y, w, h) {
		let self = this;
		let particles = 5;
		let rMin = Math.min(w / 4, h / 4);
		let rMax = Math.min(w / 3, h / 3);

		self.particles = [];
		self.left = 0;     // set by whoever places it (in vw, in the arena)
		for (var i = 0; i < particles; i++) {

			let pr = rMin + Math.random() * (rMax - rMin);
			let cx = x + w / 2;
			let cy = y + h / 2;
			let ox = Math.random() * (w / 2 - pr) * ((Math.random() > 0.5) ? 1 : -1);
			let oy = Math.random() * (h / 2 - pr) * ((Math.random() > 0.5) ? 1 : -1);

			let p = {
				left: (cx + ox),
				top: (cy + oy),
				width: (pr * 2),
				height: (pr * 2),
			};
			self.particles.push(p);

			$(p).animate({
				left: (cx + ox * 2),
				top: (cy + oy * 2 - 5 - Math.random() * 5),
				width: 0,
				height: 0,
			}, 200 + Math.random() * 1000);
		}

		// (the old self.$el.remove ran unbound, so never removed anything)
		stage.timeout(function () {
			const i = pops.indexOf(self);
			if (i >= 0) pops.splice(i, 1);
		}, 1500);
	};

	/* ---------- the game, as it was ---------- */

	const PUZZLEMAPS = [
		[
			'   ',
			'0++',
			'   ',
		],
		[
			' 1 ',
			' + ',
			' + ',
		],
		[
			'0++',
			'+ +',
			'++1',
		],
		[
			'+++  ',
			'+ +  ',
			'+ 1++',
			'+++ +',
			'0++++',
		]
	];

	let hText = '';
	let hPlayer = undefined;
	let paused = false;
	let dead = false;
	let tracking = true;

	const audio = stage.audio();
	audio.add('music', A + 'scenery-125577.mp3', 1, true, true);
	audio.add('musicDark', A + 'scary-forest-90162.mp3', 1, true, true);
	audio.add('jumpScare', A + 'jump-scare.mp3', 1);
	audio.add('pop0', A + 'sfx-tinypop.mp3', 1);
	audio.add('pop1', A + 'sfx-tinypop-2.mp3', 1);
	audio.add('pop2', A + 'sfx-tinypop-3.mp3', 1);

	const sfx = {
		pops: 3,
		pop: (n) => audio.play('pop' + n),
	};

	let puzzles = [];
	for (var i = 0; i < PUZZLEMAPS.length; i++) puzzles[i] = new AdventureMaze(PUZZLEMAPS[i], sfx);

	let players = [
		{ x: 0, y: 0, tx: 0, ty: 0, active: true },
		{ x: 3, y: 0, tx: 0, ty: 0, active: false },
	];

	let monster = { x: -2.8, active: false };

	for (var i = 0; i < players.length; i++) {
		players[i].cursor = { nPlayer: i, left: 0, bottom: 0, visible: false };
	}

	const W2 = 33.3 / 2;
	const H2 = (33.3 / 16 * 10) / 2;
	const PIT = 1.2;

	let actors = [

		{
			x: 2,
			puzzle: puzzles[0],
			queue: [
				{ do: doSay, with: ["What's this contraption?"] },
				{ do: doPuzzle, with: [puzzles[0]] },
				{ do: doSay, with: ["Easy peasy."] },
			]
		},
		{
			x: 3,
			queue: [
				{ do: doSay, with: ["Oh! Hello, friend."] },
				{ do: doPlayerActivate, with: [1] },
				{ do: doSay, with: ["Hi, Red. I'm Blue!", 1] },
			]
		},
		{
			x: 4,
			puzzle: puzzles[1],
			queue: [
				{ do: doSay, with: ["Looks like a job for Blue.", 1] },
				{ do: doPuzzle, with: [puzzles[1]] },
				{ do: doSay, with: ["Marvellous!", 1] },
			],
		},
		{
			x: 6,
			text: "Immersive Gamebox Presents...",
		},
		{
			x: 8,
			puzzle: puzzles[2],
			queue: [
				{ do: doPuzzle, with: [puzzles[2]] },
				{ do: doSay, with: ["That felt like a parable on collaboration!", 0] },
				{ do: doSay, with: ["WTF is a parable?", 1] },
			],
		},
		{
			x: 10,
			text: "An Original Cooperative Adventure...",
		},
		{
			x: 12,
			puzzle: puzzles[3],
			queue: [
				{ do: doPuzzle, with: [puzzles[3]] },
				{ do: doMonsterActivate },
				{ do: doSay, with: ["I'm tired of puzzles.", 1] },
				{ do: doSay, with: ["But dude... life itself is a puzzle!", 0] },
				{ do: doSay, with: ["Exactly.", 1] },
			],
		},
		{
			x: 14,
			text: "THE FOLLOWER",
			style: {
				'color': 'black',
				'bottom': 0,
				'font-size': 5,
				'line-height': 3.5,
			}
		},
		{
			x: 16,
			isPit: true,
			queue: [
				{ do: doPit, with: [0] },
			]
		},
		{
			x: 17,
		},
		{
			x: 20,
		},
	];

	let ox = players[0].x;

	// what the old arena held after the players, in its paint order:
	// barriers, banners, platforms (the pits were bare: their spike image is gone)
	const arena = { left: 0, bottom: 0.8 * VW };   // its offset (px) from the anchor
	const items = [];
	const pops = [];
	const triggers = [];

	let xMin = -3;
	let xMax = -3;
	for (var a in actors) {

		if (actors[a].puzzle) {
			actors[a].item = { kind: 'barrier', left: actors[a].x * W2, puzzle: actors[a].puzzle };
			items.push(actors[a].item);
		}

		if (actors[a].text) {
			actors[a].item = { kind: 'banner', left: actors[a].x * W2, text: actors[a].text, color: 'white', bottom: 8, size: 1.5, lineHeight: 1.5 };
			if (actors[a].style) Object.assign(actors[a].item, {
				color: actors[a].style.color, bottom: actors[a].style.bottom,
				size: actors[a].style['font-size'], lineHeight: actors[a].style['line-height'],
			});
			items.push(actors[a].item);
		}

		xMax = Math.max(actors[a].x, xMax);

		if (actors[a].isPit) {
			items.push({ kind: 'platform', left: xMin * W2, width: (xMax - xMin) * W2 });
			xMin = xMax + PIT;
			xMax = xMin;
		}
	}

	if (xMax > xMin) items.push({ kind: 'platform', left: xMin * W2, width: (xMax - xMin) * W2 });

	let actorLive;
	let puzzleLive;

	function doActor(actor) {
		if (actor.queue && actor.queue.length) {
			paused = true;
			actorLive = actor;
			actorLive.activated = true;
			doActorStep();
		}
	}

	function doActorStep() {
		let action = actorLive.queue.shift();
		if (action) action.do.apply(null, action.with);
		else {
			tracking = true;
			paused = false;
			if (actorLive.item) {
				const pop = new AdventurePop(-1.5, -5, 3, 5);
				pop.left = actorLive.x * W2;
				pops.push(pop);
				const i = items.indexOf(actorLive.item);
				if (i >= 0) items.splice(i, 1);
			}
			actorLive = undefined;
		}
	}

	function doPit() {
		paused = true;
		tracking = false;
		$(arena).animate({ 'bottom': 10 * VW }, 2000);
		$({ ax: ox }).animate({ ax: actorLive.x + PIT / 2 }, {
			duration: 2000,
			step: function (e) {
				ox = e;
			},
			complete: doPitGame,
		});
	}

	function doPitGame() {
		doTrigger(-PIT / 2, 0);
	}

	function doTrigger(x, y) {

		for (var i in players) {
			if (players[i].active) {
				players[i].trigger = { x: x, y: y + 0.03 * i };
				players[i].trigger.cursor = { nPlayer: +i, trigger: true, visible: true, left: players[i].trigger.x * W2, bottom: H2 + players[i].trigger.y * H2 };
				triggers.push(players[i].trigger.cursor);
			}
		}
	}

	function doSay(bit, nPlayer) {

		// (jQuery's attr('nPlayer', undefined) read the attribute rather than
		// set it: a line with no speaker keeps the last one's colour)
		if (nPlayer !== undefined) hPlayer = nPlayer;

		let len = 0;
		let intSay = stage.interval(function () {
			sfx.pop(len % 3);
			hText += bit[len];
			len++;
			if (len >= bit.length) {
				clearInterval(intSay);
				stage.timeout(finishSay, 1500);
			}
		}, 70);
	}

	function finishSay() {
		hText = '';
		sfx.pop(0);
		doActorStep();
	}

	function doPuzzle(puzzle) {
		sfx.pop(1);
		puzzleLive = puzzle;
		puzzleShown = puzzle;
		puzzleLive.callback = onPuzzleComplete;
	}
	let puzzleShown;   // the maze in the middle of the front wall

	function doMonsterActivate() {
		monster.active = true;
		doActorStep();
	}

	function doPlayerActivate(n) {
		players[n].active = true;
		doActorStep();
	}

	function onPuzzleComplete() {
		let puzzleDying = puzzleLive;
		puzzleLive = undefined;

		stage.timeout(function () {
			sfx.pop(0);
			if (puzzleShown === puzzleDying) puzzleShown = undefined;
			doActorStep();
		}, 500);
	}

	self.setPlayers = function (list) {

		const p = Array.prototype.slice.call(list || []);
		let didUntrigger = false;

		for (var i = 0; i < players.length; i++) {
			// (untracked or not yet reported: leave them where they were)
			if (!p[i] || !isFinite(p[i].X) || !isFinite(p[i].Z)) continue;
			players[i].tx = p[i].X;
			players[i].ty = p[i].Z;

			if (players[i].active) {
				Object.assign(players[i].cursor, { left: players[i].tx * W2, bottom: H2 + players[i].ty * H2, visible: true });

				if (puzzleLive) puzzleLive.setPlayerCursor(i, players[i].tx * W2, -players[i].ty * H2);

				if (players[i].trigger) {
					let dx = players[i].tx - players[i].trigger.x;
					let dy = players[i].ty - players[i].trigger.y;
					let d = Math.sqrt(dx * dx + dy * dy);

					if (d < 0.1) {

						if (players[i].oneToOneTracking) {
							const t = triggers.indexOf(players[i].trigger.cursor);
							if (t >= 0) triggers.splice(t, 1);
							players[i].trigger = undefined;
							players[i].oneToOneTracking = false;
							players[i].x = actorLive.x + PIT + 0.1;
							players[i].y = 0;
							didUntrigger = true;

						} else {
							players[i].trigger.x += PIT;
							players[i].trigger.cursor.left = players[i].trigger.x * W2;
							players[i].oneToOneTracking = true;
						}
					}
				}
			}
		}

		if (didUntrigger) {
			let hasTrigger = false;
			for (var i = 0; i < players.length; i++) if (players[i].trigger) hasTrigger = true;
			if (!hasTrigger) doActorStep();
		}
	};

	let walk = 0.01;
	let tolerance = 0.04;
	let bgX = 0;   // the forest's background-position-x (vw)

	function tick() {

		let didWalkBackwards = false;
		let cntActivePlayer = 0;
		let ax = 0;
		let minx = 999999;
		for (var i in players) {

			if (players[i].active) {

				ax += players[i].x;
				minx = Math.min(players[i].x, minx);
				cntActivePlayer++;

				if (!paused) {

					let px = players[i].x - ox;
					if (px < (players[i].tx - tolerance)) players[i].x += walk;
					if (px > (players[i].tx + tolerance)) {
						players[i].x -= walk;
						didWalkBackwards = true;
					}

					//collide with actors
					for (var a in actors) {

						if (!actors[a].activated) {
							let dx = Math.abs(actors[a].x - players[i].x);
							if (dx < 0.2) doActor(actors[a]);
						}
					}
				} else if (players[i].oneToOneTracking) {
					players[i].x = ox + players[i].tx;
					players[i].y = players[i].ty + 0.1;
				}
			}
		}

		if (tracking) {
			let oxNew = ax / cntActivePlayer;
			let dx = oxNew - ox;
			if (dx > 0.2) ox += walk;
			if (dx < -0.2) ox -= walk;
		}

		if (monster.x < (ox - 3.1)) monster.x = ox - 3.1;
		if (monster.active) monster.x += walk / 4;

		let dxMonster = minx - monster.x;
		let volume = 1 - dxMonster / 2;
		audio.setVolume('music', Math.max(0, Math.min(0.5, 0.5 - 0.5 * volume)));
		audio.setVolume('musicDark', Math.max(0, Math.min(1, volume)));

		if (dxMonster < 0.15 && !dead) doDeath();

		arena.left = -ox * W2 * VW;
		bgX = -ox * W2 * 0.2;
	}

	// the death screen's animated GIF can't go on the canvas
	const $death = $('<div>').css({
		position: 'absolute', inset: 0,
		background: `url(${IMG.death})`, backgroundSize: '33.3%',
	}).hide().appendTo(stage.$bg);

	function doDeath() {
		dead = true;
		$death.show();
		paused = true;
		audio.setVolume('jumpScare', 0.5);
		audio.play('jumpScare');
	}

	stage.interval(tick, 1000 / 50);

	const WSPAN = 6;

	stage.$el.on('mousemove.adventure', function (e) {
		const w = IGB.toWorld(e);
		if (!isFinite(w.x) || !isFinite(w.y)) return;

		let px = (w.x / IGB.WIDTH * WSPAN - WSPAN / 2);
		let py = 1 - w.y / (IGB.H / 2);

		if (px > 1) px = 1;
		if (px < -1) px = -1;

		self.setPlayers([{ X: px, Z: py }, { X: px - 0.2, Z: py - 0.2 }]);
	});

	// the ▶ (adventureaudio): left 0, bottom 0, margin 3vw, 1.5vw text on a 2vw line
	const BTN = { x: 3 * VW, y: IGB.H - 3 * VW - 2 * VW, w: 1.5 * VW, h: 2 * VW };
	stage.$el.on('click.adventure', function (e) {
		const w = IGB.toWorld(e);
		if (w.x >= BTN.x && w.x < BTN.x + BTN.w && w.y >= BTN.y && w.y < BTN.y + BTN.h) {
			audio.play('music');
			audio.play('musicDark');
		}
	});

	/* ---------- drawing: the old page's paint order ---------- */

	// CSS keyframes, eased per segment like the default `ease`
	const ease = (p) => ($.easing && $.easing.ease ? $.easing.ease(p) : p);
	function throb(t) {          // height (vw): 3 → 3.2 → 3 over 0.4s
		const p = ((t % 0.4) + 0.4) % 0.4 / 0.4;
		return p < 0.5 ? 3 + 0.2 * ease(p / 0.5) : 3.2 - 0.2 * ease((p - 0.5) / 0.5);
	}
	function blink(t) {          // [scaleX, scaleY] over 3s
		const p = ((t % 3) + 3) % 3 / 3;
		let k = 0;
		if (p >= 0.9 && p < 0.92) k = ease((p - 0.9) / 0.02);
		else if (p >= 0.92 && p < 0.98) k = 1;
		else if (p >= 0.98) k = 1 - ease((p - 0.98) / 0.02);
		return [1 + 0.2 * k, 1 - 0.6 * k];
	}

	// A line of CSS text: its line box's top at `top`, centred on cx.
	function metrics(ctx, size, family) {
		ctx.font = `700 ${size}px "${family}", sans-serif`;
		const m = ctx.measureText('Hg');
		const asc = m.fontBoundingBoxAscent || size * 0.8;
		const desc = m.fontBoundingBoxDescent || size * 0.2;
		return { asc, desc };
	}
	function lineText(ctx, str, cx, top, size, lh, color, family = FONT) {
		const { asc, desc } = metrics(ctx, size, family);
		ctx.textAlign = 'center';
		ctx.textBaseline = 'alphabetic';
		ctx.fillStyle = color;
		ctx.fillText(str, cx, top + (lh - asc - desc) / 2 + asc);
	}

	// an eyed block: x centre, y bottom (px); w, h in vw
	function drawBlock(ctx, cx, bottom, w, h, radius, eyeColor, tBlink) {
		const top = bottom - h * VW;
		art.roundRect(ctx, cx - w * VW / 2, top, w * VW, h * VW, radius, { fill: 'black' });
		// the ". ." (:before / :after): 2vw text on a 2vw line, in a 3.5vw-high box that blinks about its middle
		const [sx, sy] = blink(tBlink);
		ctx.save();
		ctx.translate(cx, top + 1.75 * VW);
		ctx.scale(sx, sy);
		lineText(ctx, '. .', 0, -1.75 * VW, 2 * VW, 2 * VW, eyeColor);
		ctx.restore();
	}

	function drawMazeCells(ctx, puzzle, x, y, w, h, spacing, border, live) {
		const cols = puzzle.w, rows = puzzle.h;
		const cw = (w - (cols + 1) * spacing) / cols;
		const ch = (h - (rows + 1) * spacing) / rows;
		for (let r = 0; r < rows; r++) {
			for (let c = 0; c < cols; c++) {
				const cell = puzzle.cells[r][c];
				const type = cell.type;
				const shaded = live ? cell.shaded : undefined;
				let bg = 'rgba(255,255,255,0.1)';
				let edge = null;
				if (type == '+') bg = 'white';
				if (type == '0') { bg = 'red'; edge = 'white'; }
				if (shaded == 0) { bg = 'red'; edge = null; }
				if (type == '1') { bg = 'blue'; edge = 'white'; }
				if (shaded == 1) { bg = 'blue'; edge = null; }
				const cx = x + spacing + c * (cw + spacing);
				const cy = y + spacing + r * (ch + spacing);
				ctx.fillStyle = bg;
				ctx.fillRect(cx, cy, cw, ch);
				if (edge && border) art.border(ctx, cx, cy, cw, ch, 0, border, { fill: edge });
			}
		}
	}

	function drawCursor(ctx, c) {
		if (!c.visible) return;
		const x = IGB.WIDTH / 2 + c.left * VW;
		const y = IGB.H - c.bottom * VW;
		const bw = 0.2 * VW;
		const color = c.nPlayer == 1 ? 'blue' : 'red';
		ctx.save();
		ctx.beginPath();
		ctx.arc(x, y, VW - bw / 2, 0, Math.PI * 2);
		ctx.lineWidth = bw;
		ctx.strokeStyle = color;
		if (c.trigger) ctx.setLineDash([bw * 2, bw * 2]);
		ctx.stroke();
		ctx.restore();
	}

	function drawDashedLine(ctx, x) {
		ctx.save();
		ctx.strokeStyle = 'black';
		ctx.lineWidth = 0.1 * VW;
		ctx.setLineDash([0.1 * VW, 0.1 * VW]);
		ctx.beginPath();
		ctx.moveTo(x, 0);
		ctx.lineTo(x, IGB.H);
		ctx.stroke();
		ctx.restore();
	}

	self.draw = function (ctx) {
		const t = nowS() - t0;

		if (!dead) {
			// adventuregame: the forest, 28% wide tiles, scrolling at a fifth of the walk
			const img = IGB.image(IMG.forest);
			if (img.complete && img.naturalWidth) {
				const tw = IGB.WIDTH * 0.28;
				const th = tw * img.naturalHeight / img.naturalWidth;
				const off = ((bgX * VW) % tw + tw) % tw;
				for (let ty = 0; ty < IGB.H; ty += th) {
					for (let tx = off - tw; tx < IGB.WIDTH; tx += tw) ctx.drawImage(img, tx, ty, tw + 1, th + 1);   // (+1: no seams)
				}
			}

			// the arena, hung from the anchor (left 50%, bottom 0)
			const ax0 = IGB.WIDTH / 2 + arena.left;
			const ay0 = IGB.H - arena.bottom;

			drawBlock(ctx, ax0 + monster.x * W2 * VW, ay0, 3, 10, 0, 'white', t);
			players.forEach((p, i) => {
				drawBlock(ctx, ax0 + p.x * W2 * VW, ay0 - p.y * H2 * VW, 3, throb(t + (i == 1 ? 1 : 0)), i == 1 ? 1.5 * VW : 0, i == 1 ? 'blue' : 'red', t + (i == 1 ? 1 : 0));
			});

			for (const it of items) {
				const x = ax0 + it.left * VW;
				if (it.kind === 'barrier') {
					art.rect(ctx, x - 1.5 * VW, ay0 - 5 * VW, 3 * VW, 5 * VW, { fill: 'black' });
					// the maze's clone, 3vw square in its top (table padding 10% of 3vw)
					const pad = 0.3 * VW;
					drawMazeCells(ctx, it.puzzle, x - 1.5 * VW + pad, ay0 - 5 * VW + pad, 3 * VW - 2 * pad, 3 * VW - 2 * pad, 2 * PX, 0, false);
				} else if (it.kind === 'banner') {
					const lh = it.lineHeight * VW;
					lineText(ctx, it.text, x, ay0 - it.bottom * VW - lh, it.size * VW, lh, it.color);
				} else if (it.kind === 'platform') {
					art.rect(ctx, x, ay0, it.width * VW, 10 * VW, { fill: 'black' });
				}
			}

			for (const pop of pops) {
				for (const q of pop.particles) {
					const w = q.width * VW, h = q.height * VW;
					if (w <= 0 || h <= 0) continue;
					ctx.fillStyle = 'black';
					ctx.fillRect(ax0 + pop.left * VW + q.left * VW - w / 2, ay0 + q.top * VW - h / 2, w, h);
				}
			}

			// the caption (h): 1.2vw letters on black, on a 2vw line, bottom 7vw
			if (hText.length) {
				const size = 1.2 * VW, lh = 2 * VW;
				const top = IGB.H - 7 * VW - lh;
				const { asc, desc } = metrics(ctx, size, FONT);
				const tw = ctx.measureText(hText).width;
				const pad = 0.5 * VW;
				const left = IGB.WIDTH / 2 - (tw + 2 * pad) / 2;
				ctx.fillStyle = 'black';
				ctx.fillRect(left, top + (lh - asc - desc) / 2, tw + 2 * pad, asc + desc);
				lineText(ctx, hText, IGB.WIDTH / 2, top, size, lh, hPlayer == 1 ? 'blue' : 'red');
			}

			// the live maze: 10vw square in the middle, on blurred half-black
			if (puzzleShown) {
				const s = 10 * VW;
				const x = IGB.WIDTH / 2 - s / 2, y = IGB.H / 2 - s / 2;
				const m = ctx.getTransform();
				ctx.save();
				ctx.beginPath();
				ctx.rect(x, y, s, s);
				ctx.clip();
				ctx.setTransform(1, 0, 0, 1, 0, 0);
				ctx.filter = `blur(${art.px(ctx, 0.3 * VW)}px)`;
				const sx = Math.floor(m.a * x + m.e), sy = Math.floor(m.d * y + m.f), sw = Math.ceil(m.a * s), sh = Math.ceil(m.d * s);
				ctx.drawImage(ctx.canvas, sx, sy, sw, sh, sx, sy, sw, sh);
				ctx.restore();
				art.rect(ctx, x, y, s, s, { fill: 'rgba(0,0,0,0.5)' });
				drawMazeCells(ctx, puzzleShown, x, y, s, s, 2 * PX, 0.3 * VW, true);
			}
		} else {
			// adventuredeath:after: the black block with the glowing ". ."
			const x = 39 * VW, y = 5 * VW, w = IGB.WIDTH - 78 * VW, h = IGB.H - 5 * VW;
			// (box-shadow 0 0 2vw 1vw red: the box grown by 1vw, blurred, cast from off-stage)
			const FAR = 10000;
			art.rect(ctx, x - VW - FAR, y - VW, w + 2 * VW, h + 2 * VW, { fill: 'red', shadow: { color: 'red', blur: 2 * VW, x: FAR, y: 0 } });
			art.rect(ctx, x, y, w, h, { fill: 'black' });
			ctx.save();
			art.setShadow(ctx, { color: 'white', blur: 2 * VW, x: 0, y: 0 });
			lineText(ctx, '. .', x + w / 2, y, 13 * VW, 10 * VW, 'white');
			ctx.restore();
		}

		// adventureaudio: ▶
		ctx.save();
		ctx.font = `600 ${1.5 * VW}px Rubik, sans-serif`;
		ctx.textAlign = 'left';
		ctx.textBaseline = 'middle';
		ctx.fillStyle = 'white';
		ctx.fillText('▶', BTN.x, BTN.y + BTN.h / 2);
		ctx.restore();

		// .adventurewrapper:after: dashed lines down the front wall's edges
		drawDashedLine(ctx, 33.3 * VW + 0.05 * VW);
		drawDashedLine(ctx, IGB.WIDTH - 33.3 * VW - 0.05 * VW);

		// the cursors (z-index 1, over everything)
		for (const p of players) drawCursor(ctx, p.cursor);
		for (const c of triggers) drawCursor(ctx, c);
	};

	self.fini = function () {
		stage.$el.off('.adventure');
	};
});
