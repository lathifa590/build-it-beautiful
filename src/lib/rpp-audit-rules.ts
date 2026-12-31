import type {
  AsesmenData,
  BabModulPreface,
  BankSoalData,
  FormData,
  JenisDokumenPertemuan,
  KegiatanSintaks,
  LKPDData,
  MateriData,
  ModulPertemuanV2,
  PertemuanData,
  PertemuanDataDetail,
  PertemuanResult,
  TahapIntiDetail,
  TahapPembelajaran,
  TindakLanjutData,
} from '@/types/modul';

// ─── Konstanta Ambang Audit Lapis 1 (mudah disesuaikan) ───────────────────────

/** Maksimal jumlah TP yang realistis per 1 JP. */
export const MAX_TP_PER_JP = 2;

/** Durasi standar 1 JP (menit) berdasarkan Fase Kurikulum Merdeka. */
export const JP_MINUTES_BY_PHASE: Record<string, number> = {
  A: 35,
  B: 35,
  C: 35,
  D: 40,
  E: 45,
  F: 45,
};

export const DEFAULT_JP_MINUTES = 40;

/** Toleransi selisih menit langkah pembelajaran terhadap alokasi waktu pertemuan. */
export const MINUTE_TOLERANCE = 0;

/** Proporsi maksimal satu huruf kunci jawaban PG sebelum dianggap timpang. */
export const MAX_SINGLE_KEY_RATIO = 0.5;

/** Jumlah soal PG minimal = MIN_PG_OPTION_MULTIPLIER * jumlah opsi (misal 4 opsi -> min 8 soal). */
export const MIN_PG_OPTION_MULTIPLIER = 2;

// ─── Skema Data Audit RPP ─────────────────────────────────────────────────────

export type AuditSeverity = 'kritis' | 'penting' | 'saran';
export type AuditStatus = 'salah' | 'perlu_dicek';
export type AuditSource = 'kode' | 'ai';
export type AuditVerdict = 'siap_dipakai' | 'perlu_revisi' | 'baru_dicek_sebagian';
export type AuditLayer2Status = 'idle' | 'running' | 'done' | 'error';
export type AuditDocTab = JenisDokumenPertemuan;

export interface AuditEvidence {
  bagian: string;
  kutipan: string;
  targetTab?: AuditDocTab;
  targetSectionKey?: string;
}

export interface AuditTarget {
  tab: AuditDocTab;
  sectionKey?: string;
  label?: string;
}

export interface AuditFinding {
  id: string;
  source: AuditSource;
  severity: AuditSeverity;
  status: AuditStatus;
  bagian: string;
  kutipan: string;
  masalah: string;
  saran: string;
  /** Bukti tambahan untuk temuan lintas dokumen (misal Modul vs LKPD vs Soal). */
  bukti?: AuditEvidence[];
  /** Target dokumen/bagian yang perlu diperbaiki (bisa lebih dari 1 untuk lintas dokumen). */
  targets?: AuditTarget[];
  ruleCode?: string;
}

export interface AuditReport {
  pertemuanId: string;
  pertemuanNomor: number;
  checkedAt: string;
  fingerprint: string;
  layer1Done: boolean;
  layer2Status: AuditLayer2Status;
  layer2Error?: string;
  /** True jika output JSON AI terpotong (wasTruncated) — status tidak boleh menjadi "Siap dipakai". */
  layer2Truncated?: boolean;
  /** Jumlah temuan AI yang dibuang karena kutipannya tidak ditemukan di dokumen. */
  droppedAiCount: number;
  findings: AuditFinding[];
}

export interface PertemuanAuditInput {
  pertemuan: PertemuanResult;
  formData: FormData;
  modulPreface?: BabModulPreface;
  /** Override durasi 1 JP dari pengaturan Workspace (jika ada). */
  jpMinutesOverride?: number;
}

export interface PersistedAuditEntry {
  report: AuditReport;
  ignoredIds: string[];
}

// ─── Helper Parsing & Kalkulasi ───────────────────────────────────────────────

/** Menentukan durasi 1 JP (menit) berdasarkan override, Fase, atau Kelas. */
export function getJpMinutesForJenjang(
  fase?: string,
  kelas?: string,
  override?: number,
): number {
  if (typeof override === 'number' && Number.isFinite(override) && override > 0) {
    return override;
  }
  const faseRaw = (fase || '').toUpperCase();
  const faseMatch = faseRaw.match(/\b([A-F])\b/) || faseRaw.match(/FASE\s*([A-F])/);
  if (faseMatch && JP_MINUTES_BY_PHASE[faseMatch[1]]) {
    return JP_MINUTES_BY_PHASE[faseMatch[1]];
  }

  const k = (kelas || '').toUpperCase();
  if (/\b(X|XI|XII|10|11|12)\b/.test(k) || k.includes('SMA') || k.includes('SMK') || k.includes('MA')) {
    return 45;
  }
  if (/\b(VII|VIII|IX|7|8|9)\b/.test(k) || k.includes('SMP') || k.includes('MTS')) {
    return 40;
  }
  if (/\b(I|II|III|IV|V|VI|1|2|3|4|5|6)\b/.test(k) || k.includes('SD') || k.includes('MI')) {
    return 35;
  }
  return DEFAULT_JP_MINUTES;
}

/** Parsing string durasi menjadi angka menit (misal "2 x 45 menit" -> 90, "15'" -> 15). */
export function parseMinutes(durasi?: string | number | null): number {
  if (typeof durasi === 'number') {
    return Number.isFinite(durasi) && durasi > 0 ? Math.round(durasi) : 0;
  }
  if (!durasi || typeof durasi !== 'string') return 0;
  const text = durasi.trim();
  if (!text) return 0;

  // Format perkalian: "2 x 45 menit" atau "2×40 mnt"
  const mult = text.match(/(\d+)\s*[x×*]\s*(\d+)/i);
  if (mult) {
    return Number(mult[1]) * Number(mult[2]);
  }

  // Format angka diikuti menit/mnt/m/'
  const explicit = text.match(/(\d+)\s*(?:menit|mnt|min|')/i);
  if (explicit) {
    return Number(explicit[1]);
  }

  // Fallback angka pertama jika string hanya angka atau rentang "10-15"
  const plain = text.match(/^(\d+)$/);
  if (plain) {
    return Number(plain[1]);
  }
  const anyNum = text.match(/(\d+)/);
  return anyNum ? Number(anyNum[1]) : 0;
}

/** Memecah string Tujuan Pembelajaran (TP) menjadi array item non-kosong. */
export function parseTpList(raw?: string | null): string[] {
  if (!raw || typeof raw !== 'string') return [];
  const trimmed = raw.trim();
  if (!trimmed) return [];

  // Pecah berdasarkan baris baru terlebih dahulu
  const lines = trimmed
    .split(/\r?\n+/)
    .map((line) => line.trim())
    .filter(Boolean);

  if (lines.length > 1) {
    return lines
      .map((line) => line.replace(/^(?:TP\s*\d+[\s.:)-]*|\d+[.)]\s*|[-•*]\s*)/i, '').trim())
      .filter((line) => line.length > 0);
  }

  // Jika 1 baris tapi berisi beberapa nomor: "(1) ...; (2) ..." atau "1. ... 2. ..." atau "TP1: ... TP2: ..."
  const multiInline = trimmed.split(/(?=(?:^|\s)(?:TP\s*\d+\s*[:.)]|\(\d+\)\s*|\d+\.\s+))/i)
    .map((s) => s.replace(/^(?:TP\s*\d+\s*[:.)]|\(\d+\)|\d+\.)\s*/i, '').replace(/[;]\s*$/, '').trim())
    .filter(Boolean);

  return multiInline.length > 0 ? multiInline : [trimmed];
}

function isDetailModul(modul: ModulPertemuanV2): modul is PertemuanDataDetail {
  return 'tahap_awal' in modul || 'tahap_inti' in modul || 'tahap_penutup' in modul;
}

function sumKegiatanSintaksMinutes(kegiatan?: KegiatanSintaks[]): number {
  if (!Array.isArray(kegiatan) || kegiatan.length === 0) return 0;
  let total = 0;
  for (const k of kegiatan) {
    const kMin = parseMinutes(k?.durasi);
    if (kMin > 0) {
      total += kMin;
    } else if (Array.isArray(k?.sub_kegiatan) && k.sub_kegiatan.length > 0) {
      total += k.sub_kegiatan.reduce((acc, sub) => acc + parseMinutes(sub?.durasi), 0);
    }
  }
  return total;
}

