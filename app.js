// Public page: renders today's status, the announcement, the menu and the links, and mounts the 3D cup.
// Data comes from Supabase (lib/db.js); until it arrives, or if it fails, the printed-menu defaults show.
import {loadAll} from './lib/db.js';
import {DEFAULT_MENU, DEFAULT_SETTINGS, visibleItems, todayView, safeUrl} from './lib/data.js';
import {mountCup} from './cup3d.js';

const $ = (id) => document.getElementById(id);

const el = (tag, cls, text) => {
	const n = document.createElement(tag);
	if (cls) n.className = cls;
	if (text != null) n.textContent = text;
	return n;
};

// Inter Tight has no ₱, so the peso sign is a P with two bars (same as print).
const pesoPrice = (amount) => {
	const wrap = el('span', 'price');
	const p = el('span', 'peso', 'P');
	p.append(document.createElement('i'), document.createElement('i'));
	wrap.append(p, document.createTextNode(String(amount)));
	return wrap;
};

function renderToday(status) {
	const v = todayView(status);
	$('today').dataset.tone = v.tone;
	$('today-title').textContent = v.title;
	$('today-lines').textContent = v.lines.join(' · ');
	$('today-lines').hidden = v.lines.length === 0;
	const map = $('today-map');
	map.hidden = !v.mapUrl;
	if (v.mapUrl) map.href = v.mapUrl;
	$('today-updated').textContent = v.updated ? `Updated ${v.updated}` : '';
}

function renderAnnouncement(settings) {
	const text = String(settings.announcement || '').trim();
	const bar = $('announce');
	bar.hidden = !(settings.announcement_on && text);
	bar.textContent = text;
}

function renderMenu(items) {
	const list = $('menu');
	list.textContent = '';
	items.forEach((d) => {
		const li = el('li');
		li.style.setProperty('--c', d.color || '#3F6464');
		if (d.available === false) li.classList.add('is-out');
		const nm = el('div', 'nm');
		nm.append(el('b', '', d.name), el('i', '', d.note || ''));
		const rt = el('div', 'rt');
		rt.append(el('b', '', d.code), pesoPrice(d.price), el('span', '', d.hot === false ? 'ICED ONLY' : d.iced === false ? 'HOT ONLY' : 'ICED · HOT'), el('span', 'out', 'Sold out'));
		li.append(el('span', 'bar-c'), nm, rt);
		list.append(li);
	});
}

function renderLinks(settings) {
	const fb = safeUrl(settings.facebook_url), ig = safeUrl(settings.instagram_url);
	$('fb').hidden = !fb;
	if (fb) $('fb').href = fb;
	$('ig').hidden = !ig;
	if (ig) $('ig').href = ig;
	$('mail').textContent = settings.email || '';
	$('copy-mail').hidden = !settings.email;
}

function render(data) {
	renderToday(data.status);
	renderAnnouncement(data.settings);
	renderMenu(visibleItems(data.menu));
	renderLinks(data.settings);
}

// copy the email: clipboard where allowed, otherwise select it so the viewer can copy
$('copy-mail').addEventListener('click', async (ev) => {
	const btn = ev.currentTarget, text = $('mail').textContent;
	try {
		await navigator.clipboard.writeText(text);
		btn.textContent = 'Copied';
	} catch {
		const r = document.createRange();
		r.selectNodeContents($('mail'));
		const sel = window.getSelection();
		sel.removeAllRanges();
		sel.addRange(r);
		btn.textContent = 'Selected';
	}
	setTimeout(() => { btn.textContent = 'Copy'; }, 1800);
});

// film grain over the render: a clean render reads as fake
(() => {
	const c = document.createElement('canvas');
	c.width = c.height = 180;
	const g = c.getContext('2d');
	const img = g.createImageData(180, 180);
	for (let i = 0; i < img.data.length; i += 4) {
		const v = Math.random() * 255;
		img.data[i] = img.data[i + 1] = img.data[i + 2] = v;
		img.data[i + 3] = 255;
	}
	g.putImageData(img, 0, 0);
	$('grain').style.backgroundImage = `url(${c.toDataURL('image/png')})`;
})();

// 1. defaults right away, so the page is never empty
render({status: null, menu: DEFAULT_MENU, settings: DEFAULT_SETTINGS});
const cup = mountCup({
	hero: $('hero'), gl: $('gl'), leads: $('leads'), notes: $('notes'), msg: $('msg'),
	copy: $('copy'), pick: $('pick'), explode: $('explode'), pct: $('pct'), fig: $('fig'),
	straw: $('straw'), chips: $('chips'),
}, visibleItems(DEFAULT_MENU));

// 2. live data, then every minute while the page is visible
let lastMenu = '';
async function refresh() {
	const data = await loadAll();
	render(data);
	const drinks = visibleItems(data.menu);
	const key = JSON.stringify(drinks.map((d) => [d.code, d.name, d.color, d.available, d.layers]));
	if (key !== lastMenu) {
		lastMenu = key;
		cup.setDrinks(drinks);
	}
}
refresh();
setInterval(() => { if (document.visibilityState === 'visible') refresh(); }, 60000);
