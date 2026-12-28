import { useEffect, useMemo, useState } from 'react';
import { Calendar, Clock, Trash2, Plus, AlertCircle, Calculator, Download, Upload, Loader2 } from 'lucide-react';
import { supabase } from '@/integrations/supabase/client';
import { useToast } from '@/hooks/use-toast';
import type { KalenderPendidikan, ProsemEvent, SavedKalenderTemplate } from '@/types/modul';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { BULAN_NAMES } from '@/lib/constants';

interface KalenderPendidikanFormProps {
  kalender: KalenderPendidikan;
  onChange: (kalender: KalenderPendidikan) => void;
}

const STORAGE_KEY = 'prota_kalender_pendidikan';

export const KalenderPendidikanForm = ({ kalender, onChange }: KalenderPendidikanFormProps) => {
  const [isSavingTemplate, setIsSavingTemplate] = useState(false);
  const [isLoadingTemplate, setIsLoadingTemplate] = useState(false);
  const [savedTemplates, setSavedTemplates] = useState<SavedKalenderTemplate[]>([]);
  const [isSaveModalOpen, setIsSaveModalOpen] = useState(false);
  const [isLoadModalOpen, setIsLoadModalOpen] = useState(false);
  const [newTemplateName, setNewTemplateName] = useState("");
  const [jpInput, setJpInput] = useState(String(kalender.jpPerMinggu));
  const [mingguInputs, setMingguInputs] = useState<Record<string, string>>({});
  const { toast } = useToast();

  useEffect(() => {
    setJpInput(String(kalender.jpPerMinggu));
  }, [kalender.jpPerMinggu]);

  // Check if template exists on mount
  useEffect(() => {
    const fetchTemplates = async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      
      const { data } = await supabase
        .from('profiles')
        .select('default_kalender')
        .eq('user_id', user.id)
        .maybeSingle();
        
      if (data?.default_kalender) {
        // Handle migration from single object to array
        let templates = data.default_kalender as any;
        if (!Array.isArray(templates)) {
          // It's the old single object format
          if (templates.jpPerMinggu !== undefined) {
            templates = [{
              id: "default",
              name: "Template Lama",
              kalender: templates
            }];
            // Silently update the database to array format
            supabase.from('profiles').update({ default_kalender: templates }).eq('user_id', user.id).then();
          } else {
            templates = [];
          }
        }
        setSavedTemplates(templates as SavedKalenderTemplate[]);
      }
    };
    fetchTemplates();
  }, []);

  // Load from localStorage on mount
  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        onChange({ ...kalender, ...parsed });
      }
    } catch (e) {
      console.error('Failed to load kalender from localStorage', e);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Save to localStorage on change
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(kalender));
    } catch (e) {
      console.error('Failed to save kalender to localStorage', e);
    }
  }, [kalender]);

  const handleChange = (field: keyof KalenderPendidikan, value: any) => {
    onChange({ ...kalender, [field]: value });
  };

  const handleUpdateMingguCount = (tahun: number, bulan: number, count: number) => {
    const key = `${tahun}-${bulan}`;
    const baru = { ...(kalender.mingguPerBulan || {}) };
    baru[key] = count;
    
    // We should also recalculate total mingguEfektif when this changes, 
    // but for now we let the derived values show it.
    onChange({ ...kalender, mingguPerBulan: baru });
  };

  const getMonthsForSemester = (startDateStr: string) => {
    if (!startDateStr) return [];
    const startDate = new Date(startDateStr);
    const months = [];
    let currentDate = new Date(startDate);
    for (let i = 0; i < 6; i++) {
      months.push({
        bulan: currentDate.getMonth() + 1,
        tahun: currentDate.getFullYear()
      });
      currentDate = new Date(currentDate.getFullYear(), currentDate.getMonth() + 1, 1);
    }
    return months;
  };

  const sem1Months = getMonthsForSemester(kalender.tanggalMulaiSem1);
  const sem2Months = getMonthsForSemester(kalender.tanggalMulaiSem2);
  const events = kalender.kegiatanNonPembelajaran || [];

  const getMingguCount = (tahun: number, bulan: number) => {
    const key = `${tahun}-${bulan}`;
    if (kalender.mingguPerBulan?.[key] !== undefined) {
      return kalender.mingguPerBulan[key];
    }
    const daysInMonth = new Date(tahun, bulan, 0).getDate();
    return Math.ceil(daysInMonth / 7);
  };

  const getNonEffectiveCount = (semester: 1 | 2, bulan: number) => {
    return events.filter(e => e.semester === semester && e.bulan === bulan).length;
  };

  // Calculate totals
  const derivedMingguEfektifSem1 = useMemo(() => {
    return sem1Months.reduce((total, m) => {
      const w = getMingguCount(m.tahun, m.bulan);
      const ne = getNonEffectiveCount(1, m.bulan);
      return total + Math.max(0, w - ne);
    }, 0);
  }, [sem1Months, kalender.mingguPerBulan, events]);

  const derivedMingguEfektifSem2 = useMemo(() => {
    return sem2Months.reduce((total, m) => {
      const w = getMingguCount(m.tahun, m.bulan);
      const ne = getNonEffectiveCount(2, m.bulan);
      return total + Math.max(0, w - ne);
    }, 0);
  }, [sem2Months, kalender.mingguPerBulan, events]);

  // Sync derived values back to kalender to ensure prosem/prota generation uses the correct total
  useEffect(() => {
    if (derivedMingguEfektifSem1 !== kalender.mingguEfektifSem1 || derivedMingguEfektifSem2 !== kalender.mingguEfektifSem2) {
      onChange({
        ...kalender,
        mingguEfektifSem1: derivedMingguEfektifSem1,
        mingguEfektifSem2: derivedMingguEfektifSem2
      });
    }
  }, [derivedMingguEfektifSem1, derivedMingguEfektifSem2, kalender.mingguEfektifSem1, kalender.mingguEfektifSem2]);

  const totalJPSem1 = kalender.jpPerMinggu * derivedMingguEfektifSem1;
  const totalJPSem2 = kalender.jpPerMinggu * derivedMingguEfektifSem2;

  const saveTemplatesToCloud = async (templates: SavedKalenderTemplate[]) => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error("Anda harus login.");
    
    const { error } = await supabase
      .from('profiles')
      .update({ default_kalender: templates as any })
      .eq('user_id', user.id);
      
    if (error) throw error;
    setSavedTemplates(templates);
  };

  const handleSaveTemplate = async () => {
    if (!newTemplateName.trim()) {
      toast({ title: "Gagal", description: "Nama template tidak boleh kosong.", variant: "destructive" });
      return;
    }
    
    setIsSavingTemplate(true);
    try {
      const newTemplate: SavedKalenderTemplate = {
        id: crypto.randomUUID(),
        name: newTemplateName.trim(),
        kalender: kalender
      };
      
      const newTemplates = [...savedTemplates, newTemplate];
      await saveTemplatesToCloud(newTemplates);
      
      setIsSaveModalOpen(false);
      setNewTemplateName("");
      toast({
        title: "Template Tersimpan",
        description: `Template '${newTemplate.name}' berhasil disimpan.`,
      });
    } catch (err: any) {
      toast({
        title: "Gagal Menyimpan",
        description: err.message,
        variant: "destructive"
      });
    } finally {
      setIsSavingTemplate(false);
    }
  };

  const handleLoadTemplate = (template: SavedKalenderTemplate) => {
    setMingguInputs({});
    onChange(template.kalender);
    setIsLoadModalOpen(false);
    toast({
      title: "Template Dimuat",
      description: `Template '${template.name}' berhasil diterapkan.`,
    });
  };

  const handleDeleteTemplate = async (idToDelete: string) => {
    if (!confirm("Yakin ingin menghapus template ini?")) return;
    
    try {
      const newTemplates = savedTemplates.filter(t => t.id !== idToDelete);
      await saveTemplatesToCloud(newTemplates);
      toast({
        title: "Template Dihapus",
        description: "Template berhasil dihapus dari cloud.",
      });
    } catch (err: any) {
      toast({
        title: "Gagal Menghapus",
        description: err.message,
        variant: "destructive"
      });
    }
  };

  const handleAddEvent = () => {
    const newEvent: ProsemEvent = {
      nama: 'Kegiatan Baru',
      semester: 1,
      bulan: new Date().getMonth() + 1,
      mingguKe: 1,
      tipe: 'Libur Sekolah'
    };
    onChange({ ...kalender, kegiatanNonPembelajaran: [...events, newEvent] });
  };

  const handleUpdateEvent = (index: number, field: keyof ProsemEvent, value: any) => {
    const newEvents = [...events];
    newEvents[index] = { ...newEvents[index], [field]: value };
    onChange({ ...kalender, kegiatanNonPembelajaran: newEvents });
  };

  const handleRemoveEvent = (index: number) => {
    const newEvents = events.filter((_, i) => i !== index);
    onChange({ ...kalender, kegiatanNonPembelajaran: newEvents });
  };

  const renderMonthTable = (semester: 1 | 2, months: {bulan: number, tahun: number}[]) => {
    if (months.length === 0) return null;
    let totalMinggu = 0;
    let totalEfektif = 0;
    
    return (
      <div className="border border-border rounded-lg overflow-hidden mb-4 bg-card shadow-sm">
        <div className="bg-muted/50 px-3 py-2 border-b border-border flex items-center justify-between">
          <h4 className="text-xs font-bold">Rincian Semester {semester}</h4>
        </div>
        <table className="w-full text-[10px] sm:text-xs text-left border-collapse">
          <thead>
            <tr className="bg-muted/30">
              <th className="p-2 border-b font-medium w-1/3">Bulan</th>
              <th className="p-2 border-b font-medium text-center">Jml Minggu</th>
              <th className="p-2 border-b font-medium text-center">Tdk Efektif</th>
              <th className="p-2 border-b font-medium text-center">Efektif</th>
            </tr>
          </thead>
          <tbody>
            {months.map(m => {
              const key = `${m.tahun}-${m.bulan}`;
              const count = getMingguCount(m.tahun, m.bulan);
              const nonEffective = getNonEffectiveCount(semester, m.bulan);
              const effective = Math.max(0, count - nonEffective);
              totalMinggu += count;
              totalEfektif += effective;
              const displayValue = mingguInputs[key] !== undefined ? mingguInputs[key] : String(count);
              
              return (
                <tr key={key} className="border-b last:border-0 hover:bg-muted/20">
                  <td className="p-2">{BULAN_NAMES[m.bulan]} {m.tahun}</td>
                  <td className="p-1 text-center">
                    <Input 
                      type="number" 
                      min={0} max={6}
                      value={displayValue}
                      onChange={(e) => {
                        const raw = e.target.value;
                        setMingguInputs(prev => ({ ...prev, [key]: raw }));
                        if (raw !== "") {
                          const parsed = parseInt(raw, 10);
                          if (!isNaN(parsed)) {
                            handleUpdateMingguCount(m.tahun, m.bulan, Math.max(0, Math.min(6, parsed)));
                          }
                        }
                      }}
                      onBlur={() => {
                        const raw = mingguInputs[key];
                        if (raw !== undefined && raw.trim() === "") {
                          handleUpdateMingguCount(m.tahun, m.bulan, 0);
                        }
                        setMingguInputs(prev => {
                          const next = { ...prev };
                          delete next[key];
                          return next;
                        });
                      }}
                      className="h-6 w-12 text-center mx-auto text-[10px] p-0"
                    />
                  </td>
                  <td className="p-2 text-center text-amber-600 font-medium">{nonEffective}</td>
                  <td className="p-2 text-center text-primary font-bold">{effective}</td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="bg-muted/50 font-bold border-t border-border">
              <td className="p-2 text-right">Total:</td>
              <td className="p-2 text-center">{totalMinggu}</td>
              <td className="p-2 text-center text-amber-600">{totalMinggu - totalEfektif}</td>
              <td className="p-2 text-center text-primary">{totalEfektif}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-3">
        <div className="flex items-center gap-2">
          <Calendar className="w-5 h-5 text-primary" />
          <h3 className="font-bold text-sm">Kalender Pendidikan</h3>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {savedTemplates.length > 0 && (
            <Button 
              size="sm" 
              variant="outline" 
              onClick={() => setIsLoadModalOpen(true)}
              className="h-8 text-xs px-2"
            >
              <Download className="w-3 h-3 mr-1" />
              Gunakan Template
            </Button>
          )}
          <Button 
            size="sm" 
            variant="secondary" 
            onClick={() => setIsSaveModalOpen(true)}
            className="h-8 text-xs px-2"
          >
            <Upload className="w-3 h-3 mr-1" />
            Simpan Template
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-3">
        {/* JP per Minggu */}
        <div>
          <label className="field-label mb-1 block">
            JP per Minggu
          </label>
          <Input
            type="number"
            min={1}
            max={12}
            value={jpInput}
            onChange={(e) => {
              const raw = e.target.value;
              setJpInput(raw);
              if (raw !== "") {
                const parsed = parseInt(raw, 10);
                if (!isNaN(parsed) && parsed >= 1) {
                  handleChange('jpPerMinggu', parsed);
                }
              }
            }}
            onBlur={() => {
              const parsed = parseInt(jpInput, 10);
              if (isNaN(parsed) || parsed < 1) {
                handleChange('jpPerMinggu', 1);
                setJpInput("1");
              } else {
                setJpInput(String(parsed));
              }
            }}
            className="border-2 border-foreground/20 font-medium"
          />
        </div>
        {/* Tanggal Mulai */}
        <div>
          <label className="field-label mb-1 block">
            Mulai Sem 1
          </label>
          <Input
            type="date"
            value={kalender.tanggalMulaiSem1}
            onChange={(e) => handleChange('tanggalMulaiSem1', e.target.value)}
            className="border-2 border-foreground/20 font-medium text-xs"
          />
        </div>
        <div>
          <label className="field-label mb-1 block">
            Mulai Sem 2
          </label>
          <Input
            type="date"
            value={kalender.tanggalMulaiSem2}
            onChange={(e) => handleChange('tanggalMulaiSem2', e.target.value)}
            className="border-2 border-foreground/20 font-medium text-xs"
          />
        </div>
      </div>

      {/* Kalkulasi Total JP */}
      <div className="bg-primary/5 border-2 border-primary/20 rounded-lg p-3">
        <div className="flex items-center gap-2 mb-2">
          <Clock className="w-4 h-4 text-primary" />
          <span className="text-xs font-bold text-primary">Total JP Tersedia</span>
        </div>
        <div className="grid grid-cols-2 gap-2 text-xs">
          <div className="bg-card rounded-md p-2 border border-foreground/10 flex justify-between">
            <span className="text-muted-foreground">Semester 1:</span>
            <span className="font-bold">{totalJPSem1} JP <span className="text-[10px] font-normal opacity-70">({derivedMingguEfektifSem1} mg)</span></span>
          </div>
          <div className="bg-card rounded-md p-2 border border-foreground/10 flex justify-between">
            <span className="text-muted-foreground">Semester 2:</span>
            <span className="font-bold">{totalJPSem2} JP <span className="text-[10px] font-normal opacity-70">({derivedMingguEfektifSem2} mg)</span></span>
          </div>
        </div>
      </div>

      {/* Kegiatan Non Pembelajaran */}
      <div className="pt-2 border-t border-border mt-2">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-amber-500" />
            <h3 className="font-bold text-sm">Kegiatan Non-Pembelajaran</h3>
          </div>
          <Button size="sm" variant="outline" onClick={handleAddEvent} className="h-7 text-xs px-2">
            <Plus className="w-3 h-3 mr-1" /> Tambah
          </Button>
        </div>
        <p className="text-[10px] text-muted-foreground mb-3">
          Tambahkan minggu khusus seperti PTS, PAS, atau Libur. Ini akan memotong jumlah Minggu Efektif.
        </p>

        {events.length === 0 ? (
          <div className="text-center p-4 border border-dashed rounded-lg bg-muted/20 text-xs text-muted-foreground mb-4">
            Belum ada kegiatan non-pembelajaran.
          </div>
        ) : (
          <div className="space-y-3 mb-4 max-h-[300px] overflow-y-auto pr-1">
            {events.map((ev, idx) => (
              <div key={idx} className="border border-border bg-card p-3 rounded-lg relative group">
                <button
                  onClick={() => handleRemoveEvent(idx)}
                  className="absolute top-2 right-2 text-muted-foreground hover:text-destructive opacity-0 group-hover:opacity-100 transition-opacity"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
                
                <div className="grid grid-cols-1 gap-2 mb-2 pr-6">
                  <Input
                    value={ev.nama}
                    onChange={(e) => handleUpdateEvent(idx, 'nama', e.target.value)}
                    placeholder="Nama Kegiatan (Misal: UTS)"
                    className="h-7 text-xs font-medium"
                  />
                </div>
                
                <div className="grid grid-cols-2 gap-2 mb-2">
                  <select
                    value={ev.semester}
                    onChange={(e) => handleUpdateEvent(idx, 'semester', parseInt(e.target.value))}
                    className="flex h-7 w-full items-center justify-between rounded-md border border-input bg-background px-3 py-1 text-xs shadow-sm ring-offset-background placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <option value={1}>Semester 1</option>
                    <option value={2}>Semester 2</option>
                  </select>
                  
                  <div className="relative">
                    <Input
                      value={ev.tipe}
                      onChange={(e) => handleUpdateEvent(idx, 'tipe', e.target.value)}
                      placeholder="Tipe Kegiatan..."
                      list={`tipe-options-${idx}`}
                      className="h-7 text-xs font-medium"
                    />
                    <datalist id={`tipe-options-${idx}`}>
                      <option value="PTS" />
                      <option value="PAS" />
                      <option value="Libur Nasional" />
                      <option value="Libur Sekolah" />
                    </datalist>
                  </div>
                </div>
                
                <div className="grid grid-cols-2 gap-2">
                  <div className="flex items-center gap-1">
                    <span className="text-[10px] text-muted-foreground w-12">Bulan:</span>
                    <select
                      value={ev.bulan}
                      onChange={(e) => handleUpdateEvent(idx, 'bulan', parseInt(e.target.value))}
                      className="flex h-7 w-full items-center justify-between rounded-md border border-input bg-background px-2 py-1 text-xs shadow-sm ring-offset-background focus:outline-none focus:ring-1 focus:ring-ring"
                    >
                      {Array.from({length: 12}).map((_, i) => (
                        <option key={i+1} value={i+1}>Bulan {i+1}</option>
                      ))}
                    </select>
                  </div>
                  <div className="flex items-center gap-1">
                    <span className="text-[10px] text-muted-foreground w-12">Minggu:</span>
                    <select
                      value={ev.mingguKe}
                      onChange={(e) => handleUpdateEvent(idx, 'mingguKe', parseInt(e.target.value))}
                      className="flex h-7 w-full items-center justify-between rounded-md border border-input bg-background px-2 py-1 text-xs shadow-sm ring-offset-background focus:outline-none focus:ring-1 focus:ring-ring"
                    >
                      {[1,2,3,4,5].map(w => (
                        <option key={w} value={w}>Minggu {w}</option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Rincian Minggu per Bulan */}
      <div className="pt-2 border-t border-border mt-2">
        <div className="flex items-center gap-2 mb-3">
          <Calculator className="w-4 h-4 text-primary" />
          <h3 className="font-bold text-sm">Perhitungan Minggu Efektif</h3>
        </div>
        <p className="text-[10px] text-muted-foreground mb-3">
          Sesuaikan "Jumlah Minggu" jika ada bulan yang dihitung 4 atau 5 minggu. Minggu Efektif akan otomatis dikurangi dengan kegiatan non-pembelajaran di atas.
        </p>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {renderMonthTable(1, sem1Months)}
          {renderMonthTable(2, sem2Months)}
        </div>
      </div>

      <Dialog open={isSaveModalOpen} onOpenChange={setIsSaveModalOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Simpan sebagai Template</DialogTitle>
            <DialogDescription>
              Berikan nama untuk template kalender ini (misal: SDN 1 Jakarta).
            </DialogDescription>
          </DialogHeader>
          <div className="py-4 space-y-4">
            <div className="space-y-2">
              <Label htmlFor="templateName">Nama Template</Label>
              <Input 
                id="templateName"
                placeholder="Contoh: Template Kelas 4 Fase B"
                value={newTemplateName}
                onChange={e => setNewTemplateName(e.target.value)}
                autoFocus
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsSaveModalOpen(false)}>Batal</Button>
            <Button onClick={handleSaveTemplate} disabled={isSavingTemplate || !newTemplateName.trim()}>
              {isSavingTemplate && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
              Simpan
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={isLoadModalOpen} onOpenChange={setIsLoadModalOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Pilih Template Kalender</DialogTitle>
            <DialogDescription>
              Pilih template kalender yang ingin Anda gunakan untuk mapel ini.
            </DialogDescription>
          </DialogHeader>
          <div className="py-2 flex flex-col gap-2 max-h-[300px] overflow-y-auto">
            {savedTemplates.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-4">Belum ada template tersimpan.</p>
            ) : (
              savedTemplates.map(template => (
                <div key={template.id} className="flex items-center justify-between p-3 border rounded-lg hover:border-primary/50 transition-colors bg-muted/20">
                  <div>
                    <h4 className="font-semibold text-sm">{template.name}</h4>
                    <p className="text-xs text-muted-foreground">JP/Minggu: {template.kalender.jpPerMinggu}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button 
                      size="sm" 
                      onClick={() => handleLoadTemplate(template)}
                    >
                      Pilih
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-destructive hover:bg-destructive/10 px-2"
                      onClick={() => handleDeleteTemplate(template.id)}
                    >
                      <Trash2 className="w-4 h-4" />
                    </Button>
                  </div>
                </div>
              ))
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};
