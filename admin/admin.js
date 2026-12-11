// rd.brew admin: today's status, menu, announcement, links, password.
// Writes go straight to Supabase; row-level security only lets the rd.brewcafe@gmail.com login change anything.
import {supabase, connected} from '../lib/db.js';
import {ADMIN_EMAIL, safeUrl, timeAgo} from '../lib/data.js';

const $ = (id) => document.getElementById(id);

// ---------- toast ----------
let toastTimer = 0;
function toast(text, bad = false) {
	const t = $('toast');
	t.textContent = text;
	t.classList.toggle('bad', bad);
	t.hidden = false;
	clearTimeout(toastTimer);
	toastTimer = setTimeout(() => { t.hidden = true; }, bad ? 6000 : 2200);
}
const failed = (error) => toast(`Couldn't save: ${error.message || error}. Check your connection and try again.`, true);

// ---------- login ----------
function showLogin(message = '') {
	$('app').hidden = true;
	$('login').hidden = false;
	$('login-msg').textContent = message;
	$('not-connected').hidden = connected;
	$('login-btn').disabled = !connected;
}

async function showApp(session) {
	if ((session.user.email || '').toLowerCase() !== ADMIN_EMAIL) {
		await supabase.auth.signOut();
		showLogin("This account can't edit rd.brew.");
		return;
	}
	$('login').hidden = true;
	$('app').hidden = false;
	$('who').textContent = `Logged in as ${session.user.email}`;
	await Promise.all([loadToday(), loadMenu(), loadSettings()]);
}

$('login-form').addEventListener('submit', async (ev) => {
	ev.preventDefault();
	$('login-msg').textContent = '';
	$('login-btn').disabled = true;
	const {data, error} = await supabase.auth.signInWithPassword({
		email: $('login-email').value.trim(),
		password: $('login-password').value,
	});
	$('login-btn').disabled = false;
	if (error) {
		$('login-msg').textContent = /invalid/i.test(error.message) ? 'Wrong email or password.' : `Couldn't log in: ${error.message}`;
		return;
	}
	$('login-password').value = '';
	showApp(data.session);
});

// ---------- tabs ----------
const tabs = ['today', 'menu', 'announce', 'links', 'account'];
tabs.forEach((name) => {
	$(`tab-${name}`).addEventListener('click', () => {
		tabs.forEach((n) => {
			$(`tab-${n}`).setAttribute('aria-selected', String(n === name));
			$(`panel-${n}`).hidden = n !== name;
		});
	});
});

