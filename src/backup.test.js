import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readBackup, backupFormat, backupFingerprint } from './backup.js';

const base = () => ({
  ...backupFormat,
  trips: [{ id: 'trip-1', name: 'Поездка', period: 'декабрь', cities: ['Бангкок'] }],
  materials: [{ id: 'material-1', tripId: 'trip-1', name: 'Билет', category: 'Билеты', city: 'Бангкок', note: '', url: null, file: { name: 'ticket.bin', type: 'application/octet-stream', lastModified: 1234, checksum: '3d1f57c984978ef98a18378c8166c1cb8ede02c03eeb6aee7e2f121dfeee3e56', data: 'AAEC/w==' } }],
  expenses: [{ id: 'expense-1', tripId: 'trip-1', name: 'Такси', category: 'Транспорт', city: 'Бангкок', payer: 'Я', date: '2026-12-03', currency: 'THB', amount: 20, rate: 2.5 }],
  tasks: [{ id: 'task-1', tripId: 'trip-1', name: 'Проверить билет', done: false }]
});
const input = value => new Blob([JSON.stringify(value)], { type: 'application/json' });

test('readBackup validates and decodes all stores and file bytes', async () => {
  const backup = await readBackup(input(base()));
  assert.equal(backup.version, 1);
  assert.deepEqual([backup.trips.length, backup.materials.length, backup.expenses.length, backup.tasks.length], [1, 1, 1, 1]);
  assert.equal(backup.materials[0].file.name, 'ticket.bin');
  assert.equal(backup.materials[0].file.type, 'application/octet-stream');
  assert.equal(backup.materials[0].file.lastModified, 1234);
  assert.deepEqual([...new Uint8Array(await backup.materials[0].file.arrayBuffer())], [0, 1, 2, 255]);
});

test('readBackup accepts a legacy Blob descriptor without filename metadata', async () => {
  const archive = base();
  archive.materials[0].file = { name: '', type: 'text/plain', lastModified: 0, checksum: '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824', data: 'aGVsbG8=' };
  const backup = await readBackup(input(archive));
  assert.equal(backup.materials[0].file.name, '');
  assert.equal(await backup.materials[0].file.text(), 'hello');
});

test('historical city labels remain valid after a trip city is renamed', async () => {
  const archive = base(); archive.trips[0].cities = ['Bangkok'];
  const backup = await readBackup(input(archive));
  assert.equal(backup.materials[0].city, 'Бангкок');
  assert.equal(backup.expenses[0].city, 'Бангкок');
});

test('file fingerprint detects different bytes with the same metadata and excludes local revision', async () => {
  const make = data => Object.assign(new Blob([data], { type: 'text/plain' }), { name: 'same.txt', lastModified: 123 });
  const left = await backupFingerprint({ city: ['A'], file: make('one'), _backupRevision: 'old' });
  const right = await backupFingerprint({ city: ['A'], file: make('two'), _backupRevision: 'new' });
  assert.notDeepEqual(left, right);
  const duplicate = await backupFingerprint({ city: ['A'], file: make('one'), _backupRevision: 'later' });
  assert.deepEqual(left, duplicate);
});

test('readBackup rejects malformed encoding, duplicate keys and dangling references', async () => {
  const malformed = base(); malformed.materials[0].file.data = 'not base64';
  await assert.rejects(readBackup(input(malformed)), /кодирование|содержимое/i);
  const duplicate = base(); duplicate.tasks.push({ ...duplicate.tasks[0] });
  await assert.rejects(readBackup(input(duplicate)), /повторяющийся идентификатор/i);
  const dangling = base(); dangling.tasks[0].tripId = 'missing';
  await assert.rejects(readBackup(input(dangling)), /неизвестную поездку/i);
});

test('readBackup detects valid base64 whose bytes do not match the stored checksum', async () => {
  const archive = base(); archive.materials[0].file.data = 'AQIDBA==';
  await assert.rejects(readBackup(input(archive)), /контрольная сумма/i);
});

test('readBackup rejects unsupported schema and broken JSON', async () => {
  const unsupported = base(); unsupported.version = 99;
  await assert.rejects(readBackup(input(unsupported)), /неподдерживаемый формат/i);
  await assert.rejects(readBackup(new Blob(['{'], { type: 'application/json' })), /корректным JSON/i);
});
