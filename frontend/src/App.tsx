import React, { useCallback, useEffect, useState } from 'react';
import { api } from './api/client';
import { AiSidebar, type AiMode } from './components/AiSidebar';
import { TopHeader } from './components/TopHeader';
import { ToastContainer, type ToastItem } from './components/ui';
import { RulesConfigPage } from './pages/RulesConfigPage';
import { SimulationPage } from './pages/SimulationPage';
import { WorkOrdersAndSchedulePage } from './pages/WorkOrdersAndSchedulePage';
import type {
  DashboardResponse,
  MainTabKey,
  ProductItem,
  RulesSubTab,
  ScheduleSubTab,
  SimSubTab,
  ThinkingStep,
} from './types/aps';

export const App: React.FC = () => {
  // 方案 B 精简 3 大核心模块，按工厂 0→1 落地顺序默认从「规则与配置」起步
  const [activeTab, setActiveTab] = useState<MainTabKey>('rules');

  const [rulesSubTab, setRulesSubTab] = useState<RulesSubTab>('master');
  const [scheduleSubTab, setScheduleSubTab] = useState<ScheduleSubTab>('orders');
  const [ordersStatusTab, setOrdersStatusTab] = useState<
    'all' | 'pending_confirm' | 'scheduled'
  >('all');
  const [simSubTab, setSimSubTab] = useState<SimSubTab>('rush');

  const [requestedPlanVersion, setRequestedPlanVersion] = useState<string | null>(null);
  const [requestedRushOrderId, setRequestedRushOrderId] = useState<string | null>(null);

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [aiModeReq, setAiModeReq] = useState<{
    id: number;
    mode: AiMode;
    prefill?: string;
  } | null>(null);

  const [dashboard, setDashboard] = useState<DashboardResponse | null>(null);
  const [products, setProducts] = useState<ProductItem[]>([]);
  const [refreshTick, setRefreshTick] = useState(0);

  const [scheduling, setScheduling] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [resetSignal, setResetSignal] = useState(0);
  const [latestThinking, setLatestThinking] = useState<{
    id: number;
    title: string;
    steps: ThinkingStep[];
  } | null>(null);

  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const pushToast = useCallback((type: ToastItem['type'], text: string) => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev.slice(-3), { id, type, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  }, []);

  const refreshGlobal = useCallback(async () => {
    try {
      const [dash, prods] = await Promise.all([
        api.getDashboard(),
        api.getMaster<ProductItem>('products'),
      ]);
      setDashboard(dash);
      setProducts(prods.items || []);
      setRefreshTick((n) => n + 1);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : '加载后端数据失败');
    }
  }, [pushToast]);

  useEffect(() => {
    refreshGlobal();
  }, [refreshGlobal]);

  const handleSelectTab = useCallback((rawTab: string, subTab?: string) => {
    // 兼容后端预警/问答跳转键位到 3 大核心模块
    let mappedTab: MainTabKey = 'rules';
    let mappedSub = subTab;

    if (rawTab === 'rules' || rawTab === 'dashboard') {
      mappedTab = 'rules';
    } else if (rawTab === 'orders') {
      mappedTab = 'schedule';
      if (subTab === 'pending_confirm' || subTab === 'all' || subTab === 'scheduled') {
        setOrdersStatusTab(subTab);
      }
      mappedSub = 'orders';
    } else if (rawTab === 'plan' || rawTab === 'execution') {
      mappedTab = 'schedule';
      mappedSub = subTab && ['gantt', 'utilization', 'tasks'].includes(subTab) ? subTab : 'gantt';
    } else if (rawTab === 'schedule') {
      mappedTab = 'schedule';
      if (subTab === 'pending_confirm') {
        setOrdersStatusTab('pending_confirm');
        mappedSub = 'orders';
      }
    } else if (rawTab === 'simulation') {
      mappedTab = 'simulation';
    }

    setActiveTab(mappedTab);

    if (mappedSub) {
      if (
        mappedTab === 'rules' &&
        (mappedSub === 'rules' || mappedSub === 'strategy' || mappedSub === 'master')
      ) {
        setRulesSubTab(mappedSub);
      } else if (
        mappedTab === 'schedule' &&
        (mappedSub === 'orders' ||
          mappedSub === 'gantt' ||
          mappedSub === 'utilization' ||
          mappedSub === 'tasks')
      ) {
        setScheduleSubTab(mappedSub);
      } else if (mappedTab === 'simulation' && (mappedSub === 'rush' || mappedSub === 'ctp')) {
        setSimSubTab(mappedSub);
      }
    }
  }, []);

  const handleTriggerSchedule = useCallback(
    async (sceneType: 'SCHEDULE' | 'RESCHEDULE' = 'SCHEDULE') => {
      setScheduling(true);
      if (sidebarCollapsed) setSidebarCollapsed(false);
      try {
        const res = await api.runSchedule({ scene_type: sceneType, publish: true });
        setLatestThinking({
          id: Date.now(),
          title: `${res.version_id} · ${sceneType === 'RESCHEDULE' ? '动态重排完成' : '智能排产完成'}`,
          steps: res.thinking_steps || [],
        });
        setRequestedPlanVersion(res.version_id);
        setActiveTab('schedule');
        setScheduleSubTab('gantt');
        await refreshGlobal();
        const checked = res.summary_kpi.checked_rules_count ?? 0;
        pushToast(
          'success',
          `${res.label} 已生成（已校验 ${checked} 条规则遗漏 0 条，拦截 ${res.blocked_orders.length} 单）`
        );
      } catch (err) {
        pushToast('error', err instanceof Error ? err.message : '排产求解失败');
      } finally {
        setScheduling(false);
      }
    },
    [pushToast, refreshGlobal, sidebarCollapsed]
  );

  const handleResetDemo = useCallback(async () => {
    setResetting(true);
    try {
      const res = await api.resetDemo();
      setRequestedPlanVersion('active');
      setActiveTab('rules');
      setRulesSubTab('master');
      setScheduleSubTab('orders');
      setOrdersStatusTab('all');
      setResetSignal((n) => n + 1);
      await refreshGlobal();
      pushToast('success', res.message || '已恢复华固演示案例与初始基线计划');
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : '重置失败');
    } finally {
      setResetting(false);
    }
  }, [pushToast, refreshGlobal]);

  const handleDataMutated = useCallback(
    async (msg: string) => {
      await refreshGlobal();
      pushToast('success', msg);
    },
    [pushToast, refreshGlobal]
  );

  const handleInspectPlanVersion = useCallback(
    (versionId: string) => {
      setRequestedPlanVersion(versionId);
      handleSelectTab('schedule', 'gantt');
    },
    [handleSelectTab]
  );

  const handleJumpRushInsert = useCallback(
    (orderId: string) => {
      setRequestedRushOrderId(orderId);
      handleSelectTab('simulation', 'rush');
    },
    [handleSelectTab]
  );

  return (
    <div className="h-screen w-screen overflow-hidden flex flex-col bg-canvas">
      {/* Top 56px Global Header */}
      <TopHeader
        activeTab={activeTab}
        activeVersion={dashboard?.active_version || null}
        rulesGlobalEnabled={dashboard?.rules_global_enabled ?? true}
        pendingConfirmCount={dashboard?.kpi.pending_confirm_count ?? 0}
        resetting={resetting}
        onSelectTab={handleSelectTab}
        onResetDemo={handleResetDemo}
      />

      {/* Workspace Body: Left AI Sidebar + Right Main Canvas */}
      <div className="flex flex-1 min-h-0 overflow-hidden">
        <AiSidebar
          collapsed={sidebarCollapsed}
          onToggleCollapse={() => setSidebarCollapsed((v) => !v)}
          alerts={dashboard?.ai_alerts || []}
          products={products}
          scheduling={scheduling}
          latestThinking={latestThinking}
          externalModeRequest={aiModeReq}
          resetSignal={resetSignal}
          refreshTick={refreshTick}
          onNavigate={handleSelectTab}
          onInspectPlanVersion={handleInspectPlanVersion}
          onTriggerSchedule={(sc) => handleTriggerSchedule(sc || 'SCHEDULE')}
          onDataMutated={handleDataMutated}
        />

        <main className="flex-1 min-w-0 overflow-y-auto bg-canvas p-5 xl:p-6">
          <div className="mx-auto max-w-[1680px]">
            {activeTab === 'rules' && (
              <RulesConfigPage
                initialSubTab={rulesSubTab}
                refreshTick={refreshTick}
                onOpenAiRuleDrafter={() =>
                  setAiModeReq({ id: Date.now(), mode: 'rule' })
                }
                onDataMutated={handleDataMutated}
                onError={(msg) => pushToast('error', msg)}
              />
            )}

            {activeTab === 'schedule' && (
              <WorkOrdersAndSchedulePage
                initialSubTab={scheduleSubTab}
                initialOrdersStatusTab={ordersStatusTab}
                requestedVersionId={requestedPlanVersion}
                pendingConfirmCount={dashboard?.kpi.pending_confirm_count ?? 0}
                dataDirty={dashboard?.data_dirty ?? false}
                dirtyReason={
                  dashboard?.dirty_reason ||
                  dashboard?.ai_alerts?.find((a) => a.id === 'data_dirty')?.message ||
                  ''
                }
                currentStrategyMode={dashboard?.strategy_mode}
                products={products}
                scheduling={scheduling}
                refreshTick={refreshTick}
                onClearRequestedVersion={() => setRequestedPlanVersion(null)}
                onTriggerSchedule={() => handleTriggerSchedule('SCHEDULE')}
                onOpenAiOrderParser={() =>
                  setAiModeReq({ id: Date.now(), mode: 'order' })
                }
                onJumpRushInsert={handleJumpRushInsert}
                onNavigate={handleSelectTab}
                onDataMutated={handleDataMutated}
                onError={(msg) => pushToast('error', msg)}
              />
            )}

            {activeTab === 'simulation' && (
              <SimulationPage
                initialSubTab={simSubTab}
                initialRushOrderId={requestedRushOrderId}
                products={products}
                refreshTick={refreshTick}
                onInspectPlanVersion={handleInspectPlanVersion}
                onDataMutated={handleDataMutated}
              />
            )}
          </div>
        </main>
      </div>

      <ToastContainer
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />
    </div>
  );
};

export default App;
