"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const dotenv_1 = __importDefault(require("dotenv"));
dotenv_1.default.config();
const supabase_1 = require("../db/supabase");
const processEventEmbeddings_1 = require("../services/processEventEmbeddings");
/**
 * Принудительно пересоздаёт эмбеддинги ВСЕХ событий города (в т.ч. уже имеющих
 * вектор), чтобы учесть извлечённые сущности в тексте эмбеддинга.
 */
async function main() {
    const city = process.argv[2] ?? "ekb";
    const { data: events, error } = await supabase_1.supabase
        .from("events")
        .select("id, title")
        .eq("city", city)
        .order("start_date", { ascending: true });
    if (error)
        throw error;
    if (!events?.length) {
        console.error(`No events found for city=${city}`);
        process.exit(1);
    }
    console.log(`Re-embedding ${events.length} events for city=${city} (with entities)...`);
    let done = 0;
    const errors = [];
    for (const event of events) {
        try {
            await (0, processEventEmbeddings_1.processEmbeddingForEvent)(event.id);
            done += 1;
        }
        catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            errors.push({ id: event.id, error: message });
        }
    }
    console.log(`Re-embedded ${done}/${events.length}, errors=${errors.length}`);
    if (errors.length)
        console.log(JSON.stringify(errors.slice(0, 5), null, 2));
}
main().catch((err) => {
    console.error("Re-embed failed:", err);
    process.exit(1);
});
//# sourceMappingURL=reembedCity.js.map