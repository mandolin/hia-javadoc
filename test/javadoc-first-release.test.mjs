/**
 * @file
 * @lang zh-CN 验证受控首发的包范围、波次、默认分支及批准状态。
 * @lang en Verify that first-publication scope, waves, ref and approval are guarded.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { selectApprovedJavaDocWave, validateJavaDocFirstRelease } from "../scripts/javadoc-first-release.mjs";
const plan = JSON.parse(readFileSync(new URL("../release/javadoc-first-publication.json", import.meta.url), "utf8"));

test("all five frozen archives are pinned in dependency order", () => {
  assert.equal(validateJavaDocFirstRelease(plan), plan);
  const clone = structuredClone(plan);
  clone.archives[1].dependencies["@hia-doc/javadoc-runner"] = "0.1.1";
  assert.throws(() => validateJavaDocFirstRelease(clone));
  assert.throws(() => validateJavaDocFirstRelease({ ...plan, archives: plan.archives.slice(1) }));
  assert.throws(() => validateJavaDocFirstRelease({ ...plan, stageApproved: true, approvedStagePackage: null }));
  assert.throws(() => validateJavaDocFirstRelease({ ...plan, stageApproved: false, approvedStagePackage: plan.waves[0][0] }));
});
test("default, invalid-ref and wrong-wave staging attempts are denied", () => {
  const env = {
    GITHUB_REPOSITORY: plan.repository, GITHUB_REF: "refs/heads/main", GITHUB_EVENT_NAME: "workflow_dispatch",
    GITHUB_WORKFLOW_REF: plan.repository + "/.github/workflows/npm-trusted-publish.yml@refs/heads/main",
    JAVADOC_WAVE: "2", JAVADOC_PACKAGE: "@hia-doc/javadoc-adapter", JAVADOC_CONFIRMATION: "stage @hia-doc/javadoc-adapter"
  };
  const closed = { ...plan, stageApproved: false, approvedStagePackage: null };
  assert.throws(() => selectApprovedJavaDocWave(closed, env), /approval/);
  const approved = { ...plan, stageApproved: true, approvedStagePackage: env.JAVADOC_PACKAGE };
  const sibling = "@hia-doc/java-doc-extractor";
  assert.throws(() => selectApprovedJavaDocWave(approved, {
    ...env, JAVADOC_PACKAGE: sibling, JAVADOC_CONFIRMATION: "stage " + sibling
  }), /individually approved package/);
  assert.throws(() => selectApprovedJavaDocWave(approved, { ...env, GITHUB_EVENT_NAME: "push" }));
  assert.throws(() => selectApprovedJavaDocWave(approved, { ...env, GITHUB_REF: "refs/heads/release/wp174-java-first" }));
  assert.throws(() => selectApprovedJavaDocWave(approved, { ...env, JAVADOC_CONFIRMATION: "stage @hia-doc/javadoc-spec" }));
  assert.throws(() => selectApprovedJavaDocWave(approved, { ...env, JAVADOC_PACKAGE: "@hia-doc/javadoc-spec" }));
  assert.deepEqual(selectApprovedJavaDocWave(approved, env), {
    selected: "@hia-doc/javadoc-adapter", previous: plan.waves[0]
  });
});
