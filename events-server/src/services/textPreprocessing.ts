const HTML_ENTITY_MAP: Record<string, string> = {
  "&nbsp;": " ",
  "&amp;": "&",
  "&quot;": '"',
  "&#39;": "'",
  "&lt;": "<",
  "&gt;": ">",
};

export function stripHtml(input: string | null | undefined): string {
  if (!input) return "";

  return input
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&(?:nbsp|amp|quot|lt|gt);|&#39;/g, (entity) => {
      return HTML_ENTITY_MAP[entity] ?? " ";
    })
    .replace(/\s+/g, " ")
    .trim();
}

export function truncateForEmbedding(text: string, maxChars = 4000): string {
  if (text.length <= maxChars) return text;
  return text.slice(0, maxChars);
}

export function cleanEventDescription(input: string | null | undefined): string {
  if (!input) return "";

  const blocks = input
    .replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>|<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, " ")
    .replace(/<\/(?:p|div|li|h[1-6])\s*>|<br\s*\/?>/gi, "\n")
    .split(/\r?\n/)
    .map((block) => stripHtml(block)
      .replace(/Фото\s*:\s*предоставлен[оыа]\s+организатором(?=$|[\s.,;!?])\.?/giu, " ")
      .replace(/https?:\/\/[^\s<>"«»]+/giu, " ")
      .replace(/\s+/gu, " ")
      .trim())
    .filter(Boolean);

  return [...new Set(blocks)].join("\n");
}
