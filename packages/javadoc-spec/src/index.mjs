/**
 * Contract name for JavaDoc extraction artifacts.
 *
 * @lang zh-CN JavaDoc 抽取产物的合同名称。
 */
export const JAVADOC_EXTRACTION_CONTRACT = "javadoc-extraction";

/**
 * Draft contract version for JavaDoc extraction artifacts.
 *
 * @lang zh-CN JavaDoc 抽取产物的草案合同版本。
 */
export const JAVADOC_EXTRACTION_CONTRACT_VERSION = "0.1.0-draft";

/**
 * JavaDoc symbol kinds accepted by the first HIA JavaDoc intake layer.
 *
 * @lang zh-CN 第一层 HIA JavaDoc intake 接受的 JavaDoc 符号类型。
 */
export const JAVADOC_SYMBOL_KINDS = Object.freeze([
  "java-module",
  "java-package",
  "java-type",
  "java-constructor",
  "java-method",
  "java-field",
  "java-enum-constant",
  "java-record-component",
  "java-annotation-element"
]);

/**
 * Standard JavaDoc tags tracked by the first artifact draft.
 *
 * @lang zh-CN 第一版 artifact 草案追踪的标准 JavaDoc tag。
 */
export const JAVADOC_STANDARD_TAGS = Object.freeze([
  "author",
  "deprecated",
  "exception",
  "param",
  "return",
  "see",
  "serial",
  "serialData",
  "serialField",
  "since",
  "throws",
  "version"
]);

const ELEMENT_KIND_TO_SYMBOL_KIND = Object.freeze({
  ANNOTATION_TYPE: "java-type",
  CLASS: "java-type",
  CONSTRUCTOR: "java-constructor",
  ENUM: "java-type",
  ENUM_CONSTANT: "java-enum-constant",
  FIELD: "java-field",
  INTERFACE: "java-type",
  METHOD: "java-method",
  MODULE: "java-module",
  PACKAGE: "java-package",
  RECORD: "java-type",
  RECORD_COMPONENT: "java-record-component"
});

/**
 * Resolve a JDK element kind into the public JavaDoc extraction symbol kind.
 *
 * @param {string} elementKind <lang><en>JDK `ElementKind` name.</en><zh-CN>JDK `ElementKind` 名称。</zh-CN></lang>
 * @returns {string} <lang><en>HIA JavaDoc symbol kind.</en><zh-CN>HIA JavaDoc 符号类型。</zh-CN></lang>
 * @lang zh-CN 将 JDK element kind 映射为 JavaDoc extraction symbol kind。
 */
export function getJavaDocSymbolKind(elementKind) {
  return ELEMENT_KIND_TO_SYMBOL_KIND[String(elementKind).toUpperCase()] ?? "java-member";
}
