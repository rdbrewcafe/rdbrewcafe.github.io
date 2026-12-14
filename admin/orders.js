// Orders: every paid order with a cup, oldest first, for whoever is making the drinks.
// Tap "Served" when it's handed over. Works on the till phone or on a second phone logged in to the app:
// while this screen is open it checks for new orders every few seconds and buzzes when one comes in.
import {h, peso, buzz, toast, orders, markServed} from './core.js';
import {isCup, cupLines} from '../lib/till.js';

const LATE_MIN = 7; // a card turns pink after this many minutes
let seen = null;    // order ids already shown, so only new ones buzz

const mins = (iso) => Math.max(0, Math.floor((Date.now() - new Date(iso)) / 60000));
const waited = (iso) => { const m = mins(iso); return m < 1 ? 'just now' : `${m} min`; };

// "Cafe Latte · hot · 50% sweet · Oat milk +₱25"
function detail(l) {
	return [l.name, l.temp, l.sweet != null && l.sweet !== 100 ? `${l.sweet}% sweet` : '', ...(l.addons || []).map((a) => (a.price ? `${a.name} +${peso(a.price)}` : a.name))].filter(Boolean).join(' · ');
}

function card({row, num}) {
	const cups = row.items.filter(isCup), others = row.items.filter((l) => !isCup(l));
	return h('article', {class: `order${mins(row.created_at) >= LATE_MIN ? ' late' : ''}`},
		h('header', {},
			h('b', {class: 'num'}, `#${num}`),
			h('span', {class: `who${row.name ? '' : ' none'}`}, row.name || 'no name'),
			h('small', {}, waited(row.created_at))),
		// what's written on each cup (same as the till's read-back), so the right cup goes to the right person
		h('ul', {}, cups.map((l) => h('li', {}, h('b', {class: 'cup'}, `${l.qty > 1 ? `${l.qty}× ` : ''}${cupLines([{...l, qty: 1}], row.name)[0]}`), h('span', {}, detail(l)))),
			others.map((l) => h('li', {class: 'extra'}, h('b', {}, `+ ${l.qty}× ${l.name}`)))),
		h('button', {type: 'button', class: 'btn big served', onclick: () => {
			buzz();
			markServed(row, new Date().toISOString());
			toast(`#${num} served`, {action: 'Undo', onAction: () => markServed(row, null)});
		}}, 'Served ✓'));
}

export function renderOrders(root) {
	root.textContent = '';
	const all = orders();
	const waiting = all.filter((o) => !o.served);
	const done = all.filter((o) => o.served).sort((a, b) => (a.served < b.served ? 1 : -1)).slice(0, 5);

	if (seen && waiting.some((o) => !seen.has(o.row.id))) { try { navigator.vibrate?.([90, 60, 90]); } catch {} }
	seen = new Set(all.map((o) => o.row.id));

	root.append(h('h2', {class: 'title'}, 'Orders'),
		h('p', {class: 'hint'}, waiting.length ? `${waiting.length} to make · oldest first` : 'Nothing waiting. New orders show up here after they’re paid.'));
	if (waiting.length) root.append(h('div', {class: 'orders'}, waiting.map(card)));
	if (done.length) {
		root.append(h('p', {class: 'label'}, 'Just served'),
			h('div', {class: 'served-list'}, done.map(({row, num}) => h('div', {},
				h('span', {}, h('b', {}, `#${num}`), ` ${row.name || row.items.filter(isCup).map((l) => `${l.qty}× ${l.code}`).join(', ')} · ${peso(row.total)}`),
				h('button', {type: 'button', class: 'opt', onclick: () => { markServed(row, null); toast(`#${num} is back in the queue`); }}, 'Not yet')))));
	}
}
