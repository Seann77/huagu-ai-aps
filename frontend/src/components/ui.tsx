import React from 'react';
import { AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';

export type ButtonVariant =
  | 'primary'
  | 'outline'
  | 'secondary'
  | 'ghost'
  | 'danger-outline'
  | 'danger';
export type ButtonSize = 'md' | 'sm';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
}

export const Button: React.FC<ButtonProps> = ({
  variant = 'secondary',
  size = 'md',
  loading = false,
  disabled,
  className = '',
  children,
  ...rest
}) => {
  const base =
    'inline-flex items-center justify-center gap-1.5 rounded-pill font-medium transition-colors select-none whitespace-nowrap cursor-pointer disabled:cursor-not-allowed';
  const sizes: Record<ButtonSize, string> = {
    md: 'h-[38px] px-4 text-[14px] leading-5',
    sm: 'h-[32px] px-3 text-[13px] leading-5',
  };
  const variants: Record<ButtonVariant, string> = {
    primary:
      'bg-primary text-white border border-primary hover:bg-primary-dark active:bg-primary-dark disabled:bg-canvas-mid disabled:text-mute disabled:border-canvas-mid',
    outline:
      'bg-canvas-card text-primary border border-primary hover:bg-primary-soft disabled:bg-canvas-mid disabled:text-mute disabled:border-canvas-mid',
    secondary:
      'bg-canvas-card text-ink border border-hairline hover:bg-canvas-soft disabled:bg-canvas-mid disabled:text-mute disabled:border-canvas-mid',
    ghost:
      'bg-transparent text-primary border border-transparent hover:bg-primary-soft disabled:text-mute',
    'danger-outline':
      'bg-canvas-card text-danger border border-danger hover:bg-danger-soft disabled:bg-canvas-mid disabled:text-mute disabled:border-canvas-mid',
    danger:
      'bg-danger text-white border border-danger hover:bg-[#B83E3E] active:bg-[#B83E3E] disabled:bg-canvas-mid disabled:text-mute disabled:border-canvas-mid',
  };

  return (
    <button
      disabled={disabled || loading}
      className={`${base} ${sizes[size]} ${variants[variant]} ${className}`}
      {...rest}
    >
      {loading && (
        <span className="inline-block w-3.5 h-3.5 border-2 border-current border-t-transparent rounded-full animate-spin" />
      )}
      {children}
    </button>
  );
};

export type BadgeVariant = 'navy' | 'success' | 'warning' | 'sunset' | 'danger' | 'neutral';

