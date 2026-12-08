// Run every MR Node test: node tests/mr/run.mjs   (exit code 1 if any test fails)
import { readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const dir = dirname(fileURLToPath(import.meta.url));
let failed = 0, passed = 0;
for (const f of readdirSync(dir).filter((n) => n.endsWith('.test.mjs')).sort()) {
  const r = spawnSync(process.execPath, [join(dir, f)], { encoding: 'utf8' });
  const out = (r.stdout || '') + (r.stderr || '');
  const nf = (out.match(/^FAIL /gm) || []).length, np = (out.match(/^PASS /gm) || []).length;
  passed += np;
  if (r.status !== 0 || nf) { failed++; console.log(`--- ${f}: FAILED\n${out}`); } else console.log(`${f}: ${np} passed`);
}
console.log(failed ? `\n${failed} test file(s) failed` : `\nAll MR tests passed (${passed} checks).`);
process.exitCode = failed ? 1 : 0;
