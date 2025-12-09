import { supabase } from "../db/supabase";

export async function saveEventsToDB(events: any[]) {
  const mapped = events.map((event) => {
    // Берём первую дату (обычно их массив)
    const firstDate = event.dates?.[0] ?? null;

    return {
      external_id: event.id.toString(),
      source: "kudago",
      title: event.title ?? null,
      description: event.body_text ?? null,
      category: event.categories?.[0] ?? null,

      // ⚠ Цена у KudaGo строковая — конвертируем в number если возможно
      price_min: event.price ? parseFloat(event.price) || null : null,
      price_max: event.price ? parseFloat(event.price) || null : null,

      city: event.place?.city ?? null,
      venue: event.place?.title ?? null,
      location_lat: event.place?.location?.lat ?? null,
      location_lon: event.place?.location?.lon ?? null,

      // ⚠ KudaGo даты в UNIX timestamp (секунды)
      start_date: firstDate?.start
        ? new Date(firstDate.start * 1000).toISOString()
        : null,

      end_date: firstDate?.end
        ? new Date(firstDate.end * 1000).toISOString()
        : null,

      url: event.site_url ?? null,
    };
  });

  // отправляем всё в БД
  const { data, error } = await supabase
    .from("events")
    .upsert(mapped, { onConflict: "external_id" });

  if (error) {
    console.error("❌ Failed to save events:", error);
    throw error;
  }

  console.log(`✅ Saved ${mapped.length} events`);
  return data;
}
