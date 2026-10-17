"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, Lock, ReceiptText } from "lucide-react";

export default function LoginPage() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!password.trim()) {
      setError("Masukkan password aplikasi terlebih dahulu.");
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        setError(data.error || "Gagal masuk. Periksa kembali password Anda.");
        setLoading(false);
        return;
      }

      router.replace("/");
      router.refresh();
    } catch {
      setError("Tidak dapat terhubung ke server. Periksa koneksi internet Anda.");
      setLoading(false);
    }
  }

  return (
    <main className="min-h-screen bg-paper flex flex-col justify-center px-4 py-10">
      <div className="mx-auto w-full max-w-md animate-fade-in-up">
        <div className="bg-paper-card border-2 border-paper-border rounded-2xl p-6 sm:p-8 shadow-sm">
          <div className="flex items-center gap-3.5 mb-6 pb-5 border-b border-dashed border-paper-border">
            <div className="w-12 h-12 rounded-xl bg-stamp flex items-center justify-center text-white shrink-0 shadow-sm">
              <ReceiptText className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-ink tracking-tight">
                Nota Kas Pribadi
              </h1>
              <p className="text-sm text-ink-muted">
                Rekap struk belanja & bukti transfer otomatis
              </p>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label
                htmlFor="app-password"
                className="block text-sm font-semibold text-ink mb-2"
              >
                Password Buku Kas
              </label>
              <div className="relative">
                <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-3.5 text-ink-muted">
                  <Lock className="w-5 h-5" />
                </div>
                <input
                  id="app-password"
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Masukkan APP_PASSWORD..."
                  autoComplete="current-password"
                  autoFocus
                  required
                  className="w-full h-13 pl-11 pr-12 py-3.5 rounded-xl bg-paper-subtle border border-paper-border text-ink placeholder:text-ink-faint text-base focus:outline-none focus:ring-2 focus:ring-stamp focus:bg-white transition-all duration-150"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={
                    showPassword ? "Sembunyikan password" : "Tampilkan password"
                  }
                  className="absolute inset-y-0 right-0 px-3.5 flex items-center text-ink-muted hover:text-ink transition-colors duration-150"
                >
                  {showPassword ? (
                    <EyeOff className="w-5 h-5" />
                  ) : (
                    <Eye className="w-5 h-5" />
                  )}
                </button>
              </div>
            </div>

            {error && (
              <div
                role="alert"
                className="p-3.5 rounded-xl bg-stamp-redLight border border-stamp-red/30 text-stamp-red text-sm font-medium animate-fade-in"
              >
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full min-h-[52px] rounded-xl bg-stamp hover:bg-stamp-hover active:scale-[0.98] text-white font-semibold text-base px-5 py-3.5 transition-all duration-150 shadow-sm hover:shadow disabled:opacity-60 flex items-center justify-center gap-2"
            >
              {loading ? "Memverifikasi..." : "Buka Buku Kas"}
            </button>
          </form>

          <div className="mt-6 pt-4 border-t border-paper-border text-xs text-ink-muted flex items-center justify-between">
            <span>Akses pribadi terproteksi sesi enkripsi</span>
            <span className="font-mono">id-ID • WIB</span>
          </div>
        </div>
      </div>
    </main>
  );
}
