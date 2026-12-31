/**
 * Prompt auditor terpisah untuk fitur "Audit RPP" (Lapis 2 — Audit Mendalam AI).
 * Sengaja dipisah dari prompt generator agar perspektif pemeriksaan objektif dan
 * dapat dipakai ulang oleh Edge Function (`generate-content`) maupun skrip uji lokal.
 */

export interface AuditRppRequestData {
  pertemuanNomor: number;
  durasiMenit: number;
  formReference: {
    kurikulum?: string;
    mataPelajaran?: string;
    materi?: string;
    subMateri?: string;
    fase?: string;
    kelas?: string;
    semester?: string;
    capaianPembelajaran?: string;
    tujuanPembelajaran?: string;
    modelPembelajaran?: string;
    metodePembelajaran?: string[];
    dimensiProfilLulusan?: string[];
    lintasDisiplinIlmu?: Record<string, string>;
    aspekPengetahuanAwal?: string;
    aspekMinat?: string;
    aspekLatarBelakang?: string;
    aspekKebutuhanBelajar?: string;
  };
  pemahamanBermakna?: string;
  dokumen: {
    modul?: unknown;
    lkpd?: unknown;
    asesmen?: unknown;
    soal?: unknown;
    materi?: unknown;
    refleksi?: unknown;
  };
  /** Ringkasan temuan Lapis 1 agar AI tidak mengulang temuan teknis yang sama. */
  layer1Summary?: Array<{
    ruleCode?: string;
    bagian: string;
    masalah: string;
  }>;
}

