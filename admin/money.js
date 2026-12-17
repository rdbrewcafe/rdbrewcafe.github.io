// Money: today's totals, starting cash, expenses, counting the cash box, and today's book (with void).
import {h, peso, uuid, toast, failed, openSheet, closeSheet, state, emit, queue, supabase, pendingRows} from './core.js';
import {summarizeDay, manilaDay, lineLabel, DISC_LABEL} from '../lib/till.js';
import {addPhotoTo, showPhoto, shrink, pickPhoto, keepPhoto, photoPath} from './photos.js';
import {showReceipt} from './receipt.js';

const CATS = [['milk', 'Milk'], ['ice', 'Ice'], ['cups', 'Cups & lids'], ['beans', 'Beans'], ['gas', 'Gas'], ['other', 'Other']];
const time = (iso) => new Date(iso).toLocaleTimeString('en-PH', {timeZone: 'Asia/Manila', hour: 'numeric', minute: '2-digit'});

async function saveDay(patch, label) {
	const row = {...state.dayRow, ...patch, day: state.day};
	const {error} = await supabase.from('days').upsert(row);
	if (error) return failed(error);
	state.dayRow = row;
	emit('money');
	toast(label);
}

export function renderMoney(root) {
	root.textContent = '';
	const s = summarizeDay(state.sales, state.expenses, state.dayRow?.float || 0);
	const stat = (label, value, cls = '') => h('div', {class: `stat ${cls}`}, h('small', {}, label), h('b', {}, value));
	const waiting = pendingRows('sales').length + pendingRows('expenses').length;

	root.append(h('h2', {class: 'title'}, 'Money · today'));
	if (waiting) root.append(h('p', {class: 'banner warn'}, `${waiting} not sent yet (no signal). They’re safe on this phone and will send by themselves.`));
	root.append(
		h('div', {class: 'stats'},
			stat('Sales', peso(s.sales), 'big'), stat('Cups', String(s.cups), 'big'),
			stat('Cash', peso(s.cash)), stat('QR', peso(s.qr)),
			stat('Expenses', peso(s.expenses)), stat('Net', peso(s.net), s.net < 0 ? 'neg' : '')));

	// cash box
	const float = h('input', {type: 'number', inputmode: 'numeric', min: 0, value: state.dayRow?.float || 0, 'aria-label': 'Starting cash'});
	const counted = state.dayRow?.counted;
	root.append(h('div', {class: 'card stack'},
		h('h3', {}, 'Cash box · Kahon'),
		h('div', {class: 'row'},
			h('label', {class: 'grow'}, 'Starting cash (barya)', float),
			h('button', {type: 'button', class: 'btn ghost', onclick: () => saveDay({float: Math.max(0, Math.round(Number(float.value) || 0))}, 'Starting cash saved')}, 'Save')),
		h('p', {class: 'expect'}, 'Should be in the box now: ', h('b', {}, peso(s.expectedCash))),
		counted != null ? h('p', {class: 'hint'}, `Counted ${peso(counted)} · ${counted - s.expectedCash === 0 ? 'exact' : counted > s.expectedCash ? `${peso(counted - s.expectedCash)} over` : `${peso(s.expectedCash - counted)} short`}`) : null,
		h('div', {class: 'row'},
			h('button', {type: 'button', class: 'btn', onclick: addExpense}, '+ Expense'),
			h('button', {type: 'button', class: 'btn ghost', onclick: () => countCash(s.expectedCash)}, 'Count cash'))));

	// book
	const rows = [
		...state.sales.map((r) => ({kind: 'sale', r})),
		...state.expenses.map((r) => ({kind: 'exp', r})),
	].sort((a, b) => (a.r.created_at < b.r.created_at ? 1 : -1));
	const book = h('div', {class: 'book'});
	if (!rows.length) book.append(h('p', {class: 'hint'}, 'No sales yet today.'));
	rows.forEach(({kind, r}) => {
		const what = kind === 'sale'
			? `${r.name ? `${r.name} · ` : ''}${r.items.map((l) => `${l.qty}× ${lineLabel(l)}${l.disc ? ` (${DISC_LABEL[l.disc.kind]})` : ''}`).join(', ')} · ${r.method === 'cash' ? 'Cash' : 'QR'}`
			: `Expense · ${(CATS.find(([k]) => k === r.category) || [0, r.category])[1]}${r.note ? ` · ${r.note}` : ''}${r.from_box ? '' : ' · not from box'}`;
		const del = h('button', {type: 'button', class: 'void'}, 'Void');
		let armed = false;
		del.addEventListener('click', () => {
			if (!armed) { armed = true; del.textContent = 'Sure?'; del.classList.add('armed'); setTimeout(() => { armed = false; del.textContent = 'Void'; del.classList.remove('armed'); }, 3500); return; }
			r.voided = true;
			queue(kind === 'sale' ? 'sales' : 'expenses', {...r});
			emit('money');
			toast('Voided');
		});
		const table = kind === 'sale' ? 'sales' : 'expenses';
		const wantsPhoto = !r.voided && (kind === 'exp' || r.method !== 'cash');
		const photoBtn = r.photo
			? h('button', {type: 'button', class: 'pic', 'aria-label': 'See photo', onclick: () => showPhoto(r.photo, kind === 'sale' ? 'Proof of payment' : 'Receipt')}, '📎')
			: wantsPhoto ? h('button', {type: 'button', class: 'pic add', 'aria-label': 'Add photo', onclick: async () => { if (await addPhotoTo(table, r, queue)) emit('money'); }}, '📷') : null;
		book.append(h('div', {class: `entry ${kind}${r.voided ? ' voided' : ''}`},
			h('span', {class: 't'}, time(r.created_at)),
			h('span', {class: 'w'}, what, photoBtn, kind === 'sale' && !r.voided ? h('button', {type: 'button', class: 'pic', 'aria-label': 'Receipt QR', onclick: () => showReceipt(r)}, '🧾') : null),
			h('b', {class: 'a'}, `${kind === 'exp' ? '−' : ''}${peso(kind === 'sale' ? r.total : r.amount)}`),
			r.voided ? h('span', {class: 'v'}, 'void') : del));
	});
	root.append(h('h3', {class: 'sub'}, 'Today’s book'), book);
}

