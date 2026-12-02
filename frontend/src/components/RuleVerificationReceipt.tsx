import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  RefreshCw,
} from 'lucide-react';
import type { PlanVersion } from '../types/aps';
import {
  formatMinutes,
  formatPlanVersionOption,
  ruleCategoryMeta,
  strategyModeLabel,
} from '../utils/format';
import { Badge } from './ui';

interface RuleVerificationReceiptProps {
  version: PlanVersion;
  versions?: PlanVersion[];
  onSelectVersion?: (versionId: string) => void;
  dataDirty?: boolean;
  dirtyReason?: string;
  currentStrategyMode?: string;
  scheduling?: boolean;
  publishing?: boolean;
  onTriggerSchedule?: () => void;
  onPublishDraft?: () => void;
  onBackToActive?: () => void;
  onGoPendingConfirm?: () => void;
  onGoRulesConfig?: () => void;
}

function summarizeDirtyReason(
  rawReason: string | undefined,
  strategyChanged: boolean,
  currentStrategyMode?: string
): string {
  const raw = (rawReason || '').trim();
  if (strategyChanged && currentStrategyMode) {
    return `策略已改为「${strategyModeLabel(currentStrategyMode)}」`;
  }
  if (!raw) return '工单或配置已变更';

  const mNewOrder = raw.match(/新增工单\s*([A-Z0-9-]+)/);
  if (mNewOrder) return `新增工单 ${mNewOrder[1]}`;

  const mOrderUpd = raw.match(/工单\s*([A-Z0-9-]+)\s*信息已更新/);
  if (mOrderUpd) return `工单 ${mOrderUpd[1]} 已更新`;

  const mOrderDel = raw.match(/工单\s*([A-Z0-9-]+)\s*已删除/);
  if (mOrderDel) return `工单 ${mOrderDel[1]} 已删除`;

  const mOrderConfirm = raw.match(/工单\s*([A-Z0-9-]+).*确认放行/);
  if (mOrderConfirm) return `工单 ${mOrderConfirm[1]} 已放行`;

  const mExcel = raw.match(/Excel\s*已导入\s*(\d+)\s*条/);
  if (mExcel) return `已导入 ${mExcel[1]} 条数据`;

  if (raw.includes('已开启「非标规则库」')) return '已开启非标规则库';
  if (raw.includes('已关闭「非标规则库」')) return '已关闭非标规则库';

  const mNewRule = raw.match(/新增非标规则\s*([A-Z0-9-]+)/);
  if (mNewRule) return `新增规则 ${mNewRule[1]}`;

  const mUpdRule = raw.match(/规则\s*([A-Z0-9-]+).*已更新/);
  if (mUpdRule) return `规则 ${mUpdRule[1]} 已更新`;

  const mDelRule = raw.match(/非标规则\s*([A-Z0-9-]+).*已删除/);
  if (mDelRule) return `规则 ${mDelRule[1]} 已删除`;

  if (raw.includes('排产策略') || raw.includes('通用约束')) return '排产策略已更新';
  if (raw.includes('工厂基础数据')) return '基础数据已更新';

  const cleaned = raw
    .replace(/[，,]\s*(建议|可前往|前往|当前).*$/, '')
    .replace(/（[^）]*）/g, '')
    .trim();
  return cleaned.length > 18 ? `${cleaned.slice(0, 18)}…` : cleaned || '工单或配置已变更';
}

