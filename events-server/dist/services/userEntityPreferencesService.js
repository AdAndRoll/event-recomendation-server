"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getActionWeight = getActionWeight;
exports.updateUserEntityPreferences = updateUserEntityPreferences;
exports.getUserEntityPreferences = getUserEntityPreferences;
const supabase_1 = require("../db/supabase");
const saveEventEntities_1 = require("./saveEventEntities");
const ACTION_WEIGHTS = {
    view: 0.1,
    click: 0.2,
    bookmark: 0.5,
    like: 1,
    dislike: -1,
};
function getActionWeight(actionType) {
    return ACTION_WEIGHTS[actionType] ?? 0;
}
async function updateUserEntityPreferences(userId, eventId, actionType) {
    const delta = getActionWeight(actionType);
    if (delta === 0)
        return [];
    const eventEntities = await (0, saveEventEntities_1.getEventEntities)(eventId);
    if (eventEntities.length === 0)
        return [];
    const updates = [];
    for (const entity of eventEntities) {
        const { data: current, error: selectError } = await supabase_1.supabase
            .from("user_entity_preferences")
            .select("weight")
            .eq("user_id", userId)
            .eq("entity_name", entity.entity_name)
            .eq("entity_type", entity.entity_type)
            .maybeSingle();
        if (selectError)
            throw selectError;
        const oldWeight = current?.weight ?? 0;
        const effectiveDelta = delta * (entity.confidence ?? 1);
        const newWeight = oldWeight + effectiveDelta;
        const { error: upsertError } = await supabase_1.supabase
            .from("user_entity_preferences")
            .upsert({
            user_id: userId,
            entity_name: entity.entity_name,
            entity_type: entity.entity_type,
            weight: newWeight,
            updated_at: new Date().toISOString(),
        }, { onConflict: "user_id,entity_name,entity_type" });
        if (upsertError)
            throw upsertError;
        updates.push({
            entity_name: entity.entity_name,
            entity_type: entity.entity_type,
            oldWeight,
            newWeight,
            delta: effectiveDelta,
        });
    }
    return updates;
}
async function getUserEntityPreferences(userId) {
    const { data, error } = await supabase_1.supabase
        .from("user_entity_preferences")
        .select("entity_name, entity_type, weight, updated_at")
        .eq("user_id", userId)
        .order("weight", { ascending: false });
    if (error)
        throw error;
    return data ?? [];
}
//# sourceMappingURL=userEntityPreferencesService.js.map