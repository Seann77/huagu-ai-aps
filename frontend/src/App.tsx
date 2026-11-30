import React, { useCallback, useEffect, useState } from 'react';
import { api } from './api/client';
import { AiSidebar, type AiMode } from './components/AiSidebar';
import { TopHeader } from './components/TopHeader';
import { ToastContainer, type ToastItem } from './components/ui';
import { DashboardPage } from './pages/DashboardPage';
import { ExecutionPage } from './pages/ExecutionPage';
import { OrdersPage } from './pages/OrdersPage';
import { PlanPage } from './pages/PlanPage';
import { RulesConfigPage } from './pages/RulesConfigPage';
import { SimulationPage } from './pages/SimulationPage';
import type {
  DashboardResponse,
  MainTabKey,
  PlanSubTab,
  ProductItem,
  RulesSubTab,
  SimSubTab,
  ThinkingStep,
} from './types/aps';

const INITIAL_TABS: MainTabKey[] = [
  'dashboard',
  'orders',
  'plan',
  'simulation',
  'execution',
  'rules',
];

export const App: React.FC = () => {
  const [openTabs, setOpenTabs] = useState<MainTabKey[]>(INITIAL_TABS);
  const [activeTab, setActiveTab] = useState<MainTabKey>('dashboard');

  const [ordersSubTab, setOrdersSubTab] = useState<'all' | 'pending_confirm' | 'scheduled'>('all');
  const [planSubTab, setPlanSubTab] = useState<PlanSubTab>('gantt');
  const [simSubTab, setSimSubTab] = useState<SimSubTab>('rush');
  const [rulesSubTab, setRulesSubTab] = useState<RulesSubTab>('master');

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

  const handleSelectTab = useCallback((tab: MainTabKey, subTab?: string) => {
    setOpenTabs((prev) => (prev.includes(tab) ? prev : [...prev, tab]));
    setActiveTab(tab);
    if (subTab) {
      if (tab === 'orders' && (subTab === 'all' || subTab === 'pending_confirm' || subTab === 'scheduled')) {
        setOrdersSubTab(subTab);
      } else if (tab === 'plan' && (subTab === 'gantt' || subTab === 'utilization' || subTab === 'tasks')) {
        setPlanSubTab(subTab);
      } else if (tab === 'simulation' && (subTab === 'rush' || subTab === 'ctp')) {
        setSimSubTab(subTab);
      } else if (tab === 'rules' && (subTab === 'rules' || subTab === 'strategy' || subTab === 'master')) {
        setRulesSubTab(subTab);
      }
    }
  }, []);

  const handleCloseTab = useCallback(
    (tab: MainTabKey) => {
      if (tab === 'dashboard') return;
      setOpenTabs((prev) => {
        const next = prev.filter((k) => k !== tab);
        if (activeTab === tab) {
          setActiveTab(next[next.length - 1] || 'dashboard');
        }
        return next;
      });
    },
    [activeTab]
  );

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
        await refreshGlobal();
        pushToast(
          'success',
          `${res.label} 已生成（准交率 ${res.summary_kpi.on_time_rate}%，拦截 ${res.blocked_orders.length} 单）`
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
      setActiveTab('dashboard');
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
      handleSelectTab('plan', 'gantt');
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
        openTabs={openTabs}
        activeTab={activeTab}
        activeVersion={dashboard?.active_version || null}
        rulesGlobalEnabled={dashboard?.rules_global_enabled ?? true}
        pendingConfirmCount={dashboard?.kpi.pending_confirm_count ?? 0}
        resetting={resetting}
        onSelectTab={handleSelectTab}
        onCloseTab={handleCloseTab}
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
          onNavigate={handleSelectTab}
          onTriggerSchedule={(sc) => handleTriggerSchedule(sc || 'SCHEDULE')}
          onDataMutated={handleDataMutated}
        />

        <main className="flex-1 min-w-0 overflow-y-auto bg-canvas p-5 xl:p-6">
          <div className="mx-auto max-w-[1680px]">
            {activeTab === 'dashboard' && (
              <DashboardPage
                data={dashboard}
                onNavigate={handleSelectTab}
              />
            )}

            {activeTab === 'orders' && (
              <OrdersPage
                initialStatusTab={ordersSubTab}
                products={products}
                scheduling={scheduling}
                refreshTick={refreshTick}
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

            {activeTab === 'plan' && (
              <PlanPage
                initialSubTab={planSubTab}
                requestedVersionId={requestedPlanVersion}
                refreshTick={refreshTick}
                onClearRequestedVersion={() => setRequestedPlanVersion(null)}
                onNavigate={handleSelectTab}
                onDataMutated={handleDataMutated}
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

            {activeTab === 'execution' && (
              <ExecutionPage
                refreshTick={refreshTick}
                scheduling={scheduling}
                onTriggerReschedule={() => handleTriggerSchedule('RESCHEDULE')}
                onDataMutated={handleDataMutated}
              />
            )}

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
