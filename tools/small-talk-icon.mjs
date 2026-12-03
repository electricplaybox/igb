// Small Talk's menu icon (assets/icons/small-talk.png, 256 x 256), rendered with the game's own guests:
// Gary from behind, his head turned right round to beam at you, at his party,
// seen through the camcorder (REC, its focus box on his face).
//   node small-talk-icon.mjs
// (tick a guest at a new time before each render: ticking twice at the same time leaves the rig in its T-pose)
import fs from 'node:fs';
import { serve, browser, sleep, PROJECT } from './harness.mjs';
const OUT = process.argv[2] || PROJECT + '/assets/icons/small-talk.png';
const srv = await serve(PROJECT); const b = await browser();
const page = await b.newPage();
page.on('response', (q) => { if (q.status() >= 400) console.log('404', q.url()); });
page.on('pageerror', (e) => console.log('PAGEERR', e.message));
await page.goto(`${srv.url}/index.html`); await sleep(1500);
const url = await page.evaluate(async (base) => {
	const THREE = await import(base + '/lib/three/three.module.min.js');
	const P = await import(base + '/games/small-talk/people.js');
	const M = await import(base + '/games/small-talk/models.js');
	const { CAST } = await import(base + '/games/small-talk/vignettes.js');
	await P.peopleReady;
	const N = 768;
	const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
	r.setSize(N, N); r.outputColorSpace = THREE.SRGBColorSpace;
	const scene = new THREE.Scene();
	scene.background = new THREE.Color(0x1a0812);
	scene.fog = new THREE.Fog(0x2a0c1c, 3, 9);
	// the room: wallpaper wall behind, carpet
	const wall = new THREE.Mesh(new THREE.PlaneGeometry(12, 5), new THREE.MeshLambertMaterial({ map: M.wallpaperTex() }));
	wall.material.map.repeat && wall.material.map.repeat.set(6, 2.5);
	wall.position.set(0, 2, -3.2); scene.add(wall);
	const carpet = new THREE.Mesh(new THREE.PlaneGeometry(12, 12), new THREE.MeshLambertMaterial({ map: M.carpetTex() }));
	carpet.rotation.x = -Math.PI / 2; carpet.material.map.repeat && carpet.material.map.repeat.set(6, 6); scene.add(carpet);
	const ban = M.banner({ text: 'HAPPY RETIREMENT GARY!' }); ban.position.set(0.3, 2.45, -3.1); scene.add(ban);
	const bl = M.balloons({ seed: 3, colors: [0xe8445a, 0xf2c22e, 0x3a8ad8, 0xff6fa8] }); bl.position.set(-1.25, 0, -1.6); scene.add(bl);
	const bl2 = M.balloons({ seed: 7, colors: [0x8a5ad0, 0x3aa86a, 0xf29a2e] }); bl2.position.set(1.5, 0, -2.0); scene.add(bl2);
	// Gary, back to camera, head turned round
	const gary = P.person(Object.assign({}, CAST.gary.looks, { act: 'idle', head: Math.PI, expr: P.EXPR.beam, exprLock: true }));
	gary.rotation.y = Math.PI;   // facing away
	scene.add(gary);
	gary.userData.actor.tick(0.6, 0, false);
	// light: warm key from the front, purple party rim, a pink fill
	scene.add(new THREE.HemisphereLight(0xffe2c8, 0x401020, 0.9));
	const key = new THREE.DirectionalLight(0xfff0dc, 1.6); key.position.set(0.8, 2.2, 3); scene.add(key);
	const rim = new THREE.PointLight(0xb05aff, 6, 6); rim.position.set(-1.4, 2.2, -1.2); scene.add(rim);
	const rim2 = new THREE.PointLight(0xff4a8a, 5, 6); rim2.position.set(1.4, 1.9, -1.0); scene.add(rim2);
	const head = gary.userData.actor.head.clone();
	const cam = new THREE.PerspectiveCamera(30, 1, 0.05, 30);
	cam.position.set(0, 1.2, 4); cam.lookAt(0, 1, 0);
	let T = 0;
	for (let i = 0; i < 40; i++) { T += 1 / 30; gary.userData.actor.tick(T, 1 / 30, false); r.render(scene, cam); await new Promise((q) => requestAnimationFrame(q)); }
	const hd = gary.userData.actor.head.clone();
	cam.position.set(0.12, hd.y + 0.06, 1.25);
	cam.lookAt(0, hd.y + 0.0, 0); cam.rotateZ(-0.07);
	T += 1 / 30; gary.userData.actor.tick(T, 1 / 30, false); r.render(scene, cam);
	const fp = hd.clone().add(new THREE.Vector3(0, 0.085, 0)).project(cam); window.__face = [(fp.x + 1) / 2 * N, (1 - fp.y) / 2 * N];
	// overlay: camcorder
	const c = document.createElement('canvas'); c.width = c.height = N;
	const x = c.getContext('2d');
	x.drawImage(r.domElement, 0, 0);
	// vignette
	const v = x.createRadialGradient(N / 2, N * 0.45, N * 0.3, N / 2, N / 2, N * 0.75);
	v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(10,0,6,0.7)');
	x.fillStyle = v; x.fillRect(0, 0, N, N);
	// scanlines
	x.fillStyle = 'rgba(0,0,0,0.13)';
	for (let y = 0; y < N; y += 4) x.fillRect(0, y, N, 2);
	// REC
	x.fillStyle = '#ff2a2a'; x.beginPath(); x.arc(58, 62, 17, 0, Math.PI * 2); x.fill();
	x.font = 'bold 44px "Share Tech Mono", monospace'; x.fillStyle = '#fff';
	x.shadowColor = 'rgba(0,0,0,.6)'; x.shadowBlur = 6; x.fillText('REC', 88, 78);
	// corner brackets
	x.strokeStyle = 'rgba(255,255,255,0.85)'; x.lineWidth = 6; x.shadowBlur = 0;
	const m = 34, L = 70;
	for (const [cx, cy, sx, sy] of [[m, N - m, 1, -1], [N - m, N - m, -1, -1], [N - m, m, -1, 1]]) {
		x.beginPath(); x.moveTo(cx, cy + sy * L); x.lineTo(cx, cy); x.lineTo(cx + sx * L, cy); x.stroke();
	}
	// the camcorder's focus box on his face
	{ const [fx, fy] = window.__face, h = N * 0.17; x.strokeStyle = '#7dffb0'; x.lineWidth = 5; x.shadowColor = 'rgba(0,0,0,.5)'; x.shadowBlur = 4;
	  const k = h * 0.35;
	  for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const cx = fx + sx * h, cy = fy + sy * h; x.beginPath(); x.moveTo(cx, cy - sy * k); x.lineTo(cx, cy); x.lineTo(cx - sx * k, cy); x.stroke(); } }
	const o = document.createElement('canvas'); o.width = o.height = 256;
	const ox = o.getContext('2d'); ox.imageSmoothingQuality = 'high'; ox.drawImage(c, 0, 0, 256, 256);
	return o.toDataURL('image/png');
}, srv.url);
fs.writeFileSync(OUT, Buffer.from(url.split(',')[1], 'base64'));
await b.close(); srv.close(); console.log(OUT);
