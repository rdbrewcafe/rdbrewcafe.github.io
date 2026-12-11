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

export const orderTotal = (lines) => lines.reduce((s, l) => s + l.price * l.qty, 0);
export const orderCups = (lines) => lines.reduce((s, l) => s + l.qty, 0);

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
	const gcash = sum(s.filter((r) => r.method === 'gcash'), (r) => r.total);
	const exp = sum(e, (r) => r.amount);
	const boxOut = sum(e.filter((r) => r.from_box), (r) => r.amount);
	return {
		sales: cash + gcash,
		cups: sum(s, (r) => r.cups),
		orders: s.length,
		cash,
		gcash,
		expenses: exp,
		net: cash + gcash - exp,
		expectedCash: (float || 0) + cash - boxOut,
	};
}

// Totals over any range, plus rankings for the Reports screen.
export function report(sales, expenses) {
	const s = live(sales), e = live(expenses);
	const tally = (map, key, n) => map.set(key, (map.get(key) || 0) + n);
	const items = new Map(), hours = new Map(), spots = new Map(), days = new Map();
	let total = 0, cups = 0, cash = 0, gcash = 0;
	s.forEach((r) => {
		total += r.total;
		cups += r.cups;
		if (r.method === 'cash') cash += r.total; else gcash += r.total;
		(r.items || []).forEach((l) => tally(items, l.code, l.qty));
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
		gcash,
		expenses: exp,
		profit: total - exp,
		items: desc(items),
		hours: [...hours.entries()].sort((a, b) => hourOrder(a[0]) - hourOrder(b[0])),
		spots: desc(spots),
		days: [...days.values()].sort((a, b) => (a.day < b.day ? 1 : -1)),
	};
}
