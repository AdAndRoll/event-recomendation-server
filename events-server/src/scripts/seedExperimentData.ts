import dotenv from "dotenv";
dotenv.config();

import { supabase } from "../db/supabase";
import { processEmbeddingForEvent } from "../services/processEventEmbeddings";
import { processEventEntitiesForEvent } from "../services/processEventEntities";

interface CliOptions {
  city: string;
  users: number;
  likes: number;
  groupBy: "venue" | "category";
  withEntities: boolean;
}

interface EventRow {
  id: number;
  title: string | null;
  description: string | null;
  category: string | null;
  venue: string | null;
  city: string | null;
}

function parseArgs(): CliOptions {
  const args = process.argv.slice(2);
  const options: CliOptions = {
    city: "ekb",
    users: 6,
    likes: 3,
    groupBy: "venue",
    withEntities: false,
  };

  for (const arg of args) {
    if (arg.startsWith("--city=")) options.city = arg.slice("--city=".length);
    else if (arg.startsWith("--users=")) options.users = Number(arg.slice("--users=".length));
    else if (arg.startsWith("--likes=")) options.likes = Number(arg.slice("--likes=".length));
    else if (arg.startsWith("--group=")) {
      const value = arg.slice("--group=".length);
      options.groupBy = value === "category" ? "category" : "venue";
    } else if (arg === "--with-entities") options.withEntities = true;
  }

  return options;
}

/** Тематические интересы по ключевым словам venue/категории (для cold start) */
function deriveInterests(label: string): string[] {
  const lower = label.toLowerCase();
  if (lower.includes("природ")) return ["природа", "наука", "музеи"];
  if (lower.includes("изобразительн") || lower.includes("искусств"))
    return ["искусство", "живопись", "музеи"];
  if (lower.includes("истори") || lower.includes("археолог"))
    return ["история", "краеведение", "музеи"];
  if (lower.includes("архитектур") || lower.includes("дизайн"))
    return ["архитектура", "дизайн", "музеи"];
  if (lower.includes("концерт") || lower.includes("музык"))
    return ["концерты", "музыка", "живая музыка"];
  if (lower.includes("театр")) return ["театр", "спектакли", "сцена"];
  return ["выставки", "музеи", "культура"];
}

async function findUserIdByEmail(email: string): Promise<string | null> {
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await supabase.auth.admin.listUsers({
      page,
      perPage: 1000,
    });
    if (error) throw error;
    const match = data.users.find((u) => u.email === email);
    if (match) return match.id;
    if (data.users.length < 1000) break;
  }
  return null;
}

async function ensureAuthUser(email: string): Promise<string> {
  const { data, error } = await supabase.auth.admin.createUser({
    email,
    email_confirm: true,
  });

  if (!error && data?.user) {
    return data.user.id;
  }

  const existingId = await findUserIdByEmail(email);
  if (existingId) return existingId;

  throw new Error(`Cannot create or find user ${email}: ${error?.message}`);
}

function groupEvents(
  events: EventRow[],
  groupBy: "venue" | "category"
): Map<string, EventRow[]> {
  const map = new Map<string, EventRow[]>();
  for (const event of events) {
    const key =
      groupBy === "venue"
        ? event.venue?.trim() || null
        : event.category ?? "other";
    if (!key) continue; // пропускаем события без venue при группировке по площадке
    const list = map.get(key) ?? [];
    list.push(event);
    map.set(key, list);
  }
  return map;
}

