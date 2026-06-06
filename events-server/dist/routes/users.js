"use strict";
/// <reference path="../types/express.d.ts" />
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const supabase_1 = require("../db/supabase");
const auth_1 = require("../middlewares/auth");
const recommendationScoringService_1 = require("../services/recommendationScoringService");
const saveEventEmbeddings_1 = require("../services/saveEventEmbeddings");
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
 * POST /users/profile
 * body: { display_name?, city?, interests? }
 */
router.post("/profile", auth_1.authMiddleware, async (req, res) => {
    try {
        const userId = req.user?.id;
        if (!userId) {
            return res.status(401).json({ error: "Unauthorized" });
        }
        const { display_name, city, interests } = req.body;
        const { error } = await supabase_1.supabase.from("users").upsert({
            id: userId,
            display_name: display_name ?? null,
            city: city ?? null,
            interests: Array.isArray(interests) ? interests : [],
        });
        if (error)
            throw error;
        const profileEmbedding = await (0, recommendationScoringService_1.refreshAndSaveUserProfileEmbedding)(userId, Array.isArray(interests) ? interests : []);
        res.json({
            message: "Profile saved",
            userProfileEmbeddingSource: profileEmbedding.source,
        });
    }
    catch (err) {
        console.error("❌ Profile save failed:", err);
        res.status(500).json({
            error: "Failed to save profile",
            details: getErrorMessage(err),
        });
    }
});
router.post("/embedding/refresh", auth_1.authMiddleware, async (req, res) => {
    try {
        const userId = req.user?.id;
        if (!userId) {
            return res.status(401).json({ error: "Unauthorized" });
        }
        const { data: user, error } = await supabase_1.supabase
            .from("users")
            .select("interests")
            .eq("id", userId)
            .maybeSingle();
        if (error)
            throw error;
        const result = await (0, recommendationScoringService_1.refreshAndSaveUserProfileEmbedding)(userId, user?.interests);
        res.json(result);
    }
    catch (err) {
        console.error("❌ Profile embedding refresh failed:", err);
        res.status(500).json({
            error: "Failed to refresh profile embedding",
            details: getErrorMessage(err),
        });
    }
});
router.get("/embedding", auth_1.authMiddleware, async (req, res) => {
    try {
        const userId = req.user?.id;
        if (!userId) {
            return res.status(401).json({ error: "Unauthorized" });
        }
        const embedding = await (0, saveEventEmbeddings_1.getUserEmbeddingMeta)(userId);
        res.json({ embedding });
    }
    catch (err) {
        console.error("❌ Get profile embedding failed:", err);
        res.status(500).json({
            error: "Failed to get profile embedding",
            details: getErrorMessage(err),
        });
    }
});
exports.default = router;
//# sourceMappingURL=users.js.map