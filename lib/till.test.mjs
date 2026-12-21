import {test} from 'node:test';
import assert from 'node:assert/strict';
import {manilaDay, orderTotal, orderCups, cashOptions, summarizeDay, report, reportCsv, addDays} from './till.js';

const line = (code, price, qty, temp = 'iced') => ({code, name: code, price, qty, temp, sweet: 100});

test('manilaDay uses Philippine time', () => {
	assert.equal(manilaDay(new Date('2026-12-18T15:30:00Z')), '2026-12-18'); // 11:30 PM Manila
	assert.equal(manilaDay(new Date('2026-12-18T16:30:00Z')), '2026-12-19'); // 12:30 AM Manila next day
});

test('addDays', () => {
	assert.equal(addDays('2026-12-31', 1), '2027-01-01');
	assert.equal(addDays('2026-12-18', -7), '2026-12-11');
});

test('order total and cups', () => {
	const o = [line('SPL', 99, 2), line('AMR', 99, 1, 'hot')];
	assert.equal(orderTotal(o), 297);
	assert.equal(orderCups(o), 3);
	assert.equal(orderTotal([]), 0);
});

test('other items count as sales but not as cups', () => {
	const o = [line('SPL', 99, 2), {code: 'OTHER', name: 'Bottled water', price: 25, qty: 3, temp: 'none', sweet: null}];
	assert.equal(orderTotal(o), 273);
	assert.equal(orderCups(o), 2);
});

test('report lists other items by their name', () => {
	const r = report([{day: '2026-12-18', created_at: '2026-12-18T10:15:00Z', spot: '', method: 'cash', total: 124, cups: 1, voided: false,
		items: [line('SPL', 99, 1), {code: 'OTHER', name: 'Bottled water', price: 25, qty: 1, temp: 'none', sweet: null}]}], []);
	assert.deepEqual(r.items.map(([k]) => k).sort(), ['Bottled water', 'SPL']);
});

test('cash options: exact first, then notes that cover the total', () => {
	assert.deepEqual(cashOptions(99), [99, 100, 200, 500, 1000]);
	assert.deepEqual(cashOptions(297), [297, 300, 500, 1000]);
	assert.deepEqual(cashOptions(100), [100, 200, 500, 1000]);
	assert.deepEqual(cashOptions(1200), [1200]);
});

test('summarizeDay: totals, expected cash, voids ignored', () => {
	const sales = [
		{method: 'cash', total: 198, cups: 2, voided: false},
		{method: 'qr', total: 99, cups: 1, voided: false},
		{method: 'cash', total: 99, cups: 1, voided: true},
	];
	const expenses = [
		{amount: 150, from_box: true, voided: false},
		{amount: 500, from_box: false, voided: false},
		{amount: 40, from_box: true, voided: true},
	];
	const s = summarizeDay(sales, expenses, 500);
	assert.equal(s.sales, 297);
	assert.equal(s.cups, 3);
	assert.equal(s.orders, 2);
	assert.equal(s.cash, 198);
	assert.equal(s.qr, 99);
	assert.equal(s.expenses, 650);
	assert.equal(s.net, -353);
	assert.equal(s.expectedCash, 500 + 198 - 150);
});

test('report: best sellers, hours, spots, days', () => {
	const sales = [
		{day: '2026-12-18', created_at: '2026-12-18T10:15:00Z', spot: 'Session Rd', method: 'cash', total: 198, cups: 2, voided: false, items: [line('SPL', 99, 2)]},
		{day: '2026-12-18', created_at: '2026-12-18T11:05:00Z', spot: 'Session Rd', method: 'qr', total: 99, cups: 1, voided: false, items: [line('AMR', 99, 1)]},
		{day: '2026-12-19', created_at: '2026-12-19T10:40:00Z', spot: 'Burnham', method: 'cash', total: 99, cups: 1, voided: false, items: [line('SPL', 99, 1)]},
		{day: '2026-12-19', created_at: '2026-12-19T10:50:00Z', spot: 'Burnham', method: 'cash', total: 99, cups: 1, voided: true, items: [line('CAP', 99, 1)]},
	];
	const expenses = [{day: '2026-12-18', amount: 100, voided: false}];
	const r = report(sales, expenses);
	assert.equal(r.sales, 396);
	assert.equal(r.cups, 4);
	assert.equal(r.expenses, 100);
	assert.equal(r.cash, 297);
	assert.equal(r.qr, 99);
	assert.equal(r.profit, 296);
	assert.deepEqual(r.items[0], ['SPL', 3]);
	assert.deepEqual(r.hours.find(([h]) => h === '6 PM'), ['6 PM', 3]); // 10:xx UTC = 6 PM Manila
	assert.deepEqual(r.spots[0], ['Session Rd', 297]);
	assert.deepEqual(r.days.map((d) => [d.day, d.sales, d.cups]), [['2026-12-19', 99, 1], ['2026-12-18', 297, 3]]);
});

