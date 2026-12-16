// Copia só as bandeiras usadas pelo filtro. Requer `flag-icons` instalado.
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const source = path.join(root, "node_modules/flag-icons/flags/4x3");
const destination = path.join(root, "public/flags");
const map = fs.readFileSync(path.join(root, "src/lib/language-flags.ts"), "utf8");
const codes = new Set(["xx"]);

for (const match of map.matchAll(/: "([a-z0-9-]+)"/g)) {
  if (!match[1].startsWith("atomix-")) {
    codes.add(match[1]);
  }
}

fs.mkdirSync(destination, { recursive: true });
const missing = [];
for (const code of codes) {
  const from = path.join(source, `${code}.svg`);
  if (!fs.existsSync(from)) {
    missing.push(code);
    continue;
  }
  fs.copyFileSync(from, path.join(destination, `${code}.svg`));
}

console.log(`copied ${codes.size - missing.length}`);
if (missing.length > 0) {
  console.log(`missing ${missing.join(", ")}`);
  process.exit(1);
}
