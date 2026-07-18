const { pathToFileURL } = require("node:url");
const path = require("node:path");

async function main() {
  const modulePath = pathToFileURL(path.resolve("packages/java-doc-extractor/src/index.mjs")).href;
  const { buildJavadocHelper } = await import(modulePath);
  const helper = buildJavadocHelper();
  console.log(`Built JavaDoc helper at ${helper.classesDirectory}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
