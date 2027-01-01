import type { FormData, SoalConfig } from '@/types/modul';
import {
  OUTPUT_FORMAT_DESCRIPTIONS,
  OUTPUT_FORMAT_LABELS,
  type OutputFormat,
} from '@/types/export-format';
import { buildIntegrationBlock } from './program-integrations';

export type PromptType = 'modul' | 'lkpd' | 'asesmen' | 'materi' | 'soal' | 'refleksi';
export type AiMode = 'universal' | 'claude' | 'chatgpt' | 'gemini';
export type PromptFileFormat = 'docx' | 'pdf' | 'both';

export const PROMPT_TYPE_LABELS: Record<PromptType, string> = {
  modul: 'Modul Ajar',
  lkpd: 'LKPD',
  asesmen: 'Asesmen',
  materi: 'Materi Ajar',
  soal: 'Bank Soal',
  refleksi: 'Refleksi & Tindak Lanjut',
};

export const AI_MODE_LABELS: Record<AiMode, string> = {
  universal: 'Universal',
  claude: 'Claude',
  chatgpt: 'ChatGPT',
  gemini: 'Gemini',
};

export const PROMPT_FILE_FORMAT_LABELS: Record<PromptFileFormat, string> = {
  docx: 'Word (.docx)',
  pdf: 'PDF (.pdf)',
  both: 'Word & PDF',
};

export const AI_MODE_INFO: Record<AiMode, string> = {
  universal: 'Format Markdown terstruktur — kompatibel di semua AI',
  claude: 'Langsung menghasilkan file Word (.docx) / PDF siap unduh',
  chatgpt: 'Langsung menghasilkan file Word (.docx) / PDF siap unduh',
  gemini: 'Langsung menghasilkan file Word (.docx) / PDF siap unduh',
};

export const AI_MODE_TIPS: Record<AiMode, string> = {
  universal: 'Paste prompt ini ke ChatGPT, Claude, atau Gemini untuk hasil serupa.',
  claude: 'Paste ke Claude → Claude akan langsung membuat file siap unduh sesuai tampilan dokumen pilihan Anda.',
  chatgpt: 'Paste ke ChatGPT → ChatGPT akan langsung membuat file siap unduh sesuai tampilan dokumen pilihan Anda.',
  gemini: 'Paste ke Gemini → Gemini akan langsung membuat file siap unduh sesuai tampilan dokumen pilihan Anda.',
};

// Tips tambahan untuk UI modal — TIDAK ikut masuk body prompt.
export const AI_MODE_EXTRA_TIPS: Record<AiMode, string[]> = {
  universal: [
    'Jika hasilnya kurang detail, minta AI untuk mengelaborasi bagian tertentu.',
    'Anda bisa mengedit prompt sebelum paste untuk menyesuaikan kebutuhan.',
  ],
  claude: [
    'Claude mendukung pembuatan file .docx dan .pdf langsung dari prompt eksplisit.',
    'Jika file tidak otomatis muncul, ketik: "buatkan link unduh file .docx / .pdf-nya sekarang".',
  ],
  chatgpt: [
    'ChatGPT dapat langsung menghasilkan file .docx dan .pdf siap cetak.',
    'Jika tidak muncul link unduh, ketik: "berikan langsung sebagai file .docx / .pdf yang bisa diunduh".',
  ],
  gemini: [
    'Gemini dapat langsung mengekspor dokumen ke file .docx atau .pdf.',
    'Jika tidak muncul link unduh, ketik: "export langsung ke file .docx / .pdf".',
  ],
};

function fileFormatPhrase(fileFormat: PromptFileFormat): string {
  switch (fileFormat) {
    case 'pdf':
      return 'file PDF (.pdf)';
    case 'both':
      return 'file Word (.docx) dan PDF (.pdf)';
    default:
      return 'file Word (.docx)';
  }
}

export function getAiModeInfo(aiMode: AiMode, fileFormat: PromptFileFormat): string {
  if (aiMode === 'universal') return AI_MODE_INFO.universal;
  return `Langsung menghasilkan ${fileFormatPhrase(fileFormat)} siap unduh sesuai tampilan pilihan`;
}

export function getAiModeTips(
  aiMode: AiMode,
  fileFormat: PromptFileFormat,
): { main: string; extra: string[] } {
  if (aiMode === 'universal') {
    return { main: AI_MODE_TIPS.universal, extra: AI_MODE_EXTRA_TIPS.universal };
  }
  const target = fileFormatPhrase(fileFormat);
  const aiName = AI_MODE_LABELS[aiMode];
  const nudgeExt =
    fileFormat === 'pdf' ? '.pdf' : fileFormat === 'both' ? '.docx dan .pdf' : '.docx';
  return {
    main: `Paste ke ${aiName} → ${aiName} akan langsung menghasilkan ${target} yang siap diunduh.`,
    extra: [
      `Prompt sudah memuat spesifikasi lengkap tampilan dokumen dan instruksi eksplisit pembuatan ${target}.`,
      `Jika link unduhan belum muncul otomatis, cukup balas: "buatkan dan berikan link unduh ${nudgeExt}-nya sekarang".`,
    ],
  };
}

function sanitizeFilenamePart(raw: string | undefined, fallback: string): string {
  const cleaned = (raw || '')
    .trim()
    .replace(/[^\p{L}\p{N}\s_-]+/gu, '')
    .replace(/\s+/g, '_')
    .slice(0, 36);
  return cleaned || fallback;
}

function buildSuggestedFilenameBase(
  type: PromptType,
  formData: FormData,
  outputFormat: OutputFormat,
): string {
  const mapel = sanitizeFilenamePart(formData.mataPelajaran, 'Mapel');
  const materi = sanitizeFilenamePart(formData.materi, 'Materi');

  if (type === 'modul') {
    if (outputFormat === 'ringkasan') return `RPP_1_Halaman_${mapel}_${materi}`;
    if (outputFormat === 'panduan') return `Panduan_Mengajar_${mapel}_${materi}`;
    const layoutTag: Partial<Record<OutputFormat, string>> = {
      'modern-editorial': 'Modern_Editorial',
      'formal-km': 'Formal_KM',
      'dual-mode': 'Dual_Mode',
      minimalis: 'Minimalis',
      modular: 'Modular',
      'per-pertemuan': 'Per_Pertemuan',
    };
    const suffix = layoutTag[outputFormat] ? `_${layoutTag[outputFormat]}` : '';
    return `Modul_Ajar_${mapel}_${materi}${suffix}`;
  }

  const prefixMap: Record<Exclude<PromptType, 'modul'>, string> = {
    lkpd: 'LKPD',
    asesmen: 'Asesmen',
    materi: 'Bahan_Ajar',
    soal: 'Bank_Soal',
    refleksi: 'Refleksi_Tindak_Lanjut',
  };
  return `${prefixMap[type]}_${mapel}_${materi}`;
}

