import { build } from "vite";
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";

// This entry never loads the storefront plugins or its environment.
await build({
  root: "field",
  configFile: false,
  envDir: false,
  publicDir: "static",
  build: { outDir: "../dist/field", emptyOutDir: true },
});
const root = "dist/field/";
const files = readdirSync(root, { recursive: true, withFileTypes: true })
  .filter((f) => f.isFile())
  .map((f) => (f.parentPath + "/" + f.name).replaceAll("\\", "/").replace(/^dist\/field\/+/, ""))
  .sort();
const template = readFileSync("field/offline.js", "utf8");
const hash = createHash("sha256").update(template);
for (const name of files) hash.update(name).update(readFileSync(root + name));
writeFileSync(
  root + "sw.js",
  template
    .replace('"BUILD_ID"', JSON.stringify(hash.digest("hex").slice(0, 12)))
    .replace('["SHELL_FILES"]', JSON.stringify(files.map((f) => (f === "index.html" ? "/" : "/" + f)))),
);
