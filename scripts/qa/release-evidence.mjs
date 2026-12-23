import assert from "node:assert/strict";
import { readFileSync, statSync } from "node:fs";

// This contract is deliberately independent of the runner. A partial run,
// a missing screen or a skipped restore must not produce release evidence.
export const stages = [
  "isolated preflight",
  "lint",
  "unit tests",
  "storefront build",
  "field build",
  "disposable PostgreSQL",
  "legacy quarantine and rollback",
  "field, warehouse, pilot, expansion and restore",
  "local private object storage",
  "reviewed catalogue and recovery",
  "member privacy, orders and page checks",
  "installation, requests, updates and barcode photos",
  "disabled preview and existing member pages",
];
// Any change to the preserved source fixtures needs a fresh reconciliation review.
export const legacyBaseline = {
  fingerprint: "f323eded23bf7b76abf0d0b1cea31b7ea11062532066bc7960b950eccc5a2612",
  records: 534,
  units: 392,
  shared: 33,
  unresolved: 376,
  incomplete: 16,
  released: 0,
};
export const recoveryBaseline = {
  approved: { visible: 360, rollback: 0 },
  withdrawn: { visible: 0, rollback: 359 },
};

export const screens = {
  preview: [
    "home",
    "home-spec",
    "product",
    "unconfirmed",
    "catalogue",
    "listing",
    "profile",
    "shortlist",
    "comparison",
    "account",
    "orders",
    "tracking",
    "samples",
  ],
  handoff: ["handoff", "handoff-product", "handoff-withdrawn", "prepare", "review", "queue", "decisions"],
  platforms: ["deletion", "support-request", "updates", "shipping", "scan"],
  expansion: ["browse", "category", "supplier"],
};
const widths = [360, 390, 768, 1024, 1440, 1920, 2560];
const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));

export function browserEvidence(started, finished, read = readJson, stat = statSync) {
  const counts = { views: 0, screenshots: 0, linkChecks: 0, accessibilityScans: 0, violations: 0 };
  for (const [suite, names] of Object.entries(screens)) {
    const dir = "qa-report/gate-member-" + suite;
    const report = read(dir + "/report.json");
    const when = Date.parse(report.when);
    assert.ok(when >= Date.parse(started) && when <= Date.parse(finished), "Stale browser report");
    assert.deepEqual(
      report.pages.map((p) => p.path).sort(),
      names.map((name) => "/" + name + ".html").sort(),
      "Unexpected set of rendered pages",
    );
    for (const page of report.pages) {
      assert.deepEqual(page.failures, [], "Browser checks failed");
      const slug = page.path.slice(1, -5);
      const expected = widths.map((w) => dir + "/" + slug + "-html-" + w + ".png");
      assert.deepEqual(page.screenshots, expected, "Incomplete viewport coverage");
      for (const path of expected) {
        const file = stat(path);
        assert.ok(
          file.isFile() &&
            file.size > 0 &&
            file.mtimeMs >= when - 1000 &&
            file.mtimeMs <= Date.parse(finished) + 1000,
          "Missing or stale screenshot",
        );
      }
      assert.ok(Number.isSafeInteger(page.links) && page.links >= 0, "Missing link checks");
      counts.views++;
      counts.linkChecks += page.links;
      counts.screenshots += expected.length;
      for (const width of [390, 1440]) {
        const violations = page.axe[width];
        assert.ok(Array.isArray(violations), "Missing accessibility scan");
        assert.ok(
          !violations.some((issue) => ["critical", "serious"].includes(issue.impact)),
          "Blocking accessibility finding",
        );
        counts.violations += violations.length;
        counts.accessibilityScans++;
      }
    }
  }
  return counts;
}

export function verifyRelease(report, revision, read, stat) {
  assert.match(revision, /^[0-9a-f]{40}$/);
  assert.equal(report.revision, revision, "Release report is for a different commit");
  assert.equal(report.localChanges, false, "Release requires a clean checkout");
  assert.equal(report.suite, "all", "Release requires the full suite");
  assert.equal(report.status, "passed", "Release checks did not pass");
  assert.equal(report.cleanedUp, true, "Release cleanup incomplete");
  assert.ok(Date.parse(report.finished) >= Date.parse(report.started), "Invalid run times");
  assert.deepEqual(
    report.steps.map((s) => s.name),
    stages,
    "Release steps are missing or out of order",
  );
  for (const step of report.steps) {
    assert.equal(step.status, "passed", "A release step was incomplete");
    assert.ok(Number.isFinite(step.seconds) && step.seconds >= 0, "Missing step duration");
  }
  assert.deepEqual(
    report.legacy,
    legacyBaseline,
    "Recheck the preserved records and evidence before release",
  );
  assert.deepEqual(report.recovery, recoveryBaseline, "Unproven catalogue recovery or rollback");
  const verified = browserEvidence(report.started, report.finished, read, stat);
  assert.deepEqual(report.browser, verified, "Browser evidence changed after the release run");
  return [
    "## Isolated release checks passed",
    "",
    "- Tested commit `" + revision + "`",
    "- Held all " + report.legacy.records + " source records. Released no inventory.",
    "- Restored the approved and withdrawn catalogues. Tested withdrawal and fresh approval on copies.",
    "- All " + stages.length + " steps passed on a clean checkout. The temporary cluster was removed.",
    "- " +
      verified.views +
      " views, " +
      verified.screenshots +
      " screenshots and " +
      verified.linkChecks +
      " link checks",
    "- " +
      verified.accessibilityScans +
      " accessibility scans with " +
      verified.violations +
      " automated findings",
    "",
    "Synthetic fixtures only. No deployment or external transaction was attempted.",
    "",
  ].join("\n");
}
