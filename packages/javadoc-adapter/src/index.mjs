import {
  JAVADOC_EXTRACTION_CONTRACT,
  JAVADOC_EXTRACTION_CONTRACT_VERSION
} from "@hia-doc/javadoc-spec";

const HIA_DOCUMENT_SCHEMA_VERSION = "0.2.0";
// <lang><zh-CN>Owner 与 output class 是 profile 的稳定责任边界，不从 package path 或 caller 输入推断。</zh-CN><en>Owner and output class are stable profile responsibility boundaries and are never inferred from package paths or caller input.</en></lang>
const SOURCE_PRESENTATION_OWNER = "@hia-doc/javadoc-adapter";
const SOURCE_PRESENTATION_OUTPUT_CLASS = "structured-artifact";
// <lang><zh-CN>该封闭列表刻意不是完整 RFC 6570，避免未知 operator 静默进入 URL。</zh-CN><en>This closed list is deliberately not full RFC 6570 so unknown operators cannot silently enter URLs.</en></lang>
const SOURCE_PRESENTATION_PLACEHOLDERS = Object.freeze(["path", "line", "gitRevision"]);

/**
 * JavaDoc 独立结构化输出的源码呈现 profile 名称。
 *
 * @lang zh-CN 该 owner-local profile 只描述 JavaDoc artifact 的源码呈现能力，不是 main-repo 中性 contract。
 * @lang en This owner-local profile describes JavaDoc artifact source presentation and is not a main-repo neutral contract.
 */
export const JAVADOC_SOURCE_PRESENTATION_CONTRACT = "javadoc-source-presentation";

/**
 * JavaDoc 源码呈现 profile 的草案版本。
 *
 * @lang zh-CN 未知版本必须由 consumer 忽略或显式拒绝，不得推断行为。
 * @lang en Consumers must ignore or explicitly reject unknown versions instead of inferring behavior.
 */
export const JAVADOC_SOURCE_PRESENTATION_VERSION = "0.1.0-draft";

/**
 * JavaDoc structured output 当前支持的 source presentation mode。
 *
 * @lang zh-CN `link` 允许 metadata-only 降级；`none` 必须由 caller 显式选择。`embed` 与 `fetch` 不受支持。
 * @lang en `link` may degrade to metadata-only; callers must explicitly select `none`. `embed` and `fetch` are unsupported.
 */
export const JAVADOC_SOURCE_PRESENTATION_MODES = Object.freeze(["none", "link"]);

/**
 * Convert a JavaDoc extraction artifact into the HIA document shape consumed by
 * the main documentation system.
 *
 * @param {object} artifact <lang><en>JavaDoc extraction artifact.</en><zh-CN>JavaDoc 抽取产物。</zh-CN></lang>
 * @param {object} [options] <lang><en>Adapter options.</en><zh-CN>适配选项。</zh-CN></lang>
 * @param {string} [options.documentId] <lang><en>Stable HIA document id.</en><zh-CN>稳定的 HIA document id。</zh-CN></lang>
 * @param {string} [options.title] <lang><en>Document title.</en><zh-CN>文档标题。</zh-CN></lang>
 * @param {string} [options.defaultLocale="en"] <lang><en>Default document locale.</en><zh-CN>默认文档语言。</zh-CN></lang>
 * @param {object} [options.sourcePresentation] <lang><zh-CN>owner-local 源码呈现策略。</zh-CN><en>Owner-local source presentation policy.</en></lang>
 * @param {"none"|"link"} [options.sourcePresentation.mode="link"] <lang><zh-CN>源码呈现模式。</zh-CN><en>Source presentation mode.</en></lang>
 * @param {string} [options.sourcePresentation.sourceLinkTemplate] <lang><zh-CN>只支持 `{path}`、`{line}`、`{gitRevision}` 的无凭据 HTTPS 模板。</zh-CN><en>Credential-free HTTPS template supporting only `{path}`, `{line}`, and `{gitRevision}`.</en></lang>
 * @param {string} [options.sourcePresentation.gitRevision] <lang><zh-CN>与 link template 配对的显式公开 revision。</zh-CN><en>Explicit public revision paired with the link template.</en></lang>
 * @param {"same-tab"|"new-tab"} [options.sourcePresentation.openMode="same-tab"] <lang><zh-CN>下游 renderer 的链接打开提示。</zh-CN><en>Link-opening hint for downstream renderers.</en></lang>
 * @returns {object} <lang><en>HIA document JSON object.</en><zh-CN>HIA document JSON 对象。</zh-CN></lang>
 * @throws {TypeError} <lang><zh-CN>artifact、locale、source path 或 presentation policy 无效时抛出。</zh-CN><en>Thrown when the artifact, locale, source path, or presentation policy is invalid.</en></lang>
 * @lang zh-CN 将官方 Doclet 抽取结果映射到 HIA document，并以显式 policy 投影安全的源码关系。
 * @lang en Converts official Doclet extraction into an HIA document and projects safe source relations through an explicit policy.
 */
