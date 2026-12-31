import { describe, expect, it } from 'vitest';
import type { FormData, PertemuanResult } from '@/types/modul';
import {
  MAX_TP_PER_JP,
  buildAuditCorpus,
  computeAuditFingerprint,
  computeAuditVerdict,
  deduplicateAiAgainstLayer1,
  getJpMinutesForJenjang,
  parseAuditAiJson,
  runLayer1Audit,
  validateAiFindings,
} from './rpp-audit-rules';

function makeBaseFormData(overrides: Partial<FormData> = {}): FormData {
  return {
    kurikulum: 'merdeka',
    namaPenyusun: 'Ibu Sari',
    nipPenyusun: '198501012010012001',
    sekolah: 'SMPN 1 Nusantara',
    kepalaSekolah: 'Bapak Budi',
    nipKepalaSekolah: '197001011995011001',
    mataPelajaran: 'Bahasa Indonesia',
    materi: 'Teks Naratif',
    subMateri: 'Unsur Intrinsik Cerita Rakyat',
    fase: 'D',
    kelas: 'VII',
    semester: '1',
    pertemuan: [{ id: 'p1', nomorPertemuan: 1, durasi: '2 x 40 menit' }],
    aspekPengetahuanAwal: 'Sudah mengenal dongeng',
    aspekMinat: 'Suka cerita visual',
    aspekLatarBelakang: 'Beragam',
    aspekKebutuhanBelajar: 'Diskusi kelompok',
    materiPengetahuan: {
      faktual: 'Contoh cerita rakyat',
      konseptual: 'Unsur intrinsik',
      prosedural: 'Langkah menganalisis tokoh dan latar',
      metakognitif: 'Refleksi amanat',
    },
    kaitanKehidupan: 'Nilai moral dalam kehidupan sehari-hari',
    nilaiKarakter: ['Bernalar Kritis'],
    dimensiProfilLulusan: ['Penalaran Kritis', 'Kolaborasi'],
    capaianPembelajaran: 'Peserta didik mampu menganalisis informasi dan unsur intrinsik dalam teks naratif.',
    lintasDisiplinIlmu: {
      ppkn: 'Nilai toleransi',
      ips: 'Latar budaya daerah',
      matematika: '',
      bahasaIndonesia: 'Kaidah kebahasaan',
      seniBudaya: '',
      prakarya: '',
      penjaskes: '',
    },
    tujuanPembelajaran:
      'TP1: Peserta didik mampu mengidentifikasi tokoh dan latar dalam teks naratif.\nTP2: Peserta didik mampu menyimpulkan amanat cerita berdasarkan bukti tekstual.',
    modelPembelajaran: 'Discovery Learning',
    metodePembelajaran: ['Diskusi Kelompok', 'Tanya Jawab'],
    kemitraanPembelajaran: {
      guruBidangStudiLain: '',
      orangTua: '',
      tokohMasyarakat: '',
      instansiTerkait: '',
      duniaUsaha: '',
      perguruanTinggiLSM: '',
      mgmpKomunitasBelajar: '',
    },
    lingkunganPembelajaranDetail: {
      ruangFisik: 'Kelas berkelompok',
      ruangVirtual: '',
      budayaBelajar: 'Kolaboratif',
    },
    pemanfaatanDigitalDetail: {
      perencanaan: '',
      pelaksanaan: '',
      asesmen: '',
    },
    topikPancaCinta: [],
    materiIntegrasiKBC: '',
    kesiapanSiswa: '',
    karakteristikMateri: '',
    profilLulusan: [],
    lintasDisiplin: '',
    kemitraan: '',
    lingkunganBelajar: [],
    pemanfaatanDigital: '',
    ...overrides,
  };
}