function getTahapMinutes(tahap?: TahapPembelajaran | TahapIntiDetail): {
  effective: number;
  declaredTotal: number;
  childTotal: number;
} {
  if (!tahap) return { effective: 0, declaredTotal: 0, childTotal: 0 };
  const declaredTotal = parseMinutes(tahap.durasi_total);

  let childTotal = 0;
  const intiTahap = tahap as TahapIntiDetail;
  if (Array.isArray(intiTahap.fase_pembelajaran) && intiTahap.fase_pembelajaran.length > 0) {
    for (const fase of intiTahap.fase_pembelajaran) {
      const fMin = parseMinutes(fase?.durasi);
      if (fMin > 0) {
        childTotal += fMin;
      } else {
        childTotal += sumKegiatanSintaksMinutes(fase?.sintaks);
      }
    }
  } else if (Array.isArray(tahap.kegiatan) && tahap.kegiatan.length > 0) {
    childTotal = sumKegiatanSintaksMinutes(tahap.kegiatan);
  }

  const effective = childTotal > 0 ? childTotal : declaredTotal;
  return { effective, declaredTotal, childTotal };
}

export interface ModulMinutesResult {
  total: number;
  breakdown: string[];
  tahapMismatches: Array<{
    namaTahap: string;
    declared: number;
    childSum: number;
  }>;
}

/** Menghitung total menit langkah pembelajaran pada Modul (format detail maupun legacy). */
export function calculateModulStepsMinutes(modul?: ModulPertemuanV2): ModulMinutesResult {
  if (!modul) return { total: 0, breakdown: [], tahapMismatches: [] };

  if (isDetailModul(modul)) {
    const awal = getTahapMinutes(modul.tahap_awal);
    const inti = getTahapMinutes(modul.tahap_inti);
    const penutup = getTahapMinutes(modul.tahap_penutup);

    const breakdown: string[] = [];
    if (awal.effective > 0) breakdown.push(`Pendahuluan ${awal.effective} mnt`);
    if (inti.effective > 0) breakdown.push(`Inti ${inti.effective} mnt`);
    if (penutup.effective > 0) breakdown.push(`Penutup ${penutup.effective} mnt`);

    const tahapMismatches: ModulMinutesResult['tahapMismatches'] = [];
    const pairs: Array<[string, { declaredTotal: number; childTotal: number }]> = [
      ['Pendahuluan', awal],
      ['Kegiatan Inti', inti],
      ['Penutup', penutup],
    ];
    for (const [nama, data] of pairs) {
      if (
        data.declaredTotal > 0 &&
        data.childTotal > 0 &&
        Math.abs(data.declaredTotal - data.childTotal) > MINUTE_TOLERANCE
      ) {
        tahapMismatches.push({
          namaTahap: nama,
          declared: data.declaredTotal,
          childSum: data.childTotal,
        });
      }
    }

    return {
      total: awal.effective + inti.effective + penutup.effective,
      breakdown,
      tahapMismatches,
    };
  }

  // Legacy format: PertemuanData (pembukaan / inti / penutup)
  const legacy = modul as PertemuanData;
  const pembukaanMin = (legacy.pembukaan || []).reduce((acc, s) => acc + parseMinutes(s?.durasi), 0);
  const intiMin = (legacy.inti || []).reduce((acc, s) => acc + parseMinutes(s?.durasi), 0);
  const penutupMin = (legacy.penutup || []).reduce((acc, s) => acc + parseMinutes(s?.durasi), 0);

  const breakdown: string[] = [];
  if (pembukaanMin > 0) breakdown.push(`Pembukaan ${pembukaanMin} mnt`);
  if (intiMin > 0) breakdown.push(`Inti ${intiMin} mnt`);
  if (penutupMin > 0) breakdown.push(`Penutup ${penutupMin} mnt`);

  return {
    total: pembukaanMin + intiMin + penutupMin,
    breakdown,
    tahapMismatches: [],
  };
}

// ─── Status Verdict & Fingerprint ─────────────────────────────────────────────

/**
 * Menghitung status akhir dokumen berdasarkan hasil Lapis 1 & Lapis 2.
 * Aturan:
 * - "Perlu revisi" jika ada temuan aktif (tidak diabaikan) ber-severity kritis atau penting.
 * - "Siap dipakai" HANYA jika Lapis 1 DAN Lapis 2 selesai tanpa temuan kritis/penting aktif.
 * - "Baru dicek sebagian" jika belum ada temuan kritis/penting, tetapi Lapis 2 belum jalan atau gagal.
 */
export function computeAuditVerdict(
  report: Pick<AuditReport, 'layer1Done' | 'layer2Status' | 'layer2Truncated' | 'findings'> & {
    droppedAiCount?: number;
  },
  ignoredIds: string[] = [],
): AuditVerdict {
  const ignoredSet = new Set(ignoredIds);
  const activeFindings = report.findings.filter((f) => !ignoredSet.has(f.id));
  const hasBlocking = activeFindings.some(
    (f) => f.severity === 'kritis' || f.severity === 'penting',
  );

  if (hasBlocking) return 'perlu_revisi';
  if (
    report.layer1Done &&
    report.layer2Status === 'done' &&
    !report.layer2Truncated &&
    (report.droppedAiCount ?? 0) === 0
  ) {
    return 'siap_dipakai';
  }
  return 'baru_dicek_sebagian';
}

/** Hash deterministik cepat (FNV-1a 32-bit hex) untuk mendeteksi perubahan dokumen. */
function fnv1aHash(str: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

/** Menghasilkan sidik jari konten pertemuan aktif agar hasil audit bisa ditandai usang jika dokumen berubah. */
export function computeAuditFingerprint(input: PertemuanAuditInput): string {
  const { pertemuan, formData, modulPreface } = input;
  const payload = {
    id: pertemuan.id,
    nomor: pertemuan.nomor,
    durasiMenit: pertemuan.durasiMenit,
    durasiLabel: pertemuan.durasiLabel ?? '',
    form: {
      mataPelajaran: formData.mataPelajaran,
      materi: formData.materi,
      subMateri: formData.subMateri,
      fase: formData.fase,
      kelas: formData.kelas,
      capaianPembelajaran: formData.capaianPembelajaran,
      tujuanPembelajaran: formData.tujuanPembelajaran,
      modelPembelajaran: formData.modelPembelajaran,
      metodePembelajaran: formData.metodePembelajaran,
      dimensiProfilLulusan: formData.dimensiProfilLulusan,
      lintasDisiplinIlmu: formData.lintasDisiplinIlmu,
    },
    preface: modulPreface?.pemahaman_bermakna ?? '',
    dokumen: pertemuan.dokumen,
  };
  return fnv1aHash(JSON.stringify(payload));
}

// ─── Lapis 1: Pemeriksaan Deterministik (Kode, 0 Kuota AI) ────────────────────

function extractFormulaDenominator(rumus?: string): number | null {
  if (!rumus) return null;
  // Cari pola "/ 100" atau "÷ 20" atau "dibagi 40" sebelum "x 100"
  const match = rumus.match(/(?:\/|÷|dibagi)\s*(\d+(?:[.,]\d+)?)/i);
  if (!match) return null;
  const num = Number(match[1].replace(',', '.'));
  return Number.isFinite(num) && num > 0 ? num : null;
}

function isPgQuestion(tipe?: string, opsi?: string[]): boolean {
  if (!Array.isArray(opsi) || opsi.length < 2) return false;
  const t = (tipe || '').toLowerCase();
  if (t.includes('kompleks') || t.includes('mcma') || t.includes('multiple')) return false;
  return (
    t.includes('pg') ||
    t.includes('pilihan ganda') ||
    t.includes('pilgan') ||
    t === ''
  );
}

function extractSingleOptionLetter(kunci: string | string[] | undefined, optionCount: number): string | null {
  if (!kunci || Array.isArray(kunci)) return null;
  const trimmed = kunci.trim().toUpperCase();
  const match = trimmed.match(/^([A-E])(?:[\s.):-]|$)/);
  if (!match) return null;
  const idx = match[1].charCodeAt(0) - 65;
  return idx >= 0 && idx < optionCount ? match[1] : null;
}

type JenjangGroup = 'SD' | 'SMP' | 'SMA';

