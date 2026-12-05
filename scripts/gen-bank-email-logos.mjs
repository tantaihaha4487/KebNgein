import { readdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const logos = new URL("../public/bank-logos/", import.meta.url);
const filenames = (await readdir(logos)).filter((file) => file.endsWith(".webp")).sort();
const entries = await Promise.all(filenames.map(async (filename) => {
  const code = filename.slice(0, -".webp".length);
  const input = fileURLToPath(new URL(filename, logos));
  const png = await sharp(input).resize(64, 64).png({ palette: true, colours: 32 }).toBuffer();
  const chunks = png.toString("base64").match(/.{1,100}/g);
  return `  ${JSON.stringify(code)}:\n    ${chunks.map((chunk) => JSON.stringify(chunk)).join(" +\n    ")},`;
}));

const output = [
  "// Generated from public/bank-logos; see its README and license.",
  "// Regenerate with: bun run scripts/gen-bank-email-logos.mjs",
  'import type { ThaiBankCode } from "@/lib/validation/bank-account";',
  "",
  "export const BANK_LOGO_PNG_BASE64 = {",
  ...entries,
  "} satisfies Record<ThaiBankCode, string>;",
  "",
].join("\n");

await writeFile(new URL("../src/lib/email/bank-logo-png.ts", import.meta.url), output);
