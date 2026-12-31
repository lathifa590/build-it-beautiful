import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from '@/components/ui/sheet';
import { Button } from '@/components/ui/button';
import {
  Sparkles,
  Send,
  Loader2,
  Undo2,
  Check,
  X,
  Pin,
  Mic,
  MicOff,
  MessageSquareText,
} from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { toast } from 'sonner';

export interface RevisableSection {
  key: string;
  label: string;
  value: unknown;
}

interface PendingPatch {
  sectionKey: string;
  sectionLabel: string;
  oldValue: unknown;
  newValue: unknown;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'ai';
  text: string;
  pendingPatches?: PendingPatch[];
  appliedKeys?: string[];
  rejectedKeys?: string[];
}

interface UndoEntry {
  tab: string;
  changes: Array<{ sectionKey: string; previousValue: unknown }>;
}

interface RppChatRevisionPanelProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  activeTab: string;
  sections: RevisableSection[];
  onApplyPatch: (sectionKey: string, newValue: unknown) => void;
  formContext?: {
    mataPelajaran?: string;
    materi?: string;
    kelas?: string;
    fase?: string;
  };
}

const TAB_LABELS: Record<string, string> = {
  modul: 'RPP / Modul Ajar',
  lkpd: 'LKPD',
  asesmen: 'Asesmen',
  materi: 'Bahan Ajar / Materi',
  tindakLanjut: 'Tindak Lanjut',
  soal: 'Bank Soal',
};

const QUICK_PROMPTS_BY_TAB: Record<string, Array<{ label: string; prompt: string }>> = {
  modul: [
    {
      label: '🎲 Tambah Ice Breaking',
      prompt: 'Tambahkan ice breaking seru berdurasi 5 menit yang relevan dengan materi pada bagian Kegiatan Pendahuluan.',
    },
    {
      label: '🔬 Ubah ke Model PBL',
      prompt: 'Ubah Kegiatan Inti menjadi sintaks Problem-Based Learning (PBL) berbasis studi kasus kontekstual.',
    },
    {
      label: '🧩 Tambah Diferensiasi',
      prompt: 'Tambahkan strategi pembelajaran berdiferensiasi (bimbingan, reguler, pengayaan) pada kegiatan pembelajaran.',
    },
    {
      label: '✨ Sederhanakan Bahasa',
      prompt: 'Sederhanakan bahasa pada Tujuan Pembelajaran dan Pemahaman Bermakna agar lebih lugas dan operasional.',
    },
    {
      label: '🔍 Audit RPP Ini',
      prompt: 'Audit RPP ini: apakah sudah selaras antara Tujuan Pembelajaran, Kegiatan Inti, dan prinsip Deep Learning? Berikan saran singkat tanpa mengubah dokumen dulu.',
    },
  ],
  lkpd: [
    { label: '🎲 Tambah Aktivitas Seru', prompt: 'Buat aktivitas di LKPD lebih interaktif dan menyenangkan untuk diskusi kelompok.' },
    { label: '✨ Sederhanakan Instruksi', prompt: 'Sederhanakan bahasa instruksi LKPD agar lebih mudah dipahami siswa secara mandiri.' },
    { label: '🧩 Tambah Tantangan HOTS', prompt: 'Tambahkan 1 pertanyaan pemantik/tantangan HOTS yang aplikatif di akhir aktivitas LKPD.' },
  ],
  asesmen: [
    { label: '🧩 Pertajam Rubrik', prompt: 'Pertajam deskripsi kriteria pada rubrik penilaian agar lebih terukur dan objektif.' },
    { label: '✨ Sederhanakan Soal', prompt: 'Sederhanakan redaksi soal asesmen agar lebih jelas dan tidak ambigu bagi siswa.' },
    { label: '🔍 Cek Keselarasan TP', prompt: 'Periksa apakah asesmen ini sudah selaras dengan materi. Berikan evaluasi singkat tanpa mengubah dokumen dulu.' },
  ],
  materi: [
    { label: '✨ Tambah Contoh Nyata', prompt: 'Tambahkan contoh nyata dari kehidupan sehari-hari siswa agar materi lebih mudah dipahami.' },
    { label: '🧩 Sederhanakan Bahasa', prompt: 'Sederhanakan penjelasan materi agar lebih ringkas, komunikatif, dan sesuai jenjang siswa.' },
  ],
  tindakLanjut: [
    { label: '🧩 Perjelas Remedial', prompt: 'Buat langkah kegiatan remedial lebih konkret dan mudah dipraktikkan guru di kelas.' },
    { label: '✨ Perkaya Pengayaan', prompt: 'Tambahkan ide proyek mini kreatif pada bagian pengayaan untuk siswa yang cepat paham.' },
  ],
};

