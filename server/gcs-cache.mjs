/**
 * Optional Google Cloud Storage (GCS) read/write-through audio cache.
 * Enabled automatically when AUDIO_CACHE_GCS_BUCKET is configured.
 *
 * Uses pure Node built-ins (fetch + node:crypto) with zero extra dependencies.
 * Auth resolution order:
 *  1. AUDIO_CACHE_GCS_TOKEN / CLOUDSDK_AUTH_ACCESS_TOKEN (direct bearer token)
 *  2. GCP_SA_KEY_JSON (service account JWT exchange via OAuth2)
 *  3. Cloud Run / GCE Metadata Server (http://metadata.google.internal/...)
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

let cachedToken = null;
let cachedTokenExpiry = 0;

function base64Url(input) {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

export function getGcsCacheConfig(env = process.env) {
  const bucket = String(env.AUDIO_CACHE_GCS_BUCKET || '').trim();
  const prefix = String(env.AUDIO_CACHE_GCS_PREFIX || 'audio-cache/')
    .replace(/^\/+/, '')
    .replace(/\/*$/, '/');
  return {
    enabled: Boolean(bucket),
    bucket,
    prefix: prefix === '/' ? '' : prefix,
  };
}

export function buildGcsObjectName(cacheKey, ext = 'mp3', env = process.env) {
  const { prefix } = getGcsCacheConfig(env);
  return `${prefix}${cacheKey}.${ext}`;
}

async function fetchServiceAccountToken(saJsonRaw, fetchImpl = fetch) {
  const sa = typeof saJsonRaw === 'string' ? JSON.parse(saJsonRaw) : saJsonRaw;
  const now = Math.floor(Date.now() / 1000);
  const header = base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = base64Url(
    JSON.stringify({
      iss: sa.client_email,
      scope: 'https://www.googleapis.com/auth/devstorage.read_write',
      aud: sa.token_uri || 'https://oauth2.googleapis.com/token',
      exp: now + 3600,
      iat: now,
    }),
  );
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(`${header}.${claim}`);
  const signature = signer
    .sign(sa.private_key, 'base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');

  const res = await fetchImpl(sa.token_uri || 'https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: `${header}.${claim}.${signature}`,
    }),
  });
  if (!res.ok) {
    throw new Error(`GCS SA token exchange failed (HTTP ${res.status})`);
  }
  const data = await res.json();
  return {
    token: data.access_token,
    expiresAt: Date.now() + Math.max(60, (data.expires_in || 3600) - 120) * 1000,
  };
}

async function fetchMetadataToken(fetchImpl = fetch) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1500);
  try {
    const res = await fetchImpl(
      'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token',
      {
        headers: { 'Metadata-Flavor': 'Google' },
        signal: controller.signal,
      },
    );
    if (!res.ok) return null;
    const data = await res.json();
    return {
      token: data.access_token,
      expiresAt: Date.now() + Math.max(60, (data.expires_in || 3600) - 120) * 1000,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function resolveGcsAccessToken(env = process.env, fetchImpl = fetch) {
  const direct = env.AUDIO_CACHE_GCS_TOKEN || env.CLOUDSDK_AUTH_ACCESS_TOKEN;
  if (direct) return direct.trim();

  if (cachedToken && Date.now() < cachedTokenExpiry) {
    return cachedToken;
  }

  if (env.GCP_SA_KEY_JSON) {
    try {
      const result = await fetchServiceAccountToken(env.GCP_SA_KEY_JSON, fetchImpl);
      cachedToken = result.token;
      cachedTokenExpiry = result.expiresAt;
      return cachedToken;
    } catch {
      // Fall through to metadata server
    }
  }

  const meta = await fetchMetadataToken(fetchImpl);
  if (meta?.token) {
    cachedToken = meta.token;
    cachedTokenExpiry = meta.expiresAt;
    return cachedToken;
  }

  return null;
}

/**
 * Attempts to read a cached audio object from GCS and write it through to local disk.
 * Returns { filePath, mimeType, source: 'gcs' } on hit, or null on miss/error.
 */
export async function fetchFromGcsCache(cacheKey, localCacheDir, { env = process.env, fetchImpl = fetch } = {}) {
  const cfg = getGcsCacheConfig(env);
  if (!cfg.enabled) return null;

  const token = await resolveGcsAccessToken(env, fetchImpl);
  if (!token) return null;

  for (const [ext, mimeType] of [
    ['mp3', 'audio/mpeg'],
    ['wav', 'audio/wav'],
  ]) {
    const objectName = buildGcsObjectName(cacheKey, ext, env);
    const url = `https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(cfg.bucket)}/o/${encodeURIComponent(objectName)}?alt=media`;
    try {
      const res = await fetchImpl(url, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) continue;
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length < 200) continue;

      fs.mkdirSync(localCacheDir, { recursive: true });
      const filePath = path.join(localCacheDir, `${cacheKey}.${ext}`);
      const tmpPath = `${filePath}.gcs.tmp`;
      fs.writeFileSync(tmpPath, buf);
      fs.renameSync(tmpPath, filePath);
      return { filePath, mimeType, source: 'gcs' };
    } catch {
      // Non-fatal; proceed to live synthesis
    }
  }
  return null;
}

/**
 * Uploads a locally cached audio file (MP3 or WAV) to GCS asynchronously.
 */
export async function uploadToGcsCache(cacheKey, localFilePath, mimeType, { env = process.env, fetchImpl = fetch } = {}) {
  const cfg = getGcsCacheConfig(env);
  if (!cfg.enabled || !fs.existsSync(localFilePath)) return false;

  const token = await resolveGcsAccessToken(env, fetchImpl);
  if (!token) return false;

  const ext = mimeType === 'audio/mpeg' ? 'mp3' : 'wav';
  const objectName = buildGcsObjectName(cacheKey, ext, env);
  const url = `https://storage.googleapis.com/upload/storage/v1/b/${encodeURIComponent(cfg.bucket)}/o?uploadType=media&name=${encodeURIComponent(objectName)}`;

  const body = fs.readFileSync(localFilePath);
  const res = await fetchImpl(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': mimeType,
      'Cache-Control': 'public, max-age=31536000, immutable',
    },
    body,
  });
  return res.ok;
}
