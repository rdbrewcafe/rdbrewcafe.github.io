// Shared plumbing for the rd.brew app: data, the offline outbox, and small UI helpers.
import {supabase, connected} from '../lib/db.js';
import {manilaDay, addDays} from '../lib/till.js';

export {supabase, connected};

// ---------- tiny DOM helper ----------
// h('div', {class: 'x', onclick}, 'text', child) — strings become text nodes, so database text is never parsed as HTML.
export function h(tag, attrs = {}, ...kids) {
	const n = document.createElement(tag);
	for (const [k, v] of Object.entries(attrs || {})) {
		if (v == null || v === false) continue;
		if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
		else if (k === 'class') n.className = v;
		else if (k === 'style') n.style.cssText = v;
		else if (k in n && typeof v !== 'string') n[k] = v;
		else n.setAttribute(k, v === true ? '' : v);
	}
	kids.flat().forEach((c) => { if (c != null && c !== false) n.append(c instanceof Node ? c : document.createTextNode(String(c))); });
	return n;
}
export const $ = (s, root = document) => root.querySelector(s);
export const peso = (n) => `₱${Math.round(Number(n) || 0).toLocaleString('en-PH')}`;
export const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
	const r = (Math.random() * 16) | 0;
	return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
}));
export const buzz = () => { try { navigator.vibrate?.(12); } catch {} };

// ---------- toast ----------
let toastTimer = 0;
export function toast(text, {bad = false, action = '', onAction = null, ms = 0} = {}) {
	const t = $('#toast');
	t.textContent = '';
	t.append(h('span', {}, text));
	if (action && onAction) t.append(h('button', {type: 'button', onclick: () => { t.hidden = true; onAction(); }}, action));
	t.classList.toggle('bad', bad);
	t.hidden = false;
	clearTimeout(toastTimer);
	toastTimer = setTimeout(() => { t.hidden = true; }, ms || (bad ? 6000 : action ? 5000 : 2200));
}
export const failed = (error) => toast(`Couldn't save: ${error?.message || error}. Check your signal and try again.`, {bad: true});

// ---------- bottom sheet ----------
let sheetClose = null;
export function openSheet(title, body, {onClose} = {}) {
	closeSheet();
	const root = $('#sheet');
	root.textContent = '';
	const close = () => { root.hidden = true; $('#sheet-bg').hidden = true; sheetClose = null; onClose?.(); };
	root.append(h('div', {class: 'sheet-head'}, h('h2', {}, title), h('button', {type: 'button', class: 'x', 'aria-label': 'Close', onclick: close}, '×')), body);
	root.hidden = false;
	$('#sheet-bg').hidden = false;
	sheetClose = close;
	root.querySelector('input, button:not(.x)')?.focus({preventScroll: true});
	return close;
}
export function closeSheet() { sheetClose?.(); }

// The phone keyboard covers the bottom of the screen without moving fixed things up.
// --kb is how much it covers; the sheet sits on top of it, and the box you type in scrolls to the top of the sheet.
const vv = window.visualViewport;
if (vv) {
	const fit = () => {
		const kb = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
		document.documentElement.style.setProperty('--kb', `${kb}px`);
		document.documentElement.style.setProperty('--vvh', `${Math.round(vv.height)}px`);
	};
	vv.addEventListener('resize', fit);
	vv.addEventListener('scroll', fit);
	fit();
}
document.addEventListener('focusin', (e) => {
	const sheet = $('#sheet');
	if (!e.target.matches?.('input, textarea') || !sheet?.contains(e.target)) return;
	setTimeout(() => { sheet.scrollTop += e.target.getBoundingClientRect().top - sheet.getBoundingClientRect().top - 48; }, 350); // after the keyboard slides up
});

// ---------- shared state ----------
export const state = {
	menu: [], status: null, settings: null,
	day: manilaDay(), sales: [], expenses: [], dayRow: null,
	stock: [], schedule: [], spots: [],
};
export const bus = new EventTarget();
export const emit = (what) => bus.dispatchEvent(new CustomEvent('change', {detail: what}));

