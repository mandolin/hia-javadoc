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

## Boundary

The runner does not parse generated Javadoc HTML, does not embed `sourcesContent`, and does not modify target projects. It emits structured extraction artifacts and HIA documents for downstream HIA aggregation.
