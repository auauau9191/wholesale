// The Round 4 source contains the original artwork, styles and scene choreography.
// Only ship its runtime assets. Keep full-page screenshots, notes and the standalone mock out of the build.
import { copyFileSync, cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export function prepareStorefront() {
  const src = "docs/rebuild/concepts-r3";
  const dest = "public/lotwise";
  const copy = (from, to) => copyFileSync(from, join(dest, to));
  for (const dir of ["fonts", "vendor"]) mkdirSync(join(dest, dir), { recursive: true });
  cpSync(join(src, "tex"), join(dest, "tex"), { recursive: true });
  for (const file of ["seal.json", "scenes.js", "media/jug-still.jpg"]) {
    copy(join(src, file), file.split("/").pop());
  }
  // Original isolated renders for browsers where the WebGL model cannot run.
  for (const qty of [300, 1000, 3000]) {
    const plate = `plate-${qty}.jpg`;
    copy(join(src, "shots", plate), plate);
  }
  copy("src/storefront/site.js", "site.js");
  const styles = [join(src, "site.css"), "src/storefront/production.css"];
  writeFileSync(join(dest, "site.css"), styles.map((file) => readFileSync(file, "utf8")).join("\n"));

  const font = "node_modules/@fontsource/stix-two-text";
  for (const weight of [400, 600]) {
    for (const style of ["normal", "italic"]) {
      const file = `stix-two-text-latin-${weight}-${style}.woff2`;
      copy(join(font, "files", file), "fonts/" + file);
    }
  }
  copy(join(font, "LICENSE"), "fonts/OFL.txt");
  for (const file of ["three.module.min.js", "three.core.min.js"]) {
    copy("node_modules/three/build/" + file, "vendor/" + file);
  }
  copy("node_modules/three/LICENSE", "vendor/three-license.txt");
  copy("node_modules/lottie-web/build/player/lottie_light.min.js", "vendor/lottie_light.min.js");
  copy("node_modules/lottie-web/LICENSE.md", "vendor/lottie-license.txt");
}
