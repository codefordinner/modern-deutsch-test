# ARCHITECTURE.md

## Структура репозитория
```
/
├─ server.ts                 dev/prod-сервер «всё в одном»: БД (db push + seed) + API + (Vite middleware | статика frontend/dist), порт 3000
├─ package.json              корневые скрипты (dev/build/start/lint)
├─ .nvmrc, .env.example      Node 22; описание переменных окружения
├─ README.md, AGENTS.md      быстрый старт; правила разработки
├─ .github/workflows/        CI: сборка backend+frontend, push Docker-образов в GHCR
├─ backend/
│  ├─ prisma/schema.prisma   Category, Word, Picture, PictureDescriptionHistory, AnalyticsEvent, Setting, AiDailyUsage, AiErrorLog, AiBulkJob, AudioCache, AudioRegenerationJob, LearnerProgress, ReminderSettings, TelegramUser, TelegramChallenge, UserSession (SQLite)
│  ├─ prisma/seed.ts         стартовые категории/слова (только в пустую БД)
│  ├─ entrypoint.sh          prisma db push → node dist/index.js
│  └─ src/
│     ├─ index.ts            отдельный запуск бэкенда (порт 3001, за nginx)
│     ├─ api.ts              сборка роутера /api (порядок монтирования важен)
│     ├─ db.ts               PrismaClient
│     ├─ middleware/         auth (Telegram session cookie), csrf (Origin/Referer), normalizeWordBody
│     ├─ routes/             telegram-auth, users-admin, words, words-admin, categories, pictures, audio, analytics, settings, internal
│     └─ services/           audio, audioSettings, aiSettings + ai/{gemini,picture,words}, aiBulkJobs, aiUsage, wordImport, wordImportService, wordCategories, partOfSpeech, hilfsverb, backfill*, reminders, srs*, userAgent
├─ packages/shared/            @sprachfunke/shared (TypeScript, CJS/ESM): SRS-синхронизация/веса, типы Word, enum’ы и общие списки
├─ packages/telegram-bot/       общий long-polling бот; обработчик подтверждения входа, без доступа к SQLite
├─ deploy/                       примеры Quadlet и runbook (не применяются автоматически)
└─ frontend/
   ├─ nginx.conf, Dockerfile статика + прокси /api → app-backend:3001
   ├─ public/                favicon, manifest.webmanifest, sw.js, icons/
   └─ src/
        ├─ main.tsx, App.tsx   вход, ErrorBoundary, глобальная оболочка, тема, счёт
       │  ├─ config/tabs.ts   единый registry вкладок и их возможностей
       │  └─ components/routing/TrainerContent.tsx  выбор содержимого вкладки
      ├─ types.ts            общие типы
       ├─ api/                request.ts + доменные модули (telegramAuth, adminUsers, dictionary, adminWords, analytics, audio, settings, srs), client.ts (совместимый фасад), queryCache.ts
      ├─ hooks/              useDictionary, useSRSProgress, useSrsWeightsSync, useSrsSync, useScores, useHashRoute,
      │                      useUISettings, usePersistentState, useServiceWorkerUpdates, use{Words,Verbs}QuizEngine
      ├─ utils/              чистая логика (см. «Утилиты»)
      ├─ components/         Navbar, *Trainer (включая PictureDescriptionTrainer), admin/, words/, verbs/, numbers/, time/, articles/, srs/,
       │                      Modal, ModeSwitch, ToolbarButton, FeedbackBox, GeneralSettingsPage,
       │                      ToastHost, ArticleText, UmlautBar, …
      └─ styles/             components.css, import-export.css, features.css, srs-settings.css, layout.css, mobile.css (последним)
```

## Модель данных
- **Category** `{id, name, normalizedName, icon, color, isBuiltin}` — основная связь 1:N с **Word** (`categoryId`) и дополнительная связь M:N через `extraCategories` (каскадное удаление основной категории).
- **Word** `{de, normalizedDe, ru, hint, partOfSpeech, plural, feminine, praeteritum, partizip2, hilfsverb ('haben'|'sein'), requiredCase, praesensIch, praesensDu, praesensErSieEs, praesensWir, praesensIhr, praesensSie, categoryId}`. `requiredCase` используется в режиме управления глаголов и принимает `nominativ|akkusativ|dativ|genitiv`. Формы Präsens хранятся отдельными полями, а не вложенным объектом.
  `partOfSpeech` ∈ noun|verb|adjective|adverb|other (валидируется в API; пусто → выводится `inferPartOfSpeech`).
