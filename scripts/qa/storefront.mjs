// A healthy HTTP response alone missed the old homepage in the previous release.
// Check both native documents on the compiled local Worker, including the no-WebGL path.
import assert from "node:assert/strict";
import { chromium } from "playwright";

const base = new URL(process.argv[2] || "http://127.0.0.1:4173");
assert.equal(base.hostname, "127.0.0.1");
const browser = await chromium.launch({
  args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
});
try {
  for (const phone of [true, false]) {
    const page = await browser.newPage({
      viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 },
      reducedMotion: phone ? "reduce" : "no-preference",
    });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("response", (r) => {
      if (r.url().startsWith(base.origin) && r.status() >= 400) errors.push(r.url());
    });
    if (phone) {
      await page.addInitScript(() => {
        const original = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (type, ...args) {
          return type.startsWith("webgl") ? null : original.call(this, type, ...args);
        };
      });
    }
    await page.goto(base.href, { waitUntil: "networkidle" });
    assert.equal(await page.locator("h1").innerText(), "Hold it before you buy the lot.");
    assert.equal(await page.locator(".word").innerText(), "Lotwise");
    assert.equal(await page.locator(".bar [data-login]").getAttribute("href"), "/login");
    assert.equal(await page.locator(".bar .btn").getAttribute("href"), "/join");
    assert.equal(await page.locator(".verb[data-scene]").count(), 6);
    assert.equal(await page.locator(".stage [data-layer=photos]").count(), 3);
    assert.ok(await page.evaluate(() => document.fonts.check('400 20px "STIX Two Text"')));
    await page.locator(".hero__body a").click();
    for (const path of ["/", "/listing"]) {
      assert.equal(new URL(page.url()).pathname, path);
      assert.equal(await page.locator("[data-seal]").getAttribute("href"), "/join");
      for (const [qty, price] of [
        [1000, "A$5.27"],
        [3000, "A$5.04"],
        [300, "A$6.85"],
      ]) {
        const tab = page.locator(`[data-qty="${qty}"]`);
        await tab.click();
        assert.equal(await tab.getAttribute("aria-pressed"), "true");
        assert.equal(await page.locator("[data-landed]").textContent(), price);
        if (phone) {
          const still = page.locator(".mobile-plate .plate__still");
          await page.locator(`.mobile-plate img[src="/lotwise/plate-${qty}.jpg"]`).waitFor();
          await still.evaluate((image) => image.decode());
          assert.ok((await page.locator(".plate__cap").textContent()).includes(qty.toLocaleString("en-AU")));
        }
        const amounts = await page.locator("[data-lines] tr td:last-child").allTextContents();
        assert.equal(amounts.pop(), price);
        const cents = (v) => Math.round(Number(v.replace("A$", "")) * 100);
        assert.equal(
          amounts.reduce((sum, v) => sum + cents(v), 0),
          cents(price),
        );
      }
      if (phone) {
        assert.ok(await page.locator(".mobile-plate .plate__still").isVisible());
        assert.equal(await page.locator("[data-plate] canvas").count(), 0);
        assert.doesNotMatch(await page.locator(".plate__cap").innerText(), /Drag to turn/);
      } else {
        const model = page.locator(".stage [data-plate] canvas");
        await model.waitFor({ state: "visible" });
        await model.press("ArrowRight");
        assert.equal(await page.locator(".stage .plate__still").isVisible(), false);
      }
      assert.deepEqual(
        await page.evaluate(() =>
          [...document.links]
            .filter(
              (a) => a.pathname === location.pathname && a.hash && !document.getElementById(a.hash.slice(1)),
            )
            .map((a) => a.hash),
        ),
        [],
      );
      if (path === "/") {
        await page.getByRole("link", { name: "Open the listing" }).click();
        await page.waitForURL("**/listing");
        await page.locator(".listing h1").waitFor();
      }
    }
    await page.locator(".word").click();
    await page.waitForURL(base.href);
    await page.locator(".hero h1").waitFor();
    assert.deepEqual(errors, []);
    await page.close();
    console.log(
      "PASS Lotwise home, listing, estimate tiers and " + (phone ? "reduced-motion fallback" : "3D sample"),
    );
  }
} finally {
  await browser.close();
}
