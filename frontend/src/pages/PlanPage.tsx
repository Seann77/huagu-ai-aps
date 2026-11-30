import React, { useEffect, useMemo, useState } from 'react';
import { CalendarRange, Download, Eye, LayoutGrid, ListChecks, Send } from 'lucide-react';
import { api } from '../api/client';
import { GanttChart } from '../components/GanttChart';
import { TaskTraceDrawer } from '../components/TaskTraceDrawer';
import {
  Badge,
  Button,
  DraftPlanBanner,
  GrandchildTabs,
  PageHeader,
  RowAction,
} from '../components/ui';
import type {
  MainTabKey,
  PlanDetailResponse,
  PlanSubTab,
  PlanTask,
  PlanVersion,
} from '../types/aps';
import {
  execStatusMeta,
  formatMinutes,
  shortDateTime,
  strategyModeLabel,
} from '../utils/format';

interface PlanPageProps {
  initialSubTab?: PlanSubTab;
  requestedVersionId?: string | null;
  refreshTick: number;
  onClearRequestedVersion: () => void;
  onNavigate: (tab: MainTabKey, subTab?: string) => void;
  onDataMutated: (msg: string) => Promise<void>;
}

export const PlanPage: React.FC<PlanPageProps> = ({
  initialSubTab = 'gantt',
  requestedVersionId,
  refreshTick,
  onClearRequestedVersion,
  onNavigate,
  onDataMutated,
}) => {
  const [subTab, setSubTab] = useState<PlanSubTab>(initialSubTab);
  const [versions, setVersions] = useState<PlanVersion[]>([]);
  const [selectedVersionId, setSelectedVersionId] = useState<string>('active');
  const [detail, setDetail] = useState<PlanDetailResponse | null>(null);
  const [ganttView, setGanttView] = useState<'machine' | 'order'>('machine');
  const [selectedTask, setSelectedTask] = useState<PlanTask | null>(null);

  const [filterOrder, setFilterOrder] = useState('');
  const [filterMachine, setFilterMachine] = useState('');
  const [publishing, setPublishing] = useState(false);
  const [dispatching, setDispatching] = useState(false);

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  useEffect(() => {
    if (requestedVersionId) {
      setSelectedVersionId(requestedVersionId);
      onClearRequestedVersion();
    }
  }, [requestedVersionId]);

  useEffect(() => {
    api.getPlans().then((res) => {
      setVersions(res.items || []);
    });
  }, [refreshTick]);

  useEffect(() => {
    api
      .getPlanDetail(selectedVersionId)
      .then((res) => {
        setDetail(res);
      })
      .catch(() => {
        if (selectedVersionId !== 'active') setSelectedVersionId('active');
      });
  }, [selectedVersionId, refreshTick]);

  const filteredTasks = useMemo(() => {
    if (!detail) return [];
    return detail.tasks.filter((t) => {
      if (filterOrder && t.order_id !== filterOrder) return false;
      if (filterMachine && t.machine_code !== filterMachine) return false;
      return true;
    });
  }, [detail, filterOrder, filterMachine]);

  const uniqueOrders = useMemo(
    () => Array.from(new Set((detail?.tasks || []).map((t) => t.order_id))),
    [detail]
  );

  const handlePublish = async () => {
    if (!detail) return;
    setPublishing(true);
    try {
      await api.publishPlan(detail.version.version_id);
      setSelectedVersionId(detail.version.version_id);
      await onDataMutated(`已采纳并正式发布排产版本 ${detail.version.version_id}`);
    } finally {
      setPublishing(false);
    }
  };

  const handleDispatch = async () => {
    if (!detail) return;
    setDispatching(true);
    try {
      const res = await api.dispatchPlan(detail.version.version_id);
      await onDataMutated(
        res.dispatched_count > 0
          ? `已将 ${res.dispatched_count} 道工序任务一键下发车间执行`
          : '当前版本工序任务均已下发车间'
      );
    } finally {
      setDispatching(false);
    }
  };

  const version = detail?.version;
  const isDraft = Boolean(version && !version.is_published);

  const heatCellStyle = (pct: number) => {
    if (pct >= 90) return 'bg-danger-soft text-danger border-danger/30';
    if (pct >= 80) return 'bg-sunset-soft text-sunset border-sunset/30';
    if (pct >= 60) return 'bg-[#A0C3EC]/30 text-primary border-[#A0C3EC]/50';
    return 'bg-primary-soft text-primary border-primary-soft';
  };

  return (
    <div className="space-y-4">
      {/* Draft Plan Banner when viewing unpublished simulation/trial */}
      {isDraft && version && (
        <DraftPlanBanner
          title={`当前为未发布试算方案：${version.version_id}（${version.label}）`}
          description="不影响当前已发布的正式车间计划，确认无误后可一键采纳发布。"
          adopting={publishing}
          onAdopt={handlePublish}
          onBackToActive={() => setSelectedVersionId('active')}
        />
      )}

      <PageHeader
        title="排产计划"
        subtitle="切换计划快照版本，查看双视角甘特图、设备使用率热力与工序明细"
        subTabs={[
          {
            key: 'gantt',
            label: '甘特图',
            icon: <CalendarRange className="w-4 h-4" strokeWidth={1.5} />,
          },
          {
            key: 'utilization',
            label: '设备使用率',
            icon: <LayoutGrid className="w-4 h-4" strokeWidth={1.5} />,
          },
          {
            key: 'tasks',
            label: '工序明细',
            icon: <ListChecks className="w-4 h-4" strokeWidth={1.5} />,
          },
        ]}
        activeSubTab={subTab}
        onSubTabChange={(k) => setSubTab(k as PlanSubTab)}
        actions={
          <>
            <select
              value={version?.version_id || ''}
              onChange={(e) => setSelectedVersionId(e.target.value)}
              className="aps-select min-w-[240px] max-w-[320px]"
              aria-label="选择排产计划版本"
            >
              {versions.map((v) => (
                <option key={v.version_id} value={v.version_id}>
                  {v.is_published ? '【已发布】' : '【试算】'}
                  {v.version_id} · {v.label}
                </option>
              ))}
            </select>

            {version && (
              <a
                href={api.planExportUrl(version.version_id)}
                className="inline-flex h-[38px] items-center gap-1.5 rounded-pill border border-hairline bg-canvas-card px-4 text-[14px] font-medium text-ink hover:bg-canvas-soft whitespace-nowrap transition-colors"
              >
                <Download className="w-4 h-4" strokeWidth={1.5} />
                导出排产 Excel
              </a>
            )}

            <Button
              variant="primary"
              loading={dispatching}
              disabled={!version || !version.is_published}
              title={
                version && !version.is_published
                  ? '请先采纳发布该试算方案后再下发车间'
                  : '将本版本工序任务一键下发车间执行'
              }
              onClick={handleDispatch}
            >
              <Send className="w-3.5 h-3.5" strokeWidth={1.5} />
              一键下发车间
            </Button>
          </>
        }
      />

      {/* Light Version KPI Summary Strip */}
      {version && (
        <div className="content-module flex flex-wrap items-center justify-between gap-3 py-3 px-5 text-[13px]">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={version.is_published ? 'success' : 'warning'}>
              {version.is_published ? '已发布计划' : '未发布试算'}
            </Badge>
            <span className="font-medium text-ink tabular-nums">
              {version.version_id} · {version.label}
            </span>
            <Badge variant={version.rules_enabled ? 'navy' : 'neutral'}>
              {strategyModeLabel(version.strategy_mode)} ·{' '}
              {version.rules_enabled ? '含非标规则' : '纯 Layer 1'}
            </Badge>
          </div>
          <div className="flex flex-wrap items-center gap-5 text-body-mid tabular-nums">
            <span>
              准交率 <strong className="font-medium text-ink">{version.summary_kpi.on_time_rate}%</strong>
            </span>
            <span>
              平均利用率 <strong className="font-medium text-ink">{version.summary_kpi.avg_utilization}%</strong>
            </span>
            <span>
              总换模 <strong className="font-medium text-ink">{formatMinutes(version.summary_kpi.total_changeover_min)}</strong>
            </span>
          </div>
        </div>
      )}

      {/* Main Content Surface */}
      {!detail ? (
        <div className="content-module py-14 text-center text-body-mid">正在加载排产计划快照...</div>
      ) : subTab === 'gantt' ? (
        <div className="content-module space-y-4">
          <GrandchildTabs
            tabs={[
              { key: 'machine', label: '机台设备视角', count: detail.machines.length },
              { key: 'order', label: '工单编码视角', count: uniqueOrders.length },
            ]}
            activeKey={ganttView}
            onChange={(k) => setGanttView(k as 'machine' | 'order')}
            rightExtra={
              <div className="flex flex-wrap items-center gap-4 text-[12px] text-body-mid">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-3 w-5 rounded-[4px] bg-primary" />
                  正常加工
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-3 w-5 rounded-[4px] bg-primary-dark" />
                  已开工锁定
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-3 w-5 rounded-[4px] bg-sunset-soft border border-sunset" />
                  换模准备
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-3 w-5 rounded-[4px] bg-danger-soft border border-danger" />
                  逾期 / 异常
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-3 w-5 rounded-[4px] bg-canvas-mid" />
                  非班次 / 保养带
                </span>
              </div>
            }
          />

          <GanttChart
            horizonStart={detail.horizon_start}
            machines={detail.machines}
            tasks={detail.tasks}
            viewMode={ganttView}
            selectedTaskId={selectedTask?.id}
            onSelectTask={setSelectedTask}
          />
        </div>
      ) : subTab === 'utilization' ? (
        <div className="content-module space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-[16px] font-medium text-ink">设备负荷热力矩阵</h2>
            <div className="flex items-center gap-3 text-[12px] text-body-mid">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-3.5 w-3.5 rounded-[4px] bg-primary-soft" />
                &lt;60%
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-3.5 w-3.5 rounded-[4px] bg-[#A0C3EC]/40" />
                60%–80%
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-3.5 w-3.5 rounded-[4px] bg-sunset-soft border border-sunset/40" />
                80%–90%
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-3.5 w-3.5 rounded-[4px] bg-danger-soft border border-danger/40" />
                ≥90% 瓶颈
              </span>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="bg-canvas-soft text-[12px] text-body-mid border-y border-hairline">
                  <th className="py-2.5 px-3 font-normal">机台设备</th>
                  <th className="py-2.5 px-3 font-normal">工段</th>
                  <th className="py-2.5 px-3 font-normal text-center">周期均值</th>
                  {detail.utilization.dates.map((d) => (
                    <th key={d} className="py-2.5 px-3 font-normal text-center tabular-nums">
                      {d.slice(5)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline text-[13px]">
                {detail.utilization.rows.map((row) => (
                  <tr key={row.machine_code} className="h-[54px]">
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-1.5 font-medium text-ink">
                        {row.status === 'down' && (
                          <span className="h-2 w-2 rounded-full bg-danger" />
                        )}
                        {row.machine_name}
                      </div>
                    </td>
                    <td className="px-3 py-2 text-body-mid">{row.workshop}</td>
                    <td className="px-3 py-2 text-center font-medium text-ink tabular-nums">
                      {row.avg_utilization.toFixed(1)}%
                    </td>
                    {row.cells.map((cell) => (
                      <td key={cell.date} className="px-2 py-2 text-center">
                        <div
                          className={`rounded-xs border px-2 py-1.5 tabular-nums ${heatCellStyle(
                            cell.utilization
                          )}`}
                        >
                          <div className="text-[13px] font-medium leading-4">
                            {cell.utilization.toFixed(0)}%
                          </div>
                          <div className="text-[11px] opacity-80 mt-0.5">
                            {cell.used_minutes}/{cell.available_minutes}m
                          </div>
                        </div>
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        /* Tasks Table Sub-Tab */
        <div className="content-module space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <select
                value={filterOrder}
                onChange={(e) => setFilterOrder(e.target.value)}
                className="aps-select"
              >
                <option value="">全部工单（{uniqueOrders.length}）</option>
                {uniqueOrders.map((oid) => (
                  <option key={oid} value={oid}>
                    {oid}
                  </option>
                ))}
              </select>
              <select
                value={filterMachine}
                onChange={(e) => setFilterMachine(e.target.value)}
                className="aps-select"
              >
                <option value="">全部机台（{detail.machines.length}）</option>
                {detail.machines.map((m) => (
                  <option key={m.code} value={m.code}>
                    {m.code} · {m.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="text-[13px] text-body-mid tabular-nums">
              共 {filteredTasks.length} 道排产工序任务
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="bg-canvas-soft text-[12px] text-body-mid border-y border-hairline">
                  <th className="py-2.5 px-3 font-normal">工单 / 工序</th>
                  <th className="py-2.5 px-3 font-normal">分配机台</th>
                  <th className="py-2.5 px-3 font-normal">换模 / 加工</th>
                  <th className="py-2.5 px-3 font-normal">原计划完工</th>
                  <th className="py-2.5 px-3 font-normal">最新预计完工</th>
                  <th className="py-2.5 px-3 font-normal">命中规则 / 状态</th>
                  <th className="py-2.5 px-3 font-normal text-right">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline text-[13px]">
                {filteredTasks.map((t) => {
                  const st = execStatusMeta(t.execution_status);
                  return (
                    <tr
                      key={t.id}
                      onClick={() => setSelectedTask(t)}
                      className="h-[48px] cursor-pointer hover:bg-canvas-soft/60"
                    >
                      <td className="px-3 py-2">
                        <div className="font-medium text-ink tabular-nums">
                          {t.order_id} · #{t.seq} {t.op_name}
                        </div>
                        <div className="text-[12px] text-body-mid">{t.customer_name}</div>
                      </td>
                      <td className="px-3 py-2 text-body">
                        {t.machine_code} {t.machine_name.replace(t.machine_code, '').trim()}
                      </td>
                      <td className="px-3 py-2 text-body tabular-nums whitespace-nowrap">
                        {t.setup_minutes > 0 ? (
                          <span className="text-sunset mr-1.5">换模 {t.setup_minutes}m</span>
                        ) : null}
                        加工 {t.process_minutes}m
                      </td>
                      <td className="px-3 py-2 text-body tabular-nums whitespace-nowrap">
                        {shortDateTime(t.planned_finish)}
                      </td>
                      <td
                        className={`px-3 py-2 tabular-nums whitespace-nowrap ${
                          t.is_late || t.delay_minutes > 0
                            ? 'text-danger font-medium'
                            : 'text-ink'
                        }`}
                      >
                        {shortDateTime(t.predicted_finish)}
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex flex-wrap items-center gap-1">
                          <Badge variant={st.variant}>{st.label}</Badge>
                          {t.hit_rules.slice(0, 2).map((h, i) => (
                            <Badge key={`${h.rule_code}-${i}`} variant="navy">
                              {h.rule_code}
                            </Badge>
                          ))}
                        </div>
                      </td>
                      <td className="px-3 py-2 text-right whitespace-nowrap">
                        <RowAction
                          icon={<Eye className="w-3.5 h-3.5" strokeWidth={1.5} />}
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedTask(t);
                          }}
                        >
                          查看证据
                        </RowAction>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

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
