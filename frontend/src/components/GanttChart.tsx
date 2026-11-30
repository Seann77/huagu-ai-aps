import React, { useMemo } from 'react';
import { AlertCircle, Lock } from 'lucide-react';
import type { MachineItem, PlanTask } from '../types/aps';
import { diffMinutes, parseDateTime, shortTime } from '../utils/format';

interface GanttChartProps {
  horizonStart: string;
  machines: MachineItem[];
  tasks: PlanTask[];
  viewMode: 'machine' | 'order';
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

export const GanttChart: React.FC<GanttChartProps> = ({
  horizonStart,
  machines,
  tasks,
  viewMode,
  compact = false,
  selectedTaskId,
  onSelectTask,
}) => {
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

  const pxPerMin = compact ? 0.52 : 0.62;
  const dayWidth = DAY_MINUTES * pxPerMin;
  const totalWidth = numDays * dayWidth;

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
        subtitle: `${first.customer_name} · ${first.product_name}`,
        isDown: false,
        unavailable: [] as { start: string; end: string; reason?: string }[],
        tasks: list.sort((a, b) => a.seq - b.seq),
      };
    });
  }, [viewMode, machines, tasks]);

  const labelColWidth = compact ? 170 : 204;

  return (
    <div className="w-full overflow-x-auto border border-hairline rounded-sm bg-canvas-card">
      <div style={{ minWidth: labelColWidth + totalWidth }}>
        {/* Header timeline */}
        <div className="flex border-b border-hairline bg-canvas-soft text-[12px] text-body-mid">
          <div
            style={{ width: labelColWidth }}
            className="shrink-0 sticky left-0 z-20 bg-canvas-soft border-r border-hairline px-3.5 py-2.5 flex items-center font-medium text-ink"
          >
            {viewMode === 'machine' ? '机台设备' : '生产工单'}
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
                  {[8, 10, 12, 14, 16].map((hr) => {
                    const left = (hr - DAY_START_HOUR) * 60 * pxPerMin;
                    return (
                      <span
                        key={hr}
                        style={{ left: left + 4 }}
                        className="absolute top-1"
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
              style={{ height: compact ? 48 : 52 }}
            >
              {/* Sticky left row header */}
              <div
                style={{ width: labelColWidth }}
                className="shrink-0 sticky left-0 z-10 bg-canvas-card border-r border-hairline px-3.5 flex flex-col justify-center"
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  {row.isDown && (
                    <span className="h-2 w-2 rounded-full bg-danger shrink-0" />
                  )}
                  <span className="text-[13px] font-medium text-ink truncate tabular-nums">
                    {row.title}
                  </span>
                </div>
                <div
                  className={`text-[11px] truncate ${
                    row.isDown ? 'text-danger' : 'text-body-mid'
                  }`}
                >
                  {row.subtitle}
                </div>
              </div>

              {/* Timeline canvas */}
              <div className="relative" style={{ width: totalWidth }}>
                {/* Vertical day dividers + lunch non-working band (12:00-13:00) */}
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
                  const procWidth = Math.max(14, rawProcWidth - 1);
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

                  const barClass = isAlert
                    ? 'bg-danger-soft text-danger border border-danger'
                    : isLocked
                    ? 'bg-primary-dark text-white border border-primary-dark'
                    : 'bg-primary text-white border border-primary';

                  const topOffset = compact ? 9 : 11;
                  const delayMin = diffMinutes(task.predicted_finish, task.planned_finish);

                  const primaryLabel =
                    viewMode === 'machine'
                      ? `${task.order_id.replace('WO-2611-', '#')} ${task.op_name}`
                      : `${task.op_name} @ ${task.machine_code}`;

                  return (
                    <React.Fragment key={task.id}>
                      {/* 换模准备段 */}
                      {setupWidth > 0 && (
                        <button
                          type="button"
                          onClick={() => onSelectTask?.(task)}
                          style={{
                            left: Math.max(0, procX1 - setupWidth),
                            width: setupWidth,
                            top: topOffset,
                            height: 30,
                          }}
                          title={`换模 ${task.setup_minutes}m（${task.setup_from_family || '前序'} → ${task.setup_to_family}）`}
                          className="absolute z-10 flex items-center justify-center rounded-l-xs bg-sunset-soft border border-sunset text-sunset text-[10px] px-0.5 overflow-hidden hover:brightness-95 transition-all"
                        >
                          {setupWidth >= 46
                            ? `换模${task.setup_minutes}m`
                            : setupWidth >= 22
                            ? `${task.setup_minutes}m`
                            : ''}
                        </button>
                      )}

                      {/* 主加工任务条 */}
                      <button
                        type="button"
                        onClick={() => onSelectTask?.(task)}
                        style={{
                          left: procX1,
                          width: procWidth,
                          top: topOffset,
                          height: 30,
                        }}
                        title={`${task.order_id} · ${task.op_name} (${task.machine_code})\n加工：${shortTime(task.process_start)}–${shortTime(task.predicted_finish)}（${task.process_minutes}m）${delayMin > 0 ? `\n较原计划延期 +${delayMin}m` : ''}`}
                        className={`absolute z-10 flex items-center gap-1 px-2 text-[12px] leading-none truncate transition-all cursor-pointer ${
                          setupWidth > 0 ? 'rounded-r-xs' : 'rounded-xs'
                        } ${barClass} ${
                          isSelected ? 'ring-2 ring-brand-navy ring-offset-1' : 'hover:opacity-90'
                        }`}
                      >
                        {isLocked && !isAlert && (
                          <Lock className="w-3 h-3 shrink-0 opacity-90" strokeWidth={1.5} />
                        )}
                        {isAlert && (
                          <AlertCircle className="w-3.5 h-3.5 shrink-0" strokeWidth={1.75} />
                        )}
                        <span className="truncate tabular-nums">{primaryLabel}</span>
                      </button>
                    </React.Fragment>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
