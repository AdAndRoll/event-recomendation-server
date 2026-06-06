# LLM-интеграция в рекомендательную систему

Пошаговый план интеграции локальной LLM (Ollama) и семантических эмбеддингов в проект рекомендаций городских мероприятий.

---

## Общий план (мини-задачи)

| # | Задача | Статус | Как протестировать |
|---|--------|--------|-------------------|
| 1 | Supabase-схема + Ollama + извлечение сущностей | ✅ Готово | `GET /events/llm/health`, `POST /events/llm/extract`, `POST /events/llm/process` |
| 2 | Embeddings E5 + `event_embeddings` | ✅ Готово | `GET /events/llm/embedding/health`, `POST /events/llm/embed/process` |
| 3 | `user_entity_preferences` при interactions | ✅ Готово | `POST /interactions`, затем `GET /interactions/entity-preferences` |
| 4 | \(S_{\text{entity}} + S_{\text{sem}}\) в `/recommendations` | ✅ Готово | `GET /recommendations?debug=true` |
| 5 | Профильный эмбеддинг пользователя + холодный старт | ✅ Готово | `POST /users/embedding/refresh`, `GET /users/embedding` |
| 6 | Offline-оценка (NDCG@K, ablation) | ✅ Готово | `npx ts-node src/scripts/evaluateRecommendations.ts --city=ekb --k=10` (результаты — в `EXPERIMENT_RESULTS.md`) |

---

## Математическая модель (целевая)

Итоговый рейтинг мероприятия \(i\) для пользователя \(u\):

\[
\text{score}(u, i) = S_{\text{cat}} + S_{\text{entity}} + S_{\text{sem}} + S_{\text{geo}} + S_{\text{pop}} + S_{\text{time}} + S_{\text{price}}
\]

### Задача 1 — основа для \(S_{\text{entity}}\)

LLM извлекает множество сущностей события:

\[
E_i = \{(e, t) \mid e \in \text{text}_i,\ t \in \{\text{artist}, \text{genre}, \text{theme}\}\}
\]

Функция извлечения:

\[
\Phi_{\text{LLM}}(\text{title}, \text{description}) \rightarrow \{\text{artists}, \text{genres}, \text{themes}\}
\]

Сущности сохраняются в `event_entities`. На задаче 4 появится:

\[
S_{\text{entity}}(u, i) = \sum_{(e,t) \in E_i} \lambda_t \cdot w_u(e)
\]

---

## Задача 1 — что сделано

### 1. SQL-миграция Supabase

Файл: [`supabase/001_llm_schema.sql`](supabase/001_llm_schema.sql)

Создаёт таблицы:
- **`event_entities`** — сущности из текста (используется сейчас)
- **`user_entity_preferences`** — для задачи 3
- **`event_embeddings`**, **`user_embeddings`** — для задачи 2 (pgvector)

### 2. Конфигурация

Файл: [`src/config/llm.ts`](src/config/llm.ts)

Переменные окружения (добавьте в `events-server/.env`):

```env
OLLAMA_BASE_URL=http://localhost:11434
OLLAMA_MODEL=qwen2.5:3b
ENTITY_EXTRACTION_ENABLED=true
OLLAMA_REQUEST_DELAY_MS=200
EMBEDDING_MODEL=Xenova/multilingual-e5-small
```

### 3. Сервисы

| Файл | Назначение |
|------|------------|
| `src/services/ollamaService.ts` | HTTP-клиент Ollama, health-check |
| `src/services/entityExtractionService.ts` | Промпт, парсинг JSON, нормализация |
| `src/services/saveEventEntities.ts` | CRUD для `event_entities` |
| `src/services/processEventEntities.ts` | Пакетная обработка событий |
| `src/services/embeddingService.ts` | Локальные E5-эмбеддинги |
| `src/services/saveEventEmbeddings.ts` | Сохранение `vector(384)` |
| `src/services/processEventEmbeddings.ts` | Пакетная обработка эмбеддингов |

