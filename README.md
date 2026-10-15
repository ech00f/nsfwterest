# nsfwterest

Аналог Pinterest с NSFW-тематикой. Этап 1 (каркас) и этап 2 (пины и лента) готовы.

## Запуск

```sh
docker compose up -d          # postgres, доступ через unix-сокет ./pgsock (TCP на хосте перехвачен)
pnpm install
pnpm approve-builds --all     # один раз: sharp, prisma, esbuild
pnpm db:push                  # prisma schema → БД (+ генерация клиента)
pnpm dev:api                  # api на :4000
pnpm dev:web                  # web на :5173
```

Открыть http://localhost:5173

## Аккаунты

Аккаунт — это ник + фраза-сид (12 слов BIP39). Фраза выдаётся один раз при
регистрации и является паролем: без неё вход невозможен, восстановления нет.
Почта не нужна.

## Медиа

Файлы лежат в `apps/api/storage` (pins/ — оригиналы, thumbs/ — webp-превью).
Статика `/media/*` закрыта httpOnly cookie, которую выдаёт auth — теги `<img>`
не умеют заголовки авторизации.

## Структура

- `apps/api` — Fastify + Prisma + sharp, JWT auth, unix-сокет к БД
- `apps/web` — Vite + React
- `packages/shared` — общие типы
- `PLAN.md` — план проекта
