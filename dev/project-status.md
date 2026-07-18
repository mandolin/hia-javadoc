# Project Status

## Current State

`hia-javadoc` is a new JavaDoc satellite workspace. The first baseline establishes a JDK Doclet-backed extraction proof, a Node runner, a HIA adapter, a producer descriptor and repeatable fixtures.

## Current Boundary

- Uses official Javadoc Doclet API as the primary extraction path.
- Emits `javadoc-extraction@0.1.0-draft`.
- Converts extraction artifacts to HIA document JSON.
- Does not parse generated Javadoc HTML.
- Does not modify target projects.
