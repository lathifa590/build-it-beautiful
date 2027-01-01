import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Clock,
  EyeOff,
  Info,
  Loader2,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import {
  type AuditFixPatch,
  buildBatchFixInstruction,
  extractTargetSectionsForFindings,
  formatAuditDiffPreview,
  parseFixPatchesFromResponse,
  stripBase64Deep,
} from '@/lib/rpp-audit-fix';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import type { BabModulPreface, FormData, PertemuanResult } from '@/types/modul';
import {
  type AuditDocTab,
  type AuditFinding,
  type AuditReport,
  type AuditSeverity,
  type AuditVerdict,
  buildAuditCorpus,
  computeAuditFingerprint,
  computeAuditVerdict,
  deduplicateAiAgainstLayer1,
  inferTabFromBagian,
  loadPersistedAudit,
  parseAuditAiJson,
  runLayer1Audit,
  savePersistedAudit,
  validateAiFindings,
} from '@/lib/rpp-audit-rules';

export interface RppAuditQuotaInfo {
  remaining: number;
  limit: number;
  isTrial?: boolean;
  isOnboardingQuota?: boolean;
}

export interface RppAuditSummary {
  verdict: AuditVerdict;
  blockingCount: number;
  totalCount: number;
  isStale: boolean;
}

interface RppAuditPanelProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  pertemuan: PertemuanResult | null;
  formData: FormData;
  modulPreface?: BabModulPreface;
  jpMinutesOverride?: number;
  quotaInfo?: RppAuditQuotaInfo | null;
  onNavigateToTarget: (tab: AuditDocTab, kutipan?: string) => void;
  onAuditSummaryChange?: (summary: RppAuditSummary | null) => void;
  onQuotaResponse?: (data: any) => void;
  /** Dipanggil hanya setelah guru menyetujui patch pada Review Diff (Sebelum/Sesudah). */
  onApplyAuditPatches?: (patches: AuditFixPatch[]) => void;
}

const SEVERITY_ORDER: Record<AuditSeverity, number> = {
  kritis: 0,
  penting: 1,
  saran: 2,
};

const SEVERITY_STYLE: Record<
  AuditSeverity,
  { label: string; badgeClass: string; borderClass: string }
> = {
  kritis: {
    label: 'Kritis',
    badgeClass: 'bg-rose-100 text-rose-800 border-rose-300',
    borderClass: 'border-l-rose-500',
  },
  penting: {
    label: 'Penting',
    badgeClass: 'bg-amber-100 text-amber-800 border-amber-300',
    borderClass: 'border-l-amber-500',
  },
  saran: {
    label: 'Saran',
    badgeClass: 'bg-sky-100 text-sky-800 border-sky-300',
    borderClass: 'border-l-sky-500',
  },
};

const TAB_LABELS: Record<AuditDocTab, string> = {
  modul: 'Modul',
  lkpd: 'LKPD',
  asesmen: 'Asesmen',
  soal: 'Soal',
  materi: 'Materi',
  refleksi: 'Refleksi',
};