/** Remove base64 image data before sending JSON to AI so requests stay fast and compact */
function stripBase64Deep(val: unknown): unknown {
  if (typeof val === 'string') {
    return val.startsWith('data:image') ? '[gambar-terlampir]' : val;
  }
  if (Array.isArray(val)) {
    return val.map(stripBase64Deep);
  }
  if (val && typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      out[k] = stripBase64Deep(v);
    }
    return out;
  }
  return val;
}

/** Restore any base64 image strings from original value if AI returned placeholder */
function restoreImagesDeep(newVal: unknown, origVal: unknown): unknown {
  if (typeof newVal === 'string' && newVal === '[gambar-terlampir]' && typeof origVal === 'string') {
    return origVal;
  }
  if (Array.isArray(newVal) && Array.isArray(origVal)) {
    return newVal.map((item, idx) => restoreImagesDeep(item, origVal[idx]));
  }
  if (newVal && typeof newVal === 'object' && origVal && typeof origVal === 'object' && !Array.isArray(newVal) && !Array.isArray(origVal)) {
    const out: Record<string, unknown> = {};
    const origRec = origVal as Record<string, unknown>;
    for (const [k, v] of Object.entries(newVal as Record<string, unknown>)) {
      out[k] = restoreImagesDeep(v, origRec[k]);
    }
    return out;
  }
  return newVal;
}

/** Ensure patched value preserves the fundamental JS type of the original value */
function isCompatibleType(origVal: unknown, nextVal: unknown): boolean {
  if (origVal === null || origVal === undefined) return nextVal !== undefined;
  if (Array.isArray(origVal)) return Array.isArray(nextVal);
  if (typeof origVal === 'object') return typeof nextVal === 'object' && nextVal !== null && !Array.isArray(nextVal);
  return typeof origVal === typeof nextVal;
}

/** Format any section value into readable preview text for Diff cards */
function formatValuePreview(val: unknown): string {
  if (typeof val === 'string') return val;
  if (Array.isArray(val)) {
    return val
      .map((item, i) => {
        if (typeof item === 'string') return `${i + 1}. ${item}`;
        if (item && typeof item === 'object') {
          const rec = item as Record<string, unknown>;
          const head = rec.judul || rec.fase || rec.nama || rec.aspek || rec.kriteria || rec.pertanyaan || rec.soal;
          if (typeof head === 'string') return `${i + 1}. ${head}`;
          return JSON.stringify(item);
        }
        return String(item);
      })
      .join('\n');
  }
  if (val && typeof val === 'object') {
    const rec = val as Record<string, unknown>;
    const lines: string[] = [];
    if (rec.durasi) lines.push(`Durasi: ${rec.durasi}`);
    if (Array.isArray(rec.prinsip)) lines.push(`Prinsip: ${rec.prinsip.join(', ')}`);
    if (Array.isArray(rec.sub_kegiatan)) {
      (rec.sub_kegiatan as any[]).forEach((sk, idx) => {
        lines.push(`${idx + 1}. ${sk.judul || 'Kegiatan'} (${sk.durasi || '-'})`);
        if (Array.isArray(sk.aktivitas)) {
          sk.aktivitas.slice(0, 3).forEach((a: string) => lines.push(`   • ${a}`));
          if (sk.aktivitas.length > 3) lines.push(`   … (+${sk.aktivitas.length - 3} langkah)`);
        }
      });
    } else if (Array.isArray(rec.fase)) {
      (rec.fase as any[]).forEach((f, idx) => {
        lines.push(`${idx + 1}. ${f.nama || f.fase || 'Fase'}`);
        if (Array.isArray(f.kegiatan)) {
          f.kegiatan.slice(0, 2).forEach((k: any) => lines.push(`   • ${typeof k === 'string' ? k : k.judul || k.aktivitas || ''}`));
        }
      });
    } else if (Array.isArray(rec.langkah)) {
      (rec.langkah as string[]).forEach((l, idx) => lines.push(`${idx + 1}. ${l}`));
    }
    if (lines.length > 0) return lines.join('\n');
    const raw = JSON.stringify(val, null, 2);
    return raw.length > 420 ? raw.slice(0, 420) + '…' : raw;
  }
  return String(val ?? '');
}

