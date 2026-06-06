"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = require("express");
const kudagoService_1 = require("../services/kudagoService");
const ollamaService_1 = require("../services/ollamaService");
const entityExtractionService_1 = require("../services/entityExtractionService");
const saveEventEntities_1 = require("../services/saveEventEntities");
const processEventEntities_1 = require("../services/processEventEntities");
const embeddingService_1 = require("../services/embeddingService");
const processEventEmbeddings_1 = require("../services/processEventEmbeddings");
const saveEventEmbeddings_1 = require("../services/saveEventEmbeddings");
const supabase_1 = require("../db/supabase");
const router = (0, express_1.Router)();
router.get("/sync", async (req, res) => {
    try {
        const pageSize = parseInt(req.query.pageSize) || 20;
        const maxPages = parseInt(req.query.maxPages) || 5;
        const citySlug = req.query.city;
        const events = await (0, kudagoService_1.fetchAndSaveKudaGoEvents)(pageSize, maxPages, citySlug);
        if (!events || events.length === 0) {
            return res.status(404).json({ message: "No events found to sync" });
        }
        res.json({ message: "Events synced successfully", count: events.length });
    }
    catch (err) {
        console.error("❌ Error syncing events:", err);
        res.status(500).json({ error: "Failed to sync events" });
    }
});
/** Проверка Ollama и наличия модели */
router.get("/llm/health", async (_req, res) => {
    const health = await (0, ollamaService_1.checkOllamaHealth)();
    res.status(health.ok ? 200 : 503).json(health);
});
/** Тест извлечения сущностей без БД */
router.post("/llm/extract", async (req, res) => {
    try {
        const { title, description } = req.body;
        if (!title) {
            return res.status(400).json({ error: "Missing title" });
        }
        const entities = await (0, entityExtractionService_1.extractEntitiesFromText)(title, description ?? "");
        res.json({ title, entities });
    }
    catch (err) {
        console.error("❌ LLM extract failed:", err);
        res.status(500).json({ error: "Failed to extract entities" });
    }
});
/** Пакетная обработка событий без сущностей в БД */
router.post("/llm/process", async (req, res) => {
    try {
        const limit = parseInt(req.query.limit ?? "5", 10);
        const city = req.query.city;
        const result = await (0, processEventEntities_1.processEventsWithoutEntities)(limit, city);
        res.json(result);
    }
    catch (err) {
        console.error("❌ LLM process failed:", err);
        res.status(500).json({ error: "Failed to process event entities" });
    }
});
/** Проверка локальной embedding-модели */
router.get("/llm/embedding/health", async (_req, res) => {
    const health = await (0, embeddingService_1.getEmbeddingHealth)();
    res.status(health.ok ? 200 : 503).json(health);
});
/** Тест эмбеддинга без БД */
router.post("/llm/embed", async (req, res) => {
    try {
        const { text } = req.body;
        if (!text) {
            return res.status(400).json({ error: "Missing text" });
        }
        const embedding = await (0, embeddingService_1.embedPassage)(text);
        res.json({
            model: "Xenova/multilingual-e5-small",
            dimensions: embedding.length,
            preview: embedding.slice(0, 8),
        });
    }
    catch (err) {
        console.error("❌ Embedding failed:", err);
        res.status(500).json({ error: "Failed to create embedding" });
    }
});
/** Пакетная обработка событий без эмбеддингов */
router.post("/llm/embed/process", async (req, res) => {
    try {
        const limit = parseInt(req.query.limit ?? "5", 10);
        const city = req.query.city;
        const result = await (0, processEventEmbeddings_1.processEventsWithoutEmbeddings)(limit, city);
        res.json(result);
    }
    catch (err) {
        console.error("❌ Embedding process failed:", err);
        res.status(500).json({ error: "Failed to process event embeddings" });
    }
});
/** Извлечение и сохранение сущностей для одного события по UUID */
router.post("/:eventId/entities/extract", async (req, res) => {
    try {
        const { eventId } = req.params;
        const { data: event, error } = await supabase_1.supabase
            .from("events")
            .select("id, title, description")
            .eq("id", eventId)
            .single();
        if (error || !event) {
            return res.status(404).json({ error: "Event not found" });
        }
        const result = await (0, processEventEntities_1.processEventEntitiesForEvent)(event.id, event.title ?? "", event.description);
        res.json({
            eventId: event.id,
            title: event.title,
            ...result,
        });
    }
    catch (err) {
        console.error("❌ Single event extract failed:", err);
        res.status(500).json({ error: "Failed to extract entities for event" });
    }
});
/** Создать/обновить эмбеддинг для одного события */
router.post("/:eventId/embedding/create", async (req, res) => {
    try {
        const { eventId } = req.params;
        const result = await (0, processEventEmbeddings_1.processEmbeddingForEvent)(eventId);
        res.json({ eventId, ...result });
    }
    catch (err) {
        console.error("❌ Single event embedding failed:", err);
        res.status(500).json({ error: "Failed to create event embedding" });
    }
});
/** Получить метаданные сохранённого эмбеддинга события */
router.get("/:eventId/embedding", async (req, res) => {
    try {
        const { eventId } = req.params;
        const embedding = await (0, saveEventEmbeddings_1.getEventEmbeddingMeta)(eventId);
        res.json({ eventId, embedding });
    }
    catch (err) {
        console.error("❌ Get embedding failed:", err);
        res.status(500).json({ error: "Failed to get event embedding" });
    }
});
/** Получить сохранённые сущности события */
router.get("/:eventId/entities", async (req, res) => {
    try {
        const { eventId } = req.params;
        const entities = await (0, saveEventEntities_1.getEventEntities)(eventId);
        res.json({ eventId, count: entities.length, entities });
    }
    catch (err) {
        console.error("❌ Get entities failed:", err);
        res.status(500).json({ error: "Failed to get event entities" });
    }
});
exports.default = router;
//# sourceMappingURL=events.js.map