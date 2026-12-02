import React, { useEffect, useMemo, useState } from 'react';
import { CalendarRange, Download, Eye, LayoutGrid, ListChecks } from 'lucide-react';
import { api } from '../api/client';
import { GanttChart, type GanttZoom } from '../components/GanttChart';
import { RuleVerificationReceipt } from '../components/RuleVerificationReceipt';
import { TaskTraceDrawer } from '../components/TaskTraceDrawer';
import {
  Badge,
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
  shortDateTime,
} from '../utils/format';

interface PlanPageProps {
  initialSubTab?: PlanSubTab;
  embedded?: boolean;
  versions?: PlanVersion[];
  selectedVersionId?: string;
  onSelectVersionId?: (versionId: string) => void;
  requestedVersionId?: string | null;
  dataDirty?: boolean;
  dirtyReason?: string;
  currentStrategyMode?: string;
  scheduling?: boolean;
  onTriggerSchedule?: () => void;
  refreshTick: number;
  onClearRequestedVersion?: () => void;
  onNavigate: (tab: MainTabKey, subTab?: string) => void;
  onGoPendingConfirm?: () => void;
  onDataMutated: (msg: string) => Promise<void>;
}

const ZOOM_OPTIONS: { key: GanttZoom; label: string }[] = [
  { key: 'day', label: '日览' },
  { key: 'standard', label: '标准' },
  { key: 'detail', label: '细节' },
];

export const PlanPage: React.FC<PlanPageProps> = ({
  initialSubTab = 'gantt',
  embedded = false,
  versions: versionsProp,
  selectedVersionId: selectedVersionIdProp,
  onSelectVersionId,
  requestedVersionId,
  dataDirty = false,
  dirtyReason = '',
  currentStrategyMode,
  scheduling = false,
  onTriggerSchedule,
  refreshTick,
  onClearRequestedVersion,
  onNavigate,
  onGoPendingConfirm,
  onDataMutated,
}) => {
  const [subTab, setSubTab] = useState<PlanSubTab>(initialSubTab);
  const [internalVersions, setInternalVersions] = useState<PlanVersion[]>([]);
  const [internalVersionId, setInternalVersionId] = useState<string>('active');
  const [detail, setDetail] = useState<PlanDetailResponse | null>(null);
  const [ganttView, setGanttView] = useState<'machine' | 'order'>('machine');
  const [ganttZoom, setGanttZoom] = useState<GanttZoom>('standard');
  const [selectedTask, setSelectedTask] = useState<PlanTask | null>(null);

  const [filterOrder, setFilterOrder] = useState('');
  const [filterMachine, setFilterMachine] = useState('');
  const [publishing, setPublishing] = useState(false);

  const versions = versionsProp ?? internalVersions;
  const effectiveVersionId = selectedVersionIdProp ?? internalVersionId;

  const setVersionId = (vid: string) => {
    if (onSelectVersionId) {
      onSelectVersionId(vid);
    } else {
      setInternalVersionId(vid);
    }
  };

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  useEffect(() => {
    if (requestedVersionId && !onSelectVersionId) {
      setInternalVersionId(requestedVersionId);
      onClearRequestedVersion?.();
    }
  }, [requestedVersionId, onSelectVersionId, onClearRequestedVersion]);

  useEffect(() => {
    if (versionsProp !== undefined) return;
    api.getPlans().then((res) => {
      setInternalVersions(res.items || []);
    });
  }, [refreshTick, versionsProp]);

  useEffect(() => {
    api
      .getPlanDetail(effectiveVersionId)
      .then((res) => {
        setDetail(res);
      })
      .catch(() => {
        if (effectiveVersionId !== 'active') setVersionId('active');
      });
  }, [effectiveVersionId, refreshTick]);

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
      setVersionId(detail.version.version_id);
      await onDataMutated(`已采纳并正式发布排产版本 ${detail.version.version_id}`);
    } finally {
      setPublishing(false);
    }
  };

  const version = detail?.version;

  const heatCellStyle = (pct: number) => {
    if (pct >= 90) return 'bg-danger-soft text-danger border-danger/30';
    if (pct >= 80) return 'bg-sunset-soft text-sunset border-sunset/30';
    if (pct >= 60) return 'bg-[#A0C3EC]/30 text-primary border-[#A0C3EC]/50';
    return 'bg-primary-soft text-primary border-primary-soft';
  };

  return (
    <div className="space-y-4">
      {!embedded && (
        <PageHeader
          title="排产计划"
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
            version ? (
              <a
                href={api.planExportUrl(version.version_id)}
                className="inline-flex h-[38px] items-center gap-1.5 rounded-pill border border-hairline bg-canvas-card px-4 text-[14px] font-medium text-ink hover:bg-canvas-soft whitespace-nowrap transition-colors"
              >
                <Download className="w-4 h-4" strokeWidth={1.5} />
                导出排产 Excel
              </a>
            ) : undefined
          }
        />
      )}

      {/* 统一的计划快照 + 配置更新提醒 + 指标与规则状态条 */}
      {version && (
        <RuleVerificationReceipt
          version={version}
          versions={versions}
          onSelectVersion={setVersionId}
          dataDirty={dataDirty}
          dirtyReason={dirtyReason}
          currentStrategyMode={currentStrategyMode}
          scheduling={scheduling}
          publishing={publishing}
          onTriggerSchedule={onTriggerSchedule}
          onPublishDraft={handlePublish}
          onBackToActive={() => setVersionId('active')}
          onGoPendingConfirm={onGoPendingConfirm}
          onGoRulesConfig={() => onNavigate('rules', 'rules')}
        />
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
              <div className="flex flex-wrap items-center gap-3 text-[12px] text-body-mid">
                {/* 3-level time axis zoom switcher */}
                <div
                  role="group"
                  aria-label="甘特图时间轴缩放"
                  className="inline-flex h-[28px] items-center rounded-pill border border-hairline bg-canvas-soft p-0.5 text-[12px]"
                >
                  {ZOOM_OPTIONS.map((opt) => {
                    const active = ganttZoom === opt.key;
                    return (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() => setGanttZoom(opt.key)}
                        className={`inline-flex h-[22px] items-center rounded-pill px-2.5 font-medium transition-colors cursor-pointer ${
                          active
                            ? 'bg-canvas-card text-primary border border-hairline/80'
                            : 'text-body-mid hover:text-ink border border-transparent'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>

                <span className="h-4 w-px bg-hairline hidden md:inline-block" />

                {/* Clean flat legend */}
                <div className="flex flex-wrap items-center gap-3">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-4 rounded-[4px] bg-primary" />
                    正常加工
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-4 rounded-[4px] bg-primary-dark" />
                    已锁定
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-4 rounded-[4px] bg-sunset-soft border border-sunset" />
                    换模
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-4 rounded-[4px] bg-danger-soft border border-danger" />
                    逾期 / 异常
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="h-2.5 w-4 rounded-[4px] bg-canvas-mid" />
                    非班次 / 保养
                  </span>
                </div>
              </div>
            }
          />

          <GanttChart
            horizonStart={detail.horizon_start}
            machines={detail.machines}
            tasks={detail.tasks}
            viewMode={ganttView}
            zoom={ganttZoom}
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

          <div className="overflow-x-auto overflow-y-hidden">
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

          <div className="overflow-x-auto overflow-y-hidden">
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
                        <div className="text-[12px] text-body-mid">
                          {t.product_name} · {t.customer_name}
                        </div>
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
      />
    </div>
  );
};
