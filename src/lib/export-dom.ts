/**
 * FASE 4B — Helper DOM export bersama (legacy & V2).
 *
 * Diekstrak agar handler V2 tidak menyalin ulang ratusan baris pipeline
 * export legacy. Perilaku dipertahankan identik dengan implementasi legacy
 * di `src/pages/Index.tsx` (yang tetap tidak diubah pada fase ini).
 */

import { WORD_HTML_NAMESPACES } from '@/lib/math-omml';

export const INTERACTIVE_SELECTOR = 'button, [data-no-export], .print\\:hidden';

/** Buang tombol/editor/elemen bertanda `data-no-export`. */
export const stripInteractiveElements = (root: HTMLElement): void => {
  root.querySelectorAll(INTERACTIVE_SELECTOR).forEach((el) => el.remove());
};

/**
 * Ubah gambar eksternal menjadi data URL agar tertanam di file Word.
 * Mengembalikan jumlah gambar yang gagal (export tetap dilanjutkan).
 */
export const convertImagesToDataUrl = async (
  root: HTMLElement,
): Promise<{ total: number; failed: number }> => {
  const images = Array.from(root.querySelectorAll('img'));
  let failed = 0;
  await Promise.all(
    images.map(async (img) => {
      if (!img.src.startsWith('http')) return;
      try {
        const response = await fetch(img.src);
        const blob = await response.blob();
        await new Promise<void>((resolve) => {
          const reader = new FileReader();
          reader.onloadend = () => {
            img.src = reader.result as string;
            resolve();
          };
          reader.onerror = () => {
            failed += 1;
            img.style.display = 'none';
            resolve();
          };
          reader.readAsDataURL(blob);
        });
      } catch {
        failed += 1;
        img.style.display = 'none';
      }
    }),
  );
  return { total: images.length, failed };
};

/**
 * Tunggu seluruh gambar & font selesai dimuat pada subtree tertentu.
 * Sinkronisasi utama adalah event `load`/`error` dan `document.fonts.ready`;
 * `capMs` hanya jaring pengaman agar aset yang tidak pernah selesai (mis. CORS
 * menggantung) tidak membekukan export.
 */
export const waitForAssets = async (
  root: HTMLElement,
  capMs = 8000,
): Promise<void> => {
  const fonts = (document as Document & { fonts?: FontFaceSet }).fonts;
  const tasks: Promise<unknown>[] = [];
  if (fonts?.ready) tasks.push(fonts.ready.catch(() => undefined));
  root.querySelectorAll('img').forEach((img) => {
    if (img.complete) return;
    tasks.push(
      new Promise<void>((resolve) => {
        img.addEventListener('load', () => resolve(), { once: true });
        img.addEventListener('error', () => resolve(), { once: true });
      }),
    );
  });
  await Promise.race([
    Promise.all(tasks),
    new Promise<void>((resolve) => setTimeout(resolve, capMs)),
  ]);
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
};

/**
 * Hapus inline CSS berbahaya yang menyebabkan setiap elemen mengambil
 * satu halaman penuh di Word:
 *
 * - `min-height` besar (dari Tailwind min-h-screen, flex-1, dll.)
 * - `height` berisi `%`, `vh`, `auto` yang tidak relevan
 * - `flex`, `flex-grow`, `flex-shrink`, `flex-basis` (bisa menyebabkan overflow)
 * - `overflow` (Word tidak mendukung scroll box)
 * - `position: fixed / absolute` (mengambang di luar flow halaman)
 * - `page-break-*` di dalam section (hanya wrapper boleh punya ini)
 *
 * Catatan: properti seperti `padding`, `margin`, `font-size`, `color`
 * DIBIARKAN karena berguna untuk formatting di Word.
 */
