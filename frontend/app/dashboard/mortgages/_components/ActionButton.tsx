'use client';

import clsx from 'clsx';
import { ReactNode } from 'react';
import { WidgetCloseGate } from '@/lib/useWidgetsFixed';

type Variant = 'primary' | 'success' | 'warning' | 'info' | 'danger' | 'default';
type Size = 'sm' | 'md';

interface ActionButtonProps {
  label: string;
  onClick?: () => void;
  icon?: ReactNode;
  variant?: Variant;
  size?: Size;
  disabled?: boolean;
  className?: string;
  onHideWidget?: () => void;
  hideWidgetAriaLabel?: string;
}

export default function ActionButton({
  label,
  onClick,
  icon,
  variant = 'primary',
  size = 'md',
  disabled = false,
  className,
  onHideWidget,
  hideWidgetAriaLabel,
}: ActionButtonProps) {
  const sizeClasses = size === 'sm'
    ? 'px-3 py-1 text-xs'
    : 'px-4 py-2 text-sm';

  const variantClasses = {
    primary: 'bg-blue-500',
    success: 'bg-emerald-500',
    warning: 'bg-amber-500',
    info: 'bg-indigo-500',
    danger: 'bg-rose-500',
    default: 'bg-gray-500',
  }[variant];

  const baseClasses = 'relative inline-flex items-center gap-2 rounded-lg text-white shadow-sm border border-white/10 transition will-change-transform hover:translate-y-px hover:shadow-md focus:outline-none focus:ring-2 focus:ring-offset-1 focus:ring-blue-500 disabled:opacity-50 disabled:cursor-not-allowed';

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={clsx(baseClasses, sizeClasses, variantClasses, className)}
    >
      {onHideWidget ? (
        <WidgetCloseGate>
          <span
            role="button"
            tabIndex={0}
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              onHideWidget();
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                event.stopPropagation();
                onHideWidget();
              }
            }}
            className="absolute -right-1 -top-1 inline-flex h-4 w-4 items-center justify-center rounded-full border border-slate-200 bg-white text-[10px] font-bold text-slate-700 hover:bg-rose-50 hover:text-rose-700"
            aria-label={hideWidgetAriaLabel || `Hide ${label} widget`}
          >
            ×
          </span>
        </WidgetCloseGate>
      ) : null}
      {icon ? <span className="h-4 w-4">{icon}</span> : null}
      <span>{label}</span>
    </button>
  );
}
