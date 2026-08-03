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
const hia = JSON.parse(fs.readFileSync(hiaPath, "utf8"));
assert.equal(result.status, "success");
assert.equal(result.producer.version, "0.1.1");
assert.ok(result.produced.some((entry) => entry.kind === "javadoc-extraction"));
assert.ok(result.produced.some((entry) => entry.kind === "hia-document"));
assert.equal(hia.metadata.sourcePresentation.contract, "javadoc-source-presentation");
assert.equal(hia.metadata.sourcePresentation.selectedMode, "link");
assert.equal(hia.metadata.sourcePresentation.linkTemplateConfigured, false);
assert.equal(hia.metadata.sourcePresentation.accessibility.status, "not-applicable");
assert.ok(hia.symbols.some((symbol) => symbol.source));
assert.ok(hia.symbols.filter((symbol) => symbol.source).every((symbol) => symbol.source.definedIn.link.enabled === false));
assert.equal(JSON.stringify(hia).includes('"sourcesContent"'), false);
assert.equal(JSON.stringify(hia).includes('"fetchUrl"'), false);

console.log("Standalone JavaDoc smoke check passed.");
