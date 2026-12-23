// A local rehearsal only. Never accepts a database, project or Worker target.
// Run in a clean checkout as an unprivileged user with PostgreSQL 16 on PATH.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import {
  existsSync,
  readFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import { chromium } from "playwright";
import { failureAlerts, notifyFailure } from "./release-alerts.mjs";
import { rehearseHold } from "./legacy-hold.mjs";
import { browserEvidence } from "./release-evidence.mjs";

const args = process.argv.slice(2);
if (args.length > 1 || (args.length && !["--field", "--members", "--handoff"].includes(args[0]))) {
  throw new Error("Use no arguments for all checks, or --field, --members or --handoff");
}
const handoffOnly = args.includes("--handoff");
const field = !args.includes("--members") && !handoffOnly;
const members = !args.includes("--field");
const suite = args[0]?.slice(2) || "all";
const output = "qa-report/release-" + suite + ".json";
mkdirSync("qa-report", { recursive: true });
const report = { suite, started: new Date().toISOString(), status: "running", steps: [] };
const save = () => writeFileSync(output, JSON.stringify(report, null, 2) + "\n");
save();
const sandbox = mkdtempSync(join(tmpdir(), "lotwise-release-"));
const data = join(sandbox, "data");
const env = {
  PATH: process.env.PATH,
  HOME: sandbox,
  CI: "true",
  LANG: "C.UTF-8",
  PLAYWRIGHT_BROWSERS_PATH:
    process.env.PLAYWRIGHT_BROWSERS_PATH || join(homedir(), ".cache", "ms-playwright"),
  WRANGLER_SEND_METRICS: "false",
  npm_config_audit: "false",
  npm_config_fund: "false",
  npm_config_offline: "true",
};
for (const key of ["LD_LIBRARY_PATH", "DYLD_LIBRARY_PATH", "SystemRoot"])
  if (process.env[key]) env[key] = process.env[key];
const exec = (bin, ...args) =>
  execFileSync(bin, args, { env, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }).trim();

let child,
  interrupted = false;
for (const signal of ["SIGTERM", "SIGINT"])
  process.on(signal, () => {
    interrupted = true;
    if (child?.pid) {
      try {
        process.kill(-child.pid, "SIGTERM");
      } catch {
        child.kill();
      }
    }
  });

async function run(bin, ...args) {
  child = spawn(bin, args, { env, detached: true, stdio: "inherit" });
  const [code] = await once(child, "exit");
  child = null;
  assert.equal(code, 0, bin + " failed");
}
async function step(name, fn) {
  if (interrupted) throw new Error("Interrupted");
  const record = { name, status: "running" };
  report.steps.push(record);
  save();
  console.log("\nRunning " + name);
  const start = Date.now();
  try {
    await fn();
    record.status = "passed";
  } catch (error) {
    record.status = "failed";
    throw error;
  } finally {
    record.seconds = Math.round((Date.now() - start) / 100) / 10;
    save();
  }
}

async function start() {
  const probe = createServer();
  probe.listen(0, "127.0.0.1");
  await once(probe, "listening");
  const port = probe.address().port;
  await new Promise((resolve) => probe.close(resolve));
  exec("initdb", "-D", data, "-U", "postgres", "-A", "trust", "--locale=C", "-E", "UTF8");
  exec(
    "pg_ctl",
    "-D",
    data,
    "-l",
    join(sandbox, "postgres.log"),
    "-o",
    "-k '' -h 127.0.0.1 -p " + port,
    "-w",
    "start",
  );
  const connectionString = "postgresql://postgres@127.0.0.1:" + port + "/postgres";
  const db = new pg.Client({ connectionString, connectionTimeoutMillis: 5000 });
  try {
    await db.connect();
    const { rows } = await db.query("show data_directory");
    assert.equal(rows[0].data_directory, data, "Unexpected cluster");
  } finally {
    await db.end();
  }
  env.FIELD_TEST_DB = connectionString;
}

try {
  await step("isolated preflight", async () => {
    assert.ok(process.getuid?.() !== 0, "PostgreSQL requires an unprivileged user");
    for (const dir of [".", "field"]) {
      const vars = readdirSync(dir).filter(
        (n) => /^\.(env|dev\.vars)(\.|$)/.test(n) && !n.endsWith(".example"),
      );
      assert.equal(vars.length, 0, "Run in a clean checkout without local environment files");
    }
    for (const bin of ["initdb", "pg_ctl", "pg_dump", "pg_restore"]) {
      assert.match(exec(bin, "--version"), /PostgreSQL\) 16\./, "Use PostgreSQL 16 tools");
    }
    const browser = await chromium.launch({ env });
    await browser.close();
    report.revision = exec("git", "rev-parse", "HEAD");
    report.localChanges = Boolean(exec("git", "status", "--porcelain"));
  });
  await step("lint", () => run("npm", "run", "lint"));
  await step("unit tests", () => run("npm", "run", "test:unit"));
  // The storefront build replaces dist. Always build the field shell last.
  if (members) await step("storefront build", () => run("npm", "run", "build"));
  if (field) await step("field build", () => run("npm", "run", "build:field"));
  await step("disposable PostgreSQL", start);
  await step("legacy quarantine and rollback", async () => {
    report.legacy = await rehearseHold(env.FIELD_TEST_DB);
  });
  const qa = (script, ...args) => run(process.execPath, "scripts/qa/" + script + ".mjs", ...args);
  if (field) {
    await step("field, warehouse, pilot, expansion and restore", () =>
      qa("field", "--wrangler", "--pilot", "--expansion", "--restore"),
    );
    await step("local private object storage", () => qa("field", "--wrangler", "--r2"));
  }
  if (members) {
    await step("reviewed catalogue and recovery", async () => {
      env.CATALOGUE_DRILL = join(sandbox, "catalogue-drill.json");
      await qa("expansion-member", "--handoff");
      report.recovery = JSON.parse(readFileSync(env.CATALOGUE_DRILL, "utf8"));
      delete env.CATALOGUE_DRILL;
    });
  }
  if (members && !handoffOnly) {
    await step("member privacy, orders and page checks", () => qa("expansion-member", "--preview"));
    await step("installation, requests, updates and barcode photos", () => qa("expansion-member", "--platforms"));
    await step("disabled preview and existing member pages", async () => {
      await qa("expansion-member");
      report.browser = browserEvidence(report.started, new Date().toISOString());
    });
  }
  if (interrupted) throw new Error("Interrupted");
  report.status = "passed";
} catch (error) {
  report.status = "failed";
  throw error;
} finally {
  try {
    if (existsSync(join(data, "postmaster.pid"))) exec("pg_ctl", "-D", data, "-m", "fast", "-w", "stop");
    rmSync(sandbox, { recursive: true, force: true });
    report.cleanedUp = true;
  } catch (error) {
    report.status = "failed";
    report.cleanedUp = false;
    console.error("Could not clean up temporary cluster", sandbox, error.message);
    process.exitCode = 1;
  } finally {
    report.finished = new Date().toISOString();
    save();
    notifyFailure(failureAlerts(report));
    console.log("Local release checks " + report.status + " · " + output);
  }
}
