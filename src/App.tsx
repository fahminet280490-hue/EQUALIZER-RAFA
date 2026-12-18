import { useEffect, useMemo, useState } from 'react';
import { Play, Square } from 'lucide-react';
import {
  DEFAULT_DSP_STATE,
  DspEngineMode,
  DspState,
  EqPreset,
  FACTORY_PRESETS,
  LimiterParams,
  RafaSignalType,
} from './dsp/constants';
import { DspTelemetry, rafaAudioEngine } from './dsp/audioEngine';
import { WorkspaceToolbar } from './components/WorkspaceToolbar';
import { FrequencyResponseCanvas } from './components/FrequencyResponseCanvas';
import { GraphicEqRack } from './components/GraphicEqRack';
import { LimiterAndMetersPanel } from './components/LimiterAndMetersPanel';
import { DualArchitectureView } from './components/DualArchitectureView';
import { KotlinBuildSuiteView } from './components/KotlinBuildSuiteView';

type AppTab = 'console' | 'architecture' | 'source' | 'build';

const STORAGE_CUSTOM_PRESETS_KEY = 'eq15_custom_presets_v1';
const STORAGE_STATE_KEY = 'eq15_active_state_v1';

function loadInitialState(): DspState {
  try {
    const raw = localStorage.getItem(STORAGE_STATE_KEY);
    if (!raw) return DEFAULT_DSP_STATE;
    const parsed = JSON.parse(raw) as Partial<DspState>;
    if (
      Array.isArray(parsed.bandGainsDb) &&
      parsed.bandGainsDb.length === 15 &&
      parsed.limiter
    ) {
      return {
        ...DEFAULT_DSP_STATE,
        ...parsed,
        limiter: { ...DEFAULT_DSP_STATE.limiter, ...parsed.limiter },
      };
    }
  } catch {
    // Ignore invalid storage
  }
  return DEFAULT_DSP_STATE;
}

