import { parseArgs } from "node:util";
import { supabase } from "../db/supabase";
import { llmConfig } from "../config/llm";
import { entitiesToRows, extractStructuredEntitiesFromText } from "../services/entityExtractionService";
import { checkOllamaHealth, sleep } from "../services/ollamaService";
import { saveEventEntities } from "../services/saveEventEntities";
import { cleanEventDescription, stripHtml } from "../services/textPreprocessing";

interface TimepadEvent {
  id: number;
  name?: string;
  description_html?: string;
  description_short?: string;
  starts_at?: string;
  ends_at?: string;
  url?: string;
  location?: {
    country?: string;
    city?: string;
    address?: string;
    coordinates?: [string | number, string | number];
  };
  categories?: { name: string }[];
  ticket_types?: { price: number; is_active?: boolean; is_promocode_locked?: boolean }[];
}

const citySlugs = new Map([
  ["Москва", "msk"],
  ["Санкт-Петербург", "spb"],
  ["Нижний Новгород", "nnovgorod"],
  ["Екатеринбург", "ekb"],
  ["Казань", "kzn"],
  ["Новосибирск", "nsk"],
]);

function mapEvent(event: TimepadEvent) {
  const city = event.location?.city?.trim();
  const title = stripHtml(event.name);
  const description = cleanEventDescription(event.description_html) || cleanEventDescription(event.description_short);
  const start = Date.parse(event.starts_at ?? "");
  const end = Date.parse(event.ends_at ?? "");
  if (event.location?.country !== "Россия" || !city || !title || !description
    || !Number.isSafeInteger(event.id) || event.id <= 0 || !Number.isFinite(start)) {
    return null;
  }
  const prices = (event.ticket_types ?? [])
    .filter((ticket) => ticket.is_active !== false && !ticket.is_promocode_locked)
    .map(({ price }) => price)
    .filter((price) => Number.isFinite(price) && price >= 0);
  const coordinates = event.location.coordinates?.map(Number);
  const [lat, lon] = coordinates ?? [];
  return {
    external_id: `timepad:${event.id}`,
    source: "timepad",
    city: citySlugs.get(city) ?? city,
    title,
    description,
    category: event.categories?.[0]?.name ?? "other",
    start_date: new Date(start).toISOString(),
    end_date: Number.isFinite(end) && end >= start ? new Date(end).toISOString() : null,
    venue: stripHtml(event.location.address) || null,
    location_lat: lat !== undefined && Math.abs(lat) <= 90 ? lat : null,
    location_lon: lon !== undefined && Math.abs(lon) <= 180 ? lon : null,
    price_min: prices.length ? Math.min(...prices) : null,
    price_max: prices.length ? Math.max(...prices) : null,
    always_available: false,
    url: event.url ?? null,
  };
}

async function main() {
  const { values } = parseArgs({
    options: {
      city: { type: "string", multiple: true },
      limit: { type: "string", default: "20" },
      "dry-run": { type: "boolean" },
      labels: { type: "boolean" },
    },
  });
  const limit = Number(values.limit);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new Error("--limit must be an integer from 1 to 100");
  }
  const token = process.env.TIMEPAD_API_TOKEN?.trim();
  if (!token) throw new Error("TIMEPAD_API_TOKEN is missing");
  if (values.labels && !values["dry-run"]) {
    const health = await checkOllamaHealth();
    if (!health.ok) throw new Error(health.error ?? "Ollama is unavailable");
  }

  const now = Date.now();
  const url = new URL("https://api.timepad.ru/v1/events.json");
  url.search = new URLSearchParams({
    limit: String(limit),
    starts_at_min: new Date(now).toISOString(),
    starts_at_max: new Date(now + 30 * 86_400_000).toISOString(),
    cities_exclude: "Онлайн",
    fields: "id,name,description_html,description_short,starts_at,ends_at,url,location,categories,ticket_types",
  }).toString();
  if (values.city?.length) url.searchParams.set("cities", values.city.join(","));
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(20_000),
    redirect: "error",
  });
  if (!response.ok) throw new Error(`Timepad returned HTTP ${response.status}`);
  const payload = await response.json() as { total: number; values: TimepadEvent[] };
  if (!Array.isArray(payload.values)) throw new Error("Unexpected Timepad response");
  const rows = new Map(payload.values.flatMap((event) => {
    const row = mapEvent(event);
    return row ? [[row.external_id, row] as const] : [];
  }));
  console.log(JSON.stringify({
    available: payload.total,
    fetched: payload.values.length,
    eligible: rows.size,
    cities: [...new Set([...rows.values()].map(({ city }) => city))],
  }));
  if (values["dry-run"] || !rows.size) return;

  const { data: saved, error } = await supabase.from("events")
    .upsert([...rows.values()], { onConflict: "external_id" })
    .select("id, external_id");
  if (error) throw Error(`Supabase upsert failed: ${error.code} ${error.message}`);
  console.log(JSON.stringify({ saved: saved.length }));
  if (!values.labels) return;

  const { data: existing, error: existingError } = await supabase.from("event_entities")
    .select("event_id").in("event_id", saved.map(({ id }) => id));
  if (existingError) throw Error(`Could not read existing labels: ${existingError.code}`);
  const labeledIds = new Set(existing.map(({ event_id }) => event_id));
  let processed = 0;
  let labels = 0;
  let failures = 0;
  for (const { id, external_id } of saved) {
    if (labeledIds.has(id)) continue;
    const event = rows.get(external_id)!;
    try {
      const extracted = await extractStructuredEntitiesFromText(event.title, event.description, "grounded");
      labels += await saveEventEntities(entitiesToRows(id, extracted));
      processed++;
      console.log(JSON.stringify({ external_id, title: event.title, city: event.city, ...extracted }));
    } catch (error) {
      failures++;
      console.error(JSON.stringify({ external_id, error: error instanceof Error ? error.message : String(error) }));
    }
    if (llmConfig.ollamaRequestDelayMs > 0) await sleep(llmConfig.ollamaRequestDelayMs);
  }
  console.log(JSON.stringify({ processed, labels, skipped: saved.length - processed - failures, failures }));
  if (failures) process.exitCode = 1;
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
