import { STORE_NAMES, readSnapshot, mergeSnapshot } from './db.js';

const FORMAT = 'travel-organizer-backup';
const VERSION = 1;
const fail = message => { throw new Error(`Резервная копия: ${message}`); };
const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const isText = value => typeof value === 'string';
const validId = value => isText(value) && value.length > 0 && value.length <= 256;

function toBase64(bytes) {
  let result = '';
  for (let i = 0; i < bytes.length; i += 0x8000) result += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(result);
}
async function sha256(bytes) {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}
function fromBase64(value) {
  if (typeof value !== 'string' || value.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(value)) fail('повреждено содержимое файла.');
  const raw = atob(value);
  const bytes = Uint8Array.from(raw, c => c.charCodeAt(0));
  if (toBase64(bytes) !== value) fail('некорректное кодирование файла.');
  return bytes;
}
async function encodeMaterial(record) {
  const { file, _backupRevision, ...fields } = record;
  if (!file) return { ...fields, file: null };
  if (!(file instanceof Blob)) fail('материал содержит неподдерживаемый файл.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const checksum = await sha256(bytes);
  return { ...fields, file: { name: typeof file.name === 'string' ? file.name : '', type: file.type || '', lastModified: Number.isFinite(file.lastModified) ? file.lastModified : 0, checksum, data: toBase64(bytes) } };
}
async function restoreFile(descriptor) {
  if (descriptor === null) return null;
  if (!isRecord(descriptor) || !isText(descriptor.name) || !isText(descriptor.type) || !Number.isSafeInteger(descriptor.lastModified) || descriptor.lastModified < 0 || !/^[\da-f]{64}$/.test(descriptor.checksum || '')) fail('неверные сведения о файле.');
  const bytes = fromBase64(descriptor.data);
  if (await sha256(bytes) !== descriptor.checksum) fail('контрольная сумма файла не совпадает.');
  try { return new File([bytes], descriptor.name, { type: descriptor.type, lastModified: descriptor.lastModified }); }
  catch {
    const blob = new Blob([bytes], { type: descriptor.type });
    Object.defineProperties(blob, { name: { value: descriptor.name }, lastModified: { value: descriptor.lastModified } });
    return blob;
  }
}

function validateArchive(value) {
  if (!isRecord(value) || value.format !== FORMAT || value.version !== VERSION) fail('неподдерживаемый формат или версия.');
  for (const key of ['trips', 'materials', 'expenses', 'tasks']) if (!Array.isArray(value[key])) fail(`отсутствует список «${key}».`);
  const seen = Object.fromEntries(STORE_NAMES.map(name => [name, new Set()]));
  for (const store of STORE_NAMES) for (const item of value[store]) {
    if (!isRecord(item) || !validId(item.id) || seen[store].has(item.id)) fail(`в списке «${store}» есть неверный или повторяющийся идентификатор.`);
    seen[store].add(item.id);
  }
  const trips = new Map(value.trips.map(t => [t.id, t]));
  for (const t of value.trips) if (!isText(t.name) || !isText(t.period) || !Array.isArray(t.cities) || !t.cities.every(isText)) fail('неверная запись путешествия.');
  // City labels are editable trip data; old records must survive later renames/removals.
  const validCity = (tripId, city) => trips.has(tripId) && isText(city);
  for (const m of value.materials) {
    if (!trips.has(m.tripId) || !isText(m.name) || !isText(m.category) || !validCity(m.tripId, m.city) || (m.note !== undefined && !isText(m.note)) || (m.url !== null && m.url !== undefined && !isText(m.url)) || !Object.hasOwn(m, 'file')) fail('материал ссылается на неизвестную поездку или содержит неверные поля.');
    if (!m.file && !m.url) fail('материал не содержит ни файла, ни ссылки.');
    if (m.url && !/^https?:\/\//i.test(m.url)) fail('ссылка материала должна использовать HTTP или HTTPS.');
    if (m.file !== null && (!isRecord(m.file) || !isText(m.file.data))) fail('неверная запись файла материала.');
  }
  for (const e of value.expenses) if (!trips.has(e.tripId) || !isText(e.name) || !isText(e.category) || !validCity(e.tripId, e.city) || !isText(e.payer) || !isText(e.date) || !isText(e.currency) || !Number.isFinite(e.amount) || e.amount <= 0 || !Number.isFinite(e.rate) || e.rate <= 0) fail('расход ссылается на неизвестную поездку или содержит неверные поля.');
  for (const t of value.tasks) if (!trips.has(t.tripId) || !isText(t.name) || typeof t.done !== 'boolean') fail('задача ссылается на неизвестную поездку или содержит неверные поля.');
  return value;
}

async function decodeArchive(value) {
  validateArchive(value);
  const materials = [];
  for (const material of value.materials) materials.push({ ...material, file: await restoreFile(material.file) });
  return { version: VERSION, trips: value.trips, materials, expenses: value.expenses, tasks: value.tasks };
}

/** Validate a user-selected backup and return decoded records suitable for preview. */
export async function readBackup(file) {
  try {
    if (!file || typeof file.text !== 'function') fail('не удалось прочитать выбранный файл.');
    const parsed = JSON.parse(await file.text());
    return await decodeArchive(parsed);
  } catch (error) {
    if (error instanceof SyntaxError) fail('файл не является корректным JSON.');
    throw error;
  }
}

/** Export all stores from one readonly IndexedDB transaction as a portable JSON Blob. */
export async function exportBackup() {
  const snapshot = await readSnapshot();
  const archive = { format: FORMAT, version: VERSION, createdAt: new Date().toISOString() };
  for (const name of STORE_NAMES) {
    archive[name] = [];
    for (const record of snapshot[name]) archive[name].push(name === 'materials'
      ? await encodeMaterial(record)
      : Object.fromEntries(Object.entries(record).filter(([key]) => key !== '_backupRevision')));
  }
  return new Blob([JSON.stringify(archive)], { type: 'application/json;charset=utf-8' });
}

async function fingerprint(value) {
  if (value instanceof Blob) {
    return { $blob: await sha256(await value.arrayBuffer()), name: value.name || '', type: value.type, lastModified: value.lastModified || 0, size: value.size };
  }
  if (Array.isArray(value)) return Promise.all(value.map(fingerprint));
  if (isRecord(value)) {
    const result = {};
    for (const key of Object.keys(value).filter(k => k !== '_backupRevision').sort()) result[key] = await fingerprint(value[key]);
    return result;
  }
  return value;
}
function same(a, b) {
  if (a === b) return true;
  if (Array.isArray(a) || Array.isArray(b)) return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((item, i) => same(item, b[i]));
  if (!isRecord(a) || !isRecord(b)) return false;
  const ak = Object.keys(a).sort(), bk = Object.keys(b).sort();
  return ak.length === bk.length && ak.every((key, i) => key === bk[i] && same(a[key], b[key]));
}
export const backupFingerprint = fingerprint;

/** Validate the complete archive first, then atomically add missing rows or abort on conflicts. */
export async function restoreBackup(file) {
  const decoded = await readBackup(file);
  const records = Object.fromEntries(STORE_NAMES.map(name => [name, decoded[name]]));
  const current = await readSnapshot();
  const expected = new Map();
  const equalRows = new Map();
  for (const name of STORE_NAMES) for (const incoming of records[name]) {
    const old = current[name].find(row => row.id === incoming.id);
    const key = `${name}\u0000${incoming.id}`;
    expected.set(key, old ? old._backupRevision ?? null : undefined);
    if (old) equalRows.set(key, same(await fingerprint(old), await fingerprint(incoming)));
  }
  return mergeSnapshot(records, (store, incoming, old) => {
    const key = `${store}\u0000${incoming.id}`;
    if (old === null) return expected.get(key) === undefined ? 'add' : 'conflict';
    if (!expected.has(key) || expected.get(key) === undefined) return 'conflict';
    if ((old._backupRevision ?? null) !== expected.get(key)) return 'conflict';
    return equalRows.get(key) === true ? 'skip' : 'conflict';
  });
}

export const backupFormat = Object.freeze({ format: FORMAT, version: VERSION });