function infoBlock(formData: FormData): string {
  const lines = [
    `Nama Penyusun: ${formData.namaPenyusun || '(belum diisi)'}${formData.nipPenyusun ? ` (NIP: ${formData.nipPenyusun})` : ''}`,
    `Sekolah: ${formData.sekolah || '(belum diisi)'}`,
    `Kepala Sekolah: ${formData.kepalaSekolah || '(belum diisi)'}${formData.nipKepalaSekolah ? ` (NIP: ${formData.nipKepalaSekolah})` : ''}`,
    `Mata Pelajaran: ${formData.mataPelajaran || '(belum diisi)'}`,
    `Kelas: ${formData.kelas || '(belum diisi)'}`,
    `Fase: ${formData.fase || '(belum diisi)'}`,
    `Semester: ${formData.semester || '(belum diisi)'}`,
    `Materi: ${formData.materi || '(belum diisi)'}`,
  ];
  if (formData.subMateri) lines.push(`Sub Materi: ${formData.subMateri}`);
  if (formData.metodePembelajaran?.length) {
    lines.push(`Metode Pembelajaran: ${formData.metodePembelajaran.join(', ')}`);
  }
  lines.push(`Tujuan Pembelajaran:\n${formData.tujuanPembelajaran || '(belum diisi)'}`);
  if (formData.capaianPembelajaran) {
    lines.push(`\nCapaian Pembelajaran:\n${formData.capaianPembelajaran}`);
  }
  return lines.join('\n');
}

function pertemuanBlock(formData: FormData): string {
  if (!formData.pertemuan?.length) return '';
  const list = formData.pertemuan
    .map((p) => `  - Pertemuan ${p.nomorPertemuan}: ${p.durasi}`)
    .join('\n');
  return `\nJumlah Pertemuan: ${formData.pertemuan.length}\n${list}`;
}

function identifikasiMuridBlock(formData: FormData): string {
  const items = [
    formData.aspekPengetahuanAwal && `- Pengetahuan Awal: ${formData.aspekPengetahuanAwal}`,
    formData.aspekMinat && `- Minat: ${formData.aspekMinat}`,
    formData.aspekLatarBelakang && `- Latar Belakang: ${formData.aspekLatarBelakang}`,
    formData.aspekKebutuhanBelajar && `- Kebutuhan Belajar: ${formData.aspekKebutuhanBelajar}`,
  ].filter(Boolean);
  return items.length ? `\nIdentifikasi Murid:\n${items.join('\n')}` : '';
}

function karakterBlock(formData: FormData): string {
  const parts: string[] = [];
  if (formData.nilaiKarakter?.length) {
    parts.push(`Nilai Karakter: ${formData.nilaiKarakter.join(', ')}`);
  }
  if (formData.dimensiProfilLulusan?.length) {
    parts.push(`Dimensi Profil Lulusan: ${formData.dimensiProfilLulusan.join(', ')}`);
  }
  if (formData.kaitanKehidupan) {
    parts.push(`Kaitan Kehidupan: ${formData.kaitanKehidupan}`);
  }
  return parts.length ? '\n' + parts.join('\n') : '';
}

// ── Struktur konten Modul Ajar per kategori layout ──

function modulFullSections(model: string, formData?: FormData): string {
  const isKBC = formData?.kurikulum === 'kbc';
  const subjudul = isKBC
    ? 'Kurikulum Berbasis Cinta (KBC) Kemenag — Pembelajaran Mendalam (Deep Learning)'
    : 'Kurikulum Merdeka — Pembelajaran Mendalam (Deep Learning)';

  return `
STRUKTUR KONTEN MODUL AJAR — ikuti urutan bagian ini LENGKAP (semua bagian WAJIB terisi penuh, tidak boleh ada yang di-skip):

HEADER DOKUMEN:
- Judul utama: "MODUL AJAR: ${(formData?.mataPelajaran || '[Mata Pelajaran]').toUpperCase()}"
- Subjudul: "${subjudul}"
- Materi & Kelas/Fase di bawahnya.

ATURAN PENOMORAN HEADING (WAJIB):
- Tulis langsung dengan angka Romawi: "I. IDENTITAS DOKUMEN", "II. IDENTIFIKASI MURID", dst.
- DILARANG menggunakan kata "SEKSI" atau "BAB" sebelum angka Romawi.

I. IDENTITAS DOKUMEN
- Nama Penyusun (+ NIP), Sekolah, Mata Pelajaran, Materi Pokok, Kelas/Fase, Semester, Alokasi Waktu (jumlah pertemuan & total menit), Model Pembelajaran, Metode Pembelajaran.

II. IDENTIFIKASI MURID
- Pengetahuan Awal, Minat, Latar Belakang, Kebutuhan Belajar (gunakan data identifikasi murid; lengkapi sesuai jenjang jika masih kosong).

III. JENIS PENGETAHUAN MATERI
- Faktual, Konseptual, Prosedural, Metakognitif, Kaitan dengan Kehidupan.

IV. INTEGRASI NILAI & KARAKTER
- Nilai Karakter yang Dikembangkan + Deskripsi Implementasi dalam pembelajaran.

V. DIMENSI PROFIL LULUSAN
- DPL + Nama Lengkap + Implementasi dalam Pembelajaran.
  (1. Keimanan & Ketakwaan terhadap Tuhan YME, 2. Kewargaan, 3. Penalaran Kritis, 4. Kreativitas, 5. Kolaborasi, 6. Kemandirian, 7. Kesehatan, 8. Komunikasi — tampilkan yang relevan.)
${
  isKBC
    ? `
V-B. TOPIK PANCA CINTA (KBC)
- Elemen Cinta yang Dikembangkan + Deskripsi Implementasi & Materi Integrasi KBC.
`
    : ''
}
VI. DESAIN PEMBELAJARAN
- Capaian Pembelajaran, Tujuan Pembelajaran (TP1, TP2, dst.), Pemahaman Bermakna, Model Pembelajaran, Metode Pembelajaran.

VII. LINTAS DISIPLIN ILMU
- Minimal 3–4 mata pelajaran lain yang relevan beserta keterkaitannya.

VIII. KEMITRAAN PEMBELAJARAN
- Guru Bidang Studi Lain, Orang Tua / Wali, Komunitas / Instansi Terkait.

IX. LINGKUNGAN PEMBELAJARAN
- Ruang Fisik, Ruang Virtual, Budaya Belajar.

X. PEMANFAATAN TEKNOLOGI DIGITAL
- Fase Perencanaan, Pelaksanaan, Asesmen.

XI. LANGKAH-LANGKAH PEMBELAJARAN
Untuk SETIAP pertemuan, cantumkan header "Pertemuan [N] — Durasi: [X] Menit" dengan total menit tiap langkah PAS sama dengan durasi pertemuan:
- TAHAP AWAL: Salam/Doa/Absensi, Apersepsi + Pertanyaan Pemantik, Penyampaian Tujuan, Motivasi.
- TAHAP INTI (mengacu sintaks model ${model}), dipecah 3 fase: MEMAHAMI, MENGAPLIKASI, MEREFLEKSI. Setiap langkah wajib memuat: nama aktivitas (bold), kegiatan konkret guru & murid, pertanyaan pemantik (bila ada), label prinsip (Mindful / Meaningful / Joyful), dan durasi menit.
- TAHAP PENUTUP: Refleksi Individu, Kesimpulan Bersama, Apresiasi & Doa Penutup.

XII. PENILAIAN
- A. Penilaian Proses (Formatif): Aspek | Instrumen | Waktu | Keterangan.
- B. Penilaian Hasil (Sumatif): Tujuan Pembelajaran | Instrumen | Teknik | Bobot.
- C. Rubrik Penilaian: Kriteria | Sangat Baik (4) | Baik (3) | Cukup (2) | Perlu Bimbingan (1).
- D. Diferensiasi & Akomodasi: Kebutuhan Murid | Strategi.

LEMBAR PENGESAHAN
Layout 2 kolom sejajar di bagian bawah (WAJIB utuh di satu halaman, tidak terpotong):
- Kiri: "Mengetahui," / "Kepala Sekolah" / [3 baris kosong] / "[Nama Kepala Sekolah]" / "NIP. [NIP]"
- Kanan: "[Kota], [Tanggal]" / "Guru Mata Pelajaran" / [3 baris kosong] / "[Nama Guru]" / "NIP. [NIP]"

Konten yang belum diisi pada data input (Lintas Disiplin, Kemitraan, dll.) WAJIB di-generate secara konkret dan sesuai materi.`;
}

