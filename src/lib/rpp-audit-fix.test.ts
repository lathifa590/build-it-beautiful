import { describe, expect, it } from 'vitest';
import { DEFAULT_FORM_DATA } from './constants';
import type { FormData, PertemuanResult } from '@/types/modul';
import type { AuditFinding } from './rpp-audit-rules';
import {
  buildBatchFixInstruction,
  buildChatReviseSectionsPayload,
  extractTargetSectionsForFindings,
  parseFixPatchesFromResponse,
  stripBase64Deep,
} from './rpp-audit-fix';

function makeForm(): FormData {
  return {
    ...DEFAULT_FORM_DATA,
    mataPelajaran: 'Bahasa Indonesia',
    materi: 'Teks Naratif',
    fase: 'D',
    kelas: 'Kelas VII',
    tujuanPembelajaran: 'TP1: Mengidentifikasi tokoh dan latar.',
    aspekMinat: 'Murid fase A suka menggambar.',
  };
}

function makePertemuan(): PertemuanResult {
  return {
    id: 'p1',
    nomor: 1,
    durasiMenit: 80,
    pilihanDokumen: { modul: true, lkpd: true, asesmen: true, soal: true, materi: false, refleksi: false },
    status: { modul: 'ok', lkpd: 'ok', asesmen: 'ok', soal: 'ok' },
    dokumen: {
      lkpd: {
        judul_lkpd: 'LKPD Malin Kundang',
        petunjuk_belajar: ['Baca teks'],
        informasi_pendukung: 'Info',
        pertanyaan_pemantik: 'Pemantik',
        masalah_kontekstual: 'Masalah',
        aktivitas_utama: [
          {
            judul: 'Aktivitas 1',
            jenis: 'Diskusi',
            instruksi: 'Diskusikan Malin Kundang',
            pertanyaan_kunci: ['Siapa Malin Kundang?'],
            format_jawaban: 'Tabel',
            image: 'data:image/png;base64,ABC123',
          },
        ],
        refleksi: { diri: [], sejawat: [] },
      },
      asesmen: {
        asesmen_awal: { deskripsi: '', metode: '', items: [] },
        asesmen_proses: { deskripsi: '', metode: '', aktivitas: [], rubrik: [], penilaian_diri: [], penilaian_sejawat: [] },
        asesmen_akhir: {
          deskripsi: '',
          metode: '',
          soal: [{ no: 1, pertanyaan: 'Q1', kunci_jawaban: 'A1', skor: 50 }],
          rubrik: [],
          pedoman_penskoran: { skor_total: 100, rumus_nilai: '(Skor / 100) x 100' },
        },
      },
    },
  };
}

