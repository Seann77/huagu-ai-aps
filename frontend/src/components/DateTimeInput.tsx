import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Calendar, ChevronLeft, ChevronRight, Clock, X } from 'lucide-react';

export interface DateTimeInputProps {
  value: string;
  onChange: (nextValue: string) => void;
  placeholder?: string;
  disabled?: boolean;
  allowClear?: boolean;
  size?: 'md' | 'sm';
  className?: string;
  ariaLabel?: string;
}

const WEEKDAYS = ['一', '二', '三', '四', '五', '六', '日'];
const QUICK_TIMES = ['08:00', '12:00', '17:00', '18:00'];
const HOURS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'));
const MINUTES = Array.from({ length: 12 }, (_, i) => String(i * 5).padStart(2, '0'));

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function parseDateTime(raw: string): {
  year: number;
  month: number; // 0-11
  day: number;
  hour: number;
  minute: number;
} | null {
  if (!raw || !raw.trim()) return null;
  const cleaned = raw.trim().replace('T', ' ').replace(/\//g, '-');
  const m = cleaned.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:\s+(\d{1,2}):(\d{1,2}))?/);
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]) - 1;
  const day = Number(m[3]);
  const hour = m[4] !== undefined ? Math.min(23, Math.max(0, Number(m[4]))) : 17;
  const minute = m[5] !== undefined ? Math.min(59, Math.max(0, Number(m[5]))) : 0;
  if (month < 0 || month > 11 || day < 1 || day > 31) return null;
  return { year, month, day, hour, minute };
}

function formatDateTime(year: number, month: number, day: number, hour: number, minute: number): string {
  return `${year}-${pad2(month + 1)}-${pad2(day)} ${pad2(hour)}:${pad2(minute)}`;
}

