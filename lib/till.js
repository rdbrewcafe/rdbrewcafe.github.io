// Till and money maths for the rd.brew app. Pure functions: no DOM, no network.
// Amounts are whole pesos. Days are Philippine dates (YYYY-MM-DD).

const TZ = 'Asia/Manila';

export function manilaDay(date = new Date()) {
	// en-CA formats as YYYY-MM-DD
	return new Intl.DateTimeFormat('en-CA', {timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit'}).format(date);
}

export function addDays(day, n) {
	const d = new Date(`${day}T00:00:00Z`);
	d.setUTCDate(d.getUTCDate() + n);
	return d.toISOString().slice(0, 10);
}

export function manilaHourLabel(iso) {
	return new Intl.DateTimeFormat('en-US', {timeZone: TZ, hour: 'numeric', hour12: true}).format(new Date(iso));
}

// Add-ons ride on a line as copies {code, name, price, milk?}; the line's price stays the drink's own.
export const unitPrice = (l) => l.price + (l.addons || []).reduce((s, a) => s + a.price, 0);
// Senior / PWD (RA 9994, RA 10754): 20% off one cup per ID, the holder's own drink, add-ons included.
// The line carries disc {kind: 'senior'|'pwd', name, id_no, amount?}; amount is fixed when the sale is saved.
export const DISC_LABEL = {senior: 'Senior', pwd: 'PWD'};
export const discount = (l) => (l.disc ? l.disc.amount ?? Math.round(unitPrice(l) * 0.2) : 0);
// A line can carry a fixed charge (the cookie line, priced by cookieDeal); otherwise price × qty, less any discount.
export const lineTotal = (l) => l.charge ?? unitPrice(l) * l.qty - discount(l);

// Cookies: ₱35 each, any 3 for ₱99 (flavours mix). Merienda (off for now, Leo Dec 19): any drink + a cookie for ₱129, i.e. merienda: 30.
// Drinks with a Senior / PWD discount don't pair (no promo on top of the discount). Picks the cheapest mix for the customer.
export const COOKIE = {price: 35, three: 99, merienda: null};
export const COOKIES = [
	{code: 'CKE', name: 'Red Velvet Cookie', color: '#7A2E2E'},
	{code: 'CHC', name: 'Classic Chocolate Cookie', color: '#5A3A22'},
];
export const isCookie = (l) => COOKIES.some((c) => c.code === l.code);
export function cookieDeal(lines, deal = COOKIE) {
	const cookies = lines.filter(isCookie).reduce((s, l) => s + l.qty, 0);
	const drinks = lines.filter((l) => isCup(l)).reduce((s, l) => s + l.qty - (l.disc ? 1 : 0), 0);
	const loose = (n) => Math.floor(n / 3) * deal.three + (n % 3) * deal.price;
	let best = {charge: loose(cookies), merienda: 0};
	for (let k = 1; deal.merienda != null && k <= Math.min(cookies, drinks); k++) {
		const charge = k * deal.merienda + loose(cookies - k);
		if (charge < best.charge) best = {charge, merienda: k};
	}
	return best;
}
// Puts the cookie prices on the order's cookie lines (call whenever the order changes). Cookie by cookie, in order:
// Merienda ones first, then each 3-for-₱99 group as ₱33 + ₱33 + ₱33, then the rest at ₱35; a line's charge is its cookies' sum.
export function priceCookies(lines, deal = COOKIE) {
	const mine = lines.filter(isCookie);
	if (!mine.length) return lines;
	const {merienda} = cookieDeal(lines, deal);
	const n = mine.reduce((s, l) => s + l.qty, 0), grouped = Math.floor((n - merienda) / 3) * 3, each = Math.floor(deal.three / 3);
	const price = (i) => {
		if (i < merienda) return deal.merienda;
		const j = i - merienda;
		if (j >= grouped) return deal.price;
		return j % 3 === 2 ? deal.three - 2 * each : each;
	};
	let i = 0;
	mine.forEach((l) => {
		let charge = 0, paired = 0;
		for (let q = 0; q < l.qty; q++, i++) { charge += price(i); if (i < merienda) paired += 1; }
		l.charge = charge;
		if (paired) l.merienda = paired; else delete l.merienda;
	});
	return lines;
}
export const orderTotal = (lines) => lines.reduce((s, l) => s + lineTotal(l), 0);
// Other items (water, snacks…) have temp 'none': they're sales, not cups.
export const isCup = (l) => l.temp !== 'none';
export const orderCups = (lines) => lines.reduce((s, l) => s + (isCup(l) ? l.qty : 0), 0);
export const lineLabel = (l) => (isCup(l) ? l.code : l.name);
// A drink that comes iced and hot is added with temp null; it can't be paid for until someone taps Iced or Hot.
export const needsTemp = (lines) => lines.filter((l) => l.temp == null);

// Tap an add-on on or off. One milk per cup: a new milk replaces the old one.
export function toggleAddon(list, a) {
	const cur = list || [];
	if (cur.some((x) => x.code === a.code)) return cur.filter((x) => x.code !== a.code);
	return [...(a.milk ? cur.filter((x) => !x.milk) : cur), {code: a.code, name: a.name, price: a.price, ...(a.milk ? {milk: true} : {})}];
}

// Said back to the customer: "1 Cafe Latte, hot, 1 shot, 50% sweet, oat milk". Iced or hot is always said; full coffee and 100% sweet are left out.
export function readBackLine(l) {
	const head = `${l.qty} ${l.name}`;
	if (!isCup(l)) return l.merienda ? `${head}, Merienda${l.merienda > 1 ? ` ×${l.merienda}` : ''}` : head;
	return [head, l.temp, l.shot === 'one' ? '1 shot' : '', l.sweet !== 100 ? `${l.sweet}% sweet` : '', ...(l.addons || []).map((a) => a.name.toLowerCase()),
		l.disc ? `${DISC_LABEL[l.disc.kind]} 20% off` : ''].filter(Boolean).join(', ');
}

// The BIR log of Senior / PWD discounts: one row per discounted cup, oldest first.
export function discountLog(sales) {
	return live(sales).flatMap((r) => (r.items || []).filter((l) => l.disc).map((l) => ({
		day: r.day, created_at: r.created_at, kind: l.disc.kind, name: l.disc.name, id_no: l.disc.id_no,
		item: l.name, gross: unitPrice(l), discount: discount(l),
	}))).sort((a, b) => (a.created_at < b.created_at ? -1 : 1));
}

// Written on the cups, one string per cup: "MARIA · LAT · HOT · 50% · OAT".
export function cupLines(lines, name = '') {
	const who = String(name || '').trim().toUpperCase();
	return lines.filter(isCup).flatMap((l) => {
		const text = [who, l.code, l.temp === 'hot' ? 'HOT' : '', l.shot === 'one' ? '1 SHOT' : '', l.sweet !== 100 ? `${l.sweet}%` : '', ...(l.addons || []).map((a) => a.code)].filter(Boolean).join(' · ');
		return Array(l.qty).fill(text);
	});
}

// Quick "they gave me" buttons: exact, then the round amounts that cover the total.
export function cashOptions(total) {
	const out = [total];
	const notes = [100, 200, 500, 1000];
	const hundred = Math.ceil(total / 100) * 100;
	if (hundred > total && !notes.includes(hundred)) out.push(hundred);
	notes.forEach((n) => { if (n > total) out.push(n); });
	return out;
}

const live = (rows) => (rows || []).filter((r) => !r.voided);

export function summarizeDay(sales, expenses, float = 0) {
	const s = live(sales), e = live(expenses);
	const sum = (rows, f) => rows.reduce((a, r) => a + f(r), 0);
	const cash = sum(s.filter((r) => r.method === 'cash'), (r) => r.total);
	const qr = sum(s.filter((r) => r.method !== 'cash'), (r) => r.total);
	const exp = sum(e, (r) => r.amount);
	const boxOut = sum(e.filter((r) => r.from_box), (r) => r.amount);
	return {
		sales: cash + qr,
		cups: sum(s, (r) => r.cups),
		orders: s.length,
		cash,
		qr,
		expenses: exp,
		net: cash + qr - exp,
		expectedCash: (float || 0) + cash - boxOut,
	};
}

// Totals over any range, plus rankings for the Reports screen.
export function report(sales, expenses) {
	const s = live(sales), e = live(expenses);
	const tally = (map, key, n) => map.set(key, (map.get(key) || 0) + n);
	const items = new Map(), addons = new Map(), hours = new Map(), spots = new Map(), days = new Map();
	let total = 0, cups = 0, cash = 0, qr = 0, disc = 0;
	s.forEach((r) => {
		total += r.total;
		cups += r.cups;
		if (r.method === 'cash') cash += r.total; else qr += r.total;
		(r.items || []).forEach((l) => {
			tally(items, lineLabel(l), l.qty);
			disc += discount(l);
			(l.addons || []).forEach((a) => tally(addons, a.name, l.qty));
		});
		tally(hours, manilaHourLabel(r.created_at), r.cups);
		tally(spots, r.spot || 'No spot set', r.total);
		const d = days.get(r.day) || {day: r.day, sales: 0, cups: 0, expenses: 0};
		d.sales += r.total;
		d.cups += r.cups;
		days.set(r.day, d);
	});
	let exp = 0;
	e.forEach((r) => {
		exp += r.amount;
		const d = days.get(r.day) || {day: r.day, sales: 0, cups: 0, expenses: 0};
		d.expenses += r.amount;
		days.set(r.day, d);
	});
	const desc = (m) => [...m.entries()].sort((a, b) => b[1] - a[1]);
	const hourOrder = (label) => { const [h, ap] = label.split(' '); return (Number(h) % 12) + (ap === 'PM' ? 12 : 0); };
	return {
		sales: total,
		cups,
		cash,
		qr,
		discounts: disc,
		expenses: exp,
		profit: total - exp,
		items: desc(items),
		addons: desc(addons),
		hours: [...hours.entries()].sort((a, b) => hourOrder(a[0]) - hourOrder(b[0])),
		spots: desc(spots),
		days: [...days.values()].sort((a, b) => (a.day < b.day ? 1 : -1)),
	};
}

// The Reports range as a spreadsheet: one row per sale and per expense, oldest first. Voided rows are left out.
export function reportCsv(sales, expenses) {
	const time = (iso) => new Intl.DateTimeFormat('en-US', {timeZone: TZ, hour: 'numeric', minute: '2-digit'}).format(new Date(iso));
	const cell = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
	const rows = [
		...live(sales).map((r) => ({at: r.created_at, row: [r.day, time(r.created_at), 'Sale', r.spot || '', r.method === 'cash' ? 'Cash' : 'QR',
			(r.items || []).map(readBackLine).join('; '), r.cups, r.total]})),
		...live(expenses).map((r) => ({at: r.created_at, row: [r.day, time(r.created_at), 'Expense', '', r.from_box ? 'Cash box' : '',
			[r.category, r.note].filter(Boolean).join(': '), '', -r.amount]})),
	].sort((a, b) => (a.at < b.at ? -1 : 1));
	return [['Date', 'Time', 'Type', 'Spot', 'Paid with', 'What', 'Cups', 'Amount'], ...rows.map((x) => x.row)].map((r) => r.map(cell).join(',')).join('\n');
}