export const RppChatRevisionPanel: React.FC<RppChatRevisionPanelProps> = ({
  open,
  onOpenChange,
  activeTab,
  sections,
  onApplyPatch,
  formContext,
}) => {
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'ai',
      text: 'Halo! 👋 Saya siap membantu merevisi dokumen ini lewat chat. Klik **perintah cepat** di bawah, pilih **📌 Fokus Seksi**, atau ketik instruksi langsung.',
    },
  ]);
  const [input, setInput] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [diffMode, setDiffMode] = useState(true);
  const [focusedSectionKey, setFocusedSectionKey] = useState<string>('');
  const [undoStack, setUndoStack] = useState<UndoEntry[]>([]);
  const [isListening, setIsListening] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const recognitionRef = useRef<any>(null);

  // Reset focused section if it no longer exists in current tab
  useEffect(() => {
    if (focusedSectionKey && !sections.some((s) => s.key === focusedSectionKey)) {
      setFocusedSectionKey('');
    }
  }, [sections, focusedSectionKey]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isSending]);

  // Stop voice recognition on unmount
  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
    };
  }, []);

  const quickPrompts = useMemo(
    () => QUICK_PROMPTS_BY_TAB[activeTab] || QUICK_PROMPTS_BY_TAB.modul,
    [activeTab]
  );

  const sectionMap = useMemo(() => {
    const map: Record<string, RevisableSection> = {};
    sections.forEach((s) => {
      map[s.key] = s;
    });
    return map;
  }, [sections]);

  const applySinglePatch = useCallback(
    (msgId: string, patch: PendingPatch) => {
      const currentVal = sectionMap[patch.sectionKey]?.value ?? patch.oldValue;
      setUndoStack((prev) => [
        ...prev.slice(-9),
        { tab: activeTab, changes: [{ sectionKey: patch.sectionKey, previousValue: currentVal }] },
      ]);
      onApplyPatch(patch.sectionKey, patch.newValue);
      setMessages((prev) =>
        prev.map((m) =>
          m.id === msgId
            ? {
                ...m,
                appliedKeys: [...(m.appliedKeys || []), patch.sectionKey],
              }
            : m
        )
      );
      toast.success(`Revisi "${patch.sectionLabel}" diterapkan!`);
    },
    [activeTab, onApplyPatch, sectionMap]
  );

  const applyAllPatches = useCallback(
    (msgId: string, patches: PendingPatch[]) => {
      const changes: Array<{ sectionKey: string; previousValue: unknown }> = [];
      patches.forEach((p) => {
        const currentVal = sectionMap[p.sectionKey]?.value ?? p.oldValue;
        changes.push({ sectionKey: p.sectionKey, previousValue: currentVal });
        onApplyPatch(p.sectionKey, p.newValue);
      });
      if (changes.length > 0) {
        setUndoStack((prev) => [...prev.slice(-9), { tab: activeTab, changes }]);
      }
      setMessages((prev) =>
        prev.map((m) =>
          m.id === msgId
            ? {
                ...m,
                appliedKeys: [...new Set([...(m.appliedKeys || []), ...patches.map((p) => p.sectionKey)])],
              }
            : m
        )
      );
      toast.success(`${patches.length} revisi berhasil diterapkan!`);
    },
    [activeTab, onApplyPatch, sectionMap]
  );

  const rejectSinglePatch = useCallback((msgId: string, sectionKey: string) => {
    setMessages((prev) =>
      prev.map((m) =>
        m.id === msgId
          ? {
              ...m,
              rejectedKeys: [...(m.rejectedKeys || []), sectionKey],
            }
          : m
      )
    );
    toast.info('Revisi ditolak.');
  }, []);

  const handleUndo = useCallback(() => {
    if (undoStack.length === 0) return;
    const last = undoStack[undoStack.length - 1];
    if (last.tab !== activeTab) {
      toast.error(`Pindah ke tab "${TAB_LABELS[last.tab] || last.tab}" terlebih dahulu untuk Undo revisi terakhir.`);
      return;
    }
    last.changes.forEach((c) => onApplyPatch(c.sectionKey, c.previousValue));
    setUndoStack((prev) => prev.slice(0, -1));
    toast.success('Revisi terakhir berhasil dibatalkan (Undo).');
  }, [undoStack, activeTab, onApplyPatch]);

  const sendMessage = useCallback(
    async (rawText: string) => {
      const instruction = rawText.trim();
      if (!instruction || isSending) return;
      if (sections.length === 0) {
        toast.error('Belum ada konten yang bisa direvisi pada tab ini.');
        return;
      }

      const focusLabel = focusedSectionKey ? sectionMap[focusedSectionKey]?.label : '';
      const userMsg: ChatMessage = {
        id: `u-${Date.now()}`,
        role: 'user',
        text: focusLabel ? `[📌 ${focusLabel}] ${instruction}` : instruction,
      };

      const nextHistory = [...messages.slice(-5), userMsg].map((m) => ({
        role: m.role,
        text: m.text,
      }));

      setMessages((prev) => [...prev, userMsg]);
      setInput('');
      setIsSending(true);

      try {
        const sectionsPayload: Record<string, { label: string; value: unknown }> = {};
        sections.forEach((s) => {
          sectionsPayload[s.key] = {
            label: s.label,
            value: stripBase64Deep(s.value),
          };
        });

        const { data, error } = await supabase.functions.invoke('generate-content', {
          body: {
            type: 'chat-revise',
            data: {
              activeTab,
              sections: sectionsPayload,
              focusedSection: focusedSectionKey || undefined,
              instruction,
              history: nextHistory,
              context: formContext || {},
            },
          },
        });

        if (error) throw error;
        if (data?.error) throw new Error(data.error);

        const aiData = data?.data || {};
        const replyText: string =
          typeof aiData.reply === 'string' && aiData.reply.trim()
            ? aiData.reply.trim()
            : 'Revisi selesai diproses.';
        const rawPatches = aiData.patches && typeof aiData.patches === 'object' ? aiData.patches : {};

        const validPatches: PendingPatch[] = [];
        for (const [key, rawNewVal] of Object.entries(rawPatches)) {
          const origSec = sectionMap[key];
          if (!origSec) continue;
          const restoredVal = restoreImagesDeep(rawNewVal, origSec.value);
          if (!isCompatibleType(origSec.value, restoredVal)) continue;
          if (JSON.stringify(origSec.value) === JSON.stringify(restoredVal)) continue;
          validPatches.push({
            sectionKey: key,
            sectionLabel: origSec.label,
            oldValue: origSec.value,
            newValue: restoredVal,
          });
        }

        const aiMsgId = `a-${Date.now()}`;

        if (validPatches.length > 0 && !diffMode) {
          // Instant Apply Mode
          const changes: Array<{ sectionKey: string; previousValue: unknown }> = [];
          validPatches.forEach((p) => {
            changes.push({ sectionKey: p.sectionKey, previousValue: p.oldValue });
            onApplyPatch(p.sectionKey, p.newValue);
          });
          setUndoStack((prev) => [...prev.slice(-9), { tab: activeTab, changes }]);
          setMessages((prev) => [
            ...prev,
            {
              id: aiMsgId,
              role: 'ai',
              text: replyText,
              pendingPatches: validPatches,
              appliedKeys: validPatches.map((p) => p.sectionKey),
            },
          ]);
          toast.success(`${validPatches.length} bagian otomatis diperbarui!`);
        } else {
          setMessages((prev) => [
            ...prev,
            {
              id: aiMsgId,
              role: 'ai',
              text: replyText,
              pendingPatches: validPatches.length > 0 ? validPatches : undefined,
            },
          ]);
        }
      } catch (err: any) {
        console.error('chat-revise error:', err);
        setMessages((prev) => [
          ...prev,
          {
            id: `e-${Date.now()}`,
            role: 'ai',
            text: `❌ Maaf, gagal memproses revisi: ${err?.message || 'Terjadi kesalahan koneksi.'}`,
          },
        ]);
      } finally {
        setIsSending(false);
      }
    },
    [isSending, sections, focusedSectionKey, sectionMap, messages, activeTab, formContext, diffMode, onApplyPatch]
  );

  const toggleVoiceInput = () => {
    const SpeechRecognitionAPI =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognitionAPI) {
      toast.error('Browser ini belum mendukung input suara. Silakan ketik langsung di kolom chat.');
      return;
    }

    if (isListening) {
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
      setIsListening(false);
      return;
    }

    const recognition = new SpeechRecognitionAPI();
    recognition.lang = 'id-ID';
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;

    recognition.onstart = () => setIsListening(true);
    recognition.onend = () => setIsListening(false);
    recognition.onerror = () => {
      setIsListening(false);
      toast.error('Tidak dapat menangkap suara. Pastikan izin mikrofon aktif.');
    };
    recognition.onresult = (event: any) => {
      const transcript = event?.results?.[0]?.[0]?.transcript || '';
      if (transcript) {
        setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
      }
    };

    recognitionRef.current = recognition;
    recognition.start();
  };

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="w-full sm:max-w-[460px] p-0 flex flex-col h-full bg-white border-l-2 border-black"
      >
        {/* Header */}
        <SheetHeader className="px-4 py-3 border-b-2 border-black bg-[#f5f0e8] shrink-0 text-left space-y-1.5">
          <div className="flex items-center justify-between gap-2 pr-7">
            <SheetTitle className="text-sm font-black flex items-center gap-2 text-slate-900">
              <Sparkles className="w-4 h-4 text-primary shrink-0" />
              Revisi via Chat AI
            </SheetTitle>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleUndo}
              disabled={undoStack.length === 0}
              className="h-7 px-2 text-xs font-bold border-black/40 bg-white"
              title="Batalkan revisi terakhir"
            >
              <Undo2 className="w-3.5 h-3.5 mr-1" />
              Undo ({undoStack.length})
            </Button>
          </div>
          <SheetDescription className="text-xs text-slate-600 flex items-center justify-between gap-2 flex-wrap">
            <span>
              Dokumen aktif: <strong className="text-slate-900">{TAB_LABELS[activeTab] || activeTab}</strong>
            </span>
            <label className="inline-flex items-center gap-1.5 cursor-pointer select-none text-[11px] font-semibold text-slate-700">
              <input
                type="checkbox"
                checked={diffMode}
                onChange={(e) => setDiffMode(e.target.checked)}
                className="accent-primary rounded"
              />
              Review Diff (Terima/Tolak)
            </label>
          </SheetDescription>
        </SheetHeader>

        {/* Messages Area */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3 bg-slate-50/60">
          {messages.map((msg) => {
            const unreviewedPatches = (msg.pendingPatches || []).filter(
              (p) =>
                !(msg.appliedKeys || []).includes(p.sectionKey) &&
                !(msg.rejectedKeys || []).includes(p.sectionKey)
            );

            return (
              <div
                key={msg.id}
                className={`flex flex-col gap-2 ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[90%] rounded-xl px-3.5 py-2.5 text-xs leading-relaxed shadow-sm ${
                    msg.role === 'user'
                      ? 'bg-primary text-primary-foreground font-medium'
                      : 'bg-white border border-slate-200 text-slate-800'
                  }`}
                >
                  {msg.text.split(/(\*\*.*?\*\*)/g).map((part, i) =>
                    part.startsWith('**') && part.endsWith('**') ? (
                      <strong key={i}>{part.slice(2, -2)}</strong>
                    ) : (
                      <React.Fragment key={i}>{part}</React.Fragment>
                    )
                  )}
                </div>

                {/* Patch / Diff Cards */}
                {msg.pendingPatches && msg.pendingPatches.length > 0 && (
                  <div className="w-full space-y-2">
                    {unreviewedPatches.length > 1 && (
                      <div className="flex justify-end">
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => applyAllPatches(msg.id, unreviewedPatches)}
                          className="h-7 text-xs bg-emerald-600 hover:bg-emerald-700 text-white"
                        >
                          <Check className="w-3.5 h-3.5 mr-1" />
                          Terima Semua ({unreviewedPatches.length} bagian)
                        </Button>
                      </div>
                    )}

                    {msg.pendingPatches.map((patch) => {
                      const isApplied = (msg.appliedKeys || []).includes(patch.sectionKey);
                      const isRejected = (msg.rejectedKeys || []).includes(patch.sectionKey);

                      return (
                        <div
                          key={patch.sectionKey}
                          className={`rounded-lg border p-3 text-xs space-y-2 bg-white shadow-sm ${
                            isApplied
                              ? 'border-emerald-300 bg-emerald-50/40'
                              : isRejected
                                ? 'border-slate-200 opacity-60'
                                : 'border-amber-400'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-bold text-slate-900">{patch.sectionLabel}</span>
                            {isApplied && (
                              <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 font-bold text-[10px]">
                                ✓ Diterapkan
                              </span>
                            )}
                            {isRejected && (
                              <span className="px-2 py-0.5 rounded-full bg-slate-200 text-slate-600 font-semibold text-[10px]">
                                ✕ Ditolak
                              </span>
                            )}
                            {!isApplied && !isRejected && (
                              <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 font-bold text-[10px]">
                                Menunggu Persetujuan
                              </span>
                            )}
                          </div>

                          {!isApplied && !isRejected && (
                            <>
                              <div className="space-y-1.5">
                                <div className="p-2 rounded bg-red-50 border border-red-200 text-red-900/80 line-through whitespace-pre-line max-h-28 overflow-y-auto text-[11px]">
                                  {formatValuePreview(patch.oldValue)}
                                </div>
                                <div className="p-2 rounded bg-emerald-50 border border-emerald-200 text-emerald-950 whitespace-pre-line max-h-40 overflow-y-auto text-[11px] font-medium">
                                  {formatValuePreview(patch.newValue)}
                                </div>
                              </div>

                              <div className="flex items-center gap-2 pt-1">
                                <Button
                                  type="button"
                                  size="sm"
                                  onClick={() => applySinglePatch(msg.id, patch)}
                                  className="h-7 px-3 text-xs bg-emerald-600 hover:bg-emerald-700 text-white"
                                >
                                  <Check className="w-3.5 h-3.5 mr-1" />
                                  Terima Revisi
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  onClick={() => rejectSinglePatch(msg.id, patch.sectionKey)}
                                  className="h-7 px-3 text-xs"
                                >
                                  <X className="w-3.5 h-3.5 mr-1" />
                                  Tolak
                                </Button>
                              </div>
                            </>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}

          {isSending && (
            <div className="flex items-center gap-2 text-xs text-slate-500 bg-white border border-slate-200 rounded-xl px-3 py-2.5 w-fit shadow-sm">
              <Loader2 className="w-3.5 h-3.5 animate-spin text-primary" />
              <span>AI sedang menyusun revisi parsial...</span>
            </div>
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* Quick Prompts */}
        <div className="px-3 py-2 border-t border-slate-200 bg-slate-50 shrink-0">
          <div className="text-[11px] font-semibold text-slate-500 mb-1.5">Perintah Cepat:</div>
          <div className="flex gap-1.5 overflow-x-auto pb-1">
            {quickPrompts.map((qp) => (
              <button
                key={qp.label}
                type="button"
                disabled={isSending}
                onClick={() => sendMessage(qp.prompt)}
                className="shrink-0 px-2.5 py-1 rounded-full text-[11px] font-medium bg-white border border-slate-300 hover:border-primary hover:text-primary transition-colors disabled:opacity-50"
              >
                {qp.label}
              </button>
            ))}
          </div>
        </div>

        {/* Focus Section Picker + Chat Input */}
        <div className="p-3 border-t-2 border-black bg-white shrink-0 space-y-2">
          {sections.length > 0 && (
            <div className="flex items-center gap-2">
              <Pin className="w-3.5 h-3.5 text-slate-500 shrink-0" />
              <select
                value={focusedSectionKey}
                onChange={(e) => setFocusedSectionKey(e.target.value)}
                className="flex-1 text-xs border border-slate-300 rounded-md px-2 py-1 bg-slate-50 text-slate-700 focus:outline-none focus:border-primary"
              >
                <option value="">Fokus: Otomatis (AI pilih bagian yang relevan)</option>
                {sections.map((s) => (
                  <option key={s.key} value={s.key}>
                    Fokus: {s.label}
                  </option>
                ))}
              </select>
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendMessage(input);
            }}
            className="flex items-center gap-2"
          >
            <Button
              type="button"
              variant="outline"
              size="icon"
              onClick={toggleVoiceInput}
              disabled={isSending}
              className={`h-9 w-9 shrink-0 ${isListening ? 'border-red-500 text-red-600 bg-red-50 animate-pulse' : ''}`}
              title={isListening ? 'Hentikan rekaman suara' : 'Input suara (Bahasa Indonesia)'}
            >
              {isListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </Button>
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={isSending}
              placeholder="Ketik instruksi revisi (misal: tambah ice breaking)..."
              className="flex-1 min-w-0 h-9 px-3 rounded-lg border-2 border-slate-300 focus:border-black text-xs outline-none bg-white"
            />
            <Button
              type="submit"
              size="sm"
              disabled={isSending || !input.trim()}
              className="h-9 px-3 font-bold shrink-0"
            >
              {isSending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
            </Button>
          </form>
        </div>
      </SheetContent>
    </Sheet>
  );
};

export const RppChatFloatingTrigger: React.FC<{ onClick: () => void }> = ({ onClick }) => {
  if (typeof document === 'undefined') return null;
  return createPortal(
    <button
      type="button"
      onClick={onClick}
      className="print:hidden fixed bottom-5 right-5 z-40 inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-700 hover:to-indigo-700 text-white text-xs sm:text-sm font-bold shadow-lg border-2 border-black transition-transform hover:scale-[1.02] active:scale-95"
    >
      <MessageSquareText className="w-4 h-4" />
      <span>✨ Revisi via Chat AI</span>
    </button>,
    document.body
  );
};
