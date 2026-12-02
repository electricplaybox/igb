/*
 * The launcher: the menu of prototypes, and the frame a game runs in.
 *
 *   index.html                    the menu
 *   index.html#coconut-climbers   straight into a game
 *   index.html?coconut-climbers   the same (an old display name such as
 *                                 ?Coconut%20Climbers works too)
 *
 * Games switch in place: the running game is stopped through its stage
 * (timers, sounds and DOM go with it) and the next one starts. Links use
 * #id rather than reloading, so it also works inside a published artifact,
 * whose frame never sees the query string.
 */
$(function () {

	const $igb = $('igb');
	const $world = $('igb-world');
	const $menu = $('igb-menu');
	const $log = $('igb-log');

	let game;          // the running game
	let gameKey;       // its id, for the restart button
	let starting = 0;  // bumped on every switch, so a slow load can't land late

	/* ---------- scaling ---------- */

	function resize() {
		const scale = window.innerWidth / IGB.WIDTH;
		$igb.css({ height: IGB.H * scale + 'px' });
		$world.css({ transform: `scale(${scale})` });
		IGB.setScale(scale);
	}
	$(window).on('resize', resize);
	resize();

	/* ---------- logging ---------- */

	const lines = [];
	function log(...args) {
		lines.unshift(args.join(' '));
		lines.length = Math.min(lines.length, 10);
		$log.html(lines.join('<br>'));
	}
	IGB.log = log;

	/* ---------- menu ---------- */

	// The home screen is a row of folders (games/manifest.js); a folder opens
	// at #folder=<slug> to show its games. A game's home button comes back to
	// its folder.

	const slug = (name) => name.toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
	const findFolder = (key) => IGB.manifest.find((f) => slug(f.folder) === key);
	const folderOf = (entry) => entry && IGB.manifest.find((f) => f.folder === entry.folder);

	// Pages of their own (the old platform's games, the 2024 sketches) live
	// on GitHub Pages, not in the hub artifact: anywhere else, they load from there.
	const PAGES = 'https://electricplaybox.github.io/igb/';
	const onPages = location.host === 'electricplaybox.github.io';
	const remote = (path) => (/^(https?:)?\/\//.test(path) ? path : (onPages ? '' : PAGES) + encodeURI(path));
	const iconOf = (entry) => entry.icon && (entry.page ? remote(entry.icon) : entry.icon);

	function icon(entry) {
		const $icon = $('<igb-icon>');
		const src = iconOf(entry);
		if (src) $icon.css('background-image', `url("${src}")`);
		else $icon.text(entry.name.replace(/[^A-Za-z0-9 ]/g, '').split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase());
		return $icon;
	}

	function app(entry) {
		const $app = $('<a class="app">').attr('href', '#' + entry.id);
		// (a page opens straight from its link: in place on GitHub Pages, in a new tab elsewhere)
		if (entry.page) $app.addClass('page').attr({ href: remote(entry.page), title: 'Opens ' + entry.page, target: onPages ? null : '_blank' });
		icon(entry).appendTo($app);
		$('<igb-label>').text(entry.name).appendTo($app);
		return $app;
	}

	function buildMenu(open) {
		$menu.empty().toggleClass('open', !!open);
		if (!open) {
			// the folders: each a tinted tile holding its first few games' icons
			const $row = $('<igb-folder>').appendTo($menu);
			for (const folder of IGB.manifest) {
				const $f = $('<a class="app folder">').attr('href', '#folder=' + slug(folder.folder)).css('--tint', folder.color || '#ffffff').appendTo($row);
				const $tile = $('<igb-icon>').appendTo($f);
				for (const entry of folder.games.slice(0, 9)) icon(entry).appendTo($tile);
				$('<igb-label>').text(folder.folder).appendTo($f);
				$('<igb-count>').text(folder.games.length).appendTo($f);
			}
			return;
		}
		const $head = $('<igb-folder-head>').css('--tint', open.color || '#ffffff').appendTo($menu);
		$('<a class="back" href="#">').html('&#8249;').attr('title', 'All folders').appendTo($head);
		$('<h1>').text(open.folder).appendTo($head);
		if (open.note) $('<p>').text(open.note).appendTo($head);
		const $folder = $('<igb-folder>').toggleClass('many', open.games.length > 14).appendTo($menu);
		for (const entry of IGB.entries().filter((e) => e.folder === open.folder)) app(entry).appendTo($folder);
	}

	function showMenu(folder) {
		stopGame();
		starting++;
		document.title = (folder ? folder.folder + ' · ' : '') + 'IGB Prototypes';
		$igb.addClass('home');
		buildMenu(folder);
		$menu.show();
	}

	// A page of its own, reached by its #id: in place on GitHub Pages,
	// otherwise in a new tab (the artifact's frame can't go there), leaving
	// its folder open here.
	function openPage(entry) {
		const url = remote(entry.page);
		if (onPages) { location.replace(url); return; }
		window.open(url, '_blank', 'noopener');
		const folder = folderOf(entry);
		history.replaceState(null, '', '#' + (folder ? 'folder=' + slug(folder.folder) : ''));
		showMenu(folder);
	}

	/* ---------- running a game ---------- */

	function stopGame() {
		if (game) IGB.stop(game);
		game = undefined;
		gameKey = undefined;
		IGB.current = undefined;
	}

	async function launch(key) {
		const entry = IGB.find(key);
		if (!entry) {
			log(`No game called "${key}"`);
			showMenu();
			return;
		}
		if (entry.page) { openPage(entry); return; }
		stopGame();
		const token = ++starting;
		$menu.hide();
		$igb.removeClass('home');
		document.title = entry.name + ' · IGB';
		try {
			const started = await IGB.start(entry.id, $world, squad());
			if (token !== starting) { IGB.stop(started); return; }   // switched away while it loaded
			game = started;
			gameKey = entry.id;
			IGB.current = game;   // for poking at from the console
			log(entry.name);
		} catch (err) {
			console.error(err);
			log('Could not start ' + entry.name + ': ' + err.message);
		}
	}

	IGB.players.onUpdate(function (players) {
		if (game && game.setPlayers) game.setPlayers(players);
	});

	// The squad the gamebox's session gives (index.html?players=N, from the
	// host), so a game skips its own player picker; none at a desk.
	function squad() {
		const n = parseInt(new URLSearchParams(window.location.search).get('players'), 10);
		if (!(n > 0)) return undefined;
		return Array.from({ length: Math.min(n, 6) }, (_, i) => ({ name: 'P' + (i + 1) }));
	}

	// A game played on its own just reports its rewards (and, in the gamebox,
	// tells the host: its scores go to the session).
	IGB.handleComplete(function (rewards) {
		console.log('Game complete, rewards:', rewards);
		log('Complete. Rewards: ' + (rewards || []).join(', '));
		if (window.vuplex) {
			let scores = null;
			try { scores = game && game.state ? game.state().scores || null : null; } catch (e) { /* (no state) */ }
			window.vuplex.postMessage({ type: 'complete', game: gameKey || null, rewards: rewards || [], scores });
		}
	});

	/* ---------- routing ---------- */

	function route(key) {
		const m = /^folder=(.*)$/.exec(key || '');
		if (m) showMenu(findFolder(m[1]));
		else if (key) launch(key);
		else showMenu();
	}

	window.addEventListener('hashchange', function () {
		route(decodeURIComponent(window.location.hash.slice(1)));
	});

	/* ---------- chrome ---------- */

	// (back to the game's folder)
	$('[btn=home]').on('click', function () {
		const folder = folderOf(IGB.find(gameKey));
		const hash = folder ? '#folder=' + slug(folder.folder) : '';
		if (window.location.hash !== hash) window.location.hash = hash;   // hashchange shows the menu
		else showMenu(folder);
	});
	$('[btn=refresh]').on('click', function () {
		if (gameKey) launch(gameKey);
	});
	// IGB Studio: edit this game's 3D scenes (the hub artifact has no room for it: there, the GitHub Pages copy)
	$('[btn=studio]').on('click', function (e) {
		e.stopPropagation();
		const here = /^(localhost|127\.0\.0\.1|electricplaybox\.github\.io)(:|$)/.test(location.host);
		window.open((here ? 'studio.html' : 'https://electricplaybox.github.io/igb/studio.html') + (gameKey ? '?game=' + encodeURIComponent(gameKey) : ''), 'igb-studio');
	});
	// (the game's debug options, where it has them: a Showtime game opens them on its right wall)
	$('[btn=debug]').on('click', function (e) {
		e.stopPropagation();
		if (IGB.debug) IGB.debug();
	});

	// A ripple wherever you click, so touches show up on recordings.
	$(document).on('click', function (e) {
		$('<igb-ripple>').appendTo('body').css({ left: e.pageX, top: e.pageY })
			.animate({ width: '5vw', height: '5vw', opacity: 0 }, 500, function () { $(this).remove(); });
	});

	/* ---------- go ---------- */

	IGB.players.start($('igb-simulator'));
	log('Vuplex is ' + (window.vuplex ? 'ready' : 'not ready'));

	// The seams between the walls, over every game; gone in the real gamebox.
	for (const x of [IGB.W, 2 * IGB.W]) $('<igb-seam>').css({ left: x + 'px' }).appendTo($world);
	const inBox = () => {
		$igb.toggleClass('vuplex', !!window.vuplex);
		$('igb-simulator').css('display', window.vuplex ? 'none' : '');   // (in the box, the desk simulator's empty frame would catch taps over the walls)
	};
	inBox();
	window.addEventListener('vuplexready', inBox);


	// The readouts panel, under the controls on the right: the frame rate and
	// resolution (the page's size in device pixels, and the biggest canvas a
	// game is drawing into), then the log.
	(function readouts() {
		const $panel = $('<igb-readout>').appendTo($igb);
		const $s = $('<igb-stats>').text('-- fps').appendTo($panel);
		$log.appendTo($panel);
		let frames = 0, since = performance.now();
		(function tick(now) {
			frames++;
			if (now - since >= 500) {
				const fps = Math.round(frames * 1000 / (now - since));
				frames = 0; since = now;
				const dpr = window.devicePixelRatio || 1;
				let big = null;
				for (const c of document.getElementsByTagName('canvas')) if (c.getClientRects().length && (!big || c.width * c.height > big.width * big.height)) big = c;
				$s.text(fps + ' fps\npage   ' + Math.round(innerWidth * dpr) + '\u00d7' + Math.round(innerHeight * dpr) + (big ? '\nrender ' + big.width + '\u00d7' + big.height : ''));
			}
			requestAnimationFrame(tick);
		})(performance.now());
	})();

	buildMenu();

	const first = decodeURIComponent(window.location.hash.slice(1))
		|| decodeURIComponent(window.location.search.slice(1).split('&').filter((p) => !p.includes('='))[0] || '');   // (not ?players=N)
	route(first);
});
