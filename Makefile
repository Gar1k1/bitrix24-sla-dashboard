.PHONY: up down logs build backfill ps restart

# Поднять backend + frontend (сборка при необходимости)
up:
	docker compose up -d --build

# Остановить и удалить контейнеры
down:
	docker compose down

# Логи всех сервисов
logs:
	docker compose logs -f

# Только пересборка образов
build:
	docker compose build

# Разовый импорт архивных диалогов из backend/data/import/*.xls
backfill:
	docker compose --profile backfill run --rm backfill

# Статус контейнеров
ps:
	docker compose ps

# Перезапуск
restart:
	docker compose restart
