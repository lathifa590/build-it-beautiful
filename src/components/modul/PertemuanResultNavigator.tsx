import { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Loader2, RefreshCw, ChevronDown, Maximize2, AlignJustify, AlertTriangle, Sparkles, FileText, ShieldCheck } from 'lucide-react';
import type { RppAuditSummary } from '@/components/modul/RppAuditPanel';
import type {
  GenerationResultV2,
  JenisDokumenPertemuan,
  StatusGenerateDokumen,
} from '@/types/modul';
import {
  JENIS_DOKUMEN_ORDER,
  LABEL_DOKUMEN,
  LABEL_STATUS,
} from '@/lib/pertemuan-generation';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';

export type RegenerateMode = 'default' | 'detail' | 'ringkas';

interface Props {
  result: GenerationResultV2;
  /** Renderer dokumen — memakai renderer lama dengan data pertemuan aktif. */
  renderDokumen: (args: {
    pertemuanId: string;
    jenis: JenisDokumenPertemuan;
    dokumen: unknown;
  }) => React.ReactNode;
  onRetry?: (pertemuanId: string, jenis: JenisDokumenPertemuan) => void;
  /**
   * Dipanggil saat user menekan tombol "Buat Soal Pertemuan X" di tab Soal.
   * Harus membuka SoalConfigModal agar user bisa memilih konfigurasi soal
   * sebelum generate — sama seperti flow V1.
   */
  onOpenSoalModal?: (pertemuanId: string) => void;
  /** Controlled state (opsional) — bila tidak diisi, memakai state internal. */
  activePertemuanId?: string;
  activeJenis?: JenisDokumenPertemuan;
  onChangePertemuan?: (pertemuanId: string) => void;
  onChangeJenis?: (jenis: JenisDokumenPertemuan) => void;
  className?: string;
  headerClassName?: string;
  bodyClassName?: string;
  /** Slot kanan Baris 1 (sejajar pill Pertemuan 1..N — misal Kop, Fokus Preview, Export). */
  row1RightSlot?: React.ReactNode;
  /** Slot kanan Baris 2 (sejajar tab Modul..Refleksi — misal dropdown Tampilan). */
  row2RightSlot?: React.ReactNode;
  /** Callback saat tombol "Audit" di deretan tab dokumen diklik. */
  onOpenAudit?: () => void;
  /** Ringkasan hasil audit pertemuan aktif untuk badge pada tombol "Audit". */
  auditSummary?: RppAuditSummary | null;
}

const statusClass: Record<StatusGenerateDokumen, string> = {
  idle: 'bg-muted text-muted-foreground',
  pending: 'bg-primary/20 text-primary',
  ok: 'bg-emerald-500/20 text-emerald-700',
  error: 'bg-destructive/20 text-destructive',
};

// ─── Regenerate Dropdown (Portal) ─────────────────────────────────────────────
interface RegenDropdownProps {
  onRegenerate: (mode: RegenerateMode) => void;
  isModul?: boolean;
}

