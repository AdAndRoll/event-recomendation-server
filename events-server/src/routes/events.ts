import { Router } from "express";
import { fetchKudaGoEvents } from "../services/kudagoService";
import { saveEventsToDB } from "../services/saveEvents";

const router = Router();

router.get("/sync", async (req, res) => {
  try {
    const events = await fetchKudaGoEvents();
    await saveEventsToDB(events);
    res.json({ message: "Events synced successfully", count: events.length });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Failed to sync events" });
  }
});

export default router;
