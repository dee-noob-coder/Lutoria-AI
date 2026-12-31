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
  Sparkles,
  AlertCircle,
  Cpu,
  KeyRound,
  RefreshCw,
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
  computeStringHash,
  downscaleImageToBase64,
  loadImage,
} from './services/imageUtils';
import {
  applyAiImageGrade,
  checkAiStatus,
  clearStoredUserApiKey,
  getStoredUserApiKey,
  saveStoredUserApiKey,
  type AiStatusResponse,
  type GeminiApiError,
} from './services/geminiService';
import { parseCubeLut } from './services/lutParser';
import { computeGrainSeed, WebGLRenderer } from './services/webglService';
import { ComparisonViewer } from './components/ComparisonViewer';
import { ProcessingLog } from './components/ProcessingLog';
import { ApiKeyModal, type ModalTestState } from './components/ApiKeyModal';

type ActiveSelection =
  | { kind: 'preset'; id: string }
  | { kind: 'lut'; id: string }
  | { kind: 'ref_match' }
  | null;

type ResultSource = 'ai' | 'local' | null;

interface AiCacheEntry {
  imageDataUrl: string;
  model: string;
  note: string | null;
}

interface AiErrorBanner {
  message: string;
  code?: string;
  selection: ActiveSelection;
  mode: BalanceMode;
}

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
  selectiveSat: [1, 1, 1],
  skinSat: 1,
  contrastPivot: 0.5,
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
  // Server key status + optional browser-local BYOK Gemini API key
  const [serverKeyConfigured, setServerKeyConfigured] = useState(false);
  const [userApiKey, setUserApiKey] = useState<string>(() => getStoredUserApiKey());
  const [keyTestState, setKeyTestState] = useState<ModalTestState>({ status: 'idle' });
  const [isKeyModalOpen, setIsKeyModalOpen] = useState(false);
  const [forceLocalMode, setForceLocalMode] = useState(false);

  const aiAvailable = Boolean(userApiKey);
  const isAiMode = aiAvailable && !forceLocalMode;

  // Image State (data URLs & decoded HTMLImageElements)
  const [sourceImage, setSourceImage] = useState<string | null>(null);
  const [sourceHash, setSourceHash] = useState<string>('');
  const [refImage, setRefImage] = useState<string | null>(null);
  const [refHash, setRefHash] = useState<string>('');
  const [resultImage, setResultImage] = useState<string | null>(null);
  const [resultSource, setResultSource] = useState<ResultSource>(null);
  const [resultCacheHit, setResultCacheHit] = useState(false);
  const [resultModel, setResultModel] = useState<string | null>(null);
  const [sourceImgEl, setSourceImgEl] = useState<HTMLImageElement | null>(null);
  const [refImgEl, setRefImgEl] = useState<HTMLImageElement | null>(null);

  // Cached linear stats & local frame analysis profile
  const [sourceStats, setSourceStats] = useState<ColorStats | null>(null);
  const [refStats, setRefStats] = useState<ColorStats | null>(null);
  const [imageProfile, setImageProfile] = useState<ImageProfile | null>(null);

  // Grading mode, active selection & optional note
  const [balanceMode, setBalanceMode] = useState<BalanceMode>('auto');
  const [selection, setSelection] = useState<ActiveSelection>(null);
  const [customLuts, setCustomLuts] = useState<CubeLut[]>([]);
  const [coloristNote, setColoristNote] = useState<string | null>(null);
  const [adaptNote, setAdaptNote] = useState<string | null>(null);

  // UI, toast & explicit error states
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [aiError, setAiError] = useState<AiErrorBanner | null>(null);
  const [lutError, setLutError] = useState<string | null>(null);
  const [webglReady, setWebglReady] = useState(true);
  const [activePipelineMode, setActivePipelineMode] = useState<'ai' | 'local'>('local');
  const [procState, setProcState] = useState<ProcessingState>({
    isProcessing: false,
    stage: '',
    progress: 0,
  });

  // WebGL, cache & lifecycle refs
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const rendererRef = useRef<WebGLRenderer | null>(null);
  const aiCacheRef = useRef<Map<string, AiCacheEntry>>(new Map());
  const finishTimerRef = useRef<number | null>(null);
  const renderSeqRef = useRef(0);

  // Initialize WebGL2 / WebGL1 / Canvas 2D renderer and check server key status
  useEffect(() => {
    let active = true;
    checkAiStatus().then((status) => {
      if (active) setServerKeyConfigured(status.serverKeyConfigured);
    });

    if (canvasRef.current) {
      try {
        rendererRef.current = new WebGLRenderer(canvasRef.current);
        setWebglReady(true);
      } catch (e) {
        console.error('Renderer Init Failed', e);
        setWebglReady(false);
        setErrorMsg('Unable to initialize the local WebGL grading engine in this browser.');
      }
    }

    return () => {
      active = false;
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

  const updateProgress = (stage: string, progress: number, pipeline: 'ai' | 'local') => {
    if (finishTimerRef.current) {
      window.clearTimeout(finishTimerRef.current);
      finishTimerRef.current = null;
    }
    setActivePipelineMode(pipeline);
    setProcState({ isProcessing: true, stage, progress });
  };

  const finishProcessing = (seq: number) => {
    if (seq !== renderSeqRef.current) return;
    setProcState({ isProcessing: false, stage: 'Complete', progress: 100 });
    finishTimerRef.current = window.setTimeout(() => {
      setProcState({ isProcessing: false, stage: '', progress: 0 });
    }, 700);
  };

  const clearProcessingImmediate = (seq: number) => {
    if (seq !== renderSeqRef.current) return;
    if (finishTimerRef.current) {
      window.clearTimeout(finishTimerRef.current);
      finishTimerRef.current = null;
    }
    setProcState({ isProcessing: false, stage: '', progress: 0 });
  };

  const renderLocalWebGL = useCallback(
    (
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

      const seq = ++renderSeqRef.current;
      setErrorMsg(null);
      setAiError(null);
      setResultCacheHit(false);
      setResultModel(null);
      updateProgress('Source Analysis', 20, 'local');

      const srcStats = opts?.stats ?? sourceStats ?? computeColorStats(img);
      const profile = opts?.profile ?? imageProfile ?? computeImageProfile(img);
      const availableLuts = opts?.luts ?? customLuts;

      const params = createBaseParams();
      params.sourceStats = srcStats;

      const isAuto = mode === 'auto';
      params.exposure = isAuto ? profile.recommendedExposure : 0;
      params.mixStrength = isAuto ? profile.recommendedStrength : 1.0;

      let lookKey = 'none';

      if (targetSelection.kind === 'preset') {
        const preset: Preset | undefined = PRESETS.find(
          (p) => p.id === targetSelection.id
        );
        if (!preset) {
          finishProcessing(seq);
          return;
        }
        lookKey = preset.id;
        if (preset.defaultParams) {
          // Preset exposure is a look offset on top of a halved auto trim,
          // so Auto-Balanced exposure correction is not silently discarded.
          const autoExposure = params.exposure;
          Object.assign(params, preset.defaultParams);
          params.exposure =
            autoExposure * 0.5 + (preset.defaultParams.exposure ?? 0);
        }
        if (isAuto) {
          // Auto-Balanced: gentler, image-adapted application of the preset.
          // Strength comes from the frame analysis (0.65-0.90), and the look
          // is compensated for casts/saturation/skin already in the image so
          // e.g. an already-warm frame does not get double Golden Hour yellow
          // and already-green shadows do not get double Joker green.
          // Full Strength skips all of this and applies the preset at 1.0.
          params.mixStrength = profile.recommendedStrength;
          const notes: string[] = [
            `Auto ${Math.round(profile.recommendedStrength * 100)}%`,
          ];
          const clampN = (v: number, lo: number, hi: number) =>
            Math.min(hi, Math.max(lo, v));
          // Existing warm/cool and green/magenta cast: pull preset WB back.
          const warmComp = clampN(profile.warmthCast, -0.35, 0.35);
          const tintComp = clampN(profile.tintCast, -0.3, 0.3);
          params.temperature -= warmComp * 0.16;
          params.tint -= tintComp * 0.14;
          if (Math.abs(warmComp) > 0.08) {
            notes.push(warmComp > 0 ? 'warm frame: less added warmth' : 'cool frame: warmth kept');
          }
          if (tintComp > 0.05) notes.push('green cast: less added green');
          // Shadow/highlight split tints: scale down when the frame already
          // carries that cast in the same tonal zone.
          const shadowCastMatch = clampN(
            Math.abs(profile.shadowWarmth) + Math.abs(profile.shadowTintCast) * 1.4,
            0, 0.6
          );
          const highlightCastMatch = clampN(
            Math.abs(profile.highlightWarmth) + Math.abs(profile.highlightTintCast) * 1.4,
            0, 0.6
          );
          params.shadowTint = params.shadowTint.map(
            (v) => v * (1 - shadowCastMatch * 0.45)
          ) as [number, number, number];
          params.highlightTint = params.highlightTint.map(
            (v) => v * (1 - highlightCastMatch * 0.45)
          ) as [number, number, number];
          // Already-saturated frame: ease saturation-boosting looks, deepen
          // desaturating looks slightly so the character still lands.
          if (profile.meanSaturation > 0.42) {
            params.saturation *= params.saturation >= 1 ? 0.94 : 0.95;
            notes.push('saturated frame: saturation eased');
          } else if (profile.meanSaturation < 0.16 && params.saturation < 1) {
            params.saturation = Math.min(1, params.saturation * 1.08);
            notes.push('muted frame: desaturation softened');
          }
          // Skin-heavy frame: stronger skin protection, gentler WB/tint.
          if (profile.skinRatio > 0.10) {
            params.skinSat += (1 - params.skinSat) * 0.6;
            params.temperature *= 0.8;
            params.tint *= 0.75;
            notes.push(`skin ${Math.round(profile.skinRatio * 100)}%: skin protected`);
          }
          // Dark frame: soften contrast so shadows do not crush further.
          // Bright/clipped frame: pull exposure and contrast back.
          if (profile.p50 < 0.30) {
            params.contrast *= 0.82;
            notes.push('dark frame: contrast softened');
          }
          if (profile.highlightClipRatio > 0.06) {
            params.exposure -= 0.08;
            params.contrast *= 0.9;
            notes.push('bright highlights: exposure pulled back');
          }
          setAdaptNote(notes.join(' · '));
        } else {
          params.mixStrength = 1.0;
          setAdaptNote('Full Strength 100% · no adaptation');
        }
        params.mix = 0;
        params.lut = null;
      } else if (targetSelection.kind === 'lut') {
        const lut = availableLuts.find((l) => l.id === targetSelection.id);
        if (!lut) {
          finishProcessing(seq);
          return;
        }
        lookKey = lut.id;
        params.lut = lut;
        params.mix = 0;
        params.satRolloff = 0.0;
      } else if (targetSelection.kind === 'ref_match') {
        const tgtStats =
          opts?.targetRefStats ??
          refStats ??
          (refImgEl ? computeColorStats(refImgEl) : null);
        if (!tgtStats) {
          finishProcessing(seq);
          return;
        }
        lookKey = 'ref_match';
        params.targetStats = tgtStats;
        params.mix = 1.0;
        params.satRolloff = 0.35;
        params.contrast = 0.06;
        params.lut = null;
        params.exposure = isAuto ? profile.recommendedExposure * 0.35 : 0;
      }

      updateProgress('Look Render', 78, 'local');
      params.grainSeed = computeGrainSeed(
        img.naturalWidth || img.width,
        img.naturalHeight || img.height,
        lookKey
      );

      try {
        renderer.render(img, params);
        const resultUrl = renderer.toDataURL('image/jpeg', 0.95);
        setResultImage(resultUrl);
        setResultSource('local');
        setColoristNote(null);
      } catch (e) {
        console.error('Render error', e);
        setErrorMsg('Failed to render the graded frame.');
      } finally {
        finishProcessing(seq);
      }
    },
    [sourceImgEl, sourceStats, imageProfile, customLuts, refStats, refImgEl]
  );

  const renderAiGrade = useCallback(
    async (
      targetSelection: ActiveSelection,
      mode: BalanceMode,
      opts?: { bypassCache?: boolean }
    ) => {
      if (!sourceImgEl || !targetSelection || targetSelection.kind === 'lut') return;
      if (!aiAvailable) {
        renderLocalWebGL(targetSelection, mode);
        return;
      }

      const seq = ++renderSeqRef.current;
      setErrorMsg(null);
      setAiError(null);

      // Build deterministic cache key: hash(sourceImage) + presetId (or refHash)
      const cacheKey =
        targetSelection.kind === 'preset'
          ? `${sourceHash}:${targetSelection.id}:${mode}`
          : `${sourceHash}:ref:${refHash}:${mode}`;

      if (!opts?.bypassCache) {
        const cached = aiCacheRef.current.get(cacheKey);
        if (cached) {
          setResultImage(cached.imageDataUrl);
          setResultSource('ai');
          setResultCacheHit(true);
          setResultModel(cached.model);
          setColoristNote(cached.note);
          clearProcessingImmediate(seq);
          return;
        }
      }

      updateProgress('Downscale Frame', 16, 'ai');

      let sourceBase64 = '';
      let refBase64 = '';
      try {
        sourceBase64 = downscaleImageToBase64(sourceImgEl, 1152, 0.85);
        if (targetSelection.kind === 'ref_match') {
          if (!refImgEl) {
            clearProcessingImmediate(seq);
            return;
          }
          refBase64 = downscaleImageToBase64(refImgEl, 1152, 0.85);
        }
      } catch (err) {
        clearProcessingImmediate(seq);
        setAiError({
          message: err instanceof Error ? err.message : 'Failed to prepare image for AI grading.',
          selection: targetSelection,
          mode,
        });
        return;
      }

      updateProgress('Gemini Image Grade', 45, 'ai');

      try {
        const aiTarget =
          targetSelection.kind === 'preset'
            ? {
                kind: 'preset' as const,
                preset: PRESETS.find((p) => p.id === targetSelection.id) ?? PRESETS[0],
              }
            : {
                kind: 'reference' as const,
                refBase64,
              };

        const graded = await applyAiImageGrade({
          sourceBase64,
          sourceWidth: sourceImgEl.naturalWidth || sourceImgEl.width,
          sourceHeight: sourceImgEl.naturalHeight || sourceImgEl.height,
          target: aiTarget,
          balanceMode: mode,
          userApiKey: userApiKey || undefined,
        });

        if (seq !== renderSeqRef.current) return;

        aiCacheRef.current.set(cacheKey, {
          imageDataUrl: graded.imageDataUrl,
          model: graded.model,
          note: graded.note,
        });

        setResultImage(graded.imageDataUrl);
        setResultSource('ai');
        setResultCacheHit(false);
        setResultModel(graded.model);
        setColoristNote(graded.note);
        finishProcessing(seq);
      } catch (err) {
        if (seq !== renderSeqRef.current) return;
        clearProcessingImmediate(seq);
        const apiErr = err as GeminiApiError;
        const exactMessage =
          apiErr instanceof Error && apiErr.message
            ? apiErr.message
            : 'Unknown error calling Gemini image grading endpoint.';
        // NEVER silently fall back to local WebGL when user is in AI mode
        setAiError({
          message: exactMessage,
          code: apiErr?.code,
          selection: targetSelection,
          mode,
        });
      }
    },
    [sourceImgEl, refImgEl, sourceHash, refHash, aiAvailable, userApiKey, renderLocalWebGL]
  );

  const applySelection = useCallback(
    async (
      targetSelection: ActiveSelection,
      mode: BalanceMode,
      opts?: { bypassCache?: boolean }
    ) => {
      if (!targetSelection) return;
      if (targetSelection.kind === 'lut') {
        renderLocalWebGL(targetSelection, mode);
        return;
      }
      if (isAiMode) {
        await renderAiGrade(targetSelection, mode, opts);
      } else {
        renderLocalWebGL(targetSelection, mode);
      }
    },
    [isAiMode, renderAiGrade, renderLocalWebGL]
  );

  const handleSaveUserKey = (
    cleanedKey: string,
    nextTestState: ModalTestState,
    status?: AiStatusResponse
  ) => {
    const saved = saveStoredUserApiKey(cleanedKey);
    const changed = saved !== userApiKey;
    setUserApiKey(saved);
    setKeyTestState(nextTestState);
    if (status) {
      setServerKeyConfigured(status.serverKeyConfigured);
    }
    if (saved) {
      setForceLocalMode(false);
      setAiError(null);
    }
    if (changed) {
      aiCacheRef.current.clear();
      setResultCacheHit(false);
    }
  };

  const handleClearUserKey = () => {
    clearStoredUserApiKey();
    setUserApiKey('');
    setKeyTestState({ status: 'idle' });
    setForceLocalMode(false);
    setAiError(null);
    aiCacheRef.current.clear();
    setResultCacheHit(false);
  };

  const handleRetryAi = async () => {
    if (!aiError?.selection) return;
    await renderAiGrade(aiError.selection, aiError.mode, { bypassCache: true });
  };

  const handleSwitchToLocal = () => {
    const pendingSelection = aiError?.selection ?? selection;
    const pendingMode = aiError?.mode ?? balanceMode;
    setForceLocalMode(true);
    setAiError(null);
    if (pendingSelection && sourceImgEl && webglReady) {
      setSelection(pendingSelection);
      renderLocalWebGL(pendingSelection, pendingMode);
    }
  };

  // Load source image from File object
  const loadSourceFile = (file: File) => {
    setErrorMsg(null);
    setAiError(null);
    const reader = new FileReader();
    reader.onloadend = async () => {
      const url = reader.result as string;
      try {
        const img = await loadImage(url);
        const stats = computeColorStats(img);
        const profile = computeImageProfile(img);
        const hash = computeStringHash(url);
        renderSeqRef.current++;
        setSourceImage(url);
        setSourceHash(hash);
        setSourceImgEl(img);
        setSourceStats(stats);
        setImageProfile(profile);
        setResultImage(null);
        setResultSource(null);
        setResultCacheHit(false);
        setResultModel(null);
        setSelection(null);
        setColoristNote(null);
        setAdaptNote(null);
      } catch (err) {
        console.error('Failed to load source image', err);
        setErrorMsg('Unable to decode that image file. Try a JPEG, PNG, or WebP still.');
      }
    };
    reader.readAsDataURL(file);
  };

  const loadRefFile = (file: File) => {
    setErrorMsg(null);
    setAiError(null);
    const reader = new FileReader();
    reader.onloadend = async () => {
      const url = reader.result as string;
      try {
        const img = await loadImage(url);
        const stats = computeColorStats(img);
        const hash = computeStringHash(url);
        setRefImage(url);
        setRefHash(hash);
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
        renderLocalWebGL(nextSelection, balanceMode, { luts: nextLuts });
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
      setResultSource(null);
      setResultCacheHit(false);
      setResultModel(null);
      setColoristNote(null);
    }
  };

  const handleSelectPreset = async (preset: Preset) => {
    if (!sourceImgEl) return;
    if (!isAiMode && !webglReady) return;
    const next: ActiveSelection = { kind: 'preset', id: preset.id };
    setSelection(next);
    await applySelection(next, balanceMode);
  };

  const handleSelectLut = (lut: CubeLut) => {
    if (!sourceImgEl || !webglReady) return;
    const next: ActiveSelection = { kind: 'lut', id: lut.id };
    setSelection(next);
    renderLocalWebGL(next, balanceMode);
  };

  const handleInstantMatch = async () => {
    if (!sourceImgEl || !refImgEl) return;
    if (!isAiMode && !webglReady) return;
    const next: ActiveSelection = { kind: 'ref_match' };
    setSelection(next);
    await applySelection(next, balanceMode);
  };

  const handleBalanceModeChange = async (mode: BalanceMode) => {
    if (mode === balanceMode) return;
    setBalanceMode(mode);
    if (sourceImgEl && selection) {
      await applySelection(selection, mode);
    }
  };

  const handleResetLook = () => {
    renderSeqRef.current++;
    setAdaptNote(null);
    setSelection(null);
    setResultImage(null);
    setResultSource(null);
    setResultCacheHit(false);
    setResultModel(null);
    setColoristNote(null);
    setErrorMsg(null);
    setAiError(null);
  };

  const handleClearSource = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    renderSeqRef.current++;
    setSourceImage(null);
    setSourceHash('');
    setSourceImgEl(null);
    setSourceStats(null);
    setImageProfile(null);
    setResultImage(null);
    setResultSource(null);
    setResultCacheHit(false);
    setResultModel(null);
    setSelection(null);
    setColoristNote(null);
    setAiError(null);
    setIsFullscreen(false);
  };

  const handleClearRef = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setRefImage(null);
    setRefHash('');
    setRefImgEl(null);
    setRefStats(null);
    if (selection?.kind === 'ref_match') {
      renderSeqRef.current++;
      setSelection(null);
      setResultImage(null);
      setResultSource(null);
      setResultCacheHit(false);
      setResultModel(null);
      setColoristNote(null);
      setAiError(null);
    }
  };

  const handleDownload = async () => {
    if (!resultImage) return;

    let exportUrl = resultImage;
    if (resultSource === 'local' && rendererRef.current) {
      try {
        exportUrl = rendererRef.current.toDataURL('image/jpeg', 0.95);
      } catch {
        exportUrl = resultImage;
      }
    } else if (resultSource === 'ai' && !resultImage.startsWith('data:image/jpeg')) {
      // Convert AI PNG/WebP output to high-quality JPEG for consistent export
      try {
        const img = await loadImage(resultImage);
        const exportCanvas = document.createElement('canvas');
        exportCanvas.width = img.naturalWidth || img.width;
        exportCanvas.height = img.naturalHeight || img.height;
        const ctx = exportCanvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0);
          exportUrl = exportCanvas.toDataURL('image/jpeg', 0.95);
        }
      } catch {
        exportUrl = resultImage;
      }
    }

    const activeLabel =
      selection?.kind === 'preset'
        ? PRESETS.find((p) => p.id === selection.id)?.id ?? 'grade'
        : selection?.kind === 'lut'
        ? 'lut'
        : selection?.kind === 'ref_match'
        ? 'match'
        : 'grade';

    const suffix = resultSource === 'ai' ? '-ai' : '';
    const link = document.createElement('a');
    link.href = exportUrl;
    link.download = `lutoria-${activeLabel}${suffix}-${Date.now()}.jpg`;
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

  const viewerAfterLabel =
    resultSource === 'ai'
      ? `After · AI Grade${resultCacheHit ? ' (Cached)' : ''}`
      : resultSource === 'local'
      ? 'After · WebGL LUT'
      : 'After';

  return (
    <div className="flex h-screen w-full overflow-hidden bg-[#050505] text-zinc-200 font-sans">
      {/* Offscreen WebGL canvas with preserveDrawingBuffer enabled */}
      <canvas ref={canvasRef} className="hidden" aria-hidden="true" />

      {/* Left Studio Rail */}
      <aside className="flex w-80 shrink-0 flex-col border-r border-white/[0.08] bg-[#0C0C0D]">
        {/* Brand Header */}
        <div className="flex h-14 shrink-0 items-center justify-between gap-2 border-b border-white/[0.08] px-5">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[#E09F3E]/30 bg-[#E09F3E]/15 text-[#E09F3E]">
              <Film className="h-4 w-4" />
            </div>
            <span className="truncate text-sm font-semibold tracking-tight text-zinc-100 whitespace-nowrap">
              Lutoria AI
            </span>
          </div>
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
                disabled={!sourceImgEl || procState.isProcessing || (!isAiMode && !webglReady)}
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

                {adaptNote && selection?.kind === 'preset' && (
                  <p className="font-mono text-[11px] leading-relaxed text-amber-200/80">
                    {adaptNote}
                  </p>
                )}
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
                          3D LUT · {lut.size}³ · Local WebGL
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

            <div className="space-y-2">
              {PRESETS.map((preset) => {
                const isActive =
                  selection?.kind === 'preset' && selection.id === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handleSelectPreset(preset)}
                    disabled={!sourceImgEl || procState.isProcessing || (!isAiMode && !webglReady)}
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
        <header className="flex h-14 shrink-0 items-center justify-between gap-4 overflow-hidden border-b border-white/[0.08] px-6">
          <div className="flex min-w-0 flex-1 items-center gap-2 overflow-hidden text-xs text-zinc-400">
            <span className="truncate font-medium text-zinc-200">
              {activeLookLabel}
            </span>
            {selection && (
              <>
                <span aria-hidden="true" className="hidden lg:inline text-zinc-600">·</span>
                <span className="hidden lg:inline whitespace-nowrap shrink-0 text-zinc-500">
                  {balanceMode === 'auto' ? 'Auto-Balanced' : 'Full Strength'}
                </span>
              </>
            )}
            {sourceImgEl && (
              <>
                <span aria-hidden="true" className="hidden xl:inline text-zinc-600">·</span>
                <span className="hidden xl:inline whitespace-nowrap shrink-0 font-mono text-[11px] tabular-nums text-zinc-500">
                  {sourceImgEl.naturalWidth}×{sourceImgEl.naturalHeight}
                </span>
              </>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {/* Optional BYOK API Key Button */}
            <button
              type="button"
              onClick={() => setIsKeyModalOpen(true)}
              className={`flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                userApiKey
                  ? keyTestState.status === 'valid'
                    ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-200 hover:bg-emerald-500/15'
                    : keyTestState.status === 'invalid'
                    ? 'border-red-500/35 bg-red-500/10 text-red-200 hover:bg-red-500/15'
                    : 'border-[#E09F3E]/35 bg-[#E09F3E]/10 text-[#F6D39A] hover:bg-[#E09F3E]/15'
                  : 'border-white/10 bg-white/[0.03] text-zinc-300 hover:border-white/25 hover:text-white'
              }`}
            >
              <KeyRound className="h-3.5 w-3.5" />
              API Key
            </button>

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

        {/* Inline Engine Error Notification */}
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

        {/* Explicit AI Error Banner (NEVER silently falls back) */}
        {aiError && (
          <div
            role="alert"
            className="mx-6 mt-4 flex flex-col gap-3 rounded-lg border border-red-500/35 bg-red-500/10 px-4 py-3 text-xs text-red-100 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="flex min-w-0 items-start gap-2.5">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-300" />
              <div className="min-w-0 space-y-0.5">
                <p className="font-semibold text-red-100">
                  Gemini AI Image Grade Failed
                </p>
                <p className="break-words text-[11px] leading-relaxed text-red-200/90">
                  {aiError.message}
                </p>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {aiError.code === 'NO_API_KEY' ? (
                <button
                  type="button"
                  onClick={() => setIsKeyModalOpen(true)}
                  className="flex items-center gap-1.5 rounded-md border border-[#E09F3E]/40 bg-[#E09F3E]/20 px-3 py-1.5 text-[11px] font-medium text-[#F6D39A] transition-colors hover:bg-[#E09F3E]/30 whitespace-nowrap"
                >
                  <KeyRound className="h-3 w-3" />
                  Add API Key
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleRetryAi}
                  className="flex items-center gap-1.5 rounded-md border border-red-400/40 bg-red-500/20 px-3 py-1.5 text-[11px] font-medium text-white transition-colors hover:bg-red-500/30 whitespace-nowrap"
                >
                  <RefreshCw className="h-3 w-3" />
                  Retry
                </button>
              )}
              <button
                type="button"
                onClick={handleSwitchToLocal}
                className="flex items-center gap-1.5 rounded-md border border-white/15 bg-white/[0.06] px-3 py-1.5 text-[11px] font-medium text-zinc-100 transition-colors hover:bg-white/[0.12] whitespace-nowrap"
              >
                <Cpu className="h-3 w-3" />
                Switch to Local WebGL
              </button>
              <button
                type="button"
                onClick={() => setAiError(null)}
                aria-label="Dismiss AI error"
                className="flex h-7 w-7 items-center justify-center rounded text-red-300 transition-colors hover:bg-white/10 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Verification strip showing model / cache hit when AI image is displayed */}
        {resultSource === 'ai' && !aiError && !errorMsg && (
          <div className="mx-6 mt-4 flex items-center justify-between gap-4 border-b border-white/[0.06] pb-3 text-xs text-zinc-300">
            <p className="flex min-w-0 items-center gap-2">
              <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#E09F3E]" />
              <span className="font-medium text-zinc-100 whitespace-nowrap">
                AI Image Grade
              </span>
              {resultModel && (
                <span className="font-mono text-[11px] text-zinc-500 whitespace-nowrap">
                  {resultModel}
                </span>
              )}
              {resultCacheHit && (
                <span className="rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] text-zinc-300 whitespace-nowrap">
                  Cached
                </span>
              )}
              {coloristNote && (
                <span className="truncate text-zinc-400" title={coloristNote}>
                  · {coloristNote}
                </span>
              )}
            </p>
            <button
              type="button"
              onClick={() => setColoristNote(null)}
              aria-label="Dismiss AI note"
              className="shrink-0 text-zinc-500 transition-colors hover:text-zinc-200"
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
            afterLabel={viewerAfterLabel}
            naturalWidth={sourceImgEl?.naturalWidth}
            naturalHeight={sourceImgEl?.naturalHeight}
            isProcessing={procState.isProcessing}
            onUploadSource={loadSourceFile}
            onOpenFullscreen={() => setIsFullscreen(true)}
          />
        </div>

        <ProcessingLog state={procState} mode={activePipelineMode} />
      </main>

      {/* Optional BYOK Gemini API Key Modal */}
      <ApiKeyModal
        isOpen={isKeyModalOpen}
        currentKey={userApiKey}
        serverKeyConfigured={serverKeyConfigured}
        lastTestState={keyTestState}
        onClose={() => setIsKeyModalOpen(false)}
        onSaveKey={handleSaveUserKey}
        onClearKey={handleClearUserKey}
      />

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
              afterLabel={viewerAfterLabel}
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