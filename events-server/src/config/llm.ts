import dotenv from "dotenv";
dotenv.config();

export const llmConfig = {
  ollamaBaseUrl: process.env.OLLAMA_BASE_URL ?? "http://localhost:11434",
  ollamaModel: process.env.OLLAMA_MODEL ?? "qwen2.5:3b",
  entityExtractionEnabled: process.env.ENTITY_EXTRACTION_ENABLED !== "false",
  entityExtractionVariant: process.env.ENTITY_EXTRACTION_VARIANT === "grounded"
    ? "grounded" as const
    : "baseline" as const,
  embeddingModel:
    process.env.EMBEDDING_MODEL ?? "Xenova/multilingual-e5-small",
  /** Пауза между запросами к Ollama (мс), чтобы не перегружать GPU */
  ollamaRequestDelayMs: parseInt(
    process.env.OLLAMA_REQUEST_DELAY_MS ?? "200",
    10
  ),
};

const VALID_NORM_MODES = ["none", "minmax", "zscore"] as const;
export type NormMode = (typeof VALID_NORM_MODES)[number];

function parseNormMode(raw: string | undefined): NormMode {
  return (VALID_NORM_MODES as readonly string[]).includes(raw ?? "")
    ? (raw as NormMode)
    : "zscore";
}

function parseFloatEnv(raw: string | undefined, fallback: number): number {
  const value = Number.parseFloat(raw ?? "");
  return Number.isFinite(value) ? value : fallback;
}

/**
 * Скоринг рекомендаций: режим нормировки LLM-компонент и их веса.
 * Значения по умолчанию подобраны офлайн-экспериментом (см. EXPERIMENT_RESULTS.md §11).
 */
export const scoringConfig = {
  normMode: parseNormMode(process.env.SCORING_NORM_MODE),
  wEntity: parseFloatEnv(process.env.SCORING_W_ENTITY, 1.5),
  wSem: parseFloatEnv(process.env.SCORING_W_SEM, 6.0),
};
