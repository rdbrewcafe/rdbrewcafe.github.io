// More: Reports, Feedback, This week (schedule), Stock, Account.
import {h, peso, toast, failed, openSheet, closeSheet, state, emit, supabase, loadSchedule, loadStock, lowStock} from './core.js';
import {report, reportCsv, manilaDay, addDays, discountLog, DISC_LABEL} from '../lib/till.js';
import {safeUrl, DEFAULT_MENU} from '../lib/data.js';

let page = '';
export const setMorePage = (p) => { page = p; };

export function renderMore(root) {
	root.textContent = '';
	if (page === 'reports') return renderReports(root);
	if (page === 'feedback') return renderFeedback(root);
	if (page === 'schedule') return renderSchedule(root);
	if (page === 'stock') return renderStock(root);
	if (page === 'account') return renderAccount(root);
	const low = lowStock().length;
	const item = (p, title, sub, badge) => h('button', {type: 'button', class: 'more-item', onclick: () => { page = p; renderMore(root); window.scrollTo(0, 0); }},
		h('span', {}, h('b', {}, title), h('small', {}, sub)), badge ? h('em', {}, badge) : null, h('i', {'aria-hidden': 'true'}, '›'));
	root.append(h('h2', {class: 'title'}, 'More'),
		h('div', {class: 'more-list'},
			item('reports', 'Reports', 'Sales, best sellers, busy hours, profit'),
			item('feedback', 'Feedback', 'What customers said from the receipt QR'),
			item('schedule', 'This week', 'Plan where you’ll park; shows on the website'),
			item('stock', 'Stock', 'Cups, lids, milk, beans…', low ? `${low} low` : ''),
			item('account', 'Account', 'Links, password, log out')));
}

const back = (root, title) => h('div', {class: 'subhead'},
	h('button', {type: 'button', class: 'backbtn', onclick: () => { page = ''; renderMore(root); }}, '‹ More'),
	h('h2', {class: 'title'}, title));

// ---------- feedback (supabase/007_feedback.sql; customers send it from rdbrewcafe.github.io/r/) ----------
const FACE = {1: '😕', 2: '🙂', 3: '😍'};
const SWEET_LABEL = {less: 'too sweet', right: 'sweet just right', more: 'not sweet enough'};
async function renderFeedback(root) {
	root.append(back(root, 'Feedback'));
	const body = h('div', {class: 'stack'}, h('p', {class: 'hint'}, 'Loading…'));
	root.append(body);
	const since = new Date(Date.now() - 30 * 864e5).toISOString();
	const {data, error} = await supabase.from('feedback').select('*').gte('created_at', since).order('created_at', {ascending: false}).limit(500);
	body.textContent = '';
	if (error) return body.append(h('p', {class: 'hint'}, `Couldn't load feedback: ${error.message}. If it's the first time, paste supabase/007_feedback.sql into Supabase first.`));
	if (!data.length) return body.append(h('p', {class: 'hint'}, 'Nothing yet (last 30 days). Show the 🧾 Receipt QR after a sale; the receipt asks how the drink was.'));
	const names = Object.fromEntries(DEFAULT_MENU.map((d) => [d.code, d.name]));
	const by = new Map();
	for (const f of data) {
		const d = by.get(f.drink) || {n: 0, love: 0, meh: 0, less: 0, more: 0};
		d.n += 1; if (f.rating === 3) d.love += 1; if (f.rating === 1) d.meh += 1; if (f.sweet === 'less') d.less += 1; if (f.sweet === 'more') d.more += 1;
		by.set(f.drink, d);
	}
	body.append(h('p', {class: 'hint'}, `${data.length} rating${data.length === 1 ? '' : 's'} in the last 30 days`),
		h('div', {class: 'book'}, [...by].sort((a, b) => b[1].n - a[1].n).map(([code, d]) => h('div', {class: 'entry'},
			h('span', {class: 't'}, code),
			h('span', {class: 'w'}, `${names[code] || code} · 😍 ${d.love} · 😕 ${d.meh}${d.less ? ` · ${d.less} too sweet` : ''}${d.more ? ` · ${d.more} not sweet enough` : ''}`),
			h('b', {class: 'a'}, `${Math.round((d.love / d.n) * 100)}% 😍`)))));
	const notes = data.filter((f) => f.comment);
	body.append(h('h3', {class: 'sub'}, 'Comments'), notes.length
		? h('div', {class: 'book'}, notes.map((f) => h('div', {class: 'entry'},
			h('span', {class: 't'}, new Date(f.created_at).toLocaleDateString('en-PH', {timeZone: 'Asia/Manila', month: 'short', day: 'numeric'})),
			h('span', {class: 'w'}, `${FACE[f.rating] || ''} ${f.drink}${f.sweet ? ` (${SWEET_LABEL[f.sweet]})` : ''}: ${f.comment}`))))
		: h('p', {class: 'hint'}, 'No written comments yet.'));
}

