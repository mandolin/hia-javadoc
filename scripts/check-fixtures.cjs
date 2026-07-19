const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");

const out = path.resolve("fixtures/out");
const extractionPath = path.join(out, "example-docs.javadoc.json");
const hiaPath = path.join(out, "example-docs.hia.json");
const resultPath = path.join(out, "javadoc.producer-result.json");

const extraction = readJson(extractionPath);
const hia = readJson(hiaPath);
const result = readJson(resultPath);

assert.equal(extraction.contract, "javadoc-extraction");
assert.equal(extraction.version, "0.1.0-draft");
assert.equal(extraction.sourcesContentPolicy, "none");
assert.ok(Array.isArray(extraction.symbols));
assert.ok(extraction.symbols.length >= 6);
assert.ok(extraction.symbols.some((symbol) => symbol.kind === "java-type" && symbol.name === "ProfileService"));
assert.ok(extraction.symbols.some((symbol) => symbol.kind === "java-method" && symbol.name === "displayName"));
assert.ok(extraction.symbols.some((symbol) => symbol.kind === "java-field" && symbol.name === "name"));
assert.ok(
  extraction.symbols.some((symbol) =>
    (symbol.comment?.tags ?? []).some((tag) => tag.name === "param" && tag.subject === "profile")
  )
);

for (const symbol of extraction.symbols) {
  assert.ok(!("sourcesContent" in symbol));
  if (symbol.source?.path) {
    assert.equal(path.isAbsolute(symbol.source.path), false);
  }
}

assert.equal(hia.schemaVersion, "0.2.0");
assert.equal(hia.profile.id, "javadoc");
assert.ok(hia.symbols.length >= extraction.symbols.length);
assert.ok(Array.isArray(hia.nodes[0].symbolIds), "HIA root node must reference symbols through symbolIds.");
assert.ok(!("children" in hia.nodes[0]), "HIA root node must not use string children.");
for (const symbol of hia.symbols) {
  assert.ok(symbol.name, `HIA symbol must have a non-empty name: ${symbol.id}`);
  assert.ok(!("summary" in symbol) || symbol.summary, `HIA symbol summary must be omitted or non-empty: ${symbol.id}`);
}
assert.equal(result.contract, "documentation-producer-result");
assert.equal(result.status, "success");

console.log("JavaDoc fixture check passed.");

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}
