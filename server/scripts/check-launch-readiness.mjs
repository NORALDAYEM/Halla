import { launchReadiness } from '../src/platform/launch-readiness.mjs';

const result = launchReadiness(process.env);
for (const check of result.checks) {
  console.log(`${check.ok ? 'OK  ' : check.required ? 'FAIL' : 'WARN'} ${check.id}`);
}
console.log(result.ready ? 'Launch ready' : `Blocked by: ${result.blockers.join(', ')}`);
process.exit(result.ready ? 0 : 1);
