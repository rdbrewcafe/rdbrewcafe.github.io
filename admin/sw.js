// Keeps the rd.brew app on the phone: it opens instantly, with or without signal.
// Every publish changes VERSION, so the phone downloads the new app in the background and the app offers "Reload".
// Database calls (supabase.co) are never touched here; sales wait in the app's own outbox instead.
const VERSION = 'v20261219-5';
const CACHE = `rdbrew-app-${VERSION}`;
const APP = [
	'./', './index.html', './app.css', './manifest.webmanifest',
	'./main.js', './core.js', './sell.js', './orders.js', './today.js', './money.js', './menu.js', './more.js', './photos.js', './receipt.js',
	'../config.js', '../lib/db.js', '../lib/rest.js', '../lib/data.js', '../lib/till.js', '../lib/receipt.js', '../lib/qr.js', '../lib/qrcode.js',
	'../assets/icon.png',
	...['cml', 'amr', 'ora', 'aco', 'lat', 'spl', 'moc', 'cap', 'cke'].map((c) => `../assets/cups/t/${c}.jpg`),
];

self.addEventListener('install', (e) => e.waitUntil((async () => {
	const cache = await caches.open(CACHE);
	await cache.addAll(APP.map((u) => new Request(u, {cache: 'reload'})));
	await self.skipWaiting();
})()));

self.addEventListener('activate', (e) => e.waitUntil((async () => {
	for (const k of await caches.keys()) if (k.startsWith('rdbrew-app-') && k !== CACHE) await caches.delete(k);
	await self.clients.claim();
})()));

self.addEventListener('fetch', (e) => {
	const req = e.request;
	if (req.method !== 'GET') return;
	const url = new URL(req.url);
	const own = url.origin === self.location.origin;
	const fonts = url.hostname === 'fonts.googleapis.com' || url.hostname.endsWith('gstatic.com');
	if (!own && !fonts) return;
	e.respondWith((async () => {
		const cache = await caches.open(CACHE);
		const hit = await cache.match(req, {ignoreSearch: own});
		// saved copy straight away; refresh it in the background for next time
		const fresh = fetch(req).then((res) => { if (res.ok || res.type === 'opaque') cache.put(req, res.clone()); return res; }).catch(() => null);
		if (hit) return hit;
		const res = await fresh;
		if (res) return res;
		return (req.mode === 'navigate' && (await cache.match('./'))) || Response.error();
	})());
});
