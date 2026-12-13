# Recommendation Server

Backend для сбора городских мероприятий из [KudaGo API](https://kudago.com/public-api/) и выдачи персонализированных рекомендаций. Поверх классического гибридного ранжирования добавлен LLM-слой: извлечение сущностей (артисты/жанры/темы) и семантические эмбеддинги событий и пользователей.

Исходный код сервера — в папке `events-server/`.

## Стек

| Компонент | Технология |
|-----------|------------|
| Runtime | Node.js + TypeScript |
| HTTP-сервер | Express 5 |
| БД | Supabase (PostgreSQL) + расширение `pgvector` |
| Внешний API | KudaGo Public API v1.4 |
| LLM (сущности) | Ollama, модель `qwen2.5:3b` (локально) |
| Эмбеддинги | `@xenova/transformers`, `Xenova/multilingual-e5-small` (384d) |

## Сопутствующие документы

| Файл | Что внутри |
|------|------------|
| `LLM_INTEGRATION.md` | Пошаговый журнал интеграции LLM, описание всех эндпоинтов и тест-команды |
| `EXPERIMENT_RESULTS.md` | Методика и результаты офлайн-эксперимента (ablation, подбор весов, нормировка) |
| [MODEL_TRAINING.md](MODEL_TRAINING.md) | Подготовка данных, дообучение и проверка Qwen и E5 |
| `ОТЧЕТ_LLM.md` / `otchet.tex` | Учебный отчёт (Markdown и LaTeX для Overleaf) |

---

## Что реализовано

### Базовый слой рекомендаций
- Синхронизация событий KudaGo → `events` (upsert по `external_id`, без дублей).
- Профиль пользователя (`display_name`, `city`, `interests`) и геолокация.
- Взаимодействия (`view`, `click`, `like`, `dislike`, `bookmark`) → веса категорий в `user_preferences`.
- Гибридный скоринг: категория, интересы, город, геолокация (Haversine), популярность, актуальность по времени, цена.
- Аутентификация по JWT Supabase Auth.

### LLM-слой
- **Извлечение сущностей**: Ollama (`qwen2.5:3b`) разбирает текст события на `artists` / `genres` / `themes` → таблица `event_entities`.
- **Предпочтения по сущностям**: при взаимодействиях обновляются веса в `user_entity_preferences`.
- **Семантические эмбеддинги**: E5-вектор события (текст + сущности) → `event_embeddings` (`vector(384)`).
- **Профиль пользователя как вектор**: поведенческий (среднее эмбеддингов лайков) либо холодный старт из интересов → `user_embeddings`.
- **Итоговый скоринг**: `score = base + w_entity·z(S_entity) + w_sem·z(cos)` с per-user нормировкой компонент.
- **Офлайн-оценка**: ablation (`baseline` / `entities` / `semantic` / `full`) и grid-search весов с метриками Precision/Recall/NDCG/HitRate/MRR.

### Результат эксперимента (city=ekb, K=10)
Лучшая конфигурация — `zscore`, `w_entity=1.5`, `w_sem=6`: **NDCG@10 0.207 → 0.482 (+132%)**, **HitRate@10 = 1.0**. Подробности — в `EXPERIMENT_RESULTS.md`. Эти значения уже выставлены как дефолтные в проде.

---

## Структура проекта

```
events-server/
├── src/
│   ├── index.ts                     # Точка входа, роуты
│   ├── db/supabase.ts               # Клиент Supabase
│   ├── config/llm.ts                # Конфиг LLM + веса/нормировка скоринга
│   ├── middlewares/auth.ts          # Проверка JWT
│   ├── routes/                      # events, users, location, interactions, recommendations
│   ├── services/
│   │   ├── kudagoService.ts / saveEvents.ts
│   │   ├── entityExtractionService.ts   # Промпт + парсинг сущностей
│   │   ├── embeddingService.ts          # E5-эмбеддинги
│   │   ├── saveEventEntities.ts / saveEventEmbeddings.ts
│   │   ├── processEventEntities.ts / processEventEmbeddings.ts
│   │   └── recommendationScoringService.ts  # cosine, S_entity, нормировка, профиль
│   └── scripts/                     # см. раздел «Скрипты»
├── supabase/
│   ├── 001_llm_schema.sql           # Таблицы LLM + pgvector
│   └── 002_llm_rls_fix.sql          # RLS-политики для service_role
└── package.json
```

---

## База данных (Supabase)

Базовые таблицы: `events`, `users`, `user_locations`, `interactions`, `user_preferences`.

LLM-таблицы (создаются миграцией `supabase/001_llm_schema.sql`):

| Таблица | Назначение |
|---------|------------|
| `event_entities` | Сущности события (`entity_type` ∈ artist/genre/theme, `confidence`) |
| `user_entity_preferences` | Веса предпочтений пользователя по сущностям |
| `event_embeddings` | Векторы событий `vector(384)` |
| `user_embeddings` | Профильные векторы пользователей |

> Применить миграции: SQL Editor в Supabase Dashboard → выполнить `001_llm_schema.sql`, затем `002_llm_rls_fix.sql`. Сервер работает под `service_role` и обходит RLS; политики закрывают прямой доступ с клиентских ключей.

---

## Настройка и запуск

### 1. Переменные окружения (`events-server/.env`)

```env
# Supabase
SUPABASE_URL=https://your-project.supabase.co
SUPABASE_SERVICE_ROLE_KEY=your-service-role-key
PORT=3000

# Ollama / LLM
OLLAMA_BASE_URL=http://localhost:11434
OLLAMA_MODEL=qwen2.5:3b
ENTITY_EXTRACTION_ENABLED=true
ENTITY_EXTRACTION_VARIANT=baseline
OLLAMA_REQUEST_DELAY_MS=200

# Эмбеддинги
EMBEDDING_MODEL=Xenova/multilingual-e5-small

# Скоринг (подобрано офлайн, см. EXPERIMENT_RESULTS.md §11)
SCORING_NORM_MODE=zscore
SCORING_W_ENTITY=1.5
SCORING_W_SEM=6.0

# Dev: выдача JWT без пароля через POST /auth/dev-token
ALLOW_DEV_LOGIN=false
```

### 2. Ollama (для извлечения сущностей)

```bash
# установить с https://ollama.com, затем
ollama pull qwen2.5:3b
```

### 3. Установка и запуск

```bash
cd events-server
npm install

npm run dev      # разработка (ts-node)
# или
npm run build && npm start   # прод
```

Сервер слушает порт **3000**. Первый запрос на эмбеддинг скачивает модель E5 (один раз, далее кэш).

---

## API

Swagger UI доступен по `http://localhost:3000/docs`, спецификация OpenAPI для генерации мобильного клиента — по `http://localhost:3000/openapi.json`. Для защищённых методов нажмите **Authorize** и вставьте пользовательский `access_token` из сессии Supabase Auth.

Все защищённые маршруты требуют заголовок `Authorization: Bearer <supabase_jwt>`.

### Базовые
| Метод | URL | Описание |
|-------|-----|----------|
| GET | `/events/sync?city=msk&pageSize=20&maxPages=5` | Синхронизация из KudaGo (без auth) |
| POST | `/users/profile` | Профиль (`display_name`, `city`, `interests`) |
| POST | `/location` | Координаты пользователя |
| POST | `/interactions` | Действие (`event_id`, `action_type`) |
| GET | `/recommendations?city=msk&limit=10&debug=true` | Рекомендации (`debug` → разбивка score) |

### LLM
| Метод | URL | Описание |
|-------|-----|----------|
| GET | `/events/llm/health` | Доступность Ollama и модели |
| POST | `/events/llm/extract` | Тест извлечения сущностей без БД |
| POST | `/events/llm/labels/similarity` | Попарная близость меток. Передайте `label` и массив `candidates` из 1–20 строк |
| POST | `/events/llm/process?limit=5&city=ekb` | Извлечь сущности пакетно |
| GET | `/events/llm/embedding/health` | Проверка embedding-модели |
| POST | `/events/llm/embed/process?limit=5&city=ekb` | Сгенерировать эмбеддинги пакетно |
| GET/POST | `/events/:id/entities` · `/entities/extract` | Сущности одного события |
| GET/POST | `/events/:id/embedding` · `/embedding/create` | Эмбеддинг одного события |
| GET | `/interactions/entity-preferences` | Предпочтения пользователя по сущностям |
| GET/POST | `/users/embedding` · `/embedding/refresh` | Профильный вектор пользователя |

> Подробные примеры запросов (PowerShell/curl) и форматы ответов — в `LLM_INTEGRATION.md`.

---

## Скрипты (офлайн, не меняют боевые данные кроме seed)

Запуск из `events-server/`:

| Команда | Назначение |
|---------|------------|
| `npm run seed:experiment -- --city=ekb --users=6 --likes=3` | Сгенерировать тестовых пользователей и лайки (группировка по `venue`) |
| `npx ts-node src/scripts/embedCity.ts ekb 100` | Догенерировать эмбеддинги событиям города |
| `npx ts-node src/scripts/entitiesCity.ts ekb 100` | Извлечь сущности всем событиям города |
| `npx ts-node src/scripts/reembedCity.ts ekb` | Принудительно пересоздать эмбеддинги (с учётом сущностей) |
| `npm run eval:recommendations -- --city=ekb --k=10` | Ablation: baseline/entities/semantic/full |
| `npm run tune:weights -- --city=ekb --k=10 --metric=ndcg --norm=all` | Grid-search весов и режима нормировки |

Логика оценки вынесена в `src/scripts/lib/offlineEval.ts` и переиспользует ту же нормировку, что и прод (`recommendationScoringService.normalizeScores`).

## Импорт Timepad

Добавьте `TIMEPAD_API_TOKEN` с правом `view_events` в `events-server/.env`. Запускайте команды из `events-server/`.

```bash
npm run sync:timepad -- --limit 20 --dry-run
npm run sync:timepad -- --limit 20 --city "Казань" --city "Новосибирск" --labels
```

Скрипт запрашивает ближайшие 30 дней и сохраняет офлайн-события в России с непустым описанием. `--city` можно повторить или опустить для запроса без ограничения по городу. `--limit` ограничивает размер ответа Timepad до 100 карточек, после фильтрации записей может быть меньше. `--dry-run` выводит сводку без записи в базу. Обычный запуск записывает события в Supabase, а `--labels` дополнительно размечает карточки без сохранённых меток через локальный Ollama.

Записи Timepad используют `source=timepad` и идентификатор `timepad:<id>`, чтобы числовые ID двух источников не пересекались при обновлении.

Ручная проверка первых восьми карточек и измерения близости их меток описаны в `TIMEPAD_LABEL_AUDIT.md`.

---

## Поток работы

```mermaid
sequenceDiagram
    participant Admin
    participant Server
    participant KudaGo
    participant Ollama
    participant Supabase
    participant Client

    Admin->>Server: GET /events/sync
    Server->>KudaGo: события
    Server->>Supabase: upsert events
    Admin->>Server: /events/llm/process + /embed/process
    Server->>Ollama: извлечение сущностей
    Server->>Supabase: event_entities, event_embeddings

    Client->>Supabase: вход (Auth) → JWT
    Client->>Server: профиль / интересы / interactions (JWT)
    Server->>Supabase: user_preferences, user_entity_preferences, user_embeddings
    Client->>Server: GET /recommendations (JWT)
    Server->>Client: персонализированный список
```

---

## Что дальше (план доработки)

**Алгоритм / качество**
- Расширить датасет (больше городов и пользователей) и перепроверить подобранные веса — текущая выборка мала (7 пользователей с holdout, 50 событий).
- Выборочно проверить качество извлечения сущностей `qwen2.5:3b` на ложные срабатывания.
- Индекс `ivfflat` для `event_embeddings` при росте числа эмбеддингов (поиск ближайших соседей вместо полного перебора).
- Экспорт результатов оценки в CSV и сравнение по нескольким `K` (5/10/20).

**Сервис / инфраструктура**
- Эндпоинты чтения событий (список / одно событие), пагинация и фильтры в `/recommendations`.
- Вынести запуск пакетной обработки сущностей/эмбеддингов в фоновую задачу (по расписанию после sync).
- Swagger / OpenAPI, тесты, CI/CD и Docker.

### Разметка описаний и поиск меток

Перед вызовом Qwen сервер очищает описание обычным кодом. Он убирает HTML, ссылки, типовые подписи к фото и одинаковые блоки. На вход модели идёт до 4000 символов очищенного текста. Подготовка используется при разметке через API и импорте Timepad.

В `events-server/data/entity-labels.jsonl` есть 18 вручную размеченных синтетических описаний. Набор включает отрицания, отменённые события, упоминания площадок и сравнения с другими исполнителями. Десять примеров используются для подбора порога E5, восемь отложены для проверки.

Запускать из `events-server/`:

```bash
npm run labels -- extraction
npm run labels -- similarity
npm run labels -- search data/label-threshold.json "В зале выступит группа с рок-концертом."
```

- `extraction` сравнивает исходный и экспериментальный промпты Qwen по precision, recall и F1 для каждого поля. Отчёт включает ожидаемые и выданные метки по каждому примеру. Нужен запущенный Ollama с моделью из `OLLAMA_MODEL`. Для пробного запуска сервера с новым промптом задайте `ENTITY_EXTRACTION_VARIANT=grounded`.
- На отложенных примерах F1 по точному совпадению меток изменился с 0,333 до 0,571 для участников, с 0,571 до 0,800 для жанров и с 0 до 0,133 для тем. У нового промпта больше лишних тем (13 против 8). Варианты написания вроде `stand-up` и `стендап` учитываются как разные метки.
- `similarity` подбирает порог по micro-F1 на обучающей части и сохраняет локальный `data/label-threshold.json`. Для повторного прогона можно указать новый путь вторым аргументом. Поиск использует порог из этого файла и возвращает жанры и темы из каталога из 13 меток.
- На отложенной части при пороге 0,843481 получились precision 0,643, recall 0,500 и F1 0,563. Первые три кандидата содержали 15 из 18 правильных меток при precision 0,625. Порог калибрует выход E5. Для дообучения весов нужны реальные описания с проверенной разметкой и отдельная выборка для итоговой оценки.

---

## Литература для продолжения планов

Что читать дальше по направлениям из раздела «Что дальше».

### Рекомендательные системы и оценка

1. **Ricci F., Rokach L., Shapira B.** *Recommender Systems Handbook*. Springer.  
   Гибридные модели, cold start, score fusion.
2. **Aggarwal C. C.** *Recommender Systems: The Textbook*. Springer, 2016.  
   Ranking, collaborative/content-based, evaluation.
3. **Järvelin K., Kekäläinen J.** *Cumulated gain-based evaluation of IR techniques*. ACM TOIS, 2002.  
   Первоисточник NDCG.
4. **Gunawardana A., Shani G.** *A Survey of Accuracy Evaluation Metrics of Recommendation Tasks*. JMLR, 2009.  
   Precision / Recall / MRR / HitRate, выбор метрик и `K`.

### Эмбеддинги и векторный поиск

5. **Wang L. et al.** *Multilingual E5 Text Embeddings: A Technical Report*. arXiv:2402.05672, 2024.  
   Модель, которую использует проект (`passage:` / `query:`).
6. **Reimers N., Gurevych I.** *Sentence-BERT: Sentence Embeddings using Siamese BERT-Networks*. EMNLP, 2019.  
   Dense embeddings для сходства текстов.
7. **Johnson J., Douze M., Jégou H.** *Billion-scale similarity search with GPUs*. IEEE TBD, 2019.  
   FAISS / IVF / ANN — теория под индекс `ivfflat`.
8. **Документация pgvector** — https://github.com/pgvector/pgvector  
   IVFFlat vs HNSW, косинусная близость.

### LLM и извлечение сущностей

9. **Qwen Team.** *Qwen2.5 Technical Report*. arXiv:2412.15115, 2024.
10. **Li J. et al.** *A Survey on Deep Learning for Named Entity Recognition*. IEEE TKDE, 2022.
11. **Wei J. et al.** *Chain-of-Thought Prompting Elicits Reasoning in Large Language Models*. NeurIPS, 2022.  
    Если дорабатывать промпт извлечения сущностей.

### Нормировка и слияние сигналов

12. **Liu T.-Y.** *Learning to Rank for Information Retrieval*. Foundations and Trends, 2009.  
    Теория score fusion / ranking.
13. **Burke R.** *Hybrid recommender systems: Survey and experiments*. UMUAI, 2002.

### Инженерия (воркеры, API, CI)

14. **Newman S.** *Building Microservices*. O’Reilly.  
    Фоновые воркеры, очереди, разделение sync / LLM-обработки.
15. **Martin R.** *Clean Architecture* / *Clean Code* — если выносить LLM-пайплайн в отдельный сервис.
16. Практика: [OpenAPI / Swagger](https://swagger.io/specification/), [Docker Get Started](https://docs.docker.com/get-started/), [GitHub Actions](https://docs.github.com/en/actions), Jest/Vitest для API-тестов.

### Онлайн-ресурсы

| Тема | Ресурс |
|------|--------|
| Offline eval recsys | Microsoft Recommenders (GitHub), раздел Evaluation |
| Supabase + pgvector | Supabase docs → Vector / AI |
| Ollama | https://ollama.com |
| Transformers.js / Xenova | Hugging Face Transformers.js docs |

### Что открыть под конкретный план

| План | Литература |
|------|------------|
| Расширить датасет и перепроверить веса | [1], [4], [12] |
| Проверить качество сущностей | [9], [10], [11] |
| Индекс `ivfflat` | [7], [8] |
| Метрики при `K=5/10/20`, CSV | [3], [4] |
| Фоновая обработка после sync | [14] |
| Swagger / тесты / Docker / CI | [16] |
