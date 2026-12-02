import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Download,
  Eye,
  GitCompare,
  ListTree,
  Pencil,
  Play,
  Plus,
  Sparkles,
  Table2,
  Trash2,
  Upload,
} from 'lucide-react';
import { api } from '../api/client';
import { DateTimeInput } from '../components/DateTimeInput';
import { ExcelImportModal } from '../components/ExcelImportModal';
import {
  Badge,
  Button,
  ConfirmModal,
  Drawer,
  GrandchildTabs,
  Modal,
  PageHeader,
  RowAction,
} from '../components/ui';
import type {
  MainTabKey,
  OrderItem,
  OrdersListResponse,
  PlanTask,
  ProductItem,
  RoutingStep,
} from '../types/aps';
import {
  execStatusMeta,
  formatQty,
  orderStatusMeta,
  shortDateTime,
} from '../utils/format';

interface OrdersPageProps {
  initialStatusTab?: 'all' | 'pending_confirm' | 'scheduled';
  embedded?: boolean;
  createOrderSignal?: number;
  importExcelSignal?: number;
  products: ProductItem[];
  scheduling: boolean;
  refreshTick: number;
  onTriggerSchedule: () => void;
  onOpenAiOrderParser: () => void;
  onJumpRushInsert: (orderId: string) => void;
  onNavigate: (tab: MainTabKey, subTab?: string) => void;
  onDataMutated: (msg: string) => Promise<void>;
  onError: (msg: string) => void;
}

const DEFAULT_ORDER_FORM = {
  customer_name: '温州恒通汽配',
  product_code: 'FG-AUTO-M12S',
  quantity: 2000,
  due_date: '2026-12-02 17:00',
  is_urgent: false,
  drawing_confirmed: false,
  drawing_no: '',
};

const isProductNonStandard = (p?: ProductItem | null) =>
  Boolean(p?.default_tags?.includes('非标') || p?.name?.includes('非标'));

