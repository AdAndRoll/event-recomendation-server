import dotenv from "dotenv";
dotenv.config();
import { processEventsWithoutEntities } from "../services/processEventEntities";

async function main() {
  const city = process.argv[2] ?? "ekb";
  const limit = Number(process.argv[3] ?? "100");
  const result = await processEventsWithoutEntities(limit, city);
  console.log(
    `city=${city} processed=${result.processed} entitiesSaved=${result.entitiesSaved} errors=${result.errors.length}`
  );
  if (result.errors.length)
    console.log(JSON.stringify(result.errors.slice(0, 5), null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
