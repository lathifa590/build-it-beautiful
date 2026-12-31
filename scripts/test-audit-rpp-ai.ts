/**
 * Skrip uji lokal Lapis 2 (Audit Mendalam AI) menggunakan AI Gemini sungguhan.
 * 100% parity dengan Edge Function `generate-content` (type: 'audit-rpp'):
 * - GEMINI_MODEL_CHAIN, temperature: 0.2, maxOutputTokens: 8192,
 *   thinkingLevel: 'LOW', responseMimeType: 'application/json',
 *   suffix JSON murni yang sama, plus validator kutipan & deduplikasi Lapis 1.
 *
 * Menguji 4 skenario x 3 run = 12 panggilan AI nyata:
 *   (a) RPP dengan judul teks tidak cocok lintas dokumen (buatan)
 *   (b) TP yang tidak pernah dinilai di Asesmen maupun Soal (buatan)
 *   (c) RPP yang sudah baik (buatan)
 *   (d) RPP asli hasil aplikasi (Bahasa Indonesia Kelas VII — Teks Naratif)
 */

import fs from 'node:fs';
import path from 'node:path';
import {
  buildAuditRppPrompts,
  recoverTruncatedAuditFindings,
} from '../supabase/functions/generate-content/audit-rpp-prompt.ts';
import {
  GEMINI_MODEL_CHAIN,
  withModelThinkingConfig,
} from '../supabase/functions/_shared/gemini-models.ts';
import {
  buildAuditCorpus,
  computeAuditVerdict,
  deduplicateAiAgainstLayer1,
  runLayer1Audit,
  validateAiFindings,
  verifyQuoteExistsInCorpus,
} from '../src/lib/rpp-audit-rules.ts';
import type { FormData, PertemuanResult } from '../src/types/modul.ts';