- **AnalyticsEvent** `{eventType: visit|tab_switch|quiz_answer, trainerType, isCorrect, learnerId, visitorId (legacy), ipAddress, userAgent, browser, os, device, timestamp}`; новые события требуют Telegram-сессию и используют внутренний ID ученика (не Telegram ID), публичная запись ограничена rate limit и принимает только известные типы событий. Админская аналитика исключает legacy-события без `learnerId`; поле `visitorId` оставлено только для чтения старых записей.
- **Setting** `{key, value (JSON), updatedAt}` — общие настройки, редактируемые в админке. Ключи: `srsBoxWeights`, `srsPromotionThreshold`, `audioSettings` и `aiSettings` (провайдер Gemini, зашифрованный AES-256-GCM API-ключ, общий лимит запросов в минуту и registry профилей `{profileId: {model, prompt}}`). AI-ключ никогда не возвращается клиенту; старый открытый ключ мигрируется при первом чтении.
- **AiErrorLog** `{operation, profileId, model, errorCode, providerStatus, message, prompt, response, durationMs, queueWaitMs, createdAt}` — журнал вызовов AI-операций для админки; промпт и ответ очищаются от API-ключей и inline-изображений и ограничиваются 50 КБ. Список не включает крупные промпты и ответы; детали загружаются отдельно.
- **AiBulkJob** `{id, ownerId, quotaDay, operation, resourceId, status, total, completed, count, result, error, createdAt, startedAt, finishedAt}` — устойчивый статус фоновых AI-задач, включая проверку и форматирование ученических ответов; ученические задачи доступны только владельцу. `startedAt` фиксирует фактический запуск; незавершённые при рестарте становятся ошибкой `AI_JOB_INTERRUPTED`, их резерв квоты возвращается; хранятся последние 100 задач.
- **TelegramUser** `{id, telegramId, isAdmin, isBanned, createdAt, updatedAt}` — Telegram-аккаунт ученика; `isAdmin` управляет показом вкладки админки, `isBanned` блокирует вход и действующие сессии.
- **LearnerProgress** `{userId, data (JSON), revision, createdAt, updatedAt}` — SRS-прогресс, счёт, настройки и отметка прохождения обучения Telegram-пользователя. `revision` используется для optimistic locking.
- **ReminderSettings** `{userId, mode, times (JSON), days (JSON), timezone, lastSentSlot, snoozeUntil}` — личное расписание Telegram-напоминаний пользователя; в `times` хранится массив групп `{time, days}`, чтобы разные времена могли иметь разные дни; старые записи с отдельными массивами `times`/`days` читаются обратно совместимо. Дни недели: воскресенье `0` … суббота `6`.
- **Picture** `{id, title, description, dataUrl, isActive, createdAt, updatedAt}` — изображения режима «Описание картинки».
- **PictureDescriptionHistory** `{id, learnerId, jobId (unique), pictureId nullable, pictureTitle, pictureUpdatedAt, answer, result (JSON), score, createdAt, viewedAt nullable}` — долговечная личная история только успешно проверенных ученических ответов. Связь с аккаунтом каскадная, удаление картинки оставляет запись и название; исходный файл в истории не копируется. `jobId` обеспечивает идемпотентность, `viewedAt` синхронизирует просмотр между устройствами.
- **AudioCache** `{cacheKey, kind ('word'|'sentence'), text, audio (WAV), mimeType}` — постоянный серверный кэш Piper. Отсутствующая запись генерируется при первом прослушивании. Ключ учитывает выбранный голос и параметры синтеза. `AudioRegenerationJob` хранит фоновую регенерацию слов, прогресс и время; задача возобновляется после перезапуска backend.
- Прогресс ученика кэшируется в `localStorage`; настройки режимов тренажёров при Telegram-входе загружаются в память из `LearnerProgress` и не записываются в браузер. Локальные настройки устройства не импортируются в аккаунт.

## Переменные окружения
См. `.env.example`. Приложение `.env` само не читает — передавайте переменные окружением (docker, `node --env-file`).

| Переменная | Назначение | По умолчанию |
|---|---|---|
| `DATABASE_URL` | SQLite | `file:./dev.db` |
| `ALLOWED_ORIGINS` | доп. Origin для CSRF, через запятую | пусто |
| `TRUST_PROXY` | число доверенных прокси перед приложением | `backend/`: 2 (nginx + Cloudflare Tunnel); `server.ts`: 1 (один tunnel) |
| `STATS_TIMEZONE` | часовой пояс «дня» в статистике | часовой пояс сервера |
| `HERMES_WORD_IMPORT_TOKEN` | Bearer-токен локального endpoint `/api/internal/word-import` | не задан (endpoint выключен) |
| `TELEGRAM_BOT_TOKEN` | Telegram Bot API token для проверки Mini App initData и работы общего Sprachfunke-бота | не задан |
| `TELEGRAM_BOT_USERNAME` | публичный username общего Sprachfunke-бота без `@` | не задан |
| `TELEGRAM_BOT_API_SECRET` | отдельная runtime-аутентификация bot → backend; не bot token | не задан |
| `TELEGRAM_AUTH_PEPPER` | HMAC pepper для digest кодов и browser binding | не задан |
| `TELEGRAM_INIT_DATA_MAX_AGE_SECONDS` | максимальный возраст Mini App initData | `300` |
| `TELEGRAM_SESSION_TTL_SECONDS` | срок сессии ученика в секундах | `2592000` |
| `TELEGRAM_COOKIE_SECURE` | настройка `Secure` для ученических cookie за HTTPS tunnel | автоматически в production и для HTTPS; `false` — только для локального HTTP |
| `PORT` | порт отдельного backend | 3001 (`server.ts` — всегда 3000) |
| `PIPER_URL` | URL Piper в Podman-сети | `http://piper-tts:5000` |
 | `PIPER_VOICE` | голос Piper по умолчанию | `de_DE-thorsten-medium` |
