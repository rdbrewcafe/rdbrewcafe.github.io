// A tiny Supabase client: the few calls rd.brew uses, straight to the REST API with fetch.
// Replaces @supabase/supabase-js, which pulls ~10 files from a CDN on every cold start.
// Same shape as supabase-js for what we use: from(t).select/eq/neq/gte/lte/order/limit/single/maybeSingle,
// update/insert/upsert/delete (+ .select() to get rows back), and auth.getSession/signInWithPassword/signOut/updateUser.

const SESSION_KEY = 'rdbrew:session';

export function createClient(url, key) {
	const store = {
		get() { try { return JSON.parse(localStorage.getItem(SESSION_KEY) || 'null'); } catch { return null; } },
		set(s) { try { s ? localStorage.setItem(SESSION_KEY, JSON.stringify(s)) : localStorage.removeItem(SESSION_KEY); } catch {} },
	};
	const errOf = async (res) => {
		let body = {};
		try { body = await res.json(); } catch {}
		return {message: body.error_description || body.msg || body.message || body.error || `HTTP ${res.status}`, status: res.status, code: body.code};
	};
	const keep = (data) => {
		const s = {
			access_token: data.access_token,
			refresh_token: data.refresh_token,
			expires_at: data.expires_at || Math.floor(Date.now() / 1000) + (data.expires_in || 3600),
			user: data.user,
		};
		store.set(s);
		return s;
	};

	let refreshing = null;
	async function session() {
		const s = store.get();
		if (!s) return null;
		if (s.expires_at - 60 > Date.now() / 1000) return s;
		if (!refreshing) {
			refreshing = (async () => {
				try {
					const res = await fetch(`${url}/auth/v1/token?grant_type=refresh_token`, {
						method: 'POST', headers: {apikey: key, 'Content-Type': 'application/json'}, body: JSON.stringify({refresh_token: s.refresh_token}),
					});
					if (res.ok) return keep(await res.json());
					if (res.status === 400 || res.status === 401) store.set(null); // refresh token no longer valid: log in again
					return null;
				} catch {
					return s; // offline: keep the old one; requests will wait in the outbox
				} finally {
					refreshing = null;
				}
			})();
		}
		return refreshing;
	}

	async function headers(extra = {}) {
		const s = await session();
		return {apikey: key, ...(s ? {Authorization: `Bearer ${s.access_token}`} : {}), ...extra};
	}

	class Query {
		constructor(table) {
			this.table = table;
			this.params = new URLSearchParams();
			this.method = 'GET';
			this.body = undefined;
			this.wantRows = true;
			this.one = 0; // 1 = single (error if none), 2 = maybeSingle
			this.prefer = [];
		}
		select(cols = '*') { this.params.set('select', cols); if (this.method !== 'GET') this.prefer.push('return=representation'); this.wantRows = true; return this; }
		filter(col, op, v) { this.params.append(col, `${op}.${v}`); return this; }
		eq(c, v) { return this.filter(c, 'eq', v); }
		neq(c, v) { return this.filter(c, 'neq', v); }
		gte(c, v) { return this.filter(c, 'gte', v); }
		lte(c, v) { return this.filter(c, 'lte', v); }
		order(col, {ascending = true} = {}) {
			const prev = this.params.get('order');
			this.params.set('order', `${prev ? `${prev},` : ''}${col}.${ascending ? 'asc' : 'desc'}`);
			return this;
		}
		limit(n) { this.params.set('limit', String(n)); return this; }
		single() { this.one = 1; return this; }
		maybeSingle() { this.one = 2; return this; }
		update(v) { this.method = 'PATCH'; this.body = v; this.wantRows = false; return this; }
		insert(v) { this.method = 'POST'; this.body = v; this.wantRows = false; return this; }
		upsert(v) { this.method = 'POST'; this.body = v; this.wantRows = false; this.prefer.push('resolution=merge-duplicates'); return this; }
		delete() { this.method = 'DELETE'; this.wantRows = false; return this; }
		then(resolve, reject) { return this.run().then(resolve, reject); }
		async run() {
			if (this.method === 'GET' && !this.params.has('select')) this.params.set('select', '*');
			const prefer = [...this.prefer];
			if (this.method !== 'GET' && !this.wantRows && !prefer.some((p) => p.startsWith('return='))) prefer.push('return=minimal');
			try {
				const res = await fetch(`${url}/rest/v1/${this.table}?${this.params}`, {
					method: this.method,
					headers: await headers({'Content-Type': 'application/json', ...(prefer.length ? {Prefer: prefer.join(',')} : {})}),
					body: this.body === undefined ? undefined : JSON.stringify(this.body),
				});
				if (!res.ok) return {data: null, error: await errOf(res)};
				if (!this.wantRows || res.status === 204) return {data: null, error: null};
				const rows = await res.json();
				if (!this.one) return {data: rows, error: null};
				const row = Array.isArray(rows) ? rows[0] ?? null : rows;
				if (this.one === 1 && !row) return {data: null, error: {message: 'Not found'}};
				return {data: row, error: null};
			} catch (e) {
				return {data: null, error: {message: navigator.onLine ? 'No connection to the database' : 'No signal'}};
			}
		}
	}

	// private file storage (photos): upload, and a short-lived link to view
	const storage = {
		from: (bucket) => ({
			async upload(path, blob, {contentType = 'image/jpeg', upsert = true} = {}) {
				try {
					const res = await fetch(`${url}/storage/v1/object/${bucket}/${path}`, {
						method: 'POST', headers: await headers({'Content-Type': contentType, 'x-upsert': String(upsert)}), body: blob,
					});
					if (!res.ok) return {data: null, error: await errOf(res)};
					return {data: {path}, error: null};
				} catch {
					return {data: null, error: {message: 'No signal'}};
				}
			},
			async remove(paths) {
				try {
					const res = await fetch(`${url}/storage/v1/object/${bucket}`, {
						method: 'DELETE', headers: await headers({'Content-Type': 'application/json'}), body: JSON.stringify({prefixes: paths}),
					});
					if (!res.ok) return {data: null, error: await errOf(res)};
					return {data: await res.json(), error: null};
				} catch {
					return {data: null, error: {message: 'No signal'}};
				}
			},
			async createSignedUrl(path, expiresIn = 3600) {
				try {
					const res = await fetch(`${url}/storage/v1/object/sign/${bucket}/${path}`, {
						method: 'POST', headers: await headers({'Content-Type': 'application/json'}), body: JSON.stringify({expiresIn}),
					});
					if (!res.ok) return {data: null, error: await errOf(res)};
					const j = await res.json();
					return {data: {signedUrl: `${url}/storage/v1${j.signedURL || j.signedUrl}`}, error: null};
				} catch {
					return {data: null, error: {message: 'No signal'}};
				}
			},
		}),
	};

	return {
		storage,
		from: (table) => new Query(table),
		auth: {
			async getSession() { return {data: {session: await session()}, error: null}; },
			async signInWithPassword({email, password}) {
				try {
					const res = await fetch(`${url}/auth/v1/token?grant_type=password`, {
						method: 'POST', headers: {apikey: key, 'Content-Type': 'application/json'}, body: JSON.stringify({email, password}),
					});
					if (!res.ok) return {data: {session: null}, error: await errOf(res)};
					return {data: {session: keep(await res.json())}, error: null};
				} catch {
					return {data: {session: null}, error: {message: 'No signal. Try again when you have internet.'}};
				}
			},
			async signOut() {
				const s = store.get();
				store.set(null);
				if (s) fetch(`${url}/auth/v1/logout`, {method: 'POST', headers: {apikey: key, Authorization: `Bearer ${s.access_token}`}}).catch(() => {});
				return {error: null};
			},
			async updateUser(attrs) {
				try {
					const res = await fetch(`${url}/auth/v1/user`, {method: 'PUT', headers: await headers({'Content-Type': 'application/json'}), body: JSON.stringify(attrs)});
					if (!res.ok) return {data: null, error: await errOf(res)};
					return {data: await res.json(), error: null};
				} catch {
					return {data: null, error: {message: 'No signal'}};
				}
			},
		},
	};
}
