import { supabase } from "../../db/supabase";
import { embedQuery } from "../../services/embeddingService";
import {
  cosineSimilarity,
  ENTITY_TYPE_LAMBDA,
  normalizeScores,
  parseEmbedding,
  type NormMode,
} from "../../services/recommendationScoringService";
import type { EntityType } from "../../types/entities";

export type { NormMode };

export type VariantName = "baseline" | "entities" | "semantic" | "full";

export interface EventRow {
  id: number;
  title: string | null;
  description: string | null;
  category: string | null;
  price_min: number | null;
  city: string | null;
  start_date: string | null;
}

export interface UserRow {
  id: string;
  city: string | null;
  interests: unknown;
  price_penalty: number | null;
}

export interface InteractionRow {
  user_id: string;
  event_id: number;
  action_type: string;
}

export interface EventEntityRow {
  event_id: number;
  entity_name: string;
  entity_type: EntityType;
  confidence: number | null;
}

export interface Metrics {
  precision: number;
  recall: number;
  ndcg: number;
  hitRate: number;
  mrr: number;
}

/** Веса компонент скоринга, которые можно перебирать в grid-search. */
export interface ScoreWeights {
  wEntity: number;
  wSem: number;
}

/** Нормировка LLM-компонент (делегирует канонической реализации в сервисе). */
export const normalizeArray = normalizeScores;

/** Дефолтные веса, совпадающие с продовым скорингом. */
export const DEFAULT_WEIGHTS: ScoreWeights = { wEntity: 1.0, wSem: 3.0 };

export const ACTION_WEIGHTS: Record<string, number> = {
  view: 0.1,
  click: 0.2,
  bookmark: 0.5,
  like: 1,
  dislike: -1,
};

export const POPULARITY_WEIGHTS: Record<string, number> = {
  view: 0.2,
  click: 0.5,
  bookmark: 1,
  like: 2,
  dislike: -1,
};

export const RELEVANT_ACTIONS = new Set(["like", "bookmark"]);

export function variantWeights(variant: VariantName): ScoreWeights {
  switch (variant) {
    case "baseline":
      return { wEntity: 0, wSem: 0 };
    case "entities":
      return { wEntity: DEFAULT_WEIGHTS.wEntity, wSem: 0 };
    case "semantic":
      return { wEntity: 0, wSem: DEFAULT_WEIGHTS.wSem };
    case "full":
      return { ...DEFAULT_WEIGHTS };
  }
}

export function normalizeInterests(interests: unknown): string[] {
  if (!Array.isArray(interests)) return [];
  return interests
    .filter((interest): interest is string => typeof interest === "string")
    .map((interest) => interest.trim())
    .filter(Boolean);
}

function eventText(event: EventRow): string {
  return `${event.title ?? ""} ${event.description ?? ""}`.toLowerCase();
}

function getEntityKey(entityType: string, entityName: string): string {
  return `${entityType}:${entityName}`;
}

function addVector(acc: number[] | null, vector: number[], alpha: number): number[] {
  const result = acc ?? new Array(vector.length).fill(0);
  for (let i = 0; i < vector.length; i++) {
    result[i] += alpha * vector[i]!;
  }
  return result;
}

function normalizeVector(vector: number[] | null): number[] | null {
  if (!vector) return null;
  const magnitude = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0));
  if (magnitude === 0) return null;
  return vector.map((value) => value / magnitude);
}

