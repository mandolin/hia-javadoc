const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");

const resultPath = path.resolve("dist/standalone/javadoc.producer-result.json");
const extractionPath = path.resolve("dist/standalone/standalone-example.javadoc.json");
const hiaPath = path.resolve("dist/standalone/standalone-example.hia.json");

assert.ok(fs.existsSync(resultPath), "Standalone producer result is missing. Run npm run smoke:standalone first.");
assert.ok(fs.existsSync(extractionPath), "Standalone JavaDoc extraction is missing.");
assert.ok(fs.existsSync(hiaPath), "Standalone HIA document is missing.");

const result = JSON.parse(fs.readFileSync(resultPath, "utf8"));
assert.equal(result.status, "success");
assert.ok(result.produced.some((entry) => entry.kind === "javadoc-extraction"));
assert.ok(result.produced.some((entry) => entry.kind === "hia-document"));

console.log("Standalone JavaDoc smoke check passed.");
