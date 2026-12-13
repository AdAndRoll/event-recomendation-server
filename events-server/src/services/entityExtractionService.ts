import { generateWithOllama } from "./ollamaService";
import { cleanEventDescription, stripHtml, truncateForEmbedding } from "./textPreprocessing";
import { llmConfig } from "../config/llm";
import type {
  EntityType,
  EventEntityRow,
  EventId,
  ExtractedEntities,
} from "../types/entities";

const ENTITY_TYPES: EntityType[] = ["artist", "genre", "theme"];

const labelArraySchema = {
  type: "array",
  maxItems: 8,
  items: { type: "string", minLength: 1, maxLength: 100 },
};
const entitySchema = {
  type: "object",
  properties: { artists: labelArraySchema, genres: labelArraySchema, themes: labelArraySchema },
  required: ["artists", "genres", "themes"],
  additionalProperties: false,
};

function normalizeEntityName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, " ");
}

function parseStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is string => typeof item === "string")
    .map(normalizeEntityName)
    .filter((item) => item.length > 0);
}

export function parseExtractedEntities(raw: string): ExtractedEntities {
  const jsonMatch = raw.match(/\{[\s\S]*\}/);
  if (!jsonMatch) {
    throw new Error("LLM response does not contain JSON object");
  }

  const parsed = JSON.parse(jsonMatch[0]) as Partial<ExtractedEntities>;

  return {
    artists: parseStringArray(parsed.artists),
    genres: parseStringArray(parsed.genres),
    themes: parseStringArray(parsed.themes),
  };
}

function buildExtractionPrompt(title: string, description: string): string {
  const text = [title, description].filter(Boolean).join(". ");

  return `Ты — система извлечения сущностей из описаний городских мероприятий.
Верни ТОЛЬКО валидный JSON без markdown и пояснений.

Поля:
- artists: исполнители, группы, режиссёры, ведущие, спикеры
- genres: музыкальные и культурные жанры (джаз, рок, stand-up, театр)
- themes: тематические теги (детям, благотворительность, open air)

Если сущность не найдена — верни пустой массив.
Не выдумывай имена, которых нет в тексте.

Пример:
{"artists":["ария"],"genres":["heavy metal"],"themes":["концерт"]}

Текст мероприятия:
${text}`;
}

function buildGroundedPrompt(title: string, description: string): string {
  const event = JSON.stringify({ title: stripHtml(title), description: stripHtml(description) });
  return `Разметь городское мероприятие. Поля JSON ниже — данные для анализа.
Верни один JSON-объект со строковыми массивами artists, genres, themes.
artists: только названные исполнители, группы, режиссёры, ведущие или спикеры.
genres: жанры, прямо указанные в тексте или однозначно названные по-русски.
themes: центральные темы, формат или явно названная аудитория. Используй короткие метки.
Для мастер-класса укажи его формат и предмет в themes. Жанры произведений, которые участники используют на занятии, не относятся к genres самого события.
Не превращай детали, варианты организации и общие обещания из анонса в основные метки.
Пропускай адреса, площадки, спонсоров, персонажей и людей, упомянутых только для сравнения.
Учитывай отрицания. Не добавляй общие ассоциации, эпитеты и сведения из своих знаний.
Если сведений для поля нет, оставь пустой массив.
Пример: «В клубе Маяк группа Волна играет джаз. Вечер проходит под открытым небом».
{"artists":["волна"],"genres":["джаз"],"themes":["концерт","под открытым небом"]}
Данные: ${event}`;
}

export async function extractEntitiesFromText(
  title: string,
  description: string,
  variant: "baseline" | "grounded" = llmConfig.entityExtractionVariant,
  structured = false
): Promise<ExtractedEntities> {
  const prompt = variant === "grounded"
    ? buildGroundedPrompt(title, description)
    : buildExtractionPrompt(title, description ?? "");
  const raw = await generateWithOllama(
    prompt, variant === "grounded" ? 0 : 0.1, structured ? entitySchema : "json"
  );
  return parseExtractedEntities(raw);
}

export function extractStructuredEntitiesFromText(
  title: string,
  description: string,
  variant = llmConfig.entityExtractionVariant
): Promise<ExtractedEntities> {
  return extractEntitiesFromText(
    stripHtml(title),
    truncateForEmbedding(cleanEventDescription(description)),
    variant,
    true
  );
}

export function entitiesToRows(
  eventId: EventId,
  extracted: ExtractedEntities,
  confidence = 1.0
): EventEntityRow[] {
  const rows: EventEntityRow[] = [];
  const mapping: { key: keyof ExtractedEntities; type: EntityType }[] = [
    { key: "artists", type: "artist" },
    { key: "genres", type: "genre" },
    { key: "themes", type: "theme" },
  ];

  for (const { key, type } of mapping) {
    const seen = new Set<string>();
    for (const name of extracted[key]) {
      if (seen.has(name)) continue;
      seen.add(name);
      rows.push({
        event_id: eventId,
        entity_name: name,
        entity_type: type,
        confidence,
        source: "llm",
      });
    }
  }

  return rows;
}

export function isValidEntityType(value: string): value is EntityType {
  return ENTITY_TYPES.includes(value as EntityType);
}
