import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  CalendarRange,
  ClipboardList,
  GitCompare,
  LayoutDashboard,
  Menu,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  X,
  type LucideIcon,
} from 'lucide-react';
import type { MainTabKey, PlanVersion } from '../types/aps';
import { Badge, Button } from './ui';

export interface NavDefinition {
  key: MainTabKey;
  label: string;
  icon: LucideIcon;
}

export const NAV_ITEMS: NavDefinition[] = [
  { key: 'dashboard', label: '智能驾驶舱', icon: LayoutDashboard },
  { key: 'orders', label: '生产工单', icon: ClipboardList },
  { key: 'plan', label: '排产计划', icon: CalendarRange },
  { key: 'simulation', label: '模拟与插单', icon: GitCompare },
  { key: 'execution', label: '生产执行', icon: Activity },
  { key: 'rules', label: '规则与配置', icon: SlidersHorizontal },
];

interface TopHeaderProps {
  openTabs: MainTabKey[];
  activeTab: MainTabKey;
  activeVersion: PlanVersion | null;
  rulesGlobalEnabled: boolean;
  pendingConfirmCount: number;
  resetting: boolean;
  onSelectTab: (tab: MainTabKey, subTab?: string) => void;
  onCloseTab: (tab: MainTabKey) => void;
  onResetDemo: () => void;
}

export const TopHeader: React.FC<TopHeaderProps> = ({
  openTabs,
  activeTab,
  activeVersion,
  rulesGlobalEnabled,
  pendingConfirmCount,
  resetting,
  onSelectTab,
  onCloseTab,
  onResetDemo,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    if (menuOpen) document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [menuOpen]);

  return (
    <header className="h-[56px] w-full shrink-0 bg-canvas-card border-b border-hairline px-5 flex items-center justify-between gap-4 select-none">
      {/* Left: Brand + Floating Tree Menu */}
      <div className="flex items-center gap-3 shrink-0" ref={menuRef}>
        <div className="relative">
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            className={`flex h-9 w-9 items-center justify-center rounded-sm border transition-colors ${
              menuOpen
                ? 'bg-primary-soft border-primary text-primary'
                : 'bg-canvas-card border-hairline text-body hover:bg-canvas-soft hover:text-ink'
            }`}
            title="打开全部导航菜单"
            aria-label="导航菜单"
          >
            <Menu className="w-4 h-4" strokeWidth={1.5} />
          </button>

          {menuOpen && (
            <div className="absolute left-0 top-[44px] z-50 w-[220px] rounded-md border border-hairline bg-canvas-card p-2 shadow-popover">
              <div className="space-y-1">
                {NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const isActive = activeTab === item.key;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => {
                        onSelectTab(item.key);
                        setMenuOpen(false);
                      }}
                      className={`w-full flex items-center justify-between gap-2 rounded-sm px-3 py-2.5 text-[14px] font-medium transition-colors ${
                        isActive
                          ? 'bg-primary-soft text-primary'
                          : 'text-ink hover:bg-canvas-soft'
                      }`}
                    >
                      <span className="flex items-center gap-2.5">
                        <Icon className="w-4 h-4" strokeWidth={1.5} />
                        {item.label}
                      </span>
                      {item.key === 'orders' && pendingConfirmCount > 0 && (
                        <Badge variant="warning">{pendingConfirmCount}</Badge>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => onSelectTab('dashboard')}
          className="flex items-center gap-2.5 text-left"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-sm bg-brand-navy text-white text-[13px] font-medium tracking-tight">
            华固
          </span>
          <span className="text-[15px] font-medium text-ink tracking-tight">
            华固 AI 智能排产
          </span>
        </button>
      </div>

      {/* Center: Multi-tab pill bar */}
      <nav className="flex-1 flex items-center gap-1.5 overflow-x-auto py-1 min-w-0">
        {openTabs.map((key) => {
          const def = NAV_ITEMS.find((n) => n.key === key);
          if (!def) return null;
          const Icon = def.icon;
          const isActive = activeTab === key;
          const canClose = openTabs.length > 1 && key !== 'dashboard';
          return (
            <div
              key={key}
              className={`group inline-flex items-center h-[34px] rounded-pill transition-colors shrink-0 ${
                isActive
                  ? 'bg-primary-soft text-primary'
                  : 'bg-transparent text-body hover:bg-canvas-soft hover:text-ink'
              }`}
            >
              <button
                type="button"
                onClick={() => onSelectTab(key)}
                className="inline-flex items-center gap-1.5 pl-3.5 pr-2.5 h-full text-[14px] font-medium"
              >
                <Icon className="w-3.5 h-3.5" strokeWidth={1.5} />
                <span>{def.label}</span>
                {key === 'orders' && pendingConfirmCount > 0 && (
                  <span className="ml-0.5 inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-pill bg-warning-soft px-1.5 text-[11px] text-warning tabular-nums">
                    {pendingConfirmCount}
                  </span>
                )}
              </button>
              {canClose && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onCloseTab(key);
                  }}
                  className="mr-2 flex h-4 w-4 items-center justify-center rounded-full text-mute opacity-70 hover:bg-canvas-mid hover:text-ink hover:opacity-100"
                  aria-label={`关闭${def.label}`}
                >
                  <X className="w-3 h-3" strokeWidth={1.5} />
                </button>
              )}
            </div>
          );
        })}
      </nav>

      {/* Right: Active version badge + Reset Demo */}
      <div className="flex items-center gap-2.5 shrink-0">
        <button
          type="button"
          onClick={() => onSelectTab('plan')}
          className="inline-flex items-center gap-2 rounded-pill border border-hairline bg-canvas-soft px-3 py-1.5 text-[12px] text-body hover:border-primary/40 transition-colors"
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
