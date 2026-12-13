import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { extractJavaDoc, validateJavaDocSourceInputs } from "../packages/java-doc-extractor/src/index.mjs";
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
    assert.equal(result.workspaceRoot, repoRoot);
    const receipt = JSON.parse(await readFile(path.join(tempRoot, "javadoc.producer-result.json"), "utf8"));
    assert.equal(receipt.workspaceRoot, ".");
    assert.ok(receipt.produced.every(({ path: locator }) => !path.isAbsolute(locator)));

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

/**
 * @lang zh-CN 旧工件中无树位置、旧零值及残缺范围均可读取，且只保留可验证的源码位置。
 * @lang en Legacy artifacts with no tree, zero sentinels or incomplete ranges remain readable and retain only verifiable source coordinates.
 */
test("normalizes legacy source positions without inventing an anchor", () => {
  const partialPath = "src/Coordinates.java";
  const response = javadocExtractionToHiaDocument({
    contract: "javadoc-extraction",
    version: "0.1.0-draft",
    symbols: [
      { id: "module", source: null },
      { id: "implicit", source: { path: partialPath, range: { start: { line: 0, column: 0 }, end: { line: 0, column: 0 } } } },
      { id: "line-only", source: { path: partialPath, range: { start: { line: 6, column: 0 }, end: { line: 9, column: -1 } } } },
      { id: "reversed", source: { path: partialPath, range: { start: { line: 8, column: 4 }, end: { line: 8, column: 2 } } } },
      { id: "precise", source: { path: partialPath, rangeSource: "javadoc-doclet-tree", range: { start: { line: 10, column: 3 }, end: { line: 10, column: 8 } } } },
      { id: "unsafe-line-number", source: { path: partialPath, range: { start: { line: Number.MAX_SAFE_INTEGER + 1 } } } }
    ]
  }, {
    sourcePresentation: {
      sourceLinkTemplate: "https://example.test/{gitRevision}/{path}#L{line}",
      gitRevision: "known"
    }
  });
  const [missing, implicit, partial, reversed, precise, unsafe] = response.symbols;
  assert.ok(!Object.hasOwn(missing, "source"));
  for (const node of [implicit, unsafe]) {
    assert.ok(!Object.hasOwn(node, "source"));
    assert.deepEqual(node.metadata.sourceFile, { relativePath: partialPath });
    assert.equal(node.metadata.sourcePresentation.link.enabled, false);
  }
  assert.deepEqual(partial.source.definedIn.position, { line: 6 });
  assert.equal(partial.source.definedIn.link.lineUrl, "https://example.test/known/src/Coordinates.java#L6");
  assert.ok(!Object.hasOwn(partial.source.definedIn, "range"));
  assert.deepEqual(reversed.source.definedIn.position, { line: 8, column: 4 });
  assert.ok(!Object.hasOwn(reversed.source.definedIn, "range"));
  assert.deepEqual(precise.source.definedIn.range, {
    start: { line: 10, column: 3 },
    end: { line: 10, column: 8 }
  });

  const [fileOnly] = javadocExtractionToHiaDocument({
    contract: "javadoc-extraction",
    version: "0.1.0-draft",
    symbols: [{ id: "file-only", source: { path: partialPath } }]
  }, {
    sourcePresentation: {
      sourceLinkTemplate: "https://example.test/{gitRevision}/{path}",
      gitRevision: "known"
    }
  }).symbols;
  assert.ok(!Object.hasOwn(fileOnly, "source"));
  assert.equal(fileOnly.metadata.sourceFile.link.fileUrl, "https://example.test/known/src/Coordinates.java");
});

/**
 * @lang zh-CN 包选择和显式文件都遵守 Java 可见性，公开类型内的私有成员和非公开类型的公共成员均不进入产物。
 * @lang en Package and explicit-file selection honor Java accessibility, omitting private members and public members of inaccessible types.
 */
