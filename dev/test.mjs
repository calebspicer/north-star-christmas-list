// node --test dev/test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { createBackend, testPassword } from './gas-shim.mjs';

const ADULTS = ['pat', 'chris', 'jordan', 'taylor', 'morgan', 'sam'];

function client(backend) {
  return (me, action, payload = {}) => backend.api({ action, me, code: testPassword, ...payload });
}
function ok(res) {
  assert.equal(res.ok, true, res.error);
  return res.data;
}
function fails(res, pattern) {
  assert.equal(res.ok, false, 'expected an error');
  assert.match(res.error, pattern);
}

test('load returns the family without items until someone is picked', () => {
  const as = client(createBackend());
  const d = ok(as('', 'load'));
  assert.equal(d.people.length, 12);
  assert.deepEqual(d.households.map(h => h.name), ['Pat & Chris', 'Jordan & Taylor', 'Morgan & Sam']);
  assert.deepEqual(d.households[2].members, ['morgan', 'sam', 'quinn', 'reese', 'drew']);
  assert.equal(d.me, '');
  assert.deepEqual(d.items, []);
  assert.equal(d.season, String(new Date().getFullYear()));

  const unknown = ok(as('santa', 'load'));
  assert.equal(unknown.me, '');
  const known = ok(as('morgan', 'load'));
  assert.equal(known.me, 'morgan');
  assert.deepEqual(known.exchange, { drawn: false, drawnAt: 0, recipient: '' });
});

test('edit rights: your own list and your kids, nobody else', () => {
  const as = client(createBackend());
  ok(as('morgan', 'addItem', { owner: 'morgan', title: 'Watch strap' }));
  ok(as('morgan', 'addItem', { owner: 'quinn', title: 'Drum sticks' }));
  ok(as('sam', 'addItem', { owner: 'drew', title: 'Lego' }));
  ok(as('quinn', 'addItem', { owner: 'quinn', title: 'Skateboard' }));
  ok(as('taylor', 'addItem', { owner: 'riley', title: 'Books' }));
  fails(as('sam', 'addItem', { owner: 'riley', title: 'x' }), /only add/);
  fails(as('sam', 'addItem', { owner: 'morgan', title: 'x' }), /only add/);
  fails(as('quinn', 'addItem', { owner: 'morgan', title: 'x' }), /only add/);
  fails(as('quinn', 'addItem', { owner: 'reese', title: 'x' }), /only add/);
  fails(as('pat', 'addItem', { owner: 'quinn', title: 'x' }), /only add/);
  fails(as('morgan', 'addItem', { owner: 'morgan', title: '   ' }), /name/);
  fails(as('', 'addItem', { owner: 'morgan', title: 'x' }), /UNKNOWN_PERSON/);

  const quinn = ok(as('quinn', 'load')).items.filter(i => i.owner === 'quinn');
  const drums = quinn.find(i => i.title === 'Drum sticks');
  fails(as('quinn', 'updateItem', { id: ok(as('morgan', 'load')).items.find(i => i.owner === 'morgan').id, title: 'hack' }), /only edit/);
  const updated = ok(as('sam', 'updateItem', { id: drums.id, title: 'Vic Firth 5A', top: true }));
  assert.equal(updated.title, 'Vic Firth 5A');
  assert.equal(updated.top, true);
});

test('admins can add to and edit every list, nobody else gains that', () => {
  const as = client(createBackend());
  assert.equal(ok(as('morgan', 'load')).admin, true);
  assert.equal(ok(as('sam', 'load')).admin, false);
  assert.equal(ok(as('', 'load')).admin, false);
  const forRiley = ok(as('morgan', 'addItem', { owner: 'riley', title: 'Ice skates' }));
  const forChris = ok(as('morgan', 'addItem', { owner: 'chris', title: 'Gardening gloves' }));
  assert.equal(ok(as('morgan', 'updateItem', { id: forChris.id, title: 'Gardening gloves, medium' })).title, 'Gardening gloves, medium');
  ok(as('morgan', 'deleteItem', { id: forRiley.id }));
  fails(as('taylor', 'updateItem', { id: forChris.id, title: 'x' }), /only edit/);
  // Admin rights don't reveal claims on the admin's own list.
  const mine = ok(as('morgan', 'addItem', { owner: 'morgan', title: 'Book' }));
  ok(as('chris', 'claim', { id: mine.id }));
  assert.equal('claimedBy' in ok(as('morgan', 'load')).items.find(i => i.id === mine.id), false);
});