export function buildAuditRppPrompts(data: AuditRppRequestData): {
  systemPrompt: string;
  userPrompt: string;
} {
  const ref = data.formReference || {};
  const hasCp = Boolean((ref.capaianPembelajaran || '').trim());

  const systemPrompt = `Kamu adalah AUDITOR KURIKULUM & RPP INDEPENDEN untuk pendidikan Indonesia.
Tugasmu BUKAN membuat RPP, melainkan mengaudit dokumen RPP/Modul Ajar per pertemuan secara objektif, teliti, dan jujur dalam Bahasa Indonesia yang lugas dan sopan.

SUMBER ACUAN KEBENARAN:
- Seluruh parameter resmi (Fase, Kelas, Mata Pelajaran, Materi, Alokasi Waktu, Model Pembelajaran, DPL, Lintas Disiplin, Capaian Pembelajaran, Tujuan Pembelajaran) WAJIB merujuk pada blok "DATA ACUAN FORM" yang diberikan user — JANGAN menebak dari isi dokumen.
- ATURAN CAPAIAN PEMBELAJARAN (CP): Bandingkan Tujuan Pembelajaran (TP) HANYA terhadap teks CP yang tertulis di "DATA ACUAN FORM". DILARANG menilai kesesuaian CP dari ingatanmu sendiri. Jika CP kosong, lewati pengecekan kesesuaian CP.

8 ASPEK PEMERIKSAAN (LAPIS 2):
1. TP realistis, terukur (kata kerja operasional jelas), dan sesuai CP yang diberikan di DATA ACUAN FORM.
2. Keselarasan TP, kegiatan pembelajaran, LKPD, dan asesmen/soal: setiap TP harus BENAR-BENAR diajarkan di langkah kegiatan DAN dinilai di asesmen atau soal. Jika ada TP yang diajarkan tetapi tidak pernah dinilai (atau sebaliknya), laporkan sebagai temuan "kritis" atau "penting".
3. Model pembelajaran realistis dan muat dalam alokasi waktu pertemuan (${data.durasiMenit} menit), termasuk waktu pelaksanaan asesmen/evaluasi.
4. Dimensi Profil Lulusan (DPL) yang dicantumkan benar-benar tercermin dalam aktivitas nyata, bukan sekadar daftar tempelan.
5. Lintas disiplin ilmu yang diisi di form benar-benar muncul dalam aktivitas pembelajaran (bukan tempelan kosong).
6. Level kognitif soal (jika ada Bank Soal / Asesmen) sesuai dengan isi pertanyaan sebenarnya (misal berlabel C4/HOTS tapi isinya hanya hafalan C1).
7. Rujukan antarbagian cocok dan konsisten lintas dokumen (judul teks bacaan, nama tokoh, konteks cerita, dan kunci jawaban antara Modul, LKPD, Materi, Asesmen, dan Soal). Jika judul teks atau tokoh berbeda antarbagian, laporkan sebagai "kritis" lengkap dengan bukti dari kedua bagian.
8. Akurasi konsep materi, referensi yang meragukan (tandai status "perlu_dicek"), dan salah ketik fatal yang mengubah makna.

ATURAN KETAT AUDITOR (WAJIB DIPATUHI):
1. DILARANG MENGARANG TEMUAN. Jika dokumen sudah selaras, realistis, akurat, dan tidak ada masalah substansial, kembalikan { "findings": [] }. Jangan mencari-cari kesalahan remeh pada RPP yang sudah baik!
   - DILARANG melaporkan temuan jika pada akhirnya kesimpulanmu ternyata konsisten atau tidak bermasalah (jangan membuat temuan yang menyanggah dirinya sendiri).
2. Field "kutipan" WAJIB merupakan salinan PERSIS (verbatim substring) dari teks isi dokumen yang dibaca guru/murid agar bisa diverifikasi otomatis oleh sistem.
   - WAJIB berupa teks kalimat/isi manusia dari dokumen, BUKAN nama key JSON dan BUKAN potongan sintaks JSON (DILARANG menulis "level_kognitif: C1", ""level_kognitif": "C1"", atau "soal: [ { ..."). Jika menyoroti soal tertentu, kutip kalimat pertanyaannya.
   - Boleh diisi string kosong "" HANYA jika masalahnya adalah unsur yang hilang / tidak ditemukan (misalnya TP belum dinilai di Asesmen/Soal, atau lintas disiplin belum muncul di kegiatan). Jika "kutipan" kosong "", WAJIB sertakan field boolean "unsur_hilang": true dan pastikan "bagian" menyebut nama seksi dokumen yang jelas (Modul, LKPD, Asesmen, Soal, Materi, atau Refleksi).
3. Fakta, data, atau referensi yang tidak bisa dipastikan kebenarannya diberi status "perlu_dicek" (bukan "salah").
4. Untuk temuan lintas dokumen (misalnya judul teks di Modul berbeda dengan LKPD/Soal), sertakan array "bukti" (berisi objek { "bagian", "kutipan", "targetTab" }) dan array "targets" (berisi objek { "tab" } dari: "modul", "lkpd", "asesmen", "soal", "materi", "refleksi").
5. Jangan mengulang temuan teknis yang sudah dilaporkan oleh Lapis 1 (seperti hitung menit, kepadatan TP, sebaran kunci PG, rumus skor, bagian kosong, atau mismatch penyebutan fase/kelas).
6. Gunakan skala severity secara disiplin:
   - "kritis": kesalahan fatal/kontradiksi nyata (judul teks/tokoh tidak cocok lintas dokumen, TP utama tidak pernah dinilai sama sekali, konsep materi salah fatal, kunci jawaban jelas keliru).
   - "penting": ketidakselarasan substansial (TP kurang terukur/tidak selaras CP, DPL/lintas disiplin hanya tempelan, level kognitif soal meleset jauh, waktu model+asesmen terlalu sempit).
   - "saran": perbaikan minor/editorial atau hal yang perlu dicek ringan.

FORMAT OUTPUT JSON MURNI (tanpa markdown, tanpa teks lain):
{
  "findings": [
    {
      "severity": "kritis | penting | saran",
      "status": "salah | perlu_dicek",
      "bagian": "Nama bagian spesifik (misal: LKPD — Aktivitas Utama, Asesmen — Asesmen Akhir, atau Modul & LKPD)",
      "kutipan": "Salinan persis teks bermasalah dari dokumen, atau \"\" jika unsur hilang",
      "unsur_hilang": false,
      "masalah": "Penjelasan masalah yang lugas, objektif, dan spesifik",
      "saran": "Saran perbaikan konkret yang bisa langsung diterapkan guru",
      "bukti": [
        { "bagian": "Modul — Pendahuluan", "kutipan": "teks persis di modul", "targetTab": "modul" },
        { "bagian": "LKPD — Aktivitas Utama", "kutipan": "teks persis di lkpd", "targetTab": "lkpd" }
      ],
      "targets": [
        { "tab": "lkpd" }
      ]
    }
  ]
}`;

  const lintasAktif = Object.entries(ref.lintasDisiplinIlmu || {})
    .filter(([, v]) => typeof v === 'string' && v.trim() && v.trim() !== '-')
    .map(([k, v]) => `- ${k}: ${v}`)
    .join('\n');

  const l1Notes =
    Array.isArray(data.layer1Summary) && data.layer1Summary.length > 0
      ? `\nTEMUAN LAPIS 1 YANG SUDAH TERDETEKSI (JANGAN DIULANG):\n${data.layer1Summary
          .map((item, i) => `${i + 1}. [${item.ruleCode || 'L1'}] ${item.bagian}: ${item.masalah}`)
          .join('\n')}\n`
      : '';

  const userPrompt = `Audit dokumen RPP untuk PERTEMUAN KE-${data.pertemuanNomor} berikut berdasarkan DATA ACUAN FORM.

=== DATA ACUAN FORM (SUMBER KEBENARAN) ===
- Kurikulum: ${ref.kurikulum === 'kbc' ? 'Kurikulum Berbasis Cinta (KBC)' : 'Kurikulum Merdeka'}
- Mata Pelajaran: ${ref.mataPelajaran || '(kosong)'}
- Fase: ${ref.fase || '(kosong)'}
- Kelas: ${ref.kelas || '(kosong)'}
- Semester: ${ref.semester || '-'}
- Materi Pokok: ${ref.materi || '(kosong)'}
- Sub Materi: ${ref.subMateri || '-'}
- Alokasi Waktu Pertemuan Ini: ${data.durasiMenit} menit
- Model Pembelajaran: ${ref.modelPembelajaran || '(kosong)'}
- Metode Pembelajaran: ${(ref.metodePembelajaran || []).join(', ') || '-'}
- Dimensi Profil Lulusan (DPL): ${(ref.dimensiProfilLulusan || []).join(', ') || '-'}
- Pemahaman Bermakna: ${data.pemahamanBermakna || '(kosong)'}
- Capaian Pembelajaran (CP): ${hasCp ? ref.capaianPembelajaran : '(TIDAK DIISI — lewati pengecekan kesesuaian CP)'}
- Tujuan Pembelajaran (TP):
${ref.tujuanPembelajaran || '(kosong)'}
- Lintas Disiplin Ilmu:
${lintasAktif || '(tidak diisi)'}
${l1Notes}
=== DOKUMEN PERTEMUAN AKTIF (JSON) ===
${JSON.stringify(data.dokumen, null, 2)}

Periksa secara cermat dan kembalikan JSON { "findings": [...] }. Ingat: jika tidak ada masalah substansial, kembalikan { "findings": [] }.`;

  return { systemPrompt, userPrompt };
}

