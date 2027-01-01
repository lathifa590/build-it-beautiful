import { Link } from 'react-router-dom';
import { ArrowRight, Sparkles, Check, X, Star } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface PricingFeature {
  label: string;
  lite: boolean | string;
  standar: boolean | string;
  pro: boolean | string;
  highlightPro?: boolean;
}

const PRICING_FEATURES: PricingFeature[] = [
  {
    label: 'Masa Aktif Akses Penuh',
    lite: 'Akses 6 Bulan Penuh',
    standar: 'Akses 1 Tahun Penuh',
    pro: 'Akses 1 Tahun Penuh',
  },
  {
    label: 'Mode Cepat (RPP, LKPD, Asesmen, Soal, Materi)',
    lite: true,
    standar: true,
    pro: true,
  },
  {
    label: 'Audit RPP Otomatis (Audit Cepat Gratis + AI & Perbaiki)',
    lite: true,
    standar: true,
    pro: true,
  },
  {
    label: 'Revisi RPP via Chat AI (Review Diff & Undo)',
    lite: true,
    standar: true,
    pro: true,
  },
  {
    label: '9 Pilihan Layout (Dual-Mode Guru/Siswa, 1 Hal, Quick Guide)',
    lite: true,
    standar: true,
    pro: true,
  },
  {
    label: 'Kurikulum Merdeka (Deep Learning), KBC & KKA/7KAIH',
    lite: true,
    standar: true,
    pro: true,
  },
  {
    label: 'Modul Multi-Pertemuan & Export DOCX Equation',
    lite: true,
    standar: true,
    pro: true,
  },
  {
    label: 'Akses Program Afiliasi (Komisi Penjualan)',
    lite: false,
    standar: true,
    pro: true,
  },
  {
    label: 'Mode Workspace (Prota, Prosem, KKTP & Jadwal)',
    lite: false,
    standar: false,
    pro: true,
    highlightPro: true,
  },
  {
    label: 'Tracking Progress Prosem & Alokasi JP',
    lite: false,
    standar: false,
    pro: true,
    highlightPro: true,
  },
  {
    label: 'Penyimpanan Dokumen Reusable (Cloud)',
    lite: false,
    standar: false,
    pro: true,
    highlightPro: true,
  },
  {
    label: 'Toko Digital (Jual Modul Ajar Sendiri)',
    lite: false,
    standar: false,
    pro: true,
    highlightPro: true,
  },
  {
    label: 'Blog SEO & Marketing Otomatis',
    lite: false,
    standar: false,
    pro: true,
    highlightPro: true,
  },
  {
    label: 'Dukungan Prioritas',
    lite: false,
    standar: false,
    pro: true,
    highlightPro: true,
  },
];

