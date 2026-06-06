"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.buildEventEmbeddingText = buildEventEmbeddingText;
exports.embedPassage = embedPassage;
exports.embedQuery = embedQuery;
exports.getEmbeddingHealth = getEmbeddingHealth;
const transformers_1 = require("@xenova/transformers");
const llm_1 = require("../config/llm");
const textPreprocessing_1 = require("./textPreprocessing");
let extractorPromise = null;
async function getExtractor() {
    if (!extractorPromise) {
        extractorPromise = (0, transformers_1.pipeline)("feature-extraction", llm_1.llmConfig.embeddingModel);
    }
    return extractorPromise;
}
function buildEventEmbeddingText(input) {
    const parts = [
        input.title,
        (0, textPreprocessing_1.stripHtml)(input.description),
        input.category ? `Категория: ${input.category}` : null,
        input.venue ? `Место: ${input.venue}` : null,
        input.city ? `Город: ${input.city}` : null,
        input.entities?.length ? `Сущности: ${input.entities.join(", ")}` : null,
    ].filter((part) => Boolean(part && part.trim()));
    return (0, textPreprocessing_1.truncateForEmbedding)(parts.join(". "));
}
async function embedWithPrefix(prefix, text) {
    const extractor = await getExtractor();
    const normalizedText = `${prefix}: ${(0, textPreprocessing_1.truncateForEmbedding)((0, textPreprocessing_1.stripHtml)(text))}`;
    const output = (await extractor(normalizedText, {
        pooling: "mean",
        normalize: true,
    }));
    return Array.from(output.data);
}
async function embedPassage(text) {
    return embedWithPrefix("passage", text);
}
async function embedQuery(text) {
    return embedWithPrefix("query", text);
}
async function getEmbeddingHealth() {
    try {
        const embedding = await embedPassage("Тестовое мероприятие");
        return {
            ok: embedding.length === 384,
            model: llm_1.llmConfig.embeddingModel,
            dimensions: embedding.length,
        };
    }
    catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return {
            ok: false,
            model: llm_1.llmConfig.embeddingModel,
            error: message,
        };
    }
}
//# sourceMappingURL=embeddingService.js.map