// Today: one tap for the status the website shows, where we're parked, and the announcement bar.
import {h, toast, failed, state, emit, supabase} from './core.js';
import {manilaDay} from '../lib/till.js';
import {safeUrl, timeAgo} from '../lib/data.js';

const STATES = [
	['open', 'Open na', 'Selling now'],
	['sold_out', 'Ubos na po!', 'Sold out'],
	['closed', 'Closed', 'No selling today'],
];

async function saveStatus(patch, label) {
	const before = {...state.status};
	Object.assign(state.status, patch);
	emit('status');
	const {data, error} = await supabase.from('status').update(patch).eq('id', 1).select().single();
	if (error) { state.status = before; emit('status'); return failed(error); }
	state.status = data;
	emit('status');
	toast(label);
}

export function renderToday(root) {
	root.textContent = '';
	const st = state.status || {state: 'closed', spot: '', hours: '', map_url: '', note: ''};
	const plan = state.schedule.find((r) => r.day === manilaDay());

	root.append(h('h2', {class: 'title'}, 'Today'),
		h('div', {class: 'states'}, STATES.map(([v, label, sub]) => h('button', {
			type: 'button', 'aria-pressed': String(st.state === v), class: `state-${v}`,
			onclick: () => saveStatus({state: v}, `Website now says: ${label}`),
		}, h('b', {}, label), h('small', {}, sub)))),
		h('p', {class: 'hint'}, `Tapping a status changes the website right away${st.updated_at ? ` · last change ${timeAgo(st.updated_at)}` : ''}.`));

	// where
	const spot = h('input', {type: 'text', id: 't-spot', maxlength: 80, value: st.spot, placeholder: 'e.g. Petron, Session Road'});
	const hours = h('input', {type: 'text', id: 't-hours', maxlength: 40, value: st.hours, placeholder: 'e.g. 5–10 PM'});
	const map = h('input', {type: 'url', id: 't-map', maxlength: 300, value: st.map_url, placeholder: 'https://maps.app.goo.gl/…'});
	const note = h('input', {type: 'text', id: 't-note', maxlength: 120, value: st.note, placeholder: 'optional, e.g. Back tomorrow 5 PM'});
	const picks = h('div', {class: 'picks'}, state.spots.map((s) => h('button', {type: 'button', onclick: () => { spot.value = s; }}, s)));
	const form = h('form', {class: 'card stack', onsubmit: (e) => {
		e.preventDefault();
		if (map.value.trim() && !safeUrl(map.value)) return toast('The Maps link must start with https://', {bad: true});
		saveStatus({spot: spot.value.trim(), hours: hours.value.trim(), map_url: map.value.trim(), note: note.value.trim()}, 'Saved');
	}},
		h('h3', {}, 'Where we’re parked'),
		plan && !plan.off ? h('button', {type: 'button', class: 'btn ghost', onclick: () => { spot.value = plan.spot; hours.value = plan.hours; map.value = plan.map_url; note.value = plan.note; }}, `Use this week’s plan: ${plan.spot || 'spot not set'}`) : null,
		h('label', {}, 'Spot', spot),
		state.spots.length ? picks : null,
		h('div', {class: 'two'}, h('label', {}, 'Hours', hours), h('label', {}, 'Note', note)),
		h('label', {}, 'Google Maps link', h('small', {}, 'In Google Maps: Share → Copy link'), map),
		h('button', {type: 'submit', class: 'btn big'}, 'Save spot'));
	root.append(form);

	// announcement
	const set = state.settings || {announcement: '', announcement_on: false};
	const text = h('textarea', {id: 'a-text', maxlength: 140, placeholder: 'Rain check tonight. Back Friday 5 PM!'}, set.announcement);
	const count = h('small', {class: 'count'}, `${set.announcement.length}/140`);
	text.addEventListener('input', () => { count.textContent = `${text.value.length}/140`; });
	const on = h('input', {type: 'checkbox', id: 'a-on', checked: set.announcement_on});
	root.append(h('form', {class: 'card stack', onsubmit: async (e) => {
		e.preventDefault();
		const patch = {announcement: text.value.trim(), announcement_on: on.checked};
		const {error} = await supabase.from('settings').update(patch).eq('id', 1);
		if (error) return failed(error);
		Object.assign(state.settings, patch);
		toast(patch.announcement_on ? 'Announcement is showing' : 'Announcement saved (hidden)');
	}},
		h('h3', {}, 'Announcement bar'),
		h('label', {}, 'One short line across the top of the website', text), count,
		h('label', {class: 'switch'}, 'Show it on the website', on),
		h('button', {type: 'submit', class: 'btn'}, 'Save announcement')));
}
