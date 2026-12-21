// Sell: tap a drink to add it (iced, 100% sweet by default), adjust on the order line (+ Add-on for extras),
// then Review: read it back, say the total, write the cups, then Cash or QR (GCash or any bank app).
// Hold a drink for a second to mark it sold out (or back on). "+ Other item" adds anything else (water, snacks…).
// Senior / PWD: on the read-back, 20% off one cup per ID (their own drink); name + ID number go in the BIR log.
// Pay later: the order goes to Orders unpaid; Cash or QR on its Orders card saves the sale once they pay.
// Cookies: ₱35, any 3 for ₱99 (flavours mix), priced by themselves (lib/till.js cookieDeal; Merienda combo is there but off).
import {h, $, peso, uuid, buzz, toast, failed, openSheet, closeSheet, state, emit, queue, supabase, lowStock, thumb, unpaid, saveUnpaid, dropUnpaid} from './core.js';
import {orderTotal, orderCups, cashOptions, manilaDay, isCup, lineLabel, lineTotal, discount, DISC_LABEL, COOKIE, COOKIES, isCookie, priceCookies, toggleAddon, readBackLine, cupLines, needsTemp} from '../lib/till.js';
import {visibleItems, addonItems} from '../lib/data.js';
import {addPhotoTo} from './photos.js';
import {showReceipt} from './receipt.js';

let lastSale = null; // shown as a "Receipt QR" bar until the next sale or ×
let order = []; // [{key, code, name, price, qty, temp, shot, sweet, iced, hot, addons, disc}]
let custName = ''; // the name written on this order's cups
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
	const owed = unpaid();
	if (owed.length) {
		root.append(h('button', {type: 'button', class: 'banner', onclick: () => document.dispatchEvent(new CustomEvent('go', {detail: 'orders'}))},
			`Not paid yet: ${owed.length} order${owed.length === 1 ? '' : 's'} · ${peso(owed.reduce((s, r) => s + r.total, 0))} · tap to collect`));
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
	COOKIES.forEach((c) => grid.append(h('button', {type: 'button', class: 'tile', style: `--c:${c.color}`, 'aria-label': c.name, onclick: () => addCookie(c)},
		h('img', {src: thumb(c.code), alt: '', width: 160, height: 160, loading: 'eager', onerror: (e) => e.target.remove()}),
		h('b', {}, 'Cookie'),
		h('span', {}, c.name.replace(/ Cookie$/, '')),
		h('small', {}, `${peso(COOKIE.price)} · 3 for ${peso(COOKIE.three)}`))));
	grid.append(h('button', {type: 'button', class: 'tile other', onclick: otherItem}, h('b', {}, '+'), h('span', {}, 'Other item'), h('small', {}, 'water, snacks…')));
	root.append(grid, h('p', {class: 'hint'}, 'Tap to add · hold to mark sold out'));
	renderDock();
}

// ---------- other items: typed in at the till, remembered on this phone ----------
const RECENT = 'rdbrew:others';
const recentOthers = () => { try { return JSON.parse(localStorage.getItem(RECENT) || '[]'); } catch { return []; } };
function addOther(name, price) {
	buzz();
	const same = order.find((l) => l.code === 'OTHER' && l.name === name && l.price === price);
	if (same) same.qty += 1;
	else order.push({key: uuid(), code: 'OTHER', name, price, qty: 1, temp: 'none', sweet: null});
	const recent = [{name, price}, ...recentOthers().filter((r) => !(r.name === name && r.price === price))].slice(0, 6);
	try { localStorage.setItem(RECENT, JSON.stringify(recent)); } catch {}
	renderDock();
}
function otherItem() {
	const name = h('input', {type: 'text', maxlength: 30, placeholder: 'e.g. Bottled water', 'aria-label': 'Item name', required: true});
	const price = h('input', {type: 'number', inputmode: 'numeric', min: 0, placeholder: '₱', 'aria-label': 'Price', required: true});
	const recent = recentOthers();
	openSheet('Other item', h('form', {class: 'stack', onsubmit: (e) => {
		e.preventDefault();
		const n = name.value.trim(), p = Math.round(Number(price.value) || 0);
		if (!n || p <= 0) return toast('Type a name and a price.', {bad: true});
		addOther(n, p);
		closeSheet();
	}},
		recent.length ? h('div', {class: 'stack'}, h('p', {class: 'label'}, 'Recent · tap to add'),
			h('div', {class: 'picks'}, recent.map((r) => h('button', {type: 'button', onclick: () => { addOther(r.name, r.price); closeSheet(); }}, `${r.name} · ${peso(r.price)}`)))) : null,
		h('div', {class: 'two'}, h('label', {}, 'Name', name), h('label', {}, 'Price', price)),
		h('p', {class: 'hint'}, 'Counts as a sale, not as a cup.'),
		h('button', {type: 'submit', class: 'btn big'}, 'Add to order')));
}

