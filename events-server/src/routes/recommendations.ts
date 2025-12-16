/// <reference path="../types/express.d.ts" />

import { Router } from "express";
import { supabase } from "../db/supabase";
import { authMiddleware } from "../middlewares/auth";

const router = Router();

/**
 * GET /recommendations
 * Query params: limit (default 10), city (optional filter)
 * Returns recommended events for the authenticated user
 */
router.get("/", authMiddleware, async (req, res) => {
  try {
    const userId = req.user?.id;
    if (!userId) {
      return res.status(401).json({ error: "Unauthorized" });
    }

    const limit = parseInt(req.query.limit as string) || 10;
    const cityFilter = req.query.city as string;

    // 1. Получаем предпочтения пользователя
    const { data: preferences, error: prefError } = await supabase
      .from("user_preferences")
      .select("category, weight")
      .eq("user_id", userId);

    if (prefError) throw prefError;

    // 2. Получаем профиль пользователя (интересы, город, price_penalty)
    const { data: user, error: userError } = await supabase
      .from("users")
      .select("city, interests, price_penalty")
      .eq("id", userId)
      .single();

    if (userError) throw userError;

    // Маппинг полного названия города в slug
    const citySlugMap: { [key: string]: string } = {
      "Moscow": "msk",
      "Saint Petersburg": "spb",
      "Nizhny Novgorod": "nnovgorod",
      "Ekaterinburg": "ekb",
      "Kazan": "kzn",
      "Novosibirsk": "nsk",
      "Yekaterinburg": "ekb", // вариант
      // добавь больше по необходимости
    };

    const userCitySlug = user.city ? citySlugMap[user.city] : null;

    // 3. Получаем последнюю локацию пользователя
    const { data: location, error: locError } = await supabase
      .from("user_locations")
      .select("lat, lon")
      .eq("user_id", userId)
      .order("recorded_at", { ascending: false })
      .limit(1)
      .single();

    if (locError && locError.code !== 'PGRST116') throw locError; // PGRST116 = no rows

    // 4. Получаем все события (фильтруем по городу и дате)
    let eventsQuery = supabase
      .from("events")
      .select("*")
      .order("start_date", { ascending: true });

    // Фильтр по городу: приоритет query param, иначе город пользователя
    const filterCity = cityFilter || userCitySlug;
    if (filterCity) {
      eventsQuery = eventsQuery.eq("city", filterCity);
    }

    const { data: events, error: eventsError } = await eventsQuery;
    if (eventsError) throw eventsError;

    if (!events || events.length === 0) {
      return res.json({ recommendations: [] });
    }

    // 5. Получаем популярность событий (количество взаимодействий)
    const { data: interactions, error: intError } = await supabase
      .from("interactions")
      .select("event_id, action_type");

    if (intError) throw intError;

    const popularityMap: Record<string, number> = {};
    const weights: Record<string, number> = { view: 0.2, click: 0.5, bookmark: 1, like: 2, dislike: -1 };
    interactions?.forEach(int => {
      const weight = weights[int.action_type] || 0;
      popularityMap[int.event_id] = (popularityMap[int.event_id] || 0) + weight;
    });

    // 6. Получаем взаимодействия пользователя
    const { data: userInts, error: uiError } = await supabase
      .from("interactions")
      .select("event_id, action_type")
      .eq("user_id", userId);

    if (uiError) throw uiError;

    const userInteractions = userInts || [];

    // Категории, которые пользователь лайкнул
    const userLikedCategories = [...new Set(userInteractions.filter((int: any) => int.action_type === 'like').map((int: any) => {
      const event = events.find(e => e.id === int.event_id);
      return event?.category;
    }).filter(Boolean))];

    // Рассчитываем score для всех событий, с бонусом за лайкнутые категории
    const recommendations = events.map(event => {
      let score = 0;

      // Category preference bonus
      const pref = preferences?.find(p => p.category === event.category);
      if (pref) {
        if (pref.weight > 0) {
          score += pref.weight * 2; // Бонус за положительные предпочтения
        } else {
          score -= 5; // Штраф за отрицательные предпочтения (дизлайк)
          if (Math.random() < 0.1) { // 10% шанс показать дизлайкнутую категорию
            score += 8;
          }
        }
      } else {
        score += 0.5; // Маленький бонус для новых категорий
      }

      // Content-based: интересы (простой текстовый поиск)
      const interests: string[] = (user?.interests as string[]) || [];
      const eventText = `${event.title} ${event.description}`.toLowerCase();
      const matchingInterests = interests.filter((interest: string) =>
        eventText.includes(interest.toLowerCase())
      );
      score += matchingInterests.length * 1.5;

      // City-based: бонус за совпадение города
      if (user?.city && event.city) {
        if (user.city.toLowerCase() === event.city.toLowerCase()) {
          score += 1; // Полное совпадение
        } else if ((user.city.toLowerCase().includes('moscow') || user.city.toLowerCase().includes('москва')) && event.city === 'spb') {
          score += 0.5; // Близкие города (Москва и СПб)
        }
      }

      // Location-based: расстояние (если есть локация)
      if (location && event.location_lat && event.location_lon) {
        const distance = getDistance(location.lat, location.lon, event.location_lat, event.location_lon);
        if (distance < 10) score += 2; // Бонус за близость (<10 км)
        else if (distance < 50) score += 1;
      }

      // Popularity-based: для холодного старта
      score += (popularityMap[event.id] || 0) * 0.5;

      // Time-based: бонус за актуальность (ближайшие события, но не сегодня)
      const daysUntilStart = (new Date(event.start_date).getTime() - Date.now()) / (1000 * 60 * 60 * 24);
      if (daysUntilStart >= 1 && daysUntilStart < 2) score += 3; // Завтра
      else if (daysUntilStart < 7) score += 2; // Эта неделя
      else if (daysUntilStart < 30) score += 1; // Этот месяц

      // Price bonus: бонус за бесплатные, штраф за дорогие
      let priceBonus = 0;
      if (event.price_min === 0) {
        priceBonus += 1; // Бесплатно
      } else {
        priceBonus -= (user?.price_penalty ?? 0.5); // Штраф из профиля пользователя
      }
      score += priceBonus;

      return { ...event, score };
    });

    // 7. Добавляем разнообразие: топ 8 + 2 из других категорий
    const top = recommendations.slice(0, 8);
    const otherCategories = ['tour', 'theater', 'party', 'festival', 'movie', 'sport'];
    const diverse = recommendations.filter(e => otherCategories.includes(e.category) && !top.some(t => t.id === e.id)).slice(0, 2);
    const finalRecommendations = [...top, ...diverse].sort((a, b) => b.score - a.score).slice(0, limit);

    res.json({ recommendations: finalRecommendations });
  } catch (err) {
    console.error("❌ Recommendations failed:", err);
    res.status(500).json({ error: "Failed to get recommendations" });
  }
});

// Функция для расчета расстояния (Haversine formula)
function getDistance(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371; // Радиус Земли в км
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
            Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
            Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export default router;