export function computeMetrics(
  rankedIds: number[],
  relevantIds: Set<number>,
  k: number
): Metrics {
  const topK = rankedIds.slice(0, k);
  let hits = 0;
  let dcg = 0;
  let reciprocalRank = 0;

  topK.forEach((eventId, index) => {
    if (!relevantIds.has(eventId)) return;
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

export function average(metrics: Metrics[]): Metrics {
  if (metrics.length === 0) {
    return { precision: 0, recall: 0, ndcg: 0, hitRate: 0, mrr: 0 };
  }

  return metrics.reduce(
    (acc, metric) => ({
      precision: acc.precision + metric.precision / metrics.length,
      recall: acc.recall + metric.recall / metrics.length,
      ndcg: acc.ndcg + metric.ndcg / metrics.length,
      hitRate: acc.hitRate + metric.hitRate / metrics.length,
      mrr: acc.mrr + metric.mrr / metrics.length,
    }),
    { precision: 0, recall: 0, ndcg: 0, hitRate: 0, mrr: 0 }
  );
}

export async function loadData(city?: string) {
  let eventsQuery = supabase
    .from("events")
    .select("id, title, description, category, price_min, city, start_date");

  if (city) {
    eventsQuery = eventsQuery.eq("city", city);
  }

  const [
    { data: events, error: eventsError },
    { data: users, error: usersError },
    { data: interactions, error: interactionsError },
    { data: entities, error: entitiesError },
    { data: embeddings, error: embeddingsError },
  ] = await Promise.all([
    eventsQuery,
    supabase.from("users").select("id, city, interests, price_penalty"),
    supabase.from("interactions").select("user_id, event_id, action_type"),
    supabase
      .from("event_entities")
      .select("event_id, entity_name, entity_type, confidence"),
    supabase.from("event_embeddings").select("event_id, embedding"),
  ]);

  if (eventsError) throw eventsError;
  if (usersError) throw usersError;
  if (interactionsError) throw interactionsError;
  if (entitiesError) throw entitiesError;
  if (embeddingsError) throw embeddingsError;

  return {
    events: (events ?? []) as EventRow[],
    users: (users ?? []) as UserRow[],
    interactions: (interactions ?? []) as InteractionRow[],
    entities: (entities ?? []) as EventEntityRow[],
    embeddings: (embeddings ?? []) as { event_id: number; embedding: unknown }[],
  };
}

export function splitTrainTest(
  interactions: InteractionRow[],
  candidateEventIds: Set<number>
) {
  const byUser = new Map<string, InteractionRow[]>();
  for (const interaction of interactions) {
    if (!candidateEventIds.has(interaction.event_id)) continue;
    const list = byUser.get(interaction.user_id) ?? [];
    list.push(interaction);
    byUser.set(interaction.user_id, list);
  }

  const splits = new Map<
    string,
    { train: InteractionRow[]; testRelevant: Set<number> }
  >();

  for (const [userId, userInteractions] of byUser) {
    const positiveEventIds = [
      ...new Set(
        userInteractions
          .filter((interaction) => RELEVANT_ACTIONS.has(interaction.action_type))
          .map((interaction) => interaction.event_id)
      ),
    ];

    if (positiveEventIds.length === 0) continue;

    const testEventId = positiveEventIds[positiveEventIds.length - 1]!;
    const train = userInteractions.filter(
      (interaction) => interaction.event_id !== testEventId
    );

    splits.set(userId, {
      train,
      testRelevant: new Set([testEventId]),
    });
  }

  return splits;
}

export function buildPopularityMap(
  trainInteractions: InteractionRow[]
): Map<number, number> {
  const popularity = new Map<number, number>();
  for (const interaction of trainInteractions) {
    const weight = POPULARITY_WEIGHTS[interaction.action_type] ?? 0;
    popularity.set(
      interaction.event_id,
      (popularity.get(interaction.event_id) ?? 0) + weight
    );
  }
  return popularity;
}

export function buildEntityMap(
  entities: EventEntityRow[]
): Map<number, EventEntityRow[]> {
  const map = new Map<number, EventEntityRow[]>();
  for (const entity of entities) {
    const list = map.get(entity.event_id) ?? [];
    list.push(entity);
    map.set(entity.event_id, list);
  }
  return map;
}

export function buildEmbeddingMap(
  rows: { event_id: number; embedding: unknown }[]
): Map<number, number[]> {
  const map = new Map<number, number[]>();
  for (const row of rows) {
    const vector = parseEmbedding(row.embedding);
    if (vector) {
      map.set(row.event_id, vector);
    }
  }
  return map;
}

export function buildCategoryWeights(
  trainInteractions: InteractionRow[],
  eventById: Map<number, EventRow>
): Map<string, number> {
  const weights = new Map<string, number>();
  for (const interaction of trainInteractions) {
    const event = eventById.get(interaction.event_id);
    if (!event?.category) continue;

    const delta = ACTION_WEIGHTS[interaction.action_type] ?? 0;
    if (delta === 0) continue;

    weights.set(event.category, (weights.get(event.category) ?? 0) + delta);
  }
  return weights;
}

export function buildEntityWeights(
  trainInteractions: InteractionRow[],
  entityByEventId: Map<number, EventEntityRow[]>
): Map<string, number> {
  const weights = new Map<string, number>();
  for (const interaction of trainInteractions) {
    const delta = ACTION_WEIGHTS[interaction.action_type] ?? 0;
    if (delta === 0) continue;

    const entities = entityByEventId.get(interaction.event_id) ?? [];
    for (const entity of entities) {
      const key = getEntityKey(entity.entity_type, entity.entity_name);
      const confidence = entity.confidence ?? 1;
      weights.set(key, (weights.get(key) ?? 0) + delta * confidence);
    }
  }
  return weights;
}

export async function buildProfileEmbedding(
  trainInteractions: InteractionRow[],
  embeddingByEventId: Map<number, number[]>,
  user: UserRow
): Promise<number[] | null> {
  let accumulator: number[] | null = null;

  for (const interaction of trainInteractions) {
    const alpha = ACTION_WEIGHTS[interaction.action_type] ?? 0;
    if (alpha <= 0) continue;

    const vector = embeddingByEventId.get(interaction.event_id);
    if (!vector) continue;
    accumulator = addVector(accumulator, vector, alpha);
  }

  const behaviorEmbedding = normalizeVector(accumulator);
  if (behaviorEmbedding) return behaviorEmbedding;

  const interests = normalizeInterests(user.interests);
  if (interests.length === 0) return null;

  return embedQuery(`Интересы пользователя: ${interests.join(", ")}`);
}

/**
 * Базовый скоринг без LLM-слагаемых (категория, интересы, популярность, время, цена).
 */
export function computeBaseScore(input: {
  event: EventRow;
  user: UserRow;
  categoryWeights: Map<string, number>;
  popularity: number;
}): number {
  let score = 0;

  if (input.event.category) {
    const categoryWeight = input.categoryWeights.get(input.event.category);
    score += categoryWeight ? categoryWeight * 2 : 0.5;
  }

  const interests = normalizeInterests(input.user.interests);
  const text = eventText(input.event);
  const matchingInterests = interests.filter((interest) =>
    text.includes(interest.toLowerCase())
  );
  score += matchingInterests.length * 1.5;

  score += input.popularity * 0.5;

  const daysUntilStart = input.event.start_date
    ? (new Date(input.event.start_date).getTime() - Date.now()) /
      (1000 * 60 * 60 * 24)
    : Number.POSITIVE_INFINITY;
  if (daysUntilStart >= 1 && daysUntilStart < 2) score += 3;
  else if (daysUntilStart < 7) score += 2;
  else if (daysUntilStart < 30) score += 1;

  if (input.event.price_min === 0) {
    score += 1;
  } else {
    score -= input.user.price_penalty ?? 0.5;
  }

  return score;
}

/** Сырое значение S_entity (без множителя wEntity): Σ λ_t · w_u(e). */
export function computeEntityRaw(
  eventEntities: EventEntityRow[],
  entityWeights: Map<string, number>
): number {
  let raw = 0;
  for (const entity of eventEntities) {
    const weight = entityWeights.get(
      getEntityKey(entity.entity_type, entity.entity_name)
    );
    if (!weight) continue;
    raw += (ENTITY_TYPE_LAMBDA[entity.entity_type] ?? 0) * weight;
  }
  return raw;
}

/** Косинусная близость профиля и события (0, если данных нет). */
export function computeCos(
  profileEmbedding: number[] | null,
  eventEmbedding: number[] | undefined
): number {
  if (!profileEmbedding || !eventEmbedding) return 0;
  return cosineSimilarity(profileEmbedding, eventEmbedding);
}

/**
 * Предрасчитанный контекст пользователя для эффективного перебора весов:
 * для каждого кандидата уже посчитаны base, entityRaw и cos.
 */
export interface UserEvalContext {
  userId: string;
  testRelevant: Set<number>;
  candidates: {
    eventId: number;
    base: number;
    entityRaw: number;
    cos: number;
  }[];
}

/**
 * Один раз готовит контексты всех пользователей (включая эмбеддинги профиля),
 * чтобы grid-search по весам не пересчитывал тяжёлые величины.
 */
export async function buildUserContexts(
  data: Awaited<ReturnType<typeof loadData>>
): Promise<UserEvalContext[]> {
  const eventById = new Map(data.events.map((event) => [event.id, event]));
  const userById = new Map(data.users.map((user) => [user.id, user]));
  const candidateEventIds = new Set(data.events.map((event) => event.id));
  const entityByEventId = buildEntityMap(data.entities);
  const embeddingByEventId = buildEmbeddingMap(data.embeddings);
  const splits = splitTrainTest(data.interactions, candidateEventIds);

  const globalTestIds = new Set<number>();
  for (const split of splits.values()) {
    for (const id of split.testRelevant) globalTestIds.add(id);
  }
  const globalTrainInteractions = data.interactions.filter(
    (interaction) => !globalTestIds.has(interaction.event_id)
  );
  const popularityMap = buildPopularityMap(globalTrainInteractions);

  const contexts: UserEvalContext[] = [];

  for (const [userId, split] of splits) {
    const user = userById.get(userId);
    if (!user) continue;

    const categoryWeights = buildCategoryWeights(split.train, eventById);
    const entityWeights = buildEntityWeights(split.train, entityByEventId);
    const profileEmbedding = await buildProfileEmbedding(
      split.train,
      embeddingByEventId,
      user
    );

    const trainEventIds = new Set(
      split.train.map((interaction) => interaction.event_id)
    );
    const candidateEvents = data.events.filter(
      (event) => !trainEventIds.has(event.id)
    );
    if (candidateEvents.length === 0) continue;

    const candidates = candidateEvents.map((event) => ({
      eventId: event.id,
      base: computeBaseScore({
        event,
        user,
        categoryWeights,
        popularity: popularityMap.get(event.id) ?? 0,
      }),
      entityRaw: computeEntityRaw(
        entityByEventId.get(event.id) ?? [],
        entityWeights
      ),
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
export function evaluateWeights(
  contexts: UserEvalContext[],
  weights: ScoreWeights,
  k: number,
  normMode: NormMode = "none"
): Metrics {
  const perUser: Metrics[] = [];
  for (const context of contexts) {
    const entityNorm = normalizeArray(
      context.candidates.map((c) => c.entityRaw),
      normMode
    );
    const cosNorm = normalizeArray(
      context.candidates.map((c) => c.cos),
      normMode
    );

    const rankedIds = context.candidates
      .map((candidate, index) => ({
        eventId: candidate.eventId,
        score:
          candidate.base +
          weights.wEntity * entityNorm[index]! +
          weights.wSem * cosNorm[index]!,
      }))
      .sort((a, b) => b.score - a.score)
      .map((item) => item.eventId);

    perUser.push(computeMetrics(rankedIds, context.testRelevant, k));
  }
  return average(perUser);
}
