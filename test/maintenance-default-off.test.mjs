import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { deveRodarAgora } from '../archived-nightly.mjs';
const source = readFileSync(new URL('../server.mjs', import.meta.url), 'utf8');
const manual = source.match(/if \((!dryRun && process\.env\.CRM_ALLOW_DESTRUCTIVE_MAINTENANCE !== '1')\) throw new Error\('destructive_maintenance_disabled'\)/);

test('source has exactly one explicit guard before any mutation', () => {
  assert.ok(manual, 'manual mutating maintenance must be guarded');
  const functionStart = source.indexOf('async function runKeroMaintenance');
  assert.ok(functionStart >= 0);
  assert.ok(source.indexOf('destructive_maintenance_disabled', functionStart) < source.indexOf('await removeTemporaryLabels(dryRun)', functionStart));
});
test('manual maintenance is off by default; dry run remains available', () => {
  assert.ok(manual);
  const enabled = new Function('dryRun','process','return !(' + manual[1] + ')');
  assert.equal(enabled(false, { env: {} }), false);
  assert.equal(enabled(false, { env: { CRM_ALLOW_DESTRUCTIVE_MAINTENANCE:'true' }}), false);
  assert.equal(enabled(false, { env: { CRM_ALLOW_DESTRUCTIVE_MAINTENANCE:'1' }}), true);
  assert.equal(enabled(true, { env: {} }), true);
});
test('nightly destructive maintenance requires two exact opt-in flags', () => {
  const parts={year:'2026',month:'10',day:'16',hour:'00',minute:'01'}, state={lastDate:'2026-10-15'};
  const run=env=>deveRodarAgora({env,parts,state,status:'open'});
  assert.equal(run({}), false);
  assert.equal(run({CRM_ALLOW_DESTRUCTIVE_MAINTENANCE:'1'}), false);
  assert.equal(run({CRM_NIGHTLY_MAINTENANCE:'1'}), false);
  assert.equal(run({CRM_ALLOW_DESTRUCTIVE_MAINTENANCE:'1',CRM_NIGHTLY_MAINTENANCE:'true'}), false);
  assert.equal(run({CRM_ALLOW_DESTRUCTIVE_MAINTENANCE:'1',CRM_NIGHTLY_MAINTENANCE:'1'}), true);
});
test('nightly run additionally requires expected time, open socket and no prior completion',()=>{
  const env={CRM_ALLOW_DESTRUCTIVE_MAINTENANCE:'1',CRM_NIGHTLY_MAINTENANCE:'1'};
  const P=(hour,minute)=>({year:'2026',month:'10',day:'16',hour,minute});
  assert.equal(deveRodarAgora({env,parts:P('08','00'),state:{lastDate:'2026-10-15'},status:'open'}),false);
  assert.equal(deveRodarAgora({env,parts:P('00','01'),state:{lastDate:'2026-10-16'},status:'open'}),false);
  assert.equal(deveRodarAgora({env,parts:P('00','01'),state:{lastDate:'2026-10-15'},status:'close'}),false);
  assert.equal(deveRodarAgora({env,parts:P('00','01'),state:{lastDate:'2026-10-15'},status:'open',rodando:true}),false);
});
test('scheduler marks the day BEFORE running (no double start in the same window)',()=>{
  const i=source.indexOf('if(deveRodarAgora(');
  assert.ok(i>0);
  const bloco=source.slice(i,i+400);
  assert.ok(bloco.indexOf('maintenanceState.lastDate=date')>0 && bloco.indexOf('maintenanceState.lastDate=date')<bloco.indexOf('await runKeroMaintenance'));
});
