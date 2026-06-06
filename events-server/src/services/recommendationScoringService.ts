import { scoringConfig, type NormMode } from "../config/llm";
import { supabase } from "../db/supabase";
import type { EntityType, EventId } from "../types/entities";
import { embedQuery } from "./embeddingService";
import {
  getUserEmbeddingVector,
  saveUserEmbedding,
} from "./saveEventEmbeddings";

/** Веса типов сущностей: λ_artist > λ_genre > λ_theme */
export const ENTITY_TYPE_LAMBDA: Record<EntityType, number> = {
  artist: 2.0,
  genre: 1.0,
  theme: 0.5,
};

export type { NormMode };
export const SCORING_WEIGHTS = {
  wEntity: scoringConfig.wEntity,
  wSem: scoringConfig.wSem,
};
export const SCORING_NORM_MODE: NormMode = scoringConfig.normMode;

/**
 * Нормирует значения компонента по множеству кандидатов одного пользователя:
 * - minmax → [0, 1];
 * - zscore → (x - mean) / std;
 * - none   → без изменений.
 */
export function normalizeScores(values: number[], mode: NormMode): number[] {
  if (mode === "none" || values.length === 0) return values;

  if (mode === "minmax") {
    const min = Math.min(...values);
    const max = Math.max(...values);
    const range = max - min;
    if (range === 0) return values.map(() => 0);
    return values.map((v) => (v - min) / range);
  }

  const mean = values.reduce((sum, v) => sum + v, 0) / values.length;
  const variance =
    values.reduce((sum, v) => sum + (v - mean) * (v - mean), 0) / values.length;
  const std = Math.sqrt(variance);
  if (std === 0) return values.map(() => 0);
  return values.map((v) => (v - mean) / std);
}

/** Вес действий при построении профильного эмбеддинга пользователя */
const PROFILE_ACTION_WEIGHTS: Record<string, number> = {
  like: 1.0,
  bookmark: 0.5,
  click: 0.2,
  view: 0.1,
  dislike: -1.0,
};

function entityKey(type: string, name: string): string {
  return `${type}:${name}`;
}

/** pgvector возвращает вектор строкой вида "[0.1,0.2,...]" либо массивом */
export function parseEmbedding(value: unknown): number[] | null {
  if (Array.isArray(value)) {
    return value.map((v) => Number(v));
  }

  if (typeof value === "string") {
    const trimmed = value.trim().replace(/^\[/, "").replace(/\]$/, "");
    if (!trimmed) return null;
    return trimmed.split(",").map((v) => Number(v.trim()));
  }

  return null;
}

export function dotProduct(a: number[], b: number[]): number {
  let sum = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    sum += a[i]! * b[i]!;
  }
  return sum;
}

export function norm(a: number[]): number {
  return Math.sqrt(dotProduct(a, a));
}

export function cosineSimilarity(a: number[], b: number[]): number {
  const na = norm(a);
  const nb = norm(b);
  if (na === 0 || nb === 0) return 0;
  return dotProduct(a, b) / (na * nb);
}

/** Веса предпочтений пользователя по сущностям: Map "type:name" → weight */
export async function loadUserEntityWeights(
  userId: string
): Promise<Map<string, number>> {
  const { data, error } = await supabase
    .from("user_entity_preferences")
    .select("entity_name, entity_type, weight")
    .eq("user_id", userId);

  if (error) throw error;

  const map = new Map<string, number>();
  for (const row of data ?? []) {
    map.set(entityKey(row.entity_type, row.entity_name), row.weight);
  }
  return map;
}

export interface EventEntityLite {
  entity_name: string;
  entity_type: EntityType;
  confidence: number;
}

/** Сущности для списка событий: Map eventId → entities[] */
export async function loadEventEntitiesMap(
  eventIds: EventId[]
): Promise<Map<EventId, EventEntityLite[]>> {
  const map = new Map<EventId, EventEntityLite[]>();
  if (eventIds.length === 0) return map;

  const { data, error } = await supabase
    .from("event_entities")
    .select("event_id, entity_name, entity_type, confidence")
    .in("event_id", eventIds as number[]);

  if (error) throw error;

  for (const row of data ?? []) {
    const list = map.get(row.event_id) ?? [];
    list.push({
      entity_name: row.entity_name,
      entity_type: row.entity_type,
      confidence: row.confidence ?? 1,
    });
    map.set(row.event_id, list);
  }
  return map;
}

