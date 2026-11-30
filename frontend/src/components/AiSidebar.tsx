import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  FileText,
  Loader2,
  MessageSquare,
  Send,
  ShieldPlus,
  Sparkles,
} from 'lucide-react';
import { api } from '../api/client';
import type {
  AiAlertItem,
  DraftOrder,
  DraftRule,
  MainTabKey,
  ProductItem,
  ThinkingStep,
} from '../types/aps';
import {
  formatRuleAction,
  formatRuleCondition,
  ruleCategoryMeta,
} from '../utils/format';
import { Badge, Button } from './ui';

export type AiMode = 'chat' | 'order' | 'rule';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text?: string;
  evidence?: { type: string; ref: string; text: string }[];
  suggestedAction?: { label: string; tab: MainTabKey } | null;
  draftOrder?: DraftOrder;
  draftOrderConfirmed?: boolean;
  draftOrderCreatedId?: string;
  draftRule?: DraftRule;
  draftRuleConfirmed?: boolean;
  draftRuleCreatedCode?: string;
  thinkingSteps?: ThinkingStep[];
  thinkingTitle?: string;
}

interface AiSidebarProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
  alerts: AiAlertItem[];
  products: ProductItem[];
  scheduling: boolean;
  latestThinking: {
    id: number;
    title: string;
    steps: ThinkingStep[];
  } | null;
  externalModeRequest: { id: number; mode: AiMode; prefill?: string } | null;
  resetSignal?: number;
  onNavigate: (tab: MainTabKey, subTab?: string) => void;
  onTriggerSchedule: (sceneType?: 'SCHEDULE' | 'RESCHEDULE') => void;
  onDataMutated: (toastMsg: string) => Promise<void>;
}

const SAMPLE_ORDER_TEXT =
  '台州吉利急单：非标带台阶M12汽配螺栓2000件，12月2日下午5点前交货，图纸修订版刚发微信还没正式签认图号，要求走精密线抓紧排！';

const SAMPLE_RULE_TEXT =
  '带防松涂层的出口欧盟订单，在冷镦成型工序只能使用H2机台，防止螺纹精度超差';

