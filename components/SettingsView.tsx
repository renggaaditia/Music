'use client';

import React, { useRef } from 'react';
import { Download, Info, RotateCcw, Trash2, Upload } from 'lucide-react';
import { useMusic } from './MusicProvider';
import type { PlayerSettings } from '@/lib/metrolist/types';

/**
 * RMusic settings: only what changes how music plays, plus backup and cleanup.
 * Look and feel is fixed (see LOCKED_SETTINGS in lib/metrolist/seed.ts).
 * The equalizer and sleep timer live in the player's ••• menu.
 */

type ToggleKey = 'autoContinueRadio' | 'autoSkipOnError' | 'hideVideoSongs';

const TOGGLES: Array<{ key: ToggleKey; title: string; description: string }> = [
  {
    key: 'autoContinueRadio',
    title: 'Radio otomatis',
    description: 'Lanjut memutar lagu serupa saat antrean habis.',
  },
  {
    key: 'autoSkipOnError',
    title: 'Lewati lagu yang gagal',
    description: 'Pindah ke lagu berikutnya kalau sebuah lagu tidak bisa diputar.',
  },
  {
    key: 'hideVideoSongs',
    title: 'Sembunyikan versi video',
    description: 'Hanya tampilkan versi audio lagu di hasil dan rekomendasi.',
  },
];

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2" aria-label={title}>
      <h2 className="px-1 text-[13px] font-semibold text-[#A1A1AA]">{title}</h2>
      <div className="rounded-[16px] bg-[var(--m3-surface)] divide-y divide-white/[0.06] overflow-hidden">
        {children}
      </div>
    </section>
  );
}

function Toggle({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: () => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={onChange}
      className={`relative w-[46px] h-[28px] shrink-0 rounded-full transition-colors ${
        checked ? 'bg-[var(--m3-primary-container)]' : 'bg-[#3F3F46]'
      }`}
    >
      <span
        className={`absolute top-[3px] left-[3px] w-[22px] h-[22px] rounded-full transition-transform ${
          checked ? 'translate-x-[18px] bg-[var(--m3-on-primary-container)]' : 'bg-white'
        }`}
      />
    </button>
  );
}

function ActionRow({
  icon: Icon,
  title,
  description,
  onClick,
  disabled,
  danger,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  description: string;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="w-full min-h-[64px] px-4 py-3 flex items-center gap-3.5 text-left hover:bg-white/[0.04] active:bg-white/[0.07] disabled:opacity-40 transition-colors"
    >
      <Icon className={`w-5 h-5 shrink-0 ${danger ? 'text-[#F87171]' : 'text-white'}`} aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className={`block text-[15px] font-semibold ${danger ? 'text-[#F87171]' : 'text-white'}`}>
          {title}
        </span>
        <span className="block text-[13px] text-[#A1A1AA] mt-0.5">{description}</span>
      </span>
    </button>
  );
}

export function SettingsView() {
  const {
    settings,
    updateSettings,
    resetSettings,
    exportLibraryBackup,
    importLibraryBackup,
    clearPlayHistory,
    clearSearchHistory,
    history,
    searchHistory,
    showToast,
  } = useMusic();

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleExportBackup = () => {
    const json = exportLibraryBackup();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `rmusic-backup-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast('Cadangan disimpan sebagai file JSON');
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const result = importLibraryBackup(await file.text());
      if (!result.ok) showToast(result.message);
    } catch {
      showToast('File cadangan tidak bisa dibaca');
    } finally {
      e.target.value = '';
    }
  };

  return (
    <div className="space-y-6 pb-10 max-w-2xl mx-auto">
      <Section title="Pemutaran">
        {TOGGLES.map((t) => (
          <div key={t.key} className="min-h-[64px] px-4 py-3 flex items-center gap-4">
            <div className="min-w-0 flex-1">
              <p className="text-[15px] font-semibold text-white">{t.title}</p>
              <p className="text-[13px] text-[#A1A1AA] mt-0.5">{t.description}</p>
            </div>
            <Toggle
              label={t.title}
              checked={Boolean(settings[t.key as keyof PlayerSettings])}
              onChange={() => updateSettings({ [t.key]: !settings[t.key] })}
            />
          </div>
        ))}
        <p className="px-4 py-3 text-[13px] text-[#A1A1AA]">
          Equalizer dan timer tidur ada di menu ••• layar Sedang diputar.
        </p>
      </Section>

      <Section title="Penyimpanan">
        <ActionRow
          icon={Download}
          title="Cadangkan koleksi"
          description="Simpan playlist, lagu disukai, dan riwayat ke file JSON."
          onClick={handleExportBackup}
        />
        <input
          ref={fileInputRef}
          type="file"
          accept="application/json,.json"
          onChange={handleImportFile}
          className="hidden"
          aria-label="Pilih file cadangan"
        />
        <ActionRow
          icon={Upload}
          title="Pulihkan dari cadangan"
          description="Buka file JSON hasil cadangan RMusic atau Sonara."
          onClick={() => fileInputRef.current?.click()}
        />
        <ActionRow
          icon={Trash2}
          danger
          title="Hapus riwayat pencarian"
          description={
            searchHistory.length > 0
              ? `${searchHistory.length} pencarian tersimpan`
              : 'Riwayat pencarian sudah kosong'
          }
          disabled={searchHistory.length === 0}
          onClick={() => {
            clearSearchHistory();
            showToast('Riwayat pencarian dihapus');
          }}
        />
        <ActionRow
          icon={Trash2}
          danger
          title="Hapus riwayat putar"
          description={
            history.length > 0
              ? 'Akses cepat dan rekomendasi di Beranda ikut dikosongkan'
              : 'Riwayat putar sudah kosong'
          }
          disabled={history.length === 0}
          onClick={clearPlayHistory}
        />
        <ActionRow
          icon={RotateCcw}
          title="Kembalikan pengaturan awal"
          description="Radio otomatis, lewati lagu gagal, dan equalizer kembali ke bawaan."
          onClick={resetSettings}
        />
      </Section>

      <Section title="Tentang">
        <div className="px-4 py-3.5 flex items-center gap-3.5">
          <Info className="w-5 h-5 shrink-0 text-white" aria-hidden="true" />
          <div className="min-w-0">
            <p className="text-[15px] font-semibold text-white">RMusic</p>
            <p className="text-[13px] text-[#A1A1AA] mt-0.5">
              Pemutar musik pribadi. Lagu dari YouTube Music lewat ytmusic-api, dibangun dari
              proyek Sonara-Music.
            </p>
          </div>
        </div>
      </Section>
    </div>
  );
}