/** Эмбеддинги для списка событий: Map eventId → vector */
export async function loadEventEmbeddingsMap(
  eventIds: EventId[]
): Promise<Map<EventId, number[]>> {
  const map = new Map<EventId, number[]>();
  if (eventIds.length === 0) return map;

  const { data, error } = await supabase
    .from("event_embeddings")
    .select("event_id, embedding")
    .in("event_id", eventIds as number[]);

  if (error) throw error;

  for (const row of data ?? []) {
    const vector = parseEmbedding(row.embedding);
    if (vector && vector.length > 0) {
      map.set(row.event_id, vector);
    }
  }
  return map;
}

/**
 * S_entity(u, i) = Σ λ_t · w_u(e) для сущностей события.
 */
export function computeEntityScore(
  entities: EventEntityLite[] | undefined,
  userWeights: Map<string, number>
): number {
  if (!entities || entities.length === 0) return 0;

  let score = 0;
  for (const entity of entities) {
    const weight = userWeights.get(
      entityKey(entity.entity_type, entity.entity_name)
    );
    if (weight) {
      const lambda = ENTITY_TYPE_LAMBDA[entity.entity_type] ?? 0;
      score += lambda * weight;
    }
  }
  return score;
}

/**
 * Профильный эмбеддинг пользователя:
 * p_u = normalize( Σ α_j · v_j ), где j — события с положительными действиями.
 * Возвращает null, если нет данных (холодный старт обработаем в задаче 5).
 */
export async function buildUserProfileEmbedding(
  userInteractions: { event_id: EventId; action_type: string }[]
): Promise<number[] | null> {
  const contributions = userInteractions
    .map((int) => ({
      eventId: int.event_id,
      alpha: PROFILE_ACTION_WEIGHTS[int.action_type] ?? 0,
    }))
    .filter((c) => c.alpha > 0);

  if (contributions.length === 0) return null;

  const eventIds = [...new Set(contributions.map((c) => c.eventId))];
  const embeddings = await loadEventEmbeddingsMap(eventIds);
  if (embeddings.size === 0) return null;

  let accumulator: number[] | null = null;
  for (const { eventId, alpha } of contributions) {
    const vector = embeddings.get(eventId);
    if (!vector) continue;

    if (!accumulator) {
      accumulator = new Array(vector.length).fill(0);
    }
    for (let i = 0; i < vector.length; i++) {
      accumulator[i]! += alpha * vector[i]!;
    }
  }

  if (!accumulator) return null;

  const magnitude = norm(accumulator);
  if (magnitude === 0) return null;

  return accumulator.map((v) => v / magnitude);
}

export interface UserProfileEmbeddingResult {
  embedding: number[] | null;
  source: "behavior" | "interests" | "saved" | "none";
}

function normalizeInterests(interests: unknown): string[] {
  if (!Array.isArray(interests)) return [];
  return interests
    .filter((interest): interest is string => typeof interest === "string")
    .map((interest) => interest.trim())
    .filter(Boolean);
}

export async function buildColdStartEmbeddingFromInterests(
  interests: unknown
): Promise<number[] | null> {
  const normalized = normalizeInterests(interests);
  if (normalized.length === 0) return null;

  return embedQuery(`Интересы пользователя: ${normalized.join(", ")}`);
}

/**
 * Возвращает профильный вектор:
 * 1) по поведению пользователя, если есть положительные interactions и event_embeddings;
 * 2) по сохранённому user_embeddings;
 * 3) по interests пользователя (cold start), затем сохраняет в user_embeddings.
 */
export async function getOrCreateUserProfileEmbedding(
  userId: string,
  userInteractions: { event_id: EventId; action_type: string }[],
  interests: unknown
): Promise<UserProfileEmbeddingResult> {
  const behaviorEmbedding = await buildUserProfileEmbedding(userInteractions);
  if (behaviorEmbedding) {
    await saveUserEmbedding(userId, behaviorEmbedding);
    return { embedding: behaviorEmbedding, source: "behavior" };
  }

  const savedEmbedding = await getUserEmbeddingVector(userId);
  if (savedEmbedding) {
    return { embedding: savedEmbedding, source: "saved" };
  }

  const coldStartEmbedding = await buildColdStartEmbeddingFromInterests(interests);
  if (coldStartEmbedding) {
    await saveUserEmbedding(userId, coldStartEmbedding);
    return { embedding: coldStartEmbedding, source: "interests" };
  }

  return { embedding: null, source: "none" };
}

export async function refreshAndSaveUserProfileEmbedding(
  userId: string,
  interests: unknown
): Promise<UserProfileEmbeddingResult> {
  const { data: userInteractions, error } = await supabase
    .from("interactions")
    .select("event_id, action_type")
    .eq("user_id", userId);

  if (error) throw error;

  return getOrCreateUserProfileEmbedding(
    userId,
    userInteractions ?? [],
    interests
  );
}
