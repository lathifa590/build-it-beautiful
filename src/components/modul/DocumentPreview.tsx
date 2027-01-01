import React, { useState, useCallback, useMemo } from 'react';
import type { OutputFormat } from '@/types/export-format';
import { formatRichText, parseMarkdownTable, renderInstruksiWithTable, formatMathAndHtml } from '@/lib/formatters';
import { formatMathTextSimple } from '@/components/ui/MathRenderer';
import { DPL_OPTIONS, NILAI_KARAKTER_OPTIONS, KBC_ELEMEN_CINTA } from '@/lib/constants';
import { hasMeaningfulValue } from '@/lib/autofill';
import { classifySoal, computeAnswerLines, parseAlternatifJawaban } from '@/lib/soal-format';
import { Sparkles } from 'lucide-react';
import { StimulusImageGenerator } from '@/components/modul/StimulusImageGenerator';
import { isEnglishSubject, getQuestionRange, getStimulusInstruction } from '@/lib/soal-utils';
import { EditableSection } from '@/components/modul/EditableSection';
import { SectionEditor } from '@/components/modul/SectionEditor';
import { RppChatRevisionPanel, RppChatFloatingTrigger, type RevisableSection } from '@/components/modul/RppChatRevisionPanel';
import { LAYOUT_THEME_CSS } from '@/lib/export-dom';
import type {
  FormData,
  GeneratedSteps,
  LKPDData,
  AsesmenData,
  MateriData,
  TindakLanjutData,
  BankSoalData,
  SoalItem,
  StimulusItem,
  PernyataanBenarSalah,
  PrinsipPembelajaran,
  PertemuanData,
  PertemuanDataDetail,
  LangkahPembelajaran,
  TahapPembelajaran,
  TahapIntiDetail,
  FaseInti,
  KegiatanSintaks,
  SubKegiatan,
} from '@/types/modul';

interface DocumentPreviewProps {
  contentRef: React.RefObject<HTMLDivElement>;
  activeTab: string;
  formData: FormData;
  generatedSteps: GeneratedSteps;
  lkpdData: LKPDData | null;
  asesmenData: AsesmenData | null;
  materiData: MateriData | null;
  tindakLanjutData: TindakLanjutData | null;
  bankSoalData: BankSoalData | null;
  generatedImage: string | null;
  soalImage: string | null;
  // Letterhead props
  letterheadUrl?: string | null;
  isLetterheadEnabled?: boolean;
  // Stimulus image handlers (Bank Soal)
  onUpdateStimulusImage?: (imageUrl: string, stimulusId?: number) => void;
  onUpdateSoalImage?: (imageUrl: string, soalIndex: number) => void;
  stimulusImageCount?: number;
  maxStimulusImages?: number;
  // LKPD image handlers
  onUpdateLkpdImage?: (imageUrl: string, aktivitasIndex: number) => void;
  lkpdImageCount?: number;
  maxLkpdImages?: number;
  // Materi image handlers
  onUpdateMateriImage?: (imageUrl: string, subBabIndex: number, isHeader?: boolean) => void;
  materiImageCount?: number;
  maxMateriImages?: number;
  // Image generation props
  includeImages?: boolean;
  // Section editing
  onUpdateSection?: (tab: string, sectionId: string, newContent: unknown) => void;
  formContext?: { mataPelajaran?: string; materi?: string; kelas?: string };
  // Per-pertemuan generation (flow baru)
  onGeneratePertemuan?: (pertemuanIndex: number) => void;
  isModulComplete?: boolean;
  generatingPertemuanIndex?: number | null;
  /** Konteks spesifik saat dirender oleh V2ExportStage */
  isExportMode?: boolean;
  exportContext?: {
    pertemuanKe: number;
    jenis: string;
  };
  outputFormat?: OutputFormat;
  /** Saat true, sembunyikan UI status/pending milik flow V1 (multi-pertemuan sequential).
   *  V2 punya PertemuanResultNavigator sendiri — duplikasi hanya membingungkan. */
  v2Mode?: boolean;
}

// AI Generated badge component
const AIBadge = () => (
  <span 
    style={{
      display: 'inline-flex',
      alignItems: 'center',
      gap: '4px',
      fontSize: '10px',
      fontWeight: 'bold',
      color: '#6366f1',
      backgroundColor: '#eef2ff',
      padding: '2px 6px',
      borderRadius: '4px',
      marginLeft: '6px',
    }}
  >
    <Sparkles style={{ width: '10px', height: '10px' }} />
    AI
  </span>
);

// Color mapping for the 3 Deep Learning Principles
const getPrinsipStyle = (prinsip: string): { color: string; bgColor: string } => {
  switch (prinsip as PrinsipPembelajaran) {
    case 'Berkesadaran':
      return { color: '#2563eb', bgColor: '#dbeafe' }; // Blue
    case 'Bermakna':
      return { color: '#059669', bgColor: '#d1fae5' }; // Green
    case 'Menggembirakan':
      return { color: '#d97706', bgColor: '#fef3c7' }; // Orange/Amber
    default:
      return { color: '#6b7280', bgColor: '#f3f4f6' }; // Gray fallback
  }
};

// Helper to calculate total duration from pertemuan array
const getTotalDurasi = (formData: FormData): number => {
  return formData.pertemuan.reduce((sum, p) => sum + parseInt(p.durasi || '0', 10), 0);
};

// Check if pertemuan is new detailed format
const isDetailedFormat = (pertemuan: PertemuanData | PertemuanDataDetail): pertemuan is PertemuanDataDetail => {
  return 'tahap_awal' in pertemuan || 'tahap_inti' in pertemuan || 'tahap_penutup' in pertemuan;
};

