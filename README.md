# Recommendation Server — документация

Backend-сервис для сбора событий из [KudaGo API](https://kudago.com/public-api/) и персонализированных рекомендаций пользователям. Данные хранятся в Supabase (PostgreSQL), аутентификация — через Supabase Auth.

## Стек

| Компонент | Технология |
|-----------|------------|
| Runtime | Node.js + TypeScript |
| HTTP-сервер | Express 5 |
| База данных | Supabase (PostgreSQL) |
| Внешний API | KudaGo Public API v1.4 |

Исходный код сервера находится в папке `events-server/`.

---

## Что уже реализовано

### 1. Синхронизация событий (KudaGo → Supabase)

- Загрузка актуальных событий из KudaGo API по городам или одному городу.
- Нормализация данных: категория, цена, координаты, даты, venue, URL.
- Upsert в таблицу `events` по полю `external_id` (повторный sync не создаёт дубликаты).

### 2. Профиль пользователя

- Сохранение `display_name`, `city`, `interests` в таблицу `users`.
- Поле `price_penalty` обновляется автоматически при взаимодействиях с платными событиями.

### 3. Геолокация

- Запись координат пользователя в `user_locations` для учёта расстояния до событий.

### 4. Взаимодействия с событиями

- Типы действий: `view`, `click`, `like`, `dislike`, `bookmark`.
- Каждое действие сохраняется в `interactions`.
- На основе действий обновляются веса категорий в `user_preferences`.
- Like/dislike на платных событиях меняет `price_penalty` пользователя.

### 5. Рекомендации

Гибридный алгоритм ранжирования учитывает:

- **Предпочтения по категориям** — накопленные веса из `user_preferences`.
- **Интересы** — текстовое совпадение с названием и описанием события.
- **Город** — фильтрация и бонус за совпадение города профиля.
- **Геолокация** — бонус за близость (< 10 км / < 50 км), формула Haversine.
- **Популярность** — агрегация всех взаимодействий по событию.
- **Актуальность** — бонус за события «завтра», «на этой неделе», «в этом месяце».
- **Цена** — бонус за бесплатные события, штраф за платные (с учётом `price_penalty`).
- **Разнообразие** — топ-8 + 2 события из других категорий.

### 6. Аутентификация

- JWT-токен Supabase Auth в заголовке `Authorization: Bearer <token>`.
- Защищённые маршруты: `/users/*`, `/location`, `/interactions`, `/recommendations`.
- Публичный маршрут: `GET /events/sync`.

---

## Структура проекта

```
events-server/
├── src/
│   ├── index.ts                 # Точка входа, подключение роутов
│   ├── db/supabase.ts           # Клиент Supabase
│   ├── middlewares/auth.ts      # Проверка JWT
│   ├── routes/
│   │   ├── events.ts            # Синхронизация событий
│   │   ├── users.ts             # Профиль пользователя
│   │   ├── location.ts          # Геолокация
│   │   ├── interactions.ts      # Взаимодействия
│   │   └── recommendations.ts   # Рекомендации
│   ├── services/
│   │   ├── kudagoService.ts     # Загрузка из KudaGo
│   │   └── saveEvents.ts        # Сохранение в БД
│   └── types/express.d.ts       # Типизация req.user
├── package.json
└── tsconfig.json
```

---

## Требования к базе данных (Supabase)

Сервис ожидает следующие таблицы:

| Таблица | Назначение |
|---------|------------|
| `events` | События из KudaGo (`external_id` — уникальный ключ) |
| `users` | Профили (`id` = UUID из Supabase Auth) |
| `user_locations` | История координат пользователя |
| `interactions` | Действия пользователя с событиями |
| `user_preferences` | Веса предпочтений по категориям |

Поля таблицы `events`, которые заполняет сервер: `external_id`, `source`, `title`, `description`, `category`, `price_min`, `price_max`, `city`, `venue`, `location_lat`, `location_lon`, `start_date`, `end_date`, `always_available`, `url`.

---

## Настройка и запуск

### 1. Переменные окружения

Создайте файл `events-server/.env`:

```env
SUPABASE_URL=https://your-project.supabase.co
SUPABASE_SERVICE_ROLE_KEY=your-service-role-key
PORT=3000
```

> `SUPABASE_SERVICE_ROLE_KEY` — секретный ключ с полным доступом к БД. Не публикуйте его и не используйте на клиенте.

### 2. Установка зависимостей

```bash
cd events-server
npm install
```

### 3. Запуск

```bash
cd events-server

# Режим разработки (TypeScript напрямую)
npm run dev

# Продакшен
npm run build
npm start
```

Сервер по умолчанию слушает порт **3000**. Проверка: `GET http://localhost:3000/` → `"Server is running!"`.

---

## API

Базовый URL: `http://localhost:3000`

### Проверка работы

```http
GET /
```

### Синхронизация событий (без авторизации)

```http
GET /events/sync?pageSize=20&maxPages=5&city=msk
```

| Параметр | По умолчанию | Описание |
|----------|--------------|----------|
| `pageSize` | 20 | Событий на страницу KudaGo API |
| `maxPages` | 5 | Максимум страниц на город |
| `city` | — | Slug города (`msk`, `spb`, `nsk` и т.д.). Без параметра — все города (до 1000 событий) |

**Пример ответа:**

```json
{
  "message": "Events synced successfully",
  "count": 87
}
```

**Популярные slug городов KudaGo:** `msk`, `spb`, `nsk`, `ekb`, `kzn`, `nnovgorod`.

---

### Профиль пользователя

```http
POST /users/profile
Authorization: Bearer <supabase_jwt>
Content-Type: application/json

{
  "display_name": "Иван",
  "city": "Moscow",
  "interests": ["джаз", "театр", "выставки"]
}
```

Поддерживаемые значения `city` для маппинга в рекомендациях: `Moscow`, `Saint Petersburg`, `Nizhny Novgorod`, `Ekaterinburg`, `Kazan`, `Novosibirsk`.

---

### Геолокация

```http
POST /location
Authorization: Bearer <supabase_jwt>
Content-Type: application/json

{
  "lat": 55.7558,
  "lon": 37.6173
}
```

---

### Взаимодействие с событием

```http
POST /interactions
Authorization: Bearer <supabase_jwt>
Content-Type: application/json

{
  "event_id": "uuid-события-из-таблицы-events",
  "action_type": "like"
}
```

| `action_type` | Вес для предпочтений |
|---------------|----------------------|
| `view` | +0.1 |
| `click` | +0.2 |
| `bookmark` | +0.5 |
| `like` | +1 |
| `dislike` | −1 |

При повторной записи того же взаимодействия (нарушение unique constraint) сервер вернёт `"Interaction already exists"`.

---

### Рекомендации

```http
GET /recommendations?limit=10&city=msk
Authorization: Bearer <supabase_jwt>
```

| Параметр | По умолчанию | Описание |
|----------|--------------|----------|
| `limit` | 10 | Количество рекомендаций |
| `city` | — | Фильтр по slug города; если не указан — берётся город из профиля |

**Пример ответа:**

```json
{
  "recommendations": [
    {
      "id": "...",
      "title": "Концерт ...",
      "category": "concert",
      "city": "msk",
      "price_min": 0,
      "score": 12.5,
      "...": "остальные поля события"
    }
  ]
}
```

Поле `score` — итоговый балл ранжирования (чем выше, тем релевантнее).

---

## Типичный сценарий использования

```mermaid
sequenceDiagram
    participant Admin
    participant Server
    participant KudaGo
    participant Supabase
    participant Client

    Admin->>Server: GET /events/sync?city=msk
    Server->>KudaGo: Загрузка событий
    Server->>Supabase: upsert events

    Client->>Supabase: Регистрация / вход (Supabase Auth)
    Client->>Server: POST /users/profile (JWT)
    Client->>Server: POST /location (JWT)
    Client->>Server: POST /interactions (JWT)
    Server->>Supabase: interactions + user_preferences

    Client->>Server: GET /recommendations (JWT)
    Server->>Supabase: events, preferences, locations
    Server->>Client: Отсортированный список событий
```

1. **Администратор** запускает `GET /events/sync` для наполнения базы событиями.
2. **Клиент** регистрируется через Supabase Auth и получает JWT.
3. **Клиент** отправляет профиль и (опционально) геолокацию.
4. **Клиент** фиксирует просмотры, лайки и другие действия через `POST /interactions`.
5. **Клиент** запрашивает `GET /recommendations` — сервер возвращает персонализированный список.

---

## Получение JWT для тестирования

Токен выдаёт Supabase Auth при регистрации или входе пользователя. Пример через Supabase JS SDK на клиенте:

```javascript
const { data, error } = await supabase.auth.signInWithPassword({
  email: 'user@example.com',
  password: 'password',
});
const token = data.session.access_token;
// Используйте: Authorization: Bearer <token>
```

Для ручного тестирования можно использовать Supabase Dashboard → Authentication → Users или curl с anon key через Supabase Auth REST API.

---

## Пример curl-запросов

```bash
# Синхронизация событий Москвы
curl "http://localhost:3000/events/sync?city=msk&pageSize=50&maxPages=3"

# Сохранение профиля
curl -X POST http://localhost:3000/users/profile \
  -H "Authorization: Bearer YOUR_JWT" \
  -H "Content-Type: application/json" \
  -d '{"display_name":"Test","city":"Moscow","interests":["концерт","театр"]}'

# Лайк события
curl -X POST http://localhost:3000/interactions \
  -H "Authorization: Bearer YOUR_JWT" \
  -H "Content-Type: application/json" \
  -d '{"event_id":"EVENT_UUID","action_type":"like"}'

# Рекомендации
curl "http://localhost:3000/recommendations?limit=5" \
  -H "Authorization: Bearer YOUR_JWT"
```

---

## Что пока не реализовано

- CRUD для событий напрямую (только sync из KudaGo).
- Эндпоинт получения списка событий / одного события.
- Пагинация и фильтры в `/recommendations` (кроме `limit` и `city`).
- Swagger / OpenAPI документация.
- Тесты.
- CI/CD и Docker.