export const stripWordExportInlineStyles = (root: HTMLElement): void => {
  const DANGER_PROPS = [
    'minHeight', 'maxHeight',
    'flex', 'flexGrow', 'flexShrink', 'flexBasis', 'flexDirection',
    'flexWrap', 'alignItems', 'justifyContent', 'alignSelf', 'justifySelf',
    'position',
    'overflow', 'overflowX', 'overflowY',
    'pointerEvents', 'userSelect',
    'resize',
    'zIndex',
  ] as const;

  // Props yang direset kecuali pada wrapper export item (page-break dikelola oleh pruneV2ExportSections)
  const PAGE_BREAK_PROPS = [
    'pageBreakBefore', 'pageBreakAfter', 'pageBreakInside',
    'breakBefore', 'breakAfter', 'breakInside',
  ] as const;

  root.querySelectorAll<HTMLElement>('*').forEach((el) => {
    const s = el.style;
    if (!s) return;

    // Bersihkan properti berbahaya
    for (const prop of DANGER_PROPS) {
      s.removeProperty(
        prop.replace(/([A-Z])/g, (c) => `-${c.toLowerCase()}`),
      );
    }

    // Bersihkan height mencurigakan (bukan px kecil): vh, %, calc, auto besar
    const h = s.height;
    if (h && (h.includes('vh') || h.includes('%') || h === 'auto' || h === '100%')) {
      s.removeProperty('height');
    }

    // Page break hanya diizinkan pada wrapper export item (memiliki data-v2-export-item)
    if (!el.hasAttribute('data-v2-export-item')) {
      for (const prop of PAGE_BREAK_PROPS) {
        s.removeProperty(
          prop.replace(/([A-Z])/g, (c) => `-${c.toLowerCase()}`),
        );
      }
    }
  });
};

/**
 * Ganti elemen form (textarea, input, select) dengan teks biasa
 * agar Word tidak merender kotak form yang tidak berguna.
 * Textarea dengan teks "Jawaban:" atau kosong diganti div kosong.
 */
export const sanitizeWordFormElements = (root: HTMLElement): void => {
  // Ganti textarea dengan div (preserves text content)
  root.querySelectorAll('textarea').forEach((ta) => {
    const div = document.createElement('div');
    div.style.border = '1px solid #999';
    div.style.minHeight = '60px';
    div.style.padding = '4px';
    div.textContent = ta.value || ta.textContent || '';
    ta.parentNode?.replaceChild(div, ta);
  });

  // Hapus input tersembunyi, biarkan input[type=text] jika ada teks
  root.querySelectorAll('input').forEach((inp) => {
    const type = inp.getAttribute('type') || 'text';
    if (['hidden', 'checkbox', 'radio', 'submit', 'button'].includes(type)) {
      inp.remove();
    } else {
      const span = document.createElement('span');
      span.textContent = inp.value || '';
      inp.parentNode?.replaceChild(span, inp);
    }
  });

  // Hapus select
  root.querySelectorAll('select').forEach((sel) => {
    const span = document.createElement('span');
    span.textContent = sel.options[sel.selectedIndex]?.text ?? '';
    sel.parentNode?.replaceChild(span, sel);
  });
};

