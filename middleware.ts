import { NextResponse, type NextRequest } from "next/server";
import { isRequestAuthenticated } from "@/lib/auth";

const PUBLIC_PATHS = new Set([
  "/login",
  "/api/auth/login",
  "/manifest.webmanifest",
  "/manifest.json",
  "/sw.js",
  "/favicon.ico",
]);

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  // Izinkan aset statis dan manifest/service worker PWA
  if (
    PUBLIC_PATHS.has(pathname) ||
    pathname.startsWith("/_next/") ||
    pathname.startsWith("/icons/")
  ) {
    // Jika sudah login dan membuka /login, arahkan ke halaman utama
    if (pathname === "/login") {
      const authed = await isRequestAuthenticated(req);
      if (authed) {
        return NextResponse.redirect(new URL("/", req.url));
      }
    }
    return NextResponse.next();
  }

  const authed = await isRequestAuthenticated(req);

  if (!authed) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json(
        { error: "Akses ditolak. Silakan login terlebih dahulu." },
        { status: 401 }
      );
    }
    const loginUrl = new URL("/login", req.url);
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
