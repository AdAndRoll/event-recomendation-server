"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.RELEVANT_ACTIONS = exports.POPULARITY_WEIGHTS = exports.ACTION_WEIGHTS = exports.DEFAULT_WEIGHTS = exports.normalizeArray = void 0;
exports.variantWeights = variantWeights;
exports.normalizeInterests = normalizeInterests;
exports.computeMetrics = computeMetrics;
exports.average = average;
exports.loadData = loadData;
exports.splitTrainTest = splitTrainTest;
exports.buildPopularityMap = buildPopularityMap;
exports.buildEntityMap = buildEntityMap;
exports.buildEmbeddingMap = buildEmbeddingMap;
exports.buildCategoryWeights = buildCategoryWeights;
exports.buildEntityWeights = buildEntityWeights;
exports.buildProfileEmbedding = buildProfileEmbedding;
exports.computeBaseScore = computeBaseScore;
exports.computeEntityRaw = computeEntityRaw;
exports.computeCos = computeCos;
exports.buildUserContexts = buildUserContexts;
exports.evaluateWeights = evaluateWeights;
const supabase_1 = require("../../db/supabase");
const embeddingService_1 = require("../../services/embeddingService");
const recommendationScoringService_1 = require("../../services/recommendationScoringService");
/** Нормировка LLM-компонент (делегирует канонической реализации в сервисе). */
exports.normalizeArray = recommendationScoringService_1.normalizeScores;
/** Дефолтные веса, совпадающие с продовым скорингом. */
exports.DEFAULT_WEIGHTS = { wEntity: 1.0, wSem: 3.0 };
exports.ACTION_WEIGHTS = {
    view: 0.1,
    click: 0.2,
    bookmark: 0.5,
    like: 1,
    dislike: -1,
};
exports.POPULARITY_WEIGHTS = {
    view: 0.2,
    click: 0.5,
    bookmark: 1,
    like: 2,
    dislike: -1,
};
exports.RELEVANT_ACTIONS = new Set(["like", "bookmark"]);
function variantWeights(variant) {
    switch (variant) {
        case "baseline":
            return { wEntity: 0, wSem: 0 };
        case "entities":
            return { wEntity: exports.DEFAULT_WEIGHTS.wEntity, wSem: 0 };
        case "semantic":
            return { wEntity: 0, wSem: exports.DEFAULT_WEIGHTS.wSem };
        case "full":
            return { ...exports.DEFAULT_WEIGHTS };
    }
}
function normalizeInterests(interests) {
    if (!Array.isArray(interests))
        return [];
    return interests
        .filter((interest) => typeof interest === "string")
        .map((interest) => interest.trim())
        .filter(Boolean);
}
function eventText(event) {
    return `${event.title ?? ""} ${event.description ?? ""}`.toLowerCase();
}
function getEntityKey(entityType, entityName) {
    return `${entityType}:${entityName}`;
}
function addVector(acc, vector, alpha) {
    const result = acc ?? new Array(vector.length).fill(0);
    for (let i = 0; i < vector.length; i++) {
        result[i] += alpha * vector[i];
    }
    return result;
}
function normalizeVector(vector) {
    if (!vector)
        return null;
    const magnitude = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0));
    if (magnitude === 0)
        return null;
    return vector.map((value) => value / magnitude);
}
function computeMetrics(rankedIds, relevantIds, k) {
    const topK = rankedIds.slice(0, k);
    let hits = 0;
    let dcg = 0;
    let reciprocalRank = 0;
    topK.forEach((eventId, index) => {
        if (!relevantIds.has(eventId))
            return;
        hits += 1;
        const rank = index + 1;
        dcg += 1 / Math.log2(rank + 1);
        if (reciprocalRank === 0) {
            reciprocalRank = 1 / rank;
        }
    });
    let idcg = 0;
    const idealHits = Math.min(relevantIds.size, k);
    for (let rank = 1; rank <= idealHits; rank++) {
        idcg += 1 / Math.log2(rank + 1);
    }
    return {
        precision: hits / k,
        recall: relevantIds.size === 0 ? 0 : hits / relevantIds.size,
        ndcg: idcg === 0 ? 0 : dcg / idcg,
        hitRate: hits > 0 ? 1 : 0,
        mrr: reciprocalRank,
    };
}
function average(metrics) {
    if (metrics.length === 0) {
        return { precision: 0, recall: 0, ndcg: 0, hitRate: 0, mrr: 0 };
    }
    return metrics.reduce((acc, metric) => ({
        precision: acc.precision + metric.precision / metrics.length,
        recall: acc.recall + metric.recall / metrics.length,
        ndcg: acc.ndcg + metric.ndcg / metrics.length,
        hitRate: acc.hitRate + metric.hitRate / metrics.length,
        mrr: acc.mrr + metric.mrr / metrics.length,
    }), { precision: 0, recall: 0, ndcg: 0, hitRate: 0, mrr: 0 });
}
async function loadData(city) {
    let eventsQuery = supabase_1.supabase
        .from("events")
        .select("id, title, description, category, price_min, city, start_date");
    if (city) {
        eventsQuery = eventsQuery.eq("city", city);
    }
    const [{ data: events, error: eventsError }, { data: users, error: usersError }, { data: interactions, error: interactionsError }, { data: entities, error: entitiesError }, { data: embeddings, error: embeddingsError },] = await Promise.all([
        eventsQuery,
        supabase_1.supabase.from("users").select("id, city, interests, price_penalty"),
        supabase_1.supabase.from("interactions").select("user_id, event_id, action_type"),
        supabase_1.supabase
            .from("event_entities")
            .select("event_id, entity_name, entity_type, confidence"),
        supabase_1.supabase.from("event_embeddings").select("event_id, embedding"),
    ]);
    if (eventsError)
        throw eventsError;
    if (usersError)
        throw usersError;
    if (interactionsError)
        throw interactionsError;
    if (entitiesError)
        throw entitiesError;
    if (embeddingsError)
        throw embeddingsError;
    return {
        events: (events ?? []),
        users: (users ?? []),
        interactions: (interactions ?? []),
        entities: (entities ?? []),
        embeddings: (embeddings ?? []),
    };
}
function splitTrainTest(interactions, candidateEventIds) {
    const byUser = new Map();
    for (const interaction of interactions) {
        if (!candidateEventIds.has(interaction.event_id))
            continue;
        const list = byUser.get(interaction.user_id) ?? [];
        list.push(interaction);
        byUser.set(interaction.user_id, list);
    }
    const splits = new Map();
    for (const [userId, userInteractions] of byUser) {
        const positiveEventIds = [
            ...new Set(userInteractions
                .filter((interaction) => exports.RELEVANT_ACTIONS.has(interaction.action_type))
                .map((interaction) => interaction.event_id)),
        ];
        if (positiveEventIds.length === 0)
            continue;
        const testEventId = positiveEventIds[positiveEventIds.length - 1];
        const train = userInteractions.filter((interaction) => interaction.event_id !== testEventId);
        splits.set(userId, {
            train,
            testRelevant: new Set([testEventId]),
        });
    }
    return splits;
}
function buildPopularityMap(trainInteractions) {
    const popularity = new Map();
    for (const interaction of trainInteractions) {
        const weight = exports.POPULARITY_WEIGHTS[interaction.action_type] ?? 0;
        popularity.set(interaction.event_id, (popularity.get(interaction.event_id) ?? 0) + weight);
    }
    return popularity;
}
function buildEntityMap(entities) {
    const map = new Map();
    for (const entity of entities) {
        const list = map.get(entity.event_id) ?? [];
        list.push(entity);
        map.set(entity.event_id, list);
    }
    return map;
}
function buildEmbeddingMap(rows) {
    const map = new Map();
    for (const row of rows) {
        const vector = (0, recommendationScoringService_1.parseEmbedding)(row.embedding);
        if (vector) {
            map.set(row.event_id, vector);
        }
    }
    return map;
}
function buildCategoryWeights(trainInteractions, eventById) {
    const weights = new Map();
    for (const interaction of trainInteractions) {
        const event = eventById.get(interaction.event_id);
        if (!event?.category)
            continue;
        const delta = exports.ACTION_WEIGHTS[interaction.action_type] ?? 0;
        if (delta === 0)
            continue;
        weights.set(event.category, (weights.get(event.category) ?? 0) + delta);
    }
    return weights;
}
function buildEntityWeights(trainInteractions, entityByEventId) {
    const weights = new Map();
    for (const interaction of trainInteractions) {
        const delta = exports.ACTION_WEIGHTS[interaction.action_type] ?? 0;
        if (delta === 0)
            continue;
        const entities = entityByEventId.get(interaction.event_id) ?? [];
        for (const entity of entities) {
            const key = getEntityKey(entity.entity_type, entity.entity_name);
            const confidence = entity.confidence ?? 1;
            weights.set(key, (weights.get(key) ?? 0) + delta * confidence);
        }
    }
    return weights;
}
async function buildProfileEmbedding(trainInteractions, embeddingByEventId, user) {
    let accumulator = null;
    for (const interaction of trainInteractions) {
        const alpha = exports.ACTION_WEIGHTS[interaction.action_type] ?? 0;
        if (alpha <= 0)
            continue;
        const vector = embeddingByEventId.get(interaction.event_id);
        if (!vector)
            continue;
        accumulator = addVector(accumulator, vector, alpha);
    }
    const behaviorEmbedding = normalizeVector(accumulator);
    if (behaviorEmbedding)
        return behaviorEmbedding;
    const interests = normalizeInterests(user.interests);
    if (interests.length === 0)
        return null;
    return (0, embeddingService_1.embedQuery)(`Интересы пользователя: ${interests.join(", ")}`);
}
/**
 * Базовый скоринг без LLM-слагаемых (категория, интересы, популярность, время, цена).
 */
