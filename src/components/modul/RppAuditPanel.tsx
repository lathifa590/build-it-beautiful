import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  EyeOff,
  Info,
  Loader2,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Zap,
} from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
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
}: RppAuditPanelProps) => {
  const [report, setReport] = useState<AuditReport | null>(null);
  const [ignoredIds, setIgnoredIds] = useState<string[]>([]);
  const [severityFilter, setSeverityFilter] = useState<'all' | AuditSeverity>('all');
  const [showIgnored, setShowIgnored] = useState(false);
  const [isRunningAi, setIsRunningAi] = useState(false);
  const [aiNotice, setAiNotice] = useState<string | null>(null);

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
      return;
    }
    const persisted = loadPersistedAudit(pertemuan.id);
    if (persisted) {
      setReport(persisted.report);
      setIgnoredIds(persisted.ignoredIds);
    } else {
      setReport(null);
      setIgnoredIds([]);
    }
  }, [pertemuan?.id]);

  const isStale = Boolean(report && liveFingerprint && report.fingerprint !== liveFingerprint);

  const verdict: AuditVerdict = useMemo(() => {
    if (!report) return 'baru_dicek_sebagian';
    return computeAuditVerdict(report, ignoredIds);
  }, [report, ignoredIds]);

  const counts = useMemo(() => {
    const ignoredSet = new Set(ignoredIds);
    const active = (report?.findings ?? []).filter((f) => !ignoredSet.has(f.id));
    return {
      kritis: active.filter((f) => f.severity === 'kritis').length,
      penting: active.filter((f) => f.severity === 'penting').length,
      saran: active.filter((f) => f.severity === 'saran').length,
      totalActive: active.length,
      totalIgnored: (report?.findings ?? []).filter((f) => ignoredSet.has(f.id)).length,
    };
  }, [report, ignoredIds]);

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

    // Pertahankan ignoredIds yang masih relevan dengan temuan saat ini
    const validIds = new Set(nextReport.findings.map((f) => f.id));
    const nextIgnored = ignoredIds.filter((id) => validIds.has(id));

    setReport(nextReport);
    setIgnoredIds(nextIgnored);
    setAiNotice(null);
    savePersistedAudit(pertemuan.id, { report: nextReport, ignoredIds: nextIgnored });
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
      if (wasTruncated) {
        setAiNotice('Sebagian respons AI sempat terpotong; temuan yang utuh tetap berhasil dipulihkan.');
      }
      savePersistedAudit(pertemuan.id, { report: finalReport, ignoredIds: nextIgnored });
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
    savePersistedAudit(pertemuan.id, { report, ignoredIds: nextIgnored });
  };

  const visibleFindings = useMemo(() => {
    if (!report) return [];
    const ignoredSet = new Set(ignoredIds);
    return [...report.findings]
      .filter((f) => (showIgnored ? true : !ignoredSet.has(f.id)))
      .filter((f) => (severityFilter === 'all' ? true : f.severity === severityFilter))
      .sort((a, b) => {
        const aIgn = ignoredSet.has(a.id) ? 1 : 0;
        const bIgn = ignoredSet.has(b.id) ? 1 : 0;
        if (aIgn !== bIgn) return aIgn - bIgn;
        return SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity];
      });
  }, [report, ignoredIds, showIgnored, severityFilter]);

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
                  const style = SEVERITY_STYLE[finding.severity];
                  const primaryTab =
                    finding.targets?.[0]?.tab ?? inferTabFromBagian(finding.bagian);

                  return (
                    <div
                      key={finding.id}
                      className={`rounded-lg border border-border border-l-4 ${style.borderClass} bg-card p-3 space-y-2 transition-opacity ${
                        isIgnored ? 'opacity-60' : ''
                      }`}
                    >
                      {/* Baris badge */}
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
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
                        </div>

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
