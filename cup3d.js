// The 3D exploded cup hero. Extracted from the approved prototype (site/_proto/exploded-cup.html).
// mountCup(els, drinks) draws it into the hero and returns {setDrinks(next)}.
// drinks: [{code, name, color, available, layers: [[ingredient, height, label], ...]}] from lib/data.js.
import * as THREE from 'three';
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js';

const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const lcg = (seed) => () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);

// ---------- ingredient looks ----------
const AMERICANO = new THREE.Color('#5A321C');
const L = {
	coldbrew: {en: 'Cold brew', tl: 'KAPE', side: '#24150C', top: '#4A2C1A', rough: 0.1, coat: 1},
	ice: {en: 'Ice', tl: 'YELO'},
	milk: {en: 'Fresh milk', tl: 'GATAS', side: '#E6DED1', top: '#F1EBE1', rough: 0.3, coat: 0.35, sheen: 0.25},
	condensed: {en: 'Condensed milk', tl: 'KONDENSADA', side: '#DDBF88', top: '#EBD3A6', rough: 0.14, coat: 1},
	water: {en: 'Water', tl: 'TUBIG', side: '#DDEBEC', top: '#E8F2F3', rough: 0.03, coat: 1, trans: 0.95},
	oj: {en: 'Orange juice', tl: 'DALANDAN', side: '#EE7E1C', top: '#F49A40', rough: 0.14, coat: 1, trans: 0.3},
	coco: {en: 'Coconut water', tl: 'BUKO', side: '#E6E8DA', top: '#EEF0E4', rough: 0.08, coat: 1, trans: 0.7},
	caramel: {en: 'Caramel drizzle', tl: 'KARAMELO', side: '#9E4B14', top: '#C8793A', rough: 0.06, coat: 1},
	vanilla: {en: 'Vanilla syrup', tl: 'BANILYA', side: '#E3CC9C', top: '#EEDDB8', rough: 0.1, coat: 1},
	choco: {en: 'Chocolate sauce', tl: 'TSOKOLATE', side: '#2A160E', top: '#4A2A1E', rough: 0.1, coat: 1},
	foam: {en: 'Milk foam', tl: 'BULA', side: '#F4EFE6', top: '#FAF7F1', rough: 0.85, coat: 0, sheen: 1},
};
L.espresso = L.coldbrew; // older database rows still say 'espresso'
// Menu order. Layers top to bottom: [ingredient, height, amount]. 'ice' marks where the ice sits in the exploded stack.
// ---------- geometry (1 unit = 10 cm; a 16 oz cup is 15 cm tall) ----------
const CUP_H = 1.5, R_TOP = 0.475, R_BOT = 0.31;
const FILL_BOT = 0.03, FILL_TOP = 1.27;
const LID_H = 0.06, GAP = 0.26, GAP_CUP = 0.34, ICE_SLOT = 0.42;
const STRAW_L = 1.9;
const rOut = (y) => R_BOT + (R_TOP - R_BOT) * clamp(y / CUP_H);
const rIn = (y) => rOut(y) - 0.008;

// ---------- canvas textures ----------
// condensation: a normal map for the glints and an overlay for the drop rims
const makeDrops = () => {
	const S = 512, rnd = lcg(7), drops = [];
	for (let i = 0; i < 170; i++) {
		const r = 2 + Math.pow(rnd(), 2.4) * 15;
		drops.push({x: rnd() * S, y: rnd() * S, r, ry: r * (1.08 + rnd() * 0.3), trail: r > 10 && rnd() > 0.35 ? 40 + rnd() * 90 : 0});
	}
	const nc = document.createElement('canvas');
	nc.width = nc.height = S;
	const nctx = nc.getContext('2d');
	const img = nctx.createImageData(S, S);
	const px = img.data;
	for (let i = 0; i < px.length; i += 4) { px[i] = 128; px[i + 1] = 128; px[i + 2] = 255; px[i + 3] = 255; }
	drops.forEach(({x, y, r, ry}) => {
		for (let dy = -Math.ceil(ry); dy <= ry; dy++) {
			for (let dx = -Math.ceil(r); dx <= r; dx++) {
				const nx = dx / r, ny = dy / ry, d2 = nx * nx + ny * ny;
				if (d2 > 1) continue;
				const X = ((Math.round(x + dx) % S) + S) % S, Y = ((Math.round(y + dy) % S) + S) % S;
				const k = (Y * S + X) * 4;
				px[k] = (nx * 0.5 + 0.5) * 255;
				px[k + 1] = (-ny * 0.5 + 0.5) * 255;
				px[k + 2] = Math.sqrt(1 - d2) * 255;
			}
		}
	});
	nctx.putImageData(img, 0, 0);

	const oc = document.createElement('canvas');
	oc.width = oc.height = S;
	const o = oc.getContext('2d');
	const each = (fn) => drops.forEach((dr) => {
		for (const ox of [0, -S, S]) for (const oy of [0, -S, S]) {
			const cx = dr.x + ox, cy = dr.y + oy;
			if (cx < -40 || cx > S + 40 || cy < -140 || cy > S + 40) continue;
			fn(dr, cx, cy);
		}
	});
	// 1. the fine fog of tiny droplets that frosts a cold cup
	o.fillStyle = 'rgba(234,243,241,0.17)';
	o.fillRect(0, 0, S, S);
	// 2. big beads and drips pull the fog in, leaving clear plastic around them
	o.globalCompositeOperation = 'destination-out';
	each(({r, ry, trail}, cx, cy) => {
		if (r < 5) return;
		o.beginPath(); o.ellipse(cx, cy, r * 1.7, ry * 1.7, 0, 0, Math.PI * 2); o.fill();
		if (trail) { o.lineWidth = r * 0.9; o.lineCap = 'round'; o.beginPath(); o.moveTo(cx, cy); o.lineTo(cx + 2, cy - trail); o.stroke(); }
	});
	o.globalCompositeOperation = 'source-over';
	// 3. the beads: a dark refracted lower rim, a soft body, a sharp highlight
	each(({r, ry, trail}, cx, cy) => {
		if (trail) {
			o.lineWidth = Math.max(1, r * 0.22); o.lineCap = 'round';
			o.strokeStyle = 'rgba(255,255,255,0.16)';
			o.beginPath(); o.moveTo(cx - r * 0.2, cy); o.lineTo(cx + 1.5, cy - trail); o.stroke();
		}
		o.beginPath(); o.ellipse(cx, cy, r, ry, 0, 0, Math.PI * 2);
		o.fillStyle = 'rgba(236,246,244,0.07)'; o.fill();
		o.beginPath(); o.ellipse(cx, cy + ry * 0.12, r * 0.92, ry * 0.88, 0, 0.15 * Math.PI, 0.85 * Math.PI);
		o.lineWidth = Math.max(0.8, r * 0.2); o.strokeStyle = 'rgba(16,36,36,0.22)'; o.stroke();
		o.beginPath(); o.ellipse(cx - r * 0.32, cy - ry * 0.38, r * 0.22, ry * 0.16, -0.4, 0, Math.PI * 2);
		o.fillStyle = r > 5 ? 'rgba(255,255,255,0.75)' : 'rgba(255,255,255,0.3)'; o.fill();
	});
	const normal = new THREE.CanvasTexture(nc);
	normal.colorSpace = THREE.NoColorSpace;
	const overlay = new THREE.CanvasTexture(oc);
	overlay.colorSpace = THREE.SRGBColorSpace;
	for (const t of [normal, overlay]) t.wrapS = t.wrapT = THREE.RepeatWrapping;
	normal.repeat.set(6, 7.5);
	return {normal, overlay};
};

