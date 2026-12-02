// Re-run the unchanged TCP-oriented legacy tests using local HTTP over Windows named pipes.
const {spawnSync}=require('node:child_process');
const crypto=require('node:crypto');
const {join}=require('node:path');
const root=join(__dirname,'..');
if (process.platform!=='win32') throw new Error('Use node --run test for TCP on this platform');
const preload=join(__dirname,'test-fixtures','loopback.cjs').replaceAll('\\','/');
const args=require(join(root,'package.json')).scripts.test.split(' ').slice(1);
const run=spawnSync(process.execPath,args,{cwd:root,stdio:'inherit',env:{
  ...process.env,HALLA_TEST_RUN:crypto.randomUUID(),NODE_OPTIONS:[process.env.NODE_OPTIONS,'--require="'+preload+'"'].filter(Boolean).join(' '),
}});
if (run.error) throw run.error;
process.exitCode=run.status ?? 1;
