import crypto from 'node:crypto';

const DEFAULT_ENDPOINT = 'https://s3.us-west-4.idrivee2.com';
const DEFAULT_REGION = 'us-west-4';
const DEFAULT_BUCKET = 'halla';

function normalizeEndpoint(raw) {
  const val = (raw || DEFAULT_ENDPOINT).trim().replace(/\/+$/, '');
  return /^https?:\/\//i.test(val) ? val : `https://${val}`;
}

function getEnvConfig() {
  const endpoint = normalizeEndpoint(process.env.IDRIVE_ENDPOINT);
  const region = (process.env.IDRIVE_REGION || DEFAULT_REGION).trim();
  const bucket = (process.env.IDRIVE_BUCKET || DEFAULT_BUCKET).trim();
  const accessKey = (process.env.IDRIVE_ACCESS_KEY || '').trim();
  const secretKey = (process.env.IDRIVE_SECRET_KEY || '').trim();
  return { endpoint, region, bucket, accessKey, secretKey };
}

export function isIdriveConfigured() {
  const { endpoint, region, bucket, accessKey, secretKey } = getEnvConfig();
  return Boolean(endpoint && region && bucket && accessKey && secretKey);
}

export function getIdriveConfig() {
  const { endpoint, region, bucket } = getEnvConfig();
  return {
    configured: isIdriveConfigured(),
    endpoint,
    region,
    bucket,
  };
}

function encodeRfc3986(str) {
  return encodeURIComponent(str).replace(/[!'()*]/g, (c) =>
    `%${c.charCodeAt(0).toString(16).toUpperCase()}`
  );
}

function encodeS3Key(key) {
  return String(key || '')
    .replace(/^\/+/, '')
    .split('/')
    .filter(Boolean)
    .map(encodeRfc3986)
    .join('/');
}

function sha256Hex(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function hmac(key, data) {
  return crypto.createHmac('sha256', key).update(data).digest();
}

function getSigningKey(secretKey, dateStamp, region, service = 's3') {
  const kDate = hmac(`AWS4${secretKey}`, dateStamp);
  const kRegion = hmac(kDate, region);
  const kService = hmac(kRegion, service);
  return hmac(kService, 'aws4_request');
}

async function signedS3Request({ method, key = '', query = {}, body = '', contentType = '' }) {
  const { endpoint, region, bucket, accessKey, secretKey } = getEnvConfig();
  if (!accessKey || !secretKey) {
    throw new Error('IDrive e2 credentials (IDRIVE_ACCESS_KEY / IDRIVE_SECRET_KEY) are not configured.');
  }

  const urlObj = new URL(endpoint);
  const host = urlObj.host;
  const encodedKey = encodeS3Key(key);
  const canonicalUri = encodedKey ? `/${bucket}/${encodedKey}` : `/${bucket}`;

  const sortedQuery = Object.keys(query)
    .sort()
    .map((k) => `${encodeRfc3986(k)}=${encodeRfc3986(String(query[k] ?? ''))}`)
    .join('&');

  const payload =
    body === undefined || body === null
      ? Buffer.alloc(0)
      : Buffer.isBuffer(body)
        ? body
        : body instanceof Uint8Array
          ? Buffer.from(body)
          : Buffer.from(String(body));

  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = sha256Hex(payload);

  const headersToSign = {
    host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  };
  if (contentType) {
    headersToSign['content-type'] = contentType;
  }

  const sortedHeaderKeys = Object.keys(headersToSign).sort();
  const canonicalHeaders = sortedHeaderKeys.map((k) => `${k}:${headersToSign[k]}\n`).join('');
  const signedHeaders = sortedHeaderKeys.join(';');

  const canonicalRequest = [
    method.toUpperCase(),
    canonicalUri,
    sortedQuery,
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const credentialScope = `${dateStamp}/${region}/s3/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const signingKey = getSigningKey(secretKey, dateStamp, region, 's3');
  const signature = crypto.createHmac('sha256', signingKey).update(stringToSign).digest('hex');

  const authorization = `AWS4-HMAC-SHA256 Credential=${accessKey}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
  const requestUrl = `${endpoint}${canonicalUri}${sortedQuery ? `?${sortedQuery}` : ''}`;

  const fetchHeaders = {
    ...headersToSign,
    Authorization: authorization,
  };

  return fetch(requestUrl, {
    method: method.toUpperCase(),
    headers: fetchHeaders,
    body: ['GET', 'HEAD', 'DELETE'].includes(method.toUpperCase()) ? undefined : payload,
  });
}

export async function uploadToIdrive({ key, body, contentType = 'application/octet-stream' }) {
  if (!key) throw new Error('uploadToIdrive requires a key');
  const res = await signedS3Request({ method: 'PUT', key, body, contentType });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`IDrive PUT failed (${res.status}): ${errText}`);
  }
  return {
    ok: true,
    key: String(key).replace(/^\/+/, ''),
    etag: res.headers.get('etag') || null,
    status: res.status,
  };
}

export async function getFromIdrive(key) {
  if (!key) throw new Error('getFromIdrive requires a key');
  const res = await signedS3Request({ method: 'GET', key });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`IDrive GET failed (${res.status}): ${errText}`);
  }
  const arrayBuffer = await res.arrayBuffer();
  return {
    ok: true,
    key: String(key).replace(/^\/+/, ''),
    contentType: res.headers.get('content-type') || 'application/octet-stream',
    contentLength: Number(res.headers.get('content-length') || arrayBuffer.byteLength),
    body: Buffer.from(arrayBuffer),
    status: res.status,
  };
}

export async function deleteFromIdrive(key) {
  if (!key) throw new Error('deleteFromIdrive requires a key');
  const res = await signedS3Request({ method: 'DELETE', key });
  if (!res.ok && res.status !== 204) {
    const errText = await res.text().catch(() => '');
    throw new Error(`IDrive DELETE failed (${res.status}): ${errText}`);
  }
  return {
    ok: true,
    key: String(key).replace(/^\/+/, ''),
    status: res.status,
  };
}

export async function listFromIdrive(prefix = '') {
  const cleanPrefix = String(prefix || '').replace(/^\/+/, '');
  const res = await signedS3Request({
    method: 'GET',
    query: {
      'list-type': '2',
      prefix: cleanPrefix,
    },
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`IDrive LIST failed (${res.status}): ${errText}`);
  }
  const xml = await res.text();
  const items = [];
  const contentsRegex = /<Contents>([\s\S]*?)<\/Contents>/g;
  let match;
  while ((match = contentsRegex.exec(xml)) !== null) {
    const block = match[1];
    const getTag = (tag) => {
      const m = block.match(new RegExp(`<${tag}>([\\s\\S]*?)<\\/${tag}>`));
      return m ? m[1] : '';
    };
    items.push({
      key: getTag('Key'),
      size: Number(getTag('Size') || 0),
      lastModified: getTag('LastModified'),
      etag: getTag('ETag').replace(/"/g, ''),
    });
  }
  return {
    ok: true,
    prefix: cleanPrefix,
    items,
  };
}
