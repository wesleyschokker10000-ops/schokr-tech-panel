import React, { useCallback, useEffect, useRef, useState } from 'react';
import Modal, { ModalFooter } from '@/components/ui/Modal';
import Button from '@/components/ui/Button';
import { Slider } from '@/components/ui/Slider';
import { PhotoIcon } from '@heroicons/react/24/outline';
interface ImageCropModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  /** Width-to-height ratio of the crop (e.g. 1 for avatar, 10/3 for banner). */
  aspect: number;
  /** Preview frame shape hint; output is always a rectangle of `aspect`. */
  shape?: 'square' | 'circle';
  maxWidth: number;
  quality: number;
  onConfirm: (dataUrl: string) => void | Promise<void>;
}
interface Bitmap {
  image: CanvasImageSource;
  width: number;
  height: number;
}
function readImage(file: File): Promise<Bitmap> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      resolve({
        image: img,
        width: img.naturalWidth,
        height: img.naturalHeight,
      });
      URL.revokeObjectURL(url);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not read that image'));
    };
    img.src = url;
  });
}
export function ImageCropModal({
  open,
  onClose,
  title,
  aspect,
  shape = 'square',
  maxWidth,
  quality,
  onConfirm,
}: ImageCropModalProps) {
  const [file, setFile] = useState<File | null>(null);
  const [bitmap, setBitmap] = useState<Bitmap | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({
    x: 0,
    y: 0,
  });
  const [saving, setSaving] = useState(false);
  const viewportRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const dragRef = useRef<{
    x: number;
    y: number;
    px: number;
    py: number;
  } | null>(null);
  const [viewport, setViewport] = useState({
    w: 0,
    h: 0,
  });

  // Measure the crop viewport so pan/zoom math uses real pixels.
  useEffect(() => {
    if (!open || !file) return;
    const el = viewportRef.current;
    if (!el) return;
    const measure = () =>
      setViewport({
        w: el.clientWidth,
        h: el.clientHeight,
      });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [open, file]);
  useEffect(() => {
    if (!open) {
      setFile(null);
      setBitmap(null);
      setLoadError(null);
      setZoom(1);
      setPan({
        x: 0,
        y: 0,
      });
      return;
    }
  }, [open]);
  const loadFile = useCallback(async (next: File) => {
    if (!next.type.startsWith('image/')) {
      setLoadError('Please choose an image file.');
      return;
    }
    setLoadError(null);
    try {
      const bmp = await readImage(next);
      setFile(next);
      setBitmap(bmp);
      setZoom(1);
      setPan({
        x: 0,
        y: 0,
      });
    } catch (e) {
      setLoadError((e as Error)?.message || 'Could not read that image');
    }
  }, []);
  const baseScale = bitmap && viewport.w ? Math.max(viewport.w / bitmap.width, viewport.h / bitmap.height) : 0;
  const displayedW = bitmap && baseScale ? bitmap.width * baseScale * zoom : 0;
  const displayedH = bitmap && baseScale ? bitmap.height * baseScale * zoom : 0;
  const clampPan = useCallback(
    (next: { x: number; y: number }) => {
      const clampX = Math.max(0, (displayedW - viewport.w) / 2);
      const clampY = Math.max(0, (displayedH - viewport.h) / 2);
      return {
        x: Math.min(clampX, Math.max(-clampX, next.x)),
        y: Math.min(clampY, Math.max(-clampY, next.y)),
      };
    },
    [displayedW, displayedH, viewport],
  );
  const offsetX = viewport.w / 2 - displayedW / 2 + pan.x;
  const offsetY = viewport.h / 2 - displayedH / 2 + pan.y;
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      x: e.clientX,
      y: e.clientY,
      px: pan.x,
      py: pan.y,
    };
  };
  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) return;
    const dx = e.clientX - dragRef.current.x;
    const dy = e.clientY - dragRef.current.y;
    setPan(
      clampPan({
        x: dragRef.current.px + dx,
        y: dragRef.current.py + dy,
      }),
    );
  };
  const endDrag = () => {
    dragRef.current = null;
  };
  const confirmCrop = async () => {
    if (!bitmap || !viewport.w || !displayedW) return;
    const srcX = Math.max(0, (-offsetX / displayedW) * bitmap.width);
    const srcY = Math.max(0, (-offsetY / displayedH) * bitmap.height);
    const srcW = (Math.min(viewport.w, displayedW) / displayedW) * bitmap.width;
    const srcH = (Math.min(viewport.h, displayedH) / displayedH) * bitmap.height;
    const outW = maxWidth;
    const outH = Math.max(1, Math.round(maxWidth / aspect));
    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap.image, srcX, srcY, srcW, srcH, 0, 0, outW, outH);
    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    setSaving(true);
    try {
      await onConfirm(dataUrl);
      onClose();
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      className="w-[540px]"
      closable={!saving}
      footer={
        file ? (
          <ModalFooter>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={saving}
              onClick={onClose}
              data-dialog-cancel="true"
            >
              Cancel
            </Button>
            <Button type="button" size="sm" isLoading={saving} onClick={() => void confirmCrop()}>
              Apply
            </Button>
          </ModalFooter>
        ) : (
          <ModalFooter>
            <Button type="button" variant="ghost" data-dialog-cancel="true" onClick={onClose}>
              Cancel
            </Button>
          </ModalFooter>
        )
      }
    >
      {!file ? (
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragOver(true);
          }}
          onDragLeave={() => setIsDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragOver(false);
            const dropped = e.dataTransfer.files?.[0];
            if (dropped) void loadFile(dropped);
          }}
          className={`flex cursor-pointer flex-col items-center justify-center gap-3 rounded-xl border-2 border-dashed py-14 text-center transition-colors ${isDragOver ? 'border-neutral-400 bg-neutral-100 dark:border-neutral-500 dark:bg-neutral-800' : 'border-neutral-300 dark:border-neutral-700'}`}
          onClick={() => inputRef.current?.click()}
        >
          <div className="grid h-12 w-12 place-items-center rounded-full bg-neutral-200 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-300">
            <PhotoIcon className="h-6 w-6" />
          </div>
          <div>
            <div className="text-sm font-medium text-neutral-800 dark:text-neutral-200">Drag & drop an image here</div>
            <div className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
              or <span className="underline">browse</span> from your device
            </div>
          </div>
          <input
            ref={inputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={(e) => {
              const picked = e.target.files?.[0];
              e.target.value = '';
              if (picked) void loadFile(picked);
            }}
          />
          {loadError && <div className="text-xs text-red-500">{loadError}</div>}
        </div>
      ) : (
        <div className="space-y-4">
          <div
            ref={viewportRef}
            className="relative w-full touch-none overflow-hidden rounded-lg border border-neutral-300 dark:border-neutral-700"
            style={{
              aspectRatio: `${aspect}`,
              backgroundColor: '#000',
              borderRadius: shape === 'circle' ? '9999px' : undefined,
            }}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
          >
            {bitmap && displayedW > 0 && (
              <img
                src={file ? URL.createObjectURL(file) : ''}
                alt="Crop preview"
                draggable={false}
                style={{
                  position: 'absolute',
                  left: 0,
                  top: 0,
                  width: displayedW,
                  height: displayedH,
                  transform: `translate(${offsetX}px, ${offsetY}px)`,
                  maxWidth: 'none',
                  userSelect: 'none',
                  pointerEvents: 'none',
                }}
              />
            )}
          </div>

          <div className="flex items-center gap-3">
            <span className="text-xs font-medium text-neutral-500 dark:text-neutral-400">Zoom</span>
            <Slider min={1} max={3} step={0.01} value={zoom} onChange={setZoom} ariaLabel="Zoom" className="flex-1" />
            <span className="w-10 text-right text-xs tabular-nums text-neutral-500 dark:text-neutral-400">
              {zoom.toFixed(2)}×
            </span>
          </div>
          <div className="text-xs text-neutral-500 dark:text-neutral-400">
            Drag the image to position it, and use the slider to zoom.
          </div>

          <Button type="button" variant="ghost" size="sm" disabled={saving} onClick={() => setFile(null)}>
            Choose a different photo
          </Button>
        </div>
      )}
    </Modal>
  );
}
export default ImageCropModal;
