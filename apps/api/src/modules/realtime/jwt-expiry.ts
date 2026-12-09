/**
 * Извлечение exp из JWT без верификации подписи: токен уже проверен
 * JwtAuthGuard на входе, здесь нужен только срок жизни для таймера
 * завершения SSE-потока.
 */
export function decodeJwtExpiryEpochSeconds(token: string): number | null {
  const parts = token.split('.');
  if (parts.length !== 3 || parts[1] === undefined) {
    return null;
  }
  try {
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as {
      exp?: unknown;
    };
    return typeof payload.exp === 'number' && Number.isFinite(payload.exp) ? payload.exp : null;
  } catch {
    return null;
  }
}

/** Извлечение Bearer-токена из заголовка Authorization. */
export function extractBearerToken(authorization: string | undefined): string | undefined {
  if (!authorization) {
    return undefined;
  }
  return /^Bearer\s+(.+)$/i.exec(authorization)?.[1];
}
