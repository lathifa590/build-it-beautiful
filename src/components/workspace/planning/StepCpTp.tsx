import React, { useState, useEffect } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Loader2, Plus, Trash2, Wand2, Target, Calendar, Layers, CheckSquare } from "lucide-react";
import { CPSelectorModal } from "@/components/modul/CPSelectorModal";
import { supabase } from "@/integrations/supabase/client";
import { Workspace } from "@/types/workspace";
import { useTpGenerator } from '@/hooks/useTpGenerator';
import { useTopicGenerator } from '@/hooks/useTopicGenerator';
import { useConfirm } from '@/contexts/ConfirmContext';
import { KalenderPendidikanForm } from "@/components/modul/KalenderPendidikanForm";
import type { KalenderPendidikan } from "@/types/modul";
import { DEFAULT_KALENDER_PENDIDIKAN } from "@/lib/constants";
import { Textarea } from "@/components/ui/textarea";
import { formatGrade } from "@/lib/utils";

interface TPItem {
  id?: string;
  code: string;
  sequence: number;
  description: string;
}

interface StepCpTpProps {
  workspace: Workspace;
  onNext: () => void;
  isLocked?: boolean;
  onShowUpsell?: () => void;
}

export const StepCpTp: React.FC<StepCpTpProps> = ({ workspace, onNext, isLocked, onShowUpsell }) => {
  const [showCpModal, setShowCpModal] = useState(false);
  const [cpContent, setCpContent] = useState("");
  const [ruangLingkupMateri, setRuangLingkupMateri] = useState("");
  const [kalenderData, setKalenderData] = useState<KalenderPendidikan>(DEFAULT_KALENDER_PENDIDIKAN);
  
  const [activeTab, setActiveTab] = useState<"cp" | "kalender" | "ruangLingkup" | "tp">("cp");
  const [tpItems, setTpItems] = useState<TPItem[]>([]);
  const [isSaving, setIsSaving] = useState(false);
  const [isLoaded, setIsLoaded] = useState(false);
  const { confirm } = useConfirm();
  const [showCPSelector, setShowCPSelector] = useState(false);
  const [isManualCp, setIsManualCp] = useState(false);

  const { generate: generateTp, isLoading: isGenerating, error: genError } = useTpGenerator();
  const { generate: generateTopics, isLoading: isGeneratingTopics, error: topicGenError } = useTopicGenerator();

  // 1. Load existing data if any
  useEffect(() => {
    const loadData = async () => {
      try {
        // Find existing CP/TP plan
        const { data: plans } = await supabase
          .from("curriculum_plans")
          .select("*")
          .eq("workspace_id", workspace.id)
          .eq("type", "tp")
          .limit(1);

        if (plans && plans.length > 0) {
          const plan = plans[0];
          if (plan.content) {
            const c = plan.content as any;
            setCpContent(c.cp || "");
            if (c.ruangLingkupMateri) {
              setRuangLingkupMateri(c.ruangLingkupMateri);
            }
            if (c.kalender) {
              setKalenderData(c.kalender);
            }
          }

          // Load TP items
          const { data: items } = await supabase
            .from("tp_items")
            .select("*")
            .eq("tp_plan_id", plan.id)
            .order("sequence", { ascending: true });

          if (items) {
            setTpItems(items.map((i: any) => ({
              id: i.id,
              code: i.code,
              sequence: i.sequence,
              description: i.description
            })));
          }
        }
      } catch (err) {
        console.error("Error loading TP plan:", err);
      } finally {
        setIsLoaded(true);
      }
    };
    
    if (workspace.id) loadData();
  }, [workspace.id]);

  const handleCpSelect = (cp: string) => {
    setCpContent(cp);
    setShowCpModal(false);
  };

  const handleAddTp = () => {
    setTpItems([
      ...tpItems, 
      { code: `TP ${tpItems.length + 1}`, sequence: tpItems.length + 1, description: "" }
    ]);
  };

  const handleUpdateTp = (index: number, field: keyof TPItem, value: string) => {
    const newItems = [...tpItems];
    newItems[index] = { ...newItems[index], [field]: value };
    setTpItems(newItems);
  };

  const handleRemoveTp = (index: number) => {
    const newItems = [...tpItems];
    newItems.splice(index, 1);
    // Re-sequence
    newItems.forEach((item, i) => { item.sequence = i + 1; });
    setTpItems(newItems);
  };

  const clearCP = async () => {
    const ok = await confirm({
      title: "Ganti Capaian Pembelajaran?",
      description: "Yakin ingin mengganti CP? Data TP dan KKTP yang sudah ada akan direset.",
      confirmText: "Ganti",
      variant: "destructive"
    });
    if (ok) {
      setCpContent("");
      setIsManualCp(false);
      setTpItems([]);
      setShowCPSelector(true);
    }
  };

  const handleGenerateAI = async () => {
    if (!cpContent) {
      alert("Pilih Capaian Pembelajaran terlebih dahulu.");
      return;
    }

    if (tpItems.length > 0) {
      const confirmed = await confirm({
        title: "Generate Ulang TP?",
        description: "Generate ulang akan mengganti daftar TP saat ini. Lanjutkan?",
        confirmText: "Lanjutkan",
        variant: "destructive"
      });
      if (!confirmed) {
        return;
      }
    }

    const result = await generateTp({
      cp: cpContent,
      mataPelajaran: workspace.subject,
      fase: workspace.phase,
      kelas: workspace.grade,
      kalender: kalenderData,
      ruangLingkupMateri: ruangLingkupMateri
    });

    if (result) {
      // mapping dari hasil AI ke local format
      const newTpItems = result.map((item, idx) => ({
        code: item.code || `TP ${idx + 1}`,
        sequence: idx + 1,
        description: item.description
      }));
      setTpItems(newTpItems);
    }
  };

  const handleGenerateTopics = async () => {
    if (ruangLingkupMateri.trim().length > 0) {
      const confirmed = await confirm({
        title: "Generate Ulang Topik Materi?",
        description: "Daftar topik / ruang lingkup materi saat ini akan diganti dengan hasil rekomendasi AI. Lanjutkan?",
        confirmText: "Lanjutkan",
        variant: "destructive"
      });
      if (!confirmed) return;
    }

    const result = await generateTopics({
      mataPelajaran: workspace.subject,
      fase: workspace.phase,
      kelas: workspace.grade,
      cp: cpContent,
      kalender: kalenderData,
    });

    if (result) {
      setRuangLingkupMateri(result);
      toast.success("Topik materi berhasil dibuat dengan AI!", {
        description: "Anda dapat meninjau dan mengedit materi tersebut secara bebas sebelum lanjut ke Tujuan Pembelajaran."
      });
    } else {
      toast.error(topicGenError || "Gagal menyusun topik materi dengan AI. Silakan coba lagi.");
    }
  };

  const handleSave = async () => {
    setIsSaving(true);
    try {
      // Validasi all TPs have description
      if (tpItems.some(tp => !tp.description.trim())) {
        alert("Harap lengkapi semua deskripsi Tujuan Pembelajaran.");
        setIsSaving(false);
        return;
      }

      // 1. Get or Create plan (upsert)
      const { data: planId, error: upsertErr } = await supabase.rpc("upsert_curriculum_plan", {
        p_workspace_id: workspace.id,
        p_type: "tp",
        p_semester: null,
        p_content: {
          cp: cpContent,
          mataPelajaran: workspace.subject,
          fase: workspace.phase,
          kelas: workspace.grade,
          kalender: kalenderData,
          ruangLingkupMateri: ruangLingkupMateri
        }
      });

      if (upsertErr) throw upsertErr;

      // 2. Save items atomically with snapshot
      const { error: saveErr } = await supabase.rpc("save_tp_plan", {
        p_workspace_id: workspace.id,
        p_tp_plan_id: planId,
        p_content: {
          cp: cpContent,
          mataPelajaran: workspace.subject,
          fase: workspace.phase,
          kelas: workspace.grade,
          kalender: kalenderData,
          ruangLingkupMateri: ruangLingkupMateri
        },
        p_items: tpItems
      });

      if (saveErr) {
        toast.error(saveErr.message || "Gagal menyimpan Tujuan Pembelajaran");
        return;
      }

      toast.success("Tujuan Pembelajaran berhasil disimpan!");
      onNext();
    } catch (err: any) {
      alert("Error: " + err.message);
    } finally {
      setIsSaving(false);
    }
  };

  if (!isLoaded) return <div className="p-8 text-center"><Loader2 className="w-6 h-6 animate-spin mx-auto text-primary" /></div>;

  return (
    <>
      {/* Two-panel layout: Left panel fixed, Right panel scrolls */}
      <div className="flex flex-col md:flex-row md:flex-1 md:min-h-0 w-full md:overflow-hidden">

        {/* ===== LEFT PANEL ===== */}
        <div
          className="w-full md:w-[280px] shrink-0 md:overflow-y-auto flex flex-col gap-5 p-4 md:p-6 border-b-2 md:border-b-0 md:border-r-[2.5px] border-[#1a1a1a]"
          style={{ backgroundColor: '#f5f0e8' }}
        >
          {/* Title */}
          <div>
            <h2 className="text-lg font-black leading-snug">Capaian &amp; Tujuan Pembelajaran</h2>
          </div>

          {/* Workspace Info Card */}
          <div className="flex flex-col bg-white rounded-lg px-4 py-3" style={{ border: '2px solid #1a1a1a' }}>
            <div className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-1">Workspace Aktif</div>
            <div className="font-bold text-slate-900">{workspace.subject}</div>
            <div className="text-xs text-slate-600 mt-1 flex flex-wrap gap-1">
              <span>{formatGrade(workspace.grade)}</span>
              <span>·</span>
              <span>Fase {workspace.phase}</span>
              <span>·</span>
              <span>{workspace.academic_year}</span>
            </div>
          </div>

          <hr style={{ borderColor: 'rgba(0,0,0,0.15)' }} />

          {/* Nav items */}
          <nav className="flex flex-col gap-1">
            <button
              onClick={() => setActiveTab('cp')}
              className={`sidebar-item ${activeTab === 'cp' ? 'active' : ''}`}
            >
              <Target className="w-4 h-4 shrink-0" />
              1. Capaian Pembelajaran
            </button>
            <button
              onClick={() => setActiveTab('kalender')}
              className={`sidebar-item ${activeTab === 'kalender' ? 'active' : ''}`}
            >
              <Calendar className="w-4 h-4 shrink-0" />
              2. Kalender Pendidikan
            </button>
            <button
              onClick={() => setActiveTab('ruangLingkup')}
              className={`sidebar-item ${activeTab === 'ruangLingkup' ? 'active' : ''}`}
            >
              <Layers className="w-4 h-4 shrink-0" />
              3. Topik / Ruang Lingkup
            </button>
            <button
              onClick={() => setActiveTab('tp')}
              className={`sidebar-item ${activeTab === 'tp' ? 'active' : ''}`}
            >
              <CheckSquare className="w-4 h-4 shrink-0" />
              4. Tujuan Pembelajaran
            </button>
          </nav>
        </div>

        {/* ===== RIGHT PANEL ===== */}
        <div className="flex-1 md:overflow-y-auto p-4 md:p-6 bg-white">

          {/* Tab: Capaian Pembelajaran */}
          {activeTab === 'cp' && (
            <div className="space-y-4 animate-in fade-in duration-200">
              <h3 className="section-heading">CAPAIAN PEMBELAJARAN</h3>
              {(cpContent || isManualCp) ? (
                <div className="space-y-3">
                  <textarea
                    className="flex w-full rounded-md border border-slate-200 bg-slate-50 px-4 py-3 text-sm shadow-sm min-h-[150px] max-h-[400px] resize-y focus:bg-white transition-colors"
                    value={cpContent}
                    onChange={e => setCpContent(e.target.value)}
                    placeholder="Tulis Capaian Pembelajaran secara manual di sini..."
                    autoFocus={isManualCp && !cpContent}
                  />
                  <div className="flex justify-end gap-3 pt-4 border-t border-slate-100">
                    <button className="btn btn-secondary" onClick={() => setShowCpModal(true)}>Ganti CP Resmi</button>
                    <Button onClick={() => {
                      if (!cpContent.trim()) {
                        toast.error("Capaian Pembelajaran tidak boleh kosong.");
                        return;
                      }
                      setActiveTab('kalender');
                    }}>Lanjut ke Kalender</Button>
                  </div>
                </div>
              ) : (
                <div className="text-center py-12 border-2 border-dashed rounded-md bg-white">
                  <p className="text-sm text-muted-foreground mb-4">Belum ada CP yang dipilih</p>
                  <div className="flex items-center justify-center gap-3">
                    <Button onClick={() => setShowCpModal(true)}>Pilih CP Resmi</Button>
                    <Button variant="outline" onClick={() => setIsManualCp(true)}>Tulis CP Manual</Button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Tab: Kalender Pendidikan */}
          {activeTab === 'kalender' && (
            <div className="space-y-4 animate-in fade-in duration-200">
              <h3 className="section-heading">KALENDER PENDIDIKAN (ALOKASI WAKTU)</h3>
              <div className="bg-white rounded-md border border-slate-200 p-5">
                <p className="text-sm text-slate-500 mb-6">
                  Alokasi waktu ini akan digunakan oleh AI untuk memperkirakan seberapa banyak dan seberapa detail
                  Tujuan Pembelajaran yang proporsional untuk diajarkan selama 1 tahun ajaran.
                </p>
                <KalenderPendidikanForm kalender={kalenderData} onChange={(newData) => setKalenderData(newData)} />
              </div>
              <div className="flex justify-end pt-4 border-t border-slate-100">
                <Button onClick={() => setActiveTab('ruangLingkup')}>Lanjut ke Topik</Button>
              </div>
            </div>
          )}

          {/* Tab: Ruang Lingkup Materi */}
          {activeTab === 'ruangLingkup' && (
            <div className="space-y-4 animate-in fade-in duration-200">
              <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-2">
                <h3 className="section-heading flex-1 m-0">TOPIK / RUANG LINGKUP MATERI</h3>
                <Button
                  type="button"
                  disabled={isGeneratingTopics}
                  onClick={() => { if (isLocked && onShowUpsell) onShowUpsell(); else handleGenerateTopics(); }}
                  className="flex-none gap-2 bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-700 hover:to-indigo-700 text-white shadow-sm"
                >
                  {isGeneratingTopics ? (
                    <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Menyusun Topik...</>
                  ) : (
                    <><Wand2 className="w-4 h-4 mr-2 text-amber-200" /> Buat Topik dengan AI</>
                  )}
                </Button>
              </div>

              <div className="bg-white rounded-md border border-slate-200 p-5">
                <p className="text-sm text-slate-500 mb-4">
                  Ketikkan topik atau bab materi pokok yang akan diajarkan (pisahkan per baris baru atau nomor urut). Setiap bab/topik utama akan otomatis dipetakan menjadi Tujuan Pembelajaran (TP) mandiri oleh AI. Anda juga dapat klik tombol <b>Buat Topik dengan AI</b> di atas untuk menyusun daftar bab/topik resmi 1 tahun ajaran.
                </p>
                <Textarea
                  className="min-h-[170px] border-slate-200 focus:border-primary/50 text-slate-700 placeholder:text-slate-400 font-mono text-sm leading-relaxed"
                  placeholder="Masukkan ruang lingkup materi di sini atau klik 'Buat Topik dengan AI' di atas...&#10;Contoh:&#10;1. Bab 1: Tumbuhan, Sumber Kehidupan di Bumi&#10;2. Bab 2: Wujud Zat dan Perubahannya&#10;3. Bab 3: Gaya di Sekitar Kita&#10;4. Bab 4: Mengubah Bentuk Energi"
                  value={ruangLingkupMateri}
                  onChange={(e) => setRuangLingkupMateri(e.target.value)}
                />
              </div>
              <div className="flex justify-end pt-4 border-t border-slate-100">
                <Button onClick={() => setActiveTab('tp')}>Lanjut ke Tujuan Pembelajaran</Button>
              </div>
            </div>
          )}

          {/* Tab: Tujuan Pembelajaran */}
          {activeTab === 'tp' && (
            <div className="space-y-4 animate-in fade-in duration-200">
              <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-4">
                <h3 className="section-heading flex-1 m-0">TUJUAN PEMBELAJARAN</h3>
                <div className="flex gap-2 w-full sm:w-auto">
                  <Button
                    disabled={isGenerating || !cpContent}
                    onClick={() => { if (isLocked && onShowUpsell) onShowUpsell(); else handleGenerateAI(); }}
                    className="flex-none gap-2 bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-700 hover:to-indigo-700 text-white shadow-sm"
                  >
                    {isGenerating ? (
                      <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Menyusun TP...</>
                    ) : (
                      <><Wand2 className="w-4 h-4 mr-2 text-amber-200" /> Buat TP dengan AI</>
                    )}
                  </Button>
                  <button onClick={handleAddTp} className="btn btn-secondary flex-none px-3 flex items-center justify-center">
                    <Plus className="w-4 h-4 mr-1" /> Manual
                  </button>
                </div>
              </div>

              {!cpContent && (
                <div className="text-sm text-amber-600 bg-amber-50 p-3 rounded-md border border-amber-200">
                  Pilih Capaian Pembelajaran terlebih dahulu untuk menyusun Tujuan Pembelajaran dengan AI.
                </div>
              )}
              {genError && (
                <div className="text-sm text-red-600 bg-red-50 p-3 rounded-md border border-red-200">
                  Gagal menyusun TP: {genError}.
                </div>
              )}

              {tpItems.length > 0 ? (
                <div className="space-y-3 mt-4">
                  {tpItems.map((tp, idx) => (
                    <div key={idx} className="flex gap-3 items-start p-3 border border-slate-200 rounded-md bg-white shadow-sm group hover:border-slate-300 transition-colors">
                      <div className="w-20 sm:w-24 shrink-0">
                        <Input
                          value={tp.code}
                          onChange={e => handleUpdateTp(idx, "code", e.target.value)}
                          placeholder="Kode"
                          className="font-medium bg-slate-50"
                        />
                      </div>
                      <div className="flex-1">
                        <textarea
                          className="flex w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-sm min-h-[40px] resize-y"
                          value={tp.description}
                          onChange={e => handleUpdateTp(idx, "description", e.target.value)}
                          placeholder="Deskripsi Tujuan Pembelajaran"
                          rows={2}
                        />
                      </div>
                      <Button
                        variant="ghost" size="icon"
                        className="text-slate-400 hover:text-destructive hover:bg-destructive/10 shrink-0"
                        onClick={() => handleRemoveTp(idx)}
                        title="Hapus TP"
                      >
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-center py-10 border rounded-md bg-slate-50 text-slate-500">
                  <p className="text-sm mb-4">Belum ada Tujuan Pembelajaran yang disusun.</p>
                </div>
              )}

              <div className="pt-4 border-t border-slate-100">
                <p className="footer-instruction text-right">Lengkapi data di atas lalu klik "Simpan &amp; Lanjut"</p>
              </div>
            </div>
          )}

        </div>{/* end right panel */}
      </div>{/* end two-panel */}

      {/* Sticky footer with Save button — always visible on all screen sizes */}
      <div className="sticky bottom-0 z-10 shrink-0 border-t-2 border-black px-4 py-3 bg-white flex items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground hidden sm:block">Lengkapi data di atas lalu klik "Simpan &amp; Lanjut"</p>
        <Button
          onClick={handleSave}
          disabled={isSaving || !cpContent || tpItems.length === 0}
          className="w-full sm:w-auto min-w-[160px]"
          size="lg"
        >
          {isSaving ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Menyimpan...</> : "Simpan & Lanjut (Step 2)"}
        </Button>
      </div>

      <CPSelectorModal
        open={showCpModal}
        onClose={() => setShowCpModal(false)}
        mataPelajaran={workspace.subject}
        fase={workspace.phase}
        onSelectCP={handleCpSelect}
        kurikulum={workspace.curriculum}
      />
    </>
  );
};
