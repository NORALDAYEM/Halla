// Isolated verification adapter for the two existing TCP loopback tests.
// No external requests or network sockets. Each logical test port names a local pipe.
if (!process.env.HALLA_TEST_RUN || process.platform!=='win32') throw new Error('Use scripts/test-ipc.cjs');
const http=require('node:http');
const net=require('node:net');
const crypto=require('node:crypto');
const {syncBuiltinESMExports}=require('node:module');
const prefix='//./pipe/halla-verification-'+process.env.HALLA_TEST_RUN+'-';
const original=net.Server.prototype.listen;
net.Server.prototype.listen=function(port,...args){
  if(typeof port!=='number') return original.call(this,port,...args);
  const logical=port||crypto.randomInt(40000,63000);
  const cb=args.find(x=>typeof x==='function');
  const result=original.call(this,prefix+logical,...(cb?[cb]:[]));
  this.address=()=>({port:logical,address:'127.0.0.1',family:'IPv4'});
  return result;
};
syncBuiltinESMExports();
globalThis.fetch=(input,options={})=>new Promise((resolve,reject)=>{
  const url=new URL(input);
  if(!['127.0.0.1','localhost'].includes(url.hostname)) return reject(new Error('No network in isolated tests'));
  const req=http.request({socketPath:prefix+url.port,path:url.pathname+url.search,method:options.method||'GET',headers:options.headers,signal:options.signal},res=>{
    const chunks=[];res.on('data',c=>chunks.push(c));res.on('end',()=>resolve(new Response([204,304].includes(res.statusCode)?null:Buffer.concat(chunks),{status:res.statusCode,headers:res.headers})));
  });
  req.on('error',reject);req.end(options.body);
});
