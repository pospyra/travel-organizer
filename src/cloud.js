import { createClient } from '@supabase/supabase-js';

const BUCKET = 'travel-documents';
const MAX_SIZE = 50 * 1024 * 1024;
const MIME_BY_EXTENSION = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  txt: 'text/plain',
  html: 'text/html',
  htm: 'text/html',
  kml: 'application/vnd.google-earth.kml+xml',
  kmz: 'application/vnd.google-earth.kmz',
};

export const FILE_ACCEPT = Object.keys(MIME_BY_EXTENSION).map(extension => '.' + extension).join(',');

async function dataOf(request) {
  const { data, error } = await request;
  if (error) throw error;
  return data;
}

async function digest(input) {
  const bytes = await crypto.subtle.digest('SHA-256', input);
  return [...new Uint8Array(bytes)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

async function materialIdentity(material) {
  const { id, name, category, city, note, file } = material;
  return JSON.stringify([
    id ?? null, name, category, city ?? '', note ?? '',
    file.name ?? '', file.type, await digest(await file.arrayBuffer()),
  ]);
}

export async function fileMatchesBackup(material, archived) {
  return Boolean(material?.file && archived?.file &&
    material.tripId === archived.tripId &&
    await materialIdentity(material) === await materialIdentity(archived));
}

async function uploadIdentity(tripId, material) {
  const hex = await digest(new TextEncoder().encode(JSON.stringify([tripId, await materialIdentity(material)])));
  // UUIDv8 carries a stable, content-based key understood by PostgreSQL.
  return [hex.slice(0, 8), hex.slice(8, 12), '8' + hex.slice(13, 16),
    '8' + hex.slice(17, 20), hex.slice(20, 32)].join('-');
}

function uploadMetadata(material) {
  const { file } = material;
  const name = file?.name || material.name;
  const extension = name.split('.').at(-1).toLowerCase();
  const mime = Object.hasOwn(MIME_BY_EXTENSION, extension) && MIME_BY_EXTENSION[extension];
  if (!name.includes('.') || !mime) throw Error('Выберите PDF, PNG, JPEG, WebP, TXT, HTML, KML или KMZ.');
  if (!file.size || file.size > MAX_SIZE) throw Error('Размер файла должен быть больше нуля и не превышать 50 МБ.');
  if ([...name].length > 255) throw Error('Имя оригинала слишком длинное.');
  const title = material.name.trim();
  if (!title || [...title].length > 240) throw Error('Введите название документа до 240 символов.');
  return { name, extension, mime, title };
}

async function listAll(query) {
  const pageSize = 100;
  const rows = [];
  for (let offset = 0; ; offset += pageSize) {
    const page = await dataOf(query().range(offset, offset + pageSize - 1));
    rows.push(...page);
    if (page.length < pageSize) return rows;
  }
}

export function createCloud(url, key) {
  if (!url || !key) return null;
  const client = createClient(url, key, { auth: { detectSessionInUrl: false } });

  return {
    auth: client.auth,
    forSession(session) {
      // Pin requests to the selected account even if Auth changes in a different tab.
      const api = createClient(url, key, { accessToken: async () => session.access_token });
      const storage = api.storage.from(BUCKET);
      const documents = tripId => api.rpc('list_shared_documents', { p_trip_id: tripId });
      return {
        listTrips: () => listAll(() => api.from('trips').select('id,owner_id,name').order('name').order('id')),
        createTrip: name => dataOf(api.rpc('create_trip', { p_name: name.trim() })),
        listMembers: tripId => dataOf(api.from('trip_members').select('user_id,role,revoked_at')
          .eq('trip_id', tripId).is('revoked_at', null)),
        addMember: (tripId, userId) => dataOf(api.rpc('add_trip_member', { p_trip_id: tripId, p_user_id: userId })),
        removeMember: (tripId, userId) => dataOf(api.rpc('remove_trip_member', { p_trip_id: tripId, p_user_id: userId })),
        listDocuments: tripId => listAll(() => documents(tripId).order('created_at', { ascending: false }).order('id')),
        downloadDocument: row => dataOf(storage.download(row.storage_path, {}, {
          cache: 'no-store',
        })),
        async uploadDocument(tripId, material) {
          const { name, extension, mime, title } = uploadMetadata(material);
          const id = await uploadIdentity(tripId, material);
          const path = `${tripId}/${id}/1/original.${extension}`;
          const row = {
            id,
            trip_id: tripId,
            title,
            category: material.category,
            destination_name: material.city || null,
            note: material.note || '',
            resource_type: 'file',
            storage_path: path,
            original_name: name,
          };
          const existing = () => dataOf(documents(tripId).eq('id', id).maybeSingle());
          const ready = await existing();
          if (ready) {
            if (ready.storage_path !== path || ready.original_name !== name) throw Error('Общий документ уже изменён.');
            return { id, alreadyUploaded: true };
          }

          const { error: insertError } = await api.from('materials').insert(row);
          if (insertError) {
            if (insertError.code !== '23505') throw insertError;
            const prior = await dataOf(api.from('materials').select('storage_path,original_name').eq('id', id).maybeSingle());
            if (prior?.storage_path !== path || prior.original_name !== name) throw Error('Не удалось продолжить прежнюю загрузку.');
          }

          // No overwrite. Reconcile after a racing upload or a lost success response.
          try {
            const payload = material.file.slice(0, material.file.size, mime);
            await dataOf(storage.upload(path, payload, { contentType: mime, cacheControl: '0', upsert: false }));
          } catch (error) {
            if ((await existing())?.storage_path === path) return { id, alreadyUploaded: true };
            throw error;
          }
          return { id, alreadyUploaded: false };
        },
      };
    },
  };
}

function configuredCloud() {
  try {
    if (!import.meta.env) return null;
    const url = new URL(import.meta.env.VITE_SUPABASE_URL);
    const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
    const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if (url.protocol !== 'https:' && !(loopback && url.protocol === 'http:')) return null;
    const payload = key?.split('.')[1];
    const anon = payload && JSON.parse(atob(payload.replaceAll('-', '+').replaceAll('_', '/'))).role === 'anon';
    if (!key?.startsWith('sb_publishable_') && !anon) return null;
    return createCloud(url.href, key);
  } catch {
    // An incomplete cloud configuration must leave the local app usable.
    return null;
  }
}

export const cloud = configuredCloud();
