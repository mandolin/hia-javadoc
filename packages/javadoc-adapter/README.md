# @hia-doc/javadoc-adapter

Converts `javadoc-extraction` artifacts into HIA document JSON.

## Source presentation profile

`javadoc-source-presentation@0.1.0-draft` records owner-local `none`/`link`
support, per-symbol resolution/confidence/provenance, canonical content locale,
privacy, and the structured-output accessibility boundary. A link template is
optional; without one, `link` mode remains metadata-only.

中文：profile 不携带 template、revision、本地绝对路径、源码正文或 private
sidecar。只有 caller 同时提供无凭据 HTTPS `sourceLinkTemplate` 与
`gitRevision` 时才生成链接；实现不会读取 Git 或发起网络请求。

## Source positions and earlier artifacts

A HIA definition location needs a verifiable line. If only the source file is
known, its workspace-relative path and any explicitly configured file URL are
retained under `symbol.metadata.sourceFile`. The HIA document omits its definition
location. Earlier extraction artifacts with missing positions or zero sentinels
can still be converted. Regenerate earlier artifacts before publishing them
because their declaration visibility cannot be inferred from old JSON.

中文说明：缺少可信行号时，只在 JavaDoc 元数据中保留相对文件路径及适用的显式文件链接。
适配器兼容旧工件中的空位置和零值。旧抽取工件无法据其 JSON 判断成员可见性，公开前请重新提取。

Native reference targets and explicit summary provenance are available under
`symbol.metadata.javadoc`. Reference records identify the Javadoc tag and the
target symbol in the same HIA document. A successfully inherited summary records
its immediate donor as `summaryInheritedFrom`. Diagnostics remain in the
document's standard diagnostic list.

中文说明：`symbol.metadata.javadoc` 保留可验证的引用目标和直接摘要供体。
目标定位使用同一文档内的符号 ID。
