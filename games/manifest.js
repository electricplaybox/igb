/*
 * Every prototype, grouped into the hub's folders. The hub's home screen is a
 * row of folders; tap one to open it and see its games.
 *
 * A folder:
 *   folder  its name, shown under it and at the top when it's open
 *   color   the folder's tint (optional)
 *   note    a line shown under the open folder's name (optional)
 *   games   its games, in order; { section: 'Name' } starts a labelled group
 *
 * A game:
 *   id     the game's file is games/<id>.js and its assets are in assets/<id>/
 *   name   shown in the menu
 *   icon   menu icon (optional; initials otherwise)
 *   file   only when the file is named differently (two games sharing one file)
 *   module true for an ES module (three.js games)
 *   css    true to load games/<id>.css too (most games draw on canvas and need none)
 *   libs   optional libraries: 'matter', 'quaternion'
 *   title  the title drop's lines (Showtime games)
 *   box    how the game's mystery box looks in Box Party:
 *          { color, bg (a CSS background), note, name (to override the label) }
 *   hidden true to leave it off the hub (it still runs by #id, and the Studio sees it)
 *   page   instead of a game file: a page of its own that the hub opens;
 *          it and its icon load from GitHub Pages wherever the hub runs
 *
 * To add a prototype: copy games/_template.js to games/<id>.js and add an
 * entry to the folder it belongs in (new games: 10-Minute Games).
 */
