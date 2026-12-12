import { readFile, writeFile } from "node:fs/promises";
import { llmConfig } from "../config/llm";
import { embedPassage, embedQuery } from "../services/embeddingService";
import { extractEntitiesFromText } from "../services/entityExtractionService";
import { stripHtml } from "../services/textPreprocessing";
import type { ExtractedEntities } from "../types/entities";

type Example = ExtractedEntities & {
  split: "train" | "test";
  title: string;
  description: string;
};

const fields = ["artists", "genres", "themes"] as const;
const catalog = [
  "джаз", "рок", "стендап", "концерт", "под открытым небом", "мастер-класс",
  "керамика", "для детей", "бесплатно", "выставка", "фотография",
  "история города", "экскурсия",
];
const catalogVersion = 1;

function metrics(expected: string[][], actual: string[][]) {
  let tp = 0;
  let fp = 0;
  let fn = 0;
  expected.forEach((labels, index) => {
    const gold = new Set(labels);
    const predicted = new Set(actual[index]);
    for (const label of predicted) {
      if (gold.has(label)) tp++;
      else fp++;
    }
    for (const label of gold) if (!predicted.has(label)) fn++;
  });
  return {
    tp, fp, fn,
    precision: tp / (tp + fp || 1),
    recall: tp / (tp + fn || 1),
    f1: 2 * tp / (2 * tp + fp + fn || 1),
  };
}

async function rankLabels(text: string, vectors: number[][]) {
  const query = await embedQuery(text);
  return catalog.map((label, index) => {
    // Both E5 embeddings are L2-normalized by the shared embedding service.
    const score = vectors[index]!.reduce((sum, value, i) => sum + value * query[i]!, 0);
    if (!Number.isFinite(score)) throw new Error("Invalid label embedding score");
    return { label, score };
  }).sort((a, b) => b.score - a.score);
}

async function evaluateExtraction(examples: Example[]) {
  const results = [];
  for (const variant of ["baseline", "grounded"] as const) {
    const predictions: ExtractedEntities[] = [];
    for (const example of examples) {
      predictions.push(await extractEntitiesFromText(example.title, example.description, variant));
    }
    results.push({
      variant,
      metrics: Object.fromEntries(fields.map((field) => [
        field, metrics(examples.map((row) => row[field]), predictions.map((row) => row[field])),
      ])),
      examples: examples.map(({ title, artists, genres, themes }, index) => ({
        title, expected: { artists, genres, themes }, actual: predictions[index],
      })),
    });
  }
  return { model: llmConfig.ollamaModel, results };
}

async function main() {
  const [mode = "similarity", artifactPath = "data/label-threshold.json", ...input] = process.argv.slice(2);
  if (!["similarity", "extraction", "search"].includes(mode)) {
    throw new Error("Expected similarity, extraction or search");
  }
  if (mode === "search") {
    const text = stripHtml(input.join(" "));
    if (!text) throw new Error("Expected a non-empty event description");
    const artifact = JSON.parse(await readFile(artifactPath, "utf8"));
    if (artifact.model !== llmConfig.embeddingModel || artifact.catalogVersion !== catalogVersion
      || !Number.isFinite(artifact.threshold)) {
      throw new Error("Threshold artifact is incompatible with the current model or catalog");
    }
    const vectors = await Promise.all(catalog.map(embedPassage));
    const ranked = await rankLabels(text, vectors);
    console.log(JSON.stringify(ranked.filter(({ score }) => score >= artifact.threshold), null, 2));
    return;
  }

  const raw = await readFile("data/entity-labels.jsonl", "utf8");
  const examples = raw.trim().split(/\r?\n/).map((line, index): Example => {
    const example = JSON.parse(line);
    if (!example || !["train", "test"].includes(example.split)
      || typeof example.title !== "string" || typeof example.description !== "string"
      || !fields.every((field) => Array.isArray(example[field])
        && example[field].every((label: unknown) => typeof label === "string" && label.trim()))) {
      throw new Error(`Invalid labeled example at line ${index + 1}`);
    }
    return example;
  });
  if (!examples.some(({ split }) => split === "test") || !examples.some(({ split }) => split === "train")) {
    throw new Error("Expected non-empty train and test splits");
  }
  if (mode === "extraction") {
    console.log(JSON.stringify(await evaluateExtraction(examples.filter(({ split }) => split === "test")), null, 2));
    return;
  }

  const vectors = await Promise.all(catalog.map(embedPassage));
  const results: (Example & { expected: string[]; ranked: Awaited<ReturnType<typeof rankLabels>> })[] = [];
  for (const example of examples) {
    const expected = [...example.genres, ...example.themes];
    if (expected.some((label) => !catalog.includes(label))) {
      throw new Error(`Unknown catalog label in ${example.title}`);
    }
    const ranked = await rankLabels(stripHtml(`${example.title}. ${example.description}`), vectors);
    results.push({ ...example, expected, ranked });
  }
  const train = results.filter(({ split }) => split === "train");
  const test = results.filter(({ split }) => split === "test");
  const candidates = [...new Set([2, ...train.flatMap(({ ranked }) => ranked.map(({ score }) => score))])];
  const assess = (rows: typeof results, threshold: number) => metrics(
    rows.map(({ expected }) => expected),
    rows.map(({ ranked }) => ranked.filter(({ score }) => score >= threshold).map(({ label }) => label)),
  );
  const fitted = candidates.map((threshold) => ({ threshold, ...assess(train, threshold) }))
    .sort((a, b) => b.f1 - a.f1 || b.threshold - a.threshold)[0]!;
  const artifact = { model: llmConfig.embeddingModel, catalogVersion, threshold: fitted.threshold };
  await writeFile(artifactPath, JSON.stringify(artifact, null, 2) + "\n", { flag: "wx" });
  console.log(JSON.stringify({
    artifact,
    train: fitted,
    test: assess(test, fitted.threshold),
    testTop3: metrics(test.map(({ expected }) => expected),
      test.map(({ ranked }) => ranked.slice(0, 3).map(({ label }) => label))),
    examples: test.map(({ title, expected, ranked }) => ({
      title, expected, predicted: ranked.filter(({ score }) => score >= fitted.threshold),
    })),
  }, null, 2));
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