| `PIPER_TIMEOUT_MS` | таймаут генерации WAV | `30000` |
| `PIPER_CONCURRENCY` | общий лимит одновременных запросов Piper | `2` |
| `AUDIO_REGEN_CONCURRENCY` | параллельность массовой регенерации аудио (1–8) | `2` |
| `AI_QUEUE_CONCURRENCY` | число одновременных запросов Gemini | `2` |
| `AI_DAILY_LEARNER_CAP` | дневной лимит платных AI-запросов на одного ученика | `50` |
| `AI_DAILY_GLOBAL_CAP` | общий дневной лимит платных AI-запросов | `500` |
| `SQLITE_BACKUP_DIR` | каталог ежедневных SQLite-бэкапов; сохраняются 7 последних шифрованных файлов, Litestream настраивается отдельно | не задан (бэкапы выключены) |
| `SQLITE_BACKUP_ENCRYPTION_KEY` | обязательный для бэкапов ключ AES-256-GCM (64 hex-символа), создать `openssl rand -hex 32`; хранить отдельно от бэкапов | не задан |
| `AI_SETTINGS_ENCRYPTION_KEY` | ключ AES-256-GCM для Gemini API-ключа в БД (64 hex-символа); создать `openssl rand -hex 32`, хранить отдельно от БД и бэкапов | не задан; без него сохранённый ключ не используется |

Пустое значение (`TRUST_PROXY=`) не равно «не задано» — оно превращается в 0. Необязательные переменные не оставляйте пустыми.