import {unitPrice, toggleAddon, readBackLine, cupLines, needsTemp} from './till.js';

const CAR = {code: '+CAR', name: 'Extra caramel', price: 15};
const OAT = {code: 'OAT', name: 'Oat milk', price: 25, milk: true};
const NFAT = {code: 'NFAT', name: 'Nonfat milk', price: 0, milk: true};
const water = {code: 'OTHER', name: 'Bottled water', price: 25, qty: 1, temp: 'none', sweet: null};

test('unitPrice and orderTotal include add-ons', () => {
	const l = {...line('LAT', 99, 2), addons: [CAR, OAT]};
	assert.equal(unitPrice(l), 139);
	assert.equal(orderTotal([l, line('ACO', 99, 1)]), 377);
});

test('toggleAddon: on, off, only one milk', () => {
	let a = toggleAddon(undefined, CAR);
	assert.deepEqual(a.map((x) => x.code), ['+CAR']);
	a = toggleAddon(toggleAddon(a, OAT), NFAT);
	assert.deepEqual(a.map((x) => x.code), ['+CAR', 'NFAT']);
	assert.deepEqual(toggleAddon(a, CAR).map((x) => x.code), ['NFAT']);
});

test('readBackLine always says iced or hot, leaves out 100% sweet', () => {
	assert.equal(readBackLine({...line('ACO', 99, 2), name: 'Americoco'}), '2 Americoco, iced');
	assert.equal(readBackLine({...line('LAT', 99, 1, 'hot'), name: 'Cafe Latte', sweet: 50, addons: [OAT, CAR]}), '1 Cafe Latte, hot, 50% sweet, oat milk, extra caramel');
	assert.equal(readBackLine(water), '1 Bottled water');
});

test('cupLines: one per cup, name first, defaults left out, other items skipped', () => {
	const order = [line('ACO', 99, 2), {...line('LAT', 99, 1, 'hot'), sweet: 50, addons: [OAT, CAR]}, water];
	assert.deepEqual(cupLines(order, ' maria '), ['MARIA · ACO', 'MARIA · ACO', 'MARIA · LAT · HOT · 50% · OAT · +CAR']);
	assert.deepEqual(cupLines(order.slice(0, 1), ''), ['ACO', 'ACO']);
});

test('report counts add-ons by name', () => {
	const sale = {total: 0, cups: 3, method: 'cash', day: '2026-12-18', created_at: '2026-12-18T10:00:00Z', spot: 'X', items: [{...line('LAT', 99, 2), addons: [OAT]}, line('ACO', 99, 1)]};
	assert.deepEqual(report([sale], []).addons, [['Oat milk', 2]]);
});

test('needsTemp: cups still waiting for iced or hot', () => {
	const order = [line('SPL', 99, 1, null), line('ACO', 99, 1), water];
	assert.deepEqual(needsTemp(order).map((l) => l.code), ['SPL']);
	assert.deepEqual(needsTemp(order.slice(1)), []);
});

test('senior / PWD: 20% off one cup, add-ons included, rounded to the peso', async () => {
	const {discount, lineTotal, discountLog, readBackLine} = await import('./till.js');
	const amr = {...line('AMR', 99, 1), name: 'Americoco', disc: {kind: 'senior', name: 'Juan', id_no: '123'}};
	assert.equal(discount(amr), 20);
	assert.equal(lineTotal(amr), 79);
	const oat = {...line('LAT', 99, 1), addons: [{code: 'OAT', name: 'Oat milk', price: 25}], disc: {kind: 'pwd', name: 'Ana', id_no: '9'}};
	assert.equal(discount(oat), 25); // 124 × 20% = 24.8
	assert.equal(orderTotal([amr, oat, line('SPL', 99, 2)]), 79 + 99 + 198);
	// a discounted line that grew to 2 cups: still one cup off
	assert.equal(lineTotal({...amr, qty: 2}), 178);
	// the amount saved with the sale wins over a recount
	assert.equal(discount({...amr, disc: {...amr.disc, amount: 19}}), 19);
	assert.match(readBackLine(amr), /Senior 20% off$/);
	const log = discountLog([
		{day: '2026-12-18', created_at: '2026-12-18T09:00:00Z', voided: false, items: [{...amr, disc: {...amr.disc, amount: 20}}, line('SPL', 99, 1)]},
		{day: '2026-12-18', created_at: '2026-12-18T08:00:00Z', voided: true, items: [oat]},
	]);
	assert.deepEqual(log, [{day: '2026-12-18', created_at: '2026-12-18T09:00:00Z', kind: 'senior', name: 'Juan', id_no: '123', item: 'Americoco', gross: 99, discount: 20}]);
	assert.equal(report([{day: '2026-12-18', created_at: '2026-12-18T09:00:00Z', method: 'cash', total: 79, cups: 1, voided: false, items: [amr]}], []).discounts, 20);
});

