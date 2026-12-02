import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Brain,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Cpu,
  FileText,
  Flame,
  Loader2,
  Plus,
  Send,
  ShieldAlert,
  ShieldPlus,
  Sparkles,
  Stethoscope,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import type {
  AgentStatusResponse,
  AiAlertItem,
  CtpResponse,
  DraftOrder,
  DraftRule,
  ProductItem,
  RushInsertResponse,
  ThinkingStep,
} from '../types/aps';
import {
  formatRuleAction,
  formatRuleCondition,
  ruleCategoryMeta,
  shortDateTime,
} from '../utils/format';
import { DateTimeInput } from './DateTimeInput';
import { Badge, Button } from './ui';

export type AiMode = 'auto' | 'chat' | 'order' | 'rule';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text?: string;
  intent?: string;
  toolSteps?: ThinkingStep[];
  evidence?: { type: string; ref: string; text: string }[];
  suggestedAction?: { label: string; tab: string; sub_tab?: string } | null;
  // 非标订单草稿
  originalDraftOrder?: DraftOrder;
  draftOrder?: DraftOrder;
  draftOrderConfirmed?: boolean;
  draftOrderCreatedId?: string;
  draftOrderLearnedMsg?: string;
  // 口述规则草稿
  draftRule?: DraftRule;
  draftRuleConfirmed?: boolean;
  draftRuleCreatedCode?: string;
  // 确定性工具调用：CTP 交期预估 & 紧急插单试算
  ctpResult?: CtpResponse;
  ctpAdoptedVersion?: string;
  rushResult?: RushInsertResponse;
  rushAdoptedVersion?: string;
  // 排产求解 4 步思维链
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
  refreshTick?: number;
  onNavigate: (tab: string, subTab?: string) => void;
  onInspectPlanVersion?: (versionId: string) => void;
  onTriggerSchedule: (sceneType?: 'SCHEDULE' | 'RESCHEDULE') => void;
  onDataMutated: (toastMsg: string) => Promise<void>;
}

const SAMPLE_ORDER_TEXT =
  '台州吉利急单：非标带台阶M12汽配螺栓2000件，12月2日下午5点前交货，图纸修订版刚发微信还没正式签认图号，要求走精密线抓紧排！';

const SAMPLE_RULE_TEXT =
  '以后带防松涂层的出口欧盟订单，在冷镦成型工序只能使用H2机台，防止螺纹精度超差';

const SAMPLE_CTP_TEXT =
  '乐清正泰想新加3000件M14不锈钢螺柱，12月3号下午5点前能不能交货？';

const SAMPLE_RUSH_TEXT =
  '如果把 WO-2611-004 提前到明天下午3点交货，紧急插单会影响哪些老单？';

const SAMPLE_DIAGNOSE_TEXT = '帮我做一次当前排产风险体检';