test("publishes only accessible Java API symbols", async () => {
  const tempRoot = await mkdtemp(path.join(os.tmpdir(), "hia-javadoc-visibility-"));
  try {
    const sourceRoot = path.join(tempRoot, "src", "demo");
    const sourceFile = path.join(sourceRoot, "Subject.java");
    await mkdir(sourceRoot, { recursive: true });
    await writeFile(sourceFile, `package demo;
      /** Visible API. */ public class Subject {
        /** Public canary. */ public void publicMember() {}
        /** Protected canary. 受保护成员 😀。
         * @return 真实返回值
         */ protected int protectedMember() { return 1; }
        /** Private canary. */ private void privateMember() {}
        /** Package canary. */ void packageMember() {}
        /** Hidden type canary. */ private static class Hidden {
          /** Hidden child canary. */ public void publicChild() {}
        }
      }
      /** Hidden top canary. */ class Internal {
        /** Hidden arm canary. */ public void publicArm() {}
      }`);
    for (const [kind, selection] of [["packages", { packages: ["demo"] }], ["file", { sourceFiles: [sourceFile] }]]) {
      const extraction = extractJavaDoc({
        workspaceRoot: tempRoot, sourceRoots: ["src"], outputPath: path.join(tempRoot, kind + ".json"), ...selection
      });
      const protectedMember = extraction.symbols.find(({ name }) => name === "protectedMember");
      assert.match(protectedMember.comment.body, /受保护成员 😀/);
      assert.equal(protectedMember.comment.tags[0].text, "真实返回值");
      const hia = javadocExtractionToHiaDocument(extraction);
      for (const artifact of [extraction, hia]) {
        assert.ok(artifact.symbols.some((symbol) => symbol.name === "protectedMember"));
        assert.ok(artifact.symbols.some((symbol) => symbol.name === "publicMember"));
        assert.doesNotMatch(JSON.stringify(artifact), /privateMember|packageMember|Hidden|Internal|Private canary|Package canary/);
      }
      assert.ok(extraction.symbols.some((symbol) => symbol.source?.path && !("range" in symbol.source)));
      assert.ok(extraction.symbols.every((symbol) => !symbol.source?.range ||
        [symbol.source.range.start, symbol.source.range.end].every(({ line, column }) => line > 0 && column > 0)));
    }
  } finally {
    await rm(tempRoot, { force: true, recursive: true });
  }
});

/**
 * @lang zh-CN 直接、相对、链接和包搜索入口必须在编译或清理旧产物前拒绝越界。
 * @lang en Direct, relative, linked, and package search inputs must reject escapes before helper compilation or output cleanup.
 */
test("rejects out-of-workspace Java input before creating or cleaning artifacts", async () => {
  const tempRoot = await mkdtemp(path.join(os.tmpdir(), "hia-javadoc-boundary-"));
  try {
    const workspaceRoot = path.join(tempRoot, "workspace");
    const sourceRoot = path.join(workspaceRoot, "src");
    const outside = path.join(tempRoot, "outside");
    const detached = path.join(outside, "Detached.java");
    const outputPath = path.join(workspaceRoot, "new-output", "artifact.json");
    const helperBuildDirectory = path.join(workspaceRoot, "new-helper");
    await mkdir(sourceRoot, { recursive: true });
    await mkdir(outside);
    await writeFile(detached, "package leak; /** Outside canary. */ public class Detached {}");
    const directoryLink = process.platform === "win32" ? "junction" : "dir";
    await symlink(outside, path.join(sourceRoot, "leak"), directoryLink);
    const workspaceAlias = path.join(tempRoot, "authorized-alias");
    await symlink(workspaceRoot, workspaceAlias, directoryLink);
    await writeFile(path.join(sourceRoot, "Local.java"), "/** In bounds. */ public class Local {}");
    const local = validateJavaDocSourceInputs({
      workspaceRoot: workspaceAlias,
      sourceRoots: [path.join(workspaceAlias, "src")],
      sourceFiles: ["src/Local.java"]
    });
    assert.equal(local.sourceFiles[0], path.join(local.workspaceRoot, "src", "Local.java"));

    const base = { workspaceRoot, sourceRoots: ["src"], outputPath, helperBuildDirectory };
    for (const selection of [
      { sourceFiles: [detached] },
      { sourceFiles: ["../outside/Detached.java"] },
      { sourceFiles: ["src/leak/Detached.java"] },
      { sourceRoots: [outside], packages: ["leak"] },
      { packages: ["leak"] },
      { packages: ["@outside"] }
    ]) {
      assert.throws(() => extractJavaDoc({ ...base, ...selection }), /JAVADOC_(SOURCE|PACKAGE)_/);
    }
    await assert.rejects(stat(outputPath), { code: "ENOENT" });
    await assert.rejects(stat(helperBuildDirectory), { code: "ENOENT" });

    const existingOutputs = path.join(workspaceRoot, "saved");
    const marker = path.join(existingOutputs, "existing.json");
    await mkdir(existingOutputs);
    await writeFile(marker, "existing");
    await assert.rejects(runJavaDoc({
      workspaceRoot,
      outputDirectory: existingOutputs,
      inputs: [
        { kind: "java-source-root", sourceRoot: "src", packages: ["not.a.real.package"] },
        { kind: "java-source-root", sourceRoot: "src", packages: ["leak"] }
      ]
    }), /JAVADOC_SOURCE_/);
    assert.equal(await readFile(marker, "utf8"), "existing");
  } finally {
    await rm(tempRoot, { force: true, recursive: true });
  }
});

