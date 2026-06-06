"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const dotenv_1 = __importDefault(require("dotenv"));
dotenv_1.default.config();
const offlineEval_1 = require("./lib/offlineEval");
const DEFAULT_ENTITY_GRID = [0, 0.5, 1, 1.5, 2, 3];
const DEFAULT_SEM_GRID = [0, 1, 2, 3, 4, 5, 6];
const ALL_NORMS = ["none", "minmax", "zscore"];
function parseGrid(value, fallback) {
    const parsed = value
        .split(",")
        .map((v) => Number(v.trim()))
        .filter((v) => Number.isFinite(v));
    return parsed.length ? parsed : fallback;
}
function parseArgs() {
    const args = process.argv.slice(2);
    const options = {
        k: 10,
        metric: "ndcg",
        entityGrid: DEFAULT_ENTITY_GRID,
        semGrid: DEFAULT_SEM_GRID,
        top: 8,
        norms: ALL_NORMS,
    };
    for (const arg of args) {
        if (arg.startsWith("--k="))
            options.k = Number(arg.slice("--k=".length));
        else if (arg.startsWith("--city="))
            options.city = arg.slice("--city=".length);
        else if (arg.startsWith("--metric=")) {
            options.metric = arg.slice("--metric=".length);
        }
        else if (arg.startsWith("--entity-grid="))
            options.entityGrid = parseGrid(arg.slice("--entity-grid=".length), DEFAULT_ENTITY_GRID);
        else if (arg.startsWith("--sem-grid="))
            options.semGrid = parseGrid(arg.slice("--sem-grid=".length), DEFAULT_SEM_GRID);
        else if (arg.startsWith("--top="))
            options.top = Number(arg.slice("--top=".length));
        else if (arg.startsWith("--norm=")) {
            const value = arg.slice("--norm=".length);
            options.norms = value === "all" ? ALL_NORMS : value.split(",");
        }
    }
    if (!Number.isFinite(options.k) || options.k <= 0) {
        throw new Error("--k must be a positive number");
    }
    return options;
}
function runGrid(contexts, options, norm) {
    const results = [];
    for (const wEntity of options.entityGrid) {
        for (const wSem of options.semGrid) {
            const weights = { wEntity, wSem };
            const metrics = (0, offlineEval_1.evaluateWeights)(contexts, weights, options.k, norm);
            results.push({ norm, wEntity, wSem, metrics });
        }
    }
    results.sort((a, b) => b.metrics[options.metric] - a.metrics[options.metric]);
    return results;
}
async function main() {
    const options = parseArgs();
    const data = await (0, offlineEval_1.loadData)(options.city);
    const contexts = await (0, offlineEval_1.buildUserContexts)(data);
    console.log(`\nWeight tuning (grid search) with normalization`);
    console.log(`city=${options.city ?? "all"} k=${options.k} metric=${options.metric}`);
    console.log(`usersWithHoldout=${contexts.length}`);
    console.log(`entity grid: [${options.entityGrid.join(", ")}]`);
    console.log(`sem grid:    [${options.semGrid.join(", ")}]`);
    console.log(`norm modes:  [${options.norms.join(", ")}]`);
    console.log(`combinations: ${options.entityGrid.length * options.semGrid.length} × ${options.norms.length} norms\n`);
    const def = (0, offlineEval_1.evaluateWeights)(contexts, offlineEval_1.DEFAULT_WEIGHTS, options.k, "none");
    const summary = [];
    let overallBest = null;
    for (const norm of options.norms) {
        const results = runGrid(contexts, options, norm);
        const best = results[0];
        if (!overallBest || best.metrics[options.metric] > overallBest.metrics[options.metric]) {
            overallBest = best;
        }
        console.log(`\n=== norm=${norm} — top ${options.top} by ${options.metric}@${options.k} ===`);
        console.table(results.slice(0, options.top).map((r) => ({
            wEntity: r.wEntity,
            wSem: r.wSem,
            precisionAtK: r.metrics.precision.toFixed(4),
            recallAtK: r.metrics.recall.toFixed(4),
            ndcgAtK: r.metrics.ndcg.toFixed(4),
            hitRateAtK: r.metrics.hitRate.toFixed(4),
            mrr: r.metrics.mrr.toFixed(4),
        })));
        summary.push({
            norm,
            wEntity: best.wEntity,
            wSem: best.wSem,
            ndcgAtK: best.metrics.ndcg.toFixed(4),
            mrr: best.metrics.mrr.toFixed(4),
            hitRateAtK: best.metrics.hitRate.toFixed(4),
        });
    }
    console.log(`\n=== Best per normalization mode (by ${options.metric}@${options.k}) ===`);
    console.table(summary);
    console.log(`\nDefault (norm=none, wEntity=${offlineEval_1.DEFAULT_WEIGHTS.wEntity}, wSem=${offlineEval_1.DEFAULT_WEIGHTS.wSem}) → ` +
        `${options.metric}@${options.k}=${def[options.metric].toFixed(4)}`);
    if (overallBest) {
        const improvement = overallBest.metrics[options.metric] - def[options.metric];
        const pct = def[options.metric] > 0 ? (improvement / def[options.metric]) * 100 : 0;
        console.log(`Overall best: norm=${overallBest.norm}, wEntity=${overallBest.wEntity}, ` +
            `wSem=${overallBest.wSem} → ${options.metric}@${options.k}=` +
            `${overallBest.metrics[options.metric].toFixed(4)} (+${improvement.toFixed(4)}, ${pct.toFixed(1)}%)`);
    }
}
main().catch((err) => {
    console.error("Weight tuning failed:", err);
    process.exit(1);
});
//# sourceMappingURL=tuneWeights.js.map