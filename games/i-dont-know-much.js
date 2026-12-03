/*
 * I Don't Know Much
 *
 * A 2024 sketch: a synthwave office quiz. Two doors with the Immersive
 * Gamebox logo cover all three walls ("Tap Anywhere to Begin"); they slide
 * apart to show three rounds on the front wall (Content Capers, Venue
 * Victories, Management Mayhem). Each round is five joke questions with
 * three answers. The question shows, the answers drop in after 4 seconds,
 * then a 10 second clock runs; players tap an answer on the front wall
 * (each player's first tap counts, with their time). Then the right answers
 * light up, the first right player gets +10, the second +5, the third +2,
 * and the doors close on the next question. The score capsules sit along
 * the bottom of the room. As in the original there is no end: after a round
 * the rounds come back to pick another.
 *
 * The page was 100vw x 20.83vw for the three walls, so it is laid out here
 * as it was, in DOM, with 1vw = 48 world units.
 *
 * Input: taps on the answers; a tap counts for the tracked player nearest
 * to it (px along the front wall, pz towards it).
 */
IGB.register('i-dont-know-much', function IDontKnowMuchGame(stage, playersMeta) {

	const self = this;
	const A = IGB.assetBase + 'assets/i-dont-know-much/';
	const FONT = 'IDKM VCR';

	// The page's own font, loaded for this game and dropped with it.
	let font;
	if (window.FontFace && document.fonts) {
		font = new FontFace(FONT, `url(${A}VCR_OSD_MONO_1.001.ttf)`);
		document.fonts.add(font);
		font.load().catch(() => {});
	}

	// Tone.js, as the page used, loaded on demand.
	let toneReady = IGB.loadScript(A + 'Tone.js').catch((err) => { console.warn(err); });

	const audio = stage.audio();
	audio.add('music', A + 'music-quiz-bg.mp3', 0.5, true);   // (the page's <audio loop>, quiz-bg.mp3)

	// The old players: three, unless Box Party says otherwise.
	const COUNT = playersMeta && playersMeta.length ? Math.min(6, playersMeta.length) : 3;

	/* ---------- the page ---------- */

	const VW = 48;   // 1vw of the old page, in world units
	const v = (n) => +(n * VW).toFixed(2) + 'px';
	const S = 'igb-stage[game="i-dont-know-much"] .idkm';

	const css = `
		${S} { position:absolute; left:0; top:0; width:4800px; height:1000px; overflow:hidden; display:block; white-space:nowrap;
			font-family:"${FONT}", monospace; font-weight:normal; font-size:${v(0.8)}; line-height:normal; margin:0; padding:0; background:black;
			--color-main:#FF00B7; --color-text:#abd9f5; --color-bg:rgba(0,0,0,0.7); --border-width:${v(0.1)}; color:var(--color-text); }
		${S} * { font-weight:normal; }
		${S} .bg { background:url(${A}synthwave.gif); background-size:200%; background-position:left center; background-repeat:no-repeat; }
		${S} .logo { background:url(${A}logo-igb.png); background-size:50%; background-position:150% center; background-repeat:no-repeat; }
		${S} .door.right .bg { background-position:right center; }
		${S} .door.right .logo { background-position:-50% center; }
		${S} .layer { position:absolute; width:100%; height:100%; top:0; left:0; overflow:hidden; box-sizing:border-box; }
		${S} .layer.inactive { pointer-events:none; }
		${S} .door { width:50%; height:100%; overflow:hidden; position:absolute; top:0; left:0; transition:all 1s; pointer-events:auto; }
		${S} .door.right { left:50%; }
		${S} .door.left.open { left:-50%; }
		${S} .door.right.open { left:100%; }
		${S} .question { box-sizing:border-box; text-align:center; margin:${v(1)} 0 ${v(2)}; }
		${S} .options { list-style-type:none; padding:0; margin:1em 0; display:block; }
		${S} .options li { width:100%; margin-bottom:${v(0.5)}; display:block; padding:${v(0.7)}; padding-left:${v(2)}; box-sizing:border-box;
			cursor:pointer; position:relative; border:var(--border-width) solid var(--color-main); border-radius:${v(1)}; vertical-align:middle;
			color:var(--color-main); background:var(--color-bg); pointer-events:auto; }
		${S} .options li:before { content:""; width:${v(0.5)}; height:${v(0.5)}; margin-right:${v(1)}; display:inline-block; transform:rotate(45deg);
			background:var(--color-main); position:absolute; top:${v(1)}; left:${v(1)}; }
		${S} .options li p { display:block; }
		${S} .options li.selected { color:var(--color-text); }
		${S} .options li.correct { color:var(--color-text); transition:all 0.05s; background-color:var(--color-main); }
		${S} .options li.correct:before { background:var(--color-text); }
		${S} .options li.incorrect { color:var(--color-text); transition:all 0.05s; opacity:0.3 !important; }
		${S} p { position:relative; margin:0; padding:0; }
		${S} .times { position:absolute; top:${v(-0.4)}; right:${v(0.3)}; font-size:0.75em; }
		${S} .time { display:inline-block; background:black; border:var(--border-width) solid var(--color-main); margin-left:${v(0.5)};
			padding:${v(0.3)} ${v(0.4)}; border-radius:${v(0.6)}; vertical-align:middle; }
		${S} .pip { background:var(--color-main); margin-right:${v(0.5)}; width:${v(0.5)}; height:${v(0.5)}; color:transparent; display:inline-block; border-radius:100%; }
		${S} .scores { bottom:${v(1)}; position:absolute; text-align:center; display:block; width:100%; margin:0; padding:0; }
		${S} .scores li { display:inline-block; border:var(--border-width) solid var(--color-main); position:relative; padding:${v(0.3)} ${v(0.4)};
			border-radius:${v(0.6)}; background:var(--color-bg); overflow:visible; margin:${v(0.1)} ${v(0.3)}; }
		${S} .scores p { display:inline-block; }
		${S} .quiz { background-size:cover; margin:3% 5%; height:90%; width:90%; box-sizing:border-box; }
		${S} .plus { background:var(--color-main); position:absolute; left:${v(0.5)}; right:${v(0.5)}; top:0; box-sizing:border-box; text-align:center;
			transition:all 0.2s; padding:${v(0.3)} ${v(0.4)}; border-radius:${v(0.3)} ${v(0.3)} 0 0; display:none; }
		${S} .plus.pop { display:block; transform:translateY(-100%); }
		${S} .rounds { text-align:center; }
		${S} .backdrop { background-color:#200033; position:absolute; top:0; left:0; right:0; bottom:0; }
		${S} .backdrop:after { content:""; display:block; position:absolute; top:0; left:0; right:0; bottom:0;
			background-image:url(${A}synthwave.gif); background-size:cover; background-position:center; opacity:0.2; }
		${S} .rounds li { display:inline-block; border:var(--border-width) solid var(--color-main); margin:${v(0.5)}; box-sizing:border-box;
			vertical-align:middle; position:relative; cursor:pointer; color:var(--color-main); text-align:center; background:rgb(40, 29, 127, 0.5);
			justify-content:center; align-content:center; align-items:center; border-radius:${v(1)}; width:${v(7)}; height:${v(7)}; padding:0 ${v(0.5)};
			white-space:normal; pointer-events:auto; }
		${S} .rounds li.locked:after { content:"locked"; background:#abd9f5; color:black; display:block; text-shadow:none; position:absolute;
			bottom:20%; padding:5%; left:0; width:100%; box-sizing:border-box; }
		${S} .rounds li.selected { border-color:var(--color-text); color:var(--color-text); background:var(--color-main); }
		${S} .side { display:inline-block; white-space:normal; height:100%; width:33.3%; position:relative; overflow:hidden; }
		${S} .holding { position:absolute; left:0; right:0; bottom:0; line-height:0; display:block; width:100%; height:20%; text-align:center;
			font-size:${v(1.5)}; color:var(--color-main); }
		${S} .timer { display:block; text-align:center; font-family:monospace; }
	`;

	const $root = window.jQuery(`<div class="idkm">
		<style>${css}</style>
		<div class="layer backdrop"></div>
		<div class="side"></div>
		<div class="side frontside">
			<div class="layer quiz">
				<div class="timer">5:00.00</div>
				<div class="question"><p>Why Hello there.</p></div>
				<ul class="options">
					<li><p></p><div class="times"></div></li>
					<li><p></p><div class="times"></div></li>
					<li><p></p><div class="times"></div></li>
				</ul>
			</div>
			<div class="layer rounds"></div>
		</div>
		<div class="side"></div>
		<div class="doors">
			<div class="door left"><div class="layer bg"></div><div class="layer logo"></div></div>
			<div class="door right"><div class="layer bg"></div><div class="layer logo"></div></div>
		</div>
		<div class="holding">Tap Anywhere to Begin</div>
		<div class="layer inactive"><div class="scores"></div></div>
	</div>`).appendTo(stage.$ui);
	const $ = (sel) => window.jQuery(sel, $root);   // the page's $('...'), inside this game only

	/* ---------- the game, as it was ---------- */

	var cntRound = 0;

	var roundContent = {
		name:"Content Capers",
		q:[
			{t:'Which year is our Tetris experience?',a:['1997','1991','1984'],s:[0,10,0]},
			{t:'Escape AI features an AI character by what name?',a:['Rewinder','Finder','The Maker'],s:[10,10,10]},
			{t:'The content team once considered a game based on which celebrity mashup?',a:['Kim Jongdashian','Cate Blanched Egg','Ronald McDonald Trump'],s:[10,0,0]},
			{t:'Black Mirror Careers is about what?',a:['Who the fuck knows?','Not me','Not anyone'],s:[10,10,10]},
			{t:'The best way to decide our next game is…',a:['Throw a dart at a dartboard','Seek to appease Netflix','Decide on a whim'],s:[0,0,0]}
		]};

	var roundVenue = {
		name:"Venue Victories",
		q:[
			{t:'In what year do venues tend to operate at a profit?',a:['Year one','Year two','Never'],s:[0,10,0]},
			{t:'Operating costs are mostly due to what?',a:['Excessive use of toilet paper','Frequently replacing LiDAR sensors','Staff demanding they get paid'],s:[0,0,10]},
			{t:'General Managers agree that the toilet paper policy should be what?',a:['Buy in bulk','Single ply only','One sheet per wipe'],s:[0,10,10]},
			{t:'The Venue Toilet Paper Commission (VTPC) was recently appointed to perform what function?',a:['Divide all dual ply into single ply','Appointing new Toilet Paper advisory bodies','Enough with the toilet paper questions'],s:[0,0,10]},
			{t:'Our venue staff are…',a:['Upstanding citizens','The backbone of everything','Plebs for the millstone'],s:[0,10,0]}
		]};

	var roundManagement = {
		name:"Management Mayhem",
		q:[
			{t:'Q1 has been redefined as…',a:['A nebulous period toward, but not at, the beginning of the year','A nebulous, ever redefined epoch of corporate bliss','Nobody knows for sure'],s:[10,0,10]},
			{t:'Which is the most compelling parable?',a:['The lost passport and the ferry terminal','Cello packing 101','Reluctant remuneration from the board '],s:[0,0,10]},
			{t:'In order to reach our targets, we must…',a:['Bleed from our eyeballs','Sacrifice our bodies on the altar of consumerism','Construct an urban entertainment dystopia'],s:[10,0,0]},
			{t:'As a reminder, our core principles are…',a:['Agile definitions for Q1','$1.7 million or die trying','Something about 3 Fs and 5 Ps!?!?'],s:[10,10,10]},
			{t:'Which theme for a “break out” room is most compelling?',a:['Cost reduction through bulk toilet paper purchasing','Revenue increase by targeting ever-richer hobnobs','How to “break out” of this nightmare'],s:[0,0,10]}
		]};

	var rounds = [roundContent,roundVenue,roundManagement];

	var round;
	var iq = -1;
	var q;
	var timeQuestionStart;
	var cntAnswer = 0;
	var selections = [];
	var totalForPlayer = [];
	for (var n = 0; n < COUNT; n++) totalForPlayer.push(0);
	var synth;
	var isAnswering = false;    // (new) taps on the answers count only while the clock can still run
	var isPicking = false;      // (new) one round pick per visit to the rounds

	function nextRound(){
		$('.quiz').show();          // (its background-image was round.bg, which no round has: a request for "undefined")
		$('.rounds').hide();

		iq = -1;
		nextQuestion();
	}

	function nextQuestion(){

		iq++;
		selections.length = 0;
		cntAnswer = 0;
		q = round.q[iq];

		if(q){

			$('.options li').removeClass('selected incorrect correct').css({'transition-delay':'0s'});
			$('.options .times').empty();
			$('.question p').html(q.t);

			for(var i in q.a){
				$('.options li p').eq(i).html(q.a[i]);
			}

			openDoors();

			$('.options').hide();
			$('.question').hide();

			revealQuestion();
			stage.timeout(revealOptions,4000);

			timeCountdown = timeNow = new Date().getTime();
			redrawCountdown();

			stage.timeout(startTimer,4500);

		} else if( cntRound > 6 ){

		} else {
			if(cntRound == 6) $('.rounds li').removeClass('locked');
			$('.rounds').show();
			$('.quiz').hide();
			openDoors();
			isPicking = true;
		}
	}

	let iTick = 0;
	function startTimer(){
		timeCountdown = timeNow = new Date().getTime();
		iTick = stage.interval(tickCountdown,20);
	}

	let TIME = 10*1000;
	let timeCountdown;
	let timeNow;
	function redrawCountdown(){
		let timeElapsed = timeNow-timeCountdown;
		let timeRemaining = TIME - timeElapsed;
		if(timeRemaining<0){
			timeRemaining = 0;
			clearInterval( iTick );
			revealCorrect();
		}
		let s = Math.floor( timeRemaining/1000 );
		let j = Math.floor( (timeRemaining - s*1000)/10 );

		if(s.toString().length<2) s = '0'+s;
		if(j.toString().length<2) j = '0'+j;

		$('.timer').text(s.toString()+'.'+j.toString());
	}

	function tickCountdown(){
		timeNow = new Date().getTime();
		redrawCountdown();
	}

	function song( ...args ){
		if (!synth) return;
		const now = Tone.now();
		for(var i=0; i<args.length; i++) synth.triggerAttackRelease(pitchLibrary[args[i]], 0.1, now+0.1*i);
	}

	function revealQuestion(){
		song(0,1,4,7);
		$('.question').show();
	}

	function revealOptions(){
		song(4,6);
		timeQuestionStart = new Date().getTime();
		isAnswering = true;
		$('.options').show();
		$('.options li').each(function(i){
			window.jQuery(this).css({opacity:0}).delay(i*100).animate({opacity:1},200);
		});
	}

	function revealCorrect(){
		isAnswering = false;
		song(6,7);
		for(var i in q.a){
			var correctness = (q.s[i]>0)?'correct':'incorrect';
			$('.options li').eq(i).addClass(correctness);
		}

		stage.timeout(revealScores,1500);
	}

	var scoreForPlayer = [];
	var someoneGotSomething = false;
	function revealScores(){

		var scoreStack = [2,5,10];
		while (scoreStack.length < COUNT) scoreStack.unshift(1);   // (more than three players: 1 each after the third)
		scoreForPlayer = totalForPlayer.map(() => 0);
		someoneGotSomething = false;

		for(var i in selections){
			if(q.s[selections[i].iSelect] > 0) scoreForPlayer[selections[i].nPlayer] = scoreStack.pop();
		}

		for(var i in scoreForPlayer){
			if(scoreForPlayer[i]){
				$('.scores .plus').eq(i).text(' +'+scoreForPlayer[i]).addClass('pop');
				someoneGotSomething = true;
			}
			totalForPlayer[i] += scoreForPlayer[i];
		}

		if(someoneGotSomething) song(1,2,3);
		stage.timeout(hideQuestion,2000);
	}

	function hideQuestion(){
		song(7,6,5,4,1);
		$('.door').removeClass('open');
		if(someoneGotSomething) stage.timeout(resolveScores,2000);
		else stage.timeout(nextQuestion,2000);
	}

	function resolveScores(){
		for(var i in totalForPlayer) if(scoreForPlayer[i]) resolveScoreForPlayer(i,i*200);
		stage.timeout(nextQuestion,3000);
	}

	function resolveScoreForPlayer(i,time){
		stage.timeout( function(){
			song(i);
			$('.scores .plus').eq(i).removeClass('pop');
			$('.scores p').eq(i).html(totalForPlayer[i]);
		}, time);
	}

	// Where the players are, as the old launcher posted them (0..100), until the tracker says.
	let players = [
		{px:25,pz:80},
		{px:50,pz:80},
		{px:75,pz:80},
	];
	self.setPlayers = function (tracked) {
		players = [];
		for (let p = 0; p < COUNT; p++) {
			const t = tracked[p];
			if (t && isFinite(t.px) && isFinite(t.pz)) players.push({ px: t.px * 100, pz: t.pz * 100, n: p });
		}
	};

	function castVoteFromScreen(e){

		const $front = $('.frontside');
		var iSelect = $('.options li').index(this);

		const w = IGB.toWorld(e);
		let clickSpot = {
			x:(w.x-$front[0].offsetLeft)/$front.width()*100,
			z:100,
		};

		let min = 99999999;
		let pMin = 0;
		for(var p=0; p<players.length; p++){

			let dx = players[p].px-clickSpot.x;
			let dz = players[p].pz-clickSpot.z;

			let dist = Math.sqrt( dx*dx + dz*dz );

			if(dist<min){
				min = dist;
				pMin = players[p].n !== undefined ? players[p].n : p;
			}
		}

		let nPlayer = pMin;

		doOption(nPlayer,iSelect);
	}

	function doOption(nPlayer,iSelect){
		if (!isAnswering) return;

		for(var s in selections){
			if(selections[s].nPlayer == nPlayer){
				song(nPlayer+1,nPlayer);
				return;
			}
		}
		selections.push({nPlayer:nPlayer,iSelect:iSelect});

		if (synth) synth.triggerAttackRelease(pitchLibrary[nPlayer], 0.1);

		var elapsed = new Date().getTime() - timeQuestionStart;
		var seconds = elapsed/1000;

		var $option = $('.options li').eq(iSelect);

		var $nPlayer = pip(nPlayer);
		window.jQuery('<div class="time">').appendTo($option.find('.times')).html($nPlayer+seconds.toFixed(2));
		$option.addClass('selected');
	}

	// <pip n=…>: red, blue, limegreen as the page had them (the player colours)
	function pip(n) {
		return `<span class="pip" style="background:${PLAYER_COLORS[n]}"></span>`;
	}

	$('.options li').on('click', castVoteFromScreen);

	function onRoundSelect(e){
		if (!isPicking) return;
		isPicking = false;
		song(4,5);
		cntRound++;
		window.jQuery(this).addClass('selected');
		round = window.jQuery(this).data('round');
		closeDoors();
		stage.timeout(nextRound,2000);
	}

	for(var i in rounds){
		// (each tile's background-image was rounds[i].bg, which none has: a request for "undefined")
		window.jQuery('<li>').appendTo($('.rounds')).html(rounds[i].name).addClass(rounds[i].isLocked?'locked':'none').data({'round':rounds[i]}).on('click', onRoundSelect);
	}

	function closeDoors(){
		$('.door').removeClass('open');
	}

	function openDoors(){
		$('.door').addClass('open');
	}

	$('.quiz').hide();

	const pitchLibrary = ['D3','E3','G3','A3','C4','D4','E4','G4','A4'];

	let started = false;
	async function getStarted(){
		if (started) return;
		started = true;
		stage.$el.off('click', getStarted);   // (was $(document).off('click'), which took every page's click handlers)

		for(var i=0; i<COUNT; i++){
			window.jQuery(`<li>
				${pip(i)}<p>0</p> points
				<span class="plusmasker"><span class="plus">+ 10</span></span>
			</li>`).appendTo($('.scores'));
		}

		audio.play('music');

		await toneReady;
		if (stage.stopped) return;
		if (window.Tone) {
			try {
				// A fresh audio context for this game, closed with it (Tone's own global one may belong to an earlier run).
				toneContext = IGB.within(stage, () => new Tone.Context());
				Tone.setContext(toneContext);
				await Tone.start();
				if (stage.stopped) return;

				synth = new Tone.Synth().toDestination();
				synth.envelope.attack = 0.001;
				synth.envelope.release = 1;
				synth.volume.value = -6;
				song(0,1,4,7);
			} catch (err) { console.warn('I Don\'t Know Much: no synth', err); synth = undefined; }
		}

		$('.holding').hide();
		openDoors();
		isPicking = true;
	}
	let toneContext;

	stage.timeout(function(){
		stage.$el.on('click', getStarted);
	},1000);

	self.fini = function () {
		stage.$el.off('click', getStarted);
		$root.find('*').stop(true);
		try { if (synth) synth.dispose(); } catch (err) { /* (already gone) */ }
		try { if (toneContext) toneContext.dispose(); } catch (err) { /* (already closed) */ }
		if (font) document.fonts.delete(font);
	};
});
