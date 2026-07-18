const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");

const packagesDir = path.resolve("packages");
const packageFiles = fs.readdirSync(packagesDir).map((name) => path.join(packagesDir, name, "package.json"));
const denied = ["GPL", "AGPL", "LGPL", "SSPL", "BUSL", "BSL"];

for (const packageFile of packageFiles) {
  const manifest = JSON.parse(fs.readFileSync(packageFile, "utf8"));
  assert.equal(manifest.license, "MIT", `${manifest.name} must remain MIT for P1.`);

  for (const dependencyName of Object.keys(manifest.dependencies ?? {})) {
    assert.ok(
      dependencyName.startsWith("@hia-doc/"),
      `${manifest.name} has unexpected external dependency ${dependencyName}`
    );
  }

  for (const deniedToken of denied) {
    assert.ok(!String(manifest.license).includes(deniedToken), `${manifest.name} uses denied license ${deniedToken}`);
  }
}

console.log("JavaDoc license audit passed.");
