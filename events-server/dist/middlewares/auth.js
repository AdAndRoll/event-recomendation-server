"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.authMiddleware = authMiddleware;
const supabase_1 = require("../db/supabase");
async function authMiddleware(req, res, next) {
    try {
        const authHeader = req.headers.authorization;
        if (!authHeader) {
            return res.status(401).json({ error: "Missing Authorization header" });
        }
        const token = authHeader.replace("Bearer ", "");
        const { data, error } = await supabase_1.supabase.auth.getUser(token);
        if (error || !data?.user) {
            return res.status(401).json({ error: "Invalid token" });
        }
        // ✅ теперь TS знает про req.user
        req.user = data.user;
        next();
    }
    catch (err) {
        console.error("❌ Auth middleware error:", err);
        res.status(401).json({ error: "Unauthorized" });
    }
}
//# sourceMappingURL=auth.js.map