import { supabase } from "../db/supabase";
import type { EventId } from "../types/entities";
import { buildEventEmbeddingText, embedPassage } from "./embeddingService";
import { getEventEntities } from "./saveEventEntities";
import {
  getEventEmbeddingMeta,
  saveEventEmbedding,
} from "./saveEventEmbeddings";

export interface ProcessEmbeddingsResult {
  processed: number;
  embeddingsSaved: number;
  errors: { eventId: EventId; title: string; error: string }[];
}

async function getEntityNames(eventId: EventId): Promise<string[]> {
  const entities = await getEventEntities(eventId);
  return entities.map((entity) => entity.entity_name);
}

export async function processEmbeddingForEvent(eventId: EventId): Promise<{
  dimensions: number;
  embeddingMeta: Awaited<ReturnType<typeof getEventEmbeddingMeta>>;
}> {
  const { data: event, error } = await supabase
    .from("events")
    .select("id, title, description, category, venue, city")
    .eq("id", eventId)
    .single();

  if (error || !event) {
    throw new Error("Event not found");
  }

  const entities = await getEntityNames(event.id);
  const text = buildEventEmbeddingText({
    title: event.title,
    description: event.description,
    category: event.category,
    venue: event.venue,
    city: event.city,
    entities,
  });

  const embedding = await embedPassage(text);
  await saveEventEmbedding(event.id, embedding);

  return {
    dimensions: embedding.length,
    embeddingMeta: await getEventEmbeddingMeta(event.id),
  };
}

export async function processEventsWithoutEmbeddings(
  limit = 5,
  city?: string
): Promise<ProcessEmbeddingsResult> {
  const { data: allEvents, error } = await supabase
    .from("events")
    .select("id, title, city")
    .order("start_date", { ascending: true });

  if (error) throw error;
  if (!allEvents?.length) {
    return { processed: 0, embeddingsSaved: 0, errors: [] };
  }

  const filtered = city
    ? allEvents.filter((event) => event.city === city)
    : allEvents;

  const { data: existing, error: existingError } = await supabase
    .from("event_embeddings")
    .select("event_id");

  if (existingError) throw existingError;

  const processedIds = new Set((existing ?? []).map((row) => row.event_id));
  const queue = filtered
    .filter((event) => !processedIds.has(event.id))
    .slice(0, limit);

  const result: ProcessEmbeddingsResult = {
    processed: 0,
    embeddingsSaved: 0,
    errors: [],
  };

  for (const event of queue) {
    try {
      await processEmbeddingForEvent(event.id);
      result.processed += 1;
      result.embeddingsSaved += 1;
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      result.errors.push({
        eventId: event.id,
        title: event.title ?? "",
        error: message,
      });
    }
  }

  return result;
}
