// Only the upstream identity provider is synthetic. All application requests use node:http.
globalThis.fetch = async (url,{headers}={}) => {
  if (String(url)!=='https://test.invalid/auth/v1/user') throw new Error('Unexpected external request in test');
  const id=headers.authorization?.slice(7);
  if (!['alice','bob','carol','owner'].includes(id)) return new Response('',{status:401});
  return Response.json({id,email_confirmed_at:'test',app_metadata:{halaa_admin:id==='owner'}});
};
const {server}=await import('../../../../app.mjs');
server.listen(process.argv[2],()=>process.send('ready'));