### 4. API-эндпоинты

| Метод | URL | Описание |
|-------|-----|----------|
| GET | `/events/llm/health` | Ollama доступен, модель установлена |
| POST | `/events/llm/extract` | Тест LLM без БД |
| POST | `/events/llm/process?limit=5&city=nnovgorod` | Обработать N событий без сущностей |
| GET | `/events/llm/embedding/health` | Проверка embedding-модели |
| POST | `/events/llm/embed` | Тест эмбеддинга без БД |
| POST | `/events/llm/embed/process?limit=5&city=ekb` | Обработать N событий без эмбеддингов |
| POST | `/events/:eventId/entities/extract` | Одно событие по id |
| GET | `/events/:eventId/entities` | Прочитать сохранённые сущности |
| POST | `/events/:eventId/embedding/create` | Создать эмбеддинг одного события |
| GET | `/events/:eventId/embedding` | Метаданные эмбеддинга события |

---

## Что сделать в Supabase (задача 1)

1. Откройте [Supabase Dashboard](https://supabase.com/dashboard) → ваш проект.
2. **SQL Editor** → New query.
3. Скопируйте содержимое файла `events-server/supabase/001_llm_schema.sql`.
4. Нажмите **Run**.
5. Если Supabase спрашивает про **Row Level Security** — выберите **Enable RLS** (рекомендуется).
6. **Table Editor** → убедитесь, что появилась таблица `event_entities`.

> **RLS:** Express-сервер использует `SUPABASE_SERVICE_ROLE_KEY` и **обходит RLS**. Политики закрывают прямой доступ с `anon`/`authenticated` ключей; запись в LLM-таблицы идёт только через ваш сервер.

> Если таблица `events` уже существует с другой структурой — миграция только добавляет новые таблицы, существующие не трогает.

---

## Что сделать на ПК (Ollama + GPU)

### 1. Установить Ollama

Скачайте с [https://ollama.com](https://ollama.com) и установите.

### 2. Скачать модель (рекомендуется для GPU ~6–8 GB VRAM)

```powershell
ollama pull qwen2.5:3b
```

Альтернативы:
- `llama3.2:3b` — быстрее, чуть хуже на русском
- `qwen2.5:7b` — лучше качество, нужно больше VRAM

### 3. Проверить установку `qwen2.5:3b`

```powershell
# Список скачанных моделей (должна быть qwen2.5:3b)
ollama list

# Детали модели
ollama show qwen2.5:3b

# API Ollama — список моделей в JSON
curl http://localhost:11434/api/tags

# Быстрый тест генерации
ollama run qwen2.5:3b "Ответь одним словом: ok"
```

Если модели нет в списке:

```powershell
ollama pull qwen2.5:3b
```

### 4. Запустить сервер

```powershell
cd events-server
npm run dev
```

---

## Тестирование задачи 1

### Шаг A — health-check

```powershell
curl http://localhost:3000/events/llm/health
```

Ожидаемый ответ:

```json
{
  "ok": true,
  "model": "qwen2.5:3b",
  "modelsAvailable": ["qwen2.5:3b"]
}
```

### Шаг B — извлечение без БД

```powershell
curl -X POST http://localhost:3000/events/llm/extract `
  -H "Content-Type: application/json" `
  -d "{\"title\":\"Концерт группы Ария\",\"description\":\"Heavy metal, легендарная группа, клуб Milk\"}"
```

### Шаг C — sync событий (если БД пустая)

```powershell
curl "http://localhost:3000/events/sync?city=nnovgorod&pageSize=10&maxPages=1"
```

### Шаг D — пакетное извлечение в БД

```powershell
curl -X POST "http://localhost:3000/events/llm/process?limit=3&city=nnovgorod"
```

Ответ:

```json
{
  "processed": 3,
  "entitiesSaved": 12,
  "errors": []
}
```

### Шаг E — проверка в Supabase

**Table Editor → event_entities** — должны появиться строки с `entity_type`: `artist`, `genre`, `theme`.

Или через API (подставьте UUID из таблицы `events`):

```powershell
curl http://localhost:3000/events/<EVENT_UUID>/entities
```

---

## Структура `event_entities`

| Поле | Тип | Описание |
|------|-----|----------|
| `event_id` | bigint | FK → events.id |
| `entity_name` | text | Нормализованное имя (lowercase) |
| `entity_type` | text | `artist` \| `genre` \| `theme` |
| `confidence` | float | 0–1 (пока 1.0 от LLM) |
| `source` | text | `llm` |

---

## Задача 2 — что сделано

Добавлены локальные семантические эмбеддинги через `@xenova/transformers` и модель `Xenova/multilingual-e5-small`.

Модель строит вектор мероприятия:

\[
\mathbf{v}_i = f_\theta(\text{"passage: "} + \text{text}_i), \quad \mathbf{v}_i \in \mathbb{R}^{384}
\]

Текст мероприятия формируется из:
- `title`
- очищенного от HTML `description`
- `category`
- `venue`
- `city`
- сущностей из `event_entities`

Вектор сохраняется в таблицу `event_embeddings` (`vector(384)`). На задаче 4 он будет использоваться для семантического слагаемого:

\[
S_{\text{sem}}(u,i) = \beta \cdot \cos(\mathbf{p}_u, \mathbf{v}_i)
\]

где \(\mathbf{p}_u\) — профильный вектор пользователя.

### Новые файлы задачи 2

| Файл | Назначение |
|------|------------|
| `src/services/textPreprocessing.ts` | Очистка HTML и нормализация текста |
| `src/services/embeddingService.ts` | Генерация E5-эмбеддингов |
| `src/services/saveEventEmbeddings.ts` | Сохранение в `event_embeddings` |
| `src/services/processEventEmbeddings.ts` | Пакетная обработка событий |

### Тестирование задачи 2

> Первый запуск скачивает модель `Xenova/multilingual-e5-small`, поэтому может занять несколько минут. После скачивания модель кэшируется локально.

#### Шаг A — проверить embedding-модель

```powershell
Invoke-RestMethod "http://localhost:3000/events/llm/embedding/health" |
  ConvertTo-Json -Depth 5
```

Ожидаемый результат:

```json
{
  "ok": true,
  "model": "Xenova/multilingual-e5-small",
  "dimensions": 384
}
```

#### Шаг B — тест эмбеддинга без БД

```powershell
$body = @{
  text = "концерт Feduk с живым бэндом, рэп и поп-музыка"
} | ConvertTo-Json -Compress

Invoke-RestMethod -Method Post `
  -Uri "http://localhost:3000/events/llm/embed" `
  -ContentType "application/json; charset=utf-8" `
  -Body ([System.Text.Encoding]::UTF8.GetBytes($body)) |
  ConvertTo-Json -Depth 5
```

Ожидаемый результат: `dimensions = 384`, `preview` содержит первые 8 чисел вектора.

#### Шаг C — создать эмбеддинг для одного события

Для вашего события Feduk:

```powershell
Invoke-RestMethod -Method Post "http://localhost:3000/events/1993/embedding/create" |
  ConvertTo-Json -Depth 5
```

Проверить сохранение:

```powershell
Invoke-RestMethod "http://localhost:3000/events/1993/embedding" |
  ConvertTo-Json -Depth 5
```

#### Шаг D — пакетно обработать события города

```powershell
Invoke-RestMethod -Method Post "http://localhost:3000/events/llm/embed/process?limit=3&city=ekb" |
  ConvertTo-Json -Depth 5
```

Ожидаемый результат:

```json
{
  "processed": 3,
  "embeddingsSaved": 3,
  "errors": []
}
```

### Проверка в Supabase

Откройте **Table Editor → event_embeddings**. Должны появиться строки:
- `event_id = 1993` или другие id событий
- `model = Xenova/multilingual-e5-small`
- `embedding` содержит вектор размерности 384

### Индекс pgvector

После того как накопите хотя бы несколько сотен эмбеддингов, выполните:

```sql
CREATE INDEX IF NOT EXISTS idx_event_embeddings_cosine ON event_embeddings
  USING ivfflat (embedding vector_cosine_ops) WITH (lists = 100);
```

Для маленького набора тестовых данных индекс пока не обязателен.

---

## Задача 3 — что сделано

Добавлено обновление `user_entity_preferences` при сохранении взаимодействия с событием.

Если пользователь взаимодействует с событием \(i\), для всех сущностей события \(E_i\) обновляется вес:

\[
w_u(e) \leftarrow w_u(e) + \Delta(a) \cdot c_e
\]

где:
- \(w_u(e)\) — вес сущности \(e\) в профиле пользователя \(u\)
- \(a\) — действие пользователя (`view`, `click`, `bookmark`, `like`, `dislike`)
- \(\Delta(a)\) — вес действия
- \(c_e\) — confidence сущности из `event_entities`

Веса действий:

| action_type | \(\Delta(a)\) |
|-------------|---------------|
| `view` | `+0.1` |
| `click` | `+0.2` |
| `bookmark` | `+0.5` |
| `like` | `+1` |
| `dislike` | `-1` |

### Новый сервис

| Файл | Назначение |
|------|------------|
| `src/services/userEntityPreferencesService.ts` | Обновление и чтение предпочтений по сущностям |

### Обновлённый API

`POST /interactions` теперь дополнительно возвращает:

```json
{
  "entityPreferencesUpdated": 4,
  "entityPreferenceUpdates": [
    {
      "entity_name": "feduk",
      "entity_type": "artist",
      "oldWeight": 0,
      "newWeight": 1,
      "delta": 1
    }
  ]
}
```

Добавлен маршрут:

```http
GET /interactions/entity-preferences
Authorization: Bearer <supabase_jwt>
```

### Тестирование задачи 3

Предусловия:
- для события `1993` уже есть сущности (`GET /events/1993/entities`)
- у вас есть JWT пользователя Supabase

В PowerShell:

```powershell
$TOKEN = "ВАШ_SUPABASE_JWT"
```

Поставить лайк событию Feduk:

```powershell
$body = @{
  event_id = 1993
  action_type = "like"
} | ConvertTo-Json -Compress

Invoke-RestMethod -Method Post `
  -Uri "http://localhost:3000/interactions" `
  -Headers @{ Authorization = "Bearer $TOKEN" } `
  -ContentType "application/json; charset=utf-8" `
  -Body ([System.Text.Encoding]::UTF8.GetBytes($body)) |
  ConvertTo-Json -Depth 6
```

Проверить предпочтения пользователя:

```powershell
Invoke-RestMethod `
  -Uri "http://localhost:3000/interactions/entity-preferences" `
  -Headers @{ Authorization = "Bearer $TOKEN" } |
  ConvertTo-Json -Depth 6
```

Ожидаемый результат: среди предпочтений есть `entity_name = "feduk"`, `entity_type = "artist"`, `weight > 0`.

> Если получите `Interaction already exists`, значит такое же действие для этого события уже записано. Для проверки используйте другой `action_type` (`bookmark`, `click`) или другое событие.

### Проверка в Supabase

Откройте **Table Editor → user_entity_preferences**. Должна появиться строка:

| user_id | entity_name | entity_type | weight |
|---------|-------------|-------------|--------|
| UUID пользователя | `feduk` | `artist` | `1` или больше |

---

## Задача 4 — что сделано

В `/recommendations` добавлены два LLM-слагаемых к итоговому score.

Итоговая формула:

\[
\text{score}(u,i) = S_{\text{cat}} + S_{\text{int}} + S_{\text{entity}} + S_{\text{sem}} + S_{\text{geo}} + S_{\text{pop}} + S_{\text{time}} + S_{\text{price}}
\]

### S_entity — предпочтения по сущностям

\[
S_{\text{entity}}(u,i) = \sum_{(e,t) \in E_i} \lambda_t \cdot w_u(e)
\]

Веса типов сущностей:

| Тип | \(\lambda_t\) |
|-----|---------------|
| `artist` | `2.0` |
| `genre` | `1.0` |
| `theme` | `0.5` |

### S_sem — семантическая близость

Профильный вектор пользователя строится как нормированное взвешенное среднее эмбеддингов событий с положительными действиями:

\[
\mathbf{p}_u = \frac{\sum_{j \in L_u} \alpha_j \mathbf{v}_j}{\left\| \sum_{j \in L_u} \alpha_j \mathbf{v}_j \right\|}
\]

Семантическое слагаемое:

\[
S_{\text{sem}}(u,i) = \beta \cdot \cos(\mathbf{p}_u, \mathbf{v}_i), \quad \beta = 3.0
\]

Веса \(\alpha_j\): `like = 1.0`, `bookmark = 0.5`, `click = 0.2`, `view = 0.1`.

При холодном старте (нет положительных действий или эмбеддингов) \(S_{\text{sem}} = 0\). Полноценный холодный старт через эмбеддинг интересов — задача 5.

### Новый сервис

| Файл | Назначение |
|------|------------|
| `src/services/recommendationScoringService.ts` | Загрузка весов/эмбеддингов, cosine, профильный вектор |

### Режим debug

`GET /recommendations?debug=true` добавляет к каждому событию `scoreBreakdown` с вкладом `interest`, `entity`, `semantic`, `popularity`, `price` — удобно для ablation в дипломе.

### Тестирование задачи 4

Предусловия:
- выполнена задача 3 (есть `user_entity_preferences`, например `artist=feduk`)
- для нескольких событий созданы эмбеддинги (`POST /events/llm/embed/process`)

Получить рекомендации с разбивкой score:

```powershell
Invoke-RestMethod `
  -Uri "http://localhost:3000/recommendations?city=ekb&limit=10&debug=true" `
  -Headers @{ Authorization = "Bearer $TOKEN" } |
  ConvertTo-Json -Depth 6
```

Ожидаемо:
- у события Feduk (`1993`) `scoreBreakdown.entity > 0` (за счёт `artist=feduk`)
- у событий, семантически похожих на лайкнутые, `scoreBreakdown.semantic > 0`
- события с этими бонусами поднимаются выше в списке

Сравнение baseline vs LLM-enhanced (для дипломной главы): временно можно занулить `SEMANTIC_BETA` и `ENTITY_TYPE_LAMBDA` в `recommendationScoringService.ts` и сравнить порядок выдачи.

---

## Задача 5 — что сделано

Добавлен профильный эмбеддинг пользователя в таблицу `user_embeddings`.

Теперь система выбирает источник профильного вектора в таком порядке:

1. **behavior** — взвешенное среднее эмбеддингов событий с положительными действиями пользователя;
2. **saved** — ранее сохранённый `user_embeddings.profile_embedding`;
3. **interests** — cold start через эмбеддинг интересов пользователя;
4. **none** — если нет ни действий, ни интересов.

Для холодного старта используется E5 `query:`:

\[
\mathbf{p}^{(0)}_u = f_\theta(\text{"query: Интересы пользователя: "} + \text{interests}_u)
\]

После появления действий профиль обновляется по поведению:

\[
\mathbf{p}_u = \frac{\sum_{j \in L_u} \alpha_j \mathbf{v}_j}{\left\|\sum_{j \in L_u} \alpha_j \mathbf{v}_j\right\|}
\]

### Что изменено

| Файл | Изменение |
|------|-----------|
| `src/services/embeddingService.ts` | Добавлен `embedQuery()` |
| `src/services/saveEventEmbeddings.ts` | Добавлены `saveUserEmbedding()`, `getUserEmbeddingMeta()`, `getUserEmbeddingVector()` |
| `src/services/recommendationScoringService.ts` | Добавлен `getOrCreateUserProfileEmbedding()` и cold start |
| `src/routes/users.ts` | Добавлены endpoints для refresh/get user embedding |
| `src/routes/interactions.ts` | После interaction пересчитывается и сохраняется user profile embedding |
| `src/routes/recommendations.ts` | В `candidateStats` добавлен `userProfileSource` |

### Новые endpoints

```http
POST /users/embedding/refresh
Authorization: Bearer <supabase_jwt>
```

```http
GET /users/embedding
Authorization: Bearer <supabase_jwt>
```

### Тестирование задачи 5

Сначала сохраните профиль с интересами:

```powershell
$body = @{
  display_name = "Alice"
  city = "Ekaterinburg"
  interests = @("рэп", "концерты", "поп-музыка")
} | ConvertTo-Json -Compress

Invoke-RestMethod -Method Post `
  -Uri "http://localhost:3000/users/profile" `
  -Headers @{ Authorization = "Bearer $TOKEN" } `
  -ContentType "application/json; charset=utf-8" `
  -Body ([System.Text.Encoding]::UTF8.GetBytes($body)) |
  ConvertTo-Json -Depth 5
```

Обновите профильный эмбеддинг вручную:

```powershell
Invoke-RestMethod -Method Post `
  -Uri "http://localhost:3000/users/embedding/refresh" `
  -Headers @{ Authorization = "Bearer $TOKEN" } |
  ConvertTo-Json -Depth 5
```

Проверьте запись в `user_embeddings`:

```powershell
Invoke-RestMethod `
  -Uri "http://localhost:3000/users/embedding" `
  -Headers @{ Authorization = "Bearer $TOKEN" } |
  ConvertTo-Json -Depth 5
```

Проверьте источник профиля в рекомендациях:

```powershell
$r = Invoke-RestMethod `
  -Uri "http://localhost:3000/recommendations?city=ekb&limit=10&debug=true" `
  -Headers @{ Authorization = "Bearer $TOKEN" }

$r.candidateStats | ConvertTo-Json -Depth 5
```

Ожидаемые значения `userProfileSource`:

| Значение | Когда появляется |
|----------|------------------|
| `interests` | нет положительных действий, профиль построен из `interests` |
| `behavior` | есть положительные interactions с событиями, у которых есть embeddings |
| `saved` | используется ранее сохранённый профиль |
| `none` | нет данных для профиля |

Для текущей Alice после лайка Feduk ожидается `behavior`.

### Проверка в Supabase

Откройте **Table Editor → user_embeddings**. Должна быть строка:

| user_id | model | updated_at |
|---------|-------|------------|
| UUID Alice | `Xenova/multilingual-e5-small` | актуальное время |

---

## Задача 6 — что сделано

Добавлен offline evaluation-скрипт для дипломных экспериментов:

| Файл | Назначение |
|------|------------|
| `src/scripts/evaluateRecommendations.ts` | Offline-оценка и ablation |
| `package.json` | Скрипт `eval:recommendations` |

Скрипт не изменяет данные в Supabase. Он:

1. Загружает события, пользователей, interactions, `event_entities`, `event_embeddings`.
2. Для каждого пользователя выбирает один релевантный event как hold-out test.
3. Остальные interactions использует как train.
4. Строит рекомендации для четырёх вариантов модели.
5. Считает `Precision@K`, `Recall@K`, `NDCG@K`, `HitRate@K`, `MRR`.

### Ablation-варианты

| Вариант | Что включает |
|---------|--------------|
| `baseline` | категории, interests keyword matching, popularity, time, price |
| `entities` | baseline + \(S_{\text{entity}}\) |
| `semantic` | baseline + \(S_{\text{sem}}\) |
| `full` | baseline + \(S_{\text{entity}} + S_{\text{sem}}\) |

### Метрики

Для пользователя \(u\), списка рекомендаций \(R_K(u)\) и множества релевантных событий \(T_u\):

\[
Precision@K = \frac{|R_K(u) \cap T_u|}{K}
\]

\[
Recall@K = \frac{|R_K(u) \cap T_u|}{|T_u|}
\]

\[
DCG@K = \sum_{i=1}^{K} \frac{rel_i}{\log_2(i+1)}
\]

\[
NDCG@K = \frac{DCG@K}{IDCG@K}
\]

где \(rel_i = 1\), если событие на позиции \(i\) релевантно, иначе \(0\).

### Запуск

```powershell
cd D:\recomendation_server\events-server
npx ts-node src/scripts/evaluateRecommendations.ts --city=ekb --k=10
```

Для всех городов:

```powershell
npx ts-node src/scripts/evaluateRecommendations.ts --k=10
```

Также можно запустить без аргументов:

```powershell
npm run eval:recommendations
```

Ожидаемый вывод:

```text
Offline recommendation evaluation
city=ekb k=10
events=50
usersWithHoldout=2
eventEntities=...
eventEmbeddings=...

┌─────────┬────────────┬──────────────┬───────────┬─────────┬────────────┬────────┐
│ (index) │ variant    │ precisionAtK │ recallAtK │ ndcgAtK │ hitRateAtK │ mrr    │
├─────────┼────────────┼──────────────┼───────────┼─────────┼────────────┼────────┤
│ 0       │ baseline   │ ...          │ ...       │ ...     │ ...        │ ...    │
│ 1       │ entities   │ ...          │ ...       │ ...     │ ...        │ ...    │
│ 2       │ semantic   │ ...          │ ...       │ ...     │ ...        │ ...    │
│ 3       │ full       │ ...          │ ...       │ ...     │ ...        │ ...    │
└─────────┴────────────┴──────────────┴───────────┴─────────┴────────────┴────────┘
```

### Как интерпретировать для диплома

- Если `entities` лучше `baseline`, значит извлечение артистов/жанров даёт вклад.
- Если `semantic` лучше `baseline`, значит E5-эмбеддинги помогают находить похожие события.
- Если `full` лучший, значит гибридная LLM-модель эффективнее отдельных факторов.
- Если пользователей мало, метрики нестабильны — нужно добавить больше interactions.

---

## Следующий возможный этап

- собрать больше тестовых interactions;
- добавить экспорт результатов evaluation в CSV;
- построить таблицу и график для диплома;
- добавить автоматическое сравнение конфигураций по нескольким `K`: 5, 10, 20.

---

## Troubleshooting

| Проблема | Решение |
|----------|---------|
| `Ollama unreachable` | Запустите Ollama, проверьте `OLLAMA_BASE_URL` |
| `Model not found` | `ollama pull qwen2.5:3b` |
| `relation "event_entities" does not exist` | Выполните SQL-миграцию в Supabase |
| `relation "event_embeddings" does not exist` | Выполните обновлённый `001_llm_schema.sql` |
| `relation "user_embeddings" does not exist` | Выполните обновлённый `001_llm_schema.sql` |
| `42501 ... row-level security policy for table "..."` | Выполните `supabase/002_llm_rls_fix.sql` (политики записи для service_role) |
| `foreign key ... incompatible types: uuid and bigint` | Используйте обновлённый `001_llm_schema.sql` (`event_id bigint`) |
| Первый embedding-запрос очень долгий | Модель E5 скачивается и кэшируется локально |
| Медленная обработка | Уменьшите `limit`, используйте 3b-модель |
| Пустые массивы в JSON | Короткое описание события — нормально для LLM |
