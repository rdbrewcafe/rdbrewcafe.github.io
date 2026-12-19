import {test} from 'node:test';
import assert from 'node:assert/strict';
import {encodeSale, decodeSale, receiptLink, saleRef} from './receipt.js';

const sale = {
	id: '3f2a9c1e-8b7d-4e21-9a3c-5d6e7f8a9b0c',
	created_at: '2026-12-18T09:15:42.000Z',
	method: 'cash',
	total: 317,
	paid: 500,
	change: 183,
	spot: 'Sango ti Plaza, Laoag',
	items: [
		{code: 'SPL', name: 'Spanish Latte', price: 99, qty: 2, temp: 'iced', sweet: 50, addons: [{code: '+COF', name: 'Extra coffee', price: 20}]},
		{code: 'AMR', name: 'Americano', price: 99, qty: 1, temp: 'hot', sweet: 0},
	],
};

test('a sale survives the trip through the link', () => {
	const back = decodeSale(encodeSale(sale));
	assert.equal(back.id, sale.id);
	assert.equal(back.created_at, sale.created_at);
	assert.equal(back.method, 'cash');
	assert.equal(back.total, 317);
	assert.equal(back.paid, 500);
	assert.equal(back.change, 183);
	assert.equal(back.spot, sale.spot);
	assert.deepEqual(back.items, sale.items);
});

test('QR sales have no change', () => {
	const back = decodeSale(encodeSale({...sale, method: 'qr', paid: 317}));
	assert.equal(back.method, 'qr');
	assert.equal(back.change, 0);
});

test('names with ñ and ₱ work', () => {
	const s = {...sale, spot: 'Plaza ng Batac', items: [{code: 'OTHER', name: 'Piñacolada ₱', price: 50, qty: 1, temp: 'none', sweet: 100}]};
	assert.equal(decodeSale(encodeSale(s)).items[0].name, 'Piñacolada ₱');
});

test('a broken or edited link gives null, not a crash', () => {
	assert.equal(decodeSale(''), null);
	assert.equal(decodeSale('not-a-receipt'), null);
	assert.equal(decodeSale(encodeSale(sale).slice(0, 20)), null);
});

test('the link starts with # and stays small enough for a quick scan', () => {
	const link = receiptLink(sale);
	assert.ok(link.startsWith('https://rdbrewcafe.github.io/r/#'));
	assert.equal(decodeSale(link.split('#')[1]).total, 317);
	assert.ok(link.length < 450, `link is ${link.length} chars`);
});

test('short reference for the customer', () => {
	assert.equal(saleRef(sale.id), '3F2A9C1E');
});

test('a Senior / PWD cup keeps its discount, but not the name or ID', () => {
	const s = {...sale, total: 79, items: [{code: 'AMR', name: 'Americoco', price: 99, qty: 1, temp: 'iced', sweet: 100, disc: {kind: 'pwd', name: 'Juan', id_no: '123', amount: 20}}]};
	const link = encodeSale(s);
	assert.deepEqual(decodeSale(link).items[0].disc, {kind: 'pwd', amount: 20});
	assert.ok(!Buffer.from(link, 'base64url').toString().includes('Juan'));
});

test('a cookie line keeps its deal price', () => {
	const s = {...sale, total: 129, items: [{code: 'ACO', name: 'Americoco', price: 99, qty: 1, temp: 'iced', sweet: 100}, {code: 'CKE', name: 'Red Velvet Cookie', price: 35, qty: 1, temp: 'none', sweet: null, charge: 30, merienda: 1}]};
	const back = decodeSale(encodeSale(s));
	assert.equal(back.items[1].charge, 30);
	assert.equal(back.items[0].charge, undefined);
});
