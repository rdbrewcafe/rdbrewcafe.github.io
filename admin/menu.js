// Menu: the one list the website and the till both use. Sold-out switch on each row; tap a row to edit.
import {h, peso, toast, failed, openSheet, closeSheet, state, emit, supabase, thumb, loadMenu} from './core.js';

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
	const list = h('div', {class: 'rows'});
	state.menu.forEach((d, i) => {
		const sold = h('input', {type: 'checkbox', checked: d.available === false, 'aria-label': `${d.name} sold out`, onchange: (e) => update(d, {available: !e.target.checked}, e.target.checked ? `${d.code} sold out` : `${d.code} back on`)});
		list.append(h('div', {class: `mrow${d.visible === false ? ' hidden-item' : ''}`, style: `--c:${d.color || '#3F6464'}`},
			h('button', {type: 'button', class: 'mmain', onclick: () => edit(d, i)},
				h('img', {src: thumb(d.code), alt: '', width: 48, height: 48, loading: 'lazy', onerror: (e) => e.target.remove()}),
				h('span', {}, h('b', {}, `${d.code} · ${d.name}`), h('small', {}, `${peso(d.price)} · ${d.hot === false ? 'iced only' : d.iced === false ? 'hot only' : 'iced · hot'}${d.visible === false ? ' · hidden' : ''}`))),
			h('label', {class: 'soldsw'}, h('small', {}, 'Sold out'), sold)));
	});
	root.append(list, h('button', {type: 'button', class: 'btn ghost wide', onclick: addDrink}, '+ Add drink'));
}

function edit(d, idx) {
	const f = (type, v, attrs = {}) => h('input', {type, value: v ?? '', ...attrs});
	const name = f('text', d.name, {maxlength: 40, required: true});
	const code = f('text', d.code, {maxlength: 4, required: true});
	const note = f('text', d.note, {maxlength: 60});
	const price = f('number', d.price, {min: 0, max: 9999, inputmode: 'numeric', required: true});
	const iced = h('input', {type: 'checkbox', checked: d.iced !== false});
	const hot = h('input', {type: 'checkbox', checked: d.hot !== false});
	const vis = h('input', {type: 'checkbox', checked: d.visible !== false});
	const move = async (dir) => {
		const other = state.menu[idx + dir];
		if (!other) return;
		const a = d.sort_order === other.sort_order ? idx : d.sort_order, b = d.sort_order === other.sort_order ? idx + dir : other.sort_order;
		const r1 = await supabase.from('menu_items').update({sort_order: b}).eq('id', d.id);
		const r2 = await supabase.from('menu_items').update({sort_order: a}).eq('id', other.id);
		if (r1.error || r2.error) return failed(r1.error || r2.error);
		closeSheet();
		await loadMenu();
		toast('Order changed');
	};
	const del = h('button', {type: 'button', class: 'btn danger'}, 'Delete drink');
	let armed = false;
	del.addEventListener('click', async () => {
		if (!armed) { armed = true; del.textContent = 'Tap again to delete'; setTimeout(() => { armed = false; del.textContent = 'Delete drink'; }, 3500); return; }
		const {error} = await supabase.from('menu_items').delete().eq('id', d.id);
		if (error) return failed(error);
		closeSheet();
		await loadMenu();
		toast(`${d.code} deleted`);
	});
	openSheet(`${d.code} · ${d.name}`, h('form', {class: 'stack', onsubmit: async (e) => {
		e.preventDefault();
		if (!iced.checked && !hot.checked) return toast('Tick Iced, Hot, or both.', {bad: true});
		await update(d, {name: name.value.trim(), code: code.value.trim().toUpperCase(), note: note.value.trim(), price: Math.max(0, Math.round(Number(price.value) || 0)), iced: iced.checked, hot: hot.checked, visible: vis.checked}, 'Saved');
		closeSheet();
	}},
		h('label', {}, 'Name', name),
		h('div', {class: 'two'}, h('label', {}, 'Code', code), h('label', {}, 'Price (₱)', price)),
		h('label', {}, 'Short description', note),
		h('div', {class: 'checks'}, h('label', {}, iced, 'Iced'), h('label', {}, hot, 'Hot')),
		h('label', {class: 'switch'}, 'Show on the website', vis),
		h('button', {type: 'submit', class: 'btn big'}, 'Save'),
		h('div', {class: 'row'},
			h('button', {type: 'button', class: 'btn ghost', disabled: idx === 0, onclick: () => move(-1)}, '↑ Move up'),
			h('button', {type: 'button', class: 'btn ghost', disabled: idx === state.menu.length - 1, onclick: () => move(1)}, '↓ Move down')),
		del));
}

async function addDrink() {
	const max = state.menu.reduce((m, it) => Math.max(m, it.sort_order || 0), 0);
	const {data, error} = await supabase.from('menu_items').insert({code: 'NEW', name: 'New drink', note: '', price: 99, sort_order: max + 1, visible: false}).select().single();
	if (error) return failed(error);
	await loadMenu();
	toast('Added at the bottom, hidden until you turn on “Show on the website”');
	const i = state.menu.findIndex((x) => x.id === data.id);
	if (i >= 0) edit(state.menu[i], i);
}