// ---------- offline outbox ----------
// Sales and expenses are written here first (with an id made on the phone), then sent.
// Sending the same row twice is harmless: it's an upsert on that id.
const OUTBOX = 'rdbrew:outbox';
const readBox = () => { try { return JSON.parse(localStorage.getItem(OUTBOX) || '[]'); } catch { return []; } };
const writeBox = (b) => { try { localStorage.setItem(OUTBOX, JSON.stringify(b)); } catch {} };
export const pendingCount = () => readBox().length;
export const pendingRows = (table) => readBox().filter((x) => x.table === table).map((x) => x.row);

export function queue(table, row) {
	const box = readBox().filter((x) => !(x.table === table && x.row.id === row.id));
	box.push({table, row});
	writeBox(box);
	emit('sync');
	flush();
}

let flushing = false;
export async function flush() {
	if (flushing || !navigator.onLine) { emit('sync'); return; }
	flushing = true;
	try {
		for (const item of readBox()) {
			if (item.table === 'sales' && item.row.method === 'gcash') item.row.method = 'qr';
			const {error} = await supabase.from(item.table).upsert(item.row);
			if (error) break;
			writeBox(readBox().filter((x) => !(x.table === item.table && x.row.id === item.row.id)));
		}
		await flushServed();
	} finally {
		flushing = false;
		emit('sync');
	}
}
window.addEventListener('online', flush);
setInterval(flush, 15000);

// ---------- served marks (Orders tab, supabase/009_orders.sql) ----------
// Kept apart from the outbox: a mark is a small update on a sale, and if it can't be sent it never holds up new sales.
// {saleId: time served, or null for "not yet"}; the phone's own mark wins until the database has it.
const SERVED = 'rdbrew:served';
const readServed = () => { try { return JSON.parse(localStorage.getItem(SERVED) || '{}'); } catch { return {}; } };
const writeServed = (m) => { try { localStorage.setItem(SERVED, JSON.stringify(m)); } catch {} };
export const servedAt = (row) => { const m = readServed(); return row.id in m ? m[row.id] : row.served_at || null; };
export function markServed(row, at) {
	writeServed({...readServed(), [row.id]: at});
	emit('orders');
	flush();
}
async function flushServed() {
	const waiting = new Set([...pendingRows('sales'), ...unpaid()].map((r) => r.id));
	for (const [id, at] of Object.entries(readServed())) {
		if (waiting.has(id)) continue; // the sale itself isn't on the database yet (or isn't paid yet)
		const {data, error} = await supabase.from('sales').update({served_at: at}).eq('id', id).select('id, served_at');
		if (error) break;
		const m = readServed();
		if (m[id] === at) { delete m[id]; writeServed(m); }
		const row = data?.[0] && state.sales.find((r) => r.id === id);
		if (row) row.served_at = data[0].served_at;
	}
}
// ---------- pay later ----------
// Orders made first and paid after serving. They live on this phone only and aren't sales (or in any total) until paid;
// paying saves them as a normal sale with the same id and time, so the order number and served mark carry over.
const UNPAID = 'rdbrew:unpaid';
export const unpaid = () => { try { return JSON.parse(localStorage.getItem(UNPAID) || '[]'); } catch { return []; } };
const writeUnpaid = (list) => { try { localStorage.setItem(UNPAID, JSON.stringify(list)); } catch {} emit('orders'); };
export const saveUnpaid = (row) => writeUnpaid([...unpaid().filter((r) => r.id !== row.id), {...row, unpaid: true}]);
export const dropUnpaid = (id) => writeUnpaid(unpaid().filter((r) => r.id !== id));

// Orders still to hand over (or still to pay): not undone, has a cup. Oldest first; #1 is the day's first order.
export function orders() {
	const byTime = [...state.sales, ...unpaid()].sort((a, b) => (a.created_at < b.created_at ? -1 : 1));
	return byTime.map((r, i) => ({row: r, num: i + 1, served: servedAt(r)})).filter((o) => !o.row.voided && (o.row.cups > 0 || o.row.unpaid));
}
export const waitingCount = () => orders().filter((o) => !o.served || o.row.unpaid).length;