IGB.manifest = [

	{ folder: '10-Minute Games', color: '#ffcf3f', games: [
		{ id: 'rubiks-escape', name: "Rubik's Escape", icon: 'assets/icons/rubiks-escape.png', file: 'games/rubiks-escape/index.js', module: true,
			title: { lines: [{ text: "RUBIK'S", font: 'Bungee', scale: 1.2, parts: [{ text: 'R', fill: '#e8283a', glow: '#e8283a' }, { text: 'U', fill: '#ff7a1a', glow: '#ff7a1a' }, { text: 'B', fill: '#ffd21a', glow: '#ffd21a' }, { text: 'I', fill: '#16c060', glow: '#16c060' }, { text: 'K', fill: '#1f6bff', glow: '#1f6bff' }, { text: "'S", fill: '#f4f4f0', glow: '#5ff4ff' }] }, { text: 'ESCAPE', fill: '#5ff4ff', glow: '#ff3df0', font: 'Bungee' }], font: 'Bungee' }, box: { color: '#5ff4ff', bg: '#05031a', note: 'PUZZLE' } },
		{ id: 'grub-o-tron', name: 'Fission Chips', icon: 'assets/icons/grub-o-tron.png', module: true,
			title: { lines: [{ text: 'FISSION', fill: '#c8ff5a', glow: '#3cff7a', font: 'Monoton' }, { text: 'CHIPS', fill: '#FC1992', glow: '#9E00FF', font: 'Rubik Wet Paint' }] }, box: { color: '#9dff3a', bg: '#200033', note: 'CO-OP' } },
		{ id: 'temple-of-coins', name: 'Temple of Coins', icon: 'assets/icons/temple-of-coins.png', file: 'games/temple-of-coins.js', module: true,
			title: { lines: [{ text: 'TEMPLE', fill: '#ffd34d', glow: '#ff9a1f', font: 'Bungee', scale: 1.25 }, { text: 'OF COINS', fill: '#ffd34d', glow: '#ff9a1f', font: 'Bungee', scale: 0.94, gap: 0.78 }], font: 'Bungee' }, box: { color: '#ffd34d', bg: '#2a1708', note: 'TREASURE' } },
		{ id: 'dream-catcher', name: 'Dream Catcher', icon: 'assets/icons/dream-catcher.png', file: 'games/dream-catcher.js', module: true,
			title: { lines: [{ text: 'DREAM', fill: '#d6b8ff', glow: '#9a6bff', font: 'Knewave', scale: 1.2 }, { text: 'CATCHER', fill: '#ffe9a8', glow: '#ff9ad6', font: 'Knewave' }], font: 'Knewave' }, box: { color: '#d6b8ff', bg: '#0c1238', note: 'NIGHT' } },
		{ id: 'boogie-woods', name: 'GrooveWood', icon: 'assets/icons/boogie-woods.png', file: 'games/boogie-woods/index.js', module: true,
			// (one word, kept together: GROOVE in hot pink, WOOD in leaf green)
			title: { lines: [{ text: 'GROOVEWOOD', font: 'Shrikhand', scale: 1.25, parts: [{ text: 'GROOVE', fill: '#ff5fb0', glow: '#ff2a8a' }, { text: 'WOOD', fill: '#a8ff3e', glow: '#1fbf6a' }] }], font: 'Shrikhand' },
			box: { color: '#a8ff3e', bg: '#1a0b2e', note: 'MUSIC' } },
		{ id: 'small-talk', name: 'Small Talk', icon: 'assets/icons/small-talk.png', file: 'games/small-talk/index.js', module: true,
			title: { lines: [{ text: 'SMALL', fill: '#f6f1dc', glow: '#ff3ad0', font: 'VCRFONT' }, { text: 'TALK', fill: '#ffd166', glow: '#3ad8ff', font: 'VCRFONT' }], font: 'VCRFONT' }, box: { color: '#ff6fa8', bg: '#2a0f1c', note: 'MEMORY' } },
		{ id: 'melody-canvas', name: 'Melody Canvas', icon: 'assets/icons/melody-canvas.png',
			title: { lines: [{ text: 'Melody', fill: '#3f9e7f', glow: '#26241f', font: 'Shrikhand' }, { text: 'Canvas', fill: '#d0653f', glow: '#26241f', font: 'Shrikhand' }], font: 'Shrikhand' }, box: { color: '#26241f', bg: '#f4f1ea', note: 'MUSIC' } },
		{ id: 'riddler-says', name: 'Riddler Says', icon: 'assets/icons/riddler-says.png', file: 'games/riddler-says.js',
			title: { lines: [{ text: 'RIDDLER', fill: '#39ff14', glow: '#39ff14', font: 'VCRFONT' }, { text: 'SAYS', fill: '#ffffff', glow: '#39ff14', font: 'VCRFONT' }], font: 'VCRFONT' }, box: { color: '#39ff14', bg: '#0b1a07', note: 'PUZZLE' } },
		{ id: 'red-light-green-light', name: 'Red Light Green Light', icon: 'assets/icons/red-light-green-light.png',
			file: 'games/red-light-green-light/index.js', module: true,
			title: { lines: [{ text: 'RED LIGHT', fill: '#ff3640', glow: '#ff3640' }, { text: 'GREEN LIGHT', fill: '#27d96b', glow: '#27d96b' }] }, box: { color: '#e5287a', bg: '#1d7a63', note: 'SURVIVAL' } },
		{ id: 'gwi-ma-showdown', name: 'Gwi-Ma Showdown', icon: 'assets/icons/gwi-ma-showdown.png',
			title: { lines: [{ text: 'GWI-MA', fill: '#ff4fd8', glow: '#ff3d7a' }, { text: 'SHOWDOWN', fill: '#ffe14d', glow: '#ff7a3d' }] }, box: { color: '#ff3df0', bg: '#12051f', note: 'BOSS' } },
	] },

	{ folder: 'Sonic', color: '#2f7cf0', games: [
		{ id: 'loop-island', name: 'Sonic Dash', icon: 'assets/icons/sonic-dash.png', file: 'games/loop-island/index.js', module: true,
			title: { lines: [{ text: 'SONIC', fill: '#2f7cf0', glow: '#3cd6ff', font: 'Nise Sega Sonic' }, { text: 'DASH', fill: '#ff3d3d', glow: '#ff7a3d', font: 'Nise Sega Sonic' }], font: 'Nise Sega Sonic' }, box: { color: '#ffe14a', bg: '#2f7cf0', note: 'SPEED' } },
		{ id: 'quill-relay', name: 'Sonic Classic', icon: 'assets/icons/sonic-classic.png', file: 'games/quill-relay/index.js', module: true,
			title: { lines: [{ text: 'SONIC', fill: '#2f7cf0', glow: '#3cd6ff', font: 'Nise Sega Sonic' }, { text: 'CLASSIC', fill: '#ffd23a', glow: '#ff7a3d', font: 'Nise Sega Sonic' }], font: 'Nise Sega Sonic' }, box: { color: '#ffd23a', bg: '#2f7cf0', note: 'RELAY' } },
		{ id: 'twin-tail-tower', name: 'Tails Jump', icon: 'assets/icons/sonic-tails.png', file: 'games/twin-tail-tower/index.js', module: true,
			title: { lines: [{ text: 'TAILS', fill: '#ff9a2b', glow: '#ffd23f', font: 'Nise Sega Sonic' }, { text: 'JUMP', fill: '#2f7cf0', glow: '#3cd6ff', font: 'Nise Sega Sonic' }], font: 'Nise Sega Sonic' }, box: { color: '#ff9a2b', bg: '#5fb8ff', note: 'CLIMB' } },
		{ id: 'tails-escape', name: 'Tails Escape', icon: 'assets/icons/tails-escape.png', file: 'games/tails-escape/index.js', module: true,
			title: { lines: [{ text: 'TAILS', fill: '#ff9a2b', glow: '#ffd23f', font: 'Nise Sega Sonic' }, { text: 'ESCAPE', fill: '#ff3d3d', glow: '#ff7a3d', font: 'Nise Sega Sonic' }], font: 'Nise Sega Sonic' }, box: { color: '#ffb02b', bg: '#23262d', note: 'DODGE' } },
		{ id: 'iron-stride', name: 'Sonic Robot', icon: 'assets/icons/sonic-robot.png', file: 'games/iron-stride/index.js', module: true,
			title: { lines: [{ text: 'SONIC', fill: '#2f7cf0', glow: '#3cd6ff', font: 'Nise Sega Sonic' }, { text: 'ROBOT', fill: '#ff3b30', glow: '#e23a2e', font: 'Nise Sega Sonic' }], font: 'Nise Sega Sonic' }, box: { color: '#e23a2e', bg: '#16171b', note: 'MECH' } },
		{ id: 'knuckles-quest', name: 'Knuckles Quest', icon: 'assets/icons/knuckles-quest.png', file: 'games/knuckles-quest/index.js', module: true,
			title: { lines: [{ text: 'KNUCKLES', fill: '#d8262e', glow: '#ff6a3d', font: 'Nise Sega Sonic' }, { text: 'QUEST', fill: '#2dff7a', glow: '#2dff7a', font: 'Nise Sega Sonic' }], font: 'Nise Sega Sonic' }, box: { color: '#2dff7a', bg: '#d8262e', note: 'EXPLORE' } },
		{ id: 'super-sonic-battle', name: 'Super Sonic Battle', icon: 'assets/icons/super-sonic-battle.png', file: 'games/super-sonic-battle/index.js', module: true,
			title: { lines: [{ text: 'SUPER SONIC', fill: '#ffc21a', glow: '#ffe14a', font: 'Nise Sega Sonic' }, { text: 'BATTLE', fill: '#ff3d3d', glow: '#ff7a3d', font: 'Nise Sega Sonic' }], font: 'Nise Sega Sonic' }, box: { color: '#ffc21a', bg: '#1a2a8a', note: 'BOSS' } },
		{ id: 'sonic-characters', name: 'Sonic Characters', icon: 'assets/icons/sonic-characters.png', file: 'games/sonic-characters/index.js', module: true,
			box: { color: '#5ad1ff', bg: '#1a1f2e', note: 'SANDBOX' } },
	] },


	{ folder: 'Batman', color: '#ffe14a', games: [
		{ id: 'riddler', name: 'Riddler', icon: 'assets/icons/riddler.png', file: 'games/riddler.js' },
		// (ported from the old platform, Dec 2026)
		{ id: 'grappler', name: 'Grappler', icon: 'assets/icons/grappler.png' },
		{ id: 'batman-driving', name: 'Driving', icon: 'assets/icons/batman-driving.png' },
		{ id: 'batarang', name: 'Batarang', icon: 'assets/icons/batarang.png' },
	] },



	{ folder: 'Box Party', color: '#40B0ED', games: [
		{ id: 'box-party', name: 'Box Party', icon: 'assets/icons/box-party.png', css: true },
		{ id: 'name-entry', name: 'Name Entry', icon: 'assets/icons/name-entry.png', css: true },
		{ id: 'minigame-score', name: 'Minigame Score', icon: 'assets/icons/minigame-score.png' },
		{ id: 'final-frenzy', name: 'Final Frenzy', icon: 'assets/icons/final-frenzy.png',
			box: { name: '', color: 'white', bg: 'url(assets/shared/bg-cosmos.gif) center / cover' } },
		{ id: 'finale-sequence', name: 'Finale Sequence', icon: 'assets/icons/finale-sequence.png',
			box: { name: '', color: 'white', bg: 'url(assets/shared/bg-cosmos.gif) center / cover' } },
		{ id: 'coconut-climbers', name: 'Coconut Climbers', icon: 'assets/icons/coconut-climbers.png',
			box: { color: 'white', bg: 'url(assets/box-party/cube-coconut.png) center / cover', note: 'HIGH ENERGY' } },
		{ id: 'mystery-maze', name: 'Mystery Maze', icon: 'assets/icons/mystery-maze.png',
			box: { color: 'white', bg: 'url(assets/box-party/cube-mystery.png) center / cover' } },
		{ id: 'volley-heads', name: 'Volley Heads', icon: 'assets/icons/volley-heads.png', file: 'games/heads.js',
			box: { color: 'white', bg: 'url(assets/box-party/cube-volleyball.png) center / cover' } },
		{ id: 'soccer-heads', name: 'Soccer Heads', icon: 'assets/icons/soccer-heads.png', file: 'games/heads.js',
			box: { color: 'white', bg: 'url(assets/box-party/cube-soccer.png) center / cover' } },
		{ id: 'bongo-bounce', name: 'Bongo Bounce', icon: 'assets/box-party/icon-drum.png',
			box: { color: 'white', bg: 'url(assets/box-party/icon-drum.png) center / cover' } },
		{ id: 'melody-match', name: 'Melody Match', icon: 'assets/icons/melody-match.png',
			box: { color: 'white', bg: 'url(assets/box-party/icon-drum.png) center / cover' } },
		{ id: 'coin-chaos', name: 'Coin Chaos', icon: 'assets/box-party/icon-coin-chaos.png',
			box: { color: 'white', bg: 'url(assets/box-party/icon-coin-chaos.png) center / cover', note: 'HIGH ENERGY' } },
		{ id: 'the-claw', name: 'The Claw', icon: 'assets/icons/the-claw.png' },
		{ id: 'painter-panic', name: 'Painter Panic', icon: 'assets/icons/painter-panic.png',
			box: { color: 'red', bg: 'red' } },
		{ id: 'cardboard-cutout', name: 'Cardboard Cutout', icon: 'assets/icons/cardboard-cutout.png',
			box: { color: 'brown', bg: 'brown' } },
		{ id: 'stubble-trouble', name: 'Stubble Trouble', icon: 'assets/icons/stubble-trouble.png',
			box: { color: 'brown', bg: 'brown' } },
		{ id: 'milkers', name: 'Milkers', icon: 'assets/box-party/icon-milk.png',
			box: { color: '#40B0ED', bg: 'url(assets/box-party/icon-milk.png) center / cover', note: 'HIGH ENERGY' } },
		{ id: 'popcorn-panhandlers', name: 'Popcorn Panhandlers', icon: 'assets/icons/popcorn-panhandlers.png',
			box: { color: '#40B0ED', bg: 'url(assets/box-party/cube-popcorn.png) center / cover' } },
		{ id: 'plummet-panic', name: 'Plummet Panic', icon: 'assets/icons/plummet-panic.png',
			box: { color: 'white', bg: 'url(assets/box-party/icon-drum.png) center / cover' } },
		{ id: 'cookie-cutter', name: 'Cookie Cutter', icon: 'assets/icons/cookie-cutter.jpg',
			box: { color: 'orange', bg: 'url(assets/icons/cookie-cutter.jpg) center / cover' } },   // (the same picture as its icon)
		{ id: 'find-my-meep', name: 'Find My Meep', icon: 'assets/icons/find-my-meep.png',
			box: { color: 'white', bg: 'gray' } },
		{ id: 'town-fair', name: 'Town Fair', icon: 'assets/icons/town-fair.png',
			box: { color: 'white', bg: 'gray' } },
		{ id: 'goal-patrol', name: 'Goal Patrol', icon: 'assets/icons/goal-patrol.png',
			box: { color: 'white', bg: 'gray' } },
		{ id: 'bowling-bonanza', name: 'Bowling Bonanza', icon: 'assets/icons/bowling-bonanza.png',
			box: { color: 'white', bg: 'gray' } },
		{ id: 'cupping-balls', name: 'Cupping Balls', icon: 'assets/icons/cupping-balls.png' },
		{ id: 'ball-spin', name: 'Ball Spin', icon: 'assets/icons/ball-spin.png' },
		{ id: 'pump-pop', name: 'Pump Pop', icon: 'assets/icons/pump-pop.png' },
		{ id: 'boom-chain', name: 'Boom Chain', icon: 'assets/icons/boom-chain.png' },
		{ id: 'roulette-runner', name: 'Roulette Runner', icon: 'assets/icons/roulette-runner.png' },
	] },

	{ folder: 'Experiments', color: '#9be15d', games: [
		// (ported from the old platform, Dec 2026)
		{ id: 'adventure', name: 'Adventure', icon: 'assets/icons/adventure.png' },
		{ id: 'tiny-tennis', name: 'Tiny Tennis', icon: 'assets/icons/tiny-tennis.png' },
		{ id: 'i-dont-know-much', name: 'I Don\'t Know Much', icon: 'assets/icons/i-dont-know-much.png' },
		{ id: 'maze-scroller', name: 'Maze Scroller', icon: 'assets/icons/maze-scroller.png' },
	] },

	{ folder: 'Tools', color: '#b8c2cc', games: [
		{ id: 'show-debug', name: 'UX Demo', icon: 'assets/icons/ux-demo.svg', file: 'games/show-debug.js', module: true,   // (its title drop: WACKY STACKY)
			title: { lines: [{ text: 'WACKY', fill: 'white', glow: '#9E00FF', font: 'Bend 2 Squares', scale: 1.85 }, { text: 'STACKY', rainbow: true, font: 'Bend 2 Squares OL2', scale: 1.85, gap: 0.8 }], font: 'Bend 2 Squares' }, box: { color: '#ffb21f', bg: '#0b1022', note: 'DEMO' } },
		{ id: 'touch-tracking', name: 'Touch & Track', icon: 'assets/icons/touch-tracking.svg', file: 'games/touch-tracking.js',
			box: { color: '#ff3d8a', bg: '#070a12', note: 'DEMO' } },
		{ id: 'gaze-test', name: 'Gaze Test', icon: 'assets/icons/gaze-test.svg', file: 'games/gaze-test/index.js', module: true,
			box: { color: '#2dd4ff', bg: '#0d1118', note: 'TOOL' } },
		// (the example of a game built on a scene made in the Studio, studio.html)
		{ id: 'scene-demo', name: 'Studio Scene', file: 'games/scene-demo/index.js', module: true, hidden: true,
			box: { color: '#5ad1ff', bg: '#141826', note: 'STUDIO' } },
		{ id: 'template', name: 'Template', file: 'games/_template.js', hidden: true },
	] },
];

