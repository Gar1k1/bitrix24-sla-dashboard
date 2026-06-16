# SLA Dashboard для Битрикс24

Дашборд SLA по открытой линии «Техническая поддержка IT»: метрики по чатам и операторам
с учётом рабочего времени, переписка, оценки клиентов и импорт архива диалогов.

## Стек
- **Backend**: Node.js + Express + SQLite (better-sqlite3), клиент Bitrix24 REST.
- **Frontend**: React + Vite + Tailwind.
- **DevOps**: Docker Compose + Makefile.

## Возможности
- Активные чаты линии (live из Битрикс, кэш 5 мин) + периодические снимки в БД.
- **Переписка** сообщений хранится в SQLite и показывается в UI.
- **Три настраиваемых порога SLA** (вкладка «Настройка SLA», только admin):
  время до первого ответа, среднее время ответа, среднее время решения —
  всё считается **в рамках рабочей недели и рабочего времени** (настраивается там же).
- **Таблица коммуникаций**: коммуникация / ответственный / пользователь / 1-й ответ / решение / оценка / SLA.
- **Оценки клиентов** (👍/👎) по каждому диалогу + сводный **CSI** на дашборде.
- **Время решения** закрытого чата (от создания до закрытия, в рабочих часах).
- **Импорт архива 2026** — закрытые диалоги техподдержки из Excel-экспорта Контакт-центра.

## Быстрый старт (локально)
```bash
cd backend && npm install && npm start      # http://localhost:3000
cd frontend && npm install && npm run dev    # http://localhost:5173
```
Логины (из `.env`): `admin/admin` (полный доступ), `viewer/viewer` (только просмотр).

## Импорт архивных диалогов
1. В Битрикс24: **Контакт-центр → Список диалогов**, отфильтровать по линии и периоду, **Экспорт в Excel**.
2. Положить файл в `backend/data/import/` (любой `*.xls`/`*.xlsx`).
3. Запустить импорт:
```bash
cd backend && npm run backfill          # все сессии (resume: уже загруженные пропускаются)
npm run backfill -- --limit 20          # первые 20 (для проверки)
npm run backfill -- --force             # перезалить уже импортированные
```
Импортёр берёт из Excel № (session id), даты, оценку клиента, а переписку и метрики
дотягивает через `imopenlines.session.history.get`. Время решения считается в рабочих часах.

## Запуск в Docker (одна команда)
```bash
make up            # сборка + старт backend(:3000) и frontend(:8080)
make backfill      # разовый импорт архива из backend/data/import/
make logs          # логи
make down          # стоп
```
Без make: `docker compose up -d --build`, импорт — `docker compose --profile backfill run --rm backfill`.
SQLite-БД и Excel-импорт лежат на хосте в `backend/data` (переживают пересборку).

## Основные эндпоинты
```
POST /api/auth/login
GET  /api/sla/summary                 # сводка + 3 SLA-метрики + CSI
GET  /api/sla/chats                    # чаты (active/closed/архив) с оценкой
GET  /api/sla/chats/:id/messages       # переписка активного чата
GET  /api/sla/sessions/:id/messages    # переписка архивной сессии
GET  /api/sla/communications           # таблица коммуникаций
GET  /api/sla/operators                # сводка по операторам
GET  /api/sla/dynamics                 # динамика по дням
GET  /api/sla/settings                 # пороги SLA + рабочее время
PUT  /api/sla/settings                 # изменить пороги (только admin)
GET  /api/sla/config | /storage | /health
POST /api/sla/refresh | /snapshot
```

## Конфигурация (`.env`)
См. `.env.example`. Ключевое: `BITRIX_WEBHOOK_URL`, `BITRIX_LINE_ID`, `USERS_JSON`,
дефолтные пороги SLA и рабочее время (далее редактируются в UI и хранятся в БД).
