import React, { useMemo, useState } from 'react';
import { AlertCircle, Lock, ShieldCheck, Wrench } from 'lucide-react';
import type { MachineItem, PlanTask } from '../types/aps';
import {
  diffMinutes,
  formatMinutes,
  formatQty,
  parseDateTime,
  shortDateTime,
  shortTime,
} from '../utils/format';
import { Badge } from './ui';

export type GanttZoom = 'day' | 'standard' | 'detail';

interface GanttChartProps {
  horizonStart: string;
  machines: MachineItem[];
  tasks: PlanTask[];
  viewMode: 'machine' | 'order';
  zoom?: GanttZoom;
  compact?: boolean;
  selectedTaskId?: number | null;
  onSelectTask?: (task: PlanTask) => void;
}

/**
 * 压缩工作日时间轴（每日 08:00 - 18:00，共 10 小时 = 600 分钟），
 * 既避免深夜空档把甘特图拉得过长，又能准确呈现午休非工作班次灰带（12:00-13:00）与保养/停机窗。
 */
const DAY_START_HOUR = 8;
const DAY_HOURS = 10; // 08:00 -> 18:00
const DAY_MINUTES = DAY_HOURS * 60;

const ZOOM_CONFIG: Record<GanttZoom, { pxPerMin: number; ticks: number[] }> = {
  day: { pxPerMin: 0.75, ticks: [8, 10, 12, 14, 16] },
  standard: { pxPerMin: 1.35, ticks: [8, 9, 10, 11, 12, 13, 14, 15, 16, 17] },
  detail: { pxPerMin: 2.1, ticks: [8, 9, 10, 11, 12, 13, 14, 15, 16, 17] },
};

function shortOrderCode(orderId: string): string {
  const m = orderId.match(/(\d+)$/);
  if (m) return `#${m[1]}`;
  return orderId.replace(/^WO-\d+-/i, '#');
}