function addExpense() {
	let cat = 'milk';
	const amount = h('input', {type: 'number', inputmode: 'numeric', min: 1, placeholder: '₱', 'aria-label': 'Amount'});
	const note = h('input', {type: 'text', maxlength: 60, placeholder: 'optional note', 'aria-label': 'Note'});
	const box = h('input', {type: 'checkbox', checked: true});
	let receipt = null;
	const snap = h('button', {type: 'button', class: 'btn ghost', onclick: async () => {
		const file = await pickPhoto();
		if (!file) return;
		receipt = await shrink(file);
		snap.textContent = receipt ? '✓ Receipt photo added · retake' : '📷 Photo of receipt';
	}}, '📷 Photo of receipt (optional)');
	const cats = h('div', {class: 'seg wrap'}, CATS.map(([k, label]) => h('button', {type: 'button', class: k === cat ? 'on' : '', onclick: (e) => {
		cat = k; cats.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b === e.currentTarget));
	}}, label)));
	openSheet('Expense · Gastos', h('form', {class: 'stack', onsubmit: (e) => {
		e.preventDefault();
		const amt = Math.round(Number(amount.value) || 0);
		if (amt <= 0) return toast('Type the amount first.', {bad: true});
		const row = {id: uuid(), created_at: new Date().toISOString(), day: manilaDay(), category: cat, amount: amt, from_box: box.checked, note: note.value.trim(), voided: false};
		if (receipt) { row.photo = photoPath('expenses', row); keepPhoto(row.photo, receipt); }
		state.expenses = [row, ...state.expenses];
		queue('expenses', row);
		emit('money');
		closeSheet();
		toast(`Expense ${peso(amt)} saved`);
	}}, cats, h('label', {}, 'Amount', amount), note, h('label', {class: 'switch'}, 'Paid from the cash box', box), snap, h('button', {type: 'submit', class: 'btn big'}, 'Save expense')));
}

function countCash(expected) {
	const counted = h('input', {type: 'number', inputmode: 'numeric', min: 0, placeholder: '₱', 'aria-label': 'Cash counted'});
	const out = h('p', {class: 'expect'});
	counted.addEventListener('input', () => {
		const c = Math.round(Number(counted.value) || 0), d = c - expected;
		out.textContent = counted.value === '' ? '' : d === 0 ? 'Exact. Nice.' : d > 0 ? `${peso(d)} over` : `${peso(-d)} short`;
	});
	openSheet('Count the cash', h('form', {class: 'stack', onsubmit: (e) => {
		e.preventDefault();
		if (counted.value === '') return;
		saveDay({counted: Math.round(Number(counted.value) || 0), counted_at: new Date().toISOString()}, 'Count saved');
		closeSheet();
	}}, h('p', {class: 'expect'}, 'Should be in the box: ', h('b', {}, peso(expected))), h('label', {}, 'You counted', counted), out, h('button', {type: 'submit', class: 'btn big'}, 'Save count')));
}
