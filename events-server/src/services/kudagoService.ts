import axios from "axios";
import { saveEventsToDB } from "./saveEvents";

export async function fetchAndSaveKudaGoEvents(pageSize = 50, maxPages = 5, citySlug?: string) {
  const allEvents: any[] = [];

  if (citySlug) {
    // Если указан город, загружаем только для него
    console.log(`📍 Fetching events for city: ${citySlug}`);

    for (let page = 1; page <= maxPages; page++) {
      const response = await axios.get(
        "https://kudago.com/public-api/v1.4/events/",
        {
          params: {
            fields:
              "id,title,dates,place,price,body_text,categories,location,is_free,site_url",
            expand: "place",
            location: citySlug,
            page_size: pageSize,
            page,
          },
        }
      );

      const events = response.data.results ?? [];
      if (events.length === 0) break;

      allEvents.push(...events);
    }
  } else {
    // Если город не указан, загружаем для всех (первых 10 городов)
    const locationsResponse = await axios.get("https://kudago.com/public-api/v1.4/locations/");
    const locations = locationsResponse.data;

    console.log(`🔍 Found ${locations.length} locations`);

    for (const loc of locations.slice(0, 10)) {
      console.log(`📍 Fetching events for ${loc.name} (${loc.slug})`);

      for (let page = 1; page <= maxPages; page++) {
        const response = await axios.get(
          "https://kudago.com/public-api/v1.4/events/",
          {
            params: {
              fields:
                "id,title,dates,place,price,body_text,categories,location,is_free,site_url",
              expand: "place",
              location: loc.slug,
              page_size: pageSize,
              page,
            },
          }
        );

        const events = response.data.results ?? [];
        if (events.length === 0) break;

        allEvents.push(...events);
      }
    }
  }

  console.log(`🔍 Total events fetched from API: ${allEvents.length}`);

  const saved = await saveEventsToDB(allEvents);

  return saved;
}
