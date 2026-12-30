import {
  Children,
  isValidElement,
  useEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactElement,
  type ReactNode,
  type TextareaHTMLAttributes,
} from 'react';
import { Check, ChevronDown, X } from 'lucide-react';

type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost';

export function Button({
  variant = 'primary',
  size = 'md',
  className = '',
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; size?: 'sm' | 'md' | 'lg' }) {
  const base =
    'inline-flex items-center justify-center gap-2 font-semibold rounded-2xl transition-all duration-200 whitespace-nowrap shrink-0 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#e8452e]/50 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer';
  const sizes = {
    sm: 'px-3.5 py-2 text-xs',
    md: 'px-4.5 py-2.5 text-sm',
    lg: 'px-5.5 py-3 text-sm',
  }[size];
  const variants: Record<ButtonVariant, string> = {
    primary:
      'bg-[#e8452e] text-white hover:bg-[#d13721] shadow-[0_8px_22px_-8px_rgba(232,69,46,0.65)] hover:shadow-[0_12px_28px_-8px_rgba(232,69,46,0.8)] hover:-translate-y-0.5',
    secondary:
      'glass-control hover:bg-[#e5d5c1]/90 dark:hover:bg-white/[0.11] hover:-translate-y-0.5 text-[#2a1c13] dark:text-stone-100',
    danger:
      'bg-[#b82b19] text-white hover:bg-[#962415] shadow-[0_8px_20px_-8px_rgba(184,43,25,0.6)]',
    ghost:
      'text-[#5e4637] dark:text-stone-300 hover:bg-[#dfd1be]/70 dark:hover:bg-white/[0.08]',
  };
  return (
    <button className={`${base} ${sizes} ${variants[variant]} ${className}`} {...props}>
      {children}
    </button>
  );
}

export function Card({
  children,
  className = '',
  hover = false,
}: {
  children: ReactNode;
  className?: string;
  hover?: boolean;
}) {
  return (
    <div className={`glass-card ${hover ? 'glass-card-hover' : ''} ${className}`}>
      {children}
    </div>
  );
}

export function Field({
  label,
  error,
  hint,
  children,
}: {
  label: string;
  error?: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <label className="block space-y-1.5">
      <span className="block text-xs font-semibold text-[#5e4637] dark:text-stone-300">{label}</span>
      {children}
      {hint && !error && <span className="block text-xs text-[#7c6252] dark:text-stone-400">{hint}</span>}
      {error && <span className="block text-xs font-medium text-[#d93822] dark:text-[#f2644f]">{error}</span>}
    </label>
  );
}

export function Input({ className = '', ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={`glass-control w-full px-3.5 py-2.5 text-sm rounded-2xl placeholder:text-[#8b7362] dark:placeholder:text-stone-500 focus:outline-none ${className}`}
      {...props}
    />
  );
}

export function Textarea({ className = '', ...props }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      className={`glass-control w-full px-3.5 py-2.5 text-sm rounded-2xl placeholder:text-[#8b7362] dark:placeholder:text-stone-500 focus:outline-none ${className}`}
      {...props}
    />
  );
}

/**
 * Curved Animated Glass Dropdown Select
 * Drop-in compatible with native `<select value onChange>` `<option>` children!
 */
interface SelectOption {
  value: string;
  label: string;
}