function addCookie(c) {
	buzz();
	const same = order.find((l) => l.code === c.code);
	if (same) same.qty += 1;
	else order.push({key: uuid(), code: c.code, name: c.name, price: COOKIE.price, qty: 1, temp: 'none', sweet: null});
	renderDock();
}

function add(d) {
	buzz();
	// no default when a drink comes both ways: the line waits for a tap on Iced or Hot (and can't be paid until then)
	const temp = d.iced === false ? 'hot' : d.hot === false ? 'iced' : null;
	const same = order.find((l) => l.code === d.code && l.temp === temp && l.sweet === 100 && !l.shot && !(l.addons || []).length && !l.disc);
	if (same) same.qty += 1;
	else order.push({key: uuid(), code: d.code, name: d.name, price: d.price, qty: 1, temp, sweet: 100, iced: d.iced !== false, hot: d.hot !== false});
	renderDock();
}

// ---------- add-ons: per line; on a line of 2+ cups, ask whether it's for one cup or all ----------
function editAddons(l) {
	if (!addonItems(state.menu).length) return toast('No add-ons yet. Add them in the Menu tab.');
	if (l.qty === 1) return addonSheet(l);
	openSheet(`${l.code} · ${l.qty} cups`, h('div', {class: 'stack'},
		h('p', {class: 'big-note'}, 'Add-ons for…'),
		h('div', {class: 'paytwo'},
			h('button', {type: 'button', class: 'btn big', onclick: () => addonSheet(splitOne(l))}, '1 cup'),
			h('button', {type: 'button', class: 'btn big ghost', onclick: () => addonSheet(l)}, `All ${l.qty}`))));
}
function splitOne(l) {
	l.qty -= 1;
	const one = {...l, key: uuid(), qty: 1, addons: [...(l.addons || [])], disc: null};
	order.splice(order.indexOf(l) + 1, 0, one);
	renderDock();
	return one;
}
function addonSheet(l) {
	const list = h('div', {class: 'addons'});
	const draw = () => {
		list.textContent = '';
		addonItems(state.menu).forEach((a) => {
			const on = (l.addons || []).some((x) => x.code === a.code);
			list.append(h('button', {type: 'button', class: `addon${on ? ' on' : ''}`, 'aria-pressed': String(on), onclick: () => { buzz(); l.addons = toggleAddon(l.addons, a); draw(); renderDock(); }},
				h('b', {}, a.name), h('small', {}, a.price ? `+${peso(a.price)}` : 'free'), a.milk ? h('em', {}, 'milk · pick one') : null));
		});
	};
	draw();
	openSheet(`${l.qty > 1 ? `${l.qty}× ` : ''}${l.code} · add-ons`, h('div', {class: 'stack'}, list, h('button', {type: 'button', class: 'btn big', onclick: closeSheet}, 'Done')));
}

