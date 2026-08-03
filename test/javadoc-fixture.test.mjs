import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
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
    assert.equal(hia.metadata.sourcePresentation.contract, "javadoc-source-presentation");
    assert.equal(hia.metadata.sourcePresentation.version, "0.1.0-draft");
    assert.equal(hia.metadata.sourcePresentation.selectedMode, "link");
    assert.equal(hia.metadata.sourcePresentation.linkTemplateConfigured, false);
    assert.equal(hia.metadata.sourcePresentation.accessibility.status, "not-applicable");
    assert.ok(
      hia.symbols.some(
        (symbol) => symbol.metadata.sourcePresentation.resolution.status === "metadata-only"
      )
    );
    assert.ok(
      hia.symbols.some(
        (symbol) => symbol.metadata.sourcePresentation.confidence.level === "high"
      )
    );
    assert.ok(
      hia.symbols.every(
        (symbol) => symbol.metadata.sourcePresentation.provenance.sourceTool === "jdk.javadoc.doclet.Doclet"
      )
    );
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
      defaultLocale: "zh-cn",
      sourcePresentation: {
        mode: "link",
        sourceLinkTemplate: "https://example.test/java/{gitRevision}/{path}#L{line}",
        gitRevision: "runner-revision",
        openMode: "new-tab"
      },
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
    assert.equal(result.producer.version, "0.1.1");

    const hia = JSON.parse(await readFile(path.join(tempRoot, "fixture.hia.json"), "utf8"));
    assert.equal(hia.defaultLocale, "zh-CN");
    assert.equal(hia.metadata.sourcePresentation.revisionBound, true);
    assert.ok(
      hia.symbols.some(
        (symbol) => symbol.source?.definedIn?.link?.lineUrl?.includes("runner-revision")
      )
    );
    assert.ok(
      hia.symbols.some(
        (symbol) => symbol.metadata.sourcePresentation.resolution.status === "resolved"
      )
    );
  } finally {
    await rm(tempRoot, { force: true, recursive: true });
  }
});

test("exposes a HIA producer descriptor", () => {
  assert.equal(javadocProducer.id, "javadoc");
  assert.equal(javadocProducer.version, "0.1.1");
  assert.ok(javadocProducer.inputKinds.includes("java-source-root"));
  assert.equal(typeof javadocProducer.produce, "function");
});

test("keeps source links and symbol identity stable across content locales", () => {
  const artifact = createSourcePresentationArtifact();
  const sourcePresentation = {
    mode: "link",
    sourceLinkTemplate: "https://example.test/repository/blob/{gitRevision}/{path}#L{line}",
    gitRevision: "fixture-revision",
    openMode: "new-tab"
  };

  const english = javadocExtractionToHiaDocument(artifact, {
    defaultLocale: "en",
    sourcePresentation
  });
  const chinese = javadocExtractionToHiaDocument(artifact, {
    defaultLocale: "zh-cn",
    sourcePresentation
  });
  const englishSymbol = english.symbols[0];
  const chineseSymbol = chinese.symbols[0];

  assert.equal(chinese.defaultLocale, "zh-CN");
  assert.equal(chinese.metadata.sourcePresentation.locale.uiLocale, null);
  assert.equal(chinese.metadata.sourcePresentation.locale.identityLocaleStable, true);
  assert.equal(chinese.metadata.sourcePresentation.accessibility.status, "not-applicable");
  assert.equal(englishSymbol.id, chineseSymbol.id);
  assert.equal(englishSymbol.source.definedIn.relativePath, chineseSymbol.source.definedIn.relativePath);
  assert.equal(englishSymbol.source.definedIn.link.lineUrl, chineseSymbol.source.definedIn.link.lineUrl);
  assert.equal(
    englishSymbol.source.definedIn.link.lineUrl,
    "https://example.test/repository/blob/fixture-revision/src/com/example/docs/ProfileService.java#L8"
  );
  assert.deepEqual(englishSymbol.metadata.sourcePresentation.resolution, {
    status: "resolved",
    reason: "source-link-template-expanded"
  });
  assert.deepEqual(englishSymbol.metadata.sourcePresentation.confidence, {
    level: "high",
    basis: "official-doclet-tree-position"
  });
  assert.deepEqual(englishSymbol.metadata.sourcePresentation.provenance, {
    sourceTool: "jdk.javadoc.doclet.Doclet",
    activity: "javadoc-doclet-extraction",
    rangeSource: "javadoc-doclet-tree"
  });
  assert.equal(englishSymbol.source.mode, "link");
  assert.equal(englishSymbol.source.definedIn.link.enabled, true);
  assert.equal(englishSymbol.source.definedIn.link.openMode, "new-tab");

  const serialized = JSON.stringify(english);
  assert.equal(serialized.includes("sourceLinkTemplate"), false);
  assert.equal(serialized.includes("{path}"), false);
  assert.equal(serialized.includes('"sourcesContent"'), false);
  assert.equal(serialized.includes('"fetchUrl"'), false);
  assert.equal(english.metadata.sourcePresentation.privacy.fetchEnabled, false);
});

