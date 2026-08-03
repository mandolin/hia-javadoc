# Project Status

## Current State

`hia-javadoc` is a JavaDoc satellite workspace. The first baseline establishes a JDK Doclet-backed extraction proof, a Node runner, a HIA adapter, a producer descriptor and repeatable fixtures. The current P2 slice adds `javadoc-source-presentation@0.1.0-draft` for explicit `none`/`link`, metadata-only fallback, revision-bound HTTPS links and separate resolution/confidence/provenance metadata.

中文：当前 P2 有界增量只增强结构化独立输出的源码呈现语义；不新增 Javadoc HTML、源码读取器或目标项目动作。

## Current Boundary

- Uses official Javadoc Doclet API as the primary extraction path.
- Emits `javadoc-extraction@0.1.0-draft`.
- Converts extraction artifacts to HIA document JSON.
- Keeps content locale explicit and source/symbol identity locale-stable.
- Treats accessibility as not applicable because this repository emits structured artifacts rather than native UI.
- Does not parse generated Javadoc HTML.
- Does not embed or fetch source, inspect Git working state, or perform network requests.
- Does not modify target projects.