export function renderDock() {
	const dock = $('#dock');
	dock.textContent = '';
	if (!order.length) {
		document.body.classList.remove('has-order');
		dock.hidden = !lastSale || lastSale.voided;
		if (!dock.hidden) dock.append(h('div', {class: 'last-sale'},
			h('button', {type: 'button', class: 'btn', onclick: () => showReceipt(lastSale)}, `🧾 Receipt QR · ${peso(lastSale.total)}`),
			h('button', {type: 'button', class: 'x', 'aria-label': 'Hide receipt button', onclick: () => { lastSale = null; renderDock(); }}, '×')));
		return;
	}
	dock.hidden = false;
	document.body.classList.add('has-order');
	priceCookies(order);
	const lines = h('div', {class: 'lines'});
	order.forEach((l) => {
		const cup = isCup(l), adds = l.addons || [];
		lines.append(h('div', {class: 'line'},
			h('div', {class: 'qty'},
				h('button', {type: 'button', 'aria-label': `One less ${l.code}`, onclick: () => { l.qty -= 1; if (l.qty <= 0) order = order.filter((x) => x !== l); renderDock(); }}, '−'),
				h('b', {}, `${l.qty}×`),
				h('button', {type: 'button', 'aria-label': `One more ${l.code}`, onclick: () => { l.qty += 1; renderDock(); }}, '+')),
			h('div', {class: 'what'}, h('b', {class: `code${cup ? '' : ' other'}`}, lineLabel(l)),
				adds.length || l.disc || isCookie(l) ? h('small', {}, [...adds.map((a) => a.code), l.disc ? `${DISC_LABEL[l.disc.kind]} −${peso(discount(l))}` : '',
					l.merienda ? `Merienda${l.merienda > 1 ? ` ×${l.merienda}` : ''}` : isCookie(l) && l.charge < l.price * l.qty ? `3 for ${peso(COOKIE.three)}` : ''].filter(Boolean).join(' ')) : null),
			h('span', {class: 'amt'}, peso(lineTotal(l))),
			cup ? h('div', {class: 'opts'},
				l.iced && l.hot
					? h('div', {class: `temp${l.temp ? '' : ' need'}`, role: 'group', 'aria-label': `${l.code} iced or hot`},
						['iced', 'hot'].map((t) => h('button', {type: 'button', class: `opt${l.temp === t ? ' on' : ''}`, 'aria-pressed': String(l.temp === t), onclick: () => { buzz(); l.temp = t; renderDock(); }}, t === 'iced' ? 'Iced' : 'Hot')))
					: h('span', {class: 'opt fixed'}, l.temp === 'hot' ? 'Hot only' : 'Iced only'),
				h('button', {type: 'button', class: `opt${l.shot === 'one' ? ' on' : ''}`, 'aria-pressed': String(l.shot === 'one'), onclick: () => { buzz(); l.shot = l.shot === 'one' ? null : 'one'; renderDock(); }}, l.shot === 'one' ? '1 shot' : 'Full coffee'),
				h('button', {type: 'button', class: 'opt', onclick: () => { l.sweet = SWEET[(SWEET.indexOf(l.sweet) + 1) % SWEET.length]; renderDock(); }}, `${l.sweet}% sweet`),
				h('button', {type: 'button', class: `opt${adds.length ? ' on' : ''}`, onclick: () => editAddons(l)}, adds.length ? `Add-ons · ${adds.length}` : '+ Add-on')) : null));
	});
	const total = orderTotal(order);
	dock.append(lines,
		h('div', {class: 'pay'},
			h('button', {type: 'button', class: 'clear', onclick: () => { order = []; custName = ''; renderDock(); }}, 'Clear'),
			h('div', {class: 'tot'}, h('small', {}, `${orderCups(order)} cup${orderCups(order) === 1 ? '' : 's'}${order.some((l) => !isCup(l)) ? ' + other' : ''}`), h('b', {}, peso(total))),
			h('button', {type: 'button', class: 'btn review', onclick: review}, `Review · ${peso(total)}`)));
}

