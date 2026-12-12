import axios from "axios";
import { llmConfig } from "../config/llm";

export interface OllamaGenerateResponse {
  response: string;
  done: boolean;
}

export async function checkOllamaHealth(): Promise<{
  ok: boolean;
  model: string;
  modelsAvailable: string[];
  error?: string;
}> {
  try {
    const { data } = await axios.get(`${llmConfig.ollamaBaseUrl}/api/tags`, {
      timeout: 5000,
    });

    const models: string[] = (data.models ?? []).map(
      (m: { name: string }) => m.name
    );

    const modelInstalled = models.some(
      (name) =>
        name === llmConfig.ollamaModel ||
        name.startsWith(`${llmConfig.ollamaModel}:`)
    );

    if (modelInstalled) {
      return {
        ok: true,
        model: llmConfig.ollamaModel,
        modelsAvailable: models,
      };
    }

    return {
      ok: false,
      model: llmConfig.ollamaModel,
      modelsAvailable: models,
      error: `Model "${llmConfig.ollamaModel}" not found. Run: ollama pull ${llmConfig.ollamaModel}`,
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      model: llmConfig.ollamaModel,
      modelsAvailable: [],
      error: `Ollama unreachable at ${llmConfig.ollamaBaseUrl}: ${message}`,
    };
  }
}

export async function generateWithOllama(
  prompt: string,
  temperature = 0.1,
  format: "json" | Record<string, unknown> = "json"
): Promise<string> {
  const { data } = await axios.post<OllamaGenerateResponse>(
    `${llmConfig.ollamaBaseUrl}/api/generate`,
    {
      model: llmConfig.ollamaModel,
      prompt,
      stream: false,
      format,
      options: {
        temperature,
        num_predict: 512,
      },
    },
    { timeout: 120_000 }
  );

  return data.response;
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
