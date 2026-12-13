import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { extractJavaDoc, validateJavaDocSourceInputs } from "@hia-doc/java-doc-extractor";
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
 * @param {string} [config.sourceVersion="11"] <lang><zh-CN>传给 `javadoc` 的 Java source version。</zh-CN><en>Java source version passed to `javadoc`.</en></lang>
 * @param {string} [config.defaultLocale="en"] <lang><zh-CN>全部 input 默认使用的 BCP 47 content locale。</zh-CN><en>Default BCP 47 content locale for all inputs.</en></lang>
 * @param {object} [config.sourcePresentation] <lang><zh-CN>全部 input 默认使用的 owner-local source presentation 策略。</zh-CN><en>Default owner-local source presentation policy for all inputs.</en></lang>
 * @param {boolean} [config.clean=true] <lang><zh-CN>生成前是否清理 output directory。</zh-CN><en>Whether to clean the output directory before generation.</en></lang>
 * @param {Array<object>} config.inputs <lang><en>JavaDoc inputs.</en><zh-CN>JavaDoc 输入列表。</zh-CN></lang>
 * @param {"java-source-root"} config.inputs[].kind <lang><zh-CN>固定 input kind。</zh-CN><en>Fixed input kind.</en></lang>
 * @param {string} config.inputs[].sourceRoot <lang><zh-CN>相对 workspace root 的 Java source root。</zh-CN><en>Java source root relative to the workspace root.</en></lang>
 * @param {string[]} [config.inputs[].packages] <lang><zh-CN>传给 `javadoc` 的 package 列表。</zh-CN><en>Package list passed to `javadoc`.</en></lang>
 * @param {string[]} [config.inputs[].sourceFiles] <lang><zh-CN>显式 source file 列表。</zh-CN><en>Explicit source-file list.</en></lang>
 * @param {object} [config.inputs[].sourcePresentation] <lang><zh-CN>该 input 的 source presentation 覆盖。</zh-CN><en>Source presentation override for this input.</en></lang>
 * @returns {Promise<object>} <lang><en>Producer-result manifest.</en><zh-CN>producer-result 清单。</zh-CN></lang>
 * @throws {Error} <lang><en>Thrown when extraction or artifact writing fails.</en><zh-CN>抽取或产物写入失败时抛出。</zh-CN></lang>
 * @lang zh-CN 执行 JavaDoc 文档化流水线，生成 extraction、HIA document 与结果清单。
 * @lang en Runs the JavaDoc documentation pipeline and writes extraction, HIA document, and producer-result artifacts.
 */
export async function runJavaDoc(config) {
  const normalized = normalizeRunConfig(validateJavaDocRunnerConfig(config));
  // <lang><zh-CN>先核对整批输入，任何一个越界都应在清理旧工件或生成新工件前失败。</zh-CN><en>Preflight the entire batch so any source escape fails before cleanup or artifact generation.</en></lang>
  const sourceRequests = normalized.inputs.map((input) => ({
    workspaceRoot: normalized.workspaceRoot,
    sourceRoots: [input.sourceRoot],
    packages: input.packages ?? [],
    sourceFiles: input.sourceFiles ?? [],
    sourceVersion: input.sourceVersion ?? normalized.sourceVersion
  }));
  for (const request of sourceRequests) {
    validateJavaDocSourceInputs(request);
  }

  if (normalized.clean) {
    await rm(normalized.outputDirectory, { force: true, recursive: true });
  }
  await mkdir(normalized.outputDirectory, { recursive: true });

  const produced = [];
  const diagnostics = [];

  for (const [index, input] of normalized.inputs.entries()) {
    const baseName = input.artifactBasePath ?? input.name ?? "javadoc";
    const extractionPath = path.join(normalized.outputDirectory, `${baseName}.javadoc.json`);
    const hiaPath = path.join(normalized.outputDirectory, `${baseName}.hia.json`);

    const extraction = extractJavaDoc({ ...sourceRequests[index], outputPath: extractionPath });

    const hiaDocument = javadocExtractionToHiaDocument(extraction, {
      documentId: input.hiaDocumentId ?? `${baseName}-hia-document`,
      title: input.title ?? baseName,
      defaultLocale: input.defaultLocale ?? normalized.defaultLocale,
      sourcePresentation: input.sourcePresentation ?? normalized.sourcePresentation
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
      version: "0.1.1"
    },
    status: "success",
    workspaceRoot: normalized.workspaceRoot,
    outputs: JAVADOC_OUTPUT_KINDS,
    produced,
    diagnostics
  };

  const resultPath = path.join(normalized.outputDirectory, "javadoc.producer-result.json");
  // <lang><zh-CN>内存回执供本机调用方定位，磁盘回执通常随公开工件保存，只记录工作区锚点。</zh-CN><en>The in-memory receipt locates the local workspace. The on-disk receipt can accompany public artifacts and carries only a workspace-relative anchor.</en></lang>
  await writeJson(resultPath, { ...result, workspaceRoot: "." });
  return result;
}

function normalizeRunConfig(config) {
  const workspaceRoot = path.resolve(config.workspaceRoot);
  return {
    workspaceRoot,
    outputDirectory: path.resolve(workspaceRoot, config.outputDirectory ?? "dist/hia-javadoc"),
    sourceVersion: String(config.sourceVersion ?? "11"),
    defaultLocale: config.defaultLocale ?? "en",
    sourcePresentation: config.sourcePresentation,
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
