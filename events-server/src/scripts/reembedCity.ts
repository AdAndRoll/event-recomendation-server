import dotenv from "dotenv";
dotenv.config();

import { supabase } from "../db/supabase";
import { processEmbeddingForEvent } from "../services/processEventEmbeddings";

/**
 * Принудительно пересоздаёт эмбеддинги ВСЕХ событий города (в т.ч. уже имеющих
 * вектор), чтобы учесть извлечённые сущности в тексте эмбеддинга.
 */
async function main() {
  const city = process.argv[2] ?? "ekb";

  const { data: events, error } = await supabase
    .from("events")
    .select("id, title")
    .eq("city", city)
    .order("start_date", { ascending: true });

  if (error) throw error;
  if (!events?.length) {
    console.error(`No events found for city=${city}`);
    process.exit(1);
  }

  console.log(`Re-embedding ${events.length} events for city=${city} (with entities)...`);

  let done = 0;
  const errors: { id: number; error: string }[] = [];
  for (const event of events) {
    try {
      await processEmbeddingForEvent(event.id);
      done += 1;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      errors.push({ id: event.id, error: message });
    }
  }

  console.log(`Re-embedded ${done}/${events.length}, errors=${errors.length}`);
  if (errors.length) console.log(JSON.stringify(errors.slice(0, 5), null, 2));
}

main().catch((err) => {
  console.error("Re-embed failed:", err);
  process.exit(1);
});
