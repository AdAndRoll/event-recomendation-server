/// <reference path="../types/express.d.ts" />

import { Router } from "express";
import { supabase } from "../db/supabase";
import { authMiddleware } from "../middlewares/auth";

const router = Router();

/**
 * POST /users/profile
 * body: { display_name?, city?, interests? }
 */
router.post("/profile", authMiddleware, async (req, res) => {
  try {

    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ error: "Unauthorized" });
    }
    const { display_name, city, interests } = req.body;

    const { error } = await supabase.from("users").upsert({
      id: userId,
      display_name: display_name ?? null,
      city: city ?? null,
      interests: Array.isArray(interests) ? interests : [],
    });

    if (error) throw error;

    res.json({ message: "Profile saved" });
  } catch (err) {
    console.error("❌ Profile save failed:", err);
    res.status(500).json({ error: "Failed to save profile" });
  }
});


export default router;
