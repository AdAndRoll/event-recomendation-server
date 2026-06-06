"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const dotenv_1 = __importDefault(require("dotenv"));
dotenv_1.default.config();
const processEventEmbeddings_1 = require("../services/processEventEmbeddings");
async function main() {
    const city = process.argv[2] ?? "ekb";
    const limit = Number(process.argv[3] ?? "100");
    const result = await (0, processEventEmbeddings_1.processEventsWithoutEmbeddings)(limit, city);
    console.log(`city=${city} processed=${result.processed} saved=${result.embeddingsSaved} errors=${result.errors.length}`);
    if (result.errors.length)
        console.log(JSON.stringify(result.errors.slice(0, 3), null, 2));
}
main().catch((e) => {
    console.error(e);
    process.exit(1);
});
//# sourceMappingURL=embedCity.js.map