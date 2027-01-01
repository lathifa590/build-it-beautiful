import type {
  AsesmenData,
  BankSoalData,
  FormData,
  LKPDData,
  MateriData,
  PertemuanData,
  PertemuanDataDetail,
  PertemuanResult,
  TindakLanjutData,
} from '@/types/modul';
import { type AuditDocTab, type AuditFinding, inferTabFromBagian } from '@/lib/rpp-audit-rules';

export type AuditPatchTargetTab = AuditDocTab | 'form';

export interface AuditFixSection {
  /** Key ter-namespace untuk dikirim ke `chat-revise`, misal "lkpd::judul_lkpd" atau "form::aspekMinat". */
  key: string;
  tab: AuditPatchTargetTab;
  /** Path field pada dokumen/form yang akan di-update (misal "tahap_inti", "asesmen_akhir.soal"). */
  sectionPath: string;
  label: string;
  value: unknown;
}

export interface AuditFixPatch {
  key: string;
  tab: AuditPatchTargetTab;
  sectionPath: string;
  label: string;
  oldValue: unknown;
  newValue: unknown;
}

/** Hapus data URL base64 gambar sebelum dikirim ke AI agar payload ringkas. */
export function stripBase64Deep(val: unknown): unknown {
  if (typeof val === 'string') {
    return val.startsWith('data:image') ? '[gambar-terlampir]' : val;
  }
  if (Array.isArray(val)) return val.map(stripBase64Deep);
  if (val && typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      out[k] = stripBase64Deep(v);
    }
    return out;
  }
  return val;
}

/** Pulihkan base64 gambar dari nilai asli jika AI mengembalikan placeholder. */
export function restoreImagesDeep(newVal: unknown, origVal: unknown): unknown {
  if (typeof newVal === 'string' && newVal === '[gambar-terlampir]' && typeof origVal === 'string') {
    return origVal;
  }
  if (Array.isArray(newVal) && Array.isArray(origVal)) {
    return newVal.map((item, idx) => restoreImagesDeep(item, origVal[idx]));
  }
  if (
    newVal &&
    typeof newVal === 'object' &&
    origVal &&
    typeof origVal === 'object' &&
    !Array.isArray(newVal) &&
    !Array.isArray(origVal)
  ) {
    const out: Record<string, unknown> = {};
    const origRec = origVal as Record<string, unknown>;
    for (const [k, v] of Object.entries(newVal as Record<string, unknown>)) {
      out[k] = restoreImagesDeep(v, origRec[k]);
    }
    return out;
  }
  return newVal;
}

/** Pastikan tipe dasar hasil patch kompatibel dengan nilai aslinya. */
export function isCompatiblePatchType(origVal: unknown, nextVal: unknown): boolean {
  if (origVal === null || origVal === undefined) return nextVal !== undefined;
  if (Array.isArray(origVal)) return Array.isArray(nextVal);
  if (typeof origVal === 'object') {
    return typeof nextVal === 'object' && nextVal !== null && !Array.isArray(nextVal);
  }
  return typeof origVal === typeof nextVal;
}

/**
 * Memetakan satu atau lebih temuan audit menjadi daftar seksi terkait SAJA
 * (tidak mengirim seluruh dokumen yang tidak relevan).
 */