function loadCustomPresets(): EqPreset[] {
  try {
    const raw = localStorage.getItem(STORAGE_CUSTOM_PRESETS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export default function App() {
  const [activeTab, setActiveTab] = useState<AppTab>('console');
  const [dspState, setDspState] = useState<DspState>(loadInitialState);
  const [customPresets, setCustomPresets] = useState<EqPreset[]>(loadCustomPresets);
  const [activePresetId, setActivePresetId] = useState<string | null>('flat-reference');
  const [activeBandIndex, setActiveBandIndex] = useState<number | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [signalType, setSignalType] = useState<RafaSignalType>('bass-groove');
  const [customFileName, setCustomFileName] = useState<string | null>(null);
  const [audioError, setAudioError] = useState<string | null>(null);
  const [telemetry, setTelemetry] = useState<DspTelemetry>({
    inPeakDb: -96,
    outPeakDb: -96,
    limitGrDb: 0,
    rmsLDb: -96,
    rmsRDb: -96,
    sampleRate: 48000,
    clipCount: 0,
  });

  const allPresets = useMemo(
    () => [...FACTORY_PRESETS, ...customPresets],
    [customPresets]
  );

  useEffect(() => {
    rafaAudioEngine.setTelemetryListener((snap) => {
      setTelemetry(snap);
    });
    return () => {
      rafaAudioEngine.setTelemetryListener(null);
      rafaAudioEngine.stop();
    };
  }, []);

  useEffect(() => {
    rafaAudioEngine.updateParams(dspState);
    try {
      localStorage.setItem(STORAGE_STATE_KEY, JSON.stringify(dspState));
    } catch {
      // Ignore quota issues
    }
  }, [dspState]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_CUSTOM_PRESETS_KEY, JSON.stringify(customPresets));
    } catch {
      // Ignore quota issues
    }
  }, [customPresets]);

  const handleTogglePlay = async () => {
    setAudioError(null);
    try {
      if (isPlaying) {
        rafaAudioEngine.stop();
        setIsPlaying(false);
      } else {
        rafaAudioEngine.updateParams(dspState);
        await rafaAudioEngine.start();
        setIsPlaying(true);
      }
    } catch {
      setAudioError('Audio output could not be started in this browser context.');
      setIsPlaying(false);
    }
  };

  const handleChangeBandGain = (index: number, db: number) => {
    setActivePresetId(null);
    setDspState((prev) => {
      const nextBands = [...prev.bandGainsDb];
      nextBands[index] = db;
      return { ...prev, bandGainsDb: nextBands };
    });
  };

  const handleChangePreAmp = (db: number) => {
    setActivePresetId(null);
    setDspState((prev) => ({ ...prev, preAmpDb: db }));
  };

  const handleResetAllBands = () => {
    setActivePresetId('flat-reference');
    setDspState((prev) => ({
      ...prev,
      preAmpDb: 0,
      bandGainsDb: new Array(15).fill(0),
    }));
  };

  const handleChangeLimiter = (nextLimiter: LimiterParams) => {
    setActivePresetId(null);
    setDspState((prev) => ({ ...prev, limiter: nextLimiter }));
  };

  const handleChangeEngineMode = (mode: DspEngineMode) => {
    setDspState((prev) => ({ ...prev, engineMode: mode }));
  };

  const handleChangeSignalType = async (sig: RafaSignalType) => {
    setAudioError(null);
    setSignalType(sig);
    setCustomFileName(null);
    await rafaAudioEngine.setSignalType(sig);
  };

  const handleUploadFile = async (file: File) => {
    setAudioError(null);
    try {
      const info = await rafaAudioEngine.loadCustomAudioFile(file);
      setCustomFileName(info.name);
      if (!isPlaying) {
        await rafaAudioEngine.start();
        setIsPlaying(true);
      }
    } catch {
      setAudioError(`Could not decode "${file.name}". Please choose a standard WAV, MP3, or OGG file.`);
    }
  };

  const handleUseUploadedFile = async () => {
    if (!customFileName) return;
    await rafaAudioEngine.useUploadedAudio();
  };

  const handleSelectPreset = (preset: EqPreset) => {
    setActivePresetId(preset.id);
    setDspState((prev) => ({
      ...prev,
      preAmpDb: preset.preAmpDb,
      bandGainsDb: [...preset.bandGainsDb],
      limiter: { ...preset.limiter },
    }));
  };

  const handleSaveCustomPreset = (name: string) => {
    const id = `custom-${Date.now()}`;
    const newPreset: EqPreset = {
      id,
      name,
      category: 'Custom',
      preAmpDb: dspState.preAmpDb,
      bandGainsDb: [...dspState.bandGainsDb],
      limiter: { ...dspState.limiter },
    };
    setCustomPresets((prev) => [...prev, newPreset]);
    setActivePresetId(id);
  };

  const handleDeleteCustomPreset = (id: string) => {
    setCustomPresets((prev) => prev.filter((p) => p.id !== id));
    if (activePresetId === id) {
      setActivePresetId(null);
    }
  };

  return (
    <div className="min-h-screen bg-[#0A0D12] text-slate-100 flex flex-col">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="border-b border-[#1E2634] bg-[#0D1117]">
        <div className="max-w-[1400px] mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single-line Brand Wordmark */}
          <a
            href="#top"
            onClick={(e) => {
              e.preventDefault();
              setActiveTab('console');
            }}
            className="font-display text-lg font-bold tracking-tight text-slate-100 whitespace-nowrap shrink-0"
          >
            EQ-15 DSP Limiter
          </a>

          {/* Zone 2: Concise single-line navigation tabs */}
          <nav
            aria-label="Primary Workspace Navigation"
            className="hidden md:flex items-center gap-7 text-sm font-medium"
          >
            {(
              [
                { id: 'console', label: 'DSP Console' },
                { id: 'architecture', label: 'Dual Architecture' },
                { id: 'source', label: 'Kotlin Source' },
                { id: 'build', label: 'Release Build' },
              ] as { id: AppTab; label: string }[]
            ).map((item) => {
              const isActive = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`py-5 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                    isActive
                      ? 'border-amber-500 text-slate-100'
                      : 'border-transparent text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Single Primary Action */}
          <div className="shrink-0">
            <button
              type="button"
              onClick={handleTogglePlay}
              className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded transition-colors whitespace-nowrap shrink-0 ${
                isPlaying
                  ? 'bg-rose-500 text-white hover:bg-rose-400'
                  : 'bg-amber-500 text-slate-950 hover:bg-amber-400'
              }`}
            >
              {isPlaying ? (
                <>
                  <Square className="w-3.5 h-3.5 fill-current" />
                  Stop Rafa Audio
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5 fill-current" />
                  Play Rafa Audio
                </>
              )}
            </button>
          </div>
        </div>

        {/* Mobile Secondary Tab Bar */}
        <div className="flex md:hidden border-t border-[#1A2230] px-4 overflow-x-auto gap-5 text-xs font-medium">
          {(
            [
              { id: 'console', label: 'DSP Console' },
              { id: 'architecture', label: 'Dual Architecture' },
              { id: 'source', label: 'Kotlin Source' },
              { id: 'build', label: 'Release Build' },
            ] as { id: AppTab; label: string }[]
          ).map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`py-2.5 border-b-2 whitespace-nowrap shrink-0 ${
                  isActive ? 'border-amber-500 text-slate-100' : 'border-transparent text-slate-400'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-[1400px] w-full mx-auto px-4 sm:px-6 py-6 space-y-5">
        {/* Clean Unboxed Metadata Line */}
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-400">
          <div className="flex flex-wrap items-center gap-2 font-mono">
            <span>Android Kotlin</span>
            <span aria-hidden="true">·</span>
            <span>minSdk 28 / targetSdk 34</span>
            <span aria-hidden="true">·</span>
            <span>15-Band ISO 2/3-Octave Pre-EQ</span>
            <span aria-hidden="true">·</span>
            <span>Stereo Peak Limiter (linkGroup = 0)</span>
          </div>
          <div className="font-mono text-slate-400">
            <span>Sample Rate {telemetry.sampleRate} Hz</span>
            <span aria-hidden="true" className="mx-2">·</span>
            <span>
              Mode:{' '}
              {dspState.engineMode === 'biquad'
                ? 'BiquadDspEngine (Double TDF-II)'
                : 'DynamicsProcessingEngine (API 28+)'}
            </span>
          </div>
        </div>

        {audioError && (
          <div
            role="alert"
            className="border border-rose-500/40 bg-rose-500/10 text-rose-200 px-4 py-2.5 rounded text-xs flex items-center justify-between gap-4"
          >
            <span>{audioError}</span>
            <button
              type="button"
              onClick={() => setAudioError(null)}
              className="text-rose-300 hover:text-white font-medium whitespace-nowrap"
            >
              Dismiss
            </button>
          </div>
        )}

        <WorkspaceToolbar
          engineMode={dspState.engineMode}
          bypassAll={dspState.bypassAll}
          eqEnabled={dspState.eqEnabled}
          signalType={signalType}
          customFileName={customFileName}
          presets={allPresets}
          activePresetId={activePresetId}
          onChangeEngineMode={handleChangeEngineMode}
          onToggleBypassAll={() =>
            setDspState((prev) => ({ ...prev, bypassAll: !prev.bypassAll }))
          }
          onToggleEqEnabled={() =>
            setDspState((prev) => ({ ...prev, eqEnabled: !prev.eqEnabled }))
          }
          onChangeSignalType={handleChangeSignalType}
          onUploadFile={handleUploadFile}
          onUseUploadedFile={handleUseUploadedFile}
          onSelectPreset={handleSelectPreset}
          onSaveCustomPreset={handleSaveCustomPreset}
          onDeleteCustomPreset={handleDeleteCustomPreset}
        />

        {activeTab === 'console' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <div className="lg:col-span-8 space-y-5">
              <FrequencyResponseCanvas
                bandGainsDb={dspState.bandGainsDb}
                preAmpDb={dspState.preAmpDb}
                eqEnabled={dspState.eqEnabled}
                bypassAll={dspState.bypassAll}
                isPlaying={isPlaying}
                activeBandIndex={activeBandIndex}
                onSelectBand={setActiveBandIndex}
                onChangeBandGain={handleChangeBandGain}
              />

              <GraphicEqRack
                preAmpDb={dspState.preAmpDb}
                bandGainsDb={dspState.bandGainsDb}
                eqEnabled={dspState.eqEnabled}
                bypassAll={dspState.bypassAll}
                activeBandIndex={activeBandIndex}
                onSelectBand={setActiveBandIndex}
                onChangePreAmp={handleChangePreAmp}
                onChangeBandGain={handleChangeBandGain}
                onResetAll={handleResetAllBands}
              />
            </div>

            <div className="lg:col-span-4">
              <LimiterAndMetersPanel
                limiter={dspState.limiter}
                bypassAll={dspState.bypassAll}
                telemetry={telemetry}
                isPlaying={isPlaying}
                onChangeLimiter={handleChangeLimiter}
              />
            </div>
          </div>
        )}

        {activeTab === 'architecture' && (
          <DualArchitectureView dspState={dspState} sampleRate={telemetry.sampleRate} />
        )}

        {activeTab === 'source' && (
          <KotlinBuildSuiteView key="source" dspState={dspState} initialTab="source" />
        )}

        {activeTab === 'build' && (
          <KotlinBuildSuiteView key="build" dspState={dspState} initialTab="build" />
        )}
      </main>
    </div>
  );
}