export function javadocExtractionToHiaDocument(artifact, options = {}) {
  validateExtractionArtifact(artifact);

  const defaultLocale = canonicalizeLocale(options.defaultLocale ?? "en");
  const sourcePresentation = normalizeSourcePresentationOptions(options.sourcePresentation);
  // <lang><zh-CN>声明关系只使用当前文档已经携带的原生符号身份。</zh-CN><en>Declaration relations use only native symbol identities already carried by the current document.</en></lang>
  const symbolIds = new Set(artifact.symbols.map(({ id }) => id));
  const symbols = artifact.symbols.map((symbol) => toHiaSymbol(symbol, defaultLocale, sourcePresentation, symbolIds));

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
    diagnostics: artifact.diagnostics ?? [],
    metadata: {
      sourcePresentation: buildDocumentSourcePresentationProfile(sourcePresentation, defaultLocale)
    }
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

/**
 * 将一个 JavaDoc symbol 映射为 HIA symbol，并附加 owner-local source presentation 结果。
 *
 * @param {object} symbol <lang><zh-CN>JavaDoc extraction symbol。</zh-CN><en>JavaDoc extraction symbol.</en></lang>
 * @param {string} defaultLocale <lang><zh-CN>canonical content locale。</zh-CN><en>Canonical content locale.</en></lang>
 * @param {object} sourcePresentationPolicy <lang><zh-CN>已校验的源码呈现策略。</zh-CN><en>Validated source presentation policy.</en></lang>
 * @param {Set<string>} symbolIds <lang><zh-CN>当前产物公开符号的身份集合。</zh-CN><en>Identity set of public symbols in the current artifact.</en></lang>
 * @returns {object} <lang><zh-CN>HIA symbol。</zh-CN><en>HIA symbol.</en></lang>
 * @lang zh-CN source profile 是 additive metadata，不改变既有 Java symbol identity。
 * @lang en The source profile is additive metadata and never changes the existing Java symbol identity.
 */
function toHiaSymbol(symbol, defaultLocale, sourcePresentationPolicy, symbolIds) {
  const text = symbol.comment?.summary || symbol.comment?.body || "";
  const name = nonEmpty(symbol.name) ?? nonEmpty(symbol.qualifiedName) ?? symbol.id;
  const title = nonEmpty(symbol.qualifiedName) ?? name;
  const sourcePresentation = resolveSymbolSourcePresentation(
    symbol.source,
    sourcePresentationPolicy,
    defaultLocale
  );
  const node = {
    id: symbol.id,
    kind: symbol.kind,
    name,
    title,
    content: buildContent(symbol, defaultLocale),
    metadata: {
      language: "java",
      elementKind: symbol.elementKind,
      signature: symbol.signature,
      qualifiedName: symbol.qualifiedName,
      tags: symbol.comment?.tags ?? [],
      sourcePresentation: sourcePresentation.profile
    }
  };

  // <lang><zh-CN>HIA 定义位置必须有行号，文件级事实和显式文件链接留在 JavaDoc 元数据。</zh-CN><en>HIA definition locations require a line. File-only provenance and explicit file links remain in JavaDoc metadata.</en></lang>
  if (sourcePresentation.position) {
    node.source = buildSource(sourcePresentation);
  } else if (sourcePresentation.relativePath) {
    node.metadata.sourceFile = { relativePath: sourcePresentation.relativePath };
    if (sourcePresentation.link) {
      node.metadata.sourceFile.link = sourcePresentation.link;
    }
  }
  const javadoc = buildDocumentationSemantics(symbol, symbolIds);
  const reading = readJavaDocDeclaration(symbol, symbolIds);
  if (reading?.parentId) node.parentId = reading.parentId;
  if (reading?.declaration) node.signature = reading.declaration;
  if (javadoc || reading) {
    node.metadata.javadoc = { ...javadoc, ...(reading ? { reading } : {}) };
  }
  if (text) {
    node.summary = text;
  }

  return node;
}

/**
 * @lang zh-CN 只投影完整声明及已收录的上级和类型关系。旧工件缺少证明时不从名称补造。
 * @lang en Projects declaration evidence and published owner and type relations without inventing proof for older inputs.
 * @param {object} symbol <lang><zh-CN>JavaDoc 提取符号。</zh-CN><en>JavaDoc extraction symbol.</en></lang>
 * @param {Set<string>} symbolIds <lang><zh-CN>同一工件内公开符号的身份。</zh-CN><en>Published symbol identities in this artifact.</en></lang>
 * @returns {object|undefined} <lang><zh-CN>兼容阅读字段。</zh-CN><en>Compatible optional reading fields.</en></lang>
 */
function readJavaDocDeclaration(symbol, symbolIds) {
  const value = symbol.reading;
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const parentId = symbolIds.has(value.parentId) && value.parentId !== symbol.id ? value.parentId : undefined;
  const displayName = nonEmpty(value.displayName);
  const declaration = nonEmpty(value.declaration);
  const typeRelations = [];
  for (const relation of Array.isArray(value.typeRelations) ? value.typeRelations : []) {
    const label = nonEmpty(relation?.label);
    if (!label || (relation.kind !== "base" && relation.kind !== "interface")) continue;
    const target = symbolIds.has(relation.targetSymbolId) ? { targetSymbolId: relation.targetSymbolId } : {};
    typeRelations.push({ kind: relation.kind, label, ...target });
  }
  return {
    ...(displayName ? { displayName } : {}),
    ...(declaration ? { declaration } : {}),
    ...(parentId ? { parentId } : {}),
    ...(value.unnamedModule === true && symbol.kind === "java-module" ? { unnamedModule: true } : {}),
    ...(typeRelations.length > 0 ? { typeRelations } : {})
  };
}

/**
 * @lang zh-CN 在现有扩展元数据中保留可证的原生引用和摘要供体。旧工件或跨工件引用不产生推定关系。
 * @lang en Carries verified native references and a summary donor in existing extension metadata. Legacy artifacts and cross-artifact claims create no inferred relations.
 * @param {object} symbol <lang><zh-CN>带可选原生文档证据的符号。</zh-CN><en>Symbol with optional native documentation evidence.</en></lang>
 * @param {Set<string>} symbolIds <lang><zh-CN>当前输出所包含的符号。</zh-CN><en>Symbols present in the current output.</en></lang>
 * @returns {object|undefined} <lang><zh-CN>有证据时的 JavaDoc 元数据。</zh-CN><en>JavaDoc metadata when evidence exists.</en></lang>
 */
function buildDocumentationSemantics(symbol, symbolIds) {
  const comment = symbol.comment;
  const references = Array.isArray(comment?.references) ? comment.references : [];
  const projected = [];
  for (const reference of references) {
    if (["link", "linkplain", "see"].includes(reference?.tag) && symbolIds.has(reference.targetSymbolId)) {
      projected.push({ tag: reference.tag, targetSymbolId: reference.targetSymbolId });
    }
  }
  const donor = comment?.summaryInheritedFrom;
  const inherits = Boolean(donor && donor !== symbol.id && symbolIds.has(donor));
  if (!inherits && projected.length === 0) {
    return undefined;
  }
  return {
    ...(projected.length ? { references: projected } : {}),
    ...(inherits ? { summaryInheritedFrom: donor } : {})
  };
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

/**
 * 将 Doclet location 映射为 HIA source metadata。
 *
 * @param {object} sourcePresentation <lang><zh-CN>带安全相对路径及可靠起点的逐符号解析结果。</zh-CN><en>Per-symbol resolution with a safe relative path and a verified start.</en></lang>
 * @returns {object} <lang><zh-CN>带有效定义位置的 HIA 源码元数据。</zh-CN><en>HIA source metadata with a valid definition position.</en></lang>
 * @lang zh-CN `none` 保留 public-safe provenance metadata，但不会附加 link；`link` 未解析时只保留 disabled marker。
 * @lang en `none` retains public-safe provenance metadata without a link; unresolved `link` keeps only a disabled marker.
 */
function buildSource(sourcePresentation) {
  const { relativePath, position, range } = sourcePresentation;
  const definedIn = { kind: "defined-in", relativePath, language: "java", position };
  if (range) {
    definedIn.range = range;
  }

  if (sourcePresentation.profile.mode === "link") {
    definedIn.link = sourcePresentation.link ?? {
      enabled: false,
      openMode: sourcePresentation.openMode
    };
  }

  return {
    model: "hia-source",
    modelVersion: "0.2.0",
    mode: sourcePresentation.profile.mode,
    definedIn,
    primaryBlock: null,
    references: [],
    fragments: [],
    diagnostics: [],
    resolution: sourcePresentation.profile.resolution,
    confidence: sourcePresentation.profile.confidence,
    provenance: sourcePresentation.profile.provenance
  };
}

/**
 * 构建 document 级 owner-local capability profile。
 *
 * @param {object} policy <lang><zh-CN>已校验的呈现策略。</zh-CN><en>Validated presentation policy.</en></lang>
 * @param {string} defaultLocale <lang><zh-CN>canonical content locale。</zh-CN><en>Canonical content locale.</en></lang>
 * @returns {object} <lang><zh-CN>不含 template、revision 或本地路径的公开 profile。</zh-CN><en>Public profile without templates, revisions, or local paths.</en></lang>
 * @lang zh-CN 记录 JavaDoc structured output 拥有和不拥有的能力，避免 consumer 静默猜测。
 * @lang en Records supported and unsupported JavaDoc structured-output capabilities so consumers do not guess behavior.
 */
function buildDocumentSourcePresentationProfile(policy, defaultLocale) {
  return {
    contract: JAVADOC_SOURCE_PRESENTATION_CONTRACT,
    version: JAVADOC_SOURCE_PRESENTATION_VERSION,
    owner: SOURCE_PRESENTATION_OWNER,
    outputClass: SOURCE_PRESENTATION_OUTPUT_CLASS,
    selectedMode: policy.mode,
    supportedModes: [...JAVADOC_SOURCE_PRESENTATION_MODES],
    linkTemplateConfigured: Boolean(policy.sourceLinkTemplate),
    revisionBound: Boolean(policy.sourceLinkTemplate),
    locale: {
      contentLocale: defaultLocale,
      uiLocale: null,
      identityLocaleStable: true
    },
    accessibility: {
      status: "not-applicable",
      rationale: "Structured JavaDoc output has no native user interface."
    },
    privacy: {
      sourcesContentPolicy: "none",
      sourceBodySerialized: false,
      absolutePathSerialized: false,
      privateSidecarPathSerialized: false,
      credentialSerialized: false,
      embedEnabled: false,
      fetchEnabled: false
    }
  };
}

/**
 * 解析单个 symbol 的源码呈现状态，同时保持 resolution、confidence 与 provenance 相互独立。
 *
 * @param {object|null|undefined} source <lang><zh-CN>Doclet 抽取的源码位置。</zh-CN><en>Source location extracted by the Doclet.</en></lang>
 * @param {object} policy <lang><zh-CN>已校验的呈现策略。</zh-CN><en>Validated presentation policy.</en></lang>
 * @param {string} defaultLocale <lang><zh-CN>canonical content locale。</zh-CN><en>Canonical content locale.</en></lang>
 * @returns {object} <lang><zh-CN>内部 resolver 结果与公开逐符号 profile。</zh-CN><en>Internal resolver result and public per-symbol profile.</en></lang>
 * @lang zh-CN link resolution 只由显式模板和可用位置决定；Doclet provenance 或高 confidence 不会自行产生链接。
 * @lang en Link resolution depends only on an explicit template and usable location; Doclet provenance or high confidence never creates a link by itself.
 */
function resolveSymbolSourcePresentation(source, policy, defaultLocale) {
  const relativePath = source ? normalizePublicRelativePath(source.path) : null;
  // <lang><zh-CN>链接、置信度和 HIA 位置必须依据同一份已验证的起点。</zh-CN><en>Links, confidence, and HIA coordinates must use the same validated start.</en></lang>
  const position = normalizeSourcePosition(source?.range?.start);
  const range = normalizeSourceRange(source?.range, position);
  const line = position?.line ?? null;
  const rangeSource = position ? nonEmpty(source?.rangeSource) ?? "unresolved" : "unresolved";
  const confidence = resolveSourceConfidence(relativePath, line, rangeSource);
  const provenance = {
    sourceTool: "jdk.javadoc.doclet.Doclet",
    activity: "javadoc-doclet-extraction",
    rangeSource
  };

  let resolution = { status: "unresolved", reason: "source-location-missing" };
  let link = null;

  // <lang><zh-CN>mode 是 caller policy；location 和 template 只决定该 mode 的 resolution/fallback。</zh-CN><en>The caller policy selects the mode; location and template determine only its resolution or fallback.</en></lang>
  if (policy.mode === "none") {
    resolution = { status: "disabled", reason: "source-presentation-disabled" };
  } else if (relativePath && !policy.sourceLinkTemplate) {
    resolution = { status: "metadata-only", reason: "source-link-template-not-configured" };
  } else if (relativePath && policy.sourceLinkTemplate) {
    if (policy.sourceLinkTemplate.includes("{line}") && line === null) {
      resolution = { status: "metadata-only", reason: "source-line-unavailable" };
    } else {
      link = expandSourceLink(policy, relativePath, line);
      resolution = { status: "resolved", reason: "source-link-template-expanded" };
    }
  }

  return {
    relativePath,
    position,
    range,
    openMode: policy.openMode,
    link,
    profile: {
      contract: JAVADOC_SOURCE_PRESENTATION_CONTRACT,
      version: JAVADOC_SOURCE_PRESENTATION_VERSION,
      mode: policy.mode,
      resolution,
      confidence,
      provenance,
      locale: {
        contentLocale: defaultLocale,
        identityLocaleStable: true
      },
      link: {
        enabled: Boolean(link),
        revisionBound: Boolean(link)
      }
    }
  };
}

/**
 * 校验并规范化 caller 提供的 source presentation policy。
 *
 * @param {object|undefined} value <lang><zh-CN>原始配置。</zh-CN><en>Raw configuration.</en></lang>
 * @returns {object} <lang><zh-CN>closed-world 规范化策略。</zh-CN><en>Closed-world normalized policy.</en></lang>
 * @throws {TypeError} <lang><zh-CN>配置形态、mode、template/revision 配对或 open mode 无效时抛出。</zh-CN><en>Thrown for an invalid shape, mode, template/revision pair, or open mode.</en></lang>
 * @lang zh-CN 默认 `link` 只维持向后兼容的 metadata-only 能力，不会自动探测 Git 或生成 URL。
 * @lang en The default `link` policy preserves metadata-only compatibility and never probes Git or creates a URL automatically.
 */
function normalizeSourcePresentationOptions(value) {
  if (value === undefined) {
    value = {};
  }

  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError("sourcePresentation must be an object.");
  }

  // <lang><zh-CN>先拒绝未知字段，避免拼写错误静默降低 privacy 或 resolution。</zh-CN><en>Reject unknown fields first so typos cannot silently weaken privacy or resolution.</en></lang>
  const allowedKeys = new Set(["mode", "sourceLinkTemplate", "gitRevision", "openMode"]);
  for (const key of Object.keys(value)) {
    if (!allowedKeys.has(key)) {
      throw new TypeError(`Unsupported sourcePresentation option: ${key}`);
    }
  }

  const mode = value.mode ?? "link";
  if (!JAVADOC_SOURCE_PRESENTATION_MODES.includes(mode)) {
    throw new TypeError(`Unsupported JavaDoc source presentation mode: ${mode}`);
  }

  const openMode = value.openMode ?? "same-tab";
  if (openMode !== "same-tab" && openMode !== "new-tab") {
    throw new TypeError(`Unsupported JavaDoc source link openMode: ${openMode}`);
  }

  const sourceLinkTemplate = optionalNonEmptyString(value.sourceLinkTemplate, "sourceLinkTemplate");
  const gitRevision = optionalNonEmptyString(value.gitRevision, "gitRevision");

  if (mode === "none" && (sourceLinkTemplate || gitRevision)) {
    throw new TypeError("sourcePresentation mode none cannot configure a source link template or revision.");
  }

  if (Boolean(sourceLinkTemplate) !== Boolean(gitRevision)) {
    throw new TypeError("sourceLinkTemplate and gitRevision must be configured together.");
  }

  if (sourceLinkTemplate) {
    validateSourceLinkTemplate(sourceLinkTemplate);
  }

  return { mode, sourceLinkTemplate, gitRevision, openMode };
}

/**
 * 校验 TypeDoc-style placeholder 子集与 expansion 后的 URL 边界。
 *
 * @param {string} template <lang><zh-CN>caller 提供的 link template。</zh-CN><en>Caller-provided link template.</en></lang>
 * @returns {void}
 * @throws {TypeError} <lang><zh-CN>占位符、必需变量、URL scheme 或 credential 边界无效时抛出。</zh-CN><en>Thrown for invalid placeholders, required variables, URL schemes, or credential boundaries.</en></lang>
 * @lang zh-CN 本函数不是 RFC 6570 processor，只接受 `{path}`、`{line}`、`{gitRevision}`。
 * @lang en This function is not an RFC 6570 processor and accepts only `{path}`, `{line}`, and `{gitRevision}`.
 */
function validateSourceLinkTemplate(template) {
  const placeholders = [...template.matchAll(/\{([^{}]+)\}/g)].map((match) => match[1]);
  for (const placeholder of placeholders) {
    if (!SOURCE_PRESENTATION_PLACEHOLDERS.includes(placeholder)) {
      throw new TypeError(`Unsupported sourceLinkTemplate placeholder: {${placeholder}}`);
    }
  }

  if (!placeholders.includes("path") || !placeholders.includes("gitRevision")) {
    throw new TypeError("sourceLinkTemplate must include {path} and {gitRevision}.");
  }

  // <lang><zh-CN>移除所有允许表达式后仍出现 brace，说明 template 含畸形或嵌套表达式。</zh-CN><en>Any brace left after removing allowed expressions denotes a malformed or nested expression.</en></lang>
  const remainder = template.replaceAll(/\{(?:path|line|gitRevision)\}/g, "");
  if (remainder.includes("{") || remainder.includes("}")) {
    throw new TypeError("sourceLinkTemplate contains an invalid placeholder expression.");
  }

  const sample = template
    .replaceAll("{path}", "src/Example.java")
    .replaceAll("{line}", "1")
    .replaceAll("{gitRevision}", "revision");
  validateExpandedHttpsUrl(sample);
}

/**
 * 使用 public-safe 值展开一个已经校验的 source link template。
 *
 * @param {object} policy <lang><zh-CN>含 template/revision 的已校验策略。</zh-CN><en>Validated policy containing a template and revision.</en></lang>
 * @param {string} relativePath <lang><zh-CN>已校验的项目相对路径。</zh-CN><en>Validated project-relative path.</en></lang>
 * @param {number|null} line <lang><zh-CN>可选 1-based 行号。</zh-CN><en>Optional one-based line number.</en></lang>
 * @returns {object} <lang><zh-CN>HIA source link metadata。</zh-CN><en>HIA source-link metadata.</en></lang>
 * @lang zh-CN expansion 只构造字符串，不打开 URL、不读取文件，也不发起网络请求。
 * @lang en Expansion only constructs a string; it never opens the URL, reads files, or performs network requests.
 */
function expandSourceLink(policy, relativePath, line) {
  const hasLine = policy.sourceLinkTemplate.includes("{line}");
  const expanded = policy.sourceLinkTemplate
    .replaceAll("{path}", encodeRelativePath(relativePath))
    .replaceAll("{line}", String(line ?? 1))
    .replaceAll("{gitRevision}", encodeURIComponent(policy.gitRevision));
  const url = validateExpandedHttpsUrl(expanded);

  return {
    enabled: true,
    ...(hasLine ? { lineUrl: url } : { fileUrl: url }),
    openMode: policy.openMode
  };
}

/**
 * 验证 expansion 结果是无凭据 HTTPS URL。
 *
 * @param {string} value <lang><zh-CN>expanded URL 字符串。</zh-CN><en>Expanded URL string.</en></lang>
 * @returns {string} <lang><zh-CN>URL API 规范化后的 href。</zh-CN><en>Href normalized by the URL API.</en></lang>
 * @throws {TypeError} <lang><zh-CN>URL 非绝对 HTTPS、携带 URL credential 或可疑 credential query 时抛出。</zh-CN><en>Thrown for a non-absolute HTTPS URL, URL credentials, or suspicious credential query parameters.</en></lang>
 * @lang zh-CN query 名称检查是 fail-closed privacy guard，不替代 caller 对公开 locator 的最终责任。
 * @lang en Query-name checking is a fail-closed privacy guard and does not replace caller responsibility for public locators.
 */
function validateExpandedHttpsUrl(value) {
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    throw new TypeError("sourceLinkTemplate must expand to an absolute HTTPS URL.");
  }

  if (parsed.protocol !== "https:" || parsed.username || parsed.password) {
    throw new TypeError("sourceLinkTemplate must expand to a credential-free HTTPS URL.");
  }

  for (const key of parsed.searchParams.keys()) {
    if (/(?:^|[_-])(access[_-]?token|api[_-]?key|auth|authorization|credential|password|secret|signature|sig)(?:$|[_-])/i.test(key)) {
      throw new TypeError("sourceLinkTemplate must not contain credential-like query parameters.");
    }
  }

  return parsed.href;
}

