import crypto from 'node:crypto';

/**
 * Build Kling Open Platform Bearer token.
 * Per https://klingai.com/document-api/api/get-started/authentication:
 * - If user provides AccessKey + SecretKey (stored as `AK:SK`), sign HS256 JWT:
 *   header: { alg: "HS256", typ: "JWT" }
 *   payload: { iss: ak, exp: now + 1800, nbf: now - 5 }
 * - If user provides a single Bearer/JWT token directly (no `:`), return as-is.
 */
export function buildKlingAuthToken(rawApiKey: string): string {
  const trimmed = (rawApiKey || '').trim();
  const colonIdx = trimmed.indexOf(':');
  if (colonIdx <= 0 || colonIdx >= trimmed.length - 1) {
    return trimmed;
  }

  const ak = trimmed.slice(0, colonIdx).trim();
  const sk = trimmed.slice(colonIdx + 1).trim();
  if (!ak || !sk) return trimmed;

  const now = Math.floor(Date.now() / 1000);
  const headerB64 = Buffer.from(
    JSON.stringify({ alg: 'HS256', typ: 'JWT' })
  ).toString('base64url');
  const payloadB64 = Buffer.from(
    JSON.stringify({
      iss: ak,
      exp: now + 1800,
      nbf: now - 5,
    })
  ).toString('base64url');

  const signingInput = `${headerB64}.${payloadB64}`;
  const signature = crypto
    .createHmac('sha256', sk)
    .update(signingInput)
    .digest('base64url');

  return `${signingInput}.${signature}`;
}

export function formatFetchError(
  label: string,
  err: unknown,
  baseUrl: string
): string {
  const msg = err instanceof Error ? err.message : '请求异常';
  const causeCode =
    err instanceof Error &&
    err.cause &&
    typeof err.cause === 'object' &&
    'code' in err.cause
      ? String((err.cause as { code?: unknown }).code || '')
      : '';

  if (causeCode === 'ECONNRESET') {
    return `${label}连接被重置（ECONNRESET）。若访问国内节点（${baseUrl}）时开启了系统代理，请在代理工具中将其设为直连（Direct）或规则模式后重试。`;
  }
  if (causeCode === 'ENOTFOUND') {
    return `${label}域名无法解析（ENOTFOUND）：请检查 Base URL 是否正确`;
  }
  if (causeCode === 'ETIMEDOUT' || msg.includes('abort')) {
    return `${label}请求超时：请检查网络连接或代理设置`;
  }
  return `${label}连接失败：${msg}`;
}
