import React, { useEffect, useMemo, useState } from 'react';
import {
  CalendarRange,
  ClipboardList,
  Download,
  LayoutGrid,
  ListChecks,
  Play,
  Plus,
  Sparkles,
  Upload,
} from 'lucide-react';
import { api } from '../api/client';
import { Button, PageHeader } from '../components/ui';
import type {
  MainTabKey,
  PlanSubTab,
  PlanVersion,
  ProductItem,
  ScheduleSubTab,
} from '../types/aps';
import { OrdersPage } from './OrdersPage';
import { PlanPage } from './PlanPage';

interface WorkOrdersAndSchedulePageProps {
  initialSubTab?: ScheduleSubTab;
  initialOrdersStatusTab?: 'all' | 'pending_confirm' | 'scheduled';
  requestedVersionId?: string | null;
  pendingConfirmCount: number;
  dataDirty?: boolean;
  dirtyReason?: string;
  currentStrategyMode?: string;
  products: ProductItem[];
  scheduling: boolean;
  refreshTick: number;
  onClearRequestedVersion: () => void;
  onTriggerSchedule: () => void;
  onOpenAiOrderParser: () => void;
  onJumpRushInsert: (orderId: string) => void;
  onNavigate: (tab: MainTabKey, subTab?: string) => void;
  onDataMutated: (msg: string) => Promise<void>;
  onError: (msg: string) => void;
}

export const WorkOrdersAndSchedulePage: React.FC<WorkOrdersAndSchedulePageProps> = ({
  initialSubTab = 'orders',
  initialOrdersStatusTab = 'all',
  requestedVersionId,
  pendingConfirmCount,
  dataDirty = false,
  dirtyReason = '',
  currentStrategyMode,
  products,
  scheduling,
  refreshTick,
  onClearRequestedVersion,
  onTriggerSchedule,
  onOpenAiOrderParser,
  onJumpRushInsert,
  onNavigate,
  onDataMutated,
  onError,
}) => {
  const [subTab, setSubTab] = useState<ScheduleSubTab>(initialSubTab);
  const [ordersStatusTab, setOrdersStatusTab] = useState<
    'all' | 'pending_confirm' | 'scheduled'
  >(initialOrdersStatusTab);

  // Signals to trigger OrdersPage internal modals from PageHeader actions
  const [createOrderSignal, setCreateOrderSignal] = useState(0);
  const [importExcelSignal, setImportExcelSignal] = useState(0);

  // Lifted plan version management for unified PageHeader toolbar
  const [versions, setVersions] = useState<PlanVersion[]>([]);
  const [selectedVersionId, setSelectedVersionId] = useState<string>('active');

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  useEffect(() => {
    setOrdersStatusTab(initialOrdersStatusTab);
  }, [initialOrdersStatusTab]);

  useEffect(() => {
    if (requestedVersionId) {
      setSelectedVersionId(requestedVersionId);
      onClearRequestedVersion();
    }
  }, [requestedVersionId, onClearRequestedVersion]);

  useEffect(() => {
    api
      .getPlans()
      .then((res) => {
        setVersions(res.items || []);
      })
      .catch(() => undefined);
  }, [refreshTick]);

  const resolvedSelectValue = useMemo(() => {
    if (selectedVersionId && selectedVersionId !== 'active') {
      return selectedVersionId;
    }
    const published = versions.find((v) => v.is_published);
    return published?.version_id || versions[0]?.version_id || '';
  }, [selectedVersionId, versions]);

  const exportVersionId = resolvedSelectValue || 'active';

  const secondaryLinkClass =
    'inline-flex h-[38px] items-center justify-center gap-1.5 rounded-pill border border-hairline bg-canvas-card px-4 text-[14px] leading-5 font-medium text-ink hover:bg-canvas-soft whitespace-nowrap transition-colors select-none';

  return (
    <div className="space-y-4">
      <PageHeader
        title="工单与排产"
        subtitle="管理生产工单、执行确定性排产，并查看双视角甘特图、设备负荷与工序明细"
        subTabs={[
          {
            key: 'orders',
            label: '生产工单',
            icon: <ClipboardList className="w-4 h-4" strokeWidth={1.5} />,
            badge: pendingConfirmCount > 0 ? pendingConfirmCount : undefined,
            badgeVariant: pendingConfirmCount > 0 ? 'warning' : 'neutral',
          },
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
        onSubTabChange={(k) => setSubTab(k as ScheduleSubTab)}
        actions={
          subTab === 'orders' ? (
            <>
              <Button
                variant="secondary"
                onClick={() => setImportExcelSignal((n) => n + 1)}
              >
                <Upload className="w-3.5 h-3.5" strokeWidth={1.5} />
                Excel 导入
              </Button>
              <a href={api.ordersExportUrl()} className={secondaryLinkClass}>
                <Download className="w-3.5 h-3.5" strokeWidth={1.5} />
                导出工单
              </a>
              <Button
                variant="secondary"
                onClick={() => setCreateOrderSignal((n) => n + 1)}
              >
                <Plus className="w-3.5 h-3.5" strokeWidth={1.5} />
                手动新增
              </Button>
              <Button variant="outline" onClick={onOpenAiOrderParser}>
                <Sparkles className="w-3.5 h-3.5" strokeWidth={1.5} />
                AI 文本建单
              </Button>
              <Button variant="primary" loading={scheduling} onClick={onTriggerSchedule}>
                <Play className="w-3.5 h-3.5" strokeWidth={1.5} />
                立即排产
              </Button>
            </>
          ) : (
            <>
              {resolvedSelectValue && (
                <a
                  href={api.planExportUrl(exportVersionId)}
                  className={secondaryLinkClass}
                >
                  <Download className="w-3.5 h-3.5" strokeWidth={1.5} />
                  导出排产 Excel
                </a>
              )}
              <Button variant="primary" loading={scheduling} onClick={onTriggerSchedule}>
                <Play className="w-3.5 h-3.5" strokeWidth={1.5} />
                立即排产
              </Button>
            </>
          )
        }
      />

      {subTab === 'orders' ? (
        <OrdersPage
          embedded
          initialStatusTab={ordersStatusTab}
          createOrderSignal={createOrderSignal}
          importExcelSignal={importExcelSignal}
          products={products}
          scheduling={scheduling}
          refreshTick={refreshTick}
          onTriggerSchedule={onTriggerSchedule}
          onOpenAiOrderParser={onOpenAiOrderParser}
          onJumpRushInsert={onJumpRushInsert}
          onNavigate={onNavigate}
          onDataMutated={onDataMutated}
          onError={onError}
        />
      ) : (
        <PlanPage
          embedded
          initialSubTab={subTab as PlanSubTab}
          versions={versions}
          selectedVersionId={selectedVersionId}
          onSelectVersionId={setSelectedVersionId}
          dataDirty={dataDirty}
          dirtyReason={dirtyReason}
          currentStrategyMode={currentStrategyMode}
          scheduling={scheduling}
          onTriggerSchedule={onTriggerSchedule}
          refreshTick={refreshTick}
          onNavigate={onNavigate}
          onGoPendingConfirm={() => {
            setOrdersStatusTab('pending_confirm');
            setSubTab('orders');
          }}
          onDataMutated={onDataMutated}
        />
      )}
    </div>
  );
};