function modulRingkasanSections(model: string, formData?: FormData): string {
  const isKBC = formData?.kurikulum === 'kbc';
  return `
STRUKTUR KONTEN KHUSUS — RINGKASAN 1 HALAMAN A4 (PADAT & SIAP CETAK):
Target mutlak: SELURUH konten per pertemuan WAJIB muat utuh dalam **TEPAT 1 HALAMAN A4** (jika lebih dari 1 pertemuan, buat 1 halaman A4 per pertemuan dengan page break).

1. HERO HEADER BANNER (2 Kolom):
   - Kolom Kiri (80%): Eyebrow "RPP RINGKAS 1 HALAMAN • PERTEMUAN [X] DARI [Y]", Judul "MODUL AJAR: ${(formData?.mataPelajaran || '[MAPEL]').toUpperCase()}", Subjudul italic "Materi | Kelas/Fase | Alokasi Menit".
   - Kolom Kanan (20%): Kotak blok Deep Navy (#1B365D) teks putih bold "${isKBC ? 'KBC KEMENAG' : 'KURIKULUM MERDEKA'}" + subteks italic cyan muda (#99F6E4) "${isKBC ? 'Berbasis Cinta' : 'Deep Learning'}".

2. GRID IDENTITAS & DESAIN PEMBELAJARAN (Tabel 4 Kolom Compact: 13% | 28% | 15% | 44%):
   - Baris 1: Penyusun | : [Nama Guru] | Model | : ${model}
   - Baris 2: Sekolah | : [Nama Sekolah] | Metode | : [Metode ringkas]
   - Baris 3: Semester | : [Semester] | Profil Lulusan | : [DPL ringkas]

3. I. TUJUAN PEMBELAJARAN & PEMAHAMAN BERMAKNA:
   - Bar judul berlatar tint mint (#F0FDFA) dengan garis kiri tebal Deep Teal (#0F766E).
   - 1 kartu beraksen garis kiri Deep Navy (#1B365D) berisi: daftar TP ringkas dalam 1 paragraf bernomor "(1) ...; (2) ...; dst." diikuti baris "Pemahaman Bermakna:" (italic).

4. II. LANGKAH PEMBELAJARAN — PERTEMUAN AKTIF (Tabel 3 Kolom Proporsional: 17% | 70% | 13%):
   - Header tabel Deep Navy (#1B365D) teks putih: TAHAP & DURASI | AKTIVITAS INTI GURU & MURID (MODEL: ${model.toUpperCase()}) | PRINSIP.
   - 5 baris: Pendahuluan, Inti — Memahami, Inti — Mengaplikasi, Inti — Merefleksi, Penutup (total menit WAJIB pas alokasi pertemuan).
   - Kolom Aktivitas WAJIB memuat kegiatan nyata guru & murid (bullet ringkas + durasi tiap sub-langkah) dan menyisipkan Pertanyaan Pemantik singkat — BUKAN sekadar nama sintaks.
   - Kolom Prinsip rata tengah italic warna #0F766E (Mindful / Meaningful / Joyful).

5. III. ASESMEN PEMBELAJARAN & TINDAK LANJUT (Grid 2 Kolom Berdampingan 50% | 50%):
   - Kolom Kiri (latar putih): Ringkasan konkret Diagnostik (Awal), Formatif (Proses), dan Sumatif (Akhir).
   - Kolom Kanan (latar tint Amber #FFFBEB): Ringkasan Remedial, Pengayaan, serta Media & Sumber Belajar.

6. BLOK PENGESAHAN (2 Kolom Compact, tanpa border):
   - Kiri: Mengetahui, Kepala Sekolah + Nama & NIP; Kanan: Guru Mata Pelajaran + Nama & NIP.
   - WAJIB dijaga tetap di halaman ke-1 (keep_together, jangan terdorong ke halaman ke-2).`;
}

