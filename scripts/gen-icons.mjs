import sharp from "sharp";
import { mkdirSync } from "node:fs";

const OUT_DIR = "/home/mashiro/Development/JavaScript/KebNgein/public/icons";
mkdirSync(OUT_DIR, { recursive: true });

// Verdana Health navy (DESIGN.md Primary Navy → its darkest hover step).
const NAVY = "#0F172A";
const NAVY_DARK = "#020617";

function flatIconSvg(size, { padding = 0 } = {}) {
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
  { name: "icon-192.png", size: 192, padding: 0 },
  { name: "icon-512.png", size: 512, padding: 0 },
  { name: "maskable-icon-512.png", size: 512, padding: 64 },
  { name: "apple-touch-icon.png", size: 180, padding: 0 },
];

for (const t of targets) {
  const svg = Buffer.from(flatIconSvg(t.size, { padding: t.padding }));
  await sharp(svg).png().toFile(`${OUT_DIR}/${t.name}`);
  console.log("wrote", t.name);
}

// favicon-sized PNG (32) for browser tab; also write a .ico via PNG fallback handled separately
await sharp(Buffer.from(flatIconSvg(32))).png().toFile(
  "/home/mashiro/Development/JavaScript/KebNgein/public/icons/favicon-32.png"
);
console.log("wrote favicon-32.png");
