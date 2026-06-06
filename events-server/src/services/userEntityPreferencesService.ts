import { supabase } from "../db/supabase";
import type { EntityType, EventId } from "../types/entities";
import { getEventEntities } from "./saveEventEntities";

export interface EntityPreferenceUpdate {
  entity_name: string;
  entity_type: EntityType;
  oldWeight: number;
  newWeight: number;
  delta: number;
}

const ACTION_WEIGHTS: Record<string, number> = {
  view: 0.1,
  click: 0.2,
  bookmark: 0.5,
  like: 1,
  dislike: -1,
};

export function getActionWeight(actionType: string): number {
  return ACTION_WEIGHTS[actionType] ?? 0;
}

export async function updateUserEntityPreferences(
  userId: string,
  eventId: EventId,
  actionType: string
): Promise<EntityPreferenceUpdate[]> {
  const delta = getActionWeight(actionType);
  if (delta === 0) return [];

  const eventEntities = await getEventEntities(eventId);
  if (eventEntities.length === 0) return [];

  const updates: EntityPreferenceUpdate[] = [];

  for (const entity of eventEntities) {
    const { data: current, error: selectError } = await supabase
      .from("user_entity_preferences")
      .select("weight")
      .eq("user_id", userId)
      .eq("entity_name", entity.entity_name)
      .eq("entity_type", entity.entity_type)
      .maybeSingle();

    if (selectError) throw selectError;

    const oldWeight = current?.weight ?? 0;
    const effectiveDelta = delta * (entity.confidence ?? 1);
    const newWeight = oldWeight + effectiveDelta;

    const { error: upsertError } = await supabase
      .from("user_entity_preferences")
      .upsert(
        {
          user_id: userId,
          entity_name: entity.entity_name,
          entity_type: entity.entity_type,
          weight: newWeight,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "user_id,entity_name,entity_type" }
      );

    if (upsertError) throw upsertError;

    updates.push({
      entity_name: entity.entity_name,
      entity_type: entity.entity_type as EntityType,
      oldWeight,
      newWeight,
      delta: effectiveDelta,
    });
  }

  return updates;
}

export async function getUserEntityPreferences(userId: string) {
  const { data, error } = await supabase
    .from("user_entity_preferences")
    .select("entity_name, entity_type, weight, updated_at")
    .eq("user_id", userId)
    .order("weight", { ascending: false });

  if (error) throw error;
  return data ?? [];
}