/**
 * 将 Doclet path 规范化为 public-safe project-relative identity。
 *
 * @param {unknown} value <lang><zh-CN>Doclet path 值。</zh-CN><en>Doclet path value.</en></lang>
 * @returns {string} <lang><zh-CN>使用 `/` 的相对路径。</zh-CN><en>Relative path using `/` separators.</en></lang>
 * @throws {TypeError} <lang><zh-CN>路径为空、绝对、URI、UNC 或含 traversal segment 时抛出。</zh-CN><en>Thrown for an empty, absolute, URI, UNC, or traversal path.</en></lang>
 * @lang zh-CN 拒绝而不是清洗私有路径，避免错误输入被转换成看似安全的公开 identity。
 * @lang en Private paths are rejected rather than sanitized so invalid input cannot become an apparently safe public identity.
 */
function normalizePublicRelativePath(value) {
  const text = nonEmpty(value);
  if (!text) {
    throw new TypeError("JavaDoc source path must be a non-empty public relative path.");
  }

  const normalized = text.replaceAll("\\", "/");
  const segments = normalized.split("/");
  if (
    normalized.startsWith("/") ||
    normalized.startsWith("//") ||
    /^[A-Za-z]:\//.test(normalized) ||
    /^[A-Za-z][A-Za-z0-9+.-]*:/.test(normalized) ||
    segments.some((segment) => segment === "" || segment === "." || segment === "..")
  ) {
    throw new TypeError("JavaDoc source path must not contain an absolute, URI, UNC, or traversal path.");
  }

  return normalized;
}

