# Прогресс и передача контекста

Обновлено: 03.12.2026. Требования: [TRAVEL_APP_SPEC.md](TRAVEL_APP_SPEC.md).
Последовательность, архитектурные решения, критерии: [implementation-plan.md](implementation-plan.md).

## Сессия 6: Chrome Android не предлагает установку

- Владелец подтвердил успешную Vercel-сборку, но на телефоне установка недоступна.
  Передан фактический адрес отдельного deployment
  `travel-organizer-bqyor6xvm-pospyras-projects.vercel.app`.
- Диагностировано: без входа Vercel HTML, manifest, обе PNG и sw.js возвращают 302 на SSO.
  Проектный team-alias тоже защищён. Для установки и обновлений нужен фактический постоянный
  production-домен из Domains с доступными ресурсами оболочки.
- Владелец затем передал **https://travel-organizer-omega.vercel.app/**. На нём проверены
  все пять ресурсов без авторизации: 200, корректные MIME-типы, редиректов нет.
  Chromium/CDP: manifest errors=[], иконки декодированы, SW controller/secure context true.
- Локальная production-сборка проверена настоящим Chromium/CDP: manifest errors=[],
  обе иконки декодируются в 192×192 и 512×512, типы ответов правильные, SW контролирует
  страницу после reload. Единственная CDP installability error — in-incognito тестового
  контекста; это не подтверждает режим телефона и не является тестом реальной установки.
- Владелец открыл постоянный адрес в Chrome на телефоне и явно подтвердил:
  **«Да, приложение установилось»**. Задача установки на Android завершена.
- Код, PWA идентификатор, IndexedDB и серверные политики не менялись. Пересборка, очистка
  данных и изменение защиты не понадобились. Документация проверена независимо, замечаний
  нет; локальные ссылки и git diff --check проверены. CI не повторяется для docs-only записи.
- Полные факты и критерии: [pwa-installability.md](checks/pwa-installability.md).

Файлы этой диагностики: `docs/checks/pwa-installability.md`, `docs/cloud-deployment.md`,
`docs/PROGRESS.md`. Для установки дополнительных действий/вопросов владельцу нет.
Оставшиеся разработки продукта — отдельный Auth/общая поездка, сохранность/перенос
локальных данных и синхронизация из плана; они в этой диагностике не реализовывались.

## Сессия 5: отделение окружения платформы от клиентских настроек

Получен новый Vercel failure: `VITE_VERCEL_OBSERVABILITY_CLIENT_CONFIG` отсутствовал в
конечном перечне метаданных. До исправления дефект воспроизведён локально.
Предыдущее перечисление переменных оказалось неполным; стратегия изменяется на явный
экспорт только двух клиентских настроек средствами Vite.

Критерии и проверки до изменения:

- Нынешние Observability и будущие `VITE_VERCEL_*` не останавливают сборку.
- Автоматический экспорт `VITE_*` отключён; разрешены только точные имена двух
  клиентских Supabase-настроек. Секреты/метаданные платформы не входят в JS даже при
  использовании всего `import.meta.env`, а PROD/MODE/BASE_URL продолжают работать.
- Сохраняются запрет неизвестных VITE-настроек приложения, состав dist и обнаружение
  известных форматов секретов. Проверка — CLI-регрессии и реальная fixture-сборка Vite.
- После реализации: полные Node tests, production build, check:dist с Observability,
  независимое ревью, commit/push в разрешённый публичный main и полный облачный CI.

Реализация и локальные результаты:

- В vite.config.js установлено envPrefix: [], loadEnv и define передают только точные
  VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY. Встроенные значения Vite сохранены.
- Guard принимает пространство VITE_VERCEL_* только как окружение сборки; неизвестные
  VITE-настройки приложения и прежние запрещённые файлы/форматы секретов отклоняются.
