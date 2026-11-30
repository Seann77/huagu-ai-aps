import React, { useState } from 'react';
import {
  ArrowUpRight,
  CalendarRange,
  CheckCircle2,
  ClipboardList,
  GitCompare,
  Wrench,
} from 'lucide-react';
import { GanttChart } from '../components/GanttChart';
import { TaskTraceDrawer } from '../components/TaskTraceDrawer';
import { Badge, Button, PageHeader, RowAction } from '../components/ui';
import type { DashboardResponse, MainTabKey, PlanTask } from '../types/aps';
import {
  formatMinutes,
  orderStatusMeta,
  shortDateTime,
} from '../utils/format';

interface DashboardPageProps {
  data: DashboardResponse | null;
  onNavigate: (tab: MainTabKey, subTab?: string) => void;
}

export const DashboardPage: React.FC<DashboardPageProps> = ({
  data,
  onNavigate,
}) => {
  const [selectedTask, setSelectedTask] = useState<PlanTask | null>(null);

  if (!data) {
    return (
      <div className="content-module text-center py-16 text-body-mid">
        正在加载驾驶舱数据...
      </div>
    );
  }

  const { kpi, machine_cards, risk_orders, gantt_preview } = data;

  return (
    <div className="space-y-4">
      <PageHeader
        title="智能驾驶舱"
        subtitle="总览订单准交率、机台负荷状态、风险工单进度与重点机台排产预览"
        actions={
          <>
            <Button variant="secondary" onClick={() => onNavigate('orders')}>
              <ClipboardList className="w-3.5 h-3.5" strokeWidth={1.5} />
              前往生产工单
            </Button>
            <Button variant="outline" onClick={() => onNavigate('simulation', 'rush')}>
              <GitCompare className="w-3.5 h-3.5" strokeWidth={1.5} />
              紧急插单对比
            </Button>
          </>
        }
      />

      {/* 1. Top 4 KPI White Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="content-module">
          <div className="text-[13px] text-body-mid">订单准交率</div>
          <div className="mt-2 text-[30px] font-medium leading-[38px] tracking-[-0.3px] text-ink tabular-nums">
            {kpi.on_time_rate.toFixed(1)}%
          </div>
          <div className="mt-1.5 text-[12px] text-body-mid tabular-nums">
            已入排 {kpi.scheduled_order_count} 单 · 交期风险 {kpi.late_order_count} 单
          </div>
        </div>

        <div className="content-module">
          <div className="text-[13px] text-body-mid">机台平均产能利用率</div>
          <div className="mt-2 text-[30px] font-medium leading-[38px] tracking-[-0.3px] text-ink tabular-nums">
            {kpi.avg_utilization.toFixed(1)}%
          </div>
          <div className="mt-1.5 text-[12px] text-body-mid tabular-nums">
            共 {machine_cards.length} 台设备 · 瓶颈/异常{' '}
            {machine_cards.filter((m) => m.is_bottleneck).length} 台
          </div>
        </div>

        <div className="content-module">
          <div className="text-[13px] text-body-mid">换型耗时占比</div>
          <div className="mt-2 text-[30px] font-medium leading-[38px] tracking-[-0.3px] text-ink tabular-nums">
            {kpi.changeover_ratio.toFixed(1)}%
          </div>
          <div className="mt-1.5 text-[12px] text-body-mid tabular-nums">
            总换模准备 {formatMinutes(kpi.total_changeover_min)}（按模具族优化）
          </div>
        </div>

        <div className="content-module">
          <div className="text-[13px] text-body-mid">待确认 / 异常工单数</div>
          <div
            className={`mt-2 text-[30px] font-medium leading-[38px] tracking-[-0.3px] tabular-nums ${
              kpi.pending_or_alert_count > 0 ? 'text-danger' : 'text-success'
            }`}
          >
            {kpi.pending_or_alert_count}
          </div>
          <div className="mt-1.5 text-[12px] text-body-mid tabular-nums">
            门禁拦截 {kpi.pending_confirm_count} 单 · 执行异常 {kpi.exception_count} 项
          </div>
        </div>
      </div>

      {/* 2. Middle 2 Columns: Machine Load + Risk Orders */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        {/* Left: Machine Load & Status */}
        <section className="content-module xl:col-span-4 flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-4">
            <h2 className="text-[16px] font-medium text-ink">机台负荷与运行状态</h2>
            <button
              type="button"
              onClick={() => onNavigate('plan', 'utilization')}
              className="inline-flex items-center gap-1 text-[13px] text-primary hover:underline"
            >
              热力矩阵
              <ArrowUpRight className="w-3.5 h-3.5" strokeWidth={1.5} />
            </button>
          </div>
          <div className="space-y-3 overflow-y-auto max-h-[360px] pr-1">
            {machine_cards.map((m) => {
              const isDown = m.status === 'down';
              const isOver = m.utilization >= 90;
              const isHigh = m.utilization >= 80 && m.utilization < 90;
              const barColor = isDown || isOver
                ? 'bg-danger'
                : isHigh
                ? 'bg-sunset'
                : 'bg-primary';
              return (
                <div key={m.code} className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-[13px]">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`h-2 w-2 rounded-full shrink-0 ${
                          isDown ? 'bg-danger' : isOver ? 'bg-sunset' : 'bg-success'
                        }`}
                      />
                      <span className="font-medium text-ink truncate">{m.name}</span>
                      {isDown && <Badge variant="danger">故障中断</Badge>}
                      {!isDown && m.is_bottleneck && <Badge variant="sunset">高负荷</Badge>}
                    </div>
                    <span
                      className={`shrink-0 tabular-nums font-medium ${
                        isDown || isOver
                          ? 'text-danger'
                          : isHigh
                          ? 'text-sunset'
                          : 'text-body'
                      }`}
                    >
                      {m.utilization.toFixed(0)}%
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-pill bg-canvas-mid overflow-hidden">
                    <div
                      className={`h-full rounded-pill transition-all ${barColor}`}
                      style={{ width: `${Math.min(100, Math.max(4, m.utilization))}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-body-mid">
                    <span className="truncate">{m.status_note || m.workshop}</span>
                    <span className="shrink-0 tabular-nums">
                      排入 {m.task_count} 道 · 均值 {m.avg_utilization.toFixed(0)}%
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        {/* Right: Risk & Late Orders */}
        <section className="content-module xl:col-span-8 flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-4">
            <h2 className="text-[16px] font-medium text-ink">风险与重点工单进度</h2>
            <button
              type="button"
              onClick={() => onNavigate('orders')}
              className="inline-flex items-center gap-1 text-[13px] text-primary hover:underline"
            >
              全部工单
              <ArrowUpRight className="w-3.5 h-3.5" strokeWidth={1.5} />
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="bg-canvas-soft text-[12px] text-body-mid border-y border-hairline">
                  <th className="py-2.5 px-2.5 font-normal whitespace-nowrap">工单 / 客户</th>
                  <th className="py-2.5 px-2.5 font-normal whitespace-nowrap">产品</th>
                  <th className="py-2.5 px-2.5 font-normal whitespace-nowrap">约定交期</th>
                  <th className="py-2.5 px-2.5 font-normal whitespace-nowrap">预计完工</th>
                  <th className="py-2.5 px-2.5 font-normal whitespace-nowrap">工序进度</th>
                  <th className="py-2.5 px-2.5 font-normal text-right whitespace-nowrap">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline text-[13px]">
                {risk_orders.slice(0, 7).map((o) => {
                  const st = orderStatusMeta(o.status);
                  return (
                    <tr
                      key={o.order_id}
                      className="h-[48px] hover:bg-canvas-soft/60 transition-colors"
                    >
                      <td className="px-2.5 py-2 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <span className="font-medium text-ink tabular-nums">{o.order_id}</span>
                          {o.is_urgent && <Badge variant="sunset">急</Badge>}
                        </div>
                        <div className="text-[12px] text-body-mid truncate max-w-[120px]">
                          {o.customer_name}
                        </div>
                      </td>
                      <td className="px-2.5 py-2 text-body max-w-[116px] truncate" title={o.product_name}>
                        {o.product_name}
                      </td>
                      <td className="px-2.5 py-2 text-body tabular-nums whitespace-nowrap text-[12px]">
                        {shortDateTime(o.due_date)}
                      </td>
                      <td className="px-2.5 py-2 tabular-nums whitespace-nowrap text-[12px]">
                        {o.status === 'pending_confirm' ? (
                          <Badge variant="warning">待确认</Badge>
                        ) : (
                          <span
                            className={
                              o.is_late || o.has_delay
                                ? 'text-danger font-medium'
                                : 'text-ink'
                            }
                          >
                            {shortDateTime(o.predicted_finish || o.planned_finish)}
                          </span>
                        )}
                      </td>
                      <td className="px-2.5 py-2">
                        {o.steps.length > 0 ? (
                          <div className="flex items-center gap-1" title="悬停胶囊查看每道工序状态">
                            {o.steps.map((s) => {
                              const pillColor =
                                s.status === 'delayed' || s.status === 'interrupted'
                                  ? 'bg-danger'
                                  : s.status === 'completed'
                                  ? 'bg-success'
                                  : s.status === 'in_progress' || s.is_locked
                                  ? 'bg-primary-dark'
                                  : s.is_late
                                  ? 'bg-sunset'
                                  : 'bg-breeze';
                              return (
                                <span
                                  key={s.seq}
                                  title={`#${s.seq} ${s.op_name} @ ${s.machine_code} (${s.status})`}
                                  className={`h-2 w-2.5 rounded-pill ${pillColor}`}
                                />
                              );
                            })}
                          </div>
                        ) : (
                          <Badge variant={st.variant}>{st.label}</Badge>
                        )}
                      </td>
                      <td className="px-2 py-2 text-right whitespace-nowrap">
                        {o.status === 'pending_confirm' ? (
                          <RowAction
                            icon={<CheckCircle2 className="w-3.5 h-3.5" strokeWidth={1.5} />}
                            onClick={() => onNavigate('orders', 'pending_confirm')}
                          >
                            去确认
                          </RowAction>
                        ) : o.has_delay ? (
                          <RowAction
                            icon={<Wrench className="w-3.5 h-3.5" strokeWidth={1.5} />}
                            onClick={() => onNavigate('execution')}
                          >
                            去处理
                          </RowAction>
                        ) : (
                          <RowAction
                            icon={<CalendarRange className="w-3.5 h-3.5" strokeWidth={1.5} />}
                            onClick={() => onNavigate('plan', 'gantt')}
                          >
                            看排程
                          </RowAction>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {/* 3. Bottom Compact Gantt Preview */}
      <section className="content-module space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[16px] font-medium text-ink">重点机台排产甘特图预览</h2>
          <Button variant="ghost" size="sm" onClick={() => onNavigate('plan', 'gantt')}>
            进入排产计划
            <ArrowUpRight className="w-3.5 h-3.5" strokeWidth={1.5} />
          </Button>
        </div>

        <GanttChart
          horizonStart={gantt_preview.horizon_start}
          machines={gantt_preview.machines}
          tasks={gantt_preview.tasks}
          viewMode="machine"
          compact
          selectedTaskId={selectedTask?.id}
          onSelectTask={setSelectedTask}
        />
      </section>

      <TaskTraceDrawer
        task={selectedTask}
        onClose={() => setSelectedTask(null)}
        onGoExecution={() => {
          setSelectedTask(null);
          onNavigate('execution');
        }}
      />
    </div>
  );
};