export function Select({
  value,
  onChange,
  children,
  className = '',
  disabled = false,
  required = false,
  name,
}: {
  value?: string | number;
  onChange?: (e: { target: { value: string; name?: string } }) => void;
  children: ReactNode;
  className?: string;
  disabled?: boolean;
  required?: boolean;
  name?: string;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  const options: SelectOption[] = [];
  Children.forEach(children, (child) => {
    if (isValidElement(child) && child.type === 'option') {
      const el = child as ReactElement<{ value?: string | number; children?: ReactNode }>;
      const optVal = el.props.value !== undefined ? String(el.props.value) : String(el.props.children ?? '');
      const optLabel = String(el.props.children ?? optVal);
      options.push({ value: optVal, label: optLabel });
    }
  });

  const strValue = value !== undefined ? String(value) : '';
  const selected = options.find((o) => o.value === strValue) || options[0];

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    if (open) {
      document.addEventListener('mousedown', onDocClick);
      document.addEventListener('keydown', onKey);
    }
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const pick = (val: string) => {
    onChange?.({ target: { value: val, name } });
    setOpen(false);
  };

  return (
    <div ref={rootRef} className={`relative w-full ${className}`}>
      {required && <input tabIndex={-1} value={strValue} required onChange={() => {}} className="sr-only" aria-hidden="true" />}
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        className="glass-control w-full px-3.5 py-2.5 text-sm rounded-2xl flex items-center justify-between gap-2 text-left cursor-pointer disabled:opacity-50"
      >
        <span className="truncate">{selected?.label ?? 'Select...'}</span>
        <ChevronDown className={`w-4 h-4 shrink-0 opacity-65 transition-transform duration-200 ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div
          role="listbox"
          className="glass-dropdown animate-pop-in absolute z-50 left-0 right-0 mt-1.5 py-1.5 rounded-2xl max-h-60 overflow-y-auto"
        >
          {options.map((opt) => {
            const isSelected = opt.value === strValue;
            return (
              <button
                key={`${opt.value}-${opt.label}`}
                type="button"
                role="option"
                aria-selected={isSelected}
                onClick={() => pick(opt.value)}
                className={`w-full px-3.5 py-2 text-sm flex items-center justify-between gap-2 text-left transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-[#e8452e]/15 text-[#b82b19] dark:text-[#ff7c69] font-semibold'
                    : 'text-[#2a1c13] dark:text-stone-200 hover:bg-[#e5d5c1]/70 dark:hover:bg-white/[0.08]'
                }`}
              >
                <span className="truncate">{opt.label}</span>
                {isSelected && <Check className="w-3.5 h-3.5 shrink-0" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="animate-fade-up flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 pb-5 border-b border-[#cbb79e]/45 dark:border-white/[0.09]">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[#241710] dark:text-white">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-[#6b5344] dark:text-stone-400">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2.5 shrink-0">{actions}</div>}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="glass-card border-dashed p-10 text-center space-y-3 animate-fade-up">
      <h3 className="text-sm font-semibold text-[#241710] dark:text-white">{title}</h3>
      <p className="text-sm text-[#6b5344] dark:text-stone-400 max-w-md mx-auto">{description}</p>
      {action && <div className="pt-2 flex justify-center">{action}</div>}
    </div>
  );
}

type StatusTone = 'emerald' | 'amber' | 'sky' | 'rose' | 'slate';

export function StatusText({ label, tone = 'slate' }: { label: string; tone?: StatusTone }) {
  const tones: Record<StatusTone, string> = {
    emerald: 'text-emerald-700 dark:text-emerald-400',
    amber: 'text-amber-700 dark:text-amber-400',
    sky: 'text-sky-700 dark:text-sky-400',
    rose: 'text-[#d93822] dark:text-[#ff7864]',
    slate: 'text-[#6b5344] dark:text-stone-400',
  };
  return <span className={`text-xs font-semibold capitalize whitespace-nowrap ${tones[tone]}`}>{label}</span>;
}

export function Modal({
  open,
  title,
  description,
  onClose,
  size = 'md',
  children,
}: {
  open: boolean;
  title: string;
  description?: string;
  onClose: () => void;
  size?: 'md' | 'lg' | 'xl';
  children: ReactNode;
}) {
  if (!open) return null;
  const widths = { md: 'max-w-lg', lg: 'max-w-2xl', xl: 'max-w-4xl' }[size];
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-md"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
        className={`glass-card animate-pop-in w-full ${widths} max-h-[90vh] flex flex-col overflow-hidden`}
      >
        <div className="flex items-start justify-between gap-4 px-6 py-4.5 border-b border-[#cbb79e]/45 dark:border-white/[0.09]">
          <div>
            <h2 className="text-base font-bold text-[#241710] dark:text-white">{title}</h2>
            {description && <p className="text-xs text-[#6b5344] dark:text-stone-400 mt-0.5">{description}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 rounded-xl text-[#6b5344] dark:text-stone-400 hover:bg-[#e5d5c1]/80 dark:hover:bg-white/[0.1] cursor-pointer transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-6 overflow-y-auto flex-1">{children}</div>
      </div>
    </div>
  );
}
