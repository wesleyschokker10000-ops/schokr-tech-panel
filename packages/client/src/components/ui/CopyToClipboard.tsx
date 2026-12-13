import React from 'react';
import { ClipboardIcon, CheckIcon } from '@heroicons/react/24/outline';
import { Button } from '@/components/ui/Button';

interface CopyToClipboardProps {
  value: string;
  className?: string;
  onCopy?: () => void;
  onError?: (error: unknown) => void;
}

export function CopyToClipboard({ value, className, onCopy, onError }: CopyToClipboardProps) {
  const [copied, setCopied] = React.useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
      onCopy?.();
    } catch (error) {
      console.error('Failed to copy to clipboard', error);
      onError?.(error);
    }
  };

  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      onClick={handleCopy}
      className={className || 'h-8 w-8 p-0'}
      aria-label="Copy to clipboard"
    >
      {copied ? <CheckIcon className="h-4 w-4 text-green-500" /> : <ClipboardIcon className="h-4 w-4" />}
    </Button>
  );
}

export default CopyToClipboard;
