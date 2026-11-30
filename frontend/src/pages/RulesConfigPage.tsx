import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Database,
  Info,
  Pencil,
  Plus,
  RotateCcw,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Tag,
  Trash2,
  Upload,
} from 'lucide-react';
import { api } from '../api/client';
import { ExcelImportModal } from '../components/ExcelImportModal';
import {
  Badge,
  Button,
  ConfirmModal,
  GrandchildTabs,
  Modal,
  PageHeader,
  RowAction,
  Switch,
} from '../components/ui';
import type {
  ChangeoverItem,
  MachineItem,
  MasterSubTab,
  MaterialItem,
  ProductItem,
  RoutingStep,
  RuleItem,
  RulesListResponse,
  RulesSubTab,
  StrategyConfig,
  UnavailableWindow,
} from '../types/aps';
import {
  formatRuleAction,
  formatRuleCondition,
  ruleCategoryMeta,
} from '../utils/format';

interface RulesConfigPageProps {
  initialSubTab?: RulesSubTab;
  refreshTick: number;
  onOpenAiRuleDrafter: () => void;
  onDataMutated: (msg: string) => Promise<void>;
  onError: (msg: string) => void;
}

const STRATEGY_CARDS: {
  mode: StrategyConfig['mode'];
  title: string;
  desc: string;
  badge: string;
  deliveryPct: number;
  changeoverPct: number;
  makespanPct: number;
  scenario: string;
}[] = [
  {
    mode: 'delivery',
    title: '交期优先',
    desc: '谁快到交期先排谁，宁可多换几次模具，也要优先保证订单按时交付。',
    badge: '保准交',
    deliveryPct: 88,
    changeoverPct: 9,
    makespanPct: 3,
    scenario: '旺季催单紧、大客户违约考核严格时',
  },
  {
    mode: 'efficiency',
    title: '效率优先',
    desc: '优先把同模具、同材质的订单合并连排，大幅减少停机换模耗时、提升设备产出。',
    badge: '少换模',
    deliveryPct: 16,
    changeoverPct: 80,
    makespanPct: 4,
    scenario: '同模具订单集中、追求少换模多出货时',
  },
  {
    mode: 'balanced',
    title: '均衡优先',
    desc: '综合平衡按时交付与换模效率，避免大面积延期也避免频繁调机停产。',
    badge: '推荐默认',
    deliveryPct: 53,
    changeoverPct: 42,
    makespanPct: 5,
    scenario: '日常稳态排产，兼顾交期与设备利用率',
  },
];

type BusinessOptionKey = 'changeover_time' | 'work_calendar' | 'material_ready' | 'freeze_locked';

const BUSINESS_OPTIONS: {
  key: BusinessOptionKey;
  title: string;
  onDesc: string;
  offDesc: string;
}[] = [
  {
    key: 'changeover_time',
    title: '计算换模准备时间',
    onDesc: '按「换型时间矩阵」自动预留换模停机时段，并在甘特图显式标出。',
    offDesc: '忽略换模耗时，用于测算理论极限产能或免换模车间排程。',
  },
  {
    key: 'work_calendar',
    title: '按班次与设备保养日历排产',
    onDesc: '遵循每日早晚班次作息，自动避开午休与设备计划保养/停机窗。',
    offDesc: '切换为 24 小时连续加班模式，用于评估加班赶工能否达成紧交期。',
  },
  {
    key: 'material_ready',
    title: '校验原料齐套后再开工',
    onDesc: '未齐料且无预计到货日的工单暂缓入排；有在途预计到货日则按到料时刻开工。',
    offDesc: '忽略缺料限制先排全局计划，便于识别产能缺口并倒逼采购催料。',
  },
  {
    key: 'freeze_locked',
    title: '保护车间已开工任务不被挪动',
    onDesc: '已在机台上开工或报工锁定的工序，在任何重排与插单中严禁更改机台与时段。',
    offDesc: '允许推倒重排全部工序（仅建议模拟演练时临时使用）。',
  },
];

const STANDARD_MACHINE_GROUPS = [
  '冷镦',
  '切边',
  '搓丝',
  '清洗',
  '热处理',
  '表面处理',
  '检验',
  '包装',
];

const DEFAULT_PRODUCT_ROUTING: RoutingStep[] = [
  { seq: 10, op_name: '冷镦成型', machine_group: '冷镦', std_min_per_k: 35, setup_base_min: 15, material_code: 'MAT-35CRMO', material_per_k: 24 },
  { seq: 20, op_name: '切边倒角', machine_group: '切边', std_min_per_k: 14, setup_base_min: 5, material_code: 'MAT-35CRMO', material_per_k: 0 },
  { seq: 30, op_name: '搓丝成型', machine_group: '搓丝', std_min_per_k: 20, setup_base_min: 10, material_code: 'MAT-35CRMO', material_per_k: 0 },
  { seq: 40, op_name: '清洗脱脂', machine_group: '清洗', std_min_per_k: 10, setup_base_min: 0, material_code: 'MAT-35CRMO', material_per_k: 0 },
  { seq: 50, op_name: '热处理调质', machine_group: '热处理', std_min_per_k: 26, setup_base_min: 0, material_code: 'MAT-35CRMO', material_per_k: 0 },
  { seq: 60, op_name: '表面处理', machine_group: '表面处理', std_min_per_k: 16, setup_base_min: 5, material_code: 'MAT-35CRMO', material_per_k: 0 },
  { seq: 70, op_name: '光学检验', machine_group: '检验', std_min_per_k: 12, setup_base_min: 0, material_code: 'MAT-35CRMO', material_per_k: 0 },
  { seq: 80, op_name: '计数包装', machine_group: '包装', std_min_per_k: 8, setup_base_min: 0, material_code: 'MAT-35CRMO', material_per_k: 0 },
];

const DEFAULT_SHIFTS: [string, string][] = [
  ['08:00', '12:00'],
  ['13:00', '17:30'],
];

function parseTimeToMinutes(hhmm: string): number {
  const parts = hhmm.trim().split(':');
  if (parts.length !== 2) return -1;
  const h = Number(parts[0]);
  const m = Number(parts[1]);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return -1;
  return h * 60 + m;
}

function formatMachineDisplayName(m: MachineItem): string {
  if (!m.name) return m.code;
  if (m.name.includes(m.code)) {
    const stripped = m.name.replace(m.code, '').trim();
    return stripped || m.name;
  }
  return m.name;
}

function formatUnavailableWindowRange(w: UnavailableWindow): string {
  const s = (w.start || '').trim();
  const e = (w.end || '').trim();
  if (!s && !e) return '—';
  if (s.length >= 16 && e.length >= 16 && s.slice(0, 10) === e.slice(0, 10)) {
    return `${s.slice(5, 10)} ${s.slice(11, 16)}–${e.slice(11, 16)}`;
  }
  const sShort = s.length >= 16 ? s.slice(5, 16) : s;
  const eShort = e.length >= 16 ? e.slice(5, 16) : e;
  return `${sShort} – ${eShort}`;
}

const MASTER_IMPORT_TITLES: Record<MasterSubTab, string> = {
  machines: '导入机台与班次',
  products: '导入产品与工序路线',
  changeover: '导入换型时间矩阵',
  materials: '导入原料库存',
};

const STANDARD_OPS = [
  '冷镦成型',
  '切边倒角',
  '搓丝成型',
  '清洗脱脂',
  '热处理调质',
  '表面处理',
  '光学检验',
  '计数包装',
];

type RuleCategoryType = 'pre_check' | 'hard_constraint' | 'soft_preference';
type RuleTemplateType =
  | 'manual_confirm_block'
  | 'manual_checklist'
  | 'machine_restrict'
  | 'no_cross_shift'
  | 'conditional_skip_or_setup'
  | 'objective_weight';

const RULE_TEMPLATES: {
  value: RuleTemplateType;
  label: string;
  category: RuleCategoryType;
  hint: string;
}[] = [
  {
    value: 'manual_confirm_block',
    label: '人工确认门禁阻断',
    category: 'pre_check',
    hint: '满足条件（如非标件图号未确认）时拦入「待确认」，人工放行后入排',
  },
  {
    value: 'manual_checklist',
    label: '排产前人工核查清单',
    category: 'pre_check',
    hint: '老模具或特殊工艺件排产前触发人工核查提醒',
  },
  {
    value: 'machine_restrict',
    label: '机台限定 / 禁用',
    category: 'hard_constraint',
    hint: '指定工序仅允许使用特定机台，或禁止分配至某机台',
  },
  {
    value: 'no_cross_shift',
    label: '工序不可跨班中断',
    category: 'hard_constraint',
    hint: '要求热处理等连续工艺完整落入单一班次，不可跨班切分',
  },
  {
    value: 'conditional_skip_or_setup',
    label: '条件跳过工序 / 特殊换型',
    category: 'hard_constraint',
    hint: '按特征自动跳过指定工序，或叠加额外清机换模分钟数',
  },
  {
    value: 'objective_weight',
    label: '交期与优先级权重',
    category: 'soft_preference',
    hint: '提高重点客户或关键标签工单的延期惩罚权重',
  },
];

interface RuleFormState {
  name: string;
  category: RuleCategoryType;
  template_type: RuleTemplateType;
  tagsText: string;
  isNonStandard: boolean;
  drawingUnconfirmed: boolean;
  checklistUnconfirmed: boolean;
  crossStainless: boolean;
  opName: string;
  customerLevel: string;
  // action fields
  blockReason: string;
  restrictMode: 'allowed' | 'forbidden';
  machineCodes: string[];
  noCrossShiftReason: string;
  skipOrSetupMode: 'skip' | 'setup';
  skipOpName: string;
  extraChangeoverMin: number;
  tardinessMultiplier: number;
  sameMoldBonus: number;
  description: string;
}

const DEFAULT_RULE_FORM: RuleFormState = {
  name: '',
  category: 'pre_check',
  template_type: 'manual_confirm_block',
  tagsText: '',
  isNonStandard: true,
  drawingUnconfirmed: true,
  checklistUnconfirmed: false,
  crossStainless: false,
  opName: '',
  customerLevel: '',
  blockReason: '非标定制件图号尚未确认，需工艺签认后再放行排产',
  restrictMode: 'allowed',
  machineCodes: [],
  noCrossShiftReason: '热处理调质必须完整落入单班次，禁止跨班中断',
  skipOrSetupMode: 'skip',
  skipOpName: '热处理调质',
  extraChangeoverMin: 25,
  tardinessMultiplier: 2.5,
  sameMoldBonus: 15,
  description: '',
};

function ruleItemToForm(rule: RuleItem): RuleFormState {
  const cond = rule.condition || {};
  const act = rule.action || {};
  const tagsAny = Array.isArray(cond.tags_any) ? (cond.tags_any as string[]) : [];
  const tagsAll = Array.isArray(cond.tags_all) ? (cond.tags_all as string[]) : [];
  const mergedTags = Array.from(new Set([...tagsAny, ...tagsAll]));

  const allowed = Array.isArray(act.allowed_machines) ? (act.allowed_machines as string[]) : [];
  const forbidden = Array.isArray(act.forbidden_machines) ? (act.forbidden_machines as string[]) : [];
  const restrictMode: 'allowed' | 'forbidden' = forbidden.length > 0 && allowed.length === 0 ? 'forbidden' : 'allowed';
  const skipOrSetupMode: 'skip' | 'setup' = act.extra_changeover_min ? 'setup' : 'skip';

  const cat: RuleCategoryType =
    rule.category === 'pre_check' || rule.category === 'hard_constraint' || rule.category === 'soft_preference'
      ? rule.category
      : 'hard_constraint';
  const tpl: RuleTemplateType = RULE_TEMPLATES.some((t) => t.value === rule.template_type)
    ? (rule.template_type as RuleTemplateType)
    : RULE_TEMPLATES.find((t) => t.category === cat)?.value || 'machine_restrict';

  return {
    name: rule.name || '',
    category: cat,
    template_type: tpl,
    tagsText: mergedTags.join(', '),
    isNonStandard: cond.is_non_standard === true,
    drawingUnconfirmed: cond.drawing_confirmed === false,
    checklistUnconfirmed: cond.checklist_confirmed === false,
    crossStainless: Boolean(cond.material_cross_stainless),
    opName: typeof cond.op_name === 'string' ? cond.op_name : '',
    customerLevel: typeof cond.customer_level === 'string' ? cond.customer_level : '',
    blockReason:
      typeof act.block_reason === 'string'
        ? act.block_reason
        : typeof act.reason === 'string'
        ? act.reason
        : '',
    restrictMode,
    machineCodes: restrictMode === 'forbidden' ? forbidden : allowed,
    noCrossShiftReason:
      typeof act.reason === 'string' ? act.reason : '必须完整落入单班次，禁止跨班中断',
    skipOrSetupMode,
    skipOpName: typeof act.skip_op_name === 'string' ? act.skip_op_name : '热处理调质',
    extraChangeoverMin: Number(act.extra_changeover_min) || 25,
    tardinessMultiplier: Number(act.tardiness_multiplier) || 2.5,
    sameMoldBonus: Number(act.same_mold_bonus) || 15,
    description: rule.description || '',
  };
}

