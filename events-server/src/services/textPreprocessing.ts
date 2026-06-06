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
