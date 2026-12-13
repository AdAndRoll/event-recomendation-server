import { Router } from "express";
import { fetchAndSaveKudaGoEvents } from "../services/kudagoService";
import { checkOllamaHealth } from "../services/ollamaService";
import { extractStructuredEntitiesFromText } from "../services/entityExtractionService";
import { getEventEntities } from "../services/saveEventEntities";
import {
  processEventEntitiesForEvent,
  processEventsWithoutEntities,
} from "../services/processEventEntities";
import { embedPassage, getEmbeddingHealth } from "../services/embeddingService";
import {
  processEmbeddingForEvent,
  processEventsWithoutEmbeddings,
} from "../services/processEventEmbeddings";
import { getEventEmbeddingMeta } from "../services/saveEventEmbeddings";
import {
  MAX_LABEL_CANDIDATES,
  normalizeSimilarityLabel,
  rankSimilarLabels,
} from "../services/labelSimilarityService";
import { supabase } from "../db/supabase";

const router = Router();

router.get("/sync", async (req, res) => {
  try {
    const pageSize = parseInt(req.query.pageSize as string) || 20;
    const maxPages = parseInt(req.query.maxPages as string) || 5;
    const citySlug = req.query.city as string | undefined;

    const events = await fetchAndSaveKudaGoEvents(pageSize, maxPages, citySlug);

    if (!events || events.length === 0) {
      return res.status(404).json({ message: "No events found to sync" });
    }

    res.json({ message: "Events synced successfully", count: events.length });
  } catch (err) {
    console.error("❌ Error syncing events:", err);
    res.status(500).json({ error: "Failed to sync events" });
  }
});

/** Проверка Ollama и наличия модели */
router.get("/llm/health", async (_req, res) => {
  const health = await checkOllamaHealth();
  res.status(health.ok ? 200 : 503).json(health);
});

/** Тест извлечения сущностей без БД */
router.post("/llm/extract", async (req, res) => {
  try {
    const { title, description } = req.body as {
      title?: string;
      description?: string;
    };

    if (!title) {
      return res.status(400).json({ error: "Missing title" });
    }

    const entities = await extractStructuredEntitiesFromText(title, description ?? "");
    res.json({ title, entities });
  } catch (err) {
    console.error("❌ LLM extract failed:", err);
    res.status(500).json({ error: "Failed to extract entities" });
  }
});

/** Пакетная обработка событий без сущностей в БД */
router.post("/llm/process", async (req, res) => {
  try {
    const limit = parseInt((req.query.limit as string) ?? "5", 10);
    const city = req.query.city as string | undefined;

    const result = await processEventsWithoutEntities(limit, city);
    res.json(result);
  } catch (err) {
    console.error("❌ LLM process failed:", err);
    res.status(500).json({ error: "Failed to process event entities" });
  }
});

/** Проверка локальной embedding-модели */
router.get("/llm/embedding/health", async (_req, res) => {
  const health = await getEmbeddingHealth();
  res.status(health.ok ? 200 : 503).json(health);
});

router.post("/llm/labels/similarity", async (req, res) => {
  const label = normalizeSimilarityLabel(req.body?.label);
  const input: unknown = req.body?.candidates;
  if (!label || !Array.isArray(input) || !input.length || input.length > MAX_LABEL_CANDIDATES) {
    return res.status(400).json({ error: "Expected label and 1–20 candidates" });
  }
  const candidates = input.map(normalizeSimilarityLabel);
  if (!candidates.every((candidate) => candidate !== null)) {
    return res.status(400).json({ error: "Labels must be non-empty strings of up to 100 characters" });
  }
  try {
    res.json(await rankSimilarLabels(label, candidates));
  } catch (error) {
    console.error("Label similarity failed:", error);
    res.status(500).json({ error: "Failed to compare labels" });
  }
});

/** Тест эмбеддинга без БД */
router.post("/llm/embed", async (req, res) => {
  try {
    const { text } = req.body as { text?: string };

    if (!text) {
      return res.status(400).json({ error: "Missing text" });
    }

    const embedding = await embedPassage(text);
    res.json({
      model: "Xenova/multilingual-e5-small",
      dimensions: embedding.length,
      preview: embedding.slice(0, 8),
    });
  } catch (err) {
    console.error("❌ Embedding failed:", err);
    res.status(500).json({ error: "Failed to create embedding" });
  }
});

/** Пакетная обработка событий без эмбеддингов */
router.post("/llm/embed/process", async (req, res) => {
  try {
    const limit = parseInt((req.query.limit as string) ?? "5", 10);
    const city = req.query.city as string | undefined;

    const result = await processEventsWithoutEmbeddings(limit, city);
    res.json(result);
  } catch (err) {
    console.error("❌ Embedding process failed:", err);
    res.status(500).json({ error: "Failed to process event embeddings" });
  }
});

/** Извлечение и сохранение сущностей для одного события */
router.post("/:eventId/entities/extract", async (req, res) => {
  try {
    const { eventId } = req.params;

    const { data: event, error } = await supabase
      .from("events")
      .select("id, title, description")
      .eq("id", eventId)
      .single();

    if (error || !event) {
      return res.status(404).json({ error: "Event not found" });
    }

    const result = await processEventEntitiesForEvent(
      event.id,
      event.title ?? "",
      event.description
    );

    res.json({
      eventId: event.id,
      title: event.title,
      ...result,
    });
  } catch (err) {
    console.error("❌ Single event extract failed:", err);
    res.status(500).json({ error: "Failed to extract entities for event" });
  }
});

/** Создать/обновить эмбеддинг для одного события */
router.post("/:eventId/embedding/create", async (req, res) => {
  try {
    const { eventId } = req.params;
    const result = await processEmbeddingForEvent(eventId);
    res.json({ eventId, ...result });
  } catch (err) {
    console.error("❌ Single event embedding failed:", err);
    res.status(500).json({ error: "Failed to create event embedding" });
  }
});

/** Получить метаданные сохранённого эмбеддинга события */
router.get("/:eventId/embedding", async (req, res) => {
  try {
    const { eventId } = req.params;
    const embedding = await getEventEmbeddingMeta(eventId);
    res.json({ eventId, embedding });
  } catch (err) {
    console.error("❌ Get embedding failed:", err);
    res.status(500).json({ error: "Failed to get event embedding" });
  }
});

/** Получить сохранённые сущности события */
router.get("/:eventId/entities", async (req, res) => {
  try {
    const { eventId } = req.params;
    const entities = await getEventEntities(eventId);
    res.json({ eventId, count: entities.length, entities });
  } catch (err) {
    console.error("❌ Get entities failed:", err);
    res.status(500).json({ error: "Failed to get event entities" });
  }
});

export default router;
