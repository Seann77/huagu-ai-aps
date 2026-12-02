import React, { useEffect, useMemo, useState } from 'react';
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
import { DateTimeInput } from '../components/DateTimeInput';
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

const isProductNonStandard = (p?: ProductItem | null) =>
  Boolean(p?.default_tags?.includes('非标') || p?.name?.includes('非标'));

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
  const [rushError, setRushError] = useState<string | null>(null);
  const [rushResult, setRushResult] = useState<RushInsertResponse | null>(null);

  // CTP form & result
  const [ctpForm, setCtpForm] = useState({
    customer_name: '宁波华翔汽配',
    customer_level: 'VIP',
    product_code: 'FG-AUTO-M12S',
    quantity: 2500,
    desired_due_date: '2026-12-02 17:00',
  });
  const [ctpLoading, setCtpLoading] = useState(false);
  const [ctpError, setCtpError] = useState<string | null>(null);
  const [ctpResult, setCtpResult] = useState<CtpResponse | null>(null);

  const [adoptingVid, setAdoptingVid] = useState<string | null>(null);

  const selectedCtpProduct = useMemo(
    () => products.find((p) => p.product_code === ctpForm.product_code) || null,
    [products, ctpForm.product_code]
  );
  const selectedCtpTags = selectedCtpProduct?.default_tags || [];
  const isSelectedCtpNonStandard = isProductNonStandard(selectedCtpProduct);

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
    setRushError(null);
    try {
      const res = await api.runRushInsert({
        order_id: rushOrderId,
        target_due_date: rushTargetDue,
        force_confirm_drawing: true,
      });
      setRushResult(res);
    } catch (err) {
      setRushError(err instanceof Error ? err.message : '紧急插单试算失败，请稍后重试');
    } finally {
      setRushLoading(false);
    }
  };

  const handleRunCtp = async () => {
    setCtpLoading(true);
    setCtpError(null);
    try {
      const res = await api.runCtp({
        customer_name: ctpForm.customer_name,
        customer_level: ctpForm.customer_level,
        product_code: ctpForm.product_code,
        quantity: Number(ctpForm.quantity),
        desired_due_date: ctpForm.desired_due_date,
        is_non_standard: isSelectedCtpNonStandard,
        tags: [...selectedCtpTags],
      });
      setCtpResult(res);
    } catch (err) {
      setCtpError(err instanceof Error ? err.message : '交期预估测算失败，请稍后重试');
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

  const renderRushCard = (card: RushModeResult, orderInfo?: OrderItem) => {
    const diffs = card.affected_diffs || [];
    const delayedCount = diffs.filter((d) => d.delta_minutes > 0).length;
    const earlierCount = diffs.filter((d) => d.delta_minutes < 0).length;

    return (
      <div className="content-module flex flex-col justify-between space-y-5">
        <div className="space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-[16px] font-medium text-ink">
                  {card.rush_order_id}
                  {orderInfo?.customer_name ? ` · ${orderInfo.customer_name}` : ''}
                </h3>
                <Badge variant="navy">急单优先插排</Badge>
                <Badge variant="neutral">已开工任务锁定保护</Badge>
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

          {/* 4 Core KPI Numbers */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="sub-surface py-3 px-4">
              <div className="text-[12px] text-body-mid">急单预计交付</div>
              <div
                className={`mt-1 text-[20px] font-medium leading-7 tabular-nums ${
                  card.rush_on_time ? 'text-success' : 'text-danger'
                }`}
              >
                {shortDateTime(card.rush_estimated_finish)}
              </div>
            </div>
            <div className="sub-surface py-3 px-4">
              <div className="text-[12px] text-body-mid">受影响老单数</div>
              <div
                className={`mt-1 text-[22px] font-medium leading-7 tabular-nums ${
                  card.affected_old_orders > 0 ? 'text-warning' : 'text-ink'
                }`}
              >
                {card.affected_old_orders} 单
              </div>
            </div>
            <div className="sub-surface py-3 px-4">
              <div className="text-[12px] text-body-mid">老单平均延期</div>
              <div className="mt-1 text-[20px] font-medium leading-7 text-ink tabular-nums">
                {card.avg_delay_minutes > 0 ? `+${formatMinutes(card.avg_delay_minutes)}` : '0m'}
              </div>
            </div>
            <div className="sub-surface py-3 px-4">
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
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-[13px] font-medium text-ink">受影响老单明细</div>
              <div className="flex items-center gap-1.5">
                {delayedCount > 0 && <Badge variant="warning">延期 {delayedCount} 单</Badge>}
                {earlierCount > 0 && <Badge variant="success">提前 {earlierCount} 单</Badge>}
              </div>
            </div>
            {diffs.length > 0 ? (
              <div className="overflow-x-auto overflow-y-hidden border border-hairline rounded-sm">
                <table className="w-full border-collapse text-left text-[13px]">
                  <thead>
                    <tr className="bg-canvas-soft text-body-mid border-b border-hairline text-[12px]">
                      <th className="py-2.5 px-3 font-normal">工单 / 客户</th>
                      <th className="py-2.5 px-3 font-normal">产品名称</th>
                      <th className="py-2.5 px-3 font-normal">基线完工</th>
                      <th className="py-2.5 px-3 font-normal">插单后完工</th>
                      <th className="py-2.5 px-3 font-normal text-right">变化</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-hairline">
                    {diffs.map((d) => (
                      <tr key={d.order_id} className="h-[42px]">
                        <td className="px-3 py-2 whitespace-nowrap">
                          <span className="font-medium text-ink tabular-nums">{d.order_id}</span>
                          <span className="ml-1.5 text-body-mid">{d.customer_name}</span>
                        </td>
                        <td className="px-3 py-2 text-body truncate max-w-[220px]">
                          {d.product_name}
                        </td>
                        <td className="px-3 py-2 text-body-mid tabular-nums whitespace-nowrap">
                          {shortDateTime(d.baseline_finish)}
                        </td>
                        <td className="px-3 py-2 text-ink tabular-nums whitespace-nowrap">
                          {shortDateTime(d.new_finish)}
                        </td>
                        <td
                          className={`px-3 py-2 text-right tabular-nums font-medium whitespace-nowrap ${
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
                对既有已排老单完工时间无推迟影响，可直接采纳发布。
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
            onClick={() => handleAdopt(card.version_id, `${card.mode_title} ${card.rush_order_id}`)}
          >
            <Check className="w-3.5 h-3.5" strokeWidth={1.5} />
            采纳并发布
          </Button>
        </div>
      </div>
    );
  };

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
            <div className="text-[12px] text-body-mid">可承诺交付日</div>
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
            <div className="overflow-x-auto overflow-y-hidden border border-hairline rounded-sm">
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
          onClick={() => handleAdopt(card.version_id, `交期预估·${card.mode_title}`)}
        >
          <Check className="w-3.5 h-3.5" strokeWidth={1.5} />
          转正工单并采纳发布
        </Button>
      </div>
    </div>
  );

  const rushPlan = rushResult?.plan ?? rushResult?.rescue ?? rushResult?.normal ?? null;
  const hasActiveDraft =
    (subTab === 'rush' && Boolean(rushPlan)) || (subTab === 'ctp' && Boolean(ctpResult));

  return (
    <div className="space-y-4">
      {hasActiveDraft && (
        <DraftPlanBanner
          title={subTab === 'rush' ? '当前为未发布插单试算方案' : '当前为未发布交期预估对比方案'}
          description="所有试算均在独立快照中演算，不影响车间正在执行的正式计划；确认方案后可点击「采纳并发布」。"
        />
      )}

      <PageHeader
        title="插单与模拟"
        subTabs={[
          {
            key: 'rush',
            label: '紧急插单',
            icon: <GitCompare className="w-4 h-4" strokeWidth={1.5} />,
          },
          {
            key: 'ctp',
            label: '交期预估',
            icon: <CalendarClock className="w-4 h-4" strokeWidth={1.5} />,
          },
        ]}
        activeSubTab={subTab}
        onSubTabChange={(k) => setSubTab(k as SimSubTab)}
        actions={
          subTab === 'rush' ? (
            <Button variant="primary" loading={rushLoading} onClick={handleRunRush}>
              <Play className="w-3.5 h-3.5" strokeWidth={1.5} />
              开始试算
            </Button>
          ) : (
            <Button variant="primary" loading={ctpLoading} onClick={handleRunCtp}>
              <Play className="w-3.5 h-3.5" strokeWidth={1.5} />
              开始预估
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

            <div className="w-[220px]">
              <span className="block text-[12px] text-body-mid mb-1">调整目标交付时间</span>
              <DateTimeInput
                value={rushTargetDue}
                onChange={setRushTargetDue}
                ariaLabel="调整目标交付时间"
              />
            </div>
          </div>

          {rushError && (
            <div className="rounded-sm border border-danger/30 bg-danger-soft px-4 py-3 text-[13px] text-danger">
              {rushError}
            </div>
          )}

          {/* Single Rush Simulation Result Card */}
          {rushPlan ? (
            renderRushCard(rushPlan, rushResult?.order_info)
          ) : (
            <div className="content-module py-16 text-center space-y-2">
              <div className="text-[15px] font-medium text-ink">
                选择目标急单并点击右上角「开始试算」
              </div>
              <p className="text-[13px] text-body-mid">
                系统将在保护已开工锁定任务的前提下优先插排该急单，量化评估急单预计交付日及对既有老单的顺延与换模影响。
              </p>
            </div>
          )}
        </>
      ) : (
        <>
          {/* CTP Parameter Bar */}
          <div className="content-module space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
              <label className="block">
                <span className="text-[12px] text-body-mid">询单客户</span>
                <input
                  value={ctpForm.customer_name}
                  onChange={(e) => setCtpForm({ ...ctpForm, customer_name: e.target.value })}
                  className="aps-input mt-1 w-full"
                />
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

            <div className="flex flex-wrap items-end gap-4 pt-1">
              <div className="w-[220px]">
                <span className="block text-[12px] text-body-mid mb-1">客户期望交期</span>
                <DateTimeInput
                  value={ctpForm.desired_due_date}
                  onChange={(next) => setCtpForm({ ...ctpForm, desired_due_date: next })}
                  ariaLabel="客户期望交期"
                />
              </div>

              {selectedCtpProduct && (
                <div className="flex-1 min-w-[260px]">
                  <span className="block text-[12px] text-body-mid mb-1">
                    产品特征标签（跟随所选产品）
                  </span>
                  <div className="flex min-h-[38px] flex-wrap items-center gap-1.5 rounded-sm border border-hairline bg-canvas-soft px-3 py-1.5">
                    {selectedCtpTags.length > 0 ? (
                      selectedCtpTags.map((tag) => (
                        <Badge key={tag} variant={tag === '非标' ? 'warning' : 'navy'}>
                          {tag}
                        </Badge>
                      ))
                    ) : (
                      <span className="text-[12px] text-mute">标准件（无特殊标签）</span>
                    )}
                    <span className="ml-auto text-[12px] text-body-mid">
                      材质：{selectedCtpProduct.material} · 模具族：{selectedCtpProduct.mold_family}
                    </span>
                  </div>
                </div>
              )}
            </div>
          </div>

          {ctpError && (
            <div className="rounded-sm border border-danger/30 bg-danger-soft px-4 py-3 text-[13px] text-danger">
              {ctpError}
            </div>
          )}

          {ctpResult ? (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {renderCtpCard(ctpResult.conservative, false)}
              {renderCtpCard(ctpResult.aggressive, true)}
            </div>
          ) : (
            <div className="content-module py-16 text-center space-y-2">
              <div className="text-[15px] font-medium text-ink">
                输入新询单并点击右上角「开始预估」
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
