// Sell: tap a drink to add it (iced, 100% sweet by default), adjust on the order line, then Cash or QR (GCash or any bank app).
// Hold a drink for a second to mark it sold out (or back on).
import {h, $, peso, uuid, buzz, toast, failed, openSheet, closeSheet, state, emit, queue, supabase, lowStock, thumb} from './core.js';
import {orderTotal, orderCups, cashOptions, manilaDay} from '../lib/till.js';
import {visibleItems} from '../lib/data.js';
import {addPhotoTo} from './photos.js';

let order = []; // [{key, code, name, price, qty, temp, sweet, iced, hot}]
const SWEET = [100, 50, 0];

export function renderSell(root) {
	root.textContent = '';
	const st = state.status;
	if (st && st.state !== 'open') {
		root.append(h('button', {type: 'button', class: 'banner', onclick: () => document.dispatchEvent(new CustomEvent('go', {detail: 'today'}))},
			st.state === 'sold_out' ? 'The site says “Ubos na po!” · tap to change' : 'The site says “No selling today” · tap to open'));
	}
	const low = lowStock();
	if (low.length) {
		root.append(h('button', {type: 'button', class: 'banner warn', onclick: () => document.dispatchEvent(new CustomEvent('go', {detail: 'more:stock'}))},
			`Running low: ${low.map((s) => s.name).join(', ')}`));
	}

	const drinks = visibleItems(state.menu);
	const grid = h('div', {class: 'tiles'});
	drinks.forEach((d) => {
		const tile = h('button', {type: 'button', class: `tile${d.available === false ? ' out' : ''}`, style: `--c:${d.color || '#3F6464'}`, 'aria-label': `${d.name}${d.available === false ? ', sold out' : ''}`},
			h('img', {src: thumb(d.code), alt: '', width: 160, height: 160, loading: 'eager', onerror: (e) => e.target.remove()}),
			h('b', {}, d.code),
			h('span', {}, d.name),
			d.available === false ? h('em', {}, 'Sold out') : h('small', {}, peso(d.price)));
		let timer = 0, held = false;
		const start = () => { held = false; timer = setTimeout(() => { held = true; buzz(); toggleSoldOut(d); }, 650); };
		const cancel = () => clearTimeout(timer);
		tile.addEventListener('pointerdown', start);
		tile.addEventListener('pointerup', cancel);
		tile.addEventListener('pointerleave', cancel);
		tile.addEventListener('contextmenu', (e) => e.preventDefault());
		tile.addEventListener('click', () => {
			if (held) return;
			if (d.available === false) return toast(`${d.code} is sold out. Hold it to turn it back on.`);
			add(d);
		});
		grid.append(tile);
	});
	root.append(grid, h('p', {class: 'hint'}, 'Tap to add · hold to mark sold out'));
	renderDock();
}

function add(d) {
	buzz();
	const temp = d.iced === false ? 'hot' : 'iced';
	const same = order.find((l) => l.code === d.code && l.temp === temp && l.sweet === 100);
	if (same) same.qty += 1;
	else order.push({key: uuid(), code: d.code, name: d.name, price: d.price, qty: 1, temp, sweet: 100, iced: d.iced !== false, hot: d.hot !== false});
	renderDock();
}

export function renderDock() {
	const dock = $('#dock');
	dock.textContent = '';
	if (!order.length) { dock.hidden = true; document.body.classList.remove('has-order'); return; }
	dock.hidden = false;
	document.body.classList.add('has-order');
	const lines = h('div', {class: 'lines'});
	order.forEach((l) => {
		lines.append(h('div', {class: 'line'},
			h('div', {class: 'qty'},
				h('button', {type: 'button', 'aria-label': `One less ${l.code}`, onclick: () => { l.qty -= 1; if (l.qty <= 0) order = order.filter((x) => x !== l); renderDock(); }}, '−'),
				h('b', {}, `${l.qty}×`),
				h('button', {type: 'button', 'aria-label': `One more ${l.code}`, onclick: () => { l.qty += 1; renderDock(); }}, '+')),
			h('b', {class: 'code'}, l.code),
			h('button', {type: 'button', class: 'opt', disabled: !(l.iced && l.hot), onclick: () => { l.temp = l.temp === 'iced' ? 'hot' : 'iced'; renderDock(); }}, l.temp === 'iced' ? 'Iced' : 'Hot'),
			h('button', {type: 'button', class: 'opt', onclick: () => { l.sweet = SWEET[(SWEET.indexOf(l.sweet) + 1) % SWEET.length]; renderDock(); }}, `${l.sweet}% sweet`),
			h('span', {class: 'amt'}, peso(l.price * l.qty))));
	});
	const total = orderTotal(order);
	dock.append(lines,
		h('div', {class: 'pay'},
			h('button', {type: 'button', class: 'clear', onclick: () => { order = []; renderDock(); }}, 'Clear'),
			h('div', {class: 'tot'}, h('small', {}, `${orderCups(order)} cup${orderCups(order) === 1 ? '' : 's'}`), h('b', {}, peso(total))),
			h('button', {type: 'button', class: 'btn cash', onclick: () => payCash(total)}, 'Cash'),
			h('button', {type: 'button', class: 'btn qr', onclick: () => payQr(total)}, 'QR')));
}