function buildRulePayload(form: RuleFormState): {
  name: string;
  category: RuleCategoryType;
  template_type: RuleTemplateType;
  condition: Record<string, unknown>;
  action: Record<string, unknown>;
  description: string;
  new_tags: string[];
} {
  const tags = Array.from(
    new Set(
      form.tagsText
        .split(/[,，\s]+/)
        .map((s) => s.trim())
        .filter(Boolean)
    )
  );
  const condition: Record<string, unknown> = {};
  if (tags.length > 0) condition.tags_any = tags;
  if (form.isNonStandard) condition.is_non_standard = true;
  if (form.template_type === 'manual_confirm_block' && form.drawingUnconfirmed) {
    condition.drawing_confirmed = false;
  }
  if (form.template_type === 'manual_checklist' && form.checklistUnconfirmed) {
    condition.checklist_confirmed = false;
  }
  if (form.template_type === 'conditional_skip_or_setup' && form.crossStainless) {
    condition.material_cross_stainless = true;
  }
  if (form.opName.trim()) {
    condition.op_name = form.opName.trim();
  } else if (form.template_type === 'no_cross_shift') {
    condition.op_name = '热处理调质';
  }
  if (form.customerLevel) {
    condition.customer_level = form.customerLevel;
  }

  let action: Record<string, unknown> = {};
  if (form.template_type === 'manual_confirm_block' || form.template_type === 'manual_checklist') {
    action = {
      block_reason: form.blockReason.trim() || '命中前置门禁，需人工确认后放行排产',
    };
  } else if (form.template_type === 'machine_restrict') {
    const codes = form.machineCodes.filter(Boolean);
    if (form.restrictMode === 'forbidden') {
      action = {
        forbidden_machines: codes,
        reason: `${condition.op_name || '指定工序'}禁用机台 ${codes.join(' / ')}`,
      };
    } else {
      action = {
        allowed_machines: codes,
        reason: `${condition.op_name || '指定工序'}限定仅允许机台 ${codes.join(' / ')}`,
      };
    }
  } else if (form.template_type === 'no_cross_shift') {
    action = {
      no_cross_shift: true,
      reason:
        form.noCrossShiftReason.trim() ||
        `${condition.op_name || '指定工序'}禁止跨班中断，需完整落入单班次窗`,
    };
  } else if (form.template_type === 'conditional_skip_or_setup') {
    if (form.skipOrSetupMode === 'setup') {
      const mins = Math.max(1, Number(form.extraChangeoverMin) || 25);
      action = {
        extra_changeover_min: mins,
        reason: `特殊切换额外叠加清机换模 ${mins} 分钟`,
      };
    } else {
      const skipOp = form.skipOpName.trim() || '热处理调质';
      action = {
        skip_op_name: skipOp,
        reason: `满足条件时自动跳过「${skipOp}」工序`,
      };
    }
  } else {
    const mult = Math.max(1, Number(form.tardinessMultiplier) || 2.0);
    const bonus = Math.max(0, Number(form.sameMoldBonus) || 0);
    action = {
      tardiness_multiplier: mult,
      same_mold_bonus: bonus,
      reason: `优先级加权：延期惩罚 ×${mult}${bonus > 0 ? `，同模具连排加分 +${bonus}` : ''}`,
    };
  }

  return {
    name: form.name.trim(),
    category: form.category,
    template_type: form.template_type,
    condition,
    action,
    description: form.description.trim() || form.name.trim(),
    new_tags: tags,
  };
}

