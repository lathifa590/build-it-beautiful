import { describe, expect, it } from 'vitest';
import { DEFAULT_FORM_DATA } from './constants';
import type { FormData } from '@/types/modul';
import { OUTPUT_FORMAT_LABELS, type OutputFormat } from '@/types/export-format';
import {
  buildHumanPrompt,
  type AiMode,
  type PromptFileFormat,
} from './prompt-builder';

function makeForm(overrides?: Partial<FormData>): FormData {
  return {
    ...DEFAULT_FORM_DATA,
    namaPenyusun: 'Husnul',
    sekolah: 'SMA Negeri 3 Jogja',
    kepalaSekolah: 'Ahmad Shobiri',
    mataPelajaran: 'Bahasa Inggris',
    materi: 'Procedure text',
    kelas: 'Kelas X',
    fase: 'E',
    semester: '1 (Ganjil)',
    modelPembelajaran: 'Project Based Learning (PjBL)',
    tujuanPembelajaran: 'TP1: Mengidentifikasi struktur teks prosedur.',
    pertemuan: [
      { id: 'p1', nomorPertemuan: 1, durasi: '90 menit' },
      { id: 'p2', nomorPertemuan: 2, durasi: '45 menit' },
    ],
    ...overrides,
  };
}

describe('prompt-builder (Export Prompt AI dengan 9 Tampilan & DOCX/PDF)', () => {
  const allFormats = Object.keys(OUTPUT_FORMAT_LABELS) as OutputFormat[];
  const aiModes: AiMode[] = ['universal', 'claude', 'chatgpt', 'gemini'];

  it('menyertakan nama tampilan dokumen untuk semua 9 layout pada semua mode AI', () => {
    const form = makeForm();
    for (const fmt of allFormats) {
      for (const mode of aiModes) {
        const prompt = buildHumanPrompt('modul', form, undefined, mode, fmt, 'docx');
        expect(prompt).toContain(OUTPUT_FORMAT_LABELS[fmt]);
        expect(prompt).toContain('Bahasa Inggris');
        expect(prompt).toContain('Procedure text');
      }
    }
  });

  it('menghasilkan perintah eksplisit .docx, .pdf, dan keduanya untuk Claude, ChatGPT, dan Gemini', () => {
    const form = makeForm();
    const cases: Array<{ ff: PromptFileFormat; expected: string[] }> = [
      { ff: 'docx', expected: ['FILE MICROSOFT WORD (.docx)', '.docx'] },
      { ff: 'pdf', expected: ['FILE PDF (.pdf)', '.pdf'] },
      { ff: 'both', expected: ['DUA FILE SIAP UNDUH SEKALIGUS', '.docx', '.pdf'] },
    ];

    for (const mode of ['claude', 'chatgpt', 'gemini'] as AiMode[]) {
      for (const c of cases) {
        const prompt = buildHumanPrompt('modul', form, undefined, mode, 'formal-km', c.ff);
        for (const token of c.expected) {
          expect(prompt).toContain(token);
        }
        // Tidak lagi menyisipkan boilerplate kode python-docx panjang
        expect(prompt).not.toContain('from docx import Document');
      }
    }
  });

  it('layout Ringkasan 1 Halaman memakai struktur 1 halaman A4 padat (Navy & Deep Teal)', () => {
    const prompt = buildHumanPrompt('modul', makeForm(), undefined, 'gemini', 'ringkasan', 'pdf');
    expect(prompt).toContain('RINGKASAN 1 HALAMAN A4');
    expect(prompt).toContain('17% | 70% | 13%');
    expect(prompt).toContain('#1B365D');
    expect(prompt).toContain('#0F766E');
    expect(prompt).toContain('RPP_1_Halaman_Bahasa_Inggris_Procedure_text.pdf');
  });

  it('layout Panduan Mengajar memakai alur menit-per-menit tanpa tanda tangan Kepala Sekolah', () => {
    const prompt = buildHumanPrompt('modul', makeForm(), undefined, 'claude', 'panduan', 'docx');
    expect(prompt).toContain('PANDUAN MENGAJAR DI KELAS');
    expect(prompt).toContain('running time');
    expect(prompt).toContain('#166534');
    expect(prompt).toContain('JANGAN tampilkan blok tanda tangan Kepala Sekolah');
    expect(prompt).toContain('Panduan_Mengajar_Bahasa_Inggris_Procedure_text.docx');
  });

  it('layout Formal Kurikulum Merdeka memuat double border Navy dan font Cambria/Georgia', () => {
    const prompt = buildHumanPrompt('modul', makeForm(), undefined, 'chatgpt', 'formal-km', 'both');
    expect(prompt).toContain('Formal Kurikulum Merdeka');
    expect(prompt).toContain('double border #1B365D');
    expect(prompt).toContain('Cambria atau Georgia');
    expect(prompt).toContain('#EBF1F6');
  });

  it('layout Dual-Mode otomatis membedakan MODE GURU (Modul/Asesmen), LEMBAR SISWA (LKPD), dan gabungan pada Bank Soal', () => {
    const form = makeForm({ mataPelajaran: 'Bahasa Indonesia', materi: 'Teks Naratif' });

    const modulPrompt = buildHumanPrompt('modul', form, undefined, 'gemini', 'dual-mode', 'docx');
    expect(modulPrompt).toContain('MODE GURU');
    expect(modulPrompt).toContain('#1E293B');

    const lkpdPrompt = buildHumanPrompt('lkpd', form, undefined, 'gemini', 'dual-mode', 'docx');
    expect(lkpdPrompt).toContain('LEMBAR SISWA');
    expect(lkpdPrompt).toContain('#0369A1');
    expect(lkpdPrompt).toContain('strip identitas isian siswa');
    // Pastikan sisa instruksi JSON/HTML lama sudah bersih
    expect(lkpdPrompt).not.toContain('Di dalam JSON');
    expect(lkpdPrompt).not.toContain('HTML <table>');

    const soalPrompt = buildHumanPrompt('soal', form, undefined, 'claude', 'dual-mode', 'pdf');
    expect(soalPrompt).toContain('LEMBAR SISWA');
    expect(soalPrompt).toContain('MODE GURU');
    expect(soalPrompt).toContain('PAGE BREAK');
  });

  it('materi SD tidak lagi menyuruh banyak emoji', () => {
    const form = makeForm({ mataPelajaran: 'IPAS', kelas: 'Kelas IV', fase: 'B' });
    const prompt = buildHumanPrompt('materi', form, undefined, 'universal', 'modern-editorial', 'docx');
    expect(prompt).not.toContain('banyak emoji');
    expect(prompt).toContain('Modern Editorial');
  });
});
