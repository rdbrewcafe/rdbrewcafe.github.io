// Photos of QR payment proof and expense receipts.
// Taken with the phone camera, shrunk on the phone (~150 KB), kept in the phone's storage until they upload,
// then stored in the private "proofs" folder. Works without signal: they upload by themselves later.
import {h, toast, openSheet, supabase} from './core.js';
import {manilaDay, addDays} from '../lib/till.js';

const BUCKET = 'proofs';

// ---------- the phone's own storage for photos waiting to upload (IndexedDB: too big for localStorage) ----------
let dbp = null;
function idb() {
	if (!dbp) {
		dbp = new Promise((resolve, reject) => {
			const req = indexedDB.open('rdbrew', 1);
			req.onupgradeneeded = () => req.result.createObjectStore('photos');
			req.onsuccess = () => resolve(req.result);
			req.onerror = () => reject(req.error);
		});
	}
	return dbp;
}
async function idbDo(mode, fn) {
	const db = await idb();
	return new Promise((resolve, reject) => {
		const tx = db.transaction('photos', mode);
		const out = fn(tx.objectStore('photos'));
		tx.oncomplete = () => resolve(out?.result);
		tx.onerror = () => reject(tx.error);
	});
}
const putLocal = (path, blob) => idbDo('readwrite', (s) => s.put(blob, path));
const getLocal = (path) => idbDo('readonly', (s) => s.get(path));
const delLocal = (path) => idbDo('readwrite', (s) => s.delete(path));
const localKeys = () => idbDo('readonly', (s) => s.getAllKeys());

// ---------- camera ----------
// Must be called straight from a tap (browsers only open the camera from a user action).
export function pickPhoto() {
	return new Promise((resolve) => {
		const input = h('input', {type: 'file', accept: 'image/*', capture: 'environment', style: 'position:fixed;left:-9999px'});
		input.addEventListener('change', () => { resolve(input.files?.[0] || null); input.remove(); }, {once: true});
		document.body.append(input);
		input.click();
	});
}

// Shrink to max 1280 px on the long side, JPEG ~70%: readable receipts, small uploads.
export async function shrink(file, max = 1280) {
	let src;
	try { src = await createImageBitmap(file, {imageOrientation: 'from-image'}); } catch {
		src = await new Promise((resolve, reject) => { const i = new Image(); i.onload = () => resolve(i); i.onerror = reject; i.src = URL.createObjectURL(file); });
	}
	const w = src.width, hgt = src.height, k = Math.min(1, max / Math.max(w, hgt));
	const c = document.createElement('canvas');
	c.width = Math.round(w * k);
	c.height = Math.round(hgt * k);
	c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
	return new Promise((resolve) => c.toBlob(resolve, 'image/jpeg', 0.7));
}

export const photoPath = (table, row) => `${table}/${row.day}/${row.id}.jpg`;

// Keep the photo on the phone and start uploading. Returns the path to save on the row.
export async function keepPhoto(path, blob) {
	await putLocal(path, blob);
	uploadPending();
	return path;
}

let uploading = false;
export async function uploadPending() {
	if (uploading || !navigator.onLine) return;
	uploading = true;
	try {
		for (const path of await localKeys()) {
			const blob = await getLocal(path);
			if (!blob) { await delLocal(path); continue; }
			const {error} = await supabase.storage.from(BUCKET).upload(path, blob, {contentType: 'image/jpeg', upsert: true});
			if (error) break;
			await delLocal(path);
		}
	} catch {} finally { uploading = false; }
}
// QR payment proof photos are only needed while a payment might be questioned: once a day, the till deletes the ones
// older than 90 days (the sale itself is kept forever). Expense receipt photos are kept: they're the shop's records.
// Runs from the app because Supabase only deletes stored files through its Storage API, not from SQL.
const KEEP_DAYS = 90;
const CLEANED = 'rdbrew:proofs-cleaned';
export async function cleanOldProofs() {
	const today = manilaDay();
	try { if (localStorage.getItem(CLEANED) === today) return; } catch {}
	if (!navigator.onLine) return;
	const {data: old, error} = await supabase.from('sales').select('id, photo').filter('photo', 'not.is', 'null').lte('day', addDays(today, -KEEP_DAYS - 1)).limit(200);
	if (error) return;
	if (old.length) {
		const {error: e1} = await supabase.storage.from(BUCKET).remove(old.map((r) => r.photo));
		if (e1) return;
		const {error: e2} = await supabase.from('sales').update({photo: null}).filter('id', 'in', `(${old.map((r) => r.id).join(',')})`);
		if (e2) return;
	}
	try { localStorage.setItem(CLEANED, today); } catch {}
}

window.addEventListener('online', uploadPending);
setInterval(uploadPending, 20000);

// Show a photo: the copy on this phone if it hasn't uploaded yet, otherwise a short-lived private link.
export async function showPhoto(path, title = 'Photo') {
	let src = '';
	try {
		const local = await getLocal(path);
		if (local) src = URL.createObjectURL(local);
	} catch {}
	if (!src) {
		const {data, error} = await supabase.storage.from(BUCKET).createSignedUrl(path, 3600);
		if (error) return toast(navigator.onLine ? 'That photo isn’t uploaded yet. It’s on the phone that took it.' : 'No signal: can’t open the photo right now.', {bad: true});
		src = data.signedUrl;
	}
	openSheet(title, h('div', {class: 'photo-view'}, h('img', {src, alt: title})));
}

// Take a photo for a row (sale or expense) and save the row with it. Call straight from a tap.
export async function addPhotoTo(table, row, queue) {
	const file = await pickPhoto();
	if (!file) return false;
	const blob = await shrink(file);
	if (!blob) return toast('Couldn’t read that photo. Try again.', {bad: true}), false;
	row.photo = await keepPhoto(photoPath(table, row), blob);
	queue(table, {...row});
	toast('Photo saved');
	return true;
}