function modulPanduanSections(model: string, formData?: FormData): string {
  return `
STRUKTUR KONTEN KHUSUS — PANDUAN MENGAJAR DI KELAS (QUICK GUIDE 1 HALAMAN CLIPBOARD-READY):
Target mutlak: Praktis dibawa guru berdiri mengajar di kelas, mudah dipindai cepat, muat **1 HALAMAN A4 per pertemuan** (jika multi-pertemuan, pisah dengan page break). **JANGAN tampilkan blok tanda tangan Kepala Sekolah** di layout ini.

1. TOP CLIPBOARD HEADER BAR (2 Kolom):
   - Kolom Kiri (78%): Eyebrow "PANDUAN MENGAJAR DI KELAS (QUICK GUIDE)", Judul "[Mapel] — [Materi] ([Kelas/Fase])", Subinfo "Guru | Sekolah | Model: ${model} | Metode".
   - Kolom Kanan (22%): Badge blok Forest Green (#166534) teks putih bold "PERTEMUAN [X]" + angka durasi besar (misal "80 Menit").

2. TARGET PERTEMUAN & CEKLIS PERSIAPAN (Grid 2 Kolom Berdampingan 50% | 50%):
   - Kolom Kiri (latar Mint #F0FDF4): "TARGET PERTEMUAN [X]" — ringkasan TP pertemuan aktif + formasi duduk/setting kelas.
   - Kolom Kanan (latar Amber #FFFBEB): "CEKLIS PERSIAPAN SEBELUM MASUK KELAS" — daftar 4–5 poin dengan simbol kotak ceklis "☐" konkret sesuai media, LKPD, alat, dan asesmen (bukan teks generik).

3. TABEL ALUR MENGAJAR MENIT-PER-MENIT (4 Kolom: ✓ 4% | WAKTU 9% | LANGKAH & AKSI DI KELAS 58% | PEMANTIK / KUE GURU 29%):
   - Header tabel Slate Gelap (#1E293B) teks putih.
   - Baris pemisah fase berlatar hijau lembut (#DCFCE7) teks bold (#166534):
     • PENDAHULUAN • [X] Menit (00' – [X]')
     • KEGIATAN INTI (${model.toUpperCase()}) • [Y] Menit
     • PENUTUP • [Z] Menit
   - Kolom ✓ berisi simbol "☐" untuk dicentang guru saat mengajar.
   - Kolom WAKTU WAJIB menampilkan akumulasi **running time** (misal 00'–05', 05'–15', 15'–35', dst.) yang totalnya PAS dengan durasi pertemuan.
   - Kolom LANGKAH & AKSI DI KELAS: nama langkah (bold) + aksi singkat konkret guru & murid.
   - Kolom PEMANTIK / KUE GURU: jika ada pertanyaan pemantik beri latar #FFFBEB dengan label "Tanyakan:" dan kutipan italic; jika tidak, tulis prinsip (Mindful/Meaningful/Joyful) + tip observasi cepat guru.

4. KOTAK CATATAN LAPANGAN & TINDAK LANJUT CEPAT (Grid 2 Kolom di Bagian Bawah — Pengganti Tanda Tangan):
   - Kiri: "CATATAN LAPANGAN GURU (ISI SELESAI MENGAJAR)" dengan 3 baris garis titik-titik untuk menulis ketercapaian waktu & kendala kelas.
   - Kanan: "TINDAK LANJUT CEPAT (REMEDIAL & PENGAYAAN)" menyebut singkat strategi remedial/pengayaan + 3 baris garis titik-titik untuk mencatat nama murid.`;
}

// ── Spesifikasi Tampilan Visual untuk 9 Layout ──

