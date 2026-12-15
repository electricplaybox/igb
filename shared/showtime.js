/*
 * Showtime — the choreographed show around a timed team game: a dramatic
 * clock reveal, the game's own intros and rounds, then TIME!, everyone's
 * scores, a last-to-first ranking onto a podium, the team total smooshed
 * together, a (fake) leaderboard climb, and a fast-forward replay of where
 * everyone ran. Everything is drawn on the world canvas, frame by frame,
 * from one explicit list of beats, so the order and timing are easy to tune.
 *
 *   const show = new Showtime(stage, {
 *       id: 'gwi-ma-showdown',            // seeds the fake leaderboard
 *       seconds: 600,                     // the game clock (for the intro and fake replays)
 *       players: () => 3,                 // how many players (a number or a function)
 *       scores: () => [12, 40, 7],        // each player's score
 *       bonus: () => 300,                 // optional team-only points, added to the total
 *       bonusLabel: 'ROUND BONUS',
 *       score: (n) => '₩' + n,         // optional: how a score reads (default, the plain number)
 *       drawAvatar(ctx, n, x, y, scale, pose) {},   // optional: the game's own character,
 *                                         // feet at (x, y), scale 1 about 120 units tall;
 *                                         // pose 'stand' | 'cheer' | 'win'
 *       theme: { accent, accent2, gold, ink, sky: [top, bottom], font,
 *                panel, floor, glow },     // (the results' panels, the podium floor, the backdrop's glow)
 *       backdrop(ctx, time) {},           // optional: drawn over the results backdrop, once per wall
 *       rivals: ['Team names', ...],      // optional names for the fake leaderboard
 *       sounds: { drama: ['assets/...mp3', 0.3, true] },   // optional overrides
 *       music: false,                     // optional: no music, only the effects
 *       // the clock, by default: its digits in a steady monospace digital font,
 *       // outlined and dropped like the rest of the text, in a capsule like the
 *       // score capsules (black glass, sunk into the top edge, a white band)
 *       clockBox: false,                  // optional: no capsule behind the clock (by default, one like the score capsules)
 *       clockOutline: true,               // optional: and a coloured outline round it
 *       clockFont: 'Rubik',               // optional: the digits in another font (null: the show's font)
 *       font: 'Game of Squids',           // optional: one font for everything the show writes (load it first)
 *   });
 *
 *   show.sequence([                       // the running order
 *       { id: 'squad', length: Infinity, draw(ctx, bt) {} },   // a game beat
 *       show.beats.titleDrop({ lines: [{ text: 'GAME', fill }] }),   // raised over a START button it waits for (start: false: on by itself)
 *       show.beats.clockIntro(),
 *       show.beats.visors(),               // visors on, a wiggle in the middle; wrong ones flagged
 *       { id: 'play', update(dt, bt) {}, draw(ctx, bt) {} },
 *       show.beats.timeUp({ update(dt, bt) {} }),   // a generic beat, extended
 *       show.beats.scores(), show.beats.rank(), show.beats.team(),
 *       show.beats.board(), show.beats.replay(),
 *       show.beats.rate(),                 // one rating for the group; then why, or play again
 *       show.beats.end({ enter() { IGB.complete(...) } }),
 *   ]);
 *   self.draw = (ctx, time) => show.frame(ctx, dt, drawWorld);
 *
 * A beat is { id, length (seconds, or a function), world, holdClock, enter(),
 * exit(), update(dt, bt), draw(ctx, bt), done(bt) }. bt is the time into the
 * beat; holdClock stops the clock while it runs. The show moves on when bt passes
 * length or done() says so; show.go(id) jumps anywhere (tests use it to skip
 * the intros). world: false beats are drawn on the show's own backdrop; the
 * others draw the game's world (drawWorld) through the camera first. draw()
 * is for overlays and is never zoomed. show.cue(s) is true once, the frame bt
 * passes s: hang one-shot events (a slam, a sound) on it. Generic beats take
 * an extension object whose enter/update/draw run after theirs and whose
 * length/world/done win.
 *
 * Also:
 *   show.camera        .cut(shot) .move(shot, seconds) .follow(fn) .wide(seconds)
 *                      a shot is { x, y, z }: the world point at the centre
 *                      of the screen and the zoom. The view never shows past
 *                      the world's edges.
 *   the skip button    "Played before? / Skip tutorial >" floating on the left wall beside the pause panel, only
 *                      through the tutorial (the 'controls' beat); it jumps to
 *                      the beat after it (opts.skip: { during, to, label,
 *                      at: { x, y } }; at: false puts it in the bottom corner)
 *   show.pickPlayers(fn)   the squad picker, in the show's own style: buttons
 *                      2-6 on the front wall; fn(count) once one is picked
 *                      (and QUICK PLAY beside the screen: fn(2), then straight to 'play')
 *   show.slam(ctx, text, x, y, size, age, style)   a title crashing in
 *   show.text(ctx, text, x, y, size, style)        the show's big caption type
 *   show.onWalls(ctx, fn)  fn(ctx, wall) once per wall, (0, 0) its top-left
 *   the clock          the show runs it: it starts counting from 10:00 in the
 *                      clock intro's dial, before flying up to its place (or
 *                      when the show skips past the intro) and runs through every beat until
 *                      it hits zero, when the show goes to 'timeup'. It ticks
 *                      the last ten seconds.
 *   show.label(text)   the line under the corner clock ('ROUND 2')
 *   show.timeLeft()    seconds left; show.setTimeLeft(s) for tests
 *   show.setClock(secondsLeft, label)  set both by hand
 *   show.record(t, [{ px, pz } | null, ...])   feed every tick; sampled for the replay
 *   show.mark(t)       a moment worth marking on the replay timeline (a round won)
 *   show.shake / show.flash / show.blackout   0..1, settable; shake and flash decay
 *   show.timeScale     slows to 0 during TIME!; step your world by dt * timeScale
 *   show.confetti(n) / show.burst(x, y, colour)   celebrations
 *   show.play(id) / show.stop(id)   the shared sounds (see SOUNDS), and
 *   show.fx(name, volume, rate, extra)   a generated sound for a moment (shared/sfx.js:
 *                      'wordSlam', 'visorLock', 'fanfare', 'villainReveal'...)
 *   show.sfx.boom() .drum() .roar() .alarm() .riser(s) .sting() .hit()   older synthesised ones
 *   show.state()       the beat, the beats seen in order, and so on, for tests
 *   the score HUD      from the squad being picked until the score screens, a capsule a player along the bottom of
 *                      every wall (see 'the score capsules');
 *                      opts.scoreHud { rise(i), dim(i) } | false
 *   the pause menu     every show has one: a panel on the left wall opens a
 *                      menu over all three walls (see 'the pause panel and
 *                      menu'); opts.menu { restart(), tutorial() }; show.paused,
 *                      show.pause(on); off the box, show.menu.drow/dbutton
 *                      add debug buttons
 *   opts.hideHud()     optional: true hides the score capsules for now (opts.hideClock(): the clock too)
 *   show.fini()        closes the show's AudioContext (also done when the stage stops)
 *
 * It runs entirely off the frames it is given, so it stops with the game;
 * its sounds come from stage.audio().
 */