// ---------- loading ----------
const mergeById = (server, local) => {
	const m = new Map(server.map((r) => [r.id, r]));
	local.forEach((r) => m.set(r.id, r));
	return [...m.values()].sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
};

export async function loadMenu() {
	const {data, error} = await supabase.from('menu_items').select('*').order('sort_order').order('name');
	if (!error) { state.menu = data; emit('menu'); }
	return error;
}
export async function loadStatus() {
	const [s, g] = await Promise.all([
		supabase.from('status').select('*').eq('id', 1).single(),
		supabase.from('settings').select('*').eq('id', 1).single(),
	]);
	if (!s.error) state.status = s.data;
	if (!g.error) state.settings = g.data;
	emit('status');
	return s.error || g.error;
}
export async function loadToday() {
	state.day = manilaDay();
	const [s, e, d] = await Promise.all([
		supabase.from('sales').select('*').eq('day', state.day),
		supabase.from('expenses').select('*').eq('day', state.day),
		supabase.from('days').select('*').eq('day', state.day).maybeSingle(),
	]);
	state.sales = mergeById(s.data || [], pendingRows('sales').filter((r) => r.day === state.day));
	state.expenses = mergeById(e.data || [], pendingRows('expenses').filter((r) => r.day === state.day));
	state.dayRow = d.data || {day: state.day, float: 0, counted: null, note: ''};
	emit('money');
	return s.error || e.error || d.error;
}
export async function loadStock() {
	const {data, error} = await supabase.from('stock_items').select('*').order('sort_order').order('name');
	if (!error) { state.stock = data; emit('stock'); }
	return error;
}
export async function loadSchedule() {
	const from = manilaDay();
	const {data, error} = await supabase.from('schedule').select('*').gte('day', addDays(from, -1)).lte('day', addDays(from, 14)).order('day');
	if (!error) { state.schedule = data; emit('schedule'); }
	return error;
}
export async function loadSpots() {
	const {data} = await supabase.from('sales').select('spot, day').neq('spot', '').order('day', {ascending: false}).limit(300);
	const fromSchedule = state.schedule.map((r) => r.spot);
	state.spots = [...new Set([...(data || []).map((r) => r.spot), ...fromSchedule, state.status?.spot].filter(Boolean))].slice(0, 8);
	emit('spots');
}
export async function loadAll() {
	await Promise.all([loadMenu(), loadStatus(), loadToday(), loadStock(), loadSchedule()]);
	await loadSpots();
	remember();
	flush();
}

// ---------- the last data, kept on the phone so the app opens instantly ----------
const CACHE = 'rdbrew:cache';
const KEEP = ['menu', 'status', 'settings', 'day', 'sales', 'expenses', 'dayRow', 'stock', 'schedule', 'spots'];
export function remember() {
	try { localStorage.setItem(CACHE, JSON.stringify(Object.fromEntries(KEEP.map((k) => [k, state[k]])))); } catch {}
}
export function hydrate() {
	try {
		const c = JSON.parse(localStorage.getItem(CACHE) || 'null');
		if (!c) return false;
		const sameDay = c.day === manilaDay();
		KEEP.forEach((k) => {
			if (!(k in c)) return;
			if (!sameDay && ['sales', 'expenses', 'dayRow'].includes(k)) return;
			state[k] = c[k];
		});
		if (!sameDay) state.day = manilaDay();
		state.sales = mergeById(state.sales || [], pendingRows('sales').filter((r) => r.day === state.day));
		state.expenses = mergeById(state.expenses || [], pendingRows('expenses').filter((r) => r.day === state.day));
		return true;
	} catch { return false; }
}
bus.addEventListener('change', (e) => { if (e.detail !== 'sync') { clearTimeout(rememberTimer); rememberTimer = setTimeout(remember, 400); } });
let rememberTimer = 0;

export const lowStock = () => state.stock.filter((s) => Number(s.qty) <= Number(s.low_at) && (Number(s.low_at) > 0 || Number(s.qty) <= 0));
export const thumb = (code) => `../assets/cups/t/${String(code).toLowerCase()}.jpg`;
