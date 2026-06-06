"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.parseExtractedEntities = parseExtractedEntities;
exports.extractEntitiesFromText = extractEntitiesFromText;
exports.entitiesToRows = entitiesToRows;
exports.isValidEntityType = isValidEntityType;
const ollamaService_1 = require("./ollamaService");
const ENTITY_TYPES = ["artist", "genre", "theme"];
function normalizeEntityName(name) {
    return name.trim().toLowerCase().replace(/\s+/g, " ");
}
function parseStringArray(value) {
    if (!Array.isArray(value))
        return [];
    return value
        .filter((item) => typeof item === "string")
        .map(normalizeEntityName)
        .filter((item) => item.length > 0);
}
function parseExtractedEntities(raw) {
    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
        throw new Error("LLM response does not contain JSON object");
    }
    const parsed = JSON.parse(jsonMatch[0]);
    return {
        artists: parseStringArray(parsed.artists),
        genres: parseStringArray(parsed.genres),
        themes: parseStringArray(parsed.themes),
    };
}
function buildExtractionPrompt(title, description) {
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
async function extractEntitiesFromText(title, description) {
    const prompt = buildExtractionPrompt(title, description ?? "");
    const raw = await (0, ollamaService_1.generateWithOllama)(prompt);
    return parseExtractedEntities(raw);
}
function entitiesToRows(eventId, extracted, confidence = 1.0) {
    const rows = [];
    const mapping = [
        { key: "artists", type: "artist" },
        { key: "genres", type: "genre" },
        { key: "themes", type: "theme" },
    ];
    for (const { key, type } of mapping) {
        const seen = new Set();
        for (const name of extracted[key]) {
            if (seen.has(name))
                continue;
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
function isValidEntityType(value) {
    return ENTITY_TYPES.includes(value);
}
//# sourceMappingURL=entityExtractionService.js.map