/**
 * Input kinds supported by the JavaDoc runner.
 *
 * @lang zh-CN JavaDoc runner 当前支持的输入类型。
 */
export const JAVADOC_INPUT_KINDS = Object.freeze(["java-source-root"]);

/**
 * Output artifact kinds produced by the JavaDoc runner.
 *
 * @lang zh-CN JavaDoc runner 当前生成的输出产物类型。
 */
export const JAVADOC_OUTPUT_KINDS = Object.freeze(["javadoc-extraction", "hia-document"]);

/**
 * Producer-result contract emitted by the runner CLI.
 *
 * @lang zh-CN runner CLI 输出的 producer-result 合同名称。
 */
export const JAVADOC_PRODUCER_RESULT_CONTRACT = "documentation-producer-result";

/**
 * Draft version of the JavaDoc producer-result contract.
 *
 * @lang zh-CN JavaDoc producer-result 合同草案版本。
 */
export const JAVADOC_PRODUCER_RESULT_VERSION = "0.1.0-draft";

/**
 * Validate a minimal JavaDoc runner configuration.
 *
 * @param {object} config <lang><en>Runner configuration object.</en><zh-CN>Runner 配置对象。</zh-CN></lang>
 * @returns {object} <lang><en>The original configuration when valid.</en><zh-CN>校验通过后的原配置对象。</zh-CN></lang>
 * @throws {TypeError} <lang><en>Thrown when required fields are missing.</en><zh-CN>缺少必需字段时抛出。</zh-CN></lang>
 * @lang zh-CN 校验 JavaDoc runner 的最小配置边界。
 */
export function validateJavaDocRunnerConfig(config) {
  if (!config || typeof config !== "object") {
    throw new TypeError("JavaDoc runner config must be an object.");
  }

  if (typeof config.workspaceRoot !== "string" || config.workspaceRoot.length === 0) {
    throw new TypeError("JavaDoc runner config requires workspaceRoot.");
  }

  if (!Array.isArray(config.inputs) || config.inputs.length === 0) {
    throw new TypeError("JavaDoc runner config requires at least one input.");
  }

  for (const input of config.inputs) {
    if (!input || input.kind !== "java-source-root") {
      throw new TypeError("JavaDoc runner currently supports only java-source-root inputs.");
    }
  }

  return config;
}
