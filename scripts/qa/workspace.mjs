// Reuse the member fixture's disposable Postgres and loopback identity provider.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";

const member = [
  "/browse",
  "/category?code=C1",
  "/supplier?code=S1",
  "/product?id=P1",
  "/samples",
  "/orders",
  "/orders/WS-1042",
  "/orders/WS-1041",
  "/orders/new",
  "/compare",
  "/account",
  "/updates",
  "/scan",
];
const admin = [
  "",
  "/members",
  "/categories",
  "/suppliers",
  "/suppliers/S1",
  "/products",
  "/products/P1",
  "/sample-inventory",
  "/sample-requests",
  "/orders",
  "/orders/WS-1042",
  "/hubs",
  "/containers",
  "/supplier-pipeline",
  "/supplier-payouts",
  "/settings",
  "/requests",
  "/dispatch-labels",
  "/commission-statement",
].map((suffix) => "/admin" + suffix);
const axe = createRequire(import.meta.url).resolve("axe-core/axe.min.js");

export async function exerciseWorkspace(context, origin, identity, capture) {
  assert.equal(new URL(origin).hostname, "127.0.0.1");
  const output = "qa-report/workspace";
  mkdirSync(output, { recursive: true });
  const issues = [];
  const screens = async (token, paths) => {
    const page = await context.newPage();
    page.setDefaultTimeout(12000);
    page.on("pageerror", (e) => issues.push([page.url(), e.message]));
    await page.addInitScript(
      ({ user, token }) => {
        localStorage.setItem(
          "wholesale-auth",
          JSON.stringify({
            access_token: token,
            refresh_token: "fixture",
            user,
            expires_at: Math.floor(Date.now() / 1000) + 3600,
          }),
        );
        localStorage.setItem("wholesale-compare", JSON.stringify(["P1", "P2"]));
      },
      { user: identity.actors.get("Bearer " + token), token },
    );
    async function inspect(path, name) {
      await page.addScriptTag({ path: axe });
      for (const width of [360, 390, 768, 1024, 1440, 1920, 2560]) {
        await page.setViewportSize({ width, height: 900 });
        const metrics = await page.evaluate(async () => {
          await document.fonts.ready;
          const root = document.documentElement;
          const wide = [...document.querySelectorAll("main *")]
            .filter(
              (n) =>
                n.getBoundingClientRect().right > innerWidth + 1 &&
                !n.closest(".overflow-x-auto,.overflow-hidden"),
            )
            .slice(0, 3);
          return {
            overflow: root.scrollWidth - innerWidth,
            wide: wide.map((n) => n.outerHTML.slice(0, 120)),
            font: getComputedStyle(document.body).fontFamily,
          };
        });
        if (metrics.overflow > 0 || !metrics.font.includes("STIX Two Text"))
          issues.push([path, width, metrics]);
        if (![390, 1440].includes(width)) continue;
        await page.screenshot({
          path: output + "/" + name + "-" + width + ".png",
        });
        const failures = await page.evaluate(async () => {
          const { violations } = await window.axe.run(document, {
            runOnly: {
              type: "tag",
              values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"],
            },
          });
          return violations
            .filter(
              (v) =>
                ["serious", "critical"].includes(v.impact) ||
                v.id === "landmark-unique",
            )
            .map((v) => [
              v.id,
              v.nodes.length,
              v.nodes[0].html.slice(0, 160),
              v.nodes[0].failureSummary.slice(0, 190),
            ]);
        });
        if (failures.length) issues.push([path, width, failures]);
      }
      console.log("Checked", name, await page.locator("h1").allTextContents());
    }
    for (const path of paths) {
      await page.goto(origin + path, { waitUntil: "networkidle" });
      const name = token + path.replace(/\W+/g, "-");
      assert.equal(new URL(page.url()).pathname, path.split("?")[0]);
      await page.locator(".lw-workspace,.lw-print").first().waitFor();
      if (token === "first" || path === "/orders/WS-1041") {
        await page.getByText(/Bank transfer details are unavailable/).waitFor();
        assert.equal(await page.getByText(/YOUR BANK/).count(), 0);
      }
      if(path==="/orders/WS-1042") {
        await page.getByRole("heading",{name:"At sea"}).waitFor();
        assert.doesNotMatch(await page.locator("main").innerText(),/PRIVATE|OTHER-USER/);
      }
      if (path.startsWith("/orders/WS-")) {
        assert.doesNotMatch(
          await page.locator("main").innerText(),
          /undefined|NaN|A\$null/,
        );
      }
      await inspect(path, name);
      if (path === "/admin/requests") {
        await page.getByRole("button", { name: "TR", exact: true }).click();
        await page.getByRole("heading", { name: "Hesap talepleri" }).waitFor();
        await page.getByRole("button", { name: "İncelemeye başla" }).click();
        await page
          .getByLabel("Üyeye yanıt")
          .fill("Please confirm your registered name.");
        await inspect("Turkish request queue", "requests-tr");
        await page.getByRole("button", { name: "Yanıtı gönder" }).click();
        await page.getByText("Gösterilecek talep yok.").waitFor();
        await page.getByRole("button", { name: "EN", exact: true }).click();
        await page.getByRole("heading", { name: "Account requests" }).waitFor();
      }
      if (path === "/browse" || path === "/admin") {
        await capture(name, page);
        await page.setViewportSize({ width: 390, height: 844 });
        await page.getByRole("button", { name: "Open menu" }).click();
        await page.locator("dialog[open] .lw-links").waitFor();
        await page.keyboard.press("Escape");
        await page.locator("dialog").waitFor({ state: "hidden" });
        if (path === "/browse") {
          await page.getByRole("searchbox").fill("Brushed");
          await page
            .getByText("Brushed steel milk jug", { exact: true })
            .first()
            .waitFor();
        } else if (token === "staff") {
          await page
            .getByRole("button", { name: "Brisbane", exact: true })
            .click();
          await page.getByRole("button", { name: "TR", exact: true }).click();
          await page.getByRole("heading", { name: "Genel bakış" }).waitFor();
          await page.waitForLoadState("networkidle");
          await page
            .getByText(/İnceleme bekleyen hesap talepleri · Toplam 1/)
            .first()
            .waitFor();
          await inspect("Turkish overview", "admin-tr");
          await page.getByRole("button", { name: "EN", exact: true }).click();
          await page.getByRole("heading", { name: "Overview" }).waitFor();
        } else {
          assert.equal(
            await page.locator(".lw-links a[href='/admin/settings']").count(),
            0,
          );
          assert.equal(await page.locator(".lw-commission").count(), 0);
          assert.equal(
            await page.locator('a[href="/admin/requests"]').count(),
            0,
          );
        }
      }
    }
    await page.close();
  };
  await screens("local-test", member);
  await screens("first", ["/account"]);
  const opened = await fetch(origin + "/api/requests", {
    method: "POST",
    headers: {
      Authorization: "Bearer local-test",
      "Content-Type": "application/json",
      "X-Lotwise-Viewer": "test",
    },
    body: JSON.stringify({
      op: "ask",
      topic: "correction",
      body: "Please check my business name.",
    }),
  });
  assert.equal(opened.status, 200);
  await screens("staff", admin);
  await screens("desk", ["/admin"]);
  assert.deepEqual(issues, [], JSON.stringify(issues));
  console.log(
    "PASS member, administrator, hub staff, menu, search and language controls",
  );
}
