/**
 * @file
 * @lang zh-CN 校验 JavaDoc 首发归档的精确来源与权限。暂存只接受将来独立审批后的默认分支调度。
 * @lang en Verify the first JavaDoc batch and its authority. Staging requires separate approval and an explicit default-branch dispatch.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const owner = "mandolin/hia-javadoc";
const workflow = ".github/workflows/npm-trusted-publish.yml";
const registry = "https://registry.npmjs.org/";
const prefix = "@hia-doc/";
const waveOrder = [
  ["javadoc-spec"], ["java-doc-extractor", "javadoc-adapter"], ["javadoc-runner"], ["javadoc-producer"]
];
const portalOrder = ["theme-default", "renderer-html", "cli"].map(item => prefix + item);
const sri = /^sha512-[A-Za-z0-9+/]{86}==$/u;
const read = file => JSON.parse(readFileSync(file, "utf8"));

/**
 * @lang zh-CN 限定包名、固定归档、依赖顺序和公开运行组合。
 * @lang en Limit the release to the fixed package names, archives, dependency order and public runtime cohort.
 */
export function validateJavaDocFirstRelease(plan) {
  assert.equal(plan.repository, owner);
  assert.equal(typeof plan.stageApproved, "boolean");
  assert.match(plan.sourceCommit, /^[a-f0-9]{40}$/u);
  assert.deepEqual(plan.waves, waveOrder.map(wave => wave.map(name => prefix + name)));
  assert.deepEqual(plan.archives.map(entry => entry.name), plan.waves.flat());
  if (plan.stageApproved) {
    assert(plan.waves.flat().includes(plan.approvedStagePackage), "Approval must identify one frozen package.");
  } else {
    assert.equal(plan.approvedStagePackage, null, "A closed approval must have no package.");
  }
  assert.deepEqual(plan.publicPortal.map(item => item.name), portalOrder);
  for (const entry of plan.publicPortal) {
    assert.equal(entry.version, "1.1.0");
    assert.match(entry.integrity, sri);
  }
  const predecessors = new Map();
  for (const [wave, names] of plan.waves.entries()) {
    for (const name of names) {
      const record = plan.archives.find(entry => entry.name === name);
      const expected = ["@hia-doc/javadoc-spec", "@hia-doc/java-doc-extractor"].includes(name) ? "0.1.0" : "0.1.1";
      assert.equal(record.version, expected);
      assert.equal(record.filename, name.slice(1).replace("/", "-") + "-" + expected + ".tgz");
      assert.match(record.sha256, /^[a-f0-9]{64}$/u);
      assert.match(record.integrity, sri);
      assert(Number.isSafeInteger(record.size) && record.size > 0);
      for (const [parent, required] of Object.entries(record.dependencies ?? {})) {
        assert.equal(predecessors.get(parent)?.version, required);
        assert(predecessors.get(parent).wave < wave);
      }
      predecessors.set(name, { wave, version: record.version });
    }
  }
  return plan;
}

/**
 * @lang zh-CN 暂存须由默认分支显式调度，且选中的包须匹配版本化单包批准。
 * @lang en Require explicit default-branch dispatch and a versioned approval for the selected package.
 */
export function selectApprovedJavaDocWave(plan, env) {
  assert.equal(env.GITHUB_REPOSITORY, owner);
  assert.equal(env.GITHUB_REF, "refs/heads/main");
  assert.equal(env.GITHUB_WORKFLOW_REF, owner + "/" + workflow + "@refs/heads/main");
  assert.equal(env.GITHUB_EVENT_NAME, "workflow_dispatch");
  assert.equal(plan.stageApproved, true, "Staging approval is closed.");
  assert.match(env.JAVADOC_WAVE ?? "", /^[1-4]$/u);
  const position = Number(env.JAVADOC_WAVE) - 1;
  // <lang><zh-CN>每次调用只处理一个包，超时后可先核对该包，其同波次同伴仍可单独继续。</zh-CN><en>One package per invocation allows a timed-out target to be reconciled while siblings can proceed independently.</en></lang>
  const selected = plan.waves[position].find(name => name === env.JAVADOC_PACKAGE);
  assert(selected, "The target must be a package in the requested wave.");
  assert.equal(selected, plan.approvedStagePackage, "The target must match the individually approved package.");
  assert.equal(env.JAVADOC_CONFIRMATION, "stage " + selected);
  return { selected, previous: plan.waves.slice(0, position).flat() };
}

/**
 * @lang zh-CN 从固定提交重打包，并逐一核对已验归档的 SHA-256、SHA-512、大小和清单。
 * @lang en Pack from the pinned source and require the approved bytes, size and manifest for every archive.
 */