## Backend
- Express 4: JSON-лимит 100 КБ по умолчанию, 6 МБ для импорта/картинок, 20 МБ для авторизованного полного SRS-снимка; nginx задаёт такой же предел для этих крупных маршрутов.
- Локальные SQLite-бэкапы (`SQLITE_BACKUP_DIR`) создаются через `VACUUM INTO`, шифруются AES-256-GCM и автоматически оставляют 7 последних датированных файлов; предыдущие открытые `backup-YYYY-MM-DD.db` в этом каталоге удаляются после успешного создания шифрованного бэкапа. Ключ нужно хранить отдельно: восстановление выполняется командой `SQLITE_BACKUP_ENCRYPTION_KEY=... npm --workspace backend run backup:decrypt -- <backup.db.enc> <restored.db>`. Без ключа зашифрованный бэкап восстановить нельзя.
- API-ключ Gemini в `Setting.aiSettings` хранится как AES-256-GCM envelope; для работы ИИ задайте стабильный `AI_SETTINGS_ENCRYPTION_KEY` (64 hex-символа, отдельный от ключа бэкапов). При первом чтении существующая plaintext-запись атомарно мигрирует в зашифрованную. Если ключ окружения отсутствует или потерян, endpoint настроек сообщает о конфигурационной ошибке и AI-ключ не используется; резервируйте секрет отдельно от БД и бэкапов.
- **Аутентификация админа**: отдельного пароля нет. `requireAdmin` проверяет действующую Telegram-сессию и актуальный `TelegramUser.isAdmin` в БД для каждого защищённого запроса.
- **Ученические аккаунты Telegram**: отдельные таблицы `TelegramUser`, `TelegramChallenge`, `UserSession`. HttpOnly-cookie содержит случайный токен сессии, в SQLite хранится только его digest; logout отзывает сессию. По HTTPS cookie имеет `SameSite=None; Secure; Partitioned` для Telegram WebView; по HTTP в dev сохраняется `SameSite=Lax`. Админские права определяются ролью того же Telegram-пользователя.
- У `TelegramUser.isAdmin` по умолчанию `false`; `/learner-auth/me` и успешные входы возвращают этот флаг, frontend показывает вкладку «Админка» только таким Telegram-пользователям. Выдать/снять флаг можно внутри backend-контейнера: `npm run admin:set -- <telegramId> grant|revoke`. Админские API используют ту же HttpOnly Telegram-cookie и проверяют флаг через `requireAdmin`.
- `GET /learner-auth/config` сообщает frontend, что вход через Telegram обязателен. Клиент работает fail-closed и не открывает тренажёры, если endpoint отсутствует.
- **Mini App-вход**: `POST /learner-auth/telegram/mini-app` проверяет Telegram HMAC и свежесть `auth_date` на backend; токен не возвращается в JSON.
- **Вход по коду**: `/learner-auth/telegram/challenge` выдаёт шестизначный код на 5 минут и ограничен 5 запросами в минуту на IP; в БД хранится HMAC digest. Challenge привязан к короткоживущей HttpOnly browser-cookie. Status и complete работают только с этой cookie; complete одноразово потребляет подтверждение, устанавливает session-cookie и возвращает `{authenticated, user: {id}}`.
- **Telegram-бот Sprachfunke**: `packages/telegram-bot/` — расширяемое long-polling ядро; обработка входа и напоминаний находится в отдельном процессе. Бот опрашивает защищённый `GET /internal/telegram/reminders/due`, отправляет сообщение и только после успеха подтверждает слот через `POST /internal/telegram/reminders/sent`; неподтверждённый слот повторно выдаётся в течение 15-минутного окна догоняния. Бот отправляет вопрос «Через сколько хотите получить напоминание снова?» с короткими кнопками «15 мин» / «1 час», сохраняет отсрочку через `POST /internal/telegram/reminders/snooze` и обновляет текст сообщения после подтверждения; к SQLite бот доступа не имеет. При входе/старте в личном чате пользователь разрешает боту отправлять сообщения.
- `/learner-auth/reminders` (GET/PUT) читает и сохраняет личные настройки расписания через Telegram-сессию: режим `off|incomplete|always`, до 8 групп времени с отдельными днями и часовой пояс браузера. Для «цель не выполнена» проверяется синхронизированный дневной счётчик; если цель равна 0, напоминание отправляется как в режиме «всегда». Отсрочка одноразовая и не меняет расписание.
- **Доступ**: Telegram-вход обязателен для тренажёров и админки; сервер защищает чтение словаря, категорий, картинок и синтез аудио middleware `requireLearner`. Права администратора определяются флагом пользователя в БД. Прогресс ученика в `LearnerProgress` привязан к Telegram-аккаунту.
- **Пользователи админки**: `/users` и `/users/:id/{progress,admin,ban}` доступны только через `requireAdmin`; раздел показывает Telegram ID (профиль Telegram по ID получить нельзя), позволяет смотреть SRS/счёт/настройки прогресса, сбрасывать прогресс, блокировать/разблокировать, выдавать/снимать админку и удалять аккаунт. Самого себя и последнего администратора нельзя лишить доступа или удалить; блокировка отзывает сессии. Удаление аккаунта каскадно удаляет прогресс, сессии и challenge.
- `POST /learner-auth/progress/srs` требует ученическую HttpOnly-сессию и сливает снимок прогресса с `LearnerProgress`: SRS, счёт и ответы за день остаются в локальном кэше; категории, дневная цель, dueOnly, режимы тренажёров и `onboardingSeen` синхронизируются с сервером. Начальная загрузка выполняется до монтирования тренажёров. Настройки устройства (тема, громкость и прочие UI-параметры) остаются локальными. Одновременные записи защищены revision/CAS; сервер сообщает клиенту ID удалённых слов, чтобы тот очистил устаревшие SRS-карточки. Endpoint ограничен 60 запросами в минуту на IP; большие снимки ограничены 20 МБ и требуют авторизации.
- **CSRF**: `requireSameOrigin` для не-GET: `Origin`/`Referer` должен совпасть с `Host`/`X-Forwarded-Host` или `ALLOWED_ORIGINS`; запрос без обоих заголовков (curl) пропускается.
- Порядок в `api.ts`: CSRF → `/learner-auth` → `/users` → `normalizeWordBody` → `words-admin` → `words` → categories → analytics → settings → audio → pictures → internal.
- **words-admin**: `POST /words/bulk/{category,part-of-speech,delete}`, `POST /words/ai/check` (фоновая проверка выбранных слов; безопасные исправления сохраняются сервером даже после закрытия вкладки; конфликты немецких форм отображаются как замечания к словам и не отменяют остальные исправления), `GET /words/duplicates`, `POST /words/duplicates/merge`, `POST /words/import/preview`.
- **words**: публичный `GET /words` (поиск в JS, Unicode-aware; страницы до 1000) с ETag и условным ответом `304 Not Modified`; админские POST/PUT/DELETE, `POST /words/import`, `GET /words/export`.
- **settings**: `GET/PUT/DELETE /settings/audio-settings` управляют озвучкой; `/settings/ai` управляет конфигурацией Gemini и профилями промптов, `/settings/ai/models` получает каталог моделей Gemini, `/settings/ai/check` проверяет ключ, `/settings/ai/logs` читает/очищает журнал, а `/settings/ai/logs/:id` загружает детали конкретной записи. Список логов не включает промпт и ответ; они подгружаются по запросу.
- Профили ИИ: `pictureDescription` генерирует эталонные данные картинки; `pictureAnswerFormat` обрабатывает только голосовой ответ ученика; `pictureAnswerCheck` проверяет ответ ученика; `wordFill` превращает список в JSON словаря через фоновую задачу (`POST /settings/ai/word-fill`, статус `/settings/ai/word-fill/jobs/:jobId`); `categoryRedistribution` и `requiredCase` запускаются фоновыми задачами из вкладки «Слова».
- Все вызовы Gemini проходят через in-memory очередь `services/aiQueue.ts` с двумя слотами по умолчанию и приоритетом интерактивных операций; один слот зарезервирован для них. Массовые запросы выполняются максимум по три параллельно, попытки с транзиентными ошибками повторяются через rate limiter. Ожидание очереди для картинок ограничено 5 минутами отдельно от таймаута Gemini: 9 минут для операций с картинками, 240 секунд для операций со словами. Ученический опрос job с backoff 1,5 → 3 → 5 → максимум 10 секунд длится до 35 минут; его прекращение не отменяет фоновую задачу. Тест промпта картинки выполняется фоновой задачей. Состояние очереди доступно через SSE `GET /settings/ai/queue`, админка использует периодический опрос как резерв. Очередь очищается при перезапуске backend; журнал хранится в БД.
- Массовые AI jobs запускаются фоново: UI получает `202` и больше не блокирует таблицу до завершения. Статусы хранятся в `AiBulkJob`; список доступен через `GET /words/ai/jobs`, отдельная задача — через `GET /words/ai/jobs/:jobId`. В админских логах отображаются только массовые операции со словами (записи с другими `operation` представлены очередью ИИ), время старта и текущая длительность; журнал выполненных запросов и ошибок обновляется автоматически раз в 30 секунд без параллельных запросов. После рестарта активные записи явно помечаются прерванными. Хранятся последние 100 завершённых/прерванных задач.
- Для пакетных AI-профилей размер одного AI-промпта задаётся отдельно для каждого профиля в админке (10–1000 слов; по умолчанию 40). Большая выборка разбивается на чанки, прогресс обновляется после каждого, пропущенные ID повторно запрашиваются отдельно; применяется только валидный результат.
- **audio**: `GET /audio?text=…&kind=word|sentence` требует Telegram-сессию и отдаёт WAV, создавая запись через Piper при отсутствии в кэше; endpoint ограничен 60 запросами в минуту на IP. Админские `GET /audio/admin/stats`, `DELETE /audio/admin/cache` и `POST /audio/admin/regenerate-words` позволяют управлять кэшем. URL использует content-addressed `ETag`/immutable cache: ключ включает текст, голос и параметры синтеза, поэтому смена настроек автоматически создаёт новый URL-контент. Настройки озвучки кэшируются в памяти процесса, а параллельность запросов Piper ограничивается `PIPER_CONCURRENCY`.
- Legacy endpoint `POST /sync/srs` удалён. Синхронизация между устройствами работает только через Telegram-аккаунт и `/learner-auth/progress/srs`.
- **pictures**: чтение активных изображений и AI-операции ученика требуют Telegram-сессию; `GET /pictures/admin` и `POST/PUT/DELETE /pictures` доступны администратору. Проверка и форматирование отвечают `202 {jobId}`; владелец получает статус через `GET /pictures/ai-jobs/:jobId`, последний результат восстанавливается через `/pictures/ai-jobs/latest` (возвращает JSON `null`, если задач ещё нет). Только успешная ученическая проверка сохраняет `PictureDescriptionHistory` до завершения AiBulkJob; запись по `jobId` идемпотентна. История содержит исходный ответ, полный нормализованный результат, оценку и снимок названия/версии картинки, но не файл изображения. Записи каскадно удаляются с аккаунтом; удаление картинки оставляет снимок названия. `GET /pictures/history?cursor=...&limit=20&unread=true` возвращает страницу и число непросмотренных; `GET /pictures/history/:id` показывает детали, включая картинку только при совпадении версии; `POST /pictures/history/:id/viewed` синхронизирует просмотр; `DELETE /pictures/history` очищает историю владельца. Все маршруты требуют `requireLearner`, ограничены текущим учеником и отвечают `Cache-Control: no-store`; чужая запись возвращает 404. Ошибка сохранения истории завершает job ошибкой. AI error log проверки не сохраняет текст ученика/результат.
- Заполнение метаданных картинки ИИ в админке (`POST /pictures/:id/ai-description`) и тест промпта (`POST /pictures/prompt-test`) запускаются фоновыми задачами с ответом `202 {jobId}`; статус и результат доступны администратору через `GET /pictures/admin/ai-jobs/:jobId`. Это не удерживает HTTP-соединение во время вызова Gemini. Админка ставит задачи разных картинок отдельно, не блокирует открытие/редактирование других карточек и опрашивает статусы по каждой задаче; повторное одновременное задание одной картинки предотвращается. На ученика разрешена одна активная задача. Дневной лимит атомарно резервируется в `AiDailyUsage`: 50 запросов на ученика и 500 на сервер по умолчанию; неуспешная задача возвращает резерв.
- В тренажёре описания картинки переход «Следующая картинка» меняет текущую картинку и режим ввода через React-состояние без перезагрузки страницы; черновик ответа хранится в `localStorage`. После проверки можно повторить попытку на той же картинке; сводка количества попыток и средних оценок по критериям сохраняется локально отдельно для Telegram-профиля и очищается при выходе. Полные записи проверки хранятся только в персональной серверной истории; просмотр синхронизируется через `viewedAt`, а badge обновляется при открытии, возврате на вкладку и редком опросе. Уход со страницы останавливает frontend polling, но не фоновую задачу.
- Массовая загрузка картинок выполняется последовательными защищёнными запросами; опция автозаполнения ставит отдельную AI-задачу в очередь после сохранения каждой картинки, не ожидая завершения Gemini перед продолжением загрузки.
- **Импорт** (`wordImport.ts`): JSON (в т. ч. в ```json```), либо текст «слово;перевод;plural;подсказка». Строки с ошибками пропускаются и отчитываются; `dryRun`; дубликаты по `duplicateKey`.
- **Старт** (`backfillPartOfSpeech`): нормализует `hilfsverb`, затем заполняет `partOfSpeech`. Идемпотентно.
- **Аналитика**: события тренажёров записываются только после Telegram-входа и привязываются к внутреннему ID ученика. Админская статистика включает только такие события, а количество зарегистрированных и новых учеников берётся из `TelegramUser`; активность и возвраты считаются по уникальным аккаунтам, а не IP/cookie. Старые анонимные события не участвуют в показателях. «День» — календарный день в часовом поясе `STATS_TIMEZONE` (по умолчанию серверный); все временные срезы используют одну функцию `dayKey`. Ответ `/analytics/stats` кэшируется в памяти на 2 минуты, чтобы повторные открытия админки не повторяли тяжёлый расчёт.
- `GET /analytics/progress?range=7|30|all` требует ученическую Telegram-сессию и возвращает ответы/верные ответы только текущего аккаунта. По умолчанию `range=30`; 7 и 30 возвращают соответствующее число календарных дней, `all` группирует историю по месяцам от первого ответа. Границы дней совпадают с `STATS_TIMEZONE`.

