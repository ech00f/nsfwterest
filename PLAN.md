# nsfwterest — план проекта

Аналог Pinterest с NSFW-тематикой: бесконечная masonry-лента визуального контента,
борды, теги, лайки, поиск. 18+ гейт на входе.

---

## 1. Концепция

- Ядро — визуальная лента: пины (изображения/GIF/короткие видео) в masonry-сетке.
- Социальный слой: борды, сохранения (saves/repins), лайки, подписки, комменты.
- NSFW-специфика:
  - auth-стена: без аккаунта контента не видно вообще — гость видит только лендинг с формой входа/регистрации (никаких age gate);
  - blur на чувствительных превью с раскрытием по клику + глобальный safe-mode тумблер;
  - категории/теги контента как первоклассная навигация (это не приложение, а каталог);
  - приватные борды — по умолчанию.

## 2. Стек

| Слой      | Выбор                                    | Почему                                             |
|-----------|------------------------------------------|----------------------------------------------------|
| Фронт     | Vite + React + TypeScript                | быстрый дев-цикл, экосистема                       |
| Бэк       | Node + Fastify                           | лёгкий, быстрый, schema-first (zod)                |
| БД        | PostgreSQL + Prisma                      | транзакции, полнотекстовый поиск из коробки        |
| Медиа     | локальное FS-хранилище + sharp (превью)  | без S3 на MVP; путь к S3 оставить за интерфейсом   |
| Стили     | Tailwind CSS                             | скорость вёрстки сеток и ховеров                   |
| Auth      | JWT (access+refresh), bcrypt             | просто и достаточно                                |

Структура монорепо:

```
nsfwterest/
  apps/
    web/        # Vite + React
    api/        # Fastify + Prisma
  packages/
    shared/     # общие типы и zod-схемы
  storage/      # медиафайлы (git-ignored)
  docker-compose.yml  # postgres
```

## 3. Модель данных (MVP)

- **users** — id, username, password_hash (bcrypt от BIP39 сид-фразы из 12 слов), avatar, bio, created_at. Почты нет: ник — логин, фраза — пароль, показывается один раз.
- **pins** — id, author_id, media_path, thumb_path, width, height, kind (image/gif/video), title, description, is_sensitive, created_at
- **boards** — id, owner_id, title, is_private, created_at
- **board_pins** — board_id, pin_id, added_at (уникальная пара)
- **tags** — id, slug, label
- **pin_tags** — pin_id, tag_id
- **likes** — user_id, pin_id
- **saves** — user_id, pin_id (быстрое «в коллекцию» без борда)
- **follows** — follower_id, followee_id
- **comments** — id, pin_id, user_id, body, created_at
- **reports** — id, pin_id, user_id, reason, status (модерация)

## 4. API (основные маршруты)

```
POST   /auth/register            # {username} → {token, user, mnemonic} — mnemonic один раз
POST   /auth/login               # {username, mnemonic} → {token, user} + httpOnly cookie на /media
POST   /auth/refresh | GET /auth/me
GET    /feed?tab=fresh|popular|following&cursor=
POST   /pins                     # multipart: media, title?, tags?, isSensitive → sharp-превью
GET    /pins/:id
GET    /media/*                  # статика за httpOnly cookie (img-теги не умеют заголовки)
POST   /pins/:id/like   DELETE /pins/:id/like
POST   /pins/:id/save   DELETE /pins/:id/save
POST   /pins/:id/comments
GET    /boards/:user  POST /boards  POST /boards/:id/pins
GET    /search?q=&tags=&sort=
POST   /users/:id/follow  DELETE /users/:id/follow
POST   /reports
```

Курсорная пагинация везде (cursor = created_at+id), никаких offset на больших лентах.

## 5. UI

- Топбар: логотип, поиск, safe-mode тумблер, аватар.
- Гость (без входа): лендинг — логотип, слоган, формы регистрации/входа; API-маршруты контента требуют JWT и отдают 401, фронт на 401 всегда редиректит на лендинг.
- Лента: masonry (CSS columns на MVP → JS-балансировка при проблемах с порядком), бесконечный скролл.
- Карточка пина: превью, ховер → кнопки «сохранить», «лайк», теги.
- Детальная пина: медиа, автор, борды-кнопка «сохранить в борд», комменты, похожее снизу.
- Профиль: сетка пинов + вкладка бордов.
- Загрузка: drag&drop + прогресс, авто-теги (ввод slug'ов руками на MVP).

## 6. Этапы

1. **Скелет** — ✅ готово. Монорепо, postgres (unix-сокет из-за перехвата TCP на хосте), Prisma-схема всех таблиц, auth (register/login/refresh/me), auth-стена (гость → лендинг, все контентные маршруты за JWT), пустая сетка с editorial-заглушкой.
2. **Пины и лента** — ✅ готово. Upload (drag&drop, sharp webp-превью 640px), masonry, бесконечный скролл, фиды fresh/popular/following с курсорами, blur sensitive в safe mode, медиа-статика за auth.
3. **Интерактив** — ✅ готово. Лайки, saves, борды (приватные по умолчанию, пикер при сохранении), репины через `repinOf`-связь без копирования файлов, комменты, подписки, hash-роутер (`#/pin/:id`, `#/user/:username`, `#/boards`, `#/board/:id`), деталка пина (closeup), профили.
4. **Поиск** — полнотекстовый (Postgres tsvector), фильтры по тегам, сортировки.
5. **Полировка** — тёмная тема по умолчанию, адаптив, lazy-load изображений, отчёты/модерация, минимизация N+1.

Каждый этап заканчивается рабочим демо, а не «почти готово».

## 7. Риски

- Видео — тяжелее всего: на MVP только image/gif, видео отдельным этапом.
- Лента «похожего» — на MVP просто «свежее из тех же тегов», векторный поиск потом.
- Модерация — минимум: reports + ручное скрытие пина, автобана нет.


## Этап 6 — прод-готовность ✅

- env-конфиг: dotenv загружается явно, JWT_SECRET обязателен в prod (старт падает на dev-секрете), CORS-домены из CORS_ORIGIN, HOST/TRUST_PROXY/COOKIE_SECURE/LOG_LEVEL
- единый обработчик ошибок: в prod наружу без потрохов, всё логируется
- /readyz — проверка базы для мониторинга
- api раздаёт собранный spa (apps/web/dist) + fallback на index.html для любых GET-путей
- логин: тайминг-выравнивание против enum юзеров (пустой bcrypt-сравнение на несуществующем нике)
- cookie медиа: secure-флаг по COOKIE_SECURE
- подписка наконец шлёт уведомление (upsert, а не create — фикс пропущенного хука)
- скрытые по жалобам пины убраны и из профиля
- гонка названий подборок -> честный 409
- pnpm build / pnpm start, tsx перенесён в dependencies, dotenv добавлен
- README: прод-инструкция и таблица env
- смоук прод-режима: spa, health/readyz, медиа-стена, cookie, санитайз ошибок — проверены