async function main() {
  const options = parseArgs();
  const minPerGroup = options.likes + 1;

  const { data: events, error } = await supabase
    .from("events")
    .select("id, title, description, category, venue, city")
    .eq("city", options.city)
    .order("start_date", { ascending: true });

  if (error) throw error;
  if (!events?.length) {
    console.error(`No events found for city=${options.city}`);
    process.exit(1);
  }

  const grouped = groupEvents(events as EventRow[], options.groupBy);
  const eligibleGroups = [...grouped.entries()]
    .filter(([, list]) => list.length >= minPerGroup)
    .sort((a, b) => b[1].length - a[1].length)
    .map(([key]) => key);

  if (eligibleGroups.length === 0) {
    console.error(
      `No ${options.groupBy} has >= ${minPerGroup} events in city=${options.city}. ` +
        `Try --group=category or a smaller --likes.`
    );
    process.exit(1);
  }

  console.log(`Seeding experiment data for city=${options.city}`);
  console.log(`Grouping by: ${options.groupBy}`);
  console.log(`Eligible groups (${eligibleGroups.length}):`);
  eligibleGroups.forEach((g) =>
    console.log(`  - ${g} (${grouped.get(g)!.length} events)`)
  );

  const usedEventIds = new Set<number>();
  const groupUserCount = new Map<string, number>();
  const summary: {
    email: string;
    group: string;
    likedEventIds: number[];
    holdoutEventId: number;
  }[] = [];

  for (let i = 0; i < options.users; i++) {
    const group = eligibleGroups[i % eligibleGroups.length]!;
    const email = `exp_user_${i}@example.com`;
    const interests = deriveInterests(group);

    const userId = await ensureAuthUser(email);

    const { error: profileError } = await supabase.from("users").upsert({
      id: userId,
      display_name: `Exp ${i} [${group}]`,
      city: options.city === "ekb" ? "Ekaterinburg" : options.city,
      interests,
    });
    if (profileError) throw profileError;

    const groupEventsList = grouped.get(group)!;

    // Сдвигаем окно, чтобы пользователи одной группы лайкали разные события
    const seen = groupUserCount.get(group) ?? 0;
    groupUserCount.set(group, seen + 1);

    const span = groupEventsList.length;
    const offset = (seen * options.likes) % span;
    const likedEvents: EventRow[] = [];
    for (let k = 0; k < options.likes && k < span; k++) {
      likedEvents.push(groupEventsList[(offset + k) % span]!);
    }

    const interactions = likedEvents.map((event) => ({
      user_id: userId,
      event_id: event.id,
      action_type: "like",
    }));

    // У interactions нет unique-constraint под ON CONFLICT — чистим и вставляем заново
    const { error: deleteError } = await supabase
      .from("interactions")
      .delete()
      .eq("user_id", userId);
    if (deleteError) throw deleteError;

    const { error: interactionError } = await supabase
      .from("interactions")
      .insert(interactions);
    if (interactionError) throw interactionError;

    likedEvents.forEach((event) => usedEventIds.add(event.id));
    summary.push({
      email,
      group,
      likedEventIds: likedEvents.map((e) => e.id),
      holdoutEventId: likedEvents[likedEvents.length - 1]!.id,
    });

    console.log(
      `  ✅ ${email}: ${likedEvents.length} likes in "${group}" ` +
        `(holdout=${likedEvents[likedEvents.length - 1]!.id})`
    );
  }

  console.log(`\nEnsuring embeddings for ${usedEventIds.size} involved events...`);
  let embeddingsCreated = 0;
  for (const eventId of usedEventIds) {
    try {
      await processEmbeddingForEvent(eventId);
      embeddingsCreated += 1;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.warn(`  ⚠ embedding failed for ${eventId}: ${message}`);
    }
  }
  console.log(`  ✅ embeddings ready: ${embeddingsCreated}/${usedEventIds.size}`);

  if (options.withEntities) {
    console.log(`\nExtracting entities (LLM) for involved events...`);
    let entitiesCreated = 0;
    for (const eventId of usedEventIds) {
      const event = (events as EventRow[]).find((e) => e.id === eventId);
      if (!event) continue;
      try {
        await processEventEntitiesForEvent(
          event.id,
          event.title ?? "",
          event.description
        );
        entitiesCreated += 1;
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.warn(`  ⚠ entities failed for ${eventId}: ${message}`);
      }
    }
    console.log(`  ✅ entities processed: ${entitiesCreated}/${usedEventIds.size}`);
  }

  console.log(`\nSeed complete.`);
  console.log(`Users created/updated: ${summary.length}`);
  console.log(`Distinct events used: ${usedEventIds.size}`);
  console.log(
    `\nNext: npx ts-node src/scripts/evaluateRecommendations.ts --city=${options.city} --k=10`
  );
}

main().catch((err) => {
  console.error("Seeding failed:", err);
  process.exit(1);
});