/**
 * 对 relative path 的每个 segment 做 UTF-8 percent encoding，同时保留目录分隔。
 *
 * @param {string} value <lang><zh-CN>已校验相对路径。</zh-CN><en>Validated relative path.</en></lang>
 * @returns {string} <lang><zh-CN>可放入 URL path 的编码值。</zh-CN><en>Encoded value suitable for a URL path.</en></lang>
 * @lang zh-CN 不使用 reserved expansion，因此各 segment 的保留字符不会逃逸到 template 结构。
 * @lang en Reserved expansion is not used, so reserved characters in segments cannot escape into template structure.
 */
function encodeRelativePath(value) {
  return value.split("/").map((segment) => encodeURIComponent(segment)).join("/");
}

/**
 * 根据 Doclet location evidence 独立判定 confidence。
 *
 * @param {string|null} relativePath <lang><zh-CN>public-safe 相对路径。</zh-CN><en>Public-safe relative path.</en></lang>
 * @param {number|null} line <lang><zh-CN>可用行号。</zh-CN><en>Available line number.</en></lang>
 * @param {string} rangeSource <lang><zh-CN>位置来源。</zh-CN><en>Position provenance.</en></lang>
 * @returns {object} <lang><zh-CN>confidence level 与 basis。</zh-CN><en>Confidence level and basis.</en></lang>
 * @lang zh-CN confidence 不检查 link template，因此不会被 resolution 反向提高。
 * @lang en Confidence does not inspect the link template and therefore cannot be raised by resolution.
 */
