"use strict";
/// <reference path="../types/express.d.ts" />
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const supabase_1 = require("../db/supabase");
const auth_1 = require("../middlewares/auth");
const router = (0, express_1.Router)();
/**
 * POST /location
 * body: { lat, lon }
 */
router.post("/", auth_1.authMiddleware, async (req, res) => {
    try {
        const { lat, lon } = req.body;
        const userId = req.user?.id;
        if (!userId) {
            return res.status(401).json({ error: "Unauthorized" });
        }
        if (lat == null || lon == null) {
            return res.status(400).json({ error: "Missing lat/lon" });
        }
        const { error } = await supabase_1.supabase.from("user_locations").insert({
            user_id: userId,
            lat,
            lon,
        });
        if (error)
            throw error;
        res.json({ message: "Location saved" });
    }
    catch (err) {
        console.error("❌ Failed to save location:", err);
        res.status(500).json({ error: "Failed to save location" });
    }
});
exports.default = router;
//# sourceMappingURL=location.js.map