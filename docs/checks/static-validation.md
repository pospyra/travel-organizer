# Локальная валидация — 03.12.2026

Среда: Windows PowerShell, Node v20.19.0, npm 10.8.2.
Команды выполнялись в корне проекта, не в облаке.

| Команда / проверка | Фактический результат |
| --- | --- |
| `npm install` | Exit 0; added 14 packages, audited 15, 0 vulnerabilities; Vite 7.3.8; создан package-lock.json |
| `npm test` | До исправления и после: exit 0; 2 tests, 2 pass, 0 fail: currency totals; reject active URL schemes |
| `npm run build` | После исправления: exit 0; 6 modules transformed; index.html, CSS/JS с хешами, sw.js 0,94 kB; built in 124ms |
| `npm run dev -- --host 127.0.0.1 --port 5173 --strictPort` | Vite ready, http://127.0.0.1:5173/; браузер открыл приложение |
| `npm run preview -- --host 127.0.0.1 --port 4173 --strictPort` | После завершения build сервер запущен на http://127.0.0.1:4173/ |
| `node --check` для src/main.js, src/db.js, src/model.js, vite.config.js | Все exit 0 |
| Проверка локальных Markdown-ссылок README, NEXT_STEPS, SPEC, плана и PROGRESS скриптом Node fs | Отсутствующих целей: 0 на момент проверки |
| Осмотр dist | assets, index.html, sw.js, manifest.webmanifest, icon.svg, icon-192.png, icon-512.png; materials отсутствует |
| Проверка UTF-8 изменённых Markdown и AGENTS.md | Символов замены U+FFFD: 0 |

Первая попытка preview была запущена до окончания build и завершилась `dist does not exist`.
Повтор в правильной последовательности успешен. Для онлайн-запуска исправления не требовались;
позже в vite.config.js исправлен обнаруженный блокер офлайн-запуска оболочки.
`npm ci` отдельно не запускался: в этой сессии проверена первая установка через npm install.
Тесты покрывают только модель сумм и URL, а не безопасность всего приложения.
Нулевой результат npm audit относится к установленным зависимостям, не заменяет RLS/пентест.
После изменения vite.config.js тесты и сборка повторены; браузерные результаты фиксируются
отдельно в [local-smoke.md](local-smoke.md), включая исходный сбой и исправленную версию.

Git diff/status недоступны: каталог не является Git-репозиторием. BPMSoft/bpmgen здесь
не используются, `bpmgen validate` неприменим. Серверные/RLS-тесты, деплой и реальные
телефоны не проверялись; облачные сервисы не подключены.
