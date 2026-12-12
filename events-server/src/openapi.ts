import { MAX_LABEL_CANDIDATES, MAX_LABEL_LENGTH } from "./services/labelSimilarityService";

type Schema = Record<string, unknown>;

const text = { type: "string" };
const number = { type: "number" };
const integer = { type: "integer" };
const eventKey = { ...integer, format: "int64" };
const eventIdText = { ...text, pattern: "^[0-9]+$" };
const boolean = { type: "boolean" };
const timestamp = { type: "string", format: "date-time" };
const uuid = { type: "string", format: "uuid" };
const nullableText = { ...text, nullable: true };
const nullableNumber = { ...number, nullable: true };
const nullableTimestamp = { ...timestamp, nullable: true };
const array = (items: Schema) => ({ type: "array", items });
const object = (properties: Record<string, Schema>, required = Object.keys(properties)) => ({
  type: "object", properties, ...(required.length ? { required } : {}),
});
const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
const json = (schema: Schema) => ({ "application/json": { schema } });
const response = (description: string, schema: Schema) => ({ description, content: json(schema) });
const body = (schema: Schema, example?: object) => ({
  required: true,
  content: { "application/json": { schema, ...(example ? { example } : {}) } },
});
const failure = (description: string) => response(description, ref("Error"));
const message = object({ message: text });
const entityType = { ...text, enum: ["artist", "genre", "theme"] };
const profileSource = { ...text, enum: ["behavior", "interests", "saved", "none"] };
const city = { name: "city", in: "query", schema: text, example: "ekb" };
const eventId = { name: "eventId", in: "path", required: true, schema: eventIdText };
const intQuery = (name: string, value: number) => ({
  name, in: "query", schema: { ...integer, default: value },
});
const batchParameters = [city, intQuery("limit", 5)];
const label = { ...text, minLength: 1, maxLength: MAX_LABEL_LENGTH };

function operation(tag: string, operationId: string, summary: string, success: Schema,
  options: {
    authenticated?: boolean;
    description?: string;
    parameters?: object[];
    requestBody?: ReturnType<typeof body>;
    errors?: Record<number, ReturnType<typeof response>>;
  } = {}
) {
  const { authenticated, errors, ...details } = options;
  return {
    tags: [tag], operationId, summary, ...details,
    ...(authenticated ? { security: [{ supabaseJwt: [] }] } : {}),
    responses: {
      200: response("Успешный ответ", success),
      ...(authenticated ? { 401: failure("Отсутствует или недействителен JWT пользователя") } : {}),
      500: failure("Ошибка сервера"),
      ...errors,
    },
  };
}

