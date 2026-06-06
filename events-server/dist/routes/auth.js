"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const supabase_1 = require("../db/supabase");
const router = (0, express_1.Router)();
const devLoginEnabled = process.env.ALLOW_DEV_LOGIN === "true";
/**
 * POST /auth/dev-token  (ТОЛЬКО для разработки)
 * body: { email }
 *
 * Генерирует пользовательский JWT без пароля через admin API.
 * Включается переменной окружения ALLOW_DEV_LOGIN=true.
 */
router.post("/dev-token", async (req, res) => {
    if (!devLoginEnabled) {
        return res.status(403).json({
            error: "Dev login disabled. Set ALLOW_DEV_LOGIN=true to enable.",
        });
    }
    try {
        const { email } = req.body;
        if (!email) {
            return res.status(400).json({ error: "Missing email" });
        }
        const { data: linkData, error: linkError } = await supabase_1.supabase.auth.admin.generateLink({
            type: "magiclink",
            email,
        });
        if (linkError || !linkData?.properties?.hashed_token) {
            return res.status(404).json({
                error: "Failed to generate link for user",
                details: linkError?.message,
            });
        }
        const { data: sessionData, error: verifyError } = await supabase_1.supabase.auth.verifyOtp({
            type: "email",
            token_hash: linkData.properties.hashed_token,
        });
        if (verifyError || !sessionData?.session) {
            return res.status(401).json({
                error: "Failed to create session",
                details: verifyError?.message,
            });
        }
        res.json({
            access_token: sessionData.session.access_token,
            expires_at: sessionData.session.expires_at,
            user_id: sessionData.user?.id,
            email: sessionData.user?.email,
        });
    }
    catch (err) {
        console.error("❌ Dev token failed:", err);
        res.status(500).json({ error: "Failed to issue dev token" });
    }
});
exports.default = router;
//# sourceMappingURL=auth.js.map