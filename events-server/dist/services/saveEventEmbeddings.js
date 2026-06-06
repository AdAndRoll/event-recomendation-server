"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.saveEventEmbedding = saveEventEmbedding;
exports.getEventEmbeddingMeta = getEventEmbeddingMeta;
exports.saveUserEmbedding = saveUserEmbedding;
exports.getUserEmbeddingMeta = getUserEmbeddingMeta;
exports.getUserEmbeddingVector = getUserEmbeddingVector;
const supabase_1 = require("../db/supabase");
const llm_1 = require("../config/llm");
function toPgVector(embedding) {
    const values = embedding.map((value) => {
        if (!Number.isFinite(value)) {
            throw new Error("Embedding contains non-finite value");
        }
        return Number(value).toFixed(8);
    });
    return `[${values.join(",")}]`;
}
function parsePgVector(value) {
    if (Array.isArray(value)) {
        return value.map((v) => Number(v));
    }
    if (typeof value === "string") {
        const trimmed = value.trim().replace(/^\[/, "").replace(/\]$/, "");
        if (!trimmed)
            return null;
        return trimmed.split(",").map((v) => Number(v.trim()));
    }
    return null;
}
async function saveEventEmbedding(eventId, embedding) {
    if (embedding.length !== 384) {
        throw new Error(`Expected embedding dimension 384, got ${embedding.length}`);
    }
    const { error } = await supabase_1.supabase.from("event_embeddings").upsert({
        event_id: eventId,
        embedding: toPgVector(embedding),
        model: llm_1.llmConfig.embeddingModel,
    });
    if (error)
        throw error;
}
async function getEventEmbeddingMeta(eventId) {
    const { data, error } = await supabase_1.supabase
        .from("event_embeddings")
        .select("event_id, model, created_at")
        .eq("event_id", eventId)
        .single();
    if (error)
        throw error;
    return data;
}
async function saveUserEmbedding(userId, embedding) {
    if (embedding.length !== 384) {
        throw new Error(`Expected embedding dimension 384, got ${embedding.length}`);
    }
    const { error } = await supabase_1.supabase.from("user_embeddings").upsert({
        user_id: userId,
        profile_embedding: toPgVector(embedding),
        model: llm_1.llmConfig.embeddingModel,
        updated_at: new Date().toISOString(),
    });
    if (error)
        throw error;
}
async function getUserEmbeddingMeta(userId) {
    const { data, error } = await supabase_1.supabase
        .from("user_embeddings")
        .select("user_id, model, updated_at")
        .eq("user_id", userId)
        .single();
    if (error)
        throw error;
    return data;
}
async function getUserEmbeddingVector(userId) {
    const { data, error } = await supabase_1.supabase
        .from("user_embeddings")
        .select("profile_embedding")
        .eq("user_id", userId)
        .maybeSingle();
    if (error)
        throw error;
    return parsePgVector(data?.profile_embedding);
}
//# sourceMappingURL=saveEventEmbeddings.js.map