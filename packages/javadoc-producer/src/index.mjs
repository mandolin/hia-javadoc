import { JAVADOC_INPUT_KINDS, JAVADOC_OUTPUT_KINDS, runJavaDoc } from "@hia-doc/javadoc-runner";

/**
 * Producer descriptor consumed by HIA-Documentation-Sys.
 *
 * @lang zh-CN 供 HIA-Documentation-Sys 使用的 JavaDoc producer 描述对象。
 */
export const javadocProducer = Object.freeze({
  id: "javadoc",
  packageName: "@hia-doc/javadoc-producer",
  version: "0.1.0",
  inputKinds: JAVADOC_INPUT_KINDS,
  outputKinds: JAVADOC_OUTPUT_KINDS,
  produce: runJavaDoc
});

/**
 * Run JavaDoc documentation production through the shared runner.
 *
 * @param {object} config <lang><en>JavaDoc runner configuration.</en><zh-CN>JavaDoc runner 配置。</zh-CN></lang>
 * @returns {Promise<object>} <lang><en>Producer-result manifest.</en><zh-CN>producer-result 清单。</zh-CN></lang>
 * @lang zh-CN 为主体系或外部集成提供函数式 producer 入口。
 */
export function produceJavaDoc(config) {
  return runJavaDoc(config);
}
