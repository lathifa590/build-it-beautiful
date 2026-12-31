/**
 * FASE 4B — Dialog export V2 (dipakai desktop, tablet/mobile, dan FAB).
 * Mendukung Live Preview 2 kolom di desktop & tab Preview di mobile.
 */

import React, { useMemo, useState, useEffect } from 'react';
import { Loader2, Eye, SlidersHorizontal, Maximize2, Minimize2, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import {
  describeV2ExportPlan,
  describeV2Skipped,
  type V2ExportFormat,
  type V2ExportPlan,
  type V2ExportScope,
} from '@/lib/pertemuan-export';
import type { JenisDokumenPertemuan } from '@/types/modul';
import {
  type OutputFormat,
  OUTPUT_FORMAT_LABELS,
  OUTPUT_FORMAT_DESCRIPTIONS,
} from '@/types/export-format';
import { ENABLE_OUTPUT_FORMAT_SELECTOR } from '@/lib/feature-flags';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  activeJenis: JenisDokumenPertemuan;
  activePertemuanNomor?: number;
  isExporting: boolean;
  buildPlan: (args: { scope: V2ExportScope }) => V2ExportPlan;
  onExport: (args: { scope: V2ExportScope; format: V2ExportFormat; outputFormat: OutputFormat }) => void;
  /** Sinkronisasi pilihan layout dengan halaman utama (opsional, backward compatible) */
  outputFormat?: OutputFormat;
  onOutputFormatChange?: (fmt: OutputFormat) => void;
  /** Live preview renderer untuk menampilkan wujud dokumen sesuai layout terpilih */
  renderPreview?: (fmt: OutputFormat) => React.ReactNode;
}

const SCOPE_OPTIONS: { value: V2ExportScope; label: string }[] = [
  { value: 'active_document', label: 'Dokumen Aktif' },
  { value: 'active_meeting', label: 'Pertemuan Aktif' },
  { value: 'complete_package', label: 'Paket Semua Pertemuan' },
];

