// Keeps the rd.brew app on the phone so it opens without signal.
// Our own files: try the network first (so updates show at once); use the saved copy if offline or slower than 2.5 s.
// CDN libraries and fonts (pinned versions, never change): saved copy first.
// Database calls (supabase.co) are never touched here; sales wait in the app's own outbox instead.
const CACHE = 'rdbrew-app-v1';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil((async () => {
	for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
	await self.clients.claim();
})()));

async function networkFirst(req) {
	const cache = await caches.open(CACHE);
	const net = fetch(req).then((res) => { if (res.ok) cache.put(req, res.clone()); return res; });
	const slow = new Promise((resolve) => setTimeout(resolve, 2500));
	try {
		const first = await Promise.race([net, slow]);
		if (first) return first;
		return (await cache.match(req)) || (await net);
	} catch {
		return (await cache.match(req)) || (req.mode === 'navigate' ? await cache.match('./') : undefined) || Response.error();
	}
}

async function cacheFirst(req) {
	const cache = await caches.open(CACHE);
	const hit = await cache.match(req);
	if (hit) return hit;
	const res = await fetch(req);
	if (res.ok || res.type === 'opaque') cache.put(req, res.clone());
	return res;
}

self.addEventListener('fetch', (e) => {
	const req = e.request;
	if (req.method !== 'GET') return;
	const url = new URL(req.url);
	if (url.origin === self.location.origin) e.respondWith(networkFirst(req));
	else if (url.hostname === 'cdn.jsdelivr.net' || url.hostname.endsWith('gstatic.com') || url.hostname === 'fonts.googleapis.com') e.respondWith(cacheFirst(req));
});
