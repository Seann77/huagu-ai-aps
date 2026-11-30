import React, { useEffect, useState } from 'react';
import {
  ArrowUpRight,
  CalendarClock,
  Check,
  CheckCircle2,
  GitCompare,
  Play,
  XCircle,
} from 'lucide-react';
import { api } from '../api/client';
import { Badge, Button, DraftPlanBanner, PageHeader } from '../components/ui';
import type {
  CtpModeResult,
  CtpResponse,
  OrderItem,
  ProductItem,
  RushInsertResponse,
  RushModeResult,
  SimSubTab,
} from '../types/aps';
import { formatMinutes, shortDateTime } from '../utils/format';

interface SimulationPageProps {
  initialSubTab?: SimSubTab;
  initialRushOrderId?: string | null;
  products: ProductItem[];
  refreshTick: number;
  onInspectPlanVersion: (versionId: string) => void;
  onDataMutated: (msg: string) => Promise<void>;
}

export const SimulationPage: React.FC<SimulationPageProps> = ({
  initialSubTab = 'rush',
  initialRushOrderId,
  products,
  refreshTick,
  onInspectPlanVersion,
  onDataMutated,
}) => {
  const [subTab, setSubTab] = useState<SimSubTab>(initialSubTab);
  const [orders, setOrders] = useState<OrderItem[]>([]);

  // Rush insert form & result
  const [rushOrderId, setRushOrderId] = useState('WO-2611-006');
  const [rushTargetDue, setRushTargetDue] = useState('2026-12-01 17:00');
  const [rushLoading, setRushLoading] = useState(false);
  const [rushResult, setRushResult] = useState<RushInsertResponse | null>(null);

  // CTP form & result
  const [ctpForm, setCtpForm] = useState({
    customer_name: '宁波华翔汽配',
    customer_level: 'VIP',
    product_code: 'FG-AUTO-M12S',
    quantity: 2500,
    desired_due_date: '2026-12-02 17:00',
    is_non_standard: true,
    tagsText: '非标,带台阶',
  });
  const [ctpLoading, setCtpLoading] = useState(false);
  const [ctpResult, setCtpResult] = useState<CtpResponse | null>(null);

  const [adoptingVid, setAdoptingVid] = useState<string | null>(null);

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  useEffect(() => {
    if (initialRushOrderId) {
      setRushOrderId(initialRushOrderId);
    }
  }, [initialRushOrderId]);

  useEffect(() => {
    api.getOrders('all').then((res) => {
      setOrders(res.items || []);
      if (res.items.length > 0 && !res.items.some((o) => o.id === rushOrderId)) {
        setRushOrderId(res.items[0].id);
      }
    });
  }, [refreshTick]);

  const handleRunRush = async () => {
    if (!rushOrderId) return;
    setRushLoading(true);
    try {
      const res = await api.runRushInsert({
        order_id: rushOrderId,
        target_due_date: rushTargetDue,
        force_confirm_drawing: true,
      });
      setRushResult(res);
    } finally {
      setRushLoading(false);
    }
  };

  const handleRunCtp = async () => {
    setCtpLoading(true);
    try {
      const tags = ctpForm.tagsText
        .split(/[,，\s]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await api.runCtp({
        customer_name: ctpForm.customer_name,
        customer_level: ctpForm.customer_level,
        product_code: ctpForm.product_code,
        quantity: Number(ctpForm.quantity),
        desired_due_date: ctpForm.desired_due_date,
        is_non_standard: ctpForm.is_non_standard,
        tags,
      });
      setCtpResult(res);
    } finally {
      setCtpLoading(false);
    }
  };

  const handleAdopt = async (versionId: string, label: string) => {
    setAdoptingVid(versionId);
    try {
      await api.publishPlan(versionId);
      await onDataMutated(`已正式采纳并发布「${label}」（${versionId}）`);
      onInspectPlanVersion(versionId);
    } finally {
      setAdoptingVid(null);
    }
  };

  const renderRushCard = (card: RushModeResult, isRescue: boolean) => (
    <div className="content-module flex flex-col justify-between space-y-4">
      <div className="space-y-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-[16px] font-medium text-ink">{card.mode_title}</h3>
              <Badge variant={isRescue ? 'sunset' : 'navy'}>
                {isRescue ? '优先保急单' : '低扰动保老单'}
              </Badge>
            </div>
            <p className="mt-1 text-[13px] text-body-mid">{card.description}</p>
          </div>
          {card.rush_on_time ? (
            <Badge variant="success">
              <CheckCircle2 className="w-3.5 h-3.5" strokeWidth={1.5} />
              满足目标交期
            </Badge>
          ) : (
            <Badge variant="danger">
              <XCircle className="w-3.5 h-3.5" strokeWidth={1.5} />
              超出目标交期
            </Badge>
          )}
        </div>

        {/* 4 Core Comparison Numbers */}
        <div className="grid grid-cols-2 gap-3">
          <div className="sub-surface py-3 px-3.5">
            <div className="text-[12px] text-body-mid">急单预计交付</div>
            <div
              className={`mt-1 text-[20px] font-medium leading-7 tabular-nums ${
                card.rush_on_time ? 'text-success' : 'text-danger'
              }`}
            >
              {shortDateTime(card.rush_estimated_finish)}
            </div>
          </div>
          <div className="sub-surface py-3 px-3.5">
            <div className="text-[12px] text-body-mid">受影响老单数</div>
            <div
              className={`mt-1 text-[22px] font-medium leading-7 tabular-nums ${
                card.affected_old_orders > 0 ? 'text-warning' : 'text-ink'
              }`}
            >
              {card.affected_old_orders} 单
            </div>
          </div>
          <div className="sub-surface py-3 px-3.5">
            <div className="text-[12px] text-body-mid">老单平均延期</div>
            <div className="mt-1 text-[20px] font-medium leading-7 text-ink tabular-nums">
              {card.avg_delay_minutes > 0 ? `+${formatMinutes(card.avg_delay_minutes)}` : '0m'}
            </div>
          </div>
          <div className="sub-surface py-3 px-3.5">
            <div className="text-[12px] text-body-mid">总换模增量</div>
            <div
              className={`mt-1 text-[20px] font-medium leading-7 tabular-nums ${
                card.changeover_delta_minutes > 0 ? 'text-sunset' : 'text-success'
              }`}
            >
              {card.changeover_delta_minutes > 0 ? '+' : ''}
              {card.changeover_delta_minutes}m
            </div>
          </div>
        </div>

        {/* Affected Old Orders Diff */}
        <div className="space-y-2">
          <div className="text-[13px] font-medium text-ink">
            受影响老单明细 Diff（{card.affected_diffs.length}）
          </div>
          {card.affected_diffs.length > 0 ? (
            <div className="overflow-x-auto border border-hairline rounded-sm">
              <table className="w-full border-collapse text-left text-[12px]">
                <thead>
                  <tr className="bg-canvas-soft text-body-mid border-b border-hairline">
                    <th className="py-2 px-2.5 font-normal">工单 / 客户</th>
                    <th className="py-2 px-2.5 font-normal">基线完工</th>
                    <th className="py-2 px-2.5 font-normal">试算完工</th>
                    <th className="py-2 px-2.5 font-normal text-right">变化</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-hairline">
                  {card.affected_diffs.slice(0, 6).map((d) => (
                    <tr key={d.order_id} className="h-[38px]">
                      <td className="px-2.5 py-1.5">
                        <span className="font-medium text-ink tabular-nums">{d.order_id}</span>
                        <span className="ml-1 text-body-mid">{d.customer_name}</span>
                      </td>
                      <td className="px-2.5 py-1.5 text-body-mid tabular-nums">
                        {shortDateTime(d.baseline_finish)}
                      </td>
                      <td className="px-2.5 py-1.5 text-ink tabular-nums">
                        {shortDateTime(d.new_finish)}
                      </td>
                      <td
                        className={`px-2.5 py-1.5 text-right tabular-nums font-medium ${
                          d.delta_minutes > 0 ? 'text-danger' : 'text-success'
                        }`}
                      >
                        {d.delta_minutes > 0 ? '+' : ''}
                        {formatMinutes(d.delta_minutes)}
                        {d.newly_late && ' (新逾期)'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="rounded-sm border border-hairline bg-canvas-soft px-3.5 py-3 text-[13px] text-body-mid">
              对既有已排老单完工时间无推迟影响。
            </div>
          )}
        </div>
      </div>

      {/* Card Footer */}
      <div className="flex items-center justify-between gap-2 pt-3 border-t border-hairline">
        <Button
          variant="outline"
          size="sm"
          onClick={() => onInspectPlanVersion(card.version_id)}
        >
          查看甘特图试算
          <ArrowUpRight className="w-3.5 h-3.5" strokeWidth={1.5} />
        </Button>
        <Button
          variant="primary"
          size="sm"
          loading={adoptingVid === card.version_id}
          onClick={() => handleAdopt(card.version_id, card.mode_title)}
        >
          <Check className="w-3.5 h-3.5" strokeWidth={1.5} />
          采纳并发布
        </Button>
      </div>
    </div>
  );

  const renderCtpCard = (card: CtpModeResult, isAggressive: boolean) => (
    <div className="content-module flex flex-col justify-between space-y-4">
      <div className="space-y-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-[16px] font-medium text-ink">{card.mode_title}</h3>
              <Badge variant={isAggressive ? 'sunset' : 'navy'}>
                {isAggressive ? '极限抢排' : '不挤占老单'}
              </Badge>
            </div>
            <p className="mt-1 text-[13px] text-body-mid">{card.description}</p>
          </div>
          {card.meets_desired ? (
            <Badge variant="success">达成期望交期</Badge>
          ) : (
            <Badge variant="warning">晚于期望交期</Badge>
          )}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="sub-surface py-3 px-3.5">
            <div className="text-[12px] text-body-mid">可承诺交付日（CTP）</div>
            <div
              className={`mt-1 text-[20px] font-medium leading-7 tabular-nums ${
                card.meets_desired ? 'text-success' : 'text-warning'
              }`}
            >
              {shortDateTime(card.promised_delivery_date)}
            </div>
          </div>
          <div className="sub-surface py-3 px-3.5">
            <div className="text-[12px] text-body-mid">挤占老单数</div>
            <div className="mt-1 text-[22px] font-medium leading-7 text-ink tabular-nums">
              {card.affected_old_orders} 单
            </div>
          </div>
          <div className="sub-surface py-3 px-3.5">
            <div className="text-[12px] text-body-mid">老单平均延期</div>
            <div className="mt-1 text-[20px] font-medium leading-7 text-ink tabular-nums">
              {card.avg_delay_minutes > 0 ? `+${formatMinutes(card.avg_delay_minutes)}` : '0m'}
            </div>
          </div>
          <div className="sub-surface py-3 px-3.5">
            <div className="text-[12px] text-body-mid">换模耗时增量</div>
            <div className="mt-1 text-[20px] font-medium leading-7 text-ink tabular-nums">
              {card.changeover_delta_minutes > 0 ? '+' : ''}
              {card.changeover_delta_minutes}m
            </div>
          </div>
        </div>

        <div className="space-y-2">
          <div className="text-[13px] font-medium text-ink">
            受影响老单明细 Diff（{card.affected_diffs.length}）
          </div>
          {card.affected_diffs.length > 0 ? (
            <div className="overflow-x-auto border border-hairline rounded-sm">
              <table className="w-full border-collapse text-left text-[12px]">
                <thead>
                  <tr className="bg-canvas-soft text-body-mid border-b border-hairline">
                    <th className="py-2 px-2.5 font-normal">工单 / 客户</th>
                    <th className="py-2 px-2.5 font-normal">基线完工</th>
                    <th className="py-2 px-2.5 font-normal">试算完工</th>
                    <th className="py-2 px-2.5 font-normal text-right">变化</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-hairline">
                  {card.affected_diffs.slice(0, 6).map((d) => (
                    <tr key={d.order_id} className="h-[38px]">
                      <td className="px-2.5 py-1.5">
                        <span className="font-medium text-ink tabular-nums">{d.order_id}</span>
                        <span className="ml-1 text-body-mid">{d.customer_name}</span>
                      </td>
                      <td className="px-2.5 py-1.5 text-body-mid tabular-nums">
                        {shortDateTime(d.baseline_finish)}
                      </td>
                      <td className="px-2.5 py-1.5 text-ink tabular-nums">
                        {shortDateTime(d.new_finish)}
                      </td>
                      <td
                        className={`px-2.5 py-1.5 text-right tabular-nums font-medium ${
                          d.delta_minutes > 0 ? 'text-danger' : 'text-success'
                        }`}
                      >
                        {d.delta_minutes > 0 ? '+' : ''}
                        {formatMinutes(d.delta_minutes)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="rounded-sm border border-hairline bg-canvas-soft px-3.5 py-3 text-[13px] text-body-mid">
              零老单受影响，可放心按此交期向客户答复。
            </div>
          )}
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 pt-3 border-t border-hairline">
        <Button
          variant="outline"
          size="sm"
          onClick={() => onInspectPlanVersion(card.version_id)}
        >
          查看甘特图试算
          <ArrowUpRight className="w-3.5 h-3.5" strokeWidth={1.5} />
        </Button>
        <Button
          variant="primary"
          size="sm"
          loading={adoptingVid === card.version_id}
          onClick={() => handleAdopt(card.version_id, `CTP ${card.mode_title}`)}
        >
          <Check className="w-3.5 h-3.5" strokeWidth={1.5} />
          转正工单并采纳发布
        </Button>
      </div>
    </div>
  );

  const hasActiveDraft =
    (subTab === 'rush' && Boolean(rushResult)) || (subTab === 'ctp' && Boolean(ctpResult));

  return (
    <div className="space-y-4">
      {hasActiveDraft && (
        <DraftPlanBanner
          title="当前为未发布模拟试算方案对比"
          description="所有试算均在独立快照中演算，不影响车间正在执行的正式计划；确认方案后可点击对应卡片「采纳并发布」。"
        />
      )}

      <PageHeader
        title="模拟与插单"
        subtitle="在独立试算快照中对比紧急插单策略与新询单交期预估（CTP）"
        subTabs={[
          {
            key: 'rush',
            label: '紧急插单对比',
            icon: <GitCompare className="w-4 h-4" strokeWidth={1.5} />,
          },
          {
            key: 'ctp',
            label: '交期预估（CTP）',
            icon: <CalendarClock className="w-4 h-4" strokeWidth={1.5} />,
          },
        ]}
        activeSubTab={subTab}
        onSubTabChange={(k) => setSubTab(k as SimSubTab)}
        actions={
          subTab === 'rush' ? (
            <Button variant="primary" loading={rushLoading} onClick={handleRunRush}>
              <Play className="w-3.5 h-3.5" strokeWidth={1.5} />
              运行双模式对比
            </Button>
          ) : (
            <Button variant="primary" loading={ctpLoading} onClick={handleRunCtp}>
              <Play className="w-3.5 h-3.5" strokeWidth={1.5} />
              测算可承诺交期（CTP）
            </Button>
          )
        }
      />

      {subTab === 'rush' ? (
        <>
          {/* Rush Parameter Bar */}
          <div className="content-module flex flex-wrap items-end gap-4">
            <label className="flex-1 min-w-[260px]">
              <span className="block text-[12px] text-body-mid mb-1">选择目标急单</span>
              <select
                value={rushOrderId}
                onChange={(e) => setRushOrderId(e.target.value)}
                className="aps-select w-full"
              >
                {orders.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.id} · {o.customer_name} · {o.product_name}（原交期 {shortDateTime(o.due_date)}）
                  </option>
                ))}
              </select>
            </label>

            <label className="w-[220px]">
              <span className="block text-[12px] text-body-mid mb-1">调整目标交付时间</span>
              <input
                value={rushTargetDue}
                onChange={(e) => setRushTargetDue(e.target.value)}
                className="aps-input w-full tabular-nums"
              />
            </label>
          </div>

          {/* 1:1 Comparison Cards */}
          {rushResult ? (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {renderRushCard(rushResult.normal, false)}
              {renderRushCard(rushResult.rescue, true)}
            </div>
          ) : (
            <div className="content-module py-16 text-center space-y-2">
              <div className="text-[15px] font-medium text-ink">
                选择紧急插单并点击右上角「运行双模式对比」
              </div>
              <p className="text-[13px] text-body-mid">
                系统将基于当前已发布基线并行计算「常规模式（低扰动）」与「救火模式（保急单）」，量化展示每张老单的延期变化。
              </p>
            </div>
          )}
        </>
      ) : (
        <>
          {/* CTP Parameter Bar */}
          <div className="content-module space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-3">
              <label className="block">
                <span className="text-[12px] text-body-mid">询单客户</span>
                <input
                  value={ctpForm.customer_name}
                  onChange={(e) => setCtpForm({ ...ctpForm, customer_name: e.target.value })}
                  className="aps-input mt-1 w-full"
                />
              </label>

              <label className="block">
                <span className="text-[12px] text-body-mid">客户等级</span>
                <select
                  value={ctpForm.customer_level}
                  onChange={(e) => setCtpForm({ ...ctpForm, customer_level: e.target.value })}
                  className="aps-select mt-1 w-full"
                >
                  <option value="VIP">VIP</option>
                  <option value="A">A 级</option>
                  <option value="B">B 级</option>
                </select>
              </label>

              <label className="block xl:col-span-2">
                <span className="text-[12px] text-body-mid">产品型号</span>
                <select
                  value={ctpForm.product_code}
                  onChange={(e) => setCtpForm({ ...ctpForm, product_code: e.target.value })}
                  className="aps-select mt-1 w-full"
                >
                  {products.map((p) => (
                    <option key={p.product_code} value={p.product_code}>
                      {p.product_code} · {p.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="text-[12px] text-body-mid">询单数量（件）</span>
                <input
                  type="number"
                  min={100}
                  step={100}
                  value={ctpForm.quantity}
                  onChange={(e) => setCtpForm({ ...ctpForm, quantity: Number(e.target.value) })}
                  className="aps-input mt-1 w-full tabular-nums"
                />
              </label>
            </div>

            <div className="flex flex-wrap items-end gap-3 pt-1">
              <label className="w-[200px]">
                <span className="text-[12px] text-body-mid">客户期望交期</span>
                <input
                  value={ctpForm.desired_due_date}
                  onChange={(e) =>
                    setCtpForm({ ...ctpForm, desired_due_date: e.target.value })
                  }
                  className="aps-input mt-1 w-full tabular-nums"
                />
              </label>

              <label className="w-[240px]">
                <span className="text-[12px] text-body-mid">特征标签（逗号分隔）</span>
                <input
                  value={ctpForm.tagsText}
                  onChange={(e) => setCtpForm({ ...ctpForm, tagsText: e.target.value })}
                  className="aps-input mt-1 w-full"
                />
              </label>

              <label className="inline-flex h-[38px] items-center gap-2 text-[13px] text-body px-1">
                <input
                  type="checkbox"
                  checked={ctpForm.is_non_standard}
                  onChange={(e) =>
                    setCtpForm({ ...ctpForm, is_non_standard: e.target.checked })
                  }
                />
                非标定制件
              </label>
            </div>
          </div>

          {ctpResult ? (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {renderCtpCard(ctpResult.conservative, false)}
              {renderCtpCard(ctpResult.aggressive, true)}
            </div>
          ) : (
            <div className="content-module py-16 text-center space-y-2">
              <div className="text-[15px] font-medium text-ink">
                输入新询单并点击右上角「测算可承诺交期（CTP）」
              </div>
              <p className="text-[13px] text-body-mid">
                并排输出「保守预估（零挤占老单）」与「激进预估（极限可承诺日）」，支持一键转正为正式工单。
              </p>
            </div>
          )}
        </>
      )}
    </div>
  );
};
