import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import {
  createSessionToken,
  getSessionCookieOptions,
  verifyAppPassword,
} from "@/lib/auth";
import { checkRateLimit, getClientIp } from "@/lib/rate-limit";

const LoginBodySchema = z.object({
  password: z.string().min(1, "Password wajib diisi").max(256),
});

export async function POST(req: NextRequest) {
  const ip = getClientIp(req);
  // Maksimal 8 percobaan login per 10 menit per IP
  const rate = checkRateLimit("login", ip, 8, 10 * 60 * 1000);

  if (!rate.allowed) {
    return NextResponse.json(
      {
        error: `Terlalu banyak percobaan login. Silakan coba lagi dalam ${rate.retryAfterSeconds} detik.`,
      },
      {
        status: 429,
        headers: { "Retry-After": String(rate.retryAfterSeconds) },
      }
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { error: "Format request tidak valid." },
      { status: 400 }
    );
  }

  const parsed = LoginBodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Password wajib diisi." },
      { status: 400 }
    );
  }

  const isValid = verifyAppPassword(parsed.data.password);
  if (!isValid) {
    return NextResponse.json(
      { error: "Password salah. Periksa kembali APP_PASSWORD Anda." },
      { status: 401 }
    );
  }

  const token = await createSessionToken();
  const res = NextResponse.json({ ok: true });
  const cookieOpts = getSessionCookieOptions();
  res.cookies.set(cookieOpts.name, token, cookieOpts);

  return res;
}
