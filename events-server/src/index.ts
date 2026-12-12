import express from "express";
import dotenv from "dotenv";
dotenv.config();

const app = express();
app.use(express.json());

// тестовый маршрут
app.get("/", (req, res) => {
  res.send("Server is running!");
});

// подключение роутов
import eventsRouter from "./routes/events";
import usersRouter from "./routes/users";
import locationRouter from "./routes/location";
import interactionsRouter from "./routes/interactions";
import recommendationsRouter from "./routes/recommendations";
import authRouter from "./routes/auth";
import docsRouter from "./routes/docs";
import { openapi } from "./openapi";

app.use("/events", eventsRouter);
app.use("/users", usersRouter);
app.use("/location", locationRouter);
app.use("/interactions", interactionsRouter);
app.use("/recommendations", recommendationsRouter);
app.use("/auth", authRouter);
app.use("/docs", docsRouter);
app.get("/openapi.json", (_req, res) => res.json(openapi));

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST;

const onListening = () => {
  console.log(`Server running on port ${PORT}`);
};
if (HOST) app.listen(PORT, HOST, onListening);
else app.listen(PORT, onListening);
