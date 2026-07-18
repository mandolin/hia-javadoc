import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { extractJavaDoc } from "@hia-doc/java-doc-extractor";
import { javadocExtractionToHiaDocument } from "@hia-doc/javadoc-adapter";
import {
  JAVADOC_OUTPUT_KINDS,
  JAVADOC_PRODUCER_RESULT_CONTRACT,
  JAVADOC_PRODUCER_RESULT_VERSION,
  validateJavaDocRunnerConfig
} from "./schema.mjs";

export { JAVADOC_INPUT_KINDS, JAVADOC_OUTPUT_KINDS } from "./schema.mjs";

/**
 * Run JavaDoc extraction for one or more Java source-root inputs.
 *
 * @param {object} config <lang><en>Runner configuration.</en><zh-CN>Runner 配置。</zh-CN></lang>
 * @param {string} config.workspaceRoot <lang><en>Workspace root used for relative paths.</en><zh-CN>用于相对路径计算的工作区根目录。</zh-CN></lang>
 * @param {string} [config.outputDirectory="dist/hia-javadoc"] <lang><en>Output directory.</en><zh-CN>输出目录。</zh-CN></lang>
 * @param {Array<object>} config.inputs <lang><en>JavaDoc inputs.</en><zh-CN>JavaDoc 输入列表。</zh-CN></lang>
 * @returns {Promise<object>} <lang><en>Producer-result manifest.</en><zh-CN>producer-result 清单。</zh-CN></lang>
 * @throws {Error} <lang><en>Thrown when extraction or artifact writing fails.</en><zh-CN>抽取或产物写入失败时抛出。</zh-CN></lang>
 * @lang zh-CN 执行 JavaDoc 文档化流水线，生成 extraction、HIA document 与结果清单。
 */
export async function runJavaDoc(config) {
  const normalized = normalizeRunConfig(validateJavaDocRunnerConfig(config));
  if (normalized.clean) {
    await rm(normalized.outputDirectory, { force: true, recursive: true });
  }
  await mkdir(normalized.outputDirectory, { recursive: true });

  const produced = [];
  const diagnostics = [];

  for (const input of normalized.inputs) {
    const baseName = input.artifactBasePath ?? input.name ?? "javadoc";
    const extractionPath = path.join(normalized.outputDirectory, `${baseName}.javadoc.json`);
    const hiaPath = path.join(normalized.outputDirectory, `${baseName}.hia.json`);

    const extraction = extractJavaDoc({
      workspaceRoot: normalized.workspaceRoot,
      sourceRoots: [input.sourceRoot],
      packages: input.packages ?? [],
      sourceFiles: input.sourceFiles ?? [],
      outputPath: extractionPath,
      sourceVersion: input.sourceVersion ?? normalized.sourceVersion
    });

    const hiaDocument = javadocExtractionToHiaDocument(extraction, {
      documentId: input.hiaDocumentId ?? `${baseName}-hia-document`,
      title: input.title ?? baseName,
      defaultLocale: input.defaultLocale ?? normalized.defaultLocale
    });

    await writeJson(hiaPath, hiaDocument);

    produced.push({
      kind: "javadoc-extraction",
      path: normalizeSlashes(path.relative(normalized.outputDirectory, extractionPath)),
      symbols: extraction.symbols.length
    });
    produced.push({
      kind: "hia-document",
      path: normalizeSlashes(path.relative(normalized.outputDirectory, hiaPath)),
      symbols: hiaDocument.symbols.length
    });
    diagnostics.push(...(extraction.diagnostics ?? []));
  }

  const result = {
    contract: JAVADOC_PRODUCER_RESULT_CONTRACT,
    version: JAVADOC_PRODUCER_RESULT_VERSION,
    producer: {
      id: "javadoc",
      packageName: "@hia-doc/javadoc-runner",
      version: "0.1.0"
    },
    status: "success",
    workspaceRoot: normalized.workspaceRoot,
    outputs: JAVADOC_OUTPUT_KINDS,
    produced,
    diagnostics
  };

  const resultPath = path.join(normalized.outputDirectory, "javadoc.producer-result.json");
  await writeJson(resultPath, result);
  return result;
}

function normalizeRunConfig(config) {
  const workspaceRoot = path.resolve(config.workspaceRoot);
  return {
    workspaceRoot,
    outputDirectory: path.resolve(workspaceRoot, config.outputDirectory ?? "dist/hia-javadoc"),
    sourceVersion: String(config.sourceVersion ?? "11"),
    defaultLocale: config.defaultLocale ?? "en",
    clean: config.clean !== false,
    inputs: config.inputs.map((input) => ({
      ...input,
      sourceRoot: path.resolve(workspaceRoot, input.sourceRoot)
    }))
  };
}

async function writeJson(filePath, value) {
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

function normalizeSlashes(value) {
  return value.replaceAll("\\", "/");
}
