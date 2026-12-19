// rd.brew app: login, the six tabs, and keeping the open screen fresh.
import {h, $, supabase, connected, state, bus, loadAll, loadMenu, loadStatus, loadToday, loadStock, pendingCount, flush, lowStock, hydrate, toast, waitingCount} from './core.js';
import {ADMIN_EMAIL} from '../lib/data.js';
import {renderSell, renderDock} from './sell.js';
import {renderOrders} from './orders.js';
import {renderToday} from './today.js';
import {renderMoney} from './money.js';
import {renderMenu} from './menu.js';
import {renderMore, setMorePage} from './more.js';
import {uploadPending, cleanOldProofs} from './photos.js';

const VIEWS = {sell: renderSell, orders: renderOrders, today: renderToday, money: renderMoney, menu: renderMenu, more: renderMore};
let current = 'sell';

function go(name) {
	if (name.startsWith('more:')) { setMorePage(name.slice(5)); name = 'more'; } else if (name === 'more') setMorePage('');
	current = name;
	document.querySelectorAll('.tabbar button').forEach((b) => b.setAttribute('aria-current', String(b.dataset.view === name)));
	document.body.dataset.view = name;
	VIEWS[name]($('#view'));
	if (name !== 'sell') $('#dock').hidden = true; else renderDock();
	window.scrollTo(0, 0);
	try { sessionStorage.setItem('rdbrew:tab', name); } catch {}
}
document.addEventListener('go', (e) => go(e.detail));
document.addEventListener('reload-menu', () => loadMenu());

// re-draw the open screen when its data changes, but never while someone is typing in it or a sheet is open
const NEEDS = {menu: ['sell', 'menu'], status: ['sell', 'today'], money: ['money', 'orders'], orders: ['orders', 'sell'], stock: ['sell', 'more'], schedule: ['today', 'more'], spots: ['today']};
bus.addEventListener('change', (e) => {
	const what = e.detail;
	if (['status', 'sync', 'stock', 'money', 'orders'].includes(what)) renderTop();
	if (!(NEEDS[what] || []).includes(current)) return;
	const typing = document.activeElement?.closest?.('#view') && /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName);
	if (typing || !$('#sheet').hidden) return;
	VIEWS[current]($('#view'));
});

function renderTop() {
	const st = state.status;
	const pill = $('#status-pill');
	pill.textContent = '';
	const label = !st ? '…' : st.state === 'open' ? 'Open na' : st.state === 'sold_out' ? 'Ubos na' : 'Closed';
	pill.dataset.state = st?.state || '';
	pill.append(h('i', {'aria-hidden': 'true'}), h('b', {}, label));
	if (st?.state === 'open' && st.spot) pill.append(h('span', {}, st.spot));
	const n = pendingCount();
	const sync = $('#sync');
	sync.textContent = n ? `${n} waiting` : navigator.onLine ? '' : 'Offline';
	sync.hidden = !sync.textContent;
	const low = lowStock().length;
	const more = document.querySelector('.tabbar [data-view="more"] em');
	more.hidden = !low;
	more.textContent = String(low);
	const wait = waitingCount();
	const ord = document.querySelector('.tabbar [data-view="orders"] em');
	ord.hidden = !wait;
	ord.textContent = String(wait);
}

// Orders screen open (often on the partner's phone): check for new orders every few seconds
setInterval(() => {
	if (current === 'orders' && document.visibilityState === 'visible' && navigator.onLine && document.body.classList.contains('in')) loadToday();
}, 6000);
// and keep the "3 min" on each card ticking even without signal
setInterval(() => { if (current === 'orders' && $('#sheet').hidden) renderOrders($('#view')); }, 30000);
window.addEventListener('online', renderTop);
window.addEventListener('offline', renderTop);

// ---------- login ----------
function showLogin(msg = '') {
	document.body.classList.remove('in');
	$('#login').hidden = false;
	$('#login-msg').textContent = msg;
	$('#not-connected').hidden = connected;
	$('#login-btn').disabled = !connected;
}
async function enter(session) {
	if ((session.user.email || '').toLowerCase() !== ADMIN_EMAIL) {
		await supabase.auth.signOut();
		return showLogin('This account can’t edit rd.brew.');
	}
	$('#login').hidden = true;
	document.body.classList.add('in');
	let start = 'sell';
	try { start = sessionStorage.getItem('rdbrew:tab') || 'sell'; } catch {}
	hydrate();          // last data from this phone: the screen is ready at once
	renderTop();
	go(start);
	await loadAll();    // then fresh data from the database
	renderTop();
	cleanOldProofs();   // once a day: QR proof photos older than 90 days
}
$('#login-form').addEventListener('submit', async (e) => {
	e.preventDefault();
	$('#login-msg').textContent = '';
	$('#login-btn').disabled = true;
	const {data, error} = await supabase.auth.signInWithPassword({email: $('#login-email').value.trim(), password: $('#login-password').value});
	$('#login-btn').disabled = false;
	if (error) return void ($('#login-msg').textContent = /invalid/i.test(error.message) ? 'Wrong email or password.' : `Couldn’t log in: ${error.message}`);
	$('#login-password').value = '';
	enter(data.session);
});

// ---------- nav ----------
document.querySelectorAll('.tabbar button').forEach((b) => b.addEventListener('click', () => go(b.dataset.view)));
$('#status-pill').addEventListener('click', () => go('today'));

// fresh data whenever the phone comes back to the app
document.addEventListener('visibilitychange', () => {
	if (document.visibilityState !== 'visible' || !document.body.classList.contains('in')) return;
	Promise.all([loadStatus(), loadMenu(), loadToday(), loadStock()]).then(renderTop);
	flush();
	uploadPending();
	cleanOldProofs();
});

// offline: keep the app itself on the phone so it opens at the car without signal
if ('serviceWorker' in navigator) {
	const hadController = Boolean(navigator.serviceWorker.controller);
	navigator.serviceWorker.register('sw.js').catch(() => {});
	// a new version was published: offer it, never reload by surprise in the middle of an order
	navigator.serviceWorker.addEventListener('controllerchange', () => {
		if (hadController) toast('New version of the app is ready', {action: 'Reload', onAction: () => location.reload(), ms: 15000});
	});
}

// ---------- boot ----------
if (!connected) showLogin();
else {
	const {data} = await supabase.auth.getSession();
	if (data.session) enter(data.session); else showLogin();
}
