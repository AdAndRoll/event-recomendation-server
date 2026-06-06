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

app.use("/events", eventsRouter);
app.use("/users", usersRouter);
app.use("/location", locationRouter);
app.use("/interactions", interactionsRouter);
app.use("/recommendations", recommendationsRouter);
app.use("/auth", authRouter);

const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
