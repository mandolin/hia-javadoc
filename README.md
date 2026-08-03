# hia-javadoc

JavaDoc documentation tooling for the HIA documentation ecosystem.

This workspace is an early baseline for JavaDoc extraction. It uses the official Javadoc Doclet API as the primary path, then converts the resulting extraction artifact into HIA-compatible documents. The project can run standalone and is designed to act as a HIA documentation producer.

## Packages

- `@hia-doc/javadoc-spec`: shared contract constants and symbol kind helpers.
- `@hia-doc/java-doc-extractor`: Java helper and Node wrapper for the Doclet-based extraction proof.
- `@hia-doc/javadoc-adapter`: conversion from JavaDoc extraction artifacts to HIA documents.
- `@hia-doc/javadoc-runner`: standalone runner and CLI.
- `@hia-doc/javadoc-producer`: producer descriptor for HIA project manifests.

## Usage

```powershell
npm run release:gate
npm run smoke:standalone
```

```powershell
node packages/javadoc-runner/src/cli.mjs --config examples/standalone/javadoc.config.json
```

The first baseline requires a local JDK with `javac` and `javadoc` available. It currently targets traditional JavaDoc comments through the JDK 11-compatible Doclet API. JDK 25 Markdown documentation comments are tracked for a later fixture.

## Source presentation

The adapter and runner expose the owner-local
`javadoc-source-presentation@0.1.0-draft` profile. Structured output supports
`none` and `link`; it never embeds or fetches source. The default `link` mode
keeps project-relative source metadata and degrades to metadata-only when no
template is configured.

Callers may provide a revision-bound HTTPS template using the TypeDoc-style
`{path}`, `{line}`, and `{gitRevision}` placeholder subset:

```json
{
  "sourcePresentation": {
    "mode": "link",
    "sourceLinkTemplate": "https://example.test/repository/blob/{gitRevision}/{path}#L{line}",
    "gitRevision": "public-revision",
    "openMode": "new-tab"
  }
}
```

The template and revision are caller inputs and are not serialized into the
capability profile. Expanded links must use HTTPS without URL credentials.
The runner does not inspect Git working state, open links, or perform network
requests. Per-symbol resolution, confidence, and provenance remain separate;
content locale is explicit and does not alter symbol or source identity.

中文：该 profile 只增强 JavaDoc 的结构化独立输出。无模板时保留可理解的
metadata-only 溯源；显式 `none` 可关闭呈现；不新增 HTML、source body、fetch
或网络访问。由于本仓输出没有原生 UI，accessibility 明确记录为
`not-applicable`，而不是伪造 tree/ARIA 能力。

## Boundary

The runner does not parse generated Javadoc HTML, does not embed `sourcesContent`, and does not modify target projects. It emits structured extraction artifacts and HIA documents for downstream HIA aggregation.
