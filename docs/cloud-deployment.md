# Бесплатное облачное размещение: регистрация и настройка

## Текущее состояние и короткий путь к телефону

Обновлено 03.12.2026 после регистрации владельца: GitHub-репозиторий
`pospyra/travel-organizer` уже создан и содержит main; Vercel-аккаунт создан и GitHub
подключён; в Supabase созданы Free-организация и проект (Healthy на скриншоте).
Через GitHub commit status найден и [проект Vercel](https://vercel.com/pospyras-projects/travel-organizer):
первый deployment `dpl_BQuA6S5tGxbXX53GbGqvTrgh5jyb` завершился ошибкой.
Повторно создавать аккаунты/организацию/проект не нужно. Постоянный рабочий адрес:
**[travel-organizer-omega.vercel.app](https://travel-organizer-omega.vercel.app/)**.
HTML, манифест, иконки и SW проверены без входа Vercel; владелец подтвердил установку
в Chrome на Android. Для установки сразу перейти к шагу 4: новая сборка не нужна.
Healthy у Supabase подтверждает работу БД; общая клиентская синхронизация ещё не реализована.

Для работы приложения после публикации не нужен включённый домашний компьютер.
Локальные Node/Git/CLI — инструменты разработчика. Node 22.23.5 установлен и выбран
агентом; установка Docker на компьютер владельца для публикации не требуется.
Полную проверку схемы выполняет одноразовый GitHub runner, который затем завершается.

1. Причины двух Vercel failures установлены по логам владельца: `check-dist.mjs` отклонял
   автоматически добавленные `VITE_VERCEL_GIT_REPO_ID` и затем
   `VITE_VERCEL_OBSERVABILITY_CLIENT_CONFIG`. Перечень служебных переменных платформы
   меняется, поэтому его больше не используют как перечень клиентских настроек.
   Vite явно экспортирует только `VITE_SUPABASE_URL` и `VITE_SUPABASE_PUBLISHABLE_KEY`;
   автоматическая публикация всех `VITE_*` отключена. Пространство `VITE_VERCEL_*`
   допускается только как окружение сборщика и не экспортируется приложением в клиент.
   Запрет неизвестных VITE-настроек приложения и проверки файлов/секретов в dist сохранены.
2. Проверить Hobby, branch `main`, Framework Vite, Root Directory `.`, Node 22.x.
   Install Command `npm ci`; Build Command и Output Directory брать из `vercel.json`
   (`npm test && npm run build && npm run check:dist`, `dist`). Для текущего локального
   UI переменные Supabase не нужны: облачный вход/синхронизация ещё не реализованы.
3. После загрузки исправления в GitHub открыть существующий проект → Deployments →
   Create Deployment (возможно в меню `…` возле заголовка) → выбрать **main / последний коммит**
   → Create Deployment. Не повторять старый Initial-коммит через Redeploy: в нём нет исправления.
   [Официальный порядок создания сборки из ветки](https://vercel.com/changelog/manually-create-deployments-by-commit-or-branch-in-the-dashboard).
   Дождаться Ready, открыть Visit. На странице проекта → Domains взять
   постоянный production адрес `https://…vercel.app`. Не использовать localhost или
   уникальную ссылку отдельной сборки как постоянный адрес установленной PWA.
4. Открыть **https://travel-organizer-omega.vercel.app/** на телефоне и обновить страницу.
   Android/Chrome: меню → «Установить приложение»
   или «Добавить на главный экран». iPhone/Safari: «Поделиться» → «На экран Домой».
   Сначала открыть онлайн, добавить обезличенный тестовый файл, затем проверить перезапуск
   без сети. После установки компьютер можно выключить. Официальные инструкции:
   [Android/Chrome](https://support.google.com/chrome/answer/9658361?co=GENIE.Platform%3DAndroid&hl=ru),
   [iPhone/Safari](https://support.apple.com/ru-ru/guide/iphone/iphea86e5236/27/ios/27).

   Если Chrome пишет «Это приложение нельзя установить», проверить **конкретный адрес**:
   уникальная ссылка отдельного deployment может быть защищена Vercel Authentication.
   У проекта подтверждён такой случай: HTML/manifest/icons/sw без авторизации возвращали
   302 на SSO, хотя владелец видел интерфейс после входа в Vercel. Нужен постоянный адрес
   **Domains → Production**, на котором оболочка и её ресурсы доступны без входа Vercel.
   У проверенного production `travel-organizer-omega.vercel.app` такой защиты нет:
   владельцу удалось установить приложение, менять настройки не требуется.
   Если в будущем production также перенаправляет на SSO, в настройках проекта открыть Deployment
   Protection → Vercel Authentication и убрать защиту публичной оболочки; не отключать RLS
   и не делать Storage публичным. Это не требует платного домена или платного тарифа.
   Не очищать данные браузера: смена hostname не переносит существующую IndexedDB.
   [Диагностический отчёт](checks/pwa-installability.md).
5. Для автоматических последующих релизов выполнить разделы 5–6 ниже: добавить настройки
   только в панели сервисов, включить `PRODUCTION_DEPLOY_ENABLED=true` последней и запустить
   workflow вручную один раз. Vercel Git-trigger специально выключен: он не должен
   публиковать клиент параллельно с миграциями. Ручной первый Import возможен отдельно.

GitHub-репозиторий публичный; 03.12.2026 владелец явно разрешил оставить исходный код открытым.
Предыдущая попытка агента сделать его приватным отклонена GitHub
с HTTP 422: private visibility недоступна для одного из collaborators/invitees. Проверено:
единственный collaborator — владелец, приглашений нет. Причину ограничения аккаунта нужно
уточнять в GitHub; не делать выводов о стране/тарифе по одному сообщению API. Согласование
публичного исходного кода получено; личные материалы и секреты из Git по-прежнему исключены.

Первый Actions-run выявил ошибку теста удаления Storage: новый Supabase блокирует прямой
SQL DELETE даже в тесте. Исправление подготовлено только внутри транзакции pgTAP,
политики рабочей БД не ослаблялись. Оба исправления отправляются в main после локальных
проверок и независимого ревью. Полный облачный
[run 47104984664](https://github.com/pospyra/travel-organizer/actions/runs/47104984664)
для текущего исправления 2f966ae прошёл: 12 Node-тестов (включая реальный Vite-бандл),
сборка, lint и 45 pgTAP-проверок.
Production job skipped, поэтому миграция проекта владельца и реальный Vercel Ready
этим запуском не подтверждаются. Для первого просмотра нужен новый deployment main из шага 3.

Это публикация **текущего прототипа**: на каждом устройстве пока отдельные данные.
Совместный доступ двух аккаунтов появится после реализации клиентского Auth/синхронизации.
Не очищать прежнюю локальную базу: смена localhost на vercel.app не переносит её автоматически.

Далее — полная инструкция для разработчика. На Windows можно вызывать `npm.cmd` вместо
`npm`, если PowerShell блокирует npm.ps1; менять ExecutionPolicy не требуется.

Дата проверки источников: 03.12.2026. Архитектура: публичный исходный код GitHub → GitHub Actions →
Supabase Free (миграции) → Vercel Hobby (клиент). IndexedDB остаётся на устройствах.
После публикации домашний компьютер не участвует в работе приложения. Docker нужен
только для проверки схемы разработчиком/в CI, не для обслуживания приложения.

Критерии этого изменения: воспроизводимый pipeline для main, секреты вне исходников/клиента,
миграция с RLS и private Storage, проверка прав на сервере, обновление PWA без очистки
IndexedDB и без перезагрузки незавершённых форм. Фактический статус — в [PROGRESS](PROGRESS.md).

**Важно:** сейчас UI всё ещё локальный. Наличие Supabase-проекта, таблиц и переменных
окружения само по себе не включает вход и синхронизацию. Эти функции, импорт существующей
IndexedDB в аккаунт и outbox выполняются отдельными этапами [плана](implementation-plan.md).
Не считать первый HTTPS-деплой готовым совместным приложением.

## 1. Подготовить компьютер

Использовать Node 22.12+ LTS. В корне проекта:

```powershell
npm ci
npm test
npm run build
npm run check:dist
npx --no-install supabase config validate
```

Supabase CLI 3.5.0 закреплён в devDependencies. Его конфигурация — `supabase/config.jsonc`;
инструкции старого CLI с config.toml/неявным remote target здесь не использовать.
GitHub CLI установлен через `winget install --id GitHub.cli --exact --scope user`.
Если `gh` не найден — открыть новый терминал после установки. Войти самостоятельно:

```powershell
gh auth login --hostname github.com --git-protocol https --web
gh auth status
```

Для полного Supabase-теста нужен Docker с запущенным engine. Проверять только локальную
одноразовую БД; `db reset` никогда не выполнять с `--remote`:

```powershell
npx --no-install supabase start
npx --no-install supabase db reset
npx --no-install supabase db lint --schema public,private --fail-on error
npx --no-install supabase test db
npx --no-install supabase stop
```

Без Docker `npm test` всё равно исполняет миграцию и RLS в PostgreSQL WASM (PGlite)
с моделями служебных схем Auth/Storage. Это полезная локальная проверка SQL и прав,
но не замена pgTAP на Supabase, проверки signed URLs, HTTP API и двух реальных аккаунтов.

## 2. GitHub-репозиторий исходного кода

Для текущего проекта этот раздел уже выполнен: remote — `pospyra/travel-organizer`, main
загружен, открытый исходный код согласован владельцем. Команды ниже — только для создания
нового репозитория с нуля; повторно запускать их для существующего проекта не нужно.
Проверить список файлов. `materials` HTML/ссылка, .env, .vercel и локальные данные исключены;
`materials/README.md` допустим. Личные материалы и секреты не добавлять в исходный код.

```powershell
git status --short
git check-ignore materials/*.html
git add .gitignore .vercelignore .env.example AGENTS.md README.md docs index.html package.json package-lock.json public src vite.config.js vercel.json .github scripts supabase materials/README.md
git diff --cached --name-only
git diff --cached --check
git commit -m "Prepare free cloud deployment and safe PWA updates"
gh repo create travel-organizer --public --source=. --remote=origin
git push -u origin main
```

Имя `travel-organizer` можно заменить. Если такое имя уже занято, выбрать новое; не удалять
существующий репозиторий. Первый push запустит только validation: production отключён,
пока переменная `PRODUCTION_DEPLOY_ENABLED` не равна `true`. Это позволяет импортировать
уже заполненный репозиторий в Vercel, а затем настроить доступы без преждевременных миграций.
При первом создании через GitHub UI не добавлять README
и .gitignore повторно; привязать пустой remote через `git remote add origin HTTPS_URL`.

## 3. Зарегистрировать Supabase Free

1. Открыть [Supabase Dashboard](https://supabase.com/dashboard), Sign up / Continue with GitHub.
2. Создать личную организацию на **Free**, затем отдельный проект для приложения.
   Не выбирать Pro/платный compute/branching/add-ons. Выбрать доступный регион ближе
   к пользователям; с обоих устройств позже проверить доступность из стран поездки.
3. Сгенерировать пароль БД и сохранить в менеджере паролей. Это не пароль входа путешественника.
4. В настройках проекта найти project reference (20 букв), URL и **publishable** client key.
   Не использовать `secret`/`service_role` для браузера. Скопировать значения только в места
   из таблицы ниже, не в чат/репозиторий.
5. В настройках Auth отключить публичную самостоятельную регистрацию для приложения на двоих.
   Когда будет реализован вход, создать каждому отдельного подтверждённого пользователя
   через Dashboard → Authentication → Users → Add user, с индивидуальным паролем.
   Не выдавать второму путешественнику административный доступ к Supabase вместо Auth-аккаунта.
6. Для первоначального входа двух заранее созданных пользователей достаточно email/password.
   Magic links/почтовые приглашения/сброс пароля через email пока не обещать: встроенная почта
   ограничена адресами команды проекта и лимитом отправок. Свой SMTP сейчас не подключается.
7. После получения стабильного Vercel-адреса задать Auth Site URL `https://PROJECT.vercel.app`,
   Redirect URLs — только этот origin и нужный localhost для разработки. Не добавлять
   произвольный wildcard production/preview URL. Для password flow редиректы могут не
   использоваться; список нужен до добавления OAuth/email flow.

Войти CLI (открытие браузера и подтверждение выполняет владелец):

```powershell
npx --no-install supabase login
npx --no-install supabase projects list
npx --no-install supabase link PROJECT_REFERENCE
npx --no-install supabase db push --remote --dry-run
```

Последняя команда только показывает будущие миграции. Реальное применение после успешной
проверки SQL выполнит pipeline. Для разового ручного применения той же версии:
`npx --no-install supabase db push --remote --yes`; пароль вводить в защищённом запросе CLI.
Не выполнять `db reset --remote`, не копировать SQL вручную в Dashboard параллельно с CLI
и не редактировать уже применённый migration-файл: исправления — следующая миграция.

## 4. Зарегистрировать Vercel Hobby и привязать GitHub

1. Открыть [Vercel signup](https://vercel.com/signup), выбрать личное использование **Hobby**,
   войти через GitHub. Не выбирать Pro Trial/платную команду, домен и дополнительные продукты.
2. Add New → Project → подключить Vercel GitHub App **только к созданному репозиторию**.
   Приватность репозитория не делает HTML/JS опубликованного сайта приватными.
3. Создать проект из этого репозитория. Preset Vite, корень `.`, Node 22.x,
   install `npm ci`, build/output берутся из `vercel.json`. Production branch — `main`.
   Первый ручной Import может опубликовать локальный прототип; общих данных в нём ещё нет.
4. `git.deploymentEnabled:false` намеренно отключает отдельный Vercel Git-trigger.
   Последующие автоматические публикации выполняет GitHub Actions через официальный REST API,
   **после** миграций, с точным SHA. Не включать второй независимый автодеплой.
5. Записать Project ID/имя, Team ID (если проект принадлежит Hobby team).
   Создать Vercel Access Token с доступом только к нужному scope и сроком действия.
6. В Settings → Environment Variables добавить только две публичные переменные ниже
   для Production. Preview не должен работать с production БД; отдельный тестовый проект
   либо оставить его переменные пустыми. Изменение env требует новой сборки.
7. Использовать постоянный production alias `https://PROJECT.vercel.app` для обоих людей
   и установки PWA; уникальные URL отдельных deployments не являются постоянным адресом данных.
   Купленный домен не нужен. Настройки защиты preview не должны блокировать production
   для второго пользователя или загрузку manifest/sw; авторизация данных будет в Supabase.

Vercel CLI не является зависимостью приложения: для CI достаточно небольшого Node-скрипта
`scripts/deploy-vercel.mjs` на стандартном fetch и официального REST API. Пробная установка
полного CLI принесла уязвимые транзитивные dev-пакеты и была удалена. GitHub/Supabase CLI
используются напрямую; сторонний сервис деплоя не нужен.

## 5. Где хранить настройки

GitHub repo → Settings → Secrets and variables → Actions. Для секретов можно использовать
`gh secret set NAME --repo OWNER/REPO` с интерактивным вводом, без значения в командной строке.

| Значение | Где | Назначение |
| --- | --- | --- |
| SUPABASE_ACCESS_TOKEN | GitHub Actions Secret | CLI account token; доступ к нужному проекту, не клиентский ключ |
| SUPABASE_DB_PASSWORD | GitHub Actions Secret | Пароль БД для миграций |
| SUPABASE_PROJECT_REF | GitHub Actions Variable | Reference production проекта |
| VERCEL_TOKEN | GitHub Actions Secret | Создание и проверка production deployment |
| VERCEL_PROJECT_ID | GitHub Actions Variable | ID существующего проекта |
| VERCEL_PROJECT_NAME | GitHub Actions Variable | Имя проекта |
| VERCEL_TEAM_ID | GitHub Actions Variable, если нужен | Scope проекта; для personal без team оставить пустым |
| PRODUCTION_DEPLOY_ENABLED | GitHub Actions Variable | Установить `true` последней, после настройки проектов/секретов; без неё только validation |
| VITE_SUPABASE_URL | Vercel Production env, локально .env.local | Публичный API URL для клиента общих поездок |
| VITE_SUPABASE_PUBLISHABLE_KEY | Vercel Production env, локально .env.local | Публичный ключ Supabase для браузера |

В стандартном Vite все `VITE_*` предназначены для браузера. В этом проекте автоматический
экспорт отключён: явно передаются только две настройки приложения из таблицы выше.
Значения этих двух настроек публичные. Переменные `VITE_VERCEL_*` используются платформой
при сборке, но не добавляются в клиентский `import.meta.env` конфигурацией приложения.
Пароли, service_role, `sb_secret_*`, CLI-токены не помещать в клиентские настройки.
.env.local/.vercel не коммитятся; файл .env.example пустой.
Production-секреты не доступны PR-validation и не выводятся в лог. Доступ к изменению main
и workflow давать только доверенному владельцу: код, выполняемый с секретами, должен быть проверен.
Не включать shell tracing/debug с секретами; при утечке отозвать/заменить токен, а не только удалить файл.

## 6. Первый запуск автоматического развёртывания

```powershell
gh workflow run release.yml --ref main --repo OWNER/REPO
gh run list --repo OWNER/REPO
```

`.github/workflows/release.yml` выполняет:

1. Без production-секретов: npm ci, unit/PG-WASM tests, build, проверку состава dist,
   одноразовый Supabase в Docker, db reset/lint/pgTAP, остановку локальных контейнеров.
2. Только main, при `PRODUCTION_DEPLOY_ENABLED=true` и после успешной валидации: проверку наличия всех настроек,
   link production Supabase → dry-run → применение новых миграций.
3. POST Vercel deployment с `target:production` и **SHA того же коммита**, ожидание
   READY и назначения production alias / PROMOTED. Успешный HTTP POST сам по себе не считается деплоем.

Первый запуск после заполнения настроек выполняется командой выше; дальнейший `git push`
в main запускает тот же процесс автоматически.
Production job сериализован и не отменяет начатую миграцию при новом push; ожидающие старые
запуски GitHub может заменить более новым. Перед миграцией и повторно перед публикацией SHA
сравнивается с текущим origin/main: запоздавшая проверка старого коммита не откатывает сайт.
Если main изменился во время миграции, её не прерывают, а клиент опубликует следующая актуальная
задача. PR не получает production-секреты и не публикуется.
Если SQL-тест/миграция падает, публикация не начинается. При ошибке Vercel предыдущий сайт
остаётся доступным; уже применённая миграция автоматически не откатывается. Поэтому schema
changes только совместимые с предыдущим клиентом: add → deploy → migrate data → remove позднее.
Хранить миграции в Git; не делать разрушительные изменения без резервной копии и отдельной задачи.

При переповторе `workflow_dispatch` выбрать main. Не делать ручной redeploy старого клиента
после несовместимой миграции. Полный pipeline пока нельзя считать настроенным в аккаунтах,
пока нет реального успешного запуска Actions и доступного HTTPS-адреса.

## 7. Проверить доступ и сохранность PWA

После применения миграции bucket `travel-documents` должен иметь `public=false`.
RLS включён у всех app-таблиц, изменения membership доступны только owner RPC.
Контракт полей/операций и ограничения — [schema-contract](../supabase/schema-contract.md).
В CI Auth, REST и Storage проверяются на одноразовом проекте. Повторите приёмку на рабочем
проекте с обезличенными файлами после проверки истории миграций и приватности bucket.
Для ручной приёмки на телефоне скачайте резервную копию с главной, войдите через «Общие
поездки» и создайте поездку. Добавьте ID второго аккаунта, который отображается после его
входа. На компьютере обновите список, скачайте файл, проверьте содержимое и повторите в
обратном направлении. Проверьте повторный вход, доступность локального файла в авиарежиме
и восстановление копии в отдельном профиле браузера.

На двух телефонах установить приложение с одного постоянного production origin.
Обновление оболочки имеет content hash, включающий index, manifest, иконки и JS/CSS.
Новое SW ждёт закрытия **всех** окон приложения: уведомление предлагает сохранить форму,
закрыть вкладки/PWA и открыть снова. Принудительного reload, skipWaiting и очистки IndexedDB нет.
Проверка: сохранить расход и синтетический файл → оставить форму открытой → опубликовать
обновление → форма не сброшена → сохранить → закрыть все окна → открыть → данные/файл
сохранились → авиарежим → перезапуск/просмотр. Приватные API/документы не попадают в SW-кеш.

**Смена localhost на vercel.app или смена домена — другой origin, а не обновление PWA.**
Прежняя IndexedDB остаётся на прежнем origin и сама не переносится. Не очищать старый браузер;
до перехода с реальными данными нужен этап экспорта/импорта из плана. ОС всё равно может
удалить локальные данные: важные оригиналы отдельно хранить в системных файлах и резервной копии.

## 8. Стоимость, ограничения и альтернатива

[GitHub Free](https://docs.github.com/en/get-started/learning-about-github/githubs-plans)
поддерживает приватный репозиторий. Actions приватного репозитория расходует включённую
квоту; использовать стандартный ubuntu runner, не larger/self-hosted. Настроить нулевой
бюджет с остановкой расхода для Actions, где это доступно, и не включать платный overage.
Не хранить тяжёлые CI artifacts и не запускать бесполезные scheduled jobs.
[Официальный billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions).

[Vercel Hobby](https://vercel.com/docs/plans/hobby) бесплатен с ограничениями (включая
отсутствие командных функций разработки); два пользователя приложения не требуют двух
платных developer seats. При превышении лимитов возможна остановка до сброса квоты.
Не покупать домен, Analytics add-ons или Pro ради этого проекта.

[Supabase Free](https://supabase.com/pricing): 500 МБ БД, 1 ГБ файлов, 5 ГБ egress и
5 ГБ cached egress; проект может приостанавливаться после недели неактивности, максимум
два активных бесплатных проекта. Это ограничение доступности: хранить важные билеты офлайн,
контролировать объём и иметь независимые оригиналы. Не обходить паузу искусственным cron-пингом.
Платные backup/PITR/branching не подключены; резервирование нужно организовать отдельно.
[Ограничения встроенной Auth-почты](https://supabase.com/docs/guides/auth/auth-smtp).

Ближайшая бесплатная альтернатива — **Cloudflare Pages + тот же Supabase**:
[Pages Free](https://developers.cloudflare.com/pages/platform/limits/) даёт Git-деплой
и 500 сборок в месяц. Для статической оболочки подходит, но не убирает регистрацию,
RLS, Storage, офлайн-очередь или ограничения Supabase. Оснований считать его одновременно
проще и надёжнее для этого проекта сейчас нет; сохраняем выбранный Vercel. Один GitHub
Pages для приватного исходного репозитория на GitHub Free не заменяет эту схему размещения.
