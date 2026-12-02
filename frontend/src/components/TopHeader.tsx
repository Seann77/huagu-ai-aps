import React from 'react';
import {
  CalendarRange,
  GitCompare,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  type LucideIcon,
} from 'lucide-react';
import type { MainTabKey, PlanVersion } from '../types/aps';
import { Button } from './ui';

export interface NavDefinition {
  key: MainTabKey;
  label: string;
  icon: LucideIcon;
}

export const NAV_ITEMS: NavDefinition[] = [
  { key: 'rules', label: '规则与配置', icon: SlidersHorizontal },
  { key: 'schedule', label: '工单与排产', icon: CalendarRange },
  { key: 'simulation', label: '插单与模拟', icon: GitCompare },
];

interface TopHeaderProps {
  activeTab: MainTabKey;
  activeVersion: PlanVersion | null;
  rulesGlobalEnabled: boolean;
  pendingConfirmCount: number;
  resetting: boolean;
  onSelectTab: (tab: MainTabKey, subTab?: string) => void;
  onResetDemo: () => void;
}

export const TopHeader: React.FC<TopHeaderProps> = ({
  activeTab,
  activeVersion,
  rulesGlobalEnabled,
  pendingConfirmCount,
  resetting,
  onSelectTab,
  onResetDemo,
}) => {
  return (
    <header className="h-[56px] w-full shrink-0 bg-canvas-card border-b border-hairline px-5 flex items-center justify-between gap-4 select-none">
      {/* Left: Brand */}
      <div className="flex items-center gap-3 shrink-0">
        <button
          type="button"
          onClick={() => onSelectTab('rules')}
          className="flex items-center gap-2.5 text-left cursor-pointer"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-sm bg-brand-navy text-white text-[13px] font-medium tracking-tight">
            华固
          </span>
          <span className="text-[15px] font-medium text-ink tracking-tight">
            华固 AI 智能排产
          </span>
        </button>
      </div>

      {/* Center: 3 Core Module Pill Tabs */}
      <nav className="flex-1 flex items-center gap-2 overflow-hidden py-1 min-w-0">
        {NAV_ITEMS.map((def) => {
          const Icon = def.icon;
          const isActive = activeTab === def.key;
          return (
            <button
              key={def.key}
              type="button"
              onClick={() => onSelectTab(def.key)}
              className={`inline-flex items-center gap-1.5 h-[34px] px-4 rounded-pill text-[14px] font-medium transition-colors shrink-0 cursor-pointer ${
                isActive
                  ? 'bg-primary-soft text-primary'
                  : 'bg-transparent text-body hover:bg-canvas-soft hover:text-ink'
              }`}
            >
              <Icon className="w-3.5 h-3.5" strokeWidth={1.5} />
              <span>{def.label}</span>
              {def.key === 'schedule' && pendingConfirmCount > 0 && (
                <span className="ml-0.5 inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-pill bg-warning-soft px-1.5 text-[11px] text-warning tabular-nums">
                  {pendingConfirmCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Right: Active version badge + Reset Demo */}
      <div className="flex items-center gap-2.5 shrink-0">
        <button
          type="button"
          onClick={() => onSelectTab('schedule', 'gantt')}
          className="inline-flex items-center gap-2 rounded-pill border border-hairline bg-canvas-soft px-3 py-1.5 text-[12px] text-body hover:border-primary/40 transition-colors cursor-pointer"
          title="查看当前生效排产版本"
        >
          <span className="h-2 w-2 rounded-full bg-success" />
          <span className="text-ink font-medium tabular-nums">
            {activeVersion?.version_id || 'V1.0'}
          </span>
          <span className="text-hairline">|</span>
          <span
            className={`inline-flex items-center gap-1 ${
              rulesGlobalEnabled ? 'text-primary' : 'text-body-mid'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" strokeWidth={1.5} />
            {rulesGlobalEnabled ? '非标规则开启' : '纯基础模式'}
          </span>
        </button>

        <Button
          variant="secondary"
          size="sm"
          loading={resetting}
          onClick={onResetDemo}
          title="恢复华固演示案例与 V1.0 初始基线计划"
        >
          <RotateCcw className="w-3.5 h-3.5" strokeWidth={1.5} />
          重置演示数据
        </Button>
      </div>
    </header>
  );
};