export const V2ExportDialog = ({
  open,
  onOpenChange,
  activeJenis,
  activePertemuanNomor,
  isExporting,
  buildPlan,
  onExport,
  outputFormat: controlledOutputFormat,
  onOutputFormatChange,
  renderPreview,
}: Props) => {
  const [scope, setScope] = useState<V2ExportScope>('active_document');
  const [format, setFormat] = useState<V2ExportFormat>('word');
  const [internalOutputFormat, setInternalOutputFormat] = useState<OutputFormat>(
    controlledOutputFormat ?? 'tabel'
  );
  const [mobileView, setMobileView] = useState<'settings' | 'preview'>('settings');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [previewOnly, setPreviewOnly] = useState(false);

  // Sync internal state when controlled prop changes
  useEffect(() => {
    if (controlledOutputFormat) {
      setInternalOutputFormat(controlledOutputFormat);
    }
  }, [controlledOutputFormat]);

  // Reset view toggles when modal opens
  useEffect(() => {
    if (open) {
      setMobileView('settings');
      setIsFullscreen(false);
      setPreviewOnly(false);
    }
  }, [open]);

  const activeOutputFormat = controlledOutputFormat ?? internalOutputFormat;

  const handleSelectOutputFormat = (fmt: OutputFormat) => {
    setInternalOutputFormat(fmt);
    onOutputFormatChange?.(fmt);
  };

  const plan = useMemo(() => buildPlan({ scope }), [buildPlan, scope]);
  const soalDocxAvailable = scope === 'active_document' && activeJenis === 'soal';
  const effectiveFormat: V2ExportFormat =
    format === 'soal_docx' && !soalDocxAvailable ? 'word' : format;
  const disabled = plan.items.length === 0 || isExporting;

  const included = describeV2ExportPlan(plan);
  const skipped = describeV2Skipped(plan);

  const hasLivePreview = Boolean(ENABLE_OUTPUT_FORMAT_SELECTOR && renderPreview);

  return (
    <Dialog open={open} onOpenChange={(o) => !isExporting && onOpenChange(o)}>
      <DialogContent
        className={
          hasLivePreview
            ? isFullscreen
              ? 'w-[98vw] max-w-[98vw] h-[96vh] max-h-[96vh] flex flex-col p-4 sm:p-5 transition-all'
              : 'max-w-[95vw] md:max-w-5xl max-h-[90vh] flex flex-col p-4 sm:p-6 transition-all'
            : 'max-w-md'
        }
        data-testid="v2-export-dialog"
      >
        <DialogHeader className="shrink-0">
          <DialogTitle>Export Dokumen per Pertemuan</DialogTitle>
          <DialogDescription>
            Pilih cakupan, format file, dan tampilan dokumen. Preview di samping langsung mengikuti pilihanmu.
          </DialogDescription>
        </DialogHeader>

        {/* Mobile tab switcher (Settings vs Live Preview) */}
        {hasLivePreview && (
          <div className="md:hidden grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-muted shrink-0">
            <button
              type="button"
              onClick={() => setMobileView('settings')}
              className={`flex items-center justify-center gap-1.5 py-1.5 rounded-md text-xs font-bold transition-colors ${
                mobileView === 'settings'
                  ? 'bg-background text-foreground shadow-sm'
                  : 'text-muted-foreground'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              Pengaturan
            </button>
            <button
              type="button"
              onClick={() => setMobileView('preview')}
              className={`flex items-center justify-center gap-1.5 py-1.5 rounded-md text-xs font-bold transition-colors ${
                mobileView === 'preview'
                  ? 'bg-background text-foreground shadow-sm'
                  : 'text-muted-foreground'
              }`}
            >
              <Eye className="w-3.5 h-3.5" />
              Live Preview
            </button>
          </div>
        )}

        {/* Body: 2 columns on desktop when live preview enabled */}
        <div
          className={
            hasLivePreview
              ? 'flex-1 min-h-0 grid grid-cols-1 md:grid-cols-12 gap-4 overflow-hidden'
              : 'space-y-4'
          }
        >
          {/* LEFT COLUMN: Controls */}
          <div
            className={
              hasLivePreview
                ? `md:col-span-5 space-y-4 overflow-y-auto pr-1 ${
                    previewOnly
                      ? 'hidden'
                      : mobileView === 'preview'
                        ? 'hidden md:block'
                        : 'block'
                  }`
                : 'space-y-4'
            }
          >
            <div className="space-y-2">
              <p className="text-xs font-bold uppercase text-muted-foreground">Cakupan</p>
              <div className="grid gap-1.5">
                {SCOPE_OPTIONS.map((o) => (
                  <button
                    key={o.value}
                    type="button"
                    disabled={isExporting}
                    data-testid={`v2-scope-${o.value}`}
                    onClick={() => setScope(o.value)}
                    className={`text-left px-3 py-2 rounded-md border-2 text-xs sm:text-sm font-bold ${
                      scope === o.value
                        ? 'bg-primary text-primary-foreground border-foreground'
                        : 'bg-card border-foreground/30'
                    } ${isExporting ? 'opacity-50 cursor-not-allowed' : ''}`}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-bold uppercase text-muted-foreground">Format</p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  data-testid="v2-format-word"
                  disabled={isExporting}
                  onClick={() => setFormat('word')}
                  className={`px-3 py-1.5 rounded-md border-2 text-xs font-bold ${
                    effectiveFormat === 'word'
                      ? 'bg-foreground text-background border-foreground'
                      : 'bg-card border-foreground/30'
                  } ${isExporting ? 'opacity-50 cursor-not-allowed' : ''}`}
                >
                  Word
                </button>
                <button
                  type="button"
                  data-testid="v2-format-pdf"
                  disabled={isExporting}
                  onClick={() => setFormat('pdf')}
                  className={`px-3 py-1.5 rounded-md border-2 text-xs font-bold ${
                    effectiveFormat === 'pdf'
                      ? 'bg-foreground text-background border-foreground'
                      : 'bg-card border-foreground/30'
                  } ${isExporting ? 'opacity-50 cursor-not-allowed' : ''}`}
                >
                  PDF
                </button>
                {soalDocxAvailable && (
                  <button
                    type="button"
                    data-testid="v2-format-soal-docx"
                    disabled={isExporting}
                    onClick={() => setFormat('soal_docx')}
                    className={`px-3 py-1.5 rounded-md border-2 text-xs font-bold ${
                      effectiveFormat === 'soal_docx'
                        ? 'bg-foreground text-background border-foreground'
                        : 'bg-card border-foreground/30'
                    } ${isExporting ? 'opacity-50 cursor-not-allowed' : ''}`}
                  >
                    DOCX Soal (Equation)
                  </button>
                )}
              </div>
              {scope !== 'active_document' && (
                <p className="text-[11px] text-muted-foreground">
                  DOCX Soal (Equation) hanya tersedia untuk scope Dokumen Aktif jenis Soal.
                  Untuk paket, gunakan Word atau PDF.
                </p>
              )}
            </div>

            {ENABLE_OUTPUT_FORMAT_SELECTOR && (
              <div className="space-y-2">
                <p className="text-xs font-bold uppercase text-muted-foreground">Tampilan Dokumen</p>
                <div className="grid grid-cols-2 gap-2">
                  {(Object.entries(OUTPUT_FORMAT_LABELS) as [OutputFormat, string][]).map(([fmt, label]) => (
                    <button
                      key={fmt}
                      type="button"
                      disabled={isExporting}
                      onClick={() => handleSelectOutputFormat(fmt)}
                      className={`text-left px-2.5 py-2 rounded-md border-2 transition-all ${
                        activeOutputFormat === fmt
                          ? 'bg-emerald-600 text-white border-emerald-800 shadow-sm'
                          : 'bg-card border-foreground/20 hover:border-foreground/50'
                      } ${isExporting ? 'opacity-50 cursor-not-allowed' : ''}`}
                    >
                      <div className="text-[11px] font-bold leading-tight">{label}</div>
                      <div
                        className={`text-[10px] mt-0.5 leading-snug line-clamp-2 ${
                          activeOutputFormat === fmt ? 'text-emerald-50' : 'text-muted-foreground'
                        }`}
                      >
                        {OUTPUT_FORMAT_DESCRIPTIONS[fmt]}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="rounded-md border-2 border-foreground/20 p-3 space-y-1 text-xs">
              <p>
                <strong>Pertemuan aktif:</strong> {activePertemuanNomor ?? '-'}
              </p>
              <p>
                <strong>Pertemuan tercakup:</strong> {plan.pertemuanCount}
              </p>
              <p data-testid="v2-plan-count">
                <strong>Jumlah dokumen:</strong> {plan.items.length}
              </p>
              {included.length > 0 && (
                <ul className="list-disc pl-4 max-h-28 overflow-y-auto">
                  {included.map((t) => (
                    <li key={t}>{t}</li>
                  ))}
                </ul>
              )}
              {skipped.length > 0 && (
                <div className="pt-1 text-muted-foreground">
                  <strong>Dilewati:</strong>
                  <ul className="list-disc pl-4">
                    {skipped.map((t) => (
                      <li key={t}>{t}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>

          {/* RIGHT COLUMN: Live Document Preview */}
          {hasLivePreview && (
            <div
              className={`${
                previewOnly ? 'md:col-span-12' : 'md:col-span-7'
              } flex flex-col min-h-0 border-2 border-foreground/20 rounded-xl overflow-hidden bg-slate-100 ${
                !previewOnly && mobileView === 'settings' ? 'hidden md:flex' : 'flex h-[55vh] md:h-auto'
              }`}
            >
              <div className="px-3 py-2 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <Eye className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  {previewOnly ? (
                    <select
                      value={activeOutputFormat}
                      onChange={(e) => handleSelectOutputFormat(e.target.value as OutputFormat)}
                      disabled={isExporting}
                      className="text-xs font-bold text-slate-800 bg-slate-100 border border-slate-300 rounded px-2 py-0.5 outline-none cursor-pointer"
                    >
                      {(Object.entries(OUTPUT_FORMAT_LABELS) as [OutputFormat, string][]).map(([fmt, label]) => (
                        <option key={fmt} value={fmt}>
                          Tampilan: {label}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <span className="text-xs font-bold text-slate-800 truncate">
                      Live Preview: {OUTPUT_FORMAT_LABELS[activeOutputFormat]}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setPreviewOnly((prev) => !prev)}
                    className={`hidden md:inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-semibold transition-colors ${
                      previewOnly
                        ? 'bg-emerald-600 text-white border-emerald-700'
                        : 'bg-slate-50 text-slate-700 border-slate-300 hover:bg-slate-100'
                    }`}
                    title={previewOnly ? 'Tampilkan kembali panel pengaturan' : 'Sembunyikan pengaturan, lihat hasil dokumen saja'}
                  >
                    {previewOnly ? (
                      <>
                        <PanelLeftOpen className="w-3.5 h-3.5" />
                        <span>Pengaturan</span>
                      </>
                    ) : (
                      <>
                        <PanelLeftClose className="w-3.5 h-3.5" />
                        <span>Hasil Saja</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => setIsFullscreen((prev) => !prev)}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-semibold transition-colors ${
                      isFullscreen
                        ? 'bg-slate-800 text-white border-slate-900'
                        : 'bg-slate-50 text-slate-700 border-slate-300 hover:bg-slate-100'
                    }`}
                    title={isFullscreen ? 'Kembalikan ukuran normal' : 'Perbesar layar penuh (Fullscreen)'}
                  >
                    {isFullscreen ? (
                      <>
                        <Minimize2 className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">Normal</span>
                      </>
                    ) : (
                      <>
                        <Maximize2 className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">Fullscreen</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
              <div className="flex-1 overflow-y-auto p-3 sm:p-4">
                <div className={`${previewOnly ? 'max-w-4xl mx-auto' : ''} bg-white shadow-sm border border-slate-200 rounded-md p-3 sm:p-5 pointer-events-none select-none`}>
                  {renderPreview?.(activeOutputFormat)}
                </div>
              </div>
            </div>
          )}
        </div>

        <DialogFooter className="shrink-0 pt-2 border-t">
          <Button
            variant="outline"
            disabled={isExporting}
            onClick={() => onOpenChange(false)}
          >
            Batal
          </Button>
          <Button
            data-testid="v2-export-submit"
            disabled={disabled}
            onClick={() => onExport({ scope, format: effectiveFormat, outputFormat: activeOutputFormat })}
          >
            {isExporting && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
            Export ({OUTPUT_FORMAT_LABELS[activeOutputFormat]})
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
