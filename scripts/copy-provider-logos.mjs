/**
 * Copies the AI providers' logos into public/providers from the openly licensed
 * @lobehub/icons-static-svg package (MIT). Run after adding a provider:
 *
 *   node scripts/copy-provider-logos.mjs
 *
 * The names match `logo` in src/lib/folio-ai/provider-catalog.ts. A full-colour
 * drawing is used where there is one; the rest are drawn in the text colour.
 * A logo the package does not have is kept in scripts/logos (Folio AI's own mark is one of them).
 * The logos remain the trademarks of their owners.
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const source = join(root, "node_modules", "@lobehub", "icons-static-svg", "icons");
const own = join(root, "scripts", "logos");
const target = join(root, "public", "providers");
const catalog = readFileSync(join(root, "src", "lib", "folio-ai", "provider-catalog.ts"), "utf8");
const logos = [...new Set([...catalog.matchAll(/^\s+logo: "([a-z0-9-]+)",$/gm)].map(match => match[1]))];
if (!logos.length) throw new Error("No logos are named in the provider catalog.");

// OpenRouter's coloured mark is pale lime, which all but disappears on white.
const PREFER_PLAIN = new Set(["openrouter"]);

mkdirSync(target, { recursive: true });
for (const name of logos) {
  const colour = join(source, `${name}-color.svg`);
  const packaged = !PREFER_PLAIN.has(name) && existsSync(colour) ? colour : join(source, `${name}.svg`);
  const file = existsSync(packaged) ? packaged : join(own, `${name}.svg`);
  if (!existsSync(file)) throw new Error(`No logo called “${name}” in @lobehub/icons-static-svg or scripts/logos.`);
  copyFileSync(file, join(target, `${name}.svg`));
}
writeFileSync(join(target, "NOTICE.txt"), `Logo files from @lobehub/icons-static-svg (https://github.com/lobehub/lobe-icons), MIT licence,
copyright (c) LobeHub. sarvam.svg comes from models.dev (https://github.com/anomalyco/models.dev),
MIT licence. Each logo and name is a trademark of its owner; their use here only
says which services Folio can connect to, and does not mean they endorse Folio.
`);
console.log(`Copied ${logos.length} logos to public/providers.`);
