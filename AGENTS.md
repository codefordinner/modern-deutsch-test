# AGENTS.md — правила для ИИ-агентов и разработчиков

Перед изменениями прочитайте [ARCHITECTURE.md](./ARCHITECTURE.md). Здесь — правила, которые нельзя нарушать.

## Проект в двух словах
BlitzDeutsch: тренажёр немецкого для русскоязычных (числа, слова, артикли, глаголы, время) + админка словаря.
Монорепо: `frontend/` (React 19 + TypeScript 6 + Vite 8), `backend/` (Express 5 + Prisma 5 + SQLite), корневой `server.ts` (dev/prod-сервер «всё в одном»). Node.js — 26.15.1 (`.nvmrc`).

## Язык
- Весь интерфейс, сообщения об ошибках для пользователя и тексты в админке — **на русском**.
- Код, имена, комментарии — на английском (в `wordImport.ts` исторически есть русские комментарии; не переписывайте их без нужды).
- Документация (`*.md`) — на русском.

## Команды
- Установка: `npm ci` в корне устанавливает все npm workspaces; в `backend/` `npm run build` запускает `prisma generate`.
- Dev: `npm run dev` в корне (Express + Vite middleware, порт 3000). `.env` приложение само не читает — см. `.env.example`.
- Проверка фронтенда: `npm run lint` в корне (ESLint фронтенда и `tsc -b` через workspace); `npm run build` в `frontend/` (проверка типов и сборка Vite).
  Внимание: `tsc -p frontend/tsconfig.json` ничего не проверяет — это «solution»-конфиг с `files: []`, нужен именно `-b`.