function loadApiKey(): string {
  if (process.env.GEMINI_API_KEY?.trim()) return process.env.GEMINI_API_KEY.trim();
  for (const fname of ['.env.local', '.env']) {
    const p = path.resolve(process.cwd(), fname);
    if (!fs.existsSync(p)) continue;
    const text = fs.readFileSync(p, 'utf8');
    const m = text.match(/^GEMINI_API_KEY\s*=\s*(.+)$/m);
    if (m && m[1].trim()) return m[1].trim().replace(/^["']|["']$/g, '');
  }
  return '';
}

function makeBaseForm(overrides: Partial<FormData> = {}): FormData {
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
    kelas: 'Kelas VII',
    semester: '1 (Ganjil)',
    pertemuan: [{ id: 'p1', nomorPertemuan: 1, durasi: '80' }],
    aspekPengetahuanAwal: 'Murid Kelas VII (Fase D) sudah mengenal cerita rakyat dari jenjang sebelumnya.',
    aspekMinat: 'Murid Kelas VII (Fase D) menyukai cerita fantasi, legenda lokal, dan diskusi kelompok.',
    aspekLatarBelakang: 'Beragam latar budaya daerah.',
    aspekKebutuhanBelajar: 'Diskusi terstruktur dengan panduan LKPD dan contoh teks nyata.',
    materiPengetahuan: {
      faktual: 'Teks cerita rakyat Legenda Danau Toba.',
      konseptual: 'Unsur intrinsik: tokoh, latar, alur, dan amanat.',
      prosedural: 'Langkah mengidentifikasi tokoh, latar, dan menyimpulkan amanat dari kutipan teks.',
      metakognitif: 'Merefleksikan nilai menepati janji dalam kehidupan sehari-hari.',
    },
    kaitanKehidupan: 'Meneladani sikap menepati janji dan menghargai sesama.',
    nilaiKarakter: ['Bernalar Kritis', 'Tanggung Jawab'],
    dimensiProfilLulusan: ['DPL 3: Penalaran Kritis', 'DPL 5: Kolaborasi'],
    capaianPembelajaran:
      'Peserta didik mampu menganalisis informasi, unsur intrinsik (tokoh, latar, amanat) dalam teks naratif serta mempresentasikan hasil analisis secara lisan.',
    lintasDisiplinIlmu: {
      ppkn: 'Menghargai nilai kejujuran dan menepati janji saat diskusi kelompok.',
      ips: 'Mengenal letak geografis dan latar budaya Sumatera Utara (Danau Toba).',
      matematika: '',
      bahasaIndonesia: '',
      seniBudaya: '',
      prakarya: '',
      penjaskes: '',
    },
    tujuanPembelajaran:
      'TP1: Peserta didik mampu mengidentifikasi tokoh dan latar dalam teks naratif Legenda Danau Toba secara tepat.\nTP2: Peserta didik mampu menyimpulkan amanat cerita berdasarkan bukti tekstual.',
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
      ruangFisik: 'Meja ditata berkelompok',
      ruangVirtual: '',
      budayaBelajar: 'Kolaboratif dan saling menghargai',
    },
    pemanfaatanDigitalDetail: { perencanaan: '', pelaksanaan: '', asesmen: '' },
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
    pilihanDokumen: { modul: true, lkpd: true, asesmen: true, soal: true, materi: true, refleksi: true },
    status: { modul: 'ok', lkpd: 'ok', asesmen: 'ok', soal: 'ok', materi: 'ok', refleksi: 'ok' },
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
                  judul: 'Salam, apersepsi Danau Toba & tujuan',
                  durasi: '15 menit',
                  aktivitas: [
                    'Guru menyapa murid, menanyakan letak geografis Danau Toba di Sumatera Utara (lintas IPS), dan menyampaikan tujuan pembelajaran.',
                  ],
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
              durasi: '15 menit',
              sintaks: [
                {
                  sintaks: 'Stimulasi & Identifikasi Masalah',
                  durasi: '15 menit',
                  prinsip: 'Bermakna',
                  sub_kegiatan: [
                    {
                      judul: 'Membaca teks Legenda Danau Toba',
                      durasi: '15 menit',
                      aktivitas: [
                        'Murid membaca teks cerita rakyat Legenda Danau Toba dan merumuskan pertanyaan kritis mengenai tokoh, latar, serta akibat melanggar janji.',
                      ],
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
                  sintaks: 'Pengumpulan & Pengolahan Data',
                  durasi: '25 menit',
                  prinsip: 'Menggembirakan',
                  sub_kegiatan: [
                    {
                      judul: 'Analisis kelompok di LKPD',
                      durasi: '25 menit',
                      aktivitas: [
                        'Secara kolaboratif (DPL 5), kelompok mengidentifikasi tokoh Toba, latar Sumatera Utara, dan menyimpulkan amanat menepati janji (PPKn) dengan bukti kutipan teks (DPL 3).',
                      ],
                    },
                  ],
                },
              ],
            },
            {
              nama: 'MEREFLEKSI',
              prinsip: 'Berkesadaran',
              durasi: '15 menit',
              sintaks: [
                {
                  sintaks: 'Pembuktian & Menarik Kesimpulan',
                  durasi: '15 menit',
                  prinsip: 'Berkesadaran',
                  sub_kegiatan: [
                    {
                      judul: 'Presentasi kelompok & asesmen akhir singkat',
                      durasi: '15 menit',
                      aktivitas: [
                        'Perwakilan kelompok memaparkan kesimpulan amanat, lalu murid mengerjakan 2 soal uraian singkat asesmen akhir selama 8 menit.',
                      ],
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
                  judul: 'Refleksi pembelajaran dan doa',
                  durasi: '10 menit',
                  aktivitas: ['Guru memandu refleksi nilai kejujuran dan menutup kelas dengan doa.'],
                },
              ],
            },
          ],
        },
      },
      lkpd: {
        judul_lkpd: 'LKPD Analisis Unsur Intrinsik: Legenda Danau Toba',
        petunjuk_belajar: ['Baca teks Legenda Danau Toba dengan saksama secara berkelompok.'],
        informasi_pendukung: 'Unsur intrinsik cerita rakyat meliputi tokoh, latar tempat/waktu, dan amanat.',
        pertanyaan_pemantik: 'Mengapa menepati janji penting dalam kisah Legenda Danau Toba?',
        masalah_kontekstual: 'Menemukan bukti tekstual tokoh, latar, dan amanat dari Legenda Danau Toba.',
        aktivitas_utama: [
          {
            judul: 'Identifikasi Tokoh, Latar, dan Amanat',
            jenis: 'Diskusi Kelompok',
            teks_pendukung:
              'Dahulu kala di Sumatera Utara hiduplah seorang petani bernama Toba. Ia menikahi putri jelmaan ikan dengan syarat tidak boleh mengungkit asal-usulnya. Suatu hari Toba marah dan melanggar janjinya sehingga lembah itu berubah menjadi Danau Toba.',
            instruksi: 'Diskusikan bersama kelompokmu untuk mengidentifikasi tokoh, latar, dan amanat cerita.',
            pertanyaan_kunci: [
              'Siapa tokoh utama dan di mana latar cerita Legenda Danau Toba?',
              'Apa amanat cerita tersebut beserta kutipan buktinya?',
            ],
            format_jawaban: 'Tabel analisis kelompok',
          },
        ],
        refleksi: {
          diri: ['Bagian unsur intrinsik mana yang paling mudah kamu temukan?'],
          sejawat: ['Bagaimana peran teman kelompokmu saat berdiskusi?'],
        },
      },
      asesmen: {
        asesmen_awal: {
          deskripsi: 'Tanya jawab lisan tentang cerita rakyat Nusantara.',
          metode: 'Tanya Jawab',
          items: [{ pertanyaan: 'Cerita rakyat apa yang pernah kalian baca?', tujuan: 'Cek pengetahuan awal' }],
        },
        asesmen_proses: {
          deskripsi: 'Observasi diskusi kelompok dan pengisian LKPD.',
          metode: 'Observasi & LKPD',
          aktivitas: [],
          rubrik: [
            {
              aspek: 'Ketepatan Identifikasi Tokoh & Latar (TP1)',
              sangat_baik: 'Menyebutkan seluruh tokoh dan latar dengan bukti kutipan lengkap',
              baik: 'Menyebutkan tokoh dan latar dengan benar',
              cukup: 'Hanya menyebutkan sebagian unsur',
              kurang: 'Belum tepat',
            },
            {
              aspek: 'Ketepatan Menyimpulkan Amanat & Kolaborasi (TP2, DPL 3 & 5)',
              sangat_baik: 'Menyimpulkan amanat dengan bukti tekstual kuat dan aktif berkolaborasi',
              baik: 'Menyimpulkan amanat dengan benar',
              cukup: 'Amanat masih terlalu umum',
              kurang: 'Belum mampu menyimpulkan amanat',
            },
          ],
          penilaian_diri: ['Saya mampu menemukan tokoh, latar, dan amanat cerita.'],
          penilaian_sejawat: ['Teman saya bekerja sama dengan baik.'],
        },
        asesmen_akhir: {
          deskripsi: 'Tes uraian singkat di akhir pertemuan.',
          metode: 'Tes Tertulis',
          soal: [
            {
              no: 1,
              pertanyaan: 'Identifikasilah tokoh utama dan latar tempat dalam cerita Legenda Danau Toba! (TP1)',
              kunci_jawaban: 'Tokoh utama: Toba; latar tempat: lembah di Sumatera Utara (Danau Toba).',
              skor: 50,
            },
            {
              no: 2,
              pertanyaan: 'Simpulkan amanat utama dari Legenda Danau Toba berdasarkan tindakan Toba yang melanggar janji! (TP2)',
              kunci_jawaban: 'Kita harus menepati janji dan mengendalikan emosi agar tidak menimbulkan penyesalan.',
              skor: 50,
            },
          ],
          rubrik: [],
          pedoman_penskoran: {
            skor_total: 100,
            rumus_nilai: '(Skor Perolehan / 100) × 100',
          },
        },
      },
      soal: {
        judul_latihan: 'Latihan Pemahaman Legenda Danau Toba',
        stimulus:
          'Dahulu kala di Sumatera Utara hiduplah petani bernama Toba yang melanggar janjinya karena emosi sehingga terbentuklah Danau Toba.',
        daftar_soal: [
          {
            no: 1,
            tipe: 'Pilihan Ganda',
            level_kognitif: 'C2',
            pertanyaan: 'Di manakah latar tempat terjadinya kisah Legenda Danau Toba pada teks tersebut?',
            opsi: ['A. Sumatera Utara', 'B. Jawa Barat', 'C. Kalimantan Timur', 'D. Sulawesi Selatan'],
            kunci: 'A',
            pembahasan: 'Teks menyebutkan secara eksplisit kisah terjadi di Sumatera Utara.',
            skor: 50,
          },
          {
            no: 2,
            tipe: 'Pilihan Ganda',
            level_kognitif: 'C4',
            pertanyaan: 'Berdasarkan tindakan Toba yang melanggar janjinya saat marah, amanat yang paling tepat disimpulkan adalah...',
            opsi: [
              'A. Jangan menangkap ikan di sungai',
              'B. Setiap janji harus ditepati dan emosi perlu dikendalikan',
              'C. Petani harus bekerja seorang diri',
              'D. Lembah selalu berubah menjadi danau',
            ],
            kunci: 'B',
            pembahasan: 'Pelanggaran janji akibat emosi memicu bencana, sehingga amanatnya adalah menepati janji dan mengendalikan emosi.',
            skor: 50,
          },
        ],
        pedoman_penilaian: {
          skor_maksimal: 100,
          rumus: '(Skor Perolehan / 100) × 100',
        },
      },
      materi: {
        judul_materi: 'Unsur Intrinsik Teks Naratif: Legenda Danau Toba',
        pendahuluan: 'Cerita rakyat seperti Legenda Danau Toba merupakan bentuk teks naratif yang kaya pesan moral.',
        isi_materi: [
          {
            sub_judul: 'Tokoh, Latar, dan Amanat',
            poin_utama: 'Tokoh adalah pelaku cerita, latar adalah tempat/waktu, dan amanat adalah pesan moral.',
            penjelasan_detail: 'Dengan menganalisis tindakan tokoh dan latar cerita, pembaca dapat menyimpulkan amanat berdasarkan bukti tekstual.',
            contoh_konkret: 'Dalam Legenda Danau Toba di Sumatera Utara, tindakan Toba melanggar janji mengajarkan pentingnya menjaga ucapan.',
          },
        ],
        fakta_unik: 'Danau Toba terletak di Provinsi Sumatera Utara dan merupakan danau vulkanik terbesar di Indonesia.',
        glosarium: [{ istilah: 'Amanat', definisi: 'Pesan moral yang ingin disampaikan pengarang melalui cerita.' }],
        referensi: ['Kemendikbudristek (2021). Bahasa Indonesia untuk SMP Kelas VII.'],
      },
      refleksi: {
        refleksi_guru: ['Apakah seluruh kelompok dapat menyelesaikan analisis LKPD tepat waktu?'],
        refleksi_siswa: ['Pelajaran moral apa yang paling berkesan dari kisah Legenda Danau Toba?'],
        remedial: 'Bimbingan kelompok kecil membaca ulang paragraf kunci dan menandai tokoh serta amanat.',
        pengayaan: 'Menganalisis perbandingan amanat Legenda Danau Toba dengan cerita rakyat daerah lain.',
      },
    },
  };
}

