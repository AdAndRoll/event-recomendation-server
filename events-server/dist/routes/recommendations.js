"use strict";
/// <reference path="../types/express.d.ts" />
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const supabase_1 = require("../db/supabase");
const auth_1 = require("../middlewares/auth");
const recommendationScoringService_1 = require("../services/recommendationScoringService");
const router = (0, express_1.Router)();
/**
 * GET /recommendations
 * Query params: limit (default 10), city (optional filter)
 * Returns recommended events for the authenticated user
 */
router.get("/", auth_1.authMiddleware, async (req, res) => {
    try {
        const userId = req.user?.id;
        if (!userId) {
            return res.status(401).json({ error: "Unauthorized" });
        }
        const limit = parseInt(req.query.limit) || 10;
        const cityFilter = req.query.city;
        const debug = req.query.debug === "true";
        // 1. Получаем предпочтения пользователя
        const { data: preferences, error: prefError } = await supabase_1.supabase
            .from("user_preferences")
            .select("category, weight")
            .eq("user_id", userId);
        if (prefError)
            throw prefError;
        // 2. Получаем профиль пользователя (интересы, город, price_penalty)
        const { data: user, error: userError } = await supabase_1.supabase
            .from("users")
            .select("city, interests, price_penalty")
            .eq("id", userId)
            .maybeSingle();
        if (userError)
            throw userError;
        // Маппинг полного названия города в slug
        const citySlugMap = {
            "Moscow": "msk",
            "Saint Petersburg": "spb",
            "Nizhny Novgorod": "nnovgorod",
            "Ekaterinburg": "ekb",
            "Kazan": "kzn",
            "Novosibirsk": "nsk",
            "Yekaterinburg": "ekb", // вариант
            // добавь больше по необходимости
        };
        const userCitySlug = user?.city ? citySlugMap[user.city] : null;
        // 3. Получаем последнюю локацию пользователя
        const { data: location, error: locError } = await supabase_1.supabase
            .from("user_locations")
            .select("lat, lon")
            .eq("user_id", userId)
            .order("recorded_at", { ascending: false })
            .limit(1)
            .single();
        if (locError && locError.code !== 'PGRST116')
            throw locError; // PGRST116 = no rows
        // 4. Получаем все события (фильтруем по городу и дате)
        let eventsQuery = supabase_1.supabase
            .from("events")
            .select("*")
            .order("start_date", { ascending: true });
        // Фильтр по городу: приоритет query param, иначе город пользователя
        const filterCity = cityFilter || userCitySlug;
        if (filterCity) {
            eventsQuery = eventsQuery.eq("city", filterCity);
        }
        const { data: events, error: eventsError } = await eventsQuery;
        if (eventsError)
            throw eventsError;
        if (!events || events.length === 0) {
            return res.json({ recommendations: [] });
        }
        // 5. Получаем популярность событий (количество взаимодействий)
        const { data: interactions, error: intError } = await supabase_1.supabase
            .from("interactions")
            .select("event_id, action_type");
        if (intError)
            throw intError;
        const popularityMap = {};
        const weights = { view: 0.2, click: 0.5, bookmark: 1, like: 2, dislike: -1 };
        interactions?.forEach(int => {
            const weight = weights[int.action_type] || 0;
            popularityMap[int.event_id] = (popularityMap[int.event_id] || 0) + weight;
        });
        // 6. Получаем взаимодействия пользователя
        const { data: userInts, error: uiError } = await supabase_1.supabase
            .from("interactions")
            .select("event_id, action_type")
            .eq("user_id", userId);
        if (uiError)
            throw uiError;
        const userInteractions = userInts || [];
        // 6a. LLM-факторы: веса сущностей, сущности и эмбеддинги событий
        const candidateEventIds = events.map((e) => e.id);
        const [userEntityWeights, eventEntitiesMap, eventEmbeddingsMap, userProfile] = await Promise.all([
            (0, recommendationScoringService_1.loadUserEntityWeights)(userId),
            (0, recommendationScoringService_1.loadEventEntitiesMap)(candidateEventIds),
            (0, recommendationScoringService_1.loadEventEmbeddingsMap)(candidateEventIds),
            (0, recommendationScoringService_1.getOrCreateUserProfileEmbedding)(userId, userInteractions, user?.interests),
        ]);
        // Проход 1: считаем base-скоринг и сырые LLM-компоненты (S_entity, cos) по каждому событию.
        // LLM-компоненты нормируются по множеству кандидатов (см. EXPERIMENT_RESULTS.md §11),
        // поэтому итоговый score считается во втором проходе.
        const scored = events.map(event => {
            let base = 0;
            // Category preference bonus
            const pref = preferences?.find(p => p.category === event.category);
            if (pref) {
                if (pref.weight > 0) {
                    base += pref.weight * 2; // Бонус за положительные предпочтения
                }
                else {
                    base -= 5; // Штраф за отрицательные предпочтения (дизлайк)
                    if (Math.random() < 0.1) { // 10% шанс показать дизлайкнутую категорию
                        base += 8;
                    }
                }
            }
            else {
                base += 0.5; // Маленький бонус для новых категорий
            }
            // Content-based: интересы (простой текстовый поиск) — baseline S_int
            const interests = user?.interests || [];
            const eventText = `${event.title} ${event.description}`.toLowerCase();
            const matchingInterests = interests.filter((interest) => eventText.includes(interest.toLowerCase()));
            const interestScore = matchingInterests.length * 1.5;
            base += interestScore;
            // City-based: бонус за совпадение города
            if (user?.city && event.city) {
                if (user.city.toLowerCase() === event.city.toLowerCase()) {
                    base += 1; // Полное совпадение
                }
                else if ((user.city.toLowerCase().includes('moscow') || user.city.toLowerCase().includes('москва')) && event.city === 'spb') {
                    base += 0.5; // Близкие города (Москва и СПб)
                }
            }
            // Location-based: расстояние (если есть локация)
            if (location && event.location_lat && event.location_lon) {
                const distance = getDistance(location.lat, location.lon, event.location_lat, event.location_lon);
                if (distance < 10)
                    base += 2; // Бонус за близость (<10 км)
                else if (distance < 50)
                    base += 1;
            }
            // Popularity-based: для холодного старта
            const popularityScore = (popularityMap[event.id] || 0) * 0.5;
            base += popularityScore;
            // Time-based: бонус за актуальность (ближайшие события, но не сегодня)
            const daysUntilStart = (new Date(event.start_date).getTime() - Date.now()) / (1000 * 60 * 60 * 24);
            if (daysUntilStart >= 1 && daysUntilStart < 2)
                base += 3; // Завтра
            else if (daysUntilStart < 7)
                base += 2; // Эта неделя
            else if (daysUntilStart < 30)
                base += 1; // Этот месяц
            // Price bonus: бонус за бесплатные, штраф за дорогие
            let priceBonus = 0;
            if (event.price_min === 0) {
                priceBonus += 1; // Бесплатно
            }
            else {
                priceBonus -= (user?.price_penalty ?? 0.5); // Штраф из профиля пользователя
            }
            base += priceBonus;
            // LLM S_entity (сырое): предпочтения по артистам/жанрам/темам
            const entityRaw = (0, recommendationScoringService_1.computeEntityScore)(eventEntitiesMap.get(event.id), userEntityWeights);
            // LLM S_sem (сырое): косинусная близость профиля и эмбеддинга события
            let cosRaw = 0;
            if (userProfile.embedding) {
                const eventEmbedding = eventEmbeddingsMap.get(event.id);
                if (eventEmbedding) {
                    cosRaw = (0, recommendationScoringService_1.cosineSimilarity)(userProfile.embedding, eventEmbedding);
                }
            }
            return {
                event,
                base,
                entityRaw,
                cosRaw,
                interestScore,
                popularityScore,
                priceBonus,
            };
        });
        // Проход 2: нормируем LLM-компоненты по кандидатам и собираем итоговый score
        // score = base + w_entity · norm(S_entity) + w_sem · norm(cos)
        const entityNorm = (0, recommendationScoringService_1.normalizeScores)(scored.map(s => s.entityRaw), recommendationScoringService_1.SCORING_NORM_MODE);
        const cosNorm = (0, recommendationScoringService_1.normalizeScores)(scored.map(s => s.cosRaw), recommendationScoringService_1.SCORING_NORM_MODE);
        const recommendations = scored.map((s, index) => {
            const entityScore = recommendationScoringService_1.SCORING_WEIGHTS.wEntity * entityNorm[index];
            const semanticScore = recommendationScoringService_1.SCORING_WEIGHTS.wSem * cosNorm[index];
            const score = s.base + entityScore + semanticScore;
            if (debug) {
                return {
                    ...s.event,
                    score,
                    scoreBreakdown: {
                        base: s.base,
                        interest: s.interestScore,
                        entity: entityScore,
                        entityRaw: s.entityRaw,
                        semantic: semanticScore,
                        cosRaw: s.cosRaw,
                        popularity: s.popularityScore,
                        price: s.priceBonus,
                    },
                };
            }
            return { ...s.event, score };
        });
        // 7. Сначала сортируем по score, затем добавляем небольшое разнообразие
        const sortedRecommendations = [...recommendations].sort((a, b) => b.score - a.score);
        const top = sortedRecommendations.slice(0, 8);
        const otherCategories = ['tour', 'theater', 'party', 'festival', 'movie', 'sport'];
        const diverse = sortedRecommendations.filter(e => otherCategories.includes(e.category) && !top.some(t => t.id === e.id)).slice(0, 2);
        const finalRecommendations = [...top, ...diverse].sort((a, b) => b.score - a.score).slice(0, limit);
        res.json({
            recommendations: finalRecommendations,
            ...(debug
                ? {
                    candidateStats: {
                        total: events.length,
                        withEntities: eventEntitiesMap.size,
                        withEmbeddings: eventEmbeddingsMap.size,
                        hasUserProfileEmbedding: Boolean(userProfile.embedding),
                        userProfileSource: userProfile.source,
                        scoring: {
                            normMode: recommendationScoringService_1.SCORING_NORM_MODE,
                            wEntity: recommendationScoringService_1.SCORING_WEIGHTS.wEntity,
                            wSem: recommendationScoringService_1.SCORING_WEIGHTS.wSem,
                        },
                    },
                }
                : {}),
        });
    }
    catch (err) {
        console.error("❌ Recommendations failed:", err);
        res.status(500).json({ error: "Failed to get recommendations" });
    }
});
// Функция для расчета расстояния (Haversine formula)
function getDistance(lat1, lon1, lat2, lon2) {
    const R = 6371; // Радиус Земли в км
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
            Math.sin(dLon / 2) * Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
}
exports.default = router;
//# sourceMappingURL=recommendations.js.map