export const RulesConfigPage: React.FC<RulesConfigPageProps> = ({
  initialSubTab = 'master',
  refreshTick,
  onOpenAiRuleDrafter,
  onDataMutated,
  onError,
}) => {
  const [subTab, setSubTab] = useState<RulesSubTab>(initialSubTab);
  const [masterTab, setMasterTab] = useState<MasterSubTab>('machines');

  const [rulesData, setRulesData] = useState<RulesListResponse | null>(null);
  const [strategy, setStrategy] = useState<StrategyConfig | null>(null);

  const [machines, setMachines] = useState<MachineItem[]>([]);
  const [products, setProducts] = useState<ProductItem[]>([]);
  const [changeovers, setChangeovers] = useState<ChangeoverItem[]>([]);
  const [materials, setMaterials] = useState<MaterialItem[]>([]);

  // Excel import modal
  const [excelModalOpen, setExcelModalOpen] = useState(false);

  // Master create/edit modals
  const [machineModal, setMachineModal] = useState<{ open: boolean; editing: boolean }>({
    open: false,
    editing: false,
  });
  const [machineGroupCustom, setMachineGroupCustom] = useState(false);
  const [changeoverGroupCustom, setChangeoverGroupCustom] = useState(false);
  const [productMaterialCustom, setProductMaterialCustom] = useState(false);

  const machineGroupOptions = useMemo(
    () =>
      Array.from(
        new Set([
          ...STANDARD_MACHINE_GROUPS,
          ...machines.map((m) => m.machine_group).filter(Boolean),
        ])
      ),
    [machines]
  );

  const [machineForm, setMachineForm] = useState<{
    code: string;
    name: string;
    machine_group: string;
    workshop: string;
    efficiency: number;
    status: string;
    status_note: string;
    shift_calendar: [string, string][];
    unavailable_windows: { start: string; end: string; reason: string }[];
  }>({
    code: '',
    name: '',
    machine_group: '冷镦',
    workshop: '冷镦工段',
    efficiency: 1.0,
    status: 'normal',
    status_note: '正常运行',
    shift_calendar: DEFAULT_SHIFTS.map(([s, e]) => [s, e]),
    unavailable_windows: [],
  });

  const [productModal, setProductModal] = useState<{ open: boolean; editing: boolean }>({
    open: false,
    editing: false,
  });
  const [productForm, setProductForm] = useState<{
    product_code: string;
    name: string;
    product_family: string;
    material: string;
    mold_family: string;
    tagsText: string;
    routing: RoutingStep[];
  }>({
    product_code: '',
    name: '',
    product_family: '汽配紧固件',
    material: '35CrMo',
    mold_family: 'M12',
    tagsText: '',
    routing: [],
  });

  const [changeoverModal, setChangeoverModal] = useState<{
    open: boolean;
    editingId: string | null;
  }>({ open: false, editingId: null });
  const [changeoverForm, setChangeoverForm] = useState({
    machine_group: '冷镦',
    from_family: 'M8',
    to_family: 'M12',
    changeover_minutes: 25,
    note: '',
  });

  const [materialModal, setMaterialModal] = useState<{ open: boolean; editing: boolean }>({
    open: false,
    editing: false,
  });
  const [materialForm, setMaterialForm] = useState({
    material_code: '',
    name: '',
    spec: '',
    unit: 'kg',
    on_hand: 1000,
    in_transit: 0,
    eta_date: '',
    lead_time_days: 3,
  });

  // Rule create/edit modal
  const [ruleModal, setRuleModal] = useState<{ open: boolean; editingCode: string | null }>({
    open: false,
    editingCode: null,
  });
  const [ruleForm, setRuleForm] = useState<RuleFormState>(DEFAULT_RULE_FORM);

  // Submitting state for create/edit modals
  const [submitting, setSubmitting] = useState(false);

  // Delete confirm modal
  const [confirmDelete, setConfirmDelete] = useState<{
    title: string;
    description: string;
    onConfirm: () => Promise<void>;
  } | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  useEffect(() => {
    api.getRules().then(setRulesData).catch(() => undefined);
    api.getStrategy().then(setStrategy).catch(() => undefined);
    api.getMaster<MachineItem>('machines').then((r) => setMachines(r.items)).catch(() => undefined);
  }, [refreshTick]);

  useEffect(() => {
    if (subTab === 'master') {
      api.getMaster<MachineItem>('machines').then((r) => setMachines(r.items)).catch(() => undefined);
      api.getMaster<ProductItem>('products').then((r) => setProducts(r.items)).catch(() => undefined);
      api.getMaster<ChangeoverItem>('changeover').then((r) => setChangeovers(r.items)).catch(() => undefined);
      api.getMaster<MaterialItem>('materials').then((r) => setMaterials(r.items)).catch(() => undefined);
    }
  }, [subTab, refreshTick]);

  // --- Rule handlers ---
  const handleToggleGlobalRules = async (enabled: boolean) => {
    try {
      await api.patchRules({ global_enabled: enabled });
      await onDataMutated(
        enabled
          ? '已开启「非标规则库」（Layer 2），前往生产工单点击立即排产即可生效'
          : '已关闭「非标规则库」，当前切换至纯 Layer 1 基础排产模式'
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : '切换开关失败');
    }
  };

  const handleToggleSingleRule = async (ruleCode: string, enabled: boolean) => {
    try {
      await api.patchRules({ rule_code: ruleCode, enabled });
      await onDataMutated(`规则 ${ruleCode} 已${enabled ? '启用' : '停用'}`);
    } catch (err) {
      onError(err instanceof Error ? err.message : '更新规则状态失败');
    }
  };

  const openCreateRuleModal = () => {
    setRuleForm({
      ...DEFAULT_RULE_FORM,
      machineCodes: machines[0] ? [machines[0].code] : [],
    });
    setRuleModal({ open: true, editingCode: null });
  };

  const openEditRuleModal = (rule: RuleItem) => {
    setRuleForm(ruleItemToForm(rule));
    setRuleModal({ open: true, editingCode: rule.rule_code });
  };

  const handleRuleTemplateChange = (tpl: RuleTemplateType) => {
    const meta = RULE_TEMPLATES.find((t) => t.value === tpl);
    setRuleForm((prev) => ({
      ...prev,
      template_type: tpl,
      category: meta?.category || prev.category,
      opName:
        tpl === 'no_cross_shift' && !prev.opName
          ? '热处理调质'
          : tpl === 'machine_restrict' && !prev.opName
          ? '冷镦成型'
          : prev.opName,
    }));
  };

  const handleRuleCategoryChange = (cat: RuleCategoryType) => {
    const firstTpl = RULE_TEMPLATES.find((t) => t.category === cat);
    setRuleForm((prev) => ({
      ...prev,
      category: cat,
      template_type: firstTpl ? firstTpl.value : prev.template_type,
    }));
  };

  const handleSubmitRule = async () => {
    if (!ruleForm.name.trim()) {
      onError('请填写规则名称');
      return;
    }
    if (ruleForm.template_type === 'machine_restrict' && ruleForm.machineCodes.length === 0) {
      onError('请至少选择一台机台');
      return;
    }
    const payload = buildRulePayload(ruleForm);
    setSubmitting(true);
    try {
      if (ruleModal.editingCode) {
        await api.patchRules({
          rule_code: ruleModal.editingCode,
          name: payload.name,
          category: payload.category,
          template_type: payload.template_type,
          condition: payload.condition,
          action: payload.action,
          description: payload.description,
        });
        const code = ruleModal.editingCode;
        setRuleModal({ open: false, editingCode: null });
        await onDataMutated(`已更新非标规则 ${code}（${payload.name}）`);
      } else {
        const res = await api.createRule({
          name: payload.name,
          category: payload.category,
          template_type: payload.template_type,
          condition: payload.condition,
          action: payload.action,
          description: payload.description,
          enabled: true,
          source: 'manual',
          new_tags: payload.new_tags,
        });
        setRuleModal({ open: false, editingCode: null });
        await onDataMutated(`已新增非标规则 ${res.rule_code}（${payload.name}）`);
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : '保存规则失败');
    } finally {
      setSubmitting(false);
    }
  };

  // --- Strategy handlers ---
  const handleChangeStrategyMode = async (mode: StrategyConfig['mode']) => {
    try {
      const next = await api.updateStrategy({ mode });
      setStrategy(next);
      await onDataMutated(
        `排产策略已切换为「${STRATEGY_CARDS.find((c) => c.mode === mode)?.title}」，前往生产工单重新排产即可生效`
      );
    } catch (err) {
      onError(err instanceof Error ? err.message : '更新排产策略失败');
    }
  };

  const handleToggleConstraint = async (
    key: BusinessOptionKey,
    val: boolean
  ) => {
    if (!strategy) return;
    try {
      const next = await api.updateStrategy({
        constraints: {
          ...strategy.constraints,
          capacity_limit: true,
          process_sequence: true,
          [key]: val,
        },
      });
      setStrategy(next);
      await onDataMutated('排产业务选项已自动保存');
    } catch (err) {
      onError(err instanceof Error ? err.message : '更新排产业务选项失败');
    }
  };

  // --- Master data modal openers ---
  const handleOpenCreateMaster = () => {
    if (masterTab === 'machines') {
      setMachineGroupCustom(false);
      setMachineForm({
        code: '',
        name: '',
        machine_group: '冷镦',
        workshop: '冷镦工段',
        efficiency: 1.0,
        status: 'normal',
        status_note: '正常运行',
        shift_calendar: DEFAULT_SHIFTS.map(([s, e]) => [s, e]),
        unavailable_windows: [],
      });
      setMachineModal({ open: true, editing: false });
    } else if (masterTab === 'products') {
      const defaultMat = materials[0];
      setProductMaterialCustom(false);
      setProductForm({
        product_code: '',
        name: '',
        product_family: '汽配紧固件',
        material: defaultMat?.name || '35CrMo 合金盘圆',
        mold_family: 'M12',
        tagsText: '',
        routing: DEFAULT_PRODUCT_ROUTING.map((r, idx) =>
          idx === 0 && defaultMat?.material_code
            ? { ...r, material_code: defaultMat.material_code }
            : { ...r }
        ),
      });
      setProductModal({ open: true, editing: false });
    } else if (masterTab === 'changeover') {
      setChangeoverGroupCustom(false);
      setChangeoverForm({
        machine_group: '冷镦',
        from_family: 'M8',
        to_family: 'M12',
        changeover_minutes: 25,
        note: '',
      });
      setChangeoverModal({ open: true, editingId: null });
    } else {
      setMaterialForm({
        material_code: '',
        name: '',
        spec: '',
        unit: 'kg',
        on_hand: 1000,
        in_transit: 0,
        eta_date: '',
        lead_time_days: 3,
      });
      setMaterialModal({ open: true, editing: false });
    }
  };

  const openEditMachine = (m: MachineItem) => {
    setMachineGroupCustom(!machineGroupOptions.includes(m.machine_group));
    setMachineForm({
      code: m.code,
      name: m.name,
      machine_group: m.machine_group,
      workshop: m.workshop,
      efficiency: m.efficiency,
      status: m.status,
      status_note: m.status_note || '',
      shift_calendar:
        m.shift_calendar && m.shift_calendar.length > 0
          ? m.shift_calendar.map(([s, e]) => [s || '', e || ''])
          : DEFAULT_SHIFTS.map(([s, e]) => [s, e]),
      unavailable_windows: (m.unavailable_windows || []).map((w) => ({
        start: w.start || '',
        end: w.end || '',
        reason: w.reason || '',
      })),
    });
    setMachineModal({ open: true, editing: true });
  };

  const openEditProduct = (p: ProductItem) => {
    setProductMaterialCustom(false);
    setProductForm({
      product_code: p.product_code,
      name: p.name,
      product_family: p.product_family,
      material: p.material,
      mold_family: p.mold_family,
      tagsText: (p.default_tags || []).join(', '),
      routing:
        p.routing && p.routing.length > 0
          ? p.routing.map((r) => ({ ...r }))
          : DEFAULT_PRODUCT_ROUTING.map((r) => ({ ...r })),
    });
    setProductModal({ open: true, editing: true });
  };

  const openEditChangeover = (c: ChangeoverItem) => {
    setChangeoverGroupCustom(!machineGroupOptions.includes(c.machine_group));
    setChangeoverForm({
      machine_group: c.machine_group,
      from_family: c.from_family,
      to_family: c.to_family,
      changeover_minutes: c.changeover_minutes,
      note: c.note || '',
    });
    setChangeoverModal({ open: true, editingId: c.id !== undefined ? String(c.id) : null });
  };

  const openEditMaterial = (mat: MaterialItem) => {
    setMaterialForm({
      material_code: mat.material_code,
      name: mat.name,
      spec: mat.spec || '',
      unit: mat.unit || 'kg',
      on_hand: mat.on_hand,
      in_transit: mat.in_transit,
      eta_date: mat.eta_date || '',
      lead_time_days: mat.lead_time_days,
    });
    setMaterialModal({ open: true, editing: true });
  };

  // --- Master data submit handlers ---
  const handleSubmitMachine = async () => {
    if (!machineForm.code.trim() || !machineForm.name.trim()) {
      onError('请填写机台编码与机台名称');
      return;
    }
    if (!machineForm.machine_group.trim() || !machineForm.workshop.trim()) {
      onError('请填写机台组与所属工段');
      return;
    }
    if (!machineForm.shift_calendar || machineForm.shift_calendar.length === 0) {
      onError('请至少配置 1 个每日班次时段');
      return;
    }
    const cleanedShifts: [string, string][] = [];
    for (let i = 0; i < machineForm.shift_calendar.length; i += 1) {
      const [rawS, rawE] = machineForm.shift_calendar[i];
      const s = (rawS || '').trim();
      const e = (rawE || '').trim();
      const sMin = parseTimeToMinutes(s);
      const eMin = parseTimeToMinutes(e);
      if (!s || !e || sMin < 0 || eMin < 0) {
        onError(`第 ${i + 1} 个班次的开始与结束时间不能为空`);
        return;
      }
      if (eMin <= sMin) {
        onError(`第 ${i + 1} 个班次的结束时间（${e}）必须晚于开始时间（${s}）`);
        return;
      }
      cleanedShifts.push([s, e]);
    }

    const cleanedWindows: UnavailableWindow[] = [];
    for (let i = 0; i < machineForm.unavailable_windows.length; i += 1) {
      const w = machineForm.unavailable_windows[i];
      const start = (w.start || '').trim();
      const end = (w.end || '').trim();
      const reason = (w.reason || '').trim();
      if (!start || !end) {
        onError(`第 ${i + 1} 条计划保养窗的开始与结束时间不能为空`);
        return;
      }
      if (end <= start) {
        onError(`第 ${i + 1} 条计划保养窗的结束时间必须晚于开始时间`);
        return;
      }
      cleanedWindows.push({ start, end, reason: reason || '计划例行保养' });
    }

    setSubmitting(true);
    try {
      const payload = {
        code: machineForm.code.trim(),
        name: machineForm.name.trim(),
        machine_group: machineForm.machine_group.trim(),
        workshop: machineForm.workshop.trim(),
        efficiency: Number(machineForm.efficiency) || 1.0,
        status: machineForm.status,
        status_note: machineForm.status_note.trim(),
        shift_calendar: cleanedShifts,
        unavailable_windows: cleanedWindows,
      };
      if (machineModal.editing) {
        await api.updateMasterItem('machines', payload.code, payload);
        setMachineModal({ open: false, editing: false });
        await onDataMutated(`已更新机台 ${payload.code}（${payload.name}）`);
      } else {
        await api.createMasterItem('machines', payload);
        setMachineModal({ open: false, editing: false });
        await onDataMutated(`已新增机台 ${payload.code}（${payload.name}）`);
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : '保存机台失败');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitProduct = async () => {
    if (!productForm.product_code.trim() || !productForm.name.trim()) {
      onError('请填写产品编码与产品名称');
      return;
    }
    setSubmitting(true);
    try {
      const default_tags = productForm.tagsText
        .split(/[,，\s]+/)
        .map((s) => s.trim())
        .filter(Boolean);
      const payload: Record<string, unknown> = {
        product_code: productForm.product_code.trim(),
        name: productForm.name.trim(),
        product_family: productForm.product_family.trim(),
        material: productForm.material.trim(),
        mold_family: productForm.mold_family.trim(),
        default_tags,
      };
      if (productForm.routing.length > 0) {
        payload.routing = productForm.routing;
      }
      if (productModal.editing) {
        await api.updateMasterItem('products', productForm.product_code.trim(), payload);
        setProductModal({ open: false, editing: false });
        await onDataMutated(`已更新产品 ${productForm.product_code.trim()}`);
      } else {
        await api.createMasterItem('products', payload);
        setProductModal({ open: false, editing: false });
        await onDataMutated(`已新增产品 ${productForm.product_code.trim()}`);
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : '保存产品失败');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitChangeover = async () => {
    if (
      !changeoverForm.machine_group.trim() ||
      !changeoverForm.from_family.trim() ||
      !changeoverForm.to_family.trim()
    ) {
      onError('请填写机台组、原模具族与目标模具族');
      return;
    }
    setSubmitting(true);
    try {
      const payload = {
        machine_group: changeoverForm.machine_group.trim(),
        from_family: changeoverForm.from_family.trim(),
        to_family: changeoverForm.to_family.trim(),
        changeover_minutes: Math.max(0, Number(changeoverForm.changeover_minutes) || 0),
        note: changeoverForm.note.trim(),
      };
      if (changeoverModal.editingId) {
        await api.updateMasterItem('changeover', changeoverModal.editingId, payload);
        setChangeoverModal({ open: false, editingId: null });
        await onDataMutated(
          `已更新换型规则 ${payload.machine_group}（${payload.from_family} → ${payload.to_family}）`
        );
      } else {
        await api.createMasterItem('changeover', payload);
        setChangeoverModal({ open: false, editingId: null });
        await onDataMutated(
          `已新增换型规则 ${payload.machine_group}（${payload.from_family} → ${payload.to_family}）`
        );
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : '保存换型规则失败');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitMaterial = async () => {
    if (!materialForm.material_code.trim() || !materialForm.name.trim()) {
      onError('请填写物料编码与原料材质');
      return;
    }
    setSubmitting(true);
    try {
      const payload = {
        material_code: materialForm.material_code.trim(),
        name: materialForm.name.trim(),
        spec: materialForm.spec.trim(),
        unit: materialForm.unit.trim() || 'kg',
        on_hand: Number(materialForm.on_hand) || 0,
        in_transit: Number(materialForm.in_transit) || 0,
        eta_date: materialForm.eta_date.trim(),
        lead_time_days: Math.max(0, Number(materialForm.lead_time_days) || 0),
      };
      if (materialModal.editing) {
        await api.updateMasterItem('materials', payload.material_code, payload);
        setMaterialModal({ open: false, editing: false });
        await onDataMutated(`已更新原料 ${payload.material_code}（${payload.name}）`);
      } else {
        await api.createMasterItem('materials', payload);
        setMaterialModal({ open: false, editing: false });
        await onDataMutated(`已新增原料 ${payload.material_code}（${payload.name}）`);
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : '保存原料失败');
    } finally {
      setSubmitting(false);
    }
  };

  // --- Shared Delete execution ---
  const executeDelete = async () => {
    if (!confirmDelete) return;
    setDeleting(true);
    try {
      await confirmDelete.onConfirm();
      setConfirmDelete(null);
    } catch (err) {
      onError(err instanceof Error ? err.message : '删除失败');
    } finally {
      setDeleting(false);
    }
  };

  const globalEnabled = Boolean(rulesData?.global_enabled);
  const rulesList = rulesData?.rules || [];

  return (
    <div className="space-y-4">
      <PageHeader
        title="规则与配置"
        subtitle="管理 Layer 1 工厂基础主数据、排产策略与 Layer 2 非标规则库"
        subTabs={[
          {
            key: 'master',
            label: '工厂基础数据',
            icon: <Database className="w-4 h-4" strokeWidth={1.5} />,
          },
          {
            key: 'strategy',
            label: '排产策略',
            icon: <SlidersHorizontal className="w-4 h-4" strokeWidth={1.5} />,
          },
          {
            key: 'rules',
            label: '非标规则库',
            icon: <ShieldCheck className="w-4 h-4" strokeWidth={1.5} />,
          },
        ]}
        activeSubTab={subTab}
        onSubTabChange={(k) => setSubTab(k as RulesSubTab)}
        actions={
          subTab === 'master' ? (
            <>
              <Button variant="secondary" onClick={() => setExcelModalOpen(true)}>
                <Upload className="w-3.5 h-3.5" strokeWidth={1.5} />
                Excel 导入
              </Button>
              <Button variant="primary" onClick={handleOpenCreateMaster}>
                <Plus className="w-3.5 h-3.5" strokeWidth={1.5} />
                手动新增
              </Button>
            </>
          ) : subTab === 'rules' ? (
            <>
              <Button variant="outline" onClick={onOpenAiRuleDrafter}>
                <Sparkles className="w-3.5 h-3.5" strokeWidth={1.5} />
                + AI 口述新增规则
              </Button>
              <Button variant="primary" onClick={openCreateRuleModal}>
                <Plus className="w-3.5 h-3.5" strokeWidth={1.5} />
                手动新增
              </Button>
            </>
          ) : undefined
        }
      />

      {/* Sub-Tab 1: Layer 1 工厂基础数据 */}
      {subTab === 'master' && (
        <div className="content-module space-y-4">
          <GrandchildTabs
            tabs={[
              { key: 'machines', label: '机台与班次', count: machines.length },
              { key: 'products', label: '产品与工序路线', count: products.length },
              { key: 'changeover', label: '换型时间矩阵', count: changeovers.length },
              { key: 'materials', label: '原料库存简表', count: materials.length },
            ]}
            activeKey={masterTab}
            onChange={(k) => setMasterTab(k as MasterSubTab)}
          />

          <div className="overflow-x-auto">
            {masterTab === 'machines' && (
              <table className="w-full border-collapse text-left text-[13px]">
                <thead>
                  <tr className="bg-canvas-soft text-[12px] text-body-mid border-y border-hairline">
                    <th className="py-2.5 px-3 font-normal whitespace-nowrap">机台编码 / 名称</th>
                    <th className="py-2.5 px-3 font-normal whitespace-nowrap">每日班次</th>
                    <th className="py-2.5 px-3 font-normal whitespace-nowrap">计划保养窗</th>
                    <th className="py-2.5 px-3 font-normal text-right whitespace-nowrap">
                      <span
                        className="inline-flex items-center justify-end gap-1 cursor-help"
                        title="1.00=标准速度；实际加工时长 = 产品标准节拍 ÷ 效率系数"
                      >
                        效率系数
                        <Info className="w-3.5 h-3.5 text-mute" strokeWidth={1.5} />
                      </span>
                    </th>
                    <th className="py-2.5 px-3 font-normal whitespace-nowrap">运行状态与说明</th>
                    <th className="py-2.5 px-3 font-normal text-right whitespace-nowrap">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-hairline">
                  {machines.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-12 text-center text-body-mid">
                        暂无机台数据，可点击右上角「+ 手动新增」或「Excel 导入」录入
                      </td>
                    </tr>
                  ) : (
                    machines.map((m) => {
                      const isDown = m.status === 'down';
                      const displayName = formatMachineDisplayName(m);
                      const eff = Number(m.efficiency ?? 1);
                      const effDeltaPct = Math.round((eff - 1) * 100);
                      const shifts = m.shift_calendar || [];
                      const windows = m.unavailable_windows || [];
                      return (
                        <tr
                          key={m.code}
                          className="min-h-[54px] hover:bg-canvas-soft/60 transition-colors"
                        >
                          <td className="px-3 py-2.5 whitespace-nowrap">
                            <div className="flex items-center gap-1.5">
                              <span className="font-medium text-ink tabular-nums">{m.code}</span>
                              {displayName !== m.code && (
                                <span className="text-ink">{displayName}</span>
                              )}
                            </div>
                            <div className="text-[12px] text-body-mid mt-0.5">
                              {m.machine_group} · {m.workshop}
                            </div>
                          </td>

                          <td className="px-3 py-2.5">
                            {shifts.length > 0 ? (
                              <div className="flex flex-wrap gap-1.5">
                                {shifts.map(([s, e], idx) => (
                                  <span
                                    key={`${s}-${e}-${idx}`}
                                    className="inline-flex items-center rounded-xs border border-hairline bg-canvas-soft px-2 py-0.5 text-[12px] text-body tabular-nums whitespace-nowrap"
                                  >
                                    {s}–{e}
                                  </span>
                                ))}
                              </div>
                            ) : (
                              <span className="text-[12px] text-body-mid">默认班次</span>
                            )}
                          </td>

                          <td className="px-3 py-2.5">
                            {windows.length > 0 ? (
                              <div className="flex flex-col gap-1">
                                {windows.slice(0, 2).map((w, idx) => {
                                  const isFault = (w.reason || '').includes('故障');
                                  const rangeText = formatUnavailableWindowRange(w);
                                  return (
                                    <div
                                      key={`${w.start}-${w.end}-${idx}`}
                                      className="flex items-center gap-1.5 min-w-0"
                                      title={`${rangeText}${w.reason ? ` · ${w.reason}` : ''}`}
                                    >
                                      <Badge variant={isFault ? 'danger' : 'warning'}>
                                        <span className="tabular-nums">{rangeText}</span>
                                      </Badge>
                                      {w.reason && (
                                        <span className="text-[12px] text-body-mid truncate max-w-[140px]">
                                          {w.reason}
                                        </span>
                                      )}
                                    </div>
                                  );
                                })}
                                {windows.length > 2 && (
                                  <div>
                                    <Badge variant="neutral">+{windows.length - 2} 项</Badge>
                                  </div>
                                )}
                              </div>
                            ) : (
                              <span className="text-[12px] text-mute">无计划保养</span>
                            )}
                          </td>

                          <td className="px-3 py-2.5 text-right whitespace-nowrap tabular-nums">
                            <span className="text-ink font-medium">{eff.toFixed(2)}</span>
                            {effDeltaPct !== 0 && (
                              <span
                                className={`ml-1.5 text-[12px] ${
                                  effDeltaPct > 0 ? 'text-success' : 'text-warning'
                                }`}
                              >
                                {effDeltaPct > 0 ? `+${effDeltaPct}%` : `${effDeltaPct}%`}
                              </span>
                            )}
                          </td>

                          <td className="px-3 py-2.5">
                            <div className="flex items-center gap-2">
                              <Badge variant={isDown ? 'danger' : 'success'}>
                                {isDown ? '故障中断' : '正常运行'}
                              </Badge>
                              {m.status_note && (
                                <span
                                  className="text-[12px] text-body-mid truncate max-w-[180px]"
                                  title={m.status_note}
                                >
                                  {m.status_note}
                                </span>
                              )}
                            </div>
                          </td>

                          <td className="px-3 py-2.5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center justify-end gap-1">
                              <RowAction
                                icon={<Pencil className="w-3.5 h-3.5" strokeWidth={1.5} />}
                                onClick={() => openEditMachine(m)}
                              >
                                编辑
                              </RowAction>
                              <RowAction
                                tone="danger"
                                icon={<Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />}
                                onClick={() =>
                                  setConfirmDelete({
                                    title: `删除机台 · ${m.code}`,
                                    description: `确定要删除机台「${m.code} · ${m.name}」吗？删除后将在下次排产时生效，不可恢复。`,
                                    onConfirm: async () => {
                                      await api.deleteMasterItem('machines', m.code);
                                      await onDataMutated(`已删除机台 ${m.code}`);
                                    },
                                  })
                                }
                              >
                                删除
                              </RowAction>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            )}

            {masterTab === 'products' && (
              <table className="w-full border-collapse text-left text-[13px]">
                <thead>
                  <tr className="bg-canvas-soft text-[12px] text-body-mid border-y border-hairline">
                    <th className="py-2.5 px-3 font-normal whitespace-nowrap">产品编码</th>
                    <th className="py-2.5 px-3 font-normal whitespace-nowrap">名称 / 产品族</th>
                    <th className="py-2.5 px-3 font-normal whitespace-nowrap">原料材质 / 模具族</th>
                    <th className="py-2.5 px-3 font-normal whitespace-nowrap">默认特征标签</th>
                    <th className="py-2.5 px-3 font-normal">标准工序链</th>
                    <th className="py-2.5 px-3 font-normal text-right whitespace-nowrap">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-hairline">
                  {products.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-12 text-center text-body-mid">
                        暂无产品数据，可点击右上角「+ 手动新增」或「Excel 导入」录入
                      </td>
                    </tr>
                  ) : (
                    products.map((p) => {
                      const totalStdMin = (p.routing || []).reduce(
                        (s, r) => s + Number(r.std_min_per_k || 0),
                        0
                      );
                      return (
                        <tr
                          key={p.product_code}
                          className="min-h-[52px] hover:bg-canvas-soft/60 transition-colors"
                        >
                          <td className="px-3 py-2.5 font-medium text-ink tabular-nums whitespace-nowrap">
                            {p.product_code}
                          </td>
                          <td className="px-3 py-2.5 whitespace-nowrap">
                            <div className="text-ink font-medium">{p.name}</div>
                            <div className="text-[12px] text-body-mid mt-0.5">{p.product_family}</div>
                          </td>
                          <td className="px-3 py-2.5 text-body whitespace-nowrap">
                            {p.material} · <span className="tabular-nums">{p.mold_family}</span>
                          </td>
                          <td className="px-3 py-2.5">
                            <div className="flex flex-wrap gap-1">
                              {p.default_tags.length > 0 ? (
                                p.default_tags.map((t) => (
                                  <Badge key={t} variant="navy">
                                    {t}
                                  </Badge>
                                ))
                              ) : (
                                <span className="text-mute">—</span>
                              )}
                            </div>
                          </td>
                          <td className="px-3 py-2.5 max-w-[340px]">
                            <div className="text-[12px] text-body line-clamp-2">
                              {p.routing.map((r) => r.op_name).join(' → ')}
                            </div>
                            <div className="text-[12px] text-body-mid tabular-nums mt-0.5">
                              共 {p.routing.length} 道 · 标准总节拍 {totalStdMin} 分/千件
                            </div>
                          </td>
                          <td className="px-3 py-2.5 text-right whitespace-nowrap">
                            <div className="inline-flex items-center justify-end gap-1">
                              <RowAction
                                icon={<Pencil className="w-3.5 h-3.5" strokeWidth={1.5} />}
                                onClick={() => openEditProduct(p)}
                              >
                                编辑
                              </RowAction>
                              <RowAction
                                tone="danger"
                                icon={<Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />}
                                onClick={() =>
                                  setConfirmDelete({
                                    title: `删除产品 · ${p.product_code}`,
                                    description: `确定要删除产品「${p.product_code} · ${p.name}」及其工序路线吗？删除后不可恢复。`,
                                    onConfirm: async () => {
                                      await api.deleteMasterItem('products', p.product_code);
                                      await onDataMutated(`已删除产品 ${p.product_code}`);
                                    },
                                  })
                                }
                              >
                                删除
                              </RowAction>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            )}

            {masterTab === 'changeover' && (
              <table className="w-full border-collapse text-left text-[13px]">
                <thead>
                  <tr className="bg-canvas-soft text-[12px] text-body-mid border-y border-hairline">
                    <th className="py-2.5 px-3 font-normal whitespace-nowrap">机台组</th>
                    <th className="py-2.5 px-3 font-normal whitespace-nowrap">原模具族</th>
                    <th className="py-2.5 px-3 font-normal whitespace-nowrap">切换至模具族</th>
                    <th className="py-2.5 px-3 font-normal text-right whitespace-nowrap">换型分钟数</th>
                    <th className="py-2.5 px-3 font-normal">备注说明</th>
                    <th className="py-2.5 px-3 font-normal text-right whitespace-nowrap">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-hairline">
                  {changeovers.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-12 text-center text-body-mid">
                        暂无换型矩阵记录，可点击右上角「+ 手动新增」或「Excel 导入」录入
                      </td>
                    </tr>
                  ) : (
                    changeovers.map((c, idx) => (
                      <tr
                        key={c.id ?? `${c.machine_group}-${c.from_family}-${c.to_family}-${idx}`}
                        className="h-[48px] hover:bg-canvas-soft/60 transition-colors"
                      >
                        <td className="px-3 py-2 font-medium text-ink whitespace-nowrap">
                          {c.machine_group}
                        </td>
                        <td className="px-3 py-2 text-body tabular-nums whitespace-nowrap">
                          {c.from_family}
                        </td>
                        <td className="px-3 py-2 text-body tabular-nums whitespace-nowrap">
                          {c.to_family}
                        </td>
                        <td className="px-3 py-2 text-right whitespace-nowrap">
                          <Badge variant={c.changeover_minutes >= 30 ? 'sunset' : 'neutral'}>
                            <span className="tabular-nums">{c.changeover_minutes} 分钟</span>
                          </Badge>
                        </td>
                        <td className="px-3 py-2 text-body-mid">{c.note || '—'}</td>
                        <td className="px-3 py-2 text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1">
                            <RowAction
                              icon={<Pencil className="w-3.5 h-3.5" strokeWidth={1.5} />}
                              onClick={() => openEditChangeover(c)}
                            >
                              编辑
                            </RowAction>
                            <RowAction
                              tone="danger"
                              icon={<Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />}
                              disabled={c.id === undefined}
                              onClick={() =>
                                c.id !== undefined &&
                                setConfirmDelete({
                                  title: '删除换型矩阵记录',
                                  description: `确定要删除「${c.machine_group}：${c.from_family} → ${c.to_family}（${c.changeover_minutes} 分钟）」吗？`,
                                  onConfirm: async () => {
                                    await api.deleteMasterItem('changeover', String(c.id));
                                    await onDataMutated(
                                      `已删除换型规则 ${c.machine_group}（${c.from_family} → ${c.to_family}）`
                                    );
                                  },
                                })
                              }
                            >
                              删除
                            </RowAction>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            )}

            {masterTab === 'materials' && (
              <table className="w-full border-collapse text-left text-[13px]">
                <thead>
                  <tr className="bg-canvas-soft text-[12px] text-body-mid border-y border-hairline">
                    <th className="py-2.5 px-3 font-normal whitespace-nowrap">物料编码</th>
                    <th className="py-2.5 px-3 font-normal whitespace-nowrap">原料材质 / 规格</th>
                    <th className="py-2.5 px-3 font-normal text-right whitespace-nowrap">现货库存</th>
                    <th className="py-2.5 px-3 font-normal text-right whitespace-nowrap">在途数量</th>
                    <th className="py-2.5 px-3 font-normal whitespace-nowrap">预计到货日</th>
                    <th className="py-2.5 px-3 font-normal text-right whitespace-nowrap">采购提前期</th>
                    <th className="py-2.5 px-3 font-normal text-right whitespace-nowrap">操作</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-hairline">
                  {materials.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-12 text-center text-body-mid">
                        暂无原料库存记录，可点击右上角「+ 手动新增」或「Excel 导入」录入
                      </td>
                    </tr>
                  ) : (
                    materials.map((mat) => (
                      <tr
                        key={mat.material_code}
                        className="h-[48px] hover:bg-canvas-soft/60 transition-colors"
                      >
                        <td className="px-3 py-2 font-medium text-ink tabular-nums whitespace-nowrap">
                          {mat.material_code}
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap">
                          <div className="text-ink">{mat.name}</div>
                          {mat.spec && (
                            <div className="text-[12px] text-body-mid mt-0.5">{mat.spec}</div>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right text-ink tabular-nums whitespace-nowrap">
                          {Number(mat.on_hand).toLocaleString('zh-CN')} {mat.unit || 'kg'}
                        </td>
                        <td className="px-3 py-2 text-right text-body tabular-nums whitespace-nowrap">
                          {Number(mat.in_transit).toLocaleString('zh-CN')} {mat.unit || 'kg'}
                        </td>
                        <td className="px-3 py-2 text-body tabular-nums whitespace-nowrap">
                          {mat.eta_date || '—'}
                        </td>
                        <td className="px-3 py-2 text-right text-body tabular-nums whitespace-nowrap">
                          {mat.lead_time_days} 天
                        </td>
                        <td className="px-3 py-2 text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1">
                            <RowAction
                              icon={<Pencil className="w-3.5 h-3.5" strokeWidth={1.5} />}
                              onClick={() => openEditMaterial(mat)}
                            >
                              编辑
                            </RowAction>
                            <RowAction
                              tone="danger"
                              icon={<Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />}
                              onClick={() =>
                                setConfirmDelete({
                                  title: `删除原料 · ${mat.material_code}`,
                                  description: `确定要删除原料「${mat.material_code} · ${mat.name}」吗？删除后不可恢复。`,
                                  onConfirm: async () => {
                                    await api.deleteMasterItem('materials', mat.material_code);
                                    await onDataMutated(`已删除原料 ${mat.material_code}`);
                                  },
                                })
                              }
                            >
                              删除
                            </RowAction>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* Sub-Tab 2: Layer 1 排产策略 */}
      {subTab === 'strategy' && strategy && (
        <div className="space-y-4">
          {/* 1. 三大排产模式单选白卡 */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {STRATEGY_CARDS.map((card) => {
              const selected = strategy.mode === card.mode;
              return (
                <button
                  key={card.mode}
                  type="button"
                  onClick={() => handleChangeStrategyMode(card.mode)}
                  className={`content-module flex flex-col justify-between text-left transition-colors cursor-pointer ${
                    selected
                      ? 'border-primary bg-primary-soft/50'
                      : 'hover:border-primary/40'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span
                          className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                            selected
                              ? 'border-primary bg-primary text-white'
                              : 'border-hairline bg-canvas-card'
                          }`}
                        >
                          {selected && <Check className="w-3 h-3" strokeWidth={2} />}
                        </span>
                        <span className="text-[16px] font-medium text-ink">{card.title}</span>
                      </div>
                      <Badge variant={selected ? 'navy' : 'neutral'}>{card.badge}</Badge>
                    </div>

                    <p className="mt-2.5 text-[13px] leading-5 text-body">{card.desc}</p>

                    {/* 评分权重分配（100% 三段式占比条） */}
                    <div className="mt-4 space-y-2">
                      <div className="flex items-center justify-between text-[12px]">
                        <span className="text-body-mid">评分权重分配</span>
                        <span className="text-[11px] text-mute tabular-nums">合计 100%</span>
                      </div>
                      <div className="flex h-2 w-full overflow-hidden rounded-pill bg-canvas-mid">
                        <div
                          className="h-full bg-primary transition-all"
                          style={{ width: `${card.deliveryPct}%` }}
                          title={`准交 ${card.deliveryPct}%`}
                        />
                        <div
                          className="h-full bg-[#8DA8D6] transition-all"
                          style={{ width: `${card.changeoverPct}%` }}
                          title={`控换模 ${card.changeoverPct}%`}
                        />
                        <div
                          className="h-full bg-[#CBD5E1] transition-all"
                          style={{ width: `${card.makespanPct}%` }}
                          title={`总工期 ${card.makespanPct}%`}
                        />
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[12px] tabular-nums">
                        <span className="inline-flex items-center gap-1.5 text-ink">
                          <span className="h-2 w-2 rounded-full bg-primary shrink-0" />
                          准交 {card.deliveryPct}%
                        </span>
                        <span className="inline-flex items-center gap-1.5 text-body">
                          <span className="h-2 w-2 rounded-full bg-[#8DA8D6] shrink-0" />
                          控换模 {card.changeoverPct}%
                        </span>
                        <span
                          className="inline-flex items-center gap-1.5 text-body-mid cursor-help"
                          title="整批工单从第1道工序开工到全部完工的总耗时跨度，越短代表排程越紧凑"
                        >
                          <span className="h-2 w-2 rounded-full bg-[#CBD5E1] shrink-0" />
                          总工期 {card.makespanPct}%
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* 底部适用场景轻提示条 */}
                  <div
                    className={`mt-4 rounded-xs px-3 py-2 text-[12px] leading-[18px] ${
                      selected
                        ? 'bg-canvas-card/85 border border-primary/15 text-body'
                        : 'bg-canvas-soft text-body-mid'
                    }`}
                  >
                    <span className="font-medium text-ink">适合：</span>
                    {card.scenario}
                  </div>
                </button>
              );
            })}
          </div>

          {/* 2. 排产业务选项（4 个可切换开关） */}
          <div className="content-module space-y-3">
            <div>
              <h3 className="text-[16px] font-medium text-ink">排产业务选项</h3>
              <p className="mt-1 text-[13px] text-body-mid">
                按需开启或关闭，关闭后可用于加班测算、无视缺料预排等模拟场景
              </p>
            </div>
            <div className="divide-y divide-hairline border-t border-hairline">
              {BUSINESS_OPTIONS.map((item) => {
                const enabled = Boolean(strategy.constraints?.[item.key]);
                return (
                  <div
                    key={item.key}
                    className="flex items-start justify-between gap-4 py-4"
                  >
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex items-center gap-2">
                        <span className="text-[14px] font-medium text-ink">{item.title}</span>
                        <Badge variant={enabled ? 'navy' : 'neutral'}>
                          {enabled ? '已开启' : '已关闭'}
                        </Badge>
                      </div>
                      <div className="space-y-0.5 text-[12px] leading-[18px]">
                        <div className={enabled ? 'text-body' : 'text-body-mid'}>
                          <span className="font-medium">开启：</span>
                          {item.onDesc}
                        </div>
                        <div className={!enabled ? 'text-body' : 'text-body-mid'}>
                          <span className="font-medium">关闭：</span>
                          {item.offDesc}
                        </div>
                      </div>
                    </div>
                    <div className="pt-0.5 shrink-0">
                      <Switch
                        checked={enabled}
                        onChange={(v) => handleToggleConstraint(item.key, v)}
                        ariaLabel={item.title}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Sub-Tab 3: Layer 2 专属规则库 */}
      {subTab === 'rules' && (
        <div className="space-y-4">
          {/* Prominent Global Switch Bar */}
          <div
            className={`content-module flex flex-wrap items-center justify-between gap-4 border ${
              globalEnabled
                ? 'border-primary/40 bg-primary-soft/40'
                : 'border-hairline bg-canvas-card'
            }`}
          >
            <div className="flex items-start gap-3">
              <span
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-sm ${
                  globalEnabled
                    ? 'bg-primary text-white'
                    : 'bg-canvas-mid text-body-mid'
                }`}
              >
                <ShieldCheck className="w-5 h-5" strokeWidth={1.5} />
              </span>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-[16px] font-medium text-ink">
                    非标规则库（Layer 2）全局开关
                  </h2>
                  <Badge variant={globalEnabled ? 'success' : 'neutral'}>
                    {globalEnabled ? '当前已开启' : '当前已关闭'}
                  </Badge>
                </div>
                <p className="mt-1 text-[13px] text-body">
                  {globalEnabled
                    ? '已叠加非标前置门禁、限定机台、热处理不跨班与特殊换型约束，100% 确定性防失忆。'
                    : '已退回纯 Layer 1 标准基础排产模式，仅依据工厂基础数据与排产策略进行排程。'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2.5 rounded-pill border border-hairline bg-canvas-card px-3.5 py-2">
              <span className="text-[13px] font-medium text-ink">
                {globalEnabled ? '开启规则库' : '关闭规则库'}
              </span>
              <Switch
                checked={globalEnabled}
                onChange={handleToggleGlobalRules}
                ariaLabel="非标规则库全局开关"
              />
            </div>
          </div>

          {/* Rules List or Empty State */}
          <div className="content-module space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-[15px] font-medium text-ink">
                结构化规则清单（共 {rulesList.length} 条）
              </h3>
            </div>

            {rulesList.length === 0 ? (
              <div className="rounded-sm border border-dashed border-hairline bg-canvas-soft/50 px-6 py-12 text-center">
                <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-primary-soft text-primary">
                  <ShieldCheck className="w-6 h-6" strokeWidth={1.5} />
                </div>
                <h4 className="mt-3.5 text-[15px] font-medium text-ink">
                  尚未配置非标规则
                </h4>
                <p className="mx-auto mt-1.5 max-w-[460px] text-[13px] leading-5 text-body-mid">
                  当前未配置任何 Layer 2 非标规则，系统正运行纯 Layer 1 基础排产（依据机台产能、标准工艺路线、换型矩阵与排产策略计算）。您可随时手动新增结构化规则，或在左侧通过 AI 口述经验生成规则草稿。
                </p>
                <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                  <Button variant="primary" onClick={openCreateRuleModal}>
                    <Plus className="w-3.5 h-3.5" strokeWidth={1.5} />
                    手动新增
                  </Button>
                  <Button variant="outline" onClick={onOpenAiRuleDrafter}>
                    <Sparkles className="w-3.5 h-3.5" strokeWidth={1.5} />
                    + AI 口述新增规则
                  </Button>
                </div>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-left">
                  <thead>
                    <tr className="bg-canvas-soft text-[12px] text-body-mid border-y border-hairline">
                      <th className="py-2.5 px-3 font-normal whitespace-nowrap">编号 / 规则名称</th>
                      <th className="py-2.5 px-3 font-normal whitespace-nowrap">类别</th>
                      <th className="py-2.5 px-3 font-normal">触发条件与执行动作</th>
                      <th className="py-2.5 px-3 font-normal text-center whitespace-nowrap">历史命中</th>
                      <th className="py-2.5 px-3 font-normal text-center whitespace-nowrap">单条开关</th>
                      <th className="py-2.5 px-3 font-normal text-right whitespace-nowrap">操作</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-hairline text-[13px]">
                    {rulesList.map((rule) => {
                      const cat = ruleCategoryMeta(rule.category);
                      return (
                        <tr
                          key={rule.rule_code}
                          className={`min-h-[56px] hover:bg-canvas-soft/60 transition-colors ${
                            !globalEnabled || !rule.enabled ? 'opacity-65' : ''
                          }`}
                        >
                          <td className="px-3 py-3 whitespace-nowrap">
                            <div className="flex items-center gap-1.5">
                              <span className="font-medium text-primary tabular-nums">
                                {rule.rule_code}
                              </span>
                              <span className="font-medium text-ink">{rule.name}</span>
                            </div>
                          </td>
                          <td className="px-3 py-3 whitespace-nowrap">
                            <Badge variant={cat.variant}>{cat.label}</Badge>
                          </td>
                          <td className="px-3 py-3">
                            <div className="text-ink">
                              <span className="text-body-mid">条件：</span>
                              {formatRuleCondition(rule.condition)}
                            </div>
                            <div className="text-body mt-0.5">
                              <span className="text-body-mid">动作：</span>
                              {formatRuleAction(rule.action)}
                            </div>
                          </td>
                          <td className="px-3 py-3 text-center tabular-nums whitespace-nowrap">
                            <div className="font-medium text-ink">{rule.hit_count} 次</div>
                            <div className="text-[11px] text-body-mid">
                              {rule.last_hit_at ? rule.last_hit_at.slice(5, 16) : '尚未命中'}
                            </div>
                          </td>
                          <td className="px-3 py-3 text-center whitespace-nowrap">
                            <div className="inline-flex justify-center">
                              <Switch
                                checked={rule.enabled}
                                disabled={!globalEnabled}
                                onChange={(v) => handleToggleSingleRule(rule.rule_code, v)}
                                ariaLabel={`开关规则 ${rule.rule_code}`}
                              />
                            </div>
                          </td>
                          <td className="px-3 py-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center justify-end gap-1">
                              <RowAction
                                icon={<Pencil className="w-3.5 h-3.5" strokeWidth={1.5} />}
                                onClick={() => openEditRuleModal(rule)}
                              >
                                编辑
                              </RowAction>
                              <RowAction
                                tone="danger"
                                icon={<Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />}
                                onClick={() =>
                                  setConfirmDelete({
                                    title: `删除非标规则 · ${rule.rule_code}`,
                                    description: `确定要删除规则「${rule.rule_code} · ${rule.name}」吗？删除后下次排产将不再执行该约束。`,
                                    onConfirm: async () => {
                                      await api.deleteRule(rule.rule_code);
                                      await onDataMutated(`已删除非标规则 ${rule.rule_code}`);
                                    },
                                  })
                                }
                              >
                                删除
                              </RowAction>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Feature Tag Dictionary */}
          <div className="content-module space-y-2.5">
            <div className="flex items-center gap-2">
              <Tag className="w-4 h-4 text-primary" strokeWidth={1.5} />
              <h3 className="text-[15px] font-medium text-ink">
                特征标签词典（Tags · 共 {rulesData?.tag_dictionary.length || 0} 项）
              </h3>
            </div>
            <div className="flex flex-wrap gap-2 pt-1">
              {(rulesData?.tag_dictionary || []).map((tag) => (
                <Badge key={tag} variant="navy" className="px-3 py-1 text-[13px]">
                  {tag}
                </Badge>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ==================== Modals ==================== */}

      {/* 1. Machine Create/Edit Modal */}
      <Modal
        open={machineModal.open}
        title={machineModal.editing ? `编辑机台 · ${machineForm.code}` : '新增机台与班次'}
        subtitle="维护设备基本信息、每日班次时间与计划保养不可用窗口"
        widthClass="w-[660px]"
        onClose={() => setMachineModal({ open: false, editing: false })}
        footer={
          <>
            <Button
              variant="secondary"
              disabled={submitting}
              onClick={() => setMachineModal({ open: false, editing: false })}
            >
              取消
            </Button>
            <Button variant="primary" loading={submitting} onClick={handleSubmitMachine}>
              {machineModal.editing ? '保存修改' : '确认新增'}
            </Button>
          </>
        }
      >
        <div className="space-y-4 text-[13px]">
          {/* 1) 基本信息区 */}
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="text-body-mid">机台编码 *</span>
                <input
                  value={machineForm.code}
                  disabled={machineModal.editing}
                  placeholder="如 H4"
                  onChange={(e) => setMachineForm({ ...machineForm, code: e.target.value })}
                  className="aps-input mt-1 w-full tabular-nums disabled:opacity-60 disabled:cursor-not-allowed"
                />
              </label>
              <label className="block">
                <span className="text-body-mid">机台名称 *</span>
                <input
                  value={machineForm.name}
                  placeholder="如 H4 高速冷镦机"
                  onChange={(e) => setMachineForm({ ...machineForm, name: e.target.value })}
                  className="aps-input mt-1 w-full"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="block">
                <div className="flex items-center justify-between">
                  <span className="text-body-mid">机台组 *</span>
                  {machineGroupCustom && (
                    <button
                      type="button"
                      onClick={() => {
                        setMachineGroupCustom(false);
                        setMachineForm({
                          ...machineForm,
                          machine_group: machineGroupOptions[0] || '冷镦',
                        });
                      }}
                      className="text-[12px] text-primary hover:underline cursor-pointer"
                    >
                      选择标准组
                    </button>
                  )}
                </div>
                {machineGroupCustom ? (
                  <input
                    value={machineForm.machine_group}
                    placeholder="输入自定义机台组名称"
                    onChange={(e) =>
                      setMachineForm({ ...machineForm, machine_group: e.target.value })
                    }
                    className="aps-input mt-1 w-full"
                  />
                ) : (
                  <select
                    value={
                      machineGroupOptions.includes(machineForm.machine_group)
                        ? machineForm.machine_group
                        : '__custom__'
                    }
                    onChange={(e) => {
                      if (e.target.value === '__custom__') {
                        setMachineGroupCustom(true);
                        setMachineForm({ ...machineForm, machine_group: '' });
                      } else {
                        setMachineForm({ ...machineForm, machine_group: e.target.value });
                      }
                    }}
                    className="aps-select mt-1 w-full"
                  >
                    {machineGroupOptions.map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                    <option value="__custom__">自定义机台组…</option>
                  </select>
                )}
              </div>
              <label className="block">
                <span className="text-body-mid">所属工段 *</span>
                <input
                  value={machineForm.workshop}
                  placeholder="如 冷镦工段"
                  onChange={(e) => setMachineForm({ ...machineForm, workshop: e.target.value })}
                  className="aps-input mt-1 w-full"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="text-body-mid">运行状态</span>
                <select
                  value={machineForm.status}
                  onChange={(e) => setMachineForm({ ...machineForm, status: e.target.value })}
                  className="aps-select mt-1 w-full"
                >
                  <option value="normal">正常运行（normal）</option>
                  <option value="down">故障中断（down）</option>
                </select>
              </label>
              <label className="block">
                <span className="text-body-mid">状态说明</span>
                <input
                  value={machineForm.status_note}
                  placeholder="如 正常运行 / 精密多工位主力机"
                  onChange={(e) =>
                    setMachineForm({ ...machineForm, status_note: e.target.value })
                  }
                  className="aps-input mt-1 w-full"
                />
              </label>
            </div>

            <label className="block">
              <span className="text-body-mid">效率系数</span>
              <input
                type="number"
                step="0.05"
                min="0.1"
                max="3.0"
                value={machineForm.efficiency}
                onChange={(e) =>
                  setMachineForm({ ...machineForm, efficiency: Number(e.target.value) })
                }
                className="aps-input mt-1 w-full max-w-[200px] tabular-nums"
              />
              <p className="mt-1 text-[12px] leading-[18px] text-body-mid">
                1.00 = 标准速度；&gt;1.00 更快（如 1.05 快 5%），&lt;1.00
                较慢。公式：实际时长 = 标准节拍 × 千件数 ÷ 效率系数
              </p>
            </label>
          </div>

          {/* 2) 每日班次时间配置区 */}
          <div className="sub-surface space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[13px] font-medium text-ink">每日班次时间</span>
              <div className="flex items-center gap-1">
                <RowAction
                  icon={<RotateCcw className="w-3.5 h-3.5" strokeWidth={1.5} />}
                  onClick={() =>
                    setMachineForm({
                      ...machineForm,
                      shift_calendar: DEFAULT_SHIFTS.map(([s, e]) => [s, e]),
                    })
                  }
                >
                  恢复默认两段（08:00–12:00 / 13:00–17:30）
                </RowAction>
                <RowAction
                  icon={<Plus className="w-3.5 h-3.5" strokeWidth={1.5} />}
                  onClick={() =>
                    setMachineForm({
                      ...machineForm,
                      shift_calendar: [...machineForm.shift_calendar, ['18:00', '21:30']],
                    })
                  }
                >
                  添加班次
                </RowAction>
              </div>
            </div>

            <div className="space-y-2">
              {machineForm.shift_calendar.map(([start, end], idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <span className="w-[48px] shrink-0 text-[12px] text-body-mid tabular-nums">
                    时段 {idx + 1}
                  </span>
                  <input
                    type="time"
                    value={start}
                    onChange={(e) => {
                      const next = machineForm.shift_calendar.map((pair, i): [string, string] =>
                        i === idx ? [e.target.value, pair[1]] : pair
                      );
                      setMachineForm({ ...machineForm, shift_calendar: next });
                    }}
                    className="aps-input min-h-[34px] py-1 w-[132px] tabular-nums bg-canvas-card"
                  />
                  <span className="text-body-mid">–</span>
                  <input
                    type="time"
                    value={end}
                    onChange={(e) => {
                      const next = machineForm.shift_calendar.map((pair, i): [string, string] =>
                        i === idx ? [pair[0], e.target.value] : pair
                      );
                      setMachineForm({ ...machineForm, shift_calendar: next });
                    }}
                    className="aps-input min-h-[34px] py-1 w-[132px] tabular-nums bg-canvas-card"
                  />
                  <div className="ml-auto">
                    <RowAction
                      tone="danger"
                      disabled={machineForm.shift_calendar.length <= 1}
                      icon={<Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />}
                      onClick={() => {
                        if (machineForm.shift_calendar.length <= 1) return;
                        setMachineForm({
                          ...machineForm,
                          shift_calendar: machineForm.shift_calendar.filter((_, i) => i !== idx),
                        });
                      }}
                    >
                      删除
                    </RowAction>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* 3) 设备计划保养窗配置区 */}
          <div className="sub-surface space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[13px] font-medium text-ink">
                设备计划保养 / 不可用时间窗（选填）
              </span>
              <RowAction
                icon={<Plus className="w-3.5 h-3.5" strokeWidth={1.5} />}
                onClick={() =>
                  setMachineForm({
                    ...machineForm,
                    unavailable_windows: [
                      ...machineForm.unavailable_windows,
                      {
                        start: '2026-12-01 08:00',
                        end: '2026-12-01 12:00',
                        reason: '计划例行保养',
                      },
                    ],
                  })
                }
              >
                新增保养窗
              </RowAction>
            </div>

            {machineForm.unavailable_windows.length === 0 ? (
              <p className="text-[12px] text-body-mid py-1">
                暂无计划保养或停机窗，排产将按每日班次正常安排
              </p>
            ) : (
              <div className="space-y-2">
                {machineForm.unavailable_windows.map((w, idx) => (
                  <div
                    key={idx}
                    className="grid grid-cols-[1fr_1fr_1fr_auto] items-center gap-2"
                  >
                    <input
                      value={w.start}
                      placeholder="2026-12-01 08:00"
                      onChange={(e) => {
                        const next = machineForm.unavailable_windows.map((item, i) =>
                          i === idx ? { ...item, start: e.target.value } : item
                        );
                        setMachineForm({ ...machineForm, unavailable_windows: next });
                      }}
                      className="aps-input min-h-[34px] py-1 px-2.5 text-[12px] tabular-nums bg-canvas-card"
                      aria-label="保养开始时间"
                    />
                    <input
                      value={w.end}
                      placeholder="2026-12-01 12:00"
                      onChange={(e) => {
                        const next = machineForm.unavailable_windows.map((item, i) =>
                          i === idx ? { ...item, end: e.target.value } : item
                        );
                        setMachineForm({ ...machineForm, unavailable_windows: next });
                      }}
                      className="aps-input min-h-[34px] py-1 px-2.5 text-[12px] tabular-nums bg-canvas-card"
                      aria-label="保养结束时间"
                    />
                    <input
                      value={w.reason}
                      placeholder="保养 / 停机原因"
                      onChange={(e) => {
                        const next = machineForm.unavailable_windows.map((item, i) =>
                          i === idx ? { ...item, reason: e.target.value } : item
                        );
                        setMachineForm({ ...machineForm, unavailable_windows: next });
                      }}
                      className="aps-input min-h-[34px] py-1 px-2.5 text-[12px] bg-canvas-card"
                      aria-label="保养原因"
                    />
                    <RowAction
                      tone="danger"
                      icon={<Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />}
                      onClick={() =>
                        setMachineForm({
                          ...machineForm,
                          unavailable_windows: machineForm.unavailable_windows.filter(
                            (_, i) => i !== idx
                          ),
                        })
                      }
                    >
                      删除
                    </RowAction>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </Modal>

      {/* 2. Product Create/Edit Modal */}
      <Modal
        open={productModal.open}
        title={
          productModal.editing
            ? `编辑产品 · ${productForm.product_code}`
            : '新增产品与工序路线'
        }
        subtitle={
          productModal.editing
            ? '可维护产品基础属性并调整各工序标准节拍与基础换模时长'
            : '已预填标准 8 道紧固件工序，可直接按需修改标准节拍与基础换模时长'
        }
        widthClass="w-[620px]"
        onClose={() => setProductModal({ open: false, editing: false })}
        footer={
          <>
            <Button
              variant="secondary"
              disabled={submitting}
              onClick={() => setProductModal({ open: false, editing: false })}
            >
              取消
            </Button>
            <Button variant="primary" loading={submitting} onClick={handleSubmitProduct}>
              {productModal.editing ? '保存修改' : '确认新增'}
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-[13px]">
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-body-mid">产品编码 *</span>
              <input
                value={productForm.product_code}
                disabled={productModal.editing}
                placeholder="如 FG-AUTO-M14"
                onChange={(e) =>
                  setProductForm({ ...productForm, product_code: e.target.value })
                }
                className="aps-input mt-1 w-full tabular-nums disabled:opacity-60 disabled:cursor-not-allowed"
              />
            </label>
            <label className="block">
              <span className="text-body-mid">产品名称 *</span>
              <input
                value={productForm.name}
                placeholder="如 M14 高强汽配螺栓"
                onChange={(e) => setProductForm({ ...productForm, name: e.target.value })}
                className="aps-input mt-1 w-full"
              />
            </label>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <label className="block">
              <span className="text-body-mid">产品族 *</span>
              <input
                value={productForm.product_family}
                placeholder="如 汽配紧固件"
                onChange={(e) =>
                  setProductForm({ ...productForm, product_family: e.target.value })
                }
                className="aps-input mt-1 w-full"
              />
            </label>
            <div className="block">
              <div className="flex items-center justify-between">
                <span className="text-body-mid">原料材质 *</span>
                {productMaterialCustom && (
                  <button
                    type="button"
                    onClick={() => {
                      setProductMaterialCustom(false);
                      const firstMat = materials[0];
                      setProductForm((prev) => ({
                        ...prev,
                        material: firstMat?.name || prev.material || '35CrMo 合金盘圆',
                        routing:
                          firstMat && prev.routing.length > 0
                            ? prev.routing.map((r, idx) =>
                                idx === 0 ? { ...r, material_code: firstMat.material_code } : r
                              )
                            : prev.routing,
                      }));
                    }}
                    className="text-[12px] text-primary hover:underline cursor-pointer"
                  >
                    选择已有
                  </button>
                )}
              </div>
              {productMaterialCustom ? (
                <input
                  value={productForm.material}
                  placeholder="输入自定义原料材质"
                  onChange={(e) => setProductForm({ ...productForm, material: e.target.value })}
                  className="aps-input mt-1 w-full"
                />
              ) : (
                <select
                  value={productForm.material}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val === '__custom__') {
                      setProductMaterialCustom(true);
                      setProductForm({ ...productForm, material: '' });
                      return;
                    }
                    const matched = materials.find((m) => m.name === val);
                    setProductForm((prev) => ({
                      ...prev,
                      material: val,
                      routing:
                        matched && prev.routing.length > 0
                          ? prev.routing.map((r, idx) =>
                              idx === 0 ? { ...r, material_code: matched.material_code } : r
                            )
                          : prev.routing,
                    }));
                  }}
                  className="aps-select mt-1 w-full"
                >
                  {productForm.material &&
                    !materials.some((m) => m.name === productForm.material) && (
                      <option value={productForm.material}>{productForm.material}</option>
                    )}
                  {materials.map((mat) => (
                    <option key={mat.material_code} value={mat.name}>
                      {mat.name}（{mat.material_code}）
                    </option>
                  ))}
                  <option value="__custom__">自定义原料材质…</option>
                </select>
              )}
            </div>
            <label className="block">
              <span className="text-body-mid">模具族 *</span>
              <input
                value={productForm.mold_family}
                placeholder="如 M12"
                onChange={(e) =>
                  setProductForm({ ...productForm, mold_family: e.target.value })
                }
                className="aps-input mt-1 w-full tabular-nums"
              />
            </label>
          </div>

          <label className="block">
            <span className="text-body-mid">默认特征标签（逗号分隔）</span>
            <input
              value={productForm.tagsText}
              placeholder="如 非标, 带台阶, 达克罗"
              onChange={(e) => setProductForm({ ...productForm, tagsText: e.target.value })}
              className="aps-input mt-1 w-full"
            />
          </label>

          {productForm.routing.length > 0 && (
            <div className="pt-2 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[13px] font-medium text-ink tabular-nums">
                  标准工序路线参数（共 {productForm.routing.length} 道 · 标准总节拍{' '}
                  {productForm.routing.reduce((s, r) => s + Number(r.std_min_per_k || 0), 0)}{' '}
                  分/千件）
                </span>
                <span className="text-[12px] text-body-mid">
                  可按需调整标准节拍与基础换模时长
                </span>
              </div>
              <p className="text-[12px] leading-[18px] text-body-mid">
                标准节拍（分/千件）对应机台效率系数 1.00
                时的标准耗时，排产时系统将按「标准节拍 × 订单千件数 ÷
                机台效率系数」自动折算实际加工时长。
              </p>
              <div className="rounded-sm border border-hairline overflow-hidden">
                <table className="w-full border-collapse text-left text-[12px]">
                  <thead>
                    <tr className="bg-canvas-soft text-body-mid border-b border-hairline">
                      <th className="py-2 px-2.5 font-normal">工序</th>
                      <th className="py-2 px-2.5 font-normal">机台组</th>
                      <th className="py-2 px-2.5 font-normal text-right">标准节拍 (分/千件)</th>
                      <th className="py-2 px-2.5 font-normal text-right">基础换模 (分)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-hairline">
                    {productForm.routing.map((step, idx) => (
                      <tr key={step.seq} className="h-[40px]">
                        <td className="px-2.5 py-1.5 text-ink">
                          <span className="text-body-mid tabular-nums mr-1">#{step.seq}</span>
                          {step.op_name}
                        </td>
                        <td className="px-2.5 py-1.5 text-body-mid">{step.machine_group}</td>
                        <td className="px-2.5 py-1.5 text-right">
                          <input
                            type="number"
                            min={1}
                            value={step.std_min_per_k}
                            onChange={(e) => {
                              const next = [...productForm.routing];
                              next[idx] = { ...step, std_min_per_k: Number(e.target.value) };
                              setProductForm({ ...productForm, routing: next });
                            }}
                            className="aps-input min-h-[28px] py-0.5 px-2 w-[78px] text-right tabular-nums text-[12px]"
                          />
                        </td>
                        <td className="px-2.5 py-1.5 text-right">
                          <input
                            type="number"
                            min={0}
                            value={step.setup_base_min}
                            onChange={(e) => {
                              const next = [...productForm.routing];
                              next[idx] = { ...step, setup_base_min: Number(e.target.value) };
                              setProductForm({ ...productForm, routing: next });
                            }}
                            className="aps-input min-h-[28px] py-0.5 px-2 w-[72px] text-right tabular-nums text-[12px]"
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </Modal>

      {/* 3. Changeover Create/Edit Modal */}
      <Modal
        open={changeoverModal.open}
        title={changeoverModal.editingId ? '编辑换型时间矩阵' : '新增换型时间矩阵'}
        subtitle="定义同机台组在不同模具族间切换所需的换模准备分钟数"
        onClose={() => setChangeoverModal({ open: false, editingId: null })}
        footer={
          <>
            <Button
              variant="secondary"
              disabled={submitting}
              onClick={() => setChangeoverModal({ open: false, editingId: null })}
            >
              取消
            </Button>
            <Button variant="primary" loading={submitting} onClick={handleSubmitChangeover}>
              {changeoverModal.editingId ? '保存修改' : '确认新增'}
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-[13px]">
          <div className="block">
            <div className="flex items-center justify-between">
              <span className="text-body-mid">机台组 *</span>
              {changeoverGroupCustom && (
                <button
                  type="button"
                  onClick={() => {
                    setChangeoverGroupCustom(false);
                    setChangeoverForm({
                      ...changeoverForm,
                      machine_group: machineGroupOptions[0] || '冷镦',
                    });
                  }}
                  className="text-[12px] text-primary hover:underline cursor-pointer"
                >
                  选择标准组
                </button>
              )}
            </div>
            {changeoverGroupCustom ? (
              <input
                value={changeoverForm.machine_group}
                placeholder="输入自定义机台组名称"
                onChange={(e) =>
                  setChangeoverForm({ ...changeoverForm, machine_group: e.target.value })
                }
                className="aps-input mt-1 w-full"
              />
            ) : (
              <select
                value={
                  machineGroupOptions.includes(changeoverForm.machine_group)
                    ? changeoverForm.machine_group
                    : '__custom__'
                }
                onChange={(e) => {
                  if (e.target.value === '__custom__') {
                    setChangeoverGroupCustom(true);
                    setChangeoverForm({ ...changeoverForm, machine_group: '' });
                  } else {
                    setChangeoverForm({ ...changeoverForm, machine_group: e.target.value });
                  }
                }}
                className="aps-select mt-1 w-full"
              >
                {machineGroupOptions.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
                <option value="__custom__">自定义机台组…</option>
              </select>
            )}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-body-mid">原模具族 *</span>
              <input
                value={changeoverForm.from_family}
                placeholder="如 M8"
                onChange={(e) =>
                  setChangeoverForm({ ...changeoverForm, from_family: e.target.value })
                }
                className="aps-input mt-1 w-full tabular-nums"
              />
            </label>
            <label className="block">
              <span className="text-body-mid">目标模具族 *</span>
              <input
                value={changeoverForm.to_family}
                placeholder="如 M12"
                onChange={(e) =>
                  setChangeoverForm({ ...changeoverForm, to_family: e.target.value })
                }
                className="aps-input mt-1 w-full tabular-nums"
              />
            </label>
          </div>
          <label className="block">
            <span className="text-body-mid">换型分钟数 *</span>
            <input
              type="number"
              min={0}
              step={5}
              value={changeoverForm.changeover_minutes}
              onChange={(e) =>
                setChangeoverForm({
                  ...changeoverForm,
                  changeover_minutes: Number(e.target.value),
                })
              }
              className="aps-input mt-1 w-full tabular-nums"
            />
          </label>
          <label className="block">
            <span className="text-body-mid">备注说明</span>
            <input
              value={changeoverForm.note}
              placeholder="如 需更换主冲模与顶针"
              onChange={(e) => setChangeoverForm({ ...changeoverForm, note: e.target.value })}
              className="aps-input mt-1 w-full"
            />
          </label>
        </div>
      </Modal>

      {/* 4. Material Create/Edit Modal */}
      <Modal
        open={materialModal.open}
        title={
          materialModal.editing
            ? `编辑原料库存 · ${materialForm.material_code}`
            : '新增原料库存记录'
        }
        subtitle="维护原材料现货库存、在途数量与采购提前期，用于齐套前置校验"
        onClose={() => setMaterialModal({ open: false, editing: false })}
        footer={
          <>
            <Button
              variant="secondary"
              disabled={submitting}
              onClick={() => setMaterialModal({ open: false, editing: false })}
            >
              取消
            </Button>
            <Button variant="primary" loading={submitting} onClick={handleSubmitMaterial}>
              {materialModal.editing ? '保存修改' : '确认新增'}
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-[13px]">
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-body-mid">物料编码 *</span>
              <input
                value={materialForm.material_code}
                disabled={materialModal.editing}
                placeholder="如 MAT-40CR"
                onChange={(e) =>
                  setMaterialForm({ ...materialForm, material_code: e.target.value })
                }
                className="aps-input mt-1 w-full tabular-nums disabled:opacity-60 disabled:cursor-not-allowed"
              />
            </label>
            <label className="block">
              <span className="text-body-mid">原料材质 *</span>
              <input
                value={materialForm.name}
                placeholder="如 40Cr 合金钢盘圆"
                onChange={(e) => setMaterialForm({ ...materialForm, name: e.target.value })}
                className="aps-input mt-1 w-full"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-body-mid">规格</span>
              <input
                value={materialForm.spec}
                placeholder="如 Φ12mm 冷镦级"
                onChange={(e) => setMaterialForm({ ...materialForm, spec: e.target.value })}
                className="aps-input mt-1 w-full"
              />
            </label>
            <label className="block">
              <span className="text-body-mid">单位</span>
              <input
                value={materialForm.unit}
                placeholder="kg"
                onChange={(e) => setMaterialForm({ ...materialForm, unit: e.target.value })}
                className="aps-input mt-1 w-full"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-body-mid">现货库存</span>
              <input
                type="number"
                min={0}
                value={materialForm.on_hand}
                onChange={(e) =>
                  setMaterialForm({ ...materialForm, on_hand: Number(e.target.value) })
                }
                className="aps-input mt-1 w-full tabular-nums"
              />
            </label>
            <label className="block">
              <span className="text-body-mid">在途数量</span>
              <input
                type="number"
                min={0}
                value={materialForm.in_transit}
                onChange={(e) =>
                  setMaterialForm({ ...materialForm, in_transit: Number(e.target.value) })
                }
                className="aps-input mt-1 w-full tabular-nums"
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-body-mid">预计到货日</span>
              <input
                value={materialForm.eta_date}
                placeholder="如 2026-12-01 12:00"
                onChange={(e) => setMaterialForm({ ...materialForm, eta_date: e.target.value })}
                className="aps-input mt-1 w-full tabular-nums"
              />
            </label>
            <label className="block">
              <span className="text-body-mid">采购提前期（天）</span>
              <input
                type="number"
                min={0}
                value={materialForm.lead_time_days}
                onChange={(e) =>
                  setMaterialForm({ ...materialForm, lead_time_days: Number(e.target.value) })
                }
                className="aps-input mt-1 w-full tabular-nums"
              />
            </label>
          </div>
        </div>
      </Modal>

      {/* 5. Exclusive Rule Create/Edit Modal */}
      <Modal
        open={ruleModal.open}
        title={
          ruleModal.editingCode
            ? `编辑非标规则 · ${ruleModal.editingCode}`
            : '手动新增非标规则'
        }
        subtitle="配置 Layer 2 结构化触发条件与执行动作，保存后将持久化至 SQLite 规则库"
        widthClass="w-[620px]"
        onClose={() => setRuleModal({ open: false, editingCode: null })}
        footer={
          <>
            <Button
              variant="secondary"
              disabled={submitting}
              onClick={() => setRuleModal({ open: false, editingCode: null })}
            >
              取消
            </Button>
            <Button variant="primary" loading={submitting} onClick={handleSubmitRule}>
              {ruleModal.editingCode ? '保存修改' : '确认入库'}
            </Button>
          </>
        }
      >
        <div className="space-y-4 text-[13px]">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block sm:col-span-2">
              <span className="text-body-mid">规则名称 *</span>
              <input
                value={ruleForm.name}
                placeholder="如 非标带台阶件冷镦限定 H2 机台"
                onChange={(e) => setRuleForm({ ...ruleForm, name: e.target.value })}
                className="aps-input mt-1 w-full"
              />
            </label>

            <label className="block">
              <span className="text-body-mid">规则类别</span>
              <select
                value={ruleForm.category}
                onChange={(e) => handleRuleCategoryChange(e.target.value as RuleCategoryType)}
                className="aps-select mt-1 w-full"
              >
                <option value="pre_check">前置门禁（pre_check）</option>
                <option value="hard_constraint">硬约束（hard_constraint）</option>
                <option value="soft_preference">软偏好（soft_preference）</option>
              </select>
            </label>

            <label className="block">
              <span className="text-body-mid">规则模板（6 类标准）</span>
              <select
                value={ruleForm.template_type}
                onChange={(e) => handleRuleTemplateChange(e.target.value as RuleTemplateType)}
                className="aps-select mt-1 w-full"
              >
                {RULE_TEMPLATES.map((tpl) => (
                  <option key={tpl.value} value={tpl.value}>
                    {tpl.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="rounded-sm bg-canvas-soft border border-hairline px-3.5 py-2 text-[12px] text-body-mid">
            {RULE_TEMPLATES.find((t) => t.value === ruleForm.template_type)?.hint}
          </div>

          {/* Condition Section */}
          <div className="sub-surface space-y-3">
            <div className="text-[13px] font-medium text-ink">触发条件</div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block sm:col-span-2">
                <span className="text-body-mid">特征标签（逗号分隔，命中任一即触发）</span>
                <input
                  value={ruleForm.tagsText}
                  placeholder="如 非标, 带台阶, 课桌椅类"
                  onChange={(e) => setRuleForm({ ...ruleForm, tagsText: e.target.value })}
                  className="aps-input mt-1 w-full"
                />
                {(rulesData?.tag_dictionary || []).length > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {(rulesData?.tag_dictionary || []).slice(0, 10).map((t) => {
                      const current = ruleForm.tagsText
                        .split(/[,，\s]+/)
                        .map((s) => s.trim())
                        .filter(Boolean);
                      const active = current.includes(t);
                      return (
                        <button
                          key={t}
                          type="button"
                          onClick={() => {
                            const next = active
                              ? current.filter((x) => x !== t)
                              : [...current, t];
                            setRuleForm({ ...ruleForm, tagsText: next.join(', ') });
                          }}
                          className={`rounded-pill border px-2.5 py-0.5 text-[12px] transition-colors cursor-pointer ${
                            active
                              ? 'border-primary bg-primary-soft text-primary'
                              : 'border-hairline bg-canvas-card text-body-mid hover:border-primary/40 hover:text-ink'
                          }`}
                        >
                          {t}
                        </button>
                      );
                    })}
                  </div>
                )}
              </label>

              <label className="block">
                <span className="text-body-mid">适用工序（可选）</span>
                <select
                  value={ruleForm.opName}
                  onChange={(e) => setRuleForm({ ...ruleForm, opName: e.target.value })}
                  className="aps-select mt-1 w-full"
                >
                  <option value="">不限工序</option>
                  {STANDARD_OPS.map((op) => (
                    <option key={op} value={op}>
                      {op}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="text-body-mid">客户等级（可选）</span>
                <select
                  value={ruleForm.customerLevel}
                  onChange={(e) => setRuleForm({ ...ruleForm, customerLevel: e.target.value })}
                  className="aps-select mt-1 w-full"
                >
                  <option value="">不限等级</option>
                  <option value="VIP">VIP 重点客户</option>
                  <option value="A">A 级客户</option>
                  <option value="B">B 级客户</option>
                </select>
              </label>
            </div>

            <div className="flex flex-wrap gap-4 pt-1">
              <label className="inline-flex items-center gap-2 text-body cursor-pointer">
                <input
                  type="checkbox"
                  checked={ruleForm.isNonStandard}
                  onChange={(e) =>
                    setRuleForm({ ...ruleForm, isNonStandard: e.target.checked })
                  }
                />
                仅限非标定制件
              </label>
              {ruleForm.template_type === 'manual_confirm_block' && (
                <label className="inline-flex items-center gap-2 text-body cursor-pointer">
                  <input
                    type="checkbox"
                    checked={ruleForm.drawingUnconfirmed}
                    onChange={(e) =>
                      setRuleForm({ ...ruleForm, drawingUnconfirmed: e.target.checked })
                    }
                  />
                  图号尚未确认
                </label>
              )}
              {ruleForm.template_type === 'manual_checklist' && (
                <label className="inline-flex items-center gap-2 text-body cursor-pointer">
                  <input
                    type="checkbox"
                    checked={ruleForm.checklistUnconfirmed}
                    onChange={(e) =>
                      setRuleForm({ ...ruleForm, checklistUnconfirmed: e.target.checked })
                    }
                  />
                  人工核查项未确认
                </label>
              )}
              {ruleForm.template_type === 'conditional_skip_or_setup' && (
                <label className="inline-flex items-center gap-2 text-body cursor-pointer">
                  <input
                    type="checkbox"
                    checked={ruleForm.crossStainless}
                    onChange={(e) =>
                      setRuleForm({ ...ruleForm, crossStainless: e.target.checked })
                    }
                  />
                  不锈钢与碳钢跨材质切换
                </label>
              )}
            </div>
          </div>

          {/* Action Section */}
          <div className="sub-surface space-y-3">
            <div className="text-[13px] font-medium text-ink">执行动作</div>

            {(ruleForm.template_type === 'manual_confirm_block' ||
              ruleForm.template_type === 'manual_checklist') && (
              <label className="block">
                <span className="text-body-mid">拦截原因提示</span>
                <input
                  value={ruleForm.blockReason}
                  placeholder="如 非标件图号未确认，需人工确认放行后再排产"
                  onChange={(e) => setRuleForm({ ...ruleForm, blockReason: e.target.value })}
                  className="aps-input mt-1 w-full"
                />
              </label>
            )}

            {ruleForm.template_type === 'machine_restrict' && (
              <div className="space-y-2.5">
                <div className="flex gap-2">
                  {(
                    [
                      { key: 'allowed', label: '限定仅允许机台' },
                      { key: 'forbidden', label: '禁用指定机台' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => setRuleForm({ ...ruleForm, restrictMode: opt.key })}
                      className={`flex-1 rounded-sm border px-3 py-1.5 text-[13px] font-medium transition-colors cursor-pointer ${
                        ruleForm.restrictMode === opt.key
                          ? 'border-primary bg-primary-soft text-primary'
                          : 'border-hairline bg-canvas-card text-body hover:bg-canvas-soft'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                <div>
                  <div className="text-[12px] text-body-mid mb-1.5">点选目标机台（可多选）</div>
                  <div className="flex flex-wrap gap-1.5">
                    {machines.map((m) => {
                      const active = ruleForm.machineCodes.includes(m.code);
                      return (
                        <button
                          key={m.code}
                          type="button"
                          onClick={() => {
                            const next = active
                              ? ruleForm.machineCodes.filter((c) => c !== m.code)
                              : [...ruleForm.machineCodes, m.code];
                            setRuleForm({ ...ruleForm, machineCodes: next });
                          }}
                          className={`rounded-pill border px-2.5 py-1 text-[12px] tabular-nums transition-colors cursor-pointer ${
                            active
                              ? 'border-primary bg-primary-soft text-primary font-medium'
                              : 'border-hairline bg-canvas-card text-body hover:border-primary/40'
                          }`}
                        >
                          {m.code} · {m.machine_group}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {ruleForm.template_type === 'no_cross_shift' && (
              <label className="block">
                <span className="text-body-mid">不可跨班说明</span>
                <input
                  value={ruleForm.noCrossShiftReason}
                  onChange={(e) =>
                    setRuleForm({ ...ruleForm, noCrossShiftReason: e.target.value })
                  }
                  className="aps-input mt-1 w-full"
                />
              </label>
            )}

            {ruleForm.template_type === 'conditional_skip_or_setup' && (
              <div className="space-y-2.5">
                <div className="flex gap-2">
                  {(
                    [
                      { key: 'skip', label: '自动跳过指定工序' },
                      { key: 'setup', label: '叠加额外换型分钟' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => setRuleForm({ ...ruleForm, skipOrSetupMode: opt.key })}
                      className={`flex-1 rounded-sm border px-3 py-1.5 text-[13px] font-medium transition-colors cursor-pointer ${
                        ruleForm.skipOrSetupMode === opt.key
                          ? 'border-primary bg-primary-soft text-primary'
                          : 'border-hairline bg-canvas-card text-body hover:bg-canvas-soft'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                {ruleForm.skipOrSetupMode === 'skip' ? (
                  <label className="block">
                    <span className="text-body-mid">跳过的工序名称</span>
                    <select
                      value={ruleForm.skipOpName}
                      onChange={(e) => setRuleForm({ ...ruleForm, skipOpName: e.target.value })}
                      className="aps-select mt-1 w-full"
                    >
                      {STANDARD_OPS.map((op) => (
                        <option key={op} value={op}>
                          {op}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <label className="block">
                    <span className="text-body-mid">附加清机换型时长（分钟）</span>
                    <input
                      type="number"
                      min={5}
                      step={5}
                      value={ruleForm.extraChangeoverMin}
                      onChange={(e) =>
                        setRuleForm({
                          ...ruleForm,
                          extraChangeoverMin: Number(e.target.value),
                        })
                      }
                      className="aps-input mt-1 w-full tabular-nums"
                    />
                  </label>
                )}
              </div>
            )}

            {ruleForm.template_type === 'objective_weight' && (
              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="text-body-mid">延期惩罚权重倍数</span>
                  <input
                    type="number"
                    min={1}
                    step={0.5}
                    value={ruleForm.tardinessMultiplier}
                    onChange={(e) =>
                      setRuleForm({
                        ...ruleForm,
                        tardinessMultiplier: Number(e.target.value),
                      })
                    }
                    className="aps-input mt-1 w-full tabular-nums"
                  />
                </label>
                <label className="block">
                  <span className="text-body-mid">同模具连排加分</span>
                  <input
                    type="number"
                    min={0}
                    step={5}
                    value={ruleForm.sameMoldBonus}
                    onChange={(e) =>
                      setRuleForm({
                        ...ruleForm,
                        sameMoldBonus: Number(e.target.value),
                      })
                    }
                    className="aps-input mt-1 w-full tabular-nums"
                  />
                </label>
              </div>
            )}
          </div>

          <label className="block">
            <span className="text-body-mid">规则说明（可选）</span>
            <textarea
              rows={2}
              value={ruleForm.description}
              placeholder="补充工艺背景或执行备注，便于后续白盒溯源"
              onChange={(e) => setRuleForm({ ...ruleForm, description: e.target.value })}
              className="aps-input mt-1 w-full"
            />
          </label>
        </div>
      </Modal>

      {/* 6. Excel Import Modal */}
      <ExcelImportModal
        open={excelModalOpen}
        kind={masterTab}
        title={MASTER_IMPORT_TITLES[masterTab]}
        onClose={() => setExcelModalOpen(false)}
        onImported={onDataMutated}
        onError={onError}
      />

      {/* 7. Delete Confirmation Modal */}
      <ConfirmModal
        open={Boolean(confirmDelete)}
        title={confirmDelete?.title || '确认删除'}
        description={confirmDelete?.description || ''}
        loading={deleting}
        onConfirm={executeDelete}
        onClose={() => !deleting && setConfirmDelete(null)}
      />
    </div>
  );
};