## Frontend
### Поток данных
Доменные модули `api/*.ts` используют общий транспорт `api/request.ts`; словарь идёт через `api/queryCache.ts` (общий кэш, stale-while-revalidate, `invalidateQueries`) → `hooks/useDictionary.ts` → тренажёры и админка. `api/client.ts` оставлен как совместимый фасад. Настройки проходят через единый внешний store в `usePersistentState`: иммутабельные account-настройки обновляются в памяти и синхронизируются, а настройки устройства сохраняются через store в `localStorage`. На экранах профиля/настроек явно отмечено, что тема, внешний вид, звук и параметры ввода действуют только на текущем устройстве; дневная цель и напоминания относятся к аккаунту.

### Навигация и экраны (hash-роутинг)

Основные разделы: `#/trainers` (каталог тренажёров и стартовый экран), `#/progress` (дневная цель и результаты), `#/profile` (настройки приложения, тема и выход) и, для администраторов, отдельный пункт `#/admin`. Внутренние маршруты тренажёров сохранены: `#/numbers|words|articles|verbs|time|pictures`; старые прямые ссылки продолжают работать.

Метаданные экранов находятся в едином registry `frontend/src/config/tabs.ts`: id, подпись, заголовок, иконка, поверхность (основная навигация / тренажёр / админка), участие в счёте и поддержка SRS. Navbar показывает три основных раздела и отдельный пункт админки для администраторов; каталог тренажёров формирует карточки из registry, а подписи аналитики и список scored-вкладок также используют его. Содержимое выбирает `components/routing/TrainerContent.tsx`; у каждого тренажёра общая шапка показывает название, ссылку возврата в каталог и мини-индикатор дневной цели. На телефонах цель скрыта в верхнем Navbar и показывается в тренажёре и на странице «Прогресс». При добавлении тренажёра сначала добавьте его в registry и каталог, затем компонент и специализированные настройки/SRS по необходимости; не создавайте отдельные ручные списки вкладок.