function payCash(total) {
	let given = total;
	const change = h('div', {class: 'change'});
	const custom = h('input', {type: 'number', inputmode: 'numeric', min: total, placeholder: 'Other amount', 'aria-label': 'Amount given'});
	const show = () => {
		change.textContent = '';
		const c = given - total;
		change.append(h('small', {}, c >= 0 ? 'Change · Sukli' : 'Not enough'), h('b', {class: c < 0 ? 'bad' : ''}, c >= 0 ? peso(c) : peso(-c) + ' short'));
		done.disabled = c < 0;
	};
	const opts = h('div', {class: 'cashopts'}, cashOptions(total).map((v, i) => h('button', {type: 'button', class: i === 0 ? 'on' : '', onclick: (e) => {
		given = v; custom.value = '';
		opts.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === e.currentTarget));
		show();
	}}, i === 0 ? `Exact ${peso(v)}` : peso(v))));
	custom.addEventListener('input', () => {
		opts.querySelectorAll('button').forEach((b) => b.classList.remove('on'));
		given = Math.round(Number(custom.value) || 0);
		show();
	});
	const done = h('button', {type: 'button', class: 'btn big', onclick: () => { record('cash', total, given); closeSheet(); }}, 'Done · save sale');
	openSheet(`Cash · ${peso(total)}`, h('div', {class: 'stack'}, h('p', {class: 'label'}, 'They gave · Bayad'), opts, custom, change, done));
	show();
}

function payQr(total) {
	openSheet(`QR · ${peso(total)}`, h('div', {class: 'stack'},
		h('p', {class: 'big-note'}, `Check ${peso(total)} came in on GCash or MariBank before tapping.`),
		h('button', {type: 'button', class: 'btn big', onclick: () => { record('qr', total, total); closeSheet(); }}, 'Received · save sale'),
		h('button', {type: 'button', class: 'btn big ghost', onclick: () => {
			const row = record('qr', total, total);
			closeSheet();
			addPhotoTo('sales', row, queue); // opens the camera straight from this tap
		}}, '📷 Received + photo of proof')));
}

function record(method, total, paid) {
	const row = {
		id: uuid(),
		created_at: new Date().toISOString(),
		day: manilaDay(),
		spot: state.status?.spot || '',
		method,
		total,
		paid,
		change: Math.max(0, paid - total),
		cups: orderCups(order),
		items: order.map(({code, name, price, qty, temp, sweet}) => ({code, name, price, qty, temp, sweet})),
		voided: false,
	};
	state.sales = [row, ...state.sales];
	queue('sales', row);
	order = [];
	renderDock();
	emit('money');
	toast(`Saved ${peso(total)} · ${method === 'cash' ? `Cash${row.change ? ` · change ${peso(row.change)}` : ''}` : 'QR'}`, {
		action: 'Undo',
		onAction: () => { row.voided = true; queue('sales', {...row}); emit('money'); toast('Sale undone'); },
	});
	return row;
}

async function toggleSoldOut(d) {
	const available = d.available === false;
	d.available = available;
	emit('menu');
	const {error} = await supabase.from('menu_items').update({available}).eq('id', d.id);
	if (error) { d.available = !available; emit('menu'); return failed(error); }
	toast(available ? `${d.code} is back on` : `${d.code} marked sold out (website too)`);
}
