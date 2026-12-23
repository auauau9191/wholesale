// Browser layouts for internal editorial review. These are synthetic and are never submitted.
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";

export const targets = [
  ["iphone", 440, 956, 3],
  ["ipad", 1032, 1376, 2],
  ["android", 360, 640, 3],
  ["windows", 1920, 1080, 1],
  ["mac", 1440, 900, 2],
];
const listing = JSON.parse(readFileSync("store/listing.en-AU.json", "utf8"));
const out = "qa-report/store-drafts";
const views = { tracking: "/orders/WS-1042", updates: "/updates", scan: "/scan" };
export function validateListing() {
  for (const [key, max] of Object.entries({
    name: 30,
    subtitle: 30,
    shortDescription: 80,
    description: 4000,
  })) {
    const value = listing[key];
    assert.ok(value.trim().length > 0 && value.length <= max, key);
    assert.doesNotMatch(value, /https?:|@|\bfree\b|\$|\bguarantee/i);
  }
  assert.deepEqual(
    listing.screens.map((v) => v.key),
    Object.keys(views),
  );
  for (const url of Object.values(listing.links)) {
    assert.match(url, /^\/[a-z-]+$/);
    assert.ok(readFileSync("src/routes" + url + ".jsx", "utf8").includes('createFileRoute("' + url + '")'));
  }
}
export async function captureDrafts(browser, page, origin) {
  validateListing();
  assert.equal(new URL(origin).hostname, "127.0.0.1");
  const state = await page.context().storageState();
  assert.equal(state.origins.length, 1);
  assert.equal(state.origins[0].origin, origin);
  const item = state.origins[0].localStorage.find((item) => item.name === "wholesale-auth");
  assert.equal(JSON.parse(item.value).access_token, "local-test");
  const report = {
    kind: "Synthetic web layouts only",
    revision: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
    listing,
    images: [],
  };
  mkdirSync(out, { recursive: true });
  rmSync(out + "/index.json", { force: true });
  for (const [device, width, height, scale] of targets) {
    const context = await browser.newContext({
      storageState: state,
      viewport: { width, height },
      deviceScaleFactor: scale,
      reducedMotion: "reduce",
      serviceWorkers: "block",
      locale: "en-AU",
      timezoneId: "Australia/Sydney",
    });
    try {
      await context.route("**/*", (r) =>
        new URL(r.request().url()).origin === origin ? r.continue() : r.abort(),
      );
      const p = await context.newPage();
      p.setDefaultTimeout(12000);
      const errors = [];
      p.on("pageerror", (e) => errors.push(e.name));
      for (const { key } of listing.screens) {
        const path = views[key];
        await p.goto(origin + path, { waitUntil: "networkidle" });
        assert.equal(p.url(), origin + path);
        if (key === "tracking") await p.getByText("At sea", { exact: true }).first().waitFor();
        if (key === "updates") {
          await p.getByRole("button", { name: "Samples", exact: true }).click();
          await p
            .getByText(/Review your sample/)
            .first()
            .waitFor();
        }
        if (key === "scan") {
          const input = p.getByLabel("Sample reference");
          await input.fill("REQ-1");
          await input.press("Enter");
          await p.getByText(/View my samples/).waitFor();
          await input.blur();
          await p.evaluate(() => window.scrollTo(0, 0));
        }
        await p.evaluate(() => document.fonts.ready);
        assert.equal(await p.locator("h1").count(), 1);
        assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), width);
        assert.doesNotMatch(
          await p.locator("body").innerText(),
          /PRIVATE|OTHER-USER|@|Bearer |NaN|undefined/,
        );
        assert.deepEqual(errors, []);
        const file = device + "-" + key + ".png";
        const png = await p.screenshot({ animations: "disabled", path: out + "/" + file });
        assert.equal(png.readUInt32BE(16), width * scale);
        assert.equal(png.readUInt32BE(20), height * scale);
        report.images.push({
          file,
          width: width * scale,
          height: height * scale,
          sha256: createHash("sha256").update(png).digest("hex"),
        });
      }
    } finally {
      await context.close();
    }
  }
  writeFileSync(out + "/index.json", JSON.stringify(report, null, 2) + "\n");
  console.log("PASS", report.images.length, "synthetic phone, tablet and desktop layouts");
}

export function verifyDrafts(revision) {
  validateListing();
  const index = JSON.parse(readFileSync(out + "/index.json", "utf8"));
  assert.equal(index.revision, revision, "Screens were generated on a different revision");
  assert.deepEqual(index.listing, listing, "The listing has changed");
  const images = [];
  for (const [device, w, h, scale] of targets) {
    for (const { key } of listing.screens) {
      const file = device + "-" + key + ".png";
      const png = readFileSync(out + "/" + file);
      assert.equal(png.subarray(1, 4).toString(), "PNG");
      assert.equal(png.readUInt32BE(16), w * scale);
      assert.equal(png.readUInt32BE(20), h * scale);
      images.push({
        file,
        width: w * scale,
        height: h * scale,
        sha256: createHash("sha256").update(png).digest("hex"),
      });
    }
  }
  assert.deepEqual(index.images, images, "Store preview files changed");
  return images.length;
}
