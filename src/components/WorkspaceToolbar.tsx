import React, { useRef, useState } from 'react';
import { Upload, Save, Trash2 } from 'lucide-react';
import {
  DspEngineMode,
  EqPreset,
  RafaSignalType,
} from '../dsp/constants';

interface WorkspaceToolbarProps {
  engineMode: DspEngineMode;
  bypassAll: boolean;
  eqEnabled: boolean;
  signalType: RafaSignalType;
  customFileName: string | null;
  presets: EqPreset[];
  activePresetId: string | null;
  onChangeEngineMode: (mode: DspEngineMode) => void;
  onToggleBypassAll: () => void;
  onToggleEqEnabled: () => void;
  onChangeSignalType: (sig: RafaSignalType) => void;
  onUploadFile: (file: File) => void;
  onUseUploadedFile: () => void;
  onSelectPreset: (preset: EqPreset) => void;
  onSaveCustomPreset: (name: string) => void;
  onDeleteCustomPreset: (id: string) => void;
}

const SIGNAL_OPTIONS: { id: RafaSignalType; label: string }[] = [
  { id: 'bass-groove', label: 'Bass Groove' },
  { id: 'pink-noise', label: 'Pink Noise' },
  { id: 'transient-drums', label: 'Transient Drums' },
  { id: 'log-sweep', label: 'Log Sweep 20-20k' },
  { id: 'white-noise', label: 'White Noise' },
];