const ROMAN_TO_GRADE: Record<string, number> = {
  I: 1,
  II: 2,
  III: 3,
  IV: 4,
  V: 5,
  VI: 6,
  VII: 7,
  VIII: 8,
  IX: 9,
  X: 10,
  XI: 11,
  XII: 12,
};

function parseGradeNumber(raw?: string): number | null {
  if (!raw) return null;
  const upper = raw.toUpperCase();
  const roman = upper.match(/\b(XII|XI|IX|VIII|VII|VI|IV|III|II|X|V|I)\b/);
  if (roman && ROMAN_TO_GRADE[roman[1]]) return ROMAN_TO_GRADE[roman[1]];
  const arabic = upper.match(/\b(12|11|10|[1-9])\b/);
  if (arabic) return Number(arabic[1]);
  return null;
}

function parseFaseLetter(raw?: string): string | null {
  if (!raw) return null;
  const upper = raw.toUpperCase();
  const match = upper.match(/\bFASE\s+([A-F])\b/) || upper.match(/^\s*([A-F])\s*$/);
  return match ? match[1] : null;
}

function gradeToFase(grade: number): string {
  if (grade <= 2) return 'A';
  if (grade <= 4) return 'B';
  if (grade <= 6) return 'C';
  if (grade <= 9) return 'D';
  if (grade === 10) return 'E';
  return 'F';
}

function faseToJenjangGroup(fase: string): JenjangGroup {
  if (fase === 'A' || fase === 'B' || fase === 'C') return 'SD';
  if (fase === 'D') return 'SMP';
  return 'SMA';
}

function tokenToJenjangGroup(token: string): JenjangGroup | null {
  const t = token.toUpperCase();
  if (t.startsWith('SD') || t === 'MI') return 'SD';
  if (t.startsWith('SMP') || t.startsWith('MTS')) return 'SMP';
  if (t.startsWith('SMA') || t.startsWith('SMK') || t === 'MA') return 'SMA';
  return null;
}

function extractMatchSnippet(text: string, index: number, length: number): string {
  const start = Math.max(0, text.lastIndexOf('.', index) + 1);
  const nextDot = text.indexOf('.', index + length);
  const end = nextDot >= 0 ? nextDot + 1 : text.length;
  const snippet = text.slice(start, end).replace(/\s+/g, ' ').trim();
  if (snippet.length <= 180) return snippet;
  const half = 70;
  const sliceStart = Math.max(0, index - half);
  const sliceEnd = Math.min(text.length, index + length + half);
  return text.slice(sliceStart, sliceEnd).replace(/\s+/g, ' ').trim();
}

