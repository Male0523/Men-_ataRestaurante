import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

test('inventory keeps every adjustment action in desktop and mobile layouts', async () => {
  const source = await readFile(new URL('../ATA Cocina Oculta.jsx', import.meta.url), 'utf8');
  for (const action of ['prepared', 'available', 'reserve', 'sold', 'waste']) {
    const occurrences = source.match(new RegExp(`openAction\\('${action}', row\\)`, 'g')) || [];
    assert.ok(occurrences.length >= 2, `${action} action must render for desktop and mobile`);
  }
  assert.match(source, /Movimientos · \{daily\.movements\.length\}/);
  assert.match(source, /lg:block/);
  assert.match(source, /lg:hidden/);
});
