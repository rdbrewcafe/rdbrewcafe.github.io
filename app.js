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

function renderToday(status, week) {
	const v = todayView(status, new Date(), week);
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

let cup = null;

function renderMenu(items) {
	const list = $('menu');
	list.textContent = '';
	// one price for everything? say it once in the heading; otherwise show it on every card
	const same = items.length > 0 && items.every((d) => d.price === items[0].price);
	const head = $('menu-price');
	head.textContent = '';
	if (same) {
		const p = pesoPrice(items[0].price);
		p.className = '';
		head.append(p, document.createTextNode(' lahat.'));
	} else {
		head.append(document.createTextNode('Menu.'));
	}

	items.forEach((d) => {
		const li = el('li');
		li.style.setProperty('--c', d.color || '#3F6464');
		if (d.available === false) li.classList.add('is-out');
		const btn = el('button', 'card-btn');
		btn.type = 'button';
		btn.setAttribute('aria-label', `${d.name}${d.available === false ? ', sold out' : ''}: show what's inside`);

		const shot = el('span', 'shot');
		const img = document.createElement('img');
		img.src = `assets/cups/${String(d.code).toLowerCase()}.jpg`;
		img.alt = '';
		img.loading = 'lazy';
		img.width = 900;
		img.height = 1125;
		img.addEventListener('error', () => { img.remove(); shot.classList.add('noimg'); shot.textContent = d.code; });
		shot.append(img);

		const meta = el('span', 'meta');
		const row = el('span', 'row');
		row.append(el('span', '', d.code), el('span', '', d.hot === false ? 'ICED ONLY' : d.iced === false ? 'HOT ONLY' : 'ICED · HOT'));
		if (!same) row.append(pesoPrice(d.price));
		meta.append(el('b', '', d.name), el('i', '', d.note || ''), row);
		btn.append(shot, meta);
		if (d.available === false) btn.append(el('span', 'card-out', 'Sold out'));

		btn.addEventListener('click', () => {
			cup?.show(d.code);
			$('top').scrollIntoView({behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'});
		});
		li.append(btn);
		list.append(li);
	});
}

function renderWeek(rows) {
	const box = $('week-days');
	box.textContent = '';
	$('week').hidden = !rows?.length;
	(rows || []).forEach((r) => {
		const date = new Date(`${r.day}T00:00:00Z`);
		const li = el('li', r.off ? 'off' : '');
		const when = el('span', 'when');
		when.append(el('b', '', date.toLocaleDateString('en-US', {timeZone: 'UTC', weekday: 'short'})), el('small', '', date.toLocaleDateString('en-US', {timeZone: 'UTC', month: 'short', day: 'numeric'})));
		const what = el('span', 'what');
		if (r.off) what.append(el('b', '', 'Rest day'));
		else {
			what.append(el('b', '', r.spot || 'Spot to follow'));
			if (r.hours || r.note) what.append(el('small', '', [r.hours, r.note].filter(Boolean).join(' · ')));
		}
		li.append(when, what);
		const map = safeUrl(r.map_url);
		if (map && !r.off) {
			const a = el('a', 'map', 'Map →');
			a.href = map;
			a.target = '_blank';
			a.rel = 'noopener';
			li.append(a);
		}
		box.append(li);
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
	renderToday(data.status, data.week);
	renderAnnouncement(data.settings);
	renderMenu(visibleItems(data.menu));
	renderLinks(data.settings);
	renderWeek(data.week);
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
cup = mountCup({
	hero: $('top'), gl: $('gl'), leads: $('leads'), notes: $('notes'), msg: $('msg'),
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
