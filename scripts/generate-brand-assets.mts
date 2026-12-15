/**
 * Generates static brand assets from src/components/brand/mark.ts:
 *   src/app/icon.svg          favicon (SVG, modern browsers)
 *   src/app/favicon.ico       16/32/48 px (legacy browsers, /favicon.ico requests)
 *   src/app/apple-icon.png    180 px home-screen icon
 *   public/brand/*            icon + wordmark (light/dark) SVG and PNG for docs/README
 *
 * Run: npm run brand:generate   (requires Playwright's Chromium: npm run test:e2e:install)
 * Optional: --preview <file.png> renders a review sheet of all sizes on light and dark.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "@playwright/test";
import { appIconSvg, wordmarkSvg } from "../src/components/brand/mark.ts";

const root = process.cwd();
const out = (p: string) => join(root, p);

async function main() {
  const browser = await chromium.launch();
  const page = await browser.newPage({ deviceScaleFactor: 1 });

  async function rasterize(svg: string, width: number, height: number, scale = 1) {
    await page.setViewportSize({ width: width * scale, height: height * scale });
    await page.setContent(
      `<html><body style="margin:0;background:transparent">` +
        `<div style="width:${width * scale}px;height:${height * scale}px">${svg
          .replace(/width="\d+"/, `width="${width * scale}"`)
          .replace(/height="\d+"/, `height="${height * scale}"`)}</div></body></html>`,
    );
    return page.screenshot({
      omitBackground: true,
      clip: { x: 0, y: 0, width: width * scale, height: height * scale },
    });
  }

  // Favicon + app icons
  writeFileSync(out("src/app/icon.svg"), appIconSvg(32) + "\n");
  const icoSizes = [16, 32, 48];
  const icoPngs: Buffer[] = [];
  for (const s of icoSizes) icoPngs.push(await rasterize(appIconSvg(s), s, s));
  writeFileSync(out("src/app/favicon.ico"), buildIco(icoSizes.map((s, i) => [s, icoPngs[i]!])));
  writeFileSync(out("src/app/apple-icon.png"), await rasterize(appIconSvg(180), 180, 180));

  // Docs / README assets
  writeFileSync(out("public/brand/leadpilot-icon.svg"), appIconSvg(32) + "\n");
  writeFileSync(out("public/brand/leadpilot-wordmark-light.svg"), wordmarkSvg("light") + "\n");
  writeFileSync(out("public/brand/leadpilot-wordmark-dark.svg"), wordmarkSvg("dark") + "\n");
  writeFileSync(
    out("public/brand/leadpilot-icon-512.png"),
    await rasterize(appIconSvg(512), 512, 512),
  );
  writeFileSync(
    out("public/brand/leadpilot-wordmark-light.png"),
    await rasterize(wordmarkSvg("light"), 196, 32, 4),
  );
  writeFileSync(
    out("public/brand/leadpilot-wordmark-dark.png"),
    await rasterize(wordmarkSvg("dark"), 196, 32, 4),
  );

  const previewIdx = process.argv.indexOf("--preview");
  if (previewIdx !== -1 && process.argv[previewIdx + 1]) {
    const sizes = [16, 24, 32, 48, 64, 128];
    const row = (bg: string, theme: "light" | "dark") =>
      `<div style="display:flex;align-items:center;gap:28px;padding:28px;background:${bg}">` +
      sizes.map((s) => appIconSvg(s)).join("") +
      `<div style="margin-left:24px">${wordmarkSvg(theme).replace('width="196" height="32"', 'width="294" height="48"')}</div></div>`;
    await page.setViewportSize({ width: 900, height: 400 });
    await page.setContent(
      `<html><body style="margin:0">${row("#F8FAFC", "light")}${row("#0A0F1A", "dark")}</body></html>`,
    );
    await page.screenshot({ path: process.argv[previewIdx + 1], fullPage: true });
  }

  await browser.close();
}

/** ICO container holding PNG images (supported by all current browsers). */
function buildIco(images: Array<[number, Buffer]>): Buffer {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(images.length, 4);
  const entries: Buffer[] = [];
  let offset = 6 + 16 * images.length;
  for (const [size, png] of images) {
    const e = Buffer.alloc(16);
    e.writeUInt8(size >= 256 ? 0 : size, 0);
    e.writeUInt8(size >= 256 ? 0 : size, 1);
    e.writeUInt8(0, 2);
    e.writeUInt8(0, 3);
    e.writeUInt16LE(1, 4);
    e.writeUInt16LE(32, 6);
    e.writeUInt32LE(png.length, 8);
    e.writeUInt32LE(offset, 12);
    offset += png.length;
    entries.push(e);
  }
  return Buffer.concat([header, ...entries, ...images.map(([, png]) => png)]);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