Состояние админки также сохраняется в hash URL: `#/admin?tab=ai-settings` открывает нужный раздел после перезагрузки, а `#/admin?category=<id>` сохраняет выбранную категорию слов. В разделе «Логи ИИ» есть три подкатегории: текущие/ожидающие задачи, выполненные запросы и ошибки.
| Экран/тренажёр | Компонент | Логика |
|---|---|---|
| Тренажёры | `TrainerCatalog` (`routing/HubPages.tsx`) | Каталог режимов по группам; выбранные тренажёры открываются по прежним hash-маршрутам |
| Прогресс | `ProgressPage` (`routing/HubPages.tsx`) | Дневная цель считает ответы во всех тренажёрах; общая сводка и график используют одну серверную историю за выбранный период: 7 дней по умолчанию, 30 дней или всё время по месяцам (`GET /analytics/progress?range=7|30|all`). Счёт по тренажёрам за всё время отдельно синхронизируется с аккаунтом; строки открывают соответствующий тренажёр |
| Профиль | `ProfilePage` (`routing/HubPages.tsx`) | Ссылки на настройки приложения и напоминаний, переключение темы, выход и раздел «Данные» со сбросом статистики отдельного тренажёра после подтверждения. Напоминания редактируются в настройках; дневная цель — только в «Прогрессе» |
| Числа | `NumbersTrainer` | `numbers-generator.ts` (`germanNumberVariants`), `answerMatch`; направление выбирается в панели тренажёра, диапазон — через «Настройки» |
| Слова | `WordsTrainer` | `useWordsQuizEngine`, `wordCards.ts`, подсказка `wordHint.ts`; единая модалка «Настройки» объединяет категории, формы, требование артикля и SRS; словарь — отдельный инструмент; SRS-карточка = слово×направление×форма |
| Артикли | `ArticlesTrainer` | `utils/articles.ts`; единая модалка «Настройки» объединяет категории и SRS; карточка = существительное с артиклем; клавиши 1/2/3 |
| Глаголы | `VerbsTrainer` | `useVerbsQuizEngine`, `verbCards.ts` (единый список карточек); модалка «Настройки» объединяет режимы, подрежим Präsens и SRS; таблица — отдельный инструмент |
| Время | `TimeTrainer` | `time-generator.ts`; только флэш-карточки («показать ответ»), ответы не проверяются и не считаются (в статистике счёт 0) |
| Админка | `AdminPanel` (lazy) | двухуровневая навигация: «Словарь» (слова, категории, дубликаты, мастер ручного импорта), «Контент» (картинки, озвучка), «ИИ» (настройки, логи), «Система» (ящики SRS, аналитика, пользователи); экспорт JSON находится в тулбаре слов, таблицы показывают по 50 строк с пагинацией сверху и снизу. Массовые AI-действия сгруппированы в раскрываемом меню с приблизительной оценкой запросов (по 40 слов на запрос; повторы могут увеличить число); удаление выделено отдельно. Пункт «Логи ИИ» показывает число активных задач и обновляет его раз в 5 секунд |

В админке настройки ИИ и технические журналы ИИ разделены на отдельные пункты навигации. Профили промптов в «Настройках ИИ» отображаются компактным списком: подробности профиля открываются по нажатию на его название. Очередь задач и журнал ошибок загружаются только в разделе «Логи ИИ»; журнал автоматически обновляется раз в 30 секунд, а длительность активных задач — каждую секунду. Раздел «Пользователи» управляет Telegram-аккаунтами и показывает снимок сохранённого прогресса.

