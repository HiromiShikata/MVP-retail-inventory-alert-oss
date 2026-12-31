import { mkdir, writeFile } from "node:fs/promises";

const start = Date.parse("2025-12-21T00:00:00.000Z");
const rows = Array.from({ length: 52 }, (_, index) => [
  new Date(start + index * 7 * 86400000).toISOString().slice(0, 10),
  (index * 17 + 23) % 101,
]);
const csv = ["週,fictional-search-term: (日本)", ...rows.map(([week, value]) => `${week},${value}`)].join("\n") + "\n";
await mkdir("data/google-trends", { recursive: true });
await writeFile("data/google-trends/fictional-search-term.csv", csv);
