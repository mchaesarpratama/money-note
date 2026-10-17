import { NextResponse, type NextRequest } from "next/server";
import { isRequestAuthenticated } from "@/lib/auth";
import { ensureDbReady } from "@/lib/db";
import { appSettings } from "@/lib/db/schema";
import { sql } from "drizzle-orm";

export async function GET(req: NextRequest) {
  if (!(await isRequestAuthenticated(req))) {
    return NextResponse.json({ error: "Akses ditolak." }, { status: 401 });
  }

  const db = await ensureDbReady();
  const rows = await db.select().from(appSettings);
  const settings: Record<string, string> = {};
  for (const r of rows) {
    settings[r.key] = r.value;
  }

  return NextResponse.json({ settings });
}

export async function POST(req: NextRequest) {
  if (!(await isRequestAuthenticated(req))) {
    return NextResponse.json({ error: "Akses ditolak." }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Format JSON tidak valid." }, { status: 400 });
  }

  if (typeof body !== "object" || body === null) {
    return NextResponse.json({ error: "Data setting tidak valid." }, { status: 400 });
  }

  const db = await ensureDbReady();
  const nowIso = new Date().toISOString();
  const entries = Object.entries(body as Record<string, unknown>);

  for (const [key, val] of entries) {
    if (typeof key !== "string" || !key.trim()) continue;
    const valueStr = String(val ?? "");
    await db
      .insert(appSettings)
      .values({
        key: key.trim(),
        value: valueStr,
        updatedAt: nowIso,
      })
      .onConflictDoUpdate({
        target: appSettings.key,
        set: {
          value: valueStr,
          updatedAt: sql`excluded.updated_at`,
        },
      });
  }

  return NextResponse.json({ ok: true });
}