const makeShadow = () => {
	const c = document.createElement('canvas');
	c.width = c.height = 256;
	const g = c.getContext('2d');
	const grd = g.createRadialGradient(128, 128, 0, 128, 128, 128);
	grd.addColorStop(0, 'rgba(0,0,0,0.9)');
	grd.addColorStop(0.4, 'rgba(0,0,0,0.45)');
	grd.addColorStop(1, 'rgba(0,0,0,0)');
	g.fillStyle = grd;
	g.fillRect(0, 0, 256, 256);
	const t = new THREE.CanvasTexture(c);
	t.colorSpace = THREE.SRGBColorSpace;
	return t;
};

// the cup label: same tag as the printed one (src/stamps/IntlLabel.tsx), drawn at 3x
const TW = 360, TH = 640, PAPER = '#FBFAF7', INK = '#18292A', FAINT = '#9AA3A2';
const TAG = new Path2D(`M 46,0 L ${TW - 46},0 L ${TW},46 L ${TW},${TH - 18} Q ${TW},${TH} ${TW - 18},${TH} L 18,${TH} Q 0,${TH} 0,${TH - 18} L 0,46 Z`);
const tagCanvas = document.createElement('canvas');
tagCanvas.width = TW * 3;
tagCanvas.height = TH * 3;
const drawTag = (d, idx, total = 8) => {
	const g = tagCanvas.getContext('2d');
	g.setTransform(3, 0, 0, 3, 0, 0);
	g.clearRect(0, 0, TW, TH);
	const ls = (v) => { if ('letterSpacing' in g) g.letterSpacing = `${v}px`; };
	const text = (s, x, y, font, color, align = 'left', spacing = 0) => { g.font = font; g.fillStyle = color; g.textAlign = align; ls(spacing); g.fillText(s, x, y); };
	const mono = (n) => `500 ${n}px "Geist Mono", ui-monospace, monospace`;
	const grot = (n) => `900 ${n}px "Inter Tight", "Helvetica Neue", Arial, sans-serif`;
	const serif = (n) => `italic 400 ${n}px "Instrument Serif", Georgia, serif`;
	const rule = (y, color, w) => { g.fillStyle = color; g.fillRect(26, y - w / 2, TW - 52, w); };

	g.fillStyle = PAPER; g.fill(TAG);
	g.beginPath(); g.arc(TW / 2, 30, 9, 0, Math.PI * 2); g.lineWidth = 2; g.strokeStyle = '#D9DCDA'; g.stroke();
	text('rd', 26, 86, grot(30), INK, 'left', -1.2);
	g.save();
	g.translate(26 + 1.135 * 30, 86 - 0.163 * 30); g.rotate((20 * Math.PI) / 180); g.scale(0.78, 0.78);
	g.beginPath(); g.ellipse(0, 0, 5.2, 6.4, 0, 0, Math.PI * 2); g.fillStyle = '#C86F6A'; g.fill();
	g.lineWidth = 1.1; g.lineCap = 'round'; g.strokeStyle = PAPER; g.stroke(new Path2D('M 0.3,-5 C -2.2,-2 2.2,1.6 -0.3,5'));
	g.restore();
	text('brew', 26 + 1.305 * 30, 86, grot(30), INK, 'left', -1.2);
	text('BREWED ON THE ROAD', TW - 26, 74, mono(11), FAINT, 'right', 1.6);
	text('KM 0 → ∞', TW - 26, 88, mono(11), FAINT, 'right', 1.6);
	rule(108, INK, 1.5);
	g.fillStyle = d.color; g.fillRect(0, 122, TW, 14);
	text('DRINK · INUMIN', 26, 168, mono(11.5), FAINT, 'left', 1.6);
	text(d.code, 22, 292, grot(142), INK, 'left', -8);
	text(d.name, 26, 336, serif(34), INK);
	rule(360, '#E3E5E3', 1.5);
	text('SERVE · INIHAIN', 26, 388, mono(11.5), FAINT, 'left', 1.6);
	g.fillStyle = INK; g.fillRect(26, 403, 13, 13);
	text('ICED', 46, 414, mono(13), INK, 'left', 1);
	g.lineWidth = 1.4; g.strokeStyle = INK; g.strokeRect(110, 403, 13, 13);
	text('HOT', 130, 414, mono(13), INK, 'left', 1);
	text('SWEET · TAMIS', 196, 388, mono(11.5), FAINT, 'left', 1.6);
	text('0 · 50 · 100', 196, 414, mono(13), INK, 'left', 1);
	rule(438, '#E3E5E3', 1.5);
	text('NAME · PANGALAN', 26, 466, mono(11.5), FAINT, 'left', 1.6);
	g.fillStyle = INK;
	for (let x = 26; x < TW - 26; x += 6) g.fillRect(x, 505.4, 2, 1.2);
	let p = 0, k = d.code.charCodeAt(0) * 31 + d.code.charCodeAt(2);
	while (p < 150) {
		k = (k * 9301 + 49297) % 233280;
		const bw = 1.5 + (k % 4);
		g.fillRect(26 + p, 528, Math.min(bw, 150 - p), 46);
		p += bw + 1.5 + ((k >> 4) % 3);
	}
	const px = TW - 26 - 26 * 1.98;
	text('P99', px, 546, grot(26), INK, 'left', -0.78);
	g.fillStyle = INK;
	g.fillRect(px, 546 - 0.615 * 26, 0.62 * 26, 0.05 * 26);
	g.fillRect(px, 546 - 0.5 * 26, 0.62 * 26, 0.05 * 26);
	text('ICED · 16 OZ', TW - 26, 572, mono(11), FAINT, 'right', 1.4);
	text('brewed on the road', 26, 612, serif(20), FAINT);
	text(`№ ${String(idx + 1).padStart(2, '0')}/${String(total).padStart(2, '0')}`, TW - 26, 612, mono(11), FAINT, 'right', 1.6);
	ls(0);
};

