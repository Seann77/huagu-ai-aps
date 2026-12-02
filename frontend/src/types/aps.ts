export type MainTabKey = 'rules' | 'schedule' | 'simulation';

export type ScheduleSubTab = 'orders' | 'gantt' | 'utilization' | 'tasks';
export type PlanSubTab = 'gantt' | 'utilization' | 'tasks';
export type SimSubTab = 'rush' | 'ctp';
export type RulesSubTab = 'master' | 'strategy' | 'rules';
export type MasterSubTab = 'machines' | 'products' | 'changeover' | 'materials';
export type ExcelKind =
  | 'all'
  | 'orders'
  | 'master'
  | 'machines'
  | 'products'
  | 'changeover'
  | 'materials';

export interface RuleHitEvidence {
  rule_code: string;
  rule_name: string;
  category: string;
  effect: string;
}

export interface BlockReason {
  rule_code: string;
  rule_name: string;
  category: string;
  reason: string;
}

export interface BlockedOrderSummary {
  order_id: string;
  customer_name: string;
  product_name: string;
  reasons: BlockReason[];
}

export interface RuleHitSummaryItem {
  rule_code: string;
  rule_name: string;
  category: string;
  template_type: string;
  count: number;
  samples: string[];
}

export interface SummaryKpi {
  on_time_rate: number;
  avg_utilization: number;
  changeover_ratio: number;
  total_changeover_min: number;
  total_process_min: number;
  total_tardiness_min: number;
  late_order_count: number;
  blocked_order_count: number;
  scheduled_order_count: number;
  makespan_hours: number;
  enabled_rules_count?: number;
  checked_rules_count?: number;
  missed_rules_count?: number;
  pre_check_hit_count?: number;
  hard_constraint_hit_count?: number;
  soft_preference_hit_count?: number;
}

export interface PlanVersion {
  version_id: string;
  label: string;
  scene_type: 'SCHEDULE' | 'RUSH_INSERT' | 'CTP' | 'RESCHEDULE' | string;
  strategy_mode: 'delivery' | 'efficiency' | 'balanced' | string;
  rules_enabled: boolean;
  is_baseline: boolean;
  is_published: boolean;
  parent_version_id: string;
  summary_kpi: SummaryKpi;
  blocked_orders: BlockedOrderSummary[];
  rule_hits_summary: RuleHitSummaryItem[];
  comparison_meta: Record<string, unknown>;
  created_at: string;
  published_at: string;
}

export interface ThinkingStep {
  step: number;
  title: string;
  status: 'done' | 'running' | 'pending';
  detail: string;
}

export interface ScheduleResponse {
  version_id: string;
  label: string;
  scene_type: string;
  strategy_mode: string;
  rules_enabled: boolean;
  is_baseline: boolean;
  is_published: boolean;
  summary_kpi: SummaryKpi;
  blocked_orders: BlockedOrderSummary[];
  rule_hits_summary: RuleHitSummaryItem[];
  thinking_steps: ThinkingStep[];
}

export interface UnavailableWindow {
  start: string;
  end: string;
  reason?: string;
}

export interface MachineItem {
  code: string;
  name: string;
  machine_group: string;
  workshop: string;
  shift_calendar: [string, string][];
  unavailable_windows: UnavailableWindow[];
  status: 'normal' | 'down' | string;
  status_note: string;
  efficiency: number;
  updated_at?: string;
}

export interface RoutingStep {
  seq: number;
  op_name: string;
  machine_group: string;
  std_min_per_k: number;
  setup_base_min: number;
  material_code: string;
  material_per_k: number;
}

export interface ProductItem {
  product_code: string;
  name: string;
  product_family: string;
  material: string;
  mold_family: string;
  default_tags: string[];
  routing: RoutingStep[];
  updated_at?: string;
}

export interface ChangeoverItem {
  id?: number;
  machine_group: string;
  from_family: string;
  to_family: string;
  changeover_minutes: number;
  note: string;
}

export interface MaterialItem {
  material_code: string;
  name: string;
  spec?: string;
  unit?: string;
  on_hand: number;
  in_transit: number;
  eta_date: string;
  lead_time_days: number;
  updated_at?: string;
}

export interface ExcelValidatePreviewItem {
  row_no: number;
  key: string;
  summary: string;
}

export interface ExcelValidateErrorItem {
  row_no: number;
  field: string;
  message: string;
}

export interface ExcelValidateSheetReport {
  sheet_name: string;
  entity: string;
  total: number;
  valid: number;
  errors: number;
  preview: ExcelValidatePreviewItem[];
  error_details: ExcelValidateErrorItem[];
}

export interface ExcelValidateResponse {
  ok: boolean;
  kind: ExcelKind | string;
  total_rows: number;
  valid_rows: number;
  error_rows: number;
  missing_sheets: string[];
  sheets: ExcelValidateSheetReport[];
}

export interface ExcelImportResponse {
  ok: boolean;
  imported: Record<string, number>;
  total_imported: number;
  skipped_errors: number;
}

