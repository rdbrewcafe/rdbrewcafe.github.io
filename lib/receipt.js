// E-receipts with no server: the whole order rides inside the QR link (rdbrewcafe.github.io/r/#...), so it works with
// no signal at the car and nothing about the customer is stored anywhere. Shared by the till (makes the link) and the
// receipt page (reads it). No DOM, no network.
//
// Link format v1, JSON then base64url:  [1, id, unix seconds, method c|q, total, paid, spot, lines]
//   line = [code, name, price, qty, temp i|h|n, sweet, [[addon code, addon name, addon price], ...], disc?]
//   disc = [s|p, amount] for a Senior / PWD cup (never their name or ID: those stay in the till's log), or null
//   charge = the line's fixed price when it has one (cookies: 3 for ₱99, Merienda), after disc

export const RECEIPT_URL = 'https://rdbrewcafe.github.io/r/';

const TEMP = {iced: 'i', hot: 'h', none: 'n'};
const TEMP_BACK = {i: 'iced', h: 'hot', n: 'none'};

const toB64 = (text) => {
	let bin = '';
	for (const b of new TextEncoder().encode(text)) bin += String.fromCharCode(b);
	return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const fromB64 = (s) => {
	const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
	return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
};

export function encodeSale(sale) {
	const lines = (sale.items || []).map((l) => [
		l.code, l.name, l.price, l.qty, TEMP[l.temp] || 'n', l.sweet ?? 100,
		(l.addons || []).map((a) => [a.code, a.name, a.price]),
		...(l.disc || l.charge != null ? [l.disc ? [l.disc.kind === 'pwd' ? 'p' : 's', l.disc.amount] : null] : []),
		...(l.charge != null ? [l.charge] : []),
	]);
	const secs = Math.floor(new Date(sale.created_at).getTime() / 1000);
	return toB64(JSON.stringify([1, sale.id, secs, sale.method === 'cash' ? 'c' : 'q', sale.total, sale.paid ?? sale.total, sale.spot || '', lines]));
}

// Anything that isn't a v1 receipt (typos, someone editing the link) comes back as null.
export function decodeSale(token) {
	try {
		const [v, id, secs, m, total, paid, spot, lines] = JSON.parse(fromB64(String(token).replace(/^#/, '')));
		if (v !== 1 || !Array.isArray(lines) || !Number.isFinite(total)) return null;
		const items = lines.map(([code, name, price, qty, t, sweet, adds, disc, charge]) => ({
			code: String(code), name: String(name), price: Number(price), qty: Number(qty), temp: TEMP_BACK[t] || 'none', sweet: Number(sweet),
			...(adds?.length ? {addons: adds.map(([c, n, p]) => ({code: String(c), name: String(n), price: Number(p)}))} : {}),
			...(Array.isArray(disc) ? {disc: {kind: disc[0] === 'p' ? 'pwd' : 'senior', amount: Number(disc[1])}} : {}),
			...(Number.isFinite(charge) ? {charge} : {}),
		}));
		const method = m === 'c' ? 'cash' : 'qr';
		return {id: String(id), created_at: new Date(secs * 1000).toISOString(), method, total, paid, change: method === 'cash' ? Math.max(0, paid - total) : 0, spot: String(spot || ''), items};
	} catch {
		return null;
	}
}

export const receiptLink = (sale) => `${RECEIPT_URL}#${encodeSale(sale)}`;
export const saleRef = (id) => String(id).replace(/-/g, '').slice(0, 8).toUpperCase();
