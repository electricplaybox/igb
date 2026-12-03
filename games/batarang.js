/*
 * Batarang
 *
 * Batman vs Poison Ivy's plants in an overgrown greenhouse (the old code
 * called it bat-vines). Each level hangs one to three small puzzle windows on
 * the walls: citizens dangle from vines over man-eating plants, walkers,
 * spitters, bombs and Ivy herself. Tap a window to zoom into it through Bat
 * goggles; then two players pick up a batarang each by standing in their
 * START HERE corner (back of the room, left for red, right for blue) and aim
 * by walking about: hold the reticule on a vine (or a chomping Ivy tendril)
 * and the batarang flies and cuts it. Drop every citizen safely to the ground
 * so they walk off-screen; kill one and the window says so (tap ↻ to retry).
 * Clear every window to move on. Levels loop for ever; there's no end.
 *
 * As in the original: index.html?batarang&N starts at level N (0 first), the
 * SKIP strip skips a level, and music starts on the first click.
 *
 * Input: px and pz of the first two players, seen from the zoomed wall (the
 * middle third of the room maps onto the window), and clicks / touches on
 * the windows and buttons.
 */
IGB.register('batarang', function BatarangGame(stage, playersMeta) {

	const self = this;
	const art = IGB.art;
	const A = IGB.assetBase + 'assets/batarang/';   // (from GitHub Pages inside the hub artifact, which can't hold them: core/igb.js)

	const BatVines = {};
	BatVines.FPS = 50;
	BatVines.W = 1600;
	BatVines.H = 1000;
	BatVines.GRIDSIZE = 50;
	BatVines.GRAVITY = 0.015;
	BatVines.ARENA = { W: 16, H: 10 };
	const G = BatVines.GRIDSIZE;

	// The old walls were inline-blocks 33.3% wide, centred in the 4800 world.
	const WALL_W = IGB.WIDTH * 0.333;
	const WALL_X0 = (IGB.WIDTH - 3 * WALL_W) / 2;
	const wallX = (n) => WALL_X0 + n * WALL_W;

	// The old page's font (Lexend, thin), loaded for this game and dropped with it.
	const $font = $('<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Lexend:wght@100..900&display=swap">').appendTo('head');
	if (document.fonts) {
		for (const f of ['100 75px Lexend', '300 50px Lexend']) document.fonts.load(f).catch(() => {});
	}
	const font = (weight, size) => `${weight} ${size}px Lexend, serif`;

	let now = 0;   // ms, for the CSS sprite and flash animations

	// CSS "flash": opacity 1 -> 0.5 -> 1 over 0.5s, each half eased
	function flash() {
		const t = (now % 500) / 500;
		return t < 0.5 ? 1 - 0.5 * $.easing.ease(t * 2) : 0.5 + 0.5 * $.easing.ease(t * 2 - 1);
	}

	// an svg path: black, 10px, butt caps and mitred joins
	function strokeLine(ctx, points) {
		ctx.beginPath();
		points.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
		ctx.strokeStyle = 'black';
		ctx.lineWidth = 10;
		ctx.stroke();
	}

	/* ---------- the pieces, as they were ---------- */

	function BatVinesPop(x, y, w, h) {
		let self = this;
		let particles = 5;
		let rMin = Math.min(w / 4, h / 4);
		let rMax = Math.min(w / 3, h / 3);

		self.particles = [];
		for (var i = 0; i < particles; i++) {

			let pr = rMin + Math.random() * (rMax - rMin);
			let cx = x + w / 2;
			let cy = y + h / 2;
			let ox = Math.random() * (w / 2 - pr) * ((Math.random() > 0.5) ? 1 : -1);
			let oy = Math.random() * (h / 2 - pr) * ((Math.random() > 0.5) ? 1 : -1);

			let p = { left: cx + ox, top: cy + oy, width: pr * 2 };
			self.particles.push(p);
			$(p).animate({
				left: cx + ox * 2,
				top: cy + oy * 2 - 5 - Math.random() * 5,
				width: 0,
			}, 200 + Math.random() * 1000);
		}

		self.draw = function (ctx) {
			for (const p of self.particles) {
				if (p.width > 0) art.circle(ctx, p.left, p.top, p.width / 2, { fill: 'white' });
			}
		};
	}

	function BatVinesPlayer(n) {

		let audio = stage.audio();
		audio.add('throw', A + 'sfx-throw.mp3', 0.2);
		audio.add('locking', A + 'sfx-locking.mp3', 0.1, true);
		audio.add('cut', A + 'sfx-swipe.mp3', 0.1);
		audio.add('reload', A + 'sfx-reload.mp3', 0.1);

		const FPFOCUS = BatVines.FPS / 2;
		const FPTHROW = BatVines.FPS / 2;

		let self = this;
		self.isActive = false;
		self.isCutting = false;

		let dir = n == 0 ? -1 : 1;

		let sx = -2;
		let sy = BatVines.ARENA.H + 2;
		if (n == 1) sx = BatVines.ARENA.W + 2;

		// what the old elements showed
		const zone = { left: sx * G, top: BatVines.ARENA.H * G, visible: true };
		const batarang = { left: sx * G, top: sy * G, scale: 5, opacity: 0, active: false };
		const reticule = { left: 0, top: 0, width: G, height: G, active: undefined, text: '' };

		self.targeting = 0;
		self.throwing = 0;

		self.setPos = function (px, py) {

			let amtFocus = self.targeting / FPFOCUS;
			if (amtFocus > 1) amtFocus = 1;

			if (amtFocus > 0 && !self.isThrowing) audio.play('locking');
			else audio.stop('locking');

			// (NaN css was ignored: the reticule stayed where it was)
			if (isFinite(px)) reticule.left = px * G;
			if (isFinite(py)) reticule.top = py * G;
			reticule.width = (2.5 - amtFocus * 1.5) * G;
			reticule.height = (1.5 - amtFocus * 0.5) * G;

			if (self.isThrowing) {

				self.throwing++;
				let amtThrow = self.throwing / FPTHROW;
				if (amtThrow > 1) amtThrow = 1;

				let dx = (px - sx);
				let dy = (py - sy);

				let x = sx + dx * amtThrow;
				let y = sy + dy * amtThrow;

				if (isFinite(x)) batarang.left = x * G;
				if (isFinite(y)) batarang.top = y * G;
				batarang.scale = 5 - amtThrow * 4;

			} else {

				if (
					(!self.isActive && n == 0 && px < 0 && py > BatVines.ARENA.H) ||
					(!self.isActive && n == 1 && px > BatVines.ARENA.W && py > BatVines.ARENA.H)
				) {

					audio.play('reload');
					self.isActive = true;
				}

				if (self.isActive && self.targeting >= FPFOCUS) {
					audio.play('throw');
					self.isThrowing = true;
				}

				zone.visible = !self.isActive;
				batarang.opacity = self.isActive ? 1 : 0;

				reticule.active = self.isActive;
				reticule.text = self.isActive ? '' : 'OFF';
			}

			batarang.active = self.isThrowing;

			self.isCutting = self.throwing >= FPTHROW;
			if (self.isCutting) audio.play('cut');
		};

		self.reset = function () {
			self.isCutting = false;
			// self.isActive = false;
			self.isThrowing = false;
			self.targeting = 0;
			self.throwing = 0;
			audio.stop('locking');   // (fix: the loop played on for ever once nothing called setPos)

			batarang.left = sx * G;
			batarang.top = sy * G;
			batarang.scale = 5;
		};

		const color = n == 0 ? 'red' : 'blue';
		const zoneFill = n == 0 ? 'rgba(255,0,0,0.2)' : 'rgba(0,0,255,0.2)';
		const zoneTilt = n == 0 ? 15 : -15;

		self.draw = function (ctx) {

			// the START HERE zone: 800 x 800 (+50 padding, 4px border), an ellipse,
			// translate(-50%, -50px) rotate(±15deg) about its centre
			if (zone.visible) {
				ctx.save();
				ctx.globalAlpha *= flash();
				ctx.translate(zone.left, zone.top - 50 + 429);
				ctx.rotate(zoneTilt * Math.PI / 180);
				art.ellipse(ctx, 0, 0, 404, 429, { fill: zoneFill });
				ctx.beginPath();
				ctx.ellipse(0, 0, 402, 427, 0, 0, Math.PI * 2);
				ctx.setLineDash([9, 5]);
				ctx.lineWidth = 4;
				ctx.strokeStyle = color;
				ctx.stroke();
				ctx.setLineDash([]);
				ctx.font = font(300, G);
				ctx.fillStyle = color;
				ctx.textAlign = 'center';
				ctx.textBaseline = 'middle';
				ctx.fillText('START HERE', 0, -429 + 4 + G + G / 2);
				ctx.restore();
			}

			// the batarang: scale, tilt, squashed flat, spinning while thrown
			if (batarang.opacity > 0) {
				const img = art.ready(A + (n == 0 ? 'bat-symbol-red.png' : 'bat-symbol-blue.png'));
				if (img) {
					ctx.save();
					ctx.translate(batarang.left, batarang.top);
					ctx.scale(batarang.scale, batarang.scale);
					ctx.rotate(-dir * 10 * Math.PI / 180);
					ctx.scale(1, 0.5);
					if (batarang.active) ctx.rotate((now % 300) / 300 * Math.PI * 2);
					const ih = 2 * G * img.naturalHeight / img.naturalWidth;
					ctx.drawImage(img, -G, -ih / 2, 2 * G, ih);
					ctx.restore();
				}
			}

			// the reticule: two brackets, OFF until a batarang is picked up
			ctx.save();
			if (reticule.active !== true) ctx.globalAlpha *= flash();
			const w = reticule.width, h = reticule.height;
			const x0 = reticule.left - w / 2, y0 = reticule.top - h / 2;
			const bw = w * 0.25;
			ctx.fillStyle = color;
			ctx.fillRect(x0, y0, bw, 4);
			ctx.fillRect(x0, y0, 4, h);
			ctx.fillRect(x0, y0 + h - 4, bw, 4);
			ctx.fillRect(x0 + w - bw, y0, bw, 4);
			ctx.fillRect(x0 + w - 4, y0, 4, h);
			ctx.fillRect(x0 + w - bw, y0 + h - 4, bw, 4);
			if (reticule.text) {
				ctx.font = font(300, G);
				ctx.textAlign = 'center';
				ctx.textBaseline = 'middle';
				ctx.fillText(reticule.text, reticule.left, reticule.top);
			}
			ctx.restore();
		};
	}

	// the arena's ↻ button (batvinesreset)
	const RESET = { x: -4 * G, y: -2 * G, w: 3 * G, h: 3 * G };
	function ResetNode(arena) {
		this.kind = 'reset';
		this.arena = arena;
		this.draw = function (ctx) {
			art.image(ctx, A + 'reset-ccw.svg', RESET.x + RESET.w / 4, RESET.y + RESET.h / 4, RESET.w / 2, RESET.h / 2);
		};
	}

	// text the old code put in with $el.html(...)
	function TextNode(text) {
		this.kind = 'text';
		this.draw = function (ctx) {
			ctx.save();
			ctx.font = font(100, G * 1.5);
			ctx.fillStyle = 'white';
			ctx.textAlign = 'center';
			ctx.textBaseline = 'middle';
			// line-height = the arena's height; long text wraps at its width
			const words = String(text).split(/\s+/).filter(Boolean);
			const lines = [];
			let line = '';
			for (const w of words) {
				const next = line ? line + ' ' + w : w;
				if (line && ctx.measureText(next).width > BatVines.ARENA.W * G) { lines.push(line); line = w; }
				else line = next;
			}
			if (line) lines.push(line);
			const LH = BatVines.ARENA.H * G;
			lines.forEach((l, i) => ctx.fillText(l, BatVines.ARENA.W * G / 2, LH / 2 + i * LH));
			ctx.restore();
		};
	}

	function BatVinesArena(layout, puzzle) {

		let audio = stage.audio();
		audio.add('fail', A + 'plant-fail.mp3', 1);
		audio.add('clear', A + 'plant-clear.mp3', 0.6);

		let self = this;
		self.kind = 'arena';
		self.failState = undefined;
		self.active = false;
		self.isFailed = false;
		self.isCleared = false;

		// left / top / scale (with a 0.5s CSS transition), the 'active' attribute,
		// and the arena's child elements in DOM order
		self.pos = { left: layout.x, top: layout.y, scale: layout.scale };
		self.activeAttr = undefined;
		self.children = [];

		let knots = [];
		let ropes = [];
		let actors = [];
		let players = [];

		// $el.html(text): replaces every child (html(undefined) changed nothing)
		function html(text) {
			if (text === undefined) return;
			self.children = [new TextNode(text)];
		}

		self.reset = function () {

			self.failState = undefined;
			self.isFailed = false;
			self.isCleared = false;

			for (var p in players) players[p].reset();   // (fix: stop their locking loop)
			self.children = [];

			knots = [];
			ropes = [];
			actors = [];
			players = [];

			for (var r in puzzle.ropes) {
				ropes[r] = new BatVinesRope(puzzle.ropes[r].x, puzzle.ropes[r].y, puzzle.ropes[r].length, puzzle.ropes[r].count);
				self.children.push(ropes[r]);
			}
			for (var a in puzzle.actors) {
				actors[a] = new BatVinesActor(puzzle.actors[a].x, puzzle.actors[a].y, puzzle.actors[a].w, puzzle.actors[a].h, puzzle.actors[a].type, puzzle.actors[a].dir);
				self.children.push(actors[a]);
				actors[a].arena = self;
				actors[a].def = puzzle.actors[a];
			}
			for (var k in puzzle.knots) {
				knots[k] = new BatVinesKnot(
					ropes[puzzle.knots[k].ropeLeft],
					ropes[puzzle.knots[k].ropeRight],
					actors[puzzle.knots[k].actor],
					puzzle.knots[k].isRespawn,
				);
			}

			for (var i = 0; i < 2; i++) {
				players[i] = new BatVinesPlayer(i);
				players[i].kind = 'player';
				self.children.push(players[i]);
			}

			self.children.push(new ResetNode(self));
		};

		self.reset();

		self.step = function () {

			for (var a in actors) actors[a].step();

			for (var a = 0; a < actors.length; a++) {
				for (var b = a + 1; b < actors.length; b++) {
					actors[a].interactWith(actors[b]);
					actors[b].interactWith(actors[a]);
				}
			}

			let complete = true;
			for (var a in actors) {
				if (actors[a].failState) self.failState = actors[a].failState;
				if (!actors[a].complete) complete = false;
				if (actors[a].spawning) {
					actors.push(actors[a].spawning);
					self.children.unshift(actors[a].spawning);
					actors[a].spawning.arena = self;
					actors[a].spawning = undefined;
				}

				if (actors[a].type == 'ivy' && actors[a].isReadyToMove) {
					self.actorHandball = actors[a];
					actors[a].isReadyToMove = false;
				}
			}

			if (self.failState && !self.isFailed) {

				self.isFailed = true;

				stage.timeout(function () {
					audio.play('fail');
					html(self.failState);
					self.children.push(new ResetNode(self));
				}, 500);
			}
			if (complete && !self.isCleared) {
				audio.play('clear');
				html('CLEAR!');
				self.isCleared = true;
				for (var p in players) players[p].isActive = false;
			}
		};

		self.getDistance = function (a, b) {
			return Math.hypot(a.x - b.x, a.y - b.y);
		};

		self.getTargetAt = function (pt) {

			let min = 100;
			let targeting = undefined;

			for (var a in actors) {
				let d = self.getDistance(pt, actors[a]);
				let size = 1;

				if (d < size) {
					min = d;
					targeting = actors[a];
				}

				if (actors[a].subtargets) {
					for (var s in actors[a].subtargets) {
						let d = self.getDistance(pt, actors[a].subtargets[s]);
						if (d < 1) {
							min = d;
							targeting = actors[a].subtargets[s];
						}
					}
				}
			}

			if (min > 1) min = 1;

			if (!targeting) {
				for (var r in ropes) {

					for (var t in ropes[r].targets) {
						let d = self.getDistance(pt, ropes[r].targets[t]);
						if (!ropes[r].isDamaged && d < min) {
							min = d;
							targeting = ropes[r];
						}
					}
				}
			}

			return targeting;
		};

		self.setPlayerPositions = function (positions) {
			for (var n in players) {

				let rx = 0;
				let ry = 0;
				const pos = positions[n] || {};

				if (layout.wall == 0) {
					rx = (pos.pz);
					ry = (pos.px);
				} else if (layout.wall == 1) {
					rx = pos.px;
					ry = (1 - pos.pz);
				} else if (layout.wall == 2) {
					rx = (1 - pos.pz);
					ry = (1 - pos.px);
				}

				rx = rx * 3 - 1;
				ry = ry * 3 - 1;

				//get the grid position
				let gx = rx * BatVines.ARENA.W;
				let gy = ry * BatVines.ARENA.H;

				if (players[n].isActive) {

					let isTargeting = self.getTargetAt({ x: gx, y: gy });

					if (isTargeting) players[n].targeting++;
					else players[n].targeting = 0;

					if (players[n].isCutting) {
						players[n].reset();

						if (isTargeting) {
							if (isTargeting.doCut) isTargeting.doCut(gx, gy);
							else isTargeting.hitWithBatarang();
						}

					}
				}

				players[n].setPos(gx, gy);
			}
		};

		self.setActive = function (b) {

			self.active = b;
			self.activeAttr = b;

			for (var n in players) players[n].reset();

			const to = b ? {
				left: BatVines.W / 2 - BatVines.ARENA.W / 2 * G,
				top: BatVines.H / 2 - BatVines.ARENA.H / 2 * G,
				scale: 1,
			} : {
				left: layout.x,
				top: layout.y,
				scale: layout.scale,
			};
			// transition: all 0.5s
			$(self.pos).stop(true).animate(to, { duration: 500, easing: 'ease' });
		};

		self.handballTo = function (actor, arena) {

			let iActor = actors.indexOf(actor);
			actors.splice(iActor, 1);
			const iChild = self.children.indexOf(actor);
			if (iChild > -1) self.children.splice(iChild, 1);
			arena.addActor(actor);

			puzzle.actors.splice(puzzle.actors.indexOf(actor.def), 1);
		};

		self.addActor = function (actor) {
			actors.push(actor);
			self.children.push(actor);
			actor.arena = self;

			puzzle.actors.push(actor.def);
		};

		// the ↻ button, in this arena's own units (only shown while active)
		self.resetAt = function (x, y) {
			if (self.activeAttr !== true) return false;
			const ax = (x - self.wallX - self.pos.left) / self.pos.scale;
			const ay = (y - self.pos.top) / self.pos.scale;
			return self.children.some((c) => c.kind == 'reset')
				&& ax >= RESET.x && ax < RESET.x + RESET.w && ay >= RESET.y && ay < RESET.y + RESET.h;
		};

		self.draw = function (ctx) {
			const active = self.activeAttr === true;
			ctx.save();
			ctx.translate(self.wallX + self.pos.left, self.pos.top);
			ctx.scale(self.pos.scale, self.pos.scale);

			const AW = BatVines.ARENA.W * G, AH = BatVines.ARENA.H * G;

			// text is in-flow content, painted under the positioned elements
			for (const c of self.children) if (c.kind == 'text') c.draw(ctx);

			// :before, the floor strip under the arena
			if (active) {
				art.rect(ctx, -AW, AH, AW * 3, 200, { fill: 'rgba(0,0,0,0.3)' });
				art.tile(ctx, A + 'plant-floor.png', -AW, AH, AW * 3, 200, AW * 3 * 0.05);
			}

			for (const c of self.children) {
				if (c.kind == 'text' || c.kind == 'reset') continue;
				if (c.kind == 'player' && !active) continue;
				c.draw(ctx);
			}

			// :after, a shadow above it
			if (active) {
				art.rect(ctx, -AW, -100, AW * 3, 100, { fill: art.linear(ctx, 0, -100, 0, 0, ['rgba(0,0,0,0)', 'rgba(0,0,0,0.3)']) });
				for (const c of self.children) if (c.kind == 'reset') c.draw(ctx);   // z-index 4
			}
			ctx.restore();
		};
	}

	function BatVinesRope(x, y, length, count = 1) {
		let self = this;
		let cache = { x: x, y: y, length: length };

		self.x = x;
		self.y = y;
		self.length = length;

		self.thick = 1;

		self.targets = [];

		self.visible = true;
		// the three strands (as many shown as the rope has), each a cubic bezier in grid units
		const paths = [{ visible: 0 < count }, { visible: 1 < count }, { visible: 2 < count }];
		let strokeWidth = 10;
		const cuts = [];         // the plant-cut marks (batcut)
		const onCut = [];        // the old $target's click handlers

		self.isCut = false;

		self.to = function (x2, y2, hang) {

			x2 -= x;
			y2 -= y;

			cache.x2 = x2;
			cache.y2 = y2;
			cache.hang = hang;

			paths[0].c = [0, 0, 0, hang, x2, hang, x2, y2];
			paths[1].c = [-0.5, 0, 0, hang, x2 - 0.4, hang, x2 - 0.4, y2 + 0.5];
			paths[2].c = [0.5, 0, 0, hang, x2 + 0.4, hang, x2 + 0.4, y2 - 0.5];

			for (var i = 0; i < 5; i++) {
				let pt = getPointOnBezier(0, 0, 0, hang, x2, hang, x2, y2, 0.1 * i);
				self.targets[i] = { x: self.x + pt.x, y: self.y + pt.y };
			}

			strokeWidth = 2 * self.thick * 5;
		};

		self.to(self.x, self.y + length, length);

		function getPointOnBezier(p0x, p0y, p1x, p1y, p2x, p2y, p3x, p3y, t) {
			let x = (1 - t) * (1 - t) * (1 - t) * p0x + 3 * (1 - t) * (1 - t) * t * p1x + 3 * (1 - t) * t * t * p2x + t * t * t * p3x;
			let y = (1 - t) * (1 - t) * (1 - t) * p0y + 3 * (1 - t) * (1 - t) * t * p1y + 3 * (1 - t) * t * t * p2y + t * t * t * p3y;
			return { x: x, y: y };
		}

		function removeCut(cut) {
			const i = cuts.indexOf(cut);
			if (i > -1) cuts.splice(i, 1);
		}

		self.onCut = function (fn) {
			onCut.push(fn);
		};

		self.doCut = function (gx, gy) {

			if (!self.isDamaged) {
				self.$cut = { left: (gx - self.x) * G, top: (gy - self.y) * G };
				cuts.push(self.$cut);

				if (count == 1) {
					self.length += 0.1;
					self.thick = 0.8;

					$(self).animate({ length: self.length + 0.4, thick: 0.5 }, {
						duration: 500,
						step: function () {
							self.knot.rehang();
						}, done: function () {
							finaliseCut();
						},
					});

					self.isDamaged = true;
				} else {
					count--;

					$(self).animate({ length: self.length + 0.05, thick: self.thick - 0.1 }, {
						duration: 200,
						step: function () {
							self.knot.rehang();
						}, done: function () {
							paths[count].visible = false;
							removeCut(self.$cut);
						},
					});
				}


			}

		};

		function finaliseCut() {
			self.visible = false;
			self.isCut = true;
			for (const fn of onCut) fn();
		}

		self.reset = function () {
			if (self.$cut) removeCut(self.$cut);
			self.thick = 1;
			self.length = cache.length;
			self.isCut = false;
			self.isDamaged = false;
			self.visible = true;
		};

		self.doRespawnAnim = function () {

			let anim = { x: cache.x2, y: cache.y2 };

			$(anim).animate({ x: 0, y: 0 }, { duration: 250, ease: 'linear', step: redraw, complete: redraw });

			function redraw() {
				for (const p of paths) p.c = [anim.x, anim.y, anim.x, cache.hang, cache.x2, cache.hang, cache.x2, cache.y2];
			}
		};

		self.draw = function (ctx) {
			if (!self.visible) return;
			ctx.save();
			ctx.translate(self.x * G, self.y * G);
			ctx.strokeStyle = 'black';
			ctx.lineWidth = strokeWidth;
			for (const p of paths) {
				if (!p.visible) continue;
				const c = p.c;
				ctx.beginPath();
				ctx.moveTo(c[0] * G, c[1] * G);
				ctx.bezierCurveTo(c[2] * G, c[3] * G, c[4] * G, c[5] * G, c[6] * G, c[7] * G);
				ctx.stroke();
			}
			for (const cut of cuts) art.image(ctx, A + 'plant-cut.png', cut.left - G, cut.top - G, 2 * G, 2 * G);
			ctx.restore();
		};
	}

	function BatSineVine(from, to) {

		const SEGMENTS = 30;
		const WAVES = 3;
		const AMPLITUDE = 60;

		let self = this;
		self.kind = 'vine';

		let dx = to.x - from.x;
		let dy = to.y - from.y;
		let dist = Math.hypot(dx, dy);

		let r = Math.atan2(dy, dx);

		self.start = 0;
		self.progress = 0;
		self.offset = 0;

		let points = [];

		self.redraw = function () {
			self.targets = [];

			let iMin = Math.round(SEGMENTS * self.start);
			let iMax = Math.round(SEGMENTS * self.progress);

			if (iMin < 0) iMin = 0;
			if (iMax > SEGMENTS - 1) iMax = SEGMENTS - 1;

			// the svg: viewBox 0 -2 1 4 stretched over dist x 2*AMPLITUDE
			points = [];
			for (var i = iMin; i < iMax; i++) {
				points.push([i / SEGMENTS * dist * G, Math.sin(i / WAVES + self.offset) * AMPLITUDE / 2]);
			}
		};

		self.draw = function (ctx) {
			if (points.length < 2) return;
			ctx.save();
			ctx.translate(from.x * G, from.y * G);
			ctx.rotate(r);
			strokeLine(ctx, points);
			ctx.restore();
		};
	}

	function BatVinesChomp(ivy, goody) {

		const SEGMENTS = 50;
		const WAVES = 3;
		const AMPLITUDE = 30;

		let dx = goody.x - ivy.x;
		let dy = goody.y - ivy.y;
		let dist = Math.hypot(dx, dy);


		let r = Math.atan2(dy, dx);

		let self = this;
		self.visible = true;

		self.goody = goody;

		self.progress = 0;
		self.offset = 0;
		self.targets = [];

		let points = [];
		const mouth = { left: 0, top: 0, r: 0 };

		function getXY(i, isGlobal) {
			let x = dist * (i / SEGMENTS);
			let y = Math.sin(i / WAVES + self.offset) * AMPLITUDE / G;

			if (isGlobal) {
				let dist = Math.hypot(x, y);

				return {
					x: ivy.x - Math.sin(r - Math.PI / 2) * dist,
					y: ivy.y + Math.cos(r - Math.PI / 2) * dist,
				};
			}

			return { x: x, y: y };
		}

		self.redraw = function () {

			self.targets = [];

			// the svg: viewBox 0 -2 1 4 stretched over dist x 2*AMPLITUDE
			points = [[0, 0]];
			let iMax = Math.floor(SEGMENTS * self.progress);

			for (var i = 0; i < iMax; i++) {
				points.push([i / SEGMENTS * dist * G, Math.sin(i / WAVES + self.offset) * AMPLITUDE / 2]);

				self.targets[i] = getXY(i, true);
				self.targets[i].doCut = self.doCut;
			}

			let iPrev = iMax ? iMax - 1 : 0;
			let x1 = dist * (iPrev / SEGMENTS) * G;
			let y1 = Math.sin(iPrev / WAVES + self.offset) * AMPLITUDE;

			let x = dist * (iMax / SEGMENTS) * G;
			let y = Math.sin(iMax / WAVES + self.offset) * AMPLITUDE;

			mouth.left = x;
			mouth.top = y;
			mouth.r = Math.atan2(y - y1, x - x1);
		};

		self.step = function () {
			if (self.progress < 1) self.progress += 0.03 / dist;
			else self.progress = 1;
			self.offset += 0.03;
			self.redraw();
		};

		self.doCut = function () {
			self.visible = false;
			self.dead = true;
		};

		// drawn at the ivy's own position (top: 50% of her box)
		self.draw = function (ctx) {
			if (!self.visible) return;
			ctx.save();
			ctx.rotate(r);
			art.circle(ctx, 0, 0, 10, { fill: 'red' });
			ctx.save();
			ctx.translate(mouth.left, mouth.top);
			ctx.rotate(mouth.r);
			art.image(ctx, A + 'plant-chomp.png', -G / 2, -G / 2, G, G);
			ctx.restore();
			if (points.length > 1) strokeLine(ctx, points);
			ctx.restore();
		};
	}

	// sprite sheets: 4 frames, 0.7s a loop
	const SHEETS = { goody: 'plant-dude.png', mouth: 'plant-bigmouth.png', bigmouth: 'plant-bigmouth.png', baddy: 'plant-walk.png' };

	function BatVinesActor(x, y, w, h, type, dir) {

		const SIZE = {
			'goody': { w: 1.5, h: 1.5 },
			'mouth': { w: 2, h: 2 },
			'bigmouth': { w: 4, h: 4 },
			'baddy': { w: 3, h: 3 },
			'spitter': { w: 2.5, h: 2.5 },
			'tentacle': { w: 2, h: 2 },
			'ivy': { w: 0, h: 4 },
			'arrow': { w: 1, h: 0.5 },
			'fragment': { w: 1.5, h: 1.5 },
			'bomb': { w: 2, h: 2 },
			'beam': { w: 4, h: 1 },
		};

		if (SIZE[type]) {
			w = SIZE[type].w;
			h = SIZE[type].h;
		}

		const STOMP = 0.03;
		const WALK = 0.05;
		const SPIT = 1.2;
		const RUN = 0.07;
		const CHASE = 0.1;

		let self = this;
		self.x = x;
		self.y = y;
		self.sy = 0;
		self.w = w;
		self.h = h;
		self.type = type;
		self.grounded = 0;
		self.gravity = false;
		self.active = true;
		self.dead = false;
		self.failState = undefined;
		self.complete = (type != 'goody' && type != 'bigmouth');
		self.isAttacking = false;
		self.dir = dir ? dir : 1;
		self.pause = 0;
		self.state = undefined;

		// what the old element showed: its type / grounded / state attributes,
		// where its css last put it, and its children (pops, Ivy's chomps)
		self.visible = true;
		const el = { type: type, grounded: false, state: undefined, left: x, top: y, rot: 0, dir: self.dir };
		const kids = [];

		self.to = function (x, y) {

			self.x = x;
			self.y = y;

			let rot = (type == 'goody') ? (self.grounded ? 0 : -45) : 0;

			el.left = self.x;
			el.top = self.y;
			el.rot = rot;
			el.dir = self.dir;
			if (self.state !== undefined) el.state = self.state;   // (.attr('state', undefined) set nothing)

		};

		let nFrame = -1;

		self.step = function () {

			if (!self.active) return;

			nFrame++;


			if (self.dead) {

				if (el.type) {
					el.type = undefined;
					kids.push(new BatVinesPop(0, 0, self.w * G, self.h * G));

					if (self.type == 'goody') self.failState = 'You killed a goody!';
					if (self.type == 'bomb') self.failState = 'The bomb exploded!';
				}

				return;
			}

			//APPLY GRAVITY

			if (self.gravity) self.sy += BatVines.GRAVITY;
			self.y += self.sy;

			if ((self.y + self.h / 2) > BatVines.ARENA.H) {
				self.y = BatVines.ARENA.H - self.h / 2;
				self.sy = 1;
				self.grounded++;



				el.grounded = true;

				if (self.type == 'goody') {
					//self.dir = (self.x<BatVines.ARENA.W/2)?-1:1;
					self.x += RUN * self.dir;
					if (self.x < 0 || self.x > BatVines.ARENA.W) self.complete = true;
				}

				if (self.type == 'bomb') self.dead = true;
			}

			//DO UNIQUE BEHAVIOURS

			if (self.type == 'baddy' && !self.isAttacking && self.pause-- < 0) {
				//back and forth
				self.x += self.dir * STOMP;
				if (self.dir == 1 && self.x > BatVines.ARENA.W) {
					self.pause = BatVines.FPS / 2;
					self.dir = -1;
				}
				if (self.dir == -1 && self.x < 0) {
					self.pause = BatVines.FPS / 2;
					self.dir = 1;
				}
			}

			if (self.type == 'arrow') {
				self.x += self.dir * SPIT;
				if (self.x < 0 || self.x > BatVines.ARENA.W) self.dead = true;
			}

			if (self.type == 'spitter') {
				// NOTE Spitter used to be a timed thing. Now he spits when he sees you.
			}

			if (self.type == 'ivy') {

				self.subtargets = [];

				if (self.grounded && self.state != 'transition') {

					if (self.state == 'attack') {
						//check for chomp death
						let allChompsDead = true;
						for (var c in self.chomps) if (!self.chomps[c].dead) allChompsDead = false;

						if (allChompsDead) {
							//move to next arena
							self.targetX = BatVines.ARENA.W;
							self.state = 'transition';
							self.y = BatVines.ARENA.H - self.h / 2;

							self.gravity = false;
							self.grounded = false;

							self.sy = -0.075;


							let from = { x: 0.5 * BatVines.ARENA.W, y: BatVines.ARENA.H };
							let to = { x: 0.5 * BatVines.ARENA.W, y: 0 };
							// (appended to her parent: the arena she's in, if she's still in it)
							const arena = self.arena && self.arena.children.indexOf(self) > -1 ? self.arena : null;
							for (var i = 0; i < 3; i++) {

								let vine = new BatSineVine(from, { x: to.x - 1 + i, y: to.y });
								if (arena) arena.children.push(vine);
								vine.offset = Math.PI * 2 / 3 * i;
								vine.progress = 0.1 + i * 0.1;
								vine.start = -1 + 0.2 * i;
								$(vine).animate({ progress: 2, start: 1 }, {
									duration: 3500 + i * 300, step: vine.redraw, complete: function () {
										// (the old vine.$el.remove ran unbound and removed nothing; its path was empty by then)
										const k = arena ? arena.children.indexOf(vine) : -1;
										if (k > -1) arena.children.splice(k, 1);
									},
								});
							}

						}
					} else {
						//unleash the vines
						self.state = 'attack';
					}
				} else if (self.state == 'transition') {

					if (self.y < -h / 2 - 10) { // adding the 10 here creates a nice delay between appearances
						self.isReadyToMove = true;
						self.state = 'idle';
						self.y = -h / 2;
						self.chomps = undefined;

					}
				} else if (self.state == undefined || self.state == 'idle') {
					//falling
					self.gravity = true;
				}
			}

			// REDRAW
			self.to(self.x, self.y);
		};

		self.interactWith = function (other) {

			if (self.dead || other.dead) return;

			self.isAttacking = false;

			let dx = other.x - self.x;
			let dy = other.y - self.y;
			let d = Math.hypot(dx, dy);
			let dir = dx > 0 ? 1 : -1;

			let isOtherEnemy = (other.type == 'baddy' || other.type == 'spitter' || other.type == 'mouth' || other.type == 'bigmouth');
			let isAttacker = (self.type == 'baddy' || self.type == 'spitter' || self.type == 'ivy');
			let shouldAttack = (isAttacker && other.type == 'goody' && dir == self.dir);

			if (d < 1.5) {
				//BAD THING HIT OTHER THING
				if (self.type == 'arrow' && other.type == 'goody') {
					other.dead = true;
					self.dead = true;
				}
				if (self.type == 'mouth' && other.type == 'goody') other.dead = true;
				if (self.type == 'fragment' && !self.grounded) {
					self.dead = true;
					other.dead = true;
				}
				if (shouldAttack) other.dead = true;

				if (self.type == 'bigmouth' && other.type == 'bomb') {
					other.active = false;
					other.visible = false;
					self.state = 'chew';

					stage.timeout(function () {
						self.dead = true;
					}, 500);

					stage.timeout(function () {
						self.complete = true;
					}, 1500);
				}
			}

			if (self.type == 'spitter' && shouldAttack && Math.abs(dy) < 1 && self.state != 'spit') {

				self.state = 'spit';
				self.spawning = new BatVinesActor(self.x, self.y, 2, 1, "arrow", self.dir);
			}

			if (self.type == 'baddy' && shouldAttack && Math.abs(dy) < 1) {
				//CHASE THE HUMAN!
				self.isAttacking = true;
				self.dir = dx > 0 ? 1 : -1;
				self.x += self.dir * CHASE;
			}

			if (self.type == 'goody' && isOtherEnemy && Math.abs(dy) < 1) {
				self.dir = -dir;
			}

			if (self.type == 'ivy' && self.state == 'attack' && other.type == 'goody' && !other.complete) {

				if (!self.chomps) self.chomps = [];

				//look for existing chomp
				let chomp;
				for (var c in self.chomps) if (self.chomps[c].goody == other) chomp = self.chomps[c];

				if (!chomp) {
					chomp = new BatVinesChomp(self, other);
					kids.push(chomp);
					self.chomps.push(chomp);
				}

				if (!chomp.dead) {
					chomp.step();
					if (chomp.progress == 1) chomp.goody.dead = true;
					self.subtargets = self.subtargets.concat(chomp.targets);
				}
			}
		};

		self.hitWithBatarang = function () {
			if (self.type == 'goody') self.dead = true;
		};

		self.draw = function (ctx) {
			if (!self.visible) return;
			const pw = self.w * G, ph = self.h * G;
			ctx.save();
			ctx.translate(el.left * G, el.top * G);
			ctx.rotate(el.rot * Math.PI / 180);
			ctx.scale(el.dir, 1);

			const t = el.type;
			if (t) {
				let src, frame = -1;
				if (t == 'bigmouth' && el.state == 'chew') src = 'plant-bigmouth-chew.png';
				else if (SHEETS[t]) { src = SHEETS[t]; frame = Math.floor(now / 175) % 4; }
				else if (t == 'spitter') src = el.grounded ? 'plant-spitter-grounded.png' : 'plant-spitter.png';
				else if (t == 'fragment') src = el.grounded ? 'plant-fragment-dead.png' : 'plant-fragment.png';
				else if (t == 'bomb') src = 'plant-bomb.png';
				else if (t == 'arrow') src = 'plant-spit-arrow.png';
				const img = src && art.ready(A + src);
				if (img) {
					if (frame >= 0) {
						const fw = img.naturalWidth / 4;
						ctx.drawImage(img, frame * fw, 0, fw, img.naturalHeight, -pw / 2, -ph / 2, pw, ph);
					} else if (t == 'arrow') {
						// width 100%, centred, clipped to the 1 x 0.5 box
						const ih = pw * img.naturalHeight / img.naturalWidth;
						ctx.save();
						ctx.beginPath();
						ctx.rect(-pw / 2, -ph / 2, pw, ph);
						ctx.clip();
						ctx.drawImage(img, -pw / 2, -ih / 2, pw, ih);
						ctx.restore();
					} else {
						ctx.drawImage(img, -pw / 2, -ph / 2, pw, ph);
					}
				}
			}

			// children: pops sit in the box's own coordinates; chomps at Ivy's middle
			for (const k of kids) {
				if (k instanceof BatVinesPop) {
					ctx.save();
					ctx.translate(-pw / 2, -ph / 2);
					k.draw(ctx);
					ctx.restore();
				} else k.draw(ctx);
			}

			// Ivy's picture is her :after, over her children
			if (t == 'ivy') {
				art.image(ctx, A + (el.state == 'attack' ? 'plant-ivy-squat.png' : 'plant-ivy.png'), -2 * G, -2 * G, 4 * G, 4 * G);
			}
			ctx.restore();
		};
	}

	function BatVinesKnot(left, right, slave, isRespawn) {

		let self = this;

		let mx;
		let my;

		self.rehang = function () {

			if (left && !left.isCut && right && !right.isCut) {

				let width = right.x - left.x;

				mx = ((left.x + left.length) + (right.x - right.length)) / 2;

				let oxLeft = Math.abs(left.x - mx);
				let oxRight = Math.abs(right.x - mx);

				let hangLeft = left.length - oxLeft;
				let hangRight = right.length - oxRight;

				my = Math.min(left.y + hangLeft, right.y + hangRight);

				left.to(mx, my, hangLeft);
				right.to(mx, my, hangRight);
				slave.to(mx, my);
			} else {

				let only = left.isCut ? right : left;


				mx = only.x;
				my = only.y + only.length;
				only.to(mx, my, my);
				slave.to(mx, my);

			}
		};

		if (left) left.knot = self;
		if (right) right.knot = self;

		self.rehang();

		function drop() {

			if (left) {
				$(left).stop();
				left.visible = false;
				left.isCut = true;
			}
			if (right) {
				$(right).stop();
				right.visible = false;
				right.isCut = true;
			}

			slave.gravity = true;
		}

		function respawn() {
			let respawner = left.isCut ? left : right;

			respawner.reset();
			self.rehang();
			respawner.doRespawnAnim();
		}

		function dangle() {
			let rope = left.isCut ? right : left;

			let pos = { x: mx, y: my };
			$(pos).animate({ x: rope.x, y: rope.y + rope.length }, {
				duration: 500, easing: 'easeOutBack', step: function (value, prop) {

					let ox = Math.abs(rope.x - pos.x);
					let hang = rope.length - ox;

					rope.to(pos.x, pos.y, hang);
					slave.to(pos.x, pos.y);
				},
			});
		}

		function onCut() {

			let isBoth = (!left || left.isDamaged) && (!right || right.isDamaged);


			if (isBoth) drop();
			else if (isRespawn) respawn();
			else dangle();
		}


		if (right) right.onCut(function () {
			right.isCut = true;
			onCut();
		});

		if (left) left.onCut(function () {
			left.isCut = true;
			onCut();
		});
	}

	/* ---------- the game ---------- */

	// standard arena position and scale for testing
	const MX = BatVines.W / 2 - BatVines.ARENA.W / 2 * G / 2;
	const MY = BatVines.H / 2 - BatVines.ARENA.W / 2 * G / 2;
	const S = 0.5;


	const LEVELS = [

		[
			//LEVEL 0 //VINES
			{ puzzle: 0, wall: 1, x: MX, y: MY, scale: S },
		],
		[
			//LEVEL 0 //VINES
			{ puzzle: 1, wall: 1, x: MX, y: MY, scale: S },
			{ puzzle: 2, wall: 2, x: MX, y: MY, scale: S },
		],
		[
			//LEVEL 1 //MOUTHS
			{ puzzle: 3, wall: 0, x: MX, y: MY, scale: S },
			{ puzzle: 4, wall: 1, x: MX, y: MY, scale: S },
			{ puzzle: 5, wall: 2, x: MX, y: MY, scale: S },
		],
		[
			//LEVEL 2 //FRAGMENTS
			{ puzzle: 6, wall: 0, x: MX, y: MY, scale: S },
			{ puzzle: 7, wall: 1, x: MX, y: MY, scale: S },
			{ puzzle: 8, wall: 2, x: MX, y: MY, scale: S },
		],
		[
			//LEVEL 3 //WALKERS
			{ puzzle: 9, wall: 0, x: MX, y: MY, scale: S },
			{ puzzle: 10, wall: 1, x: MX, y: MY, scale: S },
			{ puzzle: 11, wall: 2, x: MX, y: MY, scale: S },
		],
		[
			//LEVEL 4 //SIMULTANEOUS
			{ puzzle: 12, wall: 0, x: MX, y: MY, scale: S },
			{ puzzle: 13, wall: 1, x: MX, y: MY, scale: S },
			{ puzzle: 14, wall: 2, x: MX, y: MY, scale: S },
		],
		[
			//LEVEL 5 //SPITTERS
			{ puzzle: 15, wall: 0, x: MX, y: MY, scale: S },
			{ puzzle: 16, wall: 1, x: MX, y: MY, scale: S },
			{ puzzle: 17, wall: 2, x: MX, y: MY, scale: S },
		],
		[
			//LEVEL 6 //IVY
			{ puzzle: 18, wall: 0, x: MX, y: MY, scale: S },
			{ puzzle: 19, wall: 1, x: MX, y: MY, scale: S },
			{ puzzle: 20, wall: 2, x: MX, y: MY, scale: S },
		],
		[
			//LEVEL 7 //BOMB
			{ puzzle: 21, wall: 1, x: MX, y: MY, scale: S },
		],
	];

	const AW = BatVines.ARENA.W;
	const AH = BatVines.ARENA.H;

	const PUZZLES = [

		{
			//LEVEL 1a Two citizens. Two vines.
			ropes: [
				{ x: AW * 0.4, y: 0, length: 3 },
				{ x: AW * 0.6, y: 0, length: 5 },
			],
			actors: [
				{ type: 'goody' },
				{ type: 'goody' },
			],
			knots: [
				{ ropeLeft: 0, ropeRight: -1, actor: 0 },
				{ ropeLeft: 1, ropeRight: -1, actor: 1 },
			],
		},
		{
			//LEVEL 1b One citizen. One double-vine.
			ropes: [
				{ x: AW * 0.3, y: 0, length: 7 },
				{ x: AW * 0.6, y: 0, length: 6 },
			],
			actors: [
				{ type: 'goody' },
			],
			knots: [
				{ ropeLeft: 0, ropeRight: 1, actor: 0 },
			],
		},
		{
			//LEVEL 1c Two citizen. Two double-vines.
			ropes: [
				{ x: AW * 0.3, y: 0, length: 6 },
				{ x: AW * 0.5, y: 0, length: 8 },
				{ x: AW * 0.6, y: 0, length: 5 },
				{ x: AW * 0.8, y: 0, length: 5 },
			],
			actors: [
				{ type: 'goody' },
				{ type: 'goody' },
			],
			knots: [
				{ ropeLeft: 0, ropeRight: 2, actor: 0 },
				{ ropeLeft: 1, ropeRight: 3, actor: 1 },
			],
		},
		{
			//LEVEL 2a One double-vine citizen. One mouth monster.
			ropes: [
				{ x: AW * 0.3, y: 0, length: 6 },
				{ x: AW * 0.7, y: 0, length: 6 },
			],
			actors: [
				{ type: 'goody' },
				{ x: AW * 0.3, y: AH, type: 'mouth' },
			],
			knots: [
				{ ropeLeft: 0, ropeRight: 1, actor: 0 },
			],
		},
		{
			//LEVEL 2b Two double-vine citizens. One mouth monster. // VERY GOOD PUZZLE
			ropes: [
				{ x: AW * 0.3, y: 0, length: 6 },
				{ x: AW * 0.5, y: 0, length: 8 },
				{ x: AW * 0.6, y: 0, length: 5 },
				{ x: AW * 0.8, y: 0, length: 5 },
			],
			actors: [
				{ type: 'goody' },
				{ type: 'goody' },
				{ x: AW * 0.55, y: AH, type: 'mouth' },
			],
			knots: [
				{ ropeLeft: 0, ropeRight: 2, actor: 0 },
				{ ropeLeft: 1, ropeRight: 3, actor: 1 },
			],
		},
		{
			//LEVEL 2c Three double-vine citizens. Two mouth monsters.
			ropes: [
				{ x: AW * 0.2, y: 0, length: 6 },
				{ x: AW * 0.3, y: 0, length: 8 },
				{ x: AW * 0.4, y: 0, length: 8 },
				{ x: AW * 0.5, y: 0, length: 8 },
				{ x: AW * 0.6, y: 0, length: 5 },
				{ x: AW * 0.8, y: 0, length: 5 },
			],
			actors: [
				{ type: 'goody' },
				{ type: 'goody' },
				{ type: 'goody' },
				{ x: AW * 0.55, y: AH, type: 'mouth' },
			],
			knots: [
				{ ropeLeft: 0, ropeRight: 2, actor: 0 },
				{ ropeLeft: 1, ropeRight: 4, actor: 1 },
				{ ropeLeft: 3, ropeRight: 5, actor: 2 },
			],
		},
		{
			//Level 3a One fragment. Two mouth monsters. One citizen.
			ropes: [
				{ x: AW * 0.5, y: 0, length: 6 },
				{ x: AW * 0.7, y: 0, length: 3 },
			],
			actors: [
				{ type: 'goody' },
				{ type: 'fragment' },
				{ x: AW * 0.3, y: AH, type: 'mouth' },
				{ x: AW * 0.7, y: AH, type: 'mouth' },
			],

			knots: [
				{ ropeLeft: 0, ropeRight: -1, actor: 0 },
				{ ropeLeft: 1, ropeRight: -1, actor: 1 },
			],
		},
		{
			//Level 3b One double-vine fragment. Two mouth monsters. One citizen.
			ropes: [
				{ x: AW * 0.55, y: 0, length: 3 },
				{ x: AW * 0.3, y: 0, length: 9 },
				{ x: AW * 0.7, y: 0, length: 9 },
			],
			actors: [
				{ type: 'goody' },
				{ type: 'fragment' },
				{ x: AW * 0.3, y: AH, type: 'mouth' },
				{ x: AW * 0.7, y: AH, type: 'mouth' },
			],

			knots: [
				{ ropeLeft: 0, ropeRight: -1, actor: 0 },
				{ ropeLeft: 1, ropeRight: 2, actor: 1 },
			],
		},
		{
			//Level 3c One double-vine fragment. Two mouth monsters. Two citizen.
			ropes: [
				{ x: AW * 0.1, y: 0, length: 8 },
				{ x: AW * 0.45, y: 0, length: 7 },
				{ x: AW * 0.5, y: 0, length: 3 },
				{ x: AW * 0.55, y: 0, length: 9 },
				{ x: AW * 0.9, y: 0, length: 9 },
			],
			actors: [
				{ type: 'fragment' },
				{ type: 'goody' },
				{ type: 'fragment' },
				{ x: AW * 0.1, y: AH, type: 'mouth' },
				{ x: AW * 0.5, y: AH, type: 'mouth' },
				{ x: AW * 0.9, y: AH, type: 'mouth' },
			],

			knots: [

				{ ropeLeft: 0, ropeRight: 1, actor: 0 },
				{ ropeLeft: 2, ropeRight: -1, actor: 1 },
				{ ropeLeft: 3, ropeRight: 4, actor: 2 },

			],
		},
		{
			//Level 4a Two citizens. One Monster.
			ropes: [
				{ x: AW * 0.2, y: 0, length: 5 },
				{ x: AW * 0.8, y: 0, length: 5 },
			],
			actors: [
				{ type: 'goody' },
				{ type: 'goody' },
				{ x: AW * 0.1, y: AH, type: 'baddy' },
			],

			knots: [
				{ ropeLeft: 0, ropeRight: -1, actor: 0 },
				{ ropeLeft: 1, ropeRight: -1, actor: 1 },
			],
		},
		{
			//Level 4b Two double-vine citizens. One Monster.
			ropes: [
				{ x: AW * 0.2, y: 0, length: 8 },
				{ x: AW * 0.4, y: 0, length: 6 },
				{ x: AW * 0.6, y: 0, length: 6 },
				{ x: AW * 0.8, y: 0, length: 8 },
			],
			actors: [
				{ type: 'goody' },
				{ type: 'goody' },
				{ x: AW * 0.1, y: AH, type: 'baddy' },
			],

			knots: [
				{ ropeLeft: 0, ropeRight: 1, actor: 0 },
				{ ropeLeft: 2, ropeRight: 3, actor: 1 },
			],
		},
		{
			//Level 4c One fragment. Two crawling monsters. One citizen.
			ropes: [
				{ x: AW * 0.3, y: 0, length: 3 },
				{ x: AW * 0.7, y: 0, length: 5 },
			],
			actors: [
				{ type: 'fragment' },
				{ type: 'goody' },
				{ x: AW * 0.1, y: AH, type: 'baddy' },
				{ x: AW * 0.9, y: AH, type: 'baddy' },
			],

			knots: [
				{ ropeLeft: 0, ropeRight: -1, actor: 0 },
				{ ropeLeft: 1, ropeRight: -1, actor: 1 },
			],
		},
		{
			// cut at same time
			ropes: [
				{ x: AW * 0.2, y: 0, length: 5 },
				{ x: AW * 0.5, y: 0, length: 7 },
				{ x: AW * 0.7, y: 0, length: 6 },

			],
			actors: [
				{ type: 'goody' },
				{ type: 'fragment' },
				{ x: AW * 0.3, y: AH, type: 'mouth' },
				{ x: AW * 0.9, y: AH, type: 'mouth' },
			],

			knots: [
				{ ropeLeft: 0, ropeRight: 1, actor: 1 },
				{ ropeLeft: 2, actor: 0 },
			],
		},
		{
			// cut at same time
			ropes: [
				{ x: AW * 0.5, y: 0, length: 3 },

				{ x: AW * 0.1, y: 0, length: 6 },
				{ x: AW * 0.4, y: 0, length: 6 },
				{ x: AW * 0.3, y: 0, length: 8 },
				{ x: AW * 0.7, y: 0, length: 8 },
				{ x: AW * 0.6, y: 0, length: 6 },
				{ x: AW * 0.9, y: 0, length: 6 },



			],
			actors: [
				{ type: 'goody' },

				{ type: 'fragment' },
				{ type: 'fragment' },
				{ type: 'fragment' },

				{ x: AW * 0.25, y: AH, type: 'mouth' },
				{ x: AW * 0.5, y: AH, type: 'mouth' },
				{ x: AW * 0.75, y: AH, type: 'mouth' },

			],

			knots: [
				{ ropeLeft: 0, actor: 0 },
				{ ropeLeft: 1, ropeRight: 2, actor: 1 },
				{ ropeLeft: 3, ropeRight: 4, actor: 2 },
				{ ropeLeft: 5, ropeRight: 6, actor: 3 },

			],
		},
		{
			// cut at same time
			ropes: [
				{ x: AW * 0.4, y: 0, length: 3 },

				{ x: AW * 0, y: 0, length: 5 },
				{ x: AW * 0.3, y: 0, length: 5 },
				{ x: AW * 0.5, y: 0, length: 8 },
				{ x: AW * 0.8, y: 0, length: 8 },
				{ x: AW * 1, y: 0, length: 5 },



			],
			actors: [
				{ type: 'goody' },

				{ type: 'fragment' },
				{ type: 'fragment' },
				{ type: 'fragment' },

				{ x: AW * 0.15, y: AH, type: 'mouth' },
				{ x: AW * 0.5, y: AH, type: 'baddy' },
				{ x: AW * 0.8, y: AH, type: 'mouth' },

			],

			knots: [
				{ ropeLeft: 0, actor: 0 },
				{ ropeLeft: 1, ropeRight: 2, actor: 1 },
				{ ropeLeft: 3, ropeRight: 4, actor: 2 },
				{ ropeLeft: 5, actor: 3 },

			],
		},
		{
			// spitter
			ropes: [
				{ x: AW * 0.2, y: 0, length: 8 },
				{ x: AW * 0.6, y: 0, length: 8 },
				{ x: AW * 0.4, y: 0, length: 4 },
				{ x: AW * 0.7, y: 0, length: 5 },
			],
			actors: [

				{ dir: 1, type: 'spitter' },
				{ type: 'goody' },
			],

			knots: [
				{ ropeLeft: 0, ropeRight: 1, actor: 0 },
				{ ropeLeft: 2, ropeRight: 3, actor: 1 },
			],
		},

		{
			// spitter
			ropes: [
				{ x: AW * 0.2, y: 0, length: 3 },
				{ x: AW * 0.7, y: 0, length: 7 },
				{ x: AW * 1, y: 0, length: 8 },
				{ x: AW * 0.5, y: 0, length: 7 },
			],
			actors: [
				{ type: 'goody' },
				{ dir: -1, type: 'spitter' },
				{ type: 'fragment' },
			],

			knots: [
				{ ropeLeft: 0, ropeRight: -1, actor: 0 },
				{ ropeLeft: 1, ropeRight: 2, actor: 1 },
				{ ropeLeft: 3, ropeRight: -1, actor: 2 },
			],
		},
		{
			// spitter
			ropes: [
				{ x: AW * 0.25, y: 0, length: 6 },
				{ x: AW * 0.5, y: 0, length: 3 },
				{ x: AW * 0.75, y: 0, length: 3 },
			],
			actors: [
				{ dir: 1, type: 'spitter' },
				{ type: 'fragment' },
				{ type: 'goody' },

			],

			knots: [
				{ ropeLeft: 0, ropeRight: -1, actor: 0 },
				{ ropeLeft: 1, ropeRight: -1, actor: 1 },
				{ ropeLeft: 2, ropeRight: -1, actor: 2 },
			],
		},
		{
			// IVY
			ropes: [
				{ x: AW * 0.1, y: 0, length: 6, count: 2 },
				{ x: AW * 0.2, y: 0, length: 5, count: 3 },

				{ x: AW * 0.7, y: 0, length: 6, count: 2 },
				{ x: AW * 0.9, y: 0, length: 4, count: 3 },
			],
			actors: [
				{ type: 'goody' },
				{ type: 'goody' },
				{ type: 'goody' },
			],

			knots: [
				{ ropeLeft: 0, actor: 0 },
				{ ropeLeft: 1, actor: 1 },
				{ ropeLeft: 2, ropeRight: 3, actor: 2 },
			],
		},
		{
			// IVY
			ropes: [
				{ x: AW * 0.1, y: 0, length: 5, count: 2 },
				{ x: AW * 0.4, y: 0, length: 6, count: 3 },
				{ x: AW * 1, y: 0, length: 5, count: 3 },
				{ x: AW * 0.6, y: 0, length: 6, count: 2 },
				{ x: AW * 0.9, y: 0, length: 4, count: 3 },
			],
			actors: [
				{ type: 'goody' },
				{ type: 'goody' },
				{ type: 'goody' },
				{ type: 'ivy', x: AW * 0.5, y: 0 },
			],

			knots: [
				{ ropeLeft: 0, ropeRight: 1, actor: 0 },
				{ ropeLeft: 2, actor: 1 },
				{ ropeLeft: 3, ropeRight: 4, actor: 2 },
			],
		},

		{
			// IVY
			ropes: [
				{ x: AW * 0.1, y: 0, length: 5, count: 2 },
				{ x: AW * 0.4, y: 0, length: 6, count: 3 },
				{ x: AW * 0, y: 0, length: 5, count: 3 },
				{ x: AW * 0.7, y: 0, length: 6, count: 2 },
				{ x: AW * 1, y: 0, length: 4, count: 3 },
			],
			actors: [
				{ type: 'goody' },
				{ type: 'goody' },
				{ type: 'goody' },
			],

			knots: [
				{ ropeLeft: 0, ropeRight: 1, actor: 0 },
				{ ropeLeft: 2, actor: 1 },
				{ ropeLeft: 3, ropeRight: 4, actor: 2 },
			],
		},
		{
			// bomb
			ropes: [
				{ x: AW * 0.5, y: 0, length: 6, count: 2 },
				{ x: AW * 0.9, y: 0, length: 6, count: 1 },
				{ x: AW * 0.1, y: 0, length: 5, count: 1 },
				{ x: AW * 0.2, y: 0, length: 3, count: 1 },
			],
			actors: [
				{ type: 'bomb' },
				{ type: 'bigmouth', x: AW * 0.7, y: AH },
				{ type: 'goody' },
				{ type: 'goody' },
				{ type: 'ivy', x: AW * 0.5, y: 0 },
			],

			knots: [
				{ ropeLeft: 0, ropeRight: 1, actor: 0 },
				{ ropeLeft: 2, actor: 2 },
				{ ropeLeft: 3, actor: 3 },
			],
		},

	];

	let audio = stage.audio();
	audio.add('ambience', A + 'plant-ambience.mp3', 0.8, true, true);
	audio.add('music', A + 'plant-music-b.mp3', 0.4, true, true);
	audio.add('zoom', A + 'sfx-zoom.mp3', 0.5);

	// the SKIP strip: full width, bottom 200, 50px padding round a 50px line
	const SKIP = { y: BatVines.H - 200 - 100 - 62.5, h: 100 + 62.5 };

	// the three walls: the 'active' attribute (undefined, true or false) and,
	// in DOM order, the arenas and zoom buttons on each
	const walls = [];
	for (var i = 0; i < 3; i++) walls[i] = { n: i, x: wallX(i), active: undefined, nodes: [] };

	// the zoom-out button: top 150, right 150, 150 square
	const ZOOMOUT = { x: WALL_W - 6 * G, y: 3 * G, w: 3 * G, h: 3 * G };

	let zoomButtons = [];

	function clearArenas() {
		zoomButtons = [];
		for (const w of walls) w.nodes = [];
		while (arenas.length) arenas.pop();
	}

	let iLevel = -1;
	let arenas = [];
	function doNextLevel() {
		iLevel++;

		iLevel = iLevel % LEVELS.length;

		for (var m in LEVELS[iLevel]) {
			let map = LEVELS[iLevel][m];
			let puzzle = PUZZLES[map.puzzle];

			arenas[m] = new BatVinesArena(map, puzzle);
			arenas[m].wallX = walls[map.wall].x;
			walls[map.wall].nodes.push(arenas[m]);

			const button = {
				kind: 'zoom',
				id: Number(m),
				visible: true,
				x: walls[map.wall].x + map.x,
				y: map.y,
				w: map.scale * BatVines.ARENA.W * G,
				h: map.scale * BatVines.ARENA.H * G,
			};
			zoomButtons.push(button);
			walls[map.wall].nodes.push(button);
		}
	}

	let idActive = -1;
	let idLastActive = -1;

	function tick() {

		for (var a = 0; a < arenas.length; a++) {
			arenas[a].step();

			if (arenas[a].actorHandball) {
				// let iNextArena = (a+1)%arenas.length; //make more random

				let maybe = [];
				for (var b = 0; b < arenas.length; b++) if (a != b && !arenas[b].isCleared) maybe.push(b);

				if (maybe.length) {
					let iNextArena = maybe[Math.floor(Math.random() * maybe.length)];
					arenas[a].handballTo(arenas[a].actorHandball, arenas[iNextArena]);
				} else {
					//finished
				}

				arenas[a].actorHandball = undefined;
			}
		}

		// (fix: after SKIP while zoomed in, arenas[idActive] could be missing and this threw every tick)
		if (idActive > -1 && arenas[idActive]) {
			arenas[idActive].setPlayerPositions(players);
			if (arenas[idActive].isCleared) {
				idActive = -1;
				stage.timeout(doArenaClose, 1000);
			}
		}
	}


	function doArenaOpen(id) {
		idActive = idLastActive = id;
		arenas[idActive].setActive(true);
		for (var w = 0; w < walls.length; w++) walls[w].active = (w == LEVELS[iLevel][idActive].wall);
		for (const b of zoomButtons) b.visible = false;
		blurred = [];

		audio.play('zoom');
	}

	function doArenaClose() {

		idActive = -1;
		// (fix: closing twice, by the zoom-out button and the cleared timer, threw once the arenas were gone)
		if (arenas[idLastActive]) arenas[idLastActive].setActive(false);
		for (var w2 in walls) walls[w2].active = undefined;
		for (const b of zoomButtons) b.visible = true;

		let isCleared = true;
		for (var a in arenas) isCleared = isCleared && arenas[a].isCleared;

		if (isCleared) {
			clearArenas();
			stage.timeout(doNextLevel, 1000);
		}
	}

	stage.interval(tick, 1000 / BatVines.FPS);

	let players = [{}, {}];
	self.setPlayers = function (p) {
		// (the old game cut the caller's own array down to two players)
		players = Array.prototype.slice.call(p, 0, 2);
	};

	function onFirstClick() {
		audio.play('music');
		audio.play('ambience');
	}
	$(document).on('click', onFirstClick);

	// clicks: the topmost thing with pointer events takes it
	stage.$el.on('click', function (e) {
		if ($(e.target).closest('button').length) return;
		const p = IGB.toWorld(e);

		// the zoom-out buttons (z-index 4, only on the active wall)
		for (const w of walls) {
			if (w.active !== true) continue;
			const x = p.x - w.x;
			if (x >= ZOOMOUT.x && x < ZOOMOUT.x + ZOOMOUT.w && p.y >= ZOOMOUT.y && p.y < ZOOMOUT.y + ZOOMOUT.h) { doArenaClose(); return; }
		}
		// an active arena's ↻
		for (const a of arenas.slice().reverse()) {
			if (a.resetAt(p.x, p.y)) { a.reset(); return; }
		}
		// the zoom buttons over each small arena
		for (const b of zoomButtons.slice().reverse()) {
			if (b.visible && p.x >= b.x && p.x < b.x + b.w && p.y >= b.y && p.y < b.y + b.h) { doArenaOpen(b.id); return; }
		}
		// SKIP
		if (p.y >= SKIP.y && p.y < SKIP.y + SKIP.h) {
			clearArenas();
			doNextLevel();
		}
	});

	// index.html?batarang&N starts at level N (?players=… set aside)
	let skipID = window.location.search.substr(1).split('&').filter((p) => !p.includes('='))[1];

	if (skipID != undefined) {
		iLevel = skipID - 1;
	}

	doNextLevel();

	/* ---------- drawing ---------- */

	const BG = A + 'bat-greenhouse-bg.png';

	// green, with the greenhouse at 80% over it, and SKIP
	function drawBackdrop(ctx) {
		art.rect(ctx, 0, 0, IGB.WIDTH, BatVines.H, { fill: 'green' });
		art.image(ctx, BG, 0, 0, IGB.WIDTH, BatVines.H, { alpha: 0.8 });
		ctx.save();
		ctx.font = font(100, 50);
		ctx.fillStyle = 'white';
		ctx.textAlign = 'center';
		ctx.textBaseline = 'middle';
		ctx.fillText('SKIP', IGB.WIDTH / 2, SKIP.y + SKIP.h / 2);
		ctx.restore();
	}

	// the active wall's goggles backdrop: what's behind it, blurred 20px
	let blurred = [];
	const BLUR_RES = 0.5;
	function blurredWall(w) {
		if (blurred[w.n]) return blurred[w.n];
		if (!art.ready(BG)) return null;
		// (drawn with a margin of the neighbouring walls, so the edges don't darken)
		const pad = 60;
		const cw = Math.round((WALL_W + 2 * pad) * BLUR_RES), ch = Math.round((BatVines.H + 2 * pad) * BLUR_RES);
		const src = document.createElement('canvas');
		src.width = cw; src.height = ch;
		const sctx = src.getContext('2d');
		sctx.scale(BLUR_RES, BLUR_RES);
		sctx.translate(pad - w.x, pad);
		art.rect(sctx, w.x - pad, -pad, WALL_W + 2 * pad, BatVines.H + 2 * pad, { fill: 'green' });
		drawBackdrop(sctx);
		const out = document.createElement('canvas');
		out.width = cw; out.height = ch;
		const octx = out.getContext('2d');
		octx.filter = `blur(${20 * BLUR_RES}px)`;
		octx.drawImage(src, 0, 0);
		out.pad = pad;
		blurred[w.n] = out;
		return out;
	}

	function drawGogglesBg(ctx, w) {
		ctx.save();
		ctx.beginPath();
		ctx.rect(w.x, 0, WALL_W, BatVines.H);
		ctx.clip();
		const b = blurredWall(w);
		if (b) ctx.drawImage(b, w.x - b.pad, -b.pad, WALL_W + 2 * b.pad, BatVines.H + 2 * b.pad);
		art.rect(ctx, w.x, 0, WALL_W, BatVines.H, { fill: 'rgba(100,100,100,0.4)' });
		// the vine frame: 80% wide, centred, repeating
		const img = art.ready(A + 'bat-vines-frame.png');
		if (img) {
			const fw = WALL_W * 0.8, fh = fw * img.naturalHeight / img.naturalWidth;
			const x0 = w.x + (WALL_W - fw) / 2, y0 = (BatVines.H - fh) / 2;
			for (let y = y0 - fh * Math.ceil(y0 / fh); y < BatVines.H; y += fh) {
				for (let x = x0 - fw * Math.ceil((x0 - w.x) / fw); x < w.x + WALL_W; x += fw) ctx.drawImage(img, x, y, fw, fh);
			}
		}
		ctx.restore();
	}

	function drawZoomButton(ctx, b) {
		if (!b.visible) return;
		art.rect(ctx, b.x, b.y, b.w, b.h, { fill: 'rgba(255,255,255,0.1)' });
		const bw = b.w * 0.1;
		ctx.fillStyle = 'white';
		ctx.fillRect(b.x, b.y, bw, 2);
		ctx.fillRect(b.x, b.y, 2, b.h);
		ctx.fillRect(b.x, b.y + b.h - 2, bw, 2);
		ctx.fillRect(b.x + b.w - bw, b.y, bw, 2);
		ctx.fillRect(b.x + b.w - 2, b.y, 2, b.h);
		ctx.fillRect(b.x + b.w - bw, b.y + b.h - 2, bw, 2);
	}

	self.draw = function (ctx, time) {
		now = time === undefined ? performance.now() : time;

		drawBackdrop(ctx);

		// z-index auto, in DOM order: the small arenas and their zoom buttons
		for (const w of walls) {
			for (const node of w.nodes) {
				if (node.kind == 'zoom') drawZoomButton(ctx, node);
				else if (node.activeAttr !== true) node.draw(ctx);
			}
		}

		// z-index 1: the active wall's blurred, tinted backdrop
		for (const w of walls) if (w.active === true) drawGogglesBg(ctx, w);

		// z-index 2: the zoomed arena
		for (const w of walls) for (const node of w.nodes) if (node.kind == 'arena' && node.activeAttr === true) node.draw(ctx);

		// z-index 3: the goggles, and black on the other walls
		for (const w of walls) {
			if (w.active === true) art.image(ctx, A + 'bat-goggles.png', w.x, 0, WALL_W, BatVines.H);
			else if (w.active === false) art.rect(ctx, w.x, 0, WALL_W, BatVines.H, { fill: 'black' });
		}

		// z-index 4: zoom out
		for (const w of walls) {
			if (w.active === true) art.image(ctx, A + 'zoom-out.svg', w.x + ZOOMOUT.x + ZOOMOUT.w / 4, ZOOMOUT.y + ZOOMOUT.h / 4, ZOOMOUT.w / 2, ZOOMOUT.h / 2);
		}
	};

	self.fini = function () {
		$(document).off('click', onFirstClick);
		$font.remove();
	};
});