// ---------- review: say it back, say the total, write the cups, then take payment ----------
function review() {
	const missing = needsTemp(order);
	if (missing.length) {
		closeSheet();
		renderDock();
		return toast(`Iced or hot? Tap one for ${missing.map((l) => l.code).join(', ')}.`, {bad: true});
	}
	const total = orderTotal(order);
	const name = h('input', {type: 'text', maxlength: 20, value: custName, placeholder: 'Optional', autocomplete: 'off', autocapitalize: 'words', enterkeyhint: 'done', 'aria-label': 'Name for the cups'});
	const cups = h('ol', {class: 'cuplines'});
	const drawCups = () => { cups.textContent = ''; cupLines(order, custName).forEach((t) => cups.append(h('li', {}, t))); };
	name.addEventListener('input', () => { custName = name.value; drawCups(); });
	name.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); name.blur(); } }); // Done on the keyboard closes it
	drawCups();
	openSheet('Read it back', h('div', {class: 'stack'},
		h('button', {type: 'button', class: 'backlink', onclick: closeSheet}, '‹ Change the order'),
		h('ul', {class: 'readback'}, order.map((l) => h('li', {}, readBackLine(l)))),
		h('div', {class: 'say-total'}, h('small', {}, 'Total'), h('b', {}, peso(total))),
		order.filter((l) => l.disc).map((l) => h('div', {class: 'disc-row'},
			h('span', {}, `${DISC_LABEL[l.disc.kind]} · ${l.disc.name} · ID ${l.disc.id_no} · ${l.code} −${peso(discount(l))}`),
			h('button', {type: 'button', class: 'opt', onclick: () => { l.disc = null; renderDock(); review(); }}, 'Remove'))),
		orderCups(order) ? h('button', {type: 'button', class: 'btn ghost', onclick: seniorPwd}, 'Senior / PWD · 20% off') : null,
		h('label', {}, 'Name for the cups', name),
		orderCups(order) ? [h('p', {class: 'label'}, 'Write on the cups'), cups] : null,
		h('div', {class: 'paytwo'},
			h('button', {type: 'button', class: 'btn cash', onclick: () => payCash(total)}, 'Cash'),
			h('button', {type: 'button', class: 'btn qr', onclick: () => payQr(total)}, 'QR')),
		h('button', {type: 'button', class: 'btn ghost', onclick: payLater}, 'Pay later · after serving')));
	document.activeElement?.blur(); // don't pop the keyboard over the read-back
}

// One cup per ID, and only their own drink. A line of 2+ cups gives up one cup to carry the discount.
function seniorPwd() {
	let kind = 'senior';
	const cups = order.filter((l) => isCup(l) && (!l.disc || l.qty > 1));
	if (!cups.length) return toast('Every cup already has a discount.');
	let pick = cups.length === 1 ? cups[0] : null;
	const kinds = h('div', {class: 'seg'});
	const drawKinds = () => {
		kinds.textContent = '';
		Object.entries(DISC_LABEL).forEach(([k, label]) => kinds.append(h('button', {type: 'button', class: k === kind ? 'on' : '', 'aria-pressed': String(k === kind), onclick: () => { kind = k; drawKinds(); }}, label)));
	};
	const drinks = h('div', {class: 'addons'});
	const drawDrinks = () => {
		drinks.textContent = '';
		cups.forEach((l) => {
			const one = {...l, qty: 1, disc: null};
			drinks.append(h('button', {type: 'button', class: `addon${l === pick ? ' on' : ''}`, 'aria-pressed': String(l === pick), onclick: () => { pick = l; drawDrinks(); }},
				h('b', {}, readBackLine(one).replace(/^1 /, '')), h('small', {}, `−${peso(discount({...one, disc: {}}))}`)));
		});
	};
	drawKinds();
	drawDrinks();
	const who = h('input', {type: 'text', maxlength: 40, placeholder: 'As on the ID', autocomplete: 'off', autocapitalize: 'words', enterkeyhint: 'next', 'aria-label': 'Name on the ID'});
	const idNo = h('input', {type: 'text', maxlength: 30, placeholder: 'ID number', autocomplete: 'off', enterkeyhint: 'done', 'aria-label': 'ID number'});
	who.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); idNo.focus(); } });
	openSheet('Senior / PWD · 20% off', h('form', {class: 'stack', onsubmit: (e) => {
		e.preventDefault();
		if (!pick) return toast('Which drink is theirs? Tap one.', {bad: true});
		if (!who.value.trim() || !idNo.value.trim()) return toast('Type the name and ID number from the ID.', {bad: true});
		const l = pick.qty > 1 ? splitOne(pick) : pick;
		l.disc = {kind, name: who.value.trim(), id_no: idNo.value.trim()};
		buzz();
		renderDock();
		review();
	}},
		h('button', {type: 'button', class: 'backlink', onclick: review}, '‹ Back to the read-back'),
		h('p', {class: 'hint'}, 'Look at the ID first. 20% off their own drink only, 1 cup per ID, not on top of another promo.'),
		kinds,
		h('p', {class: 'label'}, 'Their drink'),
		drinks,
		h('div', {class: 'two'}, h('label', {}, 'Name on the ID', who), h('label', {}, 'ID number', idNo)),
		h('button', {type: 'submit', class: 'btn big'}, 'Apply 20% off')));
}

