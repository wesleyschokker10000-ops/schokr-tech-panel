import React, { useState, useEffect } from 'react';
import { getGravatarUrl } from '@/utils/gravatar';
import { cn } from '@/utils/cn';

interface AvatarProps {
  email?: string | null;
  username?: string | null;
  imageUrl?: string | null;
  size?: number;
  className?: string;
  fallbackClassName?: string;
  fallbackTextClassName?: string;
}

export function Avatar({
  email,
  username,
  imageUrl,
  size = 40,
  className,
  fallbackClassName,
  fallbackTextClassName,
}: AvatarProps) {
  const [gravatarUrl, setGravatarUrl] = useState<string | null>(null);
  const [imageError, setImageError] = useState(false);

  const seed = email?.trim() || username?.trim() || '';
  const forceDefault = !email?.trim();

  useEffect(() => {
    if (imageUrl || !seed || imageError) {
      setGravatarUrl(null);
      return;
    }
    let cancelled = false;
    getGravatarUrl(seed, size, { forceDefault })
      .then((url) => {
        if (!cancelled) setGravatarUrl(url);
      })
      .catch(() => {
        if (!cancelled) setGravatarUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [seed, forceDefault, size, imageError, imageUrl]);

  const initial = username?.charAt(0).toUpperCase() || email?.charAt(0).toUpperCase() || 'U';
  const showGravatar = !imageUrl && gravatarUrl && !imageError;
  const showImage = !!imageUrl && !imageError;

  return (
    <div
      className={cn('flex items-center justify-center rounded-md flex-shrink-0 overflow-hidden', className)}
      style={{ width: size, height: size }}
    >
      {showImage ? (
        <img
          src={imageUrl}
          alt={username || email || 'Avatar'}
          onError={() => setImageError(true)}
          className="w-full h-full object-cover"
        />
      ) : showGravatar ? (
        <img
          src={gravatarUrl}
          alt={username || email || 'Avatar'}
          onError={() => setImageError(true)}
          className="w-full h-full object-cover"
        />
      ) : (
        <div
          className={cn(
            'w-full h-full flex items-center justify-center font-medium uppercase',
            fallbackClassName || 'bg-yellow-500 border border-yellow-600/50 text-yellow-800',
          )}
        >
          <span
            className={cn('font-medium uppercase', fallbackTextClassName || 'text-yellow-800')}
            style={{ fontSize: `${size * 0.4}px` }}
          >
            {initial}
          </span>
        </div>
      )}
    </div>
  );
}
