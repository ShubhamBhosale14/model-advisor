#!/usr/bin/env node
// Copies the shared data files into each package so both ship the same catalog and rules.
// Run with --check to fail when a package copy has drifted from data/.
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const files = ["catalog.json", "rules.json"];
const targets = ["packages/ts/data", "packages/python/model_advisor/data"];
const check = process.argv.includes("--check");

let drift = false;
for (const target of targets) {
  mkdirSync(join(root, target), { recursive: true });
  for (const file of files) {
    const source = readFileSync(join(root, "data", file), "utf8");
    const destination = join(root, target, file);
    const current = existsSync(destination) ? readFileSync(destination, "utf8") : undefined;
    if (current === source) continue;
    if (check) {
      console.error(`Out of date: ${target}/${file}`);
      drift = true;
    } else {
      writeFileSync(destination, source);
      console.log(`Updated ${target}/${file}`);
    }
  }
}

if (drift) {
  console.error("Run `node scripts/sync-data.mjs` and commit the result.");
  process.exitCode = 1;
}