export const RuleVerificationReceipt: React.FC<RuleVerificationReceiptProps> = ({
  version,
  versions,
  onSelectVersion,
  dataDirty = false,
  dirtyReason = '',
  currentStrategyMode,
  scheduling = false,
  publishing = false,
  onTriggerSchedule,
  onPublishDraft,
  onBackToActive,
  onGoPendingConfirm,
  onGoRulesConfig,
}) => {
  const [expanded, setExpanded] = useState(false);

  const kpi = version.summary_kpi;
  const ruleHits = version.rule_hits_summary || [];
  const blockedOrders = version.blocked_orders || [];

  const enabledRules =
    kpi.enabled_rules_count ?? (version.rules_enabled ? ruleHits.length : 0);
  const checkedRules = kpi.checked_rules_count ?? enabledRules;
  const missedRules = kpi.missed_rules_count ?? 0;
  const totalHitCount = ruleHits.reduce((acc, item) => acc + item.count, 0);
  const hasRulesActive = version.rules_enabled && enabledRules > 0;

  const isDraft = !version.is_published;
  const strategyChanged = Boolean(
    currentStrategyMode && currentStrategyMode !== version.strategy_mode
  );
  const needsAttention = isDraft || dataDirty;
  const shortDirtyText = summarizeDirtyReason(
    dirtyReason,
    strategyChanged,
    currentStrategyMode
  );

  return (
    <div
      className={`content-module py-2.5 px-4 space-y-3 border transition-colors ${
        needsAttention
          ? 'border-warning/45'
          : hasRulesActive
          ? 'border-success/35'
          : 'border-hairline'
      }`}
    >
      {/* Unified Compact Single-Row Bar */}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        {/* Left: Snapshot Picker + Concrete Update / Draft Notice */}
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <div className="inline-flex items-center gap-1.5">
            <span className="text-[12px] text-body-mid shrink-0">快照</span>
            {versions && versions.length > 0 && onSelectVersion ? (
              <select
                value={version.version_id}
                onChange={(e) => onSelectVersion(e.target.value)}
                className="h-[32px] rounded-sm border border-hairline bg-canvas-soft px-2.5 text-[13px] font-medium text-ink outline-none focus:border-primary transition-colors tabular-nums cursor-pointer"
                aria-label="选择排产计划快照版本"
              >
                {versions.map((v) => (
                  <option key={v.version_id} value={v.version_id}>
                    {formatPlanVersionOption(v)}
                  </option>
                ))}
              </select>
            ) : (
              <span className="inline-flex h-[32px] items-center rounded-sm border border-hairline bg-canvas-soft px-2.5 text-[13px] font-medium text-ink tabular-nums">
                {formatPlanVersionOption(version)}
              </span>
            )}
          </div>

          {isDraft ? (
            <div className="inline-flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded-pill bg-warning-soft px-2.5 py-1 text-[12px] font-medium text-warning">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" strokeWidth={1.6} />
                试算未发布
              </span>
              {onBackToActive && (
                <button
                  type="button"
                  onClick={onBackToActive}
                  className="text-[12px] text-body-mid hover:text-ink transition-colors cursor-pointer"
                >
                  返回生效版
                </button>
              )}
              {onPublishDraft && (
                <button
                  type="button"
                  disabled={publishing}
                  onClick={onPublishDraft}
                  className="inline-flex items-center gap-1 rounded-pill bg-primary px-2.5 py-1 text-[12px] font-medium text-white hover:bg-primary-dark disabled:opacity-50 transition-colors cursor-pointer"
                >
                  {publishing ? '发布中...' : '采纳发布'}
                </button>
              )}
            </div>
          ) : dataDirty ? (
            <div className="inline-flex flex-wrap items-center gap-1.5">
              <span
                title={dirtyReason || '工单、基础数据或规则配置已变更，当前展示的是旧快照'}
                className="inline-flex items-center gap-1 rounded-pill bg-warning-soft px-2.5 py-1 text-[12px] text-warning tabular-nums"
              >
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" strokeWidth={1.6} />
                <span>{shortDirtyText} · 旧快照</span>
              </span>
              {onTriggerSchedule && (
                <button
                  type="button"
                  disabled={scheduling}
                  onClick={onTriggerSchedule}
                  className="inline-flex items-center gap-1 rounded-pill border border-warning/45 bg-canvas-card px-2.5 py-1 text-[12px] font-medium text-warning hover:bg-warning-soft disabled:opacity-50 transition-colors cursor-pointer"
                >
                  <RefreshCw
                    className={`w-3 h-3 ${scheduling ? 'animate-spin' : ''}`}
                    strokeWidth={1.7}
                  />
                  {scheduling ? '重排中...' : '立即重排'}
                </button>
              )}
            </div>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-[12px] text-success">
              <span className="h-1.5 w-1.5 rounded-full bg-success" />
              最新生效
            </span>
          )}
        </div>

        {/* Right: Compact KPIs + Simple Non-Standard Rules On/Off Pill */}
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <div className="hidden lg:flex items-center gap-3 text-[12px] text-body-mid tabular-nums">
            <span>
              准交率 <strong className="font-medium text-ink">{kpi.on_time_rate}%</strong>
            </span>
            <span>
              利用率 <strong className="font-medium text-ink">{kpi.avg_utilization}%</strong>
            </span>
            <span>
              换模{' '}
              <strong className="font-medium text-ink">
                {formatMinutes(kpi.total_changeover_min)}
              </strong>
            </span>
          </div>

          <span className="hidden lg:inline-block h-3.5 w-px bg-hairline" />

          {hasRulesActive ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                title={`已校验 ${checkedRules}/${enabledRules} 条非标规则，遗漏 ${missedRules} 条，命中 ${totalHitCount} 次`}
                className="inline-flex items-center gap-1.5 rounded-pill bg-success-soft px-2.5 py-1 text-[12px] font-medium text-success tabular-nums"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-success shrink-0" />
                非标规则库：已开启（{enabledRules}条）
              </span>

              {blockedOrders.length > 0 && onGoPendingConfirm && (
                <button
                  type="button"
                  onClick={onGoPendingConfirm}
                  className="inline-flex items-center gap-1 rounded-pill bg-warning-soft px-2.5 py-1 text-[12px] font-medium text-warning hover:brightness-95 transition-all cursor-pointer tabular-nums"
                >
                  待确认 {blockedOrders.length} 单
                  <ArrowRight className="w-3 h-3" strokeWidth={1.6} />
                </button>
              )}

              {(ruleHits.length > 0 || blockedOrders.length > 0) && (
                <button
                  type="button"
                  onClick={() => setExpanded((v) => !v)}
                  className="inline-flex items-center gap-0.5 rounded-pill border border-hairline bg-canvas-soft px-2 py-1 text-[12px] font-medium text-ink hover:bg-canvas-mid transition-colors cursor-pointer"
                >
                  {expanded ? '收起' : '明细'}
                  {expanded ? (
                    <ChevronUp className="w-3.5 h-3.5" strokeWidth={1.5} />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" strokeWidth={1.5} />
                  )}
                </button>
              )}
            </div>
          ) : (
            <button
              type="button"
              onClick={onGoRulesConfig}
              title="点击前往规则与配置开启或新增非标规则"
              className="inline-flex items-center gap-1.5 rounded-pill bg-canvas-mid px-2.5 py-1 text-[12px] text-body-mid hover:text-ink hover:bg-hairline/70 transition-colors cursor-pointer"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-mute shrink-0" />
              非标规则库：未开启
            </button>
          )}
        </div>
      </div>

      {/* Expandable White-box Audit List */}
      {expanded && (
        <div className="pt-3 border-t border-hairline grid grid-cols-1 lg:grid-cols-2 gap-3 text-[12px]">
          {ruleHits.map((hit) => {
            const cat = ruleCategoryMeta(hit.category);
            return (
              <div
                key={hit.rule_code}
                className="rounded-sm border border-hairline bg-canvas-soft px-3.5 py-2.5 space-y-1"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-medium text-primary tabular-nums">
                      {hit.rule_code}
                    </span>
                    <span className="font-medium text-ink truncate">
                      {hit.rule_name}
                    </span>
                    <Badge variant={cat.variant}>{cat.label}</Badge>
                  </div>
                  <span className="shrink-0 font-medium text-ink tabular-nums">
                    命中 {hit.count} 次
                  </span>
                </div>
                {hit.samples && hit.samples.length > 0 && (
                  <div className="text-body-mid leading-5">
                    {hit.samples.slice(0, 2).join('；')}
                  </div>
                )}
              </div>
            );
          })}

          {blockedOrders.length > 0 && (
            <div className="rounded-sm border border-warning/40 bg-warning-soft/60 px-3.5 py-2.5 space-y-1 lg:col-span-2">
              <div className="font-medium text-warning">
                本次门禁拦截待确认工单（{blockedOrders.length} 单）
              </div>
              <div className="space-y-0.5 text-body">
                {blockedOrders.map((b) => (
                  <div key={b.order_id}>
                    <span className="font-medium text-ink tabular-nums">
                      {b.order_id}
                    </span>
                    （{b.customer_name} · {b.product_name}）：
                    {b.reasons.map((r) => `[${r.rule_code}] ${r.reason}`).join('；')}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
