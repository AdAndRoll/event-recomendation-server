"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.stripHtml = stripHtml;
exports.truncateForEmbedding = truncateForEmbedding;
const HTML_ENTITY_MAP = {
    "&nbsp;": " ",
    "&amp;": "&",
    "&quot;": '"',
    "&#39;": "'",
    "&lt;": "<",
    "&gt;": ">",
};
function stripHtml(input) {
    if (!input)
        return "";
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
function truncateForEmbedding(text, maxChars = 4000) {
    if (text.length <= maxChars)
        return text;
    return text.slice(0, maxChars);
}
//# sourceMappingURL=textPreprocessing.js.map