/**
 * @lang zh-CN 真实 JDK 文档树的精确引用、菱形去重及多供体诊断。
 * @lang en Exercises exact references, diamond inheritance, and multiple-donor diagnostics through real JDK doc trees.
 */
test("resolves native links and inherits only a unique published summary", async () => {
  const tempRoot = await mkdtemp(path.join(os.tmpdir(), "hia-javadoc-semantics-"));
  try {
    const sourceRoot = path.join(tempRoot, "src");
    const packageRoot = path.join(sourceRoot, "semantics");
    const dependencyRoot = path.join(sourceRoot, "dependency");
    await mkdir(packageRoot, { recursive: true });
    await mkdir(dependencyRoot, { recursive: true });
    const samples = {
      "Base.java": `package semantics;
        /** Base type. */
        public class Base extends dependency.Unlisted {
          /** Returns the input 原文保留 😀. Private to the donor body.
           * @param input donor parameter
           */
          public String read(String input) { return input; }
          /** Local base choice. */ public String choose() { return ""; }
          /** Base doc. @return base return */ public int implicit() { return 1; }
        }`,
      "Middle.java": `package semantics;
        /** Intermediate. */ public class Middle extends Base {
          /** {@inheritDoc} */ @Override public String read(String input) { return input; }
        }`,
      "Shared.java": `package semantics;
        /** Shared contract. */ public interface Shared {
          /** Number as text. */ String read(int input);
          /** Independent interface choice. */ String choose();
        }`,
      "Generic.java": `package semantics;
        /** Generic contract. */ public interface Generic<T> {
          /** Returns the generic value. */ T convert(T input);
        }`,
      "Malformed.java": "package semantics; /** Broken reference {@link #read(} ends here. */ public class Malformed {}",
      "Left.java": "package semantics; /** Left side. */ public interface Left extends Shared {}",
      "Right.java": "package semantics; /** Right side. */ public interface Right extends Shared {}",
      "Reader.java": `package semantics;
        /**
         * See {@link #read(String) 文本重载}, {@linkplain #read(int) 数字重载}, {@link #read},
         * {@link Reader#read}, {@link #backA}, {@link #missing()}, {@link #hidden()}, {@link String},
         * and {@link dependency.Unlisted}.
         * @see Reader#read(int) 数字示例
         * @see <a href="https://example.test">External guide</a>
         */
        public class Reader extends Middle implements Right, Left, Generic<String> {
          /** Prefix 前缀 {@inheritDoc} Suffix 后缀.
           * @param input local parameter
           */
          @Override public String read(String input) { return input; }
          /** {@inheritDoc} */ @Override public String read(int input) { return ""; }
          /** {@inheritDoc} */ @Override public String choose() { return ""; }
          /** {@inheritDoc} */ @Override public String convert(String input) { return input; }
          /** Before {@inheritDoc} after. */ public void notAnOverride() {}
          /** {@inheritDoc} */ @Override public void outsideScope() {}
          @Override public int implicit() { return 2; }
          /** Local only.
           * @return {@inheritDoc}
           */
          public int tagOnly() { return 3; }
          /** Calls {@link #backB()}. */ public void backA() {}
          /** Calls {@link #backA()}. */ public void backB() {}
          private void hidden() {}
        }`
    };
    for (const [name, source] of Object.entries(samples)) {
      await writeFile(path.join(packageRoot, name), source);
    }
    await writeFile(path.join(dependencyRoot, "Unlisted.java"), `package dependency;
      /** Outside the documentation scope. */ public class Unlisted {
        /** NO_COPY_CANARY. */ public void outsideScope() {}
      }`);

    const artifact = extractJavaDoc({
      workspaceRoot: tempRoot, sourceRoots: ["src"], packages: ["semantics"],
      outputPath: path.join(tempRoot, "semantics.javadoc.json")
    });
    const reader = artifact.symbols.find(({ qualifiedName }) => qualifiedName === "semantics.Reader");
    const methods = artifact.symbols.filter(({ qualifiedName }) => qualifiedName.startsWith("semantics.Reader#"));
    const getMethod = (signature) => methods.find((symbol) => symbol.signature === signature);
    const string = getMethod("read(java.lang.String)");
    const numeric = getMethod("read(int)");
    assert.equal(string.comment.summary, "Prefix 前缀 Returns the input 原文保留 😀. Suffix 后缀.");
    assert.equal(string.comment.summaryInheritedFrom, "java:semantics.Middle#read:read(java.lang.String)");
    assert.equal(string.comment.tags[0].text, "local parameter");
    assert.equal(numeric.comment.summary, "Number as text.");
    assert.equal(numeric.comment.summaryInheritedFrom, "java:semantics.Shared#read:read(int)");
    assert.equal(getMethod("convert(java.lang.String)").comment.summaryInheritedFrom, "java:semantics.Generic#convert:convert(T)");
    assert.match(reader.comment.summary, /文本重载/);
    assert.equal(reader.comment.tags.find(({ name }) => name === "see").text, "Reader#read(int) 数字示例");
    assert.match(getMethod("choose()").comment.summary, /\{@inheritDoc\}/);
    assert.match(getMethod("notAnOverride()").comment.summary, /Before \{@inheritDoc\} after/);
    assert.equal(getMethod("implicit()").comment, null);
    assert.equal(getMethod("tagOnly()").comment.tags[0].text, "{@inheritDoc}");
    assert.ok(reader.comment.references.some(({ tag, targetSymbolId }) => tag === "link" && targetSymbolId === string.id));
    assert.ok(reader.comment.references.some(({ tag, targetSymbolId }) => tag === "linkplain" && targetSymbolId === numeric.id));
    assert.ok(reader.comment.references.some(({ tag, targetSymbolId }) => tag === "see" && targetSymbolId === numeric.id));
    assert.ok(reader.comment.references.some(({ targetSymbolId }) => targetSymbolId === getMethod("backA()").id));
    assert.deepEqual(getMethod("backA()").comment.references.map(({ targetSymbolId }) => targetSymbolId), [getMethod("backB()").id]);
    assert.deepEqual(getMethod("backB()").comment.references.map(({ targetSymbolId }) => targetSymbolId), [getMethod("backA()").id]);
    for (const code of [
      "JAVADOC_REFERENCE_AMBIGUOUS", "JAVADOC_REFERENCE_UNRESOLVED", "JAVADOC_REFERENCE_OUTSIDE_PUBLIC_ARTIFACT",
      "JAVADOC_INHERIT_AMBIGUOUS", "JAVADOC_INHERIT_UNRESOLVED", "JAVADOC_INHERIT_DONOR_OUTSIDE_PUBLIC_ARTIFACT",
      "JAVADOC_INHERIT_UNSUPPORTED_CONTEXT"
    ]) {
      assert.ok(artifact.diagnostics.some((diagnostic) => diagnostic.code === code), code);
    }
    const ambiguousLinks = artifact.diagnostics.filter(({ code }) => code === "JAVADOC_REFERENCE_AMBIGUOUS");
    assert.equal(ambiguousLinks.length, 2);
    assert.ok(ambiguousLinks.every(({ data }) => data.line > 0 && data.column > 0));
    const malformedIndex = artifact.symbols.findIndex(({ qualifiedName }) => qualifiedName === "semantics.Malformed");
    assert.ok(artifact.diagnostics.some(({ code, targetPath }) =>
      code === "JAVADOC_REFERENCE_UNRESOLVED" && targetPath === "symbols." + malformedIndex));
    assert.doesNotMatch(JSON.stringify(artifact), /NO_COPY_CANARY/);
    assert.ok(artifact.diagnostics.every(({ message }) => !message.includes("hidden")));
    const hia = javadocExtractionToHiaDocument(artifact);
    assert.equal(hia.symbols.find(({ id }) => id === string.id).metadata.javadoc.summaryInheritedFrom, string.comment.summaryInheritedFrom);
    assert.deepEqual(hia.symbols.find(({ id }) => id === reader.id).metadata.javadoc.references, reader.comment.references);
    assert.deepEqual(hia.diagnostics, artifact.diagnostics);
  } finally {
    await rm(tempRoot, { force: true, recursive: true });
  }
});