function resolveSourceConfidence(relativePath, line, rangeSource) {
  if (!relativePath) {
    return { level: "none", basis: "source-location-missing" };
  }

  if (line !== null && rangeSource === "javadoc-doclet-tree") {
    return { level: "high", basis: "official-doclet-tree-position" };
  }

  return { level: "medium", basis: "project-relative-doclet-source" };
}

/**
 * 规范化 caller 显式给出的 BCP 47 content locale。
 *
 * @param {unknown} value <lang><zh-CN>locale 输入。</zh-CN><en>Locale input.</en></lang>
 * @returns {string} <lang><zh-CN>canonical BCP 47 tag。</zh-CN><en>Canonical BCP 47 tag.</en></lang>
 * @throws {TypeError} <lang><zh-CN>tag 缺失或无效时抛出。</zh-CN><en>Thrown when the tag is missing or invalid.</en></lang>
 * @lang zh-CN 不从 Doclet tool locale、path 或 label 推断 comment locale。
 * @lang en Comment locale is never inferred from the Doclet tool locale, path, or label.
 */
function canonicalizeLocale(value) {
  const locale = nonEmpty(value);
  if (!locale) {
    throw new TypeError("defaultLocale must be a non-empty BCP 47 language tag.");
  }

  try {
    return Intl.getCanonicalLocales(locale)[0];
  } catch {
    throw new TypeError(`Invalid defaultLocale language tag: ${locale}`);
  }
}

