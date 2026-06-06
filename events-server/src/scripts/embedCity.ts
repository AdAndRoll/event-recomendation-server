import dotenv from "dotenv";
dotenv.config();
import { processEventsWithoutEmbeddings } from "../services/processEventEmbeddings";

async function main() {
  const city = process.argv[2] ?? "ekb";
  const limit = Number(process.argv[3] ?? "100");
  const result = await processEventsWithoutEmbeddings(limit, city);
  console.log(
    `city=${city} processed=${result.processed} saved=${result.embeddingsSaved} errors=${result.errors.length}`
  );
  if (result.errors.length) console.log(JSON.stringify(result.errors.slice(0, 3), null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
