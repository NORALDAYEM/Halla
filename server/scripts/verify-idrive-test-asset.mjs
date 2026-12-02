import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {getIdriveConfig,uploadToIdrive,getFromIdrive,deleteFromIdrive} from '../idrive-storage.mjs';

const testBucket=process.env.HALLA_TEST_IDRIVE_BUCKET, config=getIdriveConfig();
if (!config.configured || !testBucket || testBucket==='halla' || process.env.IDRIVE_BUCKET!==testBucket || config.bucket!==testBucket) {
  throw new Error('Configure the dedicated IDrive test bucket explicitly in HALLA_TEST_IDRIVE_BUCKET and IDRIVE_BUCKET');
}
const key='test-fixtures/gift-readback/'+crypto.randomUUID()+'.json';
const body=Buffer.from(JSON.stringify({fixture:'halla-effect',revision:1}));
try {
  await uploadToIdrive({key,body,contentType:'application/json'});
  const result=await getFromIdrive(key);
  assert.deepEqual(result.body,body);
  console.log(JSON.stringify({verified:true,source:'IDrive e2 test bucket',observedAt:new Date().toISOString(),
    sha256:crypto.createHash('sha256').update(result.body).digest('hex')}));
} finally { await deleteFromIdrive(key); }