/**
 * 校验可选的非空、无控制字符字符串。
 *
 * @param {unknown} value <lang><zh-CN>待校验值。</zh-CN><en>Value to validate.</en></lang>
 * @param {string} fieldName <lang><zh-CN>错误消息字段名。</zh-CN><en>Field name for error messages.</en></lang>
 * @returns {string|undefined} <lang><zh-CN>原字符串或 `undefined`。</zh-CN><en>Original string or `undefined`.</en></lang>
 * @throws {TypeError} <lang><zh-CN>值不是安全非空字符串时抛出。</zh-CN><en>Thrown when the value is not a safe non-empty string.</en></lang>
 * @lang zh-CN 不 trim 输入，避免 revision/template identity 被静默改写。
 * @lang en Input is not trimmed so revision or template identity is never silently rewritten.
 */
function optionalNonEmptyString(value, fieldName) {
  if (value === undefined) {
    return undefined;
  }

  const text = nonEmpty(value);
  if (!text || text.trim().length === 0 || /[\u0000-\u001F\u007F]/.test(text)) {
    throw new TypeError(`${fieldName} must be a non-empty string without control characters.`);
  }

  return text;
}

/**
 * 将未知值收窄为正整数或 `null`。
 *
 * @param {unknown} value <lang><zh-CN>候选行号。</zh-CN><en>Candidate line number.</en></lang>
 * @returns {number|null} <lang><zh-CN>正整数或 unavailable marker。</zh-CN><en>Positive integer or unavailable marker.</en></lang>
 * @lang zh-CN 行号无效时保持 metadata-only，而不是合成虚假行号。
 * @lang en Invalid line numbers preserve metadata-only fallback instead of fabricating a line.
 */
