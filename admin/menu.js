// Menu: the one list the website and the till both use. Sold-out switch on each row; tap a row to edit.
// Add-ons (extra coffee, sauces, milks) sit in their own section: till only, never on the website.
import {h, peso, toast, failed, openSheet, closeSheet, state, emit, supabase, thumb, loadMenu} from './core.js';
import {isAddonRow} from '../lib/data.js';

async function update(d, patch, label) {
	const before = {...d};
	Object.assign(d, patch);
	emit('menu');
	const {error} = await supabase.from('menu_items').update(patch).eq('id', d.id);
	if (error) { Object.assign(d, before); emit('menu'); return failed(error); }
	toast(label);
}

export function renderMenu(root) {
	root.textContent = '';
	root.append(h('h2', {class: 'title'}, 'Menu'), h('p', {class: 'hint'}, 'Same list as the website. Sold out shows a badge; hidden drinks don’t show at all.'));
	root.append(rows(state.menu.filter((d) => !isAddonRow(d))), h('button', {type: 'button', class: 'btn ghost wide', onclick: addDrink}, '+ Add drink'),
		h('h2', {class: 'title'}, 'Add-ons'), h('p', {class: 'hint'}, 'Extras at the till. The code is what you write on the cup. Not on the website.'),
		rows(state.menu.filter(isAddonRow)), h('button', {type: 'button', class: 'btn ghost wide', onclick: addAddon}, '+ Add add-on'));
}

function rows(list) {
	const out = h('div', {class: 'rows'});
	list.forEach((d, i) => {
		const add = isAddonRow(d);
		const sold = h('input', {type: 'checkbox', checked: d.available === false, 'aria-label': `${d.name} sold out`, onchange: (e) => update(d, {available: !e.target.checked}, e.target.checked ? `${d.code} sold out` : `${d.code} back on`)});
		const info = add
			? `${d.price ? `+${peso(d.price)}` : 'free'}${d.category === 'milk' ? ' · milk' : ''}`
			: `${peso(d.price)} · ${d.hot === false ? 'iced only' : d.iced === false ? 'hot only' : 'iced · hot'}`;
		out.append(h('div', {class: `mrow${d.visible === false ? ' hidden-item' : ''}`, style: `--c:${d.color || '#3F6464'}`},
			h('button', {type: 'button', class: 'mmain', onclick: () => edit(d, list, i)},
				add ? null : h('img', {src: thumb(d.code), alt: '', width: 48, height: 48, loading: 'lazy', onerror: (e) => e.target.remove()}),
				h('span', {}, h('b', {}, `${d.code} · ${d.name}`), h('small', {}, `${info}${d.visible === false ? ' · hidden' : ''}`))),
			h('label', {class: 'soldsw'}, h('small', {}, 'Sold out'), sold)));
	});
	return out;
}

function edit(d, list, idx) {
	const add = isAddonRow(d);
	const f = (type, v, attrs = {}) => h('input', {type, value: v ?? '', ...attrs});
	const name = f('text', d.name, {maxlength: 40, required: true});
	const code = f('text', d.code, {maxlength: 4, required: true});
	const note = f('text', d.note, {maxlength: 60});
	const price = f('number', d.price, {min: 0, max: 9999, inputmode: 'numeric', required: true});
	const iced = h('input', {type: 'checkbox', checked: d.iced !== false});
	const hot = h('input', {type: 'checkbox', checked: d.hot !== false});
	const vis = h('input', {type: 'checkbox', checked: d.visible !== false});
	const milk = h('input', {type: 'checkbox', checked: d.category === 'milk'});
	const move = async (dir) => {
		const other = list[idx + dir];
		if (!other) return;
		const a = d.sort_order === other.sort_order ? idx : d.sort_order, b = d.sort_order === other.sort_order ? idx + dir : other.sort_order;
		const r1 = await supabase.from('menu_items').update({sort_order: b}).eq('id', d.id);
		const r2 = await supabase.from('menu_items').update({sort_order: a}).eq('id', other.id);
		if (r1.error || r2.error) return failed(r1.error || r2.error);
		closeSheet();
		await loadMenu();
		toast('Order changed');
	};
	const delLabel = add ? 'Delete add-on' : 'Delete drink';
	const del = h('button', {type: 'button', class: 'btn danger'}, delLabel);
	let armed = false;
	del.addEventListener('click', async () => {
		if (!armed) { armed = true; del.textContent = 'Tap again to delete'; setTimeout(() => { armed = false; del.textContent = delLabel; }, 3500); return; }
		const {error} = await supabase.from('menu_items').delete().eq('id', d.id);
		if (error) return failed(error);
		closeSheet();
		await loadMenu();
		toast(`${d.code} deleted`);
	});
	openSheet(`${d.code} · ${d.name}`, h('form', {class: 'stack', onsubmit: async (e) => {
		e.preventDefault();
		if (!add && !iced.checked && !hot.checked) return toast('Tick Iced, Hot, or both.', {bad: true});
		const base = {name: name.value.trim(), code: code.value.trim().toUpperCase(), price: Math.max(0, Math.round(Number(price.value) || 0)), visible: vis.checked};
		await update(d, add ? {...base, category: milk.checked ? 'milk' : 'addon'} : {...base, note: note.value.trim(), iced: iced.checked, hot: hot.checked}, 'Saved');
		closeSheet();
	}},
		h('label', {}, 'Name', name),
		h('div', {class: 'two'}, h('label', {}, add ? 'Code (on the cup)' : 'Code', code), h('label', {}, add ? 'Extra (₱)' : 'Price (₱)', price)),
		add ? null : h('label', {}, 'Short description', note),
		add ? null : h('div', {class: 'checks'}, h('label', {}, iced, 'Iced'), h('label', {}, hot, 'Hot')),
		add ? h('label', {class: 'switch'}, 'Milk (only one per cup)', milk) : null,
		h('label', {class: 'switch'}, add ? 'Show on the till' : 'Show on the website', vis),
		h('button', {type: 'submit', class: 'btn big'}, 'Save'),
		h('div', {class: 'row'},
			h('button', {type: 'button', class: 'btn ghost', disabled: idx === 0, onclick: () => move(-1)}, '↑ Move up'),
			h('button', {type: 'button', class: 'btn ghost', disabled: idx === list.length - 1, onclick: () => move(1)}, '↓ Move down')),
		del));
}

async function addRow(row, which, label) {
	const list = state.menu.filter(which);
	const max = list.reduce((m, it) => Math.max(m, it.sort_order || 0), 0);
	const {data, error} = await supabase.from('menu_items').insert({...row, note: '', sort_order: max + 1, visible: false}).select().single();
	if (error) return failed(error);
	await loadMenu();
	toast(label);
	const fresh = state.menu.filter(which), i = fresh.findIndex((x) => x.id === data.id);
	if (i >= 0) edit(fresh[i], fresh, i);
}
const addDrink = () => addRow({code: 'NEW', name: 'New drink', price: 99}, (d) => !isAddonRow(d), 'Added at the bottom, hidden until you turn on “Show on the website”');
const addAddon = () => addRow({category: 'addon', code: '+NEW', name: 'New add-on', price: 0}, isAddonRow, 'Added at the bottom, hidden until you turn on “Show on the till”');
