import { supabase } from "../db/supabase";
import { llmConfig } from "../config/llm";
import {
  entitiesToRows,
  extractStructuredEntitiesFromText,
} from "./entityExtractionService";
import {
  deleteEventEntities,
  getEventEntities,
  saveEventEntities,
} from "./saveEventEntities";
import { sleep } from "./ollamaService";
import type { EventId } from "../types/entities";

export interface ProcessEntitiesResult {
  processed: number;
  entitiesSaved: number;
  errors: { eventId: EventId; title: string; error: string }[];
}

export async function processEventEntitiesForEvent(
  eventId: EventId,
  title: string,
  description: string | null
): Promise<{ entitiesCount: number; entities: Awaited<ReturnType<typeof getEventEntities>> }> {
  const extracted = await extractStructuredEntitiesFromText(title, description ?? "");
  const rows = entitiesToRows(eventId, extracted);

  await deleteEventEntities(eventId);
  await saveEventEntities(rows);

  const entities = await getEventEntities(eventId);
  return { entitiesCount: rows.length, entities };
}

export async function processEventsWithoutEntities(
  limit = 5,
  city?: string
): Promise<ProcessEntitiesResult> {
  const { data: allEvents, error } = await supabase
    .from("events")
    .select("id, title, description, city")
    .order("start_date", { ascending: true });

  if (error) throw error;
  if (!allEvents?.length) {
    return { processed: 0, entitiesSaved: 0, errors: [] };
  }

  const filtered = city
    ? allEvents.filter((e) => e.city === city)
    : allEvents;

  const { data: existing } = await supabase
    .from("event_entities")
    .select("event_id");

  const processedIds = new Set((existing ?? []).map((r) => r.event_id));
  const queue = filtered.filter((e) => !processedIds.has(e.id)).slice(0, limit);

  const result: ProcessEntitiesResult = {
    processed: 0,
    entitiesSaved: 0,
    errors: [],
  };

  for (const event of queue) {
    try {
      const { entitiesCount } = await processEventEntitiesForEvent(
        event.id,
        event.title ?? "",
        event.description
      );
      result.processed += 1;
      result.entitiesSaved += entitiesCount;

      if (llmConfig.ollamaRequestDelayMs > 0) {
        await sleep(llmConfig.ollamaRequestDelayMs);
      }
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