export const Badge: React.FC<{
  variant?: BadgeVariant;
  className?: string;
  children: React.ReactNode;
}> = ({ variant = 'neutral', className = '', children }) => {
  const styles: Record<BadgeVariant, string> = {
    navy: 'bg-primary-soft text-primary',
    success: 'bg-success-soft text-success',
    warning: 'bg-warning-soft text-warning',
    sunset: 'bg-sunset-soft text-sunset',
    danger: 'bg-danger-soft text-danger',
    neutral: 'bg-canvas-mid text-body-mid',
  };
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-pill px-2.5 py-0.5 text-[12px] leading-[18px] font-normal whitespace-nowrap ${styles[variant]} ${className}`}
    >
      {children}
    </span>
  );
};

export const Switch: React.FC<{
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  ariaLabel?: string;
}> = ({ checked, onChange, disabled, ariaLabel }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={ariaLabel}
    disabled={disabled}
    onClick={() => !disabled && onChange(!checked)}
    className={`relative inline-flex h-[22px] w-[40px] shrink-0 items-center rounded-pill transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
      checked ? 'bg-primary' : 'bg-[#D1D5DB]'
    }`}
  >
    <span
      className={`inline-block h-[18px] w-[18px] rounded-full bg-white transition-transform ${
        checked ? 'translate-x-[20px]' : 'translate-x-[2px]'
      }`}
    />
  </button>
);

export const Drawer: React.FC<{
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  footer?: React.ReactNode;
  children: React.ReactNode;
}> = ({ open, title, subtitle, onClose, footer, children }) => {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-40 flex justify-end">
      <div
        className="fixed inset-0 bg-[#202124]/15 transition-opacity"
        onClick={onClose}
      />
      <aside className="relative z-50 flex h-full w-[400px] max-w-[92vw] flex-col bg-canvas-card border-l border-hairline shadow-overlay">
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-hairline">
          <div className="min-w-0">
            <h3 className="text-[18px] font-medium leading-6 text-ink truncate">{title}</h3>
            {subtitle && (
              <p className="mt-1 text-[13px] text-body-mid truncate">{subtitle}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-body-mid hover:bg-canvas-soft hover:text-ink"
            aria-label="关闭抽屉"
          >
            <X className="w-4 h-4" strokeWidth={1.5} />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">{children}</div>
        {footer && (
          <div className="flex items-center justify-end gap-2 px-5 py-3.5 border-t border-hairline bg-canvas-card">
            {footer}
          </div>
        )}
      </aside>
    </div>
  );
};

export const Modal: React.FC<{
  open: boolean;
  title: string;
  subtitle?: string;
  widthClass?: string;
  onClose: () => void;
  footer?: React.ReactNode;
  children: React.ReactNode;
}> = ({ open, title, subtitle, widthClass = 'w-[540px]', onClose, footer, children }) => {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="fixed inset-0 bg-[#202124]/25" onClick={onClose} />
      <div
        className={`relative z-10 ${widthClass} max-w-[95vw] max-h-[88vh] flex flex-col bg-canvas-card border border-hairline rounded-md shadow-popover`}
      >
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-hairline">
          <div>
            <h3 className="text-[16px] font-medium text-ink">{title}</h3>
            {subtitle && <p className="mt-0.5 text-[13px] text-body-mid">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-full text-body-mid hover:bg-canvas-soft hover:text-ink"
          >
            <X className="w-4 h-4" strokeWidth={1.5} />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && (
          <div className="flex items-center justify-end gap-2.5 px-5 py-3.5 border-t border-hairline">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
};

export const DraftPlanBanner: React.FC<{
  title: string;
  description?: string;
  onAdopt?: () => void;
  adoptLabel?: string;
  adopting?: boolean;
  onBackToActive?: () => void;
}> = ({
  title,
  description,
  onAdopt,
  adoptLabel = '采纳并发布',
  adopting = false,
  onBackToActive,
}) => (
  <div className="flex flex-wrap items-center justify-between gap-3 rounded-sm border border-warning bg-warning-soft px-4 py-3 text-[13px] text-warning">
    <div className="flex items-center gap-2.5 min-w-0">
      <AlertTriangle className="w-4 h-4 shrink-0" strokeWidth={1.5} />
      <div className="min-w-0">
        <span className="font-medium">{title}</span>
        {description && <span className="ml-2 text-body">{description}</span>}
      </div>
    </div>
    <div className="flex items-center gap-2 shrink-0">
      {onBackToActive && (
        <Button variant="secondary" size="sm" onClick={onBackToActive}>
          返回生效版本
        </Button>
      )}
      {onAdopt && (
        <Button variant="primary" size="sm" loading={adopting} onClick={onAdopt}>
          {adoptLabel}
        </Button>
      )}
    </div>
  </div>
);

export interface ToastItem {
  id: number;
  type: 'success' | 'error' | 'info';
  text: string;
}

export interface PageSubTabItem {
  key: string;
  label: string;
  icon?: React.ReactNode;
  badge?: number | string;
  badgeVariant?: 'warning' | 'neutral' | 'navy';
}

export interface PageHeaderProps {
  title: string;
  subtitle?: string;
  subTabs?: PageSubTabItem[];
  activeSubTab?: string;
  onSubTabChange?: (key: string) => void;
  actions?: React.ReactNode;
}

export const PageHeader: React.FC<PageHeaderProps> = ({
  title,
  subtitle,
  subTabs,
  activeSubTab,
  onSubTabChange,
  actions,
}) => (
  <div className="flex flex-wrap items-start justify-between gap-4">
    <div className="min-w-0">
      <h1 className="text-[20px] font-medium leading-[28px] text-ink">{title}</h1>
      {subtitle && (
        <p className="mt-1 text-[13px] leading-5 text-body-mid">{subtitle}</p>
      )}
      {subTabs && subTabs.length > 0 && (
        <div
          role="tablist"
          className="mt-3 inline-flex flex-wrap items-center gap-1 rounded-[10px] border border-hairline bg-canvas-card p-1"
        >
          {subTabs.map((tab) => {
            const active = activeSubTab === tab.key;
            const badgeStyle =
              tab.badgeVariant === 'warning'
                ? 'bg-warning-soft text-warning'
                : tab.badgeVariant === 'navy'
                ? active
                  ? 'bg-canvas-card text-primary'
                  : 'bg-primary-soft text-primary'
                : active
                ? 'bg-canvas-card text-primary'
                : 'bg-canvas-mid text-body-mid';
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onSubTabChange?.(tab.key)}
                className={`inline-flex items-center gap-1.5 rounded-[7px] border px-3.5 py-1.5 text-[14px] font-medium leading-5 transition-colors select-none whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-primary-soft text-primary border-primary/35'
                    : 'bg-transparent text-body border-transparent hover:bg-canvas-soft hover:text-ink'
                }`}
              >
                {tab.icon && <span className="inline-flex shrink-0 items-center">{tab.icon}</span>}
                <span>{tab.label}</span>
                {tab.badge !== undefined && (
                  <span
                    className={`ml-0.5 inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-pill px-1.5 text-[12px] leading-[18px] font-normal tabular-nums ${badgeStyle}`}
                  >
                    {tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>

    {actions && (
      <div className="flex flex-wrap items-center justify-end gap-2">{actions}</div>
    )}
  </div>
);

export interface GrandchildTabItem {
  key: string;
  label: string;
  count?: number;
  badgeVariant?: 'warning' | 'neutral' | 'navy';
}

export interface GrandchildTabsProps {
  tabs: GrandchildTabItem[];
  activeKey: string;
  onChange: (key: string) => void;
  rightExtra?: React.ReactNode;
}

export const GrandchildTabs: React.FC<GrandchildTabsProps> = ({
  tabs,
  activeKey,
  onChange,
  rightExtra,
}) => (
  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline -mx-5 -mt-5 px-5">
    <div role="tablist" className="flex flex-wrap items-center gap-6">
      {tabs.map((tab) => {
        const active = activeKey === tab.key;
        const countStyle =
          tab.badgeVariant === 'warning'
            ? 'bg-warning-soft text-warning'
            : tab.badgeVariant === 'navy'
            ? 'bg-primary-soft text-primary'
            : active
            ? 'bg-primary-soft text-primary'
            : 'bg-canvas-mid text-body-mid';
        return (
          <button
            key={tab.key}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(tab.key)}
            className={`relative inline-flex items-center gap-1.5 border-b-2 py-3 text-[14px] leading-5 transition-colors whitespace-nowrap select-none cursor-pointer ${
              active
                ? 'border-primary text-primary font-medium'
                : 'border-transparent text-body-mid font-normal hover:text-ink hover:border-hairline'
            }`}
          >
            <span>{tab.label}</span>
            {tab.count !== undefined && (
              <span
                className={`inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-pill px-1.5 text-[12px] leading-[18px] font-normal tabular-nums ${countStyle}`}
              >
                {tab.count}
              </span>
            )}
          </button>
        );
      })}
    </div>

    {rightExtra && (
      <div className="flex flex-wrap items-center gap-3 py-2 text-[12px] text-body-mid">
        {rightExtra}
      </div>
    )}
  </div>
);

export type RowActionTone = 'primary' | 'danger';

export interface RowActionProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  tone?: RowActionTone;
  icon?: React.ReactNode;
  loading?: boolean;
}

export const RowAction: React.FC<RowActionProps> = ({
  tone = 'primary',
  icon,
  loading = false,
  disabled,
  className = '',
  children,
  ...rest
}) => {
  const toneClass =
    tone === 'danger'
      ? 'text-danger hover:bg-danger-soft'
      : 'text-primary hover:bg-primary-soft';

  return (
    <button
      type="button"
      disabled={disabled || loading}
      className={`inline-flex items-center gap-1 rounded-xs px-2 py-1 text-[13px] font-normal leading-5 transition-colors whitespace-nowrap select-none cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${toneClass} ${className}`}
      {...rest}
    >
      {loading ? (
        <span className="inline-block w-3.5 h-3.5 border-[1.5px] border-current border-t-transparent rounded-full animate-spin" />
      ) : (
        icon && <span className="inline-flex shrink-0 items-center">{icon}</span>
      )}
      <span>{children}</span>
    </button>
  );
};

export const ConfirmModal: React.FC<{
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  loading?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}> = ({
  open,
  title,
  description,
  confirmLabel = '确认删除',
  cancelLabel = '取消',
  danger = true,
  loading = false,
  onConfirm,
  onClose,
}) => (
  <Modal
    open={open}
    title={title}
    widthClass="w-[440px]"
    onClose={onClose}
    footer={
      <>
        <Button variant="secondary" disabled={loading} onClick={onClose}>
          {cancelLabel}
        </Button>
        <Button variant={danger ? 'danger' : 'primary'} loading={loading} onClick={onConfirm}>
          {confirmLabel}
        </Button>
      </>
    }
  >
    <div className="flex items-start gap-3 text-[14px] leading-6 text-body">
      <span
        className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-sm ${
          danger ? 'bg-danger-soft text-danger' : 'bg-warning-soft text-warning'
        }`}
      >
        <AlertTriangle className="w-4 h-4" strokeWidth={1.5} />
      </span>
      <p className="flex-1 text-body">{description}</p>
    </div>
  </Modal>
);

