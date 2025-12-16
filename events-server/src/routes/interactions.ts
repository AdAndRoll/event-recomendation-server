/// <reference path="../types/express.d.ts" />

import { Router } from "express";
import { supabase } from "../db/supabase";
import { authMiddleware } from "../middlewares/auth";

const router = Router();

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
router.post("/", authMiddleware, async (req, res) => {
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
    const { error: interactionError } = await supabase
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
    const { data: event, error: eventError } = await supabase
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
    const ACTION_WEIGHTS: Record<string, number> = {
      view: 0.1,
      click: 0.2,
      bookmark: 0.5,
      like: 1,
      dislike: -1,
    };

    const delta = ACTION_WEIGHTS[action_type] ?? 0;
    if (delta === 0) {
      return res.json({ message: "Interaction saved" });
    }

    /* 4️⃣ Получаем текущее предпочтение */
    const { data: pref } = await supabase
      .from("user_preferences")
      .select("id, weight")
      .eq("user_id", userId)
      .eq("category", category)
      .single();

    if (!pref) {
      /* 5️⃣ Создаём новое предпочтение */
      await supabase.from("user_preferences").insert({
        user_id: userId,
        category,
        weight: delta, // Разрешаем отрицательные веса
      });
    } else {
      /* 6️⃣ Обновляем вес */
      const newWeight = pref.weight + delta; // Разрешаем отрицательные

      await supabase
        .from("user_preferences")
        .update({
          weight: newWeight,
          updated_at: new Date().toISOString(),
        })
        .eq("id", pref.id);
    }

    /* 7️⃣ Обновляем price_penalty на основе взаимодействия с платными событиями */
    if (event?.price_min !== null && event.price_min > 0) {
      const { data: user, error: userError } = await supabase
        .from("users")
        .select("price_penalty")
        .eq("id", userId)
        .single();

      if (user && !userError) {
        let penalty = user.price_penalty ?? 0.5;
        if (action_type === 'like') {
          penalty = Math.max(0, penalty - 0.1); // Уменьшаем штраф
        } else if (action_type === 'dislike') {
          penalty = Math.min(0.5, penalty + 0.1); // Увеличиваем штраф
        }

        await supabase
          .from("users")
          .update({ price_penalty: penalty })
          .eq("id", userId);
      }
    }

    res.json({ message: "Interaction and preferences updated" });
  } catch (err) {
    console.error("❌ Interaction failed:", err);
    res.status(500).json({ error: "Failed to save interaction" });
  }
});

export default router;