describe('rpp-audit-fix (Tahap 3: Perbaiki & Perbaiki yang dipilih)', () => {
  it('hanya mengekstrak seksi terkait untuk temuan terpilih (termasuk lintas dokumen & form)', () => {
    const form = makeForm();
    const pertemuan = makePertemuan();
    const findings: AuditFinding[] = [
      {
        id: 'f1',
        source: 'ai',
        severity: 'kritis',
        status: 'salah',
        bagian: 'LKPD — Judul & Aktivitas Utama',
        kutipan: 'LKPD Malin Kundang',
        masalah: 'Judul LKPD tidak cocok dengan Danau Toba.',
        saran: 'Ubah ke Danau Toba.',
        targets: [{ tab: 'lkpd' }],
      },
      {
        id: 'f2',
        source: 'kode',
        ruleCode: 'L1_ASESMEN_SCORE_MISMATCH',
        severity: 'kritis',
        status: 'salah',
        bagian: 'Asesmen — Asesmen Akhir (Pedoman Penskoran)',
        kutipan: 'Skor total tertulis: 100, jumlah skor tiap soal: 50',
        masalah: 'Total skor tidak cocok.',
        saran: 'Samakan skor total menjadi 50.',
        targets: [{ tab: 'asesmen' }],
      },
      {
        id: 'f3',
        source: 'kode',
        ruleCode: 'L1_JENJANG_MISMATCH',
        severity: 'penting',
        status: 'perlu_dicek',
        bagian: 'Modul — Identifikasi Murid',
        kutipan: 'Murid fase A suka menggambar.',
        masalah: 'Penyebutan fase A pada Kelas VII Fase D.',
        saran: 'Sesuaikan ke Fase D.',
        targets: [{ tab: 'modul' }],
      },
    ];

    const sections = extractTargetSectionsForFindings(findings, pertemuan, form);
    const keys = sections.map((s) => s.key);
    expect(keys).toContain('lkpd::judul_lkpd');
    expect(keys).toContain('lkpd::aktivitas_utama');
    expect(keys).toContain('asesmen::asesmen_akhir.pedoman_penskoran');
    expect(keys).toContain('form::aspekMinat');
    // Tidak mengirim tab yang tidak terkait (materi/refleksi/soal)
    expect(keys.some((k) => k.startsWith('materi::') || k.startsWith('refleksi::'))).toBe(false);

    const instruction = buildBatchFixInstruction(findings, pertemuan, form);
    expect(instruction).toContain('LKPD Malin Kundang');
    expect(instruction).toContain('Samakan skor total menjadi 50.');
  });

  it('parseFixPatchesFromResponse memulihkan gambar base64, menolak key asing & tipe tidak kompatibel', () => {
    const form = makeForm();
    const pertemuan = makePertemuan();
    const sections = extractTargetSectionsForFindings(
      [
        {
          id: 'f1',
          source: 'ai',
          severity: 'kritis',
          status: 'salah',
          bagian: 'LKPD',
          kutipan: 'LKPD Malin Kundang',
          masalah: 'Salah teks',
          saran: 'Ganti ke Danau Toba',
          targets: [{ tab: 'lkpd' }],
        },
      ],
      pertemuan,
      form,
    );

    const stripped = stripBase64Deep(sections.find((s) => s.key === 'lkpd::aktivitas_utama')?.value) as any[];
    expect(stripped[0].image).toBe('[gambar-terlampir]');

    const patches = parseFixPatchesFromResponse(
      {
        'lkpd::judul_lkpd': 'LKPD Legenda Danau Toba',
        'lkpd::aktivitas_utama': [{ ...stripped[0], instruksi: 'Diskusikan Danau Toba' }],
        // Key asing yang tidak diminta -> harus diabaikan!
        'modul::tahap_awal': { hacked: true },
      },
      sections,
    );

    expect(patches).toHaveLength(2);
    const aktPatch = patches.find((p) => p.key === 'lkpd::aktivitas_utama');
    expect((aktPatch?.newValue as any[])[0].image).toBe('data:image/png;base64,ABC123');
    expect((aktPatch?.newValue as any[])[0].instruksi).toBe('Diskusikan Danau Toba');
  });

  it('parseFixPatchesFromResponse tetap mencocokkan key tanpa prefiks tab:: (mis. asesmen_akhir.soal)', () => {
    const form = makeForm();
    const pertemuan = makePertemuan();
    const sections = extractTargetSectionsForFindings(
      [
        {
          id: 'f-asesmen',
          source: 'ai',
          severity: 'penting',
          status: 'salah',
          bagian: 'Asesmen — Asesmen Akhir',
          kutipan: '',
          masalah: 'TP3 belum diukur di asesmen akhir.',
          saran: 'Tambahkan soal baru.',
          targets: [{ tab: 'asesmen' }],
        },
      ],
      pertemuan,
      form,
    );

    const patches = parseFixPatchesFromResponse(
      {
        'asesmen_akhir.soal': [
          { no: 1, pertanyaan: 'Q1', kunci_jawaban: 'A1', skor: 50 },
          { no: 2, pertanyaan: 'Q2 baru untuk TP3', kunci_jawaban: 'A2', skor: 50 },
        ],
      },
      sections,
    );

    expect(patches).toHaveLength(1);
    expect(patches[0].key).toBe('asesmen::asesmen_akhir.soal');
    expect(patches[0].tab).toBe('asesmen');
    expect((patches[0].newValue as any[]).length).toBe(2);
  });

  it('buildChatReviseSectionsPayload menghasilkan object ber-key asli (bukan array)', () => {
    const form = makeForm();
    const pertemuan = makePertemuan();
    const sections = extractTargetSectionsForFindings(
      [
        {
          id: 'f1',
          source: 'ai',
          severity: 'kritis',
          status: 'salah',
          bagian: 'LKPD',
          kutipan: 'LKPD Malin Kundang',
          masalah: 'Salah teks',
          saran: 'Ganti ke Danau Toba',
          targets: [{ tab: 'lkpd' }],
        },
      ],
      pertemuan,
      form,
    );

    const payload = buildChatReviseSectionsPayload(sections);
    expect(Array.isArray(payload)).toBe(false);
    expect(Object.keys(payload)).toContain('lkpd::judul_lkpd');
    expect(Object.keys(payload)).toContain('lkpd::aktivitas_utama');
    expect(Object.keys(payload)).not.toContain('0');
    expect((payload['lkpd::aktivitas_utama'].value as any[])[0].image).toBe('[gambar-terlampir]');
  });
});