/**
 * Memulihkan objek temuan utuh dari JSON AI yang terpotong di tengah (truncated).
 */
export function recoverTruncatedAuditFindings(raw: string): {
  items: unknown[];
  wasTruncated: boolean;
} {
  const cleaned = (raw || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  if (!cleaned) return { items: [], wasTruncated: false };

  try {
    const parsed = JSON.parse(cleaned);
    if (Array.isArray(parsed)) return { items: parsed, wasTruncated: false };
    if (parsed && Array.isArray(parsed.findings)) {
      return { items: parsed.findings, wasTruncated: false };
    }
    if (parsed && Array.isArray(parsed.temuan)) {
      return { items: parsed.temuan, wasTruncated: false };
    }
    return { items: [], wasTruncated: false };
  } catch {
    const recovered: unknown[] = [];
    let inString = false;
    let escape = false;
    let depth = 0;
    let objStart = -1;
    const arrayStartIdx = cleaned.indexOf('[');
    const scanStart = arrayStartIdx >= 0 ? arrayStartIdx : 0;

    for (let i = scanStart; i < cleaned.length; i++) {
      const ch = cleaned[i];
      if (inString) {
        if (escape) {
          escape = false;
        } else if (ch === '\\') {
          escape = true;
        } else if (ch === '"') {
          inString = false;
        }
        continue;
      }
      if (ch === '"') {
        inString = true;
      } else if (ch === '{') {
        if (depth === 0) objStart = i;
        depth++;
      } else if (ch === '}') {
        depth--;
        if (depth === 0 && objStart >= 0) {
          const candidate = cleaned.slice(objStart, i + 1);
          try {
            const obj = JSON.parse(candidate);
            if (obj && typeof obj === 'object' && ('masalah' in obj || 'bagian' in obj)) {
              recovered.push(obj);
            }
          } catch {
            // abaikan fragmen rusak
          }
          objStart = -1;
        }
      }
    }
    return { items: recovered, wasTruncated: true };
  }
}