function computeBaseScore(input) {
    let score = 0;
    if (input.event.category) {
        const categoryWeight = input.categoryWeights.get(input.event.category);
        score += categoryWeight ? categoryWeight * 2 : 0.5;
    }
    const interests = normalizeInterests(input.user.interests);
    const text = eventText(input.event);
    const matchingInterests = interests.filter((interest) => text.includes(interest.toLowerCase()));
    score += matchingInterests.length * 1.5;
    score += input.popularity * 0.5;
    const daysUntilStart = input.event.start_date
        ? (new Date(input.event.start_date).getTime() - Date.now()) /
            (1000 * 60 * 60 * 24)
        : Number.POSITIVE_INFINITY;
    if (daysUntilStart >= 1 && daysUntilStart < 2)
        score += 3;
    else if (daysUntilStart < 7)
        score += 2;
    else if (daysUntilStart < 30)
        score += 1;
    if (input.event.price_min === 0) {
        score += 1;
    }
    else {
        score -= input.user.price_penalty ?? 0.5;
    }
    return score;
}
/** Сырое значение S_entity (без множителя wEntity): Σ λ_t · w_u(e). */
function computeEntityRaw(eventEntities, entityWeights) {
    let raw = 0;
    for (const entity of eventEntities) {
        const weight = entityWeights.get(getEntityKey(entity.entity_type, entity.entity_name));
        if (!weight)
            continue;
        raw += (recommendationScoringService_1.ENTITY_TYPE_LAMBDA[entity.entity_type] ?? 0) * weight;
    }
    return raw;
}
/** Косинусная близость профиля и события (0, если данных нет). */
function computeCos(profileEmbedding, eventEmbedding) {
    if (!profileEmbedding || !eventEmbedding)
        return 0;
    return (0, recommendationScoringService_1.cosineSimilarity)(profileEmbedding, eventEmbedding);
}
/**
 * Один раз готовит контексты всех пользователей (включая эмбеддинги профиля),
 * чтобы grid-search по весам не пересчитывал тяжёлые величины.
 */