// The featured games: the ones the end screens suggest playing next, and the
// virtual gamebox's bots play. (The hub shows every game, in its folder.)
IGB.menu = ['grub-o-tron', 'red-light-green-light', 'temple-of-coins', 'dream-catcher', 'boogie-woods', 'loop-island', 'quill-relay', 'iron-stride', 'twin-tail-tower', 'tails-escape', 'knuckles-quest', 'super-sonic-battle', 'sonic-characters', 'small-talk', 'riddler-says', 'melody-canvas', 'show-debug', 'gaze-test', 'touch-tracking'];

// The music tracks, on or off everywhere: every music-*.mp3 (the show's music
// included). Tunes the games synthesise (the doll's song),
// sound effects and voices play either way. Off for now.
IGB.music = false;

// <icon-sheet> (written by tools/icon-sheet.mjs: don't edit by hand)
IGB.iconSheet = {
	file: 'assets/icons/sheet.webp',
	cell: 160, pad: 2, cols: 8, rows: 8,
	cells: {
		'assets/icons/rubiks-escape.png': [0, 0],
		'assets/icons/grub-o-tron.png': [1, 0],
		'assets/icons/temple-of-coins.png': [2, 0],
		'assets/icons/dream-catcher.png': [3, 0],
		'assets/icons/boogie-woods.png': [4, 0],
		'assets/icons/small-talk.png': [5, 0],
		'assets/icons/melody-canvas.png': [6, 0],
		'assets/icons/riddler-says.png': [7, 0],
		'assets/icons/red-light-green-light.png': [0, 1],
		'assets/icons/gwi-ma-showdown.png': [1, 1],
		'assets/icons/sonic-dash.png': [2, 1],
		'assets/icons/sonic-classic.png': [3, 1],
		'assets/icons/sonic-tails.png': [4, 1],
		'assets/icons/tails-escape.png': [5, 1],
		'assets/icons/sonic-robot.png': [6, 1],
		'assets/icons/knuckles-quest.png': [7, 1],
		'assets/icons/super-sonic-battle.png': [0, 2],
		'assets/icons/sonic-characters.png': [1, 2],
		'assets/icons/riddler.png': [2, 2],
		'assets/icons/grappler.png': [3, 2],
		'assets/icons/batman-driving.png': [4, 2],
		'assets/icons/batarang.png': [5, 2],
		'assets/icons/box-party.png': [6, 2],
		'assets/icons/name-entry.png': [7, 2],
		'assets/icons/minigame-score.png': [0, 3],
		'assets/icons/final-frenzy.png': [1, 3],
		'assets/icons/finale-sequence.png': [2, 3],
		'assets/icons/coconut-climbers.png': [3, 3],
		'assets/icons/mystery-maze.png': [4, 3],
		'assets/icons/volley-heads.png': [5, 3],
		'assets/icons/soccer-heads.png': [6, 3],
		'assets/box-party/icon-drum.png': [7, 3],
		'assets/icons/melody-match.png': [0, 4],
		'assets/box-party/icon-coin-chaos.png': [1, 4],
		'assets/icons/the-claw.png': [2, 4],
		'assets/icons/painter-panic.png': [3, 4],
		'assets/icons/cardboard-cutout.png': [4, 4],
		'assets/icons/stubble-trouble.png': [5, 4],
		'assets/box-party/icon-milk.png': [6, 4],
		'assets/icons/popcorn-panhandlers.png': [7, 4],
		'assets/icons/plummet-panic.png': [0, 5],
		'assets/icons/cookie-cutter.jpg': [1, 5],
		'assets/icons/find-my-meep.png': [2, 5],
		'assets/icons/town-fair.png': [3, 5],
		'assets/icons/goal-patrol.png': [4, 5],
		'assets/icons/bowling-bonanza.png': [5, 5],
		'assets/icons/cupping-balls.png': [6, 5],
		'assets/icons/ball-spin.png': [7, 5],
		'assets/icons/pump-pop.png': [0, 6],
		'assets/icons/boom-chain.png': [1, 6],
		'assets/icons/roulette-runner.png': [2, 6],
		'assets/icons/adventure.png': [3, 6],
		'assets/icons/tiny-tennis.png': [4, 6],
		'assets/icons/i-dont-know-much.png': [5, 6],
		'assets/icons/maze-scroller.png': [6, 6],
		'assets/icons/ux-demo.svg': [7, 6],
		'assets/icons/touch-tracking.svg': [0, 7],
		'assets/icons/gaze-test.svg': [1, 7],
	},
};
// </icon-sheet>
