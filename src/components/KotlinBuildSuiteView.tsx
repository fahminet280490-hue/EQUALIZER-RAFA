import React, { useMemo, useState } from 'react';
import { Check, Copy, Download, FileCode2, FolderArchive, Terminal } from 'lucide-react';
import { DspState } from '../dsp/constants';
import { generateKotlinProjectFiles } from '../data/kotlinProjectFiles';
import { buildZipBlob } from '../utils/zipExport';

interface KotlinBuildSuiteViewProps {
  dspState: DspState;
  initialTab?: 'source' | 'build';
}

export const KotlinBuildSuiteView: React.FC<KotlinBuildSuiteViewProps> = ({
  dspState,
  initialTab = 'source',
}) => {
  const files = useMemo(() => generateKotlinProjectFiles(dspState), [dspState]);
  const [selectedFileId, setSelectedFileId] = useState<string>(
    initialTab === 'build' ? 'workflow' : files[0].id
  );
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const selectedFile = files.find((f) => f.id === selectedFileId) ?? files[0];

  const handleCopy = async (content: string, id: string) => {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const handleDownloadFile = (filename: string, content: string) => {
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadZip = () => {
    const zipBlob = buildZipBlob(
      files.map((f) => ({
        path: `eq15-dsp-limiter/${f.path}`,
        content: f.content,
      }))
    );
    const url = URL.createObjectURL(zipBlob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'eq15-dsp-limiter-android-kotlin.zip';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      {/* Top Action Strip */}
      <div className="border border-[#222B3A] bg-[#11161F] rounded-md p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-100">
            Android Kotlin Project &amp; Release Build Suite
          </h2>
          <p className="text-xs text-slate-400 mt-1">
            minSdk 28 (Android 9+) · targetSdk 34 (Android 14) · Current EQ &amp; Limiter settings are synced into the generated Kotlin defaults
          </p>
        </div>

        <button
          type="button"
          onClick={handleDownloadZip}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-amber-500 text-slate-950 rounded hover:bg-amber-400 transition-colors whitespace-nowrap shrink-0"
        >
          <FolderArchive className="w-4 h-4" />
          Download Android Project (.zip)
        </button>
      </div>

      {/* Main Split: File Explorer + Source Viewer */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* File List */}
        <aside className="lg:col-span-4 border border-[#222B3A] bg-[#11161F] rounded-md overflow-hidden">
          <div className="px-4 py-3 border-b border-[#1C2432] text-xs font-medium text-slate-300">
            Project Modules ({files.length} files)
          </div>
          <div className="divide-y divide-[#1A2230]">
            {files.map((file) => {
              const active = file.id === selectedFile.id;
              return (
                <button
                  key={file.id}
                  type="button"
                  onClick={() => setSelectedFileId(file.id)}
                  className={`w-full text-left px-4 py-3 transition-colors flex items-start gap-3 ${
                    active ? 'bg-[#192231]' : 'hover:bg-[#151C28]'
                  }`}
                >
                  <FileCode2
                    className={`w-4 h-4 mt-0.5 shrink-0 ${
                      active ? 'text-amber-400' : 'text-slate-500'
                    }`}
                  />
                  <div className="min-w-0 flex-1">
                    <div
                      className={`text-xs font-mono truncate ${
                        active ? 'text-amber-300 font-semibold' : 'text-slate-200'
                      }`}
                    >
                      {file.name}
                    </div>
                    <div className="text-[11px] text-slate-400 mt-0.5 line-clamp-2">
                      {file.summary}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </aside>

        {/* Source Code Viewer */}
        <div className="lg:col-span-8 border border-[#222B3A] bg-[#0D1219] rounded-md overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-[#1C2432] bg-[#11161F]">
            <div className="min-w-0">
              <div className="text-xs font-mono text-slate-200 truncate">{selectedFile.path}</div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => handleCopy(selectedFile.content, selectedFile.id)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-[#171E2B] hover:bg-[#1E2738] border border-[#283345] rounded transition-colors whitespace-nowrap"
              >
                {copiedId === selectedFile.id ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    Copy
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => handleDownloadFile(selectedFile.name, selectedFile.content)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-[#171E2B] hover:bg-[#1E2738] border border-[#283345] rounded transition-colors whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Save File
              </button>
            </div>
          </div>

          <pre className="p-4 text-xs font-mono text-slate-300 overflow-x-auto max-h-[540px] leading-relaxed">
            <code>{selectedFile.content}</code>
          </pre>
        </div>
      </div>

      {/* Build Release App Bundle (.aab) & Debug APK Instructions */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <section className="border border-[#222B3A] bg-[#11161F] rounded-md p-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-100 mb-3">
            <Terminal className="w-4 h-4 text-amber-400" />
            Build a Release App Bundle (.aab)
          </div>
          <p className="text-xs text-slate-400 leading-relaxed mb-3">
            Generate a signed Play Store App Bundle locally via Gradle Wrapper with R8 code shrinking and resource optimization enabled:
          </p>
          <div className="bg-[#0A0D12] border border-[#222B3A] rounded p-3 font-mono text-xs text-cyan-300 space-y-1.5">
            <div>./gradlew bundleRelease</div>
            <div className="text-slate-500">Output: app/build/outputs/bundle/release/app-release.aab</div>
          </div>
        </section>

        <section className="border border-[#222B3A] bg-[#11161F] rounded-md p-5">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-100 mb-3">
            <Terminal className="w-4 h-4 text-cyan-400" />
            Debug APK Build &amp; GitHub Actions
          </div>
          <p className="text-xs text-slate-400 leading-relaxed mb-3">
            Run the <strong className="text-slate-200">Build Android APK</strong> workflow in{' '}
            <code className="font-mono text-slate-200">.github/workflows/build-apk.yml</code> or assemble locally:
          </p>
          <div className="bg-[#0A0D12] border border-[#222B3A] rounded p-3 font-mono text-xs text-amber-300 space-y-1.5">
            <div>./gradlew assembleDebug</div>
            <div className="text-slate-500">Artifact: app/build/outputs/apk/debug/app-debug.apk</div>
          </div>
        </section>
      </div>
    </div>
  );
};