export const LAYOUT_THEME_CSS = `
/* === SHARED PRINT / PAGE-BREAK SAFETY === */
.fmt-modern-editorial .sig-block,
.fmt-formal-km .sig-block,
.fmt-dual-mode .sig-block { page-break-inside: avoid !important; break-inside: avoid !important; }
.fmt-modern-editorial tr,
.fmt-formal-km tr,
.fmt-dual-mode tr { page-break-inside: avoid !important; break-inside: avoid !important; }
.fmt-modern-editorial [data-section],
.fmt-formal-km [data-section],
.fmt-dual-mode [data-section] { break-before: auto; }

/* === LAYOUT 1: MODERN EDITORIAL (Deep Teal #0F766E) === */
.fmt-modern-editorial { font-family: 'Calibri', 'Inter', Arial, sans-serif !important; color: #1e293b; line-height: 1.5; }
.fmt-modern-editorial .ed-sec-head {
  font-size: 11.5pt; font-weight: 800; color: #0F766E; text-transform: uppercase;
  letter-spacing: 0.03em; border-left: 4px solid #0F766E; padding: 2px 0 2px 10px;
  border-bottom: 1px solid #cbd5e1; margin: 18px 0 8px 0;
}
.fmt-modern-editorial table.ed-kv-table {
  width: 100%; border-collapse: collapse; border: none !important; margin-bottom: 14px;
}
.fmt-modern-editorial table.ed-kv-table td {
  border: none !important; border-bottom: 1px solid #e2e8f0 !important;
  padding: 6px 8px !important; vertical-align: top;
}
.fmt-modern-editorial table.ed-kv-table td.ed-label {
  width: 28%; font-weight: 700; color: #0f172a; background: transparent !important;
}
.fmt-modern-editorial table.ed-id-card {
  width: 100%; border-collapse: collapse; border: 1px solid #cbd5e1 !important;
  background-color: #F8FAFC; margin-bottom: 16px;
}
.fmt-modern-editorial table.ed-id-card th {
  background-color: #F0FDFA !important; color: #0F766E !important; text-align: left;
  font-weight: 700; border: none !important; border-bottom: 1px solid #99f6e4 !important;
  padding: 7px 10px !important;
}
.fmt-modern-editorial table.ed-id-card td {
  border: none !important; padding: 4px 10px !important; vertical-align: top; background: #F8FAFC;
}
.fmt-modern-editorial table:not(.ed-kv-table):not(.ed-id-card):not(.borderless-layout) th {
  background-color: #115E59 !important; color: #ffffff !important; border: 1px solid #0F766E !important;
}
.fmt-modern-editorial table:not(.ed-kv-table):not(.ed-id-card):not(.borderless-layout) td {
  border: 1px solid #cbd5e1 !important;
}
.fmt-modern-editorial .ed-callout-amber {
  border-left: 4px solid #F59E0B !important; background-color: #FFFBEB !important;
  padding: 10px 12px; border-radius: 4px; margin: 8px 0;
}
.fmt-modern-editorial .ed-callout-indigo {
  border-left: 4px solid #3730A3 !important; background-color: #EEF2FF !important;
  padding: 10px 12px; border-radius: 4px; margin: 8px 0;
}

/* === LAYOUT 2: FORMAL KURIKULUM MERDEKA (Deep Navy #1B365D) === */
.fmt-formal-km { font-family: 'Cambria', 'Georgia', 'Times New Roman', serif !important; color: #0f172a; line-height: 1.5; }
.fmt-formal-km table.fk-table {
  width: 100%; border-collapse: collapse; border: 1.5px solid #1B365D !important; margin-bottom: 16px;
}
.fmt-formal-km table.fk-table th.fk-head {
  background-color: #1B365D !important; color: #ffffff !important; text-align: left;
  font-weight: 700; font-size: 11pt; padding: 7px 10px !important; border: 1px solid #1B365D !important;
  text-transform: uppercase; letter-spacing: 0.02em;
}
.fmt-formal-km table.fk-table td.fk-subhead {
  background-color: #EBF1F6 !important; color: #1B365D !important; font-weight: 700;
  padding: 5px 10px !important; border: 1px solid #94a3b8 !important;
}
.fmt-formal-km table.fk-table td.fk-label {
  background-color: #EBF1F6 !important; color: #1B365D !important; font-weight: 700;
  border: 1px solid #94a3b8 !important; padding: 6px 8px !important; vertical-align: top;
}
.fmt-formal-km table.fk-table td.fk-val {
  background-color: #ffffff; border: 1px solid #94a3b8 !important;
  padding: 6px 8px !important; vertical-align: top;
}
.fmt-formal-km table.fk-table tr:nth-child(even) td.fk-val { background-color: #F4F7FA; }
.fmt-formal-km table:not(.fk-table):not(.borderless-layout) th {
  background-color: #1B365D !important; color: #ffffff !important; border: 1px solid #1B365D !important;
}
.fmt-formal-km table:not(.fk-table):not(.borderless-layout) td {
  border: 1px solid #2C5282 !important;
}

/* === LAYOUT 3: DUAL-MODE (GURU: Slate #1E293B + Forest #166534 | SISWA: Sky #0369A1 + Amber #D97706) === */
.fmt-dual-mode.dual-guru,
.fmt-dual-mode .dual-guru-zone {
  font-family: 'Segoe UI', Arial, sans-serif !important;
  font-size: 10pt;
  color: #0f172a;
  line-height: 1.45;
}
.fmt-dual-mode.dual-siswa,
.fmt-dual-mode .dual-siswa-zone {
  font-family: 'Calibri', Arial, sans-serif !important;
  font-size: 11pt;
  color: #0f172a;
  line-height: 1.6;
}
.fmt-dual-mode.dual-guru .dm-sec-head,
.fmt-dual-mode .dual-guru-zone .dm-sec-head {
  font-size: 10.5pt; font-weight: 800; color: #166534; text-transform: uppercase;
  border-left: 4px solid #166534; padding: 2px 0 2px 9px;
  border-bottom: 1px solid #cbd5e1; margin: 14px 0 6px 0;
}
.fmt-dual-mode.dual-siswa .dm-sec-head,
.fmt-dual-mode .dual-siswa-zone .dm-sec-head {
  font-size: 11.5pt; font-weight: 800; color: #0369A1; text-transform: uppercase;
  border-left: 4px solid #0369A1; padding: 2px 0 2px 10px;
  border-bottom: 1.5px solid #bae6fd; margin: 16px 0 8px 0;
}
.fmt-dual-mode table.dm-id-table {
  width: 100%; border-collapse: collapse; border: 1px solid #cbd5e1 !important; margin-bottom: 14px;
}
.fmt-dual-mode table.dm-id-table th {
  background-color: #1E293B !important; color: #ffffff !important; text-align: left;
  font-weight: 700; padding: 6px 10px !important; border: 1px solid #1E293B !important;
}
.fmt-dual-mode table.dm-id-table td {
  border: none !important; border-bottom: 1px solid #e2e8f0 !important;
  padding: 4px 8px !important; vertical-align: top; background: #ffffff !important;
}
.fmt-dual-mode table.dm-kv-table {
  width: 100%; border-collapse: collapse; border: none !important; margin-bottom: 12px;
}
.fmt-dual-mode table.dm-kv-table td {
  border: none !important; border-bottom: 1px solid #e2e8f0 !important;
  padding: 4px 8px !important; vertical-align: top; background: #ffffff !important;
}
.fmt-dual-mode table.dm-kv-table td.dm-label {
  width: 27%; font-weight: 700; color: #1E293B;
}
/* Mode Guru table overrides: buang warna pastel lama & border hitam pekat */
.fmt-dual-mode.dual-guru table:not(.dm-id-table):not(.dm-kv-table):not(.borderless-layout):not(.dm-banner-table):not([role="presentation"]),
.fmt-dual-mode .dual-guru-zone table:not(.dm-id-table):not(.dm-kv-table):not(.borderless-layout):not(.dm-banner-table):not([role="presentation"]) {
  border: 1px solid #cbd5e1 !important;
  border-collapse: collapse !important;
}
.fmt-dual-mode.dual-guru table:not(.dm-id-table):not(.dm-kv-table):not(.borderless-layout):not(.dm-banner-table):not([role="presentation"]) th,
.fmt-dual-mode .dual-guru-zone table:not(.dm-id-table):not(.dm-kv-table):not(.borderless-layout):not(.dm-banner-table):not([role="presentation"]) th {
  background-color: #1E293B !important;
  color: #ffffff !important;
  border: 1px solid #1E293B !important;
  padding: 6px 8px !important;
}
.fmt-dual-mode.dual-guru table:not(.dm-id-table):not(.dm-kv-table):not(.borderless-layout):not(.dm-banner-table):not([role="presentation"]) td,
.fmt-dual-mode .dual-guru-zone table:not(.dm-id-table):not(.dm-kv-table):not(.borderless-layout):not(.dm-banner-table):not([role="presentation"]) td {
  border: 1px solid #cbd5e1 !important;
  background-color: #ffffff !important;
  color: #0f172a !important;
}
.fmt-dual-mode table.dm-steps-table tr {
  background-color: #ffffff !important;
}
.fmt-dual-mode table.dm-steps-table td:first-child {
  background-color: #F1F5F9 !important;
  color: #1E293B !important;
  font-weight: 700 !important;
}
.fmt-dual-mode table.dm-steps-table td[colspan] {
  background-color: #F0FDF4 !important;
  color: #166534 !important;
  border-left: 4px solid #166534 !important;
  font-weight: 800 !important;
}
.fmt-dual-mode table.dm-steps-table div[style*="background"] {
  background-color: #F0FDF4 !important;
  border: 1px solid #bbf7d0 !important;
  border-left: 3px solid #166534 !important;
  color: #1E293B !important;
}
/* Mode Siswa table overrides */
.fmt-dual-mode.dual-siswa table:not(.dm-id-table):not(.dm-kv-table):not(.borderless-layout):not(.dm-banner-table):not(.dm-student-strip):not([role="presentation"]) th {
  background-color: #0369A1 !important; color: #ffffff !important; border: 1px solid #0369A1 !important;
}
.fmt-dual-mode.dual-siswa table:not(.dm-id-table):not(.dm-kv-table):not(.borderless-layout):not(.dm-banner-table):not(.dm-student-strip):not([role="presentation"]) td {
  border: 1px solid #bae6fd !important;
}
/* Pastikan dual-guru-zone di dalam tab Soal tetap menang atas dual-siswa */
.fmt-dual-mode.dual-siswa .dual-guru-zone table:not(.borderless-layout):not(.dm-banner-table):not([role="presentation"]) th {
  background-color: #1E293B !important; color: #ffffff !important; border: 1px solid #1E293B !important;
}
.fmt-dual-mode.dual-siswa .dual-guru-zone table:not(.borderless-layout):not(.dm-banner-table):not([role="presentation"]) td {
  border: 1px solid #cbd5e1 !important; background-color: #ffffff !important; color: #0f172a !important;
}
.fmt-dual-mode table.dm-banner-table {
  width: 100%; border-collapse: collapse; margin-bottom: 12px;
}
.fmt-dual-mode table.dm-banner-table td { border: none !important; }
.fmt-dual-mode .dm-student-strip {
  width: 100%; border-collapse: collapse; border: 1.5px solid #0369A1 !important;
  background-color: #ffffff !important; margin: 10px 0 16px 0;
}
.fmt-dual-mode .dm-student-strip td {
  border: 1px solid #0369A1 !important; padding: 8px 10px !important;
  font-size: 10.5pt; font-weight: 600; color: #0c4a6e !important;
  background-color: #ffffff !important;
}
.fmt-dual-mode .dm-reading-card {
  border: 1px solid #bae6fd !important;
  border-left: 4px solid #0369A1 !important;
  background-color: #F0F9FF !important;
  padding: 12px 14px;
  margin-bottom: 14px;
}
.fmt-dual-mode .dm-amber-card {
  border: 1px solid #fde68a !important;
  border-left: 4px solid #D97706 !important;
  background-color: #FFFBEB !important;
  padding: 12px 14px;
  margin-bottom: 12px;
}
.fmt-dual-mode .dm-answer-box {
  border: 1px dashed #64748b !important; background-color: #ffffff !important;
  padding: 10px 12px; margin-top: 8px; border-radius: 4px;
}
.fmt-dual-mode .dm-dotted-line {
  border-bottom: 1px dotted #94a3b8 !important; height: 26px; width: 100%;
}

/* === LAYOUT: RINGKASAN 1 HALAMAN (Compact A4 — Navy #1B365D & Deep Teal #0F766E) === */
.fmt-ringkasan-1hal {
  font-family: 'Calibri', 'Inter', Arial, sans-serif !important;
  font-size: 8.4pt !important;
  line-height: 1.32 !important;
  color: #1e293b !important;
  padding: 1.1cm 1.4cm 1.0cm 1.4cm !important;
}
.fmt-ringkasan-1hal p,
.fmt-ringkasan-1hal li,
.fmt-ringkasan-1hal td,
.fmt-ringkasan-1hal th { line-height: 1.32 !important; }
.fmt-ringkasan-1hal .r1-sec-bar {
  width: 100%; border-collapse: collapse; border: none !important;
  background-color: transparent !important; padding: 0 !important; margin: 7px 0 4px 0 !important;
}
.fmt-ringkasan-1hal table.r1-hero {
  width: 100%; border-collapse: collapse; border: none !important;
  border-top: 2.5px solid #1B365D !important; border-bottom: 2px solid #0F766E !important;
  margin-bottom: 8px !important;
}
.fmt-ringkasan-1hal table.r1-hero td { border: none !important; vertical-align: middle; }
.fmt-ringkasan-1hal table.r1-meta {
  width: 100%; border-collapse: collapse; border: 1px solid #cbd5e1 !important;
  margin-bottom: 6px !important; font-size: 8.2pt;
}
.fmt-ringkasan-1hal table.r1-meta td {
  border: 1px solid #cbd5e1 !important; padding: 3px 6px !important; vertical-align: top;
}
.fmt-ringkasan-1hal table.r1-meta td.r1-lbl {
  background-color: #F1F5F9 !important; font-weight: 700; color: #1B365D;
}
.fmt-ringkasan-1hal .r1-tp-card {
  width: 100%; border-collapse: collapse; border: none !important;
  background-color: transparent !important; padding: 0 !important; margin-bottom: 6px !important;
}
.fmt-ringkasan-1hal table.r1-steps {
  width: 100%; border-collapse: collapse; border: 1px solid #cbd5e1 !important;
  margin-bottom: 6px !important; font-size: 8.1pt;
}
.fmt-ringkasan-1hal table.r1-steps th {
  background-color: #1B365D !important; color: #ffffff !important;
  font-size: 7.9pt; font-weight: 700; padding: 4px 6px !important;
  border: 1px solid #1B365D !important; text-transform: uppercase;
}
.fmt-ringkasan-1hal table.r1-steps td {
  border: 1px solid #cbd5e1 !important; padding: 4px 6px !important; vertical-align: top;
}
.fmt-ringkasan-1hal table.r1-steps td.r1-stage-pend { background-color: #F8FAFC !important; color: #1B365D; }
.fmt-ringkasan-1hal table.r1-steps td.r1-stage-inti { background-color: #F0FDFA !important; color: #0F766E; }
.fmt-ringkasan-1hal table.r1-steps td.r1-prinsip {
  text-align: center; vertical-align: middle !important; font-style: italic;
  font-weight: 600; color: #0F766E; font-size: 7.8pt;
}
.fmt-ringkasan-1hal table.r1-assess {
  width: 100%; border-collapse: collapse; border: 1px solid #cbd5e1 !important;
  margin-bottom: 8px !important; font-size: 8pt;
}
.fmt-ringkasan-1hal table.r1-assess td {
  border: 1px solid #cbd5e1 !important; padding: 6px 8px !important; vertical-align: top;
}
.fmt-ringkasan-1hal table.r1-sig {
  width: 100%; border-collapse: collapse; border: none !important;
  margin-top: 10px !important; page-break-inside: avoid !important; break-inside: avoid !important;
  font-size: 8.3pt;
}
.fmt-ringkasan-1hal table.r1-sig td {
  border: none !important; padding: 2px 6px !important; text-align: center; vertical-align: top;
}

/* === LAYOUT: PANDUAN MENGAJAR (Clipboard Quick Guide — Forest #166534 & Slate #1E293B) === */
.fmt-panduan-kelas {
  font-family: 'Segoe UI', 'Calibri', Arial, sans-serif !important;
  font-size: 8.1pt !important;
  line-height: 1.3 !important;
  color: #0f172a !important;
  padding: 1.1cm 1.35cm 1.0cm 1.35cm !important;
}
.fmt-panduan-kelas p,
.fmt-panduan-kelas li,
.fmt-panduan-kelas td,
.fmt-panduan-kelas th { line-height: 1.3 !important; }
.fmt-panduan-kelas table.pm-hero {
  width: 100%; border-collapse: collapse; border: none !important;
  border-top: 2.5px solid #166534 !important; border-bottom: 2px solid #1E293B !important;
  margin-bottom: 8px !important;
}
.fmt-panduan-kelas table.pm-hero td { border: none !important; vertical-align: middle; }
.fmt-panduan-kelas table.pm-prep {
  width: 100%; border-collapse: collapse; border: 1px solid #cbd5e1 !important;
  margin-bottom: 8px !important; font-size: 7.9pt;
}
.fmt-panduan-kelas table.pm-prep td {
  border: 1px solid #cbd5e1 !important; padding: 6px 8px !important; vertical-align: top;
}
.fmt-panduan-kelas table.pm-flow {
  width: 100%; border-collapse: collapse; border: 1px solid #cbd5e1 !important;
  margin-bottom: 8px !important; font-size: 7.9pt;
}
.fmt-panduan-kelas table.pm-flow th {
  background-color: #1E293B !important; color: #ffffff !important;
  font-size: 7.7pt; font-weight: 700; padding: 4px 6px !important;
  border: 1px solid #1E293B !important; text-transform: uppercase;
}
.fmt-panduan-kelas table.pm-flow td {
  border: 1px solid #cbd5e1 !important; padding: 4px 6px !important; vertical-align: top;
}
.fmt-panduan-kelas table.pm-flow tr.pm-phase td {
  background-color: #DCFCE7 !important; color: #166534 !important;
  font-weight: 800; font-size: 7.8pt; padding: 3.5px 6px !important;
  border: 1px solid #86efac !important; text-transform: uppercase; letter-spacing: 0.02em;
}
.fmt-panduan-kelas table.pm-flow td.pm-chk {
  text-align: center; vertical-align: middle !important; font-size: 10pt; color: #475569;
}
.fmt-panduan-kelas table.pm-flow td.pm-time {
  text-align: center; vertical-align: middle !important; background-color: #F8FAFC !important;
}
.fmt-panduan-kelas table.pm-flow td.pm-cue-amber {
  background-color: #FFFBEB !important;
}
.fmt-panduan-kelas table.pm-notes {
  width: 100%; border-collapse: collapse; border: 1px solid #cbd5e1 !important;
  margin-top: 6px !important; font-size: 7.9pt;
  page-break-inside: avoid !important; break-inside: avoid !important;
}
.fmt-panduan-kelas table.pm-notes td {
  border: 1px solid #cbd5e1 !important; padding: 6px 8px !important; vertical-align: top;
  background-color: #F8FAFC;
}
.fmt-panduan-kelas .pm-dot-line {
  border-bottom: 1px dotted #94a3b8; height: 15px; width: 100%; margin-top: 2px;
}
`;

