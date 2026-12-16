import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { test } from 'node:test';

const DIR = new URL('../files/enerthya-host/templates/', import.meta.url);

test('the catalog is the template files, and each one can be deployed', async () => {
  const index = JSON.parse(await readFile(new URL('index.json', DIR), 'utf8'));
  const names = (await readdir(DIR)).filter((name) => name !== 'index.json').sort();
  const files = await Promise.all(
    names.map(async (name) => JSON.parse(await readFile(new URL(name, DIR), 'utf8'))),
  );

  assert.equal(index.version, 1);
  const byId = Object.fromEntries(files.map((template) => [template.id, template]));
  assert.deepEqual(names, index.templates.map((template) => `${template.id}.json`).sort());
  for (const template of index.templates) {
    assert.deepEqual(byId[template.id], template);
  }

  for (const template of index.templates) {
    assert.equal(`${template.id}.json`, names.find((name) => name.startsWith(template.id)));
    assert.match(template.image, /^[a-z0-9./_-]+:[a-z0-9._-]+$/);
    assert.equal(template.image.endsWith(':latest'), false);
    assert.equal(Number.isInteger(template.port), true);
    assert.match(template.healthcheckPath, /^\//);
    assert.match(template.docsUrl, /^https:\/\//);
    assert.ok(Array.isArray(template.dataPaths));
    for (const path of template.dataPaths) assert.match(path, /^\//);
    for (const variable of template.variables) {
      assert.match(variable.key, /^[A-Z][A-Z0-9_]*$/);
      assert.equal(typeof variable.label, 'string');
      assert.equal(typeof variable.required, 'boolean');
    }
  }
});