// Made and served first, paid after: kept on this phone and shown in Orders until someone taps Cash or QR there.
function payLater() {
	const row = {id: uuid(), created_at: new Date().toISOString(), day: manilaDay(), spot: state.status?.spot || '', total: orderTotal(order), cups: orderCups(order), items: saleItems(order),
		...(custName.trim() ? {name: custName.trim()} : {})};
	closeSheet(); // first, so the screens redraw with the new order
	order = [];
	custName = '';
	renderDock();
	saveUnpaid(row);
	toast('Saved · not paid yet. Collect it in Orders.');
}
export const payOwed = (row, method) => (method === 'cash' ? payCash : payQr)(row.total, row);

function payCash(total, tab = null) {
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
	const done = h('button', {type: 'button', class: 'btn big', onclick: () => { closeSheet(); record('cash', total, given, {tab}); }}, 'Done · save sale');
	openSheet(`Cash · ${peso(total)}`, h('div', {class: 'stack'}, tab ? null : h('button', {type: 'button', class: 'backlink', onclick: review}, '‹ Back to the read-back'), h('p', {class: 'label'}, 'They gave · Bayad'), opts, custom, change, done));
	show();
}

function payQr(total, tab = null) {
	openSheet(`QR · ${peso(total)}`, h('div', {class: 'stack'},
		tab ? null : h('button', {type: 'button', class: 'backlink', onclick: review}, '‹ Back to the read-back'),
		h('p', {class: 'big-note'}, `Check ${peso(total)} came in on GCash or MariBank before tapping.`),
		h('button', {type: 'button', class: 'btn big', onclick: () => { closeSheet(); record('qr', total, total, {tab}); }}, 'Received · save sale'),
		h('button', {type: 'button', class: 'btn big ghost', onclick: () => {
			closeSheet();
			const row = record('qr', total, total, {receipt: false, tab}); // camera first; the 🧾 bar stays for the receipt
			addPhotoTo('sales', row, queue); // opens the camera straight from this tap
		}}, '📷 Received + photo of proof')));
}

// What a sale keeps of each order line (1 shot and the Senior / PWD discount only when there is one).
const saleItems = (lines) => lines.map((l) => {
	const {code, name, price, qty, temp, shot, sweet, addons, disc, charge, merienda} = l;
	return {code, name, price, qty, temp, ...(shot ? {shot} : {}), sweet, ...(addons?.length ? {addons} : {}), ...(disc ? {disc: {...disc, amount: discount(l)}} : {}),
		...(charge != null ? {charge} : {}), ...(merienda ? {merienda} : {})};
});

// tab: a pay-later order being paid now; it keeps its id, time and lines, and the order being rung up is left alone.
function record(method, total, paid, {receipt = true, tab = null} = {}) {
	const {unpaid: _, ...was} = tab || {};
	const row = {
		...(tab ? was : {
			id: uuid(),
			created_at: new Date().toISOString(),
			day: manilaDay(),
			spot: state.status?.spot || '',
			cups: orderCups(order),
			items: saleItems(order),
			...(custName.trim() ? {name: custName.trim()} : {}),
		}),
		method,
		total,
		paid,
		change: Math.max(0, paid - total),
		voided: false,
	};
	state.sales = [row, ...state.sales.filter((r) => r.id !== row.id)];
	queue('sales', row);
	lastSale = row;
	if (tab) dropUnpaid(tab.id);
	else { order = []; custName = ''; }
	renderDock();
	emit('money');
	const undo = () => {
		row.voided = true; queue('sales', {...row});
		if (tab) saveUnpaid(tab); // back to "not paid yet"
		emit('money'); renderDock(); toast('Sale undone');
	};
	if (receipt) showReceipt(row, {saved: true, onUndo: undo}); // pops up by itself: the reminder to offer the receipt
	else toast(`Saved ${peso(total)} · QR`, {action: 'Undo', onAction: undo});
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
