/*
 * Maze Scroller
 *
 * A 2024 desk sketch: a diver and a little sub swim over an ocean while a
 * pixel-art maze, twice the size of the view each way, scrolls under them.
 * Each one eases (slowly) towards its target, marked by a dashed ring (red
 * for the diver, cyan for the sub), and faces the way it's heading. The
 * maze scrolls by the midpoint of the two, so moving either drags the view.
 * There is no collision, goal or end: it's a feel test.
 *
 * The sketch was one 16:10 screen, which is exactly the front wall, drawn in
 * the same px. The side walls show the page's grey surround.
 *
 * Input: the sketch's own tracking path (its message handler). Player 1
 * steers the diver, player 2 the sub: px (along the front wall) is the
 * target's x, pz is its y (up against the front wall is the top of the
 * screen, the back of the room the bottom). The sketch's mouse dragging of
 * the rings is left out: the tracker (or the desk simulator) moves them.
 */
IGB.register('maze-scroller', function MazeScrollerGame(stage, playersMeta) {

	const self = this;
	const art = IGB.art;
	const A = IGB.assetBase + 'assets/maze-scroller/';   // (from GitHub Pages inside the hub artifact, which can't hold them: core/igb.js)

	const IMG = {
		ocean: A + 'ocean-colour.png',
		maze: A + 'maze.png',
		diver: A + 'diver.png',
		sub: A + 'sub.png',
	};
	IGB.preload(Object.values(IMG));

	// the sketch's <screen>: 160vh x 100vh, here the front wall
	const SW = IGB.W;
	const SH = IGB.H;
	const OX = IGB.W;           // the front wall's left edge in the world

	/* ---------- the sketch, as it was ---------- */

	let diver = { x: 100, y: 100, tx: 100, ty: 100 };
	let sub = { x: 450, y: 150, tx: 450, ty: 150 };

	let r = 100;
	let level = { left: 0, top: 0 };

	function step() {
		diver.x = (diver.x * r + diver.tx) / (r + 1);
		diver.y = (diver.y * r + diver.ty) / (r + 1);

		sub.x = (sub.x * r + sub.tx) / (r + 1);
		sub.y = (sub.y * r + sub.ty) / (r + 1);

		let px = (diver.x + sub.x) / 2;
		let py = (diver.y + sub.y) / 2;

		level.left = -px;
		level.top = -py;
	}

	function doPlayerMove(player) {
		if (!player) return;
		const px = Number(player.px), pz = Number(player.pz);
		if (!Number.isFinite(px) || !Number.isFinite(pz)) return;   // untracked: leave the target where it is
		if (player.Id == 0) {
			diver.tx = px * SW;
			diver.ty = (1 - pz) * SH;
		} else if (player.Id == 1) {
			sub.tx = px * SW;
			sub.ty = (1 - pz) * SH;
		}
	}

	self.setPlayers = function (players) {
		if (!Array.isArray(players)) return;
		for (let i = 0; i < 2; i++) {
			const p = players[i];
			if (p) doPlayerMove({ Id: i, px: p.px, pz: p.pz });
		}
	};

	stage.interval(step, 20);

	/* ---------- drawing ---------- */

	// cursor:after, a 40px ring with an 8px dashed border, centred on the target
	function drawCursor(ctx, x, y, fill, stroke) {
		ctx.save();
		ctx.beginPath();
		ctx.arc(x, y, 20, 0, Math.PI * 2);
		ctx.fillStyle = fill;
		ctx.fill();
		// (Chrome dashes it as four dashes with border-width gaps, from the top)
		const C = 2 * Math.PI * 16;
		ctx.beginPath();
		ctx.arc(x, y, 16, -Math.PI / 2, Math.PI * 1.5);
		ctx.lineWidth = 8;
		ctx.strokeStyle = stroke;
		ctx.setLineDash([C / 4 - 8, 8]);
		ctx.stroke();
		ctx.restore();
	}

	self.draw = function (ctx) {
		// body: #333
		ctx.fillStyle = '#333';
		ctx.fillRect(0, 0, IGB.WIDTH, IGB.H);

		ctx.save();
		ctx.translate(OX, 0);
		ctx.beginPath();
		ctx.rect(0, 0, SW, SH);
		ctx.clip();

		// screen: ocean-colour.png, cover, from the top-left
		art.cover(ctx, IMG.ocean, 0, 0, SW, SH, 0, 0);

		// level: 200% x 200%, maze.png at 100% width repeated, pixelated, opacity 0.8
		const maze = art.ready(IMG.maze);
		if (maze) {
			const lw = SW * 2, lh = SH * 2;
			const tw = lw, th = tw * maze.naturalHeight / maze.naturalWidth;
			ctx.save();
			ctx.globalAlpha = 0.8;
			ctx.imageSmoothingEnabled = false;
			ctx.beginPath();
			ctx.rect(level.left, level.top, lw, lh);
			ctx.clip();
			for (let y = 0; y < lh; y += th) ctx.drawImage(maze, level.left, level.top + y, tw, th);
			ctx.restore();
		}

		// player: diver.png, 60 x 60, rounded 20, facing its target
		const dImg = art.ready(IMG.diver);
		if (dImg) {
			ctx.save();
			ctx.translate(diver.x, diver.y);
			ctx.scale(diver.tx > diver.x ? 1 : -1, 1);
			ctx.beginPath();
			art.roundRectPath(ctx, -30, -30, 60, 60, 20);
			ctx.clip();
			ctx.drawImage(dImg, -30, -30, 60, 60);
			ctx.restore();
		}
		drawCursor(ctx, diver.tx, diver.ty, 'rgba(255,0,0,0.5)', 'red');

		// sub: sub.png, contained in 120 x 120, facing its target
		ctx.save();
		ctx.translate(sub.x, sub.y);
		ctx.scale(sub.tx > sub.x ? -1 : 1, 1);
		art.contain(ctx, IMG.sub, -60, -60, 120, 120);
		ctx.restore();
		drawCursor(ctx, sub.tx, sub.ty, 'rgba(150,250,255,0.5)', 'cyan');

		ctx.restore();
	};

	self.fini = function () {};
});
