"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.checkOllamaHealth = checkOllamaHealth;
exports.generateWithOllama = generateWithOllama;
exports.sleep = sleep;
const axios_1 = __importDefault(require("axios"));
const llm_1 = require("../config/llm");
async function checkOllamaHealth() {
    try {
        const { data } = await axios_1.default.get(`${llm_1.llmConfig.ollamaBaseUrl}/api/tags`, {
            timeout: 5000,
        });
        const models = (data.models ?? []).map((m) => m.name);
        const modelInstalled = models.some((name) => name === llm_1.llmConfig.ollamaModel ||
            name.startsWith(`${llm_1.llmConfig.ollamaModel}:`));
        if (modelInstalled) {
            return {
                ok: true,
                model: llm_1.llmConfig.ollamaModel,
                modelsAvailable: models,
            };
        }
        return {
            ok: false,
            model: llm_1.llmConfig.ollamaModel,
            modelsAvailable: models,
            error: `Model "${llm_1.llmConfig.ollamaModel}" not found. Run: ollama pull ${llm_1.llmConfig.ollamaModel}`,
        };
    }
    catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return {
            ok: false,
            model: llm_1.llmConfig.ollamaModel,
            modelsAvailable: [],
            error: `Ollama unreachable at ${llm_1.llmConfig.ollamaBaseUrl}: ${message}`,
        };
    }
}
async function generateWithOllama(prompt) {
    const { data } = await axios_1.default.post(`${llm_1.llmConfig.ollamaBaseUrl}/api/generate`, {
        model: llm_1.llmConfig.ollamaModel,
        prompt,
        stream: false,
        format: "json",
        options: {
            temperature: 0.1,
            num_predict: 512,
        },
    }, { timeout: 120_000 });
    return data.response;
}
function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}
//# sourceMappingURL=ollamaService.js.map