const FeatureListItem = ({
  feature,
  value,
  isProCard = false,
}: {
  feature: PricingFeature;
  value: boolean | string;
  isProCard?: boolean;
}) => {
  const included = Boolean(value);
  const text = typeof value === 'string' ? value : feature.label;

  return (
    <li className="flex items-start gap-2.5">
      {included ? (
        <span
          className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${
            isProCard && feature.highlightPro
              ? 'bg-primary/15 text-primary'
              : 'bg-emerald-500/15 text-emerald-600'
          }`}
        >
          <Check className="w-3.5 h-3.5 stroke-[2.75]" />
        </span>
      ) : (
        <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground/60">
          <X className="w-3.5 h-3.5 stroke-[2.5]" />
        </span>
      )}
      <span
        className={`text-sm leading-snug ${
          included
            ? isProCard && feature.highlightPro
              ? 'text-foreground font-semibold'
              : 'text-foreground'
            : 'text-muted-foreground/55 line-through'
        }`}
      >
        {text}
      </span>
    </li>
  );
};

export const CTASection = () => {
  return (
    <section id="harga" className="py-16 md:py-24 relative overflow-hidden">
      {/* Background */}
      <div className="absolute inset-0 bg-gradient-to-br from-primary/5 via-background to-blue-500/5" />
      <div className="absolute inset-0 bg-grid-pattern opacity-30" />

      <div className="relative max-w-6xl mx-auto px-4 md:px-6 text-center">
        {/* Badge */}
        <div className="inline-flex items-center gap-2 px-4 py-2 bg-primary/10 border-2 border-primary/30 rounded-full mb-6">
          <Sparkles className="w-4 h-4 text-primary" />
          <span className="text-sm font-bold text-primary">Pilih Paket Anda</span>
        </div>

        {/* Headline */}
        <h2 className="text-3xl md:text-4xl lg:text-5xl font-extrabold text-foreground mb-6">
          Siap Menyiapkan Administrasi{' '}
          <span className="text-primary">Pembelajaran?</span>
        </h2>

        {/* Subheadline */}
        <p className="text-lg md:text-xl text-muted-foreground mb-12 max-w-2xl mx-auto">
          Bandingkan langsung fitur tiap paket. Paket Pro membuka <strong>100% seluruh fitur</strong> dari Mode Cepat, Revisi Chat AI, hingga Manajemen Workspace &amp; Toko Digital.
        </p>

        {/* Pricing Cards Grid */}
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-8 max-w-6xl mx-auto mb-8 text-left items-stretch">
          {/* Paket Lite */}
          <div className="flex flex-col bg-card border-2 border-foreground rounded-2xl shadow-brutal p-6 md:p-7">
            <div className="mb-4">
              <h3 className="text-2xl font-bold text-foreground">Paket Lite</h3>
              <p className="text-sm text-muted-foreground">Cocok bagi yang mau coba-coba dulu</p>
            </div>

            <div className="flex items-baseline gap-2 mb-1">
              <span className="text-4xl font-extrabold text-foreground">Rp 99.000</span>
              <span className="text-sm font-bold text-muted-foreground">/ 6 bulan</span>
            </div>
            <p className="text-xs text-muted-foreground mb-5 pb-5 border-b border-foreground/10">
              Setara dengan Rp 16.500 / bulan
            </p>

            <ul className="space-y-3 mb-8 flex-1">
              {PRICING_FEATURES.map((f) => (
                <FeatureListItem key={f.label} feature={f} value={f.lite} />
              ))}
            </ul>

            <Link to="/checkout?package=lite" className="block mt-auto">
              <Button
                variant="outline"
                className="w-full text-base px-6 py-6 border-2 border-foreground shadow-brutal-sm hover:shadow-brutal-hover hover:translate-x-[2px] hover:translate-y-[2px] transition-all bg-card"
              >
                Pilih Paket Lite
              </Button>
            </Link>
          </div>

          {/* Paket Standar */}
          <div className="flex flex-col bg-card border-2 border-foreground rounded-2xl shadow-brutal p-6 md:p-7">
            <div className="mb-4">
              <h3 className="text-2xl font-bold text-foreground">Paket Standar</h3>
              <p className="text-sm text-muted-foreground">Cocok untuk kebutuhan instan setahun</p>
            </div>

            <div className="flex items-baseline gap-2 mb-1">
              <span className="text-4xl font-extrabold text-foreground">Rp 149.000</span>
              <span className="text-sm font-bold text-muted-foreground">/ tahun</span>
            </div>
            <p className="text-xs text-muted-foreground mb-5 pb-5 border-b border-foreground/10">
              Setara dengan Rp 12.400 / bulan
            </p>

            <ul className="space-y-3 mb-8 flex-1">
              {PRICING_FEATURES.map((f) => (
                <FeatureListItem key={f.label} feature={f} value={f.standar} />
              ))}
            </ul>

            <Link to="/checkout?package=standar" className="block mt-auto">
              <Button
                variant="outline"
                className="w-full text-base px-6 py-6 border-2 border-foreground shadow-brutal-sm hover:shadow-brutal-hover hover:translate-x-[2px] hover:translate-y-[2px] transition-all bg-card"
              >
                Pilih Paket Standar
              </Button>
            </Link>
          </div>

          {/* Paket Pro */}
          <div className="relative flex flex-col bg-card border-4 border-primary rounded-2xl shadow-[8px_8px_0px_0px_hsl(var(--primary))] p-6 md:p-7 lg:-translate-y-3">
            <div className="absolute -top-5 left-1/2 -translate-x-1/2 bg-primary text-primary-foreground px-4 py-1 rounded-full text-sm font-bold flex items-center gap-2 border-2 border-foreground whitespace-nowrap">
              <Star className="w-4 h-4 fill-current" />
              Rekomendasi Utama
            </div>

            <div className="mb-4 pt-2">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-2xl font-bold text-foreground">Paket Pro</h3>
                <span className="px-2 py-0.5 rounded-full text-[11px] font-extrabold bg-emerald-500/15 text-emerald-700 border border-emerald-500/30">
                  Semua Fitur ✓
                </span>
              </div>
              <p className="text-sm text-muted-foreground">Untuk manajemen jangka panjang &amp; monetisasi</p>
            </div>

            <div className="flex items-baseline gap-2 mb-1">
              <span className="text-4xl font-extrabold text-foreground">Rp 197.000</span>
              <span className="text-sm font-bold text-muted-foreground">/ tahun</span>
            </div>
            <p className="text-xs text-muted-foreground mb-5 pb-5 border-b border-foreground/10">
              Setara dengan Rp 16.400 / bulan
            </p>

            <ul className="space-y-3 mb-8 flex-1">
              {PRICING_FEATURES.map((f) => (
                <FeatureListItem key={f.label} feature={f} value={f.pro} isProCard />
              ))}
            </ul>

            <Link to="/checkout?package=pro" className="block mt-auto">
              <Button
                className="w-full text-base px-6 py-6 border-2 border-foreground shadow-brutal hover:shadow-brutal-hover hover:translate-x-[2px] hover:translate-y-[2px] transition-all gap-2"
              >
                Pilih Paket Pro
                <ArrowRight className="w-5 h-5" />
              </Button>
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
};
