import test from "node:test";
import assert from "node:assert/strict";
import {
  legacyBaseline,
  recoveryBaseline,
  browserEvidence,
  screens,
  stages,
  verifyRelease,
} from "./release-evidence.mjs";

const revision = "a".repeat(40);
const started = "2026-12-20T02:00:00Z",
  when = "2026-12-20T02:04:00Z",
  finished = "2026-12-20T02:05:00Z";
const stat = () => ({ isFile: () => true, mtimeMs: Date.parse(when), size: 1000 });
function read(path) {
  const dir = path.slice(0, path.lastIndexOf("/"));
  const names = screens[dir.split("-").at(-1)];
  return {
    when,
    pages: names.map((name) => ({
      path: "/" + name + ".html",
      links: 2,
      failures: [],
      axe: { 390: [], 1440: [] },
      screenshots: [360, 390, 768, 1024, 1440, 1920, 2560].map(
        (w) => dir + "/" + name + "-html-" + w + ".png",
      ),
    })),
  };
}
const full = {
  revision,
  legacy: legacyBaseline,
  recovery: recoveryBaseline,
  suite: "all",
  started,
  finished,
  localChanges: false,
  status: "passed",
  cleanedUp: true,
  steps: stages.map((name) => ({ name, status: "passed", seconds: 1 })),
  browser: { views: 28, screenshots: 196, linkChecks: 56, accessibilityScans: 56, violations: 0 },
};

test("a complete release summary contains only verified totals and the tested revision", () => {
  const summary = verifyRelease(full, revision, read, stat);
  assert.ok(summary.includes(revision));
  assert.match(summary, /28 views, 196 screenshots/);
  assert.doesNotMatch(summary, /\.png|\.html|127\.0\.0\.1/);
});

test("subsets, changed checkouts, stale revisions, incomplete steps and failed cleanup block release", () => {
  for (const patch of [
    { suite: "members" },
    { revision: "b".repeat(40) },
    { legacy: { ...legacyBaseline, released: 1 } },
    { legacy: { ...legacyBaseline, fingerprint: "drift" } },
    { recovery: { approved: recoveryBaseline.approved } },
    { localChanges: true },
    { cleanedUp: false },
    { status: "running" },
    { steps: full.steps.slice(1) },
    { steps: full.steps.map((s, i) => (i === 1 ? { ...s, status: "failed" } : s)) },
    { browser: { ...full.browser, views: 13 } },
    { finished: "invalid" },
  ])
    assert.throws(() => verifyRelease({ ...full, ...patch }, revision, read, stat));
});

test("a stale or missing browser check and failed accessibility checks cannot be counted as coverage", () => {
  for (const patch of [
    (r) => (r.when = "2020-01-01"),
    (r) => r.pages.pop(),
    (r) => r.pages[0].screenshots.pop(),
    (r) => r.pages[0].failures.push({ kind: "overflow" }),
    (r) => delete r.pages[0].axe[390],
    (r) => r.pages[0].axe[1440].push({ impact: "serious" }),
  ])
    assert.throws(() =>
      browserEvidence(
        started,
        finished,
        (path) => {
          const r = read(path);
          patch(r);
          return r;
        },
        stat,
      ),
    );
  for (const change of [{ size: 0 }, { mtimeMs: 0 }, { isFile: () => false }])
    assert.throws(() => browserEvidence(started, finished, read, () => ({ ...stat(), ...change })));
});

import { failureAlerts } from "./release-alerts.mjs";
test("operational alerts are actionable and never echo untrusted output", () => {
  assert.deepEqual(failureAlerts(full), []);
  const report = {
    status: "failed",
    steps: [{ name: "PRIVATE sample", status: "failed" }],
    cleanedUp: false,
  };
  assert.equal(failureAlerts(report).length, 2);
  assert.doesNotMatch(failureAlerts(report).join(" "), /PRIVATE/);
  report.cleanedUp = true;
  report.steps[0].name = "reviewed catalogue and recovery";
  assert.match(failureAlerts(report)[0], /publication closed/);
});