function makeGoodPertemuan(): PertemuanResult {
  return {
    id: 'p1',
    nomor: 1,
    durasiMenit: 80,
    durasiLabel: '2 x 40 menit',
    pilihanDokumen: {
      modul: true,
      lkpd: true,
      asesmen: true,
      soal: true,
      materi: true,
      refleksi: true,
    },
    status: {
      modul: 'ok',
      lkpd: 'ok',
      asesmen: 'ok',
      soal: 'ok',
      materi: 'ok',
      refleksi: 'ok',
    },
    dokumen: {
      modul: {
        nomorPertemuan: 1,
        durasi: '80 menit',
        tahap_awal: {
          judul: 'Pendahuluan',
          prinsip_utama: 'Berkesadaran',
          durasi_total: '15 menit',
          kegiatan: [
            {
              sintaks: 'Orientasi & Apersepsi',
              durasi: '15 menit',
              prinsip: 'Berkesadaran',
              sub_kegiatan: [
                {
                  judul: 'Salam dan apersepsi cerita Danau Toba',
                  durasi: '15 menit',
                  aktivitas: ['Guru menyapa siswa dan mengajak mengingat cerita Danau Toba.'],
                },
              ],
            },
          ],
        },
        tahap_inti: {
          judul: 'Kegiatan Inti',
          prinsip_utama: 'Bermakna',
          durasi_total: '55 menit',
          fase_pembelajaran: [
            {
              nama: 'MEMAHAMI',
              prinsip: 'Bermakna',
              durasi: '20 menit',
              sintaks: [
                {
                  sintaks: 'Stimulasi',
                  durasi: '20 menit',
                  prinsip: 'Bermakna',
                  sub_kegiatan: [
                    {
                      judul: 'Membaca teks Danau Toba',
                      durasi: '20 menit',
                      aktivitas: ['Siswa membaca teks naratif Danau Toba secara berkelompok.'],
                    },
                  ],
                },
              ],
            },
            {
              nama: 'MENGAPLIKASI',
              prinsip: 'Menggembirakan',
              durasi: '25 menit',
              sintaks: [
                {
                  sintaks: 'Pengolahan Data',
                  durasi: '25 menit',
                  prinsip: 'Menggembirakan',
                  sub_kegiatan: [
                    {
                      judul: 'Mengisi tabel unsur intrinsik LKPD',
                      durasi: '25 menit',
                      aktivitas: ['Kelompok mengidentifikasi tokoh Toba, latar, dan amanat.'],
                    },
                  ],
                },
              ],
            },
            {
              nama: 'MEREFLEKSI',
              prinsip: 'Berkesadaran',
              durasi: '10 menit',
              sintaks: [
                {
                  sintaks: 'Menarik Kesimpulan',
                  durasi: '10 menit',
                  prinsip: 'Berkesadaran',
                  sub_kegiatan: [
                    {
                      judul: 'Presentasi singkat',
                      durasi: '10 menit',
                      aktivitas: ['Perwakilan kelompok mempresentasikan amanat cerita.'],
                    },
                  ],
                },
              ],
            },
          ],
          kegiatan: [],
        },
        tahap_penutup: {
          judul: 'Penutup',
          prinsip_utama: 'Berkesadaran',
          durasi_total: '10 menit',
          kegiatan: [
            {
              sintaks: 'Refleksi & Penutup',
              durasi: '10 menit',
              prinsip: 'Berkesadaran',
              sub_kegiatan: [
                {
                  judul: 'Refleksi dan doa',
                  durasi: '10 menit',
                  aktivitas: ['Guru dan siswa menyimpulkan pembelajaran lalu berdoa.'],
                },
              ],
            },
          ],
        },
      },
      lkpd: {
        judul_lkpd: 'LKPD Analisis Cerita Danau Toba',
        petunjuk_belajar: ['Baca teks dengan teliti'],
        informasi_pendukung: 'Teks naratif memiliki tokoh, alur, latar, dan amanat.',
        pertanyaan_pemantik: 'Apa pesan moral dari kisah Danau Toba?',
        masalah_kontekstual: 'Menemukan bukti tekstual amanat cerita.',
        aktivitas_utama: [
          {
            judul: 'Identifikasi Unsur Intrinsik',
            jenis: 'Diskusi Kelompok',
            teks_pendukung: 'Kisah Danau Toba bercerita tentang Toba yang melanggar janji.',
            instruksi: 'Lengkapi tabel unsur intrinsik.',
            pertanyaan_kunci: ['Siapa tokoh utama dalam cerita Danau Toba?'],
            format_jawaban: 'Tabel',
          },
        ],
        refleksi: {
          diri: ['Bagian mana yang paling mudah?'],
          sejawat: ['Bagaimana kerja sama kelompokmu?'],
        },
      },
      asesmen: {
        asesmen_awal: {
          deskripsi: 'Tanya jawab lisan',
          metode: 'Lisan',
          items: [{ pertanyaan: 'Pernahkah kalian membaca cerita rakyat?', tujuan: 'Cek pengetahuan awal' }],
        },
        asesmen_proses: {
          deskripsi: 'Observasi diskusi',
          metode: 'Observasi',
          aktivitas: [],
          rubrik: [
            {
              aspek: 'Ketepatan Analisis',
              sangat_baik: 'Tepat dan lengkap dengan bukti',
              baik: 'Tepat namun bukti kurang lengkap',
              cukup: 'Sebagian tepat',
              kurang: 'Belum tepat',
            },
          ],
          penilaian_diri: ['Saya aktif berdiskusi'],
          penilaian_sejawat: ['Teman saya berkontribusi'],
        },
        asesmen_akhir: {
          deskripsi: 'Tes uraian singkat',
          metode: 'Tes Tertulis',
          soal: [
            { no: 1, pertanyaan: 'Sebutkan tokoh utama cerita Danau Toba!', kunci_jawaban: 'Toba', skor: 50 },
            { no: 2, pertanyaan: 'Jelaskan amanat cerita tersebut!', kunci_jawaban: 'Menepati janji', skor: 50 },
          ],
          rubrik: [],
          pedoman_penskoran: {
            skor_total: 100,
            rumus_nilai: '(Skor Perolehan / 100) × 100',
          },
        },
      },
      soal: {
        judul_latihan: 'Latihan Teks Naratif',
        stimulus: 'Kisah Danau Toba...',
        daftar_soal: [
          { no: 1, tipe: 'Pilihan Ganda', pertanyaan: 'Q1', opsi: ['A. a', 'B. b', 'C. c', 'D. d'], kunci: 'A', pembahasan: 'P1', skor: 10 },
          { no: 2, tipe: 'Pilihan Ganda', pertanyaan: 'Q2', opsi: ['A. a', 'B. b', 'C. c', 'D. d'], kunci: 'B', pembahasan: 'P2', skor: 10 },
          { no: 3, tipe: 'Pilihan Ganda', pertanyaan: 'Q3', opsi: ['A. a', 'B. b', 'C. c', 'D. d'], kunci: 'C', pembahasan: 'P3', skor: 10 },
          { no: 4, tipe: 'Pilihan Ganda', pertanyaan: 'Q4', opsi: ['A. a', 'B. b', 'C. c', 'D. d'], kunci: 'D', pembahasan: 'P4', skor: 10 },
          { no: 5, tipe: 'Pilihan Ganda', pertanyaan: 'Q5', opsi: ['A. a', 'B. b', 'C. c', 'D. d'], kunci: 'A', pembahasan: 'P5', skor: 10 },
          { no: 6, tipe: 'Pilihan Ganda', pertanyaan: 'Q6', opsi: ['A. a', 'B. b', 'C. c', 'D. d'], kunci: 'B', pembahasan: 'P6', skor: 10 },
          { no: 7, tipe: 'Pilihan Ganda', pertanyaan: 'Q7', opsi: ['A. a', 'B. b', 'C. c', 'D. d'], kunci: 'C', pembahasan: 'P7', skor: 10 },
          { no: 8, tipe: 'Pilihan Ganda', pertanyaan: 'Q8', opsi: ['A. a', 'B. b', 'C. c', 'D. d'], kunci: 'D', pembahasan: 'P8', skor: 10 },
        ],
        pedoman_penilaian: {
          skor_maksimal: 80,
          rumus: '(Skor Perolehan / 80) × 100',
        },
      },
      materi: {
        judul_materi: 'Mengenal Teks Naratif',
        pendahuluan: 'Teks naratif adalah teks yang menceritakan rangkaian peristiwa.',
        isi_materi: [
          {
            sub_judul: 'Unsur Intrinsik',
            poin_utama: 'Tokoh, alur, latar, dan amanat.',
            penjelasan_detail: 'Unsur intrinsik membangun cerita dari dalam.',
            contoh_konkret: 'Pada cerita Danau Toba, tokoh utamanya adalah Toba.',
          },
        ],
        fakta_unik: 'Danau Toba adalah danau vulkanik terbesar di Indonesia.',
        glosarium: [{ istilah: 'Amanat', definisi: 'Pesan moral cerita' }],
        referensi: ['Kemendikbudristek (2021). Bahasa Indonesia Kelas VII.'],
      },
      refleksi: {
        refleksi_guru: ['Apakah alokasi waktu sudah efektif?'],
        refleksi_siswa: ['Apa hal baru yang kamu pelajari hari ini?'],
        remedial: 'Pendampingan membaca ulang teks pendek.',
        pengayaan: 'Menulis ringkasan cerita rakyat daerah sendiri.',
      },
    },
  };
}

