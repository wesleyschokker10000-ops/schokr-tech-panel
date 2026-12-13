import React, { useState, useRef, useEffect, useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/utils/cn';
import { DropdownScrollArea } from './DropdownScrollArea';
import { CheckIcon } from '@heroicons/react/24/outline';
import ChevronExpandY from '@/components/icons/ChevronExpandY';

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
  icon?: React.ReactNode;
  flag?: string; // SVG string for flag display
}

export interface SelectProps {
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  disabled?: boolean;
  invalid?: boolean;
  className?: string;
  id?: string;
  required?: boolean;
  variant?: 'default' | 'transparent';
}

export const Select = React.forwardRef<HTMLButtonElement, SelectProps>(function Select(
  {
    value,
    onChange,
    options,
    placeholder = 'Select...',
    disabled,
    invalid,
    className,
    id,
    required,
    variant = 'default',
    ...props
  },
  ref,
) {
  const [isOpen, setIsOpen] = useState(false);
  const [isAnimating, setIsAnimating] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const [dropdownPos, setDropdownPos] = useState<{
    top: number;
    left: number;
    width: number;
    maxHeight: number;
    above: boolean;
  }>({
    top: 0,
    left: 0,
    width: 0,
    maxHeight: 320,
    above: false,
  });

  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const selectedOption = options.find((opt) => opt.value === value);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        setIsOpen(false);
        containerRef.current?.querySelector('button')?.focus({ preventScroll: true });
      }
    };
    const handleClickOutside = (event: MouseEvent) => {
      const target = event.target as Node;
      if (
        containerRef.current &&
        !containerRef.current.contains(target) &&
        dropdownRef.current &&
        !dropdownRef.current.contains(target)
      ) {
        clearTimeout(closeTimerRef.current);
        setIsAnimating(true);
        closeTimerRef.current = setTimeout(() => setIsOpen(false), 150);
      }
    };

    if (isOpen) {
      setIsAnimating(false);
      document.addEventListener('mousedown', handleClickOutside);
      document.addEventListener('keydown', onKey, true);
    }

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', onKey, true);
      clearTimeout(closeTimerRef.current);
    };
  }, [isOpen]);

  const handleSelect = (optionValue: string) => {
    onChange(optionValue);
    setIsOpen(false);
  };

  useLayoutEffect(() => {
    if (!isOpen) return;
    const reposition = () => {
      const button = containerRef.current?.querySelector('button');
      if (!button) return;
      const rect = button.getBoundingClientRect();
      const viewport = window.visualViewport;
      const viewportTop = viewport?.offsetTop ?? 0;
      const viewportLeft = viewport?.offsetLeft ?? 0;
      const height = viewport?.height ?? window.innerHeight;
      const width = viewport?.width ?? window.innerWidth;
      const below = Math.max(0, viewportTop + height - rect.bottom - 12);
      const above = Math.max(0, rect.top - viewportTop - 12);
      const naturalHeight = Math.min(
        320,
        (dropdownRef.current?.querySelector('.dropdown-scroll-viewport')?.scrollHeight ?? 320) + 6,
      );
      const flip = below < naturalHeight && above > below;
      const maxHeight = Math.min(320, flip ? above : below);
      const menuHeight = Math.min(naturalHeight, maxHeight);
      setDropdownPos({
        top: flip ? rect.top - menuHeight - 4 : rect.bottom + 4,
        left: Math.max(viewportLeft + 8, Math.min(rect.left, viewportLeft + width - rect.width - 8)),
        width: Math.min(rect.width, width - 16),
        maxHeight,
        above: flip,
      });
    };
    reposition();
    window.addEventListener('resize', reposition);
    const onScroll = (event: Event) => {
      if (!dropdownRef.current?.contains(event.target as Node)) reposition();
    };
    window.addEventListener('scroll', onScroll, true);
    window.visualViewport?.addEventListener('resize', reposition);
    window.visualViewport?.addEventListener('scroll', reposition);
    return () => {
      window.removeEventListener('resize', reposition);
      window.removeEventListener('scroll', onScroll, true);
      window.visualViewport?.removeEventListener('resize', reposition);
      window.visualViewport?.removeEventListener('scroll', reposition);
    };
  }, [isOpen, options]);

  const handleButtonClick = () => {
    if (!disabled) {
      clearTimeout(closeTimerRef.current);
      setIsOpen(!isOpen);
    }
  };

  const base =
    'w-full rounded-md border border-neutral-300 dark:border-neutral-800 px-3 py-1.25 text-sm text-neutral-900 dark:text-neutral-100 transition ' +
    'hover:border-neutral-400 dark:hover:border-neutral-500 outline-none focus-ring ' +
    'focus-visible:border-neutral-400 dark:focus-visible:border-neutral-500 disabled:opacity-60 disabled:cursor-not-allowed';

  const variantClasses =
    variant === 'transparent' ? 'bg-transparent border-none shadow-none' : 'ui-select bg-transparent';

  const error = invalid ? 'border-red-500 focus-ring-danger focus-visible:border-red-600' : '';

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={ref}
        type="button"
        id={id}
        disabled={disabled}
        aria-expanded={isOpen}
        aria-haspopup="listbox"
        aria-required={required}
        onClick={handleButtonClick}
        className={cn(base, variantClasses, error, 'flex items-center justify-between text-left min-w-0', className)}
        {...props}
      >
        <span className="flex items-center gap-2 min-w-0 flex-1">
          {selectedOption?.flag ? (
            <span
              className="shrink-0 inline-flex items-center justify-center h-5 w-5"
              dangerouslySetInnerHTML={{ __html: selectedOption.flag }}
            />
          ) : selectedOption?.icon ? (
            typeof selectedOption.icon === 'string' ? (
              <span className="shrink-0 inline-flex items-center justify-center h-5 w-5 rounded-md bg-neutral-200 dark:bg-neutral-700 text-[11px] text-neutral-700 dark:text-neutral-200">
                {selectedOption.icon}
              </span>
            ) : (
              <span className="shrink-0 inline-flex items-center justify-center">{selectedOption.icon}</span>
            )
          ) : null}
          <span
            className={cn(
              'block flex-1 min-w-0 truncate',
              selectedOption ? 'text-neutral-900 dark:text-neutral-100' : 'text-neutral-400 dark:text-neutral-500',
            )}
          >
            {selectedOption ? selectedOption.label : placeholder}
          </span>
        </span>
        <ChevronExpandY className="w-4 h-4 text-neutral-400 dark:text-neutral-500" />
      </button>

      {isOpen &&
        createPortal(
          <div
            ref={dropdownRef}
            className={cn(
              'fixed z-[9999] rounded-md border border-neutral-200 bg-white p-0.5 shadow-xl shadow-black/10 dark:border-neutral-600 dark:bg-neutral-800 dark:shadow-black/35 overflow-hidden',
              'transition-[opacity,transform] duration-150 motion-reduce:transition-none',
              isAnimating ? 'opacity-0 scale-95' : 'opacity-100 scale-100',
            )}
            style={{
              zIndex: 9999,
              top: `${Math.max(0, dropdownPos.top)}px`,
              left: `${Math.max(0, dropdownPos.left)}px`,
              width: `${dropdownPos.width}px`,
              transformOrigin: dropdownPos.above ? 'bottom' : 'top',
            }}
          >
            <DropdownScrollArea maxHeight={Math.max(0, dropdownPos.maxHeight - 6)}>
              <div role="listbox" aria-label={placeholder}>
                {options.map((option) => (
                  <button
                    key={option.value}
                    role="option"
                    aria-selected={value === option.value}
                    type="button"
                    disabled={option.disabled}
                    onClick={() => !option.disabled && handleSelect(option.value)}
                    className={cn(
                      'w-full px-2.5 rounded-md py-2 text-left text-sm transition-colors flex items-center gap-2 min-w-0',
                      'hover:bg-neutral-100 dark:hover:bg-neutral-700',
                      'focus:bg-neutral-100 dark:focus:bg-neutral-700 focus:outline-none',
                      'disabled:opacity-50 disabled:cursor-not-allowed',
                      value === option.value && 'bg-neutral-50 dark:bg-neutral-700/50',
                    )}
                  >
                    <span aria-hidden="true" className="flex h-4 w-4 shrink-0 items-center justify-center">
                      {value === option.value && (
                        <CheckIcon className="h-4 w-4 text-neutral-600 dark:text-neutral-400" />
                      )}
                    </span>
                    <span className="flex items-center gap-2 min-w-0 flex-1">
                      {option.flag ? (
                        <span
                          className="shrink-0 inline-flex items-center justify-center h-5 w-5"
                          dangerouslySetInnerHTML={{ __html: option.flag }}
                        />
                      ) : option.icon ? (
                        typeof option.icon === 'string' ? (
                          <span className="shrink-0 inline-flex items-center justify-center h-5 w-5 rounded-md bg-neutral-200 dark:bg-neutral-700 text-[11px] text-neutral-700 dark:text-neutral-200">
                            {option.icon}
                          </span>
                        ) : (
                          <span className="shrink-0 inline-flex items-center justify-center">{option.icon}</span>
                        )
                      ) : null}
                      <span
                        className={cn(
                          'block flex-1 min-w-0 truncate text-neutral-900 dark:text-neutral-100',
                          value === option.value ? 'font-medium' : 'font-normal',
                        )}
                      >
                        {option.label}
                      </span>
                    </span>
                  </button>
                ))}
              </div>
            </DropdownScrollArea>
          </div>,
          document.body,
        )}
    </div>
  );
});

export default Select;