export interface PlanTask {
  id: number;
  version_id: string;
  order_id: string;
  seq: number;
  op_name: string;
  machine_code: string;
  machine_name: string;
  machine_group: string;
  setup_start: string;
  setup_end: string;
  setup_minutes: number;
  setup_from_family: string;
  setup_to_family: string;
  process_start: string;
  process_end: string;
  process_minutes: number;
  planned_finish: string;
  predicted_finish: string;
  actual_finish: string;
  is_locked: boolean;
  is_late: boolean;
  tardiness_minutes: number;
  hit_rules: RuleHitEvidence[];
  execution_status: 'pending' | 'dispatched' | 'in_progress' | 'completed' | 'delayed' | 'interrupted' | string;
  completed_qty: number;
  target_qty: number;
  actual_minutes: number;
  delay_minutes: number;
  exception_note: string;
  // enriched
  customer_name: string;
  customer_level: string;
  product_code: string;
  product_name: string;
  mold_family: string;
  due_date: string;
  is_urgent: boolean;
  is_non_standard: boolean;
  tags: string[];
}

export interface UtilizationCell {
  date: string;
  used_minutes: number;
  available_minutes: number;
  utilization: number;
}

export interface UtilizationRow {
  machine_code: string;
  machine_name: string;
  machine_group: string;
  workshop: string;
  status: string;
  avg_utilization: number;
  cells: UtilizationCell[];
}

export interface UtilizationMatrix {
  dates: string[];
  rows: UtilizationRow[];
}

export interface PlanDetailResponse {
  version: PlanVersion;
  horizon_start: string;
  machines: MachineItem[];
  tasks: PlanTask[];
  utilization: UtilizationMatrix;
}

export interface DashboardMachineCard {
  code: string;
  name: string;
  machine_group: string;
  workshop: string;
  status: 'normal' | 'down' | string;
  status_note: string;
  utilization: number;
  avg_utilization: number;
  task_count: number;
  is_bottleneck: boolean;
}

export interface OrderStepCapsule {
  seq: number;
  op_name: string;
  machine_code: string;
  status: string;
  is_locked: boolean;
  is_late: boolean;
}

export interface DashboardRiskOrder {
  order_id: string;
  customer_name: string;
  customer_level: string;
  product_name: string;
  quantity: number;
  due_date: string;
  planned_finish: string;
  predicted_finish: string;
  status: string;
  is_urgent: boolean;
  is_non_standard: boolean;
  tags: string[];
  is_late: boolean;
  has_delay: boolean;
  tardiness_minutes: number;
  block_reasons: BlockReason[];
  steps: OrderStepCapsule[];
}

export interface AiAlertItem {
  id: string;
  level: 'danger' | 'warning' | 'info' | string;
  title: string;
  message: string;
  action_label: string;
  action_type: 'navigate' | 'schedule' | string;
  target_tab: string;
}

export interface ExecutionLogItem {
  id: number;
  log_type: string;
  entity_type: string;
  entity_id: string;
  operator: string;
  summary: string;
  detail?: Record<string, unknown>;
  created_at: string;
}

export interface DashboardResponse {
  active_version: PlanVersion | null;
  rules_global_enabled: boolean;
  strategy_mode: string;
  data_dirty: boolean;
  dirty_reason?: string;
  kpi: {
    on_time_rate: number;
    avg_utilization: number;
    changeover_ratio: number;
    total_changeover_min: number;
    pending_or_alert_count: number;
    pending_confirm_count: number;
    exception_count: number;
    scheduled_order_count: number;
    late_order_count: number;
  };
  machine_cards: DashboardMachineCard[];
  risk_orders: DashboardRiskOrder[];
  gantt_preview: {
    horizon_start: string;
    machines: MachineItem[];
    tasks: PlanTask[];
  };
  ai_alerts: AiAlertItem[];
  recent_logs: ExecutionLogItem[];
}

export interface OrderItem {
  id: string;
  source: string;
  customer_name: string;
  customer_level: string;
  product_code: string;
  product_name: string;
  product_family: string;
  material: string;
  mold_family: string;
  quantity: number;
  due_date: string;
  is_non_standard: boolean;
  is_urgent: boolean;
  tags: string[];
  drawing_confirmed: boolean;
  drawing_no: string;
  material_ready: boolean;
  material_ready_time: string;
  checklist_confirmed: boolean;
  status: 'pending_confirm' | 'pending_schedule' | 'scheduled' | 'in_progress' | 'completed' | string;
  block_reasons: BlockReason[];
  confirm_note: string;
  confirmed_by: string;
  confirmed_at: string;
  raw_text: string;
  created_at: string;
  updated_at: string;
  tasks: PlanTask[];
  routing: RoutingStep[];
  planned_finish: string;
  predicted_finish: string;
  is_late: boolean;
  confirm_logs: ExecutionLogItem[];
}

export interface OrdersListResponse {
  counts: {
    all: number;
    pending_confirm: number;
    scheduled: number;
    pending_schedule: number;
  };
  items: OrderItem[];
  active_version_id: string;
}