describe('rpp-audit-rules (Lapis 1 & Validator)', () => {
  it('memakai konstanta MAX_TP_PER_JP = 2 dan durasi JP sesuai jenjang', () => {
    expect(MAX_TP_PER_JP).toBe(2);
    expect(getJpMinutesForJenjang('A')).toBe(35);
    expect(getJpMinutesForJenjang('D')).toBe(40);
    expect(getJpMinutesForJenjang('E')).toBe(45);
    expect(getJpMinutesForJenjang('D', 'VII', 50)).toBe(50);
  });

  it('RPP yang sudah baik tidak menghasilkan temuan kritis maupun penting', () => {
    const formData = makeBaseFormData();
    const pertemuan = makeGoodPertemuan();
    const findings = runLayer1Audit({
      pertemuan,
      formData,
      modulPreface: { pemahaman_bermakna: 'Cerita rakyat mewariskan nilai kehidupan.' },
    });

    const blocking = findings.filter((f) => f.severity === 'kritis' || f.severity === 'penting');
    expect(blocking).toHaveLength(0);

    // Status verdict: belum siap dipakai sebelum Lapis 2 selesai
    expect(
      computeAuditVerdict({ layer1Done: true, layer2Status: 'idle', findings }),
    ).toBe('baru_dicek_sebagian');
    expect(
      computeAuditVerdict({ layer1Done: true, layer2Status: 'error', findings }),
    ).toBe('baru_dicek_sebagian');
    expect(
      computeAuditVerdict({ layer1Done: true, layer2Status: 'done', droppedAiCount: 0, findings }),
    ).toBe('siap_dipakai');
    // Jika JSON AI terpotong (layer2Truncated: true), TIDAK boleh menjadi "siap_dipakai"
    expect(
      computeAuditVerdict({ layer1Done: true, layer2Status: 'done', layer2Truncated: true, droppedAiCount: 0, findings }),
    ).toBe('baru_dicek_sebagian');
    // Jika ada temuan AI yang dibuang validator (droppedAiCount > 0), TIDAK boleh menjadi "siap_dipakai"
    expect(
      computeAuditVerdict({ layer1Done: true, layer2Status: 'done', droppedAiCount: 1, findings }),
    ).toBe('baru_dicek_sebagian');
  });

  it('mendeteksi RPP bermasalah: 8 TP untuk 45 menit, total menit tidak pas, kunci PG timpang (saran), skor tidak konsisten', () => {
    const eightTp = Array.from({ length: 8 }, (_, i) => `TP${i + 1}: Mampu melakukan kompetensi ${i + 1}.`).join('\n');
    const formData = makeBaseFormData({
      fase: 'E',
      kelas: 'X',
      tujuanPembelajaran: eightTp,
    });

    const badPertemuan = makeGoodPertemuan();
    badPertemuan.durasiMenit = 45; // tapi langkah modul totalnya masih 80 menit!
    // Kunci PG timpang pada 8 soal 4 opsi (semua A kecuali 1 B; C & D tidak pernah dipakai)
    badPertemuan.dokumen.soal!.daftar_soal = badPertemuan.dokumen.soal!.daftar_soal.map((s, idx) => ({
      ...s,
      kunci: idx === 0 ? 'B' : 'A',
    }));
    // Skor asesmen tidak cocok (soal total 100, pedoman tertulis 80, rumus / 50)
    badPertemuan.dokumen.asesmen!.asesmen_akhir.pedoman_penskoran = {
      skor_total: 80,
      rumus_nilai: '(Skor Perolehan / 50) × 100',
    };

    const findings = runLayer1Audit({
      pertemuan: badPertemuan,
      formData,
      modulPreface: { pemahaman_bermakna: 'Ada pemahaman bermakna.' },
    });

    const byCode = (code: string) => findings.find((f) => f.ruleCode === code);

    // 1. Total menit tidak pas
    expect(byCode('L1_DURATION_MISMATCH')?.severity).toBe('kritis');
    // 2. 8 TP untuk 45 menit (1 JP -> maks 2 TP -> 8 TP adalah 4x -> kritis)
    expect(byCode('L1_TP_OVERLOAD')?.severity).toBe('kritis');
    // 3. Sebaran kunci PG timpang -> status 'saran' (sesuai revisi user #4)
    expect(byCode('L1_PG_KEY_IMBALANCE')?.severity).toBe('saran');
    // 4. Skor & rumus tidak konsisten
    expect(byCode('L1_ASESMEN_SCORE_MISMATCH')?.severity).toBe('kritis');
    expect(byCode('L1_ASESMEN_FORMULA_MISMATCH')?.severity).toBe('penting');

    expect(
      computeAuditVerdict({ layer1Done: true, layer2Status: 'idle', findings }),
    ).toBe('perlu_revisi');
  });

  it('tidak mengecek sebaran kunci PG jika jumlah soal kurang dari 2x jumlah opsi', () => {
    const formData = makeBaseFormData();
    const pertemuan = makeGoodPertemuan();
    // 4 opsi, tapi hanya 5 soal (< 8 soal) dan semuanya A -> tidak boleh di-flag
    pertemuan.dokumen.soal!.daftar_soal = pertemuan.dokumen.soal!.daftar_soal.slice(0, 5).map((s) => ({
      ...s,
      kunci: 'A',
    }));
    pertemuan.dokumen.soal!.pedoman_penilaian.skor_maksimal = 50;
    pertemuan.dokumen.soal!.pedoman_penilaian.rumus = '(Skor / 50) x 100';

    const findings = runLayer1Audit({
      pertemuan,
      formData,
      modulPreface: { pemahaman_bermakna: 'Ada.' },
    });

    expect(findings.find((f) => f.ruleCode === 'L1_PG_KEY_IMBALANCE')).toBeUndefined();
  });

  it('fingerprint berubah saat dokumen diedit (deteksi hasil audit usang)', () => {
    const formData = makeBaseFormData();
    const pertemuan = makeGoodPertemuan();
    const fp1 = computeAuditFingerprint({ pertemuan, formData });

    const edited = structuredClone(pertemuan);
    edited.dokumen.lkpd!.judul_lkpd = 'LKPD Revisi Baru';
    const fp2 = computeAuditFingerprint({ pertemuan: edited, formData });

    expect(fp1).not.toBe(fp2);
  });

  it('validateAiFindings membuang temuan dengan kutipan palsu dan meloloskan kutipan asli + lintas dokumen', () => {
    const formData = makeBaseFormData();
    const pertemuan = makeGoodPertemuan();
    const corpus = buildAuditCorpus({
      pertemuan,
      formData,
      modulPreface: { pemahaman_bermakna: 'Nilai moral penting.' },
    });

    const rawAiItems = [
      // Valid: kutipan ada di dokumen + lintas dokumen (bukti ganda)
      {
        severity: 'penting',
        status: 'salah',
        bagian: 'Modul & LKPD',
        kutipan: 'Kisah Danau Toba bercerita tentang Toba yang melanggar janji.',
        masalah: 'Judul teks konsisten namun perlu penegasan sumber.',
        saran: 'Cantumkan sumber cerita rakyat.',
        bukti: [
          { bagian: 'Modul — Pendahuluan', kutipan: 'Salam dan apersepsi cerita Danau Toba', targetTab: 'modul' },
          { bagian: 'LKPD — Aktivitas Utama', kutipan: 'Siapa tokoh utama dalam cerita Danau Toba?', targetTab: 'lkpd' },
        ],
      },
      // Valid: bagian hilang boleh punya kutipan kosong dengan penanda terstruktur unsur_hilang: true & bagian dikenal
      {
        severity: 'saran',
        status: 'perlu_dicek',
        bagian: 'Modul — Lintas Disiplin',
        kutipan: '',
        unsur_hilang: true,
        masalah: 'Integrasi PPKn belum tampak di langkah kegiatan.',
        saran: 'Tambahkan refleksi nilai toleransi pada kegiatan inti.',
      },
      // INVALID: kutipan mengarang (tidak ada di dokumen) -> harus dibuang!
      {
        severity: 'kritis',
        status: 'salah',
        bagian: 'LKPD',
        kutipan: 'Malin Kundang dikutuk menjadi batu di pantai Padang.',
        masalah: 'Teks tidak cocok.',
        saran: 'Ganti teks.',
      },
    ];

    const { findings, droppedCount } = validateAiFindings(rawAiItems, corpus);
    expect(droppedCount).toBe(1);
    expect(findings).toHaveLength(2);
    expect(findings[0].bukti).toHaveLength(2);
    expect(findings[0].targets?.map((t) => t.tab)).toEqual(expect.arrayContaining(['modul', 'lkpd']));
    expect(findings[1].kutipan).toBe('');
  });

  it('parseAuditAiJson mampu memulihkan temuan utuh dari JSON AI yang terpotong', () => {
    const truncated = `{
      "findings": [
        {
          "severity": "kritis",
          "status": "salah",
          "bagian": "LKPD",
          "kutipan": "Danau Toba",
          "masalah": "Judul tidak sinkron",
          "saran": "Samakan judul"
        },
        {
          "severity": "penting",
          "status": "perlu_dicek",
          "bagian": "Soal",
          "kutipan": "terpotong di sini...`;

    const parsed = parseAuditAiJson(truncated);
    expect(parsed.wasTruncated).toBe(true);
    expect(parsed.items).toHaveLength(1);
  });

  it('mendeteksi penyebutan Fase/Kelas/jenjang yang tidak sama dengan data form (severity penting, status perlu_dicek)', () => {
    const formData = makeBaseFormData({
      mataPelajaran: 'Bahasa Inggris',
      fase: 'E',
      kelas: 'X',
      aspekMinat: 'Murid fase A sangat menyukai aktivitas seperti menggambar dan mewarnai.',
    });
    const pertemuan = makeGoodPertemuan();
    pertemuan.dokumen.lkpd!.informasi_pendukung = 'Materi ini dirancang untuk murid tingkat SD kelas V.';

    const findings = runLayer1Audit({
      pertemuan,
      formData,
      modulPreface: { pemahaman_bermakna: 'Teks naratif melatih literasi.' },
    });

    const jenjangFindings = findings.filter((f) => f.ruleCode === 'L1_JENJANG_MISMATCH');
    expect(jenjangFindings.length).toBeGreaterThanOrEqual(2);

    const identifikasiHit = jenjangFindings.find((f) => f.bagian.includes('Identifikasi Murid'));
    expect(identifikasiHit).toBeDefined();
    expect(identifikasiHit?.severity).toBe('penting');
    expect(identifikasiHit?.status).toBe('perlu_dicek');
    expect(identifikasiHit?.kutipan).toContain('Murid fase A');

    const lkpdHit = jenjangFindings.find((f) => f.bagian === 'LKPD');
    expect(lkpdHit).toBeDefined();
    expect(lkpdHit?.severity).toBe('penting');
    expect(lkpdHit?.status).toBe('perlu_dicek');
  });

  it('tidak menandai penyebutan Fase/Kelas/jenjang yang sesuai dengan data form', () => {
    const formData = makeBaseFormData({
      mataPelajaran: 'Bahasa Inggris',
      fase: 'E',
      kelas: 'X',
      aspekMinat: 'Murid fase E kelas X tingkat SMA sangat menyukai konten media digital.',
    });
    const pertemuan = makeGoodPertemuan();
    // Pastikan tidak ada penyebutan jenjang lain di dokumen contoh
    pertemuan.dokumen.materi!.referensi = ['Kemendikbudristek (2021). Bahasa Inggris Kelas X.'];

    const findings = runLayer1Audit({
      pertemuan,
      formData,
      modulPreface: { pemahaman_bermakna: 'Pemahaman bermakna.' },
    });

    expect(findings.filter((f) => f.ruleCode === 'L1_JENJANG_MISMATCH')).toHaveLength(0);
  });

  it('tidak memicu positif palsu pada nama sekolah yang mengandung SD/SMA atau kata fase pada sintaks model pembelajaran', () => {
    const formData = makeBaseFormData({
      mataPelajaran: 'Bahasa Inggris',
      fase: 'E',
      kelas: 'X',
      sekolah: 'Sekolah Terpadu SD-SMP-SMA Harapan Bangsa',
      aspekMinat: 'Murid di Sekolah Terpadu SD-SMP-SMA Harapan Bangsa suka proyek digital.',
      kemitraanPembelajaran: {
        ...makeBaseFormData().kemitraanPembelajaran,
        instansiTerkait: 'Perpustakaan Sekolah Terpadu SD-SMP-SMA Harapan Bangsa dan sekolah SD Negeri tetangga untuk observasi.',
      },
    });
    const pertemuan = makeGoodPertemuan();
    pertemuan.dokumen.materi!.referensi = ['Kemendikbudristek (2021). Bahasa Inggris Kelas X.'];
    // Sintaks model pembelajaran memakai kata "Fase A: Orientasi..." / "Sintaks Fase B" / "Fase 1"
    const modulDetail = pertemuan.dokumen.modul as import('@/types/modul').PertemuanDataDetail;
    modulDetail.tahap_awal.kegiatan[0].sintaks = 'Fase A: Orientasi Masalah dan Apersepsi';
    modulDetail.tahap_awal.kegiatan[0].sub_kegiatan[0].aktivitas = [
      'Pada tahap Sintaks Fase B, murid mengamati fenomena awal.',
      'Fase 1: Orientasi peserta didik pada masalah kontekstual.',
      'Fase C - Pengumpulan Data dilakukan secara berkelompok.',
    ];

    const findings = runLayer1Audit({
      pertemuan,
      formData,
      modulPreface: { pemahaman_bermakna: 'Pemahaman bermakna untuk Kelas X.' },
    });

    expect(findings.filter((f) => f.ruleCode === 'L1_JENJANG_MISMATCH')).toHaveLength(0);
  });

  it('deduplicateAiAgainstLayer1 menyaring temuan AI yang sama dengan temuan Lapis 1 dan menjaga temuan unik AI', () => {
    const l1: import('./rpp-audit-rules').AuditFinding[] = [
      {
        id: 'l1-1',
        source: 'kode',
        ruleCode: 'L1_DURATION_MISMATCH',
        severity: 'kritis',
        status: 'salah',
        bagian: 'Modul — Langkah Pembelajaran',
        kutipan: 'Pendahuluan 15 mnt + Inti 55 mnt + Penutup 10 mnt = 80 menit (alokasi 45 menit)',
        masalah: 'Total durasi langkah pembelajaran (80 menit) tidak cocok dengan alokasi waktu (45 menit).',
        saran: 'Sesuaikan durasi.',
        targets: [{ tab: 'modul' }],
      },
      {
        id: 'l1-2',
        source: 'kode',
        ruleCode: 'L1_JENJANG_MISMATCH',
        severity: 'penting',
        status: 'perlu_dicek',
        bagian: 'Modul — Identifikasi Murid',
        kutipan: 'Murid fase A sangat menyukai menggambar.',
        masalah: 'Ditemukan penyebutan "fase A" yang berbeda dengan data form (Kelas X / Fase E).',
        saran: 'Sesuaikan jenjang.',
        targets: [{ tab: 'modul' }],
      },
    ];

    const ai: import('./rpp-audit-rules').AuditFinding[] = [
      // Duplikat durasi L1 -> harus disaring
      {
        id: 'ai-1',
        source: 'ai',
        severity: 'kritis',
        status: 'salah',
        bagian: 'Modul — Langkah Pembelajaran',
        kutipan: '80 menit',
        masalah: 'Total durasi langkah pembelajaran tidak cocok dengan alokasi waktu 45 menit.',
        saran: 'Kurangi menit.',
        targets: [{ tab: 'modul' }],
      },
      // Duplikat jenjang L1 di tab modul -> harus disaring
      {
        id: 'ai-2',
        source: 'ai',
        severity: 'penting',
        status: 'perlu_dicek',
        bagian: 'Modul — Identifikasi Murid',
        kutipan: 'Murid fase A sangat menyukai menggambar.',
        masalah: 'Penyebutan fase A tidak sesuai dengan Kelas X Fase E.',
        saran: 'Ganti ke Fase E.',
        targets: [{ tab: 'modul' }],
      },
      // Unik AI: judul teks tidak cocok -> HARUS LOLOS
      {
        id: 'ai-3',
        source: 'ai',
        severity: 'kritis',
        status: 'salah',
        bagian: 'Modul & LKPD',
        kutipan: 'Malin Kundang',
        masalah: 'Modul membahas Danau Toba tetapi LKPD membahas Malin Kundang.',
        saran: 'Samakan judul teks bacaan.',
        targets: [{ tab: 'lkpd' }],
      },
    ];

    const deduped = deduplicateAiAgainstLayer1(l1, ai);
    expect(deduped).toHaveLength(1);
    expect(deduped[0].id).toBe('ai-3');
  });

  it('validateAiFindings membuang bukti tambahan yang tidak cocok secara satuan dan menolak kutipan kosong untuk tuduhan non-hilang', () => {
    const formData = makeBaseFormData();
    const pertemuan = makeGoodPertemuan();
    const corpus = buildAuditCorpus({
      pertemuan,
      formData,
      modulPreface: { pemahaman_bermakna: 'Nilai moral penting.' },
    });

    const { findings, droppedCount } = validateAiFindings(
      [
        // Kutipan utama valid, 1 bukti valid, 1 bukti palsu -> temuan TETAP LOLOS, hanya bukti palsu yang dibuang
        {
          severity: 'penting',
          status: 'salah',
          bagian: 'Modul & LKPD',
          kutipan: 'Kisah Danau Toba bercerita tentang Toba yang melanggar janji.',
          masalah: 'Perlu penegasan sumber.',
          saran: 'Tambahkan sumber.',
          bukti: [
            { bagian: 'Modul', kutipan: 'Salam dan apersepsi cerita Danau Toba', targetTab: 'modul' },
            { bagian: 'LKPD', kutipan: 'Kalimat palsu yang tidak ada di dokumen', targetTab: 'lkpd' },
          ],
        },
        // Kutipan kosong tanpa unsur_hilang: true -> HARUS DIBUANG
        {
          severity: 'kritis',
          status: 'salah',
          bagian: 'Materi',
          kutipan: '',
          masalah: 'Terdapat kesalahan ejaan fatal pada paragraf kedua.',
          saran: 'Perbaiki ejaan.',
        },
        // Kutipan kosong dengan unsur_hilang: true tetapi nama bagian tidak dikenal -> HARUS DIBUANG
        {
          severity: 'penting',
          status: 'salah',
          bagian: 'Lampiran Rahasia XYZ',
          kutipan: '',
          unsur_hilang: true,
          masalah: 'Lampiran rahasia tidak ada.',
          saran: 'Tambahkan lampiran.',
        },
      ],
      corpus,
    );

    expect(droppedCount).toBe(2);
    expect(findings).toHaveLength(1);
    expect(findings[0].bukti).toHaveLength(1);
    expect(findings[0].bukti?.[0].bagian).toBe('Modul');
  });
});