test('claims: hidden from the owner, visible to everyone else, one claimer at a time', () => {
  const as = client(createBackend());
  const item = ok(as('morgan', 'addItem', { owner: 'morgan', title: 'Selvedge denim', price: '$180' }));
  assert.equal('claimedBy' in item, false);

  fails(as('morgan', 'claim', { id: item.id }), /your own list/);
  const claimed = ok(as('chris', 'claim', { id: item.id }));
  assert.equal(claimed.claimedBy, 'chris');

  const asOwner = ok(as('morgan', 'load')).items.find(i => i.id === item.id);
  assert.equal('claimedBy' in asOwner, false, 'owner must not see who claimed');
  assert.equal(ok(as('sam', 'load')).items.find(i => i.id === item.id).claimedBy, 'chris');

  fails(as('taylor', 'claim', { id: item.id }), /already has/);
  fails(as('taylor', 'unclaim', { id: item.id }), /isn't yours/);
  ok(as('chris', 'claim', { id: item.id })); // claiming twice is harmless
  ok(as('chris', 'unclaim', { id: item.id }));
  assert.equal(ok(as('taylor', 'claim', { id: item.id })).claimedBy, 'taylor');
});

test('kid lists: parents see claims, the kid does not', () => {
  const as = client(createBackend());
  const item = ok(as('morgan', 'addItem', { owner: 'reese', title: 'Art set' }));
  ok(as('pat', 'claim', { id: item.id }));
  assert.equal(ok(as('morgan', 'load')).items.find(i => i.id === item.id).claimedBy, 'pat');
  assert.equal('claimedBy' in ok(as('reese', 'load')).items.find(i => i.id === item.id), false);
});

test('values survive as typed and links are normalized', () => {
  const as = client(createBackend());
  const item = ok(as('morgan', 'addItem', { owner: 'morgan', title: '3/4', price: '40', notes: 'Size M\n  black', link: 'www.example.com/item?id=1' }));
  assert.equal(item.title, '3/4');
  assert.equal(item.price, '40');
  assert.equal(item.notes, 'Size M black');
  assert.equal(item.link, 'https://www.example.com/item?id=1');
  assert.equal(ok(as('morgan', 'updateItem', { id: item.id, title: 'x', link: 'http://a.co/b' })).link, 'http://a.co/b');
  fails(as('morgan', 'addItem', { owner: 'morgan', title: 'x', link: 'size medium' }), /link/);
  fails(as('morgan', 'addItem', { owner: 'morgan', title: 'x', link: 'javascript:alert(1)' }), /link/);
  const long = ok(as('morgan', 'addItem', { owner: 'morgan', title: 'y'.repeat(500) }));
  assert.equal(long.title.length, 140);
});

test('delete hides the item for everyone', () => {
  const as = client(createBackend());
  const item = ok(as('jordan', 'addItem', { owner: 'casey', title: 'Bike' }));
  fails(as('sam', 'deleteItem', { id: item.id }), /only remove/);
  ok(as('taylor', 'deleteItem', { id: item.id }));
  assert.equal(ok(as('jordan', 'load')).items.length, 0);
  fails(as('jordan', 'claim', { id: item.id }), /gone/);
});

test('draw: one loop, no self, no spouse, no swaps, private per person', () => {
  const backend = createBackend();
  const as = client(backend);
  fails(as('quinn', 'draw'), /adults/);
  const first = ok(as('morgan', 'draw'));
  assert.equal(first.drawn, true);
  assert.ok(ADULTS.includes(first.recipient));
  fails(as('jordan', 'draw'), /already drawn/);

  const people = Object.fromEntries(backend.people().map(p => [p.id, p]));
  const pairs = Object.fromEntries(ADULTS.map(a => [a, ok(as(a, 'load')).exchange.recipient]));
  assert.equal(pairs.morgan, first.recipient);
  assert.equal(new Set(Object.values(pairs)).size, 6);
  for (const [giver, rec] of Object.entries(pairs)) {
    assert.notEqual(giver, rec);
    assert.notEqual(people[giver].household, people[rec].household, `${giver} drew a spouse`);
    assert.notEqual(pairs[rec], giver, `${giver} and ${rec} drew each other`);
  }
  assert.equal(ok(as('drew', 'load')).exchange.recipient, '', 'kids get no assignment');
  assert.equal(ok(as('drew', 'load')).exchange.drawn, true);

  ok(as('pat', 'draw', { redraw: true }));
  assert.equal(backend.sheets.get('Draw').getLastRow(), 7, 'header + six rows after a redraw');
});

test('draw constraints hold across many shuffles', () => {
  const backend = createBackend();
  const people = Object.fromEntries(backend.people().map(p => [p.id, p]));
  const seen = new Set();
  for (let n = 0; n < 3000; n++) {
    const pairs = backend.makeDraw();
    assert.deepEqual(Object.keys(pairs).sort(), [...ADULTS].sort());
    assert.equal(new Set(Object.values(pairs)).size, 6);
    let cur = 'morgan';
    for (let step = 0; step < 6; step++) cur = pairs[cur];
    assert.equal(cur, 'morgan', 'single loop through all six');
    for (const [g, r] of Object.entries(pairs)) assert.notEqual(people[g].household, people[r].household);
    seen.add(JSON.stringify(pairs));
  }
  assert.ok(seen.size > 20, `draw should vary (saw ${seen.size} outcomes)`);
});

test('shared password gates reads and writes and is case sensitive', () => {
  const backend = createBackend();
  const as = (code, action, payload = {}) => backend.api({ action, me: 'morgan', code, ...payload });
  for (const code of [undefined, '', {}, testPassword.toUpperCase(), ' ' + testPassword]) {
    fails(as(code, 'load'), /BAD_CODE/);
    fails(as(code, 'addItem', { owner: 'morgan', title: 'x' }), /BAD_CODE/);
  }
  assert.equal(backend.sheets.size, 0);
  assert.equal(ok(as(testPassword, 'load')).me, 'morgan');
  ok(as(testPassword, 'addItem', { owner: 'morgan', title: 'Book' }));
});

test('missing or blank password configuration denies all access', () => {
  for (const familyCode of [null, '', '   ']) {
    const backend = createBackend({ familyCode });
    fails(backend.api({ action: 'load', code: '' }), /not configured/);
    fails(backend.api({ action: 'addItem', me: 'morgan', code: testPassword }), /not configured/);
    assert.equal(backend.sheets.size, 0);
  }
});

test('unknown actions fail cleanly', () => {
  const as = client(createBackend());
  fails(as('morgan', 'dropTables'), /Unknown action/);
  fails(as('morgan', 'updateItem', { id: 'nope', title: 'x' }), /gone/);
});
