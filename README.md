# nsfwterest

Аналог Pinterest с NSFW-тематикой. Аккаунт = ник + мнемоническая фраза, без паролей и почты.

## Что внутри

- **apps/api** — Fastify + Prisma (PostgreSQL) + sharp. JWT-авторизация, загрузка изображений (multipart, стрим без потери полей), медиа за httpOnly-cookie, FTS-поиск с русским стеммингом, подборки, лайки, репины, комменты, подписки, жалобы с авто-скрытием на 5+, уведомления, похожие пины по тегам, популярные теги.
- **apps/web** — Vite + React 19, хеш-роутер, masonry-лента, safe mode, адаптив.
- **packages/shared** — общие типы.

## Разработка

```sh
docker compose up -d          # postgres 16, доступ через unix-сокет ./pgsock (TCP на хосте перехвачен)
pnpm install
pnpm approve-builds --all     # один раз: sharp, prisma, esbuild
pnpm --filter api db:push     # схема → БД
pnpm seed                     # демо-контент: 6 авторов, 36 пинов (фразы в apps/api/seed-users.json)
pnpm dev:api                  # api на :4000
pnpm dev:web                  # web на :5173 (проксирует /api и /media на :4000)
```

Открыть http://localhost:5173

## Аккаунты

Аккаунт — это ник + фраза-сид (12 слов BIP39). Фраза выдаётся один раз при
регистрации и является паролем: без неё вход невозможен, восстановления нет.
Почта не нужна.

## Прод

```sh
pnpm --filter api db:push     # или prisma migrate, если ведёте миграции
pnpm build                    # собирает apps/web/dist
NODE_ENV=production pnpm start # api раздаёт собранный spa на :4000
```

Сервер сам подхватывает `apps/web/dist` и отдаёт приложение на `/`: прямые
заходы на любой GET-путь получают index.html, `/api`-роуты и `/media`
остаются собой. Отдельный веб-сервер не нужен.

### Обязательные env-переменные (apps/api/.env)

| переменная | зачем | прод-значение |
|---|---|---|
| `DATABASE_URL` | подключение | сокет-хост или tcp-адрес |
| `JWT_SECRET` | подпись токенов | минимум 16 символов; с `dev-secret` прод-старт падает |
| `NODE_ENV` | режим | `production` |
| `HOST` | куда биндиться | `127.0.0.1` за nginx; иначе `0.0.0.0` |
| `PORT` | порт | `4000` |
| `CORS_ORIGIN` | домены фронта через запятую | твой домен; пусто = «все» (только для дева) |
| `COOKIE_SECURE` | secure-флаг cookie медиа | `true` только за https |
| `TRUST_PROXY` | реальный ip за прокси для рейт-лимитов | `true` за nginx |
| `LOG_LEVEL` | pino | `info` |

Без `NODE_ENV=production` сервер стартует с дев-допущениями: любой
cors-источник, детали ошибок наружу, дефолтный секрет допустим.

### За прокси (nginx / cloudflare)

Готовые файлы для сервера: [docs/deploy/nginx-nsfwterest.conf](docs/deploy/nginx-nsfwterest.conf)
(транспорт на :4000, `/api/` срезается, остальное отдаёт сам api) и
[docs/deploy/nsfwterest-api.service](docs/deploy/nsfwterest-api.service)
(systemd-юнит с автостартом). За https включайте `COOKIE_SECURE=true`.

### Проверки перед выкладкой

```sh
pnpm --filter api exec tsc --noEmit
pnpm --filter web exec tsc --noEmit
curl -s localhost:4000/health   # процесс жив
curl -s localhost:4000/readyz   # база отвечает
```

## Медиа

Файлы лежат в `apps/api/storage` (pins/ — оригиналы, thumbs/ — webp-превью).
Статика `/media/*` закрыта httpOnly cookie, которую выдаёт auth — теги `<img>`
не умеют заголовки авторизации. Прямые ссылки без токена не работают.

## Архитектурные заметки

- Рейт-лимиты в памяти одного процесса: для нескольких инстансов api за
  балансером нужен redis-бакет.
- Жалобы: 5+ скрывают пин из лент, поиска и профиля, контент остаётся
  доступен по прямой ссылке.
- Репины уникальны: один пользователь — один репин конкретного пина.
- Логин-брутфорс считается только по проваленным попыткам (10 / 15 мин на
  ip+ник), регистрация 20/час с ip. В проде за прокси включите
  `TRUST_PROXY=true`, иначе лимиты считают всех как один ip.

## Переезд на другой сервер

Репозиторий переносится одним файлом — git bundle (вся история, без node_modules,
storage и базы):

```sh
# на старой машине
git bundle create nsfwterest.bundle --all

# перетащить (scp, флешка — что угодно)
scp nsfwterest.bundle user@newserver:~/

# на новом сервере
git clone nsfwterest.bundle nsfwterest && cd nsfwterest
git remote remove origin   # bundle не должен остаться origin
```

Дальше — как в прод-разделе, но по порядку. **Полный сброс данных происходит
сам собой**: docker-том `dbdata` на новом сервере создаётся пустым, `db:push`
делает чистую схему, старые пользователи, пины и файлы не переносятся — их и
не должно быть во «вселенной заново». Что важно знать:

- `apps/api/.env` **не переносится** — в нём абсолютный путь сокета этой машины
  и dev-секрет. На новом сервере пишется заново по `.env.example`: свой
  `DATABASE_URL` (путь к новому `pgsock`), свежий `JWT_SECRET`
  (`openssl rand -hex 32`), прод-переменные из таблицы выше
- `apps/api/storage` не переносится: старые картинки умерли вместе со старой
  базой — на новой машине лента начинается с нуля
- твой аккаунт и все фразы-сиды не переносятся: зарегистрируйся заново и
  запиши новую фразу — она выдаётся один раз
- `pnpm seed` на новой машине опционален: если нужен демо-контент для
  проверки, что всё живо — прогони, фразы сидов будут в
  `apps/api/seed-users.json` (новые, старые не работают)

Сброс на уже работающем новом сервере (если захочется начать заново ещё раз):

```sh
docker compose down -v   # -v сносит том dbdata — все данные
pnpm --filter api db:push
```

## Структура

- `apps/api` — Fastify + Prisma + sharp, JWT auth, unix-сокет к БД
- `apps/web` — Vite + React
- `packages/shared` — общие типы
- `PLAN.md` — план проекта