/**
 * @lang zh-CN JDK 的循环类型错误终止抽取，合法的互引在上一测试保持独立事实。
 * @lang en A JDK cyclic-type error stops extraction, while legal mutual references remain independent in the preceding test.
 */
test("rejects cyclic Java inheritance without writing a new extraction artifact", async () => {
  const tempRoot = await mkdtemp(path.join(os.tmpdir(), "hia-javadoc-cycle-"));
  try {
    await writeFile(path.join(tempRoot, "Cycle.java"), `public class Cycle extends Other {
        /** {@inheritDoc} */ public void run() {}
      }
      class Other extends Cycle {}`);
    const outputPath = path.join(tempRoot, "cycle.javadoc.json");
    assert.throws(() => extractJavaDoc({
      workspaceRoot: tempRoot, sourceFiles: ["Cycle.java"], outputPath
    }), (error) =>
      /javadoc failed with exit code/.test(error.message) &&
      /cyclic inheritance|循环继承|循環継承|循環繼承|Cycle/.test(error.message) &&
      !error.message.includes("\uFFFD"));
    await assert.rejects(stat(outputPath), { code: "ENOENT" });
  } finally {
    await rm(tempRoot, { force: true, recursive: true });
  }
});

/**
 * @lang zh-CN 命名模块全名和编译器所有权作为兼容阅读字段输出，旧标识及源码注释位置可逐项预期。
 * @lang en Compiler ownership and qualified module names are compatible reading fields with predictable legacy IDs and comment locations.
 */
