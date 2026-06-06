/// <reference path="../types/express.d.ts" />

import { Router } from "express";
import { supabase } from "../db/supabase";
import { authMiddleware } from "../middlewares/auth";
import { refreshAndSaveUserProfileEmbedding } from "../services/recommendationScoringService";
import { getUserEmbeddingMeta } from "../services/saveEventEmbeddings";

const router = Router();

function getErrorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === "object" && err !== null && "message" in err) {
    return String((err as { message: unknown }).message);
  }
  return String(err);
}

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

    const profileEmbedding = await refreshAndSaveUserProfileEmbedding(
      userId,
      Array.isArray(interests) ? interests : []
    );

    res.json({
      message: "Profile saved",
      userProfileEmbeddingSource: profileEmbedding.source,
    });
  } catch (err) {
    console.error("❌ Profile save failed:", err);
    res.status(500).json({
      error: "Failed to save profile",
      details: getErrorMessage(err),
    });
  }
});

router.post("/embedding/refresh", authMiddleware, async (req, res) => {
  try {
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ error: "Unauthorized" });
    }

    const { data: user, error } = await supabase
      .from("users")
      .select("interests")
      .eq("id", userId)
      .maybeSingle();

    if (error) throw error;

    const result = await refreshAndSaveUserProfileEmbedding(
      userId,
      user?.interests
    );

    res.json(result);
  } catch (err) {
    console.error("❌ Profile embedding refresh failed:", err);
    res.status(500).json({
      error: "Failed to refresh profile embedding",
      details: getErrorMessage(err),
    });
  }
});

router.get("/embedding", authMiddleware, async (req, res) => {
  try {
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ error: "Unauthorized" });
    }

    const embedding = await getUserEmbeddingMeta(userId);
    res.json({ embedding });
  } catch (err) {
    console.error("❌ Get profile embedding failed:", err);
    res.status(500).json({
      error: "Failed to get profile embedding",
      details: getErrorMessage(err),
    });
  }
});


export default router;