const RegenDropdown = ({ onRegenerate, isModul }: RegenDropdownProps) => {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState({ top: 0, left: 0 });
  const triggerRef = useRef<HTMLButtonElement>(null);

  // Hitung posisi dropdown saat dibuka
  const handleOpen = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!open && triggerRef.current) {
      const rect = triggerRef.current.getBoundingClientRect();
      setCoords({ top: rect.bottom + 4, left: rect.left });
    }
    setOpen(v => !v);
  };

  // Tutup saat klik di luar
  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current && !triggerRef.current.contains(target)) {
        // cek apakah klik di dalam dropdown portal
        const dropEl = document.getElementById('regen-dropdown-portal');
        if (!dropEl || !dropEl.contains(target)) setOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open]);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={handleOpen}
        title="Opsi Regenerate"
        aria-label="Opsi Regenerate"
        className="flex items-center gap-0.5 px-1.5 py-1 text-[10px] font-bold rounded-r-md border-2 border-l-0 border-foreground/40 bg-card text-foreground hover:bg-primary/10 transition-colors flex-shrink-0"
      >
        <RefreshCw className="w-3 h-3" />
        <ChevronDown className={`w-2.5 h-2.5 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && createPortal(
        <div
          id="regen-dropdown-portal"
          style={{ position: 'fixed', top: coords.top, left: coords.left, zIndex: 9999 }}
          className="w-48 bg-card border-2 border-foreground rounded-lg shadow-[4px_4px_0px_rgba(0,0,0,0.15)] overflow-hidden"
        >
          {isModul && (
            <div className="flex items-center gap-1.5 px-3 py-1.5 bg-amber-50 border-b border-amber-200">
              <AlertTriangle className="w-3 h-3 text-amber-600 flex-shrink-0" />
              <span className="text-[10px] text-amber-700 font-medium leading-tight">
                Akan mereset dokumen turunan
              </span>
            </div>
          )}
          <button
            className="w-full flex items-center gap-2 px-3 py-2 text-xs font-semibold hover:bg-primary/10 transition-colors text-left"
            onClick={() => { onRegenerate('default'); setOpen(false); }}
          >
            <RefreshCw className="w-3.5 h-3.5 text-primary flex-shrink-0" />
            Generate Ulang
          </button>
          <div className="h-px bg-border" />
          <button
            className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium hover:bg-primary/10 transition-colors text-left text-muted-foreground"
            onClick={() => { onRegenerate('detail'); setOpen(false); }}
          >
            <Maximize2 className="w-3.5 h-3.5 flex-shrink-0" />
            Buat Lebih Detail
          </button>
          <button
            className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium hover:bg-primary/10 transition-colors text-left text-muted-foreground"
            onClick={() => { onRegenerate('ringkas'); setOpen(false); }}
          >
            <AlignJustify className="w-3.5 h-3.5 flex-shrink-0" />
            Buat Lebih Ringkas
          </button>
        </div>,
        document.body
      )}
    </>
  );
};



/**
 * Navigasi hasil V2: pilih pertemuan → pilih tab dokumen milik pertemuan itu.
 * Tidak pernah menampilkan dokumen milik pertemuan lain.
 */
export const PertemuanResultNavigator = ({
  result,
  renderDokumen,
  onRetry,
  onOpenSoalModal,
  activePertemuanId,
  activeJenis,
  onChangePertemuan,
  onChangeJenis,
  className = 'space-y-3',
  headerClassName = 'space-y-3',
  bodyClassName = '',
  row1RightSlot,
  row2RightSlot,
  onOpenAudit,
  auditSummary,
}: Props) => {
  const [innerPertemuanId, setInnerPertemuanId] = useState<string>(
    result.pertemuan[0]?.id ?? '',
  );
  const [innerJenis, setInnerJenis] = useState<JenisDokumenPertemuan>('modul');

  // Alert dialog konfirmasi regenerate Modul
  const [showModulAlert, setShowModulAlert] = useState(false);

  const currentPertemuanId = activePertemuanId ?? innerPertemuanId;
  const currentJenis = activeJenis ?? innerJenis;
  const selectPertemuan = (id: string) => {
    setInnerPertemuanId(id);
    onChangePertemuan?.(id);
  };
  const selectJenis = (j: JenisDokumenPertemuan) => {
    setInnerJenis(j);
    onChangeJenis?.(j);
  };

  const aktif =
    result.pertemuan.find((p) => p.id === currentPertemuanId) ?? result.pertemuan[0];
  if (!aktif) return null;

  const status: StatusGenerateDokumen = aktif.status[currentJenis] ?? 'idle';
  const dipilih = currentJenis === 'modul' ? true : !!aktif.pilihanDokumen[currentJenis];
  const dokumen = aktif.dokumen[currentJenis];

  /** Tangani klik regenerate dari dropdown — Modul perlu konfirmasi lebih dulu */
  const handleRegenerate = (jenis: JenisDokumenPertemuan, _mode: RegenerateMode) => {
    if (jenis === 'modul') {
      setShowModulAlert(true);
    } else {
      onRetry?.(aktif.id, jenis);
    }
  };

  return (
    <>
    <div className={className}>
      <div className={headerClassName}>
        {/* Baris 1: Pill Pertemuan (kiri) + Kontrol Kop / Fokus Preview / Export (kanan) */}
        <div className="flex flex-wrap md:flex-nowrap items-center justify-between gap-2">
          <div className="flex flex-1 gap-1.5 overflow-x-auto no-scrollbar min-w-0">
            {result.pertemuan.map((p) => {
              const isSelected = p.id === aktif.id;
              const isCompact = result.pertemuan.length >= 5;
              const label = isCompact
                ? (isSelected ? `P${p.nomor} · ${p.durasiMenit} mnt` : `P${p.nomor}`)
                : `Pertemuan ${p.nomor} · ${p.durasiMenit} mnt`;

              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => selectPertemuan(p.id)}
                  title={`Pertemuan ${p.nomor} · ${p.durasiMenit} menit`}
                  className={`flex-shrink-0 ${isCompact ? 'px-2.5' : 'px-3'} py-1 text-xs font-bold rounded-md border-2 ${
                    isSelected
                      ? 'bg-primary text-primary-foreground border-foreground'
                      : 'bg-card text-foreground border-foreground/30 hover:border-foreground/60'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
          {row1RightSlot}
        </div>

        {/* Baris 2: Tab Dokumen + Status Inline (kiri) + Pemilih Tampilan (kanan) */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex gap-1.5 overflow-x-auto no-scrollbar items-center min-w-0">
            {JENIS_DOKUMEN_ORDER.map((jenis) => {
              const jStatus = aktif.status[jenis] ?? 'idle';
              const isCompleted = !!aktif.dokumen[jenis];
              const isPending = jStatus === 'pending';
              const isActive = jenis === currentJenis;

              return (
                <div key={jenis} className="flex items-center flex-shrink-0">
                  <button
                    type="button"
                    onClick={() => selectJenis(jenis)}
                    className={`flex-shrink-0 px-2.5 py-1 text-xs font-bold rounded-l-md border-2 flex items-center gap-1.5 transition-all ${
                      isCompleted && isActive ? 'rounded-r-none border-r-0' : 'rounded-md'
                    } ${
                      isActive
                        ? 'bg-foreground text-background border-foreground'
                        : 'bg-card text-foreground border-foreground/30 hover:border-foreground/60'
                    }`}
                  >
                    {isPending && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    {LABEL_DOKUMEN[jenis]}
                    {!isPending && isCompleted && (
                      <span className="w-2 h-2 rounded-full bg-emerald-500 flex-shrink-0" title="Selesai" />
                    )}
                    {!isPending && !isCompleted && jStatus === 'error' && (
                      <span className="w-2 h-2 rounded-full bg-destructive flex-shrink-0" title="Gagal" />
                    )}
                  </button>

                  {/* Tombol dropdown regenerate — hanya saat tab aktif & sudah ada konten */}
                  {isActive && isCompleted && !isPending && onRetry && (
                    <RegenDropdown
                      isModul={jenis === 'modul'}
                      onRegenerate={(mode) => handleRegenerate(jenis, mode)}
                    />
                  )}
                </div>
              );
            })}

            {/* Tombol Audit RPP di deretan tab dokumen */}
            {onOpenAudit && (
              <button
                type="button"
                onClick={onOpenAudit}
                title={
                  auditSummary
                    ? auditSummary.isStale
                      ? 'Hasil audit usang — klik untuk cek ulang'
                      : auditSummary.verdict === 'siap_dipakai'
                        ? 'Audit RPP: Siap dipakai'
                        : auditSummary.verdict === 'perlu_revisi'
                          ? `Audit RPP: ${auditSummary.blockingCount} temuan kritis/penting`
                          : 'Audit RPP: Baru dicek sebagian'
                    : 'Audit RPP Pertemuan Aktif'
                }
                className={`flex-shrink-0 px-2.5 py-1 text-xs font-bold rounded-md border-2 flex items-center gap-1.5 transition-colors ${
                  auditSummary?.verdict === 'perlu_revisi'
                    ? 'bg-rose-50 text-rose-800 border-rose-500 hover:bg-rose-100'
                    : auditSummary?.verdict === 'siap_dipakai' && !auditSummary.isStale
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-600 hover:bg-emerald-100'
                      : 'bg-card text-foreground border-foreground/40 hover:border-foreground hover:bg-muted/60'
                }`}
              >
                <ShieldCheck className="w-3.5 h-3.5 flex-shrink-0" />
                <span>Audit</span>
                {auditSummary && auditSummary.blockingCount > 0 && (
                  <span className="px-1.5 py-0.2 rounded-full text-[10px] font-extrabold bg-rose-600 text-white leading-tight">
                    {auditSummary.blockingCount}
                  </span>
                )}
                {auditSummary && auditSummary.blockingCount === 0 && auditSummary.isStale && (
                  <span className="w-2 h-2 rounded-full bg-amber-500 flex-shrink-0" title="Usang" />
                )}
                {auditSummary && auditSummary.blockingCount === 0 && !auditSummary.isStale && auditSummary.verdict === 'siap_dipakai' && (
                  <span className="w-2 h-2 rounded-full bg-emerald-600 flex-shrink-0" title="Siap dipakai" />
                )}
              </button>
            )}

            {/* Status badge inline di samping tab dokumen (tidak memakan baris sendiri) */}
            <span
              className={`flex-shrink-0 px-2 py-0.5 text-[11px] font-bold rounded-full ${statusClass[status]}`}
            >
              {LABEL_STATUS[status]}
            </span>
            {status === 'error' && onRetry && (
              <button
                type="button"
                onClick={() => {
                  if (currentJenis === 'soal' && onOpenSoalModal) {
                    onOpenSoalModal(aktif.id);
                  } else {
                    onRetry(aktif.id, currentJenis);
                  }
                }}
                className="flex-shrink-0 text-[11px] font-bold underline text-destructive hover:opacity-80"
              >
                Coba lagi
              </button>
            )}
            {status === 'idle' && !dokumen && onRetry && (
              <button
                type="button"
                onClick={() => {
                  if (currentJenis === 'soal' && onOpenSoalModal) {
                    onOpenSoalModal(aktif.id);
                  } else {
                    onRetry(aktif.id, currentJenis);
                  }
                }}
                className="flex-shrink-0 text-[11px] font-bold text-primary underline hover:opacity-80 flex items-center gap-1"
              >
                <Sparkles className="w-3 h-3" />
                Generate sekarang
              </button>
            )}
          </div>
          {row2RightSlot}
        </div>
      </div>

      <div className={bodyClassName}>
        {!dipilih ? (
          currentJenis === 'soal' && onOpenSoalModal ? (
            <div className="p-8 border-2 border-dashed rounded-xl text-center space-y-3 bg-muted/20">
              <p className="text-sm text-muted-foreground">
                Soal untuk Pertemuan {aktif.nomor} belum dikonfigurasi.
              </p>
              <button
                type="button"
                onClick={() => onOpenSoalModal(aktif.id)}
                className="px-4 py-2 text-sm font-bold rounded-md border-2 border-foreground bg-primary text-primary-foreground hover:opacity-90 shadow-brutal-sm"
              >
                Buat Soal Pertemuan {aktif.nomor}…
              </button>
            </div>
          ) : (
            <div className="p-8 border-2 border-dashed rounded-xl text-center space-y-4 bg-muted/20">
              <div className="w-12 h-12 rounded-full bg-muted text-muted-foreground flex items-center justify-center mx-auto">
                <FileText className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <h3 className="font-bold text-base text-foreground">
                  {LABEL_DOKUMEN[currentJenis]} tidak dipilih untuk Pertemuan {aktif.nomor}
                </h3>
                <p className="text-xs text-muted-foreground max-w-md mx-auto">
                  Dokumen ini tidak dicentang pada konfigurasi awal. Anda dapat men-generate dokumen ini sekarang bila dibutuhkan.
                </p>
              </div>
              {onRetry && (
                <button
                  type="button"
                  onClick={() => onRetry(aktif.id, currentJenis)}
                  disabled={status === 'pending'}
                  className="px-4 py-2 text-xs font-bold rounded-lg border-2 border-foreground bg-primary text-primary-foreground hover:opacity-90 shadow-brutal-sm inline-flex items-center gap-2 mx-auto disabled:opacity-50"
                >
                  {status === 'pending' ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Sedang Membuat {LABEL_DOKUMEN[currentJenis]}...
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-3.5 h-3.5" />
                      Generate {LABEL_DOKUMEN[currentJenis]} Sekarang
                    </>
                  )}
                </button>
              )}
            </div>
          )
        ) : status === 'error' ? (
          <div className="p-8 border-2 border-dashed border-destructive/50 bg-destructive/5 rounded-xl text-center space-y-4">
            <div className="w-12 h-12 rounded-full bg-destructive/10 text-destructive flex items-center justify-center mx-auto">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <div>
              <p className="text-sm font-bold text-destructive">
                {LABEL_DOKUMEN[currentJenis]} Pertemuan {aktif.nomor} gagal dibuat
              </p>
              {aktif.errors?.[currentJenis] && (
                <p className="text-xs text-destructive/80 mt-1 max-w-md mx-auto">
                  {aktif.errors[currentJenis]}
                </p>
              )}
            </div>
            {onRetry && (
              <button
                type="button"
                onClick={() => {
                  if (currentJenis === 'soal' && onOpenSoalModal) {
                    onOpenSoalModal(aktif.id);
                  } else {
                    onRetry(aktif.id, currentJenis);
                  }
                }}
                disabled={status === 'pending'}
                className="px-4 py-2 text-xs font-bold rounded-lg border-2 border-foreground bg-card text-foreground hover:bg-muted shadow-brutal-sm inline-flex items-center gap-2 mx-auto"
              >
                {status === 'pending' ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Sedang Membuat Ulang...
                  </>
                ) : (
                  <>
                    <RefreshCw className="w-3.5 h-3.5" />
                    Coba Generate Ulang
                  </>
                )}
              </button>
            )}
          </div>
        ) : !dokumen ? (
          currentJenis === 'soal' && onOpenSoalModal ? (
            <div className="p-8 border-2 border-dashed rounded-xl text-center space-y-3 bg-muted/20">
              <p className="text-sm text-muted-foreground">
                Soal Pertemuan {aktif.nomor} belum dibuat. Pilih konfigurasi jenis soal terlebih dahulu.
              </p>
              <button
                type="button"
                onClick={() => onOpenSoalModal(aktif.id)}
                className="px-4 py-2 text-sm font-bold rounded-md border-2 border-foreground bg-primary text-primary-foreground hover:opacity-90 shadow-brutal-sm"
              >
                Buat Soal Pertemuan {aktif.nomor}…
              </button>
            </div>
          ) : (
            <div className="p-8 md:p-12 border-2 border-dashed border-foreground/30 rounded-xl text-center space-y-4 bg-muted/20">
              <div className="w-12 h-12 rounded-full bg-primary/10 text-primary flex items-center justify-center mx-auto">
                <Sparkles className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <h3 className="font-bold text-base text-foreground">
                  {LABEL_DOKUMEN[currentJenis]} Pertemuan {aktif.nomor} belum dibuat
                </h3>
                <p className="text-xs text-muted-foreground max-w-md mx-auto">
                  Dokumen ini belum di-generate atau terlewat saat proses otomatis. Anda dapat men-generate dokumen ini saja tanpa mempengaruhi dokumen lainnya.
                </p>
              </div>
              {onRetry && (
                <button
                  type="button"
                  onClick={() => onRetry(aktif.id, currentJenis)}
                  disabled={status === 'pending'}
                  className="px-5 py-2.5 text-xs font-bold rounded-lg border-2 border-foreground bg-primary text-primary-foreground hover:opacity-90 shadow-brutal-sm inline-flex items-center gap-2 transition-all disabled:opacity-50 mx-auto"
                >
                  {status === 'pending' ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      Sedang Membuat {LABEL_DOKUMEN[currentJenis]}...
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-4 h-4" />
                      Generate {LABEL_DOKUMEN[currentJenis]} Sekarang
                    </>
                  )}
                </button>
              )}
            </div>
          )
        ) : (
          renderDokumen({ pertemuanId: aktif.id, jenis: currentJenis, dokumen })
        )}
      </div>
    </div>

    {/* Alert Dialog: konfirmasi regenerate Modul (dokumen turunan akan direset) */}
    <AlertDialog open={showModulAlert} onOpenChange={setShowModulAlert}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>⚠️ Regenerate Modul Pertemuan {aktif.nomor}?</AlertDialogTitle>
          <AlertDialogDescription>
            Modul adalah fondasi. Jika Anda men-generate ulang Modul ini, <strong>dokumen turunannya</strong> (LKPD, Asesmen, Materi, Refleksi, Soal) pada Pertemuan {aktif.nomor} akan terdampak dan perlu di-generate ulang juga.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Batal</AlertDialogCancel>
          <AlertDialogAction
            className="bg-destructive hover:bg-destructive/90"
            onClick={() => { onRetry?.(aktif.id, 'modul'); setShowModulAlert(false); }}
          >
            Ya, Regenerate Modul
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
    </>
  );
};