// ---------- reports ----------
// range: days back from today, or 0 for the dates picked below the chips.
let range = 7, picked = null;
function downloadCsv(name, text) {
	// The BOM lets Excel read ₱ and ñ right.
	const url = URL.createObjectURL(new Blob(['﻿' + text], {type: 'text/csv'}));
	const a = h('a', {href: url, download: name});
	document.body.append(a); a.click(); a.remove();
	setTimeout(() => URL.revokeObjectURL(url), 1000);
}
async function renderReports(root) {
	root.append(back(root, 'Reports'));
	const today = manilaDay();
	const redraw = () => { root.textContent = ''; renderReports(root); };
	const chips = h('div', {class: 'seg'}, [[1, 'Today'], [7, '7 days'], [30, '30 days'], [3650, 'All'], [0, 'Pick dates']].map(([n, label]) => h('button', {type: 'button', class: n === range ? 'on' : '', onclick: () => { range = n; redraw(); }}, label)));
	root.append(chips);
	if (!range) {
		picked = picked || {from: addDays(today, -1), to: addDays(today, -1)};
		const pick = (key) => h('input', {type: 'date', value: picked[key], max: today, onchange: (e) => {
			if (!e.target.value) return;
			picked = {...picked, [key]: e.target.value};
			if (picked.from > picked.to) picked = key === 'from' ? {...picked, to: picked.from} : {...picked, from: picked.to};
			redraw();
		}});
		root.append(h('div', {class: 'dates'}, h('label', {}, 'From', pick('from')), h('label', {}, 'To', pick('to'))));
	}
	const body = h('div', {class: 'stack'}, h('p', {class: 'hint'}, 'Loading…'));
	root.append(body);
	const from = range ? addDays(today, -(range - 1)) : picked.from, to = range ? today : picked.to;
	const [s, e] = await Promise.all([
		supabase.from('sales').select('day, created_at, spot, method, total, cups, items, voided').gte('day', from).lte('day', to),
		supabase.from('expenses').select('day, created_at, category, note, amount, from_box, voided').gte('day', from).lte('day', to),
	]);
	body.textContent = '';
	if (s.error || e.error) return body.append(h('p', {class: 'banner warn'}, 'Couldn’t load reports. Check your signal.'));
	const r = report(s.data, e.data);
	const file = `rd-brew-${range === 3650 ? 'all' : from === to ? from : `${from}-to-${to}`}.csv`;
	body.append(h('button', {type: 'button', class: 'btn ghost', disabled: !r.days.length, onclick: () => downloadCsv(file, reportCsv(s.data, e.data))}, 'Download CSV'));
	const stat = (label, value, cls = '') => h('div', {class: `stat ${cls}`}, h('small', {}, label), h('b', {}, value));
	const bars = (title, rows, fmt) => {
		const max = Math.max(1, ...rows.map(([, v]) => v));
		return h('div', {class: 'card'}, h('h3', {}, title), rows.length ? h('div', {class: 'bars'}, rows.map(([k, v]) => h('div', {class: 'bar'},
			h('span', {class: 'k'}, k), h('span', {class: 'track'}, h('span', {class: 'fill', style: `width:${(v / max) * 100}%`})), h('span', {class: 'v'}, fmt(v))))) : h('p', {class: 'hint'}, 'Nothing yet.'));
	};
	body.append(
		h('div', {class: 'stats'}, stat('Sales', peso(r.sales), 'big'), stat('Cups', String(r.cups), 'big'), stat('Cash', peso(r.cash)), stat('QR', peso(r.qr)), stat('Expenses', peso(r.expenses)), stat('Profit', peso(r.profit), r.profit < 0 ? 'neg' : ''), r.discounts ? stat('Senior / PWD off', peso(r.discounts)) : null),
		bars('Best sellers (cups)', r.items, String),
		bars('Add-ons sold', r.addons, String),
		bars('Busy hours (cups)', r.hours, String),
		bars('By spot (sales)', r.spots, peso),
		h('div', {class: 'card'}, h('h3', {}, 'Day by day'), r.days.length ? h('table', {class: 'days'},
			h('thead', {}, h('tr', {}, h('th', {}, 'Day'), h('th', {}, 'Cups'), h('th', {}, 'Sales'), h('th', {}, 'Spent'))),
			h('tbody', {}, r.days.map((d) => h('tr', {}, h('td', {}, new Date(`${d.day}T00:00:00Z`).toLocaleDateString('en-PH', {timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric'})), h('td', {}, String(d.cups)), h('td', {}, peso(d.sales)), h('td', {}, peso(d.expenses))))))
			: h('p', {class: 'hint'}, 'Nothing yet.')),
		discountCard(discountLog(s.data)));
}

// Senior / PWD discounts are a tax deduction, but only with a log: date, name, ID number, what they bought, amount off.
function discountCard(log) {
	const date = (iso) => new Date(iso).toLocaleDateString('en-PH', {timeZone: 'Asia/Manila', month: 'short', day: 'numeric', year: 'numeric'});
	const copy = async () => {
		const rows = [['Date', 'Type', 'Name', 'ID number', 'Item', 'Price', 'Discount', 'Paid'],
			...log.map((d) => [date(d.created_at), DISC_LABEL[d.kind], d.name, d.id_no, d.item, d.gross, d.discount, d.gross - d.discount])];
		try { await navigator.clipboard.writeText(rows.map((r) => r.join('\t')).join('\n')); toast('Copied. Paste it into a spreadsheet.'); }
		catch { toast('Couldn’t copy on this phone.', {bad: true}); }
	};
	return h('div', {class: 'card'}, h('h3', {}, 'Senior / PWD log (for BIR)'), log.length
		? [h('div', {class: 'book'}, log.map((d) => h('div', {class: 'entry'},
			h('span', {class: 't'}, date(d.created_at).replace(/, \d{4}$/, '')),
			h('span', {class: 'w'}, `${DISC_LABEL[d.kind]} · ${d.name} · ID ${d.id_no} · ${d.item}`),
			h('b', {class: 'a'}, `−${peso(d.discount)}`)))),
			h('button', {type: 'button', class: 'btn ghost', onclick: copy}, 'Copy for a spreadsheet')]
		: h('p', {class: 'hint'}, 'No Senior / PWD discounts in this range.'));
}

// ---------- schedule ----------
const dayLabel = (day) => new Date(`${day}T00:00:00Z`).toLocaleDateString('en-PH', {timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric'});
function renderSchedule(root) {
	root.append(back(root, 'This week'), h('p', {class: 'hint'}, 'Plan the next two weeks. The website shows the next 7 days as “This week”.'));
	const list = h('div', {class: 'rows'});
	const today = manilaDay();
	for (let i = 0; i < 14; i++) {
		const day = addDays(today, i);
		const r = state.schedule.find((x) => x.day === day);
		list.append(h('button', {type: 'button', class: `srow${r?.off ? ' off' : ''}`, onclick: () => editDay(day, r, root)},
			h('b', {}, i === 0 ? `Today · ${dayLabel(day)}` : dayLabel(day)),
			h('span', {}, !r ? 'Not planned' : r.off ? 'Rest day' : `${r.spot || 'Spot not set'}${r.hours ? ` · ${r.hours}` : ''}`),
			h('i', {'aria-hidden': 'true'}, '›')));
	}
	root.append(list);
}
function editDay(day, r, root) {
	r = r || {day, off: false, spot: '', hours: '', map_url: '', note: ''};
	const off = h('input', {type: 'checkbox', checked: r.off});
	const spot = h('input', {type: 'text', maxlength: 80, value: r.spot, placeholder: 'Spot'});
	const hours = h('input', {type: 'text', maxlength: 40, value: r.hours, placeholder: 'e.g. 5–10 PM'});
	const map = h('input', {type: 'url', maxlength: 300, value: r.map_url, placeholder: 'https://maps.app.goo.gl/…'});
	const note = h('input', {type: 'text', maxlength: 120, value: r.note, placeholder: 'optional'});
	const picks = h('div', {class: 'picks'}, state.spots.map((s) => h('button', {type: 'button', onclick: () => { spot.value = s; }}, s)));
	openSheet(dayLabel(day), h('form', {class: 'stack', onsubmit: async (e) => {
		e.preventDefault();
		if (map.value.trim() && !safeUrl(map.value)) return toast('The Maps link must start with https://', {bad: true});
		const row = {day, off: off.checked, spot: spot.value.trim(), hours: hours.value.trim(), map_url: map.value.trim(), note: note.value.trim()};
		const {error} = await supabase.from('schedule').upsert(row);
		if (error) return failed(error);
		await loadSchedule();
		closeSheet();
		root.textContent = '';
		renderSchedule(root);
		toast('Saved');
	}},
		h('label', {class: 'switch'}, 'Rest day (no selling)', off),
		h('label', {}, 'Spot', spot), state.spots.length ? picks : null,
		h('div', {class: 'two'}, h('label', {}, 'Hours', hours), h('label', {}, 'Note', note)),
		h('label', {}, 'Google Maps link', map),
		h('button', {type: 'submit', class: 'btn big'}, 'Save day'),
		state.schedule.some((x) => x.day === day) ? h('button', {type: 'button', class: 'btn ghost', onclick: async () => {
			const {error} = await supabase.from('schedule').delete().eq('day', day);
			if (error) return failed(error);
			await loadSchedule();
			closeSheet();
			root.textContent = '';
			renderSchedule(root);
			toast('Cleared');
		}}, 'Clear this day') : null));
}

// ---------- stock ----------
function renderStock(root) {
	root.append(back(root, 'Stock'), h('p', {class: 'hint'}, 'Cups and lids go down by themselves with every sale. When milk, beans or a sauce hits 0, the drinks that need it are marked sold out.'));
	const list = h('div', {class: 'rows'});
	state.stock.forEach((it) => {
		const low = Number(it.qty) <= Number(it.low_at);
		const step = ['kg', 'L'].includes(it.unit) ? 0.5 : 1;
		const set = async (qty) => {
			qty = Math.max(0, Math.round(qty * 100) / 100);
			const before = it.qty;
			it.qty = qty;
			emit('stock');
			const {error} = await supabase.from('stock_items').update({qty}).eq('id', it.id);
			if (error) { it.qty = before; emit('stock'); return failed(error); }
			if (qty <= 0 && it.drinks?.length) { toast(`${it.name} is out: ${it.drinks.join(', ')} marked sold out`); document.dispatchEvent(new CustomEvent('reload-menu')); }
		};
		list.append(h('div', {class: `strow${low ? ' low' : ''}`},
			h('button', {type: 'button', class: 'stname', onclick: () => setExact(it, set)}, h('b', {}, it.name), h('small', {}, `${low ? 'Low · ' : ''}warn at ${it.low_at} ${it.unit}`)),
			h('div', {class: 'qty big'},
				h('button', {type: 'button', 'aria-label': `Less ${it.name}`, onclick: () => set(Number(it.qty) - step)}, '−'),
				h('button', {type: 'button', class: 'n', onclick: () => setExact(it, set)}, `${Number(it.qty)} ${it.unit}`),
				h('button', {type: 'button', 'aria-label': `More ${it.name}`, onclick: () => set(Number(it.qty) + step)}, '+'))));
	});
	root.append(list);
}
function setExact(it, set) {
	const qty = h('input', {type: 'number', inputmode: 'decimal', min: 0, step: 'any', value: Number(it.qty)});
	const low = h('input', {type: 'number', inputmode: 'decimal', min: 0, step: 'any', value: Number(it.low_at)});
	openSheet(it.name, h('form', {class: 'stack', onsubmit: async (e) => {
		e.preventDefault();
		const lowAt = Math.max(0, Number(low.value) || 0);
		if (lowAt !== Number(it.low_at)) {
			const {error} = await supabase.from('stock_items').update({low_at: lowAt}).eq('id', it.id);
			if (error) return failed(error);
			it.low_at = lowAt;
		}
		await set(Number(qty.value) || 0);
		closeSheet();
		toast('Saved');
	}}, h('label', {}, `How many now (${it.unit})`, qty), h('label', {}, `Warn me at (${it.unit})`, low), h('button', {type: 'submit', class: 'btn big'}, 'Save')));
}

// ---------- account ----------
function renderAccount(root) {
	root.append(back(root, 'Account'));
	const set = state.settings || {};
	const fb = h('input', {type: 'url', maxlength: 200, value: set.facebook_url || ''});
	const ig = h('input', {type: 'url', maxlength: 200, value: set.instagram_url || ''});
	const mail = h('input', {type: 'email', maxlength: 120, value: set.email || ''});
	root.append(h('form', {class: 'card stack', onsubmit: async (e) => {
		e.preventDefault();
		if ((fb.value.trim() && !safeUrl(fb.value)) || (ig.value.trim() && !safeUrl(ig.value))) return toast('Links must start with https://', {bad: true});
		const patch = {facebook_url: fb.value.trim(), instagram_url: ig.value.trim(), email: mail.value.trim()};
		const {error} = await supabase.from('settings').update(patch).eq('id', 1);
		if (error) return failed(error);
		Object.assign(state.settings, patch);
		toast('Links saved');
	}}, h('h3', {}, 'Links on the website'), h('label', {}, 'Facebook', fb), h('label', {}, 'Instagram', ig), h('label', {}, 'Email', mail), h('button', {type: 'submit', class: 'btn'}, 'Save links')));

	const p1 = h('input', {type: 'password', autocomplete: 'new-password', minlength: 10, required: true});
	const p2 = h('input', {type: 'password', autocomplete: 'new-password', minlength: 10, required: true});
	root.append(h('form', {class: 'card stack', onsubmit: async (e) => {
		e.preventDefault();
		if (p1.value !== p2.value) return toast('The two passwords don’t match.', {bad: true});
		const {error} = await supabase.auth.updateUser({password: p1.value});
		if (error) return failed(error);
		p1.value = p2.value = '';
		toast('Password changed');
	}}, h('h3', {}, 'Change password'), h('label', {}, 'New password (10+ characters)', p1), h('label', {}, 'Repeat it', p2), h('button', {type: 'submit', class: 'btn'}, 'Change password')));

	root.append(h('button', {type: 'button', class: 'btn ghost wide', onclick: async () => { await supabase.auth.signOut(); location.reload(); }}, 'Log out'));
}
