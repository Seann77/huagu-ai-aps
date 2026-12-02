import type {
  AgentChatResponse,
  AgentFeedbackResponse,
  AgentStatusResponse,
  CtpResponse,
  DashboardResponse,
  DraftOrder,
  DraftRule,
  ExcelImportResponse,
  ExcelKind,
  ExcelValidateResponse,
  ExecutionTasksResponse,
  MasterSubTab,
  OrdersListResponse,
  PlanDetailResponse,
  PlanVersion,
  RulesListResponse,
  RushInsertResponse,
  ScheduleResponse,
  StrategyConfig,
} from '../types/aps';

async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: {
      'Content-Type': 'application/json',
      ...(options?.headers || {}),
    },
    ...options,
  });
  if (!res.ok) {
    let msg = `请求失败 (${res.status})`;
    try {
      const data = await res.json();
      if (data?.detail) msg = String(data.detail);
    } catch {
      // ignore json parse error
    }
    throw new Error(msg);
  }
  return res.json() as Promise<T>;
}

export const api = {
  // 1. 驾驶舱
  getDashboard: () => request<DashboardResponse>('/api/v1/dashboard'),

  // 2. 生产工单
  getOrders: (status: 'all' | 'pending_confirm' | 'scheduled' = 'all') =>
    request<OrdersListResponse>(`/api/v1/orders?status=${encodeURIComponent(status)}`),

  createOrder: (payload: {
    id?: string;
    source?: string;
    customer_name: string;
    customer_level: string;
    product_code: string;
    quantity: number;
    due_date: string;
    is_non_standard: boolean;
    is_urgent: boolean;
    tags: string[];
    drawing_confirmed: boolean;
    drawing_no?: string;
    material_ready?: boolean;
    material_ready_time?: string;
    checklist_confirmed?: boolean;
    raw_text?: string;
  }) =>
    request<{ ok: boolean; order_id: string; status: string; block_reasons: unknown[] }>(
      '/api/v1/orders',
      { method: 'POST', body: JSON.stringify(payload) }
    ),

  updateOrder: (
    orderId: string,
    payload: {
      customer_name?: string;
      customer_level?: string;
      product_code?: string;
      quantity?: number;
      due_date?: string;
      is_non_standard?: boolean;
      is_urgent?: boolean;
      tags?: string[];
      drawing_confirmed?: boolean;
      drawing_no?: string;
    }
  ) =>
    request<{ ok: boolean; order_id: string }>(
      `/api/v1/orders/${encodeURIComponent(orderId)}`,
      { method: 'PUT', body: JSON.stringify(payload) }
    ),

  deleteOrder: (orderId: string) =>
    request<{ ok: boolean; order_id: string }>(
      `/api/v1/orders/${encodeURIComponent(orderId)}`,
      { method: 'DELETE' }
    ),

  confirmOrder: (
    orderId: string,
    payload: {
      operator: string;
      note: string;
      drawing_no?: string;
      confirm_drawing?: boolean;
      confirm_checklist?: boolean;
      confirm_material?: boolean;
    }
  ) =>
    request<{ ok: boolean; order_id: string; confirmed_at: string; status: string }>(
      `/api/v1/orders/${encodeURIComponent(orderId)}/confirm`,
      { method: 'POST', body: JSON.stringify(payload) }
    ),

  // 3. 排产计划与版本
  getPlans: () => request<{ items: PlanVersion[] }>('/api/v1/plans'),

  getPlanDetail: (versionId: string) =>
    request<PlanDetailResponse>(`/api/v1/plans/${encodeURIComponent(versionId)}`),

  runSchedule: (payload: {
    strategy_mode?: string;
    rules_enabled?: boolean;
    scene_type?: string;
    publish?: boolean;
  } = {}) =>
    request<ScheduleResponse>('/api/v1/plans/schedule', {
      method: 'POST',
      body: JSON.stringify({
        scene_type: 'SCHEDULE',
        publish: true,
        ...payload,
      }),
    }),

  publishPlan: (versionId: string) =>
    request<{ ok: boolean; version_id: string; published_at: string }>(
      `/api/v1/plans/${encodeURIComponent(versionId)}/publish`,
      { method: 'POST' }
    ),

  dispatchPlan: (versionId: string) =>
    request<{ ok: boolean; version_id: string; dispatched_count: number }>(
      `/api/v1/plans/${encodeURIComponent(versionId)}/dispatch`,
      { method: 'POST' }
    ),

  // 4. 模拟与插单
  runRushInsert: (payload: {
    order_id: string;
    target_due_date: string;
    force_confirm_drawing?: boolean;
  }) =>
    request<RushInsertResponse>('/api/v1/plans/rush-insert', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  runCtp: (payload: {
    customer_name: string;
    customer_level: string;
    product_code: string;
    quantity: number;
    desired_due_date: string;
    is_non_standard: boolean;
    tags: string[];
  }) =>
    request<CtpResponse>('/api/v1/plans/ctp', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // 5. 生产执行与 MES
  getExecutionTasks: () => request<ExecutionTasksResponse>('/api/v1/execution/tasks'),

  postMesEvent: (payload: {
    event_key?: string;
    event_type: 'start' | 'report' | 'complete' | 'delay' | 'machine_down' | 'machine_recover';
    task_id?: number;
    order_id?: string;
    seq?: number;
    machine_code?: string;
    completed_qty?: number;
    actual_minutes?: number;
    delay_minutes?: number;
    note?: string;
    operator?: string;
  }) =>
    request<{ ok: boolean; summary?: string; message?: string; idempotent_hit?: boolean }>(
      '/api/v1/mes/events',
      { method: 'POST', body: JSON.stringify(payload) }
    ),

  // 6. 规则、策略与基础数据
  getRules: () => request<RulesListResponse>('/api/v1/rules'),

  createRule: (payload: {
    rule_code?: string;
    name: string;
    category: string;
    template_type: string;
    condition: Record<string, unknown>;
    action: Record<string, unknown>;
    description: string;
    enabled?: boolean;
    source?: string;
    new_tags?: string[];
  }) =>
    request<{ ok: boolean; rule_code: string; tag_dictionary: string[] }>('/api/v1/rules', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  patchRules: (payload: {
    global_enabled?: boolean;
    rule_code?: string;
    enabled?: boolean;
    name?: string;
    category?: string;
    template_type?: string;
    description?: string;
    condition?: Record<string, unknown>;
    action?: Record<string, unknown>;
  }) => {
    if (payload.rule_code && payload.global_enabled === undefined) {
      const { rule_code, ...rest } = payload;
      return request<{ ok: boolean }>(
        `/api/v1/rules/${encodeURIComponent(rule_code)}`,
        {
          method: 'PATCH',
          body: JSON.stringify(rest),
        }
      );
    }
    return request<{ ok: boolean }>('/api/v1/rules', {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  deleteRule: (ruleCode: string) =>
    request<{ ok: boolean; rule_code: string }>(
      `/api/v1/rules/${encodeURIComponent(ruleCode)}`,
      { method: 'DELETE' }
    ),

  getStrategy: () => request<StrategyConfig>('/api/v1/strategy'),

  updateStrategy: (payload: Partial<StrategyConfig>) =>
    request<StrategyConfig>('/api/v1/strategy', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  getMaster: <T>(entity: MasterSubTab | 'tags') =>
    request<{ entity: string; items: T[] }>(`/api/v1/master/${entity}`),

  updateMaster: (entity: MasterSubTab, items: unknown[]) =>
    request<{ ok: boolean; entity: string; updated: number }>(`/api/v1/master/${entity}`, {
      method: 'PUT',
      body: JSON.stringify({ items }),
    }),

  createMasterItem: (entity: MasterSubTab, item: Record<string, unknown>) =>
    request<{ ok: boolean; entity: string; id: string }>(`/api/v1/master/${entity}`, {
      method: 'POST',
      body: JSON.stringify({ item }),
    }),

  updateMasterItem: (entity: MasterSubTab, itemId: string, item: Record<string, unknown>) =>
    request<{ ok: boolean; entity: string; id: string }>(
      `/api/v1/master/${entity}/${encodeURIComponent(itemId)}`,
      {
        method: 'PUT',
        body: JSON.stringify({ item }),
      }
    ),

  deleteMasterItem: (entity: MasterSubTab, itemId: string) =>
    request<{ ok: boolean; entity: string; deleted: string }>(
      `/api/v1/master/${entity}/${encodeURIComponent(itemId)}`,
      {
        method: 'DELETE',
      }
    ),

  // Excel 校验、导入与导出
  validateExcel: async (file: File, kind: ExcelKind = 'all') => {
    const formData = new FormData();
    formData.append('file', file);
    const res = await fetch(`/api/v1/excel/validate?kind=${encodeURIComponent(kind)}`, {
      method: 'POST',
      body: formData,
    });
    if (!res.ok) {
      let msg = `校验失败 (${res.status})`;
      try {
        const d = await res.json();
        if (d?.detail) msg = String(d.detail);
      } catch {
        // ignore
      }
      throw new Error(msg);
    }
    return res.json() as Promise<ExcelValidateResponse>;
  },

  importExcel: async (file: File, kind: ExcelKind = 'all') => {
    const formData = new FormData();
    formData.append('file', file);
    const res = await fetch(`/api/v1/excel/import?kind=${encodeURIComponent(kind)}`, {
      method: 'POST',
      body: formData,
    });
    if (!res.ok) {
      let msg = `导入失败 (${res.status})`;
      try {
        const d = await res.json();
        if (d?.detail) msg = String(d.detail);
      } catch {
        // ignore
      }
      throw new Error(msg);
    }
    return res.json() as Promise<ExcelImportResponse>;
  },

  templateUrl: (kind: ExcelKind = 'all') =>
    `/api/v1/excel/template?kind=${encodeURIComponent(kind)}`,
  ordersExportUrl: () => '/api/v1/orders/export',
  planExportUrl: (versionId: string) =>
    `/api/v1/plans/${encodeURIComponent(versionId)}/export`,

  // 7. 左侧 AI 排产助手 & 演示重置
  parseOrderText: (text: string) =>
    request<{ ok: boolean; draft_order: DraftOrder }>('/api/v1/agent/parse-order', {
      method: 'POST',
      body: JSON.stringify({ text }),
    }),

  draftRuleFromSpeech: (text: string) =>
    request<{ ok: boolean; draft_rule: DraftRule }>('/api/v1/agent/draft-rule', {
      method: 'POST',
      body: JSON.stringify({ text }),
    }),

  chatWithAgent: (text: string) =>
    request<AgentChatResponse>('/api/v1/agent/chat', {
      method: 'POST',
      body: JSON.stringify({ text }),
    }),

  getAgentStatus: () => request<AgentStatusResponse>('/api/v1/agent/status'),

  recordAgentFeedback: (payload: {
    raw_text: string;
    ai_draft: Record<string, unknown>;
    final_order: Record<string, unknown>;
    order_id?: string;
  }) =>
    request<AgentFeedbackResponse>('/api/v1/agent/feedback', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  resetDemo: () =>
    request<{ ok: boolean; version_id: string; message: string }>('/api/v1/demo/reset', {
      method: 'POST',
    }),
};