export const WORD_EXPORT_CSS = `
/* Reset dasar */
*{box-sizing:border-box;margin:0;padding:0;min-height:0!important;max-height:none!important;
  height:auto!important;flex:none!important;overflow:visible!important;
  position:static!important;float:none!important}
/* Typography */
body{font-family:'Arial',sans-serif;font-size:11pt;line-height:1.5;color:#000;background:#fff}
/* Tables */
table{width:100%!important;border-collapse:collapse!important;margin-bottom:12px;
  display:table!important;table-layout:fixed!important}
tr{display:table-row!important}
td,th{border:1px solid #000;padding:6px 8px;vertical-align:top;
  display:table-cell!important;word-wrap:break-word;overflow-wrap:break-word}
table.borderless-layout,table.borderless-layout tr,table.borderless-layout td,table.borderless-layout th{border:none!important;padding:3px 4px!important}
${LAYOUT_THEME_CSS}
/* Headings */
h1{font-size:16pt;font-weight:bold;margin:12px 0 6px}
h2{font-size:14pt;font-weight:bold;margin:10px 0 5px}
h3{font-size:12pt;font-weight:bold;margin:8px 0 4px}
h4,h5,h6{font-size:11pt;font-weight:bold;margin:6px 0 3px}
/* Paragraphs & lists */
p{margin:4px 0;line-height:1.5}
ul,ol{margin:6px 0;padding-left:20px}
li{margin:2px 0}
/* Inline */
sup{vertical-align:super;font-size:0.75em}
sub{vertical-align:sub;font-size:0.75em}
b,strong{font-weight:bold}
i,em{font-style:italic}
u{text-decoration:underline}
/* Images */
img{max-width:100%;display:block}
/* Page breaks (dikendalikan pruneV2ExportSections) */
.page-break-before{page-break-before:always!important;break-before:page!important}
/* Section wrappers */
[data-v2-export-item]{display:block!important}
/* Div/span umum */
div,span,section,article,main,header,footer,nav,aside{display:block}
`;