- Проверка бэкенда: `npm run build` в `backend/` (`prisma generate && tsc`).
- Сборка: `npm run build` в корне (фронт + `dist/server.cjs`). CI проверяет backend, frontend и Telegram-бота; при push в `main` публикует Docker-образы.
- ESLint и Vitest подключены в `frontend/package.json`; перед завершением запускайте проверки из [TODO.md](TODO.md#checks). Линтер бэкенда не допускает предупреждений.
- Новую чистую логику (`utils/*`, `services/*`, конфигурационные registry) покрывайте тестами (vitest).

## Жёсткие правила

### Данные и API
1. Все запросы к серверу идут через общий слой `frontend/src/api/request.ts` (`request`): используйте доменные модули из `frontend/src/api/` или их фасад `client.ts`. Не вызывайте `fetch('/api…')` из компонентов и утилит.
2. Серверные данные читаются через хуки `useWords` / `useCategories` / `useVerbs` (`hooks/useDictionary.ts`) поверх `api/queryCache.ts`. После изменения данных — `invalidateQueries(WORDS_KEY | CATEGORIES_KEY)`.
3. Каждый админский эндпоинт защищён `requireAdmin`; изменяющие запросы проходят `requireSameOrigin` (CSRF, подключён глобально в `backend/src/api.ts`). Клиентские мутации — только через API-слой с `auth: true` для админских запросов.
4. Новый админский роутер подключайте в `backend/src/api.ts` **до** `words.routes` (иначе `/:id` перехватит путь).
5. Пользователю показываем `getErrorMessage(...)` / `reportError(...)`, не сырые ошибки.
6. Публичные «ключевые» эндпоинты входа (например, Telegram login/challenge) защищены `express-rate-limit`; новый публичный эндпоинт, который можно перебирать, тоже ограничивайте.

### Немецкие данные
7. **Никогда не угадывайте немецкие формы** (Präsens, Partizip II…). Нет данных → карточки нет (см. `verbConjugation.ts`).
8. `Word.hilfsverb` — строго `'haben'` | `'sein'` (не `hat`/`ist`). Нормализация: `backend/src/services/hilfsverb.ts` (на старте, в middleware `normalizeWordBody` и при импорте).
9. Числительные: допустимые написания даёт `germanNumberVariants()` (`einhundert` и `hundert`). Не сравнивайте с `numberToGerman()` напрямую.
10. Сравнение ответов — только через `utils/answerMatch.ts` (регистр, пробелы, Unicode, `ae/oe/ue/ss` по настройке). Подсветка различий — `utils/answerDiff.ts`.

### SRS (Лейтнер)
11. Ключи карточек строятся только функциями: `srsKeys` (`utils/srs.ts`) и `articleSrsKey` (`utils/articles.ts`). **Формат ключей нельзя менять** — это сбросит прогресс всех пользователей (и в синхронизации).
12. Список карточек для тренажёра и для SRS-окна должен быть один и тот же (см. `wordCards.ts`, `verbCards.ts`).
13. «К повторению» определяется `utils/srsDue.ts` (`isDue`); режим «только к повторению» — глобальная настройка в `utils/studyPrefs.ts`, применяется внутри `useSRSProgress.pickCard`. Не дублируйте эту логику в тренажёрах; пустой пул → `SRSIdleCard`.
14. Веса ящиков — серверная настройка (`Setting`, ключ `srsBoxWeights`). Значения по умолчанию (`DEFAULT_SRS_WEIGHTS` в `backend/src/services/srsSettings.ts` и `DEFAULT_SRS_BOX_WEIGHTS` в `frontend/src/utils/srsWeights.ts`) и правила валидации должны совпадать.
15. Синхронизация между устройствами работает через Telegram: общая логика слияния живёт в `packages/shared/src/progress/merge.ts`. `backend/src/services/srsSync.ts` и `frontend/src/utils/srsSyncData.ts` реэкспортируют её. Списки тренажёров, тип `SrsTrainer` и начальный снимок строятся из `TRAINERS` в `packages/shared/src/trainers.ts`.

### localStorage
16. Ключи `localStorage` документируйте в таблице в `ARCHITECTURE.md`; обращения к `localStorage` и `sessionStorage` оборачивайте в `try/catch`.
17. Любое новое прямое обращение к `localStorage` или `sessionStorage` — в `try/catch` (в Safari private mode и при отключённом хранилище оно бросает исключение). Для переиспользуемой логики предпочтительны `usePersistentState` и существующие утилиты хранения.

### UI и стили
18. Цвета — только через CSS-переменные из `index.css` (тёмная тема на `:root`, светлая на `html.light`). Inline-style допустим лишь для значений, вычисляемых из данных (ширина полосы и т. п.).
19. Новые стили — в `styles/*.css`; `mobile.css` импортируется **последним** в `main.tsx`.
20. Все модальные окна — через `components/Modal.tsx`. Поля ввода ≥ 16px на мобильных (иначе iOS зумит).
21. Доступность: `aria-label` у иконок-кнопок, `htmlFor` у `label`.
22. Выбор режима — через `ModeSwitch` (на телефонах превращается в выпадающий список), кнопки панелей — через `ToolbarButton`.
- При работе с фронтендом, особенно с HTML, CSS, DOM и клиентским JavaScript, используйте скилл `modern-web-guidance` для актуальных рекомендаций.

### Новый тренажёр / вкладка (чек-лист)
`packages/shared/src/trainers.ts` (`TRAINERS`) → `frontend/src/config/tabs.ts` (`trainerUI`) → `components/routing/trainerScreens.ts` (`trainerScreens`) → при необходимости настройки, счёт, SRS и карта знаний. Проверьте тесты реестра, каталога и прогресса. Подробности — в разделе «Навигация и экраны» в `ARCHITECTURE.md`.

### PWA / Service Worker
23. `GET /api/words` и `GET /api/categories` требуют Telegram-сессии (`requireLearner`), **они не публичные**. `frontend/public/sw.js` не кэширует никакие `/api/*` ответы, включая словарь, админские данные и аналитику; при изменении правил кэширования обновите версию Service Worker (в production её задаёт сборка).
24. `sw.js` и `manifest.webmanifest` отдаются без долгого кэша (см. `nginx.conf`). Новый Service Worker автоматически активируется; после смены контроллера страница перезагружается и показывает исчезающее уведомление.

### База данных
25. Схема — `backend/prisma/schema.prisma`; применяется `prisma db push`. Сейчас `entrypoint.sh`, `npm start` и `server.ts` используют `--accept-data-loss`: не вносите деструктивных изменений схемы без бэкапа БД. Разовые правки данных делайте идемпотентными сервисами, как `backfillPartOfSpeech.ts` (вызываются при старте).
26. Дубликаты слов определяются `duplicateKey()` (`services/wordImport.ts`) — используйте её везде.

### Безопасность
27. Сессия Telegram живёт только в HttpOnly-cookie; права администратора проверяются на сервере по `TelegramUser.isAdmin`.
28. Секреты Telegram и AI — только из окружения, не в клиент и не в репозиторий. Права администратора задаются флагом `TelegramUser.isAdmin`.
29. Не логируйте персональные данные (IP и User-Agent из аналитики — только в БД).

## Перед завершением задачи
- `npm run lint` (в корне) и сборка фронта/бэка проходят.
- Новые строки интерфейса на русском, новые localStorage-ключи задокументированы в `ARCHITECTURE.md`.
- Обновлены `ARCHITECTURE.md` (структура, API, модель данных, ключи хранилища, переменные окружения) и `.env.example`, если они менялись.
