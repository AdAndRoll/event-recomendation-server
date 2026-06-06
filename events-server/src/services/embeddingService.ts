import { pipeline } from "@xenova/transformers";
import { llmConfig } from "../config/llm";
import { stripHtml, truncateForEmbedding } from "./textPreprocessing";

type FeatureExtractionPipeline = Awaited<ReturnType<typeof pipeline>>;

let extractorPromise: Promise<FeatureExtractionPipeline> | null = null;

async function getExtractor(): Promise<FeatureExtractionPipeline> {
  if (!extractorPromise) {
    extractorPromise = pipeline(
      "feature-extraction",
      llmConfig.embeddingModel
    );
  }

  return extractorPromise;
}

export function buildEventEmbeddingText(input: {
  title: string | null;
  description: string | null;
  category?: string | null;
  venue?: string | null;
  city?: string | null;
  entities?: string[];
}): string {
  const parts = [
    input.title,
    stripHtml(input.description),
    input.category ? `Категория: ${input.category}` : null,
    input.venue ? `Место: ${input.venue}` : null,
    input.city ? `Город: ${input.city}` : null,
    input.entities?.length ? `Сущности: ${input.entities.join(", ")}` : null,
  ].filter((part): part is string => Boolean(part && part.trim()));

  return truncateForEmbedding(parts.join(". "));
}

async function embedWithPrefix(prefix: "passage" | "query", text: string): Promise<number[]> {
  const extractor = await getExtractor();
  const normalizedText = `${prefix}: ${truncateForEmbedding(stripHtml(text))}`;
  const output = (await (extractor as any)(normalizedText, {
    pooling: "mean",
    normalize: true,
  })) as { data: Float32Array };

  return Array.from(output.data);
}

export async function embedPassage(text: string): Promise<number[]> {
  return embedWithPrefix("passage", text);
}

export async function embedQuery(text: string): Promise<number[]> {
  return embedWithPrefix("query", text);
}

export async function getEmbeddingHealth(): Promise<{
  ok: boolean;
  model: string;
  dimensions?: number;
  error?: string;
}> {
  try {
    const embedding = await embedPassage("Тестовое мероприятие");
    return {
      ok: embedding.length === 384,
      model: llmConfig.embeddingModel,
      dimensions: embedding.length,
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      model: llmConfig.embeddingModel,
      error: message,
    };
  }
}
