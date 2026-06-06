"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const dotenv_1 = __importDefault(require("dotenv"));
dotenv_1.default.config();
const supabase_1 = require("../db/supabase");
async function main() {
    const city = process.argv[2] ?? "ekb";
    const { data, error } = await supabase_1.supabase
        .from("events")
        .select("venue")
        .eq("city", city);
    if (error)
        throw error;
    const counts = new Map();
    for (const row of data ?? []) {
        const c = row.venue ?? "(no venue)";
        counts.set(c, (counts.get(c) ?? 0) + 1);
    }
    console.log(`city=${city}, total=${data?.length}, venues with >=5:`);
    [...counts.entries()]
        .sort((a, b) => b[1] - a[1])
        .forEach(([c, n]) => console.log(`  ${c}: ${n}`));
}
main().catch((e) => {
    console.error(e);
    process.exit(1);
});
//# sourceMappingURL=catCounts.js.map