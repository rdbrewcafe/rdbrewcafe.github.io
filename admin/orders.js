// Orders: every paid order with a cup, oldest first, for whoever is making the drinks.
// Tap "Served" when it's handed over. Works on the till phone or on a second phone logged in to the app:
// while this screen is open it checks for new orders every few seconds and buzzes when one comes in.
// Pay-later orders stay here, marked "Not paid", until Cash or QR on the card saves the sale (even after Served).
import {h, peso, buzz, toast, orders, markServed, dropUnpaid} from './core.js';
import {isCup, cupLines} from '../lib/till.js';
import {payOwed} from './sell.js';

const LATE_MIN = 7; // a card turns pink after this many minutes
let seen = null;    // order ids already shown, so only new ones buzz

const mins = (iso) => Math.max(0, Math.floor((Date.now() - new Date(iso)) / 60000));
const waited = (iso) => { const m = mins(iso); return m < 1 ? 'just now' : `${m} min`; };

// "Cafe Latte · hot · 50% sweet · Oat milk +₱25"
function detail(l) {
	return [l.name, l.temp, l.shot === 'one' ? '1 shot' : '', l.sweet != null && l.sweet !== 100 ? `${l.sweet}% sweet` : '', ...(l.addons || []).map((a) => (a.price ? `${a.name} +${peso(a.price)}` : a.name))].filter(Boolean).join(' · ');
}

function card({row, num, served}) {
	const cups = row.items.filter(isCup), others = row.items.filter((l) => !isCup(l));
	const cancel = h('button', {type: 'button', class: 'backlink'}, 'Cancel order');
	let armed = false;
	cancel.addEventListener('click', () => {
		if (!armed) { armed = true; cancel.textContent = 'Sure? Tap again'; setTimeout(() => { armed = false; cancel.textContent = 'Cancel order'; }, 3500); return; }
		dropUnpaid(row.id);
		toast(`#${num} cancelled`);
	});
	return h('article', {class: `order${row.unpaid ? ' unpaid' : ''}${!served && mins(row.created_at) >= LATE_MIN ? ' late' : ''}`},
		h('header', {},
			h('b', {class: 'num'}, `#${num}`),
			h('span', {class: `who${row.name ? '' : ' none'}`}, row.name || 'no name'),
			h('small', {}, waited(row.created_at))),
		// what's written on each cup (same as the till's read-back), so the right cup goes to the right person
		h('ul', {}, cups.map((l) => h('li', {}, h('b', {class: 'cup'}, `${l.qty > 1 ? `${l.qty}× ` : ''}${cupLines([{...l, qty: 1}], row.name)[0]}`), h('span', {}, detail(l)))),
			others.map((l) => h('li', {class: 'extra'}, h('b', {}, `+ ${l.qty}× ${l.name}`)))),
		row.unpaid ? [
			h('p', {class: 'owed'}, h('span', {}, served ? 'Served · not paid yet' : 'Not paid yet'), h('b', {}, peso(row.total))),
			h('div', {class: 'paytwo'},
				h('button', {type: 'button', class: 'btn cash', onclick: () => payOwed(row, 'cash')}, 'Cash'),
				h('button', {type: 'button', class: 'btn qr', onclick: () => payOwed(row, 'qr')}, 'QR')),
		] : null,
		served ? (row.unpaid ? cancel : null) : h('button', {type: 'button', class: 'btn big served', onclick: () => {
			buzz();
			markServed(row, new Date().toISOString());
			toast(`#${num} served`, {action: 'Undo', onAction: () => markServed(row, null)});
		}}, 'Served ✓'),
		row.unpaid && !served ? cancel : null);
}

export function renderOrders(root) {
	root.textContent = '';
	const all = orders();
	const waiting = all.filter((o) => !o.served || o.row.unpaid);
	const done = all.filter((o) => o.served && !o.row.unpaid).sort((a, b) => (a.served < b.served ? 1 : -1)).slice(0, 5);

	if (seen && waiting.some((o) => !seen.has(o.row.id))) { try { navigator.vibrate?.([90, 60, 90]); } catch {} }
	seen = new Set(all.map((o) => o.row.id));

	root.append(h('h2', {class: 'title'}, 'Orders'),
		h('p', {class: 'hint'}, waiting.length ? `${waiting.length} waiting · oldest first` : 'Nothing waiting. New orders show up here after Cash, QR or Pay later.'));
	if (waiting.length) root.append(h('div', {class: 'orders'}, waiting.map(card)));
	if (done.length) {
		root.append(h('p', {class: 'label'}, 'Just served'),
			h('div', {class: 'served-list'}, done.map(({row, num}) => h('div', {},
				h('span', {}, h('b', {}, `#${num}`), ` ${row.name || row.items.filter(isCup).map((l) => `${l.qty}× ${l.code}`).join(', ')} · ${peso(row.total)}`),
				h('button', {type: 'button', class: 'opt', onclick: () => { markServed(row, null); toast(`#${num} is back in the queue`); }}, 'Not yet')))));
	}
}
