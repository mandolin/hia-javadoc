#!/usr/bin/env node
import { readFile } from "node:fs/promises";
import path from "node:path";
import { runJavaDoc } from "./index.mjs";

/**
 * Resolve CLI arguments into a JavaDoc runner configuration path.
 *
 * @param {string[]} argv <lang><en>Command-line arguments.</en><zh-CN>命令行参数。</zh-CN></lang>
 * @returns {string} <lang><en>Absolute config file path.</en><zh-CN>配置文件绝对路径。</zh-CN></lang>
 * @throws {Error} <lang><en>Thrown when `--config` is missing.</en><zh-CN>缺少 `--config` 时抛出。</zh-CN></lang>
 * @lang zh-CN 解析 JavaDoc runner CLI 的配置文件位置。
 */
export function resolveConfigPath(argv) {
  const configIndex = argv.indexOf("--config");
  if (configIndex === -1 || !argv[configIndex + 1]) {
    throw new Error("Usage: hia-javadoc --config <javadoc.config.json>");
  }

  return path.resolve(process.cwd(), argv[configIndex + 1]);
}

async function main() {
  const configPath = resolveConfigPath(process.argv.slice(2));
  const config = JSON.parse(await readFile(configPath, "utf8"));
  const result = await runJavaDoc(config);
  console.log(`Generated ${result.produced.length} JavaDoc artifact(s) at ${config.outputDirectory ?? "dist/hia-javadoc"}.`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
