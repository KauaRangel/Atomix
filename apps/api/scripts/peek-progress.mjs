import { readFileSync } from "node:fs";

const j = JSON.parse(readFileSync("/usr/src/app/data/playback-progress.json", "utf8"));
const rows = [];
for (const entries of Object.values(j.profiles || {})) {
  for (const [k, v] of Object.entries(entries)) {
    if (k.includes("content:") || k.startsWith("addon:")) {
      rows.push({
        k,
        pos: v.positionSeconds,
        dur: v.durationSeconds,
        at: v.updatedAt,
      });
    }
  }
}
rows.sort((a, b) => b.at.localeCompare(a.at));
console.log(JSON.stringify(rows.slice(0, 30), null, 2));
