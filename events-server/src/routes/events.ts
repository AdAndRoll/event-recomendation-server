import { Router } from "express";
import { fetchAndSaveKudaGoEvents } from "../services/kudagoService";

const router = Router();

router.get("/sync", async (req, res) => {
  try {
    // Получаем pageSize, maxPages и city из query
    const pageSize = parseInt(req.query.pageSize as string) || 20;
    const maxPages = parseInt(req.query.maxPages as string) || 5;
    const citySlug = req.query.city as string | undefined; // slug города, например 'msk'

    // fetchAndSaveKudaGoEvents теперь принимает citySlug
    const events = await fetchAndSaveKudaGoEvents(pageSize, maxPages, citySlug);

    if (!events || events.length === 0) {
      return res.status(404).json({ message: "No events found to sync" });
    }

    res.json({ message: "Events synced successfully", count: events.length });
  } catch (err) {
    console.error("❌ Error syncing events:", err);
    res.status(500).json({ error: "Failed to sync events" });
  }
});

export default router;
