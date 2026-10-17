import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import type { NextRequest } from "next/server";

export const SESSION_COOKIE_NAME = "nota_kas_session";
const JWT_ISSUER = "nota-kas-pribadi";
const JWT_AUDIENCE = "nota-kas-web";
const SESSION_DURATION_SECONDS = 60 * 60 * 24 * 30; // 30 hari

function getSecretKey(): Uint8Array {
  const secret =
    process.env.SESSION_SECRET ||
    "dev-session-secret-key-minimum-32-chars-nota-kas-2026";
  return new TextEncoder().encode(secret);
}

/**
 * Constant-time string comparison compatible with Edge & Node runtimes
 */
export function verifyAppPassword(inputPassword: string): boolean {
  const expected = process.env.APP_PASSWORD || "password123";
  const a = new TextEncoder().encode(inputPassword);
  const b = new TextEncoder().encode(expected);
  if (a.length !== b.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

export async function createSessionToken(): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({ role: "owner" })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject("single-user")
    .setIssuer(JWT_ISSUER)
    .setAudience(JWT_AUDIENCE)
    .setIssuedAt(now)
    .setExpirationTime(now + SESSION_DURATION_SECONDS)
    .sign(getSecretKey());
}

export async function verifySessionToken(token: string | undefined | null): Promise<boolean> {
  if (!token || typeof token !== "string" || token.length > 4096) {
    return false;
  }
  try {
    const { payload } = await jwtVerify(token, getSecretKey(), {
      algorithms: ["HS256"],
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
    });
    return payload.sub === "single-user" && payload.role === "owner";
  } catch {
    return false;
  }
}

export async function isRequestAuthenticated(req: NextRequest): Promise<boolean> {
  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  return verifySessionToken(token);
}

export async function isServerSessionAuthenticated(): Promise<boolean> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  return verifySessionToken(token);
}

export function getSessionCookieOptions() {
  return {
    name: SESSION_COOKIE_NAME,
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    path: "/",
    maxAge: SESSION_DURATION_SECONDS,
  };
}
