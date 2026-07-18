const { pathToFileURL } = require("node:url");
const path = require("node:path");

async function main() {
  const modulePath = pathToFileURL(path.resolve("packages/javadoc-runner/src/index.mjs")).href;
  const { runJavaDoc } = await import(modulePath);
  const result = await runJavaDoc({
    workspaceRoot: process.cwd(),
    outputDirectory: "fixtures/out",
    sourceVersion: "11",
    inputs: [
      {
        kind: "java-source-root",
        sourceRoot: "fixtures/java/src",
        packages: ["com.example.docs"],
        artifactBasePath: "example-docs",
        title: "Example JavaDoc API",
        hiaDocumentId: "example-javadoc-api"
      }
    ]
  });

  console.log(`Built JavaDoc fixture with ${result.produced.length} output entries.`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
