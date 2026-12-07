// Usage: node scripts/bump-version.mjs <patch|minor|major|x.y.z>
// Keeps the root, server and client package.json and package-lock.json on one version.
import { readFileSync, writeFileSync } from "node:fs";

const arg = process.argv[2];
const files = ["package.json", "server/package.json", "client/package.json"];
const read = (f) => { const raw = readFileSync(f, "utf8"); return { raw, json: JSON.parse(raw), eol: raw.includes("\r\n") ? "\r\n" : "\n" }; };
const write = (f, { json, eol }) => writeFileSync(f, JSON.stringify(json, null, 2).replace(/\n/g, eol) + eol);

const root = read("package.json");
const [major, minor, patch] = root.json.version.split(".").map(Number);
const next = { patch: `${major}.${minor}.${patch + 1}`, minor: `${major}.${minor + 1}.0`, major: `${major + 1}.0.0` }[arg] ?? arg;
if (!/^\d+\.\d+\.\d+$/.test(next ?? "")) { console.error("Usage: node scripts/bump-version.mjs <patch|minor|major|x.y.z>"); process.exit(1); }

for (const f of files) { const p = read(f); p.json.version = next; write(f, p); }
const lock = read("package-lock.json");
lock.json.version = next;
for (const key of ["", "server", "client"]) if (lock.json.packages?.[key]) lock.json.packages[key].version = next;
write("package-lock.json", lock);
console.log(`${root.json.version} -> ${next}`);
