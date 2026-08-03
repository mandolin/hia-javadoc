# @hia-doc/javadoc-runner

Standalone JavaDoc runner that invokes the official JDK `javadoc` tool through
the HIA Doclet helper and writes both `javadoc-extraction` and HIA document
artifacts.

中文：该包是 JavaDoc 线条的独立运行入口，可用于普通 Java 项目，也可作为
HIA-Documentation-Sys 的 JavaDoc producer 后端。

The runner accepts a global `sourcePresentation` policy and an optional
per-input override. Supported modes are `none` and `link`. A link policy may
provide a credential-free HTTPS template containing `{path}`, optional
`{line}`, and required `{gitRevision}`, paired with an explicit `gitRevision`.

中文：无模板的 `link` 会安全降级为 metadata-only；`none` 必须显式选择。
runner 不支持 `embed`、`fetch`、Git 自动探测或网络读取。
