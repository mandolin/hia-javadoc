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
