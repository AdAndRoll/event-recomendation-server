"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.processEventEntitiesForEvent = processEventEntitiesForEvent;
exports.processEventsWithoutEntities = processEventsWithoutEntities;
const supabase_1 = require("../db/supabase");
const llm_1 = require("../config/llm");
const entityExtractionService_1 = require("./entityExtractionService");
const saveEventEntities_1 = require("./saveEventEntities");
const ollamaService_1 = require("./ollamaService");
async function processEventEntitiesForEvent(eventId, title, description) {
    const extracted = await (0, entityExtractionService_1.extractEntitiesFromText)(title, description ?? "");
    const rows = (0, entityExtractionService_1.entitiesToRows)(eventId, extracted);
    await (0, saveEventEntities_1.deleteEventEntities)(eventId);
    await (0, saveEventEntities_1.saveEventEntities)(rows);
    const entities = await (0, saveEventEntities_1.getEventEntities)(eventId);
    return { entitiesCount: rows.length, entities };
}
async function processEventsWithoutEntities(limit = 5, city) {
    const { data: allEvents, error } = await supabase_1.supabase
        .from("events")
        .select("id, title, description, city")
        .order("start_date", { ascending: true });
    if (error)
        throw error;
    if (!allEvents?.length) {
        return { processed: 0, entitiesSaved: 0, errors: [] };
    }
    const filtered = city
        ? allEvents.filter((e) => e.city === city)
        : allEvents;
    const { data: existing } = await supabase_1.supabase
        .from("event_entities")
        .select("event_id");
    const processedIds = new Set((existing ?? []).map((r) => r.event_id));
    const queue = filtered.filter((e) => !processedIds.has(e.id)).slice(0, limit);
    const result = {
        processed: 0,
        entitiesSaved: 0,
        errors: [],
    };
    for (const event of queue) {
        try {
            const { entitiesCount } = await processEventEntitiesForEvent(event.id, event.title ?? "", event.description);
            result.processed += 1;
            result.entitiesSaved += entitiesCount;
            if (llm_1.llmConfig.ollamaRequestDelayMs > 0) {
                await (0, ollamaService_1.sleep)(llm_1.llmConfig.ollamaRequestDelayMs);
            }
        }
        catch (err) {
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
//# sourceMappingURL=processEventEntities.js.map