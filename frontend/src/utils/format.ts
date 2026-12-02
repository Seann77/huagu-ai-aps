export function parseDateTime(dtStr: string): Date {
  if (!dtStr) return new Date(2026, 10, 30, 8, 0);
  const clean = dtStr.trim().replace('T', ' ');
  const [datePart, timePart = '08:00'] = clean.split(' ');
  const [y, m, d] = datePart.split('-').map(Number);
  const [hh, mm] = timePart.split(':').map(Number);
  return new Date(y || 2026, (m || 11) - 1, d || 30, hh || 0, mm || 0, 0, 0);
}

export function diffMinutes(a: string, b: string): number {
  return Math.round((parseDateTime(a).getTime() - parseDateTime(b).getTime()) / 60000);
}

export function shortDateTime(dtStr?: string): string {
  if (!dtStr) return '—';
  const clean = dtStr.trim();
  if (clean.length >= 16) return clean.slice(5, 16); // MM-DD HH:MM
  return clean;
}

export function shortTime(dtStr?: string): string {
  if (!dtStr) return '—';
  const clean = dtStr.trim();
  if (clean.length >= 16) return clean.slice(11, 16);
  return clean;
}

export function formatMinutes(mins: number): string {
  if (!mins) return '0m';
  const abs = Math.abs(mins);
  const sign = mins < 0 ? '-' : '';
  if (abs < 60) return `${sign}${abs}m`;
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  return m > 0 ? `${sign}${h}h ${m}m` : `${sign}${h}h`;
}

export function formatQty(n: number): string {
  return Number(n || 0).toLocaleString('zh-CN');
}

export function strategyModeLabel(mode?: string): string {
  switch (mode) {
    case 'delivery':
      return '交期优先';
    case 'efficiency':
      return '效率优先';
    case 'balanced':
      return '均衡优先';
    default:
      return mode || '均衡优先';
  }
}

export function formatPlanVersionOption(v: {
  version_id: string;
  strategy_mode?: string;
  scene_type?: string;
  is_published?: boolean;
}): string {
  const mode = strategyModeLabel(v.strategy_mode);
  const sceneTag =
    v.scene_type === 'RUSH_NORMAL'
      ? ' · 常规插单'
      : v.scene_type === 'RUSH_RESCUE'
      ? ' · 救火插单'
      : v.scene_type === 'RESCHEDULE'
      ? ' · 动态重排'
      : '';
  const statusTag = v.is_published ? '（生效）' : '（试算）';
  return `${v.version_id} · ${mode}${sceneTag}${statusTag}`;
}

export function orderStatusMeta(status: string): {
  label: string;
  variant: 'navy' | 'success' | 'warning' | 'danger' | 'neutral' | 'sunset';
} {
  switch (status) {
    case 'pending_confirm':
      return { label: '待确认', variant: 'warning' };
    case 'pending_schedule':
      return { label: '待排产', variant: 'neutral' };
    case 'scheduled':
      return { label: '已排产', variant: 'navy' };
    case 'in_progress':
      return { label: '执行中', variant: 'success' };
    case 'completed':
      return { label: '已完工', variant: 'success' };
    default:
      return { label: status, variant: 'neutral' };
  }
}

export function execStatusMeta(status: string): {
  label: string;
  variant: 'navy' | 'success' | 'warning' | 'danger' | 'neutral' | 'sunset';
} {
  switch (status) {
    case 'pending':
      return { label: '未下发', variant: 'neutral' };
    case 'dispatched':
      return { label: '已下发', variant: 'navy' };
    case 'in_progress':
      return { label: '加工中', variant: 'success' };
    case 'completed':
      return { label: '已完工', variant: 'success' };
    case 'delayed':
      return { label: '报工延期', variant: 'danger' };
    case 'interrupted':
      return { label: '机台中断', variant: 'danger' };
    default:
      return { label: status, variant: 'neutral' };
  }
}

export function ruleCategoryMeta(category: string): {
  label: string;
  variant: 'warning' | 'danger' | 'navy' | 'neutral' | 'sunset';
} {
  switch (category) {
    case 'pre_check':
      return { label: '需人工确认', variant: 'warning' };
    case 'hard_constraint':
      return { label: '硬约束', variant: 'danger' };
    case 'soft_preference':
      return { label: '软偏好', variant: 'navy' };
    case 'priority':
      return { label: '加急优先', variant: 'sunset' };
    default:
      return { label: category, variant: 'neutral' };
  }
}

export function formatRuleCondition(cond: Record<string, unknown>): string {
  const parts: string[] = [];
  if (cond.is_non_standard === true) parts.push('非标件');
  if (cond.drawing_confirmed === false) parts.push('图号未确认');
  if (cond.checklist_confirmed === false) parts.push('人工核查未确认');
  if (cond.customer_level) parts.push(`客户等级=${cond.customer_level}`);
  if (cond.product_family) parts.push(`产品族=${cond.product_family}`);
  if (cond.op_name) parts.push(`工序=${cond.op_name}`);
  if (cond.material_cross_stainless) parts.push('不锈钢与碳钢跨材质切换');
  const tagsAny = cond.tags_any as string[] | undefined;
  if (tagsAny?.length) parts.push(`特征含[${tagsAny.join('/')}]`);
  const tagsAll = cond.tags_all as string[] | undefined;
  if (tagsAll?.length) parts.push(`特征同时含[${tagsAll.join('+')}]`);
  return parts.length ? parts.join(' 且 ') : '适用全部符合条件工单';
}

export function formatRuleAction(action: Record<string, unknown>): string {
  if (action.reason) return String(action.reason);
  if (action.block_reason) return String(action.block_reason);
  const allowed = action.allowed_machines as string[] | undefined;
  if (allowed?.length) return `限定仅允许机台 ${allowed.join(' / ')}`;
  const forbidden = action.forbidden_machines as string[] | undefined;
  if (forbidden?.length) return `禁用机台 ${forbidden.join(' / ')}`;
  if (action.no_cross_shift) return '禁止跨班次中断，需完整落入单班次窗';
  if (action.skip_op_name) return `自动跳过「${action.skip_op_name}」工序`;
  if (action.extra_changeover_min) return `额外叠加清机换模 ${action.extra_changeover_min} 分钟`;
  if (action.tardiness_multiplier) return `延期惩罚权重 ×${action.tardiness_multiplier}`;
  return JSON.stringify(action);
}
