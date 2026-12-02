import { fork } from 'node:child_process';
import { once } from 'node:events';
import http from 'node:http';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const [serverDir, sandbox] = process.argv.slice(2);
const database = path.join(sandbox, 'test.sqlite');
const db = new DatabaseSync(database);
db.exec('CREATE TABLE settings(key TEXT PRIMARY KEY,value TEXT NOT NULL)');
db.prepare('INSERT INTO settings VALUES(?,?)').run('finance:ledger', JSON.stringify({
  entries: [{id:'opening',accountId:'alice',currency:'COINS',entryType:'CREDIT',amount:100,reason:'fixture'}], replays:[]
}));
db.close();
const socketPath = path.join(sandbox, 'commerce.sock');
const child = fork(path.join(serverDir, 'src/modules/gifts-store/test-fixtures/commerce-server.mjs'),
  [socketPath], {silent:true, env:{...process.env, HALAA_DB:database, HALAA_DATA_DIR:sandbox,
    SUPABASE_URL:'https://test.invalid', SUPABASE_PUBLISHABLE_KEY:'fixture',
    ZEGO_SERVER_SECRET:'0123456789abcdef0123456789abcdef', HALAA_SUPER_OWNER_USER:'fixture-owner',
    HALAA_SUPER_OWNER_PASS:'isolated-fixture-password'}});
child.stderr.pipe(process.stderr);
child.once('exit', code => process.exit(code ?? 0));
await once(child, 'message');
const proxy = http.createServer((req, res) => {
  const upstream = http.request({socketPath, path:req.url, method:req.method, headers:req.headers}, reply => {
    res.writeHead(reply.statusCode, reply.headers); reply.pipe(res);
  });
  upstream.on('error', () => {res.writeHead(502);res.end();});
  req.pipe(upstream);
});
proxy.listen(0, '127.0.0.1', () => console.log(proxy.address().port));
process.on('SIGTERM', () => {proxy.close(); child.kill();});