export interface RuleItem {
  rule_code: string;
  name: string;
  category: 'pre_check' | 'hard_constraint' | 'soft_preference' | string;
  template_type: string;
  condition: Record<string, unknown>;
  action: Record<string, unknown>;
  description: string;
  enabled: boolean;
  hit_count: number;
  last_hit_at: string;
  source: string;
  created_at: string;
  updated_at: string;
}

export interface RulesListResponse {
  global_enabled: boolean;
  rules: RuleItem[];
  tag_dictionary: string[];
}

export interface StrategyConfig {
  mode: 'delivery' | 'efficiency' | 'balanced';
  constraints: {
    capacity_limit: boolean;
    changeover_time: boolean;
    process_sequence: boolean;
    work_calendar: boolean;
    material_ready: boolean;
    freeze_locked: boolean;
  };
  rules_global_enabled: boolean;
  data_dirty?: boolean;
  dirty_reason?: string;
}

export interface OrderDiffItem {
  order_id: string;
  customer_name: string;
  product_name: string;
  due_date: string;
  baseline_finish: string;
  new_finish: string;
  delta_minutes: number;
  becomes_late: boolean;
  newly_late: boolean;
}

export interface RushModeResult {
  version_id: string;
  summary_kpi: SummaryKpi;
  mode_key: 'rush' | 'normal' | 'rescue';
  mode_title: string;
  description: string;
  rush_order_id: string;
  target_due_date: string;
  rush_estimated_finish: string;
  rush_on_time: boolean;
  affected_old_orders: number;
  avg_delay_minutes: number;
  changeover_delta_minutes: number;
  affected_diffs: OrderDiffItem[];
}

export interface RushInsertResponse {
  order_id: string;
  order_info: OrderItem;
  target_due_date: string;
  baseline_version_id: string;
  plan?: RushModeResult;
  normal?: RushModeResult;
  rescue?: RushModeResult;
}

export interface CtpInquiryInfo {
  customer_name: string;
  customer_level: string;
  product_code: string;
  product_name: string;
  quantity: number;
  desired_due_date: string;
  tags: string[];
}

export interface CtpModeResult {
  version_id: string;
  summary_kpi: SummaryKpi;
  mode_key: 'conservative' | 'aggressive';
  mode_title: string;
  description: string;
  inquiry: CtpInquiryInfo;
  promised_delivery_date: string;
  meets_desired: boolean;
  affected_old_orders: number;
  avg_delay_minutes: number;
  changeover_delta_minutes: number;
  affected_diffs: OrderDiffItem[];
}

export interface CtpResponse {
  baseline_version_id: string;
  inquiry: CtpInquiryInfo;
  conservative: CtpModeResult;
  aggressive: CtpModeResult;
}

export interface ExecutionTasksResponse {
  active_version: PlanVersion | null;
  machines: MachineItem[];
  tasks: PlanTask[];
  has_deviation: boolean;
  mes_logs: ExecutionLogItem[];
}

export interface DraftOrder {
  customer_name: string;
  customer_level: string;
  product_code: string;
  product_name: string;
  product_family: string;
  material: string;
  mold_family: string;
  quantity: number;
  due_date: string;
  is_non_standard: boolean;
  is_urgent: boolean;
  drawing_confirmed: boolean;
  drawing_no: string;
  tags: string[];
  raw_text: string;
  parse_notes?: string[];
  memory_hits?: string[];
  engine_mode?: string;
}

export interface RuleConflictItem {
  rule_code: string;
  rule_name: string;
  level: 'warning' | 'info' | string;
  message: string;
}

export interface DraftRule {
  rule_code: string;
  name: string;
  category: 'pre_check' | 'hard_constraint' | 'soft_preference' | string;
  template_type: string;
  condition: Record<string, unknown>;
  action: Record<string, unknown>;
  description: string;
  new_tags: string[];
  conflicts?: RuleConflictItem[];
  human_summary?: string;
  engine_mode?: string;
}

export interface AgentChatResponse {
  ok: boolean;
  intent?: 'parse_order' | 'draft_rule' | 'ctp_simulate' | 'rush_simulate' | 'risk_diagnose' | 'trace_qa' | string;
  answer: string;
  tool_steps?: ThinkingStep[];
  draft_order?: DraftOrder;
  draft_rule?: DraftRule;
  ctp_result?: CtpResponse;
  rush_result?: RushInsertResponse;
  evidence: { type: string; ref: string; text: string }[];
  suggested_action: { label: string; tab: string; sub_tab?: string } | null;
  engine_mode?: string;
}

export interface AgentStatusResponse {
  ok: boolean;
  engine_mode: 'llm' | 'local_template' | string;
  model_name: string;
  memory_stats: {
    feedback_count: number;
    customer_pref_count: number;
    active_rule_count: number;
    tag_count: number;
  };
  recent_corrections: {
    time: string;
    order_id: string;
    customer_name: string;
    summary: string;
  }[];
}

export interface AgentFeedbackResponse {
  ok: boolean;
  learned: boolean;
  changed_fields: string[];
  diffs: string[];
  learned_summary: string;
  feedback_count: number;
}
