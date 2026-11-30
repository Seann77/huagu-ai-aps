import React from 'react';
import { AlertTriangle, Clock, Lock, ShieldCheck, Wrench } from 'lucide-react';
import type { PlanTask } from '../types/aps';
import {
  diffMinutes,
  execStatusMeta,
  formatMinutes,
  formatQty,
  ruleCategoryMeta,
  shortDateTime,
} from '../utils/format';
import { Badge, Button, Drawer } from './ui';

interface TaskTraceDrawerProps {
  task: PlanTask | null;
  onClose: () => void;
  onGoExecution?: () => void;
}

export const TaskTraceDrawer: React.FC<TaskTraceDrawerProps> = ({
  task,
  onClose,
  onGoExecution,
}) => {
  if (!task) return null;

  const execMeta = execStatusMeta(task.execution_status);
  const deltaPred = diffMinutes(task.predicted_finish, task.planned_finish);

  return (
    <Drawer
      open={Boolean(task)}
      title={`${task.order_id} · ${task.op_name}`}
      subtitle={`工序 #${task.seq} · ${task.machine_code} ${task.machine_name}`}
      onClose={onClose}
      footer={
        <>
          {onGoExecution && (
            <Button variant="outline" size="sm" onClick={onGoExecution}>
              前往生产执行
            </Button>
          )}
          <Button variant="secondary" size="sm" onClick={onClose}>
            关闭
          </Button>
        </>
      }
    >
      {/* 状态标签摘要 */}
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={execMeta.variant}>{execMeta.label}</Badge>
        {task.is_locked && (
          <Badge variant="navy">
            <Lock className="w-3 h-3" strokeWidth={1.5} />
            已开工锁定保护
          </Badge>
        )}
        {task.is_late && (
          <Badge variant="danger">
            <AlertTriangle className="w-3 h-3" strokeWidth={1.5} />
            逾期 {formatMinutes(task.tardiness_minutes)}
          </Badge>
        )}
        {task.is_urgent && <Badge variant="sunset">加急单</Badge>}
        {task.is_non_standard && <Badge variant="warning">非标件</Badge>}
      </div>

      {/* 工单与产品基础信息 */}
      <div className="sub-surface space-y-2 text-[13px]">
        <div className="flex justify-between gap-2">
          <span className="text-body-mid">客户 / 等级</span>
          <span className="text-ink font-medium">
            {task.customer_name}（{task.customer_level}）
          </span>
        </div>
        <div className="flex justify-between gap-2">
          <span className="text-body-mid">产品名称</span>
          <span className="text-ink text-right">{task.product_name}</span>
        </div>
        <div className="flex justify-between gap-2">
          <span className="text-body-mid">模具族 / 数量</span>
          <span className="text-ink tabular-nums">
            {task.mold_family || '—'} · {formatQty(task.target_qty)} 件
          </span>
        </div>
        {task.tags && task.tags.length > 0 && (
          <div className="flex items-start justify-between gap-2 pt-1">
            <span className="text-body-mid shrink-0">特征标签</span>
            <div className="flex flex-wrap justify-end gap-1">
              {task.tags.map((t) => (
                <Badge key={t} variant="navy">
                  {t}
                </Badge>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* 时间口径清晰隔离区 */}
      <div className="space-y-2.5">
        <div className="flex items-center gap-1.5 text-[14px] font-medium text-ink">
          <Clock className="w-4 h-4 text-primary" strokeWidth={1.5} />
          排程与交期口径
        </div>
        <div className="rounded-sm border border-hairline divide-y divide-hairline text-[13px]">
          <div className="flex justify-between px-3.5 py-2.5">
            <span className="text-body-mid">加工起止</span>
            <span className="text-ink tabular-nums">
              {shortDateTime(task.process_start)} – {shortDateTime(task.process_end)}（
              {task.process_minutes}m）
            </span>
          </div>
          <div className="flex justify-between px-3.5 py-2.5">
            <span className="text-body-mid">约定交期</span>
            <span className="text-ink tabular-nums">{shortDateTime(task.due_date)}</span>
          </div>
          <div className="flex justify-between px-3.5 py-2.5">
            <span className="text-body-mid">原计划完工</span>
            <span className="text-ink tabular-nums">{shortDateTime(task.planned_finish)}</span>
          </div>
          <div className="flex justify-between px-3.5 py-2.5">
            <span className="text-body-mid">报工后最新预计完工</span>
            <span
              className={`tabular-nums font-medium ${
                deltaPred > 0 || task.is_late ? 'text-danger' : 'text-success'
              }`}
            >
              {shortDateTime(task.predicted_finish)}
              {deltaPred > 0 && ` (+${deltaPred}m)`}
            </span>
          </div>
        </div>
      </div>

      {/* 换模准备来源 */}
      <div className="space-y-2">
        <div className="flex items-center gap-1.5 text-[14px] font-medium text-ink">
          <Wrench className="w-4 h-4 text-sunset" strokeWidth={1.5} />
          换模 / 换型来源
        </div>
        {task.setup_minutes > 0 ? (
          <div className="rounded-sm border border-sunset/40 bg-sunset-soft px-3.5 py-2.5 text-[13px] text-ink space-y-1">
            <div className="flex items-center justify-between">
              <span className="font-medium text-sunset tabular-nums">
                换型准备耗时 {task.setup_minutes} 分钟
              </span>
              <span className="text-[12px] text-body-mid tabular-nums">
                {shortDateTime(task.setup_start)}–{shortDateTime(task.setup_end)}
              </span>
            </div>
            <div className="text-[12px] text-body">
              模具切换：{task.setup_from_family || '前序模具'} → {task.setup_to_family}
            </div>
          </div>
        ) : (
          <div className="rounded-sm border border-hairline bg-canvas-soft px-3.5 py-2.5 text-[13px] text-body-mid">
            无需换模（同模具连排或机台首单加工）
          </div>
        )}
      </div>

      {/* 异常说明 */}
      {task.exception_note && (
        <div className="rounded-sm border border-danger/40 bg-danger-soft px-3.5 py-2.5 text-[13px] text-danger">
          <div className="font-medium">执行异常记录</div>
          <div className="mt-1 text-body">{task.exception_note}</div>
        </div>
      )}

      {/* 白盒规则命中证据清单 */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-[14px] font-medium text-ink">
            <ShieldCheck className="w-4 h-4 text-primary" strokeWidth={1.5} />
            本次命中规则证据
          </div>
          <span className="text-[12px] text-body-mid tabular-nums">
            共 {task.hit_rules?.length || 0} 条
          </span>
        </div>

        {task.hit_rules && task.hit_rules.length > 0 ? (
          <div className="space-y-2">
            {task.hit_rules.map((hit, idx) => {
              const cat = ruleCategoryMeta(hit.category);
              return (
                <div
                  key={`${hit.rule_code}-${idx}`}
                  className="rounded-sm border border-hairline bg-canvas-card p-3 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[13px] font-medium text-ink tabular-nums">
                      {hit.rule_code} · {hit.rule_name}
                    </span>
                    <Badge variant={cat.variant}>{cat.label}</Badge>
                  </div>
                  <p className="text-[12px] leading-5 text-body">{hit.effect}</p>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="rounded-sm border border-hairline bg-canvas-soft px-3.5 py-3 text-[13px] text-body-mid">
            本道工序按 Layer 1 标准工艺路线与排产策略自动分配，未触发特殊约束规则。
          </div>
        )}
      </div>
    </Drawer>
  );
};
