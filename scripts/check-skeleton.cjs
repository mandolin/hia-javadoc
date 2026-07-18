const fs = require("node:fs");
const assert = require("node:assert/strict");

const requiredPaths = [
  "README.md",
  "THIRD_PARTY_NOTICES.md",
  "packages/javadoc-spec/src/index.mjs",
  "packages/java-doc-extractor/src/index.mjs",
  "packages/java-doc-extractor/tools/HiaJavadocExtractor/src/hia/javadoc/HiaJavadocExtractor.java",
  "packages/javadoc-adapter/src/index.mjs",
  "packages/javadoc-runner/src/index.mjs",
  "packages/javadoc-runner/src/cli.mjs",
  "packages/javadoc-producer/src/index.mjs",
  "fixtures/java/src/com/example/docs/ProfileService.java",
  "examples/standalone/javadoc.config.json",
  "dev/roadmap.md",
  "ai/README.md"
];

for (const requiredPath of requiredPaths) {
  assert.ok(fs.existsSync(requiredPath), `Missing required path: ${requiredPath}`);
}

console.log("JavaDoc skeleton check passed.");