export const RppAuditPanel = ({
  open,
  onOpenChange,
  pertemuan,
  formData,
  modulPreface,
  jpMinutesOverride,
  quotaInfo,
  onNavigateToTarget,
  onAuditSummaryChange,
  onQuotaResponse,
  onApplyAuditPatches,
}: RppAuditPanelProps) => {
  const [report, setReport] = useState<AuditReport | null>(null);
  const [ignoredIds, setIgnoredIds] = useState<string[]>([]);
  const [fixedIds, setFixedIds] = useState<string[]>([]);
  const [severityFilter, setSeverityFilter] = useState<'all' | AuditSeverity>('all');
  const [showIgnored, setShowIgnored] = useState(false);
  const [showFixed, setShowFixed] = useState(false);
  const [isRunningAi, setIsRunningAi] = useState(false);
  const [aiNotice, setAiNotice] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [isFixing, setIsFixing] = useState(false);
  const [fixError, setFixError] = useState<string | null>(null);
  const [pendingFix, setPendingFix] = useState<{
    reply: string;
    patches: AuditFixPatch[];
    sourceFindingIds: string[];
  } | null>(null);

  const liveFingerprint = useMemo(() => {
    if (!pertemuan) return '';
    return computeAuditFingerprint({
      pertemuan,
      formData,
      modulPreface,
      jpMinutesOverride,
    });
  }, [pertemuan, formData, modulPreface, jpMinutesOverride]);

  // Muat hasil audit & status "Abaikan" dari localStorage saat pertemuan aktif berubah
  useEffect(() => {
    if (!pertemuan?.id) {
      setReport(null);
      setIgnoredIds([]);
      setFixedIds([]);
      setSelectedIds([]);
      setPendingFix(null);
      setFixError(null);
      return;
    }
    const persisted = loadPersistedAudit(pertemuan.id);
    if (persisted) {
      setReport(persisted.report);
      setIgnoredIds(persisted.ignoredIds);
      setFixedIds(persisted.fixedIds ?? []);
    } else {
      setReport(null);
      setIgnoredIds([]);
      setFixedIds([]);
    }
    setSelectedIds([]);
    setPendingFix(null);
    setFixError(null);
  }, [pertemuan?.id]);

  const isStale = Boolean(report && liveFingerprint && report.fingerprint !== liveFingerprint);

  const dismissedIds = useMemo(() => [...ignoredIds, ...fixedIds], [ignoredIds, fixedIds]);

  const verdict: AuditVerdict = useMemo(() => {
    if (!report) return 'baru_dicek_sebagian';
    return computeAuditVerdict(report, dismissedIds);
  }, [report, dismissedIds]);

  const counts = useMemo(() => {
    const ignoredSet = new Set(ignoredIds);
    const fixedSet = new Set(fixedIds);
    const active = (report?.findings ?? []).filter(
      (f) => !ignoredSet.has(f.id) && !fixedSet.has(f.id),
    );
    return {
      kritis: active.filter((f) => f.severity === 'kritis').length,
      penting: active.filter((f) => f.severity === 'penting').length,
      saran: active.filter((f) => f.severity === 'saran').length,
      totalActive: active.length,
      totalIgnored: (report?.findings ?? []).filter((f) => ignoredSet.has(f.id)).length,
      totalFixed: (report?.findings ?? []).filter((f) => fixedSet.has(f.id)).length,
    };
  }, [report, ignoredIds, fixedIds]);

  // Laporkan ringkasan ke parent (untuk badge di tombol "Audit")
  useEffect(() => {
    if (!onAuditSummaryChange) return;
    if (!report) {
      onAuditSummaryChange(null);
      return;
    }
    onAuditSummaryChange({
      verdict,
      blockingCount: counts.kritis + counts.penting,
      totalCount: counts.totalActive,
      isStale,
    });
  }, [onAuditSummaryChange, report, verdict, counts.kritis, counts.penting, counts.totalActive, isStale]);

  const handleRunQuickAudit = () => {
    if (!pertemuan) return;
    const l1Findings = runLayer1Audit({
      pertemuan,
      formData,
      modulPreface,
      jpMinutesOverride,
    });

    // Jika dokumen belum berubah sejak audit terakhir, pertahankan hasil Lapis 2 yang sudah ada
    const keepAi = Boolean(report && report.fingerprint === liveFingerprint && report.layer2Status === 'done');
    const existingAiFindings = keepAi
      ? (report?.findings ?? []).filter((f) => f.source === 'ai')
      : [];

    const nextReport: AuditReport = {
      pertemuanId: pertemuan.id,
      pertemuanNomor: pertemuan.nomor,
      checkedAt: new Date().toISOString(),
      fingerprint: liveFingerprint,
      layer1Done: true,
      layer2Status: keepAi ? 'done' : 'idle',
      droppedAiCount: keepAi ? (report?.droppedAiCount ?? 0) : 0,
      findings: [...l1Findings, ...existingAiFindings],
    };

    // Pertahankan ignoredIds yang masih relevan dengan temuan saat ini; reset fixedIds karena dokumen sudah dicek ulang
    const validIds = new Set(nextReport.findings.map((f) => f.id));
    const nextIgnored = ignoredIds.filter((id) => validIds.has(id));

    setReport(nextReport);
    setIgnoredIds(nextIgnored);
    setFixedIds([]);
    setAiNotice(null);
    savePersistedAudit(pertemuan.id, { report: nextReport, ignoredIds: nextIgnored, fixedIds: [] });
  };

  const handleRunDeepAiAudit = async () => {
    if (!pertemuan || isRunningAi) return;
    setIsRunningAi(true);
    setAiNotice(null);

    // Pastikan Lapis 1 terbaru sudah dijalankan agar acuan deduplikasi akurat
    const l1Findings = runLayer1Audit({
      pertemuan,
      formData,
      modulPreface,
      jpMinutesOverride,
    });

    const runningReport: AuditReport = {
      pertemuanId: pertemuan.id,
      pertemuanNomor: pertemuan.nomor,
      checkedAt: new Date().toISOString(),
      fingerprint: liveFingerprint,
      layer1Done: true,
      layer2Status: 'running',
      droppedAiCount: 0,
      findings: l1Findings,
    };
    setReport(runningReport);

    try {
      const { data, error } = await supabase.functions.invoke('generate-content', {
        body: {
          type: 'audit-rpp',
          data: {
            pertemuanNomor: pertemuan.nomor,
            durasiMenit: pertemuan.durasiMenit,
            formReference: {
              kurikulum: formData.kurikulum,
              mataPelajaran: formData.mataPelajaran,
              materi: formData.materi,
              subMateri: formData.subMateri,
              fase: formData.fase,
              kelas: formData.kelas,
              semester: formData.semester,
              capaianPembelajaran: formData.capaianPembelajaran,
              tujuanPembelajaran: formData.tujuanPembelajaran,
              modelPembelajaran: formData.modelPembelajaran,
              metodePembelajaran: formData.metodePembelajaran,
              dimensiProfilLulusan: formData.dimensiProfilLulusan,
              lintasDisiplinIlmu: formData.lintasDisiplinIlmu,
              aspekPengetahuanAwal: formData.aspekPengetahuanAwal,
              aspekMinat: formData.aspekMinat,
              aspekLatarBelakang: formData.aspekLatarBelakang,
              aspekKebutuhanBelajar: formData.aspekKebutuhanBelajar,
            },
            pemahamanBermakna: modulPreface?.pemahaman_bermakna || '',
            dokumen: pertemuan.dokumen,
            layer1Summary: l1Findings.map((f) => ({
              ruleCode: f.ruleCode,
              bagian: f.bagian,
              masalah: f.masalah,
            })),
          },
        },
      });

      if (error || data?.error) {
        const errMsg = data?.error || error?.message || 'Gagal menjalankan Audit Mendalam AI. Kuota tidak dipotong.';
        const errReport: AuditReport = {
          ...runningReport,
          layer2Status: 'error',
          layer2Error: errMsg,
        };
        setReport(errReport);
        savePersistedAudit(pertemuan.id, { report: errReport, ignoredIds });
        return;
      }

      if (onQuotaResponse && data) {
        onQuotaResponse(data);
      }

      const payload = data?.data;
      let rawItems: unknown[] = [];
      let wasTruncated = Boolean(payload?.wasTruncated);
      if (Array.isArray(payload?.findings)) {
        rawItems = payload.findings;
      } else if (Array.isArray(payload)) {
        rawItems = payload;
      } else if (typeof payload === 'string') {
        const parsed = parseAuditAiJson(payload);
        rawItems = parsed.items;
        wasTruncated = wasTruncated || parsed.wasTruncated;
      }

      const corpus = buildAuditCorpus({
        pertemuan,
        formData,
        modulPreface,
        jpMinutesOverride,
      });
      const { findings: validatedAi, droppedCount } = validateAiFindings(rawItems, corpus);
      const dedupedAi = deduplicateAiAgainstLayer1(l1Findings, validatedAi);

      const finalReport: AuditReport = {
        pertemuanId: pertemuan.id,
        pertemuanNomor: pertemuan.nomor,
        checkedAt: new Date().toISOString(),
        fingerprint: liveFingerprint,
        layer1Done: true,
        layer2Status: 'done',
        layer2Truncated: wasTruncated,
        droppedAiCount: droppedCount,
        findings: [...l1Findings, ...dedupedAi],
      };

      const validIds = new Set(finalReport.findings.map((f) => f.id));
      const nextIgnored = ignoredIds.filter((id) => validIds.has(id));

      setReport(finalReport);
      setIgnoredIds(nextIgnored);
      setFixedIds([]);
      if (wasTruncated) {
        setAiNotice('Sebagian respons AI sempat terpotong; temuan yang utuh tetap berhasil dipulihkan.');
      }
      savePersistedAudit(pertemuan.id, { report: finalReport, ignoredIds: nextIgnored, fixedIds: [] });
    } catch (err: any) {
      const errMsg = err?.message || 'Terjadi kesalahan jaringan saat Audit Mendalam AI. Kuota tidak dipotong.';
      const errReport: AuditReport = {
        ...runningReport,
        layer2Status: 'error',
        layer2Error: errMsg,
      };
      setReport(errReport);
      savePersistedAudit(pertemuan.id, { report: errReport, ignoredIds });
    } finally {
      setIsRunningAi(false);
    }
  };

  const handleToggleIgnore = (findingId: string) => {
    if (!pertemuan || !report) return;
    const nextIgnored = ignoredIds.includes(findingId)
      ? ignoredIds.filter((id) => id !== findingId)
      : [...ignoredIds, findingId];
    setIgnoredIds(nextIgnored);
    setSelectedIds((prev) => prev.filter((id) => id !== findingId));
    savePersistedAudit(pertemuan.id, { report, ignoredIds: nextIgnored, fixedIds });
  };

  const handleToggleSelect = (findingId: string) => {
    setSelectedIds((prev) =>
      prev.includes(findingId) ? prev.filter((id) => id !== findingId) : [...prev, findingId],
    );
  };

  const handleRequestFix = async (targetFindings: AuditFinding[]) => {
    if (!pertemuan || !onApplyAuditPatches || targetFindings.length === 0 || isFixing) return;
    setIsFixing(true);
    setFixError(null);
    setPendingFix(null);

    try {
      const targetSections = extractTargetSectionsForFindings(targetFindings, pertemuan, formData);
      if (targetSections.length === 0) {
        setFixError('Bagian dokumen untuk temuan ini belum tersedia atau belum di-generate.');
        return;
      }

      const instruction = buildBatchFixInstruction(targetFindings, pertemuan, formData);
      const uniqueTabs = Array.from(new Set(targetSections.map((s) => s.tab)));
      const activeTabLabel = uniqueTabs.length === 1 ? uniqueTabs[0] : 'modul';

      const { data, error } = await supabase.functions.invoke('generate-content', {
        body: {
          type: 'chat-revise',
          data: {
            activeTab: activeTabLabel,
            instruction,
            sections: targetSections.map((s) => ({
              key: s.key,
              label: s.label,
              value: stripBase64Deep(s.value),
            })),
            history: [],
            formContext: {
              mataPelajaran: formData.mataPelajaran,
              materi: formData.materi,
              kelas: formData.kelas,
              fase: formData.fase,
            },
          },
        },
      });

      if (error || data?.error) {
        setFixError(
          data?.error ||
            error?.message ||
            'Gagal meminta usulan perbaikan AI. Kuota tidak dipotong.',
        );
        return;
      }

      if (onQuotaResponse && data) {
        onQuotaResponse(data);
      }

      const rawResult = data?.data ?? data;
      const patches = parseFixPatchesFromResponse(rawResult?.patches, targetSections);
      if (patches.length === 0) {
        setFixError(
          'AI tidak mengirimkan perubahan terstruktur yang bisa diterapkan (dokumen belum berubah). Silakan coba klik Perbaiki lagi atau edit langsung pada dokumen.',
        );
        return;
      }

      setPendingFix({
        reply:
          typeof rawResult?.reply === 'string' && rawResult.reply.trim()
            ? rawResult.reply.trim()
            : `Usulan perbaikan siap untuk ${patches.length} bagian terkait.`,
        patches,
        sourceFindingIds: targetFindings.map((f) => f.id),
      });
    } catch (err: any) {
      setFixError(err?.message || 'Terjadi kesalahan jaringan saat meminta perbaikan AI. Kuota tidak dipotong.');
    } finally {
      setIsFixing(false);
    }
  };

  const markFindingsAsFixed = (idsToMark: string[]) => {
    if (!pertemuan || !report || idsToMark.length === 0) return;
    const nextFixed = Array.from(new Set([...fixedIds, ...idsToMark]));
    setFixedIds(nextFixed);
    setSelectedIds((prev) => prev.filter((id) => !idsToMark.includes(id)));
    savePersistedAudit(pertemuan.id, { report, ignoredIds, fixedIds: nextFixed });
  };

  const handleApproveSinglePatch = (patch: AuditFixPatch) => {
    if (!onApplyAuditPatches || !pendingFix) return;
    onApplyAuditPatches([patch]);
    const remaining = pendingFix.patches.filter((p) => p.key !== patch.key);
    if (remaining.length === 0) {
      markFindingsAsFixed(pendingFix.sourceFindingIds);
      setPendingFix(null);
    } else {
      setPendingFix({ ...pendingFix, patches: remaining });
    }
  };

  const handleRejectSinglePatch = (patchKey: string) => {
    if (!pendingFix) return;
    const remaining = pendingFix.patches.filter((p) => p.key !== patchKey);
    setPendingFix(remaining.length > 0 ? { ...pendingFix, patches: remaining } : null);
  };

  const handleApproveAllPatches = () => {
    if (!onApplyAuditPatches || !pendingFix) return;
    onApplyAuditPatches(pendingFix.patches);
    markFindingsAsFixed(pendingFix.sourceFindingIds);
    setPendingFix(null);
  };

  const visibleFindings = useMemo(() => {
    if (!report) return [];
    const ignoredSet = new Set(ignoredIds);
    const fixedSet = new Set(fixedIds);
    return [...report.findings]
      .filter((f) => {
        if (ignoredSet.has(f.id)) return showIgnored;
        if (fixedSet.has(f.id)) return showFixed;
        return true;
      })
      .filter((f) => (severityFilter === 'all' ? true : f.severity === severityFilter))
      .sort((a, b) => {
        const aDismissed = ignoredSet.has(a.id) || fixedSet.has(a.id) ? 1 : 0;
        const bDismissed = ignoredSet.has(b.id) || fixedSet.has(b.id) ? 1 : 0;
        if (aDismissed !== bDismissed) return aDismissed - bDismissed;
        return SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity];
      });
  }, [report, ignoredIds, fixedIds, showIgnored, showFixed, severityFilter]);

  const handleJump = (finding: AuditFinding, overrideTab?: AuditDocTab, overrideQuote?: string) => {
    const tab = overrideTab ?? finding.targets?.[0]?.tab ?? inferTabFromBagian(finding.bagian);
    onNavigateToTarget(tab, overrideQuote ?? finding.kutipan);
  };

  const quotaLabel = useMemo(() => {
    if (!quotaInfo) return 'Unlimited (API Key Sendiri)';
    return `Sisa kuota: ${quotaInfo.remaining}/${quotaInfo.limit}`;
  }, [quotaInfo]);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="w-full sm:max-w-[460px] p-0 flex flex-col bg-background border-l-2 border-foreground"
      >
        {/* Header */}
        <SheetHeader className="px-4 py-3.5 border-b border-border bg-card space-y-1 text-left">
          <div className="flex items-center gap-2 pr-6">
            <ShieldCheck className="w-5 h-5 text-emerald-700 flex-shrink-0" />
            <SheetTitle className="text-base font-extrabold">
              Audit RPP {pertemuan ? `— Pertemuan ${pertemuan.nomor}` : ''}
            </SheetTitle>
          </div>
          <SheetDescription className="text-xs text-muted-foreground">
            Periksa kesesuaian alokasi waktu, kepadatan TP, konsistensi skor, dan kelengkapan dokumen pertemuan aktif.
          </SheetDescription>
        </SheetHeader>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3.5">
          {!pertemuan ? (
            <div className="p-6 text-center text-sm text-muted-foreground border border-dashed rounded-lg">
              Pilih atau generate pertemuan terlebih dahulu untuk menjalankan audit.
            </div>
          ) : (
            <>
              {/* Tombol Aksi: Audit Cepat (Gratis) & Audit Mendalam (AI) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={handleRunQuickAudit}
                  className="flex flex-col items-start gap-0.5 px-3 py-2.5 rounded-lg border-2 border-foreground bg-emerald-600 text-white hover:bg-emerald-700 transition-colors text-left shadow-brutal-sm"
                >
                  <span className="flex items-center gap-1.5 text-xs font-extrabold">
                    <Zap className="w-3.5 h-3.5" />
                    Audit Cepat (Gratis)
                  </span>
                  <span className="text-[10px] text-emerald-50/90 font-medium">
                    Cek waktu, TP, skor, kunci PG & bagian kosong · 0 kuota
                  </span>
                </button>

                <button
                  type="button"
                  onClick={handleRunDeepAiAudit}
                  disabled={isRunningAi}
                  className="flex flex-col items-start gap-0.5 px-3 py-2.5 rounded-lg border-2 border-foreground bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-60 disabled:cursor-wait transition-colors text-left shadow-brutal-sm"
                >
                  <span className="flex items-center gap-1.5 text-xs font-extrabold w-full justify-between">
                    <span className="flex items-center gap-1.5">
                      {isRunningAi ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="w-3.5 h-3.5" />
                      )}
                      {isRunningAi ? 'Mengaudit (AI)...' : 'Audit Mendalam (AI)'}
                    </span>
                  </span>
                  <span className="text-[10px] text-slate-200/90 font-medium">
                    {quotaLabel} · 1 panggilan (gagal = 0 kuota)
                  </span>
                </button>
              </div>

              {report?.layer2Status === 'error' && report.layer2Error && (
                <div className="p-2.5 rounded-lg border border-rose-300 bg-rose-50 text-rose-900 text-xs flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 text-rose-600 flex-shrink-0 mt-0.5" />
                  <div>
                    <p className="font-bold">Audit Mendalam AI gagal (kuota tidak dipotong)</p>
                    <p className="text-[11px] text-rose-800 mt-0.5">{report.layer2Error}</p>
                  </div>
                </div>
              )}

              {aiNotice && (
                <div className="p-2.5 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 text-[11px] flex items-start gap-2">
                  <Info className="w-3.5 h-3.5 text-amber-600 flex-shrink-0 mt-0.5" />
                  <span>{aiNotice}</span>
                </div>
              )}

              {/* Banner Hasil Audit Usang */}
              {isStale && (
                <div className="flex items-start justify-between gap-2 p-2.5 rounded-lg border border-amber-300 bg-amber-50 text-amber-900">
                  <div className="flex items-start gap-2 text-xs">
                    <Clock className="w-4 h-4 text-amber-600 flex-shrink-0 mt-0.5" />
                    <div>
                      <p className="font-bold">Hasil audit usang</p>
                      <p className="text-[11px] text-amber-800">
                        Dokumen telah berubah sejak pemeriksaan terakhir. Jalankan ulang agar hasil akurat.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleRunQuickAudit}
                    className="flex-shrink-0 px-2 py-1 text-[11px] font-bold rounded border border-amber-400 bg-white hover:bg-amber-100 text-amber-900"
                  >
                    Cek Ulang
                  </button>
                </div>
              )}

              {/* Kartu Ringkasan Status */}
              {report ? (
                <div className="rounded-lg border-2 border-foreground/20 bg-card p-3 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {verdict === 'siap_dipakai' && (
                        <CheckCircle2 className="w-5 h-5 text-emerald-600 flex-shrink-0" />
                      )}
                      {verdict === 'perlu_revisi' && (
                        <AlertCircle className="w-5 h-5 text-rose-600 flex-shrink-0" />
                      )}
                      {verdict === 'baru_dicek_sebagian' && (
                        <AlertTriangle className="w-5 h-5 text-amber-600 flex-shrink-0" />
                      )}
                      <div>
                        <span
                          className={`inline-block px-2 py-0.5 text-xs font-extrabold rounded-full ${
                            verdict === 'siap_dipakai'
                              ? 'bg-emerald-100 text-emerald-800'
                              : verdict === 'perlu_revisi'
                                ? 'bg-rose-100 text-rose-800'
                                : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {verdict === 'siap_dipakai'
                            ? 'Siap dipakai'
                            : verdict === 'perlu_revisi'
                              ? 'Perlu revisi'
                              : 'Baru dicek sebagian'}
                        </span>
                        <p className="text-[11px] text-muted-foreground mt-1 leading-snug">
                          {verdict === 'siap_dipakai'
                            ? 'Lapis 1 & Lapis 2 selesai tanpa temuan kritis atau penting.'
                            : verdict === 'perlu_revisi'
                              ? 'Masih ada temuan kritis atau penting yang perlu diperbaiki.'
                              : report.layer2Truncated
                                ? 'Sebagian respons AI terpotong sehingga audit belum lengkap. Jalankan ulang Audit Mendalam (AI).'
                                : report.droppedAiCount > 0
                                  ? 'Sebagian temuan AI dibuang validator karena kutipan tidak cocok. Jalankan ulang Audit Mendalam (AI) untuk kepastian.'
                                  : 'Audit Cepat selesai tanpa temuan berat. Jalankan Audit Mendalam (AI) agar status bisa menjadi Siap dipakai.'}
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Hitungan Severity */}
                  <div className="grid grid-cols-3 gap-1.5 pt-1 border-t border-border text-center">
                    <div className="rounded bg-rose-50 px-2 py-1 border border-rose-200/70">
                      <div className="text-sm font-extrabold text-rose-700">{counts.kritis}</div>
                      <div className="text-[10px] font-semibold text-rose-800">Kritis</div>
                    </div>
                    <div className="rounded bg-amber-50 px-2 py-1 border border-amber-200/70">
                      <div className="text-sm font-extrabold text-amber-700">{counts.penting}</div>
                      <div className="text-[10px] font-semibold text-amber-800">Penting</div>
                    </div>
                    <div className="rounded bg-sky-50 px-2 py-1 border border-sky-200/70">
                      <div className="text-sm font-extrabold text-sky-700">{counts.saran}</div>
                      <div className="text-[10px] font-semibold text-sky-800">Saran</div>
                    </div>
                  </div>

                  {report.droppedAiCount > 0 && (
                    <p className="text-[11px] text-muted-foreground flex items-center gap-1.5 pt-1 border-t border-border">
                      <Info className="w-3.5 h-3.5 flex-shrink-0" />
                      {report.droppedAiCount} temuan AI dibuang otomatis karena kutipannya tidak cocok dengan dokumen.
                    </p>
                  )}
                </div>
              ) : (
                <div className="rounded-lg border-2 border-dashed border-border p-5 text-center space-y-2 bg-muted/20">
                  <ShieldCheck className="w-8 h-8 text-muted-foreground mx-auto" />
                  <p className="text-xs font-bold text-foreground">
                    Pertemuan {pertemuan.nomor} belum diaudit
                  </p>
                  <p className="text-[11px] text-muted-foreground leading-relaxed">
                    Klik <strong>Audit Cepat (Gratis)</strong> untuk langsung memeriksa alokasi menit, kepadatan TP, sebaran kunci PG, konsistensi skor, dan bagian wajib.
                  </p>
                </div>
              )}

              {/* Filter Severity & Toggle Diabaikan */}
              {report && report.findings.length > 0 && (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1">
                      {(['all', 'kritis', 'penting', 'saran'] as const).map((sev) => (
                        <button
                          key={sev}
                          type="button"
                          onClick={() => setSeverityFilter(sev)}
                          className={`px-2 py-0.5 text-[11px] font-bold rounded-md border transition-colors ${
                            severityFilter === sev
                              ? 'bg-foreground text-background border-foreground'
                              : 'bg-card text-foreground border-border hover:bg-muted'
                          }`}
                        >
                          {sev === 'all' ? 'Semua' : SEVERITY_STYLE[sev].label}
                        </button>
                      ))}
                    </div>

                    <div className="flex items-center gap-2">
                      {counts.totalFixed > 0 && (
                        <button
                          type="button"
                          onClick={() => setShowFixed((v) => !v)}
                          className="text-[11px] font-semibold text-emerald-700 hover:text-emerald-900 underline"
                        >
                          {showFixed
                            ? 'Sembunyikan diperbaiki'
                            : `Sudah diperbaiki (${counts.totalFixed})`}
                        </button>
                      )}
                      {counts.totalIgnored > 0 && (
                        <button
                          type="button"
                          onClick={() => setShowIgnored((v) => !v)}
                          className="text-[11px] font-semibold text-muted-foreground hover:text-foreground underline"
                        >
                          {showIgnored
                            ? 'Sembunyikan diabaikan'
                            : `Lihat diabaikan (${counts.totalIgnored})`}
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Bar Perbaiki yang dipilih (1 panggilan AI) */}
                  {onApplyAuditPatches && counts.totalActive > 0 && (() => {
                    const selectableFindings = visibleFindings.filter(
                      (f) => !ignoredIds.includes(f.id) && !fixedIds.includes(f.id),
                    );
                    const selectedFindings = selectableFindings.filter((f) => selectedIds.includes(f.id));
                    const allSelected =
                      selectableFindings.length > 0 &&
                      selectableFindings.every((f) => selectedIds.includes(f.id));
                    return (
                      <div className="rounded-lg border border-border bg-muted/40 p-2.5 flex flex-col gap-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <label className="flex items-center gap-1.5 text-[11px] font-bold text-foreground cursor-pointer select-none">
                            <input
                              type="checkbox"
                              checked={allSelected}
                              onChange={() => {
                                if (allSelected) {
                                  setSelectedIds([]);
                                } else {
                                  setSelectedIds(selectableFindings.map((f) => f.id));
                                }
                              }}
                              className="rounded border-foreground/40"
                            />
                            <span>
                              Pilih semua ({selectedFindings.length}/{selectableFindings.length})
                            </span>
                          </label>

                          <button
                            type="button"
                            disabled={selectedFindings.length === 0 || isFixing}
                            onClick={() => handleRequestFix(selectedFindings)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-extrabold rounded-md border-2 border-foreground bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                          >
                            {isFixing ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <Wrench className="w-3 h-3" />
                            )}
                            {isFixing
                              ? 'Menyiapkan perbaikan...'
                              : `Perbaiki yang dipilih (${selectedFindings.length})`}
                          </button>
                        </div>
                        <p className="text-[10px] text-muted-foreground">
                          Semua temuan terpilih diproses dalam <strong>1 panggilan AI</strong> (
                          {quotaInfo ? `1 kuota · sisa ${quotaInfo.remaining}/${quotaInfo.limit}` : 'Unlimited / API Key Sendiri'}
                          ; gagal = 0 kuota). Perubahan baru disimpan setelah Anda setujui.
                        </p>
                      </div>
                    );
                  })()}
                </div>
              )}

              {/* Error saat meminta perbaikan AI */}
              {fixError && (
                <div className="p-2.5 rounded-lg border border-rose-300 bg-rose-50 text-rose-900 text-xs flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 text-rose-600 flex-shrink-0 mt-0.5" />
                    <span>{fixError}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setFixError(null)}
                    className="text-rose-700 hover:text-rose-900"
                    aria-label="Tutup pesan error"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {/* Review Diff (Sebelum / Sesudah) — baru disimpan setelah disetujui guru */}
              {pendingFix && (
                <div className="rounded-lg border-2 border-emerald-600 bg-card p-3 space-y-2.5 shadow-sm">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-xs font-extrabold text-emerald-900 flex items-center gap-1.5">
                        <Wrench className="w-3.5 h-3.5 text-emerald-700" />
                        Tinjau Perbaikan ({pendingFix.patches.length} bagian)
                      </p>
                      <p className="text-[11px] text-muted-foreground mt-0.5 leading-snug">
                        {pendingFix.reply}
                      </p>
                    </div>
                  </div>

                  <p className="text-[10px] font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded px-2 py-1">
                    Belum disimpan ke dokumen. Periksa Sebelum &amp; Sesudah di bawah lalu klik <strong>Terapkan</strong>.
                  </p>

                  <div className="space-y-2.5 max-h-[340px] overflow-y-auto pr-0.5">
                    {pendingFix.patches.map((patch) => (
                      <div
                        key={patch.key}
                        className="rounded-md border border-border bg-background p-2.5 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-extrabold text-foreground">
                            {patch.label}
                          </span>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleApproveSinglePatch(patch)}
                              className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-bold rounded bg-emerald-600 text-white hover:bg-emerald-700"
                            >
                              <Check className="w-3 h-3" />
                              Terapkan
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRejectSinglePatch(patch.key)}
                              className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-bold rounded border border-border bg-card hover:bg-muted text-muted-foreground"
                            >
                              <X className="w-3 h-3" />
                              Tolak
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 gap-1.5 text-[11px]">
                          <div className="rounded border border-rose-200 bg-rose-50/70 p-2">
                            <div className="text-[9px] font-extrabold uppercase tracking-wide text-rose-700 mb-0.5">
                              Sebelum
                            </div>
                            <pre className="whitespace-pre-wrap font-sans text-[11px] text-rose-950/90 max-h-28 overflow-y-auto">
                              {formatAuditDiffPreview(patch.oldValue)}
                            </pre>
                          </div>
                          <div className="rounded border border-emerald-200 bg-emerald-50/70 p-2">
                            <div className="text-[9px] font-extrabold uppercase tracking-wide text-emerald-700 mb-0.5">
                              Sesudah
                            </div>
                            <pre className="whitespace-pre-wrap font-sans text-[11px] text-emerald-950 max-h-28 overflow-y-auto">
                              {formatAuditDiffPreview(patch.newValue)}
                            </pre>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-1.5 border-t border-border">
                    <button
                      type="button"
                      onClick={() => setPendingFix(null)}
                      className="px-2.5 py-1 text-[11px] font-bold rounded-md border border-border bg-card hover:bg-muted text-muted-foreground"
                    >
                      Batal Semua
                    </button>
                    <button
                      type="button"
                      onClick={handleApproveAllPatches}
                      className="inline-flex items-center gap-1 px-3 py-1 text-[11px] font-extrabold rounded-md border-2 border-foreground bg-emerald-600 text-white hover:bg-emerald-700"
                    >
                      <Check className="w-3.5 h-3.5" />
                      Terapkan Semua ({pendingFix.patches.length})
                    </button>
                  </div>
                </div>
              )}

              {/* Daftar Temuan */}
              {report && visibleFindings.length === 0 && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-4 text-center space-y-1">
                  <CheckCircle2 className="w-6 h-6 text-emerald-600 mx-auto" />
                  <p className="text-xs font-bold text-emerald-900">
                    {report.findings.length === 0
                      ? 'Tidak ada masalah ditemukan pada Audit Cepat.'
                      : 'Tidak ada temuan aktif pada filter ini.'}
                  </p>
                  <p className="text-[11px] text-emerald-800">
                    {report.layer2Status !== 'done'
                      ? 'Pemeriksaan substansi (keselarasan TP, materi, dan soal) akan dicek lewat Audit Mendalam (AI).'
                      : 'Dokumen sudah lolos pemeriksaan.'}
                  </p>
                </div>
              )}

              <div className="space-y-2.5">
                {visibleFindings.map((finding) => {
                  const isIgnored = ignoredIds.includes(finding.id);
                  const isFixed = fixedIds.includes(finding.id);
                  const style = SEVERITY_STYLE[finding.severity];
                  const primaryTab =
                    finding.targets?.[0]?.tab ?? inferTabFromBagian(finding.bagian);

                  return (
                    <div
                      key={finding.id}
                      className={`rounded-lg border border-border border-l-4 ${isFixed ? 'border-l-emerald-500' : style.borderClass} bg-card p-3 space-y-2 transition-opacity ${
                        isIgnored || isFixed ? 'opacity-65' : ''
                      }`}
                    >
                      {/* Baris badge */}
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {onApplyAuditPatches && !isIgnored && !isFixed && (
                            <input
                              type="checkbox"
                              checked={selectedIds.includes(finding.id)}
                              onChange={() => handleToggleSelect(finding.id)}
                              aria-label={`Pilih temuan ${finding.bagian}`}
                              className="rounded border-foreground/40 cursor-pointer"
                            />
                          )}
                          <span
                            className={`px-1.5 py-0.5 text-[10px] font-extrabold rounded border ${style.badgeClass}`}
                          >
                            {style.label}
                          </span>
                          <span className="px-1.5 py-0.5 text-[10px] font-semibold rounded bg-muted text-muted-foreground">
                            {finding.status === 'salah' ? 'Salah' : 'Perlu dicek'}
                          </span>
                          <span className="px-1.5 py-0.5 text-[10px] font-medium rounded border border-border text-muted-foreground">
                            {finding.source === 'kode' ? 'Cek Kode' : 'Audit AI'}
                          </span>
                          {isFixed && (
                            <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-emerald-100 text-emerald-800 border border-emerald-300">
                              ✓ Sudah diperbaiki
                            </span>
                          )}
                          {isIgnored && (
                            <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-slate-200 text-slate-700">
                              Diabaikan
                            </span>
                          )}
                        </div>
                        <span className="text-[10px] font-bold text-muted-foreground">
                          Tab {TAB_LABELS[primaryTab]}
                        </span>
                      </div>

                      {/* Bagian */}
                      <div className="text-xs font-extrabold text-foreground">
                        {finding.bagian}
                      </div>

                      {/* Kutipan asli (jika ada) */}
                      {finding.kutipan && (
                        <div className="text-[11px] bg-muted/60 border border-border/70 rounded px-2.5 py-1.5 text-foreground/85 italic break-words">
                          “{finding.kutipan}”
                        </div>
                      )}

                      {/* Bukti tambahan (lintas dokumen) */}
                      {finding.bukti && finding.bukti.length > 0 && (
                        <div className="space-y-1 pt-0.5">
                          <div className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground">
                            Bukti Lintas Bagian:
                          </div>
                          {finding.bukti.map((b, idx) => (
                            <div
                              key={idx}
                              className="flex items-start justify-between gap-2 text-[11px] bg-muted/40 border border-border/60 rounded px-2 py-1"
                            >
                              <div className="min-w-0">
                                <span className="font-bold text-foreground">{b.bagian}:</span>{' '}
                                {b.kutipan ? (
                                  <span className="italic text-foreground/80">“{b.kutipan}”</span>
                                ) : (
                                  <span className="text-muted-foreground">(kosong)</span>
                                )}
                              </div>
                              {b.targetTab && (
                                <button
                                  type="button"
                                  onClick={() => handleJump(finding, b.targetTab, b.kutipan)}
                                  className="flex-shrink-0 text-[10px] font-bold text-primary hover:underline"
                                >
                                  Lihat
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Masalah & Saran */}
                      <p className="text-xs text-foreground leading-relaxed">{finding.masalah}</p>
                      <p className="text-[11px] text-muted-foreground leading-relaxed">
                        <strong className="text-foreground">Saran:</strong> {finding.saran}
                      </p>

                      {/* Aksi Temuan */}
                      <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-border/70">
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleJump(finding)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold rounded-md border border-foreground/30 bg-background hover:bg-muted text-foreground transition-colors"
                          >
                            <ArrowUpRight className="w-3 h-3" />
                            Lihat
                          </button>

                          {onApplyAuditPatches && !isIgnored && !isFixed && (
                            <button
                              type="button"
                              disabled={isFixing}
                              onClick={() => handleRequestFix([finding])}
                              title={
                                quotaInfo
                                  ? 'Perbaiki temuan ini via AI (1 kuota; review Sebelum/Sesudah dulu)'
                                  : 'Perbaiki temuan ini via AI (API Key sendiri; review Sebelum/Sesudah dulu)'
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold rounded-md border border-emerald-600 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 disabled:opacity-50 transition-colors"
                            >
                              {isFixing ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <Wrench className="w-3 h-3" />
                              )}
                              Perbaiki
                            </button>
                          )}
                        </div>

                        {!isFixed && (
                          <button
                            type="button"
                            onClick={() => handleToggleIgnore(finding.id)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold rounded-md text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
                          >
                            {isIgnored ? (
                              <>
                                <RotateCcw className="w-3 h-3" />
                                Pulihkan
                              </>
                            ) : (
                              <>
                                <EyeOff className="w-3 h-3" />
                                Abaikan
                              </>
                            )}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
};
