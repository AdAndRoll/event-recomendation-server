"use strict";
/// <reference path="../types/express.d.ts" />
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const supabase_1 = require("../db/supabase");
const auth_1 = require("../middlewares/auth");
const userEntityPreferencesService_1 = require("../services/userEntityPreferencesService");
const recommendationScoringService_1 = require("../services/recommendationScoringService");
const router = (0, express_1.Router)();
function getErrorMessage(err) {
    if (err instanceof Error)
        return err.message;
    if (typeof err === "object" && err !== null && "message" in err) {
        return String(err.message);
    }
    return String(err);
}
/**
 * POST /interactions
 * body: { event_id, action_type }
 *
 * action_type:
 *  - view
 *  - click
 *  - like
 *  - dislike
 *  - bookmark
 */
router.post("/", auth_1.authMiddleware, async (req, res) => {
    try {
        const userId = req.user?.id;
        if (!userId) {
            return res.status(401).json({ error: "Unauthorized" });
        }
        const { event_id, action_type } = req.body;
        if (!event_id || !action_type) {
            return res.status(400).json({ error: "Missing fields" });
        }
        /* 1️⃣ Сохраняем interaction */
        const { error: interactionError } = await supabase_1.supabase
            .from("interactions")
            .insert({
            user_id: userId,
            event_id,
            action_type,
        });
        if (interactionError) {
            // Проверяем, если это дубликат
            if (interactionError.code === '23505') { // unique_violation
                return res.json({ message: "Interaction already exists" });
            }
            throw interactionError;
        }
        /* 2️⃣ Получаем категорию и цену события */
        const { data: event, error: eventError } = await supabase_1.supabase
            .from("events")
            .select("category, price_min")
            .eq("id", event_id)
            .single();
        if (eventError || !event?.category) {
            // interaction сохранили — это главное
            return res.json({
                message: "Interaction saved (no category for preferences)",
            });
        }
        const category = event.category;
        /* 3️⃣ Определяем вес действия */
        const delta = (0, userEntityPreferencesService_1.getActionWeight)(action_type);
        if (delta === 0) {
            return res.json({ message: "Interaction saved" });
        }
        /* 4️⃣ Получаем текущее предпочтение */
        const { data: pref, error: prefError } = await supabase_1.supabase
            .from("user_preferences")
            .select("id, weight")
            .eq("user_id", userId)
            .eq("category", category)
            .maybeSingle();
        if (prefError)
            throw prefError;
        if (!pref) {
            /* 5️⃣ Создаём новое предпочтение */
            const { error: insertPrefError } = await supabase_1.supabase.from("user_preferences").insert({
                user_id: userId,
                category,
                weight: delta, // Разрешаем отрицательные веса
            });
            if (insertPrefError)
                throw insertPrefError;
        }
        else {
            /* 6️⃣ Обновляем вес */
            const newWeight = pref.weight + delta; // Разрешаем отрицательные
            const { error: updatePrefError } = await supabase_1.supabase
                .from("user_preferences")
                .update({
                weight: newWeight,
                updated_at: new Date().toISOString(),
            })
                .eq("id", pref.id);
            if (updatePrefError)
                throw updatePrefError;
        }
        /* 7️⃣ Обновляем price_penalty на основе взаимодействия с платными событиями */
        if (event?.price_min !== null && event.price_min > 0) {
            const { data: user, error: userError } = await supabase_1.supabase
                .from("users")
                .select("price_penalty")
                .eq("id", userId)
                .single();
            if (user && !userError) {
                let penalty = user.price_penalty ?? 0.5;
                if (action_type === 'like') {
                    penalty = Math.max(0, penalty - 0.1); // Уменьшаем штраф
                }
                else if (action_type === 'dislike') {
                    penalty = Math.min(0.5, penalty + 0.1); // Увеличиваем штраф
                }
                await supabase_1.supabase
                    .from("users")
                    .update({ price_penalty: penalty })
                    .eq("id", userId);
            }
        }
        const entityPreferenceUpdates = await (0, userEntityPreferencesService_1.updateUserEntityPreferences)(userId, event_id, action_type);
        const { data: userProfile, error: profileError } = await supabase_1.supabase
            .from("users")
            .select("interests")
            .eq("id", userId)
            .maybeSingle();
        if (profileError)
            throw profileError;
        const userProfileEmbedding = await (0, recommendationScoringService_1.refreshAndSaveUserProfileEmbedding)(userId, userProfile?.interests);
        res.json({
            message: "Interaction and preferences updated",
            entityPreferencesUpdated: entityPreferenceUpdates.length,
            entityPreferenceUpdates,
            userProfileEmbeddingSource: userProfileEmbedding.source,
        });
    }
    catch (err) {
        console.error("❌ Interaction failed:", err);
        res.status(500).json({
            error: "Failed to save interaction",
            details: getErrorMessage(err),
        });
    }
});
router.get("/entity-preferences", auth_1.authMiddleware, async (req, res) => {
    try {
        const userId = req.user?.id;
        if (!userId) {
            return res.status(401).json({ error: "Unauthorized" });
        }
        const preferences = await (0, userEntityPreferencesService_1.getUserEntityPreferences)(userId);
        res.json({ count: preferences.length, preferences });
    }
    catch (err) {
        console.error("❌ Get entity preferences failed:", err);
        res.status(500).json({ error: "Failed to get entity preferences" });
    }
});
exports.default = router;
//# sourceMappingURL=interactions.js.map