export const AiSidebar: React.FC<AiSidebarProps> = ({
  collapsed,
  onToggleCollapse,
  alerts,
  products,
  scheduling,
  latestThinking,
  externalModeRequest,
  resetSignal = 0,
  refreshTick = 0,
  onNavigate,
  onInspectPlanVersion,
  onTriggerSchedule,
  onDataMutated,
}) => {
  // 统一自然语言模式为默认；若外部按钮定向唤起「order / rule」，在发送一次后自动回到 auto
  const [pinnedMode, setPinnedMode] = useState<'auto' | 'order' | 'rule'>('auto');
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [agentStatus, setAgentStatus] = useState<AgentStatusResponse | null>(null);
  const [showMemoryPanel, setShowMemoryPanel] = useState(false);
  const [newTagInput, setNewTagInput] = useState<Record<string, string>>({});

  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: '您好，我是华固 AI 排产副驾驶。您无需切换菜单，直接发话即可：\n• 粘贴杂乱微信订单 → 自动清洗打标建单（并记住您的人工修正）\n• 口述工艺经验 → 冲突预检后沉淀为永久规则\n• 问新单交期 / 插单影响 → 直接调用求解器出量化方案，一键采纳',
    },
  ]);

  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const loadAgentStatus = async () => {
    try {
      const st = await api.getAgentStatus();
      setAgentStatus(st);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadAgentStatus();
  }, [refreshTick, resetSignal]);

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
      const m = externalModeRequest.mode;
      setPinnedMode(m === 'order' || m === 'rule' ? m : 'auto');
      if (externalModeRequest.prefill !== undefined) {
        setInput(externalModeRequest.prefill);
      } else if (m === 'order') {
        setInput(SAMPLE_ORDER_TEXT);
      } else if (m === 'rule') {
        setInput(SAMPLE_RULE_TEXT);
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
          text: '已恢复华固紧固件演示案例与 V1.0 初始基线计划。您可以直接贴微信急单、口述规则、问新单交期或试算急单插单影响。',
        },
      ]);
      setPinnedMode('auto');
      setInput('');
      setShowMemoryPanel(false);
    }
  }, [resetSignal]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, scheduling]);

  const handleSubmit = async (customText?: string, forceMode?: 'auto' | 'order' | 'rule') => {
    const activeMode = forceMode ?? pinnedMode;
    const text = (customText ?? input).trim();
    if (!text || busy) return;

    setInput('');
    setPinnedMode('auto');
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
        const draft = res.draft_order;
        setMessages((prev) => [
          ...prev,
          {
            id: `a-${Date.now()}`,
            role: 'assistant',
            intent: 'parse_order',
            text:
              draft.memory_hits && draft.memory_hits.length > 0
                ? '已清洗非标订单并自动套用历史沉淀经验，请核对后点击「确认建单」：'
                : '已提取非标订单结构化草稿，请人工核对后点击「确认建单」入库：',
            originalDraftOrder: JSON.parse(JSON.stringify(draft)),
            draftOrder: draft,
          },
        ]);
      } else if (activeMode === 'rule') {
        const res = await api.draftRuleFromSpeech(text);
        setMessages((prev) => [
          ...prev,
          {
            id: `a-${Date.now()}`,
            role: 'assistant',
            intent: 'draft_rule',
            text: res.draft_rule.human_summary || '已生成结构化规则草稿，请确认后写入规则库：',
            draftRule: res.draft_rule,
          },
        ]);
      } else {
        // 统一自然语言智能路由（可自动返回订单草稿、规则草稿、CTP试算卡、紧急插单卡或溯源回答）
        const res = await api.chatWithAgent(text);
        setMessages((prev) => [
          ...prev,
          {
            id: `a-${Date.now()}`,
            role: 'assistant',
            intent: res.intent,
            text: res.answer,
            toolSteps: res.tool_steps,
            evidence: res.evidence,
            suggestedAction: res.suggested_action,
            originalDraftOrder: res.draft_order
              ? JSON.parse(JSON.stringify(res.draft_order))
              : undefined,
            draftOrder: res.draft_order,
            draftRule: res.draft_rule,
            ctpResult: res.ctp_result,
            rushResult: res.rush_result,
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

  const addDraftTag = (msgId: string) => {
    const raw = (newTagInput[msgId] || '').trim();
    if (!raw) return;
    setMessages((prev) =>
      prev.map((m) => {
        if (m.id !== msgId || !m.draftOrder) return m;
        const nextTags = m.draftOrder.tags.includes(raw)
          ? m.draftOrder.tags
          : [...m.draftOrder.tags, raw];
        return { ...m, draftOrder: { ...m.draftOrder, tags: nextTags } };
      })
    );
    setNewTagInput((prev) => ({ ...prev, [msgId]: '' }));
  };

  const removeDraftTag = (msgId: string, tag: string) => {
    setMessages((prev) =>
      prev.map((m) => {
        if (m.id !== msgId || !m.draftOrder) return m;
        return {
          ...m,
          draftOrder: {
            ...m.draftOrder,
            tags: m.draftOrder.tags.filter((t) => t !== tag),
          },
        };
      })
    );
  };

  const confirmDraftOrder = async (
    msgId: string,
    draft: DraftOrder,
    originalDraft?: DraftOrder
  ) => {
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

      let learnedMsg = '';
      if (originalDraft) {
        try {
          const fb = await api.recordAgentFeedback({
            raw_text: draft.raw_text || '',
            ai_draft: originalDraft as unknown as Record<string, unknown>,
            final_order: draft as unknown as Record<string, unknown>,
            order_id: res.order_id,
          });
          if (fb.learned && fb.learned_summary) {
            learnedMsg = fb.learned_summary;
          }
        } catch {
          // 反馈沉淀失败不影响建单主流程
        }
      }

      setMessages((prev) =>
        prev.map((m) =>
          m.id === msgId
            ? {
                ...m,
                draftOrderConfirmed: true,
                draftOrderCreatedId: res.order_id,
                draftOrderLearnedMsg: learnedMsg,
              }
            : m
        )
      );
      await loadAgentStatus();
      await onDataMutated(
        res.status === 'pending_confirm'
          ? `已建单 ${res.order_id}，因图号未确认已被门禁拦截至「待确认」`
          : learnedMsg
          ? `已建单 ${res.order_id}，并记住本次人工修正习惯`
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
      await loadAgentStatus();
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

  const adoptSimulationVersion = async (
    msgId: string,
    kind: 'ctp' | 'rush',
    versionId: string,
    label: string
  ) => {
    setBusy(true);
    try {
      await api.publishPlan(versionId);
      setMessages((prev) =>
        prev.map((m) =>
          m.id === msgId
            ? kind === 'ctp'
              ? { ...m, ctpAdoptedVersion: versionId }
              : { ...m, rushAdoptedVersion: versionId }
            : m
        )
      );
      await onDataMutated(`已采纳并发布「${label}」（${versionId}）为当前生效计划`);
      if (onInspectPlanVersion) {
        onInspectPlanVersion(versionId);
      }
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: 'assistant',
          text: `采纳方案失败：${err instanceof Error ? err.message : '未知错误'}`,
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

  const memStats = agentStatus?.memory_stats;

  return (
    <aside className="w-[300px] shrink-0 h-full bg-canvas-card border-r border-hairline flex flex-col">
      {/* Header */}
      <div className="px-3.5 py-3 border-b border-hairline shrink-0 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-sm bg-primary-soft text-primary">
              <Sparkles className="w-4 h-4" strokeWidth={1.5} />
            </span>
            <div className="min-w-0">
              <div className="text-[14px] font-medium text-ink truncate">华固 AI 排产助手</div>
              <div className="flex items-center gap-1.5 text-[11px] text-body-mid">
                <span
                  className={`inline-block h-1.5 w-1.5 rounded-full ${
                    agentStatus?.engine_mode === 'llm' ? 'bg-success' : 'bg-primary'
                  }`}
                />
                <span className="truncate">
                  {agentStatus?.engine_mode === 'llm' ? '大模型在线' : '离线确定性引擎'}
                </span>
              </div>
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

        {/* 沉淀经验微状态条 */}
        {memStats && (
          <button
            type="button"
            onClick={() => setShowMemoryPanel((v) => !v)}
            className="w-full flex items-center justify-between rounded-xs border border-hairline bg-canvas-soft px-2.5 py-1.5 text-[11px] text-body hover:border-primary/40 transition-colors"
            title="点击查看已沉淀的工厂规则与人工修正记忆"
          >
            <span className="inline-flex items-center gap-1.5 truncate">
              <Brain className="w-3.5 h-3.5 text-primary shrink-0" strokeWidth={1.5} />
              <span className="tabular-nums">
                已沉淀 <strong className="text-ink font-medium">{memStats.active_rule_count}</strong> 规则 ·{' '}
                <strong className="text-ink font-medium">{memStats.feedback_count}</strong> 次修正记忆
              </span>
            </span>
            <span className="text-primary shrink-0">{showMemoryPanel ? '收起' : '查看'}</span>
          </button>
        )}

        {showMemoryPanel && agentStatus && (
          <div className="rounded-xs border border-hairline bg-canvas-soft p-2.5 space-y-1.5 text-[11px]">
            <div className="flex items-center justify-between text-ink font-medium">
              <span>企业沉淀经验档案</span>
              <span className="text-body-mid tabular-nums">
                标签词典 {agentStatus.memory_stats.tag_count} 个
              </span>
            </div>
            {agentStatus.recent_corrections.length > 0 ? (
              <div className="space-y-1 max-h-[110px] overflow-y-auto">
                {agentStatus.recent_corrections.map((c, idx) => (
                  <div
                    key={`${c.time}-${idx}`}
                    className="rounded-xs bg-canvas-card border border-hairline px-2 py-1 text-body leading-4"
                  >
                    {c.summary}
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-body-mid leading-4">
                暂无人工修正记录。在「非标订单草稿卡」中修改客户等级/产品/标签并确认建单，系统会自动记住您的习惯。
              </div>
            )}
          </div>
        )}
      </div>

      {/* Pinned Status / Alert Cards */}
      {alerts.length > 0 && (
        <div className="px-3.5 pt-2.5 pb-2 space-y-2 border-b border-hairline shrink-0 bg-canvas-card">
          {alerts.slice(0, 2).map((alert) => {
            const isDanger = alert.level === 'danger';
            const isWarn = alert.level === 'warning';
            return (
              <div
                key={alert.id}
                className={`rounded-sm border px-3 py-2 text-[12px] ${
                  isDanger
                    ? 'bg-danger-soft border-danger/30 text-ink'
                    : isWarn
                    ? 'bg-warning-soft border-warning/30 text-ink'
                    : 'bg-primary-soft border-primary/20 text-ink'
                }`}
              >
                <div className="flex items-center gap-1.5 font-medium">
                  <AlertTriangle
                    className={`w-3.5 h-3.5 shrink-0 ${
                      isDanger ? 'text-danger' : isWarn ? 'text-warning' : 'text-primary'
                    }`}
                    strokeWidth={1.5}
                  />
                  <span>{alert.title}</span>
                </div>
                <p className="mt-1 text-[11px] leading-[17px] text-body">{alert.message}</p>
                <div className="mt-1.5 flex justify-end">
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
                    className={`inline-flex items-center gap-1 rounded-pill px-2.5 py-0.5 text-[11px] font-medium transition-colors ${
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

      {/* Stream */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto px-3.5 py-3 space-y-3">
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
                <div className="max-w-[90%] rounded-sm bg-primary text-white px-3 py-2 text-[12.5px] leading-5 whitespace-pre-wrap">
                  {msg.text}
                </div>
              </div>
            );
          }

          return (
            <div key={msg.id} className="space-y-2">
              {/* 工具调用执行链（透明展示 AI → 确定性求解器协作） */}
              {msg.toolSteps && msg.toolSteps.length > 0 && (
                <div className="rounded-sm border border-hairline bg-canvas-card px-2.5 py-2 space-y-1.5">
                  <div className="flex items-center gap-1.5 text-[11px] font-medium text-primary">
                    <Cpu className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
                    <span>AI 编排 · 确定性求解器协同过程</span>
                  </div>
                  <div className="space-y-1">
                    {msg.toolSteps.map((st) => (
                      <div key={st.step} className="flex items-start gap-1.5 text-[11px]">
                        <CheckCircle2
                          className="w-3 h-3 text-success shrink-0 mt-0.5"
                          strokeWidth={1.6}
                        />
                        <div className="min-w-0 leading-4">
                          <span className="font-medium text-ink">{st.title}：</span>
                          <span className="text-body-mid">{st.detail}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {msg.text && (
                <div className="rounded-sm border border-hairline bg-canvas-soft px-3 py-2.5 text-[12.5px] leading-5 text-ink whitespace-pre-wrap">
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
                        onClick={() =>
                          onNavigate(msg.suggestedAction!.tab, msg.suggestedAction!.sub_tab)
                        }
                        className="inline-flex items-center gap-1 text-[12px] font-medium text-primary hover:underline"
                      >
                        {msg.suggestedAction.label}
                        <ArrowRight className="w-3 h-3" strokeWidth={1.5} />
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* 卡片 1：结构化非标订单草稿卡（支持人工修正与经验沉淀回流） */}
              {msg.draftOrder && (
                <div className="rounded-md border border-hairline bg-canvas-card p-3 space-y-2.5 text-[12px]">
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-medium text-ink text-[13px]">非标订单清洗草稿</span>
                    {msg.draftOrderConfirmed ? (
                      <Badge variant="success">已建单 {msg.draftOrderCreatedId}</Badge>
                    ) : (
                      <Badge variant="warning">待人工确认</Badge>
                    )}
                  </div>

                  {/* 命中历史沉淀经验提示 */}
                  {msg.draftOrder.memory_hits && msg.draftOrder.memory_hits.length > 0 && (
                    <div className="rounded-xs border border-primary/25 bg-primary-soft px-2.5 py-1.5 text-[11px] text-primary space-y-0.5">
                      <div className="font-medium flex items-center gap-1">
                        <Brain className="w-3 h-3 shrink-0" strokeWidth={1.6} />
                        已套用历史人工修正经验
                      </div>
                      {msg.draftOrder.memory_hits.map((mh, idx) => (
                        <div key={idx} className="leading-4 text-ink/80">
                          • {mh}
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="space-y-2">
                    <div className="grid grid-cols-3 gap-1.5">
                      <label className="block col-span-2">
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
                          <option value="A">A级</option>
                          <option value="B">B级</option>
                        </select>
                      </label>
                    </div>

                    <div className="grid grid-cols-3 gap-1.5">
                      <label className="block col-span-2">
                        <span className="text-body-mid text-[11px]">匹配产品</span>
                        <select
                          disabled={msg.draftOrderConfirmed}
                          value={msg.draftOrder.product_code}
                          onChange={(e) => {
                            const p = products.find((x) => x.product_code === e.target.value);
                            const pTags = p?.default_tags || msg.draftOrder!.tags;
                            const isNS = Boolean(
                              pTags.includes('非标') || p?.name.includes('非标')
                            );
                            updateDraftOrder(msg.id, {
                              product_code: e.target.value,
                              product_name: p?.name || msg.draftOrder!.product_name,
                              tags: pTags,
                              is_non_standard: isNS,
                              drawing_confirmed: isNS ? false : true,
                            });
                          }}
                          className="mt-0.5 w-full rounded-xs border border-hairline bg-canvas-soft px-1.5 py-1 text-[12px] text-ink"
                        >
                          {products.map((p) => (
                            <option key={p.product_code} value={p.product_code}>
                              {p.product_code} · {p.name}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="block">
                        <span className="text-body-mid text-[11px]">数量</span>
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

                    <div className="block">
                      <span className="block text-body-mid text-[11px] mb-0.5">约定交期</span>
                      <DateTimeInput
                        size="sm"
                        disabled={msg.draftOrderConfirmed}
                        value={msg.draftOrder.due_date}
                        onChange={(next) => updateDraftOrder(msg.id, { due_date: next })}
                        ariaLabel="约定交期"
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                      <label className="inline-flex items-center gap-1.5 text-[11.5px] text-body cursor-pointer">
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
                      {msg.draftOrder.is_non_standard && (
                        <div className="inline-flex items-center gap-1 rounded-xs border border-hairline bg-canvas-soft p-0.5 text-[11px]">
                          <button
                            type="button"
                            disabled={msg.draftOrderConfirmed}
                            onClick={() =>
                              updateDraftOrder(msg.id, { drawing_confirmed: false })
                            }
                            className={`rounded-xs px-1.5 py-0.5 cursor-pointer transition-colors ${
                              !msg.draftOrder.drawing_confirmed
                                ? 'bg-warning-soft text-warning font-medium'
                                : 'text-body-mid hover:text-ink'
                            }`}
                          >
                            待确认图纸
                          </button>
                          <button
                            type="button"
                            disabled={msg.draftOrderConfirmed}
                            onClick={() =>
                              updateDraftOrder(msg.id, { drawing_confirmed: true })
                            }
                            className={`rounded-xs px-1.5 py-0.5 cursor-pointer transition-colors ${
                              msg.draftOrder.drawing_confirmed
                                ? 'bg-primary-soft text-primary font-medium'
                                : 'text-body-mid hover:text-ink'
                            }`}
                          >
                            已签认
                          </button>
                        </div>
                      )}
                    </div>

                    {/* 可编辑特征标签（人工补充的标签也会沉淀进记忆与词典） */}
                    <div>
                      <span className="text-body-mid text-[11px]">特征标签（可修改，确认后沉淀）</span>
                      <div className="mt-1 flex flex-wrap gap-1 items-center">
                        {msg.draftOrder.tags.map((tag) => (
                          <span
                            key={tag}
                            className={`inline-flex items-center gap-0.5 rounded-pill px-2 py-0.5 text-[11px] font-medium ${
                              tag === '非标'
                                ? 'bg-warning-soft text-warning'
                                : 'bg-primary-soft text-primary'
                            }`}
                          >
                            {tag}
                            {!msg.draftOrderConfirmed && (
                              <button
                                type="button"
                                onClick={() => removeDraftTag(msg.id, tag)}
                                className="hover:text-danger ml-0.5"
                                title="移除标签"
                              >
                                <X className="w-2.5 h-2.5" />
                              </button>
                            )}
                          </span>
                        ))}
                        {!msg.draftOrderConfirmed && (
                          <div className="inline-flex items-center gap-1">
                            <input
                              value={newTagInput[msg.id] || ''}
                              onChange={(e) =>
                                setNewTagInput((prev) => ({
                                  ...prev,
                                  [msg.id]: e.target.value,
                                }))
                              }
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  addDraftTag(msg.id);
                                }
                              }}
                              placeholder="+补标签"
                              className="w-[68px] rounded-pill border border-hairline bg-canvas-soft px-2 py-0.5 text-[11px] text-ink placeholder:text-mute focus:border-primary focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => addDraftTag(msg.id)}
                              className="text-primary hover:text-primary-dark"
                              title="添加特征标签"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                          </div>
                        )}
                      </div>
                    </div>

                    {!msg.draftOrder.drawing_confirmed && msg.draftOrder.is_non_standard && (
                      <div className="rounded-xs bg-warning-soft px-2.5 py-1.5 text-[11px] text-warning leading-4">
                        图号尚未确认，入库后若开启专属规则库将被门禁规则拦截至「待确认」。
                      </div>
                    )}

                    {msg.draftOrderLearnedMsg && (
                      <div className="rounded-xs bg-success-soft border border-success/30 px-2.5 py-1.5 text-[11px] text-success leading-4">
                        <div className="font-medium">已沉淀人工修正经验</div>
                        <div className="text-ink/80 mt-0.5">{msg.draftOrderLearnedMsg}</div>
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
                        onClick={() =>
                          confirmDraftOrder(msg.id, msg.draftOrder!, msg.originalDraftOrder)
                        }
                      >
                        <Check className="w-3.5 h-3.5" strokeWidth={1.5} />
                        确认建单
                      </Button>
                    </div>
                  ) : (
                    <div className="flex justify-end pt-1">
                      <button
                        type="button"
                        onClick={() => onNavigate('schedule', 'orders')}
                        className="text-[12px] font-medium text-primary hover:underline"
                      >
                        前往工单与排产查看 ↗
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* 卡片 2：结构化规则草稿卡（带规则冲突预检） */}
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

                  {/* 规则冲突/重叠预检提示 */}
                  {msg.draftRule.conflicts && msg.draftRule.conflicts.length > 0 && (
                    <div className="space-y-1">
                      {msg.draftRule.conflicts.map((cf, idx) => (
                        <div
                          key={`${cf.rule_code}-${idx}`}
                          className={`rounded-xs px-2.5 py-1.5 text-[11px] leading-4 flex items-start gap-1.5 ${
                            cf.level === 'warning'
                              ? 'bg-warning-soft border border-warning/30 text-warning'
                              : 'bg-primary-soft border border-primary/20 text-primary'
                          }`}
                        >
                          <ShieldAlert className="w-3.5 h-3.5 shrink-0 mt-0.5" strokeWidth={1.6} />
                          <span className="text-ink/90">{cf.message}</span>
                        </div>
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

              {/* 卡片 3：确定性 CTP 交期预估双方案对比卡 */}
              {msg.ctpResult && (
                <div className="rounded-md border border-hairline bg-canvas-card p-3 space-y-2.5 text-[12px]">
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-medium text-ink text-[12.5px] flex items-center gap-1">
                      <CalendarClock className="w-3.5 h-3.5 text-primary" strokeWidth={1.6} />
                      交期预估对比
                    </span>
                    <Badge variant={msg.ctpAdoptedVersion ? 'success' : 'navy'}>
                      {msg.ctpAdoptedVersion ? '已转正发布' : '未发布试算'}
                    </Badge>
                  </div>

                  <div className="rounded-xs bg-canvas-soft px-2.5 py-1.5 text-[11px] text-body space-y-0.5">
                    <div className="font-medium text-ink">
                      {msg.ctpResult.inquiry.customer_name} · {msg.ctpResult.inquiry.product_name}
                    </div>
                    <div className="tabular-nums text-body-mid">
                      数量 {msg.ctpResult.inquiry.quantity} 件 · 期望交期{' '}
                      {shortDateTime(msg.ctpResult.inquiry.desired_due_date)}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    {[msg.ctpResult.conservative, msg.ctpResult.aggressive].map((plan) => {
                      const isAdopted = msg.ctpAdoptedVersion === plan.version_id;
                      return (
                        <div
                          key={plan.mode_key}
                          className={`rounded-xs border p-2 space-y-1.5 ${
                            isAdopted
                              ? 'border-success bg-success-soft/40'
                              : 'border-hairline bg-canvas-card'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-[11.5px] font-medium text-ink">
                              {plan.mode_key === 'conservative' ? '保守预估' : '激进预估'}
                            </span>
                            <span
                              className={`text-[10px] px-1.5 py-0.5 rounded-pill font-medium ${
                                plan.meets_desired
                                  ? 'bg-success-soft text-success'
                                  : 'bg-warning-soft text-warning'
                              }`}
                            >
                              {plan.meets_desired ? '可满足' : '超期'}
                            </span>
                          </div>
                          <div className="text-[12px] font-medium text-primary tabular-nums">
                            {shortDateTime(plan.promised_delivery_date)}
                          </div>
                          <div className="text-[10.5px] text-body-mid space-y-0.5 tabular-nums">
                            <div>影响老单：{plan.affected_old_orders} 张</div>
                            <div>
                              换模增量：{plan.changeover_delta_minutes >= 0 ? '+' : ''}
                              {plan.changeover_delta_minutes}m
                            </div>
                          </div>
                          {!msg.ctpAdoptedVersion ? (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                adoptSimulationVersion(
                                  msg.id,
                                  'ctp',
                                  plan.version_id,
                                  `交期预估·${plan.mode_title}`
                                )
                              }
                              className={`w-full rounded-pill py-1 text-[11px] font-medium transition-colors ${
                                plan.mode_key === 'conservative'
                                  ? 'bg-primary text-white hover:bg-primary-dark'
                                  : 'border border-primary text-primary hover:bg-primary-soft'
                              }`}
                            >
                              采纳并转正
                            </button>
                          ) : (
                            isAdopted && (
                              <div className="text-[11px] text-success font-medium text-center">
                                已发布生效
                              </div>
                            )
                          )}
                        </div>
                      );
                    })}
                  </div>

                  <div className="flex items-center justify-between pt-1 border-t border-hairline text-[11px]">
                    <button
                      type="button"
                      onClick={() =>
                        onInspectPlanVersion?.(msg.ctpResult!.conservative.version_id)
                      }
                      className="text-body-mid hover:text-primary"
                    >
                      预览甘特图
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigate('simulation', 'ctp')}
                      className="text-primary font-medium hover:underline"
                    >
                      前往模拟页看完整明细 ↗
                    </button>
                  </div>
                </div>
              )}

              {/* 卡片 4：确定性紧急插单影响试算卡 */}
              {msg.rushResult && msg.rushResult.plan && (
                <div className="rounded-md border border-hairline bg-canvas-card p-3 space-y-2.5 text-[12px]">
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-medium text-ink text-[12.5px] flex items-center gap-1">
                      <Flame className="w-3.5 h-3.5 text-warning" strokeWidth={1.6} />
                      紧急插单影响试算
                    </span>
                    <Badge variant={msg.rushAdoptedVersion ? 'success' : 'warning'}>
                      {msg.rushAdoptedVersion ? '已采纳发布' : '未发布试算'}
                    </Badge>
                  </div>

                  <div className="rounded-xs bg-canvas-soft px-2.5 py-1.5 text-[11px] space-y-0.5">
                    <div className="font-medium text-ink">
                      {msg.rushResult.order_id} · {msg.rushResult.order_info.customer_name}
                    </div>
                    <div className="text-body-mid tabular-nums">
                      目标交期 {shortDateTime(msg.rushResult.target_due_date)} → 预计完工{' '}
                      <strong className="text-primary">
                        {shortDateTime(msg.rushResult.plan.rush_estimated_finish)}
                      </strong>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-1.5 text-center">
                    <div className="rounded-xs border border-hairline bg-canvas-soft py-1.5 px-1">
                      <div className="text-[10.5px] text-body-mid">影响老单</div>
                      <div className="text-[13px] font-medium text-ink tabular-nums">
                        {msg.rushResult.plan.affected_old_orders} 张
                      </div>
                    </div>
                    <div className="rounded-xs border border-hairline bg-canvas-soft py-1.5 px-1">
                      <div className="text-[10.5px] text-body-mid">平均推迟</div>
                      <div className="text-[13px] font-medium text-ink tabular-nums">
                        {msg.rushResult.plan.avg_delay_minutes}m
                      </div>
                    </div>
                    <div className="rounded-xs border border-hairline bg-canvas-soft py-1.5 px-1">
                      <div className="text-[10.5px] text-body-mid">换模变化</div>
                      <div className="text-[13px] font-medium text-ink tabular-nums">
                        {msg.rushResult.plan.changeover_delta_minutes >= 0 ? '+' : ''}
                        {msg.rushResult.plan.changeover_delta_minutes}m
                      </div>
                    </div>
                  </div>

                  {msg.rushResult.plan.affected_diffs.filter((d) => d.delta_minutes > 0).length >
                    0 && (
                    <div className="space-y-1 text-[11px]">
                      <div className="text-body-mid">受推迟老单摘要：</div>
                      {msg.rushResult.plan.affected_diffs
                        .filter((d) => d.delta_minutes > 0)
                        .slice(0, 3)
                        .map((d) => (
                          <div
                            key={d.order_id}
                            className="flex items-center justify-between rounded-xs bg-canvas-soft px-2 py-1 tabular-nums"
                          >
                            <span className="truncate text-ink">
                              {d.order_id} {d.customer_name.slice(0, 4)}
                            </span>
                            <span
                              className={
                                d.newly_late
                                  ? 'text-danger font-medium shrink-0'
                                  : 'text-warning shrink-0'
                              }
                            >
                              +{d.delta_minutes}m{d.newly_late ? ' (逾期)' : ''}
                            </span>
                          </div>
                        ))}
                    </div>
                  )}

                  {!msg.rushAdoptedVersion ? (
                    <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-hairline">
                      <button
                        type="button"
                        onClick={() => onInspectPlanVersion?.(msg.rushResult!.plan!.version_id)}
                        className="text-[11.5px] text-body-mid hover:text-primary"
                      >
                        预览甘特图
                      </button>
                      <Button
                        variant="primary"
                        size="sm"
                        loading={busy}
                        onClick={() =>
                          adoptSimulationVersion(
                            msg.id,
                            'rush',
                            msg.rushResult!.plan!.version_id,
                            `紧急插单 ${msg.rushResult!.order_id}`
                          )
                        }
                      >
                        <Check className="w-3.5 h-3.5" strokeWidth={1.5} />
                        一键采纳发布
                      </Button>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between pt-1 border-t border-hairline text-[11.5px]">
                      <span className="text-success font-medium">已发布生效</span>
                      <button
                        type="button"
                        onClick={() => onNavigate('schedule', 'gantt')}
                        className="text-primary font-medium hover:underline"
                      >
                        查看新甘特图 ↗
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Bottom Unified Composer */}
      <div className="border-t border-hairline px-3.5 py-2.5 space-y-2 bg-canvas-card shrink-0">
        {/* 5 个客户体验场景一键胶囊 */}
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setPinnedMode('auto');
              setInput(SAMPLE_ORDER_TEXT);
              inputRef.current?.focus();
            }}
            className="inline-flex items-center gap-1 rounded-pill border border-hairline bg-canvas-card px-2 py-0.5 text-[11px] text-body hover:border-primary hover:text-primary transition-colors"
          >
            <FileText className="w-3 h-3" strokeWidth={1.5} />
            微信急单
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setPinnedMode('auto');
              setInput(SAMPLE_RULE_TEXT);
              inputRef.current?.focus();
            }}
            className="inline-flex items-center gap-1 rounded-pill border border-hairline bg-canvas-card px-2 py-0.5 text-[11px] text-body hover:border-primary hover:text-primary transition-colors"
          >
            <ShieldPlus className="w-3 h-3" strokeWidth={1.5} />
            口述规则
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => handleSubmit(SAMPLE_CTP_TEXT, 'auto')}
            className="inline-flex items-center gap-1 rounded-pill border border-primary/30 bg-primary-soft px-2 py-0.5 text-[11px] text-primary hover:bg-primary hover:text-white transition-colors"
          >
            <CalendarClock className="w-3 h-3" strokeWidth={1.5} />
            新单报交期
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => handleSubmit(SAMPLE_RUSH_TEXT, 'auto')}
            className="inline-flex items-center gap-1 rounded-pill border border-warning/30 bg-warning-soft px-2 py-0.5 text-[11px] text-warning hover:bg-warning hover:text-white transition-colors"
          >
            <Flame className="w-3 h-3" strokeWidth={1.5} />
            急单插单
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => handleSubmit(SAMPLE_DIAGNOSE_TEXT, 'auto')}
            className="inline-flex items-center gap-1 rounded-pill border border-hairline bg-canvas-card px-2 py-0.5 text-[11px] text-body hover:border-primary hover:text-primary transition-colors"
          >
            <Stethoscope className="w-3 h-3" strokeWidth={1.5} />
            风险体检
          </button>
        </div>

        {/* 若由外部按钮定向唤起，显示可取消的模式标签 */}
        {pinnedMode !== 'auto' && (
          <div className="flex items-center justify-between rounded-xs bg-primary-soft px-2 py-1 text-[11px] text-primary">
            <span>
              当前定向模式：{pinnedMode === 'order' ? '非标订单清洗' : '口述规则草稿'}
            </span>
            <button
              type="button"
              onClick={() => setPinnedMode('auto')}
              className="hover:underline"
            >
              恢复智能识别
            </button>
          </div>
        )}

        {/* 统一自然语言输入框 */}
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
            placeholder="直接发话：贴微信急单、口述规则、问新单交期、查插单影响..."
            className="w-full resize-none rounded-sm border border-hairline bg-canvas-soft px-3 py-2 pr-10 text-[12.5px] leading-5 text-ink placeholder:text-mute focus:border-primary focus:bg-canvas-card focus:outline-none"
          />
          <button
            type="button"
            disabled={busy || !input.trim()}
            onClick={() => handleSubmit()}
            className="absolute right-2 bottom-2 flex h-7 w-7 items-center justify-center rounded-full bg-primary text-white hover:bg-primary-dark disabled:bg-canvas-mid disabled:text-mute transition-colors"
            title="发送（自动识别意图）"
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
