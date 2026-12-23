import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, appendFileSync } from "node:fs";
import { notifyFailure } from "./release-alerts.mjs";
import { verifyDrafts } from "./store-previews.mjs";
import { verifyRelease } from "./release-evidence.mjs";

const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
function main() {
  const revision = git("rev-parse", "HEAD");
  if (process.env.GITHUB_ACTIONS === "true") {
    assert.equal(revision, process.env.GITHUB_SHA, "Checkout does not match the workflow commit");
  }
  assert.equal(git("status", "--porcelain"), "", "Checkout changed during the run");
  const report = JSON.parse(readFileSync("qa-report/release-all.json", "utf8"));
  const summary = verifyRelease(report, revision) + "\n- " + verifyDrafts(revision) + " synthetic store layouts verified. No signing or submission.";
  console.log(summary);
  if (process.env.GITHUB_ACTIONS === "true" && process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary + "\n");
  }
}
try {
  main();
} catch (error) {
  notifyFailure([
    "Verification failed. Recheck the revision, source fingerprints, recovery results and browser coverage.",
  ]);
  throw error;
}
