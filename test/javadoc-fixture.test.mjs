import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { extractJavaDoc } from "../packages/java-doc-extractor/src/index.mjs";
import { javadocExtractionToHiaDocument } from "../packages/javadoc-adapter/src/index.mjs";
import { runJavaDoc } from "../packages/javadoc-runner/src/index.mjs";
import { javadocProducer } from "../packages/javadoc-producer/src/index.mjs";

const repoRoot = path.resolve(fileURLToPath(new URL("..", import.meta.url)));

test("extracts JavaDoc comments through the official Doclet helper", async () => {
  const tempRoot = await mkdtemp(path.join(os.tmpdir(), "hia-javadoc-test-"));
  try {
    const outputPath = path.join(tempRoot, "example.javadoc.json");
    const artifact = extractJavaDoc({
      workspaceRoot: repoRoot,
      sourceRoots: ["fixtures/java/src"],
      packages: ["com.example.docs"],
      outputPath
    });

    assert.equal(artifact.contract, "javadoc-extraction");
    assert.ok(artifact.symbols.some((symbol) => symbol.kind === "java-method" && symbol.name === "displayName"));
    assert.ok(
      artifact.symbols.some((symbol) =>
        (symbol.comment?.tags ?? []).some((tag) => tag.name === "return" && tag.text.includes("display name"))
      )
    );

    const hia = javadocExtractionToHiaDocument(artifact, { title: "Fixture JavaDoc" });
    assert.equal(hia.profile.id, "javadoc");
    assert.ok(Array.isArray(hia.nodes[0].symbolIds));
    assert.ok(!("children" in hia.nodes[0]));
    assert.ok(hia.symbols.every((symbol) => symbol.name));
    assert.ok(hia.symbols.every((symbol) => !("summary" in symbol) || symbol.summary));
    assert.ok(hia.symbols.some((symbol) => symbol.source?.definedIn?.language === "java"));
  } finally {
    await rm(tempRoot, { force: true, recursive: true });
  }
});

test("runs JavaDoc producer through the standalone runner", async () => {
  const tempRoot = await mkdtemp(path.join(os.tmpdir(), "hia-javadoc-runner-"));
  try {
    const result = await runJavaDoc({
      workspaceRoot: repoRoot,
      outputDirectory: tempRoot,
      inputs: [
        {
          kind: "java-source-root",
          sourceRoot: "fixtures/java/src",
          packages: ["com.example.docs"],
          artifactBasePath: "fixture"
        }
      ]
    });

    assert.equal(result.status, "success");
    assert.ok(result.produced.some((entry) => entry.kind === "hia-document"));
  } finally {
    await rm(tempRoot, { force: true, recursive: true });
  }
});

test("exposes a HIA producer descriptor", () => {
  assert.equal(javadocProducer.id, "javadoc");
  assert.ok(javadocProducer.inputKinds.includes("java-source-root"));
  assert.equal(typeof javadocProducer.produce, "function");
});
