import React from 'react';

export function TideLogoMark({ size = 30 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 58 58"
      aria-hidden="true"
      className="shrink-0"
    >
      <circle cx="29" cy="29" r="29" fill="#D7263D" />
      <path
        d="M13 30c5-5 9-5 14 0s9 5 14 0"
        stroke="#FFFFFF"
        strokeWidth="3"
        fill="none"
        strokeLinecap="round"
      />
      <path
        d="M13 37c5-5 9-5 14 0s9 5 14 0"
        stroke="#FFFFFF"
        strokeWidth="3"
        fill="none"
        strokeLinecap="round"
        opacity="0.52"
      />
    </svg>
  );
}

interface TideSwitchProps {
  id?: string;
  checked: boolean;
  locked?: boolean;
  label: string;
  onChange: (next: boolean) => void;
}

export function TideSwitch({
  id,
  checked,
  locked = false,
  label,
  onChange,
}: TideSwitchProps) {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={locked}
      onClick={() => !locked && onChange(!checked)}
      className={`relative inline-flex h-[26px] w-[42px] shrink-0 items-center rounded-full transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#D7263D] focus-visible:ring-offset-2 ${
        locked
          ? 'bg-[#D9DEDA] opacity-65 cursor-not-allowed'
          : checked
            ? 'bg-[#1E7A6B]'
            : 'bg-[#D9DEDA] hover:bg-[#C9D0CD]'
      }`}
    >
      <span
        className={`inline-block h-5 w-5 rounded-full bg-white shadow-xs transform transition-transform duration-150 ${
          checked && !locked ? 'translate-x-[19px]' : 'translate-x-[3px]'
        }`}
      />
    </button>
  );
}

export function SemanticStatus({
  tone,
  children,
  showLiveDot = false,
  className = '',
}: {
  tone: 'teal' | 'amber' | 'crimson' | 'muted';
  children: React.ReactNode;
  showLiveDot?: boolean;
  className?: string;
}) {
  const toneStyles = {
    teal: 'bg-[#E2F1ED] text-[#1E7A6B]',
    amber: 'bg-[#FAF0DE] text-[#B4690E]',
    crimson: 'bg-[#FBEAEC] text-[#D7263D]',
    muted: 'bg-[#ECEFEC] text-[#8B99A2]',
  }[tone];

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap shrink-0 ${toneStyles} ${className}`}
    >
      {showLiveDot && (
        <span
          aria-hidden="true"
          className="h-1.5 w-1.5 rounded-full bg-current shrink-0"
        />
      )}
      {children}
    </span>
  );
}