export const WorkspaceToolbar: React.FC<WorkspaceToolbarProps> = ({
  engineMode,
  bypassAll,
  eqEnabled,
  signalType,
  customFileName,
  presets,
  activePresetId,
  onChangeEngineMode,
  onToggleBypassAll,
  onToggleEqEnabled,
  onChangeSignalType,
  onUploadFile,
  onUseUploadedFile,
  onSelectPreset,
  onSaveCustomPreset,
  onDeleteCustomPreset,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [savingName, setSavingName] = useState(false);
  const [draftName, setDraftName] = useState('');

  const activePreset = presets.find((p) => p.id === activePresetId);

  const handleSaveSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = draftName.trim();
    if (!trimmed) return;
    onSaveCustomPreset(trimmed);
    setDraftName('');
    setSavingName(false);
  };

  return (
    <div className="border border-[#222B3A] bg-[#11161F] rounded-md px-4 py-3 flex flex-wrap items-center justify-between gap-4">
      {/* Left: Engine Mode & Bypass */}
      <div className="flex flex-wrap items-center gap-3">
        <div
          className="flex items-center p-0.5 bg-[#0A0D12] border border-[#222B3A] rounded"
          role="group"
          aria-label="DSP Engine Architecture"
        >
          <button
            type="button"
            onClick={() => onChangeEngineMode('biquad')}
            className={`px-3 py-1.5 text-xs font-medium rounded-sm transition-colors whitespace-nowrap shrink-0 ${
              engineMode === 'biquad'
                ? 'bg-[#1D2636] text-amber-300'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            BiquadDspEngine (Double)
          </button>
          <button
            type="button"
            onClick={() => onChangeEngineMode('dynamics')}
            className={`px-3 py-1.5 text-xs font-medium rounded-sm transition-colors whitespace-nowrap shrink-0 ${
              engineMode === 'dynamics'
                ? 'bg-[#1D2636] text-cyan-300'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            DynamicsProcessing (API 28+)
          </button>
        </div>

        <button
          type="button"
          onClick={onToggleEqEnabled}
          className={`px-3 py-1.5 text-xs font-medium rounded border transition-colors whitespace-nowrap shrink-0 ${
            eqEnabled && !bypassAll
              ? 'bg-cyan-500/15 text-cyan-300 border-cyan-500/40'
              : 'bg-[#171E2B] text-slate-400 border-[#283345]'
          }`}
        >
          {eqEnabled ? '15-Band EQ On' : 'EQ Bypassed'}
        </button>

        <button
          type="button"
          onClick={onToggleBypassAll}
          className={`px-3 py-1.5 text-xs font-medium rounded border transition-colors whitespace-nowrap shrink-0 ${
            bypassAll
              ? 'bg-rose-500/15 text-rose-300 border-rose-500/40'
              : 'bg-[#171E2B] text-slate-300 border-[#283345] hover:border-slate-500'
          }`}
        >
          {bypassAll ? 'Master Bypassed' : 'Master Active'}
        </button>
      </div>

      {/* Center/Right: Rafa DSP Audio Source + Presets */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-2">
          <label htmlFor="rafa-signal-select" className="text-xs text-slate-400 whitespace-nowrap">
            Rafa Signal
          </label>
          <select
            id="rafa-signal-select"
            value={customFileName ? 'custom-file' : signalType}
            onChange={(e) => {
              const val = e.target.value;
              if (val === 'custom-file') {
                onUseUploadedFile();
              } else {
                onChangeSignalType(val as RafaSignalType);
              }
            }}
            className="bg-[#0A0D12] border border-[#242F40] text-slate-200 text-xs rounded px-2.5 py-1.5 focus:outline-none focus:border-amber-500"
          >
            {SIGNAL_OPTIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.label}
              </option>
            ))}
            {customFileName && (
              <option value="custom-file">File: {customFileName}</option>
            )}
          </select>

          <input
            ref={fileInputRef}
            type="file"
            accept="audio/*"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) onUploadFile(file);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-300 bg-[#171E2B] hover:bg-[#1E2738] border border-[#283345] rounded transition-colors whitespace-nowrap shrink-0"
            title="Load local WAV/MP3/OGG audio through the 15-band DSP limiter"
          >
            <Upload className="w-3.5 h-3.5" />
            Load Audio
          </button>
        </div>

        <span className="hidden sm:inline text-slate-700" aria-hidden="true">|</span>

        {/* Presets */}
        <div className="flex items-center gap-2">
          <label htmlFor="eq-preset-select" className="text-xs text-slate-400 whitespace-nowrap">
            Preset
          </label>
          <select
            id="eq-preset-select"
            value={activePresetId ?? ''}
            onChange={(e) => {
              const found = presets.find((p) => p.id === e.target.value);
              if (found) onSelectPreset(found);
            }}
            className="bg-[#0A0D12] border border-[#242F40] text-slate-200 text-xs rounded px-2.5 py-1.5 focus:outline-none focus:border-amber-500 max-w-[180px]"
          >
            <option value="" disabled>
              Custom Curve
            </option>
            {presets.map((p) => (
              <option key={p.id} value={p.id}>
                {p.category === 'Custom' ? `★ ${p.name}` : p.name}
              </option>
            ))}
          </select>

          {activePreset?.category === 'Custom' && (
            <button
              type="button"
              onClick={() => onDeleteCustomPreset(activePreset.id)}
              className="p-1.5 text-slate-400 hover:text-rose-400 bg-[#171E2B] border border-[#283345] rounded transition-colors"
              title="Delete custom preset"
              aria-label="Delete custom preset"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}

          {savingName ? (
            <form onSubmit={handleSaveSubmit} className="flex items-center gap-1.5">
              <input
                type="text"
                value={draftName}
                onChange={(e) => setDraftName(e.target.value)}
                placeholder="Preset name..."
                autoFocus
                className="w-32 bg-[#0A0D12] border border-amber-500/60 text-slate-100 text-xs rounded px-2 py-1 focus:outline-none"
              />
              <button
                type="submit"
                className="px-2.5 py-1 text-xs font-medium bg-amber-500 text-slate-950 rounded hover:bg-amber-400 whitespace-nowrap"
              >
                Save
              </button>
              <button
                type="button"
                onClick={() => setSavingName(false)}
                className="px-2 py-1 text-xs text-slate-400 hover:text-slate-200 whitespace-nowrap"
              >
                Cancel
              </button>
            </form>
          ) : (
            <button
              type="button"
              onClick={() => setSavingName(true)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-300 bg-[#171E2B] hover:bg-[#1E2738] border border-[#283345] rounded transition-colors whitespace-nowrap shrink-0"
            >
              <Save className="w-3.5 h-3.5" />
              Save Preset
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