function normalizePositiveInteger(value) {
  return Number.isSafeInteger(value) && value > 0 ? value : null;
}

/**
 * @lang zh-CN 正整数行号可独立定位。旧产物中的零列或无效列不会成为 HIA 锚点。
 * @lang en A positive integer line can locate a symbol on its own. Zero or invalid legacy columns never become HIA anchors.
 * @param {object|undefined} value <lang><zh-CN>Doclet 位置输入。</zh-CN><en>Doclet position input.</en></lang>
 * @returns {{line: number, column?: number}|undefined} <lang><zh-CN>可用位置或无位置。</zh-CN><en>A usable position, or no position.</en></lang>
 */
function normalizeSourcePosition(value) {
  const line = normalizePositiveInteger(value?.line);
  const column = normalizePositiveInteger(value?.column);
  if (line === null) {
    return undefined;
  }
  return column === null ? { line } : { line, column };
}

/**
 * @lang zh-CN 仅保留完整、正向的范围。可选列可省略，已知无效列只能退回独立起点。
 * @lang en Keeps complete, ordered ranges. Omitted columns are supported, while a known invalid column leaves only the independent start.
 * @param {object|undefined} value <lang><zh-CN>旧或新 Doclet 范围。</zh-CN><en>Legacy or current Doclet range.</en></lang>
 * @param {{line: number, column?: number}|undefined} start <lang><zh-CN>已验证的起点。</zh-CN><en>Validated start.</en></lang>
 * @returns {object|undefined} <lang><zh-CN>与 HIA 核心兼容的范围。</zh-CN><en>Range compatible with HIA core.</en></lang>
 */
function normalizeSourceRange(value, start) {
  const end = normalizeSourcePosition(value?.end);
  if (!start || !end || start.column !== value.start.column || end.column !== value.end.column) {
    return undefined;
  }

  // <lang><zh-CN>核心验证器在同一行以第 1 列比较省略的列，不把该值写回工件。</zh-CN><en>Core validation compares omitted columns as column 1 on the same line without writing that value to the artifact.</en></lang>
  const ordered = start.line < end.line ||
    (start.line === end.line && (start.column ?? 1) <= (end.column ?? 1));
  return ordered ? { start, end } : undefined;
}
