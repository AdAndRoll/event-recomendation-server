export type EntityType = "artist" | "genre" | "theme";
export type EventId = number | string;

export interface ExtractedEntities {
  artists: string[];
  genres: string[];
  themes: string[];
}

export interface EventEntityRow {
  event_id: EventId;
  entity_name: string;
  entity_type: EntityType;
  confidence: number;
  source: "llm" | "ner" | "manual";
}
