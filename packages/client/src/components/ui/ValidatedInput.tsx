import { useId, useLayoutEffect, useRef, useState } from 'react';
import type { FormHTMLAttributes } from 'react';
import { Input, type InputProps } from './Input';
import { Textarea, type TextAreaProps } from './Textarea';
import { fieldError, type FieldRules, type Validator } from '@/utils/formValidation';

// Keep custom constraints in the browser validity API as well as inline feedback.
// This allows Enter, submit buttons and requestSubmit() to share the same gate.
function useValidation<T extends HTMLInputElement | HTMLTextAreaElement>(
  value: string,
  rules: FieldRules & { disabled?: boolean; readOnly?: boolean },
) {
  const ref = useRef<T>(null);
  const [touched, setTouched] = useState(false);
  const error = rules.disabled || rules.readOnly ? undefined : fieldError(value, rules);
  const message = touched || value.length > 0 ? error : undefined;
  const errorId = useId();
  useLayoutEffect(() => {
    ref.current?.setCustomValidity(error ?? '');
  }, [error]);
  return { ref, message, errorId, touch: () => setTouched(true) };
}

function FieldError({ id, message }: { id: string; message?: string }) {
  return (
    <p id={id} aria-live="polite" className="mt-1 text-xs text-red-600 dark:text-red-400">
      {message}
    </p>
  );
}

export function ValidatedInput({ validate, ...props }: InputProps & { validate?: Validator }) {
  const value = String(props.value ?? '');
  const { ref, message, errorId, touch } = useValidation<HTMLInputElement>(value, { ...props, validate });
  return (
    <>
      <Input
        {...props}
        ref={ref}
        invalid={!!message || props.invalid}
        aria-describedby={[props['aria-describedby'], message ? errorId : ''].filter(Boolean).join(' ') || undefined}
        onBlur={(event) => {
          touch();
          props.onBlur?.(event);
        }}
        onInvalid={(event) => {
          event.preventDefault();
          touch();
          props.onInvalid?.(event);
        }}
      />
      {message && <FieldError id={errorId} message={message} />}
    </>
  );
}

export function ValidatedTextarea({ validate, ...props }: TextAreaProps & { validate?: Validator }) {
  const { ref, message, errorId, touch } = useValidation<HTMLTextAreaElement>(String(props.value ?? ''), {
    ...props,
    validate,
  });
  return (
    <>
      <Textarea
        {...props}
        ref={ref}
        invalid={!!message || props.invalid}
        aria-describedby={[props['aria-describedby'], message ? errorId : ''].filter(Boolean).join(' ') || undefined}
        onBlur={(event) => {
          touch();
          props.onBlur?.(event);
        }}
        onInvalid={(event) => {
          event.preventDefault();
          touch();
          props.onInvalid?.(event);
        }}
      />
      {message && <FieldError id={errorId} message={message} />}
    </>
  );
}

export function ValidatedForm({ onSubmit, ...props }: FormHTMLAttributes<HTMLFormElement>) {
  return (
    <form
      {...props}
      noValidate
      onSubmit={(event) => {
        if (!event.currentTarget.checkValidity()) {
          event.preventDefault();
          event.currentTarget.querySelector<HTMLElement>(':invalid')?.focus();
          return;
        }
        onSubmit?.(event);
      }}
    />
  );
}
