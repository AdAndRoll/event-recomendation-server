import axios from "axios";
import { saveEventsToDB } from "./saveEvents";

export async function fetchAndSaveKudaGoEvents(
  pageSize = 50,
  maxPages = 5,
  citySlug?: string
) {
  const allEvents: any[] = [];
  const now = Math.floor(Date.now() / 1000);

  const fetchPagesForLocation = async (slug: string) => {
    // Пропускаем технические разделы Kudago
    if (["interesting", "online", "recommends"].includes(slug)) return [];

    const locationEvents: any[] = [];
    console.log(`📡 Fetching events for: ${slug}...`);

    for (let page = 1; page <= maxPages; page++) {
      try {
        const response = await axios.get(
          "https://kudago.com/public-api/v1.4/events/",
          {
            params: {
              fields:
                "id,title,dates,place,price,body_text,categories,location,is_free,site_url",
              expand: "place",
              location: slug,
              page_size: pageSize,
              page: page,
              actual_since: now,
              // Сортировка по дате начала (ближайшие в начале)
              order_by: "datetime",
            },
          }
        );

        const events = response.data.results ?? [];
        if (events.length === 0) break;

        locationEvents.push(...events);
        console.log(`   ✅ Page ${page}: Found ${events.length} events`);

        // Если API говорит, что следующей страницы нет — переходим к следующему городу
        if (!response.data.next) {
          console.log(`   ℹ️ No more events for ${slug}.`);
          break;
        }
      } catch (error: any) {
        if (error.response?.status === 404) {
          break; // Страница не найдена — данных больше нет
        }
        console.error(
          `   ❌ Error on page ${page} for ${slug}:`,
          error.message
        );
        break;
      }
    }
    return locationEvents;
  };

  if (citySlug) {
    const events = await fetchPagesForLocation(citySlug);
    allEvents.push(...events);
  } else {
    // Загружаем список всех доступных городов
    const locationsResponse = await axios.get(
      "https://kudago.com/public-api/v1.4/locations/"
    );
    const locations = locationsResponse.data;

    // Итерируемся по городам
    for (const loc of locations) {
      const events = await fetchPagesForLocation(loc.slug);
      allEvents.push(...events);

      // Необязательно: можно ограничить общее количество событий,
      // чтобы не перегружать базу за один раз
      if (allEvents.length >= 1000) break;
    }
  }

  console.log(`🏁 Total actual events collected: ${allEvents.length}`);

  if (allEvents.length === 0) return [];

  return await saveEventsToDB(allEvents);
}