/** Fixture RPP asli hasil aplikasi (diambil verbatim dari Modul_Ajar_Bahasa_Indonesia_Kelas_VII_Teks_Naratif_Layout1.docx). */
function makeRealAppRpp(): { formData: FormData; pertemuan: PertemuanResult; pemahamanBermakna: string } {
  const formData = makeBaseForm({
    namaPenyusun: 'Husnul',
    sekolah: 'SDN Sukamaju',
    kepalaSekolah: 'Ahmad Shobirin, M.Pd',
    mataPelajaran: 'Bahasa Indonesia',
    materi: 'Teks Naratif',
    subMateri: '',
    fase: 'D',
    kelas: 'Kelas VII',
    semester: '1 (Ganjil)',
    aspekPengetahuanAwal:
      'Murid telah memiliki pengalaman membaca cerita fiksi atau dongeng di jenjang sebelumnya, namun perlu dibimbing untuk menganalisis unsur intrinsik secara struktural dan kritis.',
    aspekMinat:
      'Murid gemar membaca cerita bertema petualangan, misteri, atau fantasi yang dekat dengan imajinasi remaja.',
    aspekLatarBelakang:
      'Murid berasal dari latar belakang budaya yang kaya akan tradisi lisan dan cerita rakyat Nusantara.',
    aspekKebutuhanBelajar:
      'Murid membutuhkan scaffolding berupa panduan pertanyaan terarah untuk mengidentifikasi konflik dan pesan moral secara mendalam.',
    dimensiProfilLulusan: ['DPL 3: Penalaran Kritis', 'DPL 5: Kolaborasi', 'DPL 6: Kemandirian'],
    capaianPembelajaran:
      'Murid mampu menganalisis unsur intrinsik teks naratif serta mengidentifikasi karakteristik tokoh, alur, dan latar melalui pemahaman teks yang dibaca.',
    tujuanPembelajaran:
      'TP1: Peserta didik mampu mengidentifikasi unsur-unsur intrinsik seperti tokoh, alur, dan latar dalam teks naratif yang dibaca secara mandiri.\nTP2: Peserta didik mampu menjelaskan karakteristik tokoh, jenis alur, dan latar yang terdapat dalam teks naratif dengan menggunakan bahasa sendiri.\nTP3: Peserta didik mampu menganalisis hubungan timbal balik antara latar tempat atau waktu terhadap perkembangan konflik yang dialami tokoh dalam teks naratif.\nTP4: Peserta didik mampu menilai dan menyimpulkan amanat atau pesan moral dalam teks naratif berdasarkan bukti-bukti tekstual yang ditemukan secara kritis.',
    modelPembelajaran: 'Discovery Learning',
    metodePembelajaran: ['Diskusi Kelompok', 'Tanya Jawab', 'Mind Mapping'],
    lintasDisiplinIlmu: {
      ppkn: 'Menggali nilai-nilai Pancasila dan kearifan lokal yang tercermin dalam pesan moral cerita rakyat.',
      ips: 'Memahami konteks sosial dan latar budaya tempat terjadinya suatu peristiwa dalam narasi.',
      matematika: '',
      bahasaIndonesia: '',
      seniBudaya: '',
      prakarya: '',
      penjaskes: '',
    },
  });

  const pertemuan: PertemuanResult = {
    id: 'real-p1',
    nomor: 1,
    durasiMenit: 80,
    durasiLabel: '2 x 40 menit',
    pilihanDokumen: { modul: true, lkpd: true, asesmen: true, soal: true, materi: false, refleksi: false },
    status: { modul: 'ok', lkpd: 'ok', asesmen: 'ok', soal: 'ok', materi: 'idle', refleksi: 'idle' },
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
              sintaks: 'Orientasi',
              durasi: '5 menit',
              prinsip: 'Berkesadaran',
              sub_kegiatan: [
                {
                  judul: 'Salam, Doa, dan Penyampaian Tujuan Pembelajaran',
                  durasi: '5 menit',
                  aktivitas: [
                    'Guru mengucapkan salam dan meminta ketua kelas memimpin doa bersama.',
                    'Guru menjelaskan tujuan pembelajaran hari ini terkait teks naratif.',
                  ],
                },
              ],
            },
            {
              sintaks: 'Apersepsi',
              durasi: '5 menit',
              prinsip: 'Bermakna',
              sub_kegiatan: [
                {
                  judul: 'Mengaitkan dengan Pengalaman Sehari-hari',
                  durasi: '5 menit',
                  aktivitas: [
                    'Guru mengajukan pertanyaan tentang cerita rakyat atau fiksi yang pernah dibaca atau didengar oleh murid.',
                  ],
                  pertanyaan_pemantik: [
                    'Cerita rakyat atau dongeng apa yang paling berkesan bagi kalian saat kecil?',
                    'Pesan apa yang kalian ingat dari cerita tersebut?',
                  ],
                },
              ],
            },
            {
              sintaks: 'Motivasi',
              durasi: '5 menit',
              prinsip: 'Menggembirakan',
              sub_kegiatan: [
                {
                  judul: 'Tebak Tokoh Cerita',
                  durasi: '5 menit',
                  aktivitas: ['Guru memberikan kuis cepat tebak karakter cerita rakyat nusantara.'],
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
              durasi: '15 menit',
              sintaks: [
                {
                  sintaks: 'Stimulasi',
                  durasi: '7 menit',
                  prinsip: 'Berkesadaran',
                  sub_kegiatan: [
                    {
                      judul: 'Membaca Teks Naratif Pendek',
                      durasi: '7 menit',
                      aktivitas: ['Guru membagikan teks naratif pendek kepada setiap kelompok. Murid membaca teks naratif secara mandiri dengan teliti.'],
                      pertanyaan_pemantik: [
                        'Siapa tokoh utama dalam cerita ini?',
                        'Di mana dan kapan latar cerita ini terjadi?',
                      ],
                    },
                  ],
                },
                {
                  sintaks: 'Identifikasi Masalah',
                  durasi: '8 menit',
                  prinsip: 'Bermakna',
                  sub_kegiatan: [
                    {
                      judul: 'Merumuskan Pertanyaan Terkait Unsur Cerita',
                      durasi: '8 menit',
                      aktivitas: ['Guru membimbing murid mengidentifikasi masalah terkait hubungan latar dan perkembangan konflik.'],
                      pertanyaan_pemantik: [
                        'Bagaimana latar tempat mempengaruhi masalah yang dihadapi tokoh?',
                        'Apa bukti tekstual dari pesan moral cerita tersebut?',
                      ],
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
                  sintaks: 'Pengumpulan Data',
                  durasi: '8 menit',
                  prinsip: 'Menggembirakan',
                  sub_kegiatan: [
                    {
                      judul: 'Pencarian Bukti Tekstual',
                      durasi: '8 menit',
                      aktivitas: ['Murid mendiskusikan dan mencatat kutipan penting terkait tokoh, alur, dan latar.'],
                    },
                  ],
                },
                {
                  sintaks: 'Pengolahan Data',
                  durasi: '9 menit',
                  prinsip: 'Menggembirakan',
                  sub_kegiatan: [
                    {
                      judul: 'Penyusunan Lembar Kerja Analisis',
                      durasi: '9 menit',
                      aktivitas: ['Murid mengolah data temuan ke dalam peta konsep atau tabel analisis unsur intrinsik.'],
                    },
                  ],
                },
                {
                  sintaks: 'Pembuktian',
                  durasi: '8 menit',
                  prinsip: 'Bermakna',
                  sub_kegiatan: [
                    {
                      judul: 'Uji Silang Hasil Analisis',
                      durasi: '8 menit',
                      aktivitas: ['Murid membuktikan kebenaran argumen mereka berdasarkan bukti dalam teks.'],
                    },
                  ],
                },
              ],
            },
            {
              nama: 'MEREFLEKSI',
              prinsip: 'Berkesadaran',
              durasi: '15 menit',
              sintaks: [
                {
                  sintaks: 'Menarik Kesimpulan',
                  durasi: '15 menit',
                  prinsip: 'Berkesadaran',
                  sub_kegiatan: [
                    {
                      judul: 'Presentasi dan Generalisasi',
                      durasi: '10 menit',
                      aktivitas: ['Guru memfasilitasi perwakilan kelompok mempresentasikan hasil analisis naratif.'],
                    },
                    {
                      judul: 'Refleksi Pemahaman',
                      durasi: '5 menit',
                      aktivitas: ['Guru memberikan penguatan konsep terkait unsur naratif. Murid merangkum kesimpulan akhir pembelajaran hari ini.'],
                      pertanyaan_pemantik: [
                        'Kesimpulan apa yang bisa kita tarik tentang pentingnya memahami pesan moral dalam teks naratif?',
                      ],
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
              sintaks: 'Refleksi Individu & Kelompok',
              durasi: '4 menit',
              prinsip: 'Berkesadaran',
              sub_kegiatan: [
                {
                  judul: 'Jurnal Refleksi Singkat',
                  durasi: '4 menit',
                  aktivitas: ['Murid mengisi jurnal refleksi pribadi.'],
                  pertanyaan_pemantik: [
                    'Bagian mana dari analisis cerita hari ini yang paling menantang bagi saya?',
                  ],
                },
              ],
            },
            {
              sintaks: 'Kesimpulan Bersama',
              durasi: '3 menit',
              prinsip: 'Bermakna',
              sub_kegiatan: [
                { judul: 'Kesimpulan Bersama', durasi: '3 menit', aktivitas: ['Guru dan murid menyimpulkan pembelajaran hari ini.'] },
              ],
            },
            {
              sintaks: 'Pesan Inspiratif & Apresiasi',
              durasi: '3 menit',
              prinsip: 'Menggembirakan',
              sub_kegiatan: [
                { judul: 'Doa dan Salam Penutup', durasi: '3 menit', aktivitas: ['Guru memberikan apresiasi dan menutup pembelajaran dengan doa.'] },
              ],
            },
          ],
        },
      },
      lkpd: {
        judul_lkpd: 'LEMBAR KERJA PESERTA DIDIK — Teks Naratif',
        petunjuk_belajar: ['Bacalah teks naratif di atas dengan cermat.'],
        informasi_pendukung: 'Analisis tokoh, latar, dan alur cerita rakyat.',
        pertanyaan_pemantik: 'Siapa saja tokoh yang terdapat di dalam teks cerita di atas?',
        masalah_kontekstual: 'Mengidentifikasi unsur intrinsik dan alur cerita Danau Toba.',
        aktivitas_utama: [
          {
            judul: 'Membaca dan Mengidentifikasi Tokoh serta Latar',
            jenis: 'Diskusi Kelompok',
            teks_pendukung:
              'Pada suatu masa di tepi Danau Toba, hiduplah seorang petani bernama Toba. Ia hidup seorang diri dan bekerja sebagai petani ladang serta pencari ikan. Suatu hari, Toba memancing di sungai dan mendapatkan seekor ikan mas yang sangat besar dan berkilau keemasan.',
            instruksi: 'Identifikasikan siapa saja tokoh yang ada dalam cerita tersebut beserta karakteristiknya, serta tentukan di mana dan kapan latar cerita itu berlangsung.',
            pertanyaan_kunci: [
              'Siapa saja tokoh yang terdapat di dalam teks cerita di atas?',
              'Bagaimana karakteristik atau sifat dari masing-masing tokoh?',
              'Di mana dan kapan latar tempat serta waktu peristiwa dalam cerita tersebut terjadi?',
            ],
            format_jawaban: 'Uraian singkat',
          },
          {
            judul: 'Menelaah Alur Cerita',
            jenis: 'Analisis Kelompok',
            instruksi: 'Berdasarkan teks cerita di atas, analisislah bagaimana rangkaian peristiwa atau alur yang terjadi pada bagian awal cerita ini.',
            pertanyaan_kunci: [
              'Bagaimana awal mula permasalahan atau situasi normal digambarkan dalam cerita?',
              'Peristiwa apa yang menjadi pemicu awal perubahan situasi dalam cerita tersebut?',
            ],
            format_jawaban: 'Uraian singkat',
          },
        ],
        refleksi: {
          diri: ['Bagian mana dari unsur intrinsik yang paling mudah saya pahami hari ini?'],
          sejawat: ['Apakah teman kelompok saya aktif memberikan ide?'],
        },
      },
      asesmen: {
        asesmen_awal: {
          deskripsi: 'Asesmen diagnostik pengetahuan awal unsur intrinsik.',
          metode: 'Pertanyaan Lisan dan Curah Pendapat',
          items: [
            {
              pertanyaan: 'Pernahkah kalian membaca cerita fiksi atau dongeng? Siapa tokoh favorit kalian dan apa masalah yang ia hadapi?',
              tujuan: 'Menggali pemahaman awal peserta didik tentang konsep dasar tokoh dan konflik dalam cerita.',
            },
          ],
        },
        asesmen_proses: {
          deskripsi: 'Asesmen formatif mengidentifikasi unsur intrinsik pada teks fabel pendek.',
          metode: 'Observasi, Penilaian Kinerja, Lembar Kerja, Diskusi Kelompok',
          aktivitas: [
            {
              nama: 'Eksplorasi Unsur Intrinsik Teks Naratif',
              instruksi: 'Baca secara mandiri teks fabel pendek yang dibagikan guru, kemudian diskusikan bersama kelompok untuk mengidentifikasi tokoh, alur, dan latar.',
              pertanyaan_diskusi: ['Siapa saja tokoh utama dan pendukung dalam cerita tersebut serta bagaimana karakteristik mereka?'],
              kunci_jawaban: ['Tokoh utama dan pendukung diidentifikasi beserta bukti sifatnya dari teks.'],
            },
          ],
          rubrik: [
            {
              aspek: 'Kemampuan Mengidentifikasi Unsur Intrinsik (Tokoh, Alur, Latar)',
              sangat_baik: 'Mampu mengidentifikasi seluruh unsur intrinsik dengan sangat akurat dan bukti tekstual tepat.',
              baik: 'Mampu mengidentifikasi sebagian besar unsur intrinsik dengan akurat.',
              cukup: 'Mampu mengidentifikasi dengan bantuan guru.',
              kurang: 'Belum mampu mengidentifikasi secara mandiri.',
            },
          ],
          penilaian_diri: ['Bagian mana dari unsur intrinsik yang paling mudah saya pahami hari ini?'],
          penilaian_sejawat: ['Apakah teman kelompok saya aktif memberikan ide?'],
        },
        asesmen_akhir: {
          deskripsi: 'Asesmen sumatif untuk mengukur pencapaian tujuan pembelajaran 1 dan 2 pada akhir pertemuan pertama.',
          metode: 'Tes Tertulis Uraian',
          soal: [
            {
              no: 1,
              pertanyaan: "Bacalah penggalan teks naratif singkat: 'Di tepi hutan yang lebat, Sang Kancil berjalan perlahan pada suatu sore yang mendung. Ia berpikir keras bagaimana cara menyeberangi sungai yang dipenuhi buaya.' Berdasarkan penggalan tersebut, sebutkan dan jelaskan unsur latar tempat, latar waktu, serta tokoh beserta karakternya!",
              kunci_jawaban: 'Latar tempat: di tepi hutan yang lebat. Latar waktu: suatu sore yang mendung. Tokoh: Sang Kancil dengan karakteristik cerdik.',
              skor: 30,
            },
            {
              no: 2,
              pertanyaan: 'Jelaskan dengan menggunakan bahasa sendiri, apa yang dimaksud dengan alur maju dalam sebuah teks naratif!',
              kunci_jawaban: 'Alur maju adalah rangkaian peristiwa secara kronologis.',
              skor: 35,
            },
            {
              no: 3,
              pertanyaan: 'Mengapa pengenalan karakter tokoh pendukung penting untuk membantu memahami perkembangan cerita dalam teks naratif? Berikan alasan logis Anda.',
              kunci_jawaban: 'Tokoh pendukung berperan sebagai pemicu konflik, pemberi bantuan, atau pembanding.',
              skor: 35,
            },
          ],
          rubrik: [],
          pedoman_penskoran: {
            skor_total: 100,
            rumus_nilai: '(Skor Perolehan / Skor Maksimal) x 100',
          },
        },
      },
      soal: {
        judul_latihan: 'LEMBAR SOAL — Teks Naratif',
        stimulus:
          'Dahulu kala di lereng Gunung Merbabu, Jawa Tengah, hiduplah seorang pemuda bernama Ki Hajar Salokantara. Ia menemukan telur yang berubah menjadi bayi bernama Baru Klinting. Ketika Baru Klinting mencabut lidi, terbentuklah Rawa Pening. Hanya seorang joki tua bernama Nyi Latung yang selamat karena ia berbaik hati menolong Baru Klinting saat menyamar.',
        daftar_soal: [
          {
            no: 1,
            tipe: 'Pilihan Ganda',
            level_kognitif: 'C1 Mengingat',
            pertanyaan: 'Siapakah nama bayi laki-laki yang ditemukan oleh Ki Hajar Salokantara di dalam gua?',
            opsi: ['A. Baru Klinting', 'B. Ki Salokantara', 'C. Nyi Latung', 'D. Penduduk Pathok'],
            kunci: 'A',
            pembahasan: 'Bayi tersebut diberi nama Baru Klinting.',
            skor: 20,
          },
          {
            no: 2,
            tipe: 'Pilihan Ganda',
            level_kognitif: 'C2 Memahami',
            pertanyaan: 'Di manakah lokasi tempat Ki Hajar Salokantara bertapa pada awal cerita?',
            opsi: ['A. Lereng Merbabu', 'B. Desa Pathok', 'C. Tepi Rawa Pening', 'D. Puncak Merapi'],
            kunci: 'A',
            pembahasan: 'Di lereng Gunung Merbabu.',
            skor: 20,
          },
          {
            no: 3,
            tipe: 'Pilihan Ganda',
            level_kognitif: 'C3 Menerapkan',
            pertanyaan: 'Siapakah satu-satunya warga desa yang selamat dari bencana air bah karena kebaikannya?',
            opsi: ['A. Nyi Latung', 'B. Ki Salokantara', 'C. Baru Klinting', 'D. Warga Pathok'],
            kunci: 'A',
            pembahasan: 'Nyi Latung.',
            skor: 20,
          },
          {
            no: 4,
            tipe: 'Pilihan Ganda',
            level_kognitif: 'C4 Menganalisis',
            pertanyaan: 'Bagaimanakah watak sebagian besar warga Desa Pathok terhadap wujud penyamaran Baru Klinting?',
            opsi: ['A. Sombong dan kejam', 'B. Ramah dan penyayang', 'C. Acuh tak acuh saja', 'D. Dermawan dan jujur'],
            kunci: 'A',
            pembahasan: 'Warga desa sombong dan menyiksa.',
            skor: 20,
          },
          {
            no: 5,
            tipe: 'Pilihan Ganda',
            level_kognitif: 'C5 Mengevaluasi',
            pertanyaan: 'Pesan moral utama apakah yang dapat dipetik dari keseluruhan kisah legenda tersebut?',
            opsi: [
              'A. Sikap rendah hati dan tolong-menolong membawa keselamatan',
              'B. Kekuatan fisik adalah segalanya',
              'C. Kesombongan harta benda menjamin kedudukan sosial',
              'D. Pembalasan dendam adalah jalan terbaik',
            ],
            kunci: 'A',
            pembahasan: 'Rendah hati dan tolong-menolong.',
            skor: 20,
          },
        ],
        pedoman_penilaian: {
          skor_maksimal: 100,
          rumus: '(Skor Perolehan / 100) x 100',
        },
      },
    },
  };

  return {
    formData,
    pertemuan,
    pemahamanBermakna:
      'Pemahaman mendalam tentang unsur intrinsik, alur, dan pesan moral dalam teks naratif membantu murid menghargai karya sastra serta merefleksikan nilai kehidupan nyata dalam keseharian mereka.',
  };
}

interface TestCase {
  id: string;
  title: string;
  formData: FormData;
  pertemuan: PertemuanResult;
  pemahamanBermakna: string;
}

function buildTestCases(): TestCase[] {
  const formA = makeBaseForm();
  const pertA = makeGoodPertemuan();
  pertA.dokumen.lkpd!.judul_lkpd = 'LKPD Analisis Unsur Intrinsik: Malin Kundang';
  pertA.dokumen.lkpd!.aktivitas_utama[0].teks_pendukung =
    'Malin Kundang adalah anak perantau dari Sumatera Barat yang durhaka kepada ibunya hingga dikutuk menjadi batu di pantai.';
  pertA.dokumen.lkpd!.aktivitas_utama[0].pertanyaan_kunci = [
    'Mengapa Malin Kundang dikutuk menjadi batu oleh ibunya?',
  ];
  pertA.dokumen.soal!.judul_latihan = 'Latihan Pemahaman Legenda Sangkuriang';
  pertA.dokumen.soal!.daftar_soal[0].pertanyaan = 'Siapakah tokoh ibu dalam cerita Sangkuriang?';
  pertA.dokumen.soal!.daftar_soal[0].opsi = ['A. Dayang Sumbi', 'B. Bawang Putih', 'C. Timun Mas', 'D. Roro Jonggrang'];
  pertA.dokumen.soal!.daftar_soal[0].kunci = 'A';

  const formB = makeBaseForm({
    tujuanPembelajaran:
      'TP1: Peserta didik mampu mengidentifikasi tokoh dan latar dalam teks naratif Legenda Danau Toba secara tepat.\nTP2: Peserta didik mampu mempresentasikan hasil analisis amanat secara lisan di depan kelas dengan intonasi dan artikulasi yang jelas.',
  });
  const pertB = makeGoodPertemuan();
  pertB.dokumen.asesmen!.asesmen_proses.rubrik = [
    {
      aspek: 'Ketepatan Identifikasi Tokoh & Latar Tertulis (TP1)',
      sangat_baik: 'Menyebutkan seluruh tokoh dan latar secara tertulis dengan lengkap',
      baik: 'Menyebutkan tokoh dan latar dengan benar',
      cukup: 'Sebagian benar',
      kurang: 'Belum tepat',
    },
  ];
  pertB.dokumen.asesmen!.asesmen_akhir.soal = [
    { no: 1, pertanyaan: 'Sebutkan tokoh utama dalam Legenda Danau Toba!', kunci_jawaban: 'Toba', skor: 50 },
    { no: 2, pertanyaan: 'Sebutkan latar tempat cerita Legenda Danau Toba!', kunci_jawaban: 'Sumatera Utara', skor: 50 },
  ];
  pertB.dokumen.soal!.daftar_soal = [
    {
      no: 1,
      tipe: 'Pilihan Ganda',
      level_kognitif: 'C1',
      pertanyaan: 'Siapa nama petani dalam teks Legenda Danau Toba?',
      opsi: ['A. Toba', 'B. Malin', 'C. Sangkuriang', 'D. Jaka'],
      kunci: 'A',
      pembahasan: 'Nama tokoh utama adalah Toba.',
      skor: 50,
    },
    {
      no: 2,
      tipe: 'Pilihan Ganda',
      level_kognitif: 'C1',
      pertanyaan: 'Di provinsi manakah latar cerita Legenda Danau Toba?',
      opsi: ['A. Jawa Barat', 'B. Sumatera Utara', 'C. Bali', 'D. Papua'],
      kunci: 'B',
      pembahasan: 'Teks menyebutkan Sumatera Utara.',
      skor: 50,
    },
  ];

  const formC = makeBaseForm();
  const pertC = makeGoodPertemuan();
  const realD = makeRealAppRpp();

  return [
    {
      id: 'case-a',
      title: '(a) RPP dengan judul teks tidak cocok (Modul: Danau Toba, LKPD: Malin Kundang, Soal: Sangkuriang)',
      formData: formA,
      pertemuan: pertA,
      pemahamanBermakna: 'Menepati janji adalah dasar kepercayaan dalam kehidupan bermasyarakat.',
    },
    {
      id: 'case-b',
      title: '(b) TP2 (presentasi lisan) tidak pernah dinilai di Asesmen maupun Soal',
      formData: formB,
      pertemuan: pertB,
      pemahamanBermakna: 'Menepati janji adalah dasar kepercayaan dalam kehidupan bermasyarakat.',
    },
    {
      id: 'case-c',
      title: '(c) RPP yang sudah baik (buatan)',
      formData: formC,
      pertemuan: pertC,
      pemahamanBermakna: 'Menepati janji adalah dasar kepercayaan dalam kehidupan bermasyarakat.',
    },
    {
      id: 'case-d',
      title: '(d) RPP asli hasil aplikasi (Bahasa Indonesia Kelas VII — Teks Naratif, Layout1.docx)',
      formData: realD.formData,
      pertemuan: realD.pertemuan,
      pemahamanBermakna: realD.pemahamanBermakna,
    },
  ];
}

async function callGeminiAudit(apiKey: string, systemPrompt: string, userPrompt: string) {
  // Parity 100% dengan Edge Function generate-content (line 3399, 3435, 505)
  const finalUserPrompt = `${userPrompt}\n\nOUTPUT WAJIB berupa JSON murni yang valid tanpa tambahan markdown atau teks percakapan apa pun.`;
  const body = {
    contents: [{ role: 'user', parts: [{ text: `${systemPrompt}\n\n${finalUserPrompt}` }] }],
    generationConfig: {
      temperature: 0.2,
      maxOutputTokens: 8192,
      responseMimeType: 'application/json',
    },
  };

  const fallbackNotes: string[] = [];
  for (const model of GEMINI_MODEL_CHAIN) {
    const started = Date.now();
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const bodyWithThinking = withModelThinkingConfig(body, model, 'LOW');
    let resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(bodyWithThinking),
    });
    if (resp.status === 400 && bodyWithThinking !== body) {
      resp = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
    }
    if (resp.status === 404 || resp.status === 429 || resp.status === 503) {
      fallbackNotes.push(`${model}:${resp.status}`);
      continue;
    }
    const json = await resp.json();
    if (!resp.ok) {
      throw new Error(`HTTP ${resp.status} (${model}): ${JSON.stringify(json).slice(0, 300)}`);
    }
    const candidate = json?.candidates?.[0];
    const text = candidate?.content?.parts?.[0]?.text ?? '';
    const finishReason = candidate?.finishReason ?? 'UNKNOWN';
    return {
      model,
      fallbackNotes,
      finishReason,
      ms: Date.now() - started,
      text,
      usage: json?.usageMetadata ?? {},
    };
  }
  throw new Error('Semua model di GEMINI_MODEL_CHAIN gagal atau rate-limited.');
}

async function main() {
  const apiKey = loadApiKey();
  if (!apiKey) {
    console.error('ERROR: GEMINI_API_KEY tidak ditemukan di environment maupun .env/.env.local.');
    process.exit(1);
  }

  const onlyArg = process.argv.find((a) => a.startsWith('--only='));
  const onlyIds = onlyArg
    ? new Set(onlyArg.replace('--only=', '').split(',').map((s) => s.trim()).filter(Boolean))
    : null;
  const cases = buildTestCases().filter((tc) => !onlyIds || onlyIds.has(tc.id));
  const RUNS_PER_CASE = 3;

  for (const tc of cases) {
    console.log('\n' + '='.repeat(88));
    console.log(`SKENARIO: ${tc.title}`);
    console.log('='.repeat(88));

    const l1 = runLayer1Audit({
      pertemuan: tc.pertemuan,
      formData: tc.formData,
      modulPreface: { pemahaman_bermakna: tc.pemahamanBermakna },
    });
    console.log(`  Lapis 1 (${l1.length} temuan): ${l1.map((f) => `${f.ruleCode}[${f.severity}]`).join(', ') || '0'}`);

    const corpus = buildAuditCorpus({
      pertemuan: tc.pertemuan,
      formData: tc.formData,
      modulPreface: { pemahaman_bermakna: tc.pemahamanBermakna },
    });

    const prompts = buildAuditRppPrompts({
      pertemuanNomor: tc.pertemuan.nomor,
      durasiMenit: tc.pertemuan.durasiMenit,
      formReference: {
        kurikulum: tc.formData.kurikulum,
        mataPelajaran: tc.formData.mataPelajaran,
        materi: tc.formData.materi,
        subMateri: tc.formData.subMateri,
        fase: tc.formData.fase,
        kelas: tc.formData.kelas,
        semester: tc.formData.semester,
        capaianPembelajaran: tc.formData.capaianPembelajaran,
        tujuanPembelajaran: tc.formData.tujuanPembelajaran,
        modelPembelajaran: tc.formData.modelPembelajaran,
        metodePembelajaran: tc.formData.metodePembelajaran,
        dimensiProfilLulusan: tc.formData.dimensiProfilLulusan,
        lintasDisiplinIlmu: tc.formData.lintasDisiplinIlmu as unknown as Record<string, string>,
      },
      pemahamanBermakna: tc.pemahamanBermakna,
      dokumen: tc.pertemuan.dokumen,
      layer1Summary: l1.map((f) => ({ ruleCode: f.ruleCode, bagian: f.bagian, masalah: f.masalah })),
    });

    for (let run = 1; run <= RUNS_PER_CASE; run++) {
      try {
        const res = await callGeminiAudit(apiKey, prompts.systemPrompt, prompts.userPrompt);
        const parsed = recoverTruncatedAuditFindings(res.text);
        const validated = validateAiFindings(parsed.items, corpus);
        const deduped = deduplicateAiAgainstLayer1(l1, validated.findings);
        const verdict = computeAuditVerdict({
          layer1Done: true,
          layer2Status: 'done',
          layer2Truncated: parsed.wasTruncated,
          droppedAiCount: validated.droppedCount,
          findings: [...l1, ...deduped],
        });

        const fbStr = res.fallbackNotes.length > 0 ? ` (fallback dari: ${res.fallbackNotes.join(', ')})` : '';
        console.log(
          `\n  [Run ${run}/${RUNS_PER_CASE}] model=${res.model}${fbStr} | finishReason=${res.finishReason} | ${res.ms}ms | truncated=${parsed.wasTruncated} | raw=${parsed.items.length} | dropped_validator=${validated.droppedCount} | deduped_removed=${validated.findings.length - deduped.length} | final_ai=${deduped.length} | verdict=${verdict} | tokens(out=${res.usage.candidatesTokenCount ?? '?'}, think=${res.usage.thoughtsTokenCount ?? 0})`,
        );

        console.log('  --- SEMUA TEMUAN MENTAH ---');
        if (parsed.items.length === 0) {
          console.log('    (kosong: [])');
        } else {
          for (let i = 0; i < parsed.items.length; i++) {
            const raw: any = parsed.items[i];
            const singleCheck = validateAiFindings([raw], corpus);
            const passed = singleCheck.findings.length === 1;
            const buktiDropped =
              passed &&
              Array.isArray(raw?.bukti) &&
              (singleCheck.findings[0].bukti?.length ?? 0) < raw.bukti.length;
            const statusTag = !passed
              ? 'DIBUANG_VALIDATOR'
              : buktiDropped
                ? `LOLOS_VALIDATOR(${raw.bukti.length - (singleCheck.findings[0].bukti?.length ?? 0)} bukti dibuang satuan)`
                : 'LOLOS_VALIDATOR';
            console.log(
              `    #${i + 1} [${raw?.severity}|${raw?.status}${raw?.unsur_hilang ? '|unsur_hilang' : ''}] (${statusTag}) ${raw?.bagian}: ${raw?.masalah}`,
            );
            if (raw?.kutipan) {
              console.log(`       kutipan: "${String(raw.kutipan).slice(0, 140)}"`);
            }
          }
        }
      } catch (err: any) {
        console.log(`\n  [Run ${run}/${RUNS_PER_CASE}] ERROR: ${err?.message || err}`);
      }
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
