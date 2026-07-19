import {
  JAVADOC_EXTRACTION_CONTRACT,
  JAVADOC_EXTRACTION_CONTRACT_VERSION
} from "@hia-doc/javadoc-spec";

const HIA_DOCUMENT_SCHEMA_VERSION = "0.2.0";

/**
 * Convert a JavaDoc extraction artifact into the HIA document shape consumed by
 * the main documentation system.
 *
 * @param {object} artifact <lang><en>JavaDoc extraction artifact.</en><zh-CN>JavaDoc 抽取产物。</zh-CN></lang>
 * @param {object} [options] <lang><en>Adapter options.</en><zh-CN>适配选项。</zh-CN></lang>
 * @param {string} [options.documentId] <lang><en>Stable HIA document id.</en><zh-CN>稳定的 HIA document id。</zh-CN></lang>
 * @param {string} [options.title] <lang><en>Document title.</en><zh-CN>文档标题。</zh-CN></lang>
 * @param {string} [options.defaultLocale="en"] <lang><en>Default document locale.</en><zh-CN>默认文档语言。</zh-CN></lang>
 * @returns {object} <lang><en>HIA document JSON object.</en><zh-CN>HIA document JSON 对象。</zh-CN></lang>
 * @throws {TypeError} <lang><en>Thrown when the extraction artifact is not supported.</en><zh-CN>当抽取产物不受支持时抛出。</zh-CN></lang>
 * @lang zh-CN 将官方 Doclet 抽取结果映射到 HIA document，用于统一渲染、聚合和后续 IDE 能力。
 */
export function javadocExtractionToHiaDocument(artifact, options = {}) {
  validateExtractionArtifact(artifact);

  const defaultLocale = options.defaultLocale ?? "en";
  const symbols = artifact.symbols.map((symbol) => toHiaSymbol(symbol, defaultLocale));

  return {
    schemaVersion: HIA_DOCUMENT_SCHEMA_VERSION,
    id: options.documentId ?? "javadoc-document",
    title: options.title ?? "JavaDoc Document",
    defaultLocale,
    locales: [defaultLocale],
    profile: {
      id: "javadoc",
      version: JAVADOC_EXTRACTION_CONTRACT_VERSION
    },
    sourceMaps: [],
    nodes: [
      {
        id: "root",
        kind: "document",
        title: options.title ?? "JavaDoc Document",
        symbolIds: symbols.map((symbol) => symbol.id)
      }
    ],
    symbols,
    diagnostics: artifact.diagnostics ?? []
  };
}

function validateExtractionArtifact(artifact) {
  if (!artifact || artifact.contract !== JAVADOC_EXTRACTION_CONTRACT) {
    throw new TypeError("Expected a javadoc-extraction artifact.");
  }

  if (artifact.version !== JAVADOC_EXTRACTION_CONTRACT_VERSION) {
    throw new TypeError(`Unsupported JavaDoc extraction version: ${artifact.version}`);
  }

  if (!Array.isArray(artifact.symbols)) {
    throw new TypeError("JavaDoc extraction artifact must contain a symbols array.");
  }
}

function toHiaSymbol(symbol, defaultLocale) {
  const text = symbol.comment?.summary || symbol.comment?.body || "";
  const name = nonEmpty(symbol.name) ?? nonEmpty(symbol.qualifiedName) ?? symbol.id;
  const title = nonEmpty(symbol.qualifiedName) ?? name;
  const node = {
    id: symbol.id,
    kind: symbol.kind,
    name,
    title,
    content: buildContent(symbol, defaultLocale),
    source: buildSource(symbol.source),
    metadata: {
      language: "java",
      elementKind: symbol.elementKind,
      signature: symbol.signature,
      qualifiedName: symbol.qualifiedName,
      tags: symbol.comment?.tags ?? []
    }
  };

  if (text) {
    node.summary = text;
  }

  return node;
}

function nonEmpty(value) {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function buildContent(symbol, defaultLocale) {
  const comment = symbol.comment;
  if (!comment) {
    return [];
  }

  const blocks = [];
  if (comment.summary) {
    blocks.push({
      kind: "paragraph",
      locale: defaultLocale,
      text: comment.summary
    });
  }

  if (comment.body) {
    blocks.push({
      kind: "paragraph",
      locale: defaultLocale,
      text: comment.body
    });
  }

  for (const tag of comment.tags ?? []) {
    blocks.push({
      kind: "tag",
      tag: tag.name,
      subject: tag.subject ?? null,
      locale: defaultLocale,
      text: tag.text ?? ""
    });
  }

  return blocks;
}

function buildSource(source) {
  if (!source) {
    return null;
  }

  return {
    model: "hia-source",
    modelVersion: "0.2.0",
    mode: "link",
    definedIn: {
      kind: "defined-in",
      relativePath: source.path,
      language: "java",
      position: source.range?.start ?? null,
      range: source.range ?? null,
      link: {
        enabled: false,
        openMode: "same-tab"
      }
    },
    primaryBlock: null,
    references: [],
    fragments: [],
    diagnostics: []
  };
}
