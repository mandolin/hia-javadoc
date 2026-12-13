import { spawnSync } from "node:child_process";
import { lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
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

  // <lang><zh-CN>公开文档遵循 JDK 的 public/protected 可见性。Doclet 另外检查外层类型。</zh-CN><en>Published documentation uses the JDK public/protected view. The Doclet also checks enclosing types.</en></lang>
  const args = [
    // <lang><zh-CN>标准流与旧 JDK 默认字符集都对齐子进程的 UTF-8 解码，保留 Windows 本地语言诊断。</zh-CN><en>Align standard streams and the older JDK default charset with UTF-8 decoding for localized Windows diagnostics.</en></lang>
    "-J-Dfile.encoding=UTF-8",
    "-J-Dstdout.encoding=UTF-8",
    "-J-Dstderr.encoding=UTF-8",
    "-quiet",
    "-protected",
    "-source",
    normalized.sourceVersion,
    "-encoding",
    "UTF-8",
    "-doclet",
    "hia.javadoc.HiaJavadocExtractor",
    "-docletpath",
    helper.classesDirectory,
    "-sourcepath",
    normalized.sourceRoots.join(path.delimiter),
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

/**
 * @lang zh-CN 抽取与批量清理共用源码预检。只检查已经授权的工作区及实际选择的 Java 输入，不生成文件。
 * @lang en Extraction and batch cleanup share this input preflight. It checks the authorized workspace and selected Java inputs without writing files.
 * @param {object} request <lang><zh-CN>与 extractJavaDoc 相同的来源字段。</zh-CN><en>The same source fields used by extractJavaDoc.</en></lang>
 * @returns {object} <lang><zh-CN>可传给 Doclet 的已校验根目录、文件、包及语言版本。</zh-CN><en>Verified roots, files, packages, and language version for the Doclet.</en></lang>
 * @throws {TypeError} <lang><zh-CN>输入形态、目录边界或 Java 选项无效时抛出。</zh-CN><en>Thrown for invalid input shape, directory boundaries, or Java options.</en></lang>
 */
export function validateJavaDocSourceInputs(request) {
  if (!request || typeof request !== "object") {
    throw new TypeError("extractJavaDoc requires a request object.");
  }

  // <lang><zh-CN>对照输入根和工作区的真实路径，避免符号链接或 junction 让相对位置看似安全。</zh-CN><en>Compare physical input paths against the physical workspace so links and junctions cannot make an escaped path look safe.</en></lang>
  const workspacePath = path.resolve(requireString(request.workspaceRoot, "workspaceRoot"));
  const workspaceRoot = resolveSourcePath(workspacePath, "directory");
  const requestedRoots = validatePathList(request.sourceRoots ?? [], workspacePath, workspaceRoot, "directory");
  const sourceRoots = requestedRoots.length > 0 ? requestedRoots : [workspaceRoot];
  const sourceFiles = validatePathList(request.sourceFiles ?? [], workspacePath, workspaceRoot, "file");
  const packages = request.packages ?? [];
  const sourceVersion = String(request.sourceVersion ?? "11");

  if (!Array.isArray(packages) || packages.some((name) => typeof name !== "string" ||
      !/^[\p{ID_Start}\p{Sc}\p{Pc}][\p{ID_Continue}\p{Sc}\p{Pc}]*(?:\.[\p{ID_Start}\p{Sc}\p{Pc}][\p{ID_Continue}\p{Sc}\p{Pc}]*)*$/u.test(name))) {
    throw new TypeError("JAVADOC_PACKAGE_INVALID: expected qualified Java package names.");
  }
  if (!/^(?:1\.)?\d+$/.test(sourceVersion)) {
    throw new TypeError("JAVADOC_SOURCE_VERSION_INVALID: expected a Java source version.");
  }
  if (sourceRoots.some((root) => root.includes(path.delimiter))) {
    throw new TypeError("JAVADOC_SOURCE_INVALID: source root cannot contain the JDK path-list separator.");
  }
  if (packages.length === 0 && sourceFiles.length === 0) {
    throw new TypeError("extractJavaDoc requires at least one package or source file.");
  }

  // <lang><zh-CN>包模式会由 JDK 发现 .java 文件，预先检查实际选中的目录及文件链接。</zh-CN><en>JDK discovers Java files in package mode, so check the selected directories and file links before invoking it.</en></lang>
  for (const root of sourceRoots) {
    for (const packageName of packages) {
      const candidate = path.join(root, ...packageName.split("."));
      if (!lstatSync(candidate, { throwIfNoEntry: false })) {
        continue;
      }
      const directory = validateSourcePath(candidate, workspaceRoot, "directory");
      for (const entry of readdirSync(directory, { withFileTypes: true })) {
        if (entry.name.endsWith(".java") && (entry.isFile() || entry.isSymbolicLink())) {
          validateSourcePath(path.join(directory, entry.name), workspaceRoot, "file");
        }
      }
    }
  }
  return { workspaceRoot, sourceRoots, sourceFiles, packages, sourceVersion };
}

/** @lang zh-CN 写入和 helper 位置独立于源码授权，由调用者显式提供。
 * @lang en Output and helper locations are caller-controlled and separate from source authorization.
 */
function normalizeExtractionRequest(request) {
  const sourceInputs = validateJavaDocSourceInputs(request);
  return {
    ...sourceInputs,
    outputPath: path.resolve(requireString(request.outputPath, "outputPath")),
    helperBuildDirectory: request.helperBuildDirectory
      ? path.resolve(request.helperBuildDirectory)
      : undefined
  };
}

/** @lang zh-CN 检查并规范化一组 Java 源码输入。保留 caller 顺序以维持 JDK 查找顺序。
 * @lang en Validates a Java source input list and preserves caller order for JDK lookup.
 */
function validatePathList(values, workspacePath, workspaceRoot, kind) {
  if (!Array.isArray(values)) {
    throw new TypeError("JAVADOC_SOURCE_INVALID: input paths must be arrays.");
  }
  return values.map((value) => validateSourcePath(
    path.resolve(workspacePath, requireString(value, "path option")), workspaceRoot, kind, workspacePath
  ));
}

/** @lang zh-CN 词法直达和链接解析后的真实位置均须处于工作区。
 * @lang en Both the supplied locator and its link-resolved target must stay inside the workspace.
 */
function validateSourcePath(candidate, workspaceRoot, kind, workspacePath = workspaceRoot) {
  // <lang><zh-CN>允许用户通过已授权的工作区别名指定文件，最终仍以真实根为准。</zh-CN><en>Allow a locator through the authorized workspace alias and verify the final path against the physical root.</en></lang>
  const outside = "JAVADOC_SOURCE_OUTSIDE_WORKSPACE: Java source must stay within the authorized workspace.";
  if (!isInsideWorkspace(candidate, workspacePath) && !isInsideWorkspace(candidate, workspaceRoot)) {
    throw new TypeError(outside);
  }
  const resolved = resolveSourcePath(candidate, kind);
  if (!isInsideWorkspace(resolved, workspaceRoot)) {
    throw new TypeError(outside);
  }
  return resolved;
}

/** @lang zh-CN 拒绝跨盘及真正的父目录段，相邻目录的同名前缀不代表授权。
 * @lang en Rejects drive changes and parent segments. A neighboring directory with a matching prefix carries no authorization.
 */
function isInsideWorkspace(candidate, workspaceRoot) {
  const relative = path.relative(workspaceRoot, candidate);
  return relative !== ".." && !relative.startsWith(".." + path.sep) && !path.isAbsolute(relative);
}

/** @lang zh-CN 输入必须真实存在且匹配目录或 Java 源文件类型。错误不回显机器绝对路径。
 * @lang en Inputs must exist and be directories or Java source files as requested. Errors omit machine-local paths.
 */
function resolveSourcePath(candidate, kind) {
  let resolved;
  let info;
  try {
    resolved = realpathSync(candidate);
    info = statSync(resolved);
  } catch {
    throw new TypeError("JAVADOC_SOURCE_INVALID: source input must exist and be readable.");
  }
  const expectedType = kind === "directory"
    ? info.isDirectory()
    : info.isFile() && candidate.endsWith(".java") && resolved.endsWith(".java");
  if (!expectedType) {
    throw new TypeError("JAVADOC_SOURCE_INVALID: expected a source directory or .java file of the requested kind.");
  }
  return resolved;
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