### Утилиты (`frontend/src/utils`)
| Файл | Назначение |
|---|---|
| `answerMatch.ts`, `answerDiff.ts` | сравнение ответов; посимвольная подсветка ошибок (LCS) |
| `numbers-generator.ts`, `time-generator.ts` | немецкие числительные и время |
| `srs.ts`, `srsDue.ts`, `srsWeights.ts` | Лейтнер: ключи, выбор карточки, «к повторению», веса ящиков |
| `srsSync.ts`, `srsSyncData.ts` | синхронизация SRS (ввод-вывод / чистое слияние) |
| `studyPrefs.ts`, `uiSettings.ts` | настройки обучения и интерфейса |
| `verbCards.ts`, `verbConjugation.ts`, `verbQuiz.ts`, `wordCards.ts`, `wordHint.ts`, `articles.ts`, `partOfSpeech.ts` | колоды карточек и правила тренажёров |
| `random.ts`, `audio.ts`, `toast.ts`, `scrollGuard.ts` | служебное; аудио кэшируется на сервере, URL-файлы браузера живут только во время воспроизведения |

### SRS (Лейтнер)
- 5 ящиков; веса выбора ящика по умолчанию `[60,15,10,5,10]` (`DEFAULT_SRS_BOX_WEIGHTS` в `utils/srsWeights.ts`; он же `SRS_BOX_WEIGHTS` в `srs.ts`), пустые ящики пропускаются, остальные пересчитываются.
- **Веса и порог настраивает админ** (вкладка «Ящики SRS»), значения хранятся на сервере (`Setting`) и общие для всех. Клиент загружает их при старте (`hooks/useSrsWeightsSync.ts`, вызывается в `App`) в `utils/srsWeights.ts`; веса используются `pickCardBySRS`, порог — при каждом записи ответа и применяется ко всем ученикам независимо от личных настроек. Порог по умолчанию — 1, диапазон — 1–10. Нет ответа сервера → действуют значения по умолчанию.
- Ящик повышается после заданного числа ответов подряд, но не чаще раза в день (`promotedOn`); ошибка обнуляет серию и возвращает карточку в ящик 1. Порог повышения задаёт только администратор на сервере; пользовательской настройки порога нет. Старое локальное поле `useAdminSrsPromotionThreshold` игнорируется при чтении `app_ui_settings`. `nextReview` = сейчас + `[0,1,3,7,14,30]` дней[ящик]. При выборе карточки `nextReview` учитывается только в режиме «только к повторению».
- **Режим «только к повторению»** (`studyPrefs.dueOnly`): `isDue` — новая карточка, ящик 1 (после ошибки) или `nextReview` наступил. Фильтр в `useSRSProgress.pickCard`; если пусто — `SRSIdleCard`.
- **Цель на день** (`studyPrefs.dailyGoal`): счётчик ответов за локальные сутки, инкремент в `useScores.recordAnswer`; подробная настройка и полоса выполнения находятся в «Прогрессе», компактная полоса отображается в шапке тренажёра. На широком экране также виден счётчик в Navbar.
- **Синхронизация между устройствами** (`hooks/useSrsSync.ts`, `utils/srsSync.ts`): при Telegram-входе снимок SRS, счёт, ответы за день, цель, категории и аккаунтные настройки тренажёров синхронизируются по сессии. Изменения отправляются после debounce 2,5 секунды, но не позднее 20 секунд после первого ожидающего изменения. Серверные изменения обнаруживаются по монотонной `LearnerProgress.revision`, а локальный курсор отправки фиксирует время начала запроса; это не зависит от часов другого устройства и не теряет ответы, сделанные во время запроса. Тренажёры не монтируются до начальной загрузки настроек; аккаунтные настройки далее живут только в памяти клиента, отправляются на сервер после изменения и не кэшируются в `localStorage`. Локальные настройки устройства не используются для заполнения аккаунтного профиля. SRS/счёт и другие данные прогресса сохраняют локальный кэш. На устройстве кэш прогресса помечается `app_learner_profile_id`, чтобы не слить данные предыдущего аккаунта в новый. Повторные pull-запросы при возвращении во вкладку или восстановлении сети ограничены интервалом 30 секунд.

### Проверка ответов
`answerMatch.ts`: регистр, пробелы, Unicode-форма, `ae/oe/ue/ss` (настройка), `е/ё`; варианты перевода с пояснением в скобках принимаются и без пояснения, а варианты мужского/женского рода разделяются по `/`. Числа: `parseTypedInteger`, `germanNumberVariants` (+`hundert`/`tausend`). Подсветка ошибок — LCS в `answerDiff.ts`.

### Хранилище браузера (localStorage)
| Ключ | Что |
|---|---|
| `words_srs_state`, `verbs_srs_state`, `articles_srs_state` | локальный кэш карточек SRS |
| `app_srs_reset_at` | когда тренажёры сбрасывались (для синхронизации) |
| `app_scores` | локальный кэш счёта по тренажёрам |
| `app_ui_settings` | панель умлаутов, ae/oe, фокус, клавиатура, подсказка категории, цвета артиклей, громкость озвучки |
| `theme` | тема |
| `app_daily_progress` | ответов за сегодня |
| `app_learner_profile_id` | Telegram-профиль, которому принадлежит локальный кэш синхронизируемого прогресса |
| `app_srs_sync_cursor` | время начала последнего успешного обмена; позволяет отправлять только локальную дельту |
| `app_srs_sync_revision` | последняя серверная ревизия SRS-снимка |
| `admin_last_word_category_id` | последняя категория в форме слова |

Поля ответов тренажёров имеют явное имя (`name`) и доступное описание (`aria-label`); немецкие задания помечаются `lang="de"`.