function bindArchives(plan, source, out, npm) {
  const head = execFileSync("git", ["rev-parse", "HEAD"], { cwd: source, encoding: "utf8" }).trim();
  assert.equal(head, plan.sourceCommit);
  const status = execFileSync("git", ["status", "--porcelain", "--untracked-files=all", "--", "packages"], { cwd: source, encoding: "utf8" }).trim();
  assert.equal(status, "", "Release packages must match the pinned checkout.");
  mkdirSync(out, { recursive: true });
  for (const item of plan.archives) {
    const cwd = path.join(source, "packages", item.name.slice(prefix.length));
    const packed = JSON.parse(execFileSync(process.execPath, [npm, "pack", "--ignore-scripts", "--json", "--pack-destination", out],
      { cwd, encoding: "utf8", timeout: 30000 }))[0];
    assert.equal(packed.filename, item.filename);
    assert.equal(packed.name, item.name);
    assert.equal(packed.version, item.version);
    assert.equal(packed.size, item.size);
    assert.equal(packed.integrity, item.integrity);
    assert(packed.files.some(record => record.path === "LICENSE"));
    const archive = path.join(out, item.filename);
    const bytes = readFileSync(archive);
    assert.equal(createHash("sha256").update(bytes).digest("hex"), item.sha256);
    assert.equal("sha512-" + createHash("sha512").update(bytes).digest("base64"), item.integrity);
    const manifest = JSON.parse(execFileSync("tar", ["-xOzf", archive, "package/package.json"], { encoding: "utf8" }));
    assert.equal(manifest.name, item.name);
    assert.equal(manifest.version, item.version);
    assert.equal(manifest.publishConfig.access, "public");
    assert.deepEqual(manifest.dependencies ?? {}, item.dependencies ?? {});
  }
}

/**
 * @lang zh-CN 匿名读回一个包的公开状态，不注入维护者凭据。
 * @lang en Observe one package's public registry state without maintainer credentials.
 */
async function lookup(name) {
  const response = await fetch(registry + encodeURIComponent(name), { signal: AbortSignal.timeout(15000) });
  if (response.status === 404) return { status: 404 };
  assert.equal(response.status, 200, "Unexpected registry response for " + name);
  return { status: 200, packument: await response.json() };
}

/**
 * @lang zh-CN 首发暂存前核对公共运行版本、全部前序波次和当前新包名称。
 * @lang en Before staging, verify the public runtime cohort, every prior wave and each current package's free name.
 */
async function stageApprovedWave(plan, out, npm, selection) {
  assert(process.env.NODE_AUTH_TOKEN, "No scoped first-release credential is available.");
  for (const candidate of [...plan.publicPortal, ...plan.archives.filter(item => selection.previous.includes(item.name))]) {
    const result = await lookup(candidate.name);
    assert.equal(result.packument?.versions[candidate.version]?.dist?.integrity, candidate.integrity, "Registry bytes do not match the prerequisite: " + candidate.name);
  }
  const item = plan.archives.find(candidate => candidate.name === selection.selected);
  const result = await lookup(item.name);
  assert.equal(result.status, 404, "A first-release package name is no longer empty: " + item.name);
  execFileSync(process.execPath, [npm, "stage", "publish", path.join(out, item.filename), "--access", "public", "--provenance", "--tag", "latest", "--registry", registry], { stdio: "inherit", timeout: 120000 });
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  const [mode, planFile, source, output, npm, control] = process.argv.slice(2);
  assert(["local", "audit", "stage"].includes(mode));
  assert(path.isAbsolute(npm));
  const plan = validateJavaDocFirstRelease(read(planFile));
  const stage = mode === "stage" ? selectApprovedJavaDocWave(plan, process.env) : null;
  const out = path.resolve(output);
  bindArchives(plan, path.resolve(source), out, npm);
  const packages = [];
  const portal = [];
  if (mode === "audit") {
    assert.equal(process.env.GITHUB_REPOSITORY, owner);
    assert.equal(process.env.GITHUB_WORKFLOW_REF, owner + "/" + workflow + "@" + process.env.GITHUB_REF);
    const { probeOidc } = await import(pathToFileURL(path.resolve(control, "scripts/publish-npm-candidate.mjs")).href);
    for (const item of plan.archives) {
      const result = await lookup(item.name);
      const authority = await probeOidc(item.name, process.env);
      packages.push({ name: item.name, version: item.version, registryStatus: result.status,
        publishedTarget: Boolean(result.packument?.versions[item.version]), oidc: authority });
    }
    for (const item of plan.publicPortal) {
      const result = await lookup(item.name);
      portal.push({ name: item.name, version: item.version, exactArchivePublished: result.packument?.versions[item.version]?.dist?.integrity === item.integrity });
    }
  }
  const receipt = { mode, sourceCommit: plan.sourceCommit, stageApproved: plan.stageApproved, approvedStagePackage: plan.approvedStagePackage, archives: plan.archives, packages, portal };
  writeFileSync(path.join(out, "receipt.json"), JSON.stringify(receipt, null, 2) + "\n", { flag: "wx" });
  console.log(JSON.stringify(receipt));
  if (stage) await stageApprovedWave(plan, out, npm, stage);
}