const SYNTAX_FASE_BEFORE_RE = /\b(?:sintaks|tahap|langkah|model)\s*$/i;
const SYNTAX_FASE_AFTER_RE =
  /^\s*(?:[:–—-]\s*|\(\s*)(?:orientasi|stimulasi|identifikasi|pengumpulan|pengolahan|pembuktian|generalisasi|menarik\s+kesimpulan|evaluasi|refleksi|perencanaan|pelaksanaan|penyelidikan|diskusi|presentasi|eksplorasi|elaborasi|konfirmasi|sintaks|pendahuluan|inti|penutup)\b/i;

function stripOwnSchoolName(text: string, schoolName?: string): string {
  const trimmed = (schoolName || '').trim();
  if (!trimmed || trimmed.length < 3) return text;
  const escaped = trimmed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return text.replace(new RegExp(escaped, 'gi'), ' ');
}

function detectJenjangMismatchesInText(
  rawText: string,
  expectedFase: string | null,
  expectedGrade: number | null,
  expectedGroup: JenjangGroup | null,
  ownSchoolName?: string,
): Array<{ mentioned: string; snippet: string }> {
  const text = stripOwnSchoolName(rawText, ownSchoolName);
  const results: Array<{ mentioned: string; snippet: string }> = [];
  const seenKeys = new Set<string>();

  const record = (key: string, mentioned: string, idx: number, len: number) => {
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    results.push({ mentioned, snippet: extractMatchSnippet(text, idx, len) });
  };

  // 1. Cek penyebutan Fase A-F (abaikan penyebutan "Fase" pada sintaks model pembelajaran)
  if (expectedFase) {
    const faseRe = /\bfase\s+([A-F])\b/gi;
    let m: RegExpExecArray | null;
    while ((m = faseRe.exec(text)) !== null) {
      const foundFase = m[1].toUpperCase();
      if (foundFase === expectedFase) continue;
      const before = text.slice(Math.max(0, m.index - 20), m.index);
      const after = text.slice(m.index + m[0].length, m.index + m[0].length + 40);
      if (SYNTAX_FASE_BEFORE_RE.test(before) || SYNTAX_FASE_AFTER_RE.test(after)) {
        continue;
      }
      record(`fase:${foundFase}`, m[0], m.index, m[0].length);
    }
  }

  // 2. Cek penyebutan Kelas I-XII / 1-12
  if (expectedGrade !== null || expectedFase) {
    const kelasRe = /\bkelas\s+(XII|XI|IX|VIII|VII|VI|IV|III|II|X|V|I|12|11|10|[1-9])\b/gi;
    let m: RegExpExecArray | null;
    while ((m = kelasRe.exec(text)) !== null) {
      const foundGrade = parseGradeNumber(m[1]);
      if (foundGrade === null) continue;
      const mismatchGrade = expectedGrade !== null && foundGrade !== expectedGrade;
      const mismatchFase = expectedFase !== null && gradeToFase(foundGrade) !== expectedFase;
      if (mismatchGrade || mismatchFase) {
        record(`kelas:${foundGrade}`, m[0], m.index, m[0].length);
      }
    }
  }

  // 3. Cek penyebutan Jenjang (SD/MI, SMP/MTs, SMA/SMK/MA) dengan konteks agar minim false-positive
  if (expectedGroup) {
    const jenjangContextRe =
      /\b(?:tingkat|jenjang|murid|siswa|peserta\s+didik|anak)\s+(SD\/MI|SMP\/MTs|SMA\/MA|SMA\/SMK|SMK\/MAK|SD|MI|SMP|MTs|SMA|SMK|MA)\b|\b(SD\/MI|SMP\/MTs|SMA\/MA|SMA\/SMK|SMK\/MAK)\b/gi;
    let m: RegExpExecArray | null;
    while ((m = jenjangContextRe.exec(text)) !== null) {
      const rawToken = m[1] || m[2];
      if (!rawToken) continue;
      const foundGroup = tokenToJenjangGroup(rawToken);
      if (foundGroup && foundGroup !== expectedGroup) {
        record(`jenjang:${foundGroup}`, m[0], m.index, m[0].length);
      }
    }
  }

  return results;
}

/**
 * Menjalankan seluruh pemeriksaan Lapis 1 (deterministik, tanpa AI) pada satu pertemuan aktif.
 */
export function runLayer1Audit(input: PertemuanAuditInput): AuditFinding[] {
  const { pertemuan, formData, modulPreface, jpMinutesOverride } = input;
  const findings: AuditFinding[] = [];
  const doc = pertemuan.dokumen;

  const pushFinding = (f: Omit<AuditFinding, 'id' | 'source'>) => {
    const idx = findings.length + 1;
    findings.push({
      id: `l1-${f.ruleCode ?? 'rule'}-${idx}`,
      source: 'kode',
      ...f,
    });
  };

  // ── 1. Cek Total Menit Langkah Pembelajaran = Alokasi Waktu Pertemuan ──────
  const allocatedMinutes =
    pertemuan.durasiMenit > 0
      ? pertemuan.durasiMenit
      : parseMinutes(pertemuan.durasiLabel || doc.modul?.durasi);

  if (doc.modul && allocatedMinutes > 0) {
    const stepCalc = calculateModulStepsMinutes(doc.modul);
    if (stepCalc.total === 0) {
      pushFinding({
        ruleCode: 'L1_DURATION_EMPTY',
        severity: 'kritis',
        status: 'salah',
        bagian: 'Modul — Langkah Pembelajaran',
        kutipan: `Alokasi waktu: ${allocatedMinutes} menit`,
        masalah: 'Durasi pada langkah-langkah pembelajaran belum terisi atau terbaca 0 menit.',
        saran: `Lengkapi durasi Pendahuluan, Kegiatan Inti, dan Penutup agar jumlahnya tepat ${allocatedMinutes} menit.`,
        targets: [{ tab: 'modul', sectionKey: 'langkah_pembelajaran', label: 'Langkah Pembelajaran' }],
      });
    } else if (Math.abs(stepCalc.total - allocatedMinutes) > MINUTE_TOLERANCE) {
      const selisih = stepCalc.total - allocatedMinutes;
      const arah = selisih > 0 ? `kelebihan ${selisih} menit` : `kekurangan ${Math.abs(selisih)} menit`;
      pushFinding({
        ruleCode: 'L1_DURATION_MISMATCH',
        severity: 'kritis',
        status: 'salah',
        bagian: 'Modul — Langkah Pembelajaran',
        kutipan: `${stepCalc.breakdown.join(' + ')} = ${stepCalc.total} menit (alokasi ${allocatedMinutes} menit)`,
        masalah: `Total durasi langkah pembelajaran (${stepCalc.total} menit) tidak cocok dengan alokasi waktu Pertemuan ${pertemuan.nomor} (${allocatedMinutes} menit), ${arah}.`,
        saran: `Sesuaikan durasi pada Pendahuluan, Kegiatan Inti, atau Penutup agar totalnya tepat ${allocatedMinutes} menit.`,
        targets: [{ tab: 'modul', sectionKey: 'langkah_pembelajaran', label: 'Langkah Pembelajaran' }],
      });
    }

    for (const mm of stepCalc.tahapMismatches) {
      pushFinding({
        ruleCode: 'L1_TAHAP_SUBDURATION_MISMATCH',
        severity: 'penting',
        status: 'salah',
        bagian: `Modul — ${mm.namaTahap}`,
        kutipan: `Durasi tertulis ${mm.declared} menit, tetapi jumlah sub-kegiatan ${mm.childSum} menit`,
        masalah: `Durasi total pada tahap ${mm.namaTahap} (${mm.declared} menit) berbeda dengan jumlah durasi rincian kegiatannya (${mm.childSum} menit).`,
        saran: `Samakan durasi total tahap ${mm.namaTahap} dengan jumlah menit rincian kegiatannya.`,
        targets: [{ tab: 'modul', sectionKey: 'langkah_pembelajaran', label: `Tahap ${mm.namaTahap}` }],
      });
    }
  }

  // ── 2. Cek Kepadatan Jumlah TP terhadap Durasi Pertemuan ───────────────────
  const tpList = parseTpList(formData.tujuanPembelajaran);
  const jpMinutes = getJpMinutesForJenjang(formData.fase, formData.kelas, jpMinutesOverride);
  if (tpList.length > 0 && allocatedMinutes > 0) {
    const jpCount = Math.max(1, allocatedMinutes / jpMinutes);
    const maxRecommendedTp = Math.max(1, Math.floor(jpCount * MAX_TP_PER_JP));
    if (tpList.length > maxRecommendedTp) {
      const severity: AuditSeverity =
        tpList.length >= maxRecommendedTp * 2 ? 'kritis' : 'penting';
      pushFinding({
        ruleCode: 'L1_TP_OVERLOAD',
        severity,
        status: 'perlu_dicek',
        bagian: 'Modul — Tujuan Pembelajaran',
        kutipan: tpList.slice(0, 3).join('; ') + (tpList.length > 3 ? ` ... (total ${tpList.length} TP)` : ''),
        masalah: `Terdapat ${tpList.length} Tujuan Pembelajaran untuk durasi ${allocatedMinutes} menit (~${Number(jpCount.toFixed(1))} JP, 1 JP = ${jpMinutes} menit). Ambang ideal maksimal ${maxRecommendedTp} TP (${MAX_TP_PER_JP} TP/JP).`,
        saran: `Kurangi atau pecah TP ke beberapa pertemuan agar guru cukup waktu mengajarkan dan menilai setiap TP secara tuntas (maksimal ${maxRecommendedTp} TP untuk durasi ini).`,
        targets: [{ tab: 'modul', sectionKey: 'tujuan_pembelajaran', label: 'Tujuan Pembelajaran' }],
      });
    }
  }

  // ── 3. Cek Sebaran Kunci Jawaban PG (Hanya jika soal PG >= 2x jumlah opsi) ─
  const soalDoc: BankSoalData | undefined = doc.soal;
  if (soalDoc && Array.isArray(soalDoc.daftar_soal) && soalDoc.daftar_soal.length > 0) {
    const pgItems = soalDoc.daftar_soal.filter((item) => isPgQuestion(item.tipe, item.opsi));
    if (pgItems.length > 0) {
      // Ambil jumlah opsi terbanyak/dominan (biasanya 4 untuk SD/SMP, 5 untuk SMA)
      const optionCount = Math.min(
        5,
        Math.max(2, pgItems[0].opsi?.length ?? 4),
      );
      const minRequiredPg = MIN_PG_OPTION_MULTIPLIER * optionCount;

      if (pgItems.length >= minRequiredPg) {
        const letters = ['A', 'B', 'C', 'D', 'E'].slice(0, optionCount);
        const counts: Record<string, number> = {};
        for (const l of letters) counts[l] = 0;

        let validKeyCount = 0;
        for (const item of pgItems) {
          const letter = extractSingleOptionLetter(item.kunci, optionCount);
          if (letter) {
            counts[letter] = (counts[letter] || 0) + 1;
            validKeyCount++;
          }
        }

        if (validKeyCount >= minRequiredPg) {
          const distText = letters.map((l) => `${l}:${counts[l]}`).join(', ');
          const dominant = letters.find((l) => counts[l] / validKeyCount > MAX_SINGLE_KEY_RATIO);
          const unused = letters.filter((l) => counts[l] === 0);

          if (dominant || unused.length > 0) {
            const reasons: string[] = [];
            if (dominant) {
              const pct = Math.round((counts[dominant] / validKeyCount) * 100);
              reasons.push(`opsi ${dominant} mendominasi ${pct}% (${counts[dominant]}/${validKeyCount} soal)`);
            }
            if (unused.length > 0) {
              reasons.push(`opsi ${unused.join(', ')} tidak pernah menjadi kunci jawaban`);
            }

            pushFinding({
              ruleCode: 'L1_PG_KEY_IMBALANCE',
              severity: 'saran',
              status: 'perlu_dicek',
              bagian: 'Bank Soal — Sebaran Kunci PG',
              kutipan: `Distribusi kunci (${validKeyCount} soal PG): ${distText}`,
              masalah: `Sebaran kunci jawaban Pilihan Ganda kurang merata: ${reasons.join(' dan ')}.`,
              saran: 'Acak posisi jawaban benar pada beberapa soal agar pola kunci tidak mudah ditebak siswa.',
              targets: [{ tab: 'soal', sectionKey: 'daftar_soal', label: 'Daftar Soal PG' }],
            });
          }
        }
      }
    }
  }

  // ── 4. Cek Konsistensi Skor, Rubrik, dan Rumus Nilai ───────────────────────
  const asesmenDoc: AsesmenData | undefined = doc.asesmen;
  if (asesmenDoc?.asesmen_akhir) {
    const akhir = asesmenDoc.asesmen_akhir;
    const soalAkhir = Array.isArray(akhir.soal) ? akhir.soal : [];
    const declaredTotal = Number(akhir.pedoman_penskoran?.skor_total ?? 0);
    const rumus = (akhir.pedoman_penskoran?.rumus_nilai || '').trim();

    if (soalAkhir.length > 0) {
      const sumSkor = soalAkhir.reduce((acc, s) => acc + (Number(s?.skor) || 0), 0);
      if (declaredTotal > 0 && sumSkor !== declaredTotal) {
        pushFinding({
          ruleCode: 'L1_ASESMEN_SCORE_MISMATCH',
          severity: 'kritis',
          status: 'salah',
          bagian: 'Asesmen — Asesmen Akhir (Pedoman Penskoran)',
          kutipan: `Skor total tertulis: ${declaredTotal}, jumlah skor tiap soal: ${sumSkor}`,
          masalah: `Total skor pada pedoman penskoran (${declaredTotal}) tidak sama dengan jumlah skor seluruh soal asesmen akhir (${sumSkor}).`,
          saran: `Perbarui skor_total menjadi ${sumSkor} atau sesuaikan bobot skor tiap soal agar jumlahnya ${declaredTotal}.`,
          targets: [{ tab: 'asesmen', sectionKey: 'asesmen_akhir', label: 'Asesmen Akhir' }],
        });
      }

      const denom = extractFormulaDenominator(rumus);
      const expectedTotal = sumSkor > 0 ? sumSkor : declaredTotal;
      if (denom && expectedTotal > 0 && denom !== expectedTotal) {
        pushFinding({
          ruleCode: 'L1_ASESMEN_FORMULA_MISMATCH',
          severity: 'penting',
          status: 'salah',
          bagian: 'Asesmen — Rumus Nilai',
          kutipan: rumus,
          masalah: `Pembagi pada rumus nilai (${denom}) tidak cocok dengan total skor maksimal asesmen (${expectedTotal}).`,
          saran: `Ubah pembagi pada rumus nilai menjadi ${expectedTotal} (misal: (Skor Perolehan / ${expectedTotal}) × 100).`,
          targets: [{ tab: 'asesmen', sectionKey: 'asesmen_akhir', label: 'Rumus Nilai Asesmen' }],
        });
      }
    }

    if (!rumus) {
      pushFinding({
        ruleCode: 'L1_ASESMEN_FORMULA_EMPTY',
        severity: 'penting',
        status: 'salah',
        bagian: 'Asesmen — Pedoman Penskoran',
        kutipan: '',
        masalah: 'Rumus perhitungan nilai pada Asesmen Akhir masih kosong.',
        saran: 'Tambahkan rumus nilai yang jelas, misalnya: (Skor Perolehan / Skor Maksimal) × 100.',
        targets: [{ tab: 'asesmen', sectionKey: 'asesmen_akhir', label: 'Pedoman Penskoran' }],
      });
    }

    const hasProsesRubrik = Array.isArray(asesmenDoc.asesmen_proses?.rubrik) && asesmenDoc.asesmen_proses.rubrik.length > 0;
    const hasAkhirRubrik = Array.isArray(akhir.rubrik) && akhir.rubrik.length > 0;
    if (!hasProsesRubrik && !hasAkhirRubrik) {
      pushFinding({
        ruleCode: 'L1_ASESMEN_RUBRIK_EMPTY',
        severity: 'penting',
        status: 'salah',
        bagian: 'Asesmen — Rubrik Penilaian',
        kutipan: '',
        masalah: 'Rubrik penilaian belum tersedia baik pada Asesmen Proses maupun Asesmen Akhir.',
        saran: 'Tambahkan minimal satu rubrik penilaian dengan kriteria skor yang jelas.',
        targets: [{ tab: 'asesmen', sectionKey: 'rubrik', label: 'Rubrik Asesmen' }],
      });
    }
  }

  if (soalDoc && Array.isArray(soalDoc.daftar_soal) && soalDoc.daftar_soal.length > 0) {
    const sumSoalSkor = soalDoc.daftar_soal.reduce((acc, s) => acc + (Number(s?.skor) || 0), 0);
    const maxSkor = Number(soalDoc.pedoman_penilaian?.skor_maksimal ?? 0);
    const rumusSoal = (soalDoc.pedoman_penilaian?.rumus || '').trim();

    if (maxSkor > 0 && sumSoalSkor !== maxSkor) {
      pushFinding({
        ruleCode: 'L1_SOAL_SCORE_MISMATCH',
        severity: 'kritis',
        status: 'salah',
        bagian: 'Bank Soal — Pedoman Penilaian',
        kutipan: `Skor maksimal tertulis: ${maxSkor}, jumlah skor butir soal: ${sumSoalSkor}`,
        masalah: `Skor maksimal pada pedoman penilaian Bank Soal (${maxSkor}) tidak sama dengan jumlah skor seluruh butir soal (${sumSoalSkor}).`,
        saran: `Samakan skor maksimal menjadi ${sumSoalSkor} atau sesuaikan skor tiap butir soal.`,
        targets: [{ tab: 'soal', sectionKey: 'pedoman_penilaian', label: 'Pedoman Penilaian Soal' }],
      });
    }

    const denomSoal = extractFormulaDenominator(rumusSoal);
    const expectedSoalTotal = sumSoalSkor > 0 ? sumSoalSkor : maxSkor;
    if (denomSoal && expectedSoalTotal > 0 && denomSoal !== expectedSoalTotal) {
      pushFinding({
        ruleCode: 'L1_SOAL_FORMULA_MISMATCH',
        severity: 'penting',
        status: 'salah',
        bagian: 'Bank Soal — Rumus Penilaian',
        kutipan: rumusSoal,
        masalah: `Pembagi pada rumus nilai Bank Soal (${denomSoal}) tidak sesuai dengan total skor maksimal (${expectedSoalTotal}).`,
        saran: `Sesuaikan pembagi rumus menjadi ${expectedSoalTotal}.`,
        targets: [{ tab: 'soal', sectionKey: 'pedoman_penilaian', label: 'Rumus Nilai Soal' }],
      });
    }
  }

  // ── 5. Cek Bagian Wajib Kosong ─────────────────────────────────────────────
  if (!(formData.mataPelajaran || '').trim() || !(formData.materi || '').trim()) {
    pushFinding({
      ruleCode: 'L1_MISSING_IDENTITY',
      severity: 'kritis',
      status: 'salah',
      bagian: 'Modul — Identitas Dasar',
      kutipan: '',
      masalah: 'Mata Pelajaran atau Materi Pokok pada identitas modul masih kosong.',
      saran: 'Lengkapi Mata Pelajaran dan Materi Pokok pada formulir Identifikasi.',
      targets: [{ tab: 'modul', sectionKey: 'identitas', label: 'Identitas Modul' }],
    });
  }

  if (tpList.length === 0) {
    pushFinding({
      ruleCode: 'L1_MISSING_TP',
      severity: 'kritis',
      status: 'salah',
      bagian: 'Modul — Tujuan Pembelajaran',
      kutipan: '',
      masalah: 'Tujuan Pembelajaran (TP) masih kosong.',
      saran: 'Isi minimal satu Tujuan Pembelajaran yang terukur dan sesuai Capaian Pembelajaran.',
      targets: [{ tab: 'modul', sectionKey: 'tujuan_pembelajaran', label: 'Tujuan Pembelajaran' }],
    });
  }

  if (!doc.modul) {
    pushFinding({
      ruleCode: 'L1_MISSING_MODUL',
      severity: 'kritis',
      status: 'salah',
      bagian: 'Modul — Langkah Pembelajaran',
      kutipan: '',
      masalah: `Dokumen Modul untuk Pertemuan ${pertemuan.nomor} belum tersedia.`,
      saran: 'Generate dokumen Modul terlebih dahulu sebelum melakukan audit menyeluruh.',
      targets: [{ tab: 'modul', label: 'Modul Ajar' }],
    });
  } else if (isDetailModul(doc.modul)) {
    const emptyStages: string[] = [];
    if (!doc.modul.tahap_awal || (doc.modul.tahap_awal.kegiatan || []).length === 0) {
      emptyStages.push('Pendahuluan');
    }
    const inti = doc.modul.tahap_inti as TahapIntiDetail | undefined;
    const hasInti =
      (Array.isArray(inti?.fase_pembelajaran) && inti.fase_pembelajaran.length > 0) ||
      (Array.isArray(inti?.kegiatan) && inti.kegiatan.length > 0);
    if (!hasInti) emptyStages.push('Kegiatan Inti');
    if (!doc.modul.tahap_penutup || (doc.modul.tahap_penutup.kegiatan || []).length === 0) {
      emptyStages.push('Penutup');
    }

    if (emptyStages.length > 0) {
      pushFinding({
        ruleCode: 'L1_MISSING_STEPS',
        severity: 'kritis',
        status: 'salah',
        bagian: 'Modul — Langkah Pembelajaran',
        kutipan: '',
        masalah: `Tahap langkah pembelajaran berikut masih kosong: ${emptyStages.join(', ')}.`,
        saran: 'Lengkapi rangkaian langkah Pendahuluan, Kegiatan Inti, dan Penutup.',
        targets: [{ tab: 'modul', sectionKey: 'langkah_pembelajaran', label: 'Langkah Pembelajaran' }],
      });
    }
  }

  if (!(modulPreface?.pemahaman_bermakna || '').trim()) {
    pushFinding({
      ruleCode: 'L1_MISSING_PEMAHAMAN_BERMAKNA',
      severity: 'saran',
      status: 'perlu_dicek',
      bagian: 'Modul — Pemahaman Bermakna',
      kutipan: '',
      masalah: 'Bagian Pemahaman Bermakna belum terisi.',
      saran: 'Tambahkan 1–2 kalimat pemahaman bermakna agar murid memahami relevansi materi dengan kehidupan nyata.',
      targets: [{ tab: 'modul', sectionKey: 'pemahaman_bermakna', label: 'Pemahaman Bermakna' }],
    });
  }

  // Cek kelengkapan dokumen turunan yang sudah ada
  const lkpdDoc: LKPDData | undefined = doc.lkpd;
  if (lkpdDoc) {
    if (!Array.isArray(lkpdDoc.aktivitas_utama) || lkpdDoc.aktivitas_utama.length === 0) {
      pushFinding({
        ruleCode: 'L1_LKPD_EMPTY_ACTIVITIES',
        severity: 'kritis',
        status: 'salah',
        bagian: 'LKPD — Aktivitas Utama',
        kutipan: '',
        masalah: 'Daftar aktivitas utama pada LKPD masih kosong.',
        saran: 'Tambahkan minimal satu aktivitas terstruktur lengkap dengan instruksi dan pertanyaan kunci.',
        targets: [{ tab: 'lkpd', sectionKey: 'aktivitas_utama', label: 'Aktivitas LKPD' }],
      });
    }
  }

  const materiDoc: MateriData | undefined = doc.materi;
  if (materiDoc) {
    if (!Array.isArray(materiDoc.isi_materi) || materiDoc.isi_materi.length === 0) {
      pushFinding({
        ruleCode: 'L1_MATERI_EMPTY',
        severity: 'kritis',
        status: 'salah',
        bagian: 'Materi — Uraian Materi',
        kutipan: '',
        masalah: 'Uraian isi bahan bacaan/materi masih kosong.',
        saran: 'Tambahkan sub-topik uraian materi dan contoh konkret yang relevan dengan TP.',
        targets: [{ tab: 'materi', sectionKey: 'isi_materi', label: 'Isi Materi' }],
      });
    }
  }

  const refleksiDoc: TindakLanjutData | undefined = doc.refleksi;
  if (refleksiDoc) {
    const missingRef: string[] = [];
    if (!Array.isArray(refleksiDoc.refleksi_guru) || refleksiDoc.refleksi_guru.length === 0) {
      missingRef.push('Refleksi Guru');
    }
    if (!Array.isArray(refleksiDoc.refleksi_siswa) || refleksiDoc.refleksi_siswa.length === 0) {
      missingRef.push('Refleksi Siswa');
    }
    if (!(refleksiDoc.remedial || '').trim()) missingRef.push('Remedial');
    if (!(refleksiDoc.pengayaan || '').trim()) missingRef.push('Pengayaan');
    if (missingRef.length > 0) {
      pushFinding({
        ruleCode: 'L1_REFLEKSI_INCOMPLETE',
        severity: 'penting',
        status: 'salah',
        bagian: 'Refleksi & Tindak Lanjut',
        kutipan: '',
        masalah: `Bagian berikut pada Refleksi & Tindak Lanjut masih kosong: ${missingRef.join(', ')}.`,
        saran: 'Lengkapi refleksi guru, refleksi siswa, remedial, dan pengayaan agar tindak lanjut pembelajaran tuntas.',
        targets: [{ tab: 'refleksi', label: 'Refleksi & Tindak Lanjut' }],
      });
    }
  }

  // ── 6. Cek Ketidaksesuaian Penyebutan Fase / Kelas / Jenjang di Dokumen ────
  const expectedGrade = parseGradeNumber(formData.kelas);
  const expectedFase =
    parseFaseLetter(formData.fase) ?? (expectedGrade !== null ? gradeToFase(expectedGrade) : null);
  const expectedGroup = expectedFase ? faseToJenjangGroup(expectedFase) : null;

  if (expectedFase || expectedGrade !== null) {
    const expectedLabelParts: string[] = [];
    if (formData.kelas?.trim()) expectedLabelParts.push(`Kelas ${formData.kelas.replace(/^kelas\s+/i, '').trim()}`);
    if (expectedFase) expectedLabelParts.push(`Fase ${expectedFase}`);
    if (expectedGroup) expectedLabelParts.push(expectedGroup);
    const expectedLabel = expectedLabelParts.join(' / ');

    const sectionsToScan: Array<{
      bagian: string;
      tab: AuditDocTab;
      sectionKey?: string;
      payload: unknown;
    }> = [
      {
        bagian: 'Modul — Identifikasi Murid',
        tab: 'modul',
        sectionKey: 'identifikasi_murid',
        payload: [
          formData.aspekPengetahuanAwal,
          formData.aspekMinat,
          formData.aspekLatarBelakang,
          formData.aspekKebutuhanBelajar,
        ],
      },
      {
        bagian: 'Modul — Materi & Desain Pembelajaran',
        tab: 'modul',
        sectionKey: 'desain_pembelajaran',
        payload: [
          formData.materiPengetahuan,
          formData.kaitanKehidupan,
          modulPreface?.pemahaman_bermakna,
          formData.lintasDisiplinIlmu,
          formData.kemitraanPembelajaran,
        ],
      },
      {
        bagian: 'Modul — Langkah Pembelajaran',
        tab: 'modul',
        sectionKey: 'langkah_pembelajaran',
        payload: doc.modul,
      },
      { bagian: 'LKPD', tab: 'lkpd', payload: doc.lkpd },
      { bagian: 'Asesmen', tab: 'asesmen', payload: doc.asesmen },
      { bagian: 'Bank Soal', tab: 'soal', payload: doc.soal },
      { bagian: 'Materi', tab: 'materi', payload: doc.materi },
      { bagian: 'Refleksi & Tindak Lanjut', tab: 'refleksi', payload: doc.refleksi },
    ];

    for (const sec of sectionsToScan) {
      if (!sec.payload) continue;
      const strings: string[] = [];
      collectStrings(sec.payload, strings);
      if (strings.length === 0) continue;

      const sectionMismatches: Array<{ mentioned: string; snippet: string }> = [];
      const seenInSection = new Set<string>();
      for (const s of strings) {
        const hits = detectJenjangMismatchesInText(
          s,
          expectedFase,
          expectedGrade,
          expectedGroup,
          formData.sekolah,
        );
        for (const h of hits) {
          const key = h.mentioned.toLowerCase();
          if (!seenInSection.has(key)) {
            seenInSection.add(key);
            sectionMismatches.push(h);
          }
        }
      }

      if (sectionMismatches.length > 0) {
        const mentionedList = sectionMismatches.map((m) => `"${m.mentioned}"`).join(', ');
        pushFinding({
          ruleCode: 'L1_JENJANG_MISMATCH',
          severity: 'penting',
          status: 'perlu_dicek',
          bagian: sec.bagian,
          kutipan: sectionMismatches[0].snippet,
          masalah: `Ditemukan penyebutan ${mentionedList} yang berbeda dengan data form (${expectedLabel}). Jika merujuk jenjang sebelumnya sebagai prasyarat/apersepsi bisa diabaikan, tetapi jika terbawa dari modul lain perlu disesuaikan.`,
          saran: `Periksa kutipan tersebut dan sesuaikan penyebutan Fase/Kelas/jenjang agar cocok dengan ${expectedLabel}.`,
          targets: [{ tab: sec.tab, sectionKey: sec.sectionKey, label: sec.bagian }],
        });
      }
    }
  }

  return findings;
}

// ─── Validator Lapis 2 (Verifikasi Kutipan & Parsing JSON AI) ─────────────────

/** Normalisasi teks agar pencocokan kutipan tahan terhadap spasi ganda, tanda kutip melengkung, atau huruf besar/kecil. */
export function normalizeForQuoteMatch(text: string): string {
  return text
    .toLowerCase()
    .replace(/[“”„‟]/g, '"')
    .replace(/[‘’‚‛]/g, "'")
    .replace(/[–—−]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

function collectStrings(value: unknown, out: string[]): void {
  if (typeof value === 'string') {
    const t = value.trim();
    if (t) out.push(t);
    return;
  }
  if (typeof value === 'number') {
    out.push(String(value));
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectStrings(item, out);
    return;
  }
  if (value && typeof value === 'object') {
    for (const v of Object.values(value as Record<string, unknown>)) {
      collectStrings(v, out);
    }
  }
}

/** Membangun korpus teks ternormalisasi dari seluruh data pertemuan untuk verifikasi kutipan AI. */
export function buildAuditCorpus(input: PertemuanAuditInput): string {
  const chunks: string[] = [];
  collectStrings(
    {
      mataPelajaran: input.formData.mataPelajaran,
      materi: input.formData.materi,
      subMateri: input.formData.subMateri,
      fase: input.formData.fase,
      kelas: input.formData.kelas,
      capaianPembelajaran: input.formData.capaianPembelajaran,
      tujuanPembelajaran: input.formData.tujuanPembelajaran,
      modelPembelajaran: input.formData.modelPembelajaran,
      metodePembelajaran: input.formData.metodePembelajaran,
      dimensiProfilLulusan: input.formData.dimensiProfilLulusan,
      dimensiProfilLulusanDeskripsi: input.formData.dimensiProfilLulusanDeskripsi,
      lintasDisiplinIlmu: input.formData.lintasDisiplinIlmu,
      pemahaman_bermakna: input.modulPreface?.pemahaman_bermakna,
      durasiMenit: input.pertemuan.durasiMenit,
      durasiLabel: input.pertemuan.durasiLabel,
      dokumen: input.pertemuan.dokumen,
    },
    chunks,
  );
  return normalizeForQuoteMatch(chunks.join(' \n '));
}

/**
 * Memeriksa apakah `kutipan` benar-benar ada di dokumen.
 * Kutipan kosong diperbolehkan (khusus untuk bagian yang hilang/tidak ada).
 */
export function verifyQuoteExistsInCorpus(
  kutipan: string,
  corpusNormalized: string,
): boolean {
  const norm = normalizeForQuoteMatch(kutipan || '');
  if (!norm) return true;
  if (corpusNormalized.includes(norm)) return true;

  // Toleransi jika AI mengutip dengan elipsis "..." di tengah
  const segments = norm
    .split(/\.{3,}|…/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 6);
  if (segments.length >= 2) {
    return segments.every((seg) => corpusNormalized.includes(seg));
  }
  return false;
}

/** Menebak tab dokumen berdasarkan label `bagian`. */
export function inferTabFromBagian(bagian: string): AuditDocTab {
  const b = (bagian || '').toLowerCase();
  if (b.includes('lkpd')) return 'lkpd';
  if (b.includes('asesmen') || b.includes('rubrik') || b.includes('penskoran')) return 'asesmen';
  if (b.includes('soal') || b.includes('kisi') || b.includes('kunci jawaban') || b.includes('pg')) return 'soal';
  if (b.includes('materi') || b.includes('bacaan') || b.includes('glosarium') || b.includes('referensi')) return 'materi';
  if (b.includes('refleksi') || b.includes('remedial') || b.includes('pengayaan') || b.includes('tindak lanjut')) return 'refleksi';
  return 'modul';
}

/**
 * Mem-parsing JSON hasil audit AI dengan pemulihan otomatis jika output terpotong (truncated JSON).
 */
export function parseAuditAiJson(raw: string): {
  items: unknown[];
  wasTruncated: boolean;
} {
  const cleaned = (raw || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  if (!cleaned) return { items: [], wasTruncated: false };

  // 1. Coba parse normal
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
    // 2. Fallback: ekstrak objek JSON utuh satu per satu jika terpotong di tengah
    const recovered: unknown[] = [];
    let inString = false;
    let escape = false;
    let depth = 0;
    let objStart = -1;

    // Cari awal array findings jika ada, agar objek wrapper luar tidak ikut tertangkap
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

const VALID_SEVERITIES = new Set<AuditSeverity>(['kritis', 'penting', 'saran']);
const VALID_STATUSES = new Set<AuditStatus>(['salah', 'perlu_dicek']);
const VALID_TABS = new Set<AuditDocTab>(['modul', 'lkpd', 'asesmen', 'soal', 'materi', 'refleksi']);

/** Pola yang menandakan temuan memang melaporkan bagian/unsur yang hilang (boleh kutipan kosong). */
const MISSING_ELEMENT_MASALAH_RE =
  /(?:tidak\s+(?:ada|ditemukan|muncul|tampak|terlihat|tercantum|tersedia|terukur|dinilai|diukur|diajarkan|pernah\s+dinilai|disediakan|mencantumkan|memuat)|belum\s+(?:ada|tersedia|dinilai|diukur|terukur|muncul|tampak|terlihat|terisi|dicantumkan|diajarkan)|hilang|kosong|tanpa\s+(?:rubrik|instrumen|asesmen|penilaian)|hanya\s+(?:mengukur|menguji|berupa|menilai))/i;

/**
 * Memvalidasi temuan mentah dari AI:
 * - Memastikan skema field wajib valid.
 * - Jika `kutipan` utama non-kosong: wajib ada di korpus (jika tidak ada -> temuan dibuang).
 * - Jika `kutipan` utama kosong (""): hanya diloloskan jika `masalah` jelas melaporkan unsur yang hilang/tidak ditemukan.
 * - Untuk `bukti[]` tambahan: item bukti yang kutipannya tidak cocok dibuang SATUAN (tidak membuang temuan utama yang kutipannya valid).
 *   Khusus jika `kutipan` utama kosong dan AI menyertakan `bukti[]` berkutipan tapi semuanya gagal cocok -> temuan dibuang.
 */
export function validateAiFindings(
  rawItems: unknown[],
  corpusNormalized: string,
): { findings: AuditFinding[]; droppedCount: number } {
  const validFindings: AuditFinding[] = [];
  let droppedCount = 0;

  for (let i = 0; i < rawItems.length; i++) {
    const raw = rawItems[i];
    if (!raw || typeof raw !== 'object') {
      droppedCount++;
      continue;
    }
    const obj = raw as Record<string, unknown>;
    const severity = String(obj.severity || '').toLowerCase() as AuditSeverity;
    const status = String(obj.status || '').toLowerCase() as AuditStatus;
    const bagian = typeof obj.bagian === 'string' ? obj.bagian.trim() : '';
    const kutipan = typeof obj.kutipan === 'string' ? obj.kutipan.trim() : '';
    const masalah = typeof obj.masalah === 'string' ? obj.masalah.trim() : '';
    const saran = typeof obj.saran === 'string' ? obj.saran.trim() : '';

    if (
      !VALID_SEVERITIES.has(severity) ||
      !VALID_STATUSES.has(status) ||
      !bagian ||
      !masalah ||
      !saran
    ) {
      droppedCount++;
      continue;
    }

    // Verifikasi kutipan utama (kutipan kosong hanya boleh untuk bagian/unsur hilang)
    if (kutipan) {
      if (!verifyQuoteExistsInCorpus(kutipan, corpusNormalized)) {
        droppedCount++;
        continue;
      }
    } else if (!MISSING_ELEMENT_MASALAH_RE.test(masalah)) {
      droppedCount++;
      continue;
    }

    // Verifikasi bukti tambahan (lintas dokumen) secara satuan — buang item yang tidak cocok saja
    let validBukti: AuditEvidence[] | undefined;
    if (Array.isArray(obj.bukti) && obj.bukti.length > 0) {
      const checked: AuditEvidence[] = [];
      let nonEmptyBuktiCount = 0;
      let validNonEmptyBuktiCount = 0;
      for (const b of obj.bukti) {
        if (!b || typeof b !== 'object') continue;
        const bObj = b as Record<string, unknown>;
        const bBagian = typeof bObj.bagian === 'string' ? bObj.bagian.trim() : '';
        const bKutipan = typeof bObj.kutipan === 'string' ? bObj.kutipan.trim() : '';
        if (!bBagian) continue;
        if (bKutipan) {
          nonEmptyBuktiCount++;
          if (!verifyQuoteExistsInCorpus(bKutipan, corpusNormalized)) {
            // Buang bukti ini secara satuan, jangan langsung membuang temuan utama
            continue;
          }
          validNonEmptyBuktiCount++;
        }
        const rawTab = typeof bObj.targetTab === 'string' ? (bObj.targetTab.toLowerCase() as AuditDocTab) : undefined;
        checked.push({
          bagian: bBagian,
          kutipan: bKutipan,
          targetTab: rawTab && VALID_TABS.has(rawTab) ? rawTab : inferTabFromBagian(bBagian),
          targetSectionKey: typeof bObj.targetSectionKey === 'string' ? bObj.targetSectionKey : undefined,
        });
      }
      // Jika kutipan utama kosong dan seluruh bukti berkutipan yang diajukan AI ternyata palsu -> buang temuan
      if (!kutipan && nonEmptyBuktiCount > 0 && validNonEmptyBuktiCount === 0 && !MISSING_ELEMENT_MASALAH_RE.test(masalah)) {
        droppedCount++;
        continue;
      }
      if (checked.length > 0) validBukti = checked;
    }

    // Target perbaikan (lintas dokumen atau otomatis dari bagian/bukti)
    let targets: AuditTarget[] = [];
    if (Array.isArray(obj.targets) && obj.targets.length > 0) {
      for (const t of obj.targets) {
        if (!t || typeof t !== 'object') continue;
        const tObj = t as Record<string, unknown>;
        const rawTab = typeof tObj.tab === 'string' ? (tObj.tab.toLowerCase() as AuditDocTab) : undefined;
        if (rawTab && VALID_TABS.has(rawTab)) {
          targets.push({
            tab: rawTab,
            sectionKey: typeof tObj.sectionKey === 'string' ? tObj.sectionKey : undefined,
            label: typeof tObj.label === 'string' ? tObj.label : undefined,
          });
        }
      }
    }
    if (targets.length === 0) {
      const tabSet = new Set<AuditDocTab>([inferTabFromBagian(bagian)]);
      for (const b of validBukti || []) {
        if (b.targetTab) tabSet.add(b.targetTab);
      }
      targets = Array.from(tabSet).map((tab) => ({ tab }));
    }

    validFindings.push({
      id: `ai-${i + 1}-${fnv1aHash(`${bagian}|${masalah}`)}`,
      source: 'ai',
      severity,
      status,
      bagian,
      kutipan,
      masalah,
      saran,
      bukti: validBukti,
      targets,
    });
  }

  return { findings: validFindings, droppedCount };
}

type AuditTopicTag =
  | 'duration'
  | 'tp_overload'
  | 'pg_keys'
  | 'score_formula'
  | 'jenjang'
  | 'missing_empty'
  | 'other';

function classifyFindingTopic(f: AuditFinding): AuditTopicTag {
  const code = (f.ruleCode || '').toUpperCase();
  if (code.includes('DURATION') || code.includes('SUBDURATION')) return 'duration';
  if (code.includes('TP_OVERLOAD')) return 'tp_overload';
  if (code.includes('PG_KEY')) return 'pg_keys';
  if (code.includes('SCORE') || code.includes('FORMULA') || code.includes('RUBRIK')) return 'score_formula';
  if (code.includes('JENJANG')) return 'jenjang';
  if (code.includes('MISSING') || code.includes('EMPTY') || code.includes('INCOMPLETE')) return 'missing_empty';

  const text = `${f.bagian} ${f.masalah}`.toLowerCase();
  if (/(?:total\s+(?:durasi|menit)|alokasi\s+waktu.*(?:tidak\s+cocok|tidak\s+sama|selisih|kelebihan|kekurangan)|jumlah\s+menit\s+langkah)/i.test(text)) {
    return 'duration';
  }
  if (/(?:terlalu\s+banyak\s+tp|kepadatan\s+tp|jumlah\s+tp.*(?:padat|banyak|melebihi))/i.test(text)) {
    return 'tp_overload';
  }
  if (/(?:sebaran\s+kunci|distribusi\s+kunci|kunci\s+jawaban\s+pg.*(?:timpang|dominan|tidak\s+merata))/i.test(text)) {
    return 'pg_keys';
  }
  if (/(?:skor\s+(?:total|maksimal).*(?:tidak\s+sama|tidak\s+cocok|berbeda)|rumus\s+nilai.*(?:tidak\s+cocok|tidak\s+sesuai|pembagi)|rubrik.*kosong)/i.test(text)) {
    return 'score_formula';
  }
  if (/(?:fase\s+[a-f]|kelas\s+(?:i|v|x|\d+)|jenjang\s+(?:sd|smp|sma)).*(?:tidak\s+sesuai|berbeda|tidak\s+cocok|salah\s+jenjang|terbawa)/i.test(text)) {
    return 'jenjang';
  }
  if (/(?:masih\s+kosong|belum\s+terisi|belum\s+tersedia)/i.test(text)) {
    return 'missing_empty';
  }
  return 'other';
}

/**
 * Menghapus temuan AI yang duplikat dengan temuan Lapis 1 agar tidak tampil dua kali.
 */
export function deduplicateAiAgainstLayer1(
  l1Findings: AuditFinding[],
  aiFindings: AuditFinding[],
): AuditFinding[] {
  if (l1Findings.length === 0 || aiFindings.length === 0) return aiFindings;

  const l1Topics = new Set(l1Findings.map((f) => classifyFindingTopic(f)).filter((t) => t !== 'other'));
  const l1Signatures = l1Findings.map((f) => ({
    topic: classifyFindingTopic(f),
    tab: f.targets?.[0]?.tab ?? inferTabFromBagian(f.bagian),
    normQuote: normalizeForQuoteMatch(f.kutipan || ''),
    normBagian: normalizeForQuoteMatch(f.bagian || ''),
  }));

  return aiFindings.filter((ai) => {
    const aiTopic = classifyFindingTopic(ai);
    const aiTab = ai.targets?.[0]?.tab ?? inferTabFromBagian(ai.bagian);
    const aiQuote = normalizeForQuoteMatch(ai.kutipan || '');
    const aiBagian = normalizeForQuoteMatch(ai.bagian || '');

    // 1. Topik teknis deterministik yang sudah dilaporkan Lapis 1 (misal durasi, TP overload, PG keys)
    if (aiTopic !== 'other' && l1Topics.has(aiTopic)) {
      // Untuk missing_empty / jenjang / score_formula, pastikan tab-nya sama agar tidak menghapus temuan di tab berbeda
      if (aiTopic === 'duration' || aiTopic === 'tp_overload' || aiTopic === 'pg_keys') {
        return false;
      }
      const sameTabMatch = l1Signatures.some((l1) => l1.topic === aiTopic && l1.tab === aiTab);
      if (sameTabMatch) return false;
    }

    // 2. Kutipan persis tumpang tindih pada tab/bagian yang sama
    if (aiQuote.length >= 15) {
      const sameQuote = l1Signatures.some(
        (l1) =>
          l1.tab === aiTab &&
          l1.normQuote.length >= 15 &&
          (l1.normQuote.includes(aiQuote) || aiQuote.includes(l1.normQuote)),
      );
      if (sameQuote) return false;
    }

    // 3. Bagian kosong identik di L1 dan AI
    if (aiTopic === 'missing_empty') {
      const sameBagian = l1Signatures.some(
        (l1) => l1.topic === 'missing_empty' && l1.normBagian === aiBagian,
      );
      if (sameBagian) return false;
    }

    return true;
  });
}

// ─── Persistensi localStorage (Hasil Audit & Status Abaikan) ──────────────────

const AUDIT_STORAGE_PREFIX = 'modulajar_rpp_audit_v1:';

export function getAuditStorageKey(pertemuanId: string): string {
  return `${AUDIT_STORAGE_PREFIX}${pertemuanId}`;
}

export function loadPersistedAudit(pertemuanId: string): PersistedAuditEntry | null {
  if (typeof window === 'undefined' || !pertemuanId) return null;
  try {
    const raw = window.localStorage.getItem(getAuditStorageKey(pertemuanId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PersistedAuditEntry;
    if (!parsed || !parsed.report || !Array.isArray(parsed.report.findings)) return null;
    return {
      report: parsed.report,
      ignoredIds: Array.isArray(parsed.ignoredIds) ? parsed.ignoredIds : [],
    };
  } catch {
    return null;
  }
}

export function savePersistedAudit(
  pertemuanId: string,
  entry: PersistedAuditEntry,
): void {
  if (typeof window === 'undefined' || !pertemuanId) return;
  try {
    window.localStorage.setItem(getAuditStorageKey(pertemuanId), JSON.stringify(entry));
  } catch {
    // Abaikan jika quota localStorage penuh
  }
}

export function clearPersistedAudit(pertemuanId: string): void {
  if (typeof window === 'undefined' || !pertemuanId) return;
  try {
    window.localStorage.removeItem(getAuditStorageKey(pertemuanId));
  } catch {
    // Abaikan
  }
}
