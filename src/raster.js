/** SVG to PNG with sharp (librsvg + Pango), which shapes Bangla and other complex scripts correctly. */
import { createRequire } from "node:module";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

export const FONT_STACK = "Noto Sans Bengali, sans-serif";
let loading;

/** Point fontconfig at the bundled Bangla font. Must happen before sharp is first loaded. */
function useBundledFont() {
  if (process.env.FONTCONFIG_FILE) return;
  let fonts;
  try {
    fonts = dirname(createRequire(import.meta.url).resolve("@expo-google-fonts/noto-sans-bengali/package.json"));
  } catch {
    return; // optional package missing: system fonts only
  }
  const dir = mkdtempSync(join(tmpdir(), "animatic-fonts-"));
  const escape = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  writeFileSync(join(dir, "fonts.conf"), `<?xml version="1.0"?><fontconfig><include ignore_missing="yes">/etc/fonts/fonts.conf</include><dir>${escape(fonts)}</dir><cachedir>${escape(join(dir, "cache"))}</cachedir></fontconfig>`);
  process.env.FONTCONFIG_FILE = join(dir, "fonts.conf");
}
export async function toPng(svg) {
  loading ??= (useBundledFont(), import("sharp"));
  const { default: sharp } = await loading;
  return sharp(Buffer.from(svg), { limitInputPixels: false }).png({ compressionLevel: 3 }).toBuffer();
}
