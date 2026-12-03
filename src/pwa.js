import './pwa.css';

let registrationAttempt;
let notice;
let retryListenersBound = false;

function showNotice(kind, message) {
  if (!notice) {
    notice = document.createElement('aside');
    notice.className = 'pwa-notice';
    notice.setAttribute('role', 'status');
    notice.setAttribute('aria-live', 'polite');
    notice.setAttribute('aria-atomic', 'true');
    document.body.append(notice);
  }
  notice.classList.toggle('pwa-notice--error', kind === 'error');
  notice.textContent = message;
  notice.hidden = false;
}

function clearNotice() {
  notice?.remove();
  notice = undefined;
}

function showAvailableUpdate() {
  showNotice(
    'update',
    'Доступно обновление. Сохраните изменения и закройте все окна приложения. Затем откройте приложение снова — новая версия включится безопасно.',
  );
}

function watchRegistration(registration, serviceWorker) {
  const checkWaiting = () => {
    if (registration.waiting) showAvailableUpdate();
  };

  checkWaiting();
  registration.addEventListener('updatefound', () => {
    const installing = registration.installing;
    if (!installing) return;
    installing.addEventListener('statechange', () => {
      if (installing.state === 'installed' && serviceWorker.controller) showAvailableUpdate();
    });
  });

  const checkForUpdate = () => {
    if (document.visibilityState === 'visible') registration.update().catch(() => {});
  };
  window.addEventListener('online', checkForUpdate);
  document.addEventListener('visibilitychange', checkForUpdate);
  checkForUpdate();
}

export function registerPwa(serviceWorker = navigator.serviceWorker) {
  if (!serviceWorker) return Promise.resolve(null);
  if (registrationAttempt) return registrationAttempt;

  if (!retryListenersBound) {
    const retry = () => {
      if (registrationAttempt || (document.visibilityState !== 'visible' && document.visibilityState !== undefined)) return;
      registerPwa(serviceWorker);
    };
    window.addEventListener('online', retry);
    document.addEventListener('visibilitychange', retry);
    retryListenersBound = true;
  }

  registrationAttempt = serviceWorker.register('./sw.js')
    .then((registration) => {
      clearNotice();
      watchRegistration(registration, serviceWorker);
      return registration;
    })
    .catch((error) => {
      registrationAttempt = null;
      showNotice('error', 'Не удалось включить офлайн-режим. Проверьте соединение и откройте приложение снова.');
      console.error('Не удалось зарегистрировать service worker:', error);
      return null;
    });

  return registrationAttempt;
}

export function initializePwa() {
  if (!import.meta.env?.PROD || !('serviceWorker' in navigator)) return Promise.resolve(null);
  return registerPwa(navigator.serviceWorker);
}
