// QR codes as SVG, drawn on the phone (works with no signal). Uses lib/qrcode.js (qrcode-generator, MIT).
import qrcode from './qrcode.js';

export function qrSvg(text, {margin = 2} = {}) {
	const q = qrcode(0, 'M'); // smallest size that fits, medium error correction
	q.addData(text);
	q.make();
	return q.createSvgTag({cellSize: 1, margin, scalable: true});
}
