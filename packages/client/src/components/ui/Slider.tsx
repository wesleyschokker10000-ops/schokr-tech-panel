import React, { useCallback, useRef } from 'react';
import { cn } from '@/utils/cn';

interface SliderProps {
  min?: number;
  max?: number;
  step?: number;
  value: number;
  onChange: (value: number) => void;
  disabled?: boolean;
  labelledBy?: string;
  ariaLabel?: string;
  className?: string;
}

export function Slider({
  min = 0,
  max = 100,
  step = 1,
  value,
  onChange,
  disabled,
  labelledBy,
  ariaLabel,
  className,
}: SliderProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ pointerId: number } | null>(null);

  const clamp = useCallback((next: number) => Math.min(max, Math.max(min, next)), [min, max]);

  const valueToPercent = useCallback(() => {
    const range = max - min || 1;
    return ((clamp(value) - min) / range) * 100;
  }, [clamp, min, max, value]);

  const updateFromClientX = useCallback(
    (clientX: number) => {
      const track = trackRef.current;
      if (!track) return;
      const rect = track.getBoundingClientRect();
      const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
      const next = min + ratio * (max - min);
      const stepped = Math.round((clamp(next) - min) / step) * step + min;
      onChange(Math.min(max, Math.max(min, stepped)));
    },
    [min, max, step, clamp, onChange],
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { pointerId: e.pointerId };
    updateFromClientX(e.clientX);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled || !dragRef.current || dragRef.current.pointerId !== e.pointerId) return;
    updateFromClientX(e.clientX);
  };

  const endDrag = () => {
    dragRef.current = null;
  };

  const nudge = (dir: 1 | -1) => {
    if (disabled) return;
    onChange(clamp(value + dir * step));
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    switch (e.key) {
      case 'ArrowRight':
      case 'ArrowUp':
        e.preventDefault();
        nudge(1);
        break;
      case 'ArrowLeft':
      case 'ArrowDown':
        e.preventDefault();
        nudge(-1);
        break;
      case 'Home':
        e.preventDefault();
        onChange(min);
        break;
      case 'End':
        e.preventDefault();
        onChange(max);
        break;
    }
  };

  const percent = valueToPercent();

  return (
    <div
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-label={ariaLabel}
      aria-labelledby={labelledBy}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      aria-valuetext={`${value}`}
      aria-disabled={disabled || undefined}
      className={cn(
        'group relative flex h-5 touch-none items-center select-none outline-none focus-ring rounded',
        disabled && 'opacity-50 cursor-not-allowed',
        className,
      )}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onKeyDown={handleKeyDown}
    >
      {/* Track */}
      <div ref={trackRef} className="relative h-1.5 w-full rounded-full bg-neutral-200 dark:bg-neutral-700">
        {/* Fill */}
        <div
          className="absolute inset-y-0 left-0 rounded-full bg-neutral-800 dark:bg-neutral-100"
          style={{ width: `${percent}%` }}
        />
        {/* Thumb */}
        <div
          className="absolute top-1/2 h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-neutral-800 bg-white shadow-sm transition-shadow group-hover:shadow-md group-focus-visible:ring-2 group-focus-visible:ring-neutral-400 dark:border-neutral-100 dark:bg-neutral-800 dark:group-focus-visible:ring-neutral-500"
          style={{ left: `${percent}%` }}
        />
      </div>
    </div>
  );
}

export default Slider;