Тема (`theme`) и UI-параметры, включая громкость озвучки, являются устройственными и не синхронизируются аккаунтом. Направление/формы слов, режимы чисел/глаголов/времени, диапазон чисел, выбранные категории, флаги SRS и дневная цель принадлежат аккаунту; `onboardingSeen` хранится только в `LearnerProgress`. Настройки тренажёров не читаются и не записываются в `localStorage`; старые локальные значения не импортируются в аккаунт и удаляются при загрузке серверных настроек. Вход обязателен. SRS-карточки, счёт и ответы за день по-прежнему имеют отдельный локальный кэш.

`picture_draft` — временный черновик ответа в тренажёре картинок; он не считается прогрессом и очищается при выходе из аккаунта. `admin_last_word_category_id` также очищается при выходе, чтобы не раскрывать последнюю категорию следующему пользователю устройства.
`picture_description_progress` — локальная сводка количества проверенных ответов и сумм оценок по критериям для каждого Telegram-профиля; очищается при выходе из аккаунта и не синхронизируется между устройствами.

Веса ящиков SRS в `localStorage` не хранятся — это серверная настройка. Настройки тренажёров хранятся только в аккаунте на сервере; локальные копии старых настроек игнорируются и удаляются.

Перенос прогресса между устройствами выполняется через Telegram-аккаунт; ручной экспорт и импорт прогресса удалены.

### PWA и офлайн
`manifest.webmanifest` + `sw.js` (регистрируется только в production). Версия кэшей Service Worker подставляется автоматически скриптом `frontend/scripts/build.mjs`: в CI используется GitHub SHA, локально — текущий Git commit, а без Git — timestamp. Поэтому ручное изменение `VERSION` не требуется. Стратегии: HTML — network-first; `/assets/*` — cache-first; `GET /api/words` и `/api/categories` — network-first с таймаутом 4 с и запасом из кэша (при изменении данных страницы получают `DICTIONARY_UPDATED` и перезагружают словарь); остальное не перехватывается (в том числе `/api/settings/*` и `/api/sync/*`: офлайн действуют веса по умолчанию, синхронизация ждёт сети). HTML-shell (`/` и `/index.html`) отдаётся с `Cache-Control: no-cache, no-store`, потому что он содержит имя текущего hashed JS-файла.
`useServiceWorkerUpdates` автоматически активирует ожидающий воркер и перезагружает страницу после передачи ему управления.

## Сборка и деплой
- Docker: `backend/Dockerfile` (Node `22.12.0-alpine3.20`, порт 3001, процесс запускается от непривилегированного `node`), `frontend/Dockerfile` (nginx), `packages/telegram-bot/Dockerfile` (long polling, без опубликованных портов). Backend-образ сначала собирает `@sprachfunke/shared` из TypeScript в CJS и ESM, затем backend; production-образ получает обе сборки пакета, а CommonJS backend использует CJS export condition. Образы собирает GitHub Actions (`deploy.yml`): PR выполняет backend build/tests, frontend typecheck/lint/tests/build и bot build/tests; push в `main` публикует все образы в GHCR с тегами `latest` и SHA коммита. Сервер получает готовые образы; секреты не являются build args.
- nginx: `/api/` → `app-backend:3001`, `client_max_body_size 6m`, таймауты `proxy_connect_timeout 10s` / `proxy_send_timeout 120s` / `proxy_read_timeout 480s` (учитывает увеличенный таймаут проверки картинки; заполнение слов ИИ выполняется фоново), `sw.js`/manifest без кэша, `/assets/` — год и `immutable`, остальное — SPA-fallback.
- Корневой `server.ts` — для dev и «одного процесса»: поднимает БД (`prisma db push` + seed в пустую), API, Vite или статику. SQLite-файл для проверки пустой БД ищется относительно `backend/prisma/schema.prisma`, как и в Prisma. Неизвестный `/api/*` в production возвращает JSON 404, а не SPA-shell. Все пакеты устанавливаются как npm workspaces из корня (`npm install`); корневой `package-lock.json` — единственный lock-файл. Prisma-клиент берётся из `backend/node_modules`; после изменения схемы выполните `npx prisma generate` из `backend/` (`npm run build` в `backend/` делает это сам).
- Истёкшие Telegram `UserSession` и `TelegramChallenge` удаляются при старте и далее раз в час сервисом `telegramAuthCleanup`.
- Новые таблицы (`Setting`, `Picture`) создаются автоматически через `prisma db push` при старте.

## Известные ограничения / идеи
- Legacy UI-ключ, `/sync/srs`, одноразовый импорт `legacyKey`, таблица `SyncProfile` и колонка `LearnerProgress.legacyKeyHash` удалены. При применении схемы `prisma db push` удаляет эти legacy-данные из БД.
- Основная чистая логика покрывается Vitest; frontend typecheck, ESLint и тесты запускаются из `frontend/`, backend ESLint/Prettier — из `backend/` (`npm run lint`, `npm run format`).
- `prisma db push --accept-data-loss` выполняется при каждом старте (`entrypoint.sh`, `npm start`, `server.ts`) — делайте бэкап БД перед изменением схемы.
- Метаданные вкладок централизованы в `frontend/src/config/tabs.ts`; отдельные списки в Navbar, routing и аналитике не создаются.
- Вкладка «Время» не ведёт счёт.
- Аналитика хранит IP и User-Agent в открытом виде (GDPR).
