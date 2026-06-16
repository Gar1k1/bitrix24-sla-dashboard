# Backend — SLA Dashboard API
FROM node:18-slim

# Зависимости для сборки нативного better-sqlite3 (если нет prebuilt)
RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 make g++ \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package*.json ./
RUN npm ci --omit=dev

COPY src ./src

# Каталоги для БД и импортируемых Excel-файлов (монтируются томом/бинд-маунтом)
RUN mkdir -p data/import

EXPOSE 3000
CMD ["node", "src/server.js"]
