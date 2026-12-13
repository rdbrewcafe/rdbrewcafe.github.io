// Receipt QR for a sale: the customer scans it and gets the receipt (and a 10-second feedback form) on their phone.
// The order is inside the link itself (lib/receipt.js), so this works with no signal at the car.
import {h, peso, openSheet} from './core.js';
import {receiptLink, saleRef} from '../lib/receipt.js';
import {qrSvg} from '../lib/qr.js';

export function showReceipt(row) {
	const box = h('div', {class: 'qr-box', role: 'img', 'aria-label': 'Receipt QR code'});
	box.innerHTML = qrSvg(receiptLink(row)); // our own SVG, built from the sale; no outside text
	openSheet(`Receipt · ${peso(row.total)}`, h('div', {class: 'stack receipt-sheet'},
		box,
		h('p', {class: 'big-note'}, 'Scan for your receipt · I-scan para sa resibo'),
		h('p', {class: 'hint'}, `Ref ${saleRef(row.id)}. Opens on their phone, even if we have no signal. It also asks how the drink was.`)));
}