test("projects named Java ownership and declarations without rewriting legacy IDs", async () => {
  const tempRoot = await mkdtemp(path.join(os.tmpdir(), "hia-javadoc-reading-"));
  try {
    const javaRoot = path.join(tempRoot, "demo", "api");
    await mkdir(javaRoot, { recursive: true });
    await writeFile(path.join(tempRoot, "module-info.java"), "module demo.catalog { exports demo.api; }");
    await writeFile(path.join(javaRoot, "Reader.java"), `package demo.api;
      /** Reader contract. */ public interface Reader<T> {
        /** Reads one entry. */ T read(int index);
      }`);
    await writeFile(path.join(javaRoot, "ListReader.java"), `package demo.api;
      /** Reader implementation. */ public class ListReader<T> implements Reader<T> {
        /** {@inheritDoc} */
        public T read(int index) { return null; }
      }`);
    const raw = extractJavaDoc({
      workspaceRoot: tempRoot,
      sourceFiles: ["module-info.java", "demo/api/Reader.java", "demo/api/ListReader.java"],
      outputPath: path.join(tempRoot, "fixture.javadoc.json")
    });
    const doc = javadocExtractionToHiaDocument(raw);
    const byId = new Map(doc.symbols.map((entry) => [entry.id, entry]));
    const module = byId.get("java:catalog:catalog");
    const pkg = byId.get("java:demo.api:api");
    const owner = byId.get("java:demo.api.ListReader:ListReader");
    const method = byId.get("java:demo.api.ListReader#read:read(int)");
    assert.equal(module.metadata.qualifiedName, "demo.catalog");
    assert.equal(module.metadata.javadoc.reading.displayName, "demo.catalog");
    assert.equal(module.signature, "module demo.catalog");
    assert.equal(pkg.parentId, module.id);
    assert.equal(owner.parentId, pkg.id);
    assert.equal(method.parentId, owner.id);
    assert.equal(method.signature, "public T read(int index)");
    assert.equal(method.source.definedIn.position.line, 3);
    assert.equal(method.metadata.javadoc.summaryInheritedFrom, "java:demo.api.Reader#read:read(int)");
    assert.deepEqual(owner.metadata.javadoc.reading.typeRelations, [
      { kind: "interface", label: "demo.api.Reader<T>", targetSymbolId: "java:demo.api.Reader:Reader" }
    ]);
  } finally {
    await rm(tempRoot, { force: true, recursive: true });
  }
});