export const openapi = {
  openapi: "3.0.3",
  info: { title: "Recommendation Server API", version: "1.0.0" },
  servers: [{ url: "/" }],
  tags: [
    { name: "Мобильный клиент", description: "Рекомендации и действия пользователя" },
    { name: "События", description: "Чтение сохранённых меток и эмбеддингов" },
    { name: "Модели", description: "Разметка текста, близость меток и диагностика моделей" },
    { name: "Обработка данных", description: "Синхронизация и операции записи в базу" },
    { name: "Разработка", description: "Проверка сервера и отладочная авторизация" },
  ],
  paths: {
    "/": {
      get: {
        tags: ["Разработка"], operationId: "getServerHealth", summary: "Проверить сервер",
        responses: { 200: { description: "Сервер отвечает", content: { "text/html": { schema: text } } } },
      },
    },
    "/recommendations": {
      get: operation("Мобильный клиент", "getRecommendations", "Получить рекомендации",
        object({ recommendations: array(ref("Recommendation")), candidateStats: ref("CandidateStats") }, ["recommendations"]), {
          authenticated: true,
          parameters: [city, intQuery("limit", 10), { name: "debug", in: "query", schema: { ...boolean, default: false } }],
        }),
    },
    "/users/profile": {
      post: operation("Мобильный клиент", "saveProfile", "Сохранить профиль",
        object({ message: text, userProfileEmbeddingSource: profileSource }), {
          authenticated: true,
          requestBody: body(object({ display_name: nullableText, city: nullableText, interests: array(text) }, []),
            { display_name: "Анна", city: "Moscow", interests: ["рок", "театр"] }),
        }),
    },
    "/location": {
      post: operation("Мобильный клиент", "saveLocation", "Сохранить геопозицию", message, {
        authenticated: true, requestBody: body(object({ lat: number, lon: number }), { lat: 55.75, lon: 37.62 }),
        errors: { 400: failure("Не переданы координаты") },
      }),
    },
    "/interactions": {
      post: operation("Мобильный клиент", "saveInteraction", "Записать действие пользователя",
        object({
          message: text, entityPreferencesUpdated: integer, entityPreferenceUpdates: array(ref("PreferenceUpdate")),
          userProfileEmbeddingSource: profileSource,
        }, ["message"]), {
          authenticated: true,
          requestBody: body(object({
            event_id: eventKey, action_type: { ...text, enum: ["view", "click", "like", "dislike", "bookmark"] },
          })),
          errors: { 400: failure("Не передан ID события или тип действия") },
        }),
    },
    "/interactions/entity-preferences": {
      get: operation("Мобильный клиент", "getEntityPreferences", "Получить предпочтения по меткам",
        object({ count: integer, preferences: array(ref("EntityPreference")) }), { authenticated: true }),
    },
    "/users/embedding": {
      get: operation("Мобильный клиент", "getProfileEmbedding", "Получить метаданные профиля",
        object({ embedding: ref("UserEmbeddingMeta") }), { authenticated: true }),
    },
    "/users/embedding/refresh": {
      post: operation("Мобильный клиент", "refreshProfileEmbedding", "Обновить эмбеддинг профиля",
        object({ embedding: { ...array(number), nullable: true }, source: profileSource }), { authenticated: true }),
    },
    "/events/{eventId}/entities": {
      get: operation("События", "getEventEntities", "Получить метки события",
        object({ eventId: eventIdText, count: integer, entities: array(ref("EventEntity")) }), { parameters: [eventId] }),
    },
    "/events/{eventId}/embedding": {
      get: operation("События", "getEventEmbedding", "Получить метаданные эмбеддинга",
        object({ eventId: eventIdText, embedding: ref("EventEmbeddingMeta") }), { parameters: [eventId] }),
    },
    "/events/llm/health": {
      get: operation("Модели", "getOllamaHealth", "Проверить Ollama", ref("OllamaHealth"), {
        errors: { 503: response("Ollama или модель недоступны", ref("OllamaHealth")) },
      }),
    },
    "/events/llm/embedding/health": {
      get: operation("Модели", "getEmbeddingHealth", "Проверить модель эмбеддингов", ref("EmbeddingHealth"), {
        errors: { 503: response("Модель недоступна или размерность отличается от 384", ref("EmbeddingHealth")) },
      }),
    },
    "/events/llm/extract": {
      post: operation("Модели", "extractLabels", "Разметить заголовок и описание",
        object({ title: text, entities: ref("ExtractedEntities") }), {
          description: "Возвращает найденные метки без записи в базу.",
          requestBody: body(object({ title: text, description: text }, ["title"]),
            { title: "Джазовый вечер", description: "На открытой сцене выступит квартет Север." }),
          errors: { 400: failure("Не передан заголовок") },
        }),
    },
    "/events/llm/labels/similarity": {
      post: operation("Модели", "rankSimilarLabels", "Сравнить метку с кандидатами", ref("LabelSimilarity"), {
        description: "Возвращает косинусную близость в порядке убывания. Повторы после нормализации исключаются.",
        requestBody: body(object({
          label, candidates: { ...array(label), minItems: 1, maxItems: MAX_LABEL_CANDIDATES },
        }), { label: "рок", candidates: ["постпанк", "джаз", "рэп"] }),
        errors: { 400: failure("Пустые метки, неверный формат или превышено ограничение") },
      }),
    },
    "/events/llm/embed": {
      post: operation("Модели", "previewEmbedding", "Получить первые компоненты эмбеддинга",
        object({ model: text, dimensions: integer, preview: array(number) }), {
          requestBody: body(object({ text }), { text: "Джазовый концерт под открытым небом" }),
          errors: { 400: failure("Не передан текст") },
        }),
    },
    "/events/sync": {
      get: operation("Обработка данных", "syncKudaGoEvents", "Синхронизировать KudaGo",
        object({ message: text, count: integer }), {
          description: "Записывает события в базу. Публичный API KudaGo вернул запрет доступа. Импорт Timepad запускается через CLI.",
          parameters: [city, intQuery("pageSize", 20), intQuery("maxPages", 5)],
          errors: { 404: response("События для импорта не получены", message) },
        }),
    },
    "/events/llm/process": {
      post: operation("Обработка данных", "processEventLabels", "Разметить события без меток",
        object({ processed: integer, entitiesSaved: integer, errors: array(ref("BatchError")) }),
        { parameters: batchParameters }),
    },
    "/events/llm/embed/process": {
      post: operation("Обработка данных", "processEventEmbeddings", "Создать эмбеддинги пакетно",
        object({ processed: integer, embeddingsSaved: integer, errors: array(ref("BatchError")) }),
        { parameters: batchParameters }),
    },
    "/events/{eventId}/entities/extract": {
      post: operation("Обработка данных", "replaceEventLabels", "Извлечь и заменить метки события",
        object({ eventId: eventIdText, title: nullableText, entitiesCount: integer, entities: array(ref("EventEntity")) }), {
          parameters: [eventId], errors: { 404: failure("Событие не найдено") },
        }),
    },
    "/events/{eventId}/embedding/create": {
      post: operation("Обработка данных", "createEventEmbedding", "Создать или обновить эмбеддинг события",
        object({ eventId: eventIdText, dimensions: integer, embeddingMeta: ref("EventEmbeddingMeta") }),
        { parameters: [eventId] }),
    },
    "/auth/dev-token": {
      post: operation("Разработка", "issueDevToken", "Получить JWT для локальной разработки",
        object({ access_token: text, expires_at: integer, user_id: uuid, email: text }, ["access_token"]), {
          description: "Доступно при ALLOW_DEV_LOGIN=true. Мобильное приложение получает JWT через Supabase Auth.",
          requestBody: body(object({ email: { ...text, format: "email" } })),
          errors: {
            400: failure("Не передан email"), 401: failure("Не удалось создать сессию"),
            403: failure("Отладочная авторизация отключена"), 404: failure("Не удалось создать ссылку"),
          },
        }),
    },
  },
  components: {
    securitySchemes: { supabaseJwt: { type: "http", scheme: "bearer", bearerFormat: "JWT" } },
    schemas: {
      Error: object({ error: text, details: text }, ["error"]),
      ExtractedEntities: object({ artists: array(text), genres: array(text), themes: array(text) }),
      LabelSimilarity: object({
        label, model: text, metric: { ...text, enum: ["cosine"] },
        matches: array(object({ label, score: { ...number, minimum: -1, maximum: 1 } })),
      }),
      EventEntity: object({
        id: uuid, entity_name: text, entity_type: entityType, confidence: number,
        source: { ...text, enum: ["llm", "ner", "manual"] }, created_at: timestamp,
      }),
      EventEmbeddingMeta: object({ event_id: eventKey, model: text, created_at: timestamp }),
      UserEmbeddingMeta: object({ user_id: uuid, model: text, updated_at: timestamp }),
      EntityPreference: object({ entity_name: text, entity_type: entityType, weight: number, updated_at: timestamp }),
      PreferenceUpdate: object({ entity_name: text, entity_type: entityType, oldWeight: number, newWeight: number, delta: number }),
      OllamaHealth: object({ ok: boolean, model: text, modelsAvailable: array(text), error: text }, ["ok", "model", "modelsAvailable"]),
      EmbeddingHealth: object({ ok: boolean, model: text, dimensions: integer, error: text }, ["ok", "model"]),
      BatchError: object({ eventId: eventKey, title: text, error: text }),
      Recommendation: object({
        id: eventKey, external_id: nullableText, source: text, title: nullableText, description: nullableText,
        category: nullableText, price_min: nullableNumber, price_max: nullableNumber, city: nullableText,
        venue: nullableText, location_lat: nullableNumber, location_lon: nullableNumber,
        start_date: nullableTimestamp, end_date: nullableTimestamp, always_available: { ...boolean, nullable: true },
        url: nullableText, score: number,
        scoreBreakdown: object({
          base: number, interest: number, entity: number, entityRaw: number,
          semantic: number, cosRaw: number, popularity: number, price: number,
        }),
      }, ["id", "score"]),
      CandidateStats: object({
        total: integer, withEntities: integer, withEmbeddings: integer, hasUserProfileEmbedding: boolean,
        userProfileSource: profileSource, scoring: object({
          normMode: { ...text, enum: ["none", "minmax", "zscore"] }, wEntity: number, wSem: number,
        }),
      }),
    },
  },
};
