import axios from "axios";
import { saveEventsToDB } from "./saveEvents";

export async function fetchAndSaveKudaGoEvents(pageSize = 50, maxPages = 5) {
  const allEvents: any[] = [];
  const nowUnix = Math.floor(Date.now() / 1000); // текущий timestamp в секундах

  for (let page = 1; page <= maxPages; page++) {
    const response = await axios.get(
      "https://kudago.com/public-api/v1.4/events/",
      {
        params: {
          fields:
            "id,title,dates,place,price,body_text,categories,location,is_free,site_url",
          expand: "place",
          page_size: pageSize,
          page,
          // actual_since оставляем, чтобы получать будущие события
          // круглогодние события обычно имеют пустой dates и не фильтруются
          actual_since: nowUnix,
        },
      }
    );

    const events = response.data.results ?? [];
    if (events.length === 0) break; // больше событий нет

    allEvents.push(...events);
  }

  console.log(`🔍 Total events fetched from API: ${allEvents.length}`);

  // Сохраняем в БД (saveEventsToDB теперь обрабатывает круглогодние события)
  const saved = await saveEventsToDB(allEvents);

  return saved;
}