test('1 shot is said back and written on the cup; full coffee is left out', async () => {
	const {readBackLine, cupLines} = await import('./till.js');
	const one = {...line('LAT', 99, 1, 'hot'), name: 'Cafe Latte', shot: 'one', sweet: 50};
	assert.equal(readBackLine(one), '1 Cafe Latte, hot, 1 shot, 50% sweet');
	assert.deepEqual(cupLines([one], 'ana'), ['ANA · LAT · HOT · 1 SHOT · 50%']);
	assert.equal(readBackLine({...one, shot: null}), '1 Cafe Latte, hot, 50% sweet');
});

test('reportCsv: sales and expenses oldest first, voided left out, commas quoted', () => {
	const sales = [
		{day: '2026-12-18', created_at: '2026-12-18T09:10:00Z', spot: 'Piddig, sango ti Double K', method: 'qr', cups: 1, total: 99, items: [line('AMR', 99, 1)], voided: false},
		{day: '2026-12-18', created_at: '2026-12-18T08:05:00Z', spot: '', method: 'cash', cups: 2, total: 198, items: [line('SPL', 99, 2, 'hot')], voided: false},
		{day: '2026-12-18', created_at: '2026-12-18T08:30:00Z', spot: '', method: 'cash', cups: 1, total: 99, items: [], voided: true},
	];
	const expenses = [{day: '2026-12-18', created_at: '2026-12-18T08:20:00Z', category: 'ice', note: 'tube ice', amount: 50, from_box: true, voided: false}];
	const csv = reportCsv(sales, expenses).split('\n');
	assert.equal(csv.length, 4);
	assert.equal(csv[0], 'Date,Time,Type,Spot,Paid with,What,Cups,Amount');
	assert.equal(csv[1], '2026-12-18,4:05 PM,Sale,,Cash,"2 SPL, hot",2,198');
	assert.equal(csv[2], '2026-12-18,4:20 PM,Expense,,Cash box,ice: tube ice,,-50');
	assert.equal(csv[3], '2026-12-18,5:10 PM,Sale,"Piddig, sango ti Double K",QR,"1 AMR, iced",1,99');
});

test('cookies: ₱35, 3 for ₱99; Merienda (when on) pairs a drink + cookie for ₱129, cheapest mix wins', async () => {
	const {cookieDeal, priceCookies, COOKIE, COOKIES, readBackLine} = await import('./till.js');
	const ck = (qty, c = COOKIES[0]) => ({code: c.code, name: c.name, price: 35, qty, temp: 'none', sweet: null});
	assert.deepEqual(cookieDeal([ck(1)]), {charge: 35, merienda: 0});
	assert.deepEqual(cookieDeal([ck(3)]), {charge: 99, merienda: 0});
	assert.deepEqual(cookieDeal([ck(4)]), {charge: 134, merienda: 0});
	// Merienda is off: a drink doesn't change the cookie price
	assert.deepEqual(cookieDeal([line('ACO', 99, 1), ck(1)]), {charge: 35, merienda: 0});
	const o = priceCookies([line('ACO', 99, 1), ck(1)]);
	assert.equal(orderTotal(o), 134);
	assert.equal(orderCups(o), 1);
	assert.equal(readBackLine(o[1]), '1 Red Velvet Cookie');
	// switched on
	const on = {...COOKIE, merienda: 30};
	assert.deepEqual(cookieDeal([line('ACO', 99, 1), ck(1)], on), {charge: 30, merienda: 1});
	assert.deepEqual(cookieDeal([line('ACO', 99, 2), ck(2)], on), {charge: 60, merienda: 2});
	assert.deepEqual(cookieDeal([line('ACO', 99, 1), ck(3)], on), {charge: 99, merienda: 0}); // 3 for ₱99 beats ₱30 + ₱70
	assert.deepEqual(cookieDeal([{...line('ACO', 99, 1), disc: {kind: 'senior'}}, ck(1)], on), {charge: 35, merienda: 0});
	// flavours mix: 2 red velvet + 1 chocolate = ₱99, split ₱66 + ₱33; a 4th cookie is ₱35
	const mix = priceCookies([ck(2), ck(2, COOKIES[1])]);
	assert.deepEqual(mix.map((l) => l.charge), [66, 68]);
	assert.equal(orderTotal(mix), 134);
	assert.equal(orderTotal(priceCookies([ck(1), ck(2, COOKIES[1])])), 99);
	// Merienda on: line charges still add up to the deal
	const both = priceCookies([line('ACO', 99, 1), ck(1), ck(3, COOKIES[1])], on);
	assert.equal(both[1].charge + both[2].charge, cookieDeal(both, on).charge);
});
