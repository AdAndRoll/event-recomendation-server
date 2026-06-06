"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.processEmbeddingForEvent = processEmbeddingForEvent;
exports.processEventsWithoutEmbeddings = processEventsWithoutEmbeddings;
const supabase_1 = require("../db/supabase");
const embeddingService_1 = require("./embeddingService");
const saveEventEntities_1 = require("./saveEventEntities");
const saveEventEmbeddings_1 = require("./saveEventEmbeddings");
async function getEntityNames(eventId) {
    const entities = await (0, saveEventEntities_1.getEventEntities)(eventId);
    return entities.map((entity) => entity.entity_name);
}
async function processEmbeddingForEvent(eventId) {
    const { data: event, error } = await supabase_1.supabase
        .from("events")
        .select("id, title, description, category, venue, city")
        .eq("id", eventId)
        .single();
    if (error || !event) {
        throw new Error("Event not found");
    }
    const entities = await getEntityNames(event.id);
    const text = (0, embeddingService_1.buildEventEmbeddingText)({
        title: event.title,
        description: event.description,
        category: event.category,
        venue: event.venue,
        city: event.city,
        entities,
    });
    const embedding = await (0, embeddingService_1.embedPassage)(text);
    await (0, saveEventEmbeddings_1.saveEventEmbedding)(event.id, embedding);
    return {
        dimensions: embedding.length,
        embeddingMeta: await (0, saveEventEmbeddings_1.getEventEmbeddingMeta)(event.id),
    };
}
async function processEventsWithoutEmbeddings(limit = 5, city) {
    const { data: allEvents, error } = await supabase_1.supabase
        .from("events")
        .select("id, title, city")
        .order("start_date", { ascending: true });
    if (error)
        throw error;
    if (!allEvents?.length) {
        return { processed: 0, embeddingsSaved: 0, errors: [] };
    }
    const filtered = city
        ? allEvents.filter((event) => event.city === city)
        : allEvents;
    const { data: existing, error: existingError } = await supabase_1.supabase
        .from("event_embeddings")
        .select("event_id");
    if (existingError)
        throw existingError;
    const processedIds = new Set((existing ?? []).map((row) => row.event_id));
    const queue = filtered
        .filter((event) => !processedIds.has(event.id))
        .slice(0, limit);
    const result = {
        processed: 0,
        embeddingsSaved: 0,
        errors: [],
    };
    for (const event of queue) {
        try {
            await processEmbeddingForEvent(event.id);
            result.processed += 1;
            result.embeddingsSaved += 1;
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
//# sourceMappingURL=processEventEmbeddings.js.map