import { supabase } from "../db/supabase";

export async function saveEventsToDB(events: any[]) {
  if (!Array.isArray(events)) {
    throw new Error("Expected events to be an array");
  }

  const now = new Date();

  const mapped = events
    .map((event) => {
      const firstDate = event.dates?.[0] ?? null;

      // Цена
      let priceMin: number | null = null;
      let priceMax: number | null = null;
      if (event.is_free) {
        priceMin = 0;
        priceMax = 0;
      } else if (event.price) {
        if (typeof event.price === "string") {
          const parsed = parseFloat(event.price);
          priceMin = priceMax = !isNaN(parsed) ? parsed : null;
        } else if (typeof event.price === "object") {
          priceMin = event.price.min ?? null;
          priceMax = event.price.max ?? null;
        }
      }

      // Категория — первый элемент массива categories
      const category =
        Array.isArray(event.categories) && event.categories.length > 0
          ? event.categories[0].title || event.categories[0]
          : null;

      // Город
      const city = event.location ?? null;

      // Дата
      const startDateISO = firstDate?.start
        ? new Date(firstDate.start * 1000).toISOString()
        : null;
      const endDateISO = firstDate?.end
        ? new Date(firstDate.end * 1000).toISOString()
        : null;

      // Круглогодное событие или с прошедшей датой
      const alwaysAvailable =
        !startDateISO || (endDateISO && new Date(endDateISO) < now);

      return {
        external_id: event.id?.toString() ?? null,
        source: "kudago",
        title: event.title ?? null,
        description: event.body_text ?? null,
        category,
        price_min: priceMin,
        price_max: priceMax,
        city,
        venue: event.place ?? null,
        location_lat: null,
        location_lon: null,
        start_date: startDateISO,
        end_date: endDateISO,
        always_available: alwaysAvailable,
        url: event.site_url ?? null,
      };
    })
    .filter((e) => e.city && e.category && e.price_min !== null);

  if (mapped.length === 0) {
    console.log("⚠ No valid events to save after filtering");
    return [];
  }

  console.log("🔍 Mapped events example:", mapped[0]);
  console.log("🔍 Total events mapped and valid:", mapped.length);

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