/** Bungkus konten menjadi HTML yang dikenali Word (termasuk namespace OMML). */
export const buildWordHtml = (contentHTML: string, title: string): string => {
  const isRingkasan1Hal = contentHTML.includes('fmt-ringkasan-1hal');
  const ringkasanWordCss = isRingkasan1Hal
    ? `
@page WordSection1 {
  size: 21cm 29.7cm;
  margin: 1.1cm 1.35cm 1.0cm 1.35cm;
  mso-header-margin: 0.5cm;
  mso-footer-margin: 0.5cm;
}
div.WordSection1 { page: WordSection1; }
.fmt-ringkasan-1hal { padding: 0 !important; }
body { font-family: 'Calibri', Arial, sans-serif !important; font-size: 8.2pt !important; line-height: 1.28 !important; color: #1e293b !important; }
table { margin-bottom: 6px !important; border-collapse: collapse !important; mso-table-lspace: 0pt; mso-table-rspace: 0pt; }
td, th { border: none; padding: 3px 6px; }
span { display: inline !important; }
`
    : '';
  const bodyHtml = isRingkasan1Hal
    ? `<div class="WordSection1">${contentHTML}</div>`
    : contentHTML;
  return `<html ${WORD_HTML_NAMESPACES}><head><meta charset='utf-8'><title>${title}</title><style>${WORD_EXPORT_CSS}${ringkasanWordCss}</style></head><body>${bodyHtml}</body></html>`;
};

/** Trigger download dan selalu revoke Object URL. */
export const downloadBlob = (blob: Blob, filename: string): void => {
  const url = URL.createObjectURL(blob);
  try {
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
};

/** Container offscreen untuk staging render (tidak terlihat pengguna). */
export const createStagingContainer = (): HTMLDivElement => {
  const el = document.createElement('div');
  el.setAttribute('data-v2-export-stage', 'true');
  el.setAttribute('aria-hidden', 'true');
  el.style.position = 'absolute';
  el.style.left = '-10000px';
  el.style.width = '210mm';
  el.style.background = 'white';
  el.style.pointerEvents = 'none';
  document.body.appendChild(el);
  return el;
};

export const destroyStagingContainer = (el: HTMLElement | null): void => {
  if (el && el.parentNode) el.parentNode.removeChild(el);
};