function buildLayoutDesignSpec(
  outputFormat: OutputFormat,
  type: PromptType,
  isMarkdownOnly: boolean,
): string {
  const label = OUTPUT_FORMAT_LABELS[outputFormat];
  const desc = OUTPUT_FORMAT_DESCRIPTIONS[outputFormat];

  const header = `\nTAMPILAN DOKUMEN YANG DIPILIH: "${label}" (${desc})`;

  if (outputFormat === 'ringkasan') {
    if (type === 'modul') {
      return isMarkdownOnly
        ? `${header}
GAYA LAYOUT (Markdown Ringkas 1 Halaman):
- Sajikan sangat padat dan siap dicetak dalam 1 halaman A4 mengikuti 6 blok struktur Ringkasan 1 Halaman di atas (Hero, Grid Identitas 4 kolom, TP & Pemahaman Bermakna, Tabel Langkah 3 kolom, Asesmen & Tindak Lanjut 2 kolom, Pengesahan).`
        : `${header}
SPESIFIKASI VISUAL & TIPOGRAFI (WAJIB IKUTI PERSIS):
- Ukuran kertas: A4 Portrait, margin efisien: atas 1.1 cm, bawah 1.0 cm, kiri 1.35 cm, kanan 1.35 cm.
- Font: Calibri 8.2pt untuk isi (judul utama 13.5pt bold, header tabel 7.8pt bold), spasi baris 1.28, padding sel ringkas agar SELURUH konten pas 1 halaman A4.
- Palet warna: Deep Navy (#1B365D), Deep Teal (#0F766E), Tint Seksi (#F0FDFA), Latar Label (#F8FAFC), Tindak Lanjut Amber (#FFFBEB), Border tipis (#CBD5E1).
- Garis batas Hero Banner: garis atas 2.5pt #0F766E, garis bawah 2pt #1B365D, tanpa garis vertikal tengah.
- Bar judul bagian (I, II, III): latar #F0FDFA dengan garis kiri tebal 4pt #0F766E, teks bold #1B365D huruf kapital.
- Blok tanda tangan di bawah WAJIB tetap di halaman 1 (keep_together).`;
    }
    return `${header}
SPESIFIKASI VISUAL:
- Tata ringkas dan padat (1–2 halaman A4), font Calibri 9pt, margin 1.4 cm, palet Deep Navy (#1B365D) untuk header & judul, aksen Deep Teal (#0F766E), tint #F0FDFA, border tipis #CBD5E1.`;
  }

  if (outputFormat === 'panduan') {
    if (type === 'modul') {
      return isMarkdownOnly
        ? `${header}
GAYA LAYOUT (Markdown Quick Guide 1 Halaman):
- Sajikan dalam format checklist praktis (simbol ☐) dan tabel alur menit-per-menit (running time 00'–XX') mengikuti 4 blok Panduan Mengajar di atas. TANPA tanda tangan Kepala Sekolah.`
        : `${header}
SPESIFIKASI VISUAL & TIPOGRAFI (WAJIB IKUTI PERSIS):
- Ukuran kertas: A4 Portrait, margin efisien: atas 1.1 cm, bawah 1.0 cm, kiri 1.35 cm, kanan 1.35 cm — pas 1 halaman A4 clipboard-ready.
- Font: Segoe UI (atau Calibri) 8pt untuk isi, judul 12pt bold, spasi baris 1.28.
- Palet warna: Forest Green (#166534), Slate Gelap (#1E293B), Tint Target & Pemisah Fase (#F0FDF4 / #DCFCE7), Sorotan Ceklis & Pemantik Amber (#FFFBEB / #D97706), Border tipis (#CBD5E1).
- Gunakan simbol kotak ceklis "☐" di kolom ceklis & daftar persiapan, serta garis titik-titik tulis tangan pada kotak catatan lapangan bawah.
- DILARANG menampilkan blok tanda tangan Kepala Sekolah.`;
    }
    return `${header}
SPESIFIKASI VISUAL:
- Format ringkas siap cetak (*print-friendly*) untuk dibawa ke kelas, font Segoe UI / Calibri 9.5pt, margin 1.5 cm, palet Forest Green (#166534) & Slate (#1E293B), sorotan penting Amber (#FFFBEB).`;
  }

  if (outputFormat === 'modern-editorial') {
    return isMarkdownOnly
      ? `${header}
GAYA LAYOUT (Markdown Modern Editorial):
- Gunakan hierarki heading editorial yang bersih, metadata 2 kolom ringkas, blok modular per bagian (minim tabel penuh yang kaku), dan blockquote (>) untuk Bacaan, Pertanyaan Pemantik, Contoh, Fakta Unik, dan Remedial/Pengayaan.`
      : `${header}
SPESIFIKASI VISUAL & TIPOGRAFI (WAJIB IKUTI PERSIS):
- Ukuran kertas: A4 Portrait, margin 1.8 cm semua sisi.
- Font: Sans-serif modern Calibri atau Inter (isi 10pt, judul utama 15pt bold, heading bagian 11.5pt bold).
- Palet warna: Deep Teal (#0F766E), Header Tabel (#115E59) teks putih, Tint lembut (#F0FDFA), Card Slate (#F8FAFC), Aksen Amber (#F59E0B / latar #FFFBEB), Aksen Indigo (#3730A3 / latar #EEF2FF).
- Hero banner rata kiri dengan eyebrow label teal (#0F766E), judul tegas, dan garis bawah aksen teal 2.5pt.
- Identitas Umum ditata sebagai *metadata card* grid 2 kolom seimbang (latar #F8FAFC, tanpa kolom kanan kosong).
- Bagian II–X dipecah menjadi blok modular dengan heading beraksen garis kiri tebal #0F766E + garis bawah horizontal tipis (minim kotak border penuh).
- Bacaan, Pertanyaan Pemantik, Bedah Contoh, Fakta Unik, dan Remedial/Pengayaan menggunakan *callout card* beraksen garis kiri (#F59E0B/#FFFBEB atau #3730A3/#EEF2FF).
- Tambahkan page break otomatis di awal setiap komponen mandiri dan jaga blok tanda tangan tetap menyatu.`;
  }

  if (outputFormat === 'formal-km') {
    return isMarkdownOnly
      ? `${header}
GAYA LAYOUT (Markdown Formal Kurikulum Merdeka):
- Gunakan struktur administratif resmi Kurikulum Merdeka: kop judul rata tengah + label pertemuan, tabel Identifikasi Dasar 4 kolom berbingkai, seluruh bagian dalam tabel formal yang rapi dan lengkap siap supervisi.`
      : `${header}
SPESIFIKASI VISUAL & TIPOGRAFI (WAJIB IKUTI PERSIS):
- Ukuran kertas: A4 Portrait, margin 2.0 cm semua sisi.
- Font: Serif resmi Cambria atau Georgia (isi 10.5pt, kop judul 14pt bold rata tengah, heading bagian 11pt bold).
- Palet warna seragam: Deep Navy (#1B365D), Navy Mid (#2C5282), Tint Biru Lembut (#EBF1F6), Zebra baris (#F4F7FA), Border luar tegas (#1B365D).
- Kop judul rata tengah dengan **garis bawah ganda (double border #1B365D)** dan label pertemuan di pojok kanan atas.
- Identifikasi Dasar memakai tabel administratif 4 kolom berbingkai penuh yang seimbang (kolom label berlatar #EBF1F6 teks bold #1B365D).
- Seluruh bagian berikutnya memakai tabel berbingkai resmi dengan bar judul berlatar Deep Navy (#1B365D) teks putih, kolom label #EBF1F6, dan zebra #F4F7FA.
- Blok pengesahan Kepala Sekolah & Guru WAJIB dijaga tetap menyatu di satu halaman (keep_together), serta gunakan page break otomatis antar komponen mandiri + header/footer resmi.`;
  }

  if (outputFormat === 'dual-mode') {
    const isStudentDoc = type === 'lkpd' || type === 'materi';
    const isMixedSoal = type === 'soal';

    if (isMixedSoal) {
      return isMarkdownOnly
        ? `${header}
GAYA LAYOUT (Dual-Mode — Pisah Lembar Siswa & Mode Guru):
- BAGIAN 1 (LEMBAR SOAL) — Tandai dengan header "[LEMBAR SISWA]" + strip identitas isian siswa ("Nama: ... | Kelas/No.: ... | Tanggal: ..."). Sajikan soal bersih TANPA kunci jawaban agar siap difotokopi.
- Pisahkan dengan garis pembatas halaman (--- PAGE BREAK ---).
- BAGIAN 2 (KISI-KISI, KUNCI JAWABAN & PEMBAHASAN) — Tandai dengan header "[MODE GURU]" dalam format tabel ringkas untuk pegangan guru.`
        : `${header}
SPESIFIKASI VISUAL DUAL-MODE KHUSUS BANK SOAL (WAJIB PISAH 2 GAYA):
- BAGIAN 1 — LEMBAR SOAL (TEMA "LEMBAR SISWA", ramah fotokopi hitam-putih):
  • Font Calibri 11pt lega, margin 2.0 cm, palet Biru Laut (#0369A1), latar banner #F0F9FF, judul #0C4A6E, kotak badge kanan #0369A1 teks putih "LEMBAR SISWA".
  • Tepat di bawah banner, WAJIB tampilkan strip identitas isian siswa 3 kolom ber-border #0369A1: "Nama : ................. | Kelas / No. : ........... | Tanggal : ...........".
  • Tampilkan soal bersih TANPA kunci jawaban; beri garis tulis titik-titik lega untuk soal uraian/isian singkat.
- WAJIB sisipkan PAGE BREAK sebelum Bagian 2.
- BAGIAN 2 — KISI-KISI, KUNCI JAWABAN & PEMBAHASAN (TEMA "MODE GURU", padat & cepat dipindai):
  • Font Segoe UI 9.5pt, palet Slate (#1E293B) + Hijau Hutan (#166534), tint header #F1F5F9 / #F0FDF4, border tipis #CBD5E1, banner dengan badge kotak "MODE GURU".`;
    }

    if (isStudentDoc) {
      return isMarkdownOnly
        ? `${header}
GAYA LAYOUT (Dual-Mode — LEMBAR SISWA):
- Tandai header dokumen dengan "[LEMBAR SISWA]" agar siap difotokopi dan dibagikan ke peserta didik.
${type === 'lkpd' ? '- Sertakan strip identitas isian siswa di atas: "Nama: ................. | Kelas / No.: ........... | Tanggal: ...........".\n- Sediakan ruang jawaban bergaris titik-titik yang lega di bawah setiap aktivitas.' : '- Pisahkan kotak Bacaan Utama dan kotak Contoh / Tahukah Kamu secara jelas agar mudah dibaca siswa.'}`
        : `${header}
SPESIFIKASI VISUAL DUAL-MODE — TEMA "LEMBAR SISWA" (RAMAH FOTOKOPI HITAM-PUTIH):
- Ukuran kertas: A4 Portrait, margin 2.0 cm semua sisi, font Calibri 11pt lega dan nyaman dibaca siswa.
- Palet warna: Biru Laut (#0369A1), latar banner lembut (#F0F9FF), teks judul biru gelap (#0C4A6E), kotak badge kanan warna #0369A1 teks putih bold bertuliskan "LEMBAR SISWA".
${
  type === 'lkpd'
    ? `- Tepat di bawah banner, WAJIB tampilkan strip identitas isian siswa 3 kolom ber-border #0369A1: "Nama : ................. | Kelas / No. : ........... | Tanggal : ...........".
- Kartu bacaan / masalah kontekstual menggunakan aksen border kiri tebal #0369A1 dengan latar #F0F9FF.
- Di bawah setiap pertanyaan/aktivitas LKPD, sediakan kotak jawaban dengan garis tulis titik-titik (dotted lines) yang lega agar bisa langsung ditulis siswa.`
    : `- Kartu bacaan & poin inti menggunakan border kiri tebal #0369A1 dengan latar #F0F9FF.
- Kotak Contoh Konkret / Fakta Unik / Tahukah Kamu menggunakan aksen Amber (#D97706) dengan latar #FFFBEB.`
}`;
    }

    return isMarkdownOnly
      ? `${header}
GAYA LAYOUT (Dual-Mode — MODE GURU):
- Tandai header dokumen dengan "[MODE GURU]" — padat, terstruktur, dan cepat dipindai sebagai panduan pegangan guru.`
      : `${header}
SPESIFIKASI VISUAL DUAL-MODE — TEMA "MODE GURU" (PADAT & CEPAT DIPINDAI):
- Ukuran kertas: A4 Portrait, margin 1.6 cm semua sisi, font Segoe UI 9.5pt ringkas dan tajam.
- Palet warna: Slate Gelap (#1E293B) untuk header/border utama, Hijau Hutan (#166534) sebagai aksen, tint kolom label & pemisah fase (#F1F5F9 / #F0FDF4), garis kisi tabel tipis (#CBD5E1).
- Banner atas wajib menampilkan badge kotak warna #1E293B teks putih bertuliskan "MODE GURU".
- Jaga tabel & blok pengesahan tidak terpotong di tengah halaman.`;
  }

  if (outputFormat === 'minimalis') {
    return isMarkdownOnly
      ? `${header}
GAYA LAYOUT (Markdown Minimalis Bersih):
- HINDARI tabel panjang yang kaku. Sajikan seluruh konten dengan heading tegas, sub-heading, paragraf ringkas, dan bullet point rapi agar bersih dan nyaman dibaca.`
      : `${header}
SPESIFIKASI VISUAL & TIPOGRAFI (WAJIB IKUTI PERSIS):
- Ukuran kertas: A4 Portrait, margin 2.2 cm semua sisi.
- Font: Calibri atau Inter 10.5pt, spasi baris lega 1.35, judul utama 15pt bold, heading bagian 12pt bold dengan garis bawah tipis (#CBD5E1).
- TANPA tabel panjang yang kaku — gunakan heading, sub-heading, paragraf bersih, dan bullet point terstruktur (tabel hanya untuk rubrik skor bila benar-benar diperlukan).
- Pastikan tampilan bersih, proporsional, dan langsung layak cetak tanpa garis kotak berlebihan.`;
  }

  if (outputFormat === 'per-pertemuan') {
    return isMarkdownOnly
      ? `${header}
GAYA LAYOUT (Per Pertemuan Terpisah):
- Pisahkan setiap pertemuan secara tegas dengan pembatas halaman (--- PAGE BREAK ---) dan header "PERTEMUAN [N] — [DURASI] MENIT" di awal masing-masing pertemuan.`
      : `${header}
SPESIFIKASI VISUAL & TIPOGRAFI (WAJIB IKUTI PERSIS):
- Ukuran kertas: A4 Portrait, margin 2.0 cm semua sisi, font Calibri atau Arial 10.5pt.
- Setiap pertemuan WAJIB dimulai di halaman baru (**page break otomatis** sebelum Pertemuan 2, 3, dst.) dengan header pertemuan yang tegas (latar #EEF2F6, border kiri #1E293B, mencantumkan nomor pertemuan & alokasi menit).
- Semua tabel rapi ber-border tipis (#CBD5E1) dengan header bold berlatar lembut (#F1F5F9).`;
  }

  if (outputFormat === 'modular') {
    return isMarkdownOnly
      ? `${header}
GAYA LAYOUT (Modular — Komponen Terpisah):
- Pisahkan setiap komponen mandiri (Modul Inti, LKPD, Asesmen, Lembar Soal, Kisi-Kisi, Kunci Jawaban, Bahan Bacaan, Refleksi) dengan pembatas halaman (--- PAGE BREAK ---) dan sertakan header identitas singkat di tiap komponen baru.`
      : `${header}
SPESIFIKASI VISUAL & TIPOGRAFI (WAJIB IKUTI PERSIS):
- Ukuran kertas: A4 Portrait, margin 2.0 cm semua sisi, font Calibri 10pt.
- Setiap komponen mandiri WAJIB dipisah dengan **page break otomatis** dan diawali header identitas ringkas (Mata Pelajaran, Kelas/Fase, Materi, Pertemuan) agar guru dapat mencetak atau membagikan tiap komponen secara terpisah.
- Tabel rapi dengan border #CBD5E1, header bold berlatar #F1F5F9, serta blok tanda tangan/rubrik dijaga tidak terpotong antar halaman.`;
  }

  // Default: 'tabel' (Tabel Lengkap)
  return isMarkdownOnly
    ? `${header}
GAYA LAYOUT (Tabel Lengkap Resmi):
- Sajikan setiap bagian utama dalam format tabel Markdown yang rapi, lengkap, dan terstruktur resmi.`
    : `${header}
SPESIFIKASI VISUAL & TIPOGRAFI (WAJIB IKUTI PERSIS):
- Ukuran kertas: A4 Portrait, margin 2.0 cm semua sisi.
- Font: Arial atau Calibri 10.5pt (judul utama 14pt bold rata tengah, sub-judul bagian 11.5pt bold).
- Semua bagian utama tersusun dalam tabel resmi berbingkai penuh (border 1pt solid #334155), baris header tabel bold berlatar abu-abu biru lembut (#EEF2F6), isi tabel rata kiri/justify rapi.
- Gunakan Word Heading styles (Heading 1, Heading 2, Heading 3) dan jaga baris tabel serta blok pengesahan tidak terpotong di tengah halaman.`;
}

function buildFileOutputDirective(
  aiMode: AiMode,
  fileFormat: PromptFileFormat,
  filenameBase: string,
): string {
  if (aiMode === 'universal') {
    return `
FORMAT OUTPUT:
Buatkan dalam format teks Markdown terstruktur yang rapi dan langsung siap pakai (kompatibel di semua AI). DILARANG menggunakan kata "SEKSI" atau "BAB" pada judul heading. JANGAN gunakan emoji dekoratif di dalam isi dokumen.`;
  }

  const fileCommand =
    fileFormat === 'pdf'
      ? `BUATKAN LANGSUNG SEBAGAI FILE PDF (.pdf) ukuran A4 siap cetak yang dapat langsung diunduh oleh pengguna dengan nama file "${filenameBase}.pdf".`
      : fileFormat === 'both'
        ? `BUATKAN LANGSUNG DUA FILE SIAP UNDUH SEKALIGUS dengan tampilan identik ukuran A4 siap cetak: (1) file Microsoft Word "${filenameBase}.docx" DAN (2) file PDF "${filenameBase}.pdf".`
        : `BUATKAN LANGSUNG SEBAGAI FILE MICROSOFT WORD (.docx) ukuran A4 siap cetak yang dapat langsung diunduh oleh pengguna dengan nama file "${filenameBase}.docx".`;

  const platformHint: Record<Exclude<AiMode, 'universal'>, string> = {
    claude:
      'JANGAN hanya menampilkan teks di chat atau Artifact HTML — langsung generate file-nya dan berikan link unduhannya.',
    chatgpt:
      'JANGAN hanya menampilkan teks di chat atau menggunakan Canvas — langsung generate file-nya dan tampilkan link unduhannya.',
    gemini:
      'JANGAN hanya menampilkan teks biasa di chat — langsung buat dan ekspor file-nya agar pengguna bisa langsung mengunduh.',
  };

  return `
PERINTAH OUTPUT FILE (WAJIB DIPATUHI):
- ${fileCommand}
- ${platformHint[aiMode]}
- DILARANG menggunakan kata "SEKSI" atau "BAB" pada heading/judul. Gunakan penomoran langsung (I. ..., II. ..., dst.).
- JANGAN gunakan emoji dekoratif di dalam isi dokumen (kecuali simbol ceklis ☐ / ✓ jika diminta pada layout Panduan Mengajar).`;
}

function getFormatSuffix(
  aiMode: AiMode,
  contentType: PromptType,
  model: string,
  formData: FormData,
  outputFormat: OutputFormat,
  fileFormat: PromptFileFormat,
): string {
  const isMarkdownOnly = aiMode === 'universal';
  const filenameBase = buildSuggestedFilenameBase(contentType, formData, outputFormat);
  const fileDirective = buildFileOutputDirective(aiMode, fileFormat, filenameBase);
  const designSpec = buildLayoutDesignSpec(outputFormat, contentType, isMarkdownOnly);

  if (contentType === 'modul') {
    let sectionsBlock: string;
    if (outputFormat === 'ringkasan') {
      sectionsBlock = modulRingkasanSections(model, formData);
    } else if (outputFormat === 'panduan') {
      sectionsBlock = modulPanduanSections(model, formData);
    } else {
      sectionsBlock = modulFullSections(model, formData);
    }

    return `${fileDirective}${designSpec}
${sectionsBlock}`;
  }

  return `${fileDirective}${designSpec}`;
}

// ── Base prompt builders (without format suffix) ──

function buildModulBase(formData: FormData): string {
  const isKBC = formData.kurikulum === 'kbc';
  const kurikulumLabel = isKBC ? 'Kurikulum Berbasis Cinta (KBC) Kemenag' : 'Kurikulum Merdeka';

  return `Kamu adalah ahli pendidikan Indonesia yang membuat Modul Ajar / Perencanaan Pembelajaran Mendalam sesuai ${kurikulumLabel}.
${isKBC ? 'Gunakan istilah "peserta didik" dan integrasikan nilai-nilai Elemen Cinta.\n' : ''}
PRINSIP PEMBELAJARAN MENDALAM:
1. "Membangun kesadaran (Mindful)" — Murid sadar penuh terhadap tujuan dan proses belajar
2. "Bermakna (Meaningful)" — Menghubungkan materi dengan pengalaman hidup nyata
3. "Menggembirakan (Joyful)" — Suasana belajar positif dan menyenangkan

Model Pembelajaran: ${formData.modelPembelajaran || 'Project Based Learning (PjBL)'}

${infoBlock(formData)}${pertemuanBlock(formData)}${identifikasiMuridBlock(formData)}${karakterBlock(formData)}`;
}

function buildLKPDBase(formData: FormData): string {
  const isEnglish = /bahasa\s*inggris|english/i.test(formData.mataPelajaran || '');
  return `Kamu adalah ahli pendidikan yang membuat LKPD (Lembar Kerja Peserta Didik / Student Worksheet) yang interaktif dan bermakna${formData.kurikulum === 'kbc' ? ' sesuai Kurikulum Berbasis Cinta (KBC) Kemenag' : ''}.

${infoBlock(formData)}
${
  isEnglish
    ? `
ATURAN KHUSUS MATA PELAJARAN BAHASA INGGRIS (WAJIB 100% BAHASA INGGRIS):
Karena mata pelajaran adalah BAHASA INGGRIS, MAKA SELURUH KONTEN LKPD (Judul, Petunjuk Belajar, Teks Bacaan, Instruksi Aktivitas, Pertanyaan Kunci, Format Jawaban, dan Refleksi) WAJIB 100% MENGGUNAKAN BAHASA INGGRIS (Full English), BUKAN Bahasa Indonesia!
- Judul: "Student Worksheet: [Topic / Unit]"
- Instruksi: Full English (misal: "Read the text carefully. Analyze the text structure and language features. Complete the table below!")
- Pertanyaan: Full English (misal: "Which paragraph serves as the General Classification?", "Identify 3 sentences using Simple Present Tense!")
`
    : ''
}
ATURAN NOTASI & TABEL:
- Untuk mapel Matematika/Fisika/Kimia, tulis rumus matematika secara rapi dan terbaca jelas (Equation/simbol matematika standar).
- Jika memerlukan tabel (misalnya tabel pengamatan atau tabel isian), buat tabel yang rapi dan ber-border jelas.

INSTRUKSI KONTEN:
Buatkan LKPD lengkap yang mencakup:
1. Judul LKPD yang menarik
2. Petunjuk belajar untuk siswa
3. Informasi pendukung / konteks materi
4. Pertanyaan pemantik
5. Masalah kontekstual yang relevan dengan kehidupan sehari-hari
6. 3–5 Aktivitas utama (dengan instruksi jelas, pertanyaan kunci, dan ruang/format jawaban)
   - Jika aktivitas membutuhkan siswa membaca teks, sertakan teks tersebut secara lengkap
7. Refleksi diri dan refleksi sejawat`;
}

function buildAsesmenBase(formData: FormData): string {
  return `Kamu adalah ahli asesmen pendidikan Indonesia yang membuat instrumen penilaian sesuai ${formData.kurikulum === 'kbc' ? 'KBC Kemenag' : 'Kurikulum Merdeka'} dengan Pembelajaran Mendalam.

${infoBlock(formData)}

INSTRUKSI KONTEN:
Buatkan instrumen asesmen lengkap yang mencakup 3 jenis:

1. ASESMEN AWAL (Diagnostik / Assessment for Learning):
   - 2–3 pertanyaan pemantik untuk menggali pengetahuan awal siswa
   - Sertakan tujuan setiap pertanyaan

2. ASESMEN PROSES (Formatif / Assessment as Learning):
   - 2–3 aktivitas penilaian (observasi, diskusi, lembar kerja)
   - Rubrik penilaian dengan 4 level: Sangat Baik (4), Baik (3), Cukup (2), Perlu Bimbingan (1)
   - Pertanyaan penilaian diri dan penilaian sejawat

3. ASESMEN AKHIR (Sumatif / Assessment of Learning):
   - 3–5 soal uraian dengan kunci jawaban lengkap & bobot skor
   - Rubrik penilaian
   - Pedoman penskoran (skor total dan rumus nilai akhir konsisten dengan jumlah skor soal)`;
}

function buildMateriBase(formData: FormData): string {
  const kelasNum = parseInt(formData.kelas?.replace(/\D/g, '') || '7', 10);
  const jenjang = kelasNum <= 6 ? 'SD' : kelasNum <= 9 ? 'SMP' : 'SMA';

  return `Kamu adalah penulis materi pembelajaran ahli sesuai ${formData.kurikulum === 'kbc' ? 'Kurikulum Berbasis Cinta (KBC) Kemenag' : 'Kurikulum Merdeka Indonesia'}.

${infoBlock(formData)}

INSTRUKSI KONTEN:
Buatkan bahan bacaan / materi pembelajaran yang KOMPREHENSIF untuk jenjang ${jenjang} dengan struktur:

1. PENDAHULUAN: Gambaran umum, mengapa penting, hubungan dengan kehidupan nyata (minimal 100 kata)

2. ISI MATERI (minimal 4–6 sub-bab):
   Untuk setiap sub-bab, sertakan:
   - Poin utama / ringkasan inti (1–2 kalimat)
   - Penjelasan detail (minimal 100 kata per sub-bab)
   - Contoh konkret yang relevan dengan kehidupan siswa Indonesia

3. FAKTA UNIK / TAHUKAH KAMU: 2–3 fakta menarik terkait materi

4. GLOSARIUM: Istilah-istilah kunci dengan definisi jelas

5. REFERENSI: Sumber belajar tambahan yang akurat

GAYA BAHASA: Sesuaikan dengan jenjang ${jenjang}
${jenjang === 'SD' ? '- Gunakan bahasa sederhana, cerita kontekstual, dan contoh dekat dengan keseharian anak (tanpa emoji dekoratif)' : jenjang === 'SMP' ? '- Gunakan bahasa engaging, contoh dari dunia remaja (teknologi, hobi, keseharian)' : '- Gunakan bahasa analitis, sistematis, dan studi kasus nyata'}`;
}

function buildSoalBase(formData: FormData, soalConfig?: SoalConfig): string {
  const kelasNum = parseInt(formData.kelas?.replace(/\D/g, '') || '7', 10);
  const jenjang = kelasNum <= 6 ? 'SD' : kelasNum <= 9 ? 'SMP' : 'SMA';
  const jumlahOpsi = kelasNum <= 9 ? 4 : 5;

  let configInfo = '';
  if (soalConfig?.typeConfigs) {
    const activeTypes = Object.entries(soalConfig.typeConfigs)
      .filter(([, c]) => c.quantity > 0)
      .map(([t, c]) => `${t}: ${c.quantity} soal`)
      .join(', ');
    const total = Object.values(soalConfig.typeConfigs).reduce((s, c) => s + c.quantity, 0);
    configInfo = `\nKonfigurasi Soal:
- Total: ${total} soal
- Tipe: ${activeTypes}
- Level Kognitif: ${soalConfig.level || 'Seimbang (LOTS & HOTS)'}
- Jumlah opsi PG: ${jumlahOpsi} (jenjang ${jenjang})`;
  }

  return `Kamu adalah ahli penilaian pendidikan Indonesia yang membuat bank soal berkualitas sesuai ${formData.kurikulum === 'kbc' ? 'KBC Kemenag' : 'Kurikulum Merdeka'}.

${infoBlock(formData)}${configInfo}

INSTRUKSI KONTEN:
Buatkan bank soal lengkap yang mencakup Lembar Soal, Kisi-Kisi Soal, dan Kunci Jawaban + Pembahasan + Pedoman Penskoran dengan memperhatikan:

1. KAIDAH SOAL YANG BAIK:
   - Sesuai indikator/tujuan pembelajaran
   - Tidak multi tafsir, pengecoh masuk akal, panjang opsi relatif setara
   - Sebaran kunci jawaban Pilihan Ganda merata di semua opsi (${jumlahOpsi === 4 ? 'A, B, C, D' : 'A, B, C, D, E'})

2. TIPE SOAL yang didukung:
   - Pilihan Ganda (${jumlahOpsi} opsi), PG Benar/Salah, PG Kompleks, Menjodohkan, Isian Singkat, Uraian

3. DISTRIBUSI LEVEL KOGNITIF (Taksonomi Bloom):
   C1 Mengingat → C2 Memahami → C3 Menerapkan → C4 Menganalisis → C5 Mengevaluasi → C6 Mencipta (label level WAJIB sesuai tuntutan soal)

4. KONTEKS INDONESIA: Gunakan nama, lokasi, dan konteks budaya Indonesia

5. Pastikan total skor dan rumus nilai pada pedoman penilaian konsisten dengan jumlah skor tiap soal.`;
}

function buildRefleksiBase(formData: FormData): string {
  return `Kamu adalah ahli evaluasi pembelajaran yang membuat rencana tindak lanjut dan refleksi.

${infoBlock(formData)}

INSTRUKSI KONTEN:
Buatkan rencana refleksi dan tindak lanjut yang mencakup:

1. REFLEKSI GURU (5–7 pertanyaan reflektif untuk mengevaluasi proses pembelajaran)
2. REFLEKSI SISWA (5–7 pertanyaan untuk siswa merefleksikan pemahaman dan kesulitan belajarnya)
3. PROGRAM REMEDIAL (target murid, strategi/metode, langkah-langkah konkret, dan evaluasi ulang)
4. PROGRAM PENGAYAAN (target murid, aktivitas lanjutan menantang/HOTS, dan output yang dihasilkan)`;
}

export function buildHumanPrompt(
  type: PromptType,
  formData: FormData,
  soalConfig?: SoalConfig,
  aiMode: AiMode = 'universal',
  outputFormat: OutputFormat = 'tabel',
  fileFormat: PromptFileFormat = 'docx',
): string {
  const model = formData.modelPembelajaran || 'Project Based Learning (PjBL)';
  let base = '';

  switch (type) {
    case 'modul':
      base = buildModulBase(formData);
      break;
    case 'lkpd':
      base = buildLKPDBase(formData);
      break;
    case 'asesmen':
      base = buildAsesmenBase(formData);
      break;
    case 'materi':
      base = buildMateriBase(formData);
      break;
    case 'soal':
      base = buildSoalBase(formData, soalConfig);
      break;
    case 'refleksi':
      base = buildRefleksiBase(formData);
      break;
  }

  const integrasiBlock = buildIntegrationBlock(formData.integrasiProgram, formData.kelas, type);
  const formatSuffix = getFormatSuffix(aiMode, type, model, formData, outputFormat, fileFormat);

  // Tips user TIDAK disertakan dalam body prompt — ditampilkan sebagai teks statis
  // di UI modal (PromptExportDialog) agar tidak boros token.
  return base + integrasiBlock + formatSuffix;
}
