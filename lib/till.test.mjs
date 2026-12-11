import {test} from 'node:test';
import assert from 'node:assert/strict';
import {manilaDay, orderTotal, orderCups, cashOptions, summarizeDay, report, addDays} from './till.js';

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
