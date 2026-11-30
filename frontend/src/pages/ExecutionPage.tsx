import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardEdit,
  Clock,
  Lock,
  Play,
  RefreshCw,
  Wrench,
} from 'lucide-react';
import { api } from '../api/client';
import { Badge, Button, Modal, PageHeader, RowAction } from '../components/ui';
import type { ExecutionTasksResponse, PlanTask } from '../types/aps';
import {
  diffMinutes,
  execStatusMeta,
  formatQty,
  shortDateTime,
} from '../utils/format';

interface ExecutionPageProps {
  refreshTick: number;
  scheduling: boolean;
  onTriggerReschedule: () => void;
  onDataMutated: (msg: string) => Promise<void>;
}

export const ExecutionPage: React.FC<ExecutionPageProps> = ({
  refreshTick,
  scheduling,
  onTriggerReschedule,
  onDataMutated,
}) => {
  const [data, setData] = useState<ExecutionTasksResponse | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const [reportTask, setReportTask] = useState<PlanTask | null>(null);
  const [reportForm, setReportForm] = useState({
    event_type: 'report' as 'report' | 'delay',
    completed_qty: 0,
    delay_minutes: 0,
    note: '',
    operator: '车间班长·李师傅',
  });

  const loadData = async () => {
    const res = await api.getExecutionTasks();
    setData(res);
  };

  useEffect(() => {
    loadData();
  }, [refreshTick]);

  const handleSimulateDelay = async () => {
    setBusyKey('sim-delay');
    try {
      const res = await api.postMesEvent({
        event_type: 'delay',
        delay_minutes: 60,
        note: 'MES 回传：冷镦/切边模具微调耗时超预期 +60 分钟',
        operator: 'MES 终端自动回传',
      });
      await onDataMutated(res.summary || '已模拟 MES 回传工序延期 60 分钟');
    } finally {
      setBusyKey(null);
    }
  };

  const handleSimulateMachineDown = async () => {
    setBusyKey('sim-down');
    try {
      const res = await api.postMesEvent({
        event_type: 'machine_down',
        machine_code: 'H3',
        note: 'MES 回传：H3 高速冷镦机主轴温升报警停机检修',
        operator: 'MES 终端自动回传',
      });
      await onDataMutated(res.summary || '已模拟 H3 机台故障中断');
    } finally {
      setBusyKey(null);
    }
  };

  const handleRecoverMachine = async (machineCode: string) => {
    setBusyKey(`rec-${machineCode}`);
    try {
      const res = await api.postMesEvent({
        event_type: 'machine_recover',
        machine_code: machineCode,
        note: '检修完成，恢复正常运行',
      });
      await onDataMutated(res.summary || `机台 ${machineCode} 已恢复运行`);
    } finally {
      setBusyKey(null);
    }
  };

  const handleQuickTaskEvent = async (task: PlanTask, eventType: 'start' | 'complete') => {
    setBusyKey(`${eventType}-${task.id}`);
    try {
      const res = await api.postMesEvent({
        event_type: eventType,
        task_id: task.id,
        completed_qty: eventType === 'complete' ? task.target_qty : task.completed_qty,
      });
      await onDataMutated(res.summary || '报工状态已更新');
    } finally {
      setBusyKey(null);
    }
  };

  const openReportModal = (task: PlanTask) => {
    setReportTask(task);
    setReportForm({
      event_type: 'report',
      completed_qty: task.completed_qty || Math.round(task.target_qty * 0.5),
      delay_minutes: 30,
      note: '现场进度报工',
      operator: '车间班长·李师傅',
    });
  };

  const handleSubmitReport = async () => {
    if (!reportTask) return;
    setBusyKey(`modal-${reportTask.id}`);
    try {
      const res = await api.postMesEvent({
        event_type: reportForm.event_type,
        task_id: reportTask.id,
        completed_qty: Number(reportForm.completed_qty),
        delay_minutes:
          reportForm.event_type === 'delay' ? Number(reportForm.delay_minutes) || 30 : 0,
        note: reportForm.note,
        operator: reportForm.operator,
      });
      setReportTask(null);
      await onDataMutated(res.summary || '报工提交成功');
    } finally {
      setBusyKey(null);
    }
  };

  const machines = data?.machines || [];
  const tasks = data?.tasks || [];
  const hasDeviation = Boolean(data?.has_deviation);

  return (
    <div className="space-y-4">
      <PageHeader
        title="生产执行"
        subtitle="监控已下发车间任务报工进度、模拟 MES 异常回传并保护已开工锁定任务"
        actions={
          <>
            <Button
              variant="outline"
              loading={busyKey === 'sim-delay'}
              onClick={handleSimulateDelay}
            >
              <Clock className="w-3.5 h-3.5" strokeWidth={1.5} />
              模拟工序延期 60m
            </Button>
            <Button
              variant="danger-outline"
              loading={busyKey === 'sim-down'}
              onClick={handleSimulateMachineDown}
            >
              <Wrench className="w-3.5 h-3.5" strokeWidth={1.5} />
              模拟 H3 机台故障中断
            </Button>
            <Button variant="primary" loading={scheduling} onClick={onTriggerReschedule}>
              <RefreshCw className="w-3.5 h-3.5" strokeWidth={1.5} />
              {hasDeviation ? '一键动态重排' : '动态重排'}
            </Button>
          </>
        }
      />

      {/* Deviation Alert Banner (read-only notice; primary action sits cleanly in PageHeader) */}
      {hasDeviation && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-danger/40 bg-danger-soft px-4 py-3.5">
          <div className="flex items-start gap-2.5 text-[13px]">
            <AlertTriangle className="w-4 h-4 text-danger shrink-0 mt-0.5" strokeWidth={1.5} />
            <div>
              <div className="font-medium text-danger">
                检测到车间执行偏差（工序延期或机台故障中断）
              </div>
              <div className="text-body mt-0.5">
                已开工工序已自动冻结锁定不挪机，请点击右上角「一键动态重排」自动为受影响未开工工序重排并刷新预计交期。
              </div>
            </div>
          </div>
          <Badge variant="danger">待动态重排</Badge>
        </div>
      )}

      {/* Machine Status Bar */}
      <section className="content-module py-4 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-[15px] font-medium text-ink">机台实时运行状态</h2>
          <span className="text-[12px] text-body-mid tabular-nums">
            正常 {machines.filter((m) => m.status !== 'down').length} / {machines.length} 台
          </span>
        </div>
        <div className="flex flex-wrap gap-2">
          {machines.map((m) => {
            const isDown = m.status === 'down';
            return (
              <div
                key={m.code}
                className={`inline-flex items-center gap-2 rounded-pill border px-3 py-1.5 text-[13px] ${
                  isDown
                    ? 'border-danger bg-danger-soft text-danger'
                    : 'border-hairline bg-canvas-soft text-ink'
                }`}
              >
                <span
                  className={`h-2 w-2 rounded-full ${isDown ? 'bg-danger' : 'bg-success'}`}
                />
                <span className="font-medium tabular-nums">{m.code}</span>
                <span className="text-[12px] text-body-mid">
                  {m.name.replace(m.code, '').trim()}
                </span>
                {isDown && (
                  <button
                    type="button"
                    disabled={busyKey === `rec-${m.code}`}
                    onClick={() => handleRecoverMachine(m.code)}
                    className="ml-1 rounded-pill bg-canvas-card border border-danger/40 px-2 py-0.5 text-[11px] font-medium text-danger hover:bg-danger hover:text-white transition-colors"
                  >
                    恢复运行
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Dispatched Tasks Table */}
      <section className="content-module space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-[16px] font-medium text-ink">已下发车间任务监控</h2>
          <span className="text-[12px] text-body-mid tabular-nums">
            当前版本：{data?.active_version?.version_id || '—'} · 展示 {tasks.length} 道任务
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left">
            <thead>
              <tr className="bg-canvas-soft text-[12px] text-body-mid border-y border-hairline">
                <th className="py-2.5 px-2.5 font-normal whitespace-nowrap">工单 / 工序</th>
                <th className="py-2.5 px-2.5 font-normal whitespace-nowrap">机台</th>
                <th className="py-2.5 px-2.5 font-normal whitespace-nowrap">报工进度</th>
                <th className="py-2.5 px-2.5 font-normal whitespace-nowrap">原计划完工</th>
                <th className="py-2.5 px-2.5 font-normal whitespace-nowrap">最新预计完工</th>
                <th className="py-2.5 px-2.5 font-normal whitespace-nowrap">状态</th>
                <th className="py-2.5 px-2.5 font-normal text-right whitespace-nowrap">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-hairline text-[13px]">
              {tasks.map((t) => {
                const st = execStatusMeta(t.execution_status);
                const delayDelta = diffMinutes(t.predicted_finish, t.planned_finish);
                const isDone = t.execution_status === 'completed';
                return (
                  <tr
                    key={t.id}
                    className={`h-[52px] transition-colors ${
                      t.execution_status === 'delayed' || t.execution_status === 'interrupted'
                        ? 'bg-danger-soft/40'
                        : 'hover:bg-canvas-soft/60'
                    }`}
                  >
                    <td className="px-2.5 py-2 whitespace-nowrap">
                      <div className="flex items-center gap-1.5 font-medium text-ink tabular-nums">
                        {t.is_locked && (
                          <Lock className="w-3.5 h-3.5 text-primary shrink-0" strokeWidth={1.5} />
                        )}
                        <span>
                          {t.order_id} · #{t.seq} {t.op_name}
                        </span>
                      </div>
                      <div className="text-[12px] text-body-mid truncate max-w-[200px]">
                        {t.customer_name} · {t.product_name}
                      </div>
                    </td>

                    <td className="px-2.5 py-2 text-body whitespace-nowrap">
                      <span className="font-medium text-ink tabular-nums">{t.machine_code}</span>
                      <span className="ml-1 text-[12px] text-body-mid">
                        {t.machine_group}
                      </span>
                    </td>

                    <td className="px-2.5 py-2 tabular-nums whitespace-nowrap text-[12px]">
                      <div className="text-ink">
                        {formatQty(t.completed_qty)} / {formatQty(t.target_qty)}
                      </div>
                      <div className="mt-1 h-1.5 w-16 rounded-pill bg-canvas-mid overflow-hidden">
                        <div
                          className={`h-full rounded-pill ${
                            isDone ? 'bg-success' : 'bg-primary'
                          }`}
                          style={{
                            width: `${Math.min(
                              100,
                              Math.round((t.completed_qty / Math.max(1, t.target_qty)) * 100)
                            )}%`,
                          }}
                        />
                      </div>
                    </td>

                    <td className="px-2.5 py-2 text-body-mid tabular-nums whitespace-nowrap text-[12px]">
                      {shortDateTime(t.planned_finish)}
                    </td>

                    <td className="px-2.5 py-2 tabular-nums whitespace-nowrap text-[12px]">
                      <span
                        className={
                          delayDelta > 0 || t.is_late
                            ? 'text-danger font-medium'
                            : 'text-ink'
                        }
                      >
                        {shortDateTime(t.predicted_finish)}
                      </span>
                      {delayDelta > 0 && (
                        <span className="ml-1 rounded-pill bg-danger-soft px-1.5 py-0.5 text-[11px] text-danger">
                          +{delayDelta}m
                        </span>
                      )}
                    </td>

                    <td className="px-2.5 py-2 whitespace-nowrap">
                      <div className="flex items-center gap-1">
                        <Badge variant={st.variant}>{st.label}</Badge>
                        {t.is_locked && <Badge variant="navy">锁定</Badge>}
                      </div>
                      {t.exception_note && (
                        <div className="mt-0.5 text-[11px] text-danger truncate max-w-[140px]" title={t.exception_note}>
                          {t.exception_note}
                        </div>
                      )}
                    </td>

                    <td className="px-2 py-2 text-right whitespace-nowrap">
                      <div className="inline-flex items-center justify-end gap-0.5">
                        {!isDone && t.execution_status !== 'in_progress' && (
                          <RowAction
                            icon={<Play className="w-3.5 h-3.5" strokeWidth={1.5} />}
                            loading={busyKey === `start-${t.id}`}
                            onClick={() => handleQuickTaskEvent(t, 'start')}
                          >
                            开工
                          </RowAction>
                        )}
                        {!isDone && (
                          <RowAction
                            icon={<ClipboardEdit className="w-3.5 h-3.5" strokeWidth={1.5} />}
                            onClick={() => openReportModal(t)}
                          >
                            报工
                          </RowAction>
                        )}
                        {!isDone && (
                          <RowAction
                            icon={<CheckCircle2 className="w-3.5 h-3.5" strokeWidth={1.5} />}
                            loading={busyKey === `complete-${t.id}`}
                            onClick={() => handleQuickTaskEvent(t, 'complete')}
                          >
                            完工
                          </RowAction>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Report / Exception Modal */}
      <Modal
        open={Boolean(reportTask)}
        title={`车间报工 / 异常上报 · ${reportTask?.order_id || ''} ${reportTask?.op_name || ''}`}
        subtitle={`机台 ${reportTask?.machine_code || ''} · 报工后将自动锁定该任务并更新最新预计交期`}
        onClose={() => setReportTask(null)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setReportTask(null)}>
              取消
            </Button>
            <Button
              variant="primary"
              loading={busyKey === `modal-${reportTask?.id}`}
              onClick={handleSubmitReport}
            >
              提交报工
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-[13px]">
          <div className="flex gap-2">
            {(
              [
                { key: 'report', label: '常规进度报工' },
                { key: 'delay', label: '异常延期上报' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => setReportForm({ ...reportForm, event_type: opt.key })}
                className={`flex-1 rounded-sm border px-3 py-2 font-medium transition-colors ${
                  reportForm.event_type === opt.key
                    ? 'border-primary bg-primary-soft text-primary'
                    : 'border-hairline bg-canvas-card text-body hover:bg-canvas-soft'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-body-mid">已完成数量（件）</span>
              <input
                type="number"
                value={reportForm.completed_qty}
                onChange={(e) =>
                  setReportForm({ ...reportForm, completed_qty: Number(e.target.value) })
                }
                className="aps-input mt-1 w-full tabular-nums"
              />
            </label>
            {reportForm.event_type === 'delay' && (
              <label className="block">
                <span className="text-body-mid">预计延期时长（分钟）</span>
                <input
                  type="number"
                  min={10}
                  step={10}
                  value={reportForm.delay_minutes}
                  onChange={(e) =>
                    setReportForm({ ...reportForm, delay_minutes: Number(e.target.value) })
                  }
                  className="aps-input mt-1 w-full tabular-nums"
                />
              </label>
            )}
          </div>

          <label className="block">
            <span className="text-body-mid">报工人</span>
            <input
              value={reportForm.operator}
              onChange={(e) => setReportForm({ ...reportForm, operator: e.target.value })}
              className="aps-input mt-1 w-full"
            />
          </label>

          <label className="block">
            <span className="text-body-mid">现场说明</span>
            <textarea
              rows={2}
              value={reportForm.note}
              onChange={(e) => setReportForm({ ...reportForm, note: e.target.value })}
              className="aps-input mt-1 w-full"
            />
          </label>
        </div>
      </Modal>
    </div>
  );
};