export function extractTargetSectionsForFindings(
  findings: AuditFinding[],
  pertemuan: PertemuanResult,
  formData: FormData,
): AuditFixSection[] {
  const byKey = new Map<string, AuditFixSection>();
  const doc = pertemuan.dokumen;

  const add = (tab: AuditPatchTargetTab, sectionPath: string, label: string, value: unknown) => {
    if (value === undefined) return;
    const key = `${tab}::${sectionPath}`;
    if (!byKey.has(key)) {
      byKey.set(key, { key, tab, sectionPath, label, value });
    }
  };

  const addModulSteps = () => {
    const m = doc.modul as PertemuanDataDetail | PertemuanData | undefined;
    if (!m) return;
    if ('tahap_awal' in m) {
      add('modul', 'tahap_awal', 'Modul — Pendahuluan', m.tahap_awal);
      add('modul', 'tahap_inti', 'Modul — Kegiatan Inti', m.tahap_inti);
      add('modul', 'tahap_penutup', 'Modul — Penutup', m.tahap_penutup);
    } else {
      add('modul', 'pembukaan', 'Modul — Pembukaan', m.pembukaan);
      add('modul', 'inti', 'Modul — Kegiatan Inti', m.inti);
      add('modul', 'penutup', 'Modul — Penutup', m.penutup);
    }
  };

  const addForTabAndContext = (tab: AuditDocTab, bagianLower: string, ruleCode: string) => {
    if (tab === 'modul') {
      if (ruleCode === 'L1_TP_OVERLOAD' || ruleCode === 'L1_MISSING_TP' || bagianLower.includes('tujuan pembelajaran')) {
        add('form', 'tujuanPembelajaran', 'Form — Tujuan Pembelajaran', formData.tujuanPembelajaran);
        return;
      }
      if (bagianLower.includes('identifikasi murid')) {
        add('form', 'aspekPengetahuanAwal', 'Form — Aspek Pengetahuan Awal', formData.aspekPengetahuanAwal);
        add('form', 'aspekMinat', 'Form — Aspek Minat', formData.aspekMinat);
        add('form', 'aspekLatarBelakang', 'Form — Aspek Latar Belakang', formData.aspekLatarBelakang);
        add('form', 'aspekKebutuhanBelajar', 'Form — Aspek Kebutuhan Belajar', formData.aspekKebutuhanBelajar);
        return;
      }
      if (bagianLower.includes('pendahuluan') || bagianLower.includes('tahap awal')) {
        const m = doc.modul as PertemuanDataDetail | undefined;
        if (m && 'tahap_awal' in m) add('modul', 'tahap_awal', 'Modul — Pendahuluan', m.tahap_awal);
        else addModulSteps();
        return;
      }
      if (bagianLower.includes('penutup')) {
        const m = doc.modul as PertemuanDataDetail | undefined;
        if (m && 'tahap_penutup' in m) add('modul', 'tahap_penutup', 'Modul — Penutup', m.tahap_penutup);
        else addModulSteps();
        return;
      }
      if (bagianLower.includes('inti') && !bagianLower.includes('langkah') && !ruleCode.includes('DURATION')) {
        const m = doc.modul as PertemuanDataDetail | undefined;
        if (m && 'tahap_inti' in m) add('modul', 'tahap_inti', 'Modul — Kegiatan Inti', m.tahap_inti);
        else addModulSteps();
        return;
      }
      addModulSteps();
      return;
    }

    if (tab === 'lkpd' && doc.lkpd) {
      const l = doc.lkpd as LKPDData;
      add('lkpd', 'judul_lkpd', 'LKPD — Judul LKPD', l.judul_lkpd);
      if (bagianLower.includes('informasi') || bagianLower.includes('kontekstual')) {
        add('lkpd', 'informasi_pendukung', 'LKPD — Informasi Pendukung', l.informasi_pendukung);
        add('lkpd', 'masalah_kontekstual', 'LKPD — Masalah Kontekstual', l.masalah_kontekstual);
      }
      add('lkpd', 'aktivitas_utama', 'LKPD — Aktivitas Utama', l.aktivitas_utama);
      return;
    }

    if (tab === 'asesmen' && doc.asesmen) {
      const a = doc.asesmen as AsesmenData;
      if (bagianLower.includes('awal') || bagianLower.includes('diagnostik')) {
        add('asesmen', 'asesmen_awal', 'Asesmen — Asesmen Awal', a.asesmen_awal);
      }
      if (bagianLower.includes('proses') || bagianLower.includes('formatif') || bagianLower.includes('rubrik')) {
        add('asesmen', 'asesmen_proses.rubrik', 'Asesmen — Rubrik Proses', a.asesmen_proses?.rubrik ?? []);
      }
      if (
        bagianLower.includes('akhir') ||
        bagianLower.includes('sumatif') ||
        bagianLower.includes('skor') ||
        bagianLower.includes('rumus') ||
        ruleCode.includes('ASESMEN_SCORE') ||
        ruleCode.includes('ASESMEN_FORMULA') ||
        (!bagianLower.includes('awal') && !bagianLower.includes('proses'))
      ) {
        add('asesmen', 'asesmen_akhir.soal', 'Asesmen — Soal Asesmen Akhir', a.asesmen_akhir?.soal ?? []);
        add(
          'asesmen',
          'asesmen_akhir.pedoman_penskoran',
          'Asesmen — Pedoman Penskoran',
          a.asesmen_akhir?.pedoman_penskoran,
        );
        if (!bagianLower.includes('proses')) {
          add('asesmen', 'asesmen_proses.rubrik', 'Asesmen — Rubrik Proses', a.asesmen_proses?.rubrik ?? []);
        }
      }
      return;
    }

    if (tab === 'soal' && doc.soal) {
      const s = doc.soal as BankSoalData;
      add('soal', 'judul_latihan', 'Bank Soal — Judul Latihan', s.judul_latihan);
      add('soal', 'stimulus', 'Bank Soal — Stimulus', s.stimulus);
      add('soal', 'daftar_soal', 'Bank Soal — Daftar Soal', s.daftar_soal);
      if (
        bagianLower.includes('pedoman') ||
        bagianLower.includes('skor') ||
        bagianLower.includes('rumus') ||
        ruleCode.includes('SOAL_SCORE') ||
        ruleCode.includes('SOAL_FORMULA')
      ) {
        add('soal', 'pedoman_penilaian', 'Bank Soal — Pedoman Penilaian', s.pedoman_penilaian);
      }
      return;
    }

    if (tab === 'materi' && doc.materi) {
      const m = doc.materi as MateriData;
      add('materi', 'judul_materi', 'Materi — Judul Materi', m.judul_materi);
      add('materi', 'pendahuluan', 'Materi — Pendahuluan', m.pendahuluan);
      add('materi', 'isi_materi', 'Materi — Uraian Isi Materi', m.isi_materi);
      if (bagianLower.includes('referensi')) {
        add('materi', 'referensi', 'Materi — Referensi', m.referensi);
      }
      return;
    }

    if (tab === 'refleksi' && doc.refleksi) {
      const r = doc.refleksi as TindakLanjutData;
      add('refleksi', 'refleksi_guru', 'Refleksi — Refleksi Guru', r.refleksi_guru);
      add('refleksi', 'refleksi_siswa', 'Refleksi — Refleksi Siswa', r.refleksi_siswa);
      add('refleksi', 'remedial', 'Refleksi — Remedial', r.remedial);
      add('refleksi', 'pengayaan', 'Refleksi — Pengayaan', r.pengayaan);
    }
  };

  for (const finding of findings) {
    const bagianLower = (finding.bagian || '').toLowerCase();
    const ruleCode = (finding.ruleCode || '').toUpperCase();
    const targetTabs = new Set<AuditDocTab>();

    if (Array.isArray(finding.targets) && finding.targets.length > 0) {
      for (const t of finding.targets) targetTabs.add(t.tab);
    }
    if (Array.isArray(finding.bukti) && finding.bukti.length > 0) {
      for (const b of finding.bukti) {
        if (b.targetTab) targetTabs.add(b.targetTab);
      }
    }
    if (targetTabs.size === 0) {
      targetTabs.add(inferTabFromBagian(finding.bagian));
    }

    for (const tab of targetTabs) {
      addForTabAndContext(tab, bagianLower, ruleCode);
    }
  }

  return Array.from(byKey.values());
}

