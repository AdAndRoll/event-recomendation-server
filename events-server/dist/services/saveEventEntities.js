"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.deleteEventEntities = deleteEventEntities;
exports.saveEventEntities = saveEventEntities;
exports.getEventEntities = getEventEntities;
const supabase_1 = require("../db/supabase");
async function deleteEventEntities(eventId) {
    const { error } = await supabase_1.supabase
        .from("event_entities")
        .delete()
        .eq("event_id", eventId);
    if (error)
        throw error;
}
async function saveEventEntities(rows) {
    if (rows.length === 0)
        return 0;
    const { error } = await supabase_1.supabase.from("event_entities").insert(rows);
    if (error)
        throw error;
    return rows.length;
}
async function getEventEntities(eventId) {
    const { data, error } = await supabase_1.supabase
        .from("event_entities")
        .select("id, entity_name, entity_type, confidence, source, created_at")
        .eq("event_id", eventId)
        .order("entity_type")
        .order("entity_name");
    if (error)
        throw error;
    return data ?? [];
}
//# sourceMappingURL=saveEventEntities.js.map