export const GanttChart: React.FC<GanttChartProps> = ({
  horizonStart,
  machines,
  tasks,
  viewMode,
  zoom = 'standard',
  compact = false,
  selectedTaskId,
  onSelectTask,
}) => {
  const [hoveredState, setHoveredState] = useState<{
    task: PlanTask;
    x: number;
    y: number;
  } | null>(null);

  const baseDate = useMemo(() => {
    const d = parseDateTime(horizonStart);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
  }, [horizonStart]);

  const numDays = useMemo(() => {
    let maxDayIdx = compact ? 2 : 3;
    for (const t of tasks) {
      const fin = parseDateTime(t.predicted_finish || t.process_end);
      const dayIdx = Math.floor((fin.getTime() - baseDate.getTime()) / (24 * 3600 * 1000));
      if (dayIdx > maxDayIdx) maxDayIdx = dayIdx;
    }
    return Math.min(6, Math.max(compact ? 3 : 4, maxDayIdx + 1));
  }, [tasks, baseDate, compact]);

  const zoomMeta = compact ? { pxPerMin: 0.52, ticks: [8, 10, 12, 14, 16] } : ZOOM_CONFIG[zoom];
  const pxPerMin = zoomMeta.pxPerMin;
  const hourTicks = zoomMeta.ticks;
  const dayWidth = DAY_MINUTES * pxPerMin;
  const totalWidth = numDays * dayWidth;

  const rowHeight = compact ? 48 : 58;
  const barHeight = compact ? 30 : 36;
  const topOffset = Math.round((rowHeight - barHeight) / 2);

  const mapTimeToX = (dtStr: string): number => {
    const d = parseDateTime(dtStr);
    const dayIdx = Math.floor((d.getTime() - baseDate.getTime()) / (24 * 3600 * 1000));
    const minInDay = d.getHours() * 60 + d.getMinutes() - DAY_START_HOUR * 60;
    const clampedMin = Math.max(0, Math.min(DAY_MINUTES, minInDay));
    return Math.max(0, Math.min(totalWidth, dayIdx * dayWidth + clampedMin * pxPerMin));
  };

  const daysList = useMemo(() => {
    const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
    return Array.from({ length: numDays }, (_, i) => {
      const d = new Date(baseDate.getTime() + i * 24 * 3600 * 1000);
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      const dd = String(d.getDate()).padStart(2, '0');
      return {
        index: i,
        dateStr: `${d.getFullYear()}-${mm}-${dd}`,
        label: `${mm}-${dd} ${weekdays[d.getDay()]}`,
      };
    });
  }, [baseDate, numDays]);

  const rows = useMemo(() => {
    if (viewMode === 'machine') {
      return machines.map((m) => ({
        key: m.code,
        title: `${m.code} ${m.name.replace(m.code, '').trim()}`,
        meta: '',
        subtitle: `${m.machine_group} · ${m.status === 'down' ? '异常中断' : m.workshop}`,
        isDown: m.status === 'down',
        unavailable: m.unavailable_windows || [],
        tasks: tasks.filter((t) => t.machine_code === m.code),
      }));
    }

    const orderMap = new Map<string, PlanTask[]>();
    for (const t of tasks) {
      const arr = orderMap.get(t.order_id) || [];
      arr.push(t);
      orderMap.set(t.order_id, arr);
    }
    return Array.from(orderMap.entries()).map(([oid, list]) => {
      const first = list[0];
      return {
        key: oid,
        title: oid,
        meta: first.customer_name,
        subtitle: first.product_name,
        isDown: false,
        unavailable: [] as { start: string; end: string; reason?: string }[],
        tasks: list.sort((a, b) => a.seq - b.seq),
      };
    });
  }, [viewMode, machines, tasks]);

  const labelColWidth = compact ? 170 : viewMode === 'order' ? 248 : 208;
  const hoveredOrderId = hoveredState?.task.order_id ?? null;

  const handleTaskHover = (task: PlanTask, e: React.MouseEvent) => {
    setHoveredState({ task, x: e.clientX, y: e.clientY });
  };

  const popoverStyle = useMemo(() => {
    if (!hoveredState) return undefined;
    const POPOVER_W = 290;
    const POPOVER_H_EST = 280;
    const OFFSET = 14;
    let left = hoveredState.x + OFFSET;
    let top = hoveredState.y + OFFSET;
    if (typeof window !== 'undefined') {
      if (left + POPOVER_W > window.innerWidth - 12) {
        left = Math.max(12, hoveredState.x - POPOVER_W - OFFSET);
      }
      if (top + POPOVER_H_EST > window.innerHeight - 12) {
        top = Math.max(12, hoveredState.y - POPOVER_H_EST - OFFSET);
      }
      left = Math.min(Math.max(12, left), Math.max(12, window.innerWidth - POPOVER_W - 12));
      top = Math.min(Math.max(12, top), Math.max(12, window.innerHeight - POPOVER_H_EST - 12));
    }
    return { left, top };
  }, [hoveredState]);

  return (
    <div
      onScroll={() => setHoveredState(null)}
      className="w-full overflow-x-auto overflow-y-hidden border border-hairline rounded-sm bg-canvas-card"
    >
      <div style={{ minWidth: labelColWidth + totalWidth }}>
        {/* Header timeline */}
        <div className="flex border-b border-hairline bg-canvas-soft text-[12px] text-body-mid">
          <div
            style={{ width: labelColWidth }}
            className="shrink-0 sticky left-0 z-30 bg-canvas-soft border-r border-hairline px-3.5 py-2.5 flex items-center font-medium text-ink"
          >
            {viewMode === 'machine' ? '机台设备' : '生产工单 / 产品'}
          </div>
          <div className="flex" style={{ width: totalWidth }}>
            {daysList.map((day) => (
              <div
                key={day.dateStr}
                style={{ width: dayWidth }}
                className="shrink-0 border-r border-hairline last:border-r-0"
              >
                <div className="px-2.5 py-1.5 font-medium text-ink tabular-nums border-b border-hairline/70">
                  {day.label}
                </div>
                <div className="relative h-6 text-[11px] text-body-mid tabular-nums">
                  {hourTicks.map((hr) => {
                    const left = (hr - DAY_START_HOUR) * 60 * pxPerMin;
                    return (
                      <span
                        key={hr}
                        style={{ left: left + 4 }}
                        className="absolute top-1 select-none"
                      >
                        {String(hr).padStart(2, '0')}:00
                      </span>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Rows */}
        <div>
          {rows.map((row) => (
            <div
              key={row.key}
              className="flex border-b border-hairline last:border-b-0 hover:bg-canvas-soft/40 transition-colors"
              style={{ height: rowHeight }}
            >
              {/* Sticky left row header */}
              <div
                style={{ width: labelColWidth }}
                className="shrink-0 sticky left-0 z-20 bg-canvas-card border-r border-hairline px-3.5 flex flex-col justify-center"
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  {row.isDown && (
                    <span className="h-2 w-2 rounded-full bg-danger shrink-0" />
                  )}
                  <span className="text-[13px] font-medium text-ink truncate tabular-nums">
                    {row.title}
                  </span>
                  {row.meta && (
                    <span className="text-[11px] text-body-mid truncate">
                      · {row.meta}
                    </span>
                  )}
                </div>
                <div
                  title={row.subtitle}
                  className={`truncate mt-0.5 ${
                    viewMode === 'order'
                      ? 'text-[12px] text-body'
                      : row.isDown
                      ? 'text-[11px] text-danger'
                      : 'text-[11px] text-body-mid'
                  }`}
                >
                  {row.subtitle}
                </div>
              </div>

              {/* Timeline canvas */}
              <div className="relative" style={{ width: totalWidth }}>
                {/* Vertical day dividers + hourly gridlines + lunch non-working band */}
                {daysList.map((day) => {
                  const dayLeft = day.index * dayWidth;
                  const lunchLeft = dayLeft + (12 - DAY_START_HOUR) * 60 * pxPerMin;
                  const lunchWidth = 60 * pxPerMin;
                  const offLeft = dayLeft + (17.5 - DAY_START_HOUR) * 60 * pxPerMin;
                  const offWidth = 30 * pxPerMin;
                  return (
                    <React.Fragment key={day.dateStr}>
                      <div
                        style={{ left: dayLeft, width: dayWidth }}
                        className="absolute inset-y-0 border-r border-hairline/80 pointer-events-none"
                      />
                      {/* Subtle hourly gridlines */}
                      {hourTicks
                        .filter((hr) => hr > DAY_START_HOUR)
                        .map((hr) => (
                          <div
                            key={`${day.dateStr}-h-${hr}`}
                            style={{ left: dayLeft + (hr - DAY_START_HOUR) * 60 * pxPerMin }}
                            className="absolute inset-y-0 border-l border-hairline/35 pointer-events-none"
                          />
                        ))}
                      {/* 午休非工作班次带 */}
                      <div
                        style={{ left: lunchLeft, width: lunchWidth }}
                        title="12:00–13:00 午休非工作班次"
                        className="absolute inset-y-0 bg-canvas-mid/80 pointer-events-none"
                      />
                      {/* 17:30 后非班次 */}
                      <div
                        style={{ left: offLeft, width: offWidth }}
                        className="absolute inset-y-0 bg-canvas-mid/60 pointer-events-none"
                      />
                    </React.Fragment>
                  );
                })}

                {/* 保养 / 故障停机不可用窗灰带 */}
                {row.unavailable.map((w, idx) => {
                  const x1 = mapTimeToX(w.start);
                  const x2 = mapTimeToX(w.end);
                  if (x2 <= x1) return null;
                  const isFault = (w.reason || '').includes('故障');
                  return (
                    <div
                      key={`${w.start}-${idx}`}
                      style={{ left: x1, width: Math.max(12, x2 - x1) }}
                      title={`${w.start}–${w.end} ${w.reason || '计划保养'}`}
                      className={`absolute inset-y-0 flex items-center justify-center px-1 text-[11px] truncate pointer-events-none ${
                        isFault
                          ? 'bg-danger-soft/90 border-x border-danger/40 text-danger'
                          : 'bg-canvas-mid text-body-mid'
                      }`}
                    >
                      <span className="truncate">{w.reason || '保养窗'}</span>
                    </div>
                  );
                })}

                {/* Tasks */}
                {row.tasks.map((task) => {
                  const setupX1 = mapTimeToX(task.setup_start);
                  const setupX2 = mapTimeToX(task.setup_end);
                  const procX1 = mapTimeToX(task.process_start);
                  const procX2 = mapTimeToX(task.predicted_finish || task.process_end);

                  // 严格按时间比例定位宽度，防止短工序与换模段发生视觉重叠
                  const rawProcWidth =
                    procX2 > procX1
                      ? procX2 - procX1
                      : Math.min(dayWidth * 0.5, task.process_minutes * pxPerMin);
                  const procWidth = Math.max(16, rawProcWidth - 1);
                  const setupWidth =
                    task.setup_minutes > 0
                      ? Math.max(
                          6,
                          setupX2 > setupX1
                            ? setupX2 - setupX1
                            : task.setup_minutes * pxPerMin
                        )
                      : 0;

                  const isAlert =
                    task.is_late ||
                    task.execution_status === 'delayed' ||
                    task.execution_status === 'interrupted';
                  const isLocked = task.is_locked;
                  const isSelected = selectedTaskId === task.id;
                  const isHoveredSelf = hoveredState?.task.id === task.id;
                  const isSameOrderHovered =
                    hoveredOrderId !== null && hoveredOrderId === task.order_id;
                  const isDimmed = hoveredOrderId !== null && !isSameOrderHovered;

                  const barClass = isAlert
                    ? 'bg-danger-soft text-danger border border-danger'
                    : isLocked
                    ? 'bg-primary-dark text-white border border-primary-dark'
                    : 'bg-primary text-white border border-primary';

                  const shortCode = shortOrderCode(task.order_id);
                  const timeSpan = `${shortTime(task.process_start)}–${shortTime(
                    task.predicted_finish || task.process_end
                  )}`;

                  const isWide = !compact && procWidth >= 108;
                  const isMedium = procWidth >= 56 && !isWide;
                  const isNarrow = procWidth < 56;

                  const ringClass = isSelected
                    ? 'ring-2 ring-brand-navy ring-offset-1 z-20'
                    : isHoveredSelf
                    ? 'ring-2 ring-brand-navy/80 ring-offset-1 z-30'
                    : isSameOrderHovered
                    ? 'ring-1 ring-brand-navy/60 z-20'
                    : 'z-10';

                  return (
                    <React.Fragment key={task.id}>
                      {/* 换模准备段 */}
                      {setupWidth > 0 && (
                        <button
                          type="button"
                          onClick={() => onSelectTask?.(task)}
                          onMouseEnter={(e) => handleTaskHover(task, e)}
                          onMouseMove={(e) => handleTaskHover(task, e)}
                          onMouseLeave={() => setHoveredState(null)}
                          style={{
                            left: Math.max(0, procX1 - setupWidth),
                            width: setupWidth,
                            top: topOffset,
                            height: barHeight,
                          }}
                          className={`absolute flex items-center justify-center rounded-l-xs bg-sunset-soft border border-sunset text-sunset text-[10px] px-0.5 overflow-hidden transition-opacity cursor-pointer ${
                            isSameOrderHovered ? 'z-20' : 'z-10'
                          } ${isDimmed ? 'opacity-40' : 'hover:brightness-95'}`}
                        >
                          {setupWidth >= 50
                            ? `换模 ${task.setup_minutes}m`
                            : setupWidth >= 24
                            ? `${task.setup_minutes}m`
                            : ''}
                        </button>
                      )}

                      {/* 主加工任务条 */}
                      <button
                        type="button"
                        onClick={() => onSelectTask?.(task)}
                        onMouseEnter={(e) => handleTaskHover(task, e)}
                        onMouseMove={(e) => handleTaskHover(task, e)}
                        onMouseLeave={() => setHoveredState(null)}
                        style={{
                          left: procX1,
                          width: procWidth,
                          top: topOffset,
                          height: barHeight,
                        }}
                        className={`absolute overflow-hidden transition-all cursor-pointer ${
                          setupWidth > 0 ? 'rounded-r-xs' : 'rounded-xs'
                        } ${barClass} ${ringClass} ${
                          isDimmed ? 'opacity-40' : ''
                        } ${
                          isWide
                            ? 'flex flex-col items-start justify-center px-2 py-0.5 text-left'
                            : isNarrow
                            ? 'flex items-center justify-center px-0.5'
                            : 'flex items-center gap-1 px-2 text-left'
                        }`}
                      >
                        {isWide ? (
                          <>
                            <div className="flex items-center gap-1 w-full min-w-0">
                              {isLocked && !isAlert && (
                                <Lock
                                  className="w-3 h-3 shrink-0 opacity-90"
                                  strokeWidth={1.6}
                                />
                              )}
                              {isAlert && (
                                <AlertCircle
                                  className="w-3.5 h-3.5 shrink-0"
                                  strokeWidth={1.75}
                                />
                              )}
                              <span className="text-[12px] font-medium leading-[15px] truncate">
                                {viewMode === 'machine'
                                  ? `${shortCode} ${task.product_name}`
                                  : `${task.op_name} @ ${task.machine_code}`}
                              </span>
                            </div>
                            <div className="text-[10px] leading-[13px] opacity-80 tabular-nums truncate w-full">
                              {viewMode === 'machine'
                                ? `${task.op_name} · ${timeSpan}`
                                : timeSpan}
                            </div>
                          </>
                        ) : isMedium ? (
                          <>
                            {isLocked && !isAlert && (
                              <Lock className="w-3 h-3 shrink-0 opacity-90" strokeWidth={1.5} />
                            )}
                            {isAlert && (
                              <AlertCircle className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
                            )}
                            <span className="text-[12px] font-medium leading-none truncate">
                              {viewMode === 'machine'
                                ? `${shortCode} ${task.product_name}`
                                : `${task.op_name} @ ${task.machine_code}`}
                            </span>
                          </>
                        ) : (
                          <span className="text-[11px] font-medium leading-none tabular-nums whitespace-nowrap">
                            {isAlert && procWidth >= 34 ? '!' : ''}
                            {viewMode === 'machine' ? shortCode : task.machine_code}
                          </span>
                        )}
                      </button>
                    </React.Fragment>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Light Floating Popover (DESIGN.md: clean white surface, 1px hairline, shadow-popover) */}
      {hoveredState && popoverStyle && (
        <div
          style={popoverStyle}
          className="fixed z-50 w-[290px] rounded-md border border-hairline bg-canvas-card p-3.5 shadow-popover pointer-events-none text-left"
        >
          {(() => {
            const t = hoveredState.task;
            const delayMin = diffMinutes(t.predicted_finish, t.planned_finish);
            const machineShort = t.machine_name.replace(t.machine_code, '').trim();
            const isOverdue = t.is_late || delayMin > 0;
            return (
              <div className="space-y-2.5">
                {/* Product & Order Header */}
                <div>
                  <div className="text-[14px] font-medium leading-5 text-ink">
                    {t.product_name}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[12px] text-body-mid">
                    <span className="font-medium text-primary tabular-nums">{t.order_id}</span>
                    <span>·</span>
                    <span className="truncate max-w-[110px]">{t.customer_name}</span>
                    <span>·</span>
                    <span className="tabular-nums">{formatQty(t.target_qty)} 件</span>
                  </div>
                  {(t.is_urgent ||
                    t.is_locked ||
                    t.is_late ||
                    (t.tags && t.tags.length > 0)) && (
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {t.is_locked && (
                        <Badge variant="navy">
                          <Lock className="w-2.5 h-2.5" strokeWidth={1.6} />
                          已锁定
                        </Badge>
                      )}
                      {t.is_urgent && <Badge variant="sunset">加急</Badge>}
                      {t.is_late && <Badge variant="danger">逾期</Badge>}
                      {(t.tags || []).slice(0, 3).map((tag) => (
                        <Badge key={tag} variant={tag === '非标' ? 'warning' : 'neutral'}>
                          {tag}
                        </Badge>
                      ))}
                    </div>
                  )}
                </div>

                {/* Operation & Setup */}
                <div className="border-t border-hairline pt-2 space-y-1 text-[12px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-body-mid shrink-0">当前工序</span>
                    <span className="text-ink font-medium truncate">
                      #{t.seq} {t.op_name}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-body-mid shrink-0">分配机台</span>
                    <span className="text-ink truncate">
                      <span className="tabular-nums font-medium">{t.machine_code}</span>
                      {machineShort ? ` ${machineShort}` : ''}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-body-mid shrink-0">加工时段</span>
                    <span className="text-ink tabular-nums">
                      {shortDateTime(t.process_start)}–{shortTime(t.predicted_finish || t.process_end)}（
                      {t.process_minutes}m）
                    </span>
                  </div>
                  {t.setup_minutes > 0 && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-body-mid shrink-0 inline-flex items-center gap-1">
                        <Wrench className="w-3 h-3 text-sunset" strokeWidth={1.5} />
                        换模耗时
                      </span>
                      <span className="text-sunset font-medium tabular-nums truncate">
                        {t.setup_minutes}m（{t.setup_from_family || '前序'} → {t.setup_to_family}）
                      </span>
                    </div>
                  )}
                </div>

                {/* Delivery & Rules */}
                <div className="border-t border-hairline pt-2 space-y-1 text-[12px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-body-mid shrink-0">约定交期</span>
                    <span className="text-ink tabular-nums">{shortDateTime(t.due_date)}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-body-mid shrink-0">预计完工</span>
                    <span
                      className={`tabular-nums ${
                        isOverdue ? 'text-danger font-medium' : 'text-ink'
                      }`}
                    >
                      {shortDateTime(t.predicted_finish || t.process_end)}
                      {t.is_late && t.tardiness_minutes > 0
                        ? `（逾期 ${formatMinutes(t.tardiness_minutes)}）`
                        : delayMin > 0
                        ? `（+${delayMin}m）`
                        : ''}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-body-mid shrink-0 inline-flex items-center gap-1">
                      <ShieldCheck className="w-3 h-3 text-primary" strokeWidth={1.5} />
                      命中规则
                    </span>
                    <span
                      className={`truncate ${
                        t.hit_rules?.length > 0 ? 'text-primary font-medium' : 'text-body-mid'
                      }`}
                    >
                      {t.hit_rules?.length > 0
                        ? `${t.hit_rules.length} 条（${t.hit_rules
                            .slice(0, 2)
                            .map((h) => h.rule_code)
                            .join(' / ')}）`
                        : '标准工艺排程'}
                    </span>
                  </div>
                </div>

                <div className="border-t border-hairline pt-2 text-[11px] text-body-mid">
                  点击任务条查看右侧完整规则溯源
                </div>
              </div>
            );
          })()}
        </div>
      )}
    </div>
  );
};
