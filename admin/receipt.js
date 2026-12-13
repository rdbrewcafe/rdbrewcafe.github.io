// Receipt QR for a sale: the customer scans it and gets the receipt (and a 10-second feedback form) on their phone.
// The order is inside the link itself (lib/receipt.js), so this works with no signal at the car.
import {h, peso, openSheet, closeSheet} from './core.js';
import {receiptLink, saleRef} from '../lib/receipt.js';
import {qrSvg} from '../lib/qr.js';

// saved: right after a sale it pops up by itself, with the change and an Undo; later (🧾 bar, Money) it's just the QR.
export function showReceipt(row, {saved = false, onUndo = null} = {}) {
	const box = h('div', {class: 'qr-box', role: 'img', 'aria-label': 'Receipt QR code'});
	box.innerHTML = qrSvg(receiptLink(row)); // our own SVG, built from the sale; no outside text
	const paid = row.method === 'cash' ? `Cash${row.change ? ` · change ${peso(row.change)}` : ' · exact'}` : 'QR';
	openSheet(saved ? `Saved ${peso(row.total)} · ${paid}` : `Receipt · ${peso(row.total)}`, h('div', {class: 'stack receipt-sheet'},
		h('p', {class: 'big-note'}, 'Want a copy? Scan this to save your receipt on your phone.'),
		h('p', {class: 'tl'}, 'Gusto mo ng resibo? I-scan mo lang ’to.'),
		box,
		h('p', {class: 'hint'}, `Ref ${saleRef(row.id)} · opens on their phone even if we have no signal, and asks how the drink was.`),
		saved ? h('button', {type: 'button', class: 'btn big', onclick: closeSheet}, 'Done · next order') : null,
		saved && onUndo ? h('button', {type: 'button', class: 'backlink', onclick: () => { closeSheet(); onUndo(); }}, 'Undo this sale') : null));
}