/**
 * Menyusun instruksi revisi terarah untuk 1 atau beberapa temuan terpilih sekaligus
 * (diproses dalam 1 panggilan AI `chat-revise`).
 */
export function buildBatchFixInstruction(
  findings: AuditFinding[],
  pertemuan: PertemuanResult,
  formData: FormData,
): string {
  const header = [
    `Perbaiki HANYA masalah audit berikut pada Pertemuan ${pertemuan.nomor} (alokasi waktu tepat ${pertemuan.durasiMenit} menit, Mapel: ${formData.mataPelajaran || '-'}, Materi: ${formData.materi || '-'}, Kelas/Fase: ${formData.kelas || '-'} / Fase ${formData.fase || '-'}).`,
    'Jangan ubah bagian yang tidak bermasalah, pertahankan struktur JSON asli setiap seksi, dan WAJIB gunakan key di dalam "patches" PERSIS sama seperti key seksi yang diberikan (termasuk prefiks seperti "asesmen::..." atau "lkpd::...").',
    '',
    'DAFTAR TEMUAN YANG HARUS DIPERBAIKI:',
  ];

  const items = findings.map((f, idx) => {
    const parts = [
      `${idx + 1}. [${f.severity.toUpperCase()}] Bagian: ${f.bagian}`,
      f.kutipan ? `   Kutipan bermasalah: "${f.kutipan}"` : '',
      `   Masalah: ${f.masalah}`,
      `   Saran perbaikan: ${f.saran}`,
    ].filter(Boolean);
    return parts.join('\n');
  });

  return [...header, ...items].join('\n');
}

/**
 * Konversi daftar seksi target menjadi objek `Record<key, { label, value }>`
 * sesuai kontrak endpoint `chat-revise` (bukan array, agar Object.keys di server
 * menghasilkan key asli seperti "modul::tahap_awal", bukan indeks "0", "1", ...).
 */
export function buildChatReviseSectionsPayload(
  targetSections: AuditFixSection[],
): Record<string, { label: string; value: unknown }> {
  const payload: Record<string, { label: string; value: unknown }> = {};
  for (const s of targetSections) {
    payload[s.key] = {
      label: s.label,
      value: stripBase64Deep(s.value),
    };
  }
  return payload;
}