export const OrdersPage: React.FC<OrdersPageProps> = ({
  initialStatusTab = 'all',
  embedded = false,
  createOrderSignal = 0,
  importExcelSignal = 0,
  products,
  scheduling,
  refreshTick,
  onTriggerSchedule,
  onOpenAiOrderParser,
  onJumpRushInsert,
  onDataMutated,
  onError,
}) => {
  const [statusTab, setStatusTab] = useState<'all' | 'pending_confirm' | 'scheduled'>(
    initialStatusTab
  );
  const [viewMode, setViewMode] = useState<'orders' | 'details'>('orders');
  const [data, setData] = useState<OrdersListResponse | null>(null);
  const [loading, setLoading] = useState(false);

  const [detailOrder, setDetailOrder] = useState<OrderItem | null>(null);
  const [confirmTarget, setConfirmTarget] = useState<OrderItem | null>(null);
  const [confirmForm, setConfirmForm] = useState({
    drawing_no: '',
    operator: '工艺主管·陈工',
    note: '图号与工艺卡已核对确认，放行排产',
  });
  const [confirming, setConfirming] = useState(false);

  // Create / Edit Order Modal
  const [orderModalOpen, setOrderModalOpen] = useState(false);
  const [editingOrderId, setEditingOrderId] = useState<string | null>(null);
  const [savingOrder, setSavingOrder] = useState(false);
  const [orderForm, setOrderForm] = useState(DEFAULT_ORDER_FORM);

  // Excel Import Modal
  const [excelModalOpen, setExcelModalOpen] = useState(false);

  // Delete Confirm Modal
  const [deleteTarget, setDeleteTarget] = useState<OrderItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  const prevCreateSignal = useRef(createOrderSignal);
  const prevImportSignal = useRef(importExcelSignal);

  useEffect(() => {
    setStatusTab(initialStatusTab);
  }, [initialStatusTab]);

  useEffect(() => {
    if (createOrderSignal !== prevCreateSignal.current) {
      prevCreateSignal.current = createOrderSignal;
      if (createOrderSignal > 0) {
        const defaultProd =
          products.find((p) => p.product_code === DEFAULT_ORDER_FORM.product_code) ||
          products[0] ||
          null;
        const defaultProductCode = defaultProd?.product_code || DEFAULT_ORDER_FORM.product_code;
        setEditingOrderId(null);
        setOrderForm({
          ...DEFAULT_ORDER_FORM,
          product_code: defaultProductCode,
          drawing_confirmed: !isProductNonStandard(defaultProd),
          drawing_no: '',
        });
        setOrderModalOpen(true);
      }
    }
  }, [createOrderSignal, products]);

  useEffect(() => {
    if (importExcelSignal !== prevImportSignal.current) {
      prevImportSignal.current = importExcelSignal;
      if (importExcelSignal > 0) {
        setExcelModalOpen(true);
      }
    }
  }, [importExcelSignal]);

  const loadOrders = async () => {
    setLoading(true);
    try {
      const res = await api.getOrders(statusTab);
      setData(res);
    } catch (err) {
      onError(err instanceof Error ? err.message : '加载工单列表失败');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadOrders();
  }, [statusTab, refreshTick]);

  const flatDetails = useMemo(() => {
    if (!data) return [];
    const rows: { order: OrderItem; task: PlanTask | null; routingStep?: RoutingStep }[] = [];
    for (const o of data.items) {
      if (o.tasks.length > 0) {
        for (const t of o.tasks) rows.push({ order: o, task: t });
      } else {
        for (const r of o.routing) rows.push({ order: o, task: null, routingStep: r });
      }
    }
    return rows;
  }, [data]);

  const openConfirmModal = (order: OrderItem) => {
    setConfirmTarget(order);
    setConfirmForm({
      drawing_no: order.drawing_no || `DWG-${order.mold_family || 'CONFIRMED'}-B`,
      operator: '工艺主管·陈工',
      note: '图号与工艺卡已核对确认，放行排产',
    });
  };

  const handleConfirmSubmit = async () => {
    if (!confirmTarget) return;
    setConfirming(true);
    try {
      await api.confirmOrder(confirmTarget.id, {
        operator: confirmForm.operator,
        note: confirmForm.note,
        drawing_no: confirmForm.drawing_no,
        confirm_drawing: true,
        confirm_checklist: true,
        confirm_material: true,
      });
      const oid = confirmTarget.id;
      setConfirmTarget(null);
      if (detailOrder?.id === oid) setDetailOrder(null);
      await onDataMutated(`工单 ${oid} 已确认放行并留痕，点击「立即排产」即可入排`);
    } catch (err) {
      onError(err instanceof Error ? err.message : '确认放行失败');
    } finally {
      setConfirming(false);
    }
  };

  const selectedProduct = useMemo(
    () => products.find((p) => p.product_code === orderForm.product_code) || null,
    [products, orderForm.product_code]
  );
  const selectedProductTags = selectedProduct?.default_tags || [];
  const isSelectedNonStandard = isProductNonStandard(selectedProduct);

  const openCreateOrderModal = () => {
    const defaultProd =
      products.find((p) => p.product_code === DEFAULT_ORDER_FORM.product_code) ||
      products[0] ||
      null;
    const defaultProductCode = defaultProd?.product_code || DEFAULT_ORDER_FORM.product_code;
    setEditingOrderId(null);
    setOrderForm({
      ...DEFAULT_ORDER_FORM,
      product_code: defaultProductCode,
      drawing_confirmed: !isProductNonStandard(defaultProd),
      drawing_no: '',
    });
    setOrderModalOpen(true);
  };

  const openEditOrderModal = (order: OrderItem) => {
    const prod = products.find((p) => p.product_code === order.product_code) || null;
    const isNS = isProductNonStandard(prod) || order.is_non_standard;
    setEditingOrderId(order.id);
    setOrderForm({
      customer_name: order.customer_name,
      product_code: order.product_code,
      quantity: order.quantity,
      due_date: order.due_date,
      is_urgent: order.is_urgent,
      drawing_confirmed: isNS ? order.drawing_confirmed : true,
      drawing_no: isNS && order.drawing_confirmed ? order.drawing_no || '' : '',
    });
    setOrderModalOpen(true);
  };

  const handleSubmitOrder = async () => {
    if (!orderForm.customer_name.trim()) {
      onError('请填写客户名称');
      return;
    }
    if (!orderForm.quantity || Number(orderForm.quantity) <= 0) {
      onError('请填写有效的订单数量');
      return;
    }
    if (isSelectedNonStandard && orderForm.drawing_confirmed && !orderForm.drawing_no.trim()) {
      onError('已选择「已签认图纸」，请填写确认图号 / 工艺卡号');
      return;
    }
    setSavingOrder(true);
    try {
      const tags = [...selectedProductTags];
      const finalDrawingConfirmed = isSelectedNonStandard ? orderForm.drawing_confirmed : true;
      const finalDrawingNo =
        isSelectedNonStandard && orderForm.drawing_confirmed ? orderForm.drawing_no.trim() : '';

      if (editingOrderId) {
        await api.updateOrder(editingOrderId, {
          customer_name: orderForm.customer_name.trim(),
          product_code: orderForm.product_code,
          quantity: Number(orderForm.quantity),
          due_date: orderForm.due_date.trim(),
          is_non_standard: isSelectedNonStandard,
          is_urgent: orderForm.is_urgent,
          drawing_confirmed: finalDrawingConfirmed,
          drawing_no: finalDrawingNo,
          tags,
        });
        const oid = editingOrderId;
        setOrderModalOpen(false);
        setEditingOrderId(null);
        if (detailOrder?.id === oid) setDetailOrder(null);
        await onDataMutated(`已更新生产工单 ${oid}`);
      } else {
        const res = await api.createOrder({
          source: 'manual',
          customer_name: orderForm.customer_name.trim(),
          customer_level: 'A',
          product_code: orderForm.product_code,
          quantity: Number(orderForm.quantity),
          due_date: orderForm.due_date.trim(),
          is_non_standard: isSelectedNonStandard,
          is_urgent: orderForm.is_urgent,
          drawing_confirmed: finalDrawingConfirmed,
          drawing_no: finalDrawingNo,
          tags,
        });
        setOrderModalOpen(false);
        await onDataMutated(
          res.status === 'pending_confirm'
            ? `已建单 ${res.order_id}，触发门禁进入「待确认」`
            : `已新建工单 ${res.order_id}`
        );
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : '保存工单失败');
    } finally {
      setSavingOrder(false);
    }
  };

  const handleConfirmDeleteOrder = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const oid = deleteTarget.id;
      await api.deleteOrder(oid);
      setDeleteTarget(null);
      if (detailOrder?.id === oid) setDetailOrder(null);
      await onDataMutated(`已删除生产工单 ${oid}`);
    } catch (err) {
      setDeleteTarget(null);
      onError(err instanceof Error ? err.message : '删除工单失败');
    } finally {
      setDeleting(false);
    }
  };

  const counts = data?.counts || { all: 0, pending_confirm: 0, scheduled: 0, pending_schedule: 0 };

  return (
    <div className="space-y-4">
      {!embedded && (
        <PageHeader
          title="生产工单"
          subTabs={[
            {
              key: 'all',
              label: '全部工单',
              icon: <ClipboardList className="w-4 h-4" strokeWidth={1.5} />,
              badge: counts.all,
              badgeVariant: 'neutral',
            },
            {
              key: 'pending_confirm',
              label: '待确认',
              icon: <AlertTriangle className="w-4 h-4" strokeWidth={1.5} />,
              badge: counts.pending_confirm,
              badgeVariant: counts.pending_confirm > 0 ? 'warning' : 'neutral',
            },
            {
              key: 'scheduled',
              label: '已排产',
              icon: <CheckCircle2 className="w-4 h-4" strokeWidth={1.5} />,
              badge: counts.scheduled,
              badgeVariant: 'neutral',
            },
          ]}
          activeSubTab={statusTab}
          onSubTabChange={(k) => setStatusTab(k as 'all' | 'pending_confirm' | 'scheduled')}
          actions={
            <>
              <Button variant="secondary" onClick={() => setExcelModalOpen(true)}>
                <Upload className="w-3.5 h-3.5" strokeWidth={1.5} />
                Excel 导入
              </Button>
              <a
                href={api.ordersExportUrl()}
                className="inline-flex h-[38px] items-center gap-1.5 rounded-pill border border-hairline bg-canvas-card px-4 text-[14px] font-medium text-ink hover:bg-canvas-soft whitespace-nowrap transition-colors"
              >
                <Download className="w-3.5 h-3.5" strokeWidth={1.5} />
                导出工单
              </a>
              <Button variant="secondary" onClick={openCreateOrderModal}>
                <Plus className="w-3.5 h-3.5" strokeWidth={1.5} />
                手动新增
              </Button>
              <Button variant="outline" onClick={onOpenAiOrderParser}>
                <Sparkles className="w-3.5 h-3.5" strokeWidth={1.5} />
                AI 文本建单
              </Button>
              <Button
                variant="outline"
                onClick={() => onJumpRushInsert(data?.items[0]?.id || 'WO-2611-006')}
              >
                <GitCompare className="w-3.5 h-3.5" strokeWidth={1.5} />
                紧急插单
              </Button>
              <Button variant="primary" loading={scheduling} onClick={onTriggerSchedule}>
                <Play className="w-3.5 h-3.5" strokeWidth={1.5} />
                立即排产
              </Button>
            </>
          }
        />
      )}

      {/* Main White Module */}
      <div className="content-module space-y-4">
        {embedded ? (
          <GrandchildTabs
            tabs={[
              { key: 'all', label: '全部工单', count: counts.all },
              {
                key: 'pending_confirm',
                label: '待确认',
                count: counts.pending_confirm,
                badgeVariant: counts.pending_confirm > 0 ? 'warning' : 'neutral',
              },
              { key: 'scheduled', label: '已排产', count: counts.scheduled },
            ]}
            activeKey={statusTab}
            onChange={(k) => setStatusTab(k as 'all' | 'pending_confirm' | 'scheduled')}
            rightExtra={
              <div
                role="group"
                aria-label="工单列表视图模式"
                className="inline-flex h-[30px] items-center rounded-pill border border-hairline bg-canvas-soft p-0.5 text-[12px]"
              >
                <button
                  type="button"
                  onClick={() => setViewMode('orders')}
                  className={`inline-flex h-[24px] items-center gap-1.5 rounded-pill px-2.5 font-medium transition-colors cursor-pointer ${
                    viewMode === 'orders'
                      ? 'bg-canvas-card text-primary border border-hairline/80'
                      : 'text-body-mid hover:text-ink border border-transparent'
                  }`}
                >
                  <Table2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                  <span>工单视图</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('details')}
                  className={`inline-flex h-[24px] items-center gap-1.5 rounded-pill px-2.5 font-medium transition-colors cursor-pointer ${
                    viewMode === 'details'
                      ? 'bg-canvas-card text-primary border border-hairline/80'
                      : 'text-body-mid hover:text-ink border border-transparent'
                  }`}
                >
                  <ListTree className="w-3.5 h-3.5" strokeWidth={1.5} />
                  <span>工序明细</span>
                </button>
              </div>
            }
          />
        ) : (
          <GrandchildTabs
            tabs={[
              { key: 'orders', label: '工单视图', count: data?.items.length ?? 0 },
              { key: 'details', label: '工序明细视图', count: flatDetails.length },
            ]}
            activeKey={viewMode}
            onChange={(k) => setViewMode(k as 'orders' | 'details')}
            rightExtra={
              <span className="tabular-nums">
                {viewMode === 'orders'
                  ? `共 ${data?.items.length ?? 0} 张工单`
                  : `共 ${flatDetails.length} 道工序明细`}
              </span>
            }
          />
        )}

        {/* Orders Table (6 core columns, 48px row height) */}
        {viewMode === 'orders' ? (
          <div className="overflow-x-auto overflow-y-hidden">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="bg-canvas-soft text-[12px] text-body-mid border-y border-hairline">
                  <th className="py-2.5 px-3 font-normal whitespace-nowrap">工单编码 / 客户</th>
                  <th className="py-2.5 px-3 font-normal whitespace-nowrap">产品与特征标签</th>
                  <th className="py-2.5 px-3 font-normal text-right whitespace-nowrap">数量</th>
                  <th className="py-2.5 px-3 font-normal whitespace-nowrap">约定交期 / 预计完工</th>
                  <th className="py-2.5 px-3 font-normal whitespace-nowrap">状态与门禁说明</th>
                  <th className="py-2.5 px-3 font-normal text-right whitespace-nowrap">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline text-[14px]">
                {loading && !data ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-body-mid">
                      加载工单中...
                    </td>
                  </tr>
                ) : data && data.items.length > 0 ? (
                  data.items.map((o) => {
                    const st = orderStatusMeta(o.status);
                    const isBlocked = o.status === 'pending_confirm';
                    return (
                      <tr
                        key={o.id}
                        onClick={() => setDetailOrder(o)}
                        className={`min-h-[48px] cursor-pointer transition-colors ${
                          isBlocked
                            ? 'bg-warning-soft/45 hover:bg-warning-soft/75'
                            : 'hover:bg-canvas-soft/60'
                        }`}
                      >
                        <td className="px-3 py-3 whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
                            <span className="font-medium text-ink tabular-nums">{o.id}</span>
                            {o.is_urgent && <Badge variant="sunset">加急</Badge>}
                          </div>
                          <div className="text-[12px] text-body-mid mt-0.5">
                            {o.customer_name}
                          </div>
                        </td>

                        <td className="px-3 py-3">
                          <div className="text-ink">{o.product_name}</div>
                          <div className="mt-1 flex flex-wrap gap-1">
                            {o.tags.slice(0, 4).map((t) => (
                              <Badge key={t} variant={t === '非标' ? 'warning' : 'neutral'}>
                                {t}
                              </Badge>
                            ))}
                          </div>
                        </td>

                        <td className="px-3 py-3 text-right text-ink tabular-nums whitespace-nowrap">
                          {formatQty(o.quantity)} 件
                        </td>

                        <td className="px-3 py-3 text-[13px] tabular-nums whitespace-nowrap">
                          <div className="text-ink">约定：{shortDateTime(o.due_date)}</div>
                          <div
                            className={`text-[12px] mt-0.5 ${
                              o.is_late ? 'text-danger font-medium' : 'text-body-mid'
                            }`}
                          >
                            预计：{o.predicted_finish ? shortDateTime(o.predicted_finish) : '待入排'}
                          </div>
                        </td>

                        <td className="px-3 py-3">
                          <div className="flex items-center gap-1.5">
                            <Badge variant={st.variant}>{st.label}</Badge>
                            {o.is_late && <Badge variant="danger">交期风险</Badge>}
                          </div>
                          {isBlocked && o.block_reasons.length > 0 && (
                            <div className="mt-1 flex items-start gap-1 text-[12px] text-warning max-w-[260px]">
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" strokeWidth={1.5} />
                              <span className="line-clamp-2">
                                {o.block_reasons
                                  .map((r) => `[${r.rule_code}] ${r.reason}`)
                                  .join('；')}
                              </span>
                            </div>
                          )}
                        </td>

                        <td
                          className="px-3 py-3 text-right whitespace-nowrap"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="inline-flex items-center justify-end gap-0.5">
                            {isBlocked && (
                              <RowAction
                                icon={<CheckCircle2 className="w-3.5 h-3.5" strokeWidth={1.5} />}
                                onClick={() => openConfirmModal(o)}
                              >
                                确认放行
                              </RowAction>
                            )}
                            <RowAction
                              icon={<Pencil className="w-3.5 h-3.5" strokeWidth={1.5} />}
                              onClick={() => openEditOrderModal(o)}
                            >
                              编辑
                            </RowAction>
                            <RowAction
                              icon={<GitCompare className="w-3.5 h-3.5" strokeWidth={1.5} />}
                              onClick={() => onJumpRushInsert(o.id)}
                            >
                              插单
                            </RowAction>
                            <RowAction
                              icon={<Eye className="w-3.5 h-3.5" strokeWidth={1.5} />}
                              onClick={() => setDetailOrder(o)}
                            >
                              详情
                            </RowAction>
                            <RowAction
                              tone="danger"
                              icon={<Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />}
                              onClick={() => setDeleteTarget(o)}
                            >
                              删除
                            </RowAction>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td colSpan={6} className="py-12 text-center text-body-mid">
                      当前筛选条件下暂无工单
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        ) : (
          /* Process Details View */
          <div className="overflow-x-auto overflow-y-hidden">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="bg-canvas-soft text-[12px] text-body-mid border-y border-hairline">
                  <th className="py-2.5 px-3 font-normal">工单号</th>
                  <th className="py-2.5 px-3 font-normal">工序号 / 名称</th>
                  <th className="py-2.5 px-3 font-normal">分配机台</th>
                  <th className="py-2.5 px-3 font-normal">加工时段</th>
                  <th className="py-2.5 px-3 font-normal">换模 / 加工</th>
                  <th className="py-2.5 px-3 font-normal">状态</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-hairline text-[13px]">
                {flatDetails.map((row, idx) => {
                  const t = row.task;
                  const step = 'routingStep' in row ? row.routingStep : undefined;
                  return (
                    <tr
                      key={`${row.order.id}-${t ? t.seq : step?.seq}-${idx}`}
                      className="h-[46px] hover:bg-canvas-soft/60"
                    >
                      <td className="px-3 py-2 font-medium text-ink tabular-nums">
                        {row.order.id}
                      </td>
                      <td className="px-3 py-2 text-ink">
                        <span className="text-body-mid tabular-nums mr-1.5">
                          #{t ? t.seq : step?.seq}
                        </span>
                        {t ? t.op_name : step?.op_name}
                      </td>
                      <td className="px-3 py-2 text-body">
                        {t ? `${t.machine_code} ${t.machine_name}` : `默认组：${step?.machine_group}`}
                      </td>
                      <td className="px-3 py-2 text-body tabular-nums">
                        {t ? `${shortDateTime(t.process_start)} – ${shortDateTime(t.process_end)}` : '未入排'}
                      </td>
                      <td className="px-3 py-2 text-body tabular-nums">
                        {t
                          ? `换模 ${t.setup_minutes}m / 加工 ${t.process_minutes}m`
                          : `节拍 ${step?.std_min_per_k}m/千件`}
                      </td>
                      <td className="px-3 py-2">
                        {t ? (
                          <Badge variant={execStatusMeta(t.execution_status).variant}>
                            {execStatusMeta(t.execution_status).label}
                          </Badge>
                        ) : (
                          <Badge variant="warning">待确认/待排</Badge>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Right 400px Order Detail Drawer */}
      <Drawer
        open={Boolean(detailOrder)}
        title={detailOrder ? `${detailOrder.id} 工单详情` : ''}
        subtitle={
          detailOrder
            ? `${detailOrder.customer_name} · ${detailOrder.product_name}`
            : undefined
        }
        onClose={() => setDetailOrder(null)}
        footer={
          detailOrder && (
            <>
              {detailOrder.status === 'pending_confirm' && (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => openConfirmModal(detailOrder)}
                >
                  确认放行
                </Button>
              )}
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  const target = detailOrder;
                  setDetailOrder(null);
                  openEditOrderModal(target);
                }}
              >
                编辑工单
              </Button>
              <Button variant="secondary" size="sm" onClick={() => setDetailOrder(null)}>
                关闭
              </Button>
            </>
          )
        }
      >
        {detailOrder && (
          <>
            <div className="sub-surface space-y-2 text-[13px]">
              <div className="flex justify-between">
                <span className="text-body-mid">产品 / 模具族</span>
                <span className="text-ink">
                  {detailOrder.product_code} · {detailOrder.mold_family}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-body-mid">数量 / 原料材质</span>
                <span className="text-ink tabular-nums">
                  {formatQty(detailOrder.quantity)} 件 · {detailOrder.material}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-body-mid">约定交期</span>
                <span className="text-ink tabular-nums">{shortDateTime(detailOrder.due_date)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-body-mid">计划完工 / 预计完工</span>
                <span className="text-ink tabular-nums">
                  {shortDateTime(detailOrder.planned_finish)} /{' '}
                  {shortDateTime(detailOrder.predicted_finish)}
                </span>
              </div>
              {detailOrder.is_non_standard && (
                <div className="flex justify-between">
                  <span className="text-body-mid">非标图纸状态</span>
                  <span className="text-ink">
                    {detailOrder.drawing_confirmed
                      ? `已签认（${detailOrder.drawing_no || '—'}）`
                      : '待工艺确认'}
                  </span>
                </div>
              )}
              <div className="pt-1 flex flex-wrap gap-1.5">
                {detailOrder.tags.map((t) => (
                  <Badge key={t} variant="navy">
                    {t}
                  </Badge>
                ))}
              </div>
            </div>

            {detailOrder.block_reasons.length > 0 && (
              <div className="rounded-sm border border-warning bg-warning-soft p-3 text-[13px] space-y-1">
                <div className="font-medium text-warning">门禁拦截说明</div>
                {detailOrder.block_reasons.map((b, i) => (
                  <div key={i} className="text-body">
                    [{b.rule_code}] {b.reason}
                  </div>
                ))}
              </div>
            )}

            {/* 7-8 道工序链 */}
            <div className="space-y-2">
              <div className="text-[14px] font-medium text-ink">
                完整工艺工序链（{detailOrder.routing.length} 道）
              </div>
              <div className="rounded-sm border border-hairline divide-y divide-hairline">
                {detailOrder.routing.map((step) => {
                  const matchedTask = detailOrder.tasks.find((t) => t.seq === step.seq);
                  return (
                    <div
                      key={step.seq}
                      className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-[13px]"
                    >
                      <div className="min-w-0">
                        <div className="text-ink font-medium">
                          <span className="text-body-mid tabular-nums mr-1.5">#{step.seq}</span>
                          {step.op_name}
                        </div>
                        <div className="text-[12px] text-body-mid tabular-nums">
                          {matchedTask
                            ? `${matchedTask.machine_code} · ${shortDateTime(matchedTask.process_start)}–${shortDateTime(matchedTask.process_end)}`
                            : `标准机台组：${step.machine_group}（${step.std_min_per_k}m/千件）`}
                        </div>
                      </div>
                      {matchedTask ? (
                        <Badge variant={execStatusMeta(matchedTask.execution_status).variant}>
                          {execStatusMeta(matchedTask.execution_status).label}
                        </Badge>
                      ) : detailOrder.tasks.length > 0 ? (
                        <Badge variant="neutral">规则跳过</Badge>
                      ) : (
                        <Badge variant="neutral">未排程</Badge>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* 人工确认与操作留痕日志 */}
            <div className="space-y-2">
              <div className="text-[14px] font-medium text-ink">人工确认与操作留痕</div>
              {detailOrder.confirm_logs && detailOrder.confirm_logs.length > 0 ? (
                <div className="space-y-2">
                  {detailOrder.confirm_logs.map((log) => (
                    <div
                      key={log.id}
                      className="rounded-sm border border-hairline bg-canvas-soft px-3 py-2 text-[12px]"
                    >
                      <div className="flex justify-between text-body-mid tabular-nums">
                        <span>{log.operator}</span>
                        <span>{log.created_at}</span>
                      </div>
                      <div className="mt-1 text-ink">{log.summary}</div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-[13px] text-body-mid">暂无人工确认记录</div>
              )}
            </div>
          </>
        )}
      </Drawer>

      {/* Confirm Order Gate Modal */}
      <Modal
        open={Boolean(confirmTarget)}
        title={`门禁人工确认放行 · ${confirmTarget?.id || ''}`}
        subtitle="确认图号与核查项后将写入留痕日志，并放行至待排产状态"
        onClose={() => setConfirmTarget(null)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmTarget(null)}>
              取消
            </Button>
            <Button variant="primary" loading={confirming} onClick={handleConfirmSubmit}>
              确认放行并留痕
            </Button>
          </>
        }
      >
        {confirmTarget && (
          <div className="space-y-4 text-[13px]">
            <div className="rounded-sm border border-warning bg-warning-soft px-3.5 py-2.5 text-body">
              <div className="font-medium text-warning mb-1">拦截依据</div>
              {confirmTarget.block_reasons.map((b, i) => (
                <div key={i}>
                  [{b.rule_code}] {b.reason}
                </div>
              ))}
            </div>

            <div className="space-y-3">
              <label className="block">
                <span className="text-body-mid">确认后图号 / 工艺卡版本</span>
                <input
                  value={confirmForm.drawing_no}
                  onChange={(e) => setConfirmForm({ ...confirmForm, drawing_no: e.target.value })}
                  className="aps-input mt-1 w-full"
                />
              </label>
              <label className="block">
                <span className="text-body-mid">确认人</span>
                <input
                  value={confirmForm.operator}
                  onChange={(e) => setConfirmForm({ ...confirmForm, operator: e.target.value })}
                  className="aps-input mt-1 w-full"
                />
              </label>
              <label className="block">
                <span className="text-body-mid">确认备注（永久留痕）</span>
                <textarea
                  rows={2}
                  value={confirmForm.note}
                  onChange={(e) => setConfirmForm({ ...confirmForm, note: e.target.value })}
                  className="aps-input mt-1 w-full"
                />
              </label>
            </div>
          </div>
        )}
      </Modal>

      {/* Create / Edit Production Order Modal */}
      <Modal
        open={orderModalOpen}
        title={editingOrderId ? `编辑生产工单 · ${editingOrderId}` : '新建生产工单'}
        subtitle={
          editingOrderId
            ? '修改工单交期、数量或优先级后，请重新排产更新甘特图'
            : '选择产品后自动带出工艺特征标签，非标产品可设置图纸确认状态'
        }
        onClose={() => !savingOrder && setOrderModalOpen(false)}
        footer={
          <>
            <Button
              variant="secondary"
              disabled={savingOrder}
              onClick={() => setOrderModalOpen(false)}
            >
              取消
            </Button>
            <Button variant="primary" loading={savingOrder} onClick={handleSubmitOrder}>
              {editingOrderId ? '保存修改' : '确认建单'}
            </Button>
          </>
        }
      >
        <div className="space-y-3.5 text-[13px]">
          <label className="block">
            <span className="text-body-mid">客户名称 *</span>
            <input
              value={orderForm.customer_name}
              onChange={(e) => setOrderForm({ ...orderForm, customer_name: e.target.value })}
              placeholder="输入客户名称"
              className="aps-input mt-1 w-full"
            />
          </label>

          <div className="space-y-2">
            <label className="block">
              <span className="text-body-mid">产品编码与名称 *</span>
              <select
                value={orderForm.product_code}
                onChange={(e) => {
                  const nextCode = e.target.value;
                  const nextProd = products.find((p) => p.product_code === nextCode) || null;
                  const nextIsNS = isProductNonStandard(nextProd);
                  setOrderForm((prev) => ({
                    ...prev,
                    product_code: nextCode,
                    drawing_confirmed: nextIsNS
                      ? isSelectedNonStandard
                        ? prev.drawing_confirmed
                        : false
                      : true,
                    drawing_no: nextIsNS && isSelectedNonStandard ? prev.drawing_no : '',
                  }));
                }}
                className="aps-select mt-1 w-full"
              >
                {products.map((p) => (
                  <option key={p.product_code} value={p.product_code}>
                    {p.product_code} · {p.name}
                  </option>
                ))}
              </select>
            </label>

            {selectedProduct && (
              <div className="rounded-sm border border-hairline bg-canvas-soft px-3 py-2.5 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                  <span className="text-body-mid">
                    模具族：<span className="text-ink tabular-nums">{selectedProduct.mold_family}</span>
                  </span>
                  <span className="text-body-mid">
                    材质：<span className="text-ink">{selectedProduct.material}</span>
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[12px] text-body-mid">产品特征标签</span>
                  <div className="flex flex-wrap items-center justify-end gap-1.5">
                    {selectedProductTags.length > 0 ? (
                      selectedProductTags.map((tag) => (
                        <Badge key={tag} variant={tag === '非标' ? 'warning' : 'navy'}>
                          {tag}
                        </Badge>
                      ))
                    ) : (
                      <span className="text-[12px] text-mute">无特殊标签</span>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-body-mid">订单数量（件）*</span>
              <input
                type="number"
                min={1}
                step={100}
                value={orderForm.quantity}
                onChange={(e) =>
                  setOrderForm({ ...orderForm, quantity: Number(e.target.value) })
                }
                className="aps-input mt-1 w-full tabular-nums"
              />
            </label>
            <div className="block">
              <span className="block text-body-mid mb-1">约定交期 *</span>
              <DateTimeInput
                value={orderForm.due_date}
                onChange={(next) => setOrderForm({ ...orderForm, due_date: next })}
                ariaLabel="约定交期"
              />
            </div>
          </div>

          {/* 工单优先级 */}
          <div className="space-y-1.5">
            <span className="block text-body-mid">工单优先级</span>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setOrderForm({ ...orderForm, is_urgent: false })}
                className={`h-[34px] rounded-xs border px-3 text-[13px] font-medium transition-colors cursor-pointer ${
                  !orderForm.is_urgent
                    ? 'border-primary bg-primary-soft text-primary'
                    : 'border-hairline bg-canvas-card text-body hover:bg-canvas-soft'
                }`}
              >
                普通工单
              </button>
              <button
                type="button"
                onClick={() => setOrderForm({ ...orderForm, is_urgent: true })}
                className={`h-[34px] rounded-xs border px-3 text-[13px] font-medium transition-colors cursor-pointer ${
                  orderForm.is_urgent
                    ? 'border-sunset bg-sunset-soft text-sunset'
                    : 'border-hairline bg-canvas-card text-body hover:bg-canvas-soft'
                }`}
              >
                加急工单（优先排产）
              </button>
            </div>
            <p className={`text-[12px] leading-5 ${orderForm.is_urgent ? 'text-sunset' : 'text-body-mid'}`}>
              {orderForm.is_urgent
                ? '排单逻辑：在保护已开工任务的前提下，优先于普通工单分配机台并尽早完工，甘特图高亮标示。'
                : '排单逻辑：按当前排产策略（交期/效率/均衡）正常参与排程优化。'}
            </p>
          </div>

          {/* 仅非标产品自动展开的图纸确认状态区 */}
          {isSelectedNonStandard && (
            <div className="rounded-sm border border-hairline bg-canvas-soft/75 p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[13px] font-medium text-ink">非标图纸状态</span>
                <Badge variant="warning">随非标产品触发</Badge>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setOrderForm({ ...orderForm, drawing_confirmed: false, drawing_no: '' })
                  }
                  className={`h-[34px] rounded-xs border px-3 text-[13px] font-medium transition-colors cursor-pointer ${
                    !orderForm.drawing_confirmed
                      ? 'border-warning bg-warning-soft text-warning'
                      : 'border-hairline bg-canvas-card text-body hover:bg-canvas-soft'
                  }`}
                >
                  待工艺确认
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setOrderForm({
                      ...orderForm,
                      drawing_confirmed: true,
                      drawing_no:
                        orderForm.drawing_no ||
                        `DWG-${selectedProduct?.mold_family || 'NS'}-REV1`,
                    })
                  }
                  className={`h-[34px] rounded-xs border px-3 text-[13px] font-medium transition-colors cursor-pointer ${
                    orderForm.drawing_confirmed
                      ? 'border-primary bg-primary-soft text-primary'
                      : 'border-hairline bg-canvas-card text-body hover:bg-canvas-soft'
                  }`}
                >
                  已签认图纸
                </button>
              </div>

              {orderForm.drawing_confirmed ? (
                <label className="block">
                  <span className="text-[12px] text-body-mid">确认图号 / 工艺卡号 *</span>
                  <input
                    value={orderForm.drawing_no}
                    onChange={(e) => setOrderForm({ ...orderForm, drawing_no: e.target.value })}
                    placeholder="如 DWG-M12S-REV3"
                    className="aps-input mt-1 w-full bg-canvas-card"
                  />
                </label>
              ) : (
                <p className="text-[12px] leading-5 text-body-mid">
                  开启非标门禁规则时，本单将先进入「待确认」列表；工艺确认放行时再补录正式图号。
                </p>
              )}
            </div>
          )}
        </div>
      </Modal>

      {/* Excel Import Modal */}
      <ExcelImportModal
        open={excelModalOpen}
        kind="orders"
        title="导入生产工单"
        onClose={() => setExcelModalOpen(false)}
        onImported={onDataMutated}
        onError={onError}
      />

      {/* Delete Order Confirm Modal */}
      <ConfirmModal
        open={Boolean(deleteTarget)}
        title={`删除生产工单 · ${deleteTarget?.id || ''}`}
        description={
          deleteTarget
            ? `确定要删除工单「${deleteTarget.id}（${deleteTarget.customer_name} · ${deleteTarget.product_name}）」吗？若存在已开工锁定工序，系统将拒绝删除。`
            : ''
        }
        loading={deleting}
        onConfirm={handleConfirmDeleteOrder}
        onClose={() => !deleting && setDeleteTarget(null)}
      />
    </div>
  );
};
