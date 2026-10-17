import fs from "fs";
import path from "path";
import zlib from "zlib";
import { ensureDbReady } from "../lib/db";

/**
 * Membuat file PNG valid secara programatik (tanpa dependensi native canvas)
 * dengan warna Emerald Nota Kas (#0D6E52) dan siluet struk putih (#F8F9F6) di tengah.
 */
function createReceiptPng(size: number): Buffer {
  const width = size;
  const height = size;

  // Raw scanlines: setiap baris diawali filter byte 0, diikuti RGBA (4 byte per piksel)
  const raw = Buffer.alloc(height * (1 + width * 4));

  for (let y = 0; y < height; y++) {
    const rowStart = y * (1 + width * 4);
    raw[rowStart] = 0; // Filter type 0 (None)

    for (let x = 0; x < width; x++) {
      const pxOffset = rowStart + 1 + x * 4;
      const nx = x / size;
      const ny = y / size;

      // Default: Emerald Stamp (#0D6E52 -> R:13, G:110, B:82)
      let r = 13;
      let g = 110;
      let b = 82;

      // Area struk putih (#F8F9F6 -> R:248, G:249, B:246)
      const inReceiptX = nx >= 0.24 && nx <= 0.76;
      const zigzagBottom =
        0.8 - 0.03 * Math.abs(((nx * 16) % 2) - 1);
      const inReceiptY = ny >= 0.18 && ny <= zigzagBottom;

      if (inReceiptX && inReceiptY) {
        r = 248;
        g = 249;
        b = 246;

        // Garis header hijau di dalam struk
        if (nx >= 0.32 && nx <= 0.56 && ny >= 0.28 && ny <= 0.33) {
          r = 13;
          g = 110;
          b = 82;
        }
        // Baris item abu-abu
        else if (nx >= 0.32 && nx <= 0.68 && ny >= 0.40 && ny <= 0.43) {
          r = 122;
          g = 139;
          b = 132;
        } else if (nx >= 0.32 && nx <= 0.60 && ny >= 0.48 && ny <= 0.51) {
          r = 122;
          g = 139;
          b = 132;
        }
        // Kotak total hijau di kanan bawah struk
        else if (nx >= 0.32 && nx <= 0.68 && ny >= 0.62 && ny <= 0.69) {
          r = 13;
          g = 110;
          b = 82;
        }
      }

      raw[pxOffset] = r;
      raw[pxOffset + 1] = g;
      raw[pxOffset + 2] = b;
      raw[pxOffset + 3] = 255;
    }
  }

  const compressed = zlib.deflateSync(raw, { level: 9 });

  function crc32(buf: Buffer): number {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) {
      c ^= buf[i];
      for (let k = 0; k < 8; k++) {
        c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      }
    }
    return (c ^ 0xffffffff) >>> 0;
  }

  function makeChunk(type: string, data: Buffer): Buffer {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const typeBuf = Buffer.from(type, "ascii");
    const crcInput = Buffer.concat([typeBuf, data]);
    const crcBuf = Buffer.alloc(4);
    crcBuf.writeUInt32BE(crc32(crcInput), 0);
    return Buffer.concat([len, typeBuf, data, crcBuf]);
  }

  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // Bit depth 8
  ihdr[9] = 6; // Color type 6 (RGBA)
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  return Buffer.concat([
    signature,
    makeChunk("IHDR", ihdr),
    makeChunk("IDAT", compressed),
    makeChunk("IEND", Buffer.alloc(0)),
  ]);
}

async function main() {
  const iconsDir = path.join(process.cwd(), "public", "icons");
  fs.mkdirSync(iconsDir, { recursive: true });

  fs.writeFileSync(path.join(iconsDir, "icon-192.png"), createReceiptPng(192));
  fs.writeFileSync(path.join(iconsDir, "icon-512.png"), createReceiptPng(512));
  console.log("✔ Ikon PWA (192x192 & 512x512) berhasil dibuat di public/icons/");

  await ensureDbReady();
  console.log("✔ Database SQLite / Turso berhasil diinisialisasi.");
}

main().catch((err) => {
  console.error("Gagal menginisialisasi:", err);
  process.exit(1);
});