export const AiSidebar: React.FC<AiSidebarProps> = ({
  collapsed,
  onToggleCollapse,
  alerts,
  products,
  scheduling,
  latestThinking,
  externalModeRequest,
  resetSignal = 0,
  onNavigate,
  onTriggerSchedule,
  onDataMutated,
}) => {
  const [mode, setMode] = useState<AiMode>('chat');
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: '您好，我是华固 AI 排产助手。排产计算由本地确定性求解引擎完成；我可帮您清洗非标急单、将口述经验转为结构化规则草稿，或基于当前计划快照做白盒溯源问答。',
    },
  ]);

  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (latestThinking && latestThinking.steps.length > 0) {
      setMessages((prev) => [
        ...prev,
        {
          id: `think-${latestThinking.id}`,
          role: 'assistant',
          thinkingTitle: latestThinking.title,
          thinkingSteps: latestThinking.steps,
        },
      ]);
    }
  }, [latestThinking]);

  useEffect(() => {
    if (externalModeRequest) {
      setMode(externalModeRequest.mode);
      if (externalModeRequest.prefill !== undefined) {
        setInput(externalModeRequest.prefill);
      }
      if (collapsed) {
        onToggleCollapse();
      }
      setTimeout(() => inputRef.current?.focus(), 60);
    }
  }, [externalModeRequest]);

  useEffect(() => {
    if (resetSignal > 0) {
      setMessages([
        {
          id: `welcome-${resetSignal}`,
          role: 'assistant',
          text: '已恢复华固紧固件演示案例与 V1.0 初始基线计划。您可以继续体验非标文本建单、口述规则入库或白盒溯源问答。',
        },
      ]);
      setMode('chat');
      setInput('');
    }
  }, [resetSignal]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, scheduling]);

  const handleSubmit = async (customText?: string, customMode?: AiMode) => {
    const activeMode = customMode || mode;
    const text = (customText ?? input).trim();
    if (!text || busy) return;

    setInput('');
    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text,
    };
    setMessages((prev) => [...prev, userMsg]);
    setBusy(true);

    try {
      if (activeMode === 'order') {
        const res = await api.parseOrderText(text);
        setMessages((prev) => [
          ...prev,
          {
            id: `a-${Date.now()}`,
            role: 'assistant',
            text: '已提取非标订单结构化草稿，请人工核对后点击「确认建单」入库：',
            draftOrder: res.draft_order,
          },
        ]);
      } else if (activeMode === 'rule') {
        const res = await api.draftRuleFromSpeech(text);
        setMessages((prev) => [
          ...prev,
          {
            id: `a-${Date.now()}`,
            role: 'assistant',
            text: res.draft_rule.human_summary || '已生成结构化规则草稿，请确认后写入规则库：',
            draftRule: res.draft_rule,
          },
        ]);
      } else {
        const res = await api.chatWithAgent(text);
        setMessages((prev) => [
          ...prev,
          {
            id: `a-${Date.now()}`,
            role: 'assistant',
            text: res.answer,
            evidence: res.evidence,
            suggestedAction: res.suggested_action,
          },
        ]);
      }
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: 'assistant',
          text: `处理失败：${err instanceof Error ? err.message : '网络或服务异常'}`,
        },
      ]);
    } finally {
      setBusy(false);
    }
  };

  const updateDraftOrder = (msgId: string, patch: Partial<DraftOrder>) => {
    setMessages((prev) =>
      prev.map((m) =>
        m.id === msgId && m.draftOrder
          ? { ...m, draftOrder: { ...m.draftOrder, ...patch } }
          : m
      )
    );
  };

  const confirmDraftOrder = async (msgId: string, draft: DraftOrder) => {
    setBusy(true);
    try {
      const res = await api.createOrder({
        source: 'ai_cleaned',
        customer_name: draft.customer_name,
        customer_level: draft.customer_level,
        product_code: draft.product_code,
        quantity: Number(draft.quantity) || 1000,
        due_date: draft.due_date,
        is_non_standard: draft.is_non_standard,
        is_urgent: draft.is_urgent,
        tags: draft.tags,
        drawing_confirmed: draft.drawing_confirmed,
        drawing_no: draft.drawing_no,
        material_ready: true,
        checklist_confirmed: true,
        raw_text: draft.raw_text,
      });
      setMessages((prev) =>
        prev.map((m) =>
          m.id === msgId
            ? { ...m, draftOrderConfirmed: true, draftOrderCreatedId: res.order_id }
            : m
        )
      );
      await onDataMutated(
        res.status === 'pending_confirm'
          ? `已建单 ${res.order_id}，因图号未确认已被 R-001 拦截至「待确认」`
          : `已确认建单 ${res.order_id}，可点击「立即排产」入排`
      );
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: 'assistant',
          text: `建单失败：${err instanceof Error ? err.message : '未知错误'}`,
        },
      ]);
    } finally {
      setBusy(false);
    }
  };

  const confirmDraftRule = async (msgId: string, draft: DraftRule) => {
    setBusy(true);
    try {
      const res = await api.createRule({
        rule_code: draft.rule_code,
        name: draft.name,
        category: draft.category,
        template_type: draft.template_type,
        condition: draft.condition,
        action: draft.action,
        description: draft.description,
        enabled: true,
        source: 'ai_speech',
        new_tags: draft.new_tags,
      });
      setMessages((prev) =>
        prev.map((m) =>
          m.id === msgId
            ? { ...m, draftRuleConfirmed: true, draftRuleCreatedCode: res.rule_code }
            : m
        )
      );
      await onDataMutated(`已入库非标规则 ${res.rule_code}（${draft.name}），下次排产永久生效`);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: 'assistant',
          text: `规则入库失败：${err instanceof Error ? err.message : '未知错误'}`,
        },
      ]);
    } finally {
      setBusy(false);
    }
  };

  const dismissDraft = (msgId: string) => {
    setMessages((prev) => prev.filter((m) => m.id !== msgId));
  };

  if (collapsed) {
    return (
      <aside className="w-[48px] shrink-0 h-full bg-canvas-card border-r border-hairline flex flex-col items-center py-3 gap-3 select-none">
        <button
          type="button"
          onClick={onToggleCollapse}
          className="flex h-8 w-8 items-center justify-center rounded-sm text-body hover:bg-canvas-soft hover:text-primary"
          title="展开华固 AI 排产助手"
        >
          <ChevronRight className="w-4 h-4" strokeWidth={1.5} />
        </button>
        <div className="relative flex h-8 w-8 items-center justify-center rounded-sm bg-primary-soft text-primary">
          <Sparkles className="w-4 h-4" strokeWidth={1.5} />
          {alerts.length > 0 && (
            <span className="absolute -top-1 -right-1 h-2.5 w-2.5 rounded-full bg-danger border border-white" />
          )}
        </div>
        <div className="mt-2 [writing-mode:vertical-rl] text-[12px] tracking-widest text-body-mid">
          华固 AI 排产助手
        </div>
      </aside>
    );
  }

  return (
    <aside className="w-[300px] shrink-0 h-full bg-canvas-card border-r border-hairline flex flex-col">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3.5 border-b border-hairline shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-sm bg-primary-soft text-primary">
            <Sparkles className="w-4 h-4" strokeWidth={1.5} />
          </span>
          <div className="min-w-0">
            <div className="text-[14px] font-medium text-ink truncate">华固 AI 排产助手</div>
          </div>
        </div>
        <button
          type="button"
          onClick={onToggleCollapse}
          className="flex h-7 w-7 items-center justify-center rounded-sm text-body-mid hover:bg-canvas-soft hover:text-ink"
          title="收起助手释放画布空间"
        >
          <ChevronLeft className="w-4 h-4" strokeWidth={1.5} />
        </button>
      </div>

      {/* Pinned Status / Alert Cards (only when action needed) */}
      {alerts.length > 0 && (
        <div className="px-4 pt-3 pb-2 space-y-2 border-b border-hairline shrink-0 bg-canvas-card">
          {alerts.slice(0, 2).map((alert) => {
            const isDanger = alert.level === 'danger';
            const isWarn = alert.level === 'warning';
            return (
              <div
                key={alert.id}
                className={`rounded-sm border px-3 py-2.5 text-[12px] ${
                  isDanger
                    ? 'bg-danger-soft border-danger/30 text-ink'
                    : isWarn
                    ? 'bg-warning-soft border-warning/30 text-ink'
                    : 'bg-primary-soft border-primary/20 text-ink'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-1.5 font-medium">
                    <AlertTriangle
                      className={`w-3.5 h-3.5 shrink-0 ${
                        isDanger ? 'text-danger' : isWarn ? 'text-warning' : 'text-primary'
                      }`}
                      strokeWidth={1.5}
                    />
                    <span>{alert.title}</span>
                  </div>
                </div>
                <p className="mt-1 text-[12px] leading-[18px] text-body">{alert.message}</p>
                <div className="mt-2 flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      if (alert.action_type === 'schedule') {
                        onTriggerSchedule('SCHEDULE');
                      } else {
                        onNavigate(
                          alert.target_tab,
                          alert.id === 'pending_confirm' ? 'pending_confirm' : undefined
                        );
                      }
                    }}
                    className={`inline-flex items-center gap-1 rounded-pill px-2.5 py-1 text-[12px] font-medium transition-colors ${
                      isDanger
                        ? 'bg-danger text-white hover:opacity-90'
                        : isWarn
                        ? 'bg-warning text-white hover:opacity-90'
                        : 'bg-primary text-white hover:bg-primary-dark'
                    }`}
                  >
                    {alert.action_label}
                    <ArrowRight className="w-3 h-3" strokeWidth={1.5} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Stream: 4-step progress / draft cards / traceable Q&A */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto px-4 py-3.5 space-y-3">
        {scheduling && (
          <div className="rounded-md border border-primary/30 bg-primary-soft/50 p-3 space-y-2">
            <div className="flex items-center gap-2 text-[13px] font-medium text-primary">
              <Loader2 className="w-4 h-4 animate-spin" strokeWidth={1.5} />
              正在运行确定性排产求解...
            </div>
            <div className="space-y-1.5 text-[12px] text-body">
              {['① 数据校验与规则检查', '② 约束建模与求解', '③ 指标评估', '④ 生成计划快照'].map(
                (label, idx) => (
                  <div key={label} className="flex items-center gap-2">
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        idx === 0 ? 'bg-primary animate-pulse' : 'bg-mute'
                      }`}
                    />
                    <span>{label}</span>
                  </div>
                )
              )}
            </div>
          </div>
        )}

        {messages.map((msg) => {
          if (msg.thinkingSteps) {
            return (
              <div
                key={msg.id}
                className="rounded-md border border-hairline bg-canvas-card p-3 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13px] font-medium text-ink">
                    {msg.thinkingTitle || '排产求解完成'}
                  </span>
                  <Badge variant="success">已完成</Badge>
                </div>
                <div className="space-y-2">
                  {msg.thinkingSteps.map((st) => (
                    <div key={st.step} className="flex items-start gap-2">
                      <CheckCircle2
                        className="w-3.5 h-3.5 text-success shrink-0 mt-0.5"
                        strokeWidth={1.5}
                      />
                      <div className="min-w-0">
                        <div className="text-[12px] font-medium text-ink">
                          {st.step}. {st.title}
                        </div>
                        <div className="text-[11px] leading-4 text-body-mid mt-0.5">
                          {st.detail}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          }

          if (msg.role === 'user') {
            return (
              <div key={msg.id} className="flex justify-end">
                <div className="max-w-[88%] rounded-sm bg-primary text-white px-3 py-2 text-[13px] leading-5 whitespace-pre-wrap">
                  {msg.text}
                </div>
              </div>
            );
          }

          return (
            <div key={msg.id} className="space-y-2">
              {msg.text && (
                <div className="rounded-sm border border-hairline bg-canvas-soft px-3 py-2.5 text-[13px] leading-5 text-ink whitespace-pre-wrap">
                  {msg.text}

                  {msg.evidence && msg.evidence.length > 0 && (
                    <div className="mt-2 pt-2 border-t border-hairline flex flex-wrap gap-1.5">
                      {msg.evidence.map((ev, i) => (
                        <span
                          key={`${ev.ref}-${i}`}
                          title={ev.text}
                          className="inline-flex items-center rounded-pill bg-canvas-card border border-hairline px-2 py-0.5 text-[11px] text-primary tabular-nums"
                        >
                          {ev.ref}
                        </span>
                      ))}
                    </div>
                  )}

                  {msg.suggestedAction && (
                    <div className="mt-2">
                      <button
                        type="button"
                        onClick={() => onNavigate(msg.suggestedAction!.tab)}
                        className="inline-flex items-center gap-1 text-[12px] font-medium text-primary hover:underline"
                      >
                        {msg.suggestedAction.label}
                        <ArrowRight className="w-3 h-3" strokeWidth={1.5} />
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* 结构化非标订单草稿卡 */}
              {msg.draftOrder && (
                <div className="rounded-md border border-hairline bg-canvas-card p-3 space-y-2.5 text-[12px]">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-ink text-[13px]">非标订单清洗草稿卡</span>
                    {msg.draftOrderConfirmed ? (
                      <Badge variant="success">已建单 {msg.draftOrderCreatedId}</Badge>
                    ) : (
                      <Badge variant="warning">待人工确认</Badge>
                    )}
                  </div>

                  <div className="space-y-2">
                    <div className="grid grid-cols-2 gap-2">
                      <label className="block">
                        <span className="text-body-mid text-[11px]">客户名称</span>
                        <input
                          disabled={msg.draftOrderConfirmed}
                          value={msg.draftOrder.customer_name}
                          onChange={(e) =>
                            updateDraftOrder(msg.id, { customer_name: e.target.value })
                          }
                          className="mt-0.5 w-full rounded-xs border border-hairline bg-canvas-soft px-2 py-1 text-[12px] text-ink"
                        />
                      </label>
                      <label className="block">
                        <span className="text-body-mid text-[11px]">数量（件）</span>
                        <input
                          type="number"
                          disabled={msg.draftOrderConfirmed}
                          value={msg.draftOrder.quantity}
                          onChange={(e) =>
                            updateDraftOrder(msg.id, { quantity: Number(e.target.value) })
                          }
                          className="mt-0.5 w-full rounded-xs border border-hairline bg-canvas-soft px-2 py-1 text-[12px] text-ink tabular-nums"
                        />
                      </label>
                    </div>

                    <label className="block">
                      <span className="text-body-mid text-[11px]">匹配产品</span>
                      <select
                        disabled={msg.draftOrderConfirmed}
                        value={msg.draftOrder.product_code}
                        onChange={(e) => {
                          const p = products.find((x) => x.product_code === e.target.value);
                          updateDraftOrder(msg.id, {
                            product_code: e.target.value,
                            product_name: p?.name || msg.draftOrder!.product_name,
                          });
                        }}
                        className="mt-0.5 w-full rounded-xs border border-hairline bg-canvas-soft px-2 py-1 text-[12px] text-ink"
                      >
                        {products.map((p) => (
                          <option key={p.product_code} value={p.product_code}>
                            {p.product_code} · {p.name}
                          </option>
                        ))}
                      </select>
                    </label>

                    <div className="grid grid-cols-[1fr_72px] gap-2">
                      <label className="block">
                        <span className="text-body-mid text-[11px]">约定交期</span>
                        <input
                          disabled={msg.draftOrderConfirmed}
                          value={msg.draftOrder.due_date}
                          onChange={(e) =>
                            updateDraftOrder(msg.id, { due_date: e.target.value })
                          }
                          className="mt-0.5 w-full rounded-xs border border-hairline bg-canvas-soft px-2 py-1 text-[11px] text-ink tabular-nums"
                        />
                      </label>
                      <label className="block">
                        <span className="text-body-mid text-[11px]">等级</span>
                        <select
                          disabled={msg.draftOrderConfirmed}
                          value={msg.draftOrder.customer_level}
                          onChange={(e) =>
                            updateDraftOrder(msg.id, { customer_level: e.target.value })
                          }
                          className="mt-0.5 w-full rounded-xs border border-hairline bg-canvas-soft px-1.5 py-1 text-[12px] text-ink"
                        >
                          <option value="VIP">VIP</option>
                          <option value="A">A 级</option>
                          <option value="B">B 级</option>
                        </select>
                      </label>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 pt-0.5">
                      <label className="inline-flex items-center gap-1.5 text-[12px] text-body">
                        <input
                          type="checkbox"
                          disabled={msg.draftOrderConfirmed}
                          checked={msg.draftOrder.is_non_standard}
                          onChange={(e) =>
                            updateDraftOrder(msg.id, { is_non_standard: e.target.checked })
                          }
                        />
                        非标件
                      </label>
                      <label className="inline-flex items-center gap-1.5 text-[12px] text-body">
                        <input
                          type="checkbox"
                          disabled={msg.draftOrderConfirmed}
                          checked={msg.draftOrder.is_urgent}
                          onChange={(e) =>
                            updateDraftOrder(msg.id, { is_urgent: e.target.checked })
                          }
                        />
                        加急单
                      </label>
                      <label className="inline-flex items-center gap-1.5 text-[12px] text-body">
                        <input
                          type="checkbox"
                          disabled={msg.draftOrderConfirmed}
                          checked={msg.draftOrder.drawing_confirmed}
                          onChange={(e) =>
                            updateDraftOrder(msg.id, { drawing_confirmed: e.target.checked })
                          }
                        />
                        图号已确认
                      </label>
                    </div>

                    <div>
                      <span className="text-body-mid text-[11px]">自动打标特征 Tags</span>
                      <div className="mt-1 flex flex-wrap gap-1">
                        {msg.draftOrder.tags.map((tag) => (
                          <Badge key={tag} variant="navy">
                            {tag}
                          </Badge>
                        ))}
                      </div>
                    </div>

                    {!msg.draftOrder.drawing_confirmed && msg.draftOrder.is_non_standard && (
                      <div className="rounded-xs bg-warning-soft px-2.5 py-1.5 text-[11px] text-warning">
                        图号尚未确认，入库后若开启非标规则库且配置了门禁规则将被拦截至「待确认」。
                      </div>
                    )}
                  </div>

                  {!msg.draftOrderConfirmed ? (
                    <div className="flex items-center justify-end gap-2 pt-1.5 border-t border-hairline">
                      <Button variant="secondary" size="sm" onClick={() => dismissDraft(msg.id)}>
                        取消
                      </Button>
                      <Button
                        variant="primary"
                        size="sm"
                        loading={busy}
                        onClick={() => confirmDraftOrder(msg.id, msg.draftOrder!)}
                      >
                        <Check className="w-3.5 h-3.5" strokeWidth={1.5} />
                        确认建单
                      </Button>
                    </div>
                  ) : (
                    <div className="flex justify-end pt-1">
                      <button
                        type="button"
                        onClick={() => onNavigate('orders')}
                        className="text-[12px] font-medium text-primary hover:underline"
                      >
                        前往生产工单查看 ↗
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* 结构化规则草稿卡 */}
              {msg.draftRule && (
                <div className="rounded-md border border-hairline bg-canvas-card p-3 space-y-2 text-[12px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-ink text-[13px] truncate">
                      {msg.draftRule.rule_code} · 规则草稿卡
                    </span>
                    {msg.draftRuleConfirmed ? (
                      <Badge variant="success">已入库</Badge>
                    ) : (
                      <Badge variant={ruleCategoryMeta(msg.draftRule.category).variant}>
                        {ruleCategoryMeta(msg.draftRule.category).label}
                      </Badge>
                    )}
                  </div>
                  <div className="font-medium text-ink">{msg.draftRule.name}</div>
                  <div className="rounded-xs bg-canvas-soft p-2 space-y-1 text-[11px] text-body">
                    <div>
                      <span className="text-body-mid">触发条件：</span>
                      {formatRuleCondition(msg.draftRule.condition)}
                    </div>
                    <div>
                      <span className="text-body-mid">执行动作：</span>
                      {formatRuleAction(msg.draftRule.action)}
                    </div>
                  </div>
                  {msg.draftRule.new_tags && msg.draftRule.new_tags.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1">
                      <span className="text-[11px] text-body-mid">自动注册标签：</span>
                      {msg.draftRule.new_tags.map((t) => (
                        <Badge key={t} variant="sunset">
                          +{t}
                        </Badge>
                      ))}
                    </div>
                  )}
                  {!msg.draftRuleConfirmed ? (
                    <div className="flex items-center justify-end gap-2 pt-1.5 border-t border-hairline">
                      <Button variant="secondary" size="sm" onClick={() => dismissDraft(msg.id)}>
                        取消
                      </Button>
                      <Button
                        variant="primary"
                        size="sm"
                        loading={busy}
                        onClick={() => confirmDraftRule(msg.id, msg.draftRule!)}
                      >
                        <Check className="w-3.5 h-3.5" strokeWidth={1.5} />
                        确认入库
                      </Button>
                    </div>
                  ) : (
                    <div className="flex justify-end pt-1">
                      <button
                        type="button"
                        onClick={() => onNavigate('rules', 'rules')}
                        className="text-[12px] font-medium text-primary hover:underline"
                      >
                        查看非标规则库 ↗
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Bottom Composer */}
      <div className="border-t border-hairline px-3.5 py-3 space-y-2.5 bg-canvas-card shrink-0">
        {/* Mode pills */}
        <div className="grid grid-cols-3 gap-1 rounded-sm bg-canvas-soft p-1 border border-hairline">
          {(
            [
              { key: 'chat', label: '溯源问答', icon: MessageSquare },
              { key: 'order', label: '非标建单', icon: FileText },
              { key: 'rule', label: '口述规则', icon: ShieldPlus },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            const active = mode === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setMode(item.key)}
                className={`flex items-center justify-center gap-1 rounded-xs py-1.5 text-[12px] font-medium transition-colors ${
                  active
                    ? 'bg-canvas-card text-primary border border-hairline'
                    : 'text-body-mid hover:text-ink border border-transparent'
                }`}
              >
                <Icon className="w-3.5 h-3.5" strokeWidth={1.5} />
                {item.label}
              </button>
            );
          })}
        </div>

        {/* Quick Prompts */}
        <div className="flex flex-wrap gap-1.5">
          {mode === 'chat' && (
            <>
              <button
                type="button"
                onClick={() => handleSubmit('哪些工单被拦截待确认？原因是什么？', 'chat')}
                className="rounded-pill border border-hairline bg-canvas-card px-2.5 py-1 text-[11px] text-body hover:border-primary hover:text-primary"
              >
                为何拦截待确认？
              </button>
              <button
                type="button"
                onClick={() => handleSubmit('H2 机台当前负荷与约束依据？', 'chat')}
                className="rounded-pill border border-hairline bg-canvas-card px-2.5 py-1 text-[11px] text-body hover:border-primary hover:text-primary"
              >
                H2 约束依据
              </button>
              <button
                type="button"
                onClick={() => handleSubmit('当前排产命中了哪些非标规则？', 'chat')}
                className="rounded-pill border border-hairline bg-canvas-card px-2.5 py-1 text-[11px] text-body hover:border-primary hover:text-primary"
              >
                命中规则汇总
              </button>
            </>
          )}
          {mode === 'order' && (
            <button
              type="button"
              onClick={() => setInput(SAMPLE_ORDER_TEXT)}
              className="rounded-pill border border-primary/40 bg-primary-soft px-2.5 py-1 text-[11px] text-primary hover:bg-primary hover:text-white transition-colors"
            >
              一键填入：吉利非标带台阶急单示例
            </button>
          )}
          {mode === 'rule' && (
            <button
              type="button"
              onClick={() => setInput(SAMPLE_RULE_TEXT)}
              className="rounded-pill border border-primary/40 bg-primary-soft px-2.5 py-1 text-[11px] text-primary hover:bg-primary hover:text-white transition-colors"
            >
              一键填入：防松涂层限定 H2 规则示例
            </button>
          )}
        </div>

        {/* Input box */}
        <div className="relative">
          <textarea
            ref={inputRef}
            rows={2}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                handleSubmit();
              }
            }}
            placeholder={
              mode === 'order'
                ? '粘贴杂乱非标订单文本，自动提取字段与打标...'
                : mode === 'rule'
                ? '口述一条工艺或排产规则，转为结构化草稿...'
                : '输入工单号、机台或排产问题...'
            }
            className="w-full resize-none rounded-sm border border-hairline bg-canvas-soft px-3 py-2 pr-10 text-[13px] leading-5 text-ink placeholder:text-mute focus:border-primary focus:bg-canvas-card focus:outline-none"
          />
          <button
            type="button"
            disabled={busy || !input.trim()}
            onClick={() => handleSubmit()}
            className="absolute right-2 bottom-2 flex h-7 w-7 items-center justify-center rounded-full bg-primary text-white hover:bg-primary-dark disabled:bg-canvas-mid disabled:text-mute transition-colors"
            title="发送"
          >
            {busy ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" strokeWidth={1.5} />
            ) : (
              <Send className="w-3.5 h-3.5" strokeWidth={1.5} />
            )}
          </button>
        </div>
      </div>
    </aside>
  );
};