test("supports explicit source disablement without dropping public-safe provenance", () => {
  const document = javadocExtractionToHiaDocument(createSourcePresentationArtifact(), {
    sourcePresentation: { mode: "none" }
  });
  const symbol = document.symbols[0];

  assert.equal(document.metadata.sourcePresentation.selectedMode, "none");
  assert.equal(symbol.source.mode, "none");
  assert.equal("link" in symbol.source.definedIn, false);
  assert.deepEqual(symbol.metadata.sourcePresentation.resolution, {
    status: "disabled",
    reason: "source-presentation-disabled"
  });
  assert.equal(symbol.metadata.sourcePresentation.confidence.level, "high");
  assert.equal(symbol.metadata.sourcePresentation.provenance.rangeSource, "javadoc-doclet-tree");
});

test("rejects unsafe or ambiguous source presentation input", () => {
  const artifact = createSourcePresentationArtifact();

  assert.throws(
    () => javadocExtractionToHiaDocument(artifact, {
      sourcePresentation: {
        mode: "link",
        sourceLinkTemplate: "http://example.test/{gitRevision}/{path}",
        gitRevision: "fixture-revision"
      }
    }),
    /credential-free HTTPS/
  );
  assert.throws(
    () => javadocExtractionToHiaDocument(artifact, {
      sourcePresentation: {
        mode: "link",
        sourceLinkTemplate: "https://example.test/{gitRevision}/{path}"
      }
    }),
    /configured together/
  );
  assert.throws(
    () => javadocExtractionToHiaDocument(artifact, {
      sourcePresentation: {
        mode: "link",
        sourceLinkTemplate: "https://example.test/{gitRevision}/{path}?token={credential}",
        gitRevision: "fixture-revision"
      }
    }),
    /Unsupported sourceLinkTemplate placeholder/
  );
  assert.throws(
    () => javadocExtractionToHiaDocument(artifact, {
      sourcePresentation: {
        mode: "link",
        sourceLinkTemplate: "https://example.test/{gitRevision}/{path}?access_token=secret",
        gitRevision: "fixture-revision"
      }
    }),
    /credential-like query parameters/
  );
  assert.throws(
    () => javadocExtractionToHiaDocument(
      createSourcePresentationArtifact({ path: "K:\\private\\ProfileService.java" })
    ),
    /absolute, URI, UNC, or traversal path/
  );
  assert.throws(
    () => javadocExtractionToHiaDocument(artifact, { defaultLocale: "not_a_locale" }),
    /Invalid defaultLocale/
  );
});

/**
 * 构造不依赖 JDK 进程的最小 JavaDoc artifact，用于精确验证 presentation policy。
 *
 * @param {object} [sourceOverrides] <lang><zh-CN>覆盖默认 public-safe source location 的字段。</zh-CN><en>Fields overriding the default public-safe source location.</en></lang>
 * @returns {object} <lang><zh-CN>最小 `javadoc-extraction` fixture。</zh-CN><en>Minimal `javadoc-extraction` fixture.</en></lang>
 * @lang zh-CN 该 fixture 只含合成 metadata，不含源码正文、凭据、真实 revision 或工作区路径。
 * @lang en This fixture contains only synthetic metadata, without source bodies, credentials, real revisions, or workspace paths.
 */
function createSourcePresentationArtifact(sourceOverrides = {}) {
  return {
    contract: "javadoc-extraction",
    version: "0.1.0-draft",
    sourcesContentPolicy: "none",
    symbols: [
      {
        id: "java:com.example.docs.ProfileService:ProfileService",
        kind: "java-type",
        elementKind: "CLASS",
        name: "ProfileService",
        qualifiedName: "com.example.docs.ProfileService",
        signature: "ProfileService",
        comment: {
          kind: "traditional",
          summary: "Profile service.",
          body: "",
          tags: []
        },
        source: {
          path: "src/com/example/docs/ProfileService.java",
          range: {
            start: { line: 8, column: 1 },
            end: { line: 10, column: 3 }
          },
          rangeSource: "javadoc-doclet-tree",
          ...sourceOverrides
        }
      }
    ],
    diagnostics: []
  };
}
