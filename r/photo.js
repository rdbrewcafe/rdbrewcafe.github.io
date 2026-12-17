// "Save photo" on the receipt page: draws the receipt as a PNG (plain canvas, no library), then lets the customer keep it.
// Phones that can share files get the share sheet (Save Image / Save to Photos); everyone also sees the picture with
// "hold to save", which works in Messenger / Instagram / QR-scanner browsers where downloads and printing don't.
import {saleRef} from '../lib/receipt.js';
import {lineTotal, discount, DISC_LABEL} from '../lib/till.js';

const W = 1080, M = 80;
const C = {paper: '#F4F2ED', ink: '#18292A', soft: '#3F5354', faint: '#8E9897', hair: '#D3D5D0', rose: '#C86F6A'};
const F = {g: '"Inter Tight", "Helvetica Neue", Arial, sans-serif', m: '"Geist Mono", ui-monospace, Menlo, monospace'};
const peso = (n) => `₱${Math.round(Number(n) || 0).toLocaleString('en-PH')}`;
const manila = (iso, opts) => new Date(iso).toLocaleString('en-PH', {timeZone: 'Asia/Manila', ...opts});

function rows(sale) {
	return sale.items.map((l) => {
		const cup = l.temp !== 'none';
		const sub = [cup ? (l.temp === 'iced' ? 'Iced' : 'Hot') : '', cup ? `${l.sweet}% sweet` : '', ...(l.addons || []).map((a) => `+ ${a.name}`),
			l.disc ? `${DISC_LABEL[l.disc.kind]} −${peso(discount(l))}` : ''].filter(Boolean).join(' · ');
		return {head: `${l.qty}× ${l.name}`, amt: peso(lineTotal(l)), sub};
	});
}

export async function receiptPng(sale) {
	await document.fonts?.ready;
	const lines = rows(sale);
	const H = 1200 + lines.reduce((s, r) => s + (r.sub ? 104 : 66), 0);
	const cv = document.createElement('canvas');
	cv.width = W; cv.height = H;
	const x = cv.getContext('2d');
	const text = (t, px, py, font, color = C.ink, align = 'left') => { x.font = font; x.fillStyle = color; x.textAlign = align; x.fillText(t, px, py); };
	const rule = (py, dashed = false) => { x.strokeStyle = C.hair; x.lineWidth = 3; x.setLineDash(dashed ? [14, 12] : []); x.beginPath(); x.moveTo(M, py); x.lineTo(W - M, py); x.stroke(); x.setLineDash([]); };

	x.fillStyle = C.paper; x.fillRect(0, 0, W, H);
	// header: wordmark with the bean dot
	text('rd', M, 150, `900 84px ${F.g}`);
	const rdW = (x.font = `900 84px ${F.g}`, x.measureText('rd').width);
	x.save(); x.translate(M + rdW + 14, 138); x.rotate(0.35); x.fillStyle = C.rose; x.beginPath(); x.ellipse(0, 0, 11, 14, 0, 0, Math.PI * 2); x.fill(); x.restore();
	text('brew', M + rdW + 30, 150, `900 84px ${F.g}`);
	text('BREWED ON THE ROAD', W - M, 146, `500 24px ${F.m}`, C.soft, 'right');
	x.fillStyle = C.ink; x.fillRect(M, 190, W - 2 * M, 6);

	text('ORDER RECEIPT · RESIBO', M, 280, `500 26px ${F.m}`, C.soft);
	text(peso(sale.total), M - 6, 430, `900 150px ${F.g}`);
	text(sale.method === 'cash' ? `Paid cash ${peso(sale.paid)}${sale.change ? ` · change ${peso(sale.change)}` : ''}` : 'Paid by QR (GCash / bank)', M, 500, `500 36px ${F.g}`, C.soft);

	let y = 590;
	const meta = [
		['DATE', manila(sale.created_at, {month: 'short', day: 'numeric', year: 'numeric'})],
		['TIME', manila(sale.created_at, {hour: 'numeric', minute: '2-digit'})],
		sale.spot ? ['SPOT', sale.spot] : null,
		['REF', saleRef(sale.id)],
	].filter(Boolean);
	for (const [k, v] of meta) { text(k, M, y, `500 24px ${F.m}`, C.faint); text(v, M + 170, y, `500 34px ${F.g}`); y += 56; }

	y += 20; rule(y, true); y += 70;
	for (const r of lines) {
		text(r.head, M, y, `800 40px ${F.g}`);
		text(r.amt, W - M, y, `800 40px ${F.g}`, C.ink, 'right');
		if (r.sub) { text(r.sub, M, y + 46, `500 30px ${F.g}`, C.soft); y += 104; } else y += 66;
	}
	rule(y - 20, true); y += 50;
	text('Total', M, y, `900 48px ${F.g}`);
	text(peso(sale.total), W - M, y, `900 48px ${F.g}`, C.ink, 'right');
	y += 110;
	text('Salamat! · rdbrewcafe.github.io', M, y, `500 30px ${F.g}`, C.soft);
	text('Paperless receipt, for Mother Earth.', M, y + 50, `500 26px ${F.g}`, C.faint);

	return new Promise((res) => cv.toBlob(res, 'image/png'));
}

// Show the picture big with "hold to save"; offer the share sheet when the phone supports sharing files.
export async function savePhoto(sale, overlay) {
	const blob = await receiptPng(sale);
	const name = `rdbrew-receipt-${saleRef(sale.id)}.png`;
	const file = new File([blob], name, {type: 'image/png'});
	const url = URL.createObjectURL(blob);
	const img = overlay.querySelector('img');
	img.src = url;
	const dl = overlay.querySelector('a[download]');
	dl.href = url; dl.download = name;
	overlay.hidden = false;
	if (navigator.canShare?.({files: [file]})) {
		try { await navigator.share({files: [file], title: 'rd.brew receipt'}); } catch {} // closed the sheet: the picture is still there
	}
}