// Render sub-kegiatan detail
const renderSubKegiatan = (subKegiatan: SubKegiatan[], keyPrefix: string) => {
  return subKegiatan.map((sub, i) => (
    <div key={`${keyPrefix}-sub-${i}`} style={{ marginLeft: '16px', marginBottom: '12px' }}>
      <div style={{ fontWeight: 600, marginBottom: '4px' }}>
        {i + 1}. {sub.judul}{sub.durasi ? <> <span style={{ fontWeight: 400, fontStyle: 'italic', color: '#4b5563' }}>({sub.durasi})</span></> : null}
      </div>
      
      {/* New format: Combined aktivitas as narrative flow */}
      {sub.aktivitas && sub.aktivitas.length > 0 && (
        <ul style={{ marginLeft: '22px', marginTop: '2px', listStyleType: 'disc', marginBottom: '4px' }}>
          {sub.aktivitas.map((a, j) => (
            <li key={`aktivitas-${j}`} style={{ fontSize: '0.9em' }}>{formatRichText(a)}</li>
          ))}
        </ul>
      )}
      
      {/* Legacy format: Separate guru/siswa (backward compatibility) */}
      {!sub.aktivitas && (
        <>
          {sub.aktivitas_guru && sub.aktivitas_guru.length > 0 && (
            <ul style={{ marginLeft: '16px', marginTop: '2px', listStyleType: 'disc', marginBottom: '4px' }}>
              {sub.aktivitas_guru.map((ag, j) => (
                <li key={`guru-${j}`} style={{ fontSize: '0.9em' }}>{formatRichText(ag)}</li>
              ))}
            </ul>
          )}
          {sub.aktivitas_siswa && sub.aktivitas_siswa.length > 0 && (
            <ul style={{ marginLeft: '16px', marginTop: '2px', listStyleType: 'disc', marginBottom: '4px' }}>
              {sub.aktivitas_siswa.map((as, j) => (
                <li key={`siswa-${j}`} style={{ fontSize: '0.9em' }}>{formatRichText(as)}</li>
              ))}
            </ul>
          )}
        </>
      )}
      
      {/* Pertanyaan Pemantik */}
      {sub.pertanyaan_pemantik && sub.pertanyaan_pemantik.length > 0 && (
        <div style={{ marginLeft: '16px', backgroundColor: '#fef3c7', padding: '8px', borderRadius: '4px', marginTop: '4px' }}>
          <span style={{ fontWeight: 500, color: '#d97706' }}>Pertanyaan Pemantik:</span>
          <ul style={{ marginLeft: '16px', marginTop: '2px', listStyleType: 'none' }}>
            {sub.pertanyaan_pemantik.map((pp, j) => (
              <li key={`pemantik-${j}`} style={{ fontSize: '0.9em', fontStyle: 'italic' }}>"{formatRichText(pp)}"</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  ));
};

// Render kegiatan sintaks
const renderKegiatanSintaks = (kegiatan: KegiatanSintaks[], keyPrefix: string) => {
  return kegiatan.map((k, i) => {
    const prinsipStyle = getPrinsipStyle(k.prinsip);
    return (
      <div key={`${keyPrefix}-kegiatan-${i}`} style={{ marginBottom: '16px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
          <div style={{ fontSize: '1em' }}>
            <strong>{k.sintaks}</strong>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <span style={{ fontSize: '0.85em', color: '#6b7280' }}>{k.durasi}</span>
            <span
              style={{
                color: prinsipStyle.color,
                backgroundColor: prinsipStyle.bgColor,
                fontSize: '0.8em',
                padding: '2px 8px',
                borderRadius: '4px',
                fontWeight: 500,
              }}
            >
              ★ {k.prinsip}
            </span>
          </div>
        </div>
        {k.sub_kegiatan && k.sub_kegiatan.length > 0 && renderSubKegiatan(k.sub_kegiatan, `${keyPrefix}-k${i}`)}
      </div>
    );
  });
};

// Render tahap pembelajaran (awal/inti/penutup)
const renderTahapPembelajaran = (tahap: TahapPembelajaran, keyPrefix: string, bgColor: string) => {
  if (!tahap || !tahap.kegiatan) return null;
  
  return (
    <div style={{ marginBottom: '20px' }}>
      <div style={{ backgroundColor: bgColor, padding: '10px', fontWeight: 'bold', marginBottom: '12px', borderRadius: '4px' }}>
        <div style={{ fontSize: '1.1em' }}>{tahap.judul}</div>
        <div style={{ fontSize: '0.85em', fontWeight: 'normal', marginTop: '4px' }}>
          {tahap.prinsip_utama} • Total: {tahap.durasi_total}
        </div>
      </div>
      {renderKegiatanSintaks(tahap.kegiatan, keyPrefix)}
    </div>
  );
};

// Check if tahap_inti has 3-phase structure (MEMAHAMI/MENGAPLIKASI/MEREFLEKSI)
const hasFaseInti = (tahap: TahapPembelajaran | TahapIntiDetail): tahap is TahapIntiDetail => {
  return 'fase_pembelajaran' in tahap && Array.isArray((tahap as TahapIntiDetail).fase_pembelajaran) && (tahap as TahapIntiDetail).fase_pembelajaran!.length > 0;
};

// Get fase style based on name
const getFaseStyle = (nama: string): { color: string; bgColor: string } => {
  switch (nama) {
    case 'MEMAHAMI':
      return { color: '#059669', bgColor: '#d1fae5' };
    case 'MENGAPLIKASI':
      return { color: '#d97706', bgColor: '#fef3c7' };
    case 'MEREFLEKSI':
      return { color: '#2563eb', bgColor: '#dbeafe' };
    default:
      return { color: '#6b7280', bgColor: '#f3f4f6' };
  }
};

// Render fase inti (MEMAHAMI/MENGAPLIKASI/MEREFLEKSI)
const renderFaseIntiRows = (
  fase: FaseInti,
  pertemuanIndex: number,
  faseIndex: number,
  totalFase: number,
  isFirstFase: boolean,
  modelPembelajaran?: string
): React.ReactNode => {
  if (!fase || !fase.sintaks || fase.sintaks.length === 0) return null;
  
  const faseStyle = getFaseStyle(fase.nama);
  const sintaksList = fase.sintaks;
  const totalSintaksRows = sintaksList.length;

  return sintaksList.map((k, i) => {
    const prinsipStyle = getPrinsipStyle(k.prinsip);
    return (
      <tr key={`p${pertemuanIndex}-fase${faseIndex}-${i}`}>
        {/* Fase column - spans all sintaks rows within this fase */}
        {i === 0 && (
          <td
            rowSpan={totalSintaksRows}
            style={{
              border: '1px solid black',
              padding: '8px',
              fontWeight: 'bold',
              textAlign: 'center',
              verticalAlign: 'top',
              backgroundColor: faseStyle.bgColor,
              width: '15%',
            }}
          >
            <div style={{ fontSize: '1.1em' }}>
              {fase.nama}
            </div>
            <div style={{ fontSize: '0.85em', fontWeight: 'normal', marginTop: '4px', fontStyle: 'italic' }}>
              ({fase.durasi})
            </div>
            <div style={{ fontSize: '0.8em', fontWeight: 'normal', marginTop: '4px', color: faseStyle.color }}>
              ★ {fase.prinsip}
            </div>
          </td>
        )}
        <td style={{ border: '1px solid black', padding: '8px', verticalAlign: 'top' }}>
          <div style={{ marginBottom: '6px' }}>
            <strong>{k.sintaks}</strong>
          </div>
          
          {/* Sub Kegiatan dengan detail */}
          {k.sub_kegiatan && k.sub_kegiatan.length > 0 && (
            <div style={{ marginLeft: '8px' }}>
              {k.sub_kegiatan.map((sub, j) => (
                <div key={`sub-${j}`} style={{ marginBottom: '10px', paddingLeft: '6px' }}>
                  <div style={{ fontWeight: 600, marginBottom: '4px' }}>
                    {j + 1}. {sub.judul}{sub.durasi ? <> <span style={{ fontWeight: 400, fontStyle: 'italic', color: '#4b5563' }}>({sub.durasi})</span></> : null}
                  </div>
                  
                  {/* New format: Combined aktivitas */}
                  {sub.aktivitas && sub.aktivitas.length > 0 && (
                    <ul style={{ marginLeft: '22px', marginTop: '2px', listStyleType: 'disc', marginBottom: '4px' }}>
                      {sub.aktivitas.map((a, idx) => (
                        <li key={`aktivitas-${idx}`} style={{ fontSize: '0.9em' }}>{formatRichText(a)}</li>
                      ))}
                    </ul>
                  )}
                  
                  {/* Legacy format: backward compatibility */}
                  {!sub.aktivitas && (
                    <>
                      {sub.aktivitas_guru && sub.aktivitas_guru.length > 0 && (
                        <ul style={{ marginLeft: '12px', marginTop: '2px', listStyleType: 'disc', marginBottom: '4px' }}>
                          {sub.aktivitas_guru.map((ag, idx) => (
                            <li key={`guru-${idx}`} style={{ fontSize: '0.9em' }}>{formatRichText(ag)}</li>
                          ))}
                        </ul>
                      )}
                      {sub.aktivitas_siswa && sub.aktivitas_siswa.length > 0 && (
                        <ul style={{ marginLeft: '12px', marginTop: '2px', listStyleType: 'disc', marginBottom: '4px' }}>
                          {sub.aktivitas_siswa.map((as, idx) => (
                            <li key={`murid-${idx}`} style={{ fontSize: '0.9em' }}>{formatRichText(as)}</li>
                          ))}
                        </ul>
                      )}
                    </>
                  )}
                  
                  {/* Pertanyaan Pemantik */}
                  {sub.pertanyaan_pemantik && sub.pertanyaan_pemantik.length > 0 && (
                    <div style={{ marginLeft: '12px', backgroundColor: '#fef3c7', padding: '6px 8px', borderRadius: '4px', marginTop: '4px' }}>
                      <span style={{ fontWeight: 500, color: '#d97706', fontSize: '0.85em' }}>Pertanyaan Pemantik:</span>
                      <ul style={{ marginLeft: '16px', marginTop: '2px', listStyleType: 'none', marginBottom: 0 }}>
                        {sub.pertanyaan_pemantik.map((pp, idx) => (
                          <li key={`pemantik-${idx}`} style={{ fontSize: '0.85em', fontStyle: 'italic' }}>"{formatRichText(pp)}"</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
          
          {/* Prinsip Badge */}
          <div
            style={{
              color: prinsipStyle.color,
              backgroundColor: prinsipStyle.bgColor,
              fontSize: '0.85em',
              marginTop: '8px',
              padding: '2px 8px',
              borderRadius: '4px',
              display: 'inline-block',
              fontWeight: 500,
            }}
          >
            ★ {k.prinsip}
          </div>
        </td>
        <td style={{ border: '1px solid black', padding: '8px', textAlign: 'center', verticalAlign: 'top' }}>
          {k.durasi}
        </td>
      </tr>
    );
  });
};

// Render detailed tahap as table rows (with 3-phase support for Inti)
const renderDetailedTahapRows = (
  tahap: TahapPembelajaran | TahapIntiDetail | undefined,
  tahapLabel: string,
  pertemuanIndex: number,
  modelPembelajaran?: string
): React.ReactNode => {
  if (!tahap) return null;
  
  // Check if this is tahap_inti with 3-phase structure
  if (tahapLabel === 'Inti' && hasFaseInti(tahap)) {
    const tahapInti = tahap as TahapIntiDetail;
    const faseList = tahapInti.fase_pembelajaran || [];
    
    // Calculate total rows for the entire Inti section
    const totalIntiRows = faseList.reduce((sum, fase) => sum + (fase.sintaks?.length || 0), 0);
    
    return (
      <React.Fragment key={`p${pertemuanIndex}-inti`}>
        {/* Header row for Inti with 3-phase label */}
        <tr style={{ backgroundColor: '#d1fae5' }}>
          <td
            colSpan={3}
            style={{
              border: '1px solid black',
              padding: '8px',
              fontWeight: 'bold',
              textAlign: 'center',
            }}
          >
            TAHAP INTI - {tahapInti.judul || 'Kegiatan Inti'}
            {modelPembelajaran && (
              <span style={{ fontWeight: 'normal', marginLeft: '8px', fontStyle: 'italic' }}>
                (Model: {modelPembelajaran})
              </span>
            )}
            <div style={{ fontSize: '0.85em', fontWeight: 'normal', marginTop: '4px' }}>
              Durasi Total: {tahapInti.durasi_total} | {tahapInti.prinsip_utama}
            </div>
          </td>
        </tr>
        {/* Sub-header for 3 phases */}
        <tr style={{ backgroundColor: '#f1f5f9' }}>
          <th style={{ border: '1px solid black', padding: '6px', width: '15%' }}>FASE</th>
          <th style={{ border: '1px solid black', padding: '6px' }}>KEGIATAN & PRINSIP</th>
          <th style={{ border: '1px solid black', padding: '6px', width: '10%' }}>DURASI</th>
        </tr>
        {/* Render each fase */}
        {faseList.map((fase, faseIdx) => 
          renderFaseIntiRows(fase, pertemuanIndex, faseIdx, faseList.length, faseIdx === 0, modelPembelajaran)
        )}
      </React.Fragment>
    );
  }
  
  // Standard rendering for non-3-phase structure
  const kegiatan = tahap.kegiatan || [];
  if (kegiatan.length === 0) return null;

  const totalRows = kegiatan.length;

  return kegiatan.map((k, i) => {
    const prinsipStyle = getPrinsipStyle(k.prinsip);
    return (
      <tr key={`p${pertemuanIndex}-${tahapLabel}-${i}`}>
        {i === 0 && (
          <td
            rowSpan={totalRows}
            style={{
              border: '1px solid black',
              padding: '8px',
              fontWeight: 'bold',
              textAlign: 'center',
              verticalAlign: 'top',
              backgroundColor: tahapLabel === 'Pendahuluan' ? '#dbeafe' : tahapLabel === 'Inti' ? '#d1fae5' : '#fef3c7',
            }}
          >
            {tahapLabel}
            {tahapLabel === 'Inti' && modelPembelajaran && (
              <div style={{ fontSize: '0.85em', fontWeight: 'normal', marginTop: '4px', fontStyle: 'italic' }}>
                ({modelPembelajaran})
              </div>
            )}
          </td>
        )}
        <td style={{ border: '1px solid black', padding: '8px', verticalAlign: 'top' }}>
          <div style={{ marginBottom: '6px' }}>
            <strong>{k.sintaks}</strong>
          </div>
          
          {/* Sub Kegiatan dengan detail */}
          {k.sub_kegiatan && k.sub_kegiatan.length > 0 && (
            <div style={{ marginLeft: '8px' }}>
              {k.sub_kegiatan.map((sub, j) => (
                <div key={`sub-${j}`} style={{ marginBottom: '10px', paddingLeft: '6px' }}>
                  <div style={{ fontWeight: 600, marginBottom: '4px' }}>
                    {j + 1}. {sub.judul}{sub.durasi ? <> <span style={{ fontWeight: 400, fontStyle: 'italic', color: '#4b5563' }}>({sub.durasi})</span></> : null}
                  </div>
                  
                  {/* New format: Combined aktivitas */}
                  {sub.aktivitas && sub.aktivitas.length > 0 && (
                    <ul style={{ marginLeft: '22px', marginTop: '2px', listStyleType: 'disc', marginBottom: '4px' }}>
                      {sub.aktivitas.map((a, idx) => (
                        <li key={`aktivitas-${idx}`} style={{ fontSize: '0.9em' }}>{formatRichText(a)}</li>
                      ))}
                    </ul>
                  )}
                  
                  {/* Legacy format: backward compatibility */}
                  {!sub.aktivitas && (
                    <>
                      {sub.aktivitas_guru && sub.aktivitas_guru.length > 0 && (
                        <ul style={{ marginLeft: '12px', marginTop: '2px', listStyleType: 'disc', marginBottom: '4px' }}>
                          {sub.aktivitas_guru.map((ag, idx) => (
                            <li key={`guru-${idx}`} style={{ fontSize: '0.9em' }}>{formatRichText(ag)}</li>
                          ))}
                        </ul>
                      )}
                      {sub.aktivitas_siswa && sub.aktivitas_siswa.length > 0 && (
                        <ul style={{ marginLeft: '12px', marginTop: '2px', listStyleType: 'disc', marginBottom: '4px' }}>
                          {sub.aktivitas_siswa.map((as, idx) => (
                            <li key={`murid-${idx}`} style={{ fontSize: '0.9em' }}>{formatRichText(as)}</li>
                          ))}
                        </ul>
                      )}
                    </>
                  )}
                  
                  {/* Pertanyaan Pemantik */}
                  {sub.pertanyaan_pemantik && sub.pertanyaan_pemantik.length > 0 && (
                    <div style={{ marginLeft: '12px', backgroundColor: '#fef3c7', padding: '6px 8px', borderRadius: '4px', marginTop: '4px' }}>
                      <span style={{ fontWeight: 500, color: '#d97706', fontSize: '0.85em' }}>Pertanyaan Pemantik:</span>
                      <ul style={{ marginLeft: '16px', marginTop: '2px', listStyleType: 'none', marginBottom: 0 }}>
                        {sub.pertanyaan_pemantik.map((pp, idx) => (
                          <li key={`pemantik-${idx}`} style={{ fontSize: '0.85em', fontStyle: 'italic' }}>"{formatRichText(pp)}"</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
          
          {/* Prinsip Badge */}
          <div
            style={{
              color: prinsipStyle.color,
              backgroundColor: prinsipStyle.bgColor,
              fontSize: '0.85em',
              marginTop: '8px',
              padding: '2px 8px',
              borderRadius: '4px',
              display: 'inline-block',
              fontWeight: 500,
            }}
          >
            ★ {k.prinsip}
          </div>
        </td>
        <td style={{ border: '1px solid black', padding: '8px', textAlign: 'center', verticalAlign: 'top' }}>
          {k.durasi}
        </td>
      </tr>
    );
  });
};

// Render detailed pertemuan as table rows (new format)
const renderDetailedPertemuanAsTableRows = (
  pertemuan: PertemuanDataDetail,
  index: number,
  showHeader: boolean,
  modelPembelajaran?: string
): React.ReactNode => {
  return (
    <React.Fragment key={`pertemuan-detail-${index}`}>
      {showHeader && (
        <tr style={{ backgroundColor: '#c7d2fe' }}>
          <td
            colSpan={3}
            style={{
              border: '1px solid black',
              padding: '8px',
              fontWeight: 'bold',
              textAlign: 'center',
            }}
          >
            PERTEMUAN {pertemuan.nomorPertemuan} ({pertemuan.durasi} Menit)
          </td>
        </tr>
      )}
      {renderDetailedTahapRows(pertemuan.tahap_awal, 'Pendahuluan', index)}
      {renderDetailedTahapRows(pertemuan.tahap_inti, 'Inti', index, modelPembelajaran)}
      {renderDetailedTahapRows(pertemuan.tahap_penutup, 'Penutup', index)}
    </React.Fragment>
  );
};

// Render langkah pembelajaran table for legacy format (simple)
const renderLangkahTable = (
  pertemuan: PertemuanData,
  pertemuanIndex: number,
  showPertemuanHeader: boolean
) => {
  const safeSteps = {
    pembukaan: pertemuan?.pembukaan || [],
    inti: pertemuan?.inti || [],
    penutup: pertemuan?.penutup || [],
  };

  const renderLangkahRows = (
    steps: LangkahPembelajaran[],
    tahapLabel: string,
    keyPrefix: string
  ) => {
    if (steps.length === 0) return null;
    return steps.map((s, i) => {
      const prinsipStyle = getPrinsipStyle(s.prinsip);
      return (
        <tr key={keyPrefix + pertemuanIndex + '-' + i}>
          {i === 0 && (
            <td
              rowSpan={steps.length}
              style={{
                border: '1px solid black',
                padding: '6px',
                fontWeight: 'bold',
                textAlign: 'center',
                verticalAlign: 'top',
              }}
            >
              {tahapLabel}
            </td>
          )}
          <td style={{ border: '1px solid black', padding: '6px' }}>
            {formatRichText(s.kegiatan)}
            <div
              style={{
                color: prinsipStyle.color,
                backgroundColor: prinsipStyle.bgColor,
                fontSize: '0.85em',
                marginTop: '4px',
                padding: '2px 8px',
                borderRadius: '4px',
                display: 'inline-block',
                fontWeight: 500,
              }}
            >
              ★ {s.prinsip}
            </div>
          </td>
          <td style={{ border: '1px solid black', padding: '6px', textAlign: 'center' }}>
            {s.durasi}
          </td>
        </tr>
      );
    });
  };

  return (
    <React.Fragment key={'pertemuan-' + pertemuanIndex}>
      {showPertemuanHeader && (
        <tr style={{ backgroundColor: '#c7d2fe' }}>
          <td
            colSpan={3}
            style={{
              border: '1px solid black',
              padding: '8px',
              fontWeight: 'bold',
              textAlign: 'center',
            }}
          >
            PERTEMUAN {pertemuan.nomorPertemuan} ({pertemuan.durasi} Menit)
          </td>
        </tr>
      )}
      {renderLangkahRows(safeSteps.pembukaan, 'Pendahuluan', 'open')}
      {renderLangkahRows(safeSteps.inti, 'Inti', 'inti')}
      {renderLangkahRows(safeSteps.penutup, 'Penutup', 'close')}
    </React.Fragment>
  );
};

const renderTahapNarasi = (
  tahap: any,
  tahapLabel: string,
  outputFormat: string
) => {
  if (!tahap) return null;
  const isPanduan = outputFormat === 'panduan';
  
  // For 3-phase inti
  if (tahapLabel === 'Inti' && hasFaseInti(tahap)) {
    const faseList = tahap.fase_pembelajaran || [];
    return (
      <div style={{ marginBottom: '12px' }}>
        <h4 style={{ fontWeight: 'bold', fontSize: '11pt', margin: '8px 0 4px 0', color: '#1e40af' }}>&gt; TAHAP INTI: {tahap.judul} ({tahap.durasi_total})</h4>
        {faseList.map((fase: any, fIdx: number) => (
          <div key={fIdx} style={{ marginLeft: '12px', marginBottom: '8px' }}>
            <div style={{ fontWeight: 'bold', fontSize: '10.5pt', marginBottom: '4px' }}>Fase {fIdx + 1}: {fase.nama_fase}</div>
            {(fase.sintaks || []).map((k: any, i: number) => (
              <div key={i} style={{ marginBottom: '6px' }}>
                {isPanduan ? (
                  <div style={{ display: 'flex', alignItems: 'flex-start' }}>
                    <div style={{ width: '16px', height: '16px', border: '1px solid black', marginRight: '8px', marginTop: '2px', flexShrink: 0 }}></div>
                    <div>
                      <strong>{k.sintaks}</strong> ({k.durasi})
                      {k.sub_kegiatan?.map((sub: any, j: number) => (
                        <div key={j} style={{ marginLeft: '12px', marginTop: '2px', fontSize: '0.95em' }}>- {sub.judul}</div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div style={{ marginLeft: '8px' }}>
                    <strong>{k.sintaks}</strong> ({k.durasi})
                    {k.sub_kegiatan?.map((sub: any, j: number) => (
                      <div key={j} style={{ marginLeft: '12px', marginTop: '6px' }}>
                        <div style={{ fontWeight: 600 }}>
                          {j + 1}. {sub.judul}{sub.durasi ? <> <span style={{ fontWeight: 400, fontStyle: 'italic', color: '#4b5563' }}>({sub.durasi})</span></> : null}
                        </div>
                        {sub.aktivitas && sub.aktivitas.length > 0 && (
                          <ul style={{ margin: '2px 0 4px 22px', listStyleType: 'disc' }}>
                            {sub.aktivitas.map((a: any, idx: number) => <li key={idx} style={{ fontSize: '0.95em' }}>{formatRichText(a)}</li>)}
                          </ul>
                        )}
                        {!sub.aktivitas && sub.aktivitas_guru && (
                          <ul style={{ margin: '2px 0 4px 16px', listStyleType: 'disc' }}>
                            {sub.aktivitas_guru.map((ag: any, idx: number) => <li key={idx} style={{ fontSize: '0.95em' }}>{formatRichText(ag)}</li>)}
                          </ul>
                        )}
                        {sub.pertanyaan_pemantik && sub.pertanyaan_pemantik.length > 0 && (
                          <div style={{ fontStyle: 'italic', color: '#d97706', fontSize: '0.9em', marginLeft: '16px' }}>Pertanyaan Pemantik: {sub.pertanyaan_pemantik.map((p: string) => `"${p}"`).join(', ')}</div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        ))}
      </div>
    );
  }
  
  // Standard rendering
  const kegiatan = tahap.kegiatan || tahap; // handles legacy array
  const kList = Array.isArray(kegiatan) ? kegiatan : [];
  if (kList.length === 0) return null;
  
  return (
    <div style={{ marginBottom: '12px' }}>
      <h4 style={{ fontWeight: 'bold', fontSize: '11pt', margin: '8px 0 4px 0', color: '#1e40af' }}>&gt; TAHAP {tahapLabel.toUpperCase()}</h4>
      {kList.map((k: any, i: number) => (
        <div key={i} style={{ marginBottom: '6px', marginLeft: '12px' }}>
          {isPanduan ? (
            <div style={{ display: 'flex', alignItems: 'flex-start' }}>
              <div style={{ width: '16px', height: '16px', border: '1px solid black', marginRight: '8px', marginTop: '2px', flexShrink: 0 }}></div>
              <div>
                <strong>{k.sintaks || k.kegiatan}</strong> ({k.durasi})
                {k.sub_kegiatan?.map((sub: any, j: number) => (
                  <div key={j} style={{ marginLeft: '12px', marginTop: '2px', fontSize: '0.95em' }}>- {sub.judul}</div>
                ))}
              </div>
            </div>
          ) : (
            <div>
              <strong>{k.sintaks || k.kegiatan}</strong> ({k.durasi})
              {k.sub_kegiatan?.map((sub: any, j: number) => (
                <div key={j} style={{ marginLeft: '12px', marginTop: '6px' }}>
                  <div style={{ fontWeight: 600 }}>
                    {j + 1}. {sub.judul}{sub.durasi ? <> <span style={{ fontWeight: 400, fontStyle: 'italic', color: '#4b5563' }}>({sub.durasi})</span></> : null}
                  </div>
                  {sub.aktivitas && sub.aktivitas.length > 0 && (
                    <ul style={{ margin: '2px 0 4px 22px', listStyleType: 'disc' }}>
                      {sub.aktivitas.map((a: any, idx: number) => <li key={idx} style={{ fontSize: '0.95em' }}>{formatRichText(a)}</li>)}
                    </ul>
                  )}
                  {!sub.aktivitas && sub.aktivitas_guru && (
                    <ul style={{ margin: '2px 0 4px 16px', listStyleType: 'disc' }}>
                      {sub.aktivitas_guru.map((ag: any, idx: number) => <li key={idx} style={{ fontSize: '0.95em' }}>{formatRichText(ag)}</li>)}
                    </ul>
                  )}
                  {sub.pertanyaan_pemantik && sub.pertanyaan_pemantik.length > 0 && (
                    <div style={{ fontStyle: 'italic', color: '#d97706', fontSize: '0.9em', marginLeft: '16px' }}>Pertanyaan Pemantik: {sub.pertanyaan_pemantik.map((p: string) => `"${p}"`).join(', ')}</div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

const renderPertemuanAsNarasi = (pertemuan: any, index: number, outputFormat: string, isDetailed: boolean) => {
  const isPerPertemuan = outputFormat === 'per-pertemuan' || outputFormat === 'modular';
  const pageBreakStyle = isPerPertemuan ? { pageBreakBefore: 'always', marginTop: '20px' } : { marginTop: '20px' };
  
  return (
    <div key={`pert-narasi-${index}`} style={{ ...(pageBreakStyle as any), marginBottom: '30px' }}>
      {isPerPertemuan && (
        <div style={{ textAlign: 'center', borderBottom: '3px solid black', borderTop: '3px solid black', padding: '12px 0', marginBottom: '20px' }}>
          <h2 style={{ fontSize: '16pt', fontWeight: 'bold', margin: 0 }}>PERTEMUAN {pertemuan.nomorPertemuan}</h2>
          <div style={{ fontSize: '12pt', fontStyle: 'italic' }}>
            Waktu: {pertemuan.durasi} Menit | Fokus: {isDetailed ? (pertemuan.tahap_inti?.judul || 'Materi Utama') : 'Materi Utama'}
          </div>
        </div>
      )}
      {!isPerPertemuan && (
        <h3 style={{ fontSize: '13pt', fontWeight: 'bold', borderBottom: '2px solid #e2e8f0', paddingBottom: '4px', marginBottom: '12px', marginTop: index > 0 ? '24px' : '0' }}>
          PERTEMUAN {pertemuan.nomorPertemuan} ({pertemuan.durasi} Menit)
        </h3>
      )}
      
      {isDetailed ? (
        <>
          {renderTahapNarasi(pertemuan.tahap_awal, 'Pendahuluan', outputFormat)}
          {renderTahapNarasi(pertemuan.tahap_inti, 'Inti', outputFormat)}
          {renderTahapNarasi(pertemuan.tahap_penutup, 'Penutup', outputFormat)}
        </>
      ) : (
        <>
          {renderTahapNarasi(pertemuan.pembukaan, 'Pendahuluan', outputFormat)}
          {renderTahapNarasi(pertemuan.inti, 'Inti', outputFormat)}
          {renderTahapNarasi(pertemuan.penutup, 'Penutup', outputFormat)}
        </>
      )}
    </div>
  );
};


export const DocumentPreview = ({
  contentRef,
  activeTab,
  formData,
  generatedSteps,
  lkpdData,
  asesmenData,
  materiData,
  tindakLanjutData,
  bankSoalData,
  generatedImage,
  letterheadUrl,
  isLetterheadEnabled,
  onUpdateStimulusImage,
  onUpdateSoalImage,
  stimulusImageCount = 0,
  maxStimulusImages = 5,
  onUpdateLkpdImage,
  lkpdImageCount = 0,
  maxLkpdImages = 3,
  onUpdateMateriImage,
  materiImageCount = 0,
  maxMateriImages = 5,
  includeImages = false,
  onUpdateSection,
  formContext,
  onGeneratePertemuan,
  isModulComplete,
  generatingPertemuanIndex,
  isExportMode,
  exportContext,
  outputFormat = 'tabel',
  v2Mode = false,
}: DocumentPreviewProps) => {
  // Section editor state
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingSectionId, setEditingSectionId] = useState('');
  const [editingSectionLabel, setEditingSectionLabel] = useState('');
  const [editingSectionContent, setEditingSectionContent] = useState<unknown>(null);
  const [editingTab, setEditingTab] = useState('');
  const [chatRevisionOpen, setChatRevisionOpen] = useState(false);

  const handleOpenEditor = useCallback((tab: string) => (sectionId: string, sectionLabel: string, currentContent: unknown) => {
    setEditingSectionId(sectionId);
    setEditingSectionLabel(sectionLabel);
    setEditingSectionContent(currentContent);
    setEditingTab(tab);
    setEditorOpen(true);
  }, []);

  const handleSaveSection = useCallback((sectionId: string, newContent: unknown) => {
    if (onUpdateSection) {
      onUpdateSection(editingTab, sectionId, newContent);
    }
  }, [onUpdateSection, editingTab]);

  // Defensive: ensure generatedSteps.pertemuan is always an array
  const safePertemuan = generatedSteps?.pertemuan || [];

  // Build revisable sections list for AI Chat Revision based on active tab
  const revisableSections = useMemo<RevisableSection[]>(() => {
    const list: RevisableSection[] = [];
    if (activeTab === 'modul') {
      const tp = generatedSteps?.tujuan_pembelajaran || (safePertemuan[0] as any)?.tujuan_pembelajaran;
      if (tp) {
        const tpKey = generatedSteps?.tujuan_pembelajaran !== undefined ? 'tujuan_pembelajaran' : 'pertemuan.0.tujuan_pembelajaran';
        list.push({ key: tpKey, label: 'Tujuan Pembelajaran', value: tp });
      }
      const pb = generatedSteps?.pemahaman_bermakna || (safePertemuan[0] as any)?.pemahaman_bermakna;
      if (pb) {
        const pbKey = generatedSteps?.pemahaman_bermakna !== undefined ? 'pemahaman_bermakna' : 'pertemuan.0.pemahaman_bermakna';
        list.push({ key: pbKey, label: 'Pemahaman Bermakna', value: pb });
      }
      safePertemuan.forEach((p: any, idx: number) => {
        const pPrefix = safePertemuan.length > 1 ? ` (P${idx + 1})` : '';
        if (p?.pertanyaan_pemantik) list.push({ key: `pertemuan.${idx}.pertanyaan_pemantik`, label: `Pertanyaan Pemantik${pPrefix}`, value: p.pertanyaan_pemantik });
        if (p?.tahap_awal) list.push({ key: `pertemuan.${idx}.tahap_awal`, label: `Kegiatan Pendahuluan${pPrefix}`, value: p.tahap_awal });
        else if (p?.awal) list.push({ key: `pertemuan.${idx}.awal`, label: `Kegiatan Pendahuluan${pPrefix}`, value: p.awal });
        if (p?.tahap_inti) list.push({ key: `pertemuan.${idx}.tahap_inti`, label: `Kegiatan Inti${pPrefix}`, value: p.tahap_inti });
        else if (p?.inti) list.push({ key: `pertemuan.${idx}.inti`, label: `Kegiatan Inti${pPrefix}`, value: p.inti });
        if (p?.tahap_penutup) list.push({ key: `pertemuan.${idx}.tahap_penutup`, label: `Kegiatan Penutup${pPrefix}`, value: p.tahap_penutup });
        else if (p?.penutup) list.push({ key: `pertemuan.${idx}.penutup`, label: `Kegiatan Penutup${pPrefix}`, value: p.penutup });
        if (p?.diferensiasi) list.push({ key: `pertemuan.${idx}.diferensiasi`, label: `Diferensiasi${pPrefix}`, value: p.diferensiasi });
      });
    } else if (activeTab === 'lkpd' && lkpdData) {
      const l = lkpdData as any;
      if (l.judul_lkpd) list.push({ key: 'judul_lkpd', label: 'Judul LKPD', value: l.judul_lkpd });
      if (l.petunjuk_pengerjaan) list.push({ key: 'petunjuk_pengerjaan', label: 'Petunjuk Pengerjaan', value: l.petunjuk_pengerjaan });
      if (l.aktivitas_utama) list.push({ key: 'aktivitas_utama', label: 'Aktivitas Utama LKPD', value: l.aktivitas_utama });
      if (l.pertanyaan_refleksi) list.push({ key: 'pertanyaan_refleksi', label: 'Pertanyaan Refleksi', value: l.pertanyaan_refleksi });
    } else if (activeTab === 'asesmen' && asesmenData) {
      const a = asesmenData as any;
      if (a.asesmen_awal?.items) list.push({ key: 'asesmen_awal.items', label: 'Asesmen Awal', value: a.asesmen_awal.items });
      if (a.asesmen_proses?.rubrik) list.push({ key: 'asesmen_proses.rubrik', label: 'Rubrik Asesmen Proses', value: a.asesmen_proses.rubrik });
      if (a.asesmen_proses?.penilaian_diri) list.push({ key: 'asesmen_proses.penilaian_diri', label: 'Penilaian Diri', value: a.asesmen_proses.penilaian_diri });
      if (a.asesmen_proses?.penilaian_sejawat) list.push({ key: 'asesmen_proses.penilaian_sejawat', label: 'Penilaian Sejawat', value: a.asesmen_proses.penilaian_sejawat });
      if (a.asesmen_akhir?.soal) list.push({ key: 'asesmen_akhir.soal', label: 'Soal Asesmen Akhir', value: a.asesmen_akhir.soal });
    } else if (activeTab === 'materi' && materiData) {
      const m = materiData as any;
      if (m.judul_materi) list.push({ key: 'judul_materi', label: 'Judul Materi', value: m.judul_materi });
      if (m.pendahuluan) list.push({ key: 'pendahuluan', label: 'Pendahuluan Materi', value: m.pendahuluan });
      if (m.isi_materi) list.push({ key: 'isi_materi', label: 'Isi Materi / Sub-Bab', value: m.isi_materi });
      if (m.rangkuman) list.push({ key: 'rangkuman', label: 'Rangkuman Materi', value: m.rangkuman });
    } else if (activeTab === 'tindakLanjut' && tindakLanjutData) {
      if (tindakLanjutData.remedial) list.push({ key: 'remedial', label: 'Remedial', value: tindakLanjutData.remedial });
      if (tindakLanjutData.pengayaan) list.push({ key: 'pengayaan', label: 'Pengayaan', value: tindakLanjutData.pengayaan });
    }
    return list;
  }, [activeTab, generatedSteps, safePertemuan, lkpdData, asesmenData, materiData, tindakLanjutData]);

  const handleApplyChatPatch = useCallback((sectionKey: string, newValue: unknown) => {
    if (!onUpdateSection) return;
    if (activeTab === 'modul' && !v2Mode && sectionKey.startsWith('pertemuan.')) {
      const parts = sectionKey.split('.');
      const idx = parseInt(parts[1], 10);
      const field = parts.slice(2).join('.');
      if (!isNaN(idx) && field && safePertemuan[idx]) {
        const updatedPertemuan = safePertemuan.map((item, i) =>
          i === idx ? { ...(item as any), [field]: newValue } : item
        );
        onUpdateSection('modul', 'pertemuan', updatedPertemuan);
        return;
      }
    }
    onUpdateSection(activeTab, sectionKey, newValue);
  }, [onUpdateSection, activeTab, v2Mode, safePertemuan]);
  const pemahaman_bermakna = generatedSteps?.pemahaman_bermakna || (safePertemuan[0] as any)?.pemahaman_bermakna || '';
  const isMultiPertemuan = safePertemuan.length > 1;
  const metode_pembelajaran_data = (generatedSteps as any)?.metode_pembelajaran || (safePertemuan[0] as any)?.metode_pembelajaran || formData?.metodePembelajaran;

  // Format view helpers
  const isRingkasan = outputFormat === 'ringkasan';
  const isPanduan = outputFormat === 'panduan';
  const isMinimalis = outputFormat === 'minimalis';
  const isPerPertemuan = outputFormat === 'per-pertemuan';
  const isModular = outputFormat === 'modular';
  const isModernEditorial = outputFormat === 'modern-editorial';
  const isFormalKm = outputFormat === 'formal-km';
  const isDualMode = outputFormat === 'dual-mode';
  const isNewThemeLayout = isModernEditorial || isFormalKm || isDualMode;
  const isDualSiswa = isDualMode && ['lkpd', 'soal', 'materi'].includes(activeTab);
  const isTabel = outputFormat === 'tabel' || (!isRingkasan && !isPanduan && !isMinimalis && !isPerPertemuan && !isModular && !isNewThemeLayout);
  const isNarasi = !isTabel && !isNewThemeLayout;

  const formattedKelasLabel = /^kelas\b/i.test(String(formData.kelas || '').trim())
    ? formData.kelas
    : `Kelas ${formData.kelas}`;
  const activePertemuanNum = exportContext?.pertemuanKe ?? (safePertemuan[0] as any)?.nomorPertemuan ?? 1;
  const rootThemeClass = isRingkasan
    ? 'fmt-ringkasan-1hal'
    : isPanduan
      ? 'fmt-panduan-kelas'
      : isModernEditorial
        ? 'fmt-modern-editorial'
        : isFormalKm
          ? 'fmt-formal-km'
          : isDualMode
            ? `fmt-dual-mode ${isDualSiswa ? 'dual-siswa' : 'dual-guru'}`
            : '';

  // Filter item-item opsional agar poin kosong / "-" / "Tidak relevan" tidak dimunculkan di Preview & Export Word
  const filterItems = (items: Array<{ label: string; value?: string | null }>) =>
    items
      .filter((item): item is { label: string; value: string } => hasMeaningfulValue(item.value))
      .map((item) => ({ label: item.label, value: item.value.trim() }));

  const identifikasiMuridItems = filterItems([
    { label: 'Aspek Pengetahuan Awal', value: formData.aspekPengetahuanAwal },
    { label: 'Aspek Minat', value: formData.aspekMinat },
    { label: 'Aspek Latar Belakang', value: formData.aspekLatarBelakang },
    { label: 'Aspek Kebutuhan Belajar', value: formData.aspekKebutuhanBelajar },
  ]);

  const jenisPengetahuanItems = filterItems([
    { label: 'Faktual', value: formData.materiPengetahuan?.faktual },
    { label: 'Konseptual', value: formData.materiPengetahuan?.konseptual },
    { label: 'Prosedural', value: formData.materiPengetahuan?.prosedural },
    { label: 'Metakognitif', value: formData.materiPengetahuan?.metakognitif },
    { label: 'Kaitan dengan Kehidupan', value: formData.kaitanKehidupan },
  ]);

  const lintasDisiplinDetailItems = filterItems([
    { label: 'PPKn', value: formData.lintasDisiplinIlmu?.ppkn },
    { label: 'IPS', value: formData.lintasDisiplinIlmu?.ips },
    { label: 'Matematika', value: formData.lintasDisiplinIlmu?.matematika },
    { label: 'Bahasa Indonesia', value: formData.lintasDisiplinIlmu?.bahasaIndonesia },
    { label: 'Seni Budaya', value: formData.lintasDisiplinIlmu?.seniBudaya },
    { label: 'Prakarya', value: formData.lintasDisiplinIlmu?.prakarya },
    { label: 'PJOK', value: formData.lintasDisiplinIlmu?.penjaskes },
    { label: 'Lainnya', value: formData.lintasDisiplinIlmu?.lainnya },
  ]);
  const lintasDisiplinItems =
    lintasDisiplinDetailItems.length > 0
      ? lintasDisiplinDetailItems
      : hasMeaningfulValue(formData.lintasDisiplin)
      ? [{ label: 'Lintas Disiplin', value: formData.lintasDisiplin.trim() }]
      : [];

  const kemitraanDetailItems = filterItems([
    { label: 'Guru Bidang Studi Lain', value: formData.kemitraanPembelajaran?.guruBidangStudiLain },
    { label: 'Orang Tua', value: formData.kemitraanPembelajaran?.orangTua },
    { label: 'Tokoh Masyarakat', value: formData.kemitraanPembelajaran?.tokohMasyarakat },
    { label: 'Instansi Terkait', value: formData.kemitraanPembelajaran?.instansiTerkait },
    { label: 'Dunia Usaha/Industri', value: formData.kemitraanPembelajaran?.duniaUsaha },
    { label: 'Perguruan Tinggi/LSM', value: formData.kemitraanPembelajaran?.perguruanTinggiLSM },
    { label: 'MGMP/Komunitas Belajar', value: formData.kemitraanPembelajaran?.mgmpKomunitasBelajar },
  ]);
  const kemitraanItems =
    kemitraanDetailItems.length > 0
      ? kemitraanDetailItems
      : hasMeaningfulValue(formData.kemitraan)
      ? [{ label: 'Kemitraan', value: formData.kemitraan.trim() }]
      : [];

  const lingkunganDetailItems = filterItems([
    { label: 'Ruang Fisik', value: formData.lingkunganPembelajaranDetail?.ruangFisik },
    { label: 'Ruang Virtual', value: formData.lingkunganPembelajaranDetail?.ruangVirtual },
    { label: 'Budaya Belajar', value: formData.lingkunganPembelajaranDetail?.budayaBelajar },
  ]);
  const legacyLingkungan = (formData.lingkunganBelajar || []).filter((v) => hasMeaningfulValue(v));
  const lingkunganItems =
    lingkunganDetailItems.length > 0
      ? lingkunganDetailItems
      : legacyLingkungan.length > 0
      ? [{ label: 'Lingkungan', value: legacyLingkungan.join(', ') }]
      : [];

  const pemanfaatanDigitalDetailItems = filterItems([
    { label: 'Perencanaan', value: formData.pemanfaatanDigitalDetail?.perencanaan },
    { label: 'Pelaksanaan', value: formData.pemanfaatanDigitalDetail?.pelaksanaan },
    { label: 'Asesmen', value: formData.pemanfaatanDigitalDetail?.asesmen },
  ]);
  const pemanfaatanDigitalItems =
    pemanfaatanDigitalDetailItems.length > 0
      ? pemanfaatanDigitalDetailItems
      : hasMeaningfulValue(formData.pemanfaatanDigital)
      ? [{ label: 'Digital', value: formData.pemanfaatanDigital.trim() }]
      : [];

  // Always use Word-compatible math formatter for consistency
  const mathFormatter = formatMathTextSimple;

  const getSectionStyle = (sectionName: string): React.CSSProperties => {
    return {
      display: activeTab === 'all' || activeTab === sectionName ? 'block' : 'none',
    };
  };

  // Helper banner konsisten untuk layout Dual-Mode (Mode Guru vs Lembar Siswa)
  const renderDualModeBanner = (opts: {
    mode: 'guru' | 'siswa';
    eyebrow: string;
    title: string;
    subtitle?: string;
  }) => {
    const isSiswa = opts.mode === 'siswa';
    const borderCol = isSiswa ? '#0369A1' : '#1E293B';
    const accentCol = isSiswa ? '#0369A1' : '#166534';
    const bgLeft = isSiswa ? '#F0F9FF' : '#F1F5F9';
    const titleCol = isSiswa ? '#0C4A6E' : '#1E293B';
    return (
      <table
        className="dm-banner-table"
        style={{
          width: '100%',
          borderCollapse: 'collapse',
          marginBottom: '12px',
          border: `1.5px solid ${borderCol}`,
        }}
      >
        <tbody>
          <tr>
            <td
              style={{
                border: 'none',
                borderLeft: `5px solid ${accentCol}`,
                backgroundColor: bgLeft,
                padding: '12px 14px',
                width: '78%',
                verticalAlign: 'middle',
              }}
            >
              <div style={{ fontSize: '9pt', fontWeight: 700, color: accentCol, marginBottom: '2px' }}>
                {opts.eyebrow}
              </div>
              <h2
                style={{
                  fontSize: isSiswa ? '14pt' : '13pt',
                  fontWeight: 800,
                  margin: 0,
                  color: titleCol,
                  textTransform: 'uppercase',
                }}
              >
                {opts.title}
              </h2>
              {opts.subtitle && (
                <div style={{ fontSize: '9.5pt', color: '#334155', marginTop: '2px', fontStyle: isSiswa ? 'italic' : 'normal' }}>
                  {opts.subtitle}
                </div>
              )}
            </td>
            <td
              style={{
                border: 'none',
                backgroundColor: accentCol,
                color: '#ffffff',
                textAlign: 'center',
                verticalAlign: 'middle',
                width: '22%',
                padding: '10px',
                fontWeight: 800,
                fontSize: '9.5pt',
                letterSpacing: '0.06em',
              }}
            >
              {isSiswa ? (
                <>
                  LEMBAR
                  <br />
                  SISWA
                </>
              ) : (
                <>
                  MODE
                  <br />
                  GURU
                </>
              )}
            </td>
          </tr>
        </tbody>
      </table>
    );
  };

  const renderDualStudentStrip = () => (
    <table className="dm-student-strip" style={{ width: '100%', borderCollapse: 'collapse', border: '1.5px solid #0369A1', margin: '10px 0 16px 0' }}>
      <tbody>
        <tr>
          <td style={{ width: '44%', border: '1px solid #0369A1', padding: '8px 10px', fontSize: '10.5pt', fontWeight: 600, color: '#0c4a6e' }}>
            Nama : ................................................
          </td>
          <td style={{ width: '30%', border: '1px solid #0369A1', padding: '8px 10px', fontSize: '10.5pt', fontWeight: 600, color: '#0c4a6e' }}>
            Kelas / No. : .......................
          </td>
          <td style={{ width: '26%', border: '1px solid #0369A1', padding: '8px 10px', fontSize: '10.5pt', fontWeight: 600, color: '#0c4a6e' }}>
            Tanggal : .................
          </td>
        </tr>
      </tbody>
    </table>
  );

  return (
    <div
      ref={contentRef}
      className={`document-preview bg-white mx-auto p-6 md:p-12 text-black ${rootThemeClass}`}
      style={{ width: '100%', maxWidth: '210mm' }}
    >
      {(isNewThemeLayout || isRingkasan || isPanduan) && <style>{LAYOUT_THEME_CSS}</style>}
      {/* TAB CONTENT: MODUL */}
      <div data-section="modul" style={getSectionStyle('modul')}>
        {/* DEDICATED 1-PAGE CLIPBOARD PANDUAN MENGAJAR (QUICK GUIDE) */}
        {isPanduan ? (() => {
          const activeP: any = safePertemuan[0] || {};
          const activeDurasiNum = parseInt(String(activeP.durasi || formData.pertemuan[activePertemuanNum - 1]?.durasi || '80').replace(/\D/g, ''), 10) || 80;

          const trimText = (text: string, maxLen = 130): string => {
            const clean = String(text || '').replace(/\s+/g, ' ').replace(/\*\*/g, '').trim();
            if (!clean) return '';
            if (clean.length <= maxLen) return clean;
            return clean.slice(0, maxLen - 1).replace(/[,;:\s]+$/, '') + '…';
          };

          const parseMin = (d?: string): number => {
            if (!d) return 0;
            const m = String(d).match(/\d+/);
            return m ? parseInt(m[0], 10) : 0;
          };

          const pad2 = (n: number) => String(n).padStart(2, '0');

          const metodeStr = metode_pembelajaran_data && (Array.isArray(metode_pembelajaran_data) ? metode_pembelajaran_data.length > 0 : Boolean(metode_pembelajaran_data))
            ? (Array.isArray(metode_pembelajaran_data) ? metode_pembelajaran_data.join(', ') : String(metode_pembelajaran_data))
            : '-';

          // Extract TP bullets (up to 2-3 concise items)
          const rawTp = String(formData.tujuanPembelajaran || generatedSteps?.tujuan_pembelajaran || '').trim();
          const tpItems = rawTp
            .split(/\r?\n/)
            .map((l) => l.replace(/^\s*(?:TP\s*\d+[\s.:;-]*|\d+[.)]\s*|[-•*]\s*)/i, '').trim())
            .filter(Boolean)
            .slice(0, 3);
          const ruangFisik = formData.lingkunganPembelajaran?.ruangFisik;

          // Build dynamic checklist items
          const lkpdTitle = (lkpdData as any)?.judul_lkpd || (lkpdData as any)?.aktivitas_utama?.[0]?.judul;
          const aData = asesmenData as any;
          const rubrikNames = aData?.asesmen_proses?.rubrik?.map((r: any) => r.aspek || r.kriteria).filter(Boolean).slice(0, 2).join(' & ');
          const digitalHint = pemanfaatanDigitalItems[0]?.value;
          const prepChecks = [
            lkpdTitle
              ? `Siapkan & gandakan LKPD "${trimText(lkpdTitle, 58)}" serta bahan bacaan ${formData.materi || 'materi'}`
              : `Siapkan bahan bacaan & lembar kerja (LKPD) materi ${formData.materi || formData.mataPelajaran} per kelompok`,
            digitalHint
              ? `Siapkan media belajar: ${trimText(digitalHint, 78)}`
              : `Cek kesiapan media tayang/visual & alat peraga materi ${formData.materi || 'hari ini'}`,
            `Siapkan pertanyaan pemantik & stimulus pembuka untuk sesi ${formData.modelPembelajaran || 'pembelajaran inti'}`,
            rubrikNames
              ? `Bawa lembar observasi diskusi & rubrik penilaian proses (${trimText(rubrikNames, 50)})`
              : `Bawa lembar observasi keaktifan murid & rubrik penilaian proses (skor 1–4)`,
          ];

          // Normalize prinsip to concise tag + practical teacher tip
          const buildCue = (prinsipRaw?: string, pemantik?: string, fallbackTip?: string): { isPemantik: boolean; label: string; text: string } => {
            if (pemantik) {
              return { isPemantik: true, label: 'Tanyakan:', text: `"${pemantik.replace(/^"|"$/g, '')}"` };
            }
            const p = String(prinsipRaw || '');
            if (/joyful|menggembirakan/i.test(p)) {
              return { isPemantik: false, label: '★ Joyful', text: fallbackTip || 'Jaga ritme tetap seru & libatkan seluruh kelompok aktif.' };
            }
            if (/meaningful|bermakna/i.test(p)) {
              return { isPemantik: false, label: '★ Meaningful', text: fallbackTip || 'Kaitkan temuan murid dengan contoh nyata kehidupan sehari-hari.' };
            }
            return { isPemantik: false, label: '★ Mindful', text: fallbackTip || 'Pastikan seluruh murid fokus & memahami instruksi sebelum mulai.' };
          };

          interface FlowRow {
            start: number;
            end: number;
            dur: number;
            title: string;
            action: string;
            cue: { isPemantik: boolean; label: string; text: string };
          }
          interface PhaseGroup {
            header: string;
            rows: FlowRow[];
          }

          let cursor = 0;
          const phaseGroups: PhaseGroup[] = [];

          const pushSteps = (
            phaseTitle: string,
            rawItems: Array<{ prefix?: string; item: any }>,
            phaseDurFallback: number,
            defaultPhasePrinsip?: string
          ) => {
            const phaseStart = cursor;
            const rows: FlowRow[] = [];
            const fallbackEach = Math.max(3, Math.round(phaseDurFallback / Math.max(1, rawItems.length)));

            rawItems.forEach(({ prefix, item }) => {
              const dur = parseMin(item?.durasi) || fallbackEach;
              const start = cursor;
              const end = cursor + dur;
              cursor = end;

              const baseTitle = item?.sintaks || item?.kegiatan || 'Langkah Pembelajaran';
              const subs = Array.isArray(item?.sub_kegiatan) ? item.sub_kegiatan : [];
              const firstSubTitle = subs[0]?.judul ? ` (${trimText(subs[0].judul, 38)})` : '';
              const fullTitle = prefix
                ? `${prefix} • ${baseTitle}${subs.length === 1 && firstSubTitle ? firstSubTitle : ''}`
                : `${baseTitle}${subs.length === 1 && firstSubTitle ? firstSubTitle : ''}`;

              const actionParts: string[] = [];
              let pemantik = '';
              subs.slice(0, 2).forEach((sub: any) => {
                const acts = Array.isArray(sub.aktivitas) && sub.aktivitas.length > 0
                  ? sub.aktivitas
                  : [...(sub.aktivitas_guru || []), ...(sub.aktivitas_siswa || [])];
                if (acts.length > 0) {
                  actionParts.push(trimText(acts[0], 95));
                  if (acts.length > 1 && actionParts.join(' ').length < 90) {
                    actionParts.push(trimText(acts[1], 70));
                  }
                } else if (sub.judul) {
                  actionParts.push(trimText(sub.judul, 85));
                }
                if (!pemantik && Array.isArray(sub.pertanyaan_pemantik) && sub.pertanyaan_pemantik[0]) {
                  pemantik = trimText(sub.pertanyaan_pemantik[0], 95);
                }
              });

              const actionText = actionParts.length > 0
                ? actionParts.join(' ')
                : trimText(item?.deskripsi || `Fasilitasi kegiatan ${baseTitle.toLowerCase()} bersama murid.`, 120);

              const cue = buildCue(item?.prinsip || defaultPhasePrinsip, pemantik);
              rows.push({ start, end, dur, title: fullTitle, action: actionText, cue });
            });

            const phaseTotal = Math.max(0, cursor - phaseStart);
            phaseGroups.push({
              header: `${phaseTitle} • ${phaseTotal} Menit (${pad2(phaseStart)}' – ${pad2(cursor)}')`,
              rows,
            });
          };

          // 1. Pendahuluan
          const awalTahap = activeP.tahap_awal;
          const awalKeg = Array.isArray(awalTahap?.kegiatan) && awalTahap.kegiatan.length > 0
            ? awalTahap.kegiatan
            : [
                { sintaks: 'Orientasi & Tujuan', durasi: '5 menit', prinsip: 'Mindful', deskripsi: 'Salam, doa bersama, cek kehadiran, dan penyampaian tujuan pembelajaran.' },
                { sintaks: 'Apersepsi & Motivasi', durasi: '10 menit', prinsip: 'Joyful', deskripsi: `Tanya jawab pemantik pengalaman awal murid terkait ${formData.materi || 'materi'}.` },
              ];
          pushSteps(
            'PENDAHULUAN',
            awalKeg.map((item: any) => ({ item })),
            parseMin(awalTahap?.durasi) || 15,
            awalTahap?.prinsip
          );

          // 2. Kegiatan Inti
          const intiTahap = activeP.tahap_inti;
          const intiItems: Array<{ prefix?: string; item: any }> = [];
          if (intiTahap && hasFaseInti(intiTahap)) {
            intiTahap.fase_pembelajaran!.forEach((fase) => {
              (fase.sintaks || []).forEach((s) => {
                intiItems.push({ prefix: fase.nama, item: s });
              });
            });
          } else if (Array.isArray(intiTahap?.kegiatan) && intiTahap.kegiatan.length > 0) {
            intiTahap.kegiatan.forEach((k: any) => intiItems.push({ item: k }));
          } else {
            intiItems.push({
              prefix: 'INTI',
              item: { sintaks: formData.modelPembelajaran || 'Eksplorasi & Praktik', durasi: `${Math.max(30, activeDurasiNum - 25)} menit`, prinsip: 'Meaningful', deskripsi: `Bimbing murid mengeksplorasi dan menerapkan materi ${formData.materi || 'utama'} melalui LKPD & diskusi kelompok.` },
            });
          }
          const intiHeaderLabel = formData.modelPembelajaran
            ? `KEGIATAN INTI (${formData.modelPembelajaran.toUpperCase()})`
            : 'KEGIATAN INTI';
          pushSteps(
            intiHeaderLabel,
            intiItems,
            parseMin(intiTahap?.durasi) || Math.max(30, activeDurasiNum - 25),
            intiTahap?.prinsip
          );

          // 3. Penutup
          const penutupTahap = activeP.tahap_penutup;
          const penutupKeg = Array.isArray(penutupTahap?.kegiatan) && penutupTahap.kegiatan.length > 0
            ? penutupTahap.kegiatan
            : [
                { sintaks: 'Refleksi & Kesimpulan', durasi: '7 menit', prinsip: 'Mindful', deskripsi: 'Murid menuliskan refleksi singkat lalu menyusun kesimpulan bersama guru.' },
                { sintaks: 'Apresiasi & Penutup', durasi: '3 menit', prinsip: 'Joyful', deskripsi: 'Apresiasi kerja sama murid, info agenda pertemuan berikutnya, doa & salam.' },
              ];
          pushSteps(
            'PENUTUP',
            penutupKeg.map((item: any) => ({ item })),
            parseMin(penutupTahap?.durasi) || 10,
            penutupTahap?.prinsip
          );

          const remHint = tindakLanjutData?.remedial ? trimText(tindakLanjutData.remedial, 36) : 'Bimbingan kelompok kecil';
          const pengHint = tindakLanjutData?.pengayaan ? trimText(tindakLanjutData.pengayaan, 36) : 'Tugas tantangan mandiri';

          return (
            <div>
              {/* 1. Top Clipboard Header Bar (2 Kolom) */}
              <table className="pm-hero">
                <tbody>
                  <tr>
                    <td style={{ width: '80%', padding: '7px 10px 7px 0' }}>
                      <div style={{ fontSize: '7.4pt', fontWeight: 800, color: '#166534', letterSpacing: '0.04em', textTransform: 'uppercase', marginBottom: '2px' }}>
                        PANDUAN MENGAJAR DI KELAS (QUICK GUIDE)
                      </div>
                      <h1 style={{ fontSize: '13pt', fontWeight: 800, color: '#1E293B', margin: 0, lineHeight: 1.18 }}>
                        {formData.mataPelajaran || 'Mata Pelajaran'} &mdash; {formData.materi || formData.subMateri || 'Materi'} ({formattedKelasLabel} / Fase {formData.fase || '-'})
                      </h1>
                      <div style={{ fontSize: '7.9pt', color: '#475569', marginTop: '2px' }}>
                        Guru: {formData.namaPenyusun || '-'} &nbsp;|&nbsp; {formData.sekolah || '-'} &nbsp;|&nbsp; Model: {formData.modelPembelajaran || '-'} &nbsp;|&nbsp; Metode: {metodeStr}
                      </div>
                    </td>
                    <td style={{ width: '20%', backgroundColor: '#166534', color: '#ffffff', textAlign: 'center', padding: '7px 6px' }}>
                      <div style={{ fontSize: '7.8pt', fontWeight: 700, letterSpacing: '0.05em', textTransform: 'uppercase' }}>
                        PERTEMUAN {activePertemuanNum}
                      </div>
                      <div style={{ fontSize: '11.5pt', fontWeight: 800, marginTop: '1px' }}>
                        {cursor || activeDurasiNum} Menit
                      </div>
                    </td>
                  </tr>
                </tbody>
              </table>

              {/* 2. Target Pertemuan & Ceklis Persiapan (2 Kolom) */}
              <table className="pm-prep" style={{ tableLayout: 'fixed' }}>
                <colgroup>
                  <col style={{ width: '50%' }} />
                  <col style={{ width: '50%' }} />
                </colgroup>
                <tbody>
                  <tr>
                    <td style={{ backgroundColor: '#F0FDF4' }}>
                      <div style={{ fontWeight: 800, color: '#166534', fontSize: '7.9pt', marginBottom: '4px', textTransform: 'uppercase' }}>
                        TARGET PERTEMUAN {activePertemuanNum}
                      </div>
                      {tpItems.length > 0 ? (
                        tpItems.map((tp, idx) => (
                          <div key={idx} style={{ marginBottom: '2.5px', textAlign: 'justify' }}>
                            &bull; {trimText(tp, 125)}
                          </div>
                        ))
                      ) : (
                        <div style={{ marginBottom: '2.5px' }}>&bull; Murid memahami dan menerapkan konsep {formData.materi || 'materi utama'}.</div>
                      )}
                      {ruangFisik && (
                        <div style={{ marginTop: '3px', color: '#14532d' }}>
                          <strong>&bull; Formasi Kelas:</strong> {trimText(ruangFisik, 105)}
                        </div>
                      )}
                    </td>
                    <td style={{ backgroundColor: '#FFFBEB' }}>
                      <div style={{ fontWeight: 800, color: '#B45309', fontSize: '7.9pt', marginBottom: '4px', textTransform: 'uppercase' }}>
                        CEKLIS PERSIAPAN SEBELUM MASUK KELAS
                      </div>
                      {prepChecks.map((chk, idx) => (
                        <div key={idx} style={{ marginBottom: '2.5px' }}>
                          &#9744; {chk}
                        </div>
                      ))}
                    </td>
                  </tr>
                </tbody>
              </table>

              {/* 3. Tabel Alur Mengajar Menit-per-Menit (4 Kolom: 4% | 10% | 57% | 29%) */}
              <table className="pm-flow" style={{ tableLayout: 'fixed' }}>
                <colgroup>
                  <col style={{ width: '4%' }} />
                  <col style={{ width: '10%' }} />
                  <col style={{ width: '57%' }} />
                  <col style={{ width: '29%' }} />
                </colgroup>
                <thead>
                  <tr>
                    <th style={{ textAlign: 'center' }}>&#10003;</th>
                    <th style={{ textAlign: 'center' }}>WAKTU</th>
                    <th style={{ textAlign: 'left' }}>LANGKAH &amp; AKSI DI KELAS</th>
                    <th style={{ textAlign: 'left' }}>PEMANTIK / KUE GURU</th>
                  </tr>
                </thead>
                <tbody>
                  {phaseGroups.map((group) => (
                    <React.Fragment key={group.header}>
                      <tr className="pm-phase">
                        <td colSpan={4}>{group.header}</td>
                      </tr>
                      {group.rows.map((r, rIdx) => (
                        <tr key={`${group.header}-${rIdx}`}>
                          <td className="pm-chk">&#9744;</td>
                          <td className="pm-time">
                            <div style={{ fontWeight: 700, color: '#1E293B', whiteSpace: 'nowrap' }}>
                              {pad2(r.start)}&rsquo;&ndash;{pad2(r.end)}&rsquo;
                            </div>
                            <div style={{ fontSize: '7.2pt', color: '#64748b' }}>({r.dur} mnt)</div>
                          </td>
                          <td>
                            <div style={{ fontWeight: 700, color: '#0f172a', marginBottom: '1.5px' }}>{r.title}</div>
                            <div style={{ color: '#334155', textAlign: 'justify' }}>{r.action}</div>
                          </td>
                          <td className={r.cue.isPemantik ? 'pm-cue-amber' : ''}>
                            <div style={{ fontWeight: 700, color: r.cue.isPemantik ? '#B45309' : '#166534', marginBottom: '1.5px' }}>
                              {r.cue.label}
                            </div>
                            <div style={{ fontStyle: r.cue.isPemantik ? 'italic' : 'normal', color: '#334155' }}>
                              {r.cue.text}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </React.Fragment>
                  ))}
                </tbody>
              </table>

              {/* 4. Catatan Lapangan & Tindak Lanjut Cepat (Menggantikan Tanda Tangan) */}
              <table className="pm-notes" style={{ tableLayout: 'fixed' }}>
                <colgroup>
                  <col style={{ width: '50%' }} />
                  <col style={{ width: '50%' }} />
                </colgroup>
                <tbody>
                  <tr>
                    <td>
                      <div style={{ fontWeight: 800, color: '#1E293B', fontSize: '7.8pt', marginBottom: '4px', textTransform: 'uppercase' }}>
                        CATATAN LAPANGAN GURU (ISI SELESAI MENGAJAR)
                      </div>
                      <div style={{ color: '#475569' }}>Ketercapaian waktu / kendala kelas:</div>
                      <div className="pm-dot-line" />
                      <div className="pm-dot-line" />
                    </td>
                    <td>
                      <div style={{ fontWeight: 800, color: '#166534', fontSize: '7.8pt', marginBottom: '4px', textTransform: 'uppercase' }}>
                        TINDAK LANJUT CEPAT (PERTEMUAN BERIKUTNYA)
                      </div>
                      <div style={{ color: '#334155', marginBottom: '4px' }}>
                        Murid perlu Remedial (<em>{remHint}</em>):
                        <div className="pm-dot-line" />
                      </div>
                      <div style={{ color: '#334155' }}>
                        Murid siap Pengayaan (<em>{pengHint}</em>):
                        <div className="pm-dot-line" />
                      </div>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          );
        })() : isRingkasan ? (() => {
          const activeP: any = safePertemuan[0] || {};
          const totalPertemuanCount = formData.pertemuan.length || safePertemuan.length || 1;
          const activeDurasi = activeP.durasi || formData.pertemuan[activePertemuanNum - 1]?.durasi || '80';
          const totalDurasiAll = getTotalDurasi(formData) || parseInt(String(activeDurasi), 10) || 80;
          const isKbc = formData.kurikulum === 'kbc';

          // Format DPL compact: "Penalaran Kritis (DPL 3), Kolaborasi (DPL 5)"
          const dplCompact = formData.dimensiProfilLulusan && formData.dimensiProfilLulusan.length > 0
            ? formData.dimensiProfilLulusan.map((kode) => {
                const found = DPL_OPTIONS.find((d) => d.kode === kode);
                return found ? `${found.nama} (${kode})` : kode;
              }).join(', ')
            : (formData.profilLulusan && formData.profilLulusan.length > 0 ? formData.profilLulusan.join(', ') : '-');

          const metodeCompact = metode_pembelajaran_data && (Array.isArray(metode_pembelajaran_data) ? metode_pembelajaran_data.length > 0 : Boolean(metode_pembelajaran_data))
            ? (Array.isArray(metode_pembelajaran_data) ? metode_pembelajaran_data.join(', ') : String(metode_pembelajaran_data))
            : '-';

          // Condense TP lines into compact numbered paragraph: "(1) ...; (2) ...; dst."
          const rawTpText = String(formData.tujuanPembelajaran || generatedSteps?.tujuan_pembelajaran || '').trim();
          const tpLines = rawTpText
            .split(/\r?\n/)
            .map((l) => l.replace(/^\s*(?:TP\s*\d+[\s.:;-]*|\d+[.)]\s*|[-•*]\s*)/i, '').trim())
            .filter(Boolean);
          const tpCompactText = tpLines.length > 1
            ? tpLines.map((line, i) => `(${i + 1}) ${line.replace(/[.;]+$/, '')}`).join('; ') + '.'
            : (tpLines[0] || '-');
          const tpLabelCount = tpLines.length > 1 ? `Tujuan (TP1–TP${tpLines.length})` : 'Tujuan Pembelajaran';

          const trimSentence = (text: string, maxLen = 140): string => {
            const clean = String(text || '').replace(/\s+/g, ' ').replace(/\*\*/g, '').trim();
            if (!clean) return '';
            if (clean.length <= maxLen) return clean;
            return clean.slice(0, maxLen - 1).replace(/[,;:\s]+$/, '') + '…';
          };

          const shortDurasi = (d?: string): string => {
            if (!d) return '';
            const m = String(d).match(/\d+/);
            return m ? ` (${m[0]}')` : ` (${d})`;
          };

          const normalizePrinsipLabel = (raw?: string): string[] => {
            if (!raw) return [];
            const out: string[] = [];
            if (/mindful|kesadaran|berkesadaran/i.test(raw)) out.push('Mindful');
            if (/meaningful|bermakna/i.test(raw)) out.push('Meaningful');
            if (/joyful|menggembirakan/i.test(raw)) out.push('Joyful');
            if (out.length === 0 && raw.trim()) out.push(raw.trim());
            return out;
          };

          const collectPrinsip = (items: any[], fallback?: string): string => {
            const set = new Set<string>();
            normalizePrinsipLabel(fallback).forEach((p) => set.add(p));
            items.forEach((it) => {
              normalizePrinsipLabel(it?.prinsip).forEach((p) => set.add(p));
            });
            return set.size > 0 ? Array.from(set).join(', ') : 'Mindful, Meaningful';
          };

          const buildConcreteBullets = (kegiatanList: any[]): Array<{ title: string; dur: string; desc: string }> => {
            return (kegiatanList || []).slice(0, 4).map((k: any) => {
              const title = k.sintaks || k.kegiatan || 'Kegiatan';
              const subs = Array.isArray(k.sub_kegiatan) ? k.sub_kegiatan : [];
              const parts: string[] = [];
              let pemantik = '';

              if (subs.length > 0) {
                subs.slice(0, 2).forEach((sub: any) => {
                  const acts = Array.isArray(sub.aktivitas) && sub.aktivitas.length > 0
                    ? sub.aktivitas
                    : [...(sub.aktivitas_guru || []), ...(sub.aktivitas_siswa || [])];
                  if (acts.length > 0) {
                    parts.push(trimSentence(acts[0], 95));
                  } else if (sub.judul) {
                    parts.push(trimSentence(sub.judul, 80));
                  }
                  if (!pemantik && Array.isArray(sub.pertanyaan_pemantik) && sub.pertanyaan_pemantik[0]) {
                    pemantik = trimSentence(sub.pertanyaan_pemantik[0], 85);
                  }
                });
              } else if (typeof k.deskripsi === 'string') {
                parts.push(trimSentence(k.deskripsi, 110));
              }

              const combined = parts.join(' ');
              const desc = pemantik
                ? `${combined}${combined && !/[.?!]$/.test(combined) ? '.' : ''} Pemantik: "${pemantik.replace(/^"|"$/g, '')}"`
                : (combined || `Pelaksanaan tahap ${title.toLowerCase()} terkait ${formData.materi || 'materi utama'}.`);
              return { title, dur: shortDurasi(k.durasi), desc };
            });
          };

          // Build rows for Table II (Pendahuluan, Inti phases, Penutup)
          const stepRows: Array<{ stage: string; durasi: string; isInti: boolean; bullets: Array<{ title: string; dur: string; desc: string }>; prinsip: string }> = [];

          // 1. Pendahuluan
          const awalTahap = activeP.tahap_awal;
          const awalKeg = Array.isArray(awalTahap?.kegiatan) ? awalTahap.kegiatan : [];
          stepRows.push({
            stage: 'Pendahuluan',
            durasi: awalTahap?.durasi || '15 menit',
            isInti: false,
            bullets: awalKeg.length > 0
              ? buildConcreteBullets(awalKeg)
              : [{ title: 'Orientasi & Apersepsi', dur: '', desc: `Salam, doa, penyampaian tujuan pembelajaran, serta apersepsi kontekstual terkait ${formData.materi || 'materi'}.` }],
            prinsip: collectPrinsip(awalKeg, awalTahap?.prinsip),
          });

          // 2. Inti (3-phase MEMAHAMI / MENGAPLIKASI / MEREFLEKSI or flat)
          const intiTahap = activeP.tahap_inti;
          if (intiTahap && hasFaseInti(intiTahap)) {
            intiTahap.fase_pembelajaran!.forEach((fase) => {
              const niceName = fase.nama === 'MEMAHAMI' ? 'Memahami'
                : fase.nama === 'MENGAPLIKASI' ? 'Mengaplikasi'
                : fase.nama === 'MEREFLEKSI' ? 'Merefleksi'
                : fase.nama;
              stepRows.push({
                stage: `Inti — ${niceName}`,
                durasi: fase.durasi || '',
                isInti: true,
                bullets: buildConcreteBullets(fase.sintaks || []),
                prinsip: collectPrinsip(fase.sintaks || [], fase.prinsip),
              });
            });
          } else {
            const intiKeg = Array.isArray(intiTahap?.kegiatan) ? intiTahap.kegiatan : [];
            stepRows.push({
              stage: 'Kegiatan Inti',
              durasi: intiTahap?.durasi || '',
              isInti: true,
              bullets: intiKeg.length > 0
                ? buildConcreteBullets(intiKeg)
                : [{ title: formData.modelPembelajaran || 'Eksplorasi & Praktik', dur: '', desc: trimSentence(pemahaman_bermakna || `Eksplorasi konsep, diskusi kelompok, dan pengerjaan LKPD materi ${formData.materi || 'utama'}.`, 160) }],
              prinsip: collectPrinsip(intiKeg, intiTahap?.prinsip),
            });
          }

          // 3. Penutup
          const penutupTahap = activeP.tahap_penutup;
          const penutupKeg = Array.isArray(penutupTahap?.kegiatan) ? penutupTahap.kegiatan : [];
          stepRows.push({
            stage: 'Penutup',
            durasi: penutupTahap?.durasi || '10 menit',
            isInti: false,
            bullets: penutupKeg.length > 0
              ? buildConcreteBullets(penutupKeg)
              : [{ title: 'Refleksi & Penutup', dur: '', desc: 'Menyusun kesimpulan bersama, refleksi singkat pengalaman belajar, apresiasi, dan doa penutup.' }],
            prinsip: collectPrinsip(penutupKeg, penutupTahap?.prinsip),
          });

          // Build concrete Section III summaries from asesmenData, lkpdData, tindakLanjutData, materiData
          const aData = asesmenData as any;
          const diagSummary = aData?.asesmen_awal?.items?.length > 0
            ? trimSentence(`Pertanyaan awal & cek kesiapan belajar (${aData.asesmen_awal.items.length} indikator): ${aData.asesmen_awal.items[0]?.pertanyaan || aData.asesmen_awal.items[0]?.indikator || ''}`, 155)
            : `Pertanyaan pemantik lisan & cek kesiapan belajar murid terkait ${formData.materi || 'materi'}.`;

          const lkpdTitle = (lkpdData as any)?.judul_lkpd || (lkpdData as any)?.aktivitas_utama?.[0]?.judul;
          const formSummary = aData?.asesmen_proses?.rubrik?.length > 0
            ? trimSentence(`Observasi diskusi${lkpdTitle ? `, pengerjaan LKPD (${lkpdTitle})` : ''}, rubrik kinerja (${aData.asesmen_proses.rubrik.map((r: any) => r.aspek || r.kriteria).filter(Boolean).slice(0, 3).join(', ')}), serta penilaian diri/sejawat.`, 165)
            : `Observasi diskusi kelompok${lkpdTitle ? `, analisis LKPD (${trimSentence(lkpdTitle, 50)})` : ', lembar kerja murid'}, dan umpan balik formatif selama proses belajar.`;

          const sumCount = aData?.asesmen_akhir?.soal?.length || (bankSoalData as any)?.daftar_soal?.length || 0;
          const sumSummary = sumCount > 0
            ? trimSentence(`Evaluasi tertulis ${sumCount} butir soal mengenai ${formData.materi || 'materi pokok'}${aData?.asesmen_akhir?.soal?.[0]?.pertanyaan ? ` (mis. ${trimSentence(aData.asesmen_akhir.soal[0].pertanyaan, 70)})` : ''}.`, 165)
            : `Tes/penugasan akhir untuk mengukur ketercapaian TP pada materi ${formData.materi || 'pokok'} sesuai rubrik penilaian.`;

          const remSummary = tindakLanjutData?.remedial
            ? trimSentence(tindakLanjutData.remedial, 165)
            : `Bimbingan kelompok kecil terarah dengan contoh visual/bertahap serta latihan terbimbing untuk murid yang belum tuntas.`;

          const pengSummary = tindakLanjutData?.pengayaan
            ? trimSentence(tindakLanjutData.pengayaan, 165)
            : `Tantangan analisis mandiri / proyek mini penerapan ${formData.materi || 'materi'} dalam konteks nyata bagi murid cepat paham.`;

          const mediaList = [
            (materiData as any)?.judul_materi ? `Bahan Ajar "${trimSentence((materiData as any).judul_materi, 45)}"` : `Bahan Ajar ${formData.materi || formData.mataPelajaran}`,
            'LKPD',
            `Buku Siswa ${formData.mataPelajaran} ${formattedKelasLabel}`,
            ...(pemanfaatanDigitalItems.slice(0, 1).map((d) => trimSentence(d.value, 55))),
          ].filter(Boolean).join(', ');

          const r1Font = 'Calibri, Arial, sans-serif';
          const r1MetaLblStyle: React.CSSProperties = {
            border: '1px solid #cbd5e1',
            backgroundColor: '#F8FAFC',
            fontWeight: 700,
            color: '#1B365D',
            padding: '3px 6px',
            verticalAlign: 'top',
            fontFamily: r1Font,
            fontSize: '8pt',
            lineHeight: 1.28,
          };
          const r1MetaValStyle: React.CSSProperties = {
            border: '1px solid #cbd5e1',
            backgroundColor: '#ffffff',
            color: '#1e293b',
            padding: '3px 6px',
            verticalAlign: 'top',
            fontFamily: r1Font,
            fontSize: '8pt',
            lineHeight: 1.28,
          };
          const r1SecBarTdStyle: React.CSSProperties = {
            backgroundColor: '#F0FDFA',
            borderTop: 'none',
            borderRight: 'none',
            borderBottom: 'none',
            borderLeft: '4px solid #0F766E',
            padding: '3px 7px',
            fontFamily: r1Font,
            fontSize: '8.2pt',
            fontWeight: 800,
            color: '#1B365D',
            textTransform: 'uppercase',
            letterSpacing: '0.02em',
            lineHeight: 1.25,
          };
          const r1StepThStyle: React.CSSProperties = {
            backgroundColor: '#1B365D',
            color: '#ffffff',
            border: '1px solid #1B365D',
            padding: '4px 6px',
            fontFamily: r1Font,
            fontSize: '7.7pt',
            fontWeight: 700,
            textTransform: 'uppercase',
            letterSpacing: '0.02em',
            lineHeight: 1.25,
          };

          return (
            <div style={{ fontFamily: r1Font, fontSize: '8.2pt', lineHeight: 1.3, color: '#1e293b' }}>
              {/* 1. Hero Header Banner (2 Kolom) */}
              <table
                className="r1-hero"
                cellSpacing={0}
                cellPadding={0}
                style={{
                  width: '100%',
                  borderCollapse: 'collapse',
                  borderTop: '2.5px solid #0F766E',
                  borderBottom: '2px solid #1B365D',
                  borderLeft: 'none',
                  borderRight: 'none',
                  marginBottom: '7px',
                }}
              >
                <tbody>
                  <tr>
                    <td style={{ width: '80%', border: 'none', backgroundColor: '#ffffff', padding: '7px 10px 7px 0', verticalAlign: 'middle', fontFamily: r1Font }}>
                      <div style={{ fontSize: '7.5pt', fontWeight: 800, color: '#0F766E', letterSpacing: '0.04em', textTransform: 'uppercase', marginBottom: '2px', fontFamily: r1Font }}>
                        RPP RINGKAS 1 HALAMAN &bull; PERTEMUAN {activePertemuanNum} DARI {totalPertemuanCount}
                      </div>
                      <h1 style={{ fontSize: '13.5pt', fontWeight: 800, color: '#1B365D', margin: 0, textTransform: 'uppercase', lineHeight: 1.15, fontFamily: r1Font }}>
                        MODUL AJAR: {formData.mataPelajaran.toUpperCase()}
                      </h1>
                      <div style={{ fontStyle: 'italic', fontSize: '8.1pt', color: '#475569', marginTop: '2px', fontFamily: r1Font }}>
                        Materi: {formData.materi || formData.subMateri || '-'} &nbsp;|&nbsp; {formattedKelasLabel} / Fase {formData.fase || '-'} &nbsp;|&nbsp; Alokasi: {activeDurasi} Menit (Total {totalPertemuanCount} Pertemuan / {totalDurasiAll} Menit)
                      </div>
                    </td>
                    <td style={{ width: '20%', border: 'none', backgroundColor: '#1B365D', color: '#ffffff', textAlign: 'center', verticalAlign: 'middle', padding: '7px 6px', fontFamily: r1Font }}>
                      <div style={{ fontSize: '8.1pt', fontWeight: 800, letterSpacing: '0.04em', lineHeight: 1.25, color: '#ffffff', fontFamily: r1Font }}>
                        {isKbc ? 'KBC KEMENAG' : 'KURIKULUM MERDEKA'}
                      </div>
                      <div style={{ fontSize: '7.2pt', fontStyle: 'italic', color: '#99F6E4', marginTop: '2px', fontFamily: r1Font }}>
                        {isKbc ? 'Berbasis Cinta' : 'Deep Learning'}
                      </div>
                    </td>
                  </tr>
                </tbody>
              </table>

              {/* 2. Grid Identitas & Desain Pembelajaran (4 Kolom Compact) */}
              <table
                className="r1-meta"
                cellSpacing={0}
                cellPadding={0}
                style={{
                  width: '100%',
                  borderCollapse: 'collapse',
                  tableLayout: 'fixed',
                  border: '1px solid #cbd5e1',
                  marginBottom: '7px',
                  fontFamily: r1Font,
                  fontSize: '8pt',
                }}
              >
                <colgroup>
                  <col style={{ width: '13%' }} />
                  <col style={{ width: '28%' }} />
                  <col style={{ width: '15%' }} />
                  <col style={{ width: '44%' }} />
                </colgroup>
                <tbody>
                  <tr>
                    <td className="r1-lbl" style={{ ...r1MetaLblStyle, width: '13%' }}>Penyusun</td>
                    <td style={{ ...r1MetaValStyle, width: '28%' }}>: {formData.namaPenyusun || '-'}</td>
                    <td className="r1-lbl" style={{ ...r1MetaLblStyle, width: '15%' }}>Model</td>
                    <td style={{ ...r1MetaValStyle, width: '44%' }}>: {formData.modelPembelajaran || '-'}</td>
                  </tr>
                  <tr>
                    <td className="r1-lbl" style={r1MetaLblStyle}>Sekolah</td>
                    <td style={r1MetaValStyle}>: {formData.sekolah || '-'}</td>
                    <td className="r1-lbl" style={r1MetaLblStyle}>Metode</td>
                    <td style={r1MetaValStyle}>: {metodeCompact}</td>
                  </tr>
                  <tr>
                    <td className="r1-lbl" style={r1MetaLblStyle}>Semester</td>
                    <td style={r1MetaValStyle}>: {formData.semester || '-'}</td>
                    <td className="r1-lbl" style={r1MetaLblStyle}>Profil Lulusan</td>
                    <td style={r1MetaValStyle}>: {dplCompact}</td>
                  </tr>
                </tbody>
              </table>

              {/* 3. I. Tujuan Pembelajaran & Pemahaman Bermakna */}
              <table
                className="r1-sec-bar"
                cellSpacing={0}
                cellPadding={0}
                style={{ width: '100%', borderCollapse: 'collapse', border: 'none', marginTop: '6px', marginBottom: '4px' }}
              >
                <tbody>
                  <tr>
                    <td style={r1SecBarTdStyle}>
                      I. TUJUAN PEMBELAJARAN &amp; PEMAHAMAN BERMAKNA
                    </td>
                  </tr>
                </tbody>
              </table>
              <table
                className="r1-tp-card"
                cellSpacing={0}
                cellPadding={0}
                style={{ width: '100%', borderCollapse: 'collapse', border: '1px solid #e2e8f0', marginBottom: '7px' }}
              >
                <tbody>
                  <tr>
                    <td
                      style={{
                        borderTop: '1px solid #e2e8f0',
                        borderRight: '1px solid #e2e8f0',
                        borderBottom: '1px solid #e2e8f0',
                        borderLeft: '3.5px solid #1B365D',
                        backgroundColor: '#ffffff',
                        padding: '5px 8px',
                        fontFamily: r1Font,
                        fontSize: '8pt',
                        lineHeight: 1.3,
                        color: '#1e293b',
                      }}
                    >
                      <div style={{ marginBottom: pemahaman_bermakna ? '4px' : 0, textAlign: 'justify', fontFamily: r1Font }}>
                        <strong style={{ color: '#1B365D' }}>{tpLabelCount}:</strong> {tpCompactText}
                      </div>
                      {pemahaman_bermakna && (
                        <div style={{ fontStyle: 'italic', color: '#334155', textAlign: 'justify', fontFamily: r1Font }}>
                          <strong style={{ color: '#0F766E', fontStyle: 'normal' }}>Pemahaman Bermakna:</strong> {trimSentence(pemahaman_bermakna, 220)}
                        </div>
                      )}
                    </td>
                  </tr>
                </tbody>
              </table>

              {/* 4. II. Langkah Pembelajaran — Pertemuan Aktif (17% | 70% | 13%) */}
              <table
                className="r1-sec-bar"
                cellSpacing={0}
                cellPadding={0}
                style={{ width: '100%', borderCollapse: 'collapse', border: 'none', marginTop: '6px', marginBottom: '4px' }}
              >
                <tbody>
                  <tr>
                    <td style={r1SecBarTdStyle}>
                      II. LANGKAH PEMBELAJARAN &mdash; PERTEMUAN {activePertemuanNum} ({activeDurasi} MENIT)
                    </td>
                  </tr>
                </tbody>
              </table>
              <table
                className="r1-steps"
                cellSpacing={0}
                cellPadding={0}
                style={{
                  width: '100%',
                  borderCollapse: 'collapse',
                  tableLayout: 'fixed',
                  border: '1px solid #cbd5e1',
                  marginBottom: '7px',
                  fontFamily: r1Font,
                  fontSize: '7.9pt',
                }}
              >
                <colgroup>
                  <col style={{ width: '17%' }} />
                  <col style={{ width: '70%' }} />
                  <col style={{ width: '13%' }} />
                </colgroup>
                <thead>
                  <tr>
                    <th style={{ ...r1StepThStyle, width: '17%', textAlign: 'left' }}>TAHAP &amp; DURASI</th>
                    <th style={{ ...r1StepThStyle, width: '70%', textAlign: 'left' }}>
                      AKTIVITAS INTI GURU &amp; MURID{formData.modelPembelajaran ? ` (MODEL: ${formData.modelPembelajaran.toUpperCase()})` : ''}
                    </th>
                    <th style={{ ...r1StepThStyle, width: '13%', textAlign: 'center' }}>PRINSIP</th>
                  </tr>
                </thead>
                <tbody>
                  {stepRows.map((row) => (
                    <tr key={row.stage}>
                      <td
                        className={row.isInti ? 'r1-stage-inti' : 'r1-stage-pend'}
                        style={{
                          width: '17%',
                          border: '1px solid #cbd5e1',
                          backgroundColor: row.isInti ? '#F0FDFA' : '#F8FAFC',
                          color: row.isInti ? '#0F766E' : '#1B365D',
                          padding: '4px 6px',
                          verticalAlign: 'top',
                          fontFamily: r1Font,
                          fontSize: '7.9pt',
                          lineHeight: 1.28,
                        }}
                      >
                        <div style={{ fontWeight: 700, color: row.isInti ? '#0F766E' : '#1B365D', fontFamily: r1Font }}>{row.stage}</div>
                        {row.durasi && <div style={{ fontSize: '7.5pt', color: '#475569', fontFamily: r1Font }}>({row.durasi})</div>}
                      </td>
                      <td
                        style={{
                          width: '70%',
                          border: '1px solid #cbd5e1',
                          backgroundColor: '#ffffff',
                          color: '#1e293b',
                          padding: '4px 6px',
                          verticalAlign: 'top',
                          fontFamily: r1Font,
                          fontSize: '7.9pt',
                          lineHeight: 1.28,
                        }}
                      >
                        {row.bullets.map((b, bIdx) => (
                          <div key={bIdx} style={{ marginBottom: bIdx < row.bullets.length - 1 ? '3px' : 0, textAlign: 'justify', fontFamily: r1Font }}>
                            <strong style={{ color: row.isInti ? '#0F766E' : '#1B365D' }}>&bull; {b.title}{b.dur}:</strong> {b.desc}
                          </div>
                        ))}
                      </td>
                      <td
                        className="r1-prinsip"
                        style={{
                          width: '13%',
                          border: '1px solid #cbd5e1',
                          backgroundColor: '#ffffff',
                          color: '#0F766E',
                          fontStyle: 'italic',
                          fontWeight: 600,
                          textAlign: 'center',
                          verticalAlign: 'middle',
                          padding: '4px 5px',
                          fontFamily: r1Font,
                          fontSize: '7.6pt',
                          lineHeight: 1.25,
                        }}
                      >
                        {row.prinsip}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {/* 5. III. Asesmen Pembelajaran & Tindak Lanjut (Grid 2 Kolom) */}
              <table
                className="r1-sec-bar"
                cellSpacing={0}
                cellPadding={0}
                style={{ width: '100%', borderCollapse: 'collapse', border: 'none', marginTop: '6px', marginBottom: '4px' }}
              >
                <tbody>
                  <tr>
                    <td style={r1SecBarTdStyle}>
                      III. ASESMEN PEMBELAJARAN &amp; TINDAK LANJUT
                    </td>
                  </tr>
                </tbody>
              </table>
              <table
                className="r1-assess"
                cellSpacing={0}
                cellPadding={0}
                style={{
                  width: '100%',
                  borderCollapse: 'collapse',
                  tableLayout: 'fixed',
                  border: '1px solid #cbd5e1',
                  marginBottom: '7px',
                  fontFamily: r1Font,
                  fontSize: '7.9pt',
                }}
              >
                <colgroup>
                  <col style={{ width: '50%' }} />
                  <col style={{ width: '50%' }} />
                </colgroup>
                <tbody>
                  <tr>
                    <td style={{ width: '50%', border: '1px solid #cbd5e1', backgroundColor: '#ffffff', padding: '5px 7px', verticalAlign: 'top', fontFamily: r1Font, fontSize: '7.9pt', lineHeight: 1.28, color: '#1e293b' }}>
                      <div style={{ fontWeight: 800, color: '#1B365D', fontSize: '7.8pt', marginBottom: '4px', textTransform: 'uppercase', fontFamily: r1Font }}>
                        ASESMEN (DIAGNOSTIK &bull; FORMATIF &bull; SUMATIF)
                      </div>
                      <div style={{ marginBottom: '3px', textAlign: 'justify', fontFamily: r1Font }}>
                        <strong>&bull; Diagnostik (Awal):</strong> {diagSummary}
                      </div>
                      <div style={{ marginBottom: '3px', textAlign: 'justify', fontFamily: r1Font }}>
                        <strong>&bull; Formatif (Proses):</strong> {formSummary}
                      </div>
                      <div style={{ textAlign: 'justify', fontFamily: r1Font }}>
                        <strong>&bull; Sumatif (Akhir):</strong> {sumSummary}
                      </div>
                    </td>
                    <td style={{ width: '50%', border: '1px solid #cbd5e1', backgroundColor: '#FFFBEB', padding: '5px 7px', verticalAlign: 'top', fontFamily: r1Font, fontSize: '7.9pt', lineHeight: 1.28, color: '#1e293b' }}>
                      <div style={{ fontWeight: 800, color: '#B45309', fontSize: '7.8pt', marginBottom: '4px', textTransform: 'uppercase', fontFamily: r1Font }}>
                        TINDAK LANJUT &amp; MEDIA BELAJAR
                      </div>
                      <div style={{ marginBottom: '3px', textAlign: 'justify', fontFamily: r1Font }}>
                        <strong>&bull; Remedial:</strong> {remSummary}
                      </div>
                      <div style={{ marginBottom: '3px', textAlign: 'justify', fontFamily: r1Font }}>
                        <strong>&bull; Pengayaan:</strong> {pengSummary}
                      </div>
                      <div style={{ textAlign: 'justify', fontFamily: r1Font }}>
                        <strong>&bull; Media &amp; Sumber:</strong> {mediaList}.
                      </div>
                    </td>
                  </tr>
                </tbody>
              </table>

              {/* 6. Blok Pengesahan (2 Kolom Compact, break-inside: avoid) */}
              {isModulComplete && (
                <table
                  className="r1-sig borderless-layout sig-block"
                  cellSpacing={0}
                  cellPadding={0}
                  style={{ width: '100%', borderCollapse: 'collapse', border: 'none', marginTop: '6px', fontFamily: r1Font, fontSize: '8pt', lineHeight: 1.25 }}
                >
                  <tbody>
                    <tr>
                      <td style={{ width: '50%', border: 'none', padding: '2px 6px', textAlign: 'center', verticalAlign: 'top', fontFamily: r1Font, fontSize: '8pt', lineHeight: 1.25 }}>
                        Mengetahui,<br />
                        <strong>Kepala Sekolah</strong>
                        <br /><br /><br />
                        <strong style={{ textDecoration: 'underline' }}>{formData.kepalaSekolah || '...........................'}</strong><br />
                        <span style={{ fontSize: '7.7pt', color: '#475569' }}>NIP. {formData.nipKepalaSekolah || '-'}</span>
                      </td>
                      <td style={{ width: '50%', border: 'none', padding: '2px 6px', textAlign: 'center', verticalAlign: 'top', fontFamily: r1Font, fontSize: '8pt', lineHeight: 1.25 }}>
                        &nbsp;<br />
                        <strong>Guru Mata Pelajaran</strong>
                        <br /><br /><br />
                        <strong style={{ textDecoration: 'underline' }}>{formData.namaPenyusun || '...........................'}</strong><br />
                        <span style={{ fontSize: '7.7pt', color: '#475569' }}>NIP. {formData.nipPenyusun || '-'}</span>
                      </td>
                    </tr>
                  </tbody>
                </table>
              )}
            </div>
          );
        })() : (
        <>
        {/* Header: Letterhead OR Theme-Specific Hero Banner */}
        {isLetterheadEnabled && letterheadUrl ? (
          <div
            style={{
              marginBottom: '20px',
              borderBottom: isFormalKm ? '4px double #1B365D' : isModernEditorial ? '2.5px solid #0F766E' : '3px solid black',
              paddingBottom: '10px',
            }}
          >
            <img
              src={letterheadUrl}
              alt="Kop Sekolah"
              style={{
                width: '100%',
                maxHeight: '150px',
                objectFit: 'contain',
              }}
            />
          </div>
        ) : isModernEditorial ? (
          <div style={{ marginBottom: '20px', borderBottom: '2.5px solid #0F766E', paddingBottom: '12px', textAlign: 'left' }}>
            <div style={{ fontSize: '9.5pt', fontWeight: 700, color: '#0F766E', marginBottom: '4px' }}>
              Pertemuan {activePertemuanNum} &mdash; Modul Ajar
            </div>
            <h1 style={{ fontSize: '18pt', fontWeight: 800, margin: 0, color: '#0f172a', textTransform: 'uppercase', letterSpacing: '0.01em' }}>
              MODUL AJAR: {formData.mataPelajaran.toUpperCase()}
            </h1>
            <p style={{ fontStyle: 'italic', color: '#475569', marginTop: '4px', marginBottom: 0, fontSize: '10.5pt' }}>
              Materi: {formData.materi || formData.subMateri || '-'} &mdash; {formattedKelasLabel}
            </p>
          </div>
        ) : isFormalKm ? (
          <div style={{ marginBottom: '20px', borderBottom: '4px double #1B365D', paddingBottom: '12px' }}>
            <div style={{ textAlign: 'right', fontSize: '9.5pt', fontWeight: 700, color: '#1B365D', marginBottom: '4px' }}>
              Pertemuan {activePertemuanNum} &mdash; Modul
            </div>
            <h1 style={{ textAlign: 'center', fontSize: '16pt', fontWeight: 'bold', margin: 0, color: '#1B365D', textTransform: 'uppercase' }}>
              MODUL AJAR: {formData.mataPelajaran.toUpperCase()}
            </h1>
            <p style={{ textAlign: 'center', fontStyle: 'italic', color: '#334155', marginTop: '4px', marginBottom: 0 }}>
              Materi: {formData.materi || formData.subMateri || '-'} &mdash; {formattedKelasLabel}
            </p>
          </div>
        ) : isDualMode ? (
          <table className="dm-banner-table" style={{ width: '100%', borderCollapse: 'collapse', marginBottom: '18px', border: 'none' }}>
            <tbody>
              <tr>
                <td style={{ border: 'none', borderLeft: '5px solid #166534', backgroundColor: '#F0FDF4', padding: '12px 14px', width: '80%', verticalAlign: 'middle' }}>
                  <div style={{ fontSize: '9pt', fontWeight: 700, color: '#166534', marginBottom: '2px' }}>
                    PANDUAN GURU &bull; Pertemuan {activePertemuanNum} &mdash; Modul
                  </div>
                  <h1 style={{ fontSize: '15pt', fontWeight: 800, margin: 0, color: '#0f172a', textTransform: 'uppercase' }}>
                    MODUL AJAR: {formData.mataPelajaran.toUpperCase()}
                  </h1>
                  <div style={{ fontStyle: 'italic', fontSize: '10pt', color: '#334155', marginTop: '3px' }}>
                    Materi: {formData.materi || formData.subMateri || '-'} &mdash; {formattedKelasLabel}
                  </div>
                </td>
                <td style={{ border: 'none', backgroundColor: '#1E293B', color: '#ffffff', textAlign: 'center', verticalAlign: 'middle', width: '20%', padding: '10px', fontWeight: 800, fontSize: '10pt', letterSpacing: '0.06em' }}>
                  MODE<br />GURU
                </td>
              </tr>
            </tbody>
          </table>
        ) : (
          <div
            style={{
              textAlign: 'center',
              marginBottom: '20px',
              borderBottom: '3px solid black',
              paddingBottom: '10px',
            }}
          >
            <h1 style={{ fontSize: '16pt', fontWeight: 'bold', margin: 0, textTransform: 'uppercase' }}>
              MODUL AJAR: {formData.mataPelajaran.toUpperCase()}
            </h1>
            <p className="italic">
              Materi: {formData.materi || formData.subMateri || '-'} &mdash; {formattedKelasLabel}
            </p>
          </div>
        )}

                
        {isPanduan && (
          <div style={{ marginBottom: '24px' }}>
             <div style={{ display: 'flex', justifyContent: 'space-between', border: '1.5px solid black', padding: '12px', borderRadius: '4px', backgroundColor: '#fef9c3', breakInside: 'avoid' }}>
                <div style={{ flex: 1 }}>
                   <div style={{ fontWeight: 'bold', fontSize: '12pt', marginBottom: '6px', color: '#854d0e' }}>📋 PANDUAN MENGAJAR (QUICK GUIDE)</div>
                   <div style={{ fontSize: '10.5pt' }}>
                     <div style={{ marginBottom: '4px' }}><strong>Guru:</strong> {formData.namaPenyusun}</div>
                     <div style={{ marginBottom: '4px' }}><strong>Materi:</strong> {formData.materi}</div>
                     <div><strong>Waktu:</strong> {formData.pertemuan.length} Pertemuan ({getTotalDurasi(formData)} Menit)</div>
                   </div>
                </div>
                <div style={{ flex: 1, borderLeft: '1.5px solid black', paddingLeft: '16px', fontSize: '10pt' }}>
                   <strong style={{ color: '#854d0e' }}>Ceklist Persiapan:</strong>
                   <ul style={{ margin: '4px 0 0 0', paddingLeft: '20px', listStyleType: 'none', marginLeft: '-16px' }}>
                      <li style={{ marginBottom: '4px' }}>[ &nbsp; ] Pahami sintaks dan langkah kegiatan</li>
                      <li style={{ marginBottom: '4px' }}>[ &nbsp; ] Siapkan & gandakan LKPD</li>
                      <li style={{ marginBottom: '4px' }}>[ &nbsp; ] Cek kesiapan alat/media/proyektor</li>
                      <li>[ &nbsp; ] Siapkan rubrik asesmen</li>
                   </ul>
                </div>
             </div>
          </div>
        )}

{/* Identifikasi Display Logic */}
        {!isPanduan && isRingkasan && (
          <div style={{ marginBottom: '16px', fontSize: '10pt', lineHeight: 1.5 }}>
            <h3 style={{ fontSize: '11pt', fontWeight: 'bold', borderBottom: '1.5px solid black', paddingBottom: '4px', marginBottom: '8px' }}>
              I. IDENTITAS MODUL
            </h3>
            <table className="borderless-layout" style={{ width: '100%', borderCollapse: 'collapse', border: 'none', marginBottom: '12px', tableLayout: 'fixed' }}>
              <colgroup>
                <col style={{ width: '18%' }} />
                <col style={{ width: '32%' }} />
                <col style={{ width: '18%' }} />
                <col style={{ width: '32%' }} />
              </colgroup>
              <tbody>
                <tr style={{ border: 'none' }}>
                  <td style={{ border: 'none', padding: '2px 4px', fontWeight: 700 }}>Penyusun</td>
                  <td style={{ border: 'none', padding: '2px 4px' }}>: {formData.namaPenyusun || '-'}</td>
                  <td style={{ border: 'none', padding: '2px 4px', fontWeight: 700 }}>Kelas / Fase</td>
                  <td style={{ border: 'none', padding: '2px 4px' }}>: {formData.kelas || '-'} / {formData.fase || '-'}</td>
                </tr>
                <tr style={{ border: 'none' }}>
                  <td style={{ border: 'none', padding: '2px 4px', fontWeight: 700 }}>Sekolah</td>
                  <td style={{ border: 'none', padding: '2px 4px' }}>: {formData.sekolah || '-'}</td>
                  <td style={{ border: 'none', padding: '2px 4px', fontWeight: 700 }}>Semester</td>
                  <td style={{ border: 'none', padding: '2px 4px' }}>: {formData.semester || '-'}</td>
                </tr>
                <tr style={{ border: 'none' }}>
                  <td style={{ border: 'none', padding: '2px 4px', fontWeight: 700 }}>Mata Pelajaran</td>
                  <td style={{ border: 'none', padding: '2px 4px' }}>: {formData.mataPelajaran || '-'}</td>
                  <td style={{ border: 'none', padding: '2px 4px', fontWeight: 700 }}>Alokasi Waktu</td>
                  <td style={{ border: 'none', padding: '2px 4px' }}>: {formData.pertemuan.length} Pertemuan ({getTotalDurasi(formData)} Menit)</td>
                </tr>
                <tr style={{ border: 'none' }}>
                  <td style={{ border: 'none', padding: '2px 4px', fontWeight: 700 }}>Materi Pokok</td>
                  <td style={{ border: 'none', padding: '2px 4px' }}>: {formData.materi || '-'}{formData.subMateri ? ` — ${formData.subMateri}` : ''}</td>
                  <td style={{ border: 'none', padding: '2px 4px', fontWeight: 700 }}>Model Belajar</td>
                  <td style={{ border: 'none', padding: '2px 4px' }}>: {formData.modelPembelajaran || '-'}</td>
                </tr>
              </tbody>
            </table>

            <h3 style={{ fontSize: '11pt', fontWeight: 'bold', borderBottom: '1.5px solid black', paddingBottom: '4px', marginBottom: '6px' }}>
              II. TUJUAN PEMBELAJARAN
            </h3>
            <div style={{ paddingLeft: '6px', marginBottom: '12px', textAlign: 'justify' }}>
              {formatRichText(formData.tujuanPembelajaran || generatedSteps?.tujuan_pembelajaran || '-') || '-'}
            </div>
          </div>
        )}

        {!isPanduan && (isPerPertemuan || isModular) && (
          <div style={{ marginBottom: '20px', fontSize: '10.5pt', lineHeight: 1.55 }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', border: '1px solid #1e293b', marginBottom: '18px', fontSize: '10.5pt', tableLayout: 'fixed' }}>
              <colgroup>
                <col style={{ width: '28%' }} />
                <col style={{ width: '72%' }} />
              </colgroup>
              <tbody>
                <tr style={{ backgroundColor: '#f1f5f9' }}>
                  <td colSpan={2} style={{ border: '1px solid #1e293b', padding: '7px 10px', fontWeight: 'bold', fontSize: '11.5pt' }}>I. IDENTIFIKASI DASAR</td>
                </tr>
                <tr>
                  <td style={{ border: '1px solid #cbd5e1', padding: '6px 10px', verticalAlign: 'top', fontWeight: 'bold', backgroundColor: '#f8fafc' }}>Penyusun &amp; Sekolah</td>
                  <td style={{ border: '1px solid #cbd5e1', padding: '6px 10px', verticalAlign: 'top' }}>
                    {[formData.namaPenyusun, formData.sekolah].filter(Boolean).join(' — ') || '-'}
                  </td>
                </tr>
                <tr>
                  <td style={{ border: '1px solid #cbd5e1', padding: '6px 10px', verticalAlign: 'top', fontWeight: 'bold', backgroundColor: '#f8fafc' }}>Mata Pelajaran</td>
                  <td style={{ border: '1px solid #cbd5e1', padding: '6px 10px', verticalAlign: 'top' }}>
                    {formData.mataPelajaran || '-'} ({formattedKelasLabel} / Fase {formData.fase || '-'})
                  </td>
                </tr>
                <tr>
                  <td style={{ border: '1px solid #cbd5e1', padding: '6px 10px', verticalAlign: 'top', fontWeight: 'bold', backgroundColor: '#f8fafc' }}>Materi Pokok</td>
                  <td style={{ border: '1px solid #cbd5e1', padding: '6px 10px', verticalAlign: 'top' }}>
                    {formData.materi || '-'}{formData.subMateri ? ` — ${formData.subMateri}` : ''}
                  </td>
                </tr>
                <tr>
                  <td style={{ border: '1px solid #cbd5e1', padding: '6px 10px', verticalAlign: 'top', fontWeight: 'bold', backgroundColor: '#f8fafc' }}>Semester &amp; Alokasi Waktu</td>
                  <td style={{ border: '1px solid #cbd5e1', padding: '6px 10px', verticalAlign: 'top' }}>
                    {formData.semester ? `Semester ${formData.semester} • ` : ''}{formData.pertemuan.length} Pertemuan ({getTotalDurasi(formData)} Menit)
                  </td>
                </tr>
              </tbody>
            </table>

            {identifikasiMuridItems.length > 0 && (
              <>
                <h3 style={{ fontSize: '11.5pt', fontWeight: 'bold', borderBottom: '1.5px solid black', paddingBottom: '4px', marginBottom: '10px' }}>II. IDENTIFIKASI MURID</h3>
                <table className="borderless-layout" style={{ width: '100%', borderCollapse: 'collapse', border: 'none', marginBottom: '16px', tableLayout: 'fixed' }}>
                  <colgroup>
                    <col style={{ width: '28%' }} />
                    <col style={{ width: '3%' }} />
                    <col style={{ width: '69%' }} />
                  </colgroup>
                  <tbody>
                    {identifikasiMuridItems.map((item) => (
                      <tr key={item.label} style={{ border: 'none' }}>
                        <td style={{ border: 'none', padding: '4px 4px', fontWeight: 600, verticalAlign: 'top' }}>{item.label}</td>
                        <td style={{ border: 'none', padding: '4px 4px', textAlign: 'center', verticalAlign: 'top' }}>:</td>
                        <td style={{ border: 'none', padding: '4px 4px', verticalAlign: 'top', textAlign: 'justify' }}>{item.value}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}

            {jenisPengetahuanItems.length > 0 && (
              <>
                <h3 style={{ fontSize: '11.5pt', fontWeight: 'bold', borderBottom: '1.5px solid black', paddingBottom: '4px', marginBottom: '10px' }}>III. JENIS PENGETAHUAN MATERI</h3>
                <table className="borderless-layout" style={{ width: '100%', borderCollapse: 'collapse', border: 'none', marginBottom: '16px', tableLayout: 'fixed' }}>
                  <colgroup>
                    <col style={{ width: '28%' }} />
                    <col style={{ width: '3%' }} />
                    <col style={{ width: '69%' }} />
                  </colgroup>
                  <tbody>
                    {jenisPengetahuanItems.map((item) => (
                      <tr key={item.label} style={{ border: 'none' }}>
                        <td style={{ border: 'none', padding: '4px 4px', fontWeight: 600, verticalAlign: 'top' }}>{item.label}</td>
                        <td style={{ border: 'none', padding: '4px 4px', textAlign: 'center', verticalAlign: 'top' }}>:</td>
                        <td style={{ border: 'none', padding: '4px 4px', verticalAlign: 'top', textAlign: 'justify' }}>{item.value}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}

            <h3 style={{ fontSize: '11.5pt', fontWeight: 'bold', borderBottom: '1.5px solid black', paddingBottom: '4px', marginBottom: '10px' }}>IV. INTEGRASI NILAI &amp; KARAKTER</h3>
            <table className="borderless-layout" style={{ width: '100%', borderCollapse: 'collapse', border: 'none', marginBottom: '16px', tableLayout: 'fixed' }}>
              <colgroup>
                <col style={{ width: '28%' }} />
                <col style={{ width: '3%' }} />
                <col style={{ width: '69%' }} />
              </colgroup>
              <tbody>
                <tr style={{ border: 'none' }}>
                  <td style={{ border: 'none', padding: '3px 4px', fontWeight: 600, verticalAlign: 'top' }}>Nilai Karakter</td>
                  <td style={{ border: 'none', padding: '3px 4px', textAlign: 'center', verticalAlign: 'top' }}>:</td>
                  <td style={{ border: 'none', padding: '3px 4px', verticalAlign: 'top' }}>{formData.nilaiKarakter && formData.nilaiKarakter.length > 0 ? formData.nilaiKarakter.join(', ') : '-'}</td>
                </tr>
              </tbody>
            </table>

            <h3 style={{ fontSize: '11.5pt', fontWeight: 'bold', borderBottom: '1.5px solid black', paddingBottom: '4px', marginBottom: '10px' }}>V. DIMENSI PROFIL LULUSAN</h3>
            <div style={{ paddingLeft: '6px', marginBottom: '16px' }}>
              {formData.dimensiProfilLulusan && formData.dimensiProfilLulusan.length > 0 ? (
                <ul style={{ margin: '4px 0', paddingLeft: '20px', listStyleType: 'disc' }}>
                  {formData.dimensiProfilLulusan.map((kode, idx) => {
                    const dpl = DPL_OPTIONS.find(d => d.kode === kode);
                    const desc = formData.dimensiProfilLulusanDeskripsi?.[kode];
                    return (
                      <li key={idx} style={{ marginBottom: desc ? '6px' : '2px', textAlign: 'justify' }}>
                        <strong>{kode}: {dpl?.nama || kode}</strong>
                        {desc && <span> &mdash; {desc}</span>}
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <div>{formData.profilLulusan && formData.profilLulusan.length > 0 ? formData.profilLulusan.join(', ') : '-'}</div>
              )}
            </div>

            {formData.kurikulum === 'kbc' && (
              <>
                <h3 style={{ fontSize: '11.5pt', fontWeight: 'bold', borderBottom: '1.5px solid black', paddingBottom: '4px', marginBottom: '10px' }}>V-B. TOPIK PANCA CINTA (KBC)</h3>
                <div style={{ paddingLeft: '6px', marginBottom: '16px' }}>
                  <div style={{ marginBottom: '4px' }}><strong>Elemen Cinta:</strong> {(formData as any).topikPancaCinta?.length > 0 ? (formData as any).topikPancaCinta.join(', ') : '-'}</div>
                  {(formData as any).materiIntegrasiKBC && (
                    <div style={{ marginTop: '6px', textAlign: 'justify' }}>
                      <strong>Materi Integrasi KBC:</strong> {formatRichText((formData as any).materiIntegrasiKBC)}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        )}

        {!isPanduan && isMinimalis && (
          <div style={{ marginBottom: '20px', fontSize: '10.5pt', lineHeight: 1.55 }}>
            <h3 style={{ fontSize: '11.5pt', fontWeight: 'bold', borderBottom: '1.5px solid black', paddingBottom: '4px', marginBottom: '10px', letterSpacing: '0.02em' }}>I. IDENTIFIKASI DASAR</h3>
            <table className="borderless-layout" style={{ width: '100%', borderCollapse: 'collapse', border: 'none', marginBottom: '16px', tableLayout: 'fixed' }}>
              <colgroup>
                <col style={{ width: '28%' }} />
                <col style={{ width: '3%' }} />
                <col style={{ width: '69%' }} />
              </colgroup>
              <tbody>
                {[
                  { label: 'Nama Penyusun', value: formData.namaPenyusun || '-' },
                  { label: 'Sekolah', value: formData.sekolah || '-' },
                  { label: 'Mata Pelajaran', value: formData.mataPelajaran || '-' },
                  { label: 'Materi', value: `${formData.materi || '-'}${formData.subMateri ? ` — ${formData.subMateri}` : ''}` },
                  { label: 'Kelas / Fase', value: `${formData.kelas || '-'} / ${formData.fase || '-'}` },
                  { label: 'Semester', value: formData.semester || '-' },
                  { label: 'Jumlah Pertemuan', value: `${formData.pertemuan.length} Pertemuan (${getTotalDurasi(formData)} Menit)` },
                ].map((row) => (
                  <tr key={row.label} style={{ border: 'none' }}>
                    <td style={{ border: 'none', padding: '3px 4px', fontWeight: 600, verticalAlign: 'top' }}>{row.label}</td>
                    <td style={{ border: 'none', padding: '3px 4px', textAlign: 'center', verticalAlign: 'top' }}>:</td>
                    <td style={{ border: 'none', padding: '3px 4px', verticalAlign: 'top' }}>{row.value}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            {identifikasiMuridItems.length > 0 && (
              <>
                <h3 style={{ fontSize: '11.5pt', fontWeight: 'bold', borderBottom: '1.5px solid black', paddingBottom: '4px', marginBottom: '10px', letterSpacing: '0.02em' }}>II. IDENTIFIKASI MURID</h3>
                <table className="borderless-layout" style={{ width: '100%', borderCollapse: 'collapse', border: 'none', marginBottom: '16px', tableLayout: 'fixed' }}>
                  <colgroup>
                    <col style={{ width: '28%' }} />
                    <col style={{ width: '3%' }} />
                    <col style={{ width: '69%' }} />
                  </colgroup>
                  <tbody>
                    {identifikasiMuridItems.map((item) => (
                      <tr key={item.label} style={{ border: 'none' }}>
                        <td style={{ border: 'none', padding: '4px 4px', fontWeight: 600, verticalAlign: 'top' }}>{item.label}</td>
                        <td style={{ border: 'none', padding: '4px 4px', textAlign: 'center', verticalAlign: 'top' }}>:</td>
                        <td style={{ border: 'none', padding: '4px 4px', verticalAlign: 'top', textAlign: 'justify' }}>{item.value}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}

            {jenisPengetahuanItems.length > 0 && (
              <>
                <h3 style={{ fontSize: '11.5pt', fontWeight: 'bold', borderBottom: '1.5px solid black', paddingBottom: '4px', marginBottom: '10px', letterSpacing: '0.02em' }}>III. JENIS PENGETAHUAN MATERI</h3>
                <table className="borderless-layout" style={{ width: '100%', borderCollapse: 'collapse', border: 'none', marginBottom: '16px', tableLayout: 'fixed' }}>
                  <colgroup>
                    <col style={{ width: '28%' }} />
                    <col style={{ width: '3%' }} />
                    <col style={{ width: '69%' }} />
                  </colgroup>
                  <tbody>
                    {jenisPengetahuanItems.map((item) => (
                      <tr key={item.label} style={{ border: 'none' }}>
                        <td style={{ border: 'none', padding: '4px 4px', fontWeight: 600, verticalAlign: 'top' }}>{item.label}</td>
                        <td style={{ border: 'none', padding: '4px 4px', textAlign: 'center', verticalAlign: 'top' }}>:</td>
                        <td style={{ border: 'none', padding: '4px 4px', verticalAlign: 'top', textAlign: 'justify' }}>{item.value}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}
            
            <h3 style={{ fontSize: '11.5pt', fontWeight: 'bold', borderBottom: '1.5px solid black', paddingBottom: '4px', marginBottom: '10px', letterSpacing: '0.02em' }}>IV. INTEGRASI NILAI & KARAKTER</h3>
            <table className="borderless-layout" style={{ width: '100%', borderCollapse: 'collapse', border: 'none', marginBottom: '16px', tableLayout: 'fixed' }}>
              <colgroup>
                <col style={{ width: '28%' }} />
                <col style={{ width: '3%' }} />
                <col style={{ width: '69%' }} />
              </colgroup>
              <tbody>
                <tr style={{ border: 'none' }}>
                  <td style={{ border: 'none', padding: '3px 4px', fontWeight: 600, verticalAlign: 'top' }}>Nilai Karakter</td>
                  <td style={{ border: 'none', padding: '3px 4px', textAlign: 'center', verticalAlign: 'top' }}>:</td>
                  <td style={{ border: 'none', padding: '3px 4px', verticalAlign: 'top' }}>{formData.nilaiKarakter && formData.nilaiKarakter.length > 0 ? formData.nilaiKarakter.join(', ') : '-'}</td>
                </tr>
              </tbody>
            </table>

            <h3 style={{ fontSize: '12pt', fontWeight: 'bold', borderBottom: '1px solid black', paddingBottom: '4px', marginBottom: '8px' }}>V. DIMENSI PROFIL LULUSAN</h3>
            <div style={{ paddingLeft: '8px', marginBottom: '16px' }}>
              <div style={{ marginBottom: '4px' }}><strong>DPL yang Dikembangkan:</strong></div>
              {formData.dimensiProfilLulusan && formData.dimensiProfilLulusan.length > 0 ? (
                <ul style={{ margin: '4px 0', paddingLeft: '20px' }}>
                  {formData.dimensiProfilLulusan.map((kode, idx) => {
                    const dpl = DPL_OPTIONS.find(d => d.kode === kode);
                    const desc = formData.dimensiProfilLulusanDeskripsi?.[kode];
                    return (
                      <li key={idx} style={{ marginBottom: desc ? '6px' : '0' }}>
                        <strong>{kode}:</strong> {dpl?.nama || kode}
                        {desc && <span> &mdash; {desc}</span>}
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <div style={{ marginLeft: '12px' }}>{formData.profilLulusan && formData.profilLulusan.length > 0 ? formData.profilLulusan.join(', ') : '-'}</div>
              )}
            </div>

            {formData.kurikulum === 'kbc' && (
              <>
                <h3 style={{ fontSize: '12pt', fontWeight: 'bold', borderBottom: '1px solid black', paddingBottom: '4px', marginBottom: '8px' }}>V-B. TOPIK PANCA CINTA (KBC)</h3>
                <div style={{ paddingLeft: '8px', marginBottom: '16px' }}>
                  <div style={{ marginBottom: '4px' }}><strong>Elemen Cinta yang Dikembangkan:</strong></div>
                  {(formData as any).topikPancaCinta && (formData as any).topikPancaCinta.length > 0 ? (
                    <ul style={{ margin: '4px 0', paddingLeft: '20px' }}>
                      {(formData as any).topikPancaCinta.map((elemen, idx) => {
                        const desc = (formData as any).topikPancaCintaDeskripsi?.[elemen];
                        return (
                          <li key={idx} style={{ marginBottom: desc ? '6px' : '0' }}>
                            <strong>{elemen}</strong>
                            {desc && <span> &mdash; {desc}</span>}
                          </li>
                        );
                      })}
                    </ul>
                  ) : (
                    <div style={{ marginLeft: '12px' }}>-</div>
                  )}
                  <div style={{ marginTop: '8px', marginBottom: '4px' }}><strong>Materi Integrasi KBC:</strong></div>
                  <div style={{ marginLeft: '12px' }}>
                    {(formData as any).materiIntegrasiKBC 
                      ? formatRichText((formData as any).materiIntegrasiKBC)
                      : <span style={{ color: '#6b7280', fontStyle: 'italic' }}>Akan di-generate oleh AI</span>
                    }
                  </div>
                </div>
              </>
            )}
          </div>
        )}

        {isNewThemeLayout && (() => {
          const idRows = [
            { lLabel: 'Nama Penyusun', lVal: formData.namaPenyusun || '-', rLabel: 'Kelas / Fase', rVal: `${formData.kelas || '-'} / ${formData.fase || '-'}` },
            { lLabel: 'Sekolah', lVal: formData.sekolah || '-', rLabel: 'Semester', rVal: formData.semester || '-' },
            { lLabel: 'Mata Pelajaran', lVal: formData.mataPelajaran || '-', rLabel: 'Jumlah Pertemuan', rVal: `${formData.pertemuan.length} (${getTotalDurasi(formData)} Menit)` },
            { lLabel: 'Materi', lVal: `${formData.materi || '-'}${formData.subMateri ? ` — ${formData.subMateri}` : ''}`, rLabel: '', rVal: '' },
          ];

          const dplContent = formData.dimensiProfilLulusan && formData.dimensiProfilLulusan.length > 0 ? (
            <ul style={{ margin: '0', paddingLeft: '18px' }}>
              {formData.dimensiProfilLulusan.map((kode, idx) => {
                const dpl = DPL_OPTIONS.find(d => d.kode === kode);
                const desc = formData.dimensiProfilLulusanDeskripsi?.[kode];
                return (
                  <li key={idx} style={{ marginBottom: desc ? '4px' : '0' }}>
                    <strong>{kode}: {dpl?.nama || kode}</strong>
                    {desc && <span> &mdash; {desc}</span>}
                  </li>
                );
              })}
            </ul>
          ) : (
            <span>{formData.profilLulusan && formData.profilLulusan.length > 0 ? formData.profilLulusan.join(', ') : '-'}</span>
          );

          const desainRows: Array<{ label: string; node: React.ReactNode }> = [
            { label: 'Capaian Pembelajaran', node: formatRichText(formData.capaianPembelajaran) || '-' },
            {
              label: 'Tujuan Pembelajaran',
              node: (
                <EditableSection
                  sectionId="tujuan_pembelajaran"
                  sectionLabel="Tujuan Pembelajaran"
                  currentContent={formData.tujuanPembelajaran}
                  onEdit={handleOpenEditor('modul')}
                >
                  {formatRichText(formData.tujuanPembelajaran) || '-'}
                </EditableSection>
              ),
            },
            {
              label: 'Pemahaman Bermakna',
              node: (
                <EditableSection
                  sectionId="pemahaman_bermakna"
                  sectionLabel="Pemahaman Bermakna"
                  currentContent={pemahaman_bermakna}
                  onEdit={handleOpenEditor('modul')}
                >
                  {formatRichText(pemahaman_bermakna) || '-'}
                </EditableSection>
              ),
            },
            { label: 'Model Pembelajaran', node: formData.modelPembelajaran || '-' },
            {
              label: 'Metode Pembelajaran',
              node: metode_pembelajaran_data && metode_pembelajaran_data.length > 0
                ? (Array.isArray(metode_pembelajaran_data) ? metode_pembelajaran_data.join(', ') : metode_pembelajaran_data)
                : '-',
            },
          ];

          const renderThemeSection = (title: string, rows: Array<{ label: string; node: React.ReactNode }>) => {
            if (rows.length === 0) return null;
            if (isFormalKm) {
              return (
                <table className="fk-table" style={{ tableLayout: 'fixed' }}>
                  <colgroup>
                    <col style={{ width: '28%' }} />
                    <col style={{ width: '72%' }} />
                  </colgroup>
                  <thead>
                    <tr><th colSpan={2} className="fk-head">{title}</th></tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.label}>
                        <td className="fk-label">{r.label}</td>
                        <td className="fk-val">{r.node}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              );
            }
            const headClass = isModernEditorial ? 'ed-sec-head' : 'dm-sec-head';
            const tblClass = isModernEditorial ? 'ed-kv-table' : 'dm-kv-table';
            const lblClass = isModernEditorial ? 'ed-label' : 'dm-label';
            return (
              <div style={{ marginBottom: '12px' }}>
                <div className={headClass}>{title}</div>
                <table className={tblClass} style={{ tableLayout: 'fixed' }}>
                  <colgroup>
                    <col style={{ width: '28%' }} />
                    <col style={{ width: '72%' }} />
                  </colgroup>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.label}>
                        <td className={lblClass}>{r.label}</td>
                        <td>{r.node}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          };

          return (
            <div style={{ marginBottom: '18px' }}>
              {/* I. IDENTIFIKASI DASAR — 4-Column Balanced Grid */}
              {isFormalKm ? (
                <table className="fk-table" style={{ tableLayout: 'fixed' }}>
                  <colgroup>
                    <col style={{ width: '20%' }} />
                    <col style={{ width: '30%' }} />
                    <col style={{ width: '20%' }} />
                    <col style={{ width: '30%' }} />
                  </colgroup>
                  <thead>
                    <tr><th colSpan={4} className="fk-head">I. IDENTIFIKASI DASAR</th></tr>
                  </thead>
                  <tbody>
                    <tr><td colSpan={4} className="fk-subhead">Identitas Umum</td></tr>
                    {idRows.map((row) => (
                      <tr key={row.lLabel}>
                        <td className="fk-label">{row.lLabel}</td>
                        <td className="fk-val">: {row.lVal}</td>
                        <td className="fk-label">{row.rLabel}</td>
                        <td className="fk-val">{row.rLabel ? `: ${row.rVal}` : ''}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <div style={{ marginBottom: '14px' }}>
                  <div className={isModernEditorial ? 'ed-sec-head' : 'dm-sec-head'}>I. IDENTIFIKASI DASAR</div>
                  <table className={isModernEditorial ? 'ed-id-card' : 'dm-id-table'} style={{ tableLayout: 'fixed' }}>
                    <colgroup>
                      <col style={{ width: '20%' }} />
                      <col style={{ width: '30%' }} />
                      <col style={{ width: '20%' }} />
                      <col style={{ width: '30%' }} />
                    </colgroup>
                    <thead>
                      <tr><th colSpan={4}>Identitas Umum</th></tr>
                    </thead>
                    <tbody>
                      {idRows.map((row) => (
                        <tr key={row.lLabel}>
                          <td style={{ fontWeight: 700 }}>{row.lLabel}</td>
                          <td>: {row.lVal}</td>
                          <td style={{ fontWeight: 700 }}>{row.rLabel}</td>
                          <td>{row.rLabel ? `: ${row.rVal}` : ''}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {renderThemeSection('II. IDENTIFIKASI MURID', identifikasiMuridItems.map((i) => ({ label: i.label, node: i.value })))}
              {renderThemeSection('III. JENIS PENGETAHUAN MATERI', jenisPengetahuanItems.map((i) => ({ label: i.label, node: i.value })))}
              {renderThemeSection('IV. INTEGRASI NILAI & KARAKTER', [{ label: 'Nilai Karakter', node: formData.nilaiKarakter && formData.nilaiKarakter.length > 0 ? formData.nilaiKarakter.join(', ') : '-' }])}
              {renderThemeSection('V. DIMENSI PROFIL LULUSAN', [{ label: 'DPL yang Dikembangkan', node: dplContent }])}
              {formData.kurikulum === 'kbc' && renderThemeSection('V-B. TOPIK PANCA CINTA (KBC)', [
                {
                  label: 'Elemen Cinta',
                  node: (formData as any).topikPancaCinta?.length > 0 ? (formData as any).topikPancaCinta.join(', ') : '-',
                },
                {
                  label: 'Materi Integrasi KBC',
                  node: (formData as any).materiIntegrasiKBC ? formatRichText((formData as any).materiIntegrasiKBC) : '-',
                },
              ])}
              {renderThemeSection('VI. DESAIN PEMBELAJARAN', desainRows)}
              {renderThemeSection('VII. LINTAS DISIPLIN ILMU', lintasDisiplinItems.map((i) => ({ label: i.label, node: i.value })))}
              {renderThemeSection('VIII. KEMITRAAN PEMBELAJARAN', kemitraanItems.map((i) => ({ label: i.label, node: i.value })))}
              {renderThemeSection('IX. LINGKUNGAN PEMBELAJARAN', lingkunganItems.map((i) => ({ label: i.label, node: i.value })))}
              {renderThemeSection('X. PEMANFAATAN DIGITAL', pemanfaatanDigitalItems.map((i) => ({ label: i.label, node: i.value })))}
            </div>
          );
        })()}

        {!isPanduan && isTabel && (
          <table
            style={{
              width: '100%',
              borderCollapse: 'collapse',
              border: '1px solid black',
              marginBottom: '20px',
              tableLayout: 'fixed',
            }}
          >
            <colgroup>
              <col style={{ width: '30%' }} />
              <col style={{ width: '70%' }} />
            </colgroup>
            <tbody>
              <tr style={{ backgroundColor: '#e2e8f0' }}>
                <td
                  colSpan={2}
                  style={{ border: '1px solid black', padding: '8px', fontWeight: 'bold' }}
                >
                  I. IDENTIFIKASI DASAR
                </td>
              </tr>
              <tr>
                <td
                  style={{
                    border: '1px solid black',
                    padding: '6px',
                    fontWeight: 'bold',
                    verticalAlign: 'top',
                  }}
                >
                  Identitas Umum
                </td>
                <td style={{ border: '1px solid black', padding: '6px', verticalAlign: 'top' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', border: 'none' }}>
                    <tbody>
                      <tr>
                        <td style={{ width: '140px', padding: '2px 0', border: 'none', verticalAlign: 'top' }}><strong>Nama Penyusun</strong></td>
                        <td style={{ width: '10px', padding: '2px 0', border: 'none', verticalAlign: 'top' }}>:</td>
                        <td style={{ padding: '2px 0', border: 'none', verticalAlign: 'top' }}>{formData.namaPenyusun}</td>
                      </tr>
                      <tr>
                        <td style={{ padding: '2px 0', border: 'none', verticalAlign: 'top' }}><strong>Sekolah</strong></td>
                        <td style={{ padding: '2px 0', border: 'none', verticalAlign: 'top' }}>:</td>
                        <td style={{ padding: '2px 0', border: 'none', verticalAlign: 'top' }}>{formData.sekolah}</td>
                      </tr>
                      <tr>
                        <td style={{ padding: '2px 0', border: 'none', verticalAlign: 'top' }}><strong>Mata Pelajaran</strong></td>
                        <td style={{ padding: '2px 0', border: 'none', verticalAlign: 'top' }}>:</td>
                        <td style={{ padding: '2px 0', border: 'none', verticalAlign: 'top' }}>{formData.mataPelajaran}</td>
                      </tr>
                      <tr>
                        <td style={{ padding: '2px 0', border: 'none', verticalAlign: 'top' }}><strong>Materi</strong></td>
                        <td style={{ padding: '2px 0', border: 'none', verticalAlign: 'top' }}>:</td>
                        <td style={{ padding: '2px 0', border: 'none', verticalAlign: 'top' }}>{formData.materi} {formData.subMateri && `- ${formData.subMateri}`}</td>
                      </tr>
                      <tr>
                        <td style={{ padding: '2px 0', border: 'none', verticalAlign: 'top' }}><strong>Kelas/Fase</strong></td>
                        <td style={{ padding: '2px 0', border: 'none', verticalAlign: 'top' }}>:</td>
                        <td style={{ padding: '2px 0', border: 'none', verticalAlign: 'top' }}>{formData.kelas} / {formData.fase}</td>
                      </tr>
                      <tr>
                        <td style={{ padding: '2px 0', border: 'none', verticalAlign: 'top' }}><strong>Semester</strong></td>
                        <td style={{ padding: '2px 0', border: 'none', verticalAlign: 'top' }}>:</td>
                        <td style={{ padding: '2px 0', border: 'none', verticalAlign: 'top' }}>{formData.semester}</td>
                      </tr>
                      <tr>
                        <td style={{ padding: '2px 0', border: 'none', verticalAlign: 'top' }}><strong>Jumlah Pertemuan</strong></td>
                        <td style={{ padding: '2px 0', border: 'none', verticalAlign: 'top' }}>:</td>
                        <td style={{ padding: '2px 0', border: 'none', verticalAlign: 'top' }}>{formData.pertemuan.length} ({getTotalDurasi(formData)} Menit)</td>
                      </tr>
                    </tbody>
                  </table>
                </td>
              </tr>
              
              {/* Identifikasi Murid Section */}
              {identifikasiMuridItems.length > 0 && (
                <>
                  <tr style={{ backgroundColor: '#dbeafe' }}>
                    <td
                      colSpan={2}
                      style={{ border: '1px solid black', padding: '8px', fontWeight: 'bold' }}
                    >
                      II. IDENTIFIKASI MURID
                    </td>
                  </tr>
                  {identifikasiMuridItems.map((item) => (
                    <tr key={item.label}>
                      <td style={{ border: '1px solid black', padding: '6px', fontWeight: 'bold', verticalAlign: 'top' }}>
                        {item.label}
                      </td>
                      <td style={{ border: '1px solid black', padding: '6px' }}>
                        {item.value}
                      </td>
                    </tr>
                  ))}
                </>
              )}
              
              {/* Jenis Pengetahuan Materi */}
              {jenisPengetahuanItems.length > 0 && (
                <>
                  <tr style={{ backgroundColor: '#dcfce7' }}>
                    <td
                      colSpan={2}
                      style={{ border: '1px solid black', padding: '8px', fontWeight: 'bold' }}
                    >
                      III. JENIS PENGETAHUAN MATERI
                    </td>
                  </tr>
                  {jenisPengetahuanItems.map((item) => (
                    <tr key={item.label}>
                      <td style={{ border: '1px solid black', padding: '6px', fontWeight: 'bold', verticalAlign: 'top' }}>
                        {item.label}
                      </td>
                      <td style={{ border: '1px solid black', padding: '6px' }}>
                        {item.value}
                      </td>
                    </tr>
                  ))}
                </>
              )}
              
              {/* Integrasi Nilai & Karakter */}
              <tr style={{ backgroundColor: '#fef3c7' }}>
                <td
                  colSpan={2}
                  style={{ border: '1px solid black', padding: '8px', fontWeight: 'bold' }}
                >
                  IV. INTEGRASI NILAI & KARAKTER
                </td>
              </tr>
              <tr>
                <td style={{ border: '1px solid black', padding: '6px', fontWeight: 'bold', verticalAlign: 'top' }}>
                  Nilai Karakter
                </td>
                <td style={{ border: '1px solid black', padding: '6px' }}>
                  {formData.nilaiKarakter && formData.nilaiKarakter.length > 0 
                    ? formData.nilaiKarakter.join(', ')
                    : '-'}
                </td>
              </tr>
              
              {/* Dimensi Profil Lulusan - ALWAYS SHOWN */}
              <tr style={{ backgroundColor: '#e0e7ff' }}>
                <td
                  colSpan={2}
                  style={{ border: '1px solid black', padding: '8px', fontWeight: 'bold' }}
                >
                  V. DIMENSI PROFIL LULUSAN
                </td>
              </tr>
              <tr>
                <td style={{ border: '1px solid black', padding: '6px', fontWeight: 'bold', verticalAlign: 'top' }}>
                  DPL yang Dikembangkan
                </td>
                <td style={{ border: '1px solid black', padding: '6px' }}>
                  {formData.dimensiProfilLulusan && formData.dimensiProfilLulusan.length > 0 ? (
                    <ul style={{ margin: 0, paddingLeft: '16px' }}>
                      {formData.dimensiProfilLulusan.map((kode, idx) => {
                        const dpl = DPL_OPTIONS.find(d => d.kode === kode);
                        const desc = formData.dimensiProfilLulusanDeskripsi?.[kode];
                        return (
                          <li key={idx} style={{ marginBottom: desc ? '6px' : '0' }}>
                            <strong>{kode}:</strong> {dpl?.nama || kode}
                            {desc && <span> &mdash; {desc}</span>}
                          </li>
                        );
                      })}
                    </ul>
                  ) : (
                    formData.profilLulusan && formData.profilLulusan.length > 0 
                      ? formData.profilLulusan.join(', ')
                      : '-'
                  )}
                </td>
              </tr>
              
              {/* Topik Panca Cinta - KBC ONLY */}
              {formData.kurikulum === 'kbc' && (
                <>
                  <tr style={{ backgroundColor: '#fce7f3' }}>
                    <td
                      colSpan={2}
                      style={{ border: '1px solid black', padding: '8px', fontWeight: 'bold' }}
                    >
                      V-B. TOPIK PANCA CINTA (KBC)
                    </td>
                  </tr>
                  <tr>
                    <td style={{ border: '1px solid black', padding: '6px', fontWeight: 'bold', verticalAlign: 'top' }}>
                      Elemen Cinta yang Dikembangkan
                    </td>
                    <td style={{ border: '1px solid black', padding: '6px' }}>
                      {(formData as any).topikPancaCinta && (formData as any).topikPancaCinta.length > 0 ? (
                        <ul style={{ margin: 0, paddingLeft: '16px' }}>
                          {(formData as any).topikPancaCinta.map((elemen, idx) => {
                            const desc = (formData as any).topikPancaCintaDeskripsi?.[elemen];
                            return (
                              <li key={idx} style={{ marginBottom: desc ? '6px' : '0' }}>
                                <strong>{elemen}</strong>
                                {desc && <span> &mdash; {desc}</span>}
                              </li>
                            );
                          })}
                        </ul>
                      ) : '-'}
                    </td>
                  </tr>
                  <tr>
                    <td style={{ border: '1px solid black', padding: '6px', fontWeight: 'bold', verticalAlign: 'top' }}>
                      Materi Integrasi KBC
                    </td>
                    <td style={{ border: '1px solid black', padding: '6px' }}>
                      {(formData as any).materiIntegrasiKBC 
                        ? formatRichText((formData as any).materiIntegrasiKBC)
                        : <span style={{ color: '#6b7280', fontStyle: 'italic' }}>Akan di-generate oleh AI</span>
                      }
                    </td>
                  </tr>
                </>
              )}
            </tbody>
          </table>
        )}

{/* Desain Pembelajaran Table */}
        {!isPanduan && !isRingkasan && !isNewThemeLayout && (
          isNarasi ? (
          <div style={{ marginBottom: '20px' }}>
            <h3 style={{ fontSize: '12pt', fontWeight: 'bold', borderBottom: '1px solid black', paddingBottom: '4px', marginBottom: '8px' }}>VI. DESAIN PEMBELAJARAN</h3>
            <div style={{ paddingLeft: '8px', marginBottom: '16px' }}>
              <div style={{ marginBottom: '8px' }}>
                <strong>Capaian Pembelajaran:</strong>
                <div style={{ marginTop: '4px', paddingLeft: '12px' }}>{formatRichText(formData.capaianPembelajaran) || '-'}</div>
              </div>
              <div style={{ marginBottom: '8px' }}>
                <strong>Tujuan Pembelajaran:</strong>
                <div style={{ marginTop: '4px', paddingLeft: '12px' }}>
                  <EditableSection
                    sectionId="tujuan_pembelajaran"
                    sectionLabel="Tujuan Pembelajaran"
                    currentContent={formData.tujuanPembelajaran}
                    onEdit={handleOpenEditor('modul')}
                  >
                    {formatRichText(formData.tujuanPembelajaran) || '-'}
                  </EditableSection>
                </div>
              </div>
              <div style={{ marginBottom: '8px' }}>
                <strong>Pemahaman Bermakna:</strong>
                <div style={{ marginTop: '4px', paddingLeft: '12px' }}>
                  <EditableSection
                    sectionId="pemahaman_bermakna"
                    sectionLabel="Pemahaman Bermakna"
                    currentContent={pemahaman_bermakna}
                    onEdit={handleOpenEditor('modul')}
                  >
                    {formatRichText(pemahaman_bermakna) || '-'}
                  </EditableSection>
                </div>
              </div>
              <table className="borderless-layout" style={{ width: '100%', borderCollapse: 'collapse', border: 'none', marginTop: '6px', tableLayout: 'fixed' }}>
                <colgroup>
                  <col style={{ width: '28%' }} />
                  <col style={{ width: '3%' }} />
                  <col style={{ width: '69%' }} />
                </colgroup>
                <tbody>
                  <tr style={{ border: 'none' }}>
                    <td style={{ border: 'none', padding: '3px 4px', fontWeight: 600, verticalAlign: 'top' }}>Model Pembelajaran</td>
                    <td style={{ border: 'none', padding: '3px 4px', textAlign: 'center', verticalAlign: 'top' }}>:</td>
                    <td style={{ border: 'none', padding: '3px 4px', verticalAlign: 'top' }}>{formData.modelPembelajaran || '-'}</td>
                  </tr>
                  <tr style={{ border: 'none' }}>
                    <td style={{ border: 'none', padding: '3px 4px', fontWeight: 600, verticalAlign: 'top' }}>Metode Pembelajaran</td>
                    <td style={{ border: 'none', padding: '3px 4px', textAlign: 'center', verticalAlign: 'top' }}>:</td>
                    <td style={{ border: 'none', padding: '3px 4px', verticalAlign: 'top' }}>{metode_pembelajaran_data && metode_pembelajaran_data.length > 0 ? (Array.isArray(metode_pembelajaran_data) ? metode_pembelajaran_data.join(', ') : metode_pembelajaran_data) : '-'}</td>
                  </tr>
                </tbody>
              </table>
            </div>

            {lintasDisiplinItems.length > 0 && (
              <>
                <h3 style={{ fontSize: '11.5pt', fontWeight: 'bold', borderBottom: '1.5px solid black', paddingBottom: '4px', marginBottom: '10px' }}>VII. LINTAS DISIPLIN ILMU</h3>
                <table className="borderless-layout" style={{ width: '100%', borderCollapse: 'collapse', border: 'none', marginBottom: '16px', tableLayout: 'fixed' }}>
                  <colgroup>
                    <col style={{ width: '28%' }} />
                    <col style={{ width: '3%' }} />
                    <col style={{ width: '69%' }} />
                  </colgroup>
                  <tbody>
                    {lintasDisiplinItems.map((item) => (
                      <tr key={item.label} style={{ border: 'none' }}>
                        <td style={{ border: 'none', padding: '4px 4px', fontWeight: 600, verticalAlign: 'top' }}>{item.label}</td>
                        <td style={{ border: 'none', padding: '4px 4px', textAlign: 'center', verticalAlign: 'top' }}>:</td>
                        <td style={{ border: 'none', padding: '4px 4px', verticalAlign: 'top', textAlign: 'justify' }}>{item.value}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}
          </div>
        ) : (
        <table
          style={{
            width: '100%',
            borderCollapse: 'collapse',
            border: '1px solid black',
            marginBottom: '20px',
            tableLayout: 'fixed',
          }}
        >
          <colgroup>
            <col style={{ width: '30%' }} />
            <col style={{ width: '70%' }} />
          </colgroup>
          <tbody>
            <tr style={{ backgroundColor: '#e2e8f0' }}>
              <td
                colSpan={2}
                style={{ border: '1px solid black', padding: '8px', fontWeight: 'bold' }}
              >
                VI. DESAIN PEMBELAJARAN
              </td>
            </tr>
            <tr>
              <td style={{ border: '1px solid black', padding: '6px', fontWeight: 'bold', verticalAlign: 'top' }}>
                Capaian Pembelajaran
              </td>
              <td style={{ border: '1px solid black', padding: '6px' }}>
                {formatRichText(formData.capaianPembelajaran) || '-'}
              </td>
            </tr>
            <tr>
              <td style={{ border: '1px solid black', padding: '6px', fontWeight: 'bold', verticalAlign: 'top' }}>
                Tujuan Pembelajaran
              </td>
              <td style={{ border: '1px solid black', padding: '6px' }}>
                <EditableSection
                  sectionId="tujuan_pembelajaran"
                  sectionLabel="Tujuan Pembelajaran"
                  currentContent={formData.tujuanPembelajaran}
                  onEdit={handleOpenEditor('modul')}
                >
                  {formatRichText(formData.tujuanPembelajaran) || '-'}
                </EditableSection>
              </td>
            </tr>
            <tr>
              <td style={{ border: '1px solid black', padding: '6px', fontWeight: 'bold', verticalAlign: 'top' }}>
                Pemahaman Bermakna
              </td>
              <td style={{ border: '1px solid black', padding: '6px' }}>
                <EditableSection
                  sectionId="pemahaman_bermakna"
                  sectionLabel="Pemahaman Bermakna"
                  currentContent={pemahaman_bermakna}
                  onEdit={handleOpenEditor('modul')}
                >
                  {formatRichText(pemahaman_bermakna) || '-'}
                </EditableSection>
              </td>
            </tr>
            <tr>
              <td style={{ border: '1px solid black', padding: '6px', fontWeight: 'bold', verticalAlign: 'top' }}>
                Model Pembelajaran
              </td>
              <td style={{ border: '1px solid black', padding: '6px' }}>
                {formData.modelPembelajaran || '-'}
              </td>
            </tr>
            <tr>
              <td style={{ border: '1px solid black', padding: '6px', fontWeight: 'bold', verticalAlign: 'top' }}>
                Metode Pembelajaran
              </td>
              <td style={{ border: '1px solid black', padding: '6px' }}>
                {metode_pembelajaran_data && metode_pembelajaran_data.length > 0 
                  ? (Array.isArray(metode_pembelajaran_data) ? metode_pembelajaran_data.join(', ') : metode_pembelajaran_data)
                  : '-'}
              </td>
            </tr>
            
            {/* Lintas Disiplin Ilmu */}
            {lintasDisiplinItems.length > 0 && (
              <>
                <tr style={{ backgroundColor: '#f0fdf4' }}>
                  <td
                    colSpan={2}
                    style={{ border: '1px solid black', padding: '8px', fontWeight: 'bold' }}
                  >
                    VII. LINTAS DISIPLIN ILMU
                  </td>
                </tr>
                {lintasDisiplinItems.map((item) => (
                  <tr key={item.label}>
                    <td style={{ border: '1px solid black', padding: '6px', fontWeight: 'bold' }}>{item.label}</td>
                    <td style={{ border: '1px solid black', padding: '6px' }}>{item.value}</td>
                  </tr>
                ))}
              </>
            )}

            {/* Kemitraan Pembelajaran */}
            {kemitraanItems.length > 0 && (
              <>
                <tr style={{ backgroundColor: '#fce7f3' }}>
                  <td
                    colSpan={2}
                    style={{ border: '1px solid black', padding: '8px', fontWeight: 'bold' }}
                  >
                    VIII. KEMITRAAN PEMBELAJARAN
                  </td>
                </tr>
                {kemitraanItems.map((item) => (
                  <tr key={item.label}>
                    <td style={{ border: '1px solid black', padding: '6px', fontWeight: 'bold' }}>{item.label}</td>
                    <td style={{ border: '1px solid black', padding: '6px' }}>{item.value}</td>
                  </tr>
                ))}
              </>
            )}

            {/* Lingkungan Pembelajaran */}
            {lingkunganItems.length > 0 && (
              <>
                <tr style={{ backgroundColor: '#cffafe' }}>
                  <td
                    colSpan={2}
                    style={{ border: '1px solid black', padding: '8px', fontWeight: 'bold' }}
                  >
                    IX. LINGKUNGAN PEMBELAJARAN
                  </td>
                </tr>
                {lingkunganItems.map((item) => (
                  <tr key={item.label}>
                    <td style={{ border: '1px solid black', padding: '6px', fontWeight: 'bold' }}>{item.label}</td>
                    <td style={{ border: '1px solid black', padding: '6px' }}>{item.value}</td>
                  </tr>
                ))}
              </>
            )}

            {/* Pemanfaatan Digital */}
            {pemanfaatanDigitalItems.length > 0 && (
              <>
                <tr style={{ backgroundColor: '#ede9fe' }}>
                  <td
                    colSpan={2}
                    style={{ border: '1px solid black', padding: '8px', fontWeight: 'bold' }}
                  >
                    X. PEMANFAATAN DIGITAL
                  </td>
                </tr>
                {pemanfaatanDigitalItems.map((item) => (
                  <tr key={item.label}>
                    <td style={{ border: '1px solid black', padding: '6px', fontWeight: 'bold' }}>{item.label}</td>
                    <td style={{ border: '1px solid black', padding: '6px' }}>{item.value}</td>
                  </tr>
                ))}
              </>
            )}
          </tbody>
        </table>
        ))}

        {/* Minimalis layout for VIII, IX, X */}
        {!isPanduan && !isRingkasan && (
          isNarasi && (kemitraanItems.length > 0 || lingkunganItems.length > 0 || pemanfaatanDigitalItems.length > 0) && (
          <div style={{ marginBottom: '20px', fontSize: '10.5pt', lineHeight: 1.55 }}>
            {kemitraanItems.length > 0 && (
              <>
                <h3 style={{ fontSize: '11.5pt', fontWeight: 'bold', borderBottom: '1.5px solid black', paddingBottom: '4px', marginBottom: '10px' }}>VIII. KEMITRAAN PEMBELAJARAN</h3>
                <table className="borderless-layout" style={{ width: '100%', borderCollapse: 'collapse', border: 'none', marginBottom: '16px', tableLayout: 'fixed' }}>
                  <colgroup>
                    <col style={{ width: '28%' }} />
                    <col style={{ width: '3%' }} />
                    <col style={{ width: '69%' }} />
                  </colgroup>
                  <tbody>
                    {kemitraanItems.map((item) => (
                      <tr key={item.label} style={{ border: 'none' }}>
                        <td style={{ border: 'none', padding: '4px 4px', fontWeight: 600, verticalAlign: 'top' }}>{item.label}</td>
                        <td style={{ border: 'none', padding: '4px 4px', textAlign: 'center', verticalAlign: 'top' }}>:</td>
                        <td style={{ border: 'none', padding: '4px 4px', verticalAlign: 'top', textAlign: 'justify' }}>{item.value}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}

            {lingkunganItems.length > 0 && (
              <>
                <h3 style={{ fontSize: '11.5pt', fontWeight: 'bold', borderBottom: '1.5px solid black', paddingBottom: '4px', marginBottom: '10px' }}>IX. LINGKUNGAN PEMBELAJARAN</h3>
                <table className="borderless-layout" style={{ width: '100%', borderCollapse: 'collapse', border: 'none', marginBottom: '16px', tableLayout: 'fixed' }}>
                  <colgroup>
                    <col style={{ width: '28%' }} />
                    <col style={{ width: '3%' }} />
                    <col style={{ width: '69%' }} />
                  </colgroup>
                  <tbody>
                    {lingkunganItems.map((item) => (
                      <tr key={item.label} style={{ border: 'none' }}>
                        <td style={{ border: 'none', padding: '4px 4px', fontWeight: 600, verticalAlign: 'top' }}>{item.label}</td>
                        <td style={{ border: 'none', padding: '4px 4px', textAlign: 'center', verticalAlign: 'top' }}>:</td>
                        <td style={{ border: 'none', padding: '4px 4px', verticalAlign: 'top', textAlign: 'justify' }}>{item.value}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}

            {pemanfaatanDigitalItems.length > 0 && (
              <>
                <h3 style={{ fontSize: '11.5pt', fontWeight: 'bold', borderBottom: '1.5px solid black', paddingBottom: '4px', marginBottom: '10px' }}>X. PEMANFAATAN DIGITAL</h3>
                <table className="borderless-layout" style={{ width: '100%', borderCollapse: 'collapse', border: 'none', marginBottom: '16px', tableLayout: 'fixed' }}>
                  <colgroup>
                    <col style={{ width: '28%' }} />
                    <col style={{ width: '3%' }} />
                    <col style={{ width: '69%' }} />
                  </colgroup>
                  <tbody>
                    {pemanfaatanDigitalItems.map((item) => (
                      <tr key={item.label} style={{ border: 'none' }}>
                        <td style={{ border: 'none', padding: '4px 4px', fontWeight: 600, verticalAlign: 'top' }}>{item.label}</td>
                        <td style={{ border: 'none', padding: '4px 4px', textAlign: 'center', verticalAlign: 'top' }}>:</td>
                        <td style={{ border: 'none', padding: '4px 4px', verticalAlign: 'top', textAlign: 'justify' }}>{item.value}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}
          </div>
        ))}

        {/* Langkah Pembelajaran Section */}
        <div style={{ marginBottom: '30px' }}>


          {/* Status progress per pertemuan — hanya untuk flow V1 sequential */}
          {!v2Mode && (() => {
            const totalRequested = formData.pertemuan?.length || 0;
            const generatedCount = safePertemuan.length;
            if (totalRequested > 1) {
              return (
                <div style={{
                  marginBottom: '12px',
                  padding: '8px 12px',
                  backgroundColor: generatedCount >= totalRequested ? '#dcfce7' : '#fef3c7',
                  border: '1px solid',
                  borderColor: generatedCount >= totalRequested ? '#16a34a' : '#d97706',
                  borderRadius: '4px',
                  fontSize: '0.9em',
                  fontWeight: 600,
                }} className="no-print">
                  Status: {generatedCount} dari {totalRequested} pertemuan selesai
                  {generatedCount < totalRequested && ' — gunakan tombol di bawah untuk melanjutkan.'}
                </div>
              );
            }
            return null;
          })()}

        {/* Check if we have data - always render as table */}
        {safePertemuan.length > 0 ? (
          <EditableSection
            sectionId="pertemuan"
            sectionLabel="Langkah Pembelajaran (Semua Pertemuan)"
            currentContent={safePertemuan}
            onEdit={handleOpenEditor('modul')}
          >
            {isNarasi ? (
              isRingkasan ? (
                <table
                  style={{
                    width: '100%',
                    borderCollapse: 'collapse',
                    border: '1px solid black',
                    tableLayout: 'fixed',
                  }}
                >
                  <colgroup>
                    <col style={{ width: '15%' }} />
                    <col style={{ width: '70%' }} />
                    <col style={{ width: '15%' }} />
                  </colgroup>
                  <thead>
                    <tr style={{ backgroundColor: '#e2e8f0' }}>
                      <th colSpan={3} style={{ border: '1px solid black', padding: '7px 8px', textAlign: 'left', fontWeight: 'bold', fontSize: '10.5pt' }}>
                        III. RINGKASAN KEGIATAN PEMBELAJARAN
                      </th>
                    </tr>
                    <tr style={{ backgroundColor: '#f1f5f9', textAlign: 'center', fontSize: '9.5pt' }}>
                      <th style={{ border: '1px solid black', padding: '6px' }}>PERTEMUAN</th>
                      <th style={{ border: '1px solid black', padding: '6px' }}>RINGKASAN LANGKAH (PENDAHULUAN, INTI, PENUTUP)</th>
                      <th style={{ border: '1px solid black', padding: '6px' }}>DURASI</th>
                    </tr>
                  </thead>
                  <tbody>
                    {safePertemuan.map((pertemuan, index) => {
                      const pAny = pertemuan as any;
                      const extractSintaks = (tahap: any): string[] => {
                        if (!tahap) return [];
                        if (Array.isArray(tahap.fase_pembelajaran)) {
                          return tahap.fase_pembelajaran.flatMap((f: any) =>
                            (f.sintaks || []).map((s: any) => s.sintaks).filter(Boolean)
                          );
                        }
                        if (Array.isArray(tahap.kegiatan)) {
                          return tahap.kegiatan.map((k: any) => k.sintaks || k.kegiatan).filter(Boolean);
                        }
                        return [];
                      };
                      const awalList = extractSintaks(pAny.tahap_awal);
                      const intiList = extractSintaks(pAny.tahap_inti);
                      const penutupList = extractSintaks(pAny.tahap_penutup);

                      return (
                        <tr key={`ringkasan-${index}`}>
                          <td style={{ border: '1px solid black', padding: '8px', textAlign: 'center', fontWeight: 'bold', verticalAlign: 'top' }}>
                            P{pertemuan.nomorPertemuan || index + 1}
                          </td>
                          <td style={{ border: '1px solid black', padding: '8px', fontSize: '9.5pt', lineHeight: 1.45, verticalAlign: 'top' }}>
                            <div style={{ marginBottom: '4px' }}>
                              <strong>Pendahuluan{pAny.tahap_awal?.durasi ? ` (${pAny.tahap_awal.durasi})` : ''}:</strong>{' '}
                              {awalList.length > 0 ? awalList.join('; ') : 'Orientasi, apersepsi, dan penyampaian tujuan pembelajaran.'}
                            </div>
                            <div style={{ marginBottom: '4px' }}>
                              <strong>Inti{pAny.tahap_inti?.durasi ? ` (${pAny.tahap_inti.durasi})` : ''}:</strong>{' '}
                              {intiList.length > 0 ? intiList.join(' → ') : (pAny.pemahaman_bermakna || formData.materi || 'Eksplorasi, diskusi, dan penerapan materi utama.')}
                            </div>
                            <div>
                              <strong>Penutup{pAny.tahap_penutup?.durasi ? ` (${pAny.tahap_penutup.durasi})` : ''}:</strong>{' '}
                              {penutupList.length > 0 ? penutupList.join('; ') : 'Refleksi, kesimpulan bersama, dan tindak lanjut.'}
                            </div>
                          </td>
                          <td style={{ border: '1px solid black', padding: '8px', textAlign: 'center', verticalAlign: 'top', fontWeight: 600 }}>
                            {pertemuan.durasi} Menit
                          </td>
                        </tr>
                      );
                    })}
                    <tr>
                      <td colSpan={3} style={{ border: '1px solid black', padding: '8px', fontSize: '9.5pt', backgroundColor: '#f8fafc' }}>
                        <strong>IV. ASESMEN:</strong> Diagnostik/Awal (pertanyaan pemantik &amp; kesiapan belajar), Formatif/Proses (observasi diskusi &amp; LKPD), serta Sumatif/Akhir (evaluasi pemahaman materi {formData.materi || 'utama'}).
                      </td>
                    </tr>
                  </tbody>
                </table>
              ) : (
                <div style={{ width: '100%' }}>
                  <div style={{ backgroundColor: '#e2e8f0', padding: '8px', fontWeight: 'bold', marginBottom: '16px', border: '1px solid black' }}>
                    XI. PENGALAMAN BELAJAR (LANGKAH PEMBELAJARAN)
                  </div>
                  {safePertemuan.map((pertemuan, index) =>
                    renderPertemuanAsNarasi(pertemuan, index, outputFormat, isDetailedFormat(pertemuan))
                  )}
                </div>
              )
            ) : (
            <table
              className={isDualMode ? 'dm-steps-table' : undefined}
              style={{
                width: '100%',
                borderCollapse: 'collapse',
                border: isDualMode ? '1px solid #cbd5e1' : '1px solid black',
                tableLayout: 'fixed',
              }}
            >
              <colgroup>
                <col style={{ width: '18%' }} />
                <col style={{ width: '67%' }} />
                <col style={{ width: '15%' }} />
              </colgroup>
              <thead>
                <tr style={{ backgroundColor: isDualMode ? '#1E293B' : '#e2e8f0' }}>
                  <th
                    colSpan={3}
                    style={{
                      border: isDualMode ? '1px solid #1E293B' : '1px solid black',
                      padding: '8px',
                      textAlign: 'left',
                      fontWeight: 'bold',
                      color: isDualMode ? '#ffffff' : undefined,
                    }}
                  >
                        XI. PENGALAMAN BELAJAR (LANGKAH PEMBELAJARAN)
                  </th>
                </tr>
                <tr style={{ backgroundColor: isDualMode ? '#1E293B' : '#f1f5f9', textAlign: 'center' }}>
                  <th style={{ border: isDualMode ? '1px solid #1E293B' : '1px solid black', padding: '6px', color: isDualMode ? '#ffffff' : undefined }}>TAHAP</th>
                  <th style={{ border: isDualMode ? '1px solid #1E293B' : '1px solid black', padding: '6px', color: isDualMode ? '#ffffff' : undefined }}>KEGIATAN & PRINSIP</th>
                  <th style={{ border: isDualMode ? '1px solid #1E293B' : '1px solid black', padding: '6px', color: isDualMode ? '#ffffff' : undefined }}>DURASI</th>
                </tr>
              </thead>
              <tbody>
                {safePertemuan.map((pertemuan, index) =>
                  isDetailedFormat(pertemuan)
                    ? renderDetailedPertemuanAsTableRows(pertemuan as PertemuanDataDetail, index, true, formData.modelPembelajaran)
                    : renderLangkahTable(pertemuan as PertemuanData, index, true)
                )}
              </tbody>
            </table>
            )}
          </EditableSection>
        ) : (
          // Fallback if no pertemuan data
          <div style={{ padding: '20px', textAlign: 'center', color: '#6b7280', border: '1px solid black' }}>
            Langkah pembelajaran akan muncul setelah generate modul
          </div>
        )}

        {/* Placeholder + tombol untuk pertemuan yang belum digenerate — hanya untuk flow V1 */}
        {!v2Mode && (() => {
          const generatedNomor = new Set(safePertemuan.map((p: any) => p?.nomorPertemuan));
          const pendingPertemuan = (formData.pertemuan || [])
            .map((p, idx) => ({ ...p, idx }))
            .filter((p) => !generatedNomor.has(p.nomorPertemuan));

          if (pendingPertemuan.length === 0) return null;

          return (
            <div style={{ marginTop: '16px' }} className="no-print">
              {pendingPertemuan.map((p) => (
                <div
                  key={`pending-${p.nomorPertemuan}`}
                  style={{
                    border: '2px dashed #CC5526',
                    borderRadius: '8px',
                    padding: '16px',
                    marginBottom: '12px',
                    backgroundColor: '#FFF7ED',
                    textAlign: 'center',
                  }}
                >
                  <div style={{ fontWeight: 'bold', marginBottom: '8px', color: '#CC5526' }}>
                    PERTEMUAN {p.nomorPertemuan} ({p.durasi} Menit) — Belum Digenerate
                  </div>
                  {onGeneratePertemuan && (
                    <button
                      onClick={() => onGeneratePertemuan(p.idx)}
                      disabled={generatingPertemuanIndex !== null}
                      style={{
                        padding: '8px 16px',
                        backgroundColor: '#CC5526',
                        color: 'white',
                        border: '2px solid black',
                        borderRadius: '6px',
                        fontWeight: 'bold',
                        cursor: generatingPertemuanIndex !== null ? 'not-allowed' : 'pointer',
                        opacity: generatingPertemuanIndex !== null ? 0.6 : 1,
                      }}
                    >
                      {generatingPertemuanIndex === p.idx
                        ? `Membuat Pertemuan ${p.nomorPertemuan}...`
                        : `Generate Pertemuan ${p.nomorPertemuan}`}
                    </button>
                  )}
                </div>
              ))}
            </div>
          );
        })()}
        </div>

        {/* Signature with NIP — hanya tampil jika modul lengkap */}
        {isModulComplete && (
          <table className="borderless-layout sig-block" style={{ width: '100%', borderCollapse: 'collapse', border: 'none', marginTop: '40px', pageBreakInside: 'avoid', breakInside: 'avoid' }}>
            <tbody>
              <tr style={{ border: 'none' }}>
              <td style={{ width: '50%', textAlign: 'center', verticalAlign: 'top', border: 'none', padding: '4px' }}>
                Mengetahui,
                <br />
                Kepala Sekolah
                <br />
                <br />
                <br />
                <br />
                <strong>{formData.kepalaSekolah || '...........................'}</strong>
                <br />
                <span style={{ fontSize: '10pt' }}>
                  NIP. {formData.nipKepalaSekolah || '..............................'}
                </span>
              </td>
              <td style={{ width: '50%', textAlign: 'center', verticalAlign: 'top', border: 'none', padding: '4px' }}>
                Guru Mata Pelajaran
                <br />
                <br />
                <br />
                <br />
                <br />
                <strong>{formData.namaPenyusun}</strong>
                <br />
                <span style={{ fontSize: '10pt' }}>
                  NIP. {formData.nipPenyusun || '..............................'}
                </span>
              </td>
            </tr>
          </tbody>
        </table>
        )}
        </>
        )}
      </div>

      {/* TAB CONTENT: LKPD - Natural Document Format */}
      {!isRingkasan && !isPanduan && lkpdData && (
        <div data-section="lkpd" style={{ ...getSectionStyle('lkpd'), pageBreakBefore: 'always', marginTop: '40px' }}>
          {/* Page Break - using div for compatibility */}
          <div style={{ pageBreakBefore: 'always' }} />
          
          {/* Header - Dual-Mode Lembar Siswa Banner OR Plain heading */}
          {isDualMode ? (
            <>
              {renderDualModeBanner({
                mode: 'siswa',
                eyebrow: `Pertemuan ${activePertemuanNum} — LKPD • ${formData.mataPelajaran} (${formattedKelasLabel})`,
                title: isEnglishSubject(formData.mataPelajaran)
                  ? 'STUDENT WORKSHEET (LKPD)'
                  : 'LEMBAR KERJA PESERTA DIDIK',
                subtitle: `Materi: ${formData.materi || formData.subMateri || '-'}`,
              })}
              {renderDualStudentStrip()}
            </>
          ) : (
            <>
              <h2 style={{ textAlign: 'center', fontWeight: 'bold', fontSize: '14pt', marginBottom: '4px' }}>
                {isEnglishSubject(formData.mataPelajaran) ? 'STUDENT WORKSHEET (LKPD)' : 'LEMBAR KERJA PESERTA DIDIK'}
              </h2>
              <p style={{ textAlign: 'center', fontSize: '10pt', marginBottom: '24px' }}>
                {isEnglishSubject(formData.mataPelajaran) ? 'Model: Deep Learning 2026' : 'Model: Deep Learning 2026'}
              </p>
            </>
          )}
          
          {/* All activities as natural flow */}
          {lkpdData.aktivitas_utama &&
            lkpdData.aktivitas_utama.map((act, i) => (
              <EditableSection
                key={`edit-lkpd-${i}`}
                sectionId={`aktivitas_utama.${i}`}
                sectionLabel={`${isEnglishSubject(formData.mataPelajaran) ? 'Activity' : 'Aktivitas'} ${i + 1}: ${act.judul}`}
                currentContent={act}
                onEdit={handleOpenEditor('lkpd')}
              >
              <div style={{ marginBottom: '24px' }}>
                {/* Judul Aktivitas */}
                <h3
                  style={
                    isDualMode
                      ? {
                          fontWeight: 800,
                          fontSize: '12pt',
                          marginBottom: '12px',
                          color: '#0C4A6E',
                          borderBottom: '1.5px solid #0369A1',
                          paddingBottom: '4px',
                        }
                      : { fontWeight: 'bold', fontSize: '12pt', marginBottom: '12px' }
                  }
                >
                  {act.judul}
                </h3>
                
                {/* Image ilustrasi aktivitas */}
                {onUpdateLkpdImage && includeImages ? (
                  <StimulusImageGenerator
                    prompt={`${act.judul}: ${act.instruksi?.slice(0, 200) || ''}`}
                    imageUrl={act.image || null}
                    onImageGenerated={(url) => onUpdateLkpdImage(url, i)}
                    size="small"
                  />
                ) : (
                  act.image && (
                    <img
                      src={act.image}
                      alt={`Ilustrasi ${act.judul}`}
                      style={{ maxWidth: '100%', maxHeight: '250px', marginBottom: '12px', display: 'block' }}
                    />
                  )
                )}

                
                {/* Teks Pendukung - jika ada */}
                {act.teks_pendukung && (
                  <div
                    className={isDualMode ? 'dm-reading-card' : undefined}
                    style={
                      isDualMode
                        ? {
                            backgroundColor: '#F0F9FF',
                            border: '1px solid #bae6fd',
                            borderLeft: '4px solid #0369A1',
                            padding: '12px 14px',
                            marginBottom: '12px',
                          }
                        : { backgroundColor: '#f9fafb', padding: '12px', marginBottom: '12px' }
                    }
                  >
                    <strong style={{ fontSize: '10pt', color: isDualMode ? '#0369A1' : '#4b5563' }}>
                      {isEnglishSubject(formData.mataPelajaran) ? 'Reading Text:' : 'Bacaan:'}
                    </strong>
                    <p style={{ textAlign: 'justify', whiteSpace: 'pre-line', marginTop: '8px', marginBottom: 0 }}>{mathFormatter(act.teks_pendukung)}</p>
                  </div>
                )}
                
                {/* Instruksi - with markdown table support */}
                {act.instruksi && renderInstruksiWithTable(act.instruksi, mathFormatter)}
                
                {/* Pertanyaan Kunci atau Area Kerja - table format for Word compatibility */}
                {act.pertanyaan_kunci ? (
                  act.pertanyaan_kunci.map((q, j) => (
                    <div key={j} style={{ marginBottom: '16px' }}>
                      <p style={{ fontWeight: 'bold', marginBottom: '8px' }}>{mathFormatter(q)}</p>
                      {/* Answer space - dotted lines for Dual-Mode Siswa, table box otherwise */}
                      {isDualMode ? (
                        <div className="dm-answer-box">
                          <span style={{ color: '#64748b', fontSize: '9pt', fontWeight: 600 }}>
                            {isEnglishSubject(formData.mataPelajaran) ? 'Answer:' : 'Jawaban:'}
                          </span>
                          <div className="dm-dotted-line" />
                          <div className="dm-dotted-line" />
                          <div className="dm-dotted-line" />
                          <div className="dm-dotted-line" />
                        </div>
                      ) : (
                        <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: '8px' }}>
                          <tbody>
                            <tr>
                              <td style={{ 
                                border: '1px solid #9ca3af', 
                                height: '80px', 
                                padding: '8px',
                                verticalAlign: 'top',
                                backgroundColor: '#fafafa'
                              }}>
                                <span style={{ color: '#9ca3af', fontSize: '9pt' }}>
                                  {isEnglishSubject(formData.mataPelajaran) ? 'Answer:' : 'Jawaban:'}
                                </span>
                                <br/><br/><br/><br/>
                              </td>
                            </tr>
                          </tbody>
                        </table>
                      )}
                    </div>
                  ))
                ) : isDualMode ? (
                  <div className="dm-answer-box">
                    <span style={{ color: '#0369A1', fontSize: '9.5pt', fontWeight: 700 }}>
                      {isEnglishSubject(formData.mataPelajaran) ? 'Student Workspace:' : 'Area Kerja Siswa:'}
                    </span>
                    <div className="dm-dotted-line" />
                    <div className="dm-dotted-line" />
                    <div className="dm-dotted-line" />
                    <div className="dm-dotted-line" />
                    <div className="dm-dotted-line" />
                  </div>
                ) : (
                  <table style={{ width: '100%', borderCollapse: 'collapse', marginTop: '8px' }}>
                    <tbody>
                      <tr>
                        <td style={{ 
                          border: '1px solid #9ca3af', 
                          height: '120px', 
                          padding: '8px',
                          verticalAlign: 'top',
                          backgroundColor: '#fafafa'
                        }}>
                          <span style={{ color: '#6b7280', fontSize: '10pt' }}>
                            {isEnglishSubject(formData.mataPelajaran) ? 'Student Workspace' : 'Area Kerja Siswa'}
                          </span>
                          <br/><br/><br/><br/><br/><br/>
                        </td>
                      </tr>
                    </tbody>
                  </table>
                )}
              </div>
              </EditableSection>
            ))}
        </div>
      )}

      {/* TAB CONTENT: ASESMEN - Natural Document Format */}
      {!isRingkasan && !isPanduan && asesmenData && (
        <div
          data-section="asesmen"
          style={{ ...getSectionStyle('asesmen'), pageBreakBefore: 'always', marginTop: '40px' }}
        >
          {/* Page Break - using div for compatibility */}
          <div style={{ pageBreakBefore: 'always' }} />
          
          {/* Main title - Dual-Mode Guru Banner OR Plain heading */}
          {isDualMode ? (
            renderDualModeBanner({
              mode: 'guru',
              eyebrow: `Pertemuan ${activePertemuanNum} — Asesmen • ${formData.mataPelajaran} (${formattedKelasLabel})`,
              title: 'INSTRUMEN ASESMEN PEMBELAJARAN',
              subtitle: `Materi: ${formData.materi || formData.subMateri || '-'}`,
            })
          ) : (
            <h2 style={{ textAlign: 'center', fontWeight: 'bold', fontSize: '14pt', textTransform: 'uppercase', marginBottom: '24px' }}>
              Instrumen Asesmen Pembelajaran
            </h2>
          )}

          {/* A. ASESMEN AWAL (Diagnostik) */}
          {asesmenData.asesmen_awal && (
            <div style={{ marginBottom: '24px' }}>
              <h3 style={{ fontWeight: 'bold', fontSize: '12pt', marginBottom: '8px' }}>
                A. ASESMEN AWAL PEMBELAJARAN (Diagnostik)
              </h3>
              <p style={{ fontStyle: 'italic', fontSize: '10pt', marginBottom: '8px' }}>
                {asesmenData.asesmen_awal.deskripsi}
              </p>
              <p style={{ marginBottom: '12px' }}>
                <strong>Metode:</strong> {asesmenData.asesmen_awal.metode}
              </p>
              
              {/* Pertanyaan Pemantik - TETAP TABEL karena data tabular */}
              {asesmenData.asesmen_awal.items && asesmenData.asesmen_awal.items.length > 0 && (
                <EditableSection
                  sectionId="asesmen_awal.items"
                  sectionLabel="Pertanyaan Diagnostik"
                  currentContent={asesmenData.asesmen_awal.items}
                  onEdit={handleOpenEditor('asesmen')}
                >
                <table style={{ width: '100%', borderCollapse: 'collapse', border: '1px solid black' }}>
                  <thead>
                    <tr style={{ backgroundColor: '#f1f5f9' }}>
                      <th style={{ border: '1px solid black', padding: '8px', width: '5%' }}>No</th>
                      <th style={{ border: '1px solid black', padding: '8px', width: '55%' }}>Pertanyaan Pemantik</th>
                      <th style={{ border: '1px solid black', padding: '8px', width: '40%' }}>Tujuan</th>
                    </tr>
                  </thead>
                  <tbody>
                    {asesmenData.asesmen_awal.items.map((item, i) => (
                      <tr key={i}>
                        <td style={{ border: '1px solid black', padding: '8px', textAlign: 'center' }}>{i + 1}</td>
                        <td style={{ border: '1px solid black', padding: '8px' }}>{formatRichText(item.pertanyaan)}</td>
                        <td style={{ border: '1px solid black', padding: '8px' }}>{formatRichText(item.tujuan)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </EditableSection>
              )}
            </div>
          )}

          {/* B. ASESMEN PROSES (Formatif) */}
          {asesmenData.asesmen_proses && (
            <div style={{ marginBottom: '24px' }}>
              <h3 style={{ fontWeight: 'bold', fontSize: '12pt', marginBottom: '8px' }}>
                B. ASESMEN PROSES PEMBELAJARAN (Formatif)
              </h3>
              <p style={{ fontStyle: 'italic', fontSize: '10pt', marginBottom: '8px' }}>
                {asesmenData.asesmen_proses.deskripsi}
              </p>
              <p style={{ marginBottom: '16px' }}>
                <strong>Metode:</strong> {asesmenData.asesmen_proses.metode}
              </p>

              {/* Aktivitas sebagai heading + paragraf */}
              {asesmenData.asesmen_proses.aktivitas?.map((akt, i) => (
                <div key={i} style={{ marginBottom: '16px' }}>
                  <h4 style={{ fontWeight: 'bold', marginBottom: '8px' }}>
                    Aktivitas {i + 1}: {akt.nama}
                  </h4>
                  <p style={{ marginBottom: '8px' }}>
                    <strong>Instruksi:</strong> {formatRichText(akt.instruksi)}
                  </p>
                  {akt.pertanyaan_diskusi && akt.pertanyaan_diskusi.length > 0 && (
                    <div style={{ marginBottom: '8px' }}>
                      <strong>Pertanyaan Diskusi:</strong>
                      <ul style={{ marginLeft: '20px', marginTop: '4px', listStyleType: 'disc' }}>
                        {akt.pertanyaan_diskusi.map((q, j) => (
                          <li key={j}>{formatRichText(q)}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {akt.kunci_jawaban && akt.kunci_jawaban.length > 0 && (
                    <div>
                      <strong>Kunci Jawaban:</strong>
                      <ul style={{ marginLeft: '20px', marginTop: '4px', listStyleType: 'disc' }}>
                        {akt.kunci_jawaban.map((k, j) => (
                          <li key={j}>{formatRichText(k)}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              ))}

              {/* Rubrik Proses - TETAP TABEL karena data tabular */}
              {asesmenData.asesmen_proses.rubrik && asesmenData.asesmen_proses.rubrik.length > 0 && (
                <EditableSection
                  sectionId="asesmen_proses.rubrik"
                  sectionLabel="Rubrik Penilaian Proses"
                  currentContent={asesmenData.asesmen_proses.rubrik}
                  onEdit={handleOpenEditor('asesmen')}
                >
                <div style={{ marginTop: '16px' }}>
                  <h4 style={{ fontWeight: 'bold', marginBottom: '8px' }}>
                    Rubrik Penilaian Proses
                  </h4>
                  <table style={{ width: '100%', borderCollapse: 'collapse', border: '1px solid black' }}>
                    <thead>
                      <tr style={{ backgroundColor: '#f1f5f9' }}>
                        <th style={{ border: '1px solid black', padding: '8px' }}>Aspek</th>
                        <th style={{ border: '1px solid black', padding: '8px' }}>Sangat Baik (4)</th>
                        <th style={{ border: '1px solid black', padding: '8px' }}>Baik (3)</th>
                        <th style={{ border: '1px solid black', padding: '8px' }}>Cukup (2)</th>
                        <th style={{ border: '1px solid black', padding: '8px' }}>Kurang (1)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {asesmenData.asesmen_proses.rubrik.map((r, i) => (
                        <tr key={i}>
                          <td style={{ border: '1px solid black', padding: '8px', fontWeight: 'bold' }}>{r.aspek}</td>
                          <td style={{ border: '1px solid black', padding: '8px' }}>{formatRichText(r.sangat_baik)}</td>
                          <td style={{ border: '1px solid black', padding: '8px' }}>{formatRichText(r.baik)}</td>
                          <td style={{ border: '1px solid black', padding: '8px' }}>{formatRichText(r.cukup)}</td>
                          <td style={{ border: '1px solid black', padding: '8px' }}>{formatRichText(r.kurang)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                </EditableSection>
              )}

              {/* Penilaian Diri - paragraf + list */}
              {asesmenData.asesmen_proses.penilaian_diri && asesmenData.asesmen_proses.penilaian_diri.length > 0 && (
                <EditableSection
                  sectionId="asesmen_proses.penilaian_diri"
                  sectionLabel="Penilaian Diri"
                  currentContent={asesmenData.asesmen_proses.penilaian_diri}
                  onEdit={handleOpenEditor('asesmen')}
                >
                  <div style={{ marginTop: '16px' }}>
                    <p style={{ fontWeight: 'bold', marginBottom: '4px' }}>📝 Penilaian Diri:</p>
                    <ul style={{ marginLeft: '20px', listStyleType: 'disc' }}>
                      {asesmenData.asesmen_proses.penilaian_diri.map((p, i) => (
                        <li key={i}>{formatRichText(p)}</li>
                      ))}
                    </ul>
                  </div>
                </EditableSection>
              )}

              {/* Penilaian Sejawat - paragraf + list */}
              {asesmenData.asesmen_proses.penilaian_sejawat && asesmenData.asesmen_proses.penilaian_sejawat.length > 0 && (
                <EditableSection
                  sectionId="asesmen_proses.penilaian_sejawat"
                  sectionLabel="Penilaian Sejawat"
                  currentContent={asesmenData.asesmen_proses.penilaian_sejawat}
                  onEdit={handleOpenEditor('asesmen')}
                >
                  <div style={{ marginTop: '12px' }}>
                    <p style={{ fontWeight: 'bold', marginBottom: '4px' }}>👥 Penilaian Sejawat:</p>
                    <ul style={{ marginLeft: '20px', listStyleType: 'disc' }}>
                      {asesmenData.asesmen_proses.penilaian_sejawat.map((p, i) => (
                        <li key={i}>{formatRichText(p)}</li>
                      ))}
                    </ul>
                  </div>
                </EditableSection>
              )}
            </div>
          )}

          {/* C. ASESMEN AKHIR (Sumatif) */}
          {asesmenData.asesmen_akhir && (
            <div style={{ marginBottom: '24px' }}>
              <h3 style={{ fontWeight: 'bold', fontSize: '12pt', marginBottom: '8px' }}>
                C. ASESMEN AKHIR PEMBELAJARAN (Sumatif)
              </h3>
              <p style={{ fontStyle: 'italic', fontSize: '10pt', marginBottom: '8px' }}>
                {asesmenData.asesmen_akhir.deskripsi}
              </p>
              <p style={{ marginBottom: '12px' }}>
                <strong>Metode:</strong> {asesmenData.asesmen_akhir.metode}
              </p>
              
              {/* Soal Uraian - TETAP TABEL karena data tabular */}
              {asesmenData.asesmen_akhir.soal && asesmenData.asesmen_akhir.soal.length > 0 && (
                <EditableSection
                  sectionId="asesmen_akhir.soal"
                  sectionLabel="Soal Uraian Sumatif"
                  currentContent={asesmenData.asesmen_akhir.soal}
                  onEdit={handleOpenEditor('asesmen')}
                >
                <div style={{ marginBottom: '16px' }}>
                  <h4 style={{ fontWeight: 'bold', marginBottom: '8px' }}>Soal Uraian</h4>
                  <table style={{ width: '100%', borderCollapse: 'collapse', border: '1px solid black' }}>
                    <thead>
                      <tr style={{ backgroundColor: '#f1f5f9' }}>
                        <th style={{ border: '1px solid black', padding: '8px', width: '5%' }}>No</th>
                        <th style={{ border: '1px solid black', padding: '8px', width: '45%' }}>Pertanyaan</th>
                        <th style={{ border: '1px solid black', padding: '8px', width: '40%' }}>Kunci Jawaban</th>
                        <th style={{ border: '1px solid black', padding: '8px', width: '10%' }}>Skor</th>
                      </tr>
                    </thead>
                    <tbody>
                      {asesmenData.asesmen_akhir.soal.map((s, i) => (
                        <tr key={i}>
                          <td style={{ border: '1px solid black', padding: '8px', textAlign: 'center' }}>{s.no}</td>
                          <td style={{ border: '1px solid black', padding: '8px' }}>{formatRichText(s.pertanyaan)}</td>
                          <td style={{ border: '1px solid black', padding: '8px' }}>{formatRichText(s.kunci_jawaban)}</td>
                          <td style={{ border: '1px solid black', padding: '8px', textAlign: 'center' }}>{s.skor}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                </EditableSection>
              )}

              {/* Rubrik Akhir - TETAP TABEL */}
              {asesmenData.asesmen_akhir.rubrik && asesmenData.asesmen_akhir.rubrik.length > 0 && (
                <div style={{ marginTop: '16px' }}>
                  <h4 style={{ fontWeight: 'bold', marginBottom: '8px' }}>Rubrik Penilaian Akhir</h4>
                  <table style={{ width: '100%', borderCollapse: 'collapse', border: '1px solid black' }}>
                    <thead>
                      <tr style={{ backgroundColor: '#f1f5f9' }}>
                        <th style={{ border: '1px solid black', padding: '8px' }}>Aspek</th>
                        <th style={{ border: '1px solid black', padding: '8px' }}>Sangat Baik (4)</th>
                        <th style={{ border: '1px solid black', padding: '8px' }}>Baik (3)</th>
                        <th style={{ border: '1px solid black', padding: '8px' }}>Cukup (2)</th>
                        <th style={{ border: '1px solid black', padding: '8px' }}>Kurang (1)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {asesmenData.asesmen_akhir.rubrik.map((r, i) => (
                        <tr key={i}>
                          <td style={{ border: '1px solid black', padding: '8px', fontWeight: 'bold' }}>{r.aspek}</td>
                          <td style={{ border: '1px solid black', padding: '8px' }}>{formatRichText(r.sangat_baik)}</td>
                          <td style={{ border: '1px solid black', padding: '8px' }}>{formatRichText(r.baik)}</td>
                          <td style={{ border: '1px solid black', padding: '8px' }}>{formatRichText(r.cukup)}</td>
                          <td style={{ border: '1px solid black', padding: '8px' }}>{formatRichText(r.kurang)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Pedoman Penskoran */}
              {asesmenData.asesmen_akhir.pedoman_penskoran && (
                <div style={{ marginTop: '16px' }}>
                  <p><strong>Pedoman Penskoran:</strong></p>
                  <p>Skor Total: {asesmenData.asesmen_akhir.pedoman_penskoran.skor_total}</p>
                  <p>Rumus Nilai: {asesmenData.asesmen_akhir.pedoman_penskoran.rumus_nilai}</p>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB CONTENT: BANK SOAL - Print-oriented document layout */}
      {!isRingkasan && !isPanduan && bankSoalData && (() => {
        // --- Local helpers (co-located; shared logic in @/lib/soal-format) ---
        const soalList = bankSoalData.daftar_soal || [];

        // Handwritten answer lines rendered as a presentational table.
        // Rationale: Word .doc collapses/ignores border-bottom on empty
        // <div>/<span> and on flex/grid layouts, but honours <td> borders
        // reliably. Inline `border:none` on the wrapper/cells overrides the
        // global `.document-preview td { border:1px solid black }` rule so
        // only the intended bottom border is visible.
        const answerLineTdStyle: React.CSSProperties = {
          border: 'none',
          borderBottom: isDualMode ? '1px dotted #94a3b8' : '1px solid #555',
          height: '28px',
          lineHeight: '28px',
          padding: 0,
          verticalAlign: 'bottom',
        };
        const answerTableStyle: React.CSSProperties = {
          width: '100%',
          borderCollapse: 'collapse',
          tableLayout: 'fixed',
          marginTop: '8px',
          border: 'none',
          breakInside: 'avoid',
          pageBreakInside: 'avoid',
        };
        const renderAnswerLines = (n: number) => {
          if (n <= 0) return null;
          const rows: React.ReactNode[] = [];
          for (let i = 0; i < n; i++) {
            rows.push(
              <tr key={i}>
                <td style={answerLineTdStyle}>{'\u00A0'}</td>
              </tr>,
            );
          }
          return (
            <table role="presentation" width="100%" style={answerTableStyle}>
              <tbody>{rows}</tbody>
            </table>
          );
        };
        // Isian Singkat: label "Jawaban:" + one line on the same row, using
        // a 2-column presentational table (same reasoning as above).
        const renderIsianLine = () => (
          <table
            role="presentation"
            width="100%"
            style={{ ...answerTableStyle, marginTop: '6px' }}
          >
            <tbody>
              <tr>
                <td
                  style={{
                    border: 'none',
                    width: '75px',
                    padding: '0 8px 2px 0',
                    verticalAlign: 'bottom',
                  }}
                >
                  Jawaban:
                </td>
                <td style={{ ...answerLineTdStyle, height: '22px', lineHeight: '22px' }}>
                  {'\u00A0'}
                </td>
              </tr>
            </tbody>
          </table>
        );

        // Every question is wrapped in a block that stays together on the
        // page (screen preview + print + Word HTML). `break-inside: avoid` +
        // legacy `page-break-inside: avoid` covers all engines.
        const blockKeep: React.CSSProperties = {
          breakInside: 'avoid',
          pageBreakInside: 'avoid',
          marginBottom: '18px',
        };

        const sectionTitleStyle: React.CSSProperties = {
          fontWeight: 'bold',
          fontSize: '12pt',
          textAlign: 'center',
          marginBottom: '12px',
          breakAfter: 'avoid',
          pageBreakAfter: 'avoid',
        };

        const tableStyle: React.CSSProperties = {
          width: '100%',
          borderCollapse: 'collapse',
          border: isDualMode ? '1px solid #cbd5e1' : '1px solid #000',
          marginBottom: '16px',
        };
        const thStyle: React.CSSProperties = {
          border: isDualMode ? '1px solid #1E293B' : '1px solid #000',
          padding: '6px 8px',
          backgroundColor: isDualMode ? '#1E293B' : '#e5e7eb',
          color: isDualMode ? '#ffffff' : undefined,
          fontWeight: 'bold',
          textAlign: 'left',
        };
        const tdStyle: React.CSSProperties = {
          border: isDualMode ? '1px solid #cbd5e1' : '1px solid #000',
          padding: '6px 8px',
          verticalAlign: 'top',
        };

        return (
        <div
          data-section="soal"
          style={{ ...getSectionStyle('soal'), pageBreakBefore: 'always', marginTop: '40px' }}
        >
          {/* ============ LEMBAR SOAL (MODE SISWA) ============ */}
          <div data-subsection="soal-siswa" className={isDualMode ? 'dual-siswa-zone' : undefined}>
            {isDualMode ? (
              <>
                {renderDualModeBanner({
                  mode: 'siswa',
                  eyebrow: `Pertemuan ${activePertemuanNum} — Evaluasi • ${formData.mataPelajaran} (${formattedKelasLabel})`,
                  title: 'LEMBAR SOAL EVALUASI',
                  subtitle: `Materi: ${formData.materi || formData.subMateri || '-'}`,
                })}
                {renderDualStudentStrip()}
              </>
            ) : (
              <h2 style={sectionTitleStyle}>LEMBAR SOAL</h2>
            )}

            {/* Stimulus utama */}
            {bankSoalData.stimulus && (
              <div
                className={isDualMode ? 'dm-reading-card' : undefined}
                style={
                  isDualMode
                    ? {
                        ...blockKeep,
                        border: '1px solid #bae6fd',
                        borderLeft: '4px solid #0369A1',
                        backgroundColor: '#F0F9FF',
                        padding: '12px 14px',
                        marginBottom: '20px',
                      }
                    : { ...blockKeep, padding: '4px 0', marginBottom: '20px' }
                }
              >
                <p style={{ fontWeight: 'bold', marginBottom: '8px', color: isDualMode ? '#0369A1' : undefined }}>
                  {getStimulusInstruction(isEnglishSubject(formData.mataPelajaran), getQuestionRange(soalList, null))}
                </p>

                {onUpdateStimulusImage && includeImages ? (
                  <StimulusImageGenerator
                    prompt={bankSoalData.stimulus}
                    imageUrl={bankSoalData.stimulus_image || null}
                    onImageGenerated={(url) => onUpdateStimulusImage(url)}
                    enableEnrich
                    pertanyaan={bankSoalData.stimulus}
                  />
                ) : (
                  bankSoalData.stimulus_image && (
                    <img
                      src={bankSoalData.stimulus_image}
                      alt="Ilustrasi stimulus"
                      style={{ maxWidth: '100%', maxHeight: '300px', marginBottom: '12px', display: 'block' }}
                    />
                  )
                )}

                <p style={{ textAlign: 'justify', margin: 0 }}>{mathFormatter(bankSoalData.stimulus)}</p>
              </div>
            )}

            {soalList.map((s: SoalItem, i: number) => {
              const group = classifySoal(s);
              const lines = computeAnswerLines(s);

              // Stimulus per-soal (multi-stimulus) — hanya render sekali di
              // soal pertama yang menunjukknya, dan diikat ke QuestionBlock
              // agar tidak terpisah dari soal.
              let stimulusBlock: React.ReactNode = null;
              if (bankSoalData.stimulus_list && s.stimulus_id) {
                const prev = i > 0 ? soalList[i - 1] : null;
                const show = !prev || prev.stimulus_id !== s.stimulus_id;
                if (show) {
                  const st = bankSoalData.stimulus_list.find((x) => x.id === s.stimulus_id);
                  if (st) {
                    stimulusBlock = (
                      <div style={{ marginBottom: '12px', ...blockKeep }}>
                        <p style={{ fontWeight: 'bold', marginBottom: '8px' }}>
                          {getStimulusInstruction(isEnglishSubject(formData.mataPelajaran), getQuestionRange(soalList, i))}
                        </p>
                        {onUpdateStimulusImage && includeImages ? (
                          <StimulusImageGenerator
                            prompt={st.teks}
                            imageUrl={st.image || null}
                            onImageGenerated={(url) => onUpdateStimulusImage(url, st.id)}
                            size="small"
                            enableEnrich
                            pertanyaan={st.teks}
                          />
                        ) : (
                          st.image && (
                            <img
                              src={st.image}
                              alt="Ilustrasi stimulus"
                              style={{ maxWidth: '100%', maxHeight: '250px', marginBottom: '10px', display: 'block' }}
                            />
                          )
                        )}
                        <p style={{ textAlign: 'justify', margin: 0 }}>{mathFormatter(st.teks)}</p>
                      </div>
                    );
                  }
                }
              }

              return (
                <div key={i} style={blockKeep}>
                  {stimulusBlock}

                  {/* Nomor bold + stem regular (bukan seluruh <p> bold) */}
                  <p style={{ margin: '0 0 6px 0', fontWeight: 'normal' }}>
                    <span style={{ fontWeight: 'bold' }}>{s.no}.</span>{' '}
                    <span style={{ fontWeight: 'normal' }}>{mathFormatter(s.pertanyaan)}</span>
                  </p>

                  {/* Gambar per-soal jika ditandai */}
                  {(s.requires_image || s.stimulus_image) && (
                    onUpdateSoalImage && includeImages ? (
                      <StimulusImageGenerator
                        prompt={s.stimulus_image_prompt || s.pertanyaan || ''}
                        imageUrl={s.stimulus_image || null}
                        onImageGenerated={(url) => onUpdateSoalImage(url, i)}
                        size="small"
                        enableEnrich
                        pertanyaan={s.pertanyaan}
                      />
                    ) : (
                      s.stimulus_image && (
                        <img
                          src={s.stimulus_image}
                          alt={`Ilustrasi soal ${s.no}`}
                          style={{ maxWidth: '100%', maxHeight: '250px', margin: '6px 0', display: 'block' }}
                        />
                      )
                    )
                  )}

                  {/* Pilihan Ganda */}
                  {group === 'pg' && s.opsi && s.opsi.length > 0 && (
                    <div style={{ marginLeft: '20px', marginTop: '4px' }}>
                      {s.opsi.map((opt, j) => {
                        const huruf = String.fromCharCode(65 + j);
                        const optText = opt.replace(/^[A-E]\.\s*/i, '');
                        return (
                          <p key={j} style={{ margin: '2px 0', fontWeight: 'normal' }}>
                            {huruf}. {mathFormatter(optText)}
                          </p>
                        );
                      })}
                    </div>
                  )}

                  {/* PG Kategori Benar/Salah */}
                  {group === 'complex' && s.pernyataan_benar_salah && s.pernyataan_benar_salah.length > 0 && (
                    <table style={{ ...tableStyle, width: '95%', marginLeft: '20px', marginTop: '6px' }}>
                      <thead>
                        <tr>
                          <th style={{ ...thStyle, width: '40px', textAlign: 'center' }}>No</th>
                          <th style={thStyle}>Pernyataan</th>
                          <th style={{ ...thStyle, width: '60px', textAlign: 'center' }}>Benar</th>
                          <th style={{ ...thStyle, width: '60px', textAlign: 'center' }}>Salah</th>
                        </tr>
                      </thead>
                      <tbody>
                        {s.pernyataan_benar_salah.map((p: PernyataanBenarSalah, idx: number) => (
                          <tr key={idx} style={{ breakInside: 'avoid', pageBreakInside: 'avoid' }}>
                            <td style={{ ...tdStyle, textAlign: 'center' }}>{idx + 1}</td>
                            <td style={tdStyle}>{mathFormatter(p.pernyataan)}</td>
                            <td style={{ ...tdStyle, textAlign: 'center' }}>○</td>
                            <td style={{ ...tdStyle, textAlign: 'center' }}>○</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}

                  {/* PG Multiple Choice Multiple Answer */}
                  {group === 'complex' && s.opsi && s.opsi.length > 0 && (
                    <div style={{ marginLeft: '20px', marginTop: '4px' }}>
                      {s.opsi.map((opt, j) => {
                        const huruf = String.fromCharCode(65 + j);
                        const optText = opt.replace(/^[A-E0-9]\.\s*/i, '');
                        return (
                          <p key={j} style={{ margin: '2px 0', fontWeight: 'normal' }}>
                            <span style={{ marginRight: '8px' }}>&#9744;</span>
                            {huruf}. {mathFormatter(optText)}
                          </p>
                        );
                      })}
                    </div>
                  )}

                  {/* Menjodohkan */}
                  {group === 'menjodohkan' && s.premis && s.premis.length > 0 && s.respon && s.respon.length > 0 && (
                    <table style={{ width: '95%', borderCollapse: 'collapse', marginLeft: '20px', marginTop: '6px' }}>
                      <tbody>
                        <tr>
                          <td style={{ width: '50%', verticalAlign: 'top', padding: '4px 8px' }}>
                            <p style={{ margin: '0 0 4px 0', fontWeight: 'bold' }}>Premis</p>
                            <ol style={{ margin: 0, paddingLeft: '20px', listStyleType: 'decimal' }}>
                              {s.premis.map((p, idx) => {
                                const t = p.replace(/^\d+\.\s*/i, '');
                                return <li key={idx} style={{ margin: '2px 0' }}>{mathFormatter(t)}</li>;
                              })}
                            </ol>
                          </td>
                          <td style={{ width: '50%', verticalAlign: 'top', padding: '4px 8px' }}>
                            <p style={{ margin: '0 0 4px 0', fontWeight: 'bold' }}>Respon</p>
                            <ol style={{ margin: 0, paddingLeft: '20px', listStyleType: 'upper-alpha' }}>
                              {s.respon.map((r, idx) => {
                                const t = r.replace(/^[A-Z]\.\s*/i, '');
                                return <li key={idx} style={{ margin: '2px 0' }}>{mathFormatter(t)}</li>;
                              })}
                            </ol>
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  )}

                  {/* Isian Singkat — label + garis dalam tabel presentasional */}
                  {group === 'isian' && (
                    <div style={{ marginLeft: '20px' }}>{renderIsianLine()}</div>
                  )}

                  {/* Uraian — garis jawaban adaptif (tabel presentasional) */}
                  {group === 'uraian' && (
                    <div style={{ marginLeft: '20px' }}>{renderAnswerLines(lines)}</div>
                  )}
                </div>
              );
            })}
          </div>

          {/* ============ PAGE BREAK ============ */}
          <div style={{ pageBreakBefore: 'always', breakBefore: 'page' }} />

          {/* ============ KISI-KISI / ANALISIS BUTIR SOAL (MODE GURU) ============ */}
          <div
            data-subsection="soal-kisi"
            className={isDualMode ? 'dual-guru-zone' : undefined}
            style={{ marginTop: '24px' }}
          >
            {isDualMode ? (
              renderDualModeBanner({
                mode: 'guru',
                eyebrow: `Pertemuan ${activePertemuanNum} — Pegangan Guru • ${formData.mataPelajaran}`,
                title: 'KISI-KISI / ANALISIS BUTIR SOAL',
                subtitle: `Materi: ${formData.materi || formData.subMateri || '-'}`,
              })
            ) : (
              <h2 style={sectionTitleStyle}>KISI-KISI / ANALISIS BUTIR SOAL</h2>
            )}
            <table style={tableStyle}>
              <thead>
                <tr>
                  <th style={{ ...thStyle, width: '6%', textAlign: 'center' }}>No</th>
                  <th style={{ ...thStyle, width: '22%' }}>Tipe Soal</th>
                  <th style={{ ...thStyle, width: '14%' }}>Level Kognitif</th>
                  <th style={thStyle}>Indikator Soal</th>
                  <th style={{ ...thStyle, width: '8%', textAlign: 'center' }}>Skor</th>
                </tr>
              </thead>
              <tbody>
                {soalList.map((s: SoalItem, i: number) => (
                  <tr key={i} style={{ breakInside: 'avoid', pageBreakInside: 'avoid' }}>
                    <td style={{ ...tdStyle, textAlign: 'center' }}>{s.no}</td>
                    <td style={tdStyle}>{s.tipe}</td>
                    <td style={{ ...tdStyle, textAlign: 'center' }}>{s.level_kognitif || '-'}</td>
                    <td style={tdStyle}>{s.indikator_soal || '-'}</td>
                    <td style={{ ...tdStyle, textAlign: 'center' }}>{s.skor}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* ============ KUNCI JAWABAN & PEMBAHASAN (MODE GURU) ============ */}
          <div
            data-subsection="soal-guru"
            className={isDualMode ? 'dual-guru-zone' : undefined}
            style={{ marginTop: '24px', pageBreakBefore: isDualMode ? 'always' : undefined }}
          >
            {isDualMode ? (
              renderDualModeBanner({
                mode: 'guru',
                eyebrow: `Pertemuan ${activePertemuanNum} — Pegangan Guru • ${formData.mataPelajaran}`,
                title: 'KUNCI JAWABAN DAN PEMBAHASAN',
                subtitle: 'Dokumen khusus pegangan guru, tidak untuk dibagikan kepada siswa',
              })
            ) : (
              <>
                <h2 style={sectionTitleStyle}>KUNCI JAWABAN DAN PEMBAHASAN</h2>
                <p style={{ fontSize: '10pt', color: '#4b5563', margin: '0 0 12px 0', textAlign: 'center' }}>
                  (Dokumen ini adalah pegangan guru, tidak untuk dibagikan kepada siswa)
                </p>
              </>
            )}

            {/* --- Kunci Objektif (Pilihan Ganda) --- */}
            {soalList.some((s) => classifySoal(s) === 'pg') && (
              <div style={{ marginBottom: '16px', ...blockKeep }}>
                <h3 style={{ fontWeight: 'bold', margin: '0 0 6px 0' }}>Pilihan Ganda</h3>
                <table style={tableStyle}>
                  <thead>
                    <tr>
                      <th style={{ ...thStyle, width: '10%', textAlign: 'center' }}>No</th>
                      <th style={{ ...thStyle, width: '20%', textAlign: 'center' }}>Kunci</th>
                      <th style={thStyle}>Pembahasan</th>
                      <th style={{ ...thStyle, width: '10%', textAlign: 'center' }}>Skor</th>
                    </tr>
                  </thead>
                  <tbody>
                    {soalList.filter((s) => classifySoal(s) === 'pg').map((s, i) => (
                      <tr key={i} style={{ breakInside: 'avoid', pageBreakInside: 'avoid' }}>
                        <td style={{ ...tdStyle, textAlign: 'center' }}>{s.no}</td>
                        <td style={{ ...tdStyle, textAlign: 'center', fontWeight: 'bold' }}>
                          {Array.isArray(s.kunci) ? s.kunci.join(', ') : String(s.kunci ?? '')}
                        </td>
                        <td style={tdStyle}>{s.pembahasan ? mathFormatter(s.pembahasan) : '-'}</td>
                        <td style={{ ...tdStyle, textAlign: 'center' }}>{s.skor}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {/* --- Kunci Kompleks (BS / MCMA / Kategori) --- */}
            {soalList.some((s) => classifySoal(s) === 'complex') && (
              <div style={{ marginBottom: '16px', ...blockKeep }}>
                <h3 style={{ fontWeight: 'bold', margin: '0 0 6px 0' }}>Pilihan Ganda Kompleks / Benar-Salah</h3>
                <table style={tableStyle}>
                  <thead>
                    <tr>
                      <th style={{ ...thStyle, width: '8%', textAlign: 'center' }}>No</th>
                      <th style={{ ...thStyle, width: '32%' }}>Kunci / Pernyataan Benar</th>
                      <th style={thStyle}>Pembahasan Singkat</th>
                      <th style={{ ...thStyle, width: '8%', textAlign: 'center' }}>Skor</th>
                    </tr>
                  </thead>
                  <tbody>
                    {soalList.filter((s) => classifySoal(s) === 'complex').map((s, i) => {
                      // Kalau BS, tampilkan daftar pernyataan + jawaban Benar/Salah
                      let kunciNode: React.ReactNode;
                      if (s.pernyataan_benar_salah && s.pernyataan_benar_salah.length > 0) {
                        kunciNode = (
                          <ol style={{ margin: 0, paddingLeft: '20px' }}>
                            {s.pernyataan_benar_salah.map((p, j) => (
                              <li key={j} style={{ margin: '2px 0' }}>
                                {mathFormatter(p.pernyataan)}{' — '}
                                <strong>{p.jawaban}</strong>
                              </li>
                            ))}
                          </ol>
                        );
                      } else if (Array.isArray(s.kunci)) {
                        kunciNode = (
                          <ul style={{ margin: 0, paddingLeft: '20px' }}>
                            {s.kunci.map((k, j) => (
                              <li key={j} style={{ margin: '2px 0' }}>{String(k)}</li>
                            ))}
                          </ul>
                        );
                      } else {
                        kunciNode = <span style={{ fontWeight: 'bold' }}>{String(s.kunci ?? '')}</span>;
                      }
                      return (
                        <tr key={i} style={{ breakInside: 'avoid', pageBreakInside: 'avoid' }}>
                          <td style={{ ...tdStyle, textAlign: 'center' }}>{s.no}</td>
                          <td style={tdStyle}>{kunciNode}</td>
                          <td style={tdStyle}>{s.pembahasan ? mathFormatter(s.pembahasan) : '-'}</td>
                          <td style={{ ...tdStyle, textAlign: 'center' }}>{s.skor}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {/* --- Kunci Menjodohkan --- */}
            {soalList.some((s) => classifySoal(s) === 'menjodohkan') && (
              <div style={{ marginBottom: '16px', ...blockKeep }}>
                <h3 style={{ fontWeight: 'bold', margin: '0 0 6px 0' }}>Menjodohkan</h3>
                <table style={tableStyle}>
                  <thead>
                    <tr>
                      <th style={{ ...thStyle, width: '8%', textAlign: 'center' }}>No</th>
                      <th style={thStyle}>Pasangan yang Benar</th>
                      <th style={{ ...thStyle, width: '10%', textAlign: 'center' }}>Skor</th>
                    </tr>
                  </thead>
                  <tbody>
                    {soalList.filter((s) => classifySoal(s) === 'menjodohkan').map((s, i) => {
                      const premis = s.premis || [];
                      const respon = s.respon || [];
                      const pairs = premis.map((p, idx) => ({
                        p: p.replace(/^\d+\.\s*/i, ''),
                        r: (respon[idx] || '').replace(/^[A-Z]\.\s*/i, ''),
                      }));
                      return (
                        <tr key={i} style={{ breakInside: 'avoid', pageBreakInside: 'avoid' }}>
                          <td style={{ ...tdStyle, textAlign: 'center' }}>{s.no}</td>
                          <td style={tdStyle}>
                            <ol style={{ margin: 0, paddingLeft: '20px' }}>
                              {pairs.map((pr, j) => (
                                <li key={j} style={{ margin: '2px 0' }}>
                                  {mathFormatter(pr.p)} <strong>→</strong> {mathFormatter(pr.r)}
                                </li>
                              ))}
                            </ol>
                          </td>
                          <td style={{ ...tdStyle, textAlign: 'center' }}>{s.skor}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {/* --- Kunci Isian Singkat --- */}
            {soalList.some((s) => classifySoal(s) === 'isian') && (
              <div style={{ marginBottom: '16px', ...blockKeep }}>
                <h3 style={{ fontWeight: 'bold', margin: '0 0 6px 0' }}>Isian Singkat</h3>
                <table style={tableStyle}>
                  <thead>
                    <tr>
                      <th style={{ ...thStyle, width: '8%', textAlign: 'center' }}>No</th>
                      <th style={{ ...thStyle, width: '30%' }}>Jawaban yang Diterima</th>
                      <th style={thStyle}>Pembahasan Singkat</th>
                      <th style={{ ...thStyle, width: '8%', textAlign: 'center' }}>Skor</th>
                    </tr>
                  </thead>
                  <tbody>
                    {soalList.filter((s) => classifySoal(s) === 'isian').map((s, i) => {
                      const alts = parseAlternatifJawaban(s.kunci);
                      return (
                        <tr key={i} style={{ breakInside: 'avoid', pageBreakInside: 'avoid' }}>
                          <td style={{ ...tdStyle, textAlign: 'center' }}>{s.no}</td>
                          <td style={tdStyle}>
                            {alts.length > 1 ? (
                              <ul style={{ margin: 0, paddingLeft: '18px' }}>
                                {alts.map((a, j) => (
                                  <li key={j} style={{ margin: '2px 0' }}>{mathFormatter(a)}</li>
                                ))}
                              </ul>
                            ) : (
                              <span style={{ fontWeight: 'bold' }}>{mathFormatter(alts[0] || '-')}</span>
                            )}
                          </td>
                          <td style={tdStyle}>{s.pembahasan ? mathFormatter(s.pembahasan) : '-'}</td>
                          <td style={{ ...tdStyle, textAlign: 'center' }}>{s.skor}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {/* --- Kunci Uraian (blok vertikal per nomor) --- */}
            {soalList.some((s) => classifySoal(s) === 'uraian') && (
              <div style={{ marginBottom: '16px' }}>
                <h3 style={{ fontWeight: 'bold', margin: '0 0 8px 0' }}>Uraian</h3>
                {soalList.filter((s) => classifySoal(s) === 'uraian').map((s, i) => {
                  const kunciStr = Array.isArray(s.kunci) ? s.kunci.join('\n') : String(s.kunci ?? '');
                  return (
                    <div
                      key={i}
                      style={{
                        ...blockKeep,
                        border: '1px solid #000',
                        padding: '10px 12px',
                        marginBottom: '10px',
                      }}
                    >
                      <p style={{ margin: '0 0 6px 0', fontWeight: 'bold' }}>Nomor {s.no}</p>
                      <p style={{ margin: '4px 0 2px 0', fontWeight: 'bold' }}>Jawaban ideal:</p>
                      <div style={{ margin: '0 0 6px 0', whiteSpace: 'pre-wrap' }}>
                        {kunciStr ? mathFormatter(kunciStr) : '-'}
                      </div>
                      {s.pembahasan && (
                        <>
                          <p style={{ margin: '4px 0 2px 0', fontWeight: 'bold' }}>Pembahasan:</p>
                          <div style={{ margin: '0 0 6px 0' }}>{mathFormatter(s.pembahasan)}</div>
                        </>
                      )}
                      <p style={{ margin: '4px 0 0 0' }}>
                        <span style={{ fontWeight: 'bold' }}>Skor maksimal:</span> {s.skor}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* ============ PEDOMAN PENILAIAN ============ */}
          {bankSoalData.pedoman_penilaian && (
            <div style={{ marginTop: '20px', padding: '12px', border: '1px solid #000', ...blockKeep }}>
              <h3 style={{ fontWeight: 'bold', margin: '0 0 8px 0' }}>Pedoman Penilaian</h3>
              <p style={{ margin: '2px 0' }}>
                <span style={{ fontWeight: 'bold' }}>Skor Maksimal:</span>{' '}
                {bankSoalData.pedoman_penilaian.skor_maksimal}
              </p>
              <p style={{ margin: '2px 0' }}>
                <span style={{ fontWeight: 'bold' }}>Rumus Nilai:</span>{' '}
                {bankSoalData.pedoman_penilaian.rumus}
              </p>
            </div>
          )}
        </div>
        );
      })()}


      {/* TAB CONTENT: MATERI - Natural Document Format */}
      {!isRingkasan && !isPanduan && materiData && (
        <div
          data-section="materi"
          style={{ ...getSectionStyle('materi'), pageBreakBefore: 'always', marginTop: '40px' }}
        >
          {/* Page Break - using div for compatibility */}
          <div style={{ pageBreakBefore: 'always' }} />
          
          {/* 1. HEADER - Dual-Mode Lembar Siswa Banner OR Natural heading */}
          {isDualMode ? (
            renderDualModeBanner({
              mode: 'siswa',
              eyebrow: `Pertemuan ${activePertemuanNum} — Bahan Bacaan • ${formData.mataPelajaran} (${formattedKelasLabel})`,
              title: materiData.judul_materi,
              subtitle: `Materi: ${formData.materi || formData.subMateri || '-'}`,
            })
          ) : (
            <h2 style={{ 
              textAlign: 'center', 
              fontWeight: 'bold', 
              fontSize: '18pt', 
              color: '#CC5526',
              textTransform: 'uppercase',
              marginBottom: '24px'
            }}>
              📚 {materiData.judul_materi}
            </h2>
          )}
          
          {/* Header image ilustrasi */}
          {onUpdateMateriImage && includeImages ? (
            <div style={{ float: 'right', marginLeft: '16px', marginBottom: '16px', width: '300px' }}>
              <StimulusImageGenerator
                prompt={`${materiData.judul_materi}: ${materiData.pendahuluan?.slice(0, 150) || ''}`}
                imageUrl={materiData.header_image || null}
                onImageGenerated={(url) => onUpdateMateriImage(url, -1, true)}
                size="small"
              />
            </div>
          ) : (
            materiData.header_image && (
              <img
                src={materiData.header_image}
                alt="Ilustrasi materi"
                style={{
                  maxWidth: '300px',
                  float: 'right',
                  marginLeft: '16px',
                  marginBottom: '16px',
                  width: '33%',
                }}
              />
            )
          )}

          
          {/* Legacy ilustrasi jika ada */}
          {generatedImage && !materiData.header_image && (
            <img
              src={generatedImage}
              alt="Ilustrasi"
              style={{
                maxWidth: '300px',
                float: 'right',
                marginLeft: '16px',
                marginBottom: '16px',
                width: '33%'
              }}
            />
          )}
          
          {/* 2. PENDAHULUAN - Natural heading + paragraph */}
          <EditableSection
            sectionId="pendahuluan"
            sectionLabel="Pendahuluan Materi"
            currentContent={materiData.pendahuluan}
            onEdit={handleOpenEditor('materi')}
          >
          <h3 style={{ fontWeight: 'bold', fontSize: '14pt', marginBottom: '8px' }}>
            📖 Pendahuluan
          </h3>
          <p style={{ textAlign: 'left', lineHeight: '1.8', marginBottom: '24px' }}>
            {mathFormatter(materiData.pendahuluan)}
          </p>
          </EditableSection>
          
          {/* 3. ISI MATERI - Modern Learning Module v2 with Visual Chunking */}
          {materiData.isi_materi.map((sec, i) => (
            <EditableSection
              key={`edit-materi-${i}`}
              sectionId={`isi_materi.${i}`}
              sectionLabel={`Sub-bab: ${sec.sub_judul}`}
              currentContent={sec}
              onEdit={handleOpenEditor('materi')}
            >
            <div
              style={
                isDualMode
                  ? {
                      border: '1px solid #bae6fd',
                      borderLeft: '4px solid #0369A1',
                      borderRadius: '6px',
                      padding: '16px',
                      marginBottom: '20px',
                      backgroundColor: '#ffffff',
                    }
                  : {
                      border: '1px solid #E5E7EB',
                      borderRadius: '8px',
                      padding: '16px',
                      marginBottom: '20px',
                    }
              }
            >
              {/* Card Header with Badge Number */}
              <div style={{ 
                marginBottom: '12px',
                paddingBottom: '8px',
                borderBottom: isDualMode ? '1.5px solid #0369A1' : '2px solid #CC5526',
                display: 'flex',
                alignItems: 'center'
              }}>
                <span style={{
                  display: 'inline-block',
                  backgroundColor: isDualMode ? '#0369A1' : '#CC5526',
                  color: 'white',
                  width: '24px',
                  height: '24px',
                  borderRadius: '4px',
                  textAlign: 'center',
                  lineHeight: '24px',
                  fontSize: '12px',
                  fontWeight: 'bold',
                  marginRight: '8px',
                  flexShrink: 0,
                }}>
                  {i + 1}
                </span>
                <span style={{ 
                  color: isDualMode ? '#0C4A6E' : '#CC5526', 
                  fontWeight: 'bold', 
                  fontSize: '13pt' 
                }}>
                  {sec.sub_judul}
                </span>
              </div>
              
              {/* Image per sub-bab */}
              {onUpdateMateriImage && includeImages && i < 4 ? (
                <div style={{ float: 'left', marginRight: '12px', marginBottom: '8px', maxWidth: '200px' }}>
                  <StimulusImageGenerator
                    prompt={`${sec.sub_judul}: ${(sec.penjelasan_detail || sec.uraian || '').slice(0, 100)}`}
                    imageUrl={sec.image || null}
                    onImageGenerated={(url) => onUpdateMateriImage(url, i, false)}
                    size="small"
                  />
                </div>
              ) : (
                sec.image && (
                  <img
                    src={sec.image}
                    alt={`Ilustrasi ${sec.sub_judul}`}
                    style={{ maxWidth: '200px', float: 'left', marginRight: '12px', marginBottom: '8px' }}
                  />
                )
              )}


              {/* NEW LAYOUT: Check for new granular fields */}
              {sec.poin_utama ? (
                <>
                  {/* Highlight Box - Poin Utama with Left Border Accent */}
                  <div
                    className={isDualMode ? 'dm-reading-card' : undefined}
                    style={
                      isDualMode
                        ? {
                            border: '1px solid #bae6fd',
                            borderLeft: '4px solid #0369A1',
                            backgroundColor: '#F0F9FF',
                            padding: '12px 14px',
                            marginBottom: '12px',
                            color: '#0C4A6E',
                          }
                        : {
                            borderLeft: '4px solid #CC5526',
                            backgroundColor: '#FFF7ED',
                            padding: '12px 14px',
                            marginBottom: '12px',
                            borderRadius: '0 6px 6px 0',
                          }
                    }
                  >
                    <span style={{ fontWeight: '600', fontSize: '11pt' }}>
                      {isDualMode ? mathFormatter(sec.poin_utama) : <>🎯 {mathFormatter(sec.poin_utama)}</>}
                    </span>
                  </div>

                  {/* Penjelasan Detail - supports HTML from AI */}
                  <div 
                    style={{ textAlign: 'left', lineHeight: '1.8', marginBottom: '12px' }}
                    dangerouslySetInnerHTML={{ __html: formatMathAndHtml(sec.penjelasan_detail) }}
                  />

                  {/* Example Box - Contoh Konkret / Bedah Teks */}
                  {sec.contoh_konkret && (
                    <div
                      className={isDualMode ? 'dm-amber-card' : undefined}
                      style={
                        isDualMode
                          ? {
                              border: '1px solid #fde68a',
                              borderLeft: '4px solid #D97706',
                              backgroundColor: '#FFFBEB',
                              padding: '12px 14px',
                              marginBottom: '8px',
                            }
                          : {
                              backgroundColor: '#F3F4F6',
                              padding: '12px 14px',
                              marginBottom: '8px',
                              borderRadius: '6px',
                            }
                      }
                    >
                      <div style={{ fontWeight: '700', marginBottom: '6px', color: isDualMode ? '#B45309' : undefined }}>
                        {sec.sub_judul?.toLowerCase().includes('model teks') ? 'Analisis Struktur:' : 'Bedah Contoh:'}
                      </div>
                      <div 
                        style={{ lineHeight: '1.7' }}
                        dangerouslySetInnerHTML={{ __html: formatMathAndHtml(sec.contoh_konkret) }}
                      />
                    </div>
                  )}

                  {/* Istilah Penting Badge */}
                  {sec.istilah_penting && (
                    <div style={{ marginTop: '8px' }}>
                      <span style={{ 
                        display: 'inline-block',
                        backgroundColor: '#FEFCE8', 
                        padding: '4px 10px', 
                        borderRadius: '12px',
                        fontSize: '10pt',
                        fontWeight: '600'
                      }}>
                        🔑 {sec.istilah_penting}
                      </span>
                    </div>
                  )}
                </>
              ) : (
                /* LEGACY LAYOUT: backward compat for old data with only uraian */
                <p style={{ textAlign: 'left', lineHeight: '1.8' }}>
                  {mathFormatter(sec.uraian)}
                </p>
              )}
              
              <div style={{ clear: 'both' }} />
            </div>
            </EditableSection>
          ))}
          
          {/* 4. FAKTA UNIK - Natural heading + highlighted paragraph */}
          {materiData.fakta_unik && (
            <div
              className={isDualMode ? 'dm-amber-card' : undefined}
              style={
                isDualMode
                  ? {
                      marginTop: '24px',
                      border: '1px solid #fde68a',
                      borderLeft: '4px solid #D97706',
                      backgroundColor: '#FFFBEB',
                      padding: '12px 14px',
                    }
                  : { marginTop: '24px' }
              }
            >
              <h3 style={{ fontWeight: 'bold', fontSize: isDualMode ? '12pt' : '14pt', marginBottom: '8px', color: isDualMode ? '#B45309' : undefined }}>
                Tahukah Kamu?
              </h3>
              <p style={{ textAlign: 'left', lineHeight: '1.8', backgroundColor: isDualMode ? 'transparent' : '#FEFCE8', padding: isDualMode ? 0 : '12px', margin: 0 }}>
                {mathFormatter(materiData.fakta_unik)}
              </p>
            </div>
          )}
          
          {/* 5. GLOSARIUM - TETAP TABEL karena data tabular 2 kolom */}
          {materiData.glosarium && materiData.glosarium.length > 0 && (
            <div style={{ marginTop: '24px' }}>
              <h3 style={{ fontWeight: 'bold', fontSize: '14pt', marginBottom: '12px' }}>
                📖 Glosarium
              </h3>
              <table style={{ width: '100%', borderCollapse: 'collapse', border: '1px solid #E5E7EB' }}>
                <thead>
                  <tr style={{ backgroundColor: '#F3F4F6' }}>
                    <th style={{ border: '1px solid #E5E7EB', padding: '8px', textAlign: 'left', width: '30%' }}>Istilah</th>
                    <th style={{ border: '1px solid #E5E7EB', padding: '8px', textAlign: 'left' }}>Definisi</th>
                  </tr>
                </thead>
                <tbody>
                  {materiData.glosarium.map((g: { istilah: string; definisi: string }, i: number) => (
                    <tr key={i}>
                      <td style={{ border: '1px solid #E5E7EB', padding: '8px', fontWeight: 'bold' }}>
                        {g.istilah}
                      </td>
                      <td style={{ border: '1px solid #E5E7EB', padding: '8px' }}>
                        {g.definisi}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          
          {/* 6. REFERENSI - Natural heading + list */}
          {materiData.referensi && materiData.referensi.length > 0 && (
            <div style={{ marginTop: '24px' }}>
              <h3 style={{ fontWeight: 'bold', fontSize: '11pt', marginBottom: '8px' }}>
                📚 Referensi
              </h3>
              <ul style={{ margin: 0, paddingLeft: '20px', fontSize: '10pt' }}>
                {materiData.referensi.map((r: string, i: number) => (
                  <li key={i}>{r}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      {/* TAB CONTENT: TINDAK LANJUT */}
      {!isRingkasan && !isPanduan && tindakLanjutData && (
        <div
          data-section="tindakLanjut"
          style={{ ...getSectionStyle('tindakLanjut'), pageBreakBefore: 'always', marginTop: '40px' }}
        >
          {isDualMode ? (
            renderDualModeBanner({
              mode: 'guru',
              eyebrow: `Pertemuan ${activePertemuanNum} — Tindak Lanjut • ${formData.mataPelajaran} (${formattedKelasLabel})`,
              title: 'REFLEKSI & TINDAK LANJUT',
              subtitle: `Materi: ${formData.materi || formData.subMateri || '-'}`,
            })
          ) : (
            <h2 style={{ textAlign: 'center', fontWeight: 'bold', fontSize: '14pt', marginBottom: '20px', textTransform: 'uppercase' }}>Refleksi & Tindak Lanjut</h2>
          )}
          <EditableSection
            sectionId="remedial"
            sectionLabel="Remedial"
            currentContent={tindakLanjutData.remedial}
            onEdit={handleOpenEditor('tindakLanjut')}
          >
            <table style={{ width: '100%', borderCollapse: 'collapse', border: isDualMode ? '1px solid #cbd5e1' : '1px solid black', marginBottom: '16px' }}>
              <thead>
                <tr style={{ backgroundColor: isDualMode ? '#1E293B' : '#fecaca' }}>
                  <th style={{ border: isDualMode ? '1px solid #1E293B' : '1px solid black', padding: '10px 12px', color: isDualMode ? '#ffffff' : undefined, textAlign: isDualMode ? 'left' : 'center' }}>Remedial</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td style={{ border: isDualMode ? '1px solid #cbd5e1' : '1px solid black', padding: '14px 16px', verticalAlign: 'top' }}>
                    {formatRichText(tindakLanjutData.remedial)}
                  </td>
                </tr>
              </tbody>
            </table>
          </EditableSection>
          <EditableSection
            sectionId="pengayaan"
            sectionLabel="Pengayaan"
            currentContent={tindakLanjutData.pengayaan}
            onEdit={handleOpenEditor('tindakLanjut')}
          >
            <table style={{ width: '100%', borderCollapse: 'collapse', border: isDualMode ? '1px solid #cbd5e1' : '1px solid black' }}>
              <thead>
                <tr style={{ backgroundColor: isDualMode ? '#1E293B' : '#d1fae5' }}>
                  <th style={{ border: isDualMode ? '1px solid #1E293B' : '1px solid black', padding: '10px 12px', color: isDualMode ? '#ffffff' : undefined, textAlign: isDualMode ? 'left' : 'center' }}>Pengayaan</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td style={{ border: isDualMode ? '1px solid #cbd5e1' : '1px solid black', padding: '14px 16px', verticalAlign: 'top' }}>
                    {formatRichText(tindakLanjutData.pengayaan)}
                  </td>
                </tr>
              </tbody>
            </table>
          </EditableSection>
        </div>
      )}

      {/* Section Editor Sheet */}
      {onUpdateSection && (
        <SectionEditor
          isOpen={editorOpen}
          onClose={() => setEditorOpen(false)}
          sectionId={editingSectionId}
          sectionLabel={editingSectionLabel}
          currentContent={editingSectionContent}
          onSave={handleSaveSection}
          formContext={formContext}
        />
      )}

      {/* AI Chat Revision Trigger & Drawer (hidden during export/print) */}
      {!isExportMode && onUpdateSection && revisableSections.length > 0 && (
        <>
          <RppChatFloatingTrigger onClick={() => setChatRevisionOpen(true)} />
          <RppChatRevisionPanel
            open={chatRevisionOpen}
            onOpenChange={setChatRevisionOpen}
            activeTab={activeTab}
            sections={revisableSections}
            onApplyPatch={handleApplyChatPatch}
            formContext={{
              mataPelajaran: formContext?.mataPelajaran || formData?.mataPelajaran,
              materi: formContext?.materi || formData?.materi,
              kelas: formContext?.kelas || formData?.kelas,
              fase: formData?.fase,
            }}
          />
        </>
      )}
    </div>
  );
};