export const DateTimeInput: React.FC<DateTimeInputProps> = ({
  value,
  onChange,
  placeholder = '选择日期与时间',
  disabled = false,
  allowClear = false,
  size = 'md',
  className = '',
  ariaLabel,
}) => {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);

  const parsed = useMemo(() => parseDateTime(value), [value]);
  const fallback = useMemo(
    () => parsed || { year: 2026, month: 11, day: 1, hour: 17, minute: 0 },
    [parsed]
  );

  const [open, setOpen] = useState(false);
  const [viewYear, setViewYear] = useState(fallback.year);
  const [viewMonth, setViewMonth] = useState(fallback.month);
  const [selDate, setSelDate] = useState({
    year: fallback.year,
    month: fallback.month,
    day: fallback.day,
  });
  const [selHour, setSelHour] = useState(fallback.hour);
  const [selMinute, setSelMinute] = useState(fallback.minute);
  const [pos, setPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });

  const syncFromValue = () => {
    const p = parseDateTime(value) || { year: 2026, month: 11, day: 1, hour: 17, minute: 0 };
    setViewYear(p.year);
    setViewMonth(p.month);
    setSelDate({ year: p.year, month: p.month, day: p.day });
    setSelHour(p.hour);
    setSelMinute(p.minute);
  };

  const updatePosition = () => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const popWidth = 296;
    const popHeight = 368;
    const margin = 8;

    let left = rect.left;
    if (left + popWidth > window.innerWidth - margin) {
      left = Math.max(margin, window.innerWidth - popWidth - margin);
    }

    let top = rect.bottom + 6;
    if (top + popHeight > window.innerHeight - margin) {
      const aboveTop = rect.top - popHeight - 6;
      top = aboveTop >= margin ? aboveTop : Math.max(margin, window.innerHeight - popHeight - margin);
    }
    setPos({ top, left });
  };

  const handleToggle = () => {
    if (disabled) return;
    if (!open) {
      syncFromValue();
      updatePosition();
      setOpen(true);
    } else {
      setOpen(false);
    }
  };

  useEffect(() => {
    if (!open) return;
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        popoverRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onRelayout = () => updatePosition();

    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onRelayout);
    window.addEventListener('scroll', onRelayout, true);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onRelayout);
      window.removeEventListener('scroll', onRelayout, true);
    };
  }, [open]);

  const calendarCells = useMemo(() => {
    const firstDay = new Date(viewYear, viewMonth, 1);
    // Monday = 0, ..., Sunday = 6
    const startOffset = (firstDay.getDay() + 6) % 7;
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const daysInPrev = new Date(viewYear, viewMonth, 0).getDate();

    const cells: { year: number; month: number; day: number; inMonth: boolean }[] = [];
    for (let i = startOffset - 1; i >= 0; i--) {
      const prevDate = new Date(viewYear, viewMonth - 1, daysInPrev - i);
      cells.push({
        year: prevDate.getFullYear(),
        month: prevDate.getMonth(),
        day: prevDate.getDate(),
        inMonth: false,
      });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push({ year: viewYear, month: viewMonth, day: d, inMonth: true });
    }
    while (cells.length < 42) {
      const nextDay = cells.length - (startOffset + daysInMonth) + 1;
      const nextDate = new Date(viewYear, viewMonth + 1, nextDay);
      cells.push({
        year: nextDate.getFullYear(),
        month: nextDate.getMonth(),
        day: nextDate.getDate(),
        inMonth: false,
      });
    }
    return cells;
  }, [viewYear, viewMonth]);

  const emitChange = (y: number, m: number, d: number, h: number, min: number) => {
    onChange(formatDateTime(y, m, d, h, min));
  };

  const handleSelectDay = (cell: { year: number; month: number; day: number }) => {
    setSelDate(cell);
    setViewYear(cell.year);
    setViewMonth(cell.month);
    emitChange(cell.year, cell.month, cell.day, selHour, selMinute);
  };

  const handleSelectHour = (h: number) => {
    setSelHour(h);
    emitChange(selDate.year, selDate.month, selDate.day, h, selMinute);
  };

  const handleSelectMinute = (min: number) => {
    setSelMinute(min);
    emitChange(selDate.year, selDate.month, selDate.day, selHour, min);
  };

  const handlePrevMonth = () => {
    const d = new Date(viewYear, viewMonth - 1, 1);
    setViewYear(d.getFullYear());
    setViewMonth(d.getMonth());
  };

  const handleNextMonth = () => {
    const d = new Date(viewYear, viewMonth + 1, 1);
    setViewYear(d.getFullYear());
    setViewMonth(d.getMonth());
  };

  const minuteOptions = useMemo(() => {
    const current = pad2(selMinute);
    if (MINUTES.includes(current)) return MINUTES;
    return [...MINUTES, current].sort();
  }, [selMinute]);

  const sizeClass =
    size === 'sm'
      ? 'h-[32px] px-2.5 text-[12px] rounded-xs'
      : 'h-[38px] px-3 text-[13px] rounded-sm';

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        onClick={handleToggle}
        className={`group flex w-full items-center justify-between gap-2 border bg-canvas-soft text-left tabular-nums transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-60 ${
          open
            ? 'border-primary bg-canvas-card'
            : 'border-hairline hover:border-body-mid/60'
        } ${sizeClass} ${className}`}
      >
        <span className={`truncate ${value ? 'text-ink' : 'text-mute'}`}>
          {value || placeholder}
        </span>
        <span className="flex items-center gap-1 shrink-0 text-body-mid">
          {allowClear && value && !disabled && (
            <span
              role="button"
              tabIndex={-1}
              title="清空时间"
              onClick={(e) => {
                e.stopPropagation();
                onChange('');
                setOpen(false);
              }}
              className="flex h-4 w-4 items-center justify-center rounded-full hover:bg-canvas-mid hover:text-ink"
            >
              <X className="w-3 h-3" strokeWidth={1.8} />
            </span>
          )}
          <Calendar className="w-3.5 h-3.5 text-body-mid group-hover:text-primary" strokeWidth={1.5} />
        </span>
      </button>

      {open &&
        createPortal(
          <div
            ref={popoverRef}
            style={{ top: pos.top, left: pos.left }}
            className="fixed z-[70] w-[296px] rounded-md border border-hairline bg-canvas-card p-3 shadow-popover select-none"
          >
            {/* Month Header */}
            <div className="flex items-center justify-between pb-2 mb-2 border-b border-hairline">
              <button
                type="button"
                onClick={handlePrevMonth}
                className="flex h-7 w-7 items-center justify-center rounded-xs text-body hover:bg-canvas-soft hover:text-ink cursor-pointer"
                aria-label="上个月"
              >
                <ChevronLeft className="w-4 h-4" strokeWidth={1.5} />
              </button>
              <span className="text-[14px] font-medium text-ink tabular-nums">
                {viewYear} 年 {pad2(viewMonth + 1)} 月
              </span>
              <button
                type="button"
                onClick={handleNextMonth}
                className="flex h-7 w-7 items-center justify-center rounded-xs text-body hover:bg-canvas-soft hover:text-ink cursor-pointer"
                aria-label="下个月"
              >
                <ChevronRight className="w-4 h-4" strokeWidth={1.5} />
              </button>
            </div>

            {/* Weekday Labels */}
            <div className="grid grid-cols-7 gap-0.5 text-center text-[11px] text-body-mid mb-1">
              {WEEKDAYS.map((w) => (
                <div key={w} className="py-1">
                  {w}
                </div>
              ))}
            </div>

            {/* Days Grid */}
            <div className="grid grid-cols-7 gap-0.5 text-center">
              {calendarCells.map((cell, idx) => {
                const isSelected =
                  cell.year === selDate.year &&
                  cell.month === selDate.month &&
                  cell.day === selDate.day;
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => handleSelectDay(cell)}
                    className={`h-8 rounded-xs text-[12px] tabular-nums transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-primary text-white font-medium'
                        : cell.inMonth
                        ? 'text-ink hover:bg-primary-soft hover:text-primary'
                        : 'text-mute hover:bg-canvas-soft'
                    }`}
                  >
                    {cell.day}
                  </button>
                );
              })}
            </div>

            {/* Time Selector */}
            <div className="mt-3 pt-2.5 border-t border-hairline space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1 text-[12px] text-body-mid">
                  <Clock className="w-3.5 h-3.5" strokeWidth={1.5} />
                  时间
                </span>
                <div className="flex items-center gap-1.5">
                  <select
                    aria-label="小时"
                    value={pad2(selHour)}
                    onChange={(e) => handleSelectHour(Number(e.target.value))}
                    className="h-[30px] rounded-xs border border-hairline bg-canvas-soft px-2 text-[12px] text-ink tabular-nums outline-none focus:border-primary"
                  >
                    {HOURS.map((h) => (
                      <option key={h} value={h}>
                        {h} 时
                      </option>
                    ))}
                  </select>
                  <span className="text-body-mid">:</span>
                  <select
                    aria-label="分钟"
                    value={pad2(selMinute)}
                    onChange={(e) => handleSelectMinute(Number(e.target.value))}
                    className="h-[30px] rounded-xs border border-hairline bg-canvas-soft px-2 text-[12px] text-ink tabular-nums outline-none focus:border-primary"
                  >
                    {minuteOptions.map((m) => (
                      <option key={m} value={m}>
                        {m} 分
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Quick Time Chips */}
              <div className="flex items-center justify-between gap-1.5">
                <div className="flex items-center gap-1">
                  {QUICK_TIMES.map((qt) => {
                    const [qh, qm] = qt.split(':').map(Number);
                    const active = selHour === qh && selMinute === qm;
                    return (
                      <button
                        key={qt}
                        type="button"
                        onClick={() => {
                          setSelHour(qh);
                          setSelMinute(qm);
                          emitChange(selDate.year, selDate.month, selDate.day, qh, qm);
                        }}
                        className={`rounded-xs px-1.5 py-0.5 text-[11px] tabular-nums transition-colors cursor-pointer ${
                          active
                            ? 'bg-primary-soft text-primary font-medium'
                            : 'bg-canvas-soft text-body-mid hover:text-ink'
                        }`}
                      >
                        {qt}
                      </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    emitChange(selDate.year, selDate.month, selDate.day, selHour, selMinute);
                    setOpen(false);
                  }}
                  className="rounded-pill bg-primary px-3 py-1 text-[12px] font-medium text-white hover:bg-primary-dark transition-colors cursor-pointer"
                >
                  确定
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
};