async function buildUserContexts(data) {
    const eventById = new Map(data.events.map((event) => [event.id, event]));
    const userById = new Map(data.users.map((user) => [user.id, user]));
    const candidateEventIds = new Set(data.events.map((event) => event.id));
    const entityByEventId = buildEntityMap(data.entities);
    const embeddingByEventId = buildEmbeddingMap(data.embeddings);
    const splits = splitTrainTest(data.interactions, candidateEventIds);
    const globalTestIds = new Set();
    for (const split of splits.values()) {
        for (const id of split.testRelevant)
            globalTestIds.add(id);
    }
    const globalTrainInteractions = data.interactions.filter((interaction) => !globalTestIds.has(interaction.event_id));
    const popularityMap = buildPopularityMap(globalTrainInteractions);
    const contexts = [];
    for (const [userId, split] of splits) {
        const user = userById.get(userId);
        if (!user)
            continue;
        const categoryWeights = buildCategoryWeights(split.train, eventById);
        const entityWeights = buildEntityWeights(split.train, entityByEventId);
        const profileEmbedding = await buildProfileEmbedding(split.train, embeddingByEventId, user);
        const trainEventIds = new Set(split.train.map((interaction) => interaction.event_id));
        const candidateEvents = data.events.filter((event) => !trainEventIds.has(event.id));
        if (candidateEvents.length === 0)
            continue;
        const candidates = candidateEvents.map((event) => ({
            eventId: event.id,
            base: computeBaseScore({
                event,
                user,
                categoryWeights,
                popularity: popularityMap.get(event.id) ?? 0,
            }),
            entityRaw: computeEntityRaw(entityByEventId.get(event.id) ?? [], entityWeights),
            cos: computeCos(profileEmbedding, embeddingByEventId.get(event.id)),
        }));
        contexts.push({ userId, testRelevant: split.testRelevant, candidates });
    }
    return contexts;
}
/**
 * Оценка набора весов по заранее подготовленным контекстам.
 * normMode задаёт нормировку LLM-компонент (S_entity и S_sem) per-user
 * по множеству кандидатов; base остаётся в исходном масштабе.
 */
function evaluateWeights(contexts, weights, k, normMode = "none") {
    const perUser = [];
    for (const context of contexts) {
        const entityNorm = (0, exports.normalizeArray)(context.candidates.map((c) => c.entityRaw), normMode);
        const cosNorm = (0, exports.normalizeArray)(context.candidates.map((c) => c.cos), normMode);
        const rankedIds = context.candidates
            .map((candidate, index) => ({
            eventId: candidate.eventId,
            score: candidate.base +
                weights.wEntity * entityNorm[index] +
                weights.wSem * cosNorm[index],
        }))
            .sort((a, b) => b.score - a.score)
            .map((item) => item.eventId);
        perUser.push(computeMetrics(rankedIds, context.testRelevant, k));
    }
    return average(perUser);
}
//# sourceMappingURL=offlineEval.js.map