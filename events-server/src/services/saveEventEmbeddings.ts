import { supabase } from "../db/supabase";
import { llmConfig } from "../config/llm";
import type { EventId } from "../types/entities";

function toPgVector(embedding: number[]): string {
  const values = embedding.map((value) => {
    if (!Number.isFinite(value)) {
      throw new Error("Embedding contains non-finite value");
    }

    return Number(value).toFixed(8);
  });

  return `[${values.join(",")}]`;
}

function parsePgVector(value: unknown): number[] | null {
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

export async function saveEventEmbedding(
  eventId: EventId,
  embedding: number[]
): Promise<void> {
  if (embedding.length !== 384) {
    throw new Error(`Expected embedding dimension 384, got ${embedding.length}`);
  }

  const { error } = await supabase.from("event_embeddings").upsert({
    event_id: eventId,
    embedding: toPgVector(embedding),
    model: llmConfig.embeddingModel,
  });

  if (error) throw error;
}

export async function getEventEmbeddingMeta(eventId: EventId) {
  const { data, error } = await supabase
    .from("event_embeddings")
    .select("event_id, model, created_at")
    .eq("event_id", eventId)
    .single();

  if (error) throw error;
  return data;
}

export async function saveUserEmbedding(
  userId: string,
  embedding: number[]
): Promise<void> {
  if (embedding.length !== 384) {
    throw new Error(`Expected embedding dimension 384, got ${embedding.length}`);
  }

  const { error } = await supabase.from("user_embeddings").upsert({
    user_id: userId,
    profile_embedding: toPgVector(embedding),
    model: llmConfig.embeddingModel,
    updated_at: new Date().toISOString(),
  });

  if (error) throw error;
}

export async function getUserEmbeddingMeta(userId: string) {
  const { data, error } = await supabase
    .from("user_embeddings")
    .select("user_id, model, updated_at")
    .eq("user_id", userId)
    .single();

  if (error) throw error;
  return data;
}

export async function getUserEmbeddingVector(
  userId: string
): Promise<number[] | null> {
  const { data, error } = await supabase
    .from("user_embeddings")
    .select("profile_embedding")
    .eq("user_id", userId)
    .maybeSingle();

  if (error) throw error;
  return parsePgVector(data?.profile_embedding);
}
