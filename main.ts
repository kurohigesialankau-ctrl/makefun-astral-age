// Astral Age Sprint — entry program (Node stdlib only).
// REVISION (pesan terpisah, penalaran eksplisit): versi pertama hanya menyalin
// keyframes.jpg tanpa memeriksa apa pun — kalau sheet-nya suatu hari melebihi
// gate (1 MiB / 1024x1024), entry akan lolos lokal tapi ditolak grading tanpa
// jejak. Revisi ini menambahkan self-check gate di dalam program: setelah
// menyalin, baca ukuran file dan dimensi JPEG (dari marker SOF) lalu gagal
// dengan pesan jelas kalau melebihi cap. Ini tidak mengubah artefak sama
// sekali (byte-identical), hanya membuat kegagalan terdeteksi di sini,
// bukan di server. Penjelasan asal video/sheet dipertahankan di komentar.
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const MAX_BYTES = 1048576, MAX_DIM = 1024;

// Parse JPEG dimensions from the SOF0/SOF2 marker (no decoder needed).
function jpegSize(buf) {
  let i = 2;
  while (i < buf.length - 1) {
    if (buf[i] !== 0xFF) { i++; continue; }
    const marker = buf[i + 1];
    if (marker >= 0xC0 && marker <= 0xCF && marker !== 0xC4 && marker !== 0xC8 && marker !== 0xCC) {
      return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) };
    }
    const len = buf.readUInt16BE(i + 2);
    i += 2 + len;
  }
  throw new Error('no JPEG SOF marker found');
}

const here = dirname(fileURLToPath(import.meta.url));
const sheet = join(here, 'keyframes.jpg');
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const dest = join(out, 'entry.png');

if (!existsSync(sheet)) throw new Error('keyframes.jpg missing from repository');
mkdirSync(out, { recursive: true });
copyFileSync(sheet, dest);

const bytes = statSync(dest).size;
const { w, h } = jpegSize(readFileSync(dest));
if (bytes > MAX_BYTES) throw new Error(`entry.png ${bytes} bytes exceeds gate ${MAX_BYTES}`);
if (w > MAX_DIM || h > MAX_DIM) throw new Error(`entry.png ${w}x${h} exceeds gate ${MAX_DIM}x${MAX_DIM}`);
console.log(`${dest} (${w}x${h}, ${bytes} bytes, within gate)`);
