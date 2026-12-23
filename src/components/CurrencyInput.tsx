import type { ChangeEvent } from 'react';

const MAX_DIGITS = 13; // Até R$ 99.999.999.999,99

export function formatBRLInput(value: number, showPrefix = true): string {
  const safe = Number.isFinite(value) ? Math.max(0, value) : 0;
  const formatted = safe.toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return showPrefix ? `R$ ${formatted}` : formatted;
}

export function parseBRLDigitsToNumber(raw: string): number {
  const digits = raw.replace(/\D/g, '').slice(-MAX_DIGITS);
  if (!digits) return 0;
  const cents = Number.parseInt(digits, 10);
  if (!Number.isFinite(cents)) return 0;
  return Number((cents / 100).toFixed(2));
}

interface CurrencyInputProps {
  value: number;
  onChangeValue: (value: number) => void;
  disabled?: boolean;
  className?: string;
  showPrefix?: boolean;
  id?: string;
  name?: string;
  placeholder?: string;
  'aria-label'?: string;
  min?: number;
  max?: number;
}

/**
 * Campo monetário brasileiro com deslocamento automático de vírgula (centavos).
 * Ex.: digitar "40" -> "R$ 0,40"; digitar "1234" -> "R$ 12,34".
 */
export function CurrencyInput({
  value,
  onChangeValue,
  disabled = false,
  className = '',
  showPrefix = true,
  id,
  name,
  placeholder,
  'aria-label': ariaLabel,
  min = 0,
  max,
}: CurrencyInputProps) {
  const displayValue = formatBRLInput(value, showPrefix);

  const handleChange = (e: ChangeEvent<HTMLInputElement>) => {
    let next = parseBRLDigitsToNumber(e.target.value);
    if (Number.isFinite(min) && next < min) next = min;
    if (max !== undefined && Number.isFinite(max) && next > max) next = max;
    onChangeValue(next);
  };

  return (
    <input
      id={id}
      name={name}
      type="text"
      inputMode="numeric"
      autoComplete="off"
      disabled={disabled}
      value={displayValue}
      onChange={handleChange}
      placeholder={placeholder ?? (showPrefix ? 'R$ 0,00' : '0,00')}
      aria-label={ariaLabel}
      className={`tabular-nums ${className}`}
    />
  );
}
