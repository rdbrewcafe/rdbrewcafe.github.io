// Receipt + feedback page. With a #link from the till's receipt QR it shows that order and asks about those drinks;
// without one (the QR on cups and the menu board) it asks which drink they had. Feedback goes to Supabase `feedback`
// (supabase/007_feedback.sql): anyone can add a row, only the admin login can read them.
import {decodeSale, saleRef} from '../lib/receipt.js';
import {DEFAULT_MENU} from '../lib/data.js';
import {lineTotal, discount, DISC_LABEL} from '../lib/till.js';
import {supabase} from '../lib/db.js';
import {savePhoto} from './photo.js';

const $ = (id) => document.getElementById(id);
function h(tag, attrs = {}, ...kids) {
	const n = document.createElement(tag);
	for (const [k, v] of Object.entries(attrs)) {
		if (v == null || v === false) continue;
		if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
		else n.setAttribute(k, v === true ? '' : v);
	}
	kids.flat().forEach((c) => c != null && c !== false && n.append(c instanceof Node ? c : document.createTextNode(String(c))));
	return n;
}
const peso = (n) => `₱${Math.round(Number(n) || 0).toLocaleString('en-PH')}`;
const manila = (iso, opts) => new Date(iso).toLocaleString('en-PH', {timeZone: 'Asia/Manila', ...opts});
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NAMES = Object.fromEntries(DEFAULT_MENU.map((d) => [d.code, d.name]));
const FACES = [[1, '😕', 'Meh'], [2, '🙂', 'Okay'], [3, '😍', 'Love it']];
const SWEET = [['less', 'Too sweet'], ['right', 'Just right'], ['more', 'Not sweet enough']];

const sale = location.hash.length > 1 ? decodeSale(location.hash.slice(1)) : null;
const DONE_KEY = `rdbrew:rated:${sale?.id || 'walk-in'}`;
const answers = new Map(); // drink code -> {rating, sweet}

// ---------- receipt ----------
if (sale) {
	$('receipt').hidden = false;
	$('r-total').textContent = peso(sale.total);
	$('r-paid').textContent = sale.method === 'cash'
		? `Paid cash ${peso(sale.paid)}${sale.change ? ` · change ${peso(sale.change)}` : ''}`
		: 'Paid by QR (GCash / bank)';
	const meta = [
		['Date', manila(sale.created_at, {month: 'short', day: 'numeric', year: 'numeric'})],
		['Time', manila(sale.created_at, {hour: 'numeric', minute: '2-digit'})],
		sale.spot ? ['Spot', sale.spot] : null,
		['Ref', saleRef(sale.id)],
	].filter(Boolean);
	$('r-meta').append(...meta.flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v)]));
	for (const l of sale.items) {
		const cup = l.temp !== 'none';
		const what = [cup ? (l.temp === 'iced' ? 'Iced' : 'Hot') : '', cup ? `${l.sweet}% sweet` : '', ...(l.addons || []).map((a) => `+ ${a.name}${a.price ? ` ${peso(a.price)}` : ''}`),
			l.disc ? `${DISC_LABEL[l.disc.kind]} 20% off −${peso(discount(l))}` : ''].filter(Boolean).join(' · ');
		$('r-lines').append(h('li', {}, h('b', {}, `${l.qty}× ${l.name}`), h('span', {}, peso(lineTotal(l))), what ? h('small', {}, what) : null));
	}
	$('r-lines').after(h('div', {class: 'sum'}, h('span', {}, 'Total'), h('span', {}, peso(sale.total))));
	$('save').addEventListener('click', async () => {
		$('save').textContent = 'Making photo…';
		try { await savePhoto(sale, $('photo')); } finally { $('save').textContent = 'Save photo'; }
	});
	$('photo-close').addEventListener('click', () => { $('photo').hidden = true; });
	$('share').addEventListener('click', async () => {
		const data = {title: 'rd.brew receipt', text: `rd.brew receipt · ${peso(sale.total)} · ${saleRef(sale.id)}`, url: location.href};
		try {
			if (navigator.share) return await navigator.share(data);
			await navigator.clipboard.writeText(location.href);
			$('share').textContent = 'Link copied';
		} catch {}
	});
}

// ---------- feedback ----------
function drinkCard(code) {
	const a = answers.get(code);
	const faces = h('div', {class: 'faces'}, FACES.map(([n, face, label]) => h('button', {
		type: 'button', class: a.rating === n ? 'on' : null, 'aria-pressed': String(a.rating === n), 'aria-label': `${NAMES[code] || code}: ${label}`,
		onclick: () => { a.rating = a.rating === n ? 0 : n; drawDrinks(); },
	}, face, h('small', {}, label))));
	const sweet = h('div', {class: 'sweet'}, SWEET.map(([k, label]) => h('button', {
		type: 'button', class: a.sweet === k ? 'on' : null, 'aria-pressed': String(a.sweet === k),
		onclick: () => { a.sweet = a.sweet === k ? '' : k; drawDrinks(); },
	}, label)));
	return h('div', {class: 'drink'}, h('b', {}, NAMES[code] || code), faces, sweet);
}
function drawDrinks() {
	$('drinks').replaceChildren(...[...answers.keys()].map(drinkCard));
	$('send').disabled = ![...answers.values()].some((a) => a.rating);
}

if (sale) {
	for (const l of sale.items) if (l.temp !== 'none' && !answers.has(l.code)) answers.set(l.code, {rating: 0, sweet: ''});
}
if (!answers.size) {
	// walk-in: pick the drink(s) first
	$('rate-lead').textContent = 'Which one did you have? Tap it, then a face.';
	const picker = $('picker');
	picker.hidden = false;
	const drawPicker = () => picker.replaceChildren(...DEFAULT_MENU.map((d) => h('button', {
		type: 'button', class: answers.has(d.code) ? 'on' : null, 'aria-pressed': String(answers.has(d.code)),
		onclick: () => { answers.has(d.code) ? answers.delete(d.code) : answers.set(d.code, {rating: 0, sweet: ''}); drawPicker(); drawDrinks(); },
	}, d.name)));
	drawPicker();
}
drawDrinks();

function thanks(again = false) {
	$('rate').hidden = true;
	$('thanks').hidden = false;
	if (again) $('thanks-lead').textContent = 'You already rated this order. Thanks! A recommendation on Facebook helps other people find the white car.';
}
let already = false;
try { already = Boolean(sale && localStorage.getItem(DONE_KEY)); } catch {}
if (already) thanks(true);

$('send').addEventListener('click', async () => {
	const comment = $('comment').value.trim().slice(0, 500);
	const rows = [...answers].filter(([, a]) => a.rating).map(([drink, a], i) => ({
		sale_id: sale && UUID.test(sale.id) ? sale.id : null, drink, rating: a.rating, sweet: a.sweet, comment: i === 0 ? comment : '',
	}));
	if (!rows.length) return;
	$('send').disabled = true;
	$('status').className = 'status';
	$('status').textContent = 'Sending…';
	const {error} = supabase ? await supabase.from('feedback').insert(rows) : {error: {message: 'offline'}};
	if (error) {
		$('send').disabled = false;
		$('status').className = 'status bad';
		$('status').textContent = "Couldn't send. Check your signal and tap Send again.";
		return;
	}
	try { localStorage.setItem(DONE_KEY, '1'); } catch {}
	thanks();
});
