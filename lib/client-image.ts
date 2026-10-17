import * as exifr from "exifr";

export interface PreparedClientImage {
  originalName: string;
  compressedBlob: Blob;
  previewUrl: string;
  sha256: string;
  exifIso: string | null;
  originalSize: number;
  compressedSize: number;
}

/**
 * Menghitung hash SHA-256 hex dari ArrayBuffer di browser
 */
export async function computeBufferSha256Hex(buffer: ArrayBuffer): Promise<string> {
  const hashBuffer = await crypto.subtle.digest("SHA-256", buffer);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Mengekstrak waktu EXIF dari file asli di sisi client sebelum dikompresi canvas
 */
async function readClientExifIso(file: File): Promise<string | null> {
  try {
    const data = await exifr.parse(file, [
      "DateTimeOriginal",
      "CreateDate",
      "ModifyDate",
    ]);
    const dt = data?.DateTimeOriginal || data?.CreateDate || data?.ModifyDate;
    if (dt instanceof Date && !Number.isNaN(dt.getTime())) {
      return dt.toISOString();
    }
    if (typeof dt === "string" && dt.trim().length > 0) {
      // Format EXIF kadang "YYYY:MM:DD HH:MM:SS"
      const normalized = dt
        .trim()
        .replace(/^(\d{4}):(\d{2}):(\d{2})\s+/, "$1-$2-$3T");
      const parsed = new Date(normalized);
      if (!Number.isNaN(parsed.getTime())) {
        return parsed.toISOString();
      }
    }
  } catch {
    // Abaikan jika file tidak memiliki EXIF (misal screenshot PNG/WebP)
  }
  return null;
}

/**
 * Mengompresi gambar di sisi client (maks 1600px, JPEG quality 0.82)
 * sambil mempertahankan hash SHA-256 asli dan metadata waktu EXIF.
 */
export async function prepareAndCompressImage(
  file: File,
  maxDimension = 1600,
  quality = 0.82
): Promise<PreparedClientImage> {
  const originalBuffer = await file.arrayBuffer();
  const [sha256, exifIso] = await Promise.all([
    computeBufferSha256Hex(originalBuffer),
    readClientExifIso(file),
  ]);

  const objectUrl = URL.createObjectURL(file);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Gagal membaca file gambar."));
      el.src = objectUrl;
    });

    let { width, height } = img;
    const aspectRatio = height / Math.max(1, width);

    // Untuk tangkapan layar scroll panjang (aspect ratio > 2.2):
    // Jangan batasi berdasarkan tinggi agar lebarnya tidak menciut dan teks tetap tajam!
    if (aspectRatio > 2.2) {
      if (width > 1080) {
        height = Math.round((height * 1080) / width);
        width = 1080;
      }
      if (height > 9000) {
        width = Math.round((width * 9000) / height);
        height = 9000;
      }
    } else {
      if (width > maxDimension || height > maxDimension) {
        if (width >= height) {
          height = Math.round((height * maxDimension) / width);
          width = maxDimension;
        } else {
          width = Math.round((width * maxDimension) / height);
          height = maxDimension;
        }
      }
    }

    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, width);
    canvas.height = Math.max(1, height);

    const ctx = canvas.getContext("2d");
    if (!ctx) {
      return {
        originalName: file.name,
        compressedBlob: file,
        previewUrl: objectUrl,
        sha256,
        exifIso,
        originalSize: file.size,
        compressedSize: file.size,
      };
    }

    // Isi background putih jika PNG transparan dikonversi ke JPEG
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    const compressedBlob = await new Promise<Blob>((resolve) => {
      canvas.toBlob(
        (blob) => {
          resolve(blob || file);
        },
        "image/jpeg",
        quality
      );
    });

    return {
      originalName: file.name,
      compressedBlob,
      previewUrl: objectUrl,
      sha256,
      exifIso,
      originalSize: file.size,
      compressedSize: compressedBlob.size,
    };
  } catch {
    return {
      originalName: file.name,
      compressedBlob: file,
      previewUrl: objectUrl,
      sha256,
      exifIso,
      originalSize: file.size,
      compressedSize: file.size,
    };
  }
}
