// Der reine Kern der App (vendort aus obsidian-kit `src/apps/pseudonymizer/core`) darf `obsidian` nicht importieren (PROF-OBS-03/04).
// Bewusst ein Script und kein grep-Einzeiler: grep in package.json erfasst nur eine
// Anfuehrungszeichen-Variante und laesst die andere still durch.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const ROOT = "src/vendor/kit-app/pseudonymizer/core";
const FORBIDDEN = /(?:from|import)\s*\(?\s*["']obsidian(\/[^"']*)?["']/;

// Ohne Guard crasht readdirSync mit ENOENT statt "nichts zu pruefen" zu melden (fehlendes Vendoring).
function walk(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((entry) => {
    const full = join(dir, entry);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

const files = walk(ROOT).filter((f) => f.endsWith(".ts"));
// CORE-TEST-19: „nichts gemessen“ ist kein Erfolg; ein leerer Lauf (falsches CWD, umbenannter Ordner) wäre ein stilles Grün.
if (files.length === 0) {
  console.error(`check:pure: keine .ts-Datei unter ${ROOT} gefunden — nichts geprüft (falsches Verzeichnis?)`);
  process.exit(1);
}
const offenders = files.filter((f) => FORBIDDEN.test(readFileSync(f, "utf8")));

if (offenders.length > 0) {
  console.error(`${ROOT} darf obsidian nicht importieren:`);
  for (const f of offenders) console.error(`  ${f}`);
  process.exit(1);
}
console.log(`check:pure: ${ROOT} ist frei von obsidian (${files.length} Dateien geprüft)`);
