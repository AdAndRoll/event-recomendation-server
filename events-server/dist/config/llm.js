"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.scoringConfig = exports.llmConfig = void 0;
const dotenv_1 = __importDefault(require("dotenv"));
dotenv_1.default.config();
exports.llmConfig = {
    ollamaBaseUrl: process.env.OLLAMA_BASE_URL ?? "http://localhost:11434",
    ollamaModel: process.env.OLLAMA_MODEL ?? "qwen2.5:3b",
    entityExtractionEnabled: process.env.ENTITY_EXTRACTION_ENABLED !== "false",
    embeddingModel: process.env.EMBEDDING_MODEL ?? "Xenova/multilingual-e5-small",
    /** Пауза между запросами к Ollama (мс), чтобы не перегружать GPU */
    ollamaRequestDelayMs: parseInt(process.env.OLLAMA_REQUEST_DELAY_MS ?? "200", 10),
};
const VALID_NORM_MODES = ["none", "minmax", "zscore"];
function parseNormMode(raw) {
    return VALID_NORM_MODES.includes(raw ?? "")
        ? raw
        : "zscore";
}
function parseFloatEnv(raw, fallback) {
    const value = Number.parseFloat(raw ?? "");
    return Number.isFinite(value) ? value : fallback;
}
/**
 * Скоринг рекомендаций: режим нормировки LLM-компонент и их веса.
 * Значения по умолчанию подобраны офлайн-экспериментом (см. EXPERIMENT_RESULTS.md §11).
 */
exports.scoringConfig = {
    normMode: parseNormMode(process.env.SCORING_NORM_MODE),
    wEntity: parseFloatEnv(process.env.SCORING_W_ENTITY, 1.5),
    wSem: parseFloatEnv(process.env.SCORING_W_SEM, 6.0),
};
//# sourceMappingURL=llm.js.map