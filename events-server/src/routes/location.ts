/// <reference path="../types/express.d.ts" />

import { Router } from "express";
import { supabase } from "../db/supabase";
import { authMiddleware } from "../middlewares/auth";

const router = Router();

/**
 * POST /location
 * body: { lat, lon }
 */
router.post("/", authMiddleware, async (req, res) => {
  try {
    const { lat, lon } = req.body;

    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ error: "Unauthorized" });
    }

    if (lat == null || lon == null) {
      return res.status(400).json({ error: "Missing lat/lon" });
    }

    const { error } = await supabase.from("user_locations").insert({
      user_id: userId,
      lat,
      lon,
    });

    if (error) throw error;

    res.json({ message: "Location saved" });
  } catch (err) {
    console.error("❌ Failed to save location:", err);
    res.status(500).json({ error: "Failed to save location" });
  }
});

export default router;
