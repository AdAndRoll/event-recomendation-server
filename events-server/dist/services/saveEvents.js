"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.saveEventsToDB = saveEventsToDB;
const supabase_1 = require("../db/supabase");
async function saveEventsToDB(events) {
    if (!Array.isArray(events)) {
        throw new Error("Expected events to be an array");
    }
    const now = new Date();
    const mapped = events
        .map((event) => {
        const firstDate = event.dates?.[0] ?? null;
        // Цена
        let priceMin = null;
        let priceMax = null;
        if (event.is_free) {
            priceMin = 0;
            priceMax = 0;
        }
        else if (event.price) {
            if (typeof event.price === "string") {
                const parsed = parseFloat(event.price);
                priceMin = priceMax = !isNaN(parsed) ? parsed : null;
            }
            else if (typeof event.price === "object") {
                priceMin = event.price.min ?? null;
                priceMax = event.price.max ?? null;
            }
        }
        // Если цена не определена, ставим 0
        if (priceMin === null)
            priceMin = 0;
        if (priceMax === null)
            priceMax = 0;
        // Категория — первый элемент массива categories
        const category = Array.isArray(event.categories) && event.categories.length > 0
            ? event.categories[0].title || event.categories[0]
            : "other"; // если нет категории, ставим "other"
        // Город
        const city = typeof event.location === "object"
            ? event.location.slug
            : event.location ?? null;
        // Дата
        const startDateISO = firstDate?.start
            ? new Date(firstDate.start * 1000).toISOString()
            : null;
        const endDateISO = firstDate?.end
            ? new Date(firstDate.end * 1000).toISOString()
            : null;
        // Круглогодное событие или с прошедшей датой
        const alwaysAvailable = !startDateISO || (endDateISO && new Date(endDateISO) < now);
        // Venue and location
        const venue = event.place && typeof event.place === "object"
            ? event.place.title
            : event.place ?? null;
        const location_lat = event.place && typeof event.place === "object"
            ? event.place.coords?.lat
            : null;
        const location_lon = event.place && typeof event.place === "object"
            ? event.place.coords?.lon
            : null;
        return {
            external_id: event.id?.toString() ?? null,
            source: "kudago",
            title: event.title ?? null,
            description: event.body_text ?? null,
            category,
            price_min: priceMin,
            price_max: priceMax,
            city,
            venue,
            location_lat,
            location_lon,
            start_date: startDateISO,
            end_date: endDateISO,
            always_available: alwaysAvailable,
            url: event.site_url ?? null,
        };
    })
        .filter((e) => e.city); // только требуем город
    if (mapped.length === 0) {
        console.log("⚠ No valid events to save after filtering");
        return [];
    }
    console.log("🔍 Mapped events example:", mapped[0]);
    console.log("🔍 Total events mapped and valid:", mapped.length);
    const { data, error } = await supabase_1.supabase
        .from("events")
        .upsert(mapped, { onConflict: "external_id" });
    if (error) {
        console.error("❌ Failed to save events:", error);
        throw error;
    }
    console.log(`✅ Saved ${mapped.length} events`);
    return data;
}
//# sourceMappingURL=saveEvents.js.map