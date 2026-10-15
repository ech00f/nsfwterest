# nsfwterest

Аналог Pinterest с NSFW-тематикой. Этап 1 — каркас: auth, стена входа, пустая сетка.

## Запуск

```sh
docker compose up -d          # postgres
pnpm install
pnpm db:push                  # prisma schema → БД (+ генерация клиента)
pnpm dev:api                  # api на :4000
pnpm dev:web                  # web на :5173
```

Открыть http://localhost:5173

## Структура

- `apps/api` — Fastify + Prisma, JWT auth
- `apps/web` — Vite + React
- `packages/shared` — общие типы
- `PLAN.md` — план проекта
