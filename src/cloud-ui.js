import { cloud, FILE_ACCEPT, fileMatchesBackup } from './cloud.js';
import { readBackup } from './backup.js';
import { safeUrl } from './model.js';
import './cloud-ui.css';

const safeError = error => {
  if (error?.cloudUiMessage) return error.cloudUiMessage;
  const message = typeof error?.message === 'string' ? error.message : '';
  if (!navigator.onLine || /network|fetch|timeout|offline/i.test(message)) return 'Нет связи с облаком. Проверьте интернет и повторите действие.';
  if (/invalid login|credentials|password/i.test(message)) return 'Не удалось войти. Проверьте адрес и пароль.';
  return 'Не удалось выполнить действие. Повторите попытку.';
};
const uiError = message => Object.assign(new Error('ui'), { cloudUiMessage: message });
const checked = async request => { const result = await request; if (result?.error) throw result.error; return result; };
const node = (tag, attrs = {}, content = '') => {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) if (value != null) el.setAttribute(key, value);
  el.textContent = content;
  return el;
};

export function initializeCloudUi({ localFiles, download }) {
  const dialog = document.createElement('dialog');
  dialog.className = 'cloud-dialog';
  dialog.setAttribute('aria-labelledby', 'cloud-heading');
  document.body.append(dialog);
  let session = null, tripId = '', trips = [], members = [], documents = [];
  let generation = 0, opened = false, busy = null;

  const section = node('section', { class: 'cloud-shell' });
  dialog.append(section);
  const status = (text, kind = 'info') => {
    const el = section.querySelector('[data-cloud-operation]');
    if (el) { el.textContent = text; el.dataset.kind = kind; }
  };
  const clearData = () => { tripId = ''; trips = []; members = []; documents = []; };
  const button = (label, action, className = '') => {
    const el = node('button', { type: 'button', 'data-action': action, class: className }, label);
    return el;
  };
  const field = (label, name, type = 'text', required = true, placeholder = '') => {
    const wrap = node('label', { class: 'cloud-field' });
    wrap.append(node('span', {}, label));
    const input = node('input', { name, type, autocomplete: name === 'password' ? 'current-password' : undefined, required: required ? '' : undefined, placeholder });
    wrap.append(input); return wrap;
  };
  const render = (opening = false) => {
    section.replaceChildren();
    const heading = node('div', { class: 'cloud-heading' });
    const title = node('div'); title.append(node('h2', { id: 'cloud-heading' }, 'Облачные поездки'));
    heading.append(title, button('Закрыть', 'close', 'cloud-close')); section.append(heading);
    const network = node('p', { class: 'cloud-network', 'data-cloud-network': '', 'data-kind': navigator.onLine ? 'info' : 'offline' }, navigator.onLine ? 'Состояние сети: онлайн' : 'Состояние сети: офлайн');
    section.append(network, node('p', { class: 'cloud-operation', 'data-cloud-operation': '', 'aria-live': 'polite' }, ''));
    if (!cloud) { section.append(node('p', { class: 'cloud-note' }, 'Облачный доступ не настроен. Локальные материалы и файлы остаются на этом устройстве.')); return; }
    if (opening) { status('Загружаем облачные поездки…'); return; }
    if (!session) {
      section.append(node('p', { class: 'cloud-note' }, 'Войдите в существующий аккаунт. Создание аккаунта здесь недоступно.'));
      const form = node('form', { class: 'cloud-form', 'data-form': 'login' });
      form.append(field('Электронная почта', 'email', 'email'), field('Пароль', 'password', 'password'));
      const submit = node('button', { type: 'submit' }, 'Войти'); form.append(submit); section.append(form); return;
    }
    const account = node('div', { class: 'cloud-account' });
    account.append(node('span', {}, 'Ваш ID аккаунта'), node('code', {}, session.user?.id || 'ID недоступен'), button('Выйти', 'logout', 'cloud-secondary'));
    section.append(account);
    if (!trips.length) section.append(node('p', { class: 'cloud-note' }, 'Создайте поездку или обновите список.'));
    const tripBar = node('div', { class: 'cloud-tripbar' });
    const select = node('select', { 'aria-label': 'Облачная поездка', name: 'trip' });
    select.append(node('option', { value: '' }, 'Выберите поездку'));
    trips.forEach(t => { const opt = node('option', { value: t.id }, t.name); if (t.id === tripId) opt.selected = true; select.append(opt); });
    tripBar.append(select, button('Обновить', 'refresh', 'cloud-secondary')); section.append(tripBar);
    const create = node('form', { class: 'cloud-form cloud-inline', 'data-form': 'create' });
    create.append(field('Название новой поездки', 'name', 'text', true, 'Например, отпуск')); create.append(node('button', { type: 'submit' }, 'Создать поездку')); section.append(create);
    const active = trips.find(t => t.id === tripId);
    if (!active) return;
    section.append(node('h3', { class: 'cloud-subtitle' }, active.name));
    section.append(node('div', { class: 'cloud-rowhead' }, 'Участники'));
    const list = node('ul', { class: 'cloud-list' });
    members.filter(m => !m.revoked_at).forEach(m => {
      const item = node('li'); item.append(node('code', {}, m.user_id), node('span', { class: 'cloud-role' }, m.role === 'owner' ? 'Владелец' : 'Участник'));
      if (m.user_id !== session.user?.id && active.owner_id === session.user?.id) item.append(button('Удалить', 'remove-member', 'cloud-danger'));
      if (m.role !== 'owner' && item.querySelector('[data-action="remove-member"]')) item.lastChild.dataset.userId = m.user_id;
      list.append(item);
    }); section.append(list);
    if (active.owner_id === session.user?.id) {
      const add = node('form', { class: 'cloud-form cloud-inline', 'data-form': 'member' });
      add.append(field('ID существующего аккаунта', 'userId', 'text', true, 'UUID участника'), node('button', { type: 'submit' }, 'Добавить участника')); section.append(add);
    }
    section.append(node('div', { class: 'cloud-rowhead' }, 'Облачные материалы'));
    const docs = node('ul', { class: 'cloud-list cloud-documents' });
    documents.forEach(doc => {
      const item = node('li'); const info = node('div', { class: 'cloud-doc-info' });
      info.append(node('strong', {}, doc.title), node('small', {}, `${doc.category || 'Материал'} · ${doc.original_name || 'Файл'}`));
      if (doc.resource_type === 'file') {
        info.append(node('small', {}, 'В облаке · для скачивания нужен интернет'));
        item.append(info, button('Скачать оригинал', 'download-cloud', 'cloud-secondary'));
        item.lastChild.dataset.documentId = doc.id;
      }
      else {
        item.append(info);
        const href = safeUrl(doc.external_url);
        if (href) { const link = node('a', { class: 'cloud-link', href, target: '_blank', rel: 'noopener noreferrer' }, 'Открыть ссылку'); item.append(link); }
      }
      docs.append(item);
    });
    if (!documents.length) docs.append(node('li', { class: 'cloud-empty' }, 'В этой поездке пока нет облачных материалов.'));
    section.append(docs);
    const upload = node('form', { class: 'cloud-form cloud-upload', 'data-form': 'upload-existing' });
    upload.append(node('h3', {}, 'Поделиться локальным материалом'));
    const locals = localFiles() || [];
    if (locals.length) {
      const selectLocal = node('select', { name: 'localId', 'aria-label': 'Локальный материал для загрузки' });
      selectLocal.append(node('option', { value: '' }, 'Выберите локальный материал'));
      locals.forEach(material => selectLocal.append(node('option', { value: material.id }, `${material.name} · ${material.category}`)));
      upload.append(node('label', { class: 'cloud-field' }, '')); upload.lastChild.append(node('span', {}, 'Поделиться существующим локальным материалом'), selectLocal);
      upload.append(field('Файл резервной копии с выбранным материалом', 'backup', 'file', true));
      upload.querySelector('[name="backup"]').accept = '.json,application/json';
      upload.append(node('small', { class: 'cloud-note' }, `Поддерживаемые файлы материалов: ${FILE_ACCEPT}. Выберите резервную копию и подтвердите совпадение содержимого. Загрузка начнётся только после нажатия кнопки.`));
    } else upload.append(node('p', { class: 'cloud-note' }, 'Локальных файлов поездки нет.'));
    if (locals.length) { const submit = node('button', { type: 'submit' }, 'Поделиться выбранным файлом'); upload.append(submit); }
    section.append(upload);
    const direct = node('form', { class: 'cloud-form cloud-upload', 'data-form': 'upload-new' });
    direct.append(node('h3', {}, 'Загрузить новый файл'));
    direct.append(field('Название', 'title', 'text', true, 'Например, билет на поезд'));
    direct.append(field('Категория', 'category', 'text', true, 'Билеты, проживание, план…'));
    direct.append(field('Направление', 'city', 'text', false, 'Необязательно'));
    direct.append(field('Комментарий', 'note', 'text', false, 'Необязательно'));
    const fileField = field('Файл', 'file', 'file'); fileField.querySelector('input').accept = FILE_ACCEPT; direct.append(fileField);
    direct.append(node('small', { class: 'cloud-note' }, 'Файл отправится в облако после явного нажатия кнопки.'));
    direct.append(node('button', { type: 'submit' }, 'Загрузить файл')); section.append(direct);
    section.append(node('p', { class: 'cloud-note' }, 'Облачные материалы не кэшируются и не открываются внутри приложения. Скачивание передаёт оригинал системе устройства. Локальная копия и облачная версия имеют отдельные статусы.'));
  };
  const refresh = async (expected = generation) => {
    if (!session || !cloud || !dialog.open) return false;
    const api = cloud.forSession(session);
    try {
      const nextTrips = await api.listTrips(); if (expected !== generation || !dialog.open) return false;
      trips = nextTrips; if (!trips.some(t => t.id === tripId)) tripId = trips[0]?.id || '';
      if (tripId) {
        const [nextMembers, nextDocs] = await Promise.all([api.listMembers(tripId), api.listDocuments(tripId)]);
        if (expected !== generation || !dialog.open) return false;
        members = nextMembers; documents = nextDocs;
      } else { members = []; documents = []; }
      render(); status('Облачные данные обновлены.', 'success');
      return true;
    } catch (error) {
      if (expected === generation && dialog.open) { clearData(); render(); status(safeError(error), 'error'); }
      return false;
    }
  };
  const act = async (fn, success) => {
    if (busy) return;
    const operation = Symbol();
    busy = operation; const expected = generation; status('Выполняется действие…');
    try {
      const outcome = await fn();
      if (expected !== generation || !dialog.open || outcome === false) return;
      status(typeof outcome === 'string' ? outcome : success, 'success');
    }
    catch (error) { if (expected === generation) status(safeError(error), 'error'); }
    finally { if (busy === operation) busy = null; }
  };
  const open = async () => {
    if (opened) return;
    opened = true; const openingGeneration = ++generation; render(true);
    if (!cloud) { dialog.showModal(); return; }
    dialog.showModal();
    try {
      const { data } = await checked(cloud.auth.getSession());
      if (!dialog.open || generation !== openingGeneration) return;
      session = data?.session || null;
      if (session) await refresh(openingGeneration);
      else render();
    } catch (error) {
      if (dialog.open && generation === openingGeneration) { render(); status(safeError(error), 'error'); }
    }
  };
  dialog.addEventListener('close', () => { opened = false; generation++; busy = null; });
  dialog.addEventListener('click', async event => {
    const btn = event.target.closest('[data-action]'); if (!btn) return;
    const action = btn.dataset.action;
    if (action === 'close') { dialog.close(); return; }
    if (action === 'refresh') { generation++; await refresh(generation); return; }
    if (action === 'logout') {
      await act(async () => {
        await checked(cloud.auth.signOut({ scope: 'local' }));
        if (dialog.open && !session) status('Вы вышли из аккаунта.', 'success');
      }, 'Вы вышли из аккаунта.');
      return;
    }
    if (action === 'remove-member') {
      const userId = btn.dataset.userId, capturedSession = session, capturedTrip = tripId, capturedGeneration = generation;
      await act(async () => { await cloud.forSession(capturedSession).removeMember(capturedTrip, userId); return current(capturedSession, capturedTrip, capturedGeneration) && refresh(capturedGeneration); }, 'Участник удалён.'); return;
    }
    if (action === 'download-cloud') {
      const row = documents.find(d => d.id === btn.dataset.documentId); if (!row) return;
      const capturedSession = session, capturedTrip = tripId, capturedGeneration = generation;
      await act(async () => { const blob = await checked(cloud.forSession(capturedSession).downloadDocument(row)); if (current(capturedSession, capturedTrip, capturedGeneration)) download(blob, row.original_name || row.title); }, 'Оригинал передан системе устройства.'); return;
    }
  });
  dialog.addEventListener('change', async event => {
    if (event.target.name !== 'trip') return;
    tripId = event.target.value; members = []; documents = []; generation++; render(); await refresh(generation);
  });
  dialog.addEventListener('submit', async event => {
    event.preventDefault(); const form = event.target;
    if (form.dataset.form === 'login') {
      const data = new FormData(form), authGeneration = generation;
      await act(async () => { const result = await checked(cloud.auth.signInWithPassword({ email: data.get('email'), password: data.get('password') })); if (!opened || generation !== authGeneration) return; session = result.data?.session || null; clearData(); render(); if (session) await refresh(generation); }, 'Вход выполнен.');
    } else if (form.dataset.form === 'create') {
      const name = new FormData(form).get('name').trim(); if (!name) return;
      const capturedSession = session, capturedGeneration = generation;
      await act(async () => { const createdId = await cloud.forSession(capturedSession).createTrip(name); if (!dialog.open || generation !== capturedGeneration || session?.user?.id !== capturedSession?.user?.id) return false; tripId = createdId; return refresh(capturedGeneration); }, 'Поездка создана.');
    } else if (form.dataset.form === 'member') {
      const userId = new FormData(form).get('userId').trim(); if (!userId) return;
      const capturedSession = session, capturedTrip = tripId, capturedGeneration = generation;
      await act(async () => { await cloud.forSession(capturedSession).addMember(capturedTrip, userId); return current(capturedSession, capturedTrip, capturedGeneration) && refresh(capturedGeneration); }, 'Участник добавлен.');
    } else if (form.dataset.form === 'upload-existing') {
      const data = new FormData(form), material = (localFiles() || []).find(m => m.id === data.get('localId'));
      const backupFile = data.get('backup');
      if (!material?.file || !backupFile?.size) { status('Выберите локальный материал и файл резервной копии.', 'error'); return; }
      const capturedSession = session, capturedTrip = tripId, capturedGeneration = generation;
      await act(async () => {
        let backup;
        try { backup = await readBackup(backupFile); }
        catch { throw uiError('Не удалось прочитать резервную копию. Выберите корректный JSON-файл экспорта.'); }
        if (!current(capturedSession, capturedTrip, capturedGeneration)) throw uiError('Поездка или аккаунт изменились. Выберите материал и повторите загрузку.');
        const copy = backup.materials.find(m => m.id === material.id);
        if (!copy || !(await fileMatchesBackup(material, copy))) throw uiError('Материал в резервной копии не совпадает с локальным файлом.');
        if (!current(capturedSession, capturedTrip, capturedGeneration)) throw uiError('Поездка или аккаунт изменились. Выберите материал и повторите загрузку.');
        const result = await checked(cloud.forSession(capturedSession).uploadDocument(capturedTrip, { name: material.name, category: material.category, city: material.city, note: material.note, file: copy.file, id: material.id }));
        if (!current(capturedSession, capturedTrip, capturedGeneration) || !await refresh(capturedGeneration)) return false;
        return result.alreadyUploaded ? 'Этот материал уже загружен. Повторная копия не создана.' : 'Файл загружен в облако.';
      }, 'Файл загружен в облако.');
    } else if (form.dataset.form === 'upload-new') {
      const data = new FormData(form), file = data.get('file');
      if (!file?.size) { status('Выберите файл для загрузки.', 'error'); return; }
      const payload = { name: String(data.get('title') || '').trim(), category: String(data.get('category') || '').trim(), city: String(data.get('city') || '').trim(), note: String(data.get('note') || '').trim(), file };
      if (!payload.name || !payload.category) { status('Укажите название и категорию.', 'error'); return; }
      const capturedSession = session, capturedTrip = tripId, capturedGeneration = generation;
      await act(async () => {
        const result = await checked(cloud.forSession(capturedSession).uploadDocument(capturedTrip, payload));
        if (!current(capturedSession, capturedTrip, capturedGeneration) || !await refresh(capturedGeneration)) return false;
        return result.alreadyUploaded ? 'Этот файл уже загружен. Повторная копия не создана.' : 'Файл загружен в облако.';
      }, 'Файл загружен в облако.');
    }
  });
  if (cloud?.auth?.onAuthStateChange) {
    cloud.auth.onAuthStateChange((_event, nextSession) => {
      if (nextSession?.user?.id && nextSession.user.id === session?.user?.id) { session = nextSession; return; }
      generation++; session = nextSession || null; clearData();
      if (opened) { render(); if (session) refresh(generation); }
    });
  }
  const current = (candidateSession, candidateTrip, candidateGeneration) => dialog.open && generation === candidateGeneration && tripId === candidateTrip && session?.user?.id === candidateSession?.user?.id;
  window.addEventListener('online', () => {
    if (!opened) return;
    const line = section.querySelector('[data-cloud-network]'); if (line) { line.textContent = 'Состояние сети: онлайн'; line.dataset.kind = 'info'; }
  });
  window.addEventListener('offline', () => {
    if (!opened) return;
    generation++;
    clearData(); render();
    const line = section.querySelector('[data-cloud-network]'); if (line) { line.textContent = 'Состояние сети: офлайн'; line.dataset.kind = 'offline'; }
    status('Подключитесь к интернету для работы с облаком.', 'offline');
  });
  return open;
}
