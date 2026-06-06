"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const dotenv_1 = __importDefault(require("dotenv"));
dotenv_1.default.config();
const app = (0, express_1.default)();
app.use(express_1.default.json());
// тестовый маршрут
app.get("/", (req, res) => {
    res.send("Server is running!");
});
// подключение роутов
const events_1 = __importDefault(require("./routes/events"));
const users_1 = __importDefault(require("./routes/users"));
const location_1 = __importDefault(require("./routes/location"));
const interactions_1 = __importDefault(require("./routes/interactions"));
const recommendations_1 = __importDefault(require("./routes/recommendations"));
const auth_1 = __importDefault(require("./routes/auth"));
app.use("/events", events_1.default);
app.use("/users", users_1.default);
app.use("/location", location_1.default);
app.use("/interactions", interactions_1.default);
app.use("/recommendations", recommendations_1.default);
app.use("/auth", auth_1.default);
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
});
//# sourceMappingURL=index.js.map