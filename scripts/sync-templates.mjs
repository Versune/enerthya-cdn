import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

const [source, dest] = process.argv.slice(2);
if (!source || !dest) {
  console.error("usage: sync-templates.mjs <catalog.json> <templates-dir>");
  process.exit(1);
}

const catalog = JSON.parse(await readFile(source, "utf8"));
if (catalog.version !== 1 || !Array.isArray(catalog.templates) || catalog.templates.length === 0) {
  throw new Error("The catalog must be {version: 1, templates: [...]} with at least one template.");
}

const ids = new Set();
for (const template of catalog.templates) {
  if (ids.has(template.id)) throw new Error(`Duplicate template id ${template.id}.`);
  ids.add(template.id);
  for (const key of ["id", "name", "summary", "description", "image", "port", "healthcheckPath", "docsUrl", "dataPaths", "variables"]) {
    if (!(key in template)) throw new Error(`Template ${template.id} is missing ${key}.`);
  }
  if (!/^[a-z0-9][a-z0-9-]*$/.test(template.id)) {
    throw new Error(`Template id ${template.id} is not a safe file name.`);
  }
}

await rm(dest, { recursive: true, force: true });
await mkdir(dest, { recursive: true });
await writeFile(join(dest, "index.json"), `${JSON.stringify(catalog, null, 2)}\n`);
for (const template of catalog.templates) {
  await writeFile(join(dest, `${template.id}.json`), `${JSON.stringify(template, null, 2)}\n`);
}
console.log(`synced ${catalog.templates.length} templates to ${dest}`);
