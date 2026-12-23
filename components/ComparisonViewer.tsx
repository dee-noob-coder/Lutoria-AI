import React, { useState, useRef, useEffect, useCallback } from 'react';
import { MoveHorizontal, Upload, Maximize2 } from 'lucide-react';

interface ComparisonViewerProps {
  beforeImage: string | null;
  afterImage: string | null;
  afterLabel?: string;
  naturalWidth?: number;
  naturalHeight?: number;
  isProcessing: boolean;
  isFullscreen?: boolean;
  onUploadSource?: (file: File) => void;
  onOpenFullscreen?: () => void;
}

export const ComparisonViewer: React.FC<ComparisonViewerProps> = ({
  beforeImage,
  afterImage,
  afterLabel = 'After',
  naturalWidth,
  naturalHeight,
  isProcessing,
  isFullscreen = false,
  onUploadSource,
  onOpenFullscreen,
}) => {
  const [sliderPosition, setSliderPosition] = useState(50);
  const [isDragOver, setIsDragOver] = useState(false);
  const [aspectRatio, setAspectRatio] = useState<number>(16 / 9);
  const [frameSize, setFrameSize] = useState<{ width: number; height: number } | null>(null);

  const wrapperRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const isDraggingRef = useRef(false);

  // Track natural image aspect ratio reliably
  useEffect(() => {
    if (naturalWidth && naturalHeight && naturalHeight > 0) {
      setAspectRatio(naturalWidth / naturalHeight);
    }
  }, [naturalWidth, naturalHeight]);

  // Compute exact shared bounding box so Before & After images share identical dimensions
  const recomputeFrame = useCallback(() => {
    const el = wrapperRef.current;
    if (!el || aspectRatio <= 0) return;
    const availW = el.clientWidth;
    const availH = el.clientHeight;
    if (availW === 0 || availH === 0) return;

    let width = availW;
    let height = width / aspectRatio;
    if (height > availH) {
      height = availH;
      width = height * aspectRatio;
    }

    setFrameSize({
      width: Math.floor(width),
      height: Math.floor(height),
    });
  }, [aspectRatio]);

  useEffect(() => {
    recomputeFrame();
    const el = wrapperRef.current;
    if (!el) return;

    const observer = new ResizeObserver(() => {
      recomputeFrame();
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [recomputeFrame, beforeImage, afterImage, isFullscreen]);

  const updateFromClientX = useCallback((clientX: number) => {
    if (!frameRef.current) return;
    const rect = frameRef.current.getBoundingClientRect();
    if (rect.width <= 0) return;
    const pct = ((clientX - rect.left) / rect.width) * 100;
    setSliderPosition(Math.min(100, Math.max(0, pct)));
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!afterImage || isProcessing) return;
    isDraggingRef.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    updateFromClientX(e.clientX);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingRef.current) return;
    updateFromClientX(e.clientX);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isDraggingRef.current) {
      isDraggingRef.current = false;
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer capture already released
      }
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setSliderPosition((p) => Math.max(0, p - (e.shiftKey ? 10 : 2)));
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      setSliderPosition((p) => Math.min(100, p + (e.shiftKey ? 10 : 2)));
    } else if (e.key === 'Home') {
      e.preventDefault();
      setSliderPosition(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      setSliderPosition(100);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragOver(false);
    const file = e.dataTransfer.files?.[0];
    if (file && file.type.startsWith('image/') && onUploadSource) {
      onUploadSource(file);
    }
  };

  const handleEmptyInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file && onUploadSource) {
      onUploadSource(file);
    }
    e.target.value = '';
  };

  // Clean empty dropzone until footage is uploaded
  if (!beforeImage) {
    return (
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragOver(true);
        }}
        onDragLeave={() => setIsDragOver(false)}
        onDrop={handleDrop}
        onClick={() => fileInputRef.current?.click()}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            fileInputRef.current?.click();
          }
        }}
        className={`flex h-full w-full cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed transition-colors ${
          isDragOver
            ? 'border-[#E09F3E]/70 bg-[#E09F3E]/5'
            : 'border-white/10 bg-[#0A0A0B] hover:border-white/20 hover:bg-[#0D0D0F]'
        }`}
      >
        <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full border border-white/10 bg-white/[0.03] text-zinc-400">
          <Upload className="h-5 w-5" />
        </div>
        <p className="text-sm font-medium text-zinc-200">
          Drop a still frame to begin grading
        </p>
        <p className="mt-1.5 text-xs text-zinc-500">
          Or click to browse · Local WebGL LUT or AI Image Grade
        </p>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={handleEmptyInputChange}
        />
      </div>
    );
  }

  const sharedBoxStyle: React.CSSProperties = frameSize
    ? { width: `${frameSize.width}px`, height: `${frameSize.height}px` }
    : { width: '100%', height: '100%' };

  // Source only (before a look is applied) or actively processing
  if (!afterImage) {
    return (
      <div
        ref={wrapperRef}
        className="relative flex h-full w-full items-center justify-center overflow-hidden"
      >
        <div
          className="relative overflow-hidden rounded-lg border border-white/10 bg-black"
          style={sharedBoxStyle}
        >
          <img
            src={beforeImage}
            alt="Source frame"
            onLoad={(e) => {
              const img = e.currentTarget;
              if (img.naturalWidth && img.naturalHeight) {
                setAspectRatio(img.naturalWidth / img.naturalHeight);
              }
            }}
            className="block h-full w-full object-fill select-none"
            draggable={false}
          />

          <span className="pointer-events-none absolute left-3 top-3 rounded bg-black/70 px-2 py-1 text-[11px] font-medium tracking-wide text-zinc-200 backdrop-blur-sm">
            Original
          </span>

          {!isFullscreen && onOpenFullscreen && (
            <button
              type="button"
              onClick={onOpenFullscreen}
              title="Open fullscreen viewer"
              aria-label="Open fullscreen viewer"
              className="absolute right-3 top-3 flex h-8 w-8 items-center justify-center rounded-md bg-black/70 text-zinc-200 backdrop-blur-sm transition-colors hover:bg-black/90 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E09F3E]"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
          )}

          {isProcessing && (
            <div className="absolute inset-0 flex items-center justify-center bg-black/50 backdrop-blur-[2px]">
              <div className="h-7 w-7 animate-spin rounded-full border-2 border-[#E09F3E] border-t-transparent" />
            </div>
          )}
        </div>
      </div>
    );
  }

  // Synchronized Before / After split comparison
  return (
    <div
      ref={wrapperRef}
      className="relative flex h-full w-full items-center justify-center overflow-hidden"
    >
      <div
        ref={frameRef}
        style={sharedBoxStyle}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        className="group relative touch-none select-none overflow-hidden rounded-lg border border-white/10 bg-black cursor-col-resize"
      >
        {/* Before image fills the exact shared frame box */}
        <img
          src={beforeImage}
          alt="Original frame before grading"
          onLoad={(e) => {
            const img = e.currentTarget;
            if (img.naturalWidth && img.naturalHeight) {
              setAspectRatio(img.naturalWidth / img.naturalHeight);
            }
          }}
          className="pointer-events-none absolute inset-0 block h-full w-full object-fill"
          draggable={false}
        />

        {/* After image fills the exact same frame box, clipped horizontally */}
        <div
          className="pointer-events-none absolute inset-0 overflow-hidden"
          style={{ clipPath: `inset(0 ${100 - sliderPosition}% 0 0)` }}
        >
          <img
            src={afterImage}
            alt="Graded frame after look applied"
            className="pointer-events-none absolute inset-0 block h-full w-full object-fill"
            draggable={false}
          />
        </div>

        {/* Split divider & accessible keyboard handle */}
        <div
          role="slider"
          tabIndex={0}
          aria-label="Comparison split slider"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(sliderPosition)}
          onKeyDown={handleKeyDown}
          className="absolute bottom-0 top-0 z-20 w-[1.5px] -translate-x-1/2 bg-white/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E09F3E]"
          style={{ left: `${sliderPosition}%` }}
        >
          <div className="absolute left-1/2 top-1/2 flex h-9 w-9 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-black/20 bg-white text-black shadow-lg transition-transform duration-150 group-active:scale-95">
            <MoveHorizontal className="h-4 w-4" />
          </div>
        </div>

        {/* Quiet corner labels anchored to the actual frame */}
        <span className="pointer-events-none absolute left-3 top-3 z-10 rounded bg-black/70 px-2 py-1 text-[11px] font-medium tracking-wide text-[#E09F3E] backdrop-blur-sm">
          {afterLabel}
        </span>
        <span className="pointer-events-none absolute right-3 top-3 z-10 rounded bg-black/70 px-2 py-1 text-[11px] font-medium tracking-wide text-zinc-200 backdrop-blur-sm">
          Before
        </span>

        {/* Expand to fullscreen lightbox */}
        {!isFullscreen && onOpenFullscreen && (
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onOpenFullscreen();
            }}
            title="Open fullscreen lightbox"
            aria-label="Open fullscreen lightbox"
            className="absolute bottom-3 right-3 z-30 flex h-8 w-8 items-center justify-center rounded-md bg-black/70 text-zinc-200 backdrop-blur-sm transition-colors hover:bg-black/90 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#E09F3E]"
          >
            <Maximize2 className="h-3.5 w-3.5" />
          </button>
        )}

        {isProcessing && (
          <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/45 backdrop-blur-[2px]">
            <div className="h-7 w-7 animate-spin rounded-full border-2 border-[#E09F3E] border-t-transparent" />
          </div>
        )}
      </div>
    </div>
  );
};