import { createHmac, timingSafeEqual } from 'node:crypto';

export type SessionPayload = {
  sub: string;
  email: string;
  profileId: string | null;
  pinStamp: number;
  exp: number;
};

function encode(value: object) {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

function signInput(header: string, body: string, secret: string) {
  return createHmac('sha256', secret).update(`${header}.${body}`).digest('base64url');
}

export function signSession(
  payload: Omit<SessionPayload, 'exp'>,
  secret: string,
  ttlSeconds = 60 * 60 * 24 * 14,
): string {
  const header = encode({ alg: 'HS256', typ: 'JWT' });
  const body = encode({
    ...payload,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  });
  return `${header}.${body}.${signInput(header, body, secret)}`;
}

export function verifySession(token: string, secret: string): SessionPayload | null {
  const parts = token.split('.');
  if (parts.length !== 3) {
    return null;
  }
  const [header, body, signature] = parts;
  const expected = signInput(header, body, secret);
  const left = Buffer.from(signature);
  const right = Buffer.from(expected);
  if (left.length !== right.length || !timingSafeEqual(left, right)) {
    return null;
  }
  try {
    const payload = JSON.parse(
      Buffer.from(body, 'base64url').toString('utf8'),
    ) as SessionPayload;
    if (!payload.sub || !payload.email || payload.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return {
      sub: payload.sub,
      email: payload.email,
      profileId: payload.profileId ?? null,
      pinStamp: Number.isInteger(payload.pinStamp) ? Number(payload.pinStamp) : 0,
      exp: payload.exp,
    };
  } catch {
    return null;
  }
}
