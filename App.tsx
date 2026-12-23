import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Upload,
  Download,
  Film,
  Image as ImageIcon,
  RotateCcw,
  Zap,
  X,
  Maximize2,
  FileSliders,
} from 'lucide-react';

import { PRESETS } from './constants';
import {
  BalanceMode,
  ColorStats,
  CubeLut,
  GradeParams,
  ImageProfile,
  Preset,
  ProcessingState,
} from './types';
import {
  computeColorStats,
  computeImageProfile,
  loadImage,
} from './services/imageUtils';
import { parseCubeLut } from './services/lutParser';
import { computeGrainSeed, WebGLRenderer } from './services/webglService';
import { ComparisonViewer } from './components/ComparisonViewer';
import { ProcessingLog } from './components/ProcessingLog';

type ActiveSelection =
  | { kind: 'preset'; id: string }
  | { kind: 'lut'; id: string }
  | { kind: 'ref_match' }
  | null;

const createBaseParams = (): GradeParams => ({
  lift: [0, 0, 0],
  gamma: [1, 1, 1],
  gain: [1, 1, 1],
  exposure: 0,
  saturation: 1,
  temperature: 0,
  tint: 0,
  contrast: 0,
  vignette: 0,
  grain: 0,
  crosstalk: 0,
  satRolloff: 0.25,
  shadowTint: [0, 0, 0],
  highlightTint: [0, 0, 0],
  mix: 0,
  mixStrength: 1,
  grainSeed: 0.42,
  lut: null,
});

const formatEv = (ev: number): string => {
  const rounded = Math.round(ev * 100) / 100;
  return `${rounded >= 0 ? '+' : ''}${rounded.toFixed(2)} EV`;
};

const formatCast = (warmth: number, tint: number): string => {
  if (Math.abs(warmth) >= Math.abs(tint)) {
    if (warmth > 0.06) return 'Warm';
    if (warmth < -0.06) return 'Cool';
    return 'Neutral';
  }
  if (tint > 0.05) return 'Green';
  if (tint < -0.05) return 'Magenta';
  return 'Neutral';
};

