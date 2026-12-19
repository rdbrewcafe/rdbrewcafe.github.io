// Pure data helpers shared by the public page and the admin. No DOM, no network.

export const ADMIN_EMAIL = 'rd.brewcafe@gmail.com';
export const FALLBACK_LAYERS = [['coldbrew', 0.2, '85 ML'], ['ice', 0, '1 CUP'], ['milk', 1.04, 'FRESH MILK']];

const d = (code, name, note, sort_order, color, layers, hot = true) =>
	({category: 'drink', code, name, note, price: 99, iced: true, hot, available: true, visible: true, sort_order, color, layers});

// Same as the printed menu board (READY/03). Used when the database can't be reached.
export const DEFAULT_MENU = [
	d('CML', 'Caramel Macchiato', 'milk, coffee, caramel drizzle', 3, '#C8793A', [['caramel', 0.06, 'DRIZZLE'], ['coldbrew', 0.16, '85 ML'], ['ice', 0, '1 CUP'], ['milk', 0.77, 'FRESH MILK'], ['vanilla', 0.25, 'SYRUP']]),
	d('AMR', 'Americano', 'coffee, straight up', 6, '#18292A', [['coldbrew', 0.22, '100 ML'], ['ice', 0, '1 CUP'], ['water', 1.02, 'WATER']]),
	d('ORA', 'Orange Americano', 'coffee over orange juice', 2, '#EE8A2F', [['coldbrew', 0.22, '80 ML'], ['ice', 0, '1 CUP'], ['oj', 1.02, 'ORANGE JUICE']], false),
	d('ACO', 'Americoco', 'coffee over coconut water', 1, '#7FA39C', [['coldbrew', 0.22, '80 ML'], ['ice', 0, '1 CUP'], ['coco', 1.02, 'COCONUT WATER']], false),
	d('LAT', 'Cafe Latte', 'coffee and milk, smooth', 5, '#D9AE78', [['coldbrew', 0.2, '85 ML'], ['ice', 0, '1 CUP'], ['milk', 1.04, 'FRESH MILK']]),
	d('SPL', 'Spanish Latte', 'coffee and sweet milk', 4, '#C86F6A', [['coldbrew', 0.2, '120 ML'], ['ice', 0, '1 CUP'], ['milk', 0.74, 'FRESH MILK'], ['condensed', 0.3, 'SWEET MILK']]),
	d('MOC', 'Cafe Mocha', 'coffee, chocolate, milk', 7, '#6B3F26', [['coldbrew', 0.18, '85 ML'], ['ice', 0, '1 CUP'], ['milk', 0.76, 'FRESH MILK'], ['choco', 0.3, 'CHOCOLATE']]),
	d('CAP', 'Cappuccino', 'coffee and foamy milk', 8, '#3F6464', [['foam', 0.2, 'FOAM'], ['coldbrew', 0.15, '85 ML'], ['ice', 0, '1 CUP'], ['milk', 0.89, 'FRESH MILK']]),
];

export const DEFAULT_SETTINGS = {
	announcement: '',
	announcement_on: false,
	facebook_url: 'https://facebook.com/rd.brewcafe',
	instagram_url: 'https://instagram.com/rd.brewcafe',
	email: ADMIN_EMAIL,
};

export function visibleItems(rows, category = 'drink') {
	return (rows || [])
		.filter((r) => (r.category || 'drink') === category && r.visible !== false)
		.sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || String(a.name).localeCompare(String(b.name)))
		.map((r) => ({...r, layers: Array.isArray(r.layers) && r.layers.length ? r.layers.map((l) => coldBrew(r.code, l)) : FALLBACK_LAYERS}));
}

// Add-ons for the till: category 'addon' (any number per cup) or 'milk' (one per cup). Hidden or sold-out ones are left out.
export const isAddonRow = (r) => r.category === 'addon' || r.category === 'milk';
export const addonItems = (rows) => (rows || [])
	.filter((r) => isAddonRow(r) && r.visible !== false && r.available !== false)
	.sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
	.map((r) => ({code: r.code, name: r.name, price: r.price, ...(r.category === 'milk' ? {milk: true} : {})}));

// We pour cold brew, not espresso shots. Rows saved before supabase/005 still say ['espresso', h, '2 SHOTS'].
function coldBrew(code, [k, h, amt]) {
	if (k !== 'espresso') return [k, h, amt];
	const def = DEFAULT_MENU.find((x) => x.code === code)?.layers.find(([dk]) => dk === 'coldbrew');
	return ['coldbrew', h, /SHOT/i.test(amt) ? (def ? def[2] : 'COLD BREW') : amt];
}

export function timeAgo(iso, now = new Date()) {
	if (!iso) return '';
	const t = new Date(iso);
	if (Number.isNaN(t.getTime())) return '';
	const s = (now - t) / 1000;
	if (s < 60) return 'just now';
	if (s < 3600) return `${Math.floor(s / 60)} min ago`;
	if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
	return t.toLocaleDateString('en-US', {month: 'short', day: 'numeric', timeZone: 'Asia/Manila'});
}

export function safeUrl(u) {
	const s = String(u || '').trim();
	return /^https?:\/\//i.test(s) ? s : '';
}

// The card at the top of the site. Order: the spot set in the till's Today wins; then a schedule row for today;
// then the next scheduled stop ("Next stop · Fri, Dec 18"); then the status note. "Open na" only with a real spot.
const manilaDate = (d) => new Date(d).toLocaleDateString('en-CA', {timeZone: 'Asia/Manila'}); // YYYY-MM-DD
export function todayView(status, now = new Date(), week = []) {
	const clean = (xs) => xs.map((x) => String(x || '').trim()).filter(Boolean);
	const updated = status ? timeAgo(status.updated_at, now) : '';
	const state = status?.state;
	if (state === 'open' && String(status.spot || '').trim()) {
		return {tone: 'open', title: 'Open na', lines: clean([status.spot, status.hours, status.note]), mapUrl: safeUrl(status.map_url), updated};
	}
	if (state === 'sold_out') return {tone: 'sold_out', title: 'Ubos na po!', lines: clean([status.note]), mapUrl: '', updated};
	if (state === 'closed') return {tone: 'closed', title: 'No selling today', lines: clean([status.note]), mapUrl: '', updated};
	const today = manilaDate(now);
	const row = (week || []).filter((r) => !r.off && r.day >= today && String(r.spot || '').trim()).sort((a, b) => (a.day < b.day ? -1 : 1))[0];
	if (row) {
		const day = new Date(`${row.day}T00:00:00Z`).toLocaleDateString('en-US', {timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric'});
		return {tone: row.day === today ? 'open' : 'next', title: row.day === today ? 'Today · Ngayon' : `Next stop · ${day}`, lines: clean([row.spot, row.hours, row.note]), mapUrl: safeUrl(row.map_url), updated: ''};
	}
	const note = clean([status?.note]);
	return {tone: 'unknown', title: "Where we're parked", lines: note.length ? note : ["Check @rd.brewcafe on Facebook for today's spot."], mapUrl: '', updated: note.length ? updated : ''};
}
