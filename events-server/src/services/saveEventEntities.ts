import { supabase } from "../db/supabase";
import type { EventEntityRow, EventId } from "../types/entities";

export async function deleteEventEntities(eventId: EventId): Promise<void> {
  const { error } = await supabase
    .from("event_entities")
    .delete()
    .eq("event_id", eventId);

  if (error) throw error;
}

export async function saveEventEntities(rows: EventEntityRow[]): Promise<number> {
  if (rows.length === 0) return 0;

  const { error } = await supabase.from("event_entities").insert(rows);
  if (error) throw error;

  return rows.length;
}

export async function getEventEntities(eventId: EventId) {
  const { data, error } = await supabase
    .from("event_entities")
    .select("id, entity_name, entity_type, confidence, source, created_at")
    .eq("event_id", eventId)
    .order("entity_type")
    .order("entity_name");

  if (error) throw error;
  return data ?? [];
}
