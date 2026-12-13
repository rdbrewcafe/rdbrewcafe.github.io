import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DEFAULT_MENU, visibleItems, todayView, timeAgo, safeUrl, addonItems} from './data.js';

test('defaults match the printed menu', () => {
	assert.equal(DEFAULT_MENU.length, 8);
	assert.deepEqual(DEFAULT_MENU.map((d) => d.code), ['CML', 'AMR', 'ORA', 'ACO', 'LAT', 'SPL', 'MOC', 'CAP']);
	assert.ok(DEFAULT_MENU.every((d) => d.price === 99));
	assert.deepEqual(DEFAULT_MENU.filter((d) => !d.hot).map((d) => d.code), ['ORA', 'ACO']);
});

test('visibleItems hides hidden items, sorts, fills missing layers', () => {
	const rows = [
		{code: 'B', name: 'b', category: 'drink', visible: true, sort_order: 2, layers: null},
		{code: 'A', name: 'a', category: 'drink', visible: true, sort_order: 1, layers: [['milk', 1, 'X']]},
		{code: 'H', name: 'h', category: 'drink', visible: false, sort_order: 0},
		{code: 'P', name: 'p', category: 'pastry', visible: true, sort_order: 0},
	];
	const out = visibleItems(rows, 'drink');
	assert.deepEqual(out.map((d) => d.code), ['A', 'B']);
	assert.ok(Array.isArray(out[1].layers) && out[1].layers.length > 0);
});

test('todayView: open with spot, hours and map', () => {
	const v = todayView({state: 'open', spot: 'Petron, Session Rd', hours: '5–10 PM', map_url: 'https://maps.app.goo.gl/x', note: '', updated_at: '2026-12-18T09:00:00Z'}, new Date('2026-12-18T09:05:00Z'));
	assert.equal(v.tone, 'open');
	assert.equal(v.title, 'Open na');
	assert.deepEqual(v.lines, ['Petron, Session Rd', '5–10 PM']);
	assert.equal(v.mapUrl, 'https://maps.app.goo.gl/x');
	assert.equal(v.updated, '5 min ago');
});

test('todayView: sold out, closed, unknown', () => {
	assert.equal(todayView({state: 'sold_out', note: 'Back tomorrow'}).title, 'Ubos na po!');
	assert.deepEqual(todayView({state: 'sold_out', note: 'Back tomorrow'}).lines, ['Back tomorrow']);
	assert.equal(todayView({state: 'closed', note: ''}).title, 'No selling today');
	const u = todayView(null);
	assert.equal(u.tone, 'unknown');
	assert.match(u.lines[0], /@rd\.brewcafe/);
});

test('timeAgo', () => {
	const now = new Date('2026-12-18T12:00:00Z');
	assert.equal(timeAgo('2026-12-18T11:59:40Z', now), 'just now');
	assert.equal(timeAgo('2026-12-18T10:00:00Z', now), '2 h ago');
	assert.equal(timeAgo('2026-12-10T10:00:00Z', now), 'Dec 10');
	assert.equal(timeAgo('', now), '');
});

test('safeUrl allows only http(s)', () => {
	assert.equal(safeUrl('https://x.com'), 'https://x.com');
	assert.equal(safeUrl('javascript:alert(1)'), '');
	assert.equal(safeUrl(''), '');
});

test('addonItems: add-ons and milks only, hidden and sold out left out, milk flagged', () => {
	const rows = [
		{category: 'drink', code: 'ACO', name: 'Americoco', price: 99, sort_order: 1},
		{category: 'milk', code: 'OAT', name: 'Oat milk', price: 25, sort_order: 105},
		{category: 'addon', code: '+CAR', name: 'Extra caramel', price: 15, sort_order: 102},
		{category: 'milk', code: 'NFAT', name: 'Nonfat milk', price: 0, sort_order: 106, visible: false},
		{category: 'addon', code: '+CHO', name: 'Extra chocolate', price: 15, sort_order: 103, available: false},
	];
	assert.deepEqual(addonItems(rows), [{code: '+CAR', name: 'Extra caramel', price: 15}, {code: 'OAT', name: 'Oat milk', price: 25, milk: true}]);
});