- scripts/browser-env.test.js собирает настоящий временный проект этим Vite config,
  проверяет отсутствие Observability/future/secret/dotenv-маркеров в JS и выполняет только
  синтетический бандл через node:vm. Проверены значения разрешённых ключей, полный env,
  undefined платформенных свойств, PROD/MODE/BASE_URL. Нет привязки к синтаксису минификатора.
- Полная локальная команда Vercel test → build → check:dist выполнена с добавленными
  VITE_VERCEL_OBSERVABILITY_CLIENT_CONFIG и VITE_VERCEL_FUTURE_PLATFORM_FIELD:
  tests 12/12 PASS, build успешен, check:dist успешен; Node 22.23.5.
- Независимое ревью всех шести файлов (включая новый тест) завершено без замечаний;
  git diff --check без ошибок. После commit/push полный результат облачного CI проверяется
  для нового main в [Actions](https://github.com/pospyra/travel-organizer/actions).
- Исправление отправлено коммитом `2f966ae`. Облачный
  [run 47104984664](https://github.com/pospyra/travel-organizer/actions/runs/47104984664)
  завершился success: tests 12/12, build/check:dist, migration/reset, lint без ошибок,
  все 45 pgTAP assertions PASS. Production job skipped; проект владельца не мигрировался,
  реального Vercel Ready этот CI не подтверждает. Результат записывается docs-only коммитом
  с [skip ci], без повторного полного прогона неизменившегося кода.

Полный список файлов: vite.config.js, scripts/check-dist.mjs, scripts/check-dist.test.js,
scripts/browser-env.test.js, docs/cloud-deployment.md, docs/PROGRESS.md.
Рабочие БД и локальные данные не изменяются; платные продукты Observability/Analytics
не подключаются этой правкой. Для реального Ready всё ещё нужен новый Vercel deployment
из исправленного main. Дополнительных вопросов владельцу нет.

## Сессия 4: исправление сборки Vercel и разрешение публичного кода

- Владелец явно разрешил публичный репозиторий без личных материалов/секретов.
  Прежнее ожидание решения о private больше не блокирует commit/push.
- Получен точный Vercel-лог: `Unapproved browser environment variable: VITE_VERCEL_GIT_REPO_ID`.
  До правки дефект воспроизведён локально той же переменной: check:dist завершился с кодом 1.
- В scripts/check-dist.mjs добавлен конечный перечень официальных публичных framework env
  Vercel. Исключение по произвольному префиксу не вводилось. Неизвестные VITE-переменные,
  приватные файлы, sb_secret и JWT service_role остаются запрещены.
- Добавлены CLI-регрессии scripts/check-dist.test.js: вся документированная метаинформация,
  отклонение неизвестных/секретных имён, запрет ключей и лишнего файла в dist.
- На Node 22.23.5 проходят 11/11 tests, build и check:dist с введённым VITE_VERCEL_GIT_REPO_ID.
  Вместе отправляется ранее проверенное исправление транзакции pgTAP Storage DELETE.
- Cloud-deployment.md теперь требует новый deployment из последнего main, а не повторную
  сборку старого Initial-коммита. Код UI, IndexedDB и рабочие RLS-политики не менялись.
- После независимого ревью изменения предназначены для commit/push в main.
  Фактическое выполнение remote CI и состояние Vercel сверять по
  [Actions](https://github.com/pospyra/travel-organizer/actions) / commit statuses нового коммита.
  Полный облачный тест не подменяется локальными 11 тестами.
- Исправления отправлены коммитом `af6a639`. Реальный
  [run 47080205259](https://github.com/pospyra/travel-organizer/actions/runs/47080205259)
  прошёл миграцию/lint и первые 39 pgTAP assertions, затем остановился из-за отсутствующей
  в bundled pgTAP функции has_policy. Четыре проверки наличия политик заменены на
  pgTAP ok(exists(...pg_catalog.pg_policies...)); фактические CRUD/RLS-проверки сохранены.
  Новый CI после этой отдельной совместимости должен быть проверен на новом коммите.
- Финальное исправление отправлено коммитом `c6c9134`. Облачный
  [run 47080821343](https://github.com/pospyra/travel-organizer/actions/runs/47080821343)
  **success**: 11 Node-тестов, build/check:dist, migration/reset, lint без ошибок и
  все 45 pgTAP-проверок PASS на настоящем Supabase в одноразовом runner.
  Production job корректно skipped: PRODUCTION_DEPLOY_ENABLED не включён, remote secrets
  не настроены. Этот успешный CI подтверждает тестовую инфраструктуру, а не миграцию
  проекта владельца или Ready в Vercel. Рабочая Supabase БД не изменялась.
  Документирование результата публикуется отдельно с [skip ci]: код не меняется,
  повторять успешный полный тест только из-за записи результата не требуется.

Полный состав текущего исправления (включая оставшиеся с сессии 3 файлы):
`scripts/check-dist.mjs`, `scripts/check-dist.test.js`,
`supabase/tests/database/shared_trip_security_test.sql`, `README.md`,
`docs/cloud-deployment.md`, `docs/PROGRESS.md`.
Остаток для реальной публикации: Ready deployment Vercel из исправленного main и его
постоянный HTTPS-адрес. Доступ агента к Vercel API по-прежнему не подтверждён, настройки
production secrets/автоматических миграций не активировались. Дополнительных вопросов о
приватности нет. UI авторизации и общей синхронизации по-прежнему будущие этапы.

## Сессия 3: подключённые аккаунты и подготовка публикации

- Владелец создал Vercel-аккаунт и подключил GitHub; на скриншоте Supabase уже создан
  отдельный Healthy Free-проект в организации. Повторная регистрация не нужна.
- Подтверждён remote `https://github.com/pospyra/travel-organizer.git`, main Initial
  `55497d9`, локальная ветка совпала с remote. Saved Git Credential Manager позволяет
  обращаться к GitHub API; токен используется только в памяти и не записывается в исходники/логи.
- GitHub API показал `private=false`. Попытки переключить visibility отклонены HTTP 422:
  функция private недоступна для одного из collaborators/invitees. Единственный collaborator
  — pospyra/admin, приглашений нет. Вопрос владельцу о допустимости публичного кода задан;
  до ответа исправление в публичный remote не отправлялось. Ограничение GitHub не обходилось.
- Реальный [Actions-run 47060215530](https://github.com/pospyra/travel-organizer/actions/runs/47060215530)
  выполнил migration/reset/lint, но упал на pgTAP DELETE: платформа Storage запрещает прямое
  SQL-удаление без session setting. В SQL-тест добавлен `SET LOCAL storage.allow_delete_query=true`
  внутри BEGIN/ROLLBACK для синтетических метаданных без файлов. Production migration/RLS
  не изменены. Независимый review исправления — без замечаний. Новый полный CI ещё не запускался.
- Самостоятельно установлен и активирован Node 22.23.5 через nvm; npm.cmd 10.9.9.
  На Node 22: tests 8/8, build успешен, check:dist успешен, npm audit 0; git diff --check
  без ошибок (есть стандартное предупреждение LF→CRLF). Docker локально не устанавливался:
  для использования опубликованного сайта и проверки схемы в GitHub Actions он не нужен.
- Vercel в доступном браузере перенаправил на login, Vercel/Supabase CLI credentials и
  подключённые интеграции текущей сессии отсутствуют. Авторизация владельца в её браузере
  подтверждена сообщением, но доступ к настройкам агентом этим не подтверждён. Запрошена
  только ссылка Vercel/production URL, без паролей и ключей. Затем через GitHub commit status
  найден существующий проект `pospyras-projects/travel-organizer`, deployment
  `dpl_BQuA6S5tGxbXX53GbGqvTrgh5jyb` имеет failure. API deployment/logs без авторизации
  возвращает 403. Запрос ссылки больше не актуален; владельцу предложено передать последние
  строки Build Logs. Причина Vercel-ошибки не установлена; не подменять её причиной CI-ошибки.
- В cloud-deployment.md добавлен короткий путь Import → Deploy → production URL → установка
  на Android/iPhone; README актуализирован. Это текущий локальный UI без общей синхронизации.

Файлы сессии 3: `supabase/tests/database/shared_trip_security_test.sql`,
`docs/cloud-deployment.md`, `README.md`, `docs/PROGRESS.md`.
Остаток: решение о приватности GitHub, загрузка исправления/успешный CI, Vercel-публикация
и production URL, настройки сервисов для автоматических миграций/деплоя. Действия владельца
нужны для недоступных агенту аккаунтов; локальных установок от владельца не требуется.

## Сессия 2: подготовка бесплатного облака и обновления PWA

Отдельная задача владельца разрешила инфраструктуру GitHub/Vercel/Supabase и безопасное
PWA-обновление. Стек приложения сохранён; домашний сервер не нужен. Подробные действия:
[cloud-deployment.md](cloud-deployment.md). **Подготовка локальная; живой деплой не выполнен.**

### Выполнено и проверено

- Инициализирован локальный Git, ветка main. Установлен GitHub CLI 2.106.0 (winget,
  user scope); `gh auth status` подтверждает отсутствие входа. Коммит/remote/push не выполнялись.
- В devDependencies закреплены Supabase CLI 3.5.0 и PGlite 0.6.1 (только тесты,
  PostgreSQL WASM не входит в приложение). Пробный Vercel CLI удалён из зависимостей из-за
  уязвимых транзитивных пакетов; deployment использует официальный REST API без SDK.
- Чистый `npm ci`: 26 пакетов, аудит 27, 0 уязвимостей. `npm audit`: 0.
  Node здесь v20.19.0; npm предупредил о новом engines >=22.12.0. Установка завершилась,
  проверки прошли; CI и инструкция ориентированы на Node 22.12+ (локально на 22 ещё не запускали).
- `npm test`: 8/8, включая выполнение SQL/RLS в реальном PostgreSQL WASM, проверки
  owner/member/outsider/anon/revoked, Storage policies и same-trip FK; deployment mocked API
  и PWA lifecycle/fingerprint. После финального уточнения URL/NaN constraints целевой PG-тест
  повторён: 1/1. Нет подключения к рабочим данным или создания облачных тестовых пользователей.
- `npm run build`: 8 модулей, JS/CSS и sw.js созданы; `npm run check:dist` успешен.
  `supabase config validate`: valid=true, ошибок/предупреждений нет; JSON конфигурации и
  локальные Markdown-ссылки проверяются отдельно. Публичные материалы не входят в dist.
- Подготовлены SQL-миграция, закрытый bucket, RLS/RPC и Realtime INSERT/UPDATE.
  DELETE-события не публикуются из-за ограничений RLS у Realtime; клиентская сверка удалений
  ещё не реализована. Контракт: [supabase/schema-contract.md](../supabase/schema-contract.md).
- Подготовлен Actions pipeline: validation → актуальность main SHA → миграции → повторная
  актуальность SHA → Vercel того же коммита → ожидание production promotion. Production jobs
  сериализованы; PR без секретов. По умолчанию deployment выключен до заполнения GitHub
  Variable `PRODUCTION_DEPLOY_ENABLED=true`. Vercel Git-trigger отключён во избежание гонки.
- PWA использует content fingerprint index/manifest/icons/JS/CSS, cache-first оболочку
  своей версии и native waiting lifecycle. IndexedDB v1/имя базы не менялись. Проверено в
  браузере: две вкладки, несохранённая форма, ожидание после закрытия одной вкладки,
  активация после закрытия всех, сохранение 123 ₽ и HTML после обновления/offline reload.
  [Отчёт и скриншоты](checks/pwa-update.md). Ошибка подготовки первого UI-прохода разобрана
  главной сессией; успешный повтор проведён на той же версии исходников.
- Независимое ревью: замечания по стабильным UUID/path, nullable URL и очередности
  устаревших деплоев исправлены. После повторного просмотра подтверждённых дефектов нет.

### Осталось и что нужно от владельца

1. Владелец сообщил: GitHub-аккаунт есть, репозитория нет; Vercel/Supabase-аккаунтов нет.
   Зарегистрировать Free/Hobby, выполнить вход CLI/подключений, создать проекты и настроить
   секреты/переменные по инструкции. Токены/пароли не присылать в чат. Платные услуги не подключались.
2. Полный Supabase/Docker и pgTAP не выполнены: `supabase start` вернул
   `DockerLifecycleInspectError: docker: command not found (podman also not found)`.
   PGlite не подменяет это ограничение. Pipeline проверит pgTAP на стандартном GitHub runner
   перед remote миграциями; успешного Actions-run ещё нет. HTTP Auth/Storage/signed URL/Realtime
   с настоящими JWT и два телефона пока не проверены.
3. Настройки облака, автоматическая публикация и HTTPS-адрес ещё не активированы в аккаунтах.
   Ни локальные тесты, ни mock deployment API не являются доказательством реального деплоя.
4. UI остаётся локальным: Auth, работа с облачной БД/файлами и синхронизация ещё не подключены.
   Следующие разработки сохраняются из плана: сначала резервный экспорт/импорт локальных
   данных и account scope, затем клиентский Auth/общая поездка, outbox/синхронизация.
   Не удалять IndexedDB; localhost и production — разные origins, перенос не автоматический.

Блокирующие для удалённой настройки факты известны; дополнительных вопросов сейчас нет.
До публикации нужны действия владельца выше. Dev 5173 и preview 4173 снова запущены;
тестовые preview 4180/4181 остановлены. Постоянная доступность приложения будет обеспечиваться
облаком после активации, а не этими локальными процессами.

### Полный состав изменений сессии 2

- `.git/` — локальная инициализация (не файл для публикации).
- `.gitignore`, `.vercelignore`, `.env.example`, `vercel.json`.
- `.github/workflows/release.yml`.
- `package.json`, `package-lock.json`.
- `vite.config.js`, `src/main.js`, `src/pwa.js`, `src/pwa.css`, `src/pwa.test.js`.
- `scripts/check-dist.mjs`, `scripts/deploy-vercel.mjs`, `scripts/deploy-vercel.test.js`,
  `scripts/db-foundation.test.js`.
- `supabase/.gitignore`, `supabase/config.jsonc`, `supabase/schema-contract.md`,
  `supabase/migrations/20261203000100_shared_trip_foundation.sql`,
  `supabase/tests/database/shared_trip_security_test.sql`.
- `README.md`, `docs/implementation-plan.md`, `docs/cloud-deployment.md`, `docs/PROGRESS.md`.
- `docs/checks/pwa-update.md`, `docs/checks/pwa-update-baseline.png`,
  `docs/checks/pwa-update-waiting.png`, `docs/checks/pwa-update-one-tab.png`,
  `docs/checks/pwa-update-offline-preserved.png`.

Исходные materials и src/db.js не изменялись. Временные `.npm-audit.local`, `.pwa-dist.local`,
node_modules/dist и служебные снимки браузера игнорируются Git. Далее сохранён исторический
отчёт первой сессии; её запрет облачных работ заменён отдельной задачей сессии 2 выше.

## Архив первой сессии: локальный аудит и запуск

## Граница текущей сессии

Аудит, установка, локальный запуск, проверка существующих функций, исправление только
блокеров запуска, план и передача контекста. Подключение облака, публикация и реализация
дальнейших этапов не разрешены этой задачей. Рабочий стек сохраняется.

## Сделано

- [x] Прочитаны AGENTS.md, README, вся документация docs и исходники src/config/public.
- [x] Проанализированы оба локальных HTML и ссылка Google Maps, без изменения оригиналов.
- [x] `npm install`: 14 пакетов, аудит 15 пакетов, 0 уязвимостей; создан package-lock.json.
- [x] `npm test`: 2/2 теста (арифметика расходов и безопасные URL).
- [x] `npm run build`: Vite 7.3.8, 6 модулей, production assets и sw.js созданы.
- [x] Запущены dev `http://127.0.0.1:5173/` и preview `http://127.0.0.1:4173/`.
- [x] Подготовлен поэтапный план, README и NEXT_STEPS ссылаются на актуальный статус.
- [x] Независимое read-only ревью документации и инвентаризации; замечание о pending UI
  закрыто завершением проверок ниже. Ревью исправления SW завершено без замечаний:
  проверены весь vite.config.js, dist/sw.js и состав dist; приватные ответы не кешируются.
- [x] Статическая валидация: синтаксис JS, существование локальных ссылок, состав dist и UTF-8.
- [x] Браузерный smoke в размерах 390×844 и 1365×900: поездка create/edit, изоляция записей,
  расходы create/edit/delete и контрольный итог 1550 ₽, CSV-download, задачи create/toggle/delete,
  HTML upload/open после reload, PNG upload/open.
- [x] Независимая проверка исправленной production-сборки: обновлённый SW активирован,
  offline reload, открытие сохранённого HTML и создание расхода 75 ₽ без сети;
  повторный offline reload сохранил расход. Сеть восстановлена.

Доказательства команд и границы покрытия: [static-validation.md](checks/static-validation.md).
UI-сценарии, исходный сбой и повтор исправления со скриншотами: [local-smoke.md](checks/local-smoke.md).
Этап 0 завершён в границах локального аудита/запуска; ограничения ниже остаются будущими работами.

## Среда и воспроизведение

Windows/PowerShell, Node v20.19.0, npm 10.8.2. Установленный Node совместим с engines
Vite 7, но для следующей установки использовать рекомендованный README Node 22.12+ LTS.
Единственная прямая зависимость — devDependency Vite; остальные зависимости транзитивные.
`npm ci` → `npm test` → `npm run build`; затем отдельно `npm run dev` или `npm run preview`.
Preview запускается после build: первая попытка одновременно со сборкой вернула «dist does
not exist», повтор после сборки успешен. Это порядок команд, не дефект приложения.
Серверы текущей сессии не являются службами: при завершении процессов запустить заново.

В браузере воспроизведён блокер offline reload production: пустая страница, JS/CSS
`net::ERR_FAILED`, несмотря на наличие в CacheStorage. Диагностика в активном SW:
`cache.match(actualRequest)` вернул false для обоих assets с Origin, index fallback — true;
ответы Vite preview имеют `Vary: Origin`. В `vite.config.js` поиск precache изменён на
`c.match(e.request, {ignoreVary:true})`: кеш содержит только публичные файлы оболочки.
После правки `npm test` снова 2/2, build успешен (124 ms), первичная повторная проверка
нового SW подтвердила offline reload с непустым UI и статусом «Офлайн».
Независимый повтор на новой сборке подтвердил offline reload, открытие HTML и сохранение
созданного без сети расхода после следующей offline reload. Старый провал сохранён только
как свидетельство исходного дефекта, а не результат исправления.

В каталоге нет `.git`: git status/diff недоступны, commit/push/инициализация не выполнялись.
Локальные базы зависят от origin (протокол, имя хоста, порт); не путать dev и preview.
Не удалять пользовательскую IndexedDB и не импортировать демонстрационные данные поверх неё.
Служебные снимки браузера `.playwright-mcp/`, node_modules и dist исключены из будущего Git.

## Известные ограничения

- Это отдельная локальная база каждого устройства, без Auth, RLS, Storage и синхронизации.
  Защита доступа на сервере не реализована; проверять её сейчас негде.
- Интерактивный HTML-путеводитель требует JS и localStorage; sandbox блокирует JS,
  поэтому основные разделы не строятся. У списка точек остаётся текст, но не фильтры.
  Фото и внешние карты требуют сети. Исходные планы и ссылки не подменялись.
- PDF через iframe зависит от браузера; настоящие билеты/QR и реальные Android/iPhone
  ещё не проверены. Синтетический PDF был некорректен и удалён, валидный PDF-просмотр
  остаётся непроверенным. KML/KMZ и образцы билетов не предоставлены.
- Нет полного экспорта/восстановления, контроля quota, миграции в аккаунт и outbox.
  Имена категорий и плательщиков фиксированы; суммы используют Number.
- Версия precache определяется только именами JS/CSS: обновление только public/index
  может оставить старую оболочку. Обновление SW между версиями ещё требует проверки.
- Нет автоматизированного e2e-набора, CI, HTTPS-хостинга и проверки установки на телефоны.
- `bpmgen validate` неприменим: проект Vite, BPMSoft-схем/конфигурации bpmgen нет.

В тестовом браузере оставлены только синтетические поездки и записи для воспроизведения:
dev «Проверка 03.12.2026» (после удаления RUB-расхода — 550 ₽, HTML и PNG), preview
«PWA smoke 03.12.2026» (HTML и расход 75 ₽). Реальные материалы не импортировались.

## Следующая сессия

Выполнить **этап 1: надёжная локальная основа и сохранность данных** из плана.
Начать с резервного экспорта и проверки восстановления существующей IndexedDB v1;
затем миграции/ошибки хранилища, SW и повторяемый smoke на отдельном тестовом origin.
Этапы 2–8 пока не начинать. После каждой задачи обновлять этот файл: изменения,
команды и результаты, ограничения, следующий шаг; сведения о реальных документах не писать.

Сейчас действий пользователя и блокирующих вопросов нет. Перед облачным этапом отдельно
понадобятся способ входа/приглашения и объём файлов; перед публикацией — аккаунты владельца
и модели телефонов. Ключи создаются и вводятся владельцем локально, не в переписке.

## Файлы текущей сессии

- `package-lock.json` — воспроизводимый набор зависимостей.
- `vite.config.js` — исправление офлайн-запуска из precache при Vary: Origin.
- `.gitignore` — исключение служебных артефактов браузера.
- `README.md`, `docs/NEXT_STEPS.md` — актуальные ссылки и сведения о запуске/материалах.
- `docs/implementation-plan.md`, `docs/PROGRESS.md` — план и контекст следующих сессий.
- `docs/checks/static-validation.md` — команды, результаты и границы проверок.
- `docs/checks/local-smoke.md` — браузерные сценарии до/после исправления и тестовые данные.
- `docs/checks/dev-desktop-home.png`
- `docs/checks/dev-mobile-home.png` — форма новой поездки.
- `docs/checks/dev-mobile-persisted-home.png`
- `docs/checks/dev-mobile-expenses.png`
- `docs/checks/dev-mobile-tasks.png`
- `docs/checks/dev-mobile-html-viewer.png`
- `docs/checks/dev-png-viewer.png`
- `docs/checks/preview-html-online.png`
- `docs/checks/preview-online-home.png`
- `docs/checks/preview-offline-failed.png` — исходный дефект до исправления.
- `docs/checks/preview-offline-passed.png`
- `docs/checks/preview-offline-html.png`
- `docs/checks/preview-offline-expense-persisted.png`

Исходники src, схема IndexedDB и исходные материалы не изменялись; исправлен только
генератор service worker в vite.config.js, без замены стека.
