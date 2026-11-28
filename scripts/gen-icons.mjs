import sharp from "sharp";
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = new URL("../", import.meta.url);
mkdirSync(new URL("public/icons/", root), { recursive: true });

// Verdana Health navy (DESIGN.md Primary Navy → its darkest hover step).
const NAVY = "#0F172A";
const NAVY_DARK = "#020617";

function flatIconSvg(size, padding) {
  const inner = size - padding * 2;
  const r = inner * 0.22;
  const symbolSize = inner * 0.56;
  return `
<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${NAVY}"/>
      <stop offset="1" stop-color="${NAVY_DARK}"/>
    </linearGradient>
  </defs>
  <rect x="${padding}" y="${padding}" width="${inner}" height="${inner}" rx="${r}" fill="url(#g)"/>
  <text x="50%" y="54%" text-anchor="middle" dominant-baseline="middle"
    font-family="Arial, Helvetica, sans-serif" font-weight="700"
    font-size="${symbolSize}" fill="#ffffff">฿</text>
</svg>`;
}

const targets = [
  { path: "public/icons/icon-192.png", size: 192, padding: 0 },
  { path: "public/icons/icon-512.png", size: 512, padding: 0 },
  { path: "public/icons/maskable-icon-512.png", size: 512, padding: 64 },
  { path: "src/app/apple-icon.png", size: 180, padding: 0 },
  { path: "src/app/icon.png", size: 32, padding: 0 },
];

for (const { path, size, padding } of targets) {
  const svg = Buffer.from(flatIconSvg(size, padding));
  const outputPath = fileURLToPath(new URL(path, root));
  await sharp(svg).png().toFile(outputPath);
  console.log("wrote", path);
}