/**
 * Memvalidasi `patches` hasil `chat-revise` terhadap daftar `targetSections`
 * (menolak key asing, memulihkan base64 gambar, dan menolak perubahan tipe yang tidak kompatibel).
 */
export function parseFixPatchesFromResponse(
  rawPatches: Record<string, unknown> | undefined | null,
  targetSections: AuditFixSection[],
): AuditFixPatch[] {
  if (!rawPatches || typeof rawPatches !== 'object') return [];
  const sectionMap = new Map(targetSections.map((s) => [s.key, s]));

  // Fallback pencocokan jika AI mengembalikan key tanpa prefiks `tab::` (mis. "asesmen_akhir.soal")
  const bySectionPath = new Map<string, AuditFixSection | null>();
  const byLeafPath = new Map<string, AuditFixSection | null>();
  for (const s of targetSections) {
    bySectionPath.set(s.sectionPath, bySectionPath.has(s.sectionPath) ? null : s);
    const leaf = s.sectionPath.split('.').pop() || s.sectionPath;
    byLeafPath.set(leaf, byLeafPath.has(leaf) ? null : s);
  }

  const seenKeys = new Set<string>();
  const patches: AuditFixPatch[] = [];

  for (const [rawKey, rawNewVal] of Object.entries(rawPatches)) {
    const cleanKey = rawKey.trim();
    const sec =
      sectionMap.get(cleanKey) ??
      bySectionPath.get(cleanKey) ??
      byLeafPath.get(cleanKey) ??
      null;
    if (!sec || seenKeys.has(sec.key)) continue;

    const restored = restoreImagesDeep(rawNewVal, sec.value);
    if (!isCompatiblePatchType(sec.value, restored)) continue;
    if (JSON.stringify(restored) === JSON.stringify(sec.value)) continue;

    seenKeys.add(sec.key);
    patches.push({
      key: sec.key,
      tab: sec.tab,
      sectionPath: sec.sectionPath,
      label: sec.label,
      oldValue: sec.value,
      newValue: restored,
    });
  }

  return patches;
}

/** Format nilai seksi menjadi pratinjau teks ringkas untuk tampilan Sebelum / Sesudah. */
export function formatAuditDiffPreview(val: unknown): string {
  if (typeof val === 'string') return val || '(kosong)';
  if (Array.isArray(val)) {
    if (val.length === 0) return '(kosong)';
    return val
      .map((item, i) => {
        if (typeof item === 'string') return `${i + 1}. ${item}`;
        if (item && typeof item === 'object') {
          const rec = item as Record<string, unknown>;
          const head =
            rec.judul ||
            rec.aspek ||
            rec.pertanyaan ||
            rec.sub_judul ||
            rec.nama ||
            rec.sintaks;
          const extra =
            rec.skor !== undefined
              ? ` (skor: ${rec.skor}${rec.kunci ? `, kunci: ${rec.kunci}` : ''})`
              : rec.durasi
                ? ` (${rec.durasi})`
                : '';
          if (typeof head === 'string') return `${i + 1}. ${head}${extra}`;
          return `${i + 1}. ${JSON.stringify(item)}`;
        }
        return `${i + 1}. ${String(item)}`;
      })
      .join('\n');
  }
  if (val && typeof val === 'object') {
    const rec = val as Record<string, unknown>;
    const lines: string[] = [];
    if (rec.durasi_total) lines.push(`Durasi total: ${rec.durasi_total}`);
    if (rec.skor_total !== undefined) lines.push(`Skor total: ${rec.skor_total}`);
    if (rec.skor_maksimal !== undefined) lines.push(`Skor maksimal: ${rec.skor_maksimal}`);
    if (rec.rumus_nilai) lines.push(`Rumus nilai: ${rec.rumus_nilai}`);
    if (rec.rumus) lines.push(`Rumus: ${rec.rumus}`);
    if (Array.isArray(rec.fase_pembelajaran) && rec.fase_pembelajaran.length > 0) {
      for (const f of rec.fase_pembelajaran as Array<Record<string, unknown>>) {
        lines.push(`• ${f.nama || 'Fase'} (${f.durasi || '-'})`);
      }
    } else if (Array.isArray(rec.kegiatan) && rec.kegiatan.length > 0) {
      for (const k of rec.kegiatan as Array<Record<string, unknown>>) {
        lines.push(`• ${k.sintaks || 'Kegiatan'} (${k.durasi || '-'})`);
      }
    }
    if (lines.length > 0) return lines.join('\n');
    const raw = JSON.stringify(val, null, 2);
    return raw.length > 500 ? `${raw.slice(0, 500)}…` : raw;
  }
  return String(val ?? '(kosong)');
}
