import { llmConfig } from "../config/llm";
import { embedQuery } from "./embeddingService";
import { cosineSimilarity } from "./recommendationScoringService";

export const MAX_LABEL_LENGTH = 100;
export const MAX_LABEL_CANDIDATES = 20;

export function normalizeSimilarityLabel(value: unknown): string | null {
  if (typeof value !== "string" || value.length > MAX_LABEL_LENGTH) return null;
  return value.normalize("NFC").trim().toLowerCase().replace(/\s+/gu, " ") || null;
}

export async function rankSimilarLabels(label: string, candidates: string[]) {
  const query = await embedQuery(label);
  const matches = [];
  for (const candidate of new Set(candidates)) {
    const vector = candidate === label ? query : await embedQuery(candidate);
    const score = cosineSimilarity(query, vector);
    if (!Number.isFinite(score) || !query.length || query.length !== vector.length) {
      throw new Error("Invalid label embedding");
    }
    matches.push({ label: candidate, score: Math.max(-1, Math.min(1, score)) });
  }
  matches.sort((a, b) => b.score - a.score);
  return { label, model: llmConfig.embeddingModel, metric: "cosine", matches };
}