window.Showtime = function (stage, opts) {
	// (the launcher's black loading screen stays up until the show's first screen is:
	// the squad pick faded in, the sting playing, or any other first beat)
	const releaseLoading = (window.IGB && IGB.holdLoading) ? IGB.holdLoading() : function () {};

	const self = this;
	const { W, H, WIDTH } = IGB;
	const art = IGB.art;
	const theme = Object.assign({}, Showtime.THEME, opts.theme);
	const FONT = opts.font || theme.font;   // (a game can set its own: opts.font, for everything the show writes)
	const SECONDS = opts.seconds || 600;

	/* ---------- tuning: the camera ---------- */

	const CAMERA = {
		follow: 3.5,           // how quickly a following camera catches up (per second)
	};

	/* ---------- tuning: the clock intro ---------- */

	const CLOCK_INTRO = {
		dial: 0.3,             // 1. the dial, out of the dark
		charge: [0.3, 1.6],    //    its ticks light up round
		youHave: 0.7,          // 2. "YOU HAVE", in it, above the middle (while it's still lighting up)
		number: 1.1,           // 3. the clock, at 10:00, in the middle
		unit: 1.5,             // 4. "MINUTES", under it
		count: 2.0,            // the clock starts counting down, still in the dial
		settle: [4.3, 5.2],    // after two ticks it flies up, still counting, to its place at the top of every wall
		length: 5.7,
		radius: 320,           // the dial's outer edge
		ticks: ['#b46bff', '#dcb4ff'],   // its ticks, lit: purple, the five-minute ones paler
		text: 420,             // the words and number are laid out as for a dial this big (they keep their size, the dial smaller behind them)
		size: 300,             // the big number
		words: [100, 112],     // YOU HAVE, MINUTES
		gap: 0.42,             // how far above and below the time they sit (a share of text)
		slam: 0.18,            // seconds for a word to crash down into place
		y: 450,                // the dial's centre
	};

	// The intros dim the game's scene behind their titles, never black it out.
	const INTRO_DIM = 0.45;

	/* ---------- tuning: the visor check ---------- */

	const VISORS = {
		steps: [0.1, 0.4, 0.7],   // the three instructions slam in one after another, at these times
		stepsY: 225,           // in yellow, midway between the clock and the floor view
		show: 0.8,             // just the visors to put on (the capsules growing), before the wiggle is asked for and counts
		zone: { px: 0.5, pz: 0.5, r: 0.24 },   // where to stand: the middle of the room (floor 0..1)
		settle: 0.8,           // seconds over which a visor's movement is averaged
		moving: 0.08,          // speed (raw units a second, averaged) that says a visor is in play
		// A visor that isn't in the squad only counts as a wrong one in play when it's
		// clearly being worn: away from the back wall (where spare visors hang on their
		// hooks, swaying and jittering in the tracking), moving like a person rather than
		// a twitch, and keeping it up for a moment
		wrong: { back: 0.15, speed: 0.18, sustain: 1.5 },   // nearer the back wall than this (share of the room) never counts; this fast (averaged); this long (seconds)
		wiggle: 0.2,           // and that says it's wiggling
		hold: 0.6,             // seconds of wiggling in the zone to tick a visor off
		pulse: 0.9,            // the rings that pulse from a visor as it's ticked off
		clear: 1.0,            // everyone ticked and no wrong visors for this long: all set
		allSet: 3,             // "ALL SET!" holds this long, then on
		length: 45,            // and on regardless after this long
		y: 300,                // the row of visors
		floor: { far: 330, near: 620, wall: 150, inset: 0.04, grid: 16 },  // the floor panel: its far and near widths, how high the walls' glow rises (near); its faint inset line (a share in from the edge) and grid (lines across)
		// each player in play, a worm standing on the floor panel right where
		// they are, as tall as the player (by their visor's height), leaning back
		// away from the way they're moving and springing upright again when they
		// stop, with a wobble that builds up the more they dart left and right
		// (each change of speed kicks it, and the kicks add up). tall: a worm's
		// height, in panel pixels, for a visor at the tracker's top; smooth:
		// seconds over which their speed is averaged; lean: radians per unit of
		// speed across the room (a second), and the most it leans; kick: how hard
		// a change of speed shoves it; swing: the most it can wobble to;
		// spring, damp: how stiff the spring back is and how quickly its wobble
		// dies; r: its body's thickness; segs: how many segments make it up
		worm: { tall: 330, smooth: 0.08, lean: 2.4, most: 0.8, kick: 1.6, swing: 1.3, spring: 60, damp: 2.2, r: 17, segs: 12 },
		// and its two little arms, hanging limp from its shoulders at rest and
		// flailing as it moves. at: how far up the body they hang from; upper,
		// lower: the arm's two lengths, and thick: its thickness (all in body
		// thicknesses); rest: how far out from straight down they hang (radians,
		// and the elbow's bend); spring, damp: how floppy; shove: how hard the
		// body's swaying throws them about; flail: how wildly they wave (per
		// unit of speed across the room)
		arms: { at: 0.68, upper: 1.5, lower: 1.3, thick: 0.42, rest: 0.22, bend: 0.15, spring: 22, damp: 1.6, shove: 0.9, flail: 60 },
	};

	/* ---------- tuning: the rating ---------- */

	const RATE = {
		faces: [                // sad to happy: mouth curve (negative frowns; 20+ opens a grin)
			{ label: 'TERRIBLE', colour: '#e8463b', mouth: -16, brows: true },
			{ label: 'NOT GREAT', colour: '#f28c38', mouth: -8 },
			{ label: 'OKAY', colour: '#f5c632', mouth: 0 },
			{ label: 'GOOD', colour: '#9bd14b', mouth: 12 },
			{ label: 'EXCELLENT', colour: '#3cbf5a', mouth: 22 },
		],
		low: 3,                // a rating this low or lower asks what went wrong; higher offers another game
		reasonW: 760,          // the follow-up options, stacked, this wide
		reasons: [             // why the low rating: tap one; those with more to say then ask which
			{ label: 'ACCIDENTAL TOUCH' },
			{ label: 'TOO HARD', more: ['NEEDS MORE INSTRUCTION', 'TOO MUCH ENERGY', 'TOO LONG'] },
			{ label: 'TOO EASY' },
			{ label: 'DIDN\'T WORK', more: ['TOUCH DIDN\'T WORK', 'TRACKING DIDN\'T WORK', 'SCORING DIDN\'T MAKE SENSE'] },
			{ label: 'DIDN\'T LIKE IT', more: ['WASN\'T FUN', 'BAD GRAPHICS', 'BAD GAME', 'BAD NARRATIVE', 'BAD SOUND'] },
		],
		notAgain: ['show-debug', 'sonic-characters', 'gaze-test'],   // never offered to play again (the demo, and the sandboxes: not games)
		wait: { faces: 45, reasons: 40, again: 40 },   // each part moves on after this long untouched
		picked: 0.25,          // the face picked stays up this long before what comes next (the standard press)
		thanks: 2.4,           // THANKS FOR THE FEEDBACK holds this long
		glad: 2.2,             // (a good rating: GLAD YOU LIKED IT! instead, this long)
		fade: 0.8,             // then everything fades away over this long, before the end fades in
	};

	/* ---------- tuning: the title drop ---------- */

	const TITLE = {
		dark: 0.4,             // the room goes dark
		in: 1.3,               // the logo, title and START all fly in together over this long (as the sting ends over them)
		far: 0.02,             // from far away: this big when they set off
		back: 2.2,             // how far they rush past full size before settling (a back ease)
		hold: 1.6,             // then it holds
		out: 0.5,              // and fades
		size: 170,
		fit: 0.7,              // the widest a line may be: this share of a wall
		raised: 500,           // the title's middle: centred between the logo and TAP THE WALL TO START
		logo: { src: 'assets/shared/igb-logo.png', w: 420, top: 110, outline: 0, shade: { size: 0.6, squash: 0.5, alpha: 0.35 }, tilt: -0.05, bob: [7, 1.6], sway: [0.012, 1.1] },   // the Immersive Gamebox logo along the top: its width, how far down; no outline (outline: px of ink round it), a soft dark glow behind it (its size, a share of the logo's width; how flat; how dark); tilted (radians), floating up and down (px, speed) and swaying (radians, speed)
		startY: 790,           // TAP THE WALL TO START: where it sits (low on the front wall), and its size
		startSize: 42,
		auto: 10,              // the START button presses itself after this many seconds (its icon counts down)
	};

	/* ---------- tuning: the corner clock ---------- */

	const CLOCK = {
		y: 44,                 // where its digits sit, top centre of every wall (it hangs from the top edge)
		startTicks: 10,        // it ticks out loud for its first seconds...
		tickVolume: 0.6,       // starting this loud and fading to nothing
		size: 64,
		urgent: 30,            // it turns red with this many seconds left
		final: 10,             // and the last ten loom huge, ticking
	};

	/* ---------- tuning: time up ---------- */

	const TIME_UP = {
		slow: 1.3,             // the world slows to a stop over this long
		title: 0.15,           // TIME! slams in
		dark: [3.4, 4.6],      // then the room goes dark
		length: 5.0,
	};

	/* ---------- tuning: all scores ---------- */

	const SCORES = {
		count: [0.8, 3.0],     // the scores count up
		length: 4.4,
		scale: 2.6,            // the avatars in the team total, this many times their game size
		y: 830,                // and where they stand
	};
	const LIST = {
		top: 190,              // the list of players, a row each
		height: 760,
		row: 150,              // at most this tall a row
		width: 1100,
	};
	const RANK = {
		move: [0.5, 1.7],      // the capsules rise into rank order, last place first (each's place showing as it lands)
		apart: 0.5,            // seconds between one capsule rising and the next
		crown: 0.4,            // once they're all in, this long until the winner's moment
		hold: 3.2,             // the winner's moment
	};

	/* ---------- tuning: the team total ---------- */

	const TEAM = {
		fade: [0.2, 0.9],      // the rankings, as they were left: all but the scores fade away
		fly: [1.1, 2.0],       // the scores fly together
		bonus: [2.6, 3.4],     // the bonus is added
		after: 1.4,            // then a moment to read it, and on (no party: that's for the ranking)
		y: 450,
	};

	/* ---------- tuning: the leaderboard ---------- */

	const BOARD = {
		drop: 0.06,            // the other teams' rows drop in, one after another
		enter: 0.9,            // the team capsule drops from the middle to the bottom of the list
		settle: 0.5,           // (taking this long)
		slide: 0.7,            // then slides quickly up it to its standing
		hold: 4.5,
		top: 175,
		row: 70,
		teams: 10,
	};

	/* ---------- tuning: the replay ---------- */

	const REPLAY = {
		sample: 0.5,           // record everyone's position this often (game seconds)
		intro: 1.0,
		play: 6,               // the whole game, replayed in this long
		hold: 1.0,             // looping, it holds on the end this long before going again
		handoff: 0.25,         // this far through the game, it moves up to the corner,
		move: 0.9,             // taking this long (then the rating comes in beside it)
		corner: { margin: 130, y: 491, qr: 0.8, left: 50, up: 175 },   // after the move: the QR code, how far in from the right edge, how far down (level with the rating's faces), how small; the gif (shrunk to the QR's size) behind it, this far left and this far up
		zoom: 1.6,             // the replay, zoomed in this close on the room
		footroom: 30,          // keeping this much under the feet of anyone at the very back
		window: { x: 330, y: 150, size: 680, bar: 70, tilt: 0.035, border: 26 },   // the window it plays in, a square: its left, its top, its size; the band over its top (the name and score); how far it's tipped to the left (radians); its white border
		view: 900,             // how much of the room (wall pixels) the square shows across
		qr: { size: 290, pad: 20, over: 90, tilt: 0.06, link: 'https://electricplaybox.github.io/igb/' },   // the QR code over its right edge, halfway down: its size, the white round it; how far in over the window's right edge; tipped the other way; where it goes (for now: the game, on the hub)
		trail: 30,             // samples of trail behind each player
	};

	/* ---------- helpers ---------- */

	const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
	const lerp = (a, b, k) => a + (b - a) * k;
	const ease = (k) => { k = clamp(k, 0, 1); return k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2; };
	const easeOut = (k) => 1 - Math.pow(1 - clamp(k, 0, 1), 3);
	const easeIn = (k) => { k = clamp(k, 0, 1); return k * k * k; };
	const between = (x, a, b) => clamp((x - a) / (b - a), 0, 1);
	self.ease = ease;
	self.easeOut = easeOut;
	self.between = between;

	const NAMES = ['RED', 'BLUE', 'GREEN', 'PURPLE', 'ORANGE', 'GOLD'];
	const count = () => (typeof opts.players === 'function' ? opts.players() : opts.players) || 0;
	const scores = () => (opts.scores ? opts.scores() : []).map((s) => Math.round(s || 0));
	const bonus = () => Math.round(opts.bonus ? opts.bonus() : 0);
	const colour = (n) => PLAYER_COLORS[n] || 'white';
	// A player colour lifted toward white, so text in it reads on the dark (pure blue doesn't).
	const mixer = document.createElement('canvas').getContext('2d');
	const playerLits = new Set();   // (the text keeps these colours as they are)
	const lit = function (n, k = 0.45) {
		mixer.fillStyle = '#000';
		mixer.fillStyle = colour(n);
		const hex = mixer.fillStyle;
		if (hex[0] !== '#') return colour(n);
		const v = parseInt(hex.slice(1), 16);
		const up = (c) => Math.round(c + (255 - c) * k);
		const out = `rgb(${up(v >> 16)},${up((v >> 8) & 255)},${up(v & 255)})`;
		playerLits.add(out);
		return out;
	};
	self.lit = lit;
	// how a score reads: as a number, or as the game's own (opts.score: e.g. n => '₩' + n)
	const fmt = (n) => (opts.score ? opts.score(n) : String(n));
	self.fmt = fmt;
	self.nameOf = (n) => NAMES[n] || 'P' + (n + 1);
	self.teamTotal = () => scores().reduce((a, b) => a + b, 0) + bonus();

	// A little seeded random, so the fake leaderboard is the same each time
	// for the same game and total.
	function seeded(str) {
		let a = 2166136261;
		for (let i = 0; i < str.length; i++) a = Math.imul(a ^ str.charCodeAt(i), 16777619);
		return function () {
			a |= 0; a = (a + 0x6D2B79F5) | 0;
			let t = Math.imul(a ^ (a >>> 15), 1 | a);
			t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
			return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
		};
	}

	/* ---------- sound ---------- */

	const SOUNDS = {
		drumroll: ['assets/shared/music-drumroll.mp3', 0.5],
		rumble: ['assets/shared/sfx-rumble.mp3', 0.7],
		reveal: ['assets/shared/sfx-reveal.mp3', 0.5],
		explode: ['assets/shared/sfx-explode.mp3', 0.5],
		wooshLong: ['assets/shared/sfx-woosh-long.mp3', 0.4],
		woosh: ['assets/shared/sfx-woosh.mp3', 0.4],
		cheer: ['assets/shared/sfx-cheer.mp3', 0.6],
		tick: ['assets/shared/sfx-select.mp3', 0.4],
		tock: ['assets/shared/sfx-tock.mp3', 0.5],
		coin: ['assets/shared/sfx-coin.mp3', 0.35],
		buzz: ['assets/shared/sfx-buzz.mp3', 0.5],
		correct: ['assets/shared/sfx-correct.mp3', 0.4],
		charge: ['assets/shared/sfx-charge.mp3', 0.4],
		drama: ['assets/shared/music-drama.mp3', 0.3, true],
		replay: ['assets/shared/music-beats-120-short.mp3', 0.35, true],
	};
	Object.assign(SOUNDS, opts.sounds);
	const audio = stage.audio();
	for (const id in SOUNDS) audio.add(id, SOUNDS[id][0], SOUNDS[id][1], !!SOUNDS[id][2]);
	self.audio = audio;
	// (music: false leaves out the music: the drama under the titles, the
	// drumroll and the replay's beat; the effects stay)
	const MUSIC = ['drama', 'drumroll', 'replay'];
	self.play = (id, speed) => ((opts.music === false || IGB.music === false) && MUSIC.includes(id) ? undefined : audio.play(id, true, speed));
	self.stop = (id) => audio.stop(id);

	// Synthesised hits, booms, roars and alarms, on one AudioContext made
	// the first time one is needed.
	let ac = null;
	let master = null;
	let noiseBuf = null;
	function context() {
		if (ac === false || stage.stopped) return null;
		if (!ac) {
			const AC = window.AudioContext || window.webkitAudioContext;
			try { ac = new AC(); } catch (e) { ac = false; return null; }
			master = ac.createGain();
			master.gain.value = 0.55;
			master.connect(ac.destination);
			noiseBuf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
			const d = noiseBuf.getChannelData(0);
			for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
		}
		if (ac.state === 'suspended') ac.resume().catch(() => {});
		return ac.state === 'closed' ? null : ac;
	}
	function envelope(g, t0, attack, peak, len) {
		g.gain.setValueAtTime(0.0001, t0);
		g.gain.exponentialRampToValueAtTime(peak, t0 + attack);
		g.gain.exponentialRampToValueAtTime(0.0001, t0 + len);
	}
	function tone(type, delay, len, f0, f1, vol, attack = 0.005) {
		const c = context();
		if (!c) return;
		const t0 = c.currentTime + delay;
		const o = c.createOscillator();
		const g = c.createGain();
		o.type = type;
		o.frequency.setValueAtTime(f0, t0);
		o.frequency.exponentialRampToValueAtTime(f1, t0 + len);
		envelope(g, t0, attack, vol, len);
		o.connect(g).connect(master);
		o.start(t0);
		o.stop(t0 + len + 0.05);
	}
	function noise(delay, len, kind, f0, f1, vol, attack = 0.005, q = 1) {
		const c = context();
		if (!c) return;
		const t0 = c.currentTime + delay;
		const src = c.createBufferSource();
		src.buffer = noiseBuf;
		src.loop = true;
		const f = c.createBiquadFilter();
		f.type = kind;
		f.Q.value = q;
		f.frequency.setValueAtTime(f0, t0);
		f.frequency.exponentialRampToValueAtTime(f1, t0 + len);
		const g = c.createGain();
		envelope(g, t0, attack, vol, len);
		src.connect(f).connect(g).connect(master);
		src.start(t0);
		src.stop(t0 + len + 0.05);
	}
	// A generated effect for a moment (shared/sfx.js), on the show's own context.
	self.fx = function (name, vol = 1, rate = 1, extra) {
		const c = context();
		if (c && window.SFX) SFX.play(c, master, name, vol, rate, extra);
	};

	self.sfx = {
		boom(vol = 0.9) {                       // a deep impact under a slam
			tone('sine', 0, 1.1, 110, 28, vol);
			noise(0, 0.6, 'lowpass', 1200, 60, vol * 0.7);
		},
		drum(vol = 0.8) {                       // a big tom and snare, for reveals
			tone('sine', 0, 0.45, 170, 55, vol);
			noise(0, 0.22, 'bandpass', 2600, 900, vol * 0.6, 0.002, 0.7);
		},
		hit(vol = 0.5) {                        // a short bright hit
			tone('triangle', 0, 0.25, 900, 300, vol);
			noise(0, 0.1, 'highpass', 3000, 6000, vol * 0.4);
		},
		tick(vol = 0.5) {                       // a clock's tick: a dry little click
			tone('square', 0, 0.035, 2400, 1700, vol * 0.45);
			noise(0, 0.03, 'highpass', 4000, 8000, vol * 0.6);
		},
		roar(len = 2.2, vol = 0.7) {            // a monster's roar: growling saws and breath
			const c = context();
			if (!c) return;
			const t0 = c.currentTime;
			const f = c.createBiquadFilter();
			f.type = 'lowpass';
			f.frequency.setValueAtTime(300, t0);
			f.frequency.exponentialRampToValueAtTime(1800, t0 + 0.35);
			f.frequency.exponentialRampToValueAtTime(250, t0 + len);
			const g = c.createGain();
			envelope(g, t0, 0.12, vol, len);
			const trem = c.createGain();
			trem.gain.value = 0.6;
			const lfo = c.createOscillator();
			const depth = c.createGain();
			lfo.frequency.value = 23;
			depth.gain.value = 0.4;
			lfo.connect(depth).connect(trem.gain);
			f.connect(trem).connect(g).connect(master);
			for (const [base, detune] of [[62, 0], [66, 7], [124, -5]]) {
				const o = c.createOscillator();
				o.type = 'sawtooth';
				o.detune.value = detune;
				o.frequency.setValueAtTime(base * 1.3, t0);
				o.frequency.exponentialRampToValueAtTime(base, t0 + 0.4);
				o.frequency.exponentialRampToValueAtTime(base * 0.7, t0 + len);
				o.connect(f);
				o.start(t0);
				o.stop(t0 + len + 0.05);
			}
			lfo.start(t0);
			lfo.stop(t0 + len + 0.05);
			noise(0, len, 'bandpass', 500, 300, vol * 0.8, 0.1, 0.8);
		},
		alarm(len = 1.6, vol = 0.35) {          // a two-tone siren
			for (let i = 0; i * 0.2 < len; i++) tone('square', i * 0.2, 0.19, i % 2 ? 660 : 880, i % 2 ? 650 : 870, vol, 0.01);
		},
		riser(len = 2.5, vol = 0.4) {           // rushing noise, building
			const c = context();
			if (!c) return;
			const t0 = c.currentTime;
			const src = c.createBufferSource();
			src.buffer = noiseBuf;
			src.loop = true;
			const f = c.createBiquadFilter();
			f.type = 'bandpass';
			f.frequency.setValueAtTime(150, t0);
			f.frequency.exponentialRampToValueAtTime(3500, t0 + len);
			const g = c.createGain();
			g.gain.setValueAtTime(0.0001, t0);
			g.gain.exponentialRampToValueAtTime(vol, t0 + len);
			g.gain.exponentialRampToValueAtTime(0.0001, t0 + len + 0.08);
			src.connect(f).connect(g).connect(master);
			src.start(t0);
			src.stop(t0 + len + 0.1);
		},
		sting(vol = 0.25) {                     // a bright major chord, for celebrating
			[523, 659, 784, 1047].forEach((f, i) => tone('triangle', i * 0.05, 1.4, f, f, vol, 0.01));
		},
	};

	/* ---------- the camera ---------- */

	// The world point at the centre of the screen, and the zoom. A shot
	// eases from where the camera is; following tracks a moving target.
	const camera = self.camera = {
		x: WIDTH / 2, y: H / 2, z: 1,
		shot: null,
		target: null,
		cut(to) { Object.assign(camera, { x: to.x, y: to.y, z: to.z, shot: null, target: null }); },
		move(to, seconds) {
			const from = camera.view();
			camera.shot = { from, to, age: 0, dur: Math.max(0.01, seconds) };
			camera.target = null;
		},
		follow(fn) { camera.target = fn; camera.shot = null; },
		wide(seconds = 0) {
			const to = { x: WIDTH / 2, y: H / 2, z: 1 };
			if (seconds) camera.move(to, seconds); else camera.cut(to);
		},
		step(dt) {
			if (camera.shot) {
				const s = camera.shot;
				s.age += dt;
				const k = ease(s.age / s.dur);
				camera.x = lerp(s.from.x, s.to.x, k);
				camera.y = lerp(s.from.y, s.to.y, k);
				camera.z = Math.exp(lerp(Math.log(s.from.z), Math.log(s.to.z), k));   // zooms feel even in log space
				if (s.age >= s.dur) camera.shot = null;
			} else if (camera.target) {
				const to = camera.target();
				const r = 1 - Math.exp(-dt * CAMERA.follow);
				camera.x += (to.x - camera.x) * r;
				camera.y += (to.y - camera.y) * r;
				camera.z += (to.z - camera.z) * r;
			}
		},
		// What's actually shown: never past the edges of the world.
		view() {
			const z = Math.max(1, camera.z);
			const hw = WIDTH / 2 / z;
			const hh = H / 2 / z;
			return { x: clamp(camera.x, hw, WIDTH - hw), y: clamp(camera.y, hh, H - hh), z };
		},
		apply(ctx) {
			const v = camera.view();
			ctx.translate(WIDTH / 2, H / 2);
			ctx.scale(v.z, v.z);
			ctx.translate(-v.x, -v.y);
		},
	};

	/* ---------- type ---------- */

	// fn(ctx, wall) once per wall, its top-left at (0, 0), clipped to that wall
	// so a title crashing in big never spills onto the next one.
	self.onWalls = function (ctx, fn) {
		art.eachWall(ctx, function (c, n) {
			c.save();
			c.beginPath();
			c.rect(0, 0, W, H);
			c.clip();
			fn(c, n);
			c.restore();
		});
	};

	// The show's type: one style for every word on the walls, in a fixed set
	// of sizes and colours (Showtime.TYPE). Whatever size is asked for snaps
	// to the nearest step of the scale, and steps down the scale (rather than
	// shrinking freely) to fit inside a wall, or style.fit units across. Any
	// colour snaps to the nearest of the palette; players' colours stay
	// theirs. The outline and drop are the same everywhere (none on dark ink).
	const TYPE = Object.assign({}, Showtime.TYPE, opts.font ? { font: opts.font } : {});
	if (document.fonts) document.fonts.load(`500 100px "${TYPE.font}"`).catch(() => {});   // (fetched now, so the first frames aren't in a fallback)
	// the clock's digits: in a font of their own if the game gives one (a
	// monospace one keeps them from jiggling as they count)
	const CLOCK_FONT = opts.clockFont === undefined ? 'Share Tech Mono' : opts.clockFont || null;   // (by default, steady monospace digits)
	if (CLOCK_FONT && document.fonts) document.fonts.load(`40px "${CLOCK_FONT}"`).catch(() => {});
	const snapSize = (size) => TYPE.sizes.reduce((best, s) => (Math.abs(Math.log(s / size)) < Math.abs(Math.log(best / size)) ? s : best), TYPE.sizes[0]);
	const measure = function (ctx, str, size, font) {
		ctx.save();
		ctx.font = `400 ${size}px "${font || TYPE.font}", sans-serif`;
		const wide = ctx.measureText(String(str)).width;
		ctx.restore();
		return wide;
	};
	// the largest standard size, no bigger than `size`, at which str fits in `fit`
	self.fitSize = function (ctx, str, size, fit = W - 140) {
		const sizes = TYPE.sizes.filter((s) => s <= snapSize(size)).reverse();
		for (const s of sizes) if (measure(ctx, str, s) <= fit) return s;
		return TYPE.sizes[0];
	};
	self.size = snapSize;
	const rgbOf = function (colour) {
		mixer.fillStyle = '#000';
		mixer.fillStyle = colour;
		const v = mixer.fillStyle;
		if (v[0] === '#') { const n = parseInt(v.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; }
		const m = /rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)/.exec(v);
		return m ? [+m[1], +m[2], +m[3]] : [255, 255, 255];
	};
	// The button style (faces and buttons alike): one gradient top to bottom,
	// darker at the top; a single semi-transparent white bar over the top
	// half; a thin black outline, a thin white line just inside it.
	// glossy(colour) is its CSS; GLOSS its numbers.
	const GLOSS = { dark: 0.62, bar: 0.28, line: 3, inner: 2 };   // how dark the top of the gradient is (a share of the colour); the white bar's opacity; the black outline's thickness, and the thin white line just inside it (px)
	const darker = function (colour, k) {
		const [r, g, b] = rgbOf(colour);
		return `rgb(${Math.round(r * k)},${Math.round(g * k)},${Math.round(b * k)})`;
	};
	const glossy = (colour) => ({
		background: `linear-gradient(to bottom, rgba(255,255,255,${GLOSS.bar}) 0%, rgba(255,255,255,${GLOSS.bar}) 50%, rgba(255,255,255,0) 50%), linear-gradient(to bottom, ${darker(colour, GLOSS.dark)}, ${colour})`,
		border: `${GLOSS.line}px solid #000`,
		boxShadow: `inset 0 0 0 ${GLOSS.inner}px rgba(255,255,255,0.9)`,
	});
	self.glossy = glossy;
	// The button style (as the pause screen's rows): dark glass, an outline
	// in the button's colour, its words in that colour too (outlined in ink
	// like the rest of the text), and a drop under it. button(colour, size):
	// its CSS, size the type size (for the words' outline).
	const BUTTON = { glass: 'rgba(0,0,0,0.92)', line: 5, drop: 10 };   // the glass; the outline's thickness; the drop under it (px)
	const button = (colour, size = 50) => ({
		background: BUTTON.glass, border: `${BUTTON.line}px solid ${colour}`, color: colour,
		WebkitTextStroke: `${Math.max(4, size * 0.07)}px ${TYPE.colours.ink}`, paintOrder: 'stroke fill',
		boxShadow: `0 ${BUTTON.drop}px 0 rgba(0,0,0,0.45)`,
	});
	self.button = button;
	// The standard pressed look, for every button: filled with its colour
	// (its outline's), its words and icons gone black; a moment, then back
	// (for those that stay up). Every outlined button on the show gets it.
	const PRESS = { hold: 0.25 };
	const press = function (el) {
		const cs = getComputedStyle(el);
		const c = cs.borderTopColor;
		if (el._pressWas === undefined) el._pressWas = el.getAttribute('style') || '';
		el.style.background = c;
		el.style.color = '#000';
		el.style.webkitTextStroke = '0px transparent';
		el.style.boxShadow = 'none';
		$(el).find('svg').css('filter', 'brightness(0)');
		$(el).find('span, div').css({ color: '#000', webkitTextStroke: '0px transparent' });
		clearTimeout(el._pressT);
		el._pressT = setTimeout(function () {
			if (!el.isConnected || el.hasAttribute('start')) return;
			el.setAttribute('style', el._pressWas);
			el._pressWas = undefined;
			$(el).find('svg').css('filter', '');
			$(el).find('span, div').css({ color: '', webkitTextStroke: '' });
		}, PRESS.hold * 1000);
	};
	self.press = press;
	const textColour = function (fill) {
		if (typeof fill !== 'string') return fill;
		if (playerLits.has(fill)) return fill;
		const p = PLAYER_COLORS.indexOf(fill);
		if (p >= 0) return lit(p);
		const [r, g, b] = rgbOf(fill);
		let best = TYPE.colours.white;
		let bestD = Infinity;
		for (const c of Object.values(TYPE.colours)) {
			const [r2, g2, b2] = rgbOf(c);
			const d = (r - r2) ** 2 + (g - g2) ** 2 + (b - b2) ** 2;
			if (d < bestD) { bestD = d; best = c; }
		}
		return best;
	};
	const TEXT_FIT = 0.7;   // the widest any of the show's words may be: this share of a wall
	self.text = function (ctx, str, x, y, size, style = {}) {
		// (never wider than 70% of a wall, or style.fit: shrunk exactly, just
		// enough, rather than a whole step of the scale; style.exact: just
		// that size)
		if (!style.exact) {
			size = snapSize(size);   // (a size on the standard scale, as ever)
			const fit = Math.min(style.fit || TEXT_FIT * W, TEXT_FIT * W);
			const wide = measure(ctx, String(str).split('\n').reduce((a, b) => (b.length > a.length ? b : a), ''), size);
			if (wide > fit) size *= fit / wide;
		}
		const fill = style.exact ? style.fill : textColour(style.fill || TYPE.colours.white);   // (style.exact: that colour as it is, not the palette's nearest)
		const dark = fill === TYPE.colours.ink || style.plain;   // (style.plain: no outline, no drop)
		art.text(ctx, str, x, y, {
			size, font: style.font || TYPE.font, weight: 400, fill,
			outline: dark ? null : TYPE.colours.ink, outlineWidth: dark ? 0 : Math.max(4, size * 0.07),
			drop: dark ? 'transparent' : 'rgba(0,0,0,0.55)', dropY: size * 0.09,
			alpha: style.alpha, align: style.align,
		});
	};

	// A title crashing in: big and see-through, slamming down to size with a
	// little bounce. age is how long since it started; nothing before 0.
	// style.dur (seconds to land) and style.from (the size it starts at) tune it.
	self.slam = function (ctx, str, x, y, size, age, style = {}) {
		if (age < 0) return;
		const dur = style.dur || 0.26;
		const k = clamp(age / dur, 0, 1);
		const s = age < dur ? lerp(style.from || 2.4, 0.9, k * k) : 0.9 + 0.1 * easeOut((age - dur) / 0.18);
		ctx.save();
		ctx.translate(x, y);
		ctx.scale(s, s);
		if (style.rotate) ctx.rotate(style.rotate);
		self.text(ctx, str, 0, 0, size, Object.assign({}, style, { alpha: (style.alpha === undefined ? 1 : style.alpha) * clamp(age / (dur * 0.6), 0, 1) }));
		ctx.restore();
	};
	// The same, for a line in several colours: parts [{ text, fill }], laid
	// side by side and slammed in together as one line.
	self.slamParts = function (ctx, parts, x, y, size, age, style = {}) {
		if (age < 0) return;
		const whole = parts.map((p) => p.text).join('');
		const fitW = Math.min(style.fit || TEXT_FIT * W, TEXT_FIT * W);
		const wideAll = measure(ctx, whole, size);
		if (wideAll > fitW) size *= fitW / wideAll;   // (no wider than 70% of a wall, shrunk exactly)
		ctx.save();
		ctx.font = `400 ${size}px "${style.font || TYPE.font}", sans-serif`;
		const widths = parts.map((p) => ctx.measureText(p.text).width);
		ctx.restore();
		const total = widths.reduce((a, b) => a + b, 0);
		const dur = style.dur || 0.26;
		const k = clamp(age / dur, 0, 1);
		const s = age < dur ? lerp(style.from || 2.4, 0.9, k * k) : 0.9 + 0.1 * easeOut((age - dur) / 0.18);
		const alpha = (style.alpha === undefined ? 1 : style.alpha) * clamp(age / (dur * 0.6), 0, 1);
		ctx.save();
		ctx.translate(x, y);
		ctx.scale(s, s);
		let at = -total / 2;
		parts.forEach(function (p, i) {
			self.text(ctx, p.text, at, 0, size, Object.assign({}, style, { fill: p.fill || style.fill, align: 'left', alpha, fit: 99999 }));
			at += widths[i];
		});
		ctx.restore();
	};

	/* ---------- celebrations ---------- */

	self.shake = 0;
	self.flash = 0;
	self.blackout = 0;
	self.timeScale = 1;
	let bits = [];
	let bursts = [];
	const CONFETTI = ['#ff4fd8', '#ffe14d', '#33e0ff', '#b45cff', '#7dff9e', '#ff7a3d', 'white'];

	self.confetti = function (n = 200, x, y) {
		for (let i = 0; i < n; i++) {
			const from = x === undefined ? { x: Math.random() * WIDTH, y: -20 - Math.random() * 500 } : { x, y };
			const a = Math.random() * Math.PI * 2;
			const v = x === undefined ? 0 : 300 + Math.random() * 700;
			bits.push({
				x: from.x, y: from.y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - (x === undefined ? 0 : 400),
				spin: Math.random() * 6, vr: (Math.random() - 0.5) * 14, w: 10 + Math.random() * 12, h: 6 + Math.random() * 8,
				c: CONFETTI[i % CONFETTI.length], wob: Math.random() * 6,
			});
		}
	};

	self.burst = function (x, y, c = theme.gold) {
		bursts.push({ x, y, c, age: 0, spin: Math.random() * 6 });
	};

	function stepFx(dt) {
		self.shake = Math.max(0, self.shake - dt * 1.8);
		self.flash = Math.max(0, self.flash - dt * 2.2);
		for (const b of bits) {
			b.vx *= 1 - dt * 1.5;
			b.vy = Math.min(260, b.vy + 700 * dt);
			b.x += (b.vx + Math.sin(b.wob + b.y * 0.02) * 60) * dt;
			b.y += b.vy * dt;
			b.spin += b.vr * dt;
		}
		bits = bits.filter((b) => b.y < H + 40);
		for (const b of bursts) b.age += dt;
		bursts = bursts.filter((b) => b.age < 1.4);
	}

	// Light bursts go behind the captions, confetti in front.
	function drawBursts(ctx) {
		for (const b of bursts) {
			const k = b.age / 1.4;
			const r = 80 + 900 * easeOut(k);
			ctx.save();
			ctx.globalAlpha = (1 - k) * 0.4;
			ctx.translate(b.x, b.y);
			ctx.rotate(b.spin + k * 0.6);
			ctx.fillStyle = b.c;
			for (let i = 0; i < 14; i++) {
				ctx.rotate(Math.PI * 2 / 14);
				ctx.beginPath();
				ctx.moveTo(0, 0);
				ctx.lineTo(r, -r * 0.07);
				ctx.lineTo(r, r * 0.07);
				ctx.fill();
			}
			ctx.restore();
			art.circle(ctx, b.x, b.y, r * 0.35, { stroke: 'white', lineWidth: 18 * (1 - k), alpha: 1 - k });
		}
	}

	function drawConfetti(ctx) {
		for (const b of bits) {
			ctx.save();
			ctx.translate(b.x, b.y);
			ctx.rotate(b.spin);
			ctx.scale(1, Math.abs(Math.cos(b.spin * 1.3)) + 0.15);
			ctx.fillStyle = b.c;
			ctx.fillRect(-b.w / 2, -b.h / 2, b.w, b.h);
			ctx.restore();
		}
	}

	// The backdrop behind the results: deep sky, slowly turning light rays.
	let showTime = 0;
	function drawBackdrop(ctx) {
		art.rect(ctx, 0, 0, WIDTH, H, { fill: art.linear(ctx, 0, 0, 0, H, [theme.sky[0], theme.sky[1]]) });
		const rays = !(beat && beat.id === 'board');   // (no starburst behind the leaderboard)
		self.onWalls(ctx, function (c) {
			c.save();
			c.translate(W / 2, H + 120);
			c.rotate(showTime * 0.08);
			for (let i = 0; rays && i < 18; i++) {
				c.rotate(Math.PI * 2 / 18);
				c.beginPath();
				c.moveTo(0, 0);
				c.lineTo(1500, -150);
				c.lineTo(1500, 150);
				c.fillStyle = i % 2 ? theme.accent : theme.accent2;
				c.globalAlpha = 0.07;
				c.fill();
			}
			c.restore();
			art.circle(c, W / 2, H + 60, 700, { fill: art.radial(c, W / 2, H + 60, 0, 700, [[0, theme.glow], [1, theme.glow.replace(/[\d.]+\)$/, '0)')]]) });
			if (opts.backdrop) opts.backdrop(c, showTime);
		});
	}

	/* ---------- the running order ---------- */

	let beats = [];
	let beat = null;
	let bt = 0;
	let fired = new Set();
	const seen = [];

	self.sequence = function (list) {
		// (the standard: the In Gamebox sting plays just before the title drop;
		// a game can leave it out with opts.sting = false)
		const t = list.findIndex((b) => b.id === 'title');
		if (t >= 0 && opts.sting !== false && !list.some((b) => b.id === 'sting')) list = list.slice(0, t).concat([beatsLib.sting()], list.slice(t));
		beats = list;
		if (typeof fillJumps === 'function') fillJumps();
	};

	self.go = function (id) {
		// (a game going straight to its title from the squad pick gets the sting first)
		if (id === 'title' && beat && beat.id === 'squad' && beats.some((b) => b.id === 'sting')) id = 'sting';
		const next = beats.find((b) => b.id === id);
		if (!next) throw new Error('Showtime: no beat called ' + id);
		// jumping past the clock intro (tests skip straight to play) starts the clock
		const intro = beats.findIndex((b) => b.id === 'clock');
		const end = beats.findIndex((b) => b.id === 'timeup');
		const at = beats.indexOf(next);
		if (!clock.started && intro >= 0 && at > intro && (end < 0 || at < end)) startClock(0);
		clock.held = !!next.holdClock;   // (a beat can stop the clock)
		if (beat && beat.exit) beat.exit();
		showSkip(next.id);
		beat = next;
		bt = 0;
		fired = new Set();
		self.blackout = 0;   // each beat brings its own darkness (in enter or update), none carries over
		seen.push(id);
		if (beat.enter) beat.enter();
		if (id !== 'squad' && id !== 'sting') releaseLoading();   // (the squad pick and the sting let it go once they're showing)
	};

	self.next = function () {
		const i = beats.indexOf(beat);
		if (i >= 0 && i < beats.length - 1) self.go(beats[i + 1].id);
	};

	// True once, on the frame the beat's clock passes s.
	self.cue = function (s) {
		if (bt >= s && !fired.has(s)) {
			fired.add(s);
			return true;
		}
		return false;
	};

	Object.defineProperty(self, 'beat', { get: () => (beat ? beat.id : null) });
	Object.defineProperty(self, 'bt', { get: () => bt });

	const lengthOf = (b) => (typeof b.length === 'function' ? b.length() : b.length === undefined ? Infinity : b.length);

	// One frame: move the show on, then draw it.
	// Just the clock, counting on (for a game that's paused: the time still runs).
	self.tickClock = function (dt) { stepClock(dt); };

	self.frame = function (ctx, dt, drawWorld) {
		showPauseButton();
		if (paused) {
			// paused: nothing moves but the clock (and if it runs out, the menu goes: on to TIME!)
			stepClock(dt);
			tickPause();
			if (!beat || beat.id !== 'timeup') { draw(ctx, drawWorld); return; }
			setPaused(false);
			dt = 0;
		}
		showTime += dt;
		stepClock(dt);
		if (beat) {
			const was = beat;
			bt += dt;
			if (beat.update) beat.update(dt, bt);
			if (beat === was && (bt >= lengthOf(beat) || (beat.done && beat.done(bt)))) self.next();
		}
		camera.step(dt);
		stepFx(dt);
		stepWatch(dt);
		draw(ctx, drawWorld);
	};

	function draw(ctx, drawWorld) {
		ctx.save();
		if (self.shake > 0.01) ctx.translate((Math.random() - 0.5) * 50 * self.shake, (Math.random() - 0.5) * 34 * self.shake);
		if (!beat || beat.world !== false) {
			ctx.save();
			camera.apply(ctx);
			drawWorld(ctx);
			ctx.restore();
		} else {
			drawBackdrop(ctx);
		}
		if (self.blackout > 0) art.rect(ctx, -60, -60, WIDTH + 120, H + 120, { fill: '#030008', alpha: Math.min(1, self.blackout) });
		drawBursts(ctx);
		if (beat && beat.draw) beat.draw(ctx, bt);
		// (opts.hideHud(): true while the game wants its walls clear of the score capsules; opts.hideClock(), of the clock)
		const hudHidden = !!(opts.hideHud && opts.hideHud());
		if (!hudHidden && scoreHudShown() && opts.scoreHud !== false) drawScoreHud(ctx);
		else hudFirst = -1;   // (hidden: next time, they come up one by one again)
		drawWatch(ctx);
		// the clock, from the clock intro until TIME! (not over the results after it)
		const timeup = beats.findIndex((b) => b.id === 'timeup');
		if (!(opts.hideClock && opts.hideClock()) && clock.shown && !(timeup >= 0 && beats.indexOf(beat) > timeup)) drawClock(ctx);
		drawConfetti(ctx);
		if (self.flash > 0) art.rect(ctx, -60, -60, WIDTH + 120, H + 120, { fill: 'white', alpha: Math.min(1, self.flash) * 0.8 });
		ctx.restore();
	}

	/* ---------- the worms (the visor check's, and any game's) ---------- */

	// A worm's springy state, and a step of it: it leans back from the way
	// it's going across the view (across: where it is, side to side, in any
	// units a second's movement makes sense in, 0..1 across a room, say), and
	// springs upright again; its two little arms dangle and flail. (The
	// numbers: VISORS.worm and VISORS.arms.) show.worms.state(across),
	// show.worms.step(state, across, dt), show.worms.draw(...) below.
	function wormState(across) {
		return { a: 0, v: 0, vx: 0, px: across };
	}
	function wormStep(b, across, dt) {
		const h = Math.min(dt, 0.05);
		const ks = Math.exp(-dt / VISORS.worm.smooth);
		const A = VISORS.arms;
		const Wm = VISORS.worm;
		const vx = b.vx * ks + (across - b.px) / Math.max(dt, 1e-3) * (1 - ks);
		b.v -= (vx - b.vx) * Wm.kick * Wm.spring * 0.1;   // (a change of speed shoves it the other way: these add up)
		b.vx = vx;
		b.px = across;
		const want = clamp(-b.vx * Wm.lean, -Wm.most, Wm.most);
		b.v += (Wm.spring * (want - b.a) - Wm.damp * b.v) * h;
		b.a += b.v * h;
		if (Math.abs(b.a) > Wm.swing) { b.a = Math.sign(b.a) * Wm.swing; b.v *= -0.4; }   // (as far as it goes: it bounces back)
		// its arms: dangling on floppy springs, thrown about by the body's sway and flailing the faster it goes
		const leanAcc = (b.v - (b.lastV || 0)) / Math.max(h, 1e-3);
		b.lastV = b.v;
		b.t = (b.t || 0) + h;
		b.arms = b.arms || [{ a: A.rest, v: 0, e: A.bend, ev: 0 }, { a: A.rest, v: 0, e: A.bend, ev: 0 }];
		b.arms.forEach(function (arm, j) {
			const side = j ? 1 : -1;
			const speed = Math.min(1.5, Math.abs(b.vx));
			const wave = Math.sin(b.t * (9 + j * 2.3) + j * 2) + 0.6 * Math.sin(b.t * (14.7 - j * 3.1));
			const before = arm.v;
			arm.v += (A.spring * (A.rest - arm.a) - A.damp * arm.v - side * leanAcc * A.shove * 0.1 + wave * speed * A.flail) * h;
			arm.a = clamp(arm.a + arm.v * h, -0.7, 3.1);
			arm.ev += (A.spring * 1.4 * (A.bend - arm.e) - A.damp * arm.ev - (arm.v - before) / Math.max(h, 1e-3) * 0.5) * h;
			arm.e = clamp(arm.e + arm.ev * h, -1.6, 1.6);
		});
	}

	// A worm standing on its tail at (x, y), so tall, its body curling over
	// to lean (radians: + to the right) as it rises, swaying a little,
	// in its player's colour (wrong: ringed in red).
	function drawWorm(c, x, y, tall, lean, k, fill, wrong, t, arms, cylinder, shadow = true) {
		const W2 = VISORS.worm;
		const r = W2.r * k;
		const sway = Math.sin(t * 2.2) * 0.06;
		// the spine: each segment turned a little more than the last
		const pts = [{ x, y }];
		const step = Math.max(1, tall - r) / W2.segs;
		let a = 0;
		for (let s = 1; s <= W2.segs; s++) {
			const u = s / W2.segs;
			a = (lean + sway) * u * 1.6 * (1 - 0.35 * u);
			const prev = pts[s - 1];
			pts.push({ x: prev.x + Math.sin(a) * step, y: prev.y - Math.cos(a) * step });
		}
		c.save();
		// its shadow, and a red ring if it's a visor that isn't playing
		if (shadow) art.ellipse(c, x, y, r * 1.6, r * 0.55, { fill: 'rgba(0,0,0,0.35)' });
		if (wrong) art.ellipse(c, x, y, r * 2.2, r * 0.8, { stroke: '#ff3d6a', lineWidth: 6 * k });
		// its arms (behind it, reaching out from its sides): from the shoulder,
		// angled out from straight down, then bent at the elbow, a little hand
		const A = VISORS.arms;
		const sh = pts[Math.round(A.at * (pts.length - 1))];
		if (!cylinder) (arms || [{ a: A.rest, e: A.bend }, { a: A.rest, e: A.bend }]).forEach(function (arm, j) {
			const side = j ? 1 : -1;
			const root = { x: sh.x + side * r * 0.8, y: sh.y };   // (at the body's edge, so they hang beside it)
			const elbow = { x: root.x + side * Math.sin(arm.a) * r * A.upper, y: root.y + Math.cos(arm.a) * r * A.upper };
			const hand = { x: elbow.x + side * Math.sin(arm.a + arm.e) * r * A.lower, y: elbow.y + Math.cos(arm.a + arm.e) * r * A.lower };
			art.line(c, [root, elbow, hand], { stroke: fill, lineWidth: r * A.thick * 2 });
			art.circle(c, hand.x, hand.y, r * A.thick * 1.35, { fill });
		});
		// the body: one smooth tube, one thickness all the way, in their colour
		if (cylinder) {
			// (or a wobbly cylinder: flat ends, its foot flat on the ground and a lighter lid)
			const top = pts[pts.length - 1], below = pts[pts.length - 2];
			const tilt = Math.atan2(top.x - below.x, below.y - top.y);
			art.ellipse(c, x, y, r, r * 0.35, { fill });
			art.line(c, pts, { stroke: fill, lineWidth: r * 2, lineCap: 'butt' });
			c.save();
			c.translate(top.x, top.y);
			c.rotate(tilt);
			art.ellipse(c, 0, 0, r, r * 0.35, { fill });
			art.ellipse(c, 0, 0, r, r * 0.35, { fill: 'rgba(255,255,255,0.35)' });
			c.restore();
		} else art.line(c, pts, { stroke: fill, lineWidth: r * 2 });
		c.restore();
	}

	self.worms = {
		state: wormState,
		step: wormStep,
		// draw(ctx, x, y, tall, scale, colour, time, state): its tail at (x, y), so tall (px); scale: its thickness, against the visor check's
		draw: (c, x, y, tall, k, colour, t, st) => drawWorm(c, x, y, tall, st ? st.a : 0, k, colour, false, t, st && st.arms),
		// cylinder(...same, shadow): no arms, flat ends, its foot (x, y) flat on the ground (shadow false: none under it)
		cylinder: (c, x, y, tall, k, colour, t, st, shadow = true) => drawWorm(c, x, y, tall, st ? st.a : 0, k, colour, false, t, null, true, shadow),
	};

	/* ---------- the score capsules (in play) ---------- */

	// Every show has them from the squad being picked until the score screens
	// (the standard in-game score HUD): a
	// row of capsules along the bottom of every wall, one a player, sunk
	// into the edge: black glass, a band of the player's colour along the
	// bottom, their score in the middle, popping each time it changes. A game
	// can lift them (opts.scoreHud.rise(i): 0 down, 1 risen up the wall and
	// grown, for a round's end, say) and dim one (opts.scoreHud.dim(i): out,
	// say); opts.scoreHud: false leaves them out.
	const SCORE_HUD = { w: 176, h: 64, gap: 12, sink: 22, size: 32, rise: 260, grow: 0.35, line: 7, dim: 0.45 };   // a capsule's width and height (the part showing), the gap between them, how far it reaches down past the edge, the figures' size; risen, how far up and how much bigger; how thick the band of colour is; how faint a dimmed one is
	const hudShown = [];
	let hudFirst = -1;   // (when they last came up)
	const WATERFALL = 0.08;   // the score capsules move one at a time: each this many seconds after the one before (coming up, changing size, going down)
	// (from the moment the squad's picked, the whole way through, until the
	// score screens take over)
	function scoreHudShown() {
		if (!beat || !count() || beat.id === 'squad' || beat.id === 'sting') return false;
		const results = beats.findIndex((b) => b.id === 'scores');
		return results < 0 || beats.indexOf(beat) < results;
	}
	const hudAt = [];
	// A wrong visor (one that isn't in the squad) in play: its own square
	// capsule at the end of the row along the bottom, in its colour, its visor
	// struck through with a big red cross, and the change-hats message just
	// above it (over the first only). The visor check shows it; so does the
	// rest of the game, should one come out later (see stepWatch).
	let visorDraw = null;
	function wrongVisor(c, i, j, n, t, since, swapTo) {
		const S = SCORE_HUD;
		const total = n * S.w + (n - 1) * S.gap;
		const x = W / 2 + total / 2 + S.gap * 3 + j * (S.w + S.gap) + S.w / 2;
		const pop = easeOut(clamp((t - since) / 0.3, 0, 1));
		if (pop <= 0) return;
		const y = H - S.w / 2 + (1 - pop) * (S.w + S.sink);
		capsule(c, x, y, 1, colour(i), '', { w: S.w, h: S.w, sink: S.sink });
		// its visor, turning
		if (visorDraw) {
			const k = Math.min(S.w * 0.8 / 270, (S.w - S.line) * 0.8 / 220);
			c.save();
			c.translate(x, y - S.line / 2 - 12 * k);
			c.scale(k, k);
			visorDraw(c, colour(i), 1, t * 1.4 + i * 0.8);
			c.restore();
		}
		// the cross, corner to corner, ink-edged
		const d = S.w * 0.36, cy = y - S.line / 2;
		for (const [col, wd] of [[theme.ink, 30], ['#ff2f4f', 18]]) {
			c.save();
			c.strokeStyle = col;
			c.lineWidth = wd;
			c.lineCap = 'round';
			c.beginPath();
			c.moveTo(x - d, cy - d); c.lineTo(x + d, cy + d);
			c.moveTo(x + d, cy - d); c.lineTo(x - d, cy + d);
			c.stroke();
			c.restore();
		}
		if (j) return;
		const flash = 0.75 + 0.25 * Math.sin(t * 12);
		const w = 640, ph = 230;
		const fx = clamp(x, w / 2 + 20, W - w / 2 - 20);
		const top = H - S.w - 30 - ph;
		art.roundRect(c, fx - w / 2, top, w, ph, 40, { fill: 'rgba(40,0,8,0.95)', stroke: '#ff3d6a', lineWidth: 10, alpha: flash * pop });
		self.text(c, 'WRONG VISOR!', fx, top + 58, 68, { fill: '#ff5470', glow: '#ff3d6a', fit: w - 60, alpha: pop });
		self.text(c, self.nameOf(i) + ' ISN\'T PLAYING', fx, top + 128, 46, { fill: lit(i), fit: w - 60, alpha: pop });
		self.text(c, swapTo !== undefined ? 'SWAP IT FOR ' + self.nameOf(swapTo) : 'TAKE IT OFF', fx, top + 188, 46, { fill: swapTo !== undefined ? lit(swapTo) : 'white', fit: w - 60, alpha: pop });
	}
	// Watching for a wrong visor through the rest of the game (after the
	// visor check, until the results): any visor not in the squad that starts
	// moving gets flagged (with the alarm), until it stops again.
	const watch = { motion: [], last: [], since: [], wornFor: [] };
	// (a spare visor that's being worn: its time moving like a person, away from the back wall, adding up)
	function wornFor(p, speed, was, dt) {
		const W_ = VISORS.wrong;
		const away = p.pz === undefined || p.pz > W_.back;
		return away && speed > W_.speed ? (was || 0) + dt : 0;
	}
	function watching() {
		if (!beat || beat.id === 'visors' || !scoreHudShown()) return false;
		const v = beats.findIndex((b) => b.id === 'visors');
		return v < 0 || beats.indexOf(beat) > v;
	}
	function stepWatch(dt) {
		if (!watching()) { watch.since = []; return; }
		const list = (IGB.players && IGB.players.list) || [];
		const k = Math.exp(-dt / VISORS.settle);
		list.forEach(function (p, i) {
			if (!p || p.X === undefined) return;
			const l = watch.last[i];
			const moved = l ? Math.hypot(p.X - l.X, p.Y - l.Y, p.Z - l.Z) : 0;
			watch.last[i] = { X: p.X, Y: p.Y, Z: p.Z };
			watch.motion[i] = (watch.motion[i] || 0) * k + moved / Math.max(dt, 1e-3) * (1 - k);
			watch.wornFor[i] = wornFor(p, watch.motion[i], watch.wornFor[i], dt);
			const bad = i >= count() && watch.wornFor[i] >= VISORS.wrong.sustain;
			if (bad && watch.since[i] === undefined) { watch.since[i] = showTime; self.fx('wrongVisor'); self.shake = 0.3; }
			if (!bad) watch.since[i] = undefined;
		});
	}
	function drawWatch(ctx) {
		if (!watching()) return;
		const bad = watch.since.map((t, i) => (t === undefined ? -1 : i)).filter((i) => i >= 0);
		if (!bad.length) return;
		const n = count();
		// (swap it for a squad visor that's lying still, if there is one)
		const idle = Array.from({ length: n }, (_, i) => i).find((i) => !(watch.motion[i] > VISORS.moving));
		self.onWalls(ctx, (c) => bad.forEach((i, j) => wrongVisor(c, i, j, n, showTime, watch.since[i], idle)));
	}

	function drawScoreHud(ctx) {
		const n = count();
		if (!n) return;
		const S = SCORE_HUD;
		const hooks = opts.scoreHud || {};
		const list = scores();
		const total = n * S.w + (n - 1) * S.gap;
		// (through the visor check they grow into squares, a visor in each)
		// (and once everyone's set, they shrink back, to their scores: nothing yet)
		const setAt = beat && beat.id === 'visors' && self.visorsSetAt ? self.visorsSetAt() : -1;
		const squareOf = (i) => (beat && beat.id === 'visors' ? easeOut(clamp((bt - i * WATERFALL) / 0.5, 0, 1)) * (setAt >= 0 ? 1 - easeOut(clamp((bt - setAt - 0.4 - i * WATERFALL) / 0.5, 0, 1)) : 1) : 0);
		if (hudFirst < 0) hudFirst = showTime;
		self.onWalls(ctx, function (c) {
			for (let i = 0; i < n; i++) {
				// (one at a time: coming up from under the edge, and changing shape)
				const up = easeOut(clamp((showTime - hudFirst - i * WATERFALL) / 0.35, 0, 1));
				if (up <= 0) continue;
				const sq = squareOf(i);
				const score = list[i] || 0;
				if (hudShown[i] !== score) { hudShown[i] = score; hudAt[i] = showTime; }
				// (a new score pops: its number grows and the capsule stands taller for it, never wider)
				const pop = 1 + 0.22 * Math.max(0, 1 - (showTime - (hudAt[i] === undefined ? -9 : hudAt[i])) / 0.3);
				const h = S.h * pop + (S.w - S.h * pop) * sq;
				const lift = hooks.rise ? clamp(hooks.rise(i), 0, 1) : 0;
				const grow = 1;   // (rising, they keep their size)
				const x = W / 2 + (i * (S.w + S.gap) + S.w / 2 - total / 2) * grow;
				const y = H - h / 2 - S.rise * lift + (1 - up) * (h + S.sink + 20);
				const sink = S.sink * (1 - lift);   // (risen clear of the edge, the whole capsule shows)
				const dim = hooks.dim && hooks.dim(i) && lift <= 0;
				art.with(c, { x, y, scale: grow, alpha: dim ? S.dim : 1 }, function (c2) {
					const r = h / 2 + (S.w * 0.16 - h / 2) * sq;   // (rounder ends while it's a capsule; softly rounded corners once square)
					art.save(c2, function (c3) {
						const x0 = -S.w / 2, y0 = -h / 2, x1 = S.w / 2, y1 = h / 2 + sink;
						c3.beginPath();
						c3.moveTo(x0 + r, y0);
						c3.arcTo(x1, y0, x1, y1, r);
						c3.arcTo(x1, y1, x0, y1, r);
						c3.arcTo(x0, y1, x0, y0, r);
						c3.arcTo(x0, y0, x1, y0, r);
						c3.closePath();
						c3.fillStyle = 'rgba(0,0,0,0.6)';
						c3.fill();
						c3.clip();
						c3.fillStyle = colour(i);
						c3.fillRect(x0, h / 2 - S.line, S.w, S.line + sink);
					});
					const inCapsule = beat && beat.id === 'visors' && self.visorInCapsule && self.visorInCapsule(c2, i, S.w, h, S.line, sq, S.size);   // (the visor check: their visor in place of their score)
					if (!inCapsule) art.text(c2, fmt(score), 0, -S.line / 2 + 1, { size: S.size * pop, font: FONT, weight: 400, fill: 'white', shadow: { color: 'rgba(0,0,0,0.35)', blur: 0, y: 2 } });   // (in the middle of the dark part, clear of the band)
				});
			}
		});
	}

	/* ---------- the skip button ---------- */

	// Through the intros (after the squad is picked, before the first round)
	// a button on the front wall skips straight to the play. A game can say
	// otherwise: opts.skip = { during: [beat ids], to: beat id }, and where
	// it goes (at: { x, y }, its middle, in the world; by default the middle
	// of the front wall; at: false, the front wall's bottom right).
	let $skip = null;
	const SKIP_AT = { x: 1.5 * W, y: 360 };   // (by default: the middle of the front wall, snug under the tutorial's caption)
	function skipTo() {
		if (opts.skip && opts.skip.to) return opts.skip.to;
		const i = beats.findIndex((b) => b.id === 'controls');
		return beats[i + 1] ? beats[i + 1].id : 'play';
	}
	function showSkip(id) {
		// (the standard: only through the tutorial, the 'controls' beat, on to
		// whatever comes after it; a game can say otherwise with opts.skip)
		const during = (opts.skip && opts.skip.during) || ['controls'];
		const intro = during.includes(id);
		if (intro && !$skip && !(opts.skip && (opts.skip.at || opts.skip.at === false))) {
			// (the standard: words floating on the left wall, just right of the pause panel)
			$skip = $('<button skip>').css({
				position: 'absolute', left: (PAUSE.button + 28) + 'px', top: (H / 2 + 35) + 'px', transform: 'translateY(-50%)', zIndex: 21,
				background: 'none', border: 'none', padding: '10px 6px', cursor: 'pointer', pointerEvents: 'auto', textAlign: 'left',
				display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: '6px', lineHeight: 1,
				fontFamily: `"${TYPE.font}", sans-serif`, letterSpacing: '1px', whiteSpace: 'nowrap',
				WebkitTextStroke: `5px ${TYPE.colours.ink}`, paintOrder: 'stroke fill', textShadow: '0 4px 0 rgba(0,0,0,0.55)',
				opacity: 0, transition: 'opacity 0.4s',
			}).appendTo(stage.$ui).on('click', function (e) {
				e.stopPropagation();
				self.fx('skip');
				self.go(skipTo());
			});
			$('<span>').text('PLAYED BEFORE?').css({ fontSize: '30px', color: 'white' }).appendTo($skip);
			$('<span>').text((opts.skip && opts.skip.label) || 'SKIP TUTORIAL >').css({ fontSize: '40px', color: TYPE.colours.gold }).appendTo($skip);
			stage.timeout(() => $skip && $skip.css({ opacity: 1 }), 30);
		} else if (intro && !$skip) {
			$skip = $('<button skip>').text((opts.skip && opts.skip.label) || 'SKIP TUTORIAL ▶▶').css({
				position: 'absolute', whiteSpace: 'nowrap', zIndex: 5,
				...((opts.skip && opts.skip.at === false)
					? { left: (2 * W - 30) + 'px', top: '880px', transform: 'translateX(-100%)' }
					: { left: ((opts.skip && opts.skip.at) || SKIP_AT).x + 'px', top: ((opts.skip && opts.skip.at) || SKIP_AT).y + 'px', transform: 'translate(-50%, -50%)' }),
				padding: '16px 36px', borderRadius: '40px', display: 'flex', alignItems: 'center', justifyContent: 'center', lineHeight: 1,
				cursor: 'pointer', pointerEvents: 'auto',
				fontFamily: `"${TYPE.font}", sans-serif`, fontSize: '40px', letterSpacing: '2px',
				opacity: 0, transition: 'opacity 0.4s',
				...button(TYPE.colours.gold, 40),   // (yellow, as the tutorial's captions are)
			}).appendTo(stage.$ui).on('click', function (e) {
				e.stopPropagation();
				self.fx('skip');
				self.go(skipTo());
			});
			stage.timeout(() => $skip && $skip.css({ opacity: 1 }), 30);
		}
		if (!intro && $skip) {
			$skip.remove();
			$skip = null;
		}
	}

	/* ---------- the pause panel and menu ---------- */

	// Every show has it (the standard pause UX): a black panel on the left
	// wall (TAP over a pause, a volume and a cog), shown in the box once the
	// clock has started and off the box always. Tapped, everything stops: the
	// beats, and every sound (the clock keeps counting down; if it runs out,
	// the menu goes and TIME! comes). A screen comes down over all three walls
	// with the whole menu on each: PAUSED, the time left, RESUME, the volume
	// (five levels), RESTART ROUND and REPLAY TUTORIAL. Off the box (not live:
	// no Vuplex) the left wall has PAUSED, the time and debug buttons instead:
	// a jump to every beat, and whatever the game adds (show.menu.drow(label)
	// for a row, show.menu.dbutton(label, fn, colour) for a button in it; a
	// debug button resumes, then does its thing; show.menu.$now, a status
	// line). opts.menu: { restart() (default: the beat the show is on, from
	// its start), tutorial() (none: no REPLAY TUTORIAL) }. show.paused says
	// whether it's paused; show.pause(on) does it by hand. A game that steps
	// anything outside its beats should hold it while show.paused.
	const PAUSE = { button: 130, levels: [0.12, 0.3, 0.5, 0.75, 1], row: { w: 760, h: 112, size: 50, inset: 8 } };   // the pause panel's width (the part showing, pinned to the left wall's edge); the volume at each of the five levels; the front wall's rows (all alike): their width, height and type size, and the gap round the icon in each one's end
	const live = !!window.vuplex;
	const font = `"${FONT}", "${TYPE.font}", sans-serif`;
	let paused = false;
	const MENU = Object.assign({ restart: null, tutorial: null, canRestart: null }, opts.menu);
	// The menu's rows, only when they make sense: RESTART ROUND while a round
	// is under way (in 'play', or as the game says: opts.menu.canRestart()),
	// REPLAY TUTORIAL once the tutorial has been started.
	function showRows() {
		const restart = MENU.canRestart ? !!MENU.canRestart() : !!beat && beat.id === 'play';
		const tutorial = seen.includes('controls');
		$pause.find('[row=restart]').toggle(restart);
		$pause.find('[row=tutorial]').toggle(tutorial);
	}
	const menuRestart = () => (MENU.restart ? MENU.restart() : beat && self.go(beat.id));
	// The menu's icons: a white disc with its symbol cut clean out of it (an
	// SVG mask), so whatever's behind shows through the symbol.
	let iconIds = 0;
	const SYMBOLS = {
		pause: '<rect x="33" y="28" width="12" height="44" rx="3"/><rect x="55" y="28" width="12" height="44" rx="3"/>',
		play: '<path d="M39 27 L74 50 L39 73 Z" stroke-linejoin="round" stroke-width="6" stroke="black"/>',
		restart: '<path d="M71 50 A21 21 0 1 1 64 34" fill="none" stroke="black" stroke-width="10" stroke-linecap="round"/><path d="M57 21 L74 30 L60 43 Z" stroke-linejoin="round" stroke-width="4" stroke="black"/>',
		help: '<text x="50" y="69" text-anchor="middle" font-family="system-ui, -apple-system, sans-serif" font-weight="900" font-size="56">?</text>',
		volume: '<path d="M24 41 H35 L51 28 V72 L35 59 H24 Z" stroke-linejoin="round" stroke-width="4" stroke="black"/><path d="M60 39 A14 14 0 0 1 60 61" fill="none" stroke="black" stroke-width="7" stroke-linecap="round"/><path d="M67 30 A25 25 0 0 1 67 70" fill="none" stroke="black" stroke-width="7" stroke-linecap="round"/>',
		bug: '<path d="M44 25 L37 14 M56 25 L63 14 M34 47 L20 40 M33 58 L18 58 M35 69 L22 78 M66 47 L80 40 M67 58 L82 58 M65 69 L78 78" fill="none" stroke="black" stroke-width="6" stroke-linecap="round"/><circle cx="50" cy="33" r="10"/><ellipse cx="50" cy="59" rx="17" ry="21"/><rect x="48.5" y="42" width="3" height="36" fill="white"/>',   // (a little bug: feelers, six legs, a head, its wing cases parted)
		cog: '<rect x="43" y="14" width="14" height="16" rx="3" transform="rotate(0 50 50)"/><rect x="43" y="14" width="14" height="16" rx="3" transform="rotate(45 50 50)"/><rect x="43" y="14" width="14" height="16" rx="3" transform="rotate(90 50 50)"/><rect x="43" y="14" width="14" height="16" rx="3" transform="rotate(135 50 50)"/><rect x="43" y="14" width="14" height="16" rx="3" transform="rotate(180 50 50)"/><rect x="43" y="14" width="14" height="16" rx="3" transform="rotate(225 50 50)"/><rect x="43" y="14" width="14" height="16" rx="3" transform="rotate(270 50 50)"/><rect x="43" y="14" width="14" height="16" rx="3" transform="rotate(315 50 50)"/><circle cx="50" cy="50" r="23"/><circle cx="50" cy="50" r="9" fill="white"/>',   // (its teeth and wheel cut out, the hub left)
	};
	function cutIcon(name, size, fill = 'white') {
		const id = 'cut-icon-' + ++iconIds;
		return $(`<svg viewBox="0 0 100 100" width="${size}" height="${size}" style="display:block;flex:none">`
			+ `<defs><mask id="${id}"><rect width="100" height="100" fill="white"/><g fill="black">${SYMBOLS[name]}</g></mask></defs>`
			+ `<circle cx="50" cy="50" r="48" fill="${fill}" mask="url(#${id})"/></svg>`);
	}
	// (the pause button: a black panel standing on the left wall, a pause,
	// a volume and a cog on it, one above the other; anywhere on it opens the pause screen)
	// The standard button's look, as an icon: dark glass in a ring of the
	// button's colour, its symbol drawn in that colour.
	function buttonIcon(name, size, colour) {
		const sym = SYMBOLS[name].replace(/"black"/g, `"${colour}"`).replace(/fill="white"/g, 'fill="#111"');
		const line = 100 * BUTTON.line / size;   // (the outline as thick as the buttons', whatever the size)
		return $(`<svg viewBox="0 0 100 100" width="${size}" height="${size}" style="display:block;flex:none">`
			+ `<circle cx="50" cy="50" r="${50 - line / 2}" fill="${BUTTON.glass}" stroke="${colour}" stroke-width="${line}"/>`
			+ `<g fill="${colour}" transform="translate(50 50) scale(0.82) translate(-50 -50)">${sym}</g></svg>`)
			.css({ filter: `drop-shadow(0 ${BUTTON.drop * 0.6}px 0 rgba(0,0,0,0.45))` });
	}
	const PANEL_ICON = PAUSE.button - 38;   // (the size of each button on the pause panel)
	const PANEL_COLOUR = '#b46bff';   // (the pause panel's colour: its band, its TAP, its buttons)
	// (every outlined button on the show, tapped: the standard pressed look)
	// (caught on the way down, before anything stops the tap going further)
	stage.$ui[0].addEventListener('pointerdown', function (e) {
		const el = e.target.closest && e.target.closest('button');
		if (!el || el.hasAttribute('start')) return;   // (START does its own, and stays so)
		const cs = getComputedStyle(el);
		if (cs.borderTopStyle !== 'none' && parseFloat(cs.borderTopWidth) > 0) press(el);
	}, true);
	// (the panel showing, centred down the left wall's edge)
	const $panels = $('<div panels>').css({
		position: 'absolute', left: 0, top: H / 2 + 'px', transform: 'translateY(-50%)', zIndex: 20, pointerEvents: 'none',
		display: 'flex', flexDirection: 'column', alignItems: 'flex-start', paddingTop: '70px',   // (room for its TAP above it)
	}).appendTo(stage.$ui);
	const $pauseBtn = $('<button pause>').attr('title', 'Pause').css({
		// (the score capsules' look, turned on its side: black glass sunk into
		// the wall's left edge, a white band along that edge)
		position: 'relative', transformOrigin: 'left center',
		width: PAUSE.button + 'px', borderRadius: `0 ${PAUSE.button / 2}px ${PAUSE.button / 2}px 0`, border: 'none', boxSizing: 'border-box',   // (flat against the edge, round on the right)
		background: 'rgba(0,0,0,0.6)', cursor: 'pointer', pointerEvents: 'auto', zIndex: 20, padding: `20px 0 20px ${SCORE_HUD.line}px`,
		display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '16px',
		boxShadow: `inset ${SCORE_HUD.line}px 0 0 0 ${PANEL_COLOUR}`, transition: 'transform 0.15s',
	}).hide().appendTo($panels).on('click', function (e) { e.stopPropagation(); setPaused(true); });
	const tapCss = {   // (the prompt, standing just above it, as wide as it, outlined and dropped like the other words)
		// (centred over the buttons, which sit just right of the edge's band)
		position: 'absolute', left: `calc(50% + ${SCORE_HUD.line / 2}px)`, bottom: 'calc(100% + 14px)', transform: 'translateX(-50%)', whiteSpace: 'nowrap',
		fontFamily: font, fontSize: '40px', lineHeight: 1, color: PANEL_COLOUR, textAlign: 'center',
		WebkitTextStroke: `5px ${TYPE.colours.ink}`, paintOrder: 'stroke fill', textShadow: '0 4px 0 rgba(0,0,0,0.55)',
	};
	const $tap = $('<span>').text('TAP').css(tapCss).appendTo($pauseBtn);
	// (sized to the panel's width once the lettering has loaded: measured at 100px, scaled to fit)
	const fitTap = function () {
		const g = document.createElement('canvas').getContext('2d');
		g.font = `400 100px ${font}`;
		const w = g.measureText('TAP').width;
		if (w > 0) $('[tap-prompt]').add($tap).css({ fontSize: 100 * PANEL_ICON / w + 'px' });   // (as wide as the buttons on it)
	};
	fitTap();
	if (document.fonts) document.fonts.load(`100px "${FONT}"`).then(fitTap).catch(() => {});
	for (const name of ['pause', 'volume', 'cog']) buttonIcon(name, PANEL_ICON, PANEL_COLOUR).appendTo($pauseBtn);
	// the screen: dark glass over all three walls, a panel on each
	const $pause = $('<pause-screen>').css({
		position: 'absolute', left: 0, top: 0, width: 3 * W + 'px', height: H + 'px', zIndex: 30, display: 'none',
		background: 'rgba(6,3,16,0.84)', backdropFilter: 'blur(6px)', pointerEvents: 'auto', fontFamily: font, color: 'white',
	}).appendTo(stage.$ui).on('pointerdown click', (e) => e.stopPropagation());
	const wallPanel = (n) => $('<div>').css({
		position: 'absolute', left: n * W + 'px', top: 0, width: W + 'px', height: H + 'px', boxSizing: 'border-box', padding: '60px 70px',
		display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '22px',
	}).appendTo($pause);
	const words = (text, size, colour = 'white') => $('<div>').text(text).css({
		fontSize: size + 'px', lineHeight: 1, letterSpacing: '3px', color: colour,
		WebkitTextStroke: `${Math.max(4, size * 0.07)}px ${TYPE.colours.ink}`, paintOrder: 'stroke fill', textShadow: `0 ${size * 0.09}px 0 rgba(0,0,0,0.55)`,
	});
	const clocks = [];
	const $left = wallPanel(0), $front = wallPanel(1), $right = wallPanel(2);
	const R = PAUSE.row;
	const rowCss = {
		width: R.w + 'px', height: R.h + 'px', boxSizing: 'border-box', textAlign: 'left', borderRadius: R.h / 2 + 'px', border: '5px solid rgba(255,255,255,0.9)',
		background: 'rgba(0,0,0,0.92)', color: 'white', fontFamily: font, fontSize: R.size + 'px', lineHeight: 1, letterSpacing: '2px',
		WebkitTextStroke: `${Math.max(4, R.size * 0.07)}px ${TYPE.colours.ink}`, paintOrder: 'stroke fill',
		display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '24px', padding: `0 ${R.inset}px 0 52px`,   // (the words on the left, an icon on the right, snug in the capsule's end)
		boxShadow: '0 10px 0 rgba(0,0,0,0.45)', transition: 'transform 0.12s, background 0.12s',
	};
	const icon = (name, colour) => cutIcon(name, R.h - 10 - R.inset * 2, colour);   // (as big as fits inside the border, an even gap all round)
	const label = (text) => $('<span>').text(text).css({ flex: 1, textAlign: 'left' });   // (hard against the left, whatever the button would do)
	// (each row black, its border, words and icon in its own colour)
	const ROW_COLOURS = { resume: '#f5b800', volume: '#2f7df6', restart: '#e8323c', help: '#1fb85c' };
	const rowButton = (text, glyph, fn, colour) => $('<button>').append(label(text)).append(icon(glyph, colour)).css(Object.assign({ cursor: 'pointer' }, rowCss, { color: colour, borderColor: colour }))
		.on('click', function (e) { e.stopPropagation(); fn(); });

	// The volume, the same shape, its control in the icons' style: a capsule
	// half the row's width, snug in its end, with five spots cut out of it,
	// the ones up to the level cut clean through, the rest just outlined;
	// click a spot for that level. (One on each wall, all kept alike.)
	const VH = R.h - 10 - R.inset * 2;                  // (as tall as the icons)
	const VW = R.w / 2;                                  // (half the row's width)
	const SPOT = { r: VH * 0.29 };                       // (each spot's radius)
	const N = PAUSE.levels.length;
	const step = (VW - VH) / (N - 1);                    // (the spots evenly along it, the end ones centred in its round ends)
	const volSvgs = [];
	function volumeRow() {
		const $vol = $('<div>').css(Object.assign({}, rowCss, { color: ROW_COLOURS.volume, borderColor: ROW_COLOURS.volume }));
		label('VOLUME').appendTo($vol);
		const $volIcon = $('<div>').css({ position: 'relative', width: VW + 'px', height: VH + 'px', flex: 'none' }).appendTo($vol);
		const mask = 'cut-icon-' + ++iconIds;
		volSvgs.push($(`<svg viewBox="0 0 ${VW} ${VH}" width="${VW}" height="${VH}" style="display:block">`
			+ `<defs><mask id="${mask}"><rect width="${VW}" height="${VH}" fill="white"/>`
			+ PAUSE.levels.map((v, i) => `<circle class="vbar" cx="${VH / 2 + i * step}" cy="${VH / 2}" r="${SPOT.r}" fill="black"/>`).join('')
			+ `</mask></defs><rect width="${VW}" height="${VH}" rx="${VH / 2}" fill="${ROW_COLOURS.volume}" mask="url(#${mask})"/></svg>`).appendTo($volIcon));
		PAUSE.levels.forEach(function (v, i) {
			$('<button>').attr('title', 'Volume ' + (i + 1)).css({
				position: 'absolute', left: VH / 2 + (i - 0.5) * step + 'px', top: 0, width: step + 'px', height: '100%',   // (each spot's click zone)
				background: 'none', border: 'none', padding: 0, cursor: 'pointer',
			}).appendTo($volIcon).on('click', function (e) { e.stopPropagation(); IGB.setVolume(v); showVolume(); self.fx('pick'); });
		});
		return $vol;
	}
	function showVolume() {
		const level = PAUSE.levels.reduce((best, v, i) => (Math.abs(v - IGB.volume) < Math.abs(PAUSE.levels[best] - IGB.volume) ? i : best), 0);
		// (up to the level: cut clean through; the rest: just their outline cut)
		for (const $svg of volSvgs) $svg.find('.vbar').each(function (i) {
			const on = i <= level;
			this.setAttribute('fill', on ? 'black' : 'white');
			this.setAttribute('stroke', 'black');
			this.setAttribute('stroke-width', on ? 0 : VH * 0.07);
			this.setAttribute('r', on ? SPOT.r : SPOT.r - VH * 0.035);   // (the outline inside the same circle)
		});
	}

	// The whole menu, on a wall: PAUSED, the time left, then a stack of rows
	// all alike. (With debug: just PAUSED and the time, the debug buttons
	// going under them.)
	function menu($w, debug) {
		words('PAUSED', 64).appendTo($w);
		clocks.push(words('', 96, TYPE.colours.gold).css({ fontFamily: '"Share Tech Mono", monospace', marginBottom: '14px' }).appendTo($w));
		if (debug) return;
		rowButton('RESUME', 'play', () => setPaused(false), ROW_COLOURS.resume).appendTo($w);
		volumeRow().appendTo($w);
		rowButton('RESTART ROUND', 'restart', () => { setPaused(false); menuRestart(); }, ROW_COLOURS.restart).attr('row', 'restart').appendTo($w);
		if (MENU.tutorial) rowButton('REPLAY TUTORIAL', 'help', () => { setPaused(false); MENU.tutorial(); }, ROW_COLOURS.help).attr('row', 'tutorial').appendTo($w);
	}
	menu($left);
	menu($front);
	menu($right);
	// The debug options: a screen of their own, on the right wall, in place of
	// its menu, opened by the debug button on the right-hand panel (IGB.debug)
	const $debugWall = wallPanel(2).css({ paddingRight: '240px' }).hide();   // (well clear of the right-hand panel on the wall's edge)
	menu($debugWall, true);

	// Off the box, on a desk, the debug options go below the walls instead, so nothing of
	// the game is covered (the walls keep the pause menu): in the launcher's column under
	// the walls (igb-desk), straight under the gamebox simulator; on a page without one, in
	// the strip under the walls. Only when there's room; else on the right wall.
	// In the launcher, they go in its right-hand column instead (igb-side), under the
	// controls and readouts, in their style, at the walls' scale: there everywhere,
	// in the box too.
	const side = document.querySelector('igb-side');
	const desk = !side && document.querySelector('igb-desk');
	const $debugPage = $('<showtime-debug>').css(side ? {
		display: 'none', flex: 'none', position: 'relative', boxSizing: 'border-box', padding: '22px 34px 22px 28px', overflowY: 'auto', pointerEvents: 'auto',
		maxWidth: '1500px', background: 'rgba(0, 0, 0, 0.72)', borderRadius: '40px 0 0 40px', boxShadow: 'inset -7px 0 0 0 #2fd36b',
	} : {
		display: 'none', flex: 'none', width: 'fit-content', maxWidth: 'calc(100vw - 32px)',
		boxSizing: 'border-box', padding: '10px 14px', overflowY: 'auto', zIndex: 1001, zoom: 0.72,
		background: 'rgba(8, 6, 18, 0.94)', border: '2px solid rgba(159, 182, 216, 0.35)', borderRadius: '22px', boxShadow: '0 8px 0 rgba(0,0,0,0.4)',
	}).css(side || desk ? {} : { position: 'fixed', left: 0, right: 0, margin: '0 auto' })
		.on('click', (e) => e.stopPropagation()).appendTo(side || desk || 'body');
	stage.own(() => $debugPage.remove());
	// (how tall it can be, and where it goes without the column; null if it doesn't fit)
	function debugRoom() {
		if (side) return {};
		if (live) return null;
		const z = 0.72;
		let top;
		if (desk) {
			const sim = document.querySelector('igb-simulator');
			const shown = sim && getComputedStyle(sim).display !== 'none';
			top = shown ? sim.getBoundingClientRect().bottom + 12 : desk.getBoundingClientRect().top;
		} else {
			const igb = document.querySelector('igb');
			if (!igb) return null;
			top = igb.getBoundingClientRect().bottom + 12;
		}
		const bottom = window.innerHeight - 12;
		return bottom - top >= 120 ? { top: top / z, max: (bottom - top) / z } : null;
	}
	function placeDebug() {
		const r = debugRoom();
		if (!r) return false;
		if (side) $debugPage.css({ zoom: IGB.scale, maxHeight: '520px' });   // (world units, scaled as the walls are)
		else $debugPage.css(desk ? { maxHeight: r.max + 'px' } : { top: r.top + 'px', maxHeight: r.max + 'px' });
		return true;
	}
	$(window).on('resize.showtime-debug', () => { if ($debugPage.is(':visible') && !placeDebug()) setPaused(true, 'debug'); });
	stage.own(() => $(window).off('resize.showtime-debug'));

	// paused: the menu on every wall; or (mode 'debug') the debug options below the walls
	// (or, with no room there, on the right wall in place of its menu)
	function setPaused(on, mode) {
		const debugging = on && mode === 'debug';
		const below = debugging && placeDebug();
		if (below) $debug.css({ maxHeight: 'none' }).appendTo($debugPage);
		else $debug.css({ maxHeight: '62%' }).appendTo($debugWall);
		$debugPage.toggle(!!below);
		// (the right wall: its menu, or just PAUSED and the time while the debug options are
		// on it, or beside it in the launcher's right-hand column)
		const wallFree = debugging && (!below || !!side);
		$right.toggle(!wallFree);
		$debugWall.toggle(wallFree);
		if (on === paused) return;
		paused = on;
		IGB.pauseAudio(on);
		$pause.toggle(on);
		showPauseButton();
		if (on) { showVolume(); tickPause(); showRows(); }
	}
	// (the right-hand panel's debug button: open the debug options, or close them)
	const debugButton = () => (paused && ($debugWall.is(':visible') || $debugPage.is(':visible')) ? setPaused(false) : setPaused(true, 'debug'));
	IGB.debug = debugButton;
	stage.own(() => { if (IGB.debug === debugButton) IGB.debug = null; });
	// the button: only once the clock has started counting down (in the box
	// or off it, alike); never while paused, and never from TIME! on (the
	// game's over: the scores, the rating, the end)
	let buttonShown = false;
	const OVER = ['timeup', 'scores', 'rank', 'team', 'board', 'replay', 'rate', 'end'];
	const over = function () {
		if (!beat) return false;
		const at = beats.indexOf(beat);
		const first = beats.findIndex((b) => OVER.includes(b.id));
		return first >= 0 && at >= first;
	};
	function showPauseButton() {
		const want = !paused && !over() && self.clockStarted();
		if (want !== buttonShown) { buttonShown = want; $pauseBtn.toggle(want); }
	}
	function tickPause() {
		const t = mmss(clock.left);
		for (const $c of clocks) $c.text(t);
	}
	stage.own(() => { if (paused) IGB.pauseAudio(false); });   // (never left paused)

	// the debug buttons, on the right wall's debug screen under PAUSED and the time
	const $debug = $('<div>').css({
		display: 'block', width: 'fit-content', maxWidth: '100%', minHeight: 0, maxHeight: '62%', overflowY: 'auto',   // (as wide as its longest line, centred on the wall) fontFamily: `"${TYPE.font}", sans-serif`,   // (sized to its buttons, so PAUSED, the time and these sit together in the middle of the wall)
	}).appendTo($debugWall);
	// (the heading and status, centred; then every button in one long,
	// centred, flowing list, each group's name tucked in just before its
	// buttons; the buttons small capsules in the standard style: dark glass,
	// an outline and words in their colour)
	const $dhead = $('<div>').css({ display: 'none' }).appendTo($debug);   // (no heading: just the buttons; the status line kept for games to write to, out of sight)
	const $dbody = $('<div>').css({ display: 'flex', flexDirection: 'column', alignItems: 'stretch' }).appendTo($debug);
	const brighter = function (colour, k) {   // (the debug colours are dark: lifted toward white, for outlines and words on dark glass)
		const [r, g, b] = rgbOf(colour);
		const up = (v) => Math.round(v + (255 - v) * k);
		return `rgb(${up(r)},${up(g)},${up(b)})`;
	};
	const dbutton = (label, fn, colour = '#22305a') => $('<button>').text(label).css(Object.assign({
		margin: '5px', padding: '9px 20px', borderRadius: '40px', cursor: 'pointer', fontFamily: 'inherit', fontSize: '22px', lineHeight: 1,
	}, button(brighter(colour, 0.55), 22), { borderWidth: '3px', boxShadow: '0 5px 0 rgba(0,0,0,0.45)' }))
		.on('click', function (e) { e.stopPropagation(); setPaused(false); fn(); });   // (a debug button resumes, then does its thing)
	const $dnow = $('<span>').css({ color: '#9fb6d8', fontFamily: 'monospace', fontSize: '22px' }).appendTo($dhead);
	// (a group: a row of its own; its name in a column of one standard
	// width, and its buttons to the right of it, wrapping as a block)
	const DEBUG_LABEL = 130;   // the names' column (px)
	const drow = (label) => {
		const $row = $('<div>').css({ display: 'flex', alignItems: 'flex-start', margin: '2px 0' }).appendTo($dbody);
		$('<div>').text(label).css({ width: DEBUG_LABEL + 'px', flex: 'none', color: '#9fb6d8', fontSize: '18px', letterSpacing: '2px', padding: '14px 10px 0 0', textAlign: 'right', boxSizing: 'border-box' }).appendTo($row);
		return $('<div>').css({ flex: 1, minWidth: 0, display: 'flex', flexWrap: 'wrap', alignItems: 'center' }).appendTo($row);
	};

	// (the versions of the hub and this game, from GitHub: core/igb.js IGB.version)
	const $version = drow('VERSION');
	const $vtext = $('<div>').css({ color: '#cfe0f5', fontFamily: '"Share Tech Mono", monospace', fontSize: '22px', padding: '12px 4px', whiteSpace: 'nowrap' }).text('HUB \u2026   GAME \u2026').appendTo($version);
	if (IGB.version) Promise.all([IGB.version(), IGB.version(opts.id)]).then(([hub, game]) => {
		$vtext.text('HUB ' + (hub || 'unknown') + '   GAME ' + (game || 'unknown'));
	});

	Object.defineProperty(self, 'paused', { get: () => paused });
	self.pause = setPaused;
	// the debug panel's own first row (filled once the running order is set:
	// see sequence): a jump to every beat, and on to the next
	const $jumps = drow('BEATS');
	function fillJumps() {
		$jumps.parent().toggle(MENU.jumps !== false);   // (a game with its own beat jumps can leave these out: opts.menu.jumps = false)
		$jumps.children('button').remove();
		for (const b of beats) if (b.id !== 'squad') dbutton(b.id.toUpperCase(), () => { $('showtime-picker').remove(); self.go(b.id); }).appendTo($jumps);
		dbutton('NEXT BEAT ▶', () => self.next(), '#3a2a5a').appendTo($jumps);
	}
	self.menu = { dbutton, drow, $now: $dnow, $body: $dbody };


	/* ---------- the squad picker ---------- */

	// "HOW MANY PLAYERS?" and a row of big number buttons on the front wall,
	// in the show's type and colours. (Buttons, not canvas, so a click or a
	// tap on the wall picks: <button count="3">, as the HUD's picker had.)
	// The squad pick: the gamebox, as you'd walk up to it. The side walls
	// hold a still of the sting's front wall; the front wall is the box's
	// front: a bright purple neon strip down each side, three TVs across the
	// top each playing one of the games' trailers, and below them, on the
	// left, the way in (a little 3D gamebox, the same three trailers playing
	// on its three inside walls, two glass barriers across its mouth) and on
	// the right a big purple panel, its 9:16 screen asking HOW MANY PLAYERS?
	// Once a count's tapped the barriers swing inwards, the view rushes into
	// the box, and the sting begins.
	const FRONT = {
		tv: { y: -196, h: 258, gap: 20, lean: -16 },               // the three TVs across the top (16:9), nudged up so just their bottoms show, filling the frame over the room, leaning forward (degrees)
		box: { x: 56, y: 230, w: 1488, h: 770, lens: 1000 },
		inner: 24,                                               // the room inside, this far in from the neon edges   // the gamebox's way in, under the fascia with the TVs (the box itself the wall's whole height, the arcade showing either side of it): its mouth, how deep it goes, its perspective
		zoom: { x: 465, y: 550 },                                // where the eye looks into it (the middle of what shows of it, left of the panel): the vanishing point, and the rush's centre
		panel: { x: 874, y: 230, w: 670, h: 770 },                 // the kiosk: a purple panel on the right, over the box
		screen: { inset: 34 },
		kiosk: { top: 96, size: 0.88, camera: 52, pay: { w: 92, h: 176 } },   // the kiosk's furniture: the screen starts this far down (room for the camera over it); the camera dome's size; the card reader to the right of the screen                                   // its 9:16 screen, this far in from the panel's top left (as tall as the panel allows)
		gate: { gap: 14, post: 92, inset: 12, lift: 205, depth: 92, thick: 14, rise: 90 },                  // the glass barriers, side by side across the whole way in, a third of its height, held up off the floor (lift) by chunky posts, set in from the way in's edges (inset); the posts this deep, the glass this thick (real 3D blocks); the posts standing this much taller than the glass
		neon: '#c06bff',                                         // the strips down the box's sides
		purple: '#3a1478',                                       // the panels: a deep purple, textured (see panelSkin)
		swing: 0.55, rush: 0.75, dark: 0.25,                     // the barriers swinging in (the screens fading to black); the view rushing into the box (everything fading to black); a moment in the black, then the sting
	};
	// The arcade behind it all, drawn simply: a dim purple room, a row of
	// cabinets with glowing screens, a few hanging lights, a glossy floor.
	// (an SVG, as a picture; softened when it's used, to sit in the background)
	function arcadeArt() {
		// a cabinet, its feet at (x, base), scaled by its distance (s: 1 near, smaller further back; dimmer too)
		const cab = function (x, base, s, glow, tall) {
			const h = tall ? 330 : 280, y = -h;
			return `<g transform="translate(${x} ${base}) scale(${s})" opacity="${(0.35 + 0.65 * s).toFixed(2)}">`
				+ `<rect x="0" y="${y}" width="120" height="${h}" rx="10" fill="#1a1030"/>`
				+ `<rect x="16" y="${y + 30}" width="88" height="70" rx="6" fill="${glow}" opacity="0.9"/>`
				+ `<rect x="10" y="${y + 120}" width="100" height="18" rx="4" fill="#2a1a48"/>`
				+ `<circle cx="40" cy="${y + 129}" r="6" fill="${glow}"/><circle cx="80" cy="${y + 129}" r="6" fill="#ffd23f"/>`
				+ `<ellipse cx="60" cy="${y + 65}" rx="90" ry="70" fill="${glow}" opacity="0.18"/></g>`;
		};
		const glows = ['#ff4fd8', '#3ad1ff', '#b46bff', '#ffd23f', '#3cdc7a', '#ff7a3d'];
		let cabs = '';
		// three rows, back to front: far and small near the wall, then nearer, then a few big ones out on the floor
		const rows = [{ s: 0.5, base: 640, n: 20, step: 82, x0: 10 }, { s: 0.75, base: 680, n: 13, step: 124, x0: 50 }, { s: 1.15, base: 770, n: 7, step: 250, x0: -30 }];
		rows.forEach((r, k) => {
			for (let i = 0; i < r.n; i++) {
				const jit = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453 % 1;   // (a steady wobble: the same every time)
				cabs += cab(r.x0 + i * r.step + jit * r.step * 0.25, r.base + jit * 14 * r.s, r.s, glows[(i + k * 2) % glows.length], (i + k) % 3 === 1);
			}
		});
		const lights = [180, 520, 860, 1200, 1500].map((x) => `<line x1="${x}" y1="0" x2="${x}" y2="120" stroke="#2a1a48" stroke-width="3"/><circle cx="${x}" cy="130" r="18" fill="#ffd9a8"/><circle cx="${x}" cy="130" r="60" fill="#ffd9a8" opacity="0.14"/>`).join('');
		const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 1000" preserveAspectRatio="xMidYMid slice">`
			+ `<defs><linearGradient id="w" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#140826"/><stop offset="1" stop-color="#2a0f4f"/></linearGradient>`
			+ `<linearGradient id="f" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3a1a5a"/><stop offset="1" stop-color="#0d0618"/></linearGradient></defs>`
			+ `<rect width="1600" height="700" fill="url(#w)"/>`
			+ `<rect y="300" width="1600" height="10" fill="#ff4fd8" opacity="0.5"/><rect y="300" width="1600" height="40" fill="#ff4fd8" opacity="0.08"/>`
			+ lights
			+ `<rect y="620" width="1600" height="380" fill="url(#f)"/>`
			+ `<rect y="620" width="1600" height="380" fill="#b46bff" opacity="0.06"/>`
			+ cabs + `</svg>`;
		return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
	}
	let arcadeUrl = null;
	const arcade = () => (arcadeUrl = arcadeUrl || arcadeArt());

	// The kiosk's purple panels: a deep purple with a little texture (a fine
	// grain, and a faint brushed sheen across it)
	let skinUrl = null;
	function panelSkin() {
		if (!skinUrl) {
			const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240"><filter id="n"><feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" stitchTiles="stitch"/><feColorMatrix values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 0.07 0"/></filter><rect width="240" height="240" filter="url(#n)"/></svg>`;
			skinUrl = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
		}
		return `url("${skinUrl}"), repeating-linear-gradient(100deg, rgba(255,255,255,0.025) 0 3px, rgba(0,0,0,0.03) 3px 9px), linear-gradient(170deg, #4a1c94, ${FRONT.purple} 55%, #2a0e5a)`;
	}

	function trailers() {
		const ids = (IGB.menu || []).filter((id) => !RATE.notAgain.includes(id) && id !== opts.id);
		return [ids[0], ids[1], ids[2]].map((id) => id || ids[0]);
	}
	const clipOf = (id) => `assets/shared/clips/${id}.webm`;
	const loop = (id) => $('<video muted loop autoplay playsinline preload="auto">').attr('src', clipOf(id)).css({ display: 'block', width: '100%', height: '100%', objectFit: 'cover', objectPosition: '50% 100%' });   // (the picture down to its foot: the box's inside walls run right down to its floor)

	self.pickPlayers = function (fn) {
		const font = `"${FONT}", sans-serif`;
		const F = FRONT;
		const clips = trailers();
		const $pick = $('<showtime-picker>').css({
			position: 'absolute', left: 0, top: 0, width: 3 * W + 'px', height: H + 'px', overflow: 'hidden',
			pointerEvents: 'auto', fontFamily: font, color: 'white', opacity: 0, transition: 'opacity 0.5s',
		}).appendTo(stage.$ui);

		// the side walls: the arcade the box stands in (drawn simply: arcadeArt), soft behind it (mirrored on the right)
		for (const wall of [0, 2]) {
			$('<div>').css({ position: 'absolute', left: wall * W + 'px', top: 0, width: W + 'px', height: H + 'px', overflow: 'hidden', background: '#140826' }).append($('<div>').css({ position: 'absolute', inset: '-20px', background: `url("${arcade()}") center / cover`, filter: 'blur(5px)', transform: wall === 2 ? 'scaleX(-1)' : 'none' })).appendTo($pick);
		}

		// the front wall
		const $front = $('<div>').css({ position: 'absolute', left: W + 'px', top: 0, width: W + 'px', height: H + 'px', overflow: 'hidden', background: '#140826', transformOrigin: `${F.zoom.x}px ${F.zoom.y}px` }).appendTo($pick);
		$('<div>').css({ position: 'absolute', inset: '-20px', background: `url("${arcade()}") center / cover`, filter: 'blur(5px)' }).appendTo($front);   // (the arcade, round the box)
		// 3. the neon strips down its sides
		const neon = () => { for (const x of [F.box.x - 14, F.box.x + F.box.w]) $('<div>').css({ position: 'absolute', left: x + 'px', top: 0, width: '14px', height: H + 'px', background: '#f3e2ff', boxShadow: `0 0 24px 8px ${F.neon}, 0 0 60px 18px ${F.neon}`, zIndex: 4 }).appendTo($front); };
		// 4. the TVs across the top, each playing one of the trailers inside the box
		const tvW = F.tv.h * 16 / 9;
		const tvX = (W - (3 * tvW + 2 * F.tv.gap)) / 2;
		clips.forEach(function (id, i) {
			const $tv = $('<div>').css({ position: 'absolute', left: tvX + i * (tvW + F.tv.gap) + 'px', top: F.tv.y + 'px', width: tvW + 'px', height: F.tv.h + 'px', border: '8px solid #05030a', borderRadius: '8px', boxSizing: 'content-box', overflow: 'hidden', background: '#1a1030', boxShadow: `0 0 30px rgba(192,107,255,0.45)`, zIndex: 3,
				transformOrigin: '50% 100%', transform: `perspective(1100px) rotateX(${F.tv.lean}deg)`,   // (leaning forward, out over the way in)
			}).appendTo($front);
			loop(id).addClass('virtual').appendTo($tv);
		});

		// (the room's floor: dark rubber matting, speckled, in big square tiles, lit a little from the way in)
		function floorSkin() {
			const grain = `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="240"><filter id="n"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="3" stitchTiles="stitch"/><feColorMatrix values="0 0 0 0 0.75  0 0 0 0 0.6  0 0 0 0 1  0 0 0 0.55 0"/></filter><rect width="240" height="240" filter="url(#n)" opacity="0.5"/></svg>`;
			return [
				`url("data:image/svg+xml;charset=utf-8,${encodeURIComponent(grain)}")`,
				'repeating-linear-gradient(0deg, rgba(0,0,0,0.55) 0 3px, transparent 3px 160px)',
				'repeating-linear-gradient(90deg, rgba(0,0,0,0.55) 0 3px, transparent 3px 160px)',
				'radial-gradient(ellipse at 50% 100%, #3a1f6a, #1a0c34 55%, #0c0619 90%)',
			].join(', ');
		}
		// 2. the way in: a little gamebox in 3D, its three inside walls playing the trailers
		// (inside, a real gamebox's room: its three walls each 16:10, as wide as the
		// box between its neon edges (less a little inset), standing on the floor,
		// their tops up behind the fascia; as deep as it's wide)
		const innerW = F.box.w - 2 * F.inner;
		const B = Object.assign({}, F.box, { x: F.box.x + F.inner, w: innerW, h: innerW * 10 / 16, y: H - innerW * 10 / 16, depth: innerW });
		// (a purple panel across the top of the box, down to the top of the room's walls; the TVs hang over it)
		$('<div>').css({ position: 'absolute', left: F.box.x + 'px', top: 0, width: F.box.w + 'px', height: B.y + 'px', background: panelSkin(), zIndex: 2 }).appendTo($front);
		$('<div>').css({ position: 'absolute', left: F.box.x + 'px', top: 0, width: F.box.w + 'px', height: H + 'px', background: '#0b0616' }).appendTo($front);   // (the box's body, between its neon edges)
		const $mouth = $('<div>').css({ position: 'absolute', left: B.x + 'px', top: B.y + 'px', width: B.w + 'px', height: B.h + 'px', perspective: B.lens + 'px', perspectiveOrigin: `${F.zoom.x - B.x}px ${F.zoom.y - B.y}px` }).appendTo($front);
		const $box = $('<div>').css({ position: 'absolute', inset: 0, transformStyle: 'preserve-3d' }).appendTo($mouth);
		const plane = (css) => $('<div>').css(Object.assign({ position: 'absolute', overflow: 'hidden', backfaceVisibility: 'visible' }, css)).appendTo($box);
		// (its walls in the order the room has them: left, front, right; the TVs above match)
		loop(clips[0]).addClass('virtual').appendTo(plane({ left: 0, top: 0, width: B.depth + 'px', height: B.h + 'px', transformOrigin: 'left center', transform: 'rotateY(90deg)', filter: 'brightness(0.8)' }));
		loop(clips[1]).addClass('virtual').appendTo(plane({ left: 0, top: 0, width: B.w + 'px', height: B.h + 'px', transform: `translateZ(${-B.depth}px)` }));
		loop(clips[2]).addClass('virtual').appendTo(plane({ left: B.w - B.depth + 'px', top: 0, width: B.depth + 'px', height: B.h + 'px', transformOrigin: 'right center', transform: 'rotateY(-90deg)', filter: 'brightness(0.8)' }));
		plane({ left: 0, top: B.h - B.depth + 'px', width: B.w + 'px', height: B.depth + 'px', transformOrigin: 'bottom center', transform: 'rotateX(90deg)', background: floorSkin() });   // (a dark, textured floor)
		plane({ left: 0, top: 0, width: B.w + 'px', height: B.depth + 'px', transformOrigin: 'top center', transform: 'rotateX(-90deg)', background: '#0b0616' });
		// (the box's front edge, framing the way in, and the neon down its sides)
		$('<div>').css({ position: 'absolute', left: B.x - 12 + 'px', top: B.y - 12 + 'px', width: B.w + 'px', height: B.h + 'px', border: '12px solid #0b0616', pointerEvents: 'none', zIndex: 2 }).appendTo($front);
		neon();

		// 6. the gate: two small glass barriers across the mouth, hinged at their posts, swinging inwards
		const G = F.gate;
		const open = F.panel.x - B.x;                            // (the way in: the box's mouth left of the panel)
		G.w = (open - 2 * (G.post + G.inset) - G.gap) / 2;       // (the barriers between posts set a little in from its edges, filling the space between)
		const gx = G.inset + G.post;
		G.h = (H - F.box.y) / 4.2 * 1.15;                             // (a little under a quarter of the way in's height)
		const gy = B.h - G.h - G.lift;                           // (raised off the floor: a gap under them)
		// (real 3D blocks: a cuboid of faces, x across, y down, z out toward us;
		// face(name) styles each of front, back, left, right, top, bottom)
		const cuboid = function ($in, c, face) {
			const $c = $('<div>').css({ position: 'absolute', left: c.x + 'px', top: c.y + 'px', width: c.w + 'px', height: c.h + 'px', transformStyle: 'preserve-3d', transform: `translateZ(${c.z}px)` }).appendTo($in);
			const sides = {
				front: { w: c.w, h: c.h, t: `translateZ(${c.d / 2}px)` },
				back: { w: c.w, h: c.h, t: `rotateY(180deg) translateZ(${c.d / 2}px)` },
				left: { w: c.d, h: c.h, t: `rotateY(-90deg) translateZ(${c.w / 2}px)` },
				right: { w: c.d, h: c.h, t: `rotateY(90deg) translateZ(${c.w / 2}px)` },
				top: { w: c.w, h: c.d, t: `rotateX(90deg) translateZ(${c.h / 2}px)` },
				bottom: { w: c.w, h: c.d, t: `rotateX(-90deg) translateZ(${c.h / 2}px)` },
			};
			for (const [name, f] of Object.entries(sides)) {
				$('<div>').css(Object.assign({ position: 'absolute', left: (c.w - f.w) / 2 + 'px', top: (c.h - f.h) / 2 + 'px', width: f.w + 'px', height: f.h + 'px', transform: f.t, boxSizing: 'border-box' }, face(name))).appendTo($c);
			}
			return $c;
		};
		// the barriers: glass slabs, each hung from its post on a hinge (the hinge
		// turns, swinging the slab inwards)
		// (the glass: clear, a less see-through stripe across its middle)
		const glass = (name) => ({ background: name === 'front' || name === 'back' ? 'linear-gradient(180deg, transparent 37.5%, rgba(235,245,255,0.5) 37.5%, rgba(235,245,255,0.5) 62.5%, transparent 62.5%), linear-gradient(180deg, rgba(220,235,255,0.40), rgba(200,220,255,0.16))' : 'rgba(225,240,255,0.65)', border: name === 'front' || name === 'back' ? '2px solid rgba(255,255,255,0.65)' : 'none' });
		const barrier = function (left, hinge) {
			const $h = $('<div>').css({ position: 'absolute', left: left + 'px', top: gy + 'px', width: G.w + 'px', height: G.h + 'px', transformStyle: 'preserve-3d', transformOrigin: hinge + ' center', transform: `translateZ(${-G.depth / 2}px)`, transition: `transform ${F.swing}s cubic-bezier(.5,0,.3,1)` }).appendTo($box);
			cuboid($h, { x: 0, y: 0, z: 0, w: G.w, h: G.h, d: G.thick }, glass);
			return $h;
		};
		const $gl = barrier(gx, 'left'), $gr = barrier(gx + G.w + G.gap, 'right');
		// the posts: chunky blocks standing on the floor, a glowing blue neon top
		const post = (name) => (name === 'top'
			? { background: '#c8f6ff', boxShadow: '0 0 22px 8px #3ad1ff, 0 0 50px 14px rgba(58,209,255,0.55)' }
			: { background: name === 'front' ? '#1b1428' : name === 'back' ? '#0a0612' : '#120c1c', borderTop: name === 'top' || name === 'bottom' ? 'none' : '6px solid #7fe7ff' });
		for (const x of [gx - G.post, gx + 2 * G.w + G.gap]) {
			cuboid($box, { x, y: gy - G.rise, z: -G.depth / 2, w: G.post, h: B.h - gy + G.rise, d: G.depth }, post);   // (standing a little taller than the glass)
		}

		// 5. the purple panel on the right, its screen (filling it) asking HOW MANY PLAYERS?
		const P = Object.assign({}, F.panel, { y: B.y, h: H - B.y });   // (from the top panel down to the floor)
		$('<div>').css({ position: 'absolute', left: P.x + 'px', top: P.y + 'px', width: P.w + 'px', height: P.h + 'px', borderRadius: '14px', background: panelSkin(), zIndex: 3 }).appendTo($front);
		const K = F.kiosk;
		const sh = (P.h - K.top - F.screen.inset) * K.size, sw = sh * 9 / 16;   // (a 9:16 screen, K.size of the height under the camera, at the panel's left)
		const $screen = $('<div>').css({
			position: 'absolute', left: P.x + F.screen.inset + 'px', top: P.y + K.top + 'px', width: sw + 'px', height: sh + 'px', boxSizing: 'border-box', padding: '40px 22px',
			background: 'linear-gradient(180deg, #1a0a36, #2b0f5a)', border: '10px solid #05030a', borderRadius: '16px',
			display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '40px', zIndex: 3,
		}).appendTo($front);
		// (a little black dome camera over the screen)
		const camX = P.x + F.screen.inset + sw / 2, camY = P.y + K.top / 2;
		$('<div>').css({ position: 'absolute', left: camX - K.camera * 0.7 + 'px', top: camY - 6 + 'px', width: K.camera * 1.4 + 'px', height: '12px', borderRadius: '6px', background: '#0d0a12', zIndex: 3 }).appendTo($front);
		$('<div>').css({ position: 'absolute', left: camX - K.camera / 2 + 'px', top: camY - 2 + 'px', width: K.camera + 'px', height: K.camera / 2 + 'px', borderRadius: `0 0 ${K.camera / 2}px ${K.camera / 2}px`, zIndex: 3,
			background: 'radial-gradient(circle at 38% 30%, #5a5a6a 0, #1a1a22 35%, #050508 70%)', boxShadow: '0 4px 8px rgba(0,0,0,0.6)' }).appendTo($front);
		$('<div>').css({ position: 'absolute', left: camX - 6 + 'px', top: camY + 6 + 'px', width: '12px', height: '12px', borderRadius: '50%', background: 'radial-gradient(circle at 35% 35%, #6af 0, #124 60%, #000 100%)', zIndex: 3 }).appendTo($front);
		// (and a card reader to the right of the screen)
		const payX = P.x + F.screen.inset + sw + 34, payY = P.y + K.top + sh - K.pay.h;   // (just right of the screen, level with its bottom)
		const $pay = $('<div>').css({ position: 'absolute', left: payX + 'px', top: payY + 'px', width: K.pay.w + 'px', height: K.pay.h + 'px', borderRadius: '14px', background: 'linear-gradient(180deg, #2a2733, #121018)', boxShadow: '0 8px 14px rgba(0,0,0,0.55), inset 0 0 0 2px rgba(255,255,255,0.06)', zIndex: 3 }).appendTo($front);
		$('<div>').css({ position: 'absolute', left: '10px', top: '12px', right: '10px', height: '50px', borderRadius: '5px', background: 'linear-gradient(160deg, #3ad1ff, #1b5f9e)', boxShadow: 'inset 0 0 6px rgba(0,0,0,0.5)' }).appendTo($pay);
		const $keys = $('<div>').css({ position: 'absolute', left: '12px', right: '12px', top: '74px', display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '6px' }).appendTo($pay);
		for (let k = 0; k < 12; k++) $('<div>').css({ height: '14px', borderRadius: '3px', background: k === 9 ? '#e8323c' : k === 11 ? '#3cdc7a' : '#3a3644' }).appendTo($keys);
		$('<div>').css({ position: 'absolute', left: '50%', bottom: '10px', width: '28px', height: '4px', marginLeft: '-14px', borderRadius: '2px', background: '#05040a' }).appendTo($pay);
		// (pale chevrons on the panel over the card reader, coming in off its right edge and pointing at the screen)
		const chevX = payX, chevW = P.x + P.w - chevX, chevY = P.y + K.top + sh * 0.57;
		const $chev = $('<div>').css({ position: 'absolute', left: chevX + 'px', top: chevY - 40 + 'px', width: chevW + 'px', height: '80px', overflow: 'hidden', zIndex: 3 }).appendTo($front);
		for (let n = 0; n < 8; n++) {
			$('<div>').html('<svg viewBox="0 0 46 80" width="46" height="80"><path d="M0 40 L30 2 L44 2 L14 40 L44 78 L30 78 Z" fill="#efe6ff"/></svg>')
				.css({ position: 'absolute', left: n * 52 + 'px', top: 0, opacity: 0.3 - n * 0.03 }).appendTo($chev);
		}

		$('<div>').text('HOW MANY PLAYERS?').css({
			fontSize: '36px', lineHeight: 1.05, textAlign: 'center', letterSpacing: '1px', color: TYPE.colours.gold, width: '100%', textWrap: 'balance',
			WebkitTextStroke: `3px ${theme.ink}`, paintOrder: 'stroke fill',
		}).appendTo($screen);
		const $row = $('<div>').css({ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: '18px', width: 2 * 120 + 18 + 'px' }).appendTo($screen);   // (over three lines: two, two, one)
		let picked = false;
		for (let n = 2; n <= 6; n++) {
			$('<button>').attr('count', n).text(n).css({
				width: '120px', height: '120px', borderRadius: '50%', boxSizing: 'border-box', ...button(TYPE.colours.gold, 66),
				display: 'flex', alignItems: 'center', justifyContent: 'center',
				fontFamily: font, fontSize: '66px', lineHeight: '1', cursor: 'pointer', padding: 0,
				transform: 'scale(0)', transition: `transform 0.4s cubic-bezier(.2,1.6,.4,1) ${0.35 + (n - 2) * 0.08}s`,
			}).appendTo($row)
				.on('click', function () {
					if (picked) return;
					picked = true;
					const count = parseInt($(this).attr('count'), 10);
					self.fx('pick');
					press(this);   // (tapped: the standard colour shift)
					// 7. the barriers swing in, the view rushes into the box, then the sting
					stage.timeout(function () {
						// (swinging inwards, into the box, in its perspective)
						$gl.css({ transform: `translateZ(${-G.depth / 2}px) rotateY(78deg)` });
						$gr.css({ transform: `translateZ(${-G.depth / 2}px) rotateY(-78deg)` });
						self.fx('whooshLong', 0.6);
					}, PRESS.hold * 1000);
					// (as the barriers swing, the screens all fade to black; as the view
					// rushes in, everything goes to black; then, out of the black, the sting)
					stage.timeout(function () {
						$pick.find('video.virtual').css({ transition: `filter ${F.swing + 0.2}s ease-in`, filter: 'brightness(0)' });
					}, PRESS.hold * 1000);
					stage.timeout(function () {
						$front.css({ transition: `transform ${F.rush}s cubic-bezier(.6,0,.9,.4)`, transform: 'scale(4.5)' });
						$black.css({ transition: `opacity ${F.rush}s ease-in`, opacity: 1 });
					}, (PRESS.hold + F.swing) * 1000);
					stage.timeout(function () {
						$pick.remove();
						fn(count);
					}, (PRESS.hold + F.swing + F.rush + F.dark) * 1000);
				});
		}
		// QUICK PLAY: two players, straight into the game's 'play' beat (no sting,
		// title, clock intro, visors or tutorial), for trying a game in a hurry.
		// On the panel beside the screen, over the card reader's chevrons.
		const QUICK = { players: 2, colour: '#3cdc7a', w: 150, h: 92, gap: 30 };   // (compact: its words over two lines, the user asked)
		const qx = P.x + F.screen.inset + sw + QUICK.gap, qy = P.y + K.top + 24;
		const $quick = $('<button>').attr('quickplay', '').html('QUICK<br>PLAY ▶').css({
			position: 'absolute', left: qx + 'px', top: qy + 'px', width: QUICK.w + 'px', height: QUICK.h + 'px', zIndex: 4,
			padding: 0, borderRadius: '28px', boxSizing: 'border-box', ...button(QUICK.colour, 28),
			fontFamily: font, fontSize: '28px', lineHeight: '1.1', cursor: 'pointer', whiteSpace: 'nowrap',
			transform: 'scale(0)', transition: `transform 0.4s cubic-bezier(.2,1.6,.4,1) 0.8s`,
		}).appendTo($front)
			.on('click', function () {
				if (picked) return;
				picked = true;
				self.fx('pick');
				press(this);
				stage.timeout(function () {
					$pick.remove();
					fn(QUICK.players);
					// (after the game's own start, which may itself wait a tick)
					stage.timeout(function () { if (beats.some((b) => b.id === 'play')) self.go('play'); }, 0);
				}, PRESS.hold * 1000);
			});
		$('<div>').html(QUICK.players + ' PLAYERS<br>STRAIGHT IN').css({ position: 'absolute', left: qx + 'px', top: qy + QUICK.h + 10 + 'px', width: QUICK.w + 'px', textAlign: 'center', fontSize: '18px', lineHeight: '1.2', letterSpacing: '1px', color: 'rgba(255,255,255,0.75)', zIndex: 4 }).appendTo($front);
		const $black = $('<div>').css({ position: 'absolute', inset: 0, background: '#000', opacity: 0, pointerEvents: 'none', zIndex: 10 }).appendTo($pick);   // (the fade to black, into the sting)
		// in: it all fades up, the counts pop in on the screen
		stage.timeout(function () {
			$pick.css({ opacity: 1 });
			$row.children().css({ transform: 'scale(1)' });
			$quick.css({ transform: 'scale(1)' });
		}, 30);
		stage.timeout(releaseLoading, 560);   // (faded in: the launcher's black can go)
		return $pick;
	};

	/* ---------- the corner clock ---------- */

	const clock = { left: SECONDS, label: '', shown: false, said: Infinity, running: false, delay: -1, started: false, ran: 0 };
	const mmss = (s) => { s = Math.max(0, Math.ceil(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
	self.mmss = mmss;

	self.setClock = function (left, label = '') {
		clock.left = left;
		clock.label = label;
	};
	self.label = function (text) {
		clock.label = text || '';
	};
	self.timeLeft = () => clock.left;
	self.clockStarted = () => clock.running || clock.ran > 0;   // (counting down, or has been)
	self.setTimeLeft = function (left) {
		clock.left = left;
		clock.said = Math.ceil(left);
	};

	function startClock(after) {
		clock.shown = true;
		clock.started = true;
		clock.ran = 0;
		if (after > 0) clock.delay = after;
		else clock.running = true;
	}

	// The clock runs itself: through the intros and the rounds, to TIME!.
	function stepClock(dt) {
		if (clock.held) return;
		if (clock.delay > 0) {
			clock.delay -= dt;
			if (clock.delay <= 0) clock.running = true;
		}
		if (!clock.running) return;
		clock.left = Math.max(0, clock.left - dt);
		// its first few seconds tick out loud, fading to nothing
		const ran = clock.ran;
		clock.ran += dt;
		// (a tick each time the seconds go over, the first at 9:59)
		for (let s = 1; s <= CLOCK.startTicks; s++) if (ran < s && clock.ran >= s) self.fx('clockTick', CLOCK.tickVolume * Math.pow(1 - (s - 1) / CLOCK.startTicks, 2));
		const whole = Math.ceil(clock.left);
		if (whole <= CLOCK.final && whole < clock.said && whole > 0) self.fx('lastSeconds', 0.8);
		clock.said = whole;
		if (clock.left <= 0) {
			clock.running = false;
			if (beats.some((b) => b.id === 'timeup') && self.beat !== 'timeup') self.go('timeup');
		}
	}

	// up: how far the pill reaches up past its top (the corner clock hangs
	// from the top edge of the wall)
	// box: how much of the pill itself shows (the digits always do)
	// where the clock sits on wall n: hung from the top edge, top centre; or
	// wherever the game says (opts.clock(n) => { x, y }), a capsule standing free
	const clockAt = (n) => (typeof opts.clock === 'function' ? Object.assign({ hang: false }, opts.clock(n)) : { x: W / 2, y: CLOCK.y, hang: true });

	// side: how far the pill reaches out past its left (hung from the corner)
	const CLOCK_PAD = 0.8;   // the clock capsule's half-height, against the digits' size (room above and below them)
	function clockPill(ctx, x, y, size, left, alpha = 1, up = 0, box = 1, side = 0) {
		const urgent = left <= CLOCK.urgent;
		const pulse = urgent ? 1 + 0.06 * Math.max(0, Math.cos((left % 1) * Math.PI * 2)) : 1;
		const w = size * 3.3;
		ctx.save();
		ctx.globalAlpha *= alpha;
		ctx.translate(x, y);
		ctx.scale(pulse, pulse);
		const outline = opts.clockOutline === true ? { stroke: urgent ? '#ff3d6a' : theme.accent, lineWidth: size * 0.07 } : {};   // (only if the game asks: clockOutline: true)
		if (box > 0 && opts.clockBox !== false) {
			// the score capsules' look: black glass, sunk into the edge it hangs
			// from, a band of white (red, at the end) along that edge
			const pad = size * CLOCK_PAD;   // (half its height, round the digits)
			const x0 = -w / 2 - side, y0 = -pad - up, x1 = w / 2, y1 = pad, r = pad;
			const edge = up > 0 ? -y / pulse : y0;   // (the wall's top edge, here, when it hangs from it)
			ctx.save();
			ctx.globalAlpha *= box;
			ctx.beginPath();
			ctx.moveTo(x0 + r, y0);
			ctx.arcTo(x1, y0, x1, y1, r);
			ctx.arcTo(x1, y1, x0, y1, r);
			ctx.arcTo(x0, y1, x0, y0, r);
			ctx.arcTo(x0, y0, x1, y0, r);
			ctx.closePath();
			ctx.fillStyle = 'rgba(0,0,0,0.6)';
			ctx.fill();
			if (outline.stroke) { ctx.strokeStyle = outline.stroke; ctx.lineWidth = outline.lineWidth; ctx.stroke(); }
			ctx.clip();
			ctx.fillStyle = urgent ? TYPE.colours.red : 'white';
			ctx.fillRect(x0, y0, x1 - x0, edge - y0 + SCORE_HUD.line);
			ctx.restore();
		}
		// its digits at a step of the scale, sized with the pill by scaling,
		// in the middle of the dark part of the capsule (clear of its band:
		// along the edge it hangs from, or its own top)
		let mid = 0;
		if (box > 0 && opts.clockBox !== false) {
			const pad = size * CLOCK_PAD;
			const top = (up > 0 ? -y / pulse : -pad - up) + SCORE_HUD.line;
			mid = (top + pad) / 2 * Math.min(1, box);   // (easing there as the capsule fades in, so the digits never jump)
		}
		const ref = self.size(CLOCK.size);
		ctx.scale(size / ref, size / ref);
		self.text(ctx, mmss(left), 0, mid * ref / size + ref * 0.04, ref, { fill: urgent ? TYPE.colours.red : TYPE.colours.white, font: CLOCK_FONT });
		ctx.restore();
	}

	function drawClock(ctx) {
		const left = clock.left;
		self.onWalls(ctx, function (c, n) {
			// hung from the top edge (or standing free); its pill fades in round the digits once they've docked
			const box = clock.shownAt === undefined ? 1 : clamp((showTime - clock.shownAt) / 0.25, 0, 1);
			const at = clockAt(n);
			clockPill(c, at.x, at.y, CLOCK.size, left, 1, at.hang ? at.y + 20 : 0, box);
			// the last ten seconds loom, big and solid, over every wall
			if (left > 0 && left <= CLOCK.final) {
				const k = 1 - (left % 1 || 1);
				// (the display size, blown up and pulsing: a backdrop more than text)
				c.save();
				c.translate(W / 2, 520);
				c.scale(1.4 * (1 + 0.25 * (1 - k)), 1.4 * (1 + 0.25 * (1 - k)));
				self.text(c, String(Math.ceil(left)), 0, 0, 220, { fill: TYPE.colours.red });
				c.restore();
			}
		});
	}

	/* ---------- the replay recorder ---------- */

	let track = [];
	let marks = [];
	let nextSample = 0;
	self.record = function (t, positions) {
		if (t < nextSample) return;
		nextSample = t + REPLAY.sample;
		track.push({ t, p: positions.map((p) => (p && p.px !== undefined ? [clamp(p.px, 0, 1), clamp(p.pz === undefined ? 0.5 : p.pz, 0, 1)] : null)) });
	};
	self.mark = function (t) {
		marks.push(t);
	};

	// Plausible wandering for when nothing was recorded (a test that skipped play).
	function fakeTrack(n) {
		const out = [];
		const r = seeded('replay' + n);
		const ph = [];
		for (let i = 0; i < n; i++) ph.push([r() * 6, r() * 6, r() * 6, r() * 6, 0.05 + r() * 0.04, 0.03 + r() * 0.04]);
		for (let t = 0; t <= SECONDS; t += REPLAY.sample) {
			out.push({ t, p: ph.map(([a, b, c, d, f, g], i) => [
				clamp(0.5 + 0.34 * Math.sin(t * f + a) + 0.1 * Math.sin(t * f * 3.1 + b) + (i - (n - 1) / 2) * 0.08, 0.04, 0.96),
				clamp(0.45 + 0.3 * Math.sin(t * g + c) + 0.12 * Math.sin(t * g * 2.7 + d), 0.04, 0.96),
			]) });
		}
		return out;
	}

	/* ---------- avatars ---------- */

	function avatar(ctx, n, x, y, scale, pose, alpha = 1) {
		ctx.save();
		ctx.globalAlpha *= alpha;
		if (opts.drawAvatar) opts.drawAvatar(ctx, n, x, y, scale, pose);
		else {
			art.roundRect(ctx, x - 22 * scale, y - 70 * scale, 44 * scale, 70 * scale, 18 * scale, { fill: colour(n) });
			art.circle(ctx, x, y - 92 * scale, 26 * scale, { fill: colour(n) });
		}
		ctx.restore();
	}

	// A row of players across a wall, centred.
	function rowX(i, n) {
		const gap = Math.min(250, 1400 / Math.max(1, n));
		return W / 2 + (i - (n - 1) / 2) * gap;
	}

	/* ---------- the generic beats ---------- */

	function extend(base, extra) {
		if (!extra) return base;
		const b = Object.assign({}, base);
		for (const k of ['enter', 'update', 'draw']) {
			if (!extra[k]) continue;
			const a = base[k];
			const e = extra[k];
			b[k] = a ? function (...args) { a(...args); e(...args); } : e;
		}
		for (const k of ['length', 'world', 'done', 'id']) if (extra[k] !== undefined) b[k] = extra[k];
		return b;
	}

	const beatsLib = self.beats = {};

	// The title drop: the room goes dark under a rushing build, then the
	// game's title glides in on every wall, a line at a time: the top line
	// from the top left, the next from the bottom right (and so on,
	// alternately), each easing gently into place; a soft boom as the last
	// settles (no flash), then the START button fading in (or a hold, and
	// out). lines: [{ text, fill, glow }]. Never a byline under it.
	// The sting: the In Gamebox logo animation (made for a four-walled box: its
	// first three walls on ours), with its sound; then on. sting.webm carries its
	// own transparency: solid black to begin with (the opening swooshes over
	// black, covering the game), and from the logo's last moment on, the black is
	// see-through, so the game shows as it ends. Where VP9 with alpha can't play,
	// the plain sting.mp4, its black keyed out all through by a screen blend.
	const STING = { src: 'assets/shared/sting.webm', fallback: 'assets/shared/sting.mp4', walls: 4, aspect: 6, most: 6, lead: 1.0 };   // the video, made for four walls, its width to its height; on regardless after this long (if it can't play); how long before its end the title starts under it (it plays on to its end, no fade)
	beatsLib.sting = function (extra) {
		let $video = null, ended = false, $cover = null;
		const uncover = () => { if ($cover) { $cover.remove(); $cover = null; } releaseLoading(); };
		// (the title starts under it for its last second: it's let go of, plays
		// out to its end, no fade, and goes)
		const letGo = function () {
			if (!$video) return;
			const $v = $video;
			$video = null;
			const v = $v.find('video')[0];
			const gone = () => { v.pause(); $v.remove(); };
			if (!v || v.ended || !v.duration) return gone();
			$(v).on('ended error', gone);
			stage.timeout(gone, (v.duration - v.currentTime) * 1000 + 300);   // (in case it never says it's ended)
		};
		return extend({
			id: 'sting',
			length: STING.most,
			done: () => ended,
			enter() {
				ended = false;
				self.blackout = INTRO_DIM;
				if ($video) { $video.find('video')[0].pause(); $video.remove(); }
				// (it's made for a four-walled box: shown so its first three walls fill
				// ours, wall for wall, and its fourth runs off past our right wall)
				// (Chrome plays VP9 with its alpha; Safari would play the WebM but drop the alpha)
				const alpha = !!document.createElement('video').canPlayType('video/webm; codecs="vp9"') && !/^((?!chrome|android).)*safari/i.test(navigator.userAgent);
				$video = $('<div>').css({
					position: 'absolute', left: 0, top: 0, width: 3 * W + 'px', height: H + 'px', overflow: 'hidden', zIndex: 25, pointerEvents: 'none', opacity: 1,
					mixBlendMode: alpha ? 'normal' : 'screen',   // (the mp4: its black keyed out all through, the game's scene, dimmed, showing through)
				}).appendTo(stage.$ui);
				// (black over the walls until the video's first frame is showing: till then the
				// video draws nothing, and the game's scene would flash through)
				if ($cover) $cover.remove();
				$cover = $('<div>').css({ position: 'absolute', left: 0, top: 0, width: 3 * W + 'px', height: H + 'px', background: '#000', zIndex: 25, pointerEvents: 'none' }).appendTo(stage.$ui);
				stage.timeout(uncover, STING.most * 1000);   // (if it never plays)
				const vh = STING.walls * W / STING.aspect;
				const $v = $('<video playsinline preload="auto">').attr('src', alpha ? STING.src : STING.fallback).css({
					position: 'absolute', left: 0, top: (H - vh) / 2 + 'px', width: STING.walls * W + 'px', height: vh + 'px',
				}).appendTo($video).on('ended error', () => { ended = true; uncover(); });
				$v.one('playing', () => (window.requestAnimationFrame || setTimeout)(() => uncover()));   // (a frame after it starts: the first picture is up)
				$v[0].play().catch(() => { ended = true; uncover(); });
			},
			update() {
				self.blackout = INTRO_DIM;
				const v = $video && $video.find('video')[0];
				if (v && v.duration && v.currentTime >= v.duration - STING.lead) ended = true;   // (on to the title while it fades)
			},
			exit() { uncover(); letGo(); },   // (skipped before it played: no black left behind)
		}, extra);
	};

	// The logo, white, with an ink outline round it (made once, when it's loaded)
	let logoDone = null;
	function outlinedLogo() {
		if (logoDone) return logoDone;
		const img = IGB.image(TITLE.logo.src);
		if (!img.complete || !img.naturalWidth) return null;
		const L = TITLE.logo, w = L.w, h = Math.round(w * img.naturalHeight / img.naturalWidth), r = L.outline;
		const ink = document.createElement('canvas').getContext('2d');
		ink.canvas.width = w; ink.canvas.height = h;
		ink.drawImage(img, 0, 0, w, h);
		ink.globalCompositeOperation = 'source-in';
		ink.fillStyle = TYPE.colours.ink;
		ink.fillRect(0, 0, w, h);
		const out = document.createElement('canvas').getContext('2d');
		out.canvas.width = w + 2 * r + 4; out.canvas.height = h + 2 * r + 4;
		if (r > 0) for (let a = 0; a < 24; a++) out.drawImage(ink.canvas, r + 2 + Math.cos(a / 24 * Math.PI * 2) * r, r + 2 + Math.sin(a / 24 * Math.PI * 2) * r);
		out.drawImage(img, r + 2, r + 2, w, h);
		return (logoDone = { canvas: out.canvas, h });
	}

	// The tutorial's step pips: one per step, in a row, centred on x; the
	// steps done and the one under way yellow (that one bigger), the ones to
	// come a dim yellow; outlined and dropped like the words (solid, so a dim
	// pip isn't see-through). show.pips(c, n, i, done, x, y).
	const PIPS = { gap: 50, r: [9, 13], ring: 5, on: '#ffd23f', off: '#7d6a2c' };
	self.pips = function (c, n, i, done, x, y) {
		for (let k = 0; k < n; k++) {
			const px = x + (k - (n - 1) / 2) * PIPS.gap;
			const r = k === i ? PIPS.r[1] : PIPS.r[0];
			art.circle(c, px, y + 7, r + PIPS.ring, { fill: 'rgba(0,0,0,0.55)' });   // (the drop)
			art.circle(c, px, y, r + PIPS.ring, { fill: TYPE.colours.ink });          // (the outline)
			art.circle(c, px, y, r, { fill: k < i || k === i ? PIPS.on : PIPS.off });
		}
	};

	// The standard tutorial ('controls'): the game's moves, one step at a
	// time, each caption slammed over every wall in yellow with the step pips
	// over it; a step moves on once everyone's done it (after its minimum
	// time: it turns green, NICE!) or when its time runs out. extra.steps:
	// [{ caption, min, max, did() }]; extra.y: where the caption sits (the pips
	// 100 above it); extra.enterStep(i): set a step up. SKIP TUTORIAL shows
	// through it, as standard.
	const TUT = { nice: 1.2, y: 255 };   // (the caption, with the pips 85 above it: the block under the clock)
	beatsLib.tutorial = function (extra) {
		const steps = extra.steps;
		const tut = { i: 0, age: 0, done: false, doneAge: 0 };
		const enterStep = function (i) {
			Object.assign(tut, { i, age: 0, done: false, doneAge: 0 });
			if (steps[i]) { self.fx('stepIn'); if (extra.enterStep) extra.enterStep(i); }
		};
		self.tutorialStep = () => ({ i: tut.i, done: tut.done, step: steps[tut.i] && steps[tut.i].id });
		return extend({
			id: 'controls',
			length: steps.reduce((a, st) => a + st.max + TUT.nice, 0),   // (a safety net: each step has its own limit)
			done: () => tut.i >= steps.length,
			enter() { enterStep(0); },
			update(dt) {
				const st = steps[tut.i];
				if (!st) return;
				tut.age += dt;
				if (!tut.done && tut.age >= st.min && st.did()) { tut.done = true; self.fx('pick', 0.8); }
				if (tut.done) tut.doneAge += dt;
				if ((tut.done && tut.doneAge >= TUT.nice) || tut.age >= st.max) enterStep(tut.i + 1);
			},
			draw(ctx) {
				const st = steps[tut.i];
				if (!st) return;
				const y = extra.y || TUT.y;
				self.onWalls(ctx, function (c) {
					self.pips(c, steps.length, tut.i, tut.done, W / 2, y - 85);
					self.slam(c, st.caption, W / 2, y, st.caption.length > 26 ? 66 : 80, tut.age, { fill: tut.done ? '#3cdc7a' : '#ffd23f' });
				});
			},
		}, Object.assign({}, extra, { steps: undefined, y: undefined, enterStep: undefined }));
	};

	beatsLib.titleDrop = function (extra) {
		const T = TITLE;
		// (its lines: as given, or the game's title in the manifest, which the end screen's carousel uses too)
		const listed = IGB.find && opts.id ? IGB.find(opts.id) : null;
		const lines = (extra && extra.lines) || (listed && listed.title && listed.title.lines) || [{ text: (opts.title || opts.id || '').toUpperCase() }];
		for (const line of lines) if (line.font && document.fonts) document.fonts.load(`100px "${line.font}"`).catch(() => {});   // (its own lettering, fetched now)
		// the logo, the title and the button all fly in together, from a little way off,
		// as the sting fades out over them; when each line sets off, and when they've landed
		const sets = lines.map(() => 0);
		const lastLand = T.in;
		// (flying in from far off: tiny, rushing up past full size and settling
		// back to it, a back ease, as something coming in from a distance would
		// look; fading in over its first quarter)
		const backOut = (x) => { const c1 = T.back, c3 = c1 + 1; return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2); };
		const flyScale = (bt) => { const k = backOut(clamp(bt / T.in, 0, 1)); return k <= 1 ? 1 / lerp(1 / T.far, 1, k) : k; };
		const flyAlpha = (bt) => clamp(bt / T.in * 4, 0, 1);

		// By default the title holds, raised, over a big START button that pops
		// in once it's landed, and fades out once START is pressed (start:
		// false: it plays through and moves on by itself)
		const start = !(extra && extra.start === false);   // (by default it waits for START)
		let startedAt = -1;
		let $start = null, $count = null, shownAt = 0;
		let now = 0;   // (the beat's time, for the button's click)
		const length = start ? Infinity : lastLand + T.hold + T.out;
		const outAt = () => (start ? (startedAt < 0 ? Infinity : startedAt) : length - T.out);
		const dropStart = () => { if ($start) { const $b = $start; $start = null; $b.css({ transition: 'opacity 0.4s', opacity: 0, pointerEvents: 'none' }); stage.timeout(() => $b.remove(), 400); } };
		return extend({
			id: 'title',
			length,
			done: (bt) => start && startedAt >= 0 && bt > startedAt + T.out,
			enter() {
				self.blackout = 0;
				self.play('drama');
				startedAt = -1;
			},
			exit() { dropStart(); },
			update(dt, bt) {
				self.blackout = Math.min(INTRO_DIM, bt / T.dark * INTRO_DIM);   // the game's scene still showing behind
				now = bt;
				// TAP THE WALL TO START, low on the front wall
				if (start && !$start && startedAt < 0) {   // (straight away, flying in with the rest)
					shownAt = bt;
					// (its icon, snug in its right end as the pause menu's rows have theirs: a
					// countdown in a circle, the seconds left in it and a ring running down;
					// at nought it presses itself)
					const D = Math.round(T.startSize * 1.25);
					const gold = TYPE.colours.gold;
					$count = $(`<svg viewBox="0 0 100 100" width="${D}" height="${D}" style="display:block;flex:none">`
						+ `<circle cx="50" cy="50" r="44" fill="none" stroke="${gold}" stroke-opacity="0.25" stroke-width="10"/>`
						+ `<circle class="ring" cx="50" cy="50" r="44" fill="none" stroke="${gold}" stroke-width="10" stroke-linecap="round" pathLength="100" stroke-dasharray="100 100" transform="rotate(-90 50 50)"/>`
						+ `<text class="secs" x="50" y="52" text-anchor="middle" dominant-baseline="middle" font-family="${CLOCK_FONT}, monospace" font-size="52" fill="${gold}">${TITLE.auto}</text></svg>`);
					// (a whole prompt, not a button: TAP THE WALL TO START, its countdown
					// beside it; a tap anywhere on the walls starts the game)
					$start = $('<div start>').append($('<span>').text('TAP THE WALL TO START').css({ whiteSpace: 'nowrap' })).append($count).css({
						position: 'absolute', left: (W + W / 2) + 'px', top: T.startY + 'px', transform: `translate(-50%, -50%) scale(${T.far})`, opacity: 0,
						display: 'flex', alignItems: 'center', gap: '26px', pointerEvents: 'none', zIndex: 5,
						fontFamily: `"${FONT}", sans-serif`, fontSize: T.startSize + 'px', lineHeight: 1, letterSpacing: '2px', color: gold,
						WebkitTextStroke: `${Math.round(T.startSize * 0.1)}px ${TYPE.colours.ink}`, paintOrder: 'stroke fill', textShadow: `0 ${Math.round(T.startSize * 0.09)}px 0 rgba(0,0,0,0.55)`,
						transition: 'none',   // (it flies in frame by frame, in step with the logo and title)
					}).appendTo(stage.$ui).on('start', function () {
						if (startedAt >= 0) return;   // (once)
						self.fx('pick');
						startedAt = now;
						// (tapped: it flashes white, then goes)
						$(this).css({ color: 'white' });
						$(this).find('circle, text').attr({ stroke: 'white' }).filter('text').attr({ fill: 'white' });
						const $b = $(this);
						stage.timeout(() => { if ($start === $b) dropStart(); }, 250);
					});
					// (any tap on the walls, while it's up)
					const wallTap = (e) => { if ($start && startedAt < 0 && !e.target.closest('button')) $start.trigger('start'); };
					stage.$el[0].addEventListener('pointerdown', wallTap, true);
					stage.own(() => stage.$el[0].removeEventListener('pointerdown', wallTap, true));
				}
				// flying in, as the logo and title do
				if ($start && startedAt < 0 && bt <= T.in + 0.1) {
					$start.css({ opacity: flyAlpha(bt), transform: `translate(-50%, -50%) scale(${flyScale(bt)})` });
				}
				// counting down; at nought it presses itself
				if ($start && $count && startedAt < 0) {
					const left = Math.max(0, TITLE.auto - (bt - shownAt));
					$count.find('.secs').text(Math.ceil(left));
					$count.find('.ring').attr('stroke-dasharray', `${(left / TITLE.auto) * 100} 100`);
					if (left <= 0) $start.trigger('start');
				}
			},
			draw(ctx, bt) {
				const fade = 1 - between(bt, outAt(), outAt() + T.out);
				const n = lines.length;
				const logo = outlinedLogo();
				self.onWalls(ctx, function (c) {
					// the Immersive Gamebox logo, in white along the top, on a soft dark glow, tilted and gently floating
					if (logo) {
						const L = TITLE.logo;
						const t = showTime;
						c.save();
						c.globalAlpha *= fade * flyAlpha(bt);
						c.translate(W / 2, L.top + logo.h / 2 + Math.sin(t * L.bob[1]) * L.bob[0]);
						c.scale(flyScale(bt), flyScale(bt));
						c.rotate(L.tilt + Math.sin(t * L.sway[1]) * L.sway[0]);
						// a soft dark glow behind it, setting it apart from the scene
						c.save();
						c.scale(1, L.shade.squash);
						const R = L.w * L.shade.size;
						const g = c.createRadialGradient(0, 0, 0, 0, 0, R);
						g.addColorStop(0, `rgba(6,0,20,${L.shade.alpha})`);
						g.addColorStop(0.55, `rgba(6,0,20,${L.shade.alpha * 0.55})`);
						g.addColorStop(1, 'rgba(6,0,20,0)');
						c.fillStyle = g;
						c.fillRect(-R, -R, 2 * R, 2 * R);
						c.restore();
						c.drawImage(logo.canvas, -logo.canvas.width / 2, -logo.canvas.height / 2);
						c.restore();
					}
					// each line at its full size (line.scale: bigger or smaller than the rest), shrunk
					// (exactly, not by steps) only as far as it must to fit in 70% of a wall; stacked
					// line.gap of its size below the one before (1.05 by default), the whole stack centred
					const sizes = lines.map(function (line) {
						const full = T.size * (n > 1 ? 0.85 : 1) * (line.scale || 1);
						const wide = measure(c, line.text, full, line.font);   // (a line can have its own lettering: line.font)
						return wide > W * T.fit ? full * W * T.fit / wide : full;
					});
					const steps = sizes.map((sz, li) => (li ? (sizes[li - 1] + sz) / 2 * (lines[li].gap || 1.05) : 0));
					const ys = steps.map((_, li) => steps.slice(0, li + 1).reduce((a, b) => a + b, 0));
					const mid = (ys[0] + ys[n - 1]) / 2;
					lines.forEach(function (line, li) {
						const size = sizes[li];
						const y = (start ? T.raised : 470) + ys[li] - mid;
						// flying in from a little way off, with the logo and the button
						c.save();
						c.translate(W / 2, y);
						c.scale(flyScale(bt), flyScale(bt));
						const look = { fill: line.fill || 'white', glow: line.glow || theme.accent, alpha: fade * flyAlpha(bt), exact: true, font: line.font };
						if (line.parts) {
							// (line.parts: one line in a few pieces, each its own fill and glow, set
							// tight together as a single word: [{ text, fill, glow }], their texts
							// making up line.text)
							const widths = line.parts.map((pt) => measure(c, pt.text, size, line.font));
							let x = -widths.reduce((a, b) => a + b, 0) / 2;
							line.parts.forEach(function (pt, k) {
								self.text(c, pt.text, x + widths[k] / 2, 0, size, Object.assign({}, look, { fill: pt.fill || look.fill, glow: pt.glow || look.glow }));
								x += widths[k];
							});
						} else if (!line.rainbow) self.text(c, line.text, 0, 0, size, look);
						else {
							// (line.rainbow: a letter at a time, each in the next player's colour, glowing in it)
							const chars = Array.from(line.text);
							const widths = chars.map((ch) => measure(c, ch, size, line.font));
							let x = -widths.reduce((a, b) => a + b, 0) / 2;
							chars.forEach(function (ch, k) {
								const col = colour(k % PLAYER_COLORS.length);
								self.text(c, ch, x + widths[k] / 2, 0, size, Object.assign({}, look, { fill: col, glow: col }));
								x += widths[k];
							});
						}
						c.restore();
					});
				});
			},
		}, Object.assign({}, extra, { lines: undefined, start: undefined }));
	};

	// The clock reveal, a piece at a time out of the dark: the dial, its
	// ticks charging round, and the words slamming into place inside it while
	// it lights up: YOU HAVE, the clock at 10:00, MINUTES. The clock starts
	// counting down (and ticking) there in the dial, then flies up to its
	// place at the top of every wall.
	beatsLib.clockIntro = function (extra) {
		const C = CLOCK_INTRO;
		const minutes = SECONDS >= 60;
		const unit = minutes ? (Math.round(SECONDS / 60) === 1 ? 'MINUTE' : 'MINUTES') : 'SECONDS';
		// all three lines in one style (only their sizes differ)
		const look = (extra) => Object.assign({ fill: 'white', glow: theme.accent }, extra);
		return extend({
			id: 'clock',
			length: C.length,
			enter() {
				clock.shown = false;
				clock.running = false;
				clock.started = false;
				clock.shownAt = undefined;
				clock.left = SECONDS;
				self.blackout = INTRO_DIM;
			},
			update(dt, bt) {
				// each word lands with a hit and a shake; the 10 with a boom (no drums)
				if (self.cue(C.dial)) self.fx('dialCharge', 0.8, 1, C.charge[1] - C.charge[0]);
				if (self.cue(C.youHave + C.slam)) { self.fx('wordSlam'); self.shake = 0.45; }
				if (self.cue(C.number + 0.26)) { self.fx('timeSlam'); self.shake = 0.8; self.flash = 0.5; }
				if (self.cue(C.unit + C.slam)) { self.fx('wordSlam', 1, 0.85); self.shake = 0.9; self.flash = 0.4; }
				// the 10:00 in the dial starts counting down (and ticking), then flies up
				// to its place; the corner clock takes over once it lands
				if (self.cue(C.count)) { startClock(0); clock.shown = false; }   // counting (and ticking) in the dial
				if (self.cue(C.settle[0])) self.fx('clockFly');
				if (bt > C.settle[0]) self.blackout = INTRO_DIM * (1 - between(bt, C.settle[0], C.settle[1] + 0.3));
				if (self.cue(C.settle[1])) { clock.shown = true; clock.shownAt = showTime; self.fx('clockDock'); }
			},
			draw(ctx, bt) {
				if (bt >= C.settle[1]) return;
				const fly = ease(between(bt, C.settle[0], C.settle[1]));
				const fade = 1 - between(bt, C.settle[0], C.settle[0] + 0.4);
				self.onWalls(ctx, function (c, n) {
					const cx = W / 2;
					const dock = clockAt(n);
					// 1. the dial, its ticks lighting round one by one
					const charged = between(bt, C.charge[0], C.charge[1]);
					if (bt > C.dial) {
						const grow = easeOut((bt - C.dial) / 0.35);
						for (let i = 0; i < 60; i++) {
							const a = i / 60 * Math.PI * 2 - Math.PI / 2;
							const on = i / 60 < charged;
							const r0 = (i % 5 ? 0.9 : 0.83) * C.radius * grow;
							const r1 = C.radius * grow;
							c.save();
							c.globalAlpha = fade * (on ? 1 : 0.22) * clamp((bt - C.dial) * 4, 0, 1);
							c.strokeStyle = on ? (i % 5 ? C.ticks[0] : C.ticks[1]) : 'white';
							c.lineWidth = i % 5 ? 8 : 14;
							c.lineCap = 'round';
							c.beginPath();
							c.moveTo(cx + Math.cos(a) * r0, C.y + Math.sin(a) * r0);
							c.lineTo(cx + Math.cos(a) * r1, C.y + Math.sin(a) * r1);
							c.stroke();
							c.restore();
						}
					}
					// 2. YOU HAVE, inside the dial just above the 10
					self.slam(c, 'YOU HAVE', cx, C.y - C.text * C.gap, C.words[0], bt - C.youHave, look({ alpha: fade, fit: C.text * 1.45, dur: C.slam, from: 3.2 }));
					// 3. the 10, in the dial; it becomes the clock and flies up to its corner
					if (bt > C.number) {
						const age = bt - C.number;
						const s = age < 0.26 ? lerp(2.4, 0.9, (age / 0.26) ** 2) : 0.9 + 0.1 * easeOut((age - 0.26) / 0.18);
						const cy = lerp(C.y, dock.y, fly);
						c.save();
						c.translate(lerp(cx, dock.x, fly), cy);
						c.scale(s, s);
						c.globalAlpha = clamp(age / 0.15, 0, 1);
						// the clock's size is a step of the scale that fits 10:00 (its widest), so it
						// keeps its size as it counts; it flies up shrinking (by scaling) to the corner
						// clock's digits, where the corner clock takes over, its pill then appearing
						const ts = self.fitSize(c, mmss(SECONDS), C.size, C.text * 1.62);
						const k = lerp(1, CLOCK.size / ts, fly);
						c.scale(k, k);
						self.text(c, mmss(clock.left), 0, ts * 0.04, ts, Object.assign(look({ fit: 99999 }), { font: CLOCK_FONT }));
						c.restore();
					}
					// 4. MINUTES, just under the 10
					self.slam(c, unit, cx, C.y + C.text * C.gap * 1.03, C.words[1], bt - C.unit, look({ alpha: fade, fit: C.text * 1.4, dur: C.slam, from: 3.2 }));
				});
			},
		}, extra);
	};

	// The visor check, straight after the clock: the visors to put on (one
	// colour per player, in player order), then everyone into the middle of
	// the room for a wiggle, each visor ticked off as it's seen there. A
	// visor beyond the squad that's moving about is flagged, with what to
	// swap it for. The clock keeps running. Visor n is tracker slot
	// n (IGB.players.list); it's in play when it moves.
	beatsLib.visors = function (extra) {
		visorDraw = visor;   // (the wrong-visor flag, anywhere in the game, draws visors this way too)
		const V = VISORS;
		let visorScratch = null;   // (up here: the drawing helpers below sit after the beat's return, so a let down there would never be set up)
		let motion = [];      // per slot: averaged movement
		let last = [];        // per slot: the last position seen
		let held = [];        // per slot: seconds wiggled in the zone
		let ticked = [];      // per slot: when it was ticked off (or undefined)
		let bend = [];        // per slot, per wall: their worm's lean as that wall sees it, sprung ({ a: radians, v: its speed, vx: their speed across, px: where they were across })
		let wrongSince = [];  // per slot: when it was first flagged
		let clearFor = 0;
		let allSetAt = -1;
		const inZone = (p) => Math.hypot(p.px - V.zone.px, p.pz - V.zone.pz) < V.zone.r;
		// a spot in the room as seen facing wall w (0 left, 1 front, 2 right):
		// x across, left to right; d how near that wall (1: against it)
		const viewOf = (w, px, pz) => (w === 0 ? { x: pz, d: 1 - px } : w === 2 ? { x: 1 - pz, d: px } : { x: px, d: pz });
		const slots = () => (IGB.players && IGB.players.list) || [];
		const wrong = () => slots().map((p, i) => i).filter((i) => i >= count() && (wornTime[i] || 0) >= V.wrong.sustain);
		const wornTime = [];   // (each spare visor's time being worn: see wornFor)
		const missing = () => Array.from({ length: count() }, (_, i) => i).filter((i) => ticked[i] === undefined);
		self.visorState = () => ({ ticked: ticked.map((t) => t !== undefined), wrong: wrong(), missing: missing(), allSet: allSetAt >= 0 });

		// Each squad visor, in its player's score capsule along the bottom (the
		// score HUD calls this, in place of the score, through the visor check):
		// turning, dim until it's ticked off, then bouncing once and lit, with a
		// gold tick.
		let visorNow = 0;
		// (w, h: the square it sits in; line: the band along its bottom. The
		// visor, peak, band and shadow, spans about 270 by 220 of its own
		// units, its middle a little below its own origin: centred, it's
		// lifted by that much)
		self.visorsSetAt = () => allSetAt;
		self.visorInCapsule = function (c, i, w, h, line, sq, size) {
			const done = ticked[i] !== undefined;
			// all set, and the capsule shrinking back: back to their score (nothing drawn here)
			if (allSetAt >= 0 && sq < 0.55) return false;
			// calibrated: a circle of their colour with a tick in it, popping in
			if (done) {
				const pop = easeOut(clamp((visorNow - ticked[i]) / 0.3, 0, 1));
				const R = Math.min(w, h - line) * 0.32 * (0.6 + 0.4 * pop) * (1 + 0.15 * Math.max(0, 1 - (visorNow - ticked[i]) / 0.35));
				c.save();
				c.translate(0, -line / 2);
				art.circle(c, 0, 0, R, { fill: colour(i) });
				c.lineWidth = R * 0.2;
				c.lineCap = 'round';
				c.lineJoin = 'round';
				c.strokeStyle = 'white';
				c.beginPath();
				c.moveTo(-R * 0.42, R * 0.02);
				c.lineTo(-R * 0.1, R * 0.34);
				c.lineTo(R * 0.46, -R * 0.3);
				c.stroke();
				c.restore();
				return true;
			}
			const bounce = done ? 1 + 0.25 * Math.max(0, 1 - (visorNow - ticked[i]) / 0.35) : visorNow > V.show ? 1 + 0.05 * Math.sin(visorNow * 6 + i) : 1;
			const k = Math.min(w * 0.8 / 270, (h - line) * 0.8 / 220) * bounce;
			c.save();
			c.translate(0, -line / 2 - 12 * k);   // (the middle of the dark part)
			c.scale(k, k);
			visor(c, colour(i), done || visorNow <= V.show ? 1 : 0.55, visorNow * (done ? 3.2 : 1.4) + i * 0.8);
			c.restore();
			return true;
		};
		return extend({
			id: 'visors',
			length: V.length,
			done: (bt) => allSetAt >= 0 && bt > allSetAt + V.allSet,
			enter() {
				motion = []; last = []; held = []; ticked = []; wrongSince = []; bend = [];
				clearFor = 0;
				allSetAt = -1;
				self.blackout = INTRO_DIM;
			},
			update(dt, bt) {
				self.blackout = INTRO_DIM;
				for (const at of V.steps) if (self.cue(at)) self.fx('stepIn', 0.6);
				const k = Math.exp(-dt / V.settle);
				slots().forEach(function (p, i) {
					if (!p || p.X === undefined) return;
					const moved = last[i] ? Math.hypot(p.X - last[i].X, p.Y - last[i].Y, p.Z - last[i].Z) : 0;
					last[i] = { X: p.X, Y: p.Y, Z: p.Z };
					motion[i] = (motion[i] || 0) * k + moved / Math.max(dt, 1e-3) * (1 - k);   // speed, raw units a second
					wornTime[i] = wornFor(p, motion[i], wornTime[i], dt);
					// their worm leans back from the way they're going, on a spring (on
					// each wall, the way it's going across that wall's view)
					bend[i] = bend[i] || [];
					for (let w = 0; w < 3; w++) {
						bend[i][w] = bend[i][w] || wormState(viewOf(w, p.px, p.pz).x);
						wormStep(bend[i][w], viewOf(w, p.px, p.pz).x, dt);
					}
					// tick off a squad visor once it's wiggled in the zone a moment
					if (bt > V.show && i < count() && ticked[i] === undefined) {
						if (inZone(p) && motion[i] > V.wiggle) held[i] = (held[i] || 0) + dt;
						if (held[i] >= V.hold) {
							ticked[i] = bt;
							self.fx('visorLock', 0.9, 1, i);
						}
					}
				});
				// a wrong visor, newly in play: the alarm
				const bad = wrong();
				for (const i of bad) if (wrongSince[i] === undefined) { wrongSince[i] = bt; self.fx('wrongVisor'); self.shake = 0.3; }
				wrongSince = wrongSince.map((t, i) => (bad.includes(i) ? t : undefined));
				clearFor = !missing().length && !bad.length ? clearFor + dt : 0;
				if (allSetAt < 0 && clearFor >= V.clear) {
					allSetAt = bt;
					self.fx('allSet');
					self.flash = 0.4;
				}
			},
			draw(ctx, bt) {
				visorNow = bt;
				const n = count();
				const bad = wrong();
				const lost = missing();
				const asking = bt > V.show;
				self.onWalls(ctx, function (c, wall) {
					const cx = W / 2;
					if (allSetAt >= 0) {
						self.slam(c, 'ALL SET!', cx, 480, 190, bt - allSetAt, { fill: theme.gold, glow: '#ff7a3d' });
						return;   // (the visors themselves are in the score capsules along the bottom)
					}
					// the instructions on one line, all yellow: the steps under way (and
					// done) bright, the ones to come dim
					const steps = [
						{ text: 'PUT ON A VISOR', done: asking, now: !asking },
						{ text: 'STAND IN THE CENTRE', now: asking },
						{ text: 'WIGGLE ABOUT', now: asking },
					];
					const GAP = '  >  ';
					const SIZE = self.fitSize(c, steps.map((s) => s.text).join(GAP), 56, W - 120);   // a step of the scale that fits
					c.save();
					c.font = `400 ${SIZE}px "${TYPE.font}", sans-serif`;
					const widths = steps.map((s) => c.measureText(s.text).width);
					const gap = c.measureText(GAP).width;
					c.restore();
					const total = widths.reduce((a, b) => a + b, 0) + gap * (steps.length - 1);
					const k = 1;
					let x = cx - total * k / 2;
					steps.forEach(function (s, i) {
						// (one after another in quick succession, each slamming into place)
						const age = bt - V.steps[i];
						if (age <= 0) return;
						if (i) {
							self.text(c, '>', x + gap * k / 2, V.stepsY, SIZE * k, { fill: TYPE.colours.gold, alpha: clamp(age * 4, 0, 1), glow: 'transparent', fit: 9999 });
							x += gap * k;
						}
						self.slam(c, s.text, x + widths[i] * k / 2, V.stepsY, SIZE * k, age, {
							fill: TYPE.colours.gold, alpha: s.now || s.done ? 1 : 0.4,
							glow: s.now ? '#ff7a3d' : 'transparent', fit: 9999,
						});
						x += widths[i] * k;
					});
					// (the squad's visors are in the score capsules along the bottom: see visorInCapsule)
					drawFloor(c, cx, 380, 770, n, bt, wall);   // (well clear of the square capsules along the bottom)
					// a wrong visor in play: its own square capsule joins the end of the
					// row along the bottom, in its colour, its visor struck through with
					// a big red cross, and the change-hats message just above it
					bad.forEach((i, j) => wrongVisor(c, i, j, n, bt, wrongSince[i], lost[0]));
				});
			},
		}, extra);

		// The squad's visors in a row, each with its colour's name; ticked
		// ones bounce and get a gold tick, the rest pulse while they're
		// awaited. Wrong visors (bad: their slots) join the end of the row,
		// struck through in red. Returns each drawn visor's x, by slot.
		function drawVisorRow(c, cx, y, n, bt, bad = []) {
			const row = Array.from({ length: n }, (_, i) => i).concat(bad);
			const gap = Math.min(250, (W - 200) / Math.max(1, row.length));
			const xs = {};
			row.forEach(function (i, k) {
				const x = cx + (k - (row.length - 1) / 2) * gap;
				xs[i] = x;
				const wrong = i >= n;
				const appear = wrong ? bt - (wrongSince[i] || 0) : bt - 0.3 - k * 0.18;
				if (appear <= 0) return;
				const pop = appear < 0.3 ? easeOut(appear / 0.3) * 1.15 : 1 + 0.15 * Math.max(0, 1 - (appear - 0.3) / 0.2);
				const done = ticked[i] !== undefined;
				const bounce = done ? 1 + 0.25 * Math.max(0, 1 - (bt - ticked[i]) / 0.35) : wrong ? 1 + 0.08 * Math.sin(bt * 12) : bt > V.show ? 1 + 0.05 * Math.sin(bt * 6 + i) : 1;
				c.save();
				c.translate(x, y);
				c.scale(pop * bounce, pop * bounce);
				visor(c, colour(i), done || wrong || bt <= V.show ? 1 : 0.55, bt * (done ? 3.2 : 1.4) + i * 0.8);   // turning; quicker once ticked
				if (wrong) {
					// struck through
					c.strokeStyle = '#ff3d6a';
					c.lineWidth = 16;
					c.lineCap = 'round';
					c.beginPath();
					c.moveTo(-80, -60);
					c.lineTo(80, 60);
					c.moveTo(80, -60);
					c.lineTo(-80, 60);
					c.stroke();
				}
				c.restore();
				self.text(c, self.nameOf(i), x, y + 108, 42, { fill: wrong ? '#ff5470' : lit(i), alpha: Math.min(1, appear * 4) });
				// locked in: rings pulse out from the visor itself, in its colour
				if (done && bt - ticked[i] < V.pulse) {
					for (const lag of [0, 0.18]) {
						const k = clamp((bt - ticked[i] - lag) / (V.pulse - 0.18), 0, 1);
						if (k <= 0 || k >= 1) continue;
						c.save();
						c.globalAlpha = 1 - k;
						c.strokeStyle = colour(i);
						c.lineWidth = 16 * (1 - k) + 2;
						c.beginPath();
						c.ellipse(x, y, 90 + 160 * easeOut(k), 60 + 100 * easeOut(k), 0, 0, Math.PI * 2);
						c.stroke();
						c.restore();
					}
				}
				if (done) self.text(c, '✓', x + 70, y - 60, 70, { fill: theme.gold, glow: theme.gold });
			});
			return xs;
		}

		// A little 3D sports visor, turned `yaw` about its upright axis and
		// seen from a touch above: a headband all the way round and a peak
		// sticking out the front, built from flat faces drawn back to front,
		// each shaded by which way it faces (the inside of the band darker).
		// (faded, it's drawn solid off to one side and laid down at its alpha in
		// one go, so its faces never show through each other as lines; its
		// scratch canvas is visorScratch, declared at the top of the beat)
		function visor(c, fill, alpha, yaw) {
			if (alpha >= 0.999) return visorSolid(c, fill, yaw);
			const B = { x: -170, y: -150, w: 340, h: 270, k: 2 };   // (its bounds, peak and shadow and all, and the resolution)
			if (!visorScratch) {
				visorScratch = document.createElement('canvas').getContext('2d');
				visorScratch.canvas.width = B.w * B.k;
				visorScratch.canvas.height = B.h * B.k;
			}
			const g = visorScratch;
			g.setTransform(1, 0, 0, 1, 0, 0);
			g.clearRect(0, 0, g.canvas.width, g.canvas.height);
			g.setTransform(B.k, 0, 0, B.k, -B.x * B.k, -B.y * B.k);
			visorSolid(g, fill, yaw);
			c.save();
			c.globalAlpha *= alpha;
			c.drawImage(g.canvas, B.x, B.y, B.w, B.h);
			c.restore();
		}
		function visorSolid(c, fill, yaw) {
			const alpha = 1;
			const R = 64;           // the headband's radius
			const BAND = 26;        // and its height
			const PEAK = 118;       // how far the peak reaches, at its tip
			const PITCH = 0.42;     // looking down on it this much
			const D = 700;          // the eye's distance, for a touch of perspective
			const N = 28;           // faces round the band
			const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(PITCH), sp = Math.sin(PITCH);
			// model space: y down, the front of the visor toward +z
			const view = function (x, y, z) {
				const x1 = x * cy + z * sy;
				const z1 = -x * sy + z * cy;
				const f = D / (D - z1 * cp);
				return { x: x1 * f, y: (y * cp + z1 * sp) * f, z: z1 };
			};
			const faces = [];
			// the band: N upright strips round a circle
			for (let i = 0; i < N; i++) {
				const a0 = i / N * Math.PI * 2;
				const a1 = (i + 1) / N * Math.PI * 2;
				const p = [[a0, -BAND / 2], [a1, -BAND / 2], [a1, BAND / 2], [a0, BAND / 2]].map(([a, y]) => view(Math.sin(a) * R, y, Math.cos(a) * R));
				// the strip's outward normal, turned the same way, says whether we see its outside
				const am = (a0 + a1) / 2;
				const nz = -Math.sin(am) * sy + Math.cos(am) * cy;
				const out = nz > -0.05;   // (facing us)
				faces.push({ p, z: p.reduce((s, q) => s + q.z, 0) / 4, shade: out ? 0.15 - 0.25 * nz : 0.55 });
			}
			// the peak: a curved sheet across the front, sloping a little down
			const M = 12;
			for (let i = 0; i < M; i++) {
				const a0 = (-0.5 + i / M) * Math.PI;
				const a1 = (-0.5 + (i + 1) / M) * Math.PI;
				const reach = (a) => R + (PEAK - R) * Math.cos(a) ** 1.5;   // longest straight ahead
				const p = [
					view(Math.sin(a0) * R, BAND / 2, Math.cos(a0) * R),
					view(Math.sin(a1) * R, BAND / 2, Math.cos(a1) * R),
					view(Math.sin(a1) * reach(a1), BAND / 2 + 14, Math.cos(a1) * reach(a1)),
					view(Math.sin(a0) * reach(a0), BAND / 2 + 14, Math.cos(a0) * reach(a0)),
				];
				faces.push({ p, z: p.reduce((s, q) => s + q.z, 0) / 4 + 2, shade: 0.05 });
			}
			faces.sort((a, b) => a.z - b.z);
			c.save();
			c.globalAlpha *= alpha;
			// its shadow on the floor
			c.fillStyle = 'rgba(0,0,0,0.3)';
			c.beginPath();
			c.ellipse(0, 70, PEAK * 0.9, 20, 0, 0, Math.PI * 2);
			c.fill();
			c.lineJoin = 'round';
			const [r, g, b] = rgbOf(fill);
			for (const face of faces) {
				c.beginPath();
				face.p.forEach((q, i) => (i ? c.lineTo(q.x, q.y) : c.moveTo(q.x, q.y)));
				c.closePath();
				// each face in its own shade, filled and edged alike (so its edge
				// only closes the seam to its neighbour: no lines drawn round it)
				const k = 1 - Math.max(0, Math.min(0.7, face.shade));
				const tone = `rgb(${Math.round(r * k)},${Math.round(g * k)},${Math.round(b * k)})`;
				c.fillStyle = tone;
				c.strokeStyle = tone;
				c.lineWidth = 1.5;
				c.fill();
				c.stroke();
			}
			c.restore();
		}

		// The room's floor, tilted back in perspective: the front wall standing
		// along its far edge, the side walls along its sides, the circle to
		// stand in, and every visor in play where it is.
		// (the room as seen facing this wall: that wall at the far edge)
		function drawFloor(c, cx, top, bottom, n, bt, wall = 1) {
			const far = V.floor.far;
			const near = V.floor.near;
			// width at depth t (0 the front wall, 1 the back of the room): even
			// steps in the room shrink toward the front, as they would to the eye
			const widthAt = (t) => 1 / lerp(1 / far, 1 / near, t);
			const at = function (px, pz) {
				const w = widthAt(1 - pz);
				return { x: cx + (px - 0.5) * w, y: top + (w - far) / (near - far) * (bottom - top), k: w / near };
			};
			const path = function (pts) {
				c.beginPath();
				pts.forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y)));
			};
			const corners = [at(0, 1), at(1, 1), at(1, 0), at(0, 0)];   // far left, far right, near right, near left
			const up = (p, k) => ({ x: p.x, y: p.y - V.floor.wall * k });
			c.save();
			// the floor, with a grid across it
			path(corners);
			c.closePath();
			c.fillStyle = 'rgba(78,28,140,0.88)';   // (the stage: purple)
			c.fill();
			// (drawn like a schematic: a thin outline, a faint line inset inside it,
			// and a fine grid within that, every fourth line a touch stronger)
			const m = V.floor.inset, lo = m, hi = 1 - m;
			const inner = (u) => lo + (hi - lo) * u;
			for (let i = 1; i < V.floor.grid; i++) {
				const g = inner(i / V.floor.grid);
				c.strokeStyle = i % 4 ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.16)';
				c.lineWidth = 1.2;
				path([at(g, lo), at(g, hi)]);
				c.stroke();
				path([at(lo, g), at(hi, g)]);
				c.stroke();
			}
			path([at(lo, hi), at(hi, hi), at(hi, lo), at(lo, lo)]);
			c.closePath();
			c.strokeStyle = 'rgba(255,255,255,0.32)';
			c.lineWidth = 1.5;
			c.stroke();
			path(corners);
			c.closePath();
			c.strokeStyle = 'rgba(255,255,255,0.85)';
			c.lineWidth = 2.5;
			c.stroke();
			// the walls: light glowing up off the floor's far and side edges,
			// fading to nothing as it rises (the wall faced, at the far edge, the brightest)
			c.save();
			// (each edge in thin slices, each fading up from its own foot, so a
			// slanting side wall fades evenly all along)
			const SLICES = 16;
			const glow = function (u0, d0, u1, d1, bright) {
				for (let k = 0; k < SLICES; k++) {
					const t0 = k / SLICES, t1 = (k + 1) / SLICES;
					const a = at(lerp(u0, u1, t0), lerp(d0, d1, t0));
					const b = at(lerp(u0, u1, t1), lerp(d0, d1, t1));
					const ha = V.floor.wall * a.k, hb = V.floor.wall * b.k;
					const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
					const g = c.createLinearGradient(mid.x, mid.y, mid.x, mid.y - (ha + hb) / 2);
					g.addColorStop(0, `rgba(200,140,255,${0.8 * bright})`);   // (the walls glowing purple)
					g.addColorStop(0.25, `rgba(170,100,255,${0.38 * bright})`);
					g.addColorStop(1, 'rgba(140,70,255,0)');
					c.beginPath();
					c.moveTo(a.x, a.y);
					c.lineTo(b.x + 0.5, b.y);
					c.lineTo(b.x + 0.5, b.y - hb);
					c.lineTo(a.x, a.y - ha);
					c.closePath();
					c.fillStyle = g;
					c.fill();
				}
			};
			glow(0, 1, 1, 1, 1);       // the wall faced: the far edge
			glow(0, 0, 0, 1, 0.7);     // the side walls
			glow(1, 0, 1, 1, 0.7);
			c.restore();
			// the circle, pulsing, lying on the floor
			const r = V.zone.r;   // (steady: no pulse)
			const ring = [];
			for (let a = 0; a <= 48; a++) ring.push(at(V.zone.px + Math.cos(a / 48 * Math.PI * 2) * r, V.zone.pz + Math.sin(a / 48 * Math.PI * 2) * r));
			path(ring);
			c.fillStyle = 'rgba(255,210,63,0.12)';
			c.fill();
			c.setLineDash([18, 10]);
			c.lineDashOffset = -bt * 30;
			c.strokeStyle = theme.gold;
			c.lineWidth = 7;
			c.stroke();
			c.restore();
			const label = up({ x: cx, y: top }, far / near * 0.5);
			self.text(c, ['LEFT WALL', 'FRONT', 'RIGHT WALL'][wall], label.x, label.y, 26, { fill: '#c792ff', exact: true, plain: true });   // (the wall's name, the walls' purple, plain)
			// everyone in play, a worm each, far ones smaller (and drawn first)
			const shown = slots().map((p, i) => ({ p, i })).filter(({ p, i }) => p && p.px !== undefined && (i < count() ? motion[i] > V.moving || ticked[i] !== undefined : (wornTime[i] || 0) >= V.wrong.sustain));   // (a spare visor only once it's clearly being worn: not one swaying on its hook)
			const seen = (p) => viewOf(wall, clamp(p.px, 0, 1), clamp(p.pz, 0, 1));
			shown.sort((a, b) => seen(b.p).d - seen(a.p).d);
			for (const { p, i } of shown) {
				const v = seen(p);
				const q = at(v.x, v.d);   // (right where they are, 1:1)
				const tall = V.worm.tall * clamp((p.Y + 1) / 2, 0.15, 1) * q.k;
				const b = bend[i] && bend[i][wall];
				drawWorm(c, q.x, q.y, tall, b ? b.a : 0, q.k, colour(i), i >= n, bt + i * 1.7, null, true);   // (wobbly cylinders, as in UX Demo: no arms, flat ends)
			}
		}

	};

	// TIME!: an alarm, everything slows to a stop, a giant TIME!, then the
	// room goes dark. Step your world by dt * show.timeScale in extra.update.
	beatsLib.timeUp = function (extra) {
		return extend({
			id: 'timeup',
			length: TIME_UP.length,
			enter() {
				clock.left = 0;
				clock.running = false;
				clock.delay = -1;
				self.fx('timeUp');
				self.flash = 0.7;
				self.shake = 0.6;
				camera.move({ x: camera.view().x, y: H / 2, z: 1.12 }, 2.4);
			},
			update(dt, bt) {
				self.timeScale = 1 - easeOut(between(bt, 0, TIME_UP.slow));
				if (self.cue(TIME_UP.title)) { self.fx('boom', 0.8); self.shake = 1; }
				if (self.cue(1.3)) self.stop('buzz');
				self.blackout = 0.96 * between(bt, TIME_UP.dark[0], TIME_UP.dark[1]);
				if (bt > TIME_UP.dark[0]) clock.shown = false;
			},
			draw(ctx, bt) {
				const out = 1 - between(bt, TIME_UP.dark[0] - 0.4, TIME_UP.dark[1]);
				self.onWalls(ctx, function (c) {
					const red = Math.floor(bt * 6) % 2 === 0 && bt < 1.6;
					self.slam(c, 'TIME UP!', W / 2, 500, 400, bt - TIME_UP.title, { fill: red ? '#ff5470' : 'white', glow: '#ff3d6a', alpha: out, rotate: -0.05 });
				});
			},
		}, extra);
	};

	// The results are told with the score capsules from along the bottom:
	// they rise into the standings, combine into one team capsule, and that
	// slides up the day's leaderboard.
	const RESULT = { k: 1.8, x: 60, move: 0.6, edge: 'rgba(255,255,255,0.22)' };   // the standings' capsules: this many times their size along the bottom; nudged right of the middle (room for the places on their left); how long each takes to rise into place; a faint edge round them on the dark
	const TEAM_CAP = { w: 330, h: 104, size: 64 };   // the team capsule (before it's scaled by RESULT.k): its width, its height, its figures' size

	// A score capsule, as along the bottom: dark glass, a band of colour along
	// its foot (or a band of every player's colour, for the team), its figures
	// in the middle of the dark part. (x, y) its middle, k its scale; o.w, o.h
	// its size, o.size its figures', o.sink how far it reaches down past its
	// foot, o.gold a glow round it (gold, or o.glow's colour), o.alpha.
	function capsule(c, x, y, k, band, text, o = {}) {
		const S = SCORE_HUD;
		const w = o.w || S.w, h = o.h || S.h, sink = o.sink || 0;
		art.with(c, { x, y, scale: k, alpha: o.alpha === undefined ? 1 : o.alpha }, function (c2) {
			const x0 = -w / 2, y0 = -h / 2, x1 = w / 2, y1 = h / 2 + sink, r = h / 2;
			const path = function () {
				c2.beginPath();
				c2.moveTo(x0 + r, y0);
				c2.arcTo(x1, y0, x1, y1, r);
				c2.arcTo(x1, y1, x0, y1, r);
				c2.arcTo(x0, y1, x0, y0, r);
				c2.arcTo(x0, y0, x1, y0, r);
				c2.closePath();
			};
			art.save(c2, function (c3) {
				if (o.gold) { c3.shadowColor = o.glow || theme.gold; c3.shadowBlur = 40 * o.gold; }
				path();
				c3.fillStyle = 'rgba(0,0,0,0.6)';
				c3.fill();
				c3.shadowBlur = 0;
				c3.clip();
				// the band: one colour, or every player's side by side
				const bands = Array.isArray(band) ? band : [band];
				bands.forEach(function (b, j) {
					c3.fillStyle = b;
					c3.fillRect(x0 + (w * j) / bands.length, h / 2 - S.line, w / bands.length + 0.5, S.line + sink);
				});
			});
			if (o.edge || o.gold) {
				path();
				c2.strokeStyle = o.gold ? o.glow || theme.gold : o.edge;
				c2.lineWidth = o.gold ? 3 : 1.5;
				c2.stroke();
			}
			if (text !== '') art.text(c2, text, 0, -S.line / 2 + 1, { size: o.size || S.size, font: FONT, weight: 400, fill: 'white', shadow: { color: 'rgba(0,0,0,0.35)', blur: 0, y: 2 } });
		});
	}
	// where capsule i of n sits along the bottom (as the score HUD has it), and in the standings (by rank r)
	const hudSpot = function (i, n) {
		const S = SCORE_HUD;
		const total = n * S.w + (n - 1) * S.gap;
		return { x: W / 2 + i * (S.w + S.gap) + S.w / 2 - total / 2, y: H - S.h / 2 };
	};
	function listY(r, n) {
		const gap = Math.min(LIST.row, LIST.height / Math.max(1, n));
		return LIST.top + (LIST.height - n * gap) / 2 + (r + 0.5) * gap;
	}
	const SUFFIX = ['1ST', '2ND', '3RD', '4TH', '5TH', '6TH'];
	// first place first (ties share a place; then player order)
	function standings() {
		const s = scores();
		const n = count();
		const order = [];
		for (let i = 0; i < n; i++) order.push(i);
		order.sort((a, b) => s[b] - s[a] || a - b);
		const slot = [];
		order.forEach((p, r) => { slot[p] = r; });
		const place = order.map(() => 0);
		for (let p = 0; p < n; p++) place[p] = s.filter((w, j) => j < n && w > s[p]).length;
		return { order, slot, place };
	}

	// The scores: straight on to the ranking (the capsules along the bottom
	// carry everyone's score up into the standings).
	beatsLib.scores = function (extra) {
		return extend({
			id: 'scores',
			length: 0,
			world: false,
			enter() {
				self.blackout = 0;
				self.timeScale = 1;
				camera.wide();
				self.play('drama');
			},
		}, extra);
	};

	// The ranking: the score capsules rise from along the bottom, one at a
	// time, into a list in rank order, each one's place showing as it lands;
	// then the winner's capsule glows gold. Ties
	// share a place.
	beatsLib.rank = function (extra) {
		let st = { order: [], slot: [], place: [] };
		let reveal = [];  // reveal[p]: when their place shows
		let winnerAt = 0;
		// (last place rises first, then each up the order, RANK.apart apart)
		const riseAt = (p) => RANK.move[0] + (count() - 1 - st.slot[p]) * RANK.apart;
		return extend({
			id: 'rank',
			world: false,
			length: () => winnerAt + RANK.hold,
			enter() {
				st = standings();
				const n = count();
				// each place shows as its capsule lands in its row; the winner's moment once they all have
				reveal = [];
				for (let p = 0; p < n; p++) reveal[p] = riseAt(p) + RESULT.move;
				winnerAt = Math.max(0, ...reveal) + RANK.crown;
				self.winnerAt = winnerAt;   // (for a game's own call at the winner's moment)
				self.fx('whooshLong', 0.6);
			},
			update(dt, bt) {
				const n = count();
				for (let p = 0; p < n; p++) {
					if (!self.cue(reveal[p])) continue;
					self.fx('placeReveal', 0.9, 1, 1 - st.place[p] / Math.max(1, n - 1));
					self.shake = 0.2;
				}
				if (self.cue(winnerAt)) {
					self.fx('fanfare');
					self.fx('crowd', 0.8);
					self.flash = 0.4;
					self.shake = 0.6;
					self.confetti(200);
				}
			},
			draw(ctx, bt) {
				const n = count();
				const s = scores();
				const firsts = st.place.filter((k) => k === 0).length;
				const winner = st.order[0];
				self.onWalls(ctx, function (c) {
					if (bt < winnerAt) self.slam(c, 'RANKINGS', W / 2, 110, 120, bt - RANK.move[0], { fill: theme.gold });
					else if (firsts > 1) self.slam(c, 'IT\'S A TIE!', W / 2, 110, 130, bt - winnerAt, { fill: theme.gold });
					else self.slam(c, self.nameOf(winner) + ' WINS!', W / 2, 110, 130, bt - winnerAt, { fill: colour(winner), exact: true, glow: colour(winner) });   // (in their own colour)
					// each capsule, from along the bottom up to its row (one at a time, the last risen drawn on top)
					for (let p = 0; p < n; p++) {
						const from = hudSpot(p, n);
						const m = easeOut(between(bt, riseAt(p), riseAt(p) + RESULT.move));
						const x = lerp(from.x, W / 2 + RESULT.x, m), y = lerp(from.y, listY(st.slot[p], n), m);
						const shown = bt >= reveal[p];
						const top = st.place[p] === 0 && bt >= winnerAt;
						const pop = shown && bt - reveal[p] < 0.3 ? 1 + 0.12 * Math.sin(Math.PI * (bt - reveal[p]) / 0.3) : 1;
						capsule(c, x, y, lerp(1, RESULT.k, m) * pop, colour(p), fmt(s[p]), { sink: SCORE_HUD.sink * (1 - m), edge: m > 0 ? RESULT.edge : null, gold: top ? 1 : 0, glow: colour(p) });
						// its place, once revealed, on its left
						if (shown) self.slam(c, SUFFIX[st.place[p]], x - SCORE_HUD.w * RESULT.k / 2 - 90, y, 64, bt - reveal[p], { fill: top ? theme.gold : 'white' });
					}
				});
			},
		}, extra);
	};

	// The team total: the places fade, the capsules slide together into the
	// middle and combine into one team capsule (a band of every player's
	// colour), the total whole in it; the bonus lands on top, and on.
	// opts.team (optional): { y, into, decor(c, bt, state) }: where the total
	// sits, where the capsules gather, and the game's own scene behind it all
	// (drawn on each wall first; state: { fade, fly, merged, mergedAt, partyAt, total })
	const TEAM_AT = Object.assign({ y: TEAM.y }, opts.team);
	if (TEAM_AT.into === undefined) TEAM_AT.into = TEAM_AT.y;
	const teamBand = () => Array.from({ length: count() }, (_, i) => colour(i));
	// (just long enough to see the total land, and any bonus)
	const teamLength = () => (bonus() > 0 ? TEAM.bonus[1] + TEAM.after : TEAM.fly[1] + TEAM.after);
	beatsLib.team = function (extra) {
		let shown = 0;
		let partyAt = 0;
		let st = { order: [], slot: [], place: [] };
		return extend({
			id: 'team',
			world: false,
			length: () => teamLength(),
			enter() {
				shown = 0;
				st = standings();
				partyAt = Infinity;   // (no party for the total: the celebrating is for the ranking, on the leaderboard)
				self.stop('drumroll');
				self.play('drama');
			},
			update(dt, bt) {
				const sum = scores().reduce((a, b) => a + b, 0);
				// the whole total the moment the capsules combine; the bonus lands on it whole too
				shown = (bt >= TEAM.fly[1] ? sum : 0) + (bt >= TEAM.bonus[0] ? bonus() : 0);
				if (self.cue(TEAM.fly[0])) self.fx('gather');
				if (self.cue(TEAM.fly[1])) { self.fx('smoosh'); self.shake = 0.8; self.flash = 0.4; }
				if (bonus() > 0 && self.cue(TEAM.bonus[0])) self.fx('bonus');
			},
			draw(ctx, bt) {
				const n = count();
				const s = scores();
				const fade = between(bt, TEAM.fade[0], TEAM.fade[1]);
				const fly = easeIn(between(bt, TEAM.fly[0], TEAM.fly[1]));
				const merged = bt >= TEAM.fly[1];
				self.onWalls(ctx, function (c) {
					if (TEAM_AT.decor) TEAM_AT.decor(c, bt, { fade, fly, merged, mergedAt: TEAM.fly[1], partyAt, total: s.reduce((a, b) => a + b, 0) });
					if (bt > TEAM.fade[1]) self.slam(c, 'TEAM TOTAL', W / 2, 150, 110, bt - TEAM.fade[1], { fill: theme.gold });
					if (merged) return drawTotal(c, bt);
					// the standings as the ranking left them: the places fade, the
					// capsules slide in to the middle, squeezing together as they go
					for (let p = 0; p < n; p++) {
						const r = st.slot[p];
						const y0 = listY(r, n), x0 = W / 2 + RESULT.x;
						if (fade < 1) self.text(c, SUFFIX[st.place[p]], x0 - SCORE_HUD.w * RESULT.k / 2 - 90, y0, 64, { fill: st.place[p] === 0 ? theme.gold : 'white', alpha: 1 - fade });
						const x = lerp(x0, W / 2, fly), y = lerp(y0, TEAM_AT.into, fly);
						capsule(c, x, y, RESULT.k * (1 - 0.25 * fly), colour(p), fmt(s[p]), { edge: RESULT.edge, gold: st.place[p] === 0 ? 1 - fade : 0, glow: colour(p) });
					}
				});
			},
		}, extra);

		// combined: one team capsule, a squash and bounce, the total in it
		function drawTotal(c, bt) {
			const age = bt - TEAM.fly[1];
			const sq = Math.exp(-age * 5) * Math.cos(age * 22);
			c.save();
			c.translate(W / 2, TEAM_AT.y);
			c.scale(1 + 0.35 * sq, 1 - 0.3 * sq);
			capsule(c, 0, 0, RESULT.k, teamBand(), fmt(shown), { w: TEAM_CAP.w, h: TEAM_CAP.h, size: TEAM_CAP.size, edge: RESULT.edge, gold: 0.5 });
			c.restore();
			if (bonus() > 0) self.slam(c, '+' + fmt(bonus()) + ' ' + (opts.bonusLabel || 'BONUS'), W / 2, 665, 56, bt - TEAM.bonus[0], { fill: 'white', alpha: 1 - between(bt, teamLength() - 0.5, teamLength()) });
		}
	};

	// The leaderboard: today's other teams (made up, seeded from the game
	// and the total), a capsule each; then the team capsule drops from the
	// middle to the bottom of the list and quickly slides up it to its
	// standing, the teams it passes stepping down.
	const RIVALS = opts.rivals || ['The Night Owls', 'Glow Getters', 'Team Turbo', 'Squad Goals', 'Thunder Buddies', 'The Wildcards',
		'Pixel Pirates', 'Moonwalkers', 'High Fivers', 'The Comets', 'Big Energy', 'Rocket Club'];
	let board = null;
	function makeBoard() {
		const total = self.teamTotal();
		const r = seeded((opts.id || 'game') + ':' + total);
		const names = RIVALS.slice();
		for (let i = names.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [names[i], names[j]] = [names[j], names[i]]; }
		const rank = 1 + Math.floor(r() * 4);   // where you land: always a podium-ish finish worth cheering
		const gap = Math.max(3, Math.round(Math.max(total, 120) * 0.045));
		const rows = [];
		for (let i = 0; i < BOARD.teams; i++) {
			const above = i < rank - 1;
			const d = above ? rank - 1 - i : i - rank + 2;
			const score = above ? total + d * gap + Math.floor(r() * gap * 0.8) + 1 : Math.max(0, total - d * gap - Math.floor(r() * gap * 0.8) - 1);
			rows.push({ name: names[i % names.length], score, y: 0 });
		}
		rows.sort((a, b) => b.score - a.score);
		return { rows, rank, us: { y: 0 }, total };
	}
	beatsLib.board = function (extra) {
		const rowY = (i) => BOARD.top + i * BOARD.row;
		const bottom = () => rowY(BOARD.teams) + 30;
		const slideAt = () => BOARD.enter + BOARD.settle;
		const landAt = () => slideAt() + BOARD.slide;
		const x0 = 230, x1 = W - 230;
		return extend({
			id: 'board',
			world: false,
			length: () => landAt() + BOARD.hold,
			enter() {
				board = makeBoard();
				board.rows.forEach((row, i) => { row.y = rowY(i); });
				board.us.y = TEAM_AT.y;
				board.passed = 0;
			},
			update(dt, bt) {
				// the team capsule: from the middle down to the bottom of the list, then quickly up it
				const target = rowY(board.rank - 1);
				if (bt < slideAt()) board.us.y = lerp(TEAM_AT.y, bottom(), easeOut(between(bt, BOARD.enter, slideAt())));
				else board.us.y = lerp(bottom(), target, ease(between(bt, slideAt(), landAt())));
				// the teams it has passed step down a row
				let passed = 0;
				board.rows.forEach(function (row, i) {
					const by = board.us.y < rowY(i) + BOARD.row / 2 && bt > slideAt();
					if (by) passed++;
					const want = rowY(by ? i + 1 : i);
					row.y += (want - row.y) * Math.min(1, dt * 30);
				});
				if (passed > board.passed) self.fx('climb', 0.7, 1 + passed * 0.05);
				board.passed = passed;
				if (self.cue(BOARD.enter)) self.fx('rowIn');
				if (self.cue(landAt())) {
					self.fx('fanfare');
					self.fx('crowd', 0.8);
					self.flash = 0.5;
					self.shake = 0.7;
					self.confetti(300);
				}
			},
			draw(ctx, bt) {
				const land = landAt();
				self.onWalls(ctx, function (c) {
					self.slam(c, "TODAY'S TOP TEAMS", W / 2, 88, 84, bt - 0.05, { fill: theme.gold });
					const rw = (x1 - x0) / RESULT.k, rh = (BOARD.row - 12) / RESULT.k;   // (a row: a capsule, as wide as the list)
					board.rows.forEach(function (row, i) {
						const drop = easeOut(between(bt, 0.2 + i * BOARD.drop, 0.6 + i * BOARD.drop));
						if (drop <= 0) return;
						const y = row.y - (1 - drop) * 80;
						const place = Math.round((row.y - BOARD.top) / BOARD.row) + 1;
						capsule(c, W / 2, y, RESULT.k, 'rgba(255,255,255,0.35)', '', { w: rw, h: rh, edge: RESULT.edge, alpha: drop });
						self.text(c, String(place), x0 + 50, y - 2, 36, { fill: 'rgba(255,255,255,0.6)', glow: 'transparent', outlineWidth: 3, alpha: drop });
						self.text(c, row.name, x0 + 100, y - 2, 38, { align: 'left', glow: 'transparent', outlineWidth: 3, alpha: drop });
						self.text(c, fmt(row.score), x1 - 50, y - 2, 38, { align: 'right', fill: 'rgba(255,255,255,0.85)', glow: 'transparent', outlineWidth: 3, alpha: drop });
					});
					// the team capsule: from its size in the middle to a row's, then up the list
					const m = easeOut(between(bt, BOARD.enter, slideAt()));
					const y = board.us.y;
					const glow = bt > land ? 1 + 0.03 * Math.sin(bt * 9) : 1;
					const place = clamp(Math.round((y - BOARD.top) / BOARD.row) + 1, 1, BOARD.teams + 1);
					const k = lerp(RESULT.k, RESULT.k * 1.04, m) * glow;
					capsule(c, W / 2, y, k, teamBand(), m < 0.5 ? fmt(board.total) : '', {
						w: lerp(TEAM_CAP.w, rw, m), h: lerp(TEAM_CAP.h, rh, m), size: TEAM_CAP.size, edge: RESULT.edge, gold: 1,
					});
					if (m >= 0.5) {
						const a = Math.min(1, (m - 0.5) * 4);
						self.text(c, String(place), x0 + 50, y - 2, 38, { fill: theme.gold, glow: 'transparent', outlineWidth: 3, alpha: a });
						self.text(c, 'YOUR TEAM', x0 + 100, y - 2, 40, { align: 'left', fill: theme.gold, glow: 'transparent', outlineWidth: 3, alpha: a });
						self.text(c, fmt(board.total), x1 - 50, y - 2, 40, { align: 'right', fill: theme.gold, glow: 'transparent', outlineWidth: 3, alpha: a });
					}
					if (bt > land) {
						// the standing, slammed over the board clear of your own row
						const by = board.us.y < 520 ? Math.max(board.us.y + 250, 600) : board.us.y - 250;
						art.rect(c, 0, by - 125, W, 250, { fill: 'rgba(8,2,20,0.6)', alpha: Math.min(1, (bt - land) * 3) });
						self.slam(c, '#' + board.rank + ' OF THE DAY!', W / 2, by, 170, bt - land, { fill: theme.gold, glow: '#ff7a3d', rotate: -0.04 });
					}
				});
			},
		}, extra);
	};

	// The replay: everyone's whole game, fast-forwarded, as a camera at the
	// back of the gamebox would have filmed it: the room in perspective, the
	// front wall glowing, and the players as people, seen from behind, walking
	// where they walked.
	const ROOM = {
		f: 760,                // the camera's focal length, in wall pixels
		centre: 380,           // where its line of sight meets the wall
		eye: 0.95,             // its height: above the walls, looking down into the box
		pitch: 22,             // degrees it tilts down
		near: 0.45,            // the back of the room, this far in front of the camera
		depth: 1,              // the room, back to front (and 1 wide)
		height: 0.625,         // the walls are 16:10
		person: 0.36,          // a person, in room units tall
	};
	const PITCH_SIN = Math.sin(ROOM.pitch * Math.PI / 180);
	const PITCH_COS = Math.cos(ROOM.pitch * Math.PI / 180);
	// A point in the room (x across from the middle, y up, z away from the
	// camera) on the wall: [x, y, pixels per room unit there].
	function roomPoint(x, y, z) {
		const dy = y - ROOM.eye;
		const v = dy * PITCH_COS + z * PITCH_SIN;
		const d = -dy * PITCH_SIN + z * PITCH_COS;
		return [W / 2 + ROOM.f * x / d, ROOM.centre - ROOM.f * v / d, ROOM.f / d];
	}
	// A player's spot in the room: px across, pz 1 at the front wall.
	function roomSpot(q) {
		return { x: q[0] - 0.5, z: ROOM.near + 0.12 + (1 - 0.12) * q[1] * ROOM.depth };
	}

	function drawRoom(c) {
		const zf = ROOM.near + ROOM.depth;
		const zn = ROOM.near;
		const P = (x, y, z) => roomPoint(x, y, z).slice(0, 2);
		const H0 = ROOM.height;
		// the floor, the side walls, the front wall
		art.poly(c, [P(-0.5, 0, zf), P(0.5, 0, zf), P(0.5, 0, zn), P(-0.5, 0, zn)], { fill: art.linear(c, 0, P(0, 0, zf)[1], 0, H, ['#2c2236', '#140e1c']) });
		for (const side of [-0.5, 0.5]) {
			art.poly(c, [P(side, 0, zf), P(side, H0, zf), P(side, H0, zn), P(side, 0, zn)], { fill: art.linear(c, side < 0 ? 0 : W, 0, W / 2, 0, [theme.accent2, '#1c1030']), alpha: 0.85 });
		}
		art.poly(c, [P(-0.5, 0, zf), P(0.5, 0, zf), P(0.5, H0, zf), P(-0.5, H0, zf)], { fill: art.linear(c, 0, P(0, H0, zf)[1], 0, P(0, 0, zf)[1], [theme.accent, theme.accent2]) });
		// the tops of the walls, catching the light
		art.line(c, [P(-0.5, H0, zn), P(-0.5, H0, zf), P(0.5, H0, zf), P(0.5, H0, zn)], { stroke: 'rgba(255,255,255,0.35)', lineWidth: 4, lineJoin: 'round' });
		// glow off the walls onto the floor
		const fc = P(0, 0, zf);
		art.ellipse(c, fc[0], fc[1] + 40, 360, 90, { fill: art.radial(c, fc[0], fc[1] + 40, 0, 360, [[0, 'rgba(255,79,216,0.35)'], [1, 'rgba(255,79,216,0)']]) });
		// floor lines receding
		for (let g = 1; g < 5; g++) {
			const z = zn + ROOM.depth * g / 5;
			art.line(c, [P(-0.5, 0, z), P(0.5, 0, z)], { stroke: 'rgba(255,255,255,0.06)', lineWidth: 2 });
		}
	}

	// A person seen from behind: their shirt in their player's colour.
	const LOOKS = [['#2b1d14', '#e8b48c'], ['#e0b25c', '#f2cfae'], ['#121014', '#c98d64'], ['#7a3b1c', '#f0c6a0'], ['#3c3c44', '#8d5a3b'], ['#a85a2a', '#ecc09a']];
	function person(c, p, x, y, s, stride) {
		const [hair, skin] = LOOKS[p % LOOKS.length];
		const shirt = colour(p);
		const u = s * ROOM.person;   // their height, in pixels
		const swing = Math.sin(stride) * 0.32;
		art.ellipse(c, x, y, u * 0.2, u * 0.05, { fill: 'rgba(0,0,0,0.4)' });
		// legs: jeans, swinging
		for (const side of [-1, 1]) {
			const lift = Math.max(0, Math.sin(stride) * side) * u * 0.04;
			c.save();
			c.translate(x + side * u * 0.05, y - u * 0.47);
			c.rotate(side * swing);
			art.roundRect(c, -u * 0.045, 0, u * 0.09, u * 0.47 - lift, u * 0.03, { fill: '#2b3a5c' });
			art.roundRect(c, -u * 0.05, u * 0.44 - lift, u * 0.1, u * 0.04, u * 0.02, { fill: '#eeeeee' });
			c.restore();
		}
		// arms, swinging the other way
		for (const side of [-1, 1]) {
			c.save();
			c.translate(x + side * u * 0.12, y - u * 0.8);
			c.rotate(-side * swing * 0.8);
			art.roundRect(c, -u * 0.035, 0, u * 0.07, u * 0.33, u * 0.035, { fill: shirt });
			art.circle(c, 0, u * 0.35, u * 0.035, { fill: skin });
			c.restore();
		}
		// torso, shoulders, neck, head (the back of it: hair)
		art.roundRect(c, x - u * 0.13, y - u * 0.84, u * 0.26, u * 0.4, u * 0.07, { fill: shirt });
		art.roundRect(c, x - u * 0.13, y - u * 0.5, u * 0.26, u * 0.06, u * 0.03, { fill: 'rgba(0,0,0,0.18)' });
		art.rect(c, x - u * 0.03, y - u * 0.9, u * 0.06, u * 0.07, { fill: skin });
		art.ellipse(c, x, y - u * 0.96, u * 0.075, u * 0.09, { fill: hair });
		for (const side of [-1, 1]) art.ellipse(c, x + side * u * 0.075, y - u * 0.95, u * 0.015, u * 0.025, { fill: skin });
	}

	// A QR code (byte mode, low error correction, versions 1 to 5, mask 0):
	// qr(text) is its modules, rows of true (dark) and false.
	const qr = (function () {
		const DATA = [0, 19, 34, 55, 80, 108];   // data codewords, by version
		const ECC = [0, 7, 10, 15, 20, 26];      // error correction codewords (one block)
		const mul = function (x, y) {
			let z = 0;
			for (let i = 7; i >= 0; i--) { z = (z << 1) ^ ((z >>> 7) * 0x11d); z ^= ((y >>> i) & 1) * x; }
			return z & 255;
		};
		const divisor = function (degree) {
			const r = new Array(degree).fill(0);
			r[degree - 1] = 1;
			let root = 1;
			for (let i = 0; i < degree; i++) {
				for (let j = 0; j < r.length; j++) { r[j] = mul(r[j], root); if (j + 1 < r.length) r[j] ^= r[j + 1]; }
				root = mul(root, 2);
			}
			return r;
		};
		const remainder = function (data, div) {
			const r = div.map(() => 0);
			for (const b of data) {
				const f = b ^ r.shift();
				r.push(0);
				div.forEach((d, i) => { r[i] ^= mul(d, f); });
			}
			return r;
		};
		const cache = {};
		return function (text) {
			if (cache[text]) return cache[text];
			const bytes = Array.from(new TextEncoder().encode(text));
			let v = 1;
			while (v < 5 && bytes.length + 2 > DATA[v]) v++;
			const cap = DATA[v];
			// the bits: byte mode, the count, the bytes, a terminator, padding
			const bits = [];
			const put = (val, n) => { for (let i = n - 1; i >= 0; i--) bits.push((val >>> i) & 1); };
			put(4, 4);
			put(Math.min(bytes.length, cap - 2), 8);
			bytes.slice(0, cap - 2).forEach((b) => put(b, 8));
			put(0, Math.min(4, cap * 8 - bits.length));
			while (bits.length % 8) bits.push(0);
			const data = [];
			for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2));
			for (let pad = 0xec; data.length < cap; pad ^= 0xec ^ 0x11) data.push(pad);
			const all = data.concat(remainder(data, divisor(ECC[v])));
			// the grid: finders, timing, alignment, format, then the data, masked
			const size = 17 + 4 * v;
			const m = [], fn = [];
			for (let y = 0; y < size; y++) { m.push(new Array(size).fill(false)); fn.push(new Array(size).fill(false)); }
			const set = (x, y, dark) => { m[y][x] = dark; fn[y][x] = true; };
			for (let i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
			for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
				for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
					const x = cx + dx, y = cy + dy, d = Math.max(Math.abs(dx), Math.abs(dy));
					if (x >= 0 && x < size && y >= 0 && y < size) set(x, y, d !== 2 && d !== 4);
				}
			}
			if (v > 1) for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(size - 7 + dx, size - 7 + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
			// the format: low error correction (01), mask 0
			let rem = 1 << 3;
			const fdata = rem;
			for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
			const f = ((fdata << 10) | rem) ^ 0x5412;
			const fb = (i) => ((f >>> i) & 1) !== 0;
			for (let i = 0; i <= 5; i++) set(8, i, fb(i));
			set(8, 7, fb(6)); set(8, 8, fb(7)); set(7, 8, fb(8));
			for (let i = 9; i < 15; i++) set(14 - i, 8, fb(i));
			for (let i = 0; i < 8; i++) set(size - 1 - i, 8, fb(i));
			for (let i = 8; i < 15; i++) set(8, size - 15 + i, fb(i));
			set(8, size - 8, true);
			let i = 0;
			for (let right = size - 1; right >= 1; right -= 2) {
				if (right === 6) right = 5;
				for (let vert = 0; vert < size; vert++) {
					for (let j = 0; j < 2; j++) {
						const x = right - j;
						const y = ((right + 1) & 2) === 0 ? size - 1 - vert : vert;
						if (fn[y][x]) continue;
						let dark = false;
						if (i < all.length * 8) { dark = ((all[i >>> 3] >>> (7 - (i & 7))) & 1) !== 0; i++; }
						m[y][x] = dark !== ((x + y) % 2 === 0);
					}
				}
			}
			return (cache[text] = m);
		};
	})();
	self.qr = qr;

	// The replay, as a gif: the whole game, fast, looping, in a square. It plays big in
	// the middle, then a quarter of the way through moves up to the top right corner (the
	// QR code under it), where it keeps playing through the rating beside it.
	const gif = { data: [], span: SECONDS, t: 0, on: false, stopped: false };
	function gifStart() {
		const n = count();
		gif.data = track.length >= 20 ? track : fakeTrack(n);
		gif.span = Math.max(1, gif.data[gif.data.length - 1].t - gif.data[0].t);
		gif.t = 0;
		gif.on = true;
		gif.stopped = false;
		self.stop('drama');
		self.stop('cheer');
		self.play('replay', 1.25);
		self.fx('rewind');
	}
	function gifStep(dt) {
		gif.t += dt;
		if (!gif.stopped && gif.t > REPLAY.intro + REPLAY.play) { gif.stopped = true; self.stop('replay'); self.fx('tapeStop'); }   // (the music for its first time through)
	}
	// m: 0 big in the middle, 1 small in the top right corner
	function drawGif(ctx, m) {
		if (!gif.on || !gif.data.length) return;
				const n = count();
				const data = gif.data, span = gif.span, bt = gif.t;
				// (it loops, like a gif: the game, a moment held on its end, again)
				const k = bt < REPLAY.intro ? 0 : Math.min(1, ((bt - REPLAY.intro) % (REPLAY.play + REPLAY.hold)) / REPLAY.play);
				const at = k * (data.length - 1);
				const i0 = Math.min(data.length - 1, Math.floor(at));
				const i1 = Math.min(data.length - 1, i0 + 1);
				const f = at - i0;
				const gameT = data[0].t + k * span;
				const speed = Math.round(span / REPLAY.play);
				// where everyone is now, between samples, and how far they've walked (for their stride)
				const people = [];
				for (let p = 0; p < n; p++) {
					const a = data[i0].p[p];
					const b = data[i1].p[p] || a;
					if (!a) continue;
					const q = [lerp(a[0], b[0], f), lerp(a[1], b[1], f)];
					let walked = 0;
					for (let i = 1; i <= i0; i++) {
						const u = data[i].p[p];
						const v = data[i - 1].p[p];
						if (u && v) walked += Math.hypot(u[0] - v[0], u[1] - v[1]);
					}
					walked += Math.hypot(q[0] - a[0], q[1] - a[1]);
					const spot = roomSpot(q);
					people.push({ p, q, spot, stride: walked * 28 });
				}
				people.sort((x, y) => y.spot.z - x.spot.z);   // far first
				const WIN = REPLAY.window;
				const S = WIN.size;   // (a square: the replay fills it, the name and score over its top)
				const game = (IGB.find && IGB.find(opts.id)) || { name: opts.title || opts.id || '' };
				const square = function (c) {
					c.beginPath();
					c.rect(WIN.x, WIN.y, S, S);   // (square corners)
				};
				self.onWalls(ctx, function (c) {
					c.save();
					c.globalAlpha *= easeOut(between(bt, 0, 0.4));
					// the window, tipped a little to the left: in the middle, or (m 1) small in the top right corner
					c.save();
					const wcx = WIN.x + S / 2, wcy = WIN.y + S / 2;
					const C = REPLAY.corner;
					const B = WIN.border;
					const fw = S + 2 * B;   // (the whole window, its white border and all)
					const cs = C.qr * REPLAY.qr.size / fw;   // (in the corner, the gif's as big as the QR code under it)
					const qsx = W - C.margin - C.qr * REPLAY.qr.size / 2;   // (where the QR code ends up: level with the rating's faces)
					const sx = qsx - C.left, sy = C.y - C.up;   // (the gif, mostly above it, a little to its left, its foot tucked behind it)
					c.translate(lerp(wcx, sx, m), lerp(wcy, sy, m));
					c.scale(lerp(1, cs, m), lerp(1, cs, m));
					c.rotate(-WIN.tilt);
					c.translate(-wcx, -wcy);
					art.rect(c, WIN.x - B, WIN.y - B, S + 2 * B, S + 2 * B, { fill: 'white', shadow: { color: 'rgba(0,0,0,0.5)', blur: 40 } });   // (a white border, square corners)
					c.save();
					square(c);
					c.clip();
					// the room, close on the action: REPLAY.view of it across (and down), down to the feet of anyone at the very back
					const foot = roomPoint(0, 0, roomSpot([0.5, 0]).z)[1] + REPLAY.footroom;
					c.save();
					c.translate(WIN.x + S / 2, WIN.y + S);
					c.scale(S / REPLAY.view, S / REPLAY.view);
					c.translate(-W / 2, -foot);
					art.rect(c, -W, -H, 3 * W, 3 * H, { fill: '#140e1c' });
					drawRoom(c);
					// each player's recent path, glowing faintly on the floor
					for (const who of people) {
						const pts = [];
						for (let i = Math.max(0, i0 - REPLAY.trail); i <= i0; i++) {
							const q = data[i].p[who.p];
							if (!q) continue;
							const sp = roomSpot(q);
							pts.push(roomPoint(sp.x, 0, sp.z).slice(0, 2));
						}
						const here = roomPoint(who.spot.x, 0, who.spot.z);
						pts.push(here.slice(0, 2));
						if (pts.length > 1) art.line(c, pts, { stroke: colour(who.p), lineWidth: 6, alpha: 0.45, lineCap: 'round', lineJoin: 'round' });
					}
					for (const who of people) {
						const [x, y, s] = roomPoint(who.spot.x, 0, who.spot.z);
						person(c, who.p, x, y, s, who.stride);
					}
					c.restore();
					// over the top: a soft shade, the game's name and the team's score; under them the time (a REC dot) and ▶▶ ×N
					const top = WIN.y;
					art.rect(c, WIN.x, top, S, WIN.bar * 2, { fill: art.linear(c, 0, top, 0, top + WIN.bar * 2, ['rgba(0,0,0,0.65)', 'rgba(0,0,0,0)']) });
					const row2 = top + WIN.bar + 8;
					if (Math.floor(bt * 2) % 2 === 0) art.circle(c, WIN.x + 34, row2, 9, { fill: '#ff3a3a' });
					self.text(c, mmss(SECONDS - gameT), WIN.x + 54, row2, 38, { align: 'left', fill: 'white', font: CLOCK_FONT });
					if (k < 1 && Math.floor(bt * 3) % 2 === 0) {
						c.save();
						c.translate(WIN.x + S - 150, row2);
						for (const dx of [0, 26]) art.poly(c, [[dx, -15], [dx + 24, 0], [dx, 15]], { fill: 'white' });
						c.restore();
						self.text(c, '×' + speed, WIN.x + S - 26, row2, 38, { align: 'right', glow: theme.accent });
					}
					// the timeline, along the window's bottom edge, edge to edge, with the big moments marked
					const by = WIN.y + S - 7;
					art.rect(c, WIN.x, by - 7, S, 14, { fill: 'rgba(0,0,0,0.45)' });
					art.rect(c, WIN.x, by - 7, S * k, 14, { fill: theme.accent });
					for (const mm of marks) {
						const mk = (mm - data[0].t) / span;
						const past = mk <= k;
						art.poly(c, star(WIN.x + S * mk, by, past ? 16 : 11), { fill: past ? theme.gold : 'rgba(255,255,255,0.4)' });
					}
					c.restore();
					self.text(c, String(game.title && game.title.lines ? game.title.lines.map((l) => l.text).join(' ') : game.name).toUpperCase(), WIN.x + 26, top + WIN.bar / 2 - 2, 40, { align: 'left', glow: 'transparent' });
					self.text(c, fmt(self.teamTotal()), WIN.x + S - 26, top + WIN.bar / 2 - 2, 40, { align: 'right', fill: theme.gold, glow: 'transparent' });
					c.restore();
					// and a QR code, tipped the other way: overlapping the window's right edge, halfway down it; or (m 1) under it in the corner. Scan to share your gif
					const Q = REPLAY.qr;
					const code = qr(Q.link + (opts.id ? '#' + opts.id : ''));
					const cell = (Q.size - 2 * Q.pad) / code.length;
					const qx = WIN.x + S - Q.over, qy = WIN.y + S / 2 - Q.size / 2;   // (level with the window's middle)
					const qcx = qx + Q.size / 2, qcy = qy + Q.size / 2;
					c.save();
					c.translate(lerp(qcx, qsx, m), lerp(qcy, C.y, m));
					c.scale(lerp(1, C.qr, m), lerp(1, C.qr, m));
					c.rotate(Q.tilt);
					c.translate(-qcx, -qcy);
					art.rect(c, qx, qy, Q.size, Q.size, { fill: 'white', shadow: { color: 'rgba(0,0,0,0.55)', blur: 40 } });   // (square corners)
					c.fillStyle = '#0b0b14';
					code.forEach((row, y) => row.forEach((dark, x) => { if (dark) c.fillRect(qx + Q.pad + x * cell, qy + Q.pad + y * cell, cell + 0.5, cell + 0.5); }));
					const capY = qy + Q.size;
					self.text(c, 'SCAN TO SHARE', qx + Q.size / 2, capY + 50, 42, { fill: 'white' });
					self.text(c, 'YOUR GIF', qx + Q.size / 2, capY + 98, 42, { fill: theme.gold });
					c.restore();
					c.restore();
				});
	}
	self.gifCorner = () => gif.on;   // (whether the gif is up in the corner: the rating makes room for it)

	beatsLib.replay = function (extra) {
		const half = REPLAY.intro + REPLAY.play * REPLAY.handoff;
		return extend({
			id: 'replay',
			world: false,
			length: half + REPLAY.move,
			enter() { gifStart(); },
			update(dt) { gifStep(dt); },
			draw(ctx, bt) { drawGif(ctx, ease(between(bt, half, half + REPLAY.move))); },
		}, extra);
	};

	function star(x, y, r) {
		const pts = [];
		for (let i = 0; i < 10; i++) {
			const a = -Math.PI / 2 + i * Math.PI / 5;
			const rr = i % 2 ? r * 0.45 : r;
			pts.push([x + Math.cos(a) * rr, y + Math.sin(a) * rr]);
		}
		return pts;
	}

	// The rating, at the very end (before 'end', which tells the gamebox the
	// game is over). One rating for the group: HOW WAS IT? and five faces on
	// every wall, sad to happy; the first tap counts. Then, for a low rating
	// (1-3), WHAT WENT WRONG? with reasons to tap (as many as fit) and DONE;
	// for a high one (4-5), straight on. Each part gives up and moves on if
	// nobody taps. Then the end: the carousel. self.feedback() is what was said.
	const RATE_SIDE = { left: 40, width: 1110, scale: 0.88 };
	const RATE_UP = 0.1 * H;   // (everything on the rating screen sits this much above the wall's middle)   // beside the gif in the corner: the rating's room (from the wall's left), and how much it's shrunk to fit
	beatsLib.rate = function (extra) {
		const R = RATE;
		let part = 'faces';     // 'faces' | 'reasons' | 'again' | 'thanks' | 'over'
		let partAt = 0;
		let feedback = null;    // { rating, label, reasons: [], again: id | null }
		let $layer = null;
		self.feedback = () => (feedback ? Object.assign({}, feedback, { reasons: feedback.reasons.slice() }) : null);
		const font = `"${FONT}", sans-serif`;
		const games = () => (IGB.menu || []).filter((id) => !R.notAgain.includes(id)).map((id) => IGB.find(id)).filter(Boolean)
			// this game first
			.sort((a, b) => (b.id === opts.id) - (a.id === opts.id));

		function face(i, on) {
			const f = R.faces[i];
			const ink = on ? '#000' : theme.ink, col = on ? '#000' : f.colour;   // (on: tapped, the standard pressed look: filled with its colour, its features black)
			// the button style (as the pause screen's rows): dark glass, an outline
			// in the face's colour, its features in that colour too (outlined in
			// ink, like the words), and a drop under it
			const drawn = (d, w) => `<path d="${d}" stroke="${ink}" stroke-width="${w + 5}" fill="none" stroke-linecap="round" stroke-linejoin="round"/><path d="${d}" stroke="${col}" stroke-width="${w}" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`;
			const mouth = f.mouth >= 20
				? `<path d="M30 58 Q50 ${58 + f.mouth * 1.6} 70 58 Z" fill="${col}" stroke="${ink}" stroke-width="5" stroke-linejoin="round" paint-order="stroke fill"/>`
				: drawn(`M30 ${64 - f.mouth / 3} Q50 ${64 + f.mouth} 70 ${64 - f.mouth / 3}`, 7);
			const brows = f.brows ? drawn('M28 28 L42 34 M72 28 L58 34', 6) : '';
			const eye = (x) => `<circle cx="${x}" cy="40" r="6.5" fill="${col}" stroke="${ink}" stroke-width="5" paint-order="stroke fill"/>`;
			const ring = 44, line = 100 / 200 * BUTTON.line, drop = 100 / 200 * BUTTON.drop;   // (the face is drawn 200px across)
			return `<svg viewBox="0 0 100 100" width="100%" height="100%" overflow="visible">`
				+ `<circle cx="50" cy="${48 + drop}" r="${ring + line / 2}" fill="rgba(0,0,0,0.45)"/>`
				+ `<circle cx="50" cy="48" r="${ring}" fill="${on ? f.colour : BUTTON.glass}" stroke="${f.colour}" stroke-width="${line}"/>`
				+ `<g transform="translate(0 -2)">${eye(36)}${eye(64)}${brows}${mouth}</g></svg>`;   // (the face on top of it all)
		}

		const big = (text, size = 110) => $('<div>').text(text).css({
			fontSize: size + 'px', letterSpacing: '2px', lineHeight: 1, textAlign: 'center',
			textShadow: '0 9px 0 rgba(0,0,0,0.5)',
			WebkitTextStroke: `7px ${theme.ink}`, paintOrder: 'stroke fill',
		});
		const small = (text) => $('<div>').text(text).css({ fontSize: '40px', color: TYPE.colours.gold, letterSpacing: '2px', WebkitTextStroke: `4px ${theme.ink}`, paintOrder: 'stroke fill' });
		const pill = (text, on, extraCss) => $('<button>').text(text).css(Object.assign({
			padding: '22px 44px', borderRadius: '60px', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', lineHeight: 1,
			...button(on ? TYPE.colours.gold : TYPE.colours.white, 40),
			fontFamily: font, fontSize: '40px', letterSpacing: '1px', cursor: 'pointer', pointerEvents: 'auto',
			transition: 'transform 0.15s',
		}, extraCss));
		const tap = ($b, fn) => $b.on('click', function (e) { e.stopPropagation(); self.fx('tap'); fn(); });

		// Every wall shows the same thing; any wall's tap counts for all.
		// dir: 1, the old block flies up off the walls as the new one flies in
		// from below; 0, a straight swap
		const SWAP = { time: 0.6, ease: 'cubic-bezier(.55,0,.25,1)' };
		function render(dir = 0) {
			const $old = $layer;
			$layer = $('<showtime-rating>').attr('part', part).css({ position: 'absolute', left: 0, top: 0, width: 3 * W + 'px', height: H + 'px', pointerEvents: 'none' }).appendTo(stage.$ui);
			if ($old && dir) {
				const move = `transform ${SWAP.time}s ${SWAP.ease}`;
				$layer.css({ transform: `translateY(${dir * H}px)` });
				void $layer[0].offsetWidth;
				$layer.css({ transition: move, transform: 'none' });
				$old.css({ transition: move, transform: `translateY(${-dir * H}px)`, pointerEvents: 'none' }).find('*').css('pointer-events', 'none');
				stage.timeout(() => $old.remove(), SWAP.time * 1000 + 50);
			} else if ($old) $old.remove();
			if (part === 'over' || part === 'fade') return;
			for (let wall = 0; wall < 3; wall++) {
				// (beside the gif, when it's up in the top right corner: in the room left of it, shrunk to fit)
				const side = gif.on;
				const k = RATE_SIDE.scale;
				const $wall = $('<div>').css({
					position: 'absolute', left: wall * W + (side ? RATE_SIDE.left : 0) + 'px', top: -RATE_UP + 'px', width: (side ? RATE_SIDE.width / k : W) + 'px', height: (side ? H / k : H) + 'px',
					transform: side ? `scale(${k})` : 'none', transformOrigin: 'left top',
					display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '40px',
					fontFamily: font, color: 'white',
				}).appendTo($layer);
				if (part === 'faces') faces($wall);
				else if (part === 'reasons') reasons($wall);
				else if (part === 'thanks') big('THANKS FOR THE FEEDBACK', 96).css({ color: TYPE.colours.gold, maxWidth: W * TEXT_FIT + 'px', textWrap: 'balance' }).appendTo($wall);
				else if (part === 'glad') big('GLAD YOU LIKED IT!', 110).css({ color: TYPE.colours.gold, maxWidth: W * TEXT_FIT + 'px', textWrap: 'balance' }).appendTo($wall);
			}
		}

		function faces($wall) {
			big('HOW WAS IT?').appendTo($wall);
			small('TAP A FACE').appendTo($wall);
			const $row = $('<div>').css({ display: 'flex', gap: '4px', marginTop: '20px' }).appendTo($wall);   // (the faces close together)
			R.faces.forEach(function (f, i) {
				// once rated, the chosen face grows and the rest fade back
				const chosen = feedback && feedback.rating === i + 1;
				const $b = $('<button>').attr({ rating: i + 1, title: f.label }).css({
					display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '18px',
					width: '230px', padding: 0, border: 'none', background: 'none', cursor: 'pointer', pointerEvents: 'auto',
					fontFamily: font, color: 'white', fontSize: '28px', letterSpacing: '1px',
					opacity: feedback && !chosen ? 0.25 : 1, transition: 'opacity 0.2s',   // (the chosen face: filled, never grown)
				}).appendTo($row);
				$('<div>').html(face(i, chosen)).css({ width: '200px', height: '200px' }).appendTo($b);
				$('<div>').text(f.label).css({ color: f.colour, WebkitTextStroke: `5px ${theme.ink}`, paintOrder: 'stroke fill', whiteSpace: 'nowrap' }).appendTo($b);
				tap($b, () => rate(i + 1));
			});
		}

		// Why the low rating, in steps: the reason (tap one), then, for those
		// with more to say, which of them (tap one; no going back). feedback.reasons:
		// [reason] or [reason, detail].
		let topic = null;   // the reason picked, while its details are asked
		function reasons($wall) {
			const $grid = () => $('<div>').css({ display: 'flex', flexDirection: 'column', alignItems: 'stretch', gap: '16px', width: R.reasonW + 'px' }).appendTo($wall);   // (the options stacked, one above another, all as wide)
			if (!topic) {
				big('WHY THE LOW RATING?', 96).appendTo($wall);
				small('TAP ONE').appendTo($wall);
				const $g = $grid();
				R.reasons.forEach(function (r) {
					tap(pill(r.label, false, { width: '100%' }).attr('reason', r.label).appendTo($g), function () {
						feedback.reasons = [r.label];
						if (r.more) { topic = r; partAt = self.bt; render(1); } else finish();
					});
				});
				return;
			}
			big(topic.label + '?', 96).appendTo($wall);   // (the reason picked, asked back: TOO HARD?)
			small('TAP ONE').appendTo($wall);
			const $g = $grid();
			topic.more.forEach(function (detail) {
				tap(pill(detail, false, { width: '100%' }).attr('reason', detail).appendTo($g), function () {
					feedback.reasons = [topic.label, detail];
					finish();
				});
			});
		}

		function go(next, dir = 0) {
			part = next;
			partAt = self.bt;
			render(dir);
		}

		function rate(rating) {
			if (feedback) return;   // one rating for the group: the first tap
			const f = R.faces[rating - 1];
			feedback = { rating, label: f.label, reasons: [], again: null };
			self.fx(rating >= 4 ? 'rateHigh' : 'rateLow');
			console.log('Rating:', rating, f.label);
			if (IGB.log) IGB.log(`Rated ${f.label} (${rating})`);
			// a moment to see the face picked, then on
			render();
			stage.timeout(() => { if ($layer && part === 'faces') { if (rating <= R.low) go('reasons', 1); else go('glad', 1); } }, R.picked * 1000);   // (a good rating: straight to GLAD YOU LIKED IT!)
		}

		function finish() {
			if (feedback && feedback.reasons.length) {
				console.log('Feedback:', feedback.reasons.join(', '));
				if (IGB.log) IGB.log('Feedback: ' + feedback.reasons.join(', '));
			}
			go('thanks', 1);   // THANKS FOR THE FEEDBACK flying in as the last selection flies up and away
		}

		function clear() {
			if ($layer) $layer.remove();
			$layer = null;
		}

		return extend({
			id: 'rate',
			world: false,
			length: Infinity,
			done: () => part === 'over',
			enter() {
				part = 'faces';
				partAt = 0;
				feedback = null;
				topic = null;
				self.blackout = 0.35;
				gif.on = gif.on && seen[seen.length - 2] === 'replay';   // (the gif stays up in the corner, if it's just come from the replay)
				render();
			},
			exit() { clear(); gif.on = false; },
			update(dt, bt) {
				if (gif.on) gifStep(dt);
				const age = bt - partAt;
				if (part === 'faces' && age > R.wait.faces) go('over');
				if (part === 'reasons' && age > R.wait.reasons) finish();
				// THANKS FOR THE FEEDBACK (a low rating) or GLAD YOU LIKED IT! (a good
				// one) holds, then everything fades away, then on to the end
				if ((part === 'thanks' && age > R.thanks) || (part === 'glad' && age > R.glad)) {
					part = 'fade';
					partAt = bt;
					if ($layer) $layer.css({ transition: `opacity ${R.fade}s`, opacity: 0 });
				}
				if (part === 'fade' && age > R.fade) part = 'over';
			},
			draw(ctx, bt) {
				// (the gif fading away with the rest, at the end)
				ctx.save();
				if (part === 'fade' || part === 'over') ctx.globalAlpha = 1 - clamp((bt - partAt) / R.fade, 0, 1);
				drawGif(ctx, 1);
				ctx.restore();
			},
		}, extra);
	};

	// The end, where the show stays until the game is stopped: THANKS FOR
	// PLAYING!, the other games going round in a carousel of screenshots
	// (assets/shared/screens/<id>.jpg, made by tools/screens.mjs) for ever, and
	// BOOK YOUR SESSION AT THE KIOSK. The game hands back as it starts
	// (extra.enter is the place to call IGB.complete).
	beatsLib.end = function (extra) {
		const CAROUSEL = { w: 1296, h: 810, side: 668, small: 0.2, title: 92, every: 2.8, words: 50, kiosk: 40, top: 50 };   // (a card's screenshot size; on each wall, how far its side cards sit from the middle one, and how small they are; the title's size on the featured card; seconds between steps; words: the end's lines' size; kiosk: the kiosk line's, small below them; top: how far down the cards start)
		let $layer = null;
		const games = () => (IGB.menu || []).filter((id) => !RATE.notAgain.includes(id) && id !== opts.id).map((id) => IGB.find(id)).filter(Boolean);   // (the others: they've just played this one)

		// A game's card: its screenshot, a thick white foot with its title in it
		function card(g) {
			const $slide = $('<div>').attr('slide', g.id).css({ flex: 'none' });
			const $shot = $('<div>').css({
				position: 'relative', width: CAROUSEL.w + 'px', height: CAROUSEL.h + 'px', overflow: 'hidden',   // (no outline, square corners)
				background: `#1a1030 url("assets/shared/screens/${g.id}.jpg") center / cover`,   // (its screenshot, until its clip is playing)
				boxShadow: '0 18px 40px rgba(0,0,0,0.55)',
			}).appendTo($slide);
			// a short clip of it being played, looping (made by tools/clips.mjs)
			$('<video muted loop autoplay playsinline preload="auto">').attr('src', `assets/shared/clips/${g.id}.webm`).css({
				position: 'absolute', left: 0, top: 0, width: '100%', height: '100%', objectFit: 'cover',
			}).on('error', function () { $(this).remove(); }).appendTo($shot);
			// its name, as its title drop has it (manifest: title.lines, title.font), in its bottom right corner: shown only while it's the featured card
			const lines = (g.title && g.title.lines) || [{ text: g.name.toUpperCase(), fill: TYPE.colours.white }];
			const size = lines.length > 1 ? CAROUSEL.title * 0.85 : CAROUSEL.title;
			const $title = $('<div>').attr('title-drop', '').css({
				position: 'absolute', right: '26px', bottom: '18px', zIndex: 1, opacity: 0, transition: 'opacity 0.4s',
				display: 'flex', flexDirection: 'column', alignItems: 'flex-end',
				fontFamily: `"${(g.title && g.title.font) || FONT}", "${FONT}", sans-serif`, lineHeight: 0.95, whiteSpace: 'nowrap', textAlign: 'right',
			}).appendTo($shot);
			lines.forEach(function (line) {
				const look = (pt) => ({
					fontSize: size + 'px', color: pt.fill || line.fill || 'white',
					WebkitTextStroke: `${Math.round(size * 0.14)}px ${theme.ink}`, paintOrder: 'stroke fill',
					textShadow: `0 ${Math.round(size * 0.09)}px 0 rgba(0,0,0,0.55), 0 0 ${Math.round(size * 0.5)}px ${pt.glow || line.glow || 'transparent'}`,
				});
				const $line = $('<div>').appendTo($title);
				if (line.parts) for (const pt of line.parts) $('<span>').text(pt.text).css(look(pt)).appendTo($line);   // (one word in coloured pieces)
				else $line.text(line.text).css(look({}));
			});
			return $slide;
		}

		function build() {
			if ($layer) $layer.remove();
			$layer = $('<showtime-end>').css({ position: 'absolute', left: 0, top: 0, width: 3 * W + 'px', height: H + 'px', pointerEvents: 'none', opacity: 0, transition: 'opacity 1.6s ease' }).appendTo(stage.$ui);
			stage.timeout(() => $layer && $layer.css({ opacity: 1 }), 30);   // (fading gently into view)
			const list = games();
			const cardH = CAROUSEL.h;
			let $space = null;
			for (let wall = 0; wall < 3; wall++) {
				const $wall = $('<div>').css({
					position: 'absolute', left: wall * W + 'px', top: 0, width: W + 'px', height: H + 'px',
					display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-start', gap: '0px', paddingTop: CAROUSEL.top + 'px', boxSizing: 'border-box',   // (the cards up near the top, the kiosk line small under them)
					fontFamily: `"${FONT}", sans-serif`, color: 'white',
				}).appendTo($layer);
				// the two lines, alike: one size, one treatment (no more than 70% of the wall across)
				const words = (text, colour, size = CAROUSEL.words) => $('<div>').text(text).css({
					fontSize: size + 'px', letterSpacing: '2px', lineHeight: 1.05, textAlign: 'center', maxWidth: W * TEXT_FIT + 'px', textWrap: 'balance', color: colour,
					textShadow: `0 ${Math.round(size * 0.09)}px 0 rgba(0,0,0,0.5)`, WebkitTextStroke: `${Math.max(4, Math.round(size * 0.1))}px ${theme.ink}`, paintOrder: 'stroke fill',
				});
				$space = $('<div>').css({ height: cardH + 'px', width: '10px', flex: 'none' }).appendTo($wall);   // (room for the cards, flowing past behind)
				// the kiosk: book another session, in the middle of the room left under the cards
				const $rest = $('<div>').css({ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', width: '100%' }).appendTo($wall);
				words('BOOK YOUR SESSION AT THE KIOSK', TYPE.colours.gold, CAROUSEL.kiosk).attr('kiosk', '').appendTo($rest);
			}
			if (!list.length) return;
			// the cards: one long line of them across all three walls, three to a
			// wall (the middle one big, its neighbours smaller and fainter), so
			// each wall features a different game; every so often the whole line
			// steps one along, right to left, round and round for ever
			$strip = $('<div>').attr('carousel', '').css({ position: 'absolute', left: 0, top: $space[0].offsetTop + 'px', width: 3 * W + 'px', height: cardH + 'px' }).appendTo($layer);
			cards = [];
			step = 0;
			cycle = makeCycle(list);
			for (let i = SLOTS[0]; i <= SLOTS[1]; i++) cards.push(placeCard(card(cycle[mod(i, cycle.length)]).appendTo($strip), i, true));
		}
		const SLOTS = [-1, 9];   // (the slots kept filled: one off each end, to slide in from and out to)
		const mod = (a, n) => ((a % n) + n) % n;
		let $strip = null;
		let cards = [];          // { $el, slot }
		let step = 0;
		let cycle = [];
		// The order they come round in: the games, but never a length that would
		// feature the same game on two walls at once (the walls' middles are 3
		// apart): when the count's a multiple of 3, one game comes round twice,
		// placed so it's never next to itself or on two walls together.
		function makeCycle(list) {
			const n = list.length;
			if (n < 3 || n % 3) return list.slice();
			for (let j = 1; j < n - 1; j++) {
				const a = n - j, b = n + 1 - a;   // (its two gaps round the loop)
				if (![3, 6].includes(a) && ![3, 6].includes(b)) return list.concat([list[j]]);
			}
			return list.concat(list.slice(0, 1));
		}
		// a slot's place: wall floor(slot / 3), and in it left, middle or right
		function slotX(i) {
			const w = Math.floor(i / 3), side = mod(i, 3) - 1;
			return w * W + W / 2 + side * CAROUSEL.side;
		}
		function placeCard($el, slot, instant) {
			const mid = mod(slot, 3) === 1;
			if (instant) $el.css('transition', 'none');
			$el.css({
				position: 'absolute', left: 0, top: 0,
				transform: `translateX(${slotX(slot) - CAROUSEL.w / 2}px) scale(${mid ? 1 : CAROUSEL.small})`, transformOrigin: 'center center',
				opacity: mid ? 1 : 0.55, zIndex: mid ? 2 : 1,
			});
			$el.find('[title-drop]').css({ opacity: mid ? 1 : 0, transitionDelay: mid ? '0.6s' : '0s' });   // (its title, only once it's featured)
			if (instant) { void $el[0].offsetWidth; $el.css('transition', 'transform 0.8s cubic-bezier(.4,0,.2,1), opacity 0.8s'); }
			return { $el, slot };
		}
		function stepCards() {
			const list = games();
			if (!$strip || !list.length) return;
			step++;
			for (const c of cards) {
				c.slot--;
				if (c.slot < SLOTS[0]) {
					// off the left end: back in at the right, as the game that's next along
					c.$el.remove();
					c.$el = card(cycle[mod(SLOTS[1] + step, cycle.length)]).appendTo($strip);
					c.slot = SLOTS[1];
					placeCard(c.$el, c.slot, true);
				} else placeCard(c.$el, c.slot);
			}
		}

		return extend({
			id: 'end',
			world: false,
			length: Infinity,
			enter() {
				self.blackout = 0.35;
				self.fx('thanks');
				build();
			},
			exit() {
				if ($layer) $layer.remove();
				$layer = null;
				$strip = null;
			},
			update(dt, bt) {
				// one step along, every so often
				if (Math.floor(bt / CAROUSEL.every) !== Math.floor((bt - dt) / CAROUSEL.every)) stepCards();
			},
		}, extra);
	};

	/* ---------- for tests ---------- */

	self.state = function () {
		const v = camera.view();
		return {
			beat: self.beat, bt, seen: seen.slice(), camera: v, timeScale: self.timeScale,
			clockShown: clock.shown, samples: track.length, marks: marks.slice(),
			board: board ? { rank: board.rank, total: board.total } : null,
			visors: self.visorState ? self.visorState() : null,
			feedback: self.feedback ? self.feedback() : null,
		};
	};

	self.fini = function () {
		if (ac && ac.state !== 'closed') ac.close().catch(() => {});
		ac = false;
		audio.stopAll();
	};
	stage.own(self.fini);
};

// The default look: deep purple night, magenta and violet lights, gold.
// The type every show uses: its sizes (world units) and colours. Text of any
// other size or colour snaps to these; players' colours are kept.
Showtime.TYPE = {
	font: 'Lexend',   // (Lexend Medium: only its 500 weight is loaded, so it's what every weight draws)
	sizes: [28, 40, 56, 80, 110, 160, 220],   // caption, small, body, large, heading, hero, display
	colours: {
		white: '#ffffff',
		gold: '#ffd23f',       // highlights, winners
		red: '#ff5470',        // warnings, losses
		green: '#3cdc7a',      // go, success
		dim: '#aab4cc',        // secondary lines
		ink: '#140a26',        // dark text on a light panel (and every outline)
	},
};

Showtime.THEME = {
	accent: '#ff4fd8',
	accent2: '#8a3dff',
	gold: '#ffe14d',
	ink: '#12052a',
	sky: ['#0a0320', '#2a0d4a'],
	font: 'Lexend',   // (Lexend Medium: only its 500 weight is loaded, so it's what every weight draws)
	panel: 'rgba(30,12,60,0.85)',      // the leaderboard's rows and the replay's room
	floor: 'rgba(8,2,20,0.7)',         // under the podium
	glow: 'rgba(255,79,216,0.35)',     // rising from the foot of the backdrop (rgba)
};