export default function App() {
  // Image State (data URLs & decoded HTMLImageElements)
  const [sourceImage, setSourceImage] = useState<string | null>(null);
  const [refImage, setRefImage] = useState<string | null>(null);
  const [resultImage, setResultImage] = useState<string | null>(null);
  const [sourceImgEl, setSourceImgEl] = useState<HTMLImageElement | null>(null);
  const [refImgEl, setRefImgEl] = useState<HTMLImageElement | null>(null);

  // Cached linear stats & local frame analysis profile
  const [sourceStats, setSourceStats] = useState<ColorStats | null>(null);
  const [refStats, setRefStats] = useState<ColorStats | null>(null);
  const [imageProfile, setImageProfile] = useState<ImageProfile | null>(null);

  // Grading mode & active selection
  const [balanceMode, setBalanceMode] = useState<BalanceMode>('auto');
  const [selection, setSelection] = useState<ActiveSelection>(null);
  const [customLuts, setCustomLuts] = useState<CubeLut[]>([]);

  // UI & error states
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lutError, setLutError] = useState<string | null>(null);
  const [webglReady, setWebglReady] = useState(true);
  const [procState, setProcState] = useState<ProcessingState>({
    isProcessing: false,
    stage: '',
    progress: 0,
  });

  // WebGL Refs
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rendererRef = useRef<WebGLRenderer | null>(null);
  const finishTimerRef = useRef<number | null>(null);

  // Initialize WebGL2 / WebGL1 renderer
  useEffect(() => {
    if (!canvasRef.current) return;
    try {
      rendererRef.current = new WebGLRenderer(canvasRef.current);
      setWebglReady(true);
    } catch (e) {
      console.error('Renderer Init Failed', e);
      setWebglReady(false);
      setErrorMsg('Unable to initialize the image grading engine in this browser.');
    }

    return () => {
      if (finishTimerRef.current) {
        window.clearTimeout(finishTimerRef.current);
      }
    };
  }, []);

  // Dismiss fullscreen lightbox with Escape
  useEffect(() => {
    if (!isFullscreen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsFullscreen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isFullscreen]);

  const updateProgress = (stage: string, progress: number) => {
    if (finishTimerRef.current) {
      window.clearTimeout(finishTimerRef.current);
      finishTimerRef.current = null;
    }
    setProcState({ isProcessing: true, stage, progress });
  };

  const finishProcessing = () => {
    setProcState({ isProcessing: false, stage: 'Complete', progress: 100 });
    finishTimerRef.current = window.setTimeout(() => {
      setProcState({ isProcessing: false, stage: '', progress: 0 });
    }, 850);
  };

  const renderGrade = useCallback(
    async (
      targetSelection: ActiveSelection,
      mode: BalanceMode,
      opts?: {
        imgEl?: HTMLImageElement;
        stats?: ColorStats;
        profile?: ImageProfile;
        targetRefStats?: ColorStats;
        luts?: CubeLut[];
      }
    ) => {
      const img = opts?.imgEl ?? sourceImgEl;
      const renderer = rendererRef.current;
      if (!img || !renderer || !canvasRef.current || !targetSelection) return;

      setErrorMsg(null);
      updateProgress('Source Analysis', 18);

      const srcStats = opts?.stats ?? sourceStats ?? computeColorStats(img);
      const profile = opts?.profile ?? imageProfile ?? computeImageProfile(img);
      const availableLuts = opts?.luts ?? customLuts;

      const params = createBaseParams();
      params.sourceStats = srcStats;

      // Apply conservative local auto-exposure & look blend in Auto-Balanced mode
      const isAuto = mode === 'auto';
      params.exposure = isAuto ? profile.recommendedExposure : 0;
      params.mixStrength = isAuto ? profile.recommendedStrength : 1.0;

      updateProgress('Color Trim', 42);

      let lookKey = 'none';

      if (targetSelection.kind === 'preset') {
        const preset: Preset | undefined = PRESETS.find(
          (p) => p.id === targetSelection.id
        );
        if (!preset) {
          finishProcessing();
          return;
        }
        lookKey = preset.id;
        if (preset.defaultParams) {
          Object.assign(params, preset.defaultParams);
        }
        params.mix = 0;
        params.lut = null;
      } else if (targetSelection.kind === 'lut') {
        const lut = availableLuts.find((l) => l.id === targetSelection.id);
        if (!lut) {
          finishProcessing();
          return;
        }
        lookKey = lut.id;
        params.lut = lut;
        params.mix = 0;
        params.satRolloff = 0.0; // Let custom .cube LUT control its own saturation curve
      } else if (targetSelection.kind === 'ref_match') {
        const tgtStats =
          opts?.targetRefStats ??
          refStats ??
          (refImgEl ? computeColorStats(refImgEl) : null);
        if (!tgtStats) {
          finishProcessing();
          return;
        }
        lookKey = 'ref_match';
        params.targetStats = tgtStats;
        params.mix = 1.0;
        params.satRolloff = 0.35;
        params.contrast = 0.06;
        params.lut = null;
        // Reference match carries its own exposure distribution; keep exposure trim subtle
        params.exposure = isAuto ? profile.recommendedExposure * 0.35 : 0;
      }

      params.grainSeed = computeGrainSeed(
        img.naturalWidth || img.width,
        img.naturalHeight || img.height,
        lookKey
      );

      updateProgress('Look Engine', 72);

      try {
        renderer.render(img, params);
        updateProgress('Final Render', 92);
        const resultUrl = renderer.toDataURL('image/jpeg', 0.95);
        setResultImage(resultUrl);
      } catch (e) {
        console.error('Render error', e);
        setErrorMsg('Failed to render the graded frame on the GPU.');
      } finally {
        finishProcessing();
      }
    },
    [sourceImgEl, sourceStats, imageProfile, customLuts, refStats, refImgEl]
  );

  // Load source image from File object (used by input and dropzone)
  const loadSourceFile = (file: File) => {
    setErrorMsg(null);
    const reader = new FileReader();
    reader.onloadend = async () => {
      const url = reader.result as string;
      try {
        const img = await loadImage(url);
        const stats = computeColorStats(img);
        const profile = computeImageProfile(img);
        setSourceImage(url);
        setSourceImgEl(img);
        setSourceStats(stats);
        setImageProfile(profile);
        setResultImage(null);
        setSelection(null);
      } catch (err) {
        console.error('Failed to load source image', err);
        setErrorMsg('Unable to decode that image file. Try a JPEG, PNG, or WebP still.');
      }
    };
    reader.readAsDataURL(file);
  };

  const loadRefFile = (file: File) => {
    setErrorMsg(null);
    const reader = new FileReader();
    reader.onloadend = async () => {
      const url = reader.result as string;
      try {
        const img = await loadImage(url);
        const stats = computeColorStats(img);
        setRefImage(url);
        setRefImgEl(img);
        setRefStats(stats);
      } catch (err) {
        console.error('Failed to load reference image', err);
        setErrorMsg('Unable to decode that reference image file.');
      }
    };
    reader.readAsDataURL(file);
  };

  const handleFileInput = (
    e: React.ChangeEvent<HTMLInputElement>,
    type: 'source' | 'ref'
  ) => {
    const file = e.target.files?.[0];
    if (file) {
      if (type === 'source') loadSourceFile(file);
      else loadRefFile(file);
    }
    e.target.value = '';
  };

  const handleCubeUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setLutError(null);
    try {
      const text = await file.text();
      const parsed = parseCubeLut(text, file.name);
      const nextLuts = [parsed, ...customLuts];
      setCustomLuts(nextLuts);

      if (sourceImgEl) {
        const nextSelection: ActiveSelection = { kind: 'lut', id: parsed.id };
        setSelection(nextSelection);
        await renderGrade(nextSelection, balanceMode, { luts: nextLuts });
      }
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Could not parse .cube LUT file.';
      setLutError(message);
    }
  };

  const handleRemoveLut = (lutId: string) => {
    setCustomLuts((prev) => prev.filter((l) => l.id !== lutId));
    if (selection?.kind === 'lut' && selection.id === lutId) {
      setSelection(null);
      setResultImage(null);
    }
  };

  const handleSelectPreset = async (preset: Preset) => {
    if (!sourceImgEl || !webglReady) return;
    const next: ActiveSelection = { kind: 'preset', id: preset.id };
    setSelection(next);
    await renderGrade(next, balanceMode);
  };

  const handleSelectLut = async (lut: CubeLut) => {
    if (!sourceImgEl || !webglReady) return;
    const next: ActiveSelection = { kind: 'lut', id: lut.id };
    setSelection(next);
    await renderGrade(next, balanceMode);
  };

  const handleInstantMatch = async () => {
    if (!sourceImgEl || !refImgEl || !webglReady) return;
    const tgtStats = refStats ?? computeColorStats(refImgEl);
    const next: ActiveSelection = { kind: 'ref_match' };
    setSelection(next);
    await renderGrade(next, balanceMode, { targetRefStats: tgtStats });
  };

  const handleBalanceModeChange = async (mode: BalanceMode) => {
    if (mode === balanceMode) return;
    setBalanceMode(mode);
    if (sourceImgEl && selection && webglReady) {
      await renderGrade(selection, mode);
    }
  };

  const handleResetLook = () => {
    setSelection(null);
    setResultImage(null);
    setErrorMsg(null);
  };

  const handleClearSource = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setSourceImage(null);
    setSourceImgEl(null);
    setSourceStats(null);
    setImageProfile(null);
    setResultImage(null);
    setSelection(null);
    setIsFullscreen(false);
  };

  const handleClearRef = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setRefImage(null);
    setRefImgEl(null);
    setRefStats(null);
    if (selection?.kind === 'ref_match') {
      setSelection(null);
      setResultImage(null);
    }
  };

  const handleDownload = () => {
    if (!resultImage) return;
    // Read straight from the active preserved render buffer for crisp full-res JPEG export
    let exportUrl = resultImage;
    try {
      if (rendererRef.current) {
        exportUrl = rendererRef.current.toDataURL('image/jpeg', 0.95);
      }
    } catch {
      exportUrl = resultImage;
    }

    const activeLabel =
      selection?.kind === 'preset'
        ? PRESETS.find((p) => p.id === selection.id)?.id ?? 'grade'
        : selection?.kind === 'lut'
        ? 'lut'
        : selection?.kind === 'ref_match'
        ? 'match'
        : 'grade';

    const link = document.createElement('a');
    link.href = exportUrl;
    link.download = `lutoria-${activeLabel}-${Date.now()}.jpg`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const activeLookLabel = (() => {
    if (!selection) return sourceImage ? 'Original frame' : 'Ready to grade';
    if (selection.kind === 'preset') {
      return PRESETS.find((p) => p.id === selection.id)?.name ?? 'Preset';
    }
    if (selection.kind === 'lut') {
      return customLuts.find((l) => l.id === selection.id)?.title ?? 'Custom LUT';
    }
    return 'Reference Match';
  })();

  return (
    <div className="flex h-screen w-full overflow-hidden bg-[#050505] text-zinc-200 font-sans">
      {/* Offscreen WebGL canvas with preserveDrawingBuffer enabled */}
      <canvas ref={canvasRef} className="hidden" aria-hidden="true" />

      {/* Left Studio Rail */}
      <aside className="flex w-80 shrink-0 flex-col border-r border-white/[0.08] bg-[#0C0C0D]">
        {/* Brand Header */}
        <div className="flex h-14 shrink-0 items-center gap-3 border-b border-white/[0.08] px-5">
          <div className="flex h-7 w-7 items-center justify-center rounded-md bg-[#E09F3E]/15 text-[#E09F3E] border border-[#E09F3E]/30">
            <Film className="h-4 w-4" />
          </div>
          <span className="text-sm font-semibold tracking-tight text-zinc-100 whitespace-nowrap shrink-0">
            Lutoria AI
          </span>
        </div>

        {/* Scrollable Studio Controls */}
        <div className="custom-scrollbar flex-1 space-y-6 overflow-y-auto px-5 py-5">
          {/* Source Media */}
          <section className="space-y-3">
            <h2 className="text-xs font-medium tracking-[0.01em] text-zinc-400">
              Source Media
            </h2>

            <div className="grid grid-cols-2 gap-3">
              {/* Import Log */}
              <label
                className={`group relative flex aspect-square cursor-pointer flex-col items-center justify-center overflow-hidden rounded-lg border border-dashed transition-colors ${
                  sourceImage
                    ? 'border-[#E09F3E]/50 bg-black'
                    : 'border-white/15 bg-white/[0.02] hover:border-white/30 hover:bg-white/[0.04]'
                }`}
              >
                {sourceImage ? (
                  <>
                    <img
                      src={sourceImage}
                      alt="Imported source frame"
                      className="h-full w-full object-cover opacity-85 transition-opacity group-hover:opacity-100"
                    />
                    <button
                      type="button"
                      onClick={handleClearSource}
                      aria-label="Remove source frame"
                      className="absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded bg-black/75 text-zinc-300 transition-colors hover:bg-black hover:text-white"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                    <span className="pointer-events-none absolute bottom-1.5 left-1.5 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-medium text-zinc-200">
                      Source
                    </span>
                  </>
                ) : (
                  <div className="flex flex-col items-center gap-1.5 px-2 text-center">
                    <Upload className="h-4 w-4 text-zinc-500 transition-colors group-hover:text-zinc-300" />
                    <span className="text-[11px] font-medium text-zinc-400 group-hover:text-zinc-200">
                      Import Log
                    </span>
                  </div>
                )}
                <input
                  type="file"
                  className="hidden"
                  accept="image/*"
                  onChange={(e) => handleFileInput(e, 'source')}
                />
              </label>

              {/* Match Ref */}
              <label
                className={`group relative flex aspect-square cursor-pointer flex-col items-center justify-center overflow-hidden rounded-lg border border-dashed transition-colors ${
                  refImage
                    ? 'border-[#E09F3E]/50 bg-black'
                    : 'border-white/15 bg-white/[0.02] hover:border-white/30 hover:bg-white/[0.04]'
                }`}
              >
                {refImage ? (
                  <>
                    <img
                      src={refImage}
                      alt="Reference mood frame"
                      className="h-full w-full object-cover opacity-85 transition-opacity group-hover:opacity-100"
                    />
                    <button
                      type="button"
                      onClick={handleClearRef}
                      aria-label="Remove reference frame"
                      className="absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded bg-black/75 text-zinc-300 transition-colors hover:bg-black hover:text-white"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                    <span className="pointer-events-none absolute bottom-1.5 left-1.5 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-medium text-zinc-200">
                      Reference
                    </span>
                  </>
                ) : (
                  <div className="flex flex-col items-center gap-1.5 px-2 text-center">
                    <ImageIcon className="h-4 w-4 text-zinc-500 transition-colors group-hover:text-zinc-300" />
                    <span className="text-[11px] font-medium text-zinc-400 group-hover:text-zinc-200">
                      Match Ref
                    </span>
                  </div>
                )}
                <input
                  type="file"
                  className="hidden"
                  accept="image/*"
                  onChange={(e) => handleFileInput(e, 'ref')}
                />
              </label>
            </div>

            {refImage && (
              <button
                type="button"
                onClick={handleInstantMatch}
                disabled={!sourceImgEl || procState.isProcessing || !webglReady}
                className={`flex w-full items-center justify-center gap-2 rounded-lg border px-4 py-2.5 text-xs font-medium transition-colors whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-40 ${
                  selection?.kind === 'ref_match'
                    ? 'border-[#E09F3E] bg-[#E09F3E]/15 text-[#F6D39A]'
                    : 'border-white/15 bg-white/[0.04] text-zinc-200 hover:border-white/30 hover:bg-white/[0.08]'
                }`}
              >
                <Zap className="h-3.5 w-3.5 text-[#E09F3E]" />
                Instant Match
              </button>
            )}
          </section>

          <hr className="border-white/[0.06]" />

          {/* Local Frame Analysis + Balance Mode */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-medium tracking-[0.01em] text-zinc-400">
                Frame Analysis
              </h2>
              {imageProfile && (
                <span className="font-mono text-[11px] tabular-nums text-zinc-500">
                  {formatEv(imageProfile.recommendedExposure)}
                </span>
              )}
            </div>

            {/* Auto-Balanced / Full Strength Segmented Control */}
            <div
              className="grid grid-cols-2 gap-1 rounded-lg bg-white/[0.04] p-1"
              role="group"
              aria-label="Look strength mode"
            >
              <button
                type="button"
                onClick={() => handleBalanceModeChange('auto')}
                className={`rounded-md px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  balanceMode === 'auto'
                    ? 'bg-[#E09F3E] text-[#050505]'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                Auto-Balanced
              </button>
              <button
                type="button"
                onClick={() => handleBalanceModeChange('full')}
                className={`rounded-md px-2 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  balanceMode === 'full'
                    ? 'bg-zinc-200 text-[#050505]'
                    : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                Full Strength
              </button>
            </div>

            {imageProfile ? (
              <div className="space-y-2.5 pt-0.5">
                {/* Tonal Range Bar showing P10 / P50 / P90 */}
                <div className="relative h-2 w-full rounded-sm bg-white/[0.06]">
                  <div
                    className="absolute top-0 bottom-0 rounded-sm bg-white/15"
                    style={{
                      left: `${imageProfile.p10 * 100}%`,
                      width: `${Math.max(2, (imageProfile.p90 - imageProfile.p10) * 100)}%`,
                    }}
                  />
                  <div
                    className="absolute top-[-2px] bottom-[-2px] w-[2px] -translate-x-1/2 rounded-full bg-[#E09F3E]"
                    style={{ left: `${imageProfile.p50 * 100}%` }}
                    title={`Median luminance: ${Math.round(imageProfile.p50 * 100)}%`}
                  />
                </div>

                {/* Unboxed tabular metadata */}
                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[11px] tabular-nums text-zinc-400">
                  <span>P10 {Math.round(imageProfile.p10 * 100)}</span>
                  <span aria-hidden="true" className="text-zinc-600">·</span>
                  <span>P50 {Math.round(imageProfile.p50 * 100)}</span>
                  <span aria-hidden="true" className="text-zinc-600">·</span>
                  <span>P90 {Math.round(imageProfile.p90 * 100)}</span>
                </div>

                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[11px] tabular-nums text-zinc-500">
                  <span>Cast {formatCast(imageProfile.warmthCast, imageProfile.tintCast)}</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    Clip {(imageProfile.shadowClipRatio * 100).toFixed(1)}%/{(imageProfile.highlightClipRatio * 100).toFixed(1)}%
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    Mix {Math.round((balanceMode === 'auto' ? imageProfile.recommendedStrength : 1) * 100)}%
                  </span>
                </div>

                <p className="text-xs leading-relaxed text-zinc-400">
                  {imageProfile.summary}
                </p>
              </div>
            ) : (
              <p className="text-xs leading-relaxed text-zinc-500">
                Import a frame to compute luminance range, clipping, and auto-balanced mix locally.
              </p>
            )}
          </section>

          <hr className="border-white/[0.06]" />

          {/* Looks Library */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-medium tracking-[0.01em] text-zinc-400">
                Looks Library
              </h2>
              {selection && (
                <button
                  type="button"
                  onClick={handleResetLook}
                  className="flex items-center gap-1 text-[11px] font-medium text-zinc-400 transition-colors hover:text-zinc-100 whitespace-nowrap"
                >
                  <RotateCcw className="h-3 w-3" />
                  Reset
                </button>
              )}
            </div>

            {/* .cube 3D LUT Upload Button */}
            <label className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-xs font-medium text-zinc-200 transition-colors hover:border-white/25 hover:bg-white/[0.06]">
              <FileSliders className="h-3.5 w-3.5 text-[#E09F3E]" />
              Upload .cube LUT
              <input
                type="file"
                accept=".cube,text/plain"
                className="hidden"
                onChange={handleCubeUpload}
              />
            </label>

            {lutError && (
              <p className="rounded-md border border-red-500/25 bg-red-500/10 px-2.5 py-2 text-[11px] leading-snug text-red-200">
                {lutError}
              </p>
            )}

            {/* Custom Uploaded .cube LUTs */}
            {customLuts.length > 0 && (
              <div className="space-y-2">
                {customLuts.map((lut) => {
                  const isActive =
                    selection?.kind === 'lut' && selection.id === lut.id;
                  return (
                    <div
                      key={lut.id}
                      className={`group flex items-center justify-between rounded-lg border px-3 py-2.5 transition-colors ${
                        isActive
                          ? 'border-[#E09F3E] bg-[#E09F3E]/10'
                          : 'border-white/[0.08] bg-white/[0.02] hover:border-white/20'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => handleSelectLut(lut)}
                        disabled={!sourceImgEl || procState.isProcessing || !webglReady}
                        className="flex min-w-0 flex-1 flex-col text-left disabled:cursor-not-allowed disabled:opacity-45"
                      >
                        <span className="truncate text-xs font-medium text-zinc-100">
                          {lut.title}
                        </span>
                        <span className="font-mono text-[10px] tabular-nums text-zinc-500">
                          3D LUT · {lut.size}³
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemoveLut(lut.id)}
                        aria-label={`Remove ${lut.title}`}
                        className="ml-2 flex h-6 w-6 shrink-0 items-center justify-center rounded text-zinc-500 transition-colors hover:bg-white/10 hover:text-zinc-200"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Built-in Cinema Presets */}
            <div className="space-y-2">
              {PRESETS.map((preset) => {
                const isActive =
                  selection?.kind === 'preset' && selection.id === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handleSelectPreset(preset)}
                    disabled={!sourceImgEl || procState.isProcessing || !webglReady}
                    className={`group relative w-full overflow-hidden rounded-lg border px-3.5 py-3 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E09F3E] ${
                      isActive
                        ? 'border-[#E09F3E] bg-[#E09F3E]/[0.08]'
                        : 'border-white/[0.08] bg-white/[0.02] hover:border-white/20 hover:bg-white/[0.04]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-xs font-semibold text-zinc-100">
                        {preset.name}
                      </span>
                      <span
                        aria-hidden="true"
                        className="h-2 w-10 shrink-0 rounded-full opacity-90"
                        style={{
                          background: `linear-gradient(90deg, ${preset.gradientColors[0]}, ${preset.gradientColors[1]})`,
                        }}
                      />
                    </div>
                    <p className="mt-1 line-clamp-2 text-[11px] leading-snug text-zinc-400">
                      {preset.desc}
                    </p>
                  </button>
                );
              })}
            </div>
          </section>
        </div>
      </aside>

      {/* Center Grading Stage */}
      <main className="relative flex min-w-0 flex-1 flex-col bg-[#050505]">
        {/* Stage Header Bar */}
        <header className="flex h-14 shrink-0 items-center justify-between gap-8 border-b border-white/[0.08] px-6">
          <div className="flex min-w-0 items-center gap-2 text-xs text-zinc-400">
            <span className="truncate font-medium text-zinc-200">
              {activeLookLabel}
            </span>
            {selection && (
              <>
                <span aria-hidden="true" className="text-zinc-600">·</span>
                <span className="whitespace-nowrap shrink-0 text-zinc-500">
                  {balanceMode === 'auto' ? 'Auto-Balanced' : 'Full Strength'}
                </span>
              </>
            )}
            {sourceImgEl && (
              <>
                <span aria-hidden="true" className="text-zinc-600">·</span>
                <span className="whitespace-nowrap shrink-0 font-mono text-[11px] tabular-nums text-zinc-500">
                  {sourceImgEl.naturalWidth}×{sourceImgEl.naturalHeight}
                </span>
              </>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {sourceImage && (
              <button
                type="button"
                onClick={() => setIsFullscreen(true)}
                className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-xs font-medium text-zinc-300 transition-colors hover:border-white/25 hover:text-white whitespace-nowrap shrink-0"
              >
                <Maximize2 className="h-3.5 w-3.5" />
                Fullscreen
              </button>
            )}
            <button
              type="button"
              disabled={!resultImage}
              onClick={handleDownload}
              className="flex items-center gap-2 rounded-lg bg-[#F4F4F5] px-4 py-2 text-xs font-semibold text-[#050505] transition-colors hover:bg-white disabled:cursor-not-allowed disabled:opacity-40 whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              Download Now
            </button>
          </div>
        </header>

        {/* Inline Error Notification (if any) */}
        {errorMsg && (
          <div className="mx-6 mt-4 flex items-center justify-between rounded-lg border border-red-500/25 bg-red-500/10 px-4 py-2.5 text-xs text-red-200">
            <span>{errorMsg}</span>
            <button
              type="button"
              onClick={() => setErrorMsg(null)}
              aria-label="Dismiss error"
              className="ml-4 text-red-300 hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Viewport Stage */}
        <div className="relative flex flex-1 min-h-0 items-center justify-center p-6">
          <ComparisonViewer
            beforeImage={sourceImage}
            afterImage={resultImage}
            naturalWidth={sourceImgEl?.naturalWidth}
            naturalHeight={sourceImgEl?.naturalHeight}
            isProcessing={procState.isProcessing}
            onUploadSource={loadSourceFile}
            onOpenFullscreen={() => setIsFullscreen(true)}
          />
        </div>

        <ProcessingLog state={procState} />
      </main>

      {/* Fullscreen Lightbox Overlay */}
      {isFullscreen && sourceImage && (
        <div
          className="fixed inset-0 z-50 flex flex-col bg-[#050505]/98 p-6 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-label="Fullscreen comparison viewer"
        >
          <div className="mb-4 flex h-10 shrink-0 items-center justify-between gap-4">
            <div className="flex min-w-0 items-center gap-2 text-xs text-zinc-400">
              <span className="truncate font-medium text-zinc-100">
                {activeLookLabel}
              </span>
              {selection && (
                <>
                  <span aria-hidden="true" className="text-zinc-600">·</span>
                  <span className="whitespace-nowrap">
                    {balanceMode === 'auto' ? 'Auto-Balanced' : 'Full Strength'}
                  </span>
                </>
              )}
              <span aria-hidden="true" className="text-zinc-600">·</span>
              <span className="whitespace-nowrap text-zinc-500">Press Esc to close</span>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              {resultImage && (
                <button
                  type="button"
                  onClick={handleDownload}
                  className="flex items-center gap-2 rounded-lg bg-[#F4F4F5] px-4 py-2 text-xs font-semibold text-[#050505] transition-colors hover:bg-white whitespace-nowrap shrink-0"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download Now
                </button>
              )}
              <button
                type="button"
                onClick={() => setIsFullscreen(false)}
                aria-label="Close fullscreen viewer"
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/15 bg-white/[0.04] text-zinc-200 transition-colors hover:border-white/30 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="flex min-h-0 flex-1 items-center justify-center">
            <ComparisonViewer
              beforeImage={sourceImage}
              afterImage={resultImage}
              naturalWidth={sourceImgEl?.naturalWidth}
              naturalHeight={sourceImgEl?.naturalHeight}
              isProcessing={procState.isProcessing}
              isFullscreen
            />
          </div>
        </div>
      )}
    </div>
  );
}