export const ToastContainer: React.FC<{
  toasts: ToastItem[];
  onDismiss: (id: number) => void;
}> = ({ toasts, onDismiss }) => {
  if (!toasts.length) return null;
  return (
    <div className="fixed bottom-5 right-6 z-50 flex flex-col gap-2 max-w-[380px]">
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`flex items-start gap-2.5 rounded-md border px-4 py-3 text-[13px] shadow-overlay bg-canvas-card ${
            t.type === 'error'
              ? 'border-danger text-danger'
              : t.type === 'success'
              ? 'border-success text-ink'
              : 'border-hairline text-ink'
          }`}
        >
          {t.type === 'success' && (
            <CheckCircle2 className="w-4 h-4 text-success shrink-0 mt-0.5" strokeWidth={1.5} />
          )}
          {t.type === 'error' && (
            <AlertTriangle className="w-4 h-4 text-danger shrink-0 mt-0.5" strokeWidth={1.5} />
          )}
          {t.type === 'info' && (
            <Info className="w-4 h-4 text-primary shrink-0 mt-0.5" strokeWidth={1.5} />
          )}
          <span className="flex-1 leading-5">{t.text}</span>
          <button
            type="button"
            onClick={() => onDismiss(t.id)}
            className="text-mute hover:text-ink"
          >
            <X className="w-3.5 h-3.5" strokeWidth={1.5} />
          </button>
        </div>
      ))}
    </div>
  );
};