// ---------- today ----------
let today = null;
function paintStates(state) {
	document.querySelectorAll('#states button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.state === state)));
}
async function loadToday() {
	const {data, error} = await supabase.from('status').select('*').eq('id', 1).single();
	if (error) return failed(error);
	today = data;
	paintStates(data.state);
	$('t-spot').value = data.spot;
	$('t-map').value = data.map_url;
	$('t-hours').value = data.hours;
	$('t-note').value = data.note;
	$('t-updated').textContent = `Last updated ${timeAgo(data.updated_at)}`;
}
async function saveToday(patch, label) {
	const {data, error} = await supabase.from('status').update(patch).eq('id', 1).select().single();
	if (error) return failed(error);
	today = data;
	paintStates(data.state);
	$('t-updated').textContent = `Last updated ${timeAgo(data.updated_at)}`;
	toast(label);
}
document.querySelectorAll('#states button').forEach((b) => {
	b.addEventListener('click', () => saveToday({state: b.dataset.state}, `Saved: ${b.firstChild.textContent.trim()}`));
});
$('today-form').addEventListener('submit', (ev) => {
	ev.preventDefault();
	const map = $('t-map').value.trim();
	if (map && !safeUrl(map)) return toast('The Maps link must start with https://', true);
	saveToday({spot: $('t-spot').value.trim(), map_url: map, hours: $('t-hours').value.trim(), note: $('t-note').value.trim()}, 'Saved');
});

// ---------- menu ----------
let items = [];
async function loadMenu() {
	const {data, error} = await supabase.from('menu_items').select('*').order('sort_order').order('name');
	if (error) return failed(error);
	items = data;
	renderMenu();
}

function field(labelText, input) {
	const l = document.createElement('label');
	l.append(document.createTextNode(labelText), input);
	return l;
}
function input(type, value, attrs = {}) {
	const i = document.createElement('input');
	i.type = type;
	if (type === 'checkbox') i.checked = Boolean(value);
	else i.value = value ?? '';
	Object.assign(i, attrs);
	return i;
}
function check(labelText, value) {
	const l = document.createElement('label');
	const i = input('checkbox', value);
	l.append(i, document.createTextNode(labelText));
	return [l, i];
}

function renderMenu() {
	const list = $('menu-list');
	list.textContent = '';
	items.forEach((it, idx) => {
		const card = document.createElement('form');
		card.className = 'card';
		card.style.setProperty('--c', it.color || '#3F6464');

		const head = document.createElement('div');
		head.className = 'card-head';
		const sw = document.createElement('span');
		sw.className = 'sw';
		const title = document.createElement('b');
		title.textContent = `${it.code} · ${it.name}`;
		head.append(sw, title);
		if (!it.available) {
			const t = document.createElement('span');
			t.className = 'tagout';
			t.textContent = 'Sold out';
			head.append(t);
		}
		if (!it.visible) {
			const t = document.createElement('span');
			t.className = 'mono';
			t.textContent = 'Hidden';
			head.append(t);
		}

		const name = input('text', it.name, {maxLength: 40, required: true});
		const code = input('text', it.code, {maxLength: 4, required: true});
		const note = input('text', it.note, {maxLength: 60});
		const price = input('number', it.price, {min: 0, max: 9999, step: 1, required: true, inputMode: 'numeric'});
		const g1 = document.createElement('div');
		g1.className = 'grid2';
		g1.append(field('Code', code), field('Price (₱)', price));

		const checks = document.createElement('div');
		checks.className = 'checks';
		const [iL, iced] = check('Iced', it.iced);
		const [hL, hot] = check('Hot', it.hot);
		checks.append(iL, hL);

		const sold = document.createElement('label');
		sold.className = 'switch';
		const soldIn = input('checkbox', !it.available);
		sold.append(document.createTextNode('Sold out'), soldIn);
		const vis = document.createElement('label');
		vis.className = 'switch';
		const visIn = input('checkbox', it.visible);
		vis.append(document.createTextNode('Show on site'), visIn);

		const row = document.createElement('div');
		row.className = 'row';
		const save = document.createElement('button');
		save.className = 'btn blush small';
		save.type = 'submit';
		save.textContent = 'Save';
		const up = document.createElement('button');
		up.className = 'btn ghost small';
		up.type = 'button';
		up.textContent = '↑';
		up.setAttribute('aria-label', `Move ${it.name} up`);
		up.disabled = idx === 0;
		const down = document.createElement('button');
		down.className = 'btn ghost small';
		down.type = 'button';
		down.textContent = '↓';
		down.setAttribute('aria-label', `Move ${it.name} down`);
		down.disabled = idx === items.length - 1;
		const del = document.createElement('button');
		del.className = 'btn danger small';
		del.type = 'button';
		del.textContent = 'Delete';
		row.append(save, up, down, del);

		card.append(head, field('Name', name), g1, field('Short description', note), checks, sold, vis, row);

		// sold out and show-on-site save on tap, like the status buttons
		soldIn.addEventListener('change', () => saveItem(it.id, {available: !soldIn.checked}, soldIn.checked ? `${it.code} marked sold out` : `${it.code} back on`));
		visIn.addEventListener('change', () => saveItem(it.id, {visible: visIn.checked}, visIn.checked ? `${it.code} shown on site` : `${it.code} hidden`));
		card.addEventListener('submit', (ev) => {
			ev.preventDefault();
			if (!iced.checked && !hot.checked) return toast('Tick Iced, Hot, or both.', true);
			saveItem(it.id, {
				name: name.value.trim(),
				code: code.value.trim().toUpperCase(),
				note: note.value.trim(),
				price: Math.max(0, Math.round(Number(price.value) || 0)),
				iced: iced.checked,
				hot: hot.checked,
			}, 'Saved');
		});
		up.addEventListener('click', () => swap(idx, idx - 1));
		down.addEventListener('click', () => swap(idx, idx + 1));
		let armed = false;
		del.addEventListener('click', async () => {
			if (!armed) {
				armed = true;
				del.classList.add('armed');
				del.textContent = 'Confirm delete';
				setTimeout(() => { armed = false; del.classList.remove('armed'); del.textContent = 'Delete'; }, 4000);
				return;
			}
			const {error} = await supabase.from('menu_items').delete().eq('id', it.id);
			if (error) return failed(error);
			toast(`${it.code} deleted`);
			loadMenu();
		});

		list.append(card);
	});
}

async function saveItem(id, patch, label) {
	const {error} = await supabase.from('menu_items').update(patch).eq('id', id);
	if (error) return failed(error);
	toast(label);
	loadMenu();
}

async function swap(a, b) {
	const A = items[a], B = items[b];
	if (!A || !B) return;
	// give them distinct orders even if they were equal
	const oa = A.sort_order === B.sort_order ? a : A.sort_order;
	const ob = A.sort_order === B.sort_order ? b : B.sort_order;
	const r1 = await supabase.from('menu_items').update({sort_order: ob}).eq('id', A.id);
	const r2 = await supabase.from('menu_items').update({sort_order: oa}).eq('id', B.id);
	if (r1.error || r2.error) return failed(r1.error || r2.error);
	loadMenu();
}

$('add-item').addEventListener('click', async () => {
	const max = items.reduce((m, it) => Math.max(m, it.sort_order || 0), 0);
	const {error} = await supabase.from('menu_items').insert({code: 'NEW', name: 'New drink', note: '', price: 99, sort_order: max + 1, visible: false});
	if (error) return failed(error);
	toast('Added "New drink" at the bottom (hidden until you turn on Show on site)');
	loadMenu();
});

// ---------- announcement + links (one settings row) ----------
async function loadSettings() {
	const {data, error} = await supabase.from('settings').select('*').eq('id', 1).single();
	if (error) return failed(error);
	$('a-text').value = data.announcement;
	$('a-on').checked = data.announcement_on;
	$('a-count').textContent = `${data.announcement.length}/140`;
	$('l-fb').value = data.facebook_url;
	$('l-ig').value = data.instagram_url;
	$('l-mail').value = data.email;
}
async function saveSettings(patch) {
	const {error} = await supabase.from('settings').update(patch).eq('id', 1);
	if (error) return failed(error);
	toast('Saved');
}
$('a-text').addEventListener('input', () => { $('a-count').textContent = `${$('a-text').value.length}/140`; });
$('announce-form').addEventListener('submit', (ev) => {
	ev.preventDefault();
	saveSettings({announcement: $('a-text').value.trim(), announcement_on: $('a-on').checked});
});
$('links-form').addEventListener('submit', (ev) => {
	ev.preventDefault();
	const fb = $('l-fb').value.trim(), ig = $('l-ig').value.trim();
	if ((fb && !safeUrl(fb)) || (ig && !safeUrl(ig))) return toast('Links must start with https://', true);
	saveSettings({facebook_url: fb, instagram_url: ig, email: $('l-mail').value.trim()});
});

// ---------- account ----------
$('pw-form').addEventListener('submit', async (ev) => {
	ev.preventDefault();
	if ($('pw1').value !== $('pw2').value) return toast("The two passwords don't match.", true);
	const {error} = await supabase.auth.updateUser({password: $('pw1').value});
	if (error) return failed(error);
	$('pw1').value = $('pw2').value = '';
	toast('Password changed');
});
$('logout').addEventListener('click', async () => {
	await supabase.auth.signOut();
	showLogin();
});

// ---------- boot ----------
if (!connected) {
	showLogin();
} else {
	const {data} = await supabase.auth.getSession();
	if (data.session) showApp(data.session);
	else showLogin();
}
