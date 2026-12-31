export type OutputFormat =
  | 'tabel'
  | 'minimalis'
  | 'per-pertemuan'
  | 'ringkasan'
  | 'panduan'
  | 'modular'
  | 'modern-editorial'
  | 'formal-km'
  | 'dual-mode';

export const OUTPUT_FORMAT_LABELS: Record<OutputFormat, string> = {
  tabel: 'Tabel Lengkap',
  minimalis: 'Minimalis Bersih',
  'per-pertemuan': 'Per Pertemuan',
  ringkasan: 'Ringkasan 1 Halaman',
  panduan: 'Panduan Mengajar',
  modular: 'Modular',
  'modern-editorial': 'Modern Editorial',
  'formal-km': 'Formal Kurikulum Merdeka',
  'dual-mode': 'Dual-Mode (Guru & Siswa)',
};

export const OUTPUT_FORMAT_DESCRIPTIONS: Record<OutputFormat, string> = {
  tabel: 'Format resmi, semua konten berada di dalam tabel',
  minimalis: 'Heading & bullet, lebih bersih dan mudah dibaca (tanpa tabel)',
  'per-pertemuan': 'Terpisah jelas tiap pertemuan (dengan page break)',
  ringkasan: 'Executive summary untuk administrasi/kepala sekolah',
  panduan: 'Checklist ringkas untuk dibawa ke kelas (Print-friendly)',
  modular: 'LKPD, Asesmen & Soal terpisah halaman',
  'modern-editorial': 'Kartu & grid 2 kolom bersih, aksen warna lembut',
  'formal-km': 'Tabel resmi administratif biru dongker, siap supervisi',
  'dual-mode': 'Pisah gaya Panduan Guru (padat) & Lembar Siswa (siap fotokopi)',
};
