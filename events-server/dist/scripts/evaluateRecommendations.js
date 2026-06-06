"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const dotenv_1 = __importDefault(require("dotenv"));
dotenv_1.default.config();
const offlineEval_1 = require("./lib/offlineEval");
function parseArgs() {
    const args = process.argv.slice(2);
    const options = { k: 10, minUsers: 1 };
    for (const arg of args) {
        if (arg.startsWith("--k=")) {
            options.k = Number(arg.slice("--k=".length));
        }
        else if (arg.startsWith("--city=")) {
            options.city = arg.slice("--city=".length);
        }
        else if (arg.startsWith("--min-users=")) {
            options.minUsers = Number(arg.slice("--min-users=".length));
        }
    }
    if (!Number.isFinite(options.k) || options.k <= 0) {
        throw new Error("--k must be a positive number");
    }
    return options;
}
async function main() {
    const options = parseArgs();
    const data = await (0, offlineEval_1.loadData)(options.city);
    const contexts = await (0, offlineEval_1.buildUserContexts)(data);
    const embeddingCount = (0, offlineEval_1.buildEmbeddingMap)(data.embeddings).size;
    if (contexts.length < options.minUsers) {
        console.warn(`Only ${contexts.length} users evaluated. Add interactions or lower --min-users.`);
    }
    console.log(`\nOffline recommendation evaluation`);
    console.log(`city=${options.city ?? "all"} k=${options.k}`);
    console.log(`events=${data.events.length}`);
    console.log(`usersWithHoldout=${contexts.length}`);
    console.log(`eventEntities=${data.entities.length}`);
    console.log(`eventEmbeddings=${embeddingCount}\n`);
    const variants = ["baseline", "entities", "semantic", "full"];
    const table = variants.map((variant) => {
        const metrics = (0, offlineEval_1.evaluateWeights)(contexts, (0, offlineEval_1.variantWeights)(variant), options.k);
        return {
            variant,
            precisionAtK: metrics.precision.toFixed(4),
            recallAtK: metrics.recall.toFixed(4),
            ndcgAtK: metrics.ndcg.toFixed(4),
            hitRateAtK: metrics.hitRate.toFixed(4),
            mrr: metrics.mrr.toFixed(4),
        };
    });
    console.table(table);
}
main().catch((err) => {
    console.error("Evaluation failed:", err);
    process.exit(1);
});
//# sourceMappingURL=evaluateRecommendations.js.map