export function mountCup(els, drinksIn, opts = {}) {
	let drinks = drinksIn;
	const renderChips = () => {
		els.chips.textContent = '';
		drinks.forEach((dr, i) => {
			const b = document.createElement('button');
			b.type = 'button';
			b.id = `drink-${dr.code.toLowerCase()}`;
			b.textContent = dr.code;
			b.title = dr.available === false ? `${dr.name} · sold out` : dr.name;
			if (dr.available === false) b.dataset.soldout = '';
			b.style.setProperty('--c', dr.color || '#3F6464');
			b.addEventListener('click', () => setDrink(i));
			els.chips.appendChild(b);
		});
	};
	let setDrink = () => {};
	renderChips();
	try {
		const hero = els.hero;
		const canvas = els.gl;
		const renderer = new THREE.WebGLRenderer({canvas, antialias: true, powerPreference: 'high-performance'});
		renderer.outputColorSpace = THREE.SRGBColorSpace;
		renderer.toneMapping = THREE.ACESFilmicToneMapping;
		renderer.toneMappingExposure = 1.05;

		const scene = new THREE.Scene();

		// studio lighting: a dark room with softboxes, baked into an environment map
		const pmrem = new THREE.PMREMGenerator(renderer);
		const studio = new THREE.Scene();
		studio.background = new THREE.Color(0x030606);
		const softbox = (w, h, pos, intensity, color = '#ffffff') => {
			const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({color: new THREE.Color(color).multiplyScalar(intensity), side: THREE.DoubleSide}));
			m.position.set(...pos);
			m.lookAt(0, 1, 0);
			studio.add(m);
		};
		softbox(7, 3, [0, 7, 1.5], 2.4);            // overhead
		softbox(1.1, 7, [-5.5, 1.5, 2.5], 4.2, '#FFE0DC'); // tall strip, left, blush-warm
		softbox(1.1, 7, [5.5, 1.5, 1.2], 3.0);      // tall strip, right
		softbox(6, 1.2, [0, 1.2, -6.5], 2.2, '#DDEFFF'); // cool kicker behind
		softbox(2.2, 2.2, [3.5, 2.2, 5.5], 1.4, '#FFE5C8'); // warm fill, front right
		softbox(14, 6, [0, 0.5, -8], 0.45, '#3F6464');      // the green set behind, seen in reflections
		softbox(5, 5, [0, -3.5, 1], 0.9, '#F0BFBC');        // the blush podium, bouncing up
		studio.background = new THREE.Color('#0d1f1f');
		scene.environment = pmrem.fromScene(studio, 0.02).texture;

		const key = new THREE.DirectionalLight(0xffffff, 2.0);
		key.position.set(3, 6, 4);
		const rimL = new THREE.DirectionalLight('#FFB4AE', 1.7);   // blush gel, back left
		rimL.position.set(-5, 2.5, -3);
		const rimR = new THREE.DirectionalLight('#F6C6C2', 1.0);   // blush gel, back right
		rimR.position.set(5, 2, -3);
		const bounce = new THREE.HemisphereLight('#EEF4F2', '#F0BFBC', 0.22); // podium bounce from below
		scene.add(key, rimL, rimR, bounce);

		const camera = new THREE.PerspectiveCamera(24, 1, 0.1, 100);
		const root = new THREE.Group();
		scene.add(root);
		const drops = makeDrops();
		const uTime = {value: 0};

		// Clear plastic, the product-render way: additive reflections and glints, plus a fresnel edge.
		// (Refracting glass in three.js would hide the refracting ice inside it.)
		const rimMat = (dropAmt) => new THREE.ShaderMaterial({
			uniforms: {
				uColor: {value: new THREE.Color('#D4E6E3')},
				uAlpha: {value: 0.55},
				uBase: {value: 0.03},
				uDrops: {value: drops.overlay},
				uRepeat: {value: new THREE.Vector2(6, 7.5)},
				uFill: {value: FILL_TOP + 0.02},
				uDropAmt: {value: dropAmt},
			},
			vertexShader: `
				varying vec3 vN; varying vec3 vV; varying vec2 vUv; varying float vY;
				void main() {
					vec4 mv = modelViewMatrix * vec4(position, 1.0);
					vN = normalize(normalMatrix * normal);
					vV = normalize(-mv.xyz);
					vUv = uv; vY = position.y;
					gl_Position = projectionMatrix * mv;
				}`,
			fragmentShader: `
				uniform vec3 uColor; uniform float uAlpha; uniform float uBase; uniform sampler2D uDrops;
				uniform vec2 uRepeat; uniform float uFill; uniform float uDropAmt;
				varying vec3 vN; varying vec3 vV; varying vec2 vUv; varying float vY;
				void main() {
					float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.6);
					vec4 d = texture2D(uDrops, vUv * uRepeat);
					float m = uDropAmt * step(vY, uFill) * step(vUv.y, 0.49) * smoothstep(0.02, 0.12, vY);
					vec3 col = mix(uColor, d.rgb, d.a * m);
					float a = clamp(f * uAlpha + uBase + d.a * m, 0.0, 1.0);
					gl_FragColor = vec4(col, a);
					#include <colorspace_fragment>
				}`,
			transparent: true,
			depthWrite: false,
			side: THREE.DoubleSide,
		});
		const specMat = (normalMap) => new THREE.MeshPhysicalMaterial({
			color: 0x000000, roughness: 0.06, metalness: 0, envMapIntensity: 1.5,
			normalMap: normalMap || null, normalScale: new THREE.Vector2(0.3, 0.3),
			transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
		});

		// cup: outer wall up, rolled rim, inner wall down
		const cupProfile = [new THREE.Vector2(0.0001, 0), new THREE.Vector2(R_BOT - 0.025, 0), new THREE.Vector2(R_BOT, 0.012)];
		for (let i = 1; i <= 40; i++) { const y = 0.012 + (CUP_H - 0.012) * (i / 40); cupProfile.push(new THREE.Vector2(rOut(y), y)); }
		cupProfile.push(new THREE.Vector2(R_TOP + 0.012, CUP_H + 0.006), new THREE.Vector2(R_TOP + 0.011, CUP_H + 0.018), new THREE.Vector2(R_TOP - 0.006, CUP_H + 0.014));
		for (let i = 40; i >= 0; i--) { const y = 0.03 + (CUP_H - 0.03) * (i / 40); cupProfile.push(new THREE.Vector2(rIn(y), y)); }
		cupProfile.push(new THREE.Vector2(0.0001, 0.03));
		const cupGeo = new THREE.LatheGeometry(cupProfile, 128);
		const cup = new THREE.Group();
		const cupRim = new THREE.Mesh(cupGeo, rimMat(1));
		const cupSpec = new THREE.Mesh(cupGeo, specMat(drops.normal));
		cupRim.renderOrder = 2;
		cupSpec.renderOrder = 3;
		cup.add(cupRim, cupSpec);
		root.add(cup);

		// flat lid: recessed centre, raised drinking ring, a skirt that snaps over the rim,
		// a sip spout for drinking without a straw, and a cross slit for when there is one
		const lidProfile = [
			[0.0001, 0.026], [0.2, 0.026], [0.39, 0.027], [0.405, 0.034], [0.42, 0.05], [0.445, 0.056],
			[0.465, 0.05], [0.478, 0.03], [0.494, 0.02], [0.498, 0.0], [0.497, -0.026], [0.486, -0.026],
		].map(([x, y]) => new THREE.Vector2(x, y));
		const lidGeo = new THREE.LatheGeometry(lidProfile, 128);
		const lid = new THREE.Group();
		const lidRim = new THREE.Mesh(lidGeo, rimMat(0));
		const lidSpec = new THREE.Mesh(lidGeo, specMat(null));
		lidRim.renderOrder = 4;
		lidSpec.renderOrder = 5;
		lid.add(lidRim, lidSpec);
		const spout = new THREE.Group();
		const bumpGeo = new THREE.SphereGeometry(1, 48, 20, 0, Math.PI * 2, 0, Math.PI / 2);
		const bumpRim = new THREE.Mesh(bumpGeo, rimMat(0));
		const bumpSpec = new THREE.Mesh(bumpGeo, specMat(null));
		bumpRim.scale.set(0.12, 0.04, 0.06);
		bumpSpec.scale.copy(bumpRim.scale);
		bumpRim.renderOrder = 4;
		bumpSpec.renderOrder = 5;
		const holeMat = new THREE.MeshBasicMaterial({color: '#040808', transparent: true, opacity: 0.8, depthWrite: false});
		const hole = new THREE.Mesh(new THREE.CircleGeometry(1, 32), holeMat);
		hole.scale.set(0.075, 0.017, 1);
		hole.rotation.x = -Math.PI / 2;
		hole.position.y = 0.0405;
		hole.renderOrder = 6;
		spout.add(bumpRim, bumpSpec, hole);
		spout.position.set(-0.16, 0.026, 0.3);
		spout.rotation.y = Math.atan2(-0.16, 0.3);
		lid.add(spout);
		[Math.PI / 4, -Math.PI / 4].forEach((a) => {
			const slit = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.002, 0.005), holeMat);
			slit.position.y = 0.027;
			slit.rotation.y = a;
			slit.renderOrder = 6;
			lid.add(slit);
		});
		root.add(lid);

		// straw
		const straw = new THREE.Mesh(
			new THREE.CylinderGeometry(0.03, 0.03, STRAW_L, 32),
			new THREE.MeshPhysicalMaterial({color: '#203738', roughness: 0.28, clearcoat: 0.8, clearcoatRoughness: 0.15}),
		);
		root.add(straw);
		let strawOn = false;
		straw.visible = false;

		// contact shadow
		const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 1.7), new THREE.MeshBasicMaterial({map: makeShadow(), transparent: true, depthWrite: false, color: '#000000', opacity: 0.85}));
		shadow.rotation.x = -Math.PI / 2;
		shadow.position.y = 0.001;
		shadow.renderOrder = 1;
		scene.add(shadow);
		const podium = new THREE.Mesh(
			new THREE.LatheGeometry([
				[0.0001, 0], [0.58, 0], [0.597, -0.003], [0.609, -0.011], [0.617, -0.023], [0.62, -0.04], [0.64, -0.2], [0.0001, -0.2],
			].map(([x, y]) => new THREE.Vector2(x, y)), 128),
			new THREE.MeshPhysicalMaterial({color: '#E8A29C', roughness: 0.5, clearcoat: 0.25, clearcoatRoughness: 0.4, sheen: 0.4, sheenColor: new THREE.Color('#ffd9d5')}),
		);
		podium.position.y = 0;
		scene.add(podium);
		shadow.material.color.set('#6E4441');

		// label: a slice of cone just outside the wall
		const LBL_W = 0.356, LBL_H = 0.633, LBL_Y = 0.74;
		const theta = LBL_W / (rOut(LBL_Y) + 0.004);
		const tagTex = new THREE.CanvasTexture(tagCanvas);
		tagTex.colorSpace = THREE.SRGBColorSpace;
		tagTex.anisotropy = renderer.capabilities.getMaxAnisotropy();
		const tagMat = new THREE.MeshStandardMaterial({map: tagTex, alphaTest: 0.5, roughness: 0.7, side: THREE.DoubleSide});
		const tag = new THREE.Mesh(new THREE.CylinderGeometry(rOut(LBL_Y + LBL_H / 2) + 0.004, rOut(LBL_Y - LBL_H / 2) + 0.004, LBL_H, 48, 1, true, -theta / 2, theta), tagMat);
		tag.renderOrder = 6;
		const tagPivot = new THREE.Group();
		tag.position.y = 0;
		tagPivot.position.y = LBL_Y;
		tagPivot.add(tag);
		cup.add(tagPivot);

		// ice
		const iceMat = new THREE.MeshPhysicalMaterial({
			color: '#FFFFFF', transmission: 1, roughness: 0.1, thickness: 0.3, ior: 1.31,
			attenuationColor: new THREE.Color('#dff1f2'), attenuationDistance: 0.8,
			sheen: 0.4, sheenColor: new THREE.Color('#eaf7f8'), sheenRoughness: 0.3,
			clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 2.4,
		});
		// real ice freezes cloudy in the middle
		const coreMat = new THREE.MeshStandardMaterial({color: '#ffffff', roughness: 1, transparent: true, opacity: 0.34, depthWrite: false});
		const ICE = [
			[-0.17, 1.12, 0.12, 0.16], [0.12, 1.1, 0.16, 0.15], [0.2, 1.18, -0.1, 0.16], [-0.12, 1.2, -0.18, 0.15],
			[0.0, 1.29, 0.02, 0.17], [-0.2, 1.33, 0.05, 0.14], [0.17, 1.35, 0.12, 0.15], [0.05, 1.4, -0.17, 0.14], [-0.04, 1.06, -0.02, 0.15],
		];
		const rnd = lcg(11);
		const cubes = ICE.map(([x, y, z, s], i) => {
			const m = new THREE.Mesh(new RoundedBoxGeometry(s, s, s, 4, s * 0.2), iceMat);
			m.add(new THREE.Mesh(new RoundedBoxGeometry(s * 0.55, s * 0.48, s * 0.55, 2, s * 0.14), coreMat));
			const a = (i / ICE.length) * Math.PI * 2 + 0.3;
			const rr = 0.5 + rnd() * 0.45;
			root.add(m);
			return {
				m,
				a: new THREE.Vector3(x, y, z),
				rel: new THREE.Vector3(Math.cos(a) * rr, (rnd() - 0.5) * 0.55, Math.sin(a) * rr * 0.8),
				qa: new THREE.Quaternion().setFromEuler(new THREE.Euler(rnd() * 0.6, rnd() * 3, rnd() * 0.6)),
				qe: new THREE.Quaternion().setFromEuler(new THREE.Euler(rnd() * 3, rnd() * 3, rnd() * 3)),
				spin: new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize(),
				speed: 0.25 + rnd() * 0.5,
			};
		});

		// roasted coffee beans that float in when the cup comes apart
		const beanGeo = (() => {
			const g = new THREE.SphereGeometry(0.05, 40, 28);
			const p = g.attributes.position;
			for (let i = 0; i < p.count; i++) {
				const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
				if (z <= 0) continue;
				const d = Math.abs(x - 0.008 * Math.sin(y * 60));
				if (d < 0.012) p.setZ(i, z * (1 - 0.45 * (1 - d / 0.012)));
			}
			g.computeVertexNormals();
			return g;
		})();
		const beanMat = new THREE.MeshPhysicalMaterial({color: '#3A2114', roughness: 0.42, clearcoat: 0.5, clearcoatRoughness: 0.35, sheen: 0.4, sheenColor: new THREE.Color('#7a4a2a')});
		const brnd = lcg(23);
		const beans = Array.from({length: 9}, (_, i) => {
			const m = new THREE.Mesh(beanGeo, beanMat);
			m.scale.set(1, 1.35, 0.72);
			root.add(m);
			const a = (i / 9) * Math.PI * 2 + brnd() * 0.5;
			const rr = 0.78 + brnd() * 0.5;
			return {m, a, rr, fy: 0.12 + brnd() * 0.8, z: (brnd() - 0.3) * 0.6, q: new THREE.Euler(brnd() * 6, brnd() * 6, brnd() * 6), speed: 0.3 + brnd() * 0.5};
		});

		// little droplets of each liquid, hanging in the air around the layers
		const dropGeo = new THREE.SphereGeometry(1, 20, 14);
		const droplets = [];

		// liquid layer: a lathe whose corners round off (a morph target) as it floats free
		const liquidGeo = (rb, rt, h) => {
			const k = Math.min(0.04, h * 0.32);
			const N = 8;
			const r = (y) => rb + (rt - rb) * (y + h / 2) / h;
			const sharp = [], round = [];
			const add = (a, b) => { sharp.push(new THREE.Vector2(a[0], a[1])); round.push(new THREE.Vector2(b[0], b[1])); };
			add([0.0001, -h / 2], [0.0001, -h / 2]);
			add([(rb - k) * 0.5, -h / 2], [(rb - k) * 0.5, -h / 2]);
			for (let j = 0; j <= N; j++) {
				const t = j / N, a = -Math.PI / 2 + t * Math.PI / 2;
				const sp = t < 0.5 ? [rb - k + k * (t * 2), -h / 2] : [r(-h / 2 + k * ((t - 0.5) * 2)), -h / 2 + k * ((t - 0.5) * 2)];
				add(sp, [rb - k + k * Math.cos(a), -h / 2 + k + k * Math.sin(a)]);
			}
			for (let j = 1; j < 10; j++) {
				const y = -h / 2 + k + (h - 2 * k) * (j / 10);
				add([r(y), y], [r(y), y]);
			}
			for (let j = 0; j <= N; j++) {
				const t = j / N, a = t * Math.PI / 2;
				const sp = t < 0.5 ? [r(h / 2 - k + k * (t * 2)), h / 2 - k + k * (t * 2)] : [rt - k * ((t - 0.5) * 2), h / 2];
				add(sp, [rt - k + k * Math.cos(a), h / 2 - k + k * Math.sin(a)]);
			}
			for (let j = 1; j <= 4; j++) add([(rt - k) * (1 - j / 4) + 0.0001, h / 2], [(rt - k) * (1 - j / 4) + 0.0001, h / 2]);
			const g = new THREE.LatheGeometry(sharp, 128);
			const gr = new THREE.LatheGeometry(round, 128);
			g.morphAttributes.position = [gr.attributes.position];
			g.morphAttributes.normal = [gr.attributes.normal];
			gr.dispose();
			g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 3), 3));
			return {g, k};
		};
		// wobble: the floating liquid breathes a little, like it does in zero gravity
		const addWobble = (mat, amp) => {
			mat.onBeforeCompile = (sh) => {
				sh.uniforms.uTime = uTime;
				sh.uniforms.uAmp = amp;
				sh.vertexShader = 'uniform float uTime;\nuniform float uAmp;\n' + sh.vertexShader.replace('#include <morphtarget_vertex>', `#include <morphtarget_vertex>
					float w = sin(position.y * 13.0 + uTime * 2.2) * 0.5 + sin(position.x * 9.0 + position.z * 11.0 + uTime * 1.6) * 0.5;
					transformed += objectNormal * w * uAmp;`);
			};
		};

		// ---------- per drink ----------
		let column = null, liquids = [], pieces = [], explodedTop = 0, notesEls = [], drink = 5, lastE = -1;
		const notesBox = els.notes, leads = els.leads;
		const NS = 'http://www.w3.org/2000/svg';

		const build = (di) => {
			drink = di;
			const d = drinks[di];
			liquids.forEach((l) => { root.remove(l.mesh); l.mesh.geometry.dispose(); l.mesh.material.dispose(); });
			if (column) { root.remove(column); column.geometry.dispose(); column.material.dispose(); }
			droplets.forEach((dr) => { root.remove(dr.m); dr.m.material.dispose(); });
			liquids = [];
			droplets.length = 0;

			const liq = d.layers.filter(([k]) => k !== 'ice');
			const scale = (FILL_TOP - FILL_BOT) / liq.reduce((s, [, h]) => s + h, 0);
			let y = FILL_BOT;
			const byIdx = new Map();
			for (let i = d.layers.length - 1; i >= 0; i--) {
				const [k, h] = d.layers[i];
				if (k === 'ice') continue;
				const hh = h * scale, yb = y, yt = y + hh;
				y = yt;
				const ing = L[k] || L.milk;
				const {g, k: corner} = liquidGeo(rIn(yb) - 0.004, rIn(yt) - 0.004, hh);
				const amp = {value: 0};
				const mat = new THREE.MeshPhysicalMaterial({
					color: 0xffffff, vertexColors: true, roughness: ing.rough, clearcoat: ing.coat, clearcoatRoughness: 0.12,
					sheen: ing.sheen || 0, sheenColor: new THREE.Color('#ffffff'), sheenRoughness: 0.6,
					...(ing.trans ? {transmission: ing.trans, thickness: 0.6, ior: 1.34} : {}),
				});
				addWobble(mat, amp);
				const mesh = new THREE.Mesh(g, mat);
				mesh.morphTargetInfluences = [0];
				root.add(mesh);
				byIdx.set(i, {key: k, mesh, amp, yb, yt, h: hh, corner, r: rIn(yb + hh / 2), own: new THREE.Color(ing.side), top: new THREE.Color(ing.top)});
			}
			// exploded: from the cup rim upward, bottom layer first; each layer drifts and tilts a little
			let cursor = CUP_H + GAP_CUP;
			pieces = [];
			let n = 0;
			for (let i = d.layers.length - 1; i >= 0; i--) {
				const [k, , amt] = d.layers[i];
				const ing = L[k] || L.milk;
				if (k === 'ice') {
					pieces[i] = {kind: 'ice', en: ing.en, tl: `${ing.tl} · ${amt}`, mid: cursor + ICE_SLOT / 2};
					cursor += ICE_SLOT + GAP;
				} else {
					const l = byIdx.get(i);
					const s = n % 2 ? -1 : 1;
					l.eb = cursor;
					l.dx = 0.07 * s; l.dz = 0.06 * s;
					l.rx = 0.16 * s; l.rz = -0.12 * s;
					cursor += l.h + GAP;
					liquids.push(l);
					pieces[i] = {kind: 'liquid', l, en: ing.en, tl: `${ing.tl} · ${amt}`};
					n++;
				}
			}
			const lidE = cursor + 0.1;
			explodedTop = lidE + LID_H + 0.1;
			pieces.unshift({kind: 'lid', en: 'Flat lid', tl: 'TAKIP · SIP OR STRAW', eb: lidE});
			pieces.push({kind: 'cup', en: 'Clear cup', tl: 'BASO · 16 OZ · 473 ML'});
			if (strawOn) pieces.push({kind: 'straw', en: 'Straw', tl: 'ISTRAW · OPTIONAL'});
			const order = d.layers.map((_, i) => byIdx.get(i)).filter(Boolean);
			order.forEach((l, i) => { l.above = (order[i - 1] || l).own; l.below = (order[i + 1] || l).own; });

			// the whole drink as one column, colours bleeding softly into each other
			const prof = [new THREE.Vector2(0.0001, FILL_BOT), new THREE.Vector2(rIn(FILL_BOT) - 0.004, FILL_BOT)];
			for (let j = 1; j <= 60; j++) { const yy = FILL_BOT + (FILL_TOP - FILL_BOT) * (j / 60); prof.push(new THREE.Vector2(rIn(yy) - 0.004, yy)); }
			for (let j = 1; j <= 6; j++) prof.push(new THREE.Vector2((rIn(FILL_TOP) - 0.004) * (1 - j / 6) + 0.0001, FILL_TOP));
			const cg = new THREE.LatheGeometry(prof, 128);
			const cpos = cg.attributes.position, ccol = new Float32Array(cpos.count * 3);
			const up = [...order].reverse(); // bottom layer first
			for (let i = 0; i < cpos.count; i++) {
				const yy = cpos.getY(i), rr = Math.hypot(cpos.getX(i), cpos.getZ(i));
				if (yy >= FILL_TOP - 1e-4 && rr < rIn(FILL_TOP) - 0.006) tmp.copy(order[0].top);
				else {
					// in the whole cup, the cold brew has already mixed into plain water: an Americano is clear brown
					const mixed = (l) => (l.key === 'water' ? AMERICANO : l.own);
					tmp.copy(mixed(up[0]));
					for (let j = 1; j < up.length; j++) tmp.lerp(mixed(up[j]), smooth(up[j].yb - 0.06, up[j].yb + 0.06, yy));
				}
				ccol[i * 3] = tmp.r; ccol[i * 3 + 1] = tmp.g; ccol[i * 3 + 2] = tmp.b;
			}
			cg.setAttribute('color', new THREE.BufferAttribute(ccol, 3));
			const mainIdx = [...byIdx.entries()].reduce((a, b) => (b[1].h > a[1].h ? b : a))[0];
			const mainIng = L[d.layers[mainIdx][0]] || L.milk;
			column = new THREE.Mesh(cg, new THREE.MeshPhysicalMaterial({
				color: 0xffffff, vertexColors: true, roughness: 0.28, clearcoat: 0.4, clearcoatRoughness: 0.15, sheen: 0.2, sheenColor: new THREE.Color('#ffffff'),
				...(mainIng.trans ? {transmission: mainIng.trans * 0.85, thickness: 0.8, ior: 1.34} : {}),
			}));
			root.add(column);

			// droplets of this drink's liquids
			const drnd = lcg(31 + di);
			for (let i = 0; i < 16; i++) {
				const l = liquids[i % liquids.length];
				const m = new THREE.Mesh(dropGeo, new THREE.MeshPhysicalMaterial({color: l.own, roughness: 0.08, clearcoat: 1, clearcoatRoughness: 0.05, ...(l.mesh.material.transmission ? {transmission: 0.9, thickness: 0.05} : {})}));
				root.add(m);
				droplets.push({m, l, a: drnd() * Math.PI * 2, rr: l.r + 0.22 + drnd() * 0.3, dy: (drnd() - 0.5) * (l.h + GAP * 0.8), s: 0.01 + Math.pow(drnd(), 2) * 0.03, sq: 1 + drnd() * 0.25});
			}
			lastE = -1;

			notesBox.textContent = '';
			leads.textContent = '';
			notesEls = pieces.map((p, i) => {
				const el = document.createElement('div');
				el.className = 'note';
				el.innerHTML = `<span class="n">${String(i + 1).padStart(2, '0')}</span><b>${p.en}</b><small>${p.tl}</small>`;
				notesBox.appendChild(el);
				const line = document.createElementNS(NS, 'line');
				const dot = document.createElementNS(NS, 'circle');
				dot.setAttribute('r', '2.5');
				leads.append(line, dot);
				return {el, line, dot};
			});

			drawTag(d, di, drinks.length);
			tagTex.needsUpdate = true;
			els.fig.textContent = `Fig. ${String(di + 1).padStart(2, '0')}/${String(drinks.length).padStart(2, '0')} · ${d.name} · iced · 16 oz`;
			document.querySelectorAll('#chips button').forEach((b, i) => b.setAttribute('aria-pressed', String(i === di)));
		};

		// soft colour blend between layers while they sit together in the cup
		const tmp = new THREE.Color();
		const paint = (e) => {
			const k = 1 - e;
			liquids.forEach((l) => {
				const pos = l.mesh.geometry.attributes.position, col = l.mesh.geometry.attributes.color;
				for (let i = 0; i < pos.count; i++) {
					const y = pos.getY(i), t = (y + l.h / 2) / l.h;
					const r = Math.hypot(pos.getX(i), pos.getZ(i));
					if (y > l.h / 2 - 0.0005 && r < l.r) {
						tmp.copy(l.top);
					} else {
						const wu = smooth(0.5, 1, t) * 0.55 * k, wd = smooth(0.5, 0, t) * 0.55 * k;
						tmp.copy(l.own).multiplyScalar(1 - wu - wd);
						tmp.r += l.above.r * wu + l.below.r * wd;
						tmp.g += l.above.g * wu + l.below.g * wd;
						tmp.b += l.above.b * wu + l.below.b * wd;
					}
					col.setXYZ(i, tmp.r, tmp.g, tmp.b);
				}
				col.needsUpdate = true;
			});
		};

		// ---------- layout ----------
		let W = 1, H = 1, region = {copyR: 0, copyB: 0, pickT: 0};
		const phone = () => W < 760;
		const bgCanvas = document.createElement('canvas');
		const bgTex = new THREE.CanvasTexture(bgCanvas);
		bgTex.colorSpace = THREE.SRGBColorSpace;
		scene.background = bgTex;
		const paintBg = () => {
			const s = 0.5;
			bgCanvas.width = Math.max(2, Math.round(W * s));
			bgCanvas.height = Math.max(2, Math.round(H * s));
			const g = bgCanvas.getContext('2d');
			const cx = (phone() ? W * 0.47 : (region.copyR + W) / 2) * s;
			const cy = (phone() ? (region.copyB + region.pickT) / 2 : H * 0.5) * s;
			g.fillStyle = '#1F3536';
			g.fillRect(0, 0, bgCanvas.width, bgCanvas.height);
			const r = Math.max(W, H) * 0.6 * s;
			const grd = g.createRadialGradient(cx, cy - r * 0.1, 0, cx, cy, r);
			grd.addColorStop(0, '#5A8784');
			grd.addColorStop(0.4, '#3F6464');
			grd.addColorStop(1, '#1F3536');
			g.fillStyle = grd;
			g.fillRect(0, 0, bgCanvas.width, bgCanvas.height);
			// blush glow behind the cup
			const pr = Math.min(W * (phone() ? 0.5 : 0.3), H * 0.42) * s;
			const pk = g.createRadialGradient(cx, cy - pr * 0.2, 0, cx, cy - pr * 0.2, pr);
			pk.addColorStop(0, 'rgba(240,191,188,0.62)');
			pk.addColorStop(0.55, 'rgba(240,191,188,0.26)');
			pk.addColorStop(1, 'rgba(240,191,188,0)');
			g.fillStyle = pk;
			g.fillRect(0, 0, bgCanvas.width, bgCanvas.height);
			bgTex.needsUpdate = true;
		};
		const measure = () => {
			const hr = hero.getBoundingClientRect();
			const c = els.copy.getBoundingClientRect(), p = els.pick.getBoundingClientRect();
			region = {copyR: c.right - hr.left, copyB: c.bottom - hr.top, pickT: p.top - hr.top};
		};
		const resize = () => {
			W = Math.max(1, hero.clientWidth);
			H = Math.max(1, hero.clientHeight);
			renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, phone() ? 1.5 : 2));
			renderer.setSize(W, H, false);
			camera.aspect = W / H;
			leads.setAttribute('viewBox', `0 0 ${W} ${H}`);
			measure();
			paintBg();
		};
		new ResizeObserver(resize).observe(hero);
		new ResizeObserver(measure).observe(els.copy);

		// ---------- state ----------
		let eTarget = 0, eCur = 0, auto = !reduce, autoStart = 0, hasExploded = false, bounceT = -1, prevOff = 0;
		const slider = els.explode;
		const stopAuto = () => { auto = false; };
		const autoE = (t) => {
			const P = [2400, 2600, 1700, 1500], T = P.reduce((a, b) => a + b);
			let x = (t - autoStart) % T;
			if (t < autoStart) return 0;
			if (x < P[0]) return ease(x / P[0]);
			x -= P[0];
			if (x < P[1]) return 1;
			x -= P[1];
			if (x < P[2]) return 1 - ease(x / P[2]);
			return 0;
		};
		slider.addEventListener('input', () => { stopAuto(); eTarget = slider.value / 1000; });
		// scroll wheel and swipes over the hero drive the explosion, then let the page scroll on
		hero.addEventListener('wheel', (ev) => {
			const dy = ev.deltaY * (ev.deltaMode === 1 ? 16 : 1);
			if ((dy > 0 && eTarget < 1) || (dy < 0 && eTarget > 0 && window.scrollY <= 2)) {
				ev.preventDefault();
				stopAuto();
				eTarget = clamp(eTarget + dy * 0.0012);
			}
		}, {passive: false});
		let ty = null;
		canvas.addEventListener('touchstart', (ev) => { ty = ev.touches[0].clientY; }, {passive: true});
		canvas.addEventListener('touchmove', (ev) => {
			if (ty === null) return;
			const y = ev.touches[0].clientY, dy = ty - y;
			ty = y;
			if ((dy > 0 && eTarget < 1) || (dy < 0 && eTarget > 0)) {
				ev.preventDefault();
				stopAuto();
				eTarget = clamp(eTarget + dy * 0.004);
			}
		}, {passive: false});
		canvas.addEventListener('touchend', () => { ty = null; });

		// ---------- render ----------
		const steps = [...document.querySelectorAll('#steps li')];
		let lastStep = -1;
		const v3 = new THREE.Vector3(), wp = new THREE.Vector3();
		const project = (x, y, z) => { v3.set(x, y, z).project(camera); return [(v3.x + 1) / 2 * W, (1 - v3.y) / 2 * H]; };

		const render = (time) => {
			uTime.value = time / 1000;
			const e = eCur;
			const ee = ease(clamp(e));
			const bob = (i) => (reduce ? 0 : Math.sin(time * 0.0012 + i * 1.7) * 0.02 * ee);

			// liquids
			liquids.forEach((l, i) => {
				l.mesh.position.set(l.dx * ee, lerp((l.yb + l.yt) / 2, l.eb + l.h / 2, e) + bob(i), l.dz * ee);
				l.mesh.rotation.set(l.rx * ee + bob(i + 2) * 2, 0, l.rz * ee);
				l.mesh.morphTargetInfluences[0] = smooth(0.05, 0.5, e);
				l.amp.value = reduce ? 0 : 0.006 * smooth(0.3, 1, e);
			});
			if (Math.abs(e - lastE) > 0.003) { paint(e); lastE = e; }
			const whole = e < 0.012;
			column.visible = whole;
			liquids.forEach((l) => { l.mesh.visible = !whole; });

			// lid, cup, straw
			lid.position.set(0.06 * ee, lerp(CUP_H, pieces[0].eb, e) + bob(9), -0.05 * ee);
			lid.rotation.set(0.34 * ee, 0, 0.1 * ee);
			cup.position.set(0, 0.05 * ee + bob(11) * 0.5, 0);
			cup.rotation.set(0.05 * ee, 0, -0.06 * ee);
			const sx = lerp(-0.059, -0.92, e), sy = lerp(1.13, explodedTop * 0.55, e), sz = lerp(0.02, -0.25, e);
			straw.position.set(sx, sy + bob(5), sz);
			straw.rotation.set(0, 0, lerp(-0.14, 0.38, ee));

			// ice
			const icePiece = pieces.find((x) => x.kind === 'ice');
			cubes.forEach((cb, i) => {
				v3.set(cb.rel.x, icePiece.mid + cb.rel.y, cb.rel.z);
				cb.m.position.lerpVectors(cb.a, v3, ee);
				cb.m.position.y += bob(i + 3);
				cb.m.quaternion.slerpQuaternions(cb.qa, cb.qe, ee);
				if (!reduce) cb.m.rotateOnAxis(cb.spin, (time / 1000) * cb.speed * ee);
			});

			// beans and droplets
			const fly = smooth(0.25, 0.9, e);
			beans.forEach((b, i) => {
				b.m.visible = fly > 0.01;
				const s = fly;
				b.m.scale.set(s, 1.35 * s, 0.72 * s);
				b.m.position.set(Math.cos(b.a) * b.rr * lerp(0.4, 1, fly), lerp(0.8, b.fy * explodedTop, fly) + bob(i + 7), Math.sin(b.a) * b.rr * 0.7 + b.z);
				b.m.rotation.set(b.q.x + (reduce ? 0 : time * 0.0003 * b.speed), b.q.y + (reduce ? 0 : time * 0.0004 * b.speed), b.q.z);
			});
			droplets.forEach((dr, i) => {
				const s = dr.s * smooth(0.35, 0.95, e);
				dr.m.visible = s > 0.0005;
				dr.m.scale.set(s, s * dr.sq, s);
				const lp = dr.l.mesh.position;
				dr.m.position.set(lp.x + Math.cos(dr.a) * dr.rr, lp.y + dr.dy + bob(i), lp.z + Math.sin(dr.a) * dr.rr);
			});

			// label: peels off and flies toward the viewer, then snaps back on with a small bounce
			const off = smooth(0, 0.22, e);
			if (prevOff > 0.02 && off <= 0.0001) bounceT = time;
			prevOff = off;
			tagPivot.position.set(0.3 * off, LBL_Y + 0.55 * off, 0.7 * off);
			tagPivot.rotation.set(-0.5 * off, 0.6 * off, 0.25 * off);
			const bt = bounceT < 0 ? 1 : clamp((time - bounceT) / 450);
			const bump = 1 + (reduce ? 0 : Math.sin(bt * Math.PI) * (1 - bt) * 0.18);
			tagPivot.scale.set(bump, bump, bump);
			const op = clamp(1 - off * 1.3);
			tagMat.transparent = op < 1;
			tagMat.opacity = op;
			tag.visible = op > 0.01;

			root.rotation.y = 0.6 * ee + (reduce ? 0 : Math.sin(time * 0.0003) * 0.12);
			shadow.material.opacity = lerp(0.7, 0.38, ee);

			// camera: fit the whole thing into the free part of the hero
			let rx, ry, rw, rh;
			if (phone()) {
				const top = region.copyB + 8, bottom = region.pickT - 8;
				rx = lerp(W / 2, W * 0.4, ee); rw = W - 24 - 150 * ee;
				ry = (top + bottom) / 2; rh = Math.max(120, bottom - top);
			} else {
				const left = region.copyR + 24, right = W - 32 - 230 * ee;
				rx = (left + right) / 2; rw = right - left;
				ry = H * 0.53; rh = H - 120;
			}
			const yTop = lerp(strawOn ? 2.14 : 1.66, explodedTop + 0.2, e), yBot = -0.52;
			const half = lerp(0.68, 1.3, ee);
			const fov = (camera.fov * Math.PI) / 180;
			const hh = Math.max(((yTop - yBot) * H) / (2 * rh), (2 * half * H) / (2 * rw)) * 1.06;
			const dist = hh / Math.tan(fov / 2);
			const cy = (yTop + yBot) / 2;
			const elev = lerp(0.2, 0.3, ee);
			camera.position.set(0, cy + Math.sin(elev) * dist, Math.cos(elev) * dist);
			camera.lookAt(0, cy, 0);
			camera.setViewOffset(W, H, W / 2 - rx, H / 2 - ry, W, H);
			camera.updateProjectionMatrix();
			camera.updateMatrixWorld();
			renderer.render(scene, camera);

			// notes
			const show = smooth(0.6, 1, e);
			const draw = smooth(0.45, 0.85, e);
			const anchors = pieces.map((pc) => {
				if (pc.kind === 'lid') { lid.getWorldPosition(wp); return project(wp.x + 0.5, wp.y + 0.08, wp.z); }
				if (pc.kind === 'straw') { wp.set(-0.04, 0.8, 0); straw.localToWorld(wp); return project(wp.x, wp.y, wp.z); }
				if (pc.kind === 'cup') { cup.getWorldPosition(wp); return project(wp.x + rOut(0.6) + 0.01, 0.6, wp.z); }
				if (pc.kind === 'ice') {
					let best = null;
					cubes.forEach((cb) => { cb.m.getWorldPosition(wp); const p = project(wp.x + 0.08, wp.y, wp.z); if (!best || p[0] > best[0]) best = p; });
					return best;
				}
				pc.l.mesh.getWorldPosition(wp);
				return project(wp.x + pc.l.r + 0.01, wp.y, wp.z);
			});
			const order = anchors.map((a, i) => i).filter((i) => pieces[i].kind !== 'straw').sort((a, b) => anchors[a][1] - anchors[b][1]);
			const minGap = phone() ? 30 : 42;
			const noteW = phone() ? 124 : 200;
			let colX = Math.max(...order.map((i) => anchors[i][0])) + (phone() ? 16 : 30);
			colX = Math.min(colX, W - noteW);
			let prevY = -Infinity;
			order.forEach((i) => {
				const [ax, ay] = anchors[i];
				const ty = Math.max(ay, prevY + minGap);
				prevY = ty;
				const {el, line, dot} = notesEls[i];
				const lx = ax + (colX - 8 - ax) * draw, ly = ay + (ty - ay) * draw;
				line.setAttribute('x1', ax.toFixed(1)); line.setAttribute('y1', ay.toFixed(1));
				line.setAttribute('x2', lx.toFixed(1)); line.setAttribute('y2', ly.toFixed(1));
				dot.setAttribute('cx', ax.toFixed(1)); dot.setAttribute('cy', ay.toFixed(1));
				line.style.opacity = dot.style.opacity = draw > 0.01 ? 1 : 0;
				el.style.transform = `translate(${colX.toFixed(1)}px, ${(ty - 12).toFixed(1)}px)`;
				el.style.opacity = show;
			});

			pieces.forEach((pc, i) => {
				if (pc.kind !== 'straw') return;
				const [ax, ay] = anchors[i];
				const {el, line, dot} = notesEls[i];
				el.style.textAlign = 'right';
				const x = Math.max(8, ax - 18 - el.offsetWidth);
				const lx = ax + (x + el.offsetWidth + 6 - ax) * draw;
				line.setAttribute('x1', ax.toFixed(1)); line.setAttribute('y1', ay.toFixed(1));
				line.setAttribute('x2', lx.toFixed(1)); line.setAttribute('y2', ay.toFixed(1));
				dot.setAttribute('cx', ax.toFixed(1)); dot.setAttribute('cy', ay.toFixed(1));
				line.style.opacity = dot.style.opacity = draw > 0.01 ? 1 : 0;
				el.style.transform = `translate(${x.toFixed(1)}px, ${(ay - 12).toFixed(1)}px)`;
				el.style.opacity = show;
			});

			// copy + readouts
			if (e > 0.6) hasExploded = true;
			const step = e > 0.35 ? 1 : hasExploded ? 2 : 0;
			if (step !== lastStep) { steps.forEach((li, i) => li.classList.toggle('on', i === step)); lastStep = step; if (phone()) measure(); }
			els.pct.textContent = `Exploded ${Math.round(e * 100)}%`;
			if (document.activeElement !== slider) slider.value = Math.round(e * 1000);
		};

		let inView = true, last = 0;
		new IntersectionObserver(([en]) => { inView = en.isIntersecting; }).observe(hero);
		const loop = (time) => {
			requestAnimationFrame(loop);
			if (!inView) return;
			const dt = Math.min(0.05, (time - last) / 1000 || 0.016);
			last = time;
			if (auto) eTarget = autoE(time);
			eCur = reduce ? eTarget : eCur + (eTarget - eCur) * (1 - Math.exp(-dt * (auto ? 30 : 9)));
			if (Math.abs(eCur - eTarget) < 0.0005) eCur = eTarget;
			render(time);
		};

		setDrink = (i) => { build(i); };
		els.straw.addEventListener('click', (ev) => {
			strawOn = !strawOn;
			straw.visible = strawOn;
			ev.currentTarget.setAttribute('aria-pressed', String(strawOn));
			ev.currentTarget.textContent = strawOn ? 'Straw on' : '+ Straw';
			build(drink);
		});
		build(Math.max(0, drinks.findIndex((x) => x.code === (opts.initial || 'SPL'))));
		resize();
		if (location.hash === '#exploded' || reduce) { auto = false; eTarget = eCur = 1; }
		if (opts.still || location.hash === '#still') { auto = false; eTarget = eCur = 0; } // product stills and the share image
		autoStart = performance.now() + 700;
		render(performance.now());
		els.msg.hidden = true;
		requestAnimationFrame(loop);

		Promise.all([
			document.fonts.load('900 40px "Inter Tight"'),
			document.fonts.load('500 12px "Geist Mono"'),
			document.fonts.load('italic 400 20px "Instrument Serif"'),
		]).then(() => { drawTag(drinks[drink], drink, drinks.length); tagTex.needsUpdate = true; measure(); paintBg(); }).catch(() => {});
		return {
			// show one drink and take it apart (used by the menu cards)
			show(code) {
				const i = drinks.findIndex((x) => x.code === code);
				if (i < 0) return;
				auto = false;
				build(i);
				eTarget = 1;
			},
			setDrinks(next) {
				if (!next?.length) return;
				const code = drinks[drink]?.code;
				drinks = next;
				renderChips();
				const keep = drinks.findIndex((x) => x.code === code);
				build(keep >= 0 ? keep : 0);
			},
		};
	} catch (err) {
		els.msg.textContent = "This browser can't draw the 3D cup.";
		console.error(err);
		return {setDrinks() {}, show() {}};
	}
}
