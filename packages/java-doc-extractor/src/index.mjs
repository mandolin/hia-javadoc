import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const PACKAGE_ROOT = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const HELPER_SOURCE = path.join(
  PACKAGE_ROOT,
  "tools",
  "HiaJavadocExtractor",
  "src",
  "hia",
  "javadoc",
  "HiaJavadocExtractor.java"
);

/**
 * Build the Java Doclet helper used by the extractor package.
 *
 * @param {object} [options] <lang><en>Build options.</en><zh-CN>构建选项。</zh-CN></lang>
 * @param {string} [options.outputDirectory] <lang><en>Directory that receives compiled helper classes.</en><zh-CN>接收 helper class 文件的目录。</zh-CN></lang>
 * @returns {{classesDirectory: string}} <lang><en>Compiled helper classpath.</en><zh-CN>已编译 helper 的 classpath。</zh-CN></lang>
 * @throws {Error} <lang><en>Thrown when `javac` is unavailable or compilation fails.</en><zh-CN>当 `javac` 不可用或编译失败时抛出。</zh-CN></lang>
 * @lang zh-CN 编译 Java Doclet helper，以便后续通过官方 `javadoc` 工具抽取注释。
 */
export function buildJavadocHelper(options = {}) {
  const classesDirectory =
    options.outputDirectory ?? path.join(PACKAGE_ROOT, ".cache", "javadoc-helper-classes");

  mkdirSyncRecursive(classesDirectory);

  const result = spawnSync(
    "javac",
    ["--add-modules", "jdk.javadoc", "-encoding", "UTF-8", "-d", classesDirectory, HELPER_SOURCE],
    { encoding: "utf8" }
  );

  if (result.status !== 0) {
    throw new Error(formatProcessFailure("javac", result));
  }

  return { classesDirectory };
}

/**
 * Extract JavaDoc comments and Java element metadata by invoking the official
 * JDK `javadoc` tool with the HIA helper Doclet.
 *
 * @param {object} request <lang><en>Extraction request.</en><zh-CN>抽取请求。</zh-CN></lang>
 * @param {string} request.workspaceRoot <lang><en>Project root used for relative source paths.</en><zh-CN>用于生成相对源码路径的项目根目录。</zh-CN></lang>
 * @param {string[]} [request.sourceRoots] <lang><en>Java source roots.</en><zh-CN>Java 源码根目录。</zh-CN></lang>
 * @param {string[]} [request.packages] <lang><en>Package names passed to `javadoc`.</en><zh-CN>传给 `javadoc` 的包名。</zh-CN></lang>
 * @param {string[]} [request.sourceFiles] <lang><en>Explicit Java source files passed to `javadoc`.</en><zh-CN>传给 `javadoc` 的显式 Java 源文件。</zh-CN></lang>
 * @param {string} request.outputPath <lang><en>JSON extraction artifact path.</en><zh-CN>JSON 抽取产物路径。</zh-CN></lang>
 * @param {string} [request.helperBuildDirectory] <lang><en>Directory for compiled Doclet classes.</en><zh-CN>Doclet class 文件目录。</zh-CN></lang>
 * @param {string} [request.sourceVersion="11"] <lang><en>Java source version for `javadoc`.</en><zh-CN>`javadoc` 使用的 Java source 版本。</zh-CN></lang>
 * @returns {object} <lang><en>Parsed JavaDoc extraction artifact.</en><zh-CN>解析后的 JavaDoc 抽取产物。</zh-CN></lang>
 * @throws {Error} <lang><en>Thrown when the request is invalid or `javadoc` fails.</en><zh-CN>当请求无效或 `javadoc` 执行失败时抛出。</zh-CN></lang>
 * @lang zh-CN 通过官方 JDK Doclet API 执行 JavaDoc 抽取，并明确禁止在产物中嵌入源码正文。
 */
export function extractJavaDoc(request) {
  const normalized = normalizeExtractionRequest(request);
  const helper = buildJavadocHelper({ outputDirectory: normalized.helperBuildDirectory });
  const outputDirectory = path.dirname(normalized.outputPath);
  mkdirSyncRecursive(outputDirectory);

  const sourceRoots = normalized.sourceRoots.length > 0 ? normalized.sourceRoots : [normalized.workspaceRoot];
  const args = [
    "-quiet",
    "-private",
    "-source",
    normalized.sourceVersion,
    "-encoding",
    "UTF-8",
    "-doclet",
    "hia.javadoc.HiaJavadocExtractor",
    "-docletpath",
    helper.classesDirectory,
    "-sourcepath",
    sourceRoots.join(path.delimiter),
    "-hia-output",
    normalized.outputPath,
    "-hia-source-root",
    normalized.workspaceRoot
  ];

  args.push(...normalized.packages);
  args.push(...normalized.sourceFiles);

  const result = spawnSync("javadoc", args, {
    cwd: normalized.workspaceRoot,
    encoding: "utf8"
  });

  if (result.status !== 0) {
    throw new Error(formatProcessFailure("javadoc", result));
  }

  return JSON.parse(readFileSync(normalized.outputPath, "utf8"));
}

/**
 * Create a temporary helper build directory under the operating-system temp
 * directory.
 *
 * @returns {string} <lang><en>Absolute directory path.</en><zh-CN>绝对目录路径。</zh-CN></lang>
 * @lang zh-CN 为测试或一次性运行创建临时 Doclet 编译目录。
 */
export function createTemporaryHelperDirectory() {
  return mkdtempSync(path.join(os.tmpdir(), "hia-javadoc-helper-"));
}

function normalizeExtractionRequest(request) {
  if (!request || typeof request !== "object") {
    throw new TypeError("extractJavaDoc requires a request object.");
  }

  const workspaceRoot = path.resolve(requireString(request.workspaceRoot, "workspaceRoot"));
  const outputPath = path.resolve(requireString(request.outputPath, "outputPath"));
  const sourceRoots = normalizePathList(request.sourceRoots ?? [], workspaceRoot);
  const sourceFiles = normalizePathList(request.sourceFiles ?? [], workspaceRoot);
  const packages = normalizeStringList(request.packages ?? []);

  if (packages.length === 0 && sourceFiles.length === 0) {
    throw new TypeError("extractJavaDoc requires at least one package or source file.");
  }

  return {
    workspaceRoot,
    outputPath,
    helperBuildDirectory: request.helperBuildDirectory
      ? path.resolve(request.helperBuildDirectory)
      : undefined,
    sourceVersion: String(request.sourceVersion ?? "11"),
    sourceRoots,
    sourceFiles,
    packages
  };
}

function normalizePathList(values, workspaceRoot) {
  if (!Array.isArray(values)) {
    throw new TypeError("Path options must be arrays.");
  }

  return values.map((value) => {
    const text = requireString(value, "path option");
    return path.isAbsolute(text) ? text : path.resolve(workspaceRoot, text);
  });
}

function normalizeStringList(values) {
  if (!Array.isArray(values)) {
    throw new TypeError("String options must be arrays.");
  }

  return values.map((value) => requireString(value, "string option"));
}

function requireString(value, fieldName) {
  if (typeof value !== "string" || value.length === 0) {
    throw new TypeError(`${fieldName} must be a non-empty string.`);
  }

  return value;
}

function mkdirSyncRecursive(directory) {
  mkdirSync(directory, { recursive: true });
}

function formatProcessFailure(command, result) {
  const stderr = result.stderr ? `\n${result.stderr.trim()}` : "";
  const stdout = result.stdout ? `\n${result.stdout.trim()}` : "";
  return `${command} failed with exit code ${result.status ?? "unknown"}.${stderr}${stdout}`;
}
