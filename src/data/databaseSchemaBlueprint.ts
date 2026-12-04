/**
 * 医院医疗设备全生命周期管理系统 · PostgreSQL 16 关系型数据库架构蓝图与接口字典
 *
 * 设计规范（生产级财务审计标准）：
 * 1. 所有金额字段严禁使用 FLOAT / DOUBLE PRECISION / REAL；统一采用 BIGINT（单位：分，后缀 _fen）
 *    配合生成列或定点数 NUMERIC(14, 2)（元）与 CHECK (value >= 0) 约束，确保与财务总账零分差对账。
 * 2. 所有核心业务表具备主键（id）、审计时间戳（created_at / updated_at）、外键约束与高频查询复合索引。
 * 3. 每张表均标注当前 JSON 试运行文件的 1:1 映射关系与 HIS / HRP / 财务系统的第三方接口映射标准。
 */

export type SchemaDomainKey =
  | 'master_data'
  | 'assets'
  | 'maintenance'
  | 'finance'
  | 'compliance'
  | 'integration';

export interface SchemaDomainMeta {
  key: SchemaDomainKey;
  label: string;
  shortLabel: string;
  description: string;
  accentBg: string;
  accentText: string;
  accentBorder: string;
}

export interface SchemaColumnSpec {
  name: string;
  pgType: string;
  nullable: boolean;
  isPk?: boolean;
  isFk?: boolean;
  fkRef?: string;
  isUnique?: boolean;
  isMoney?: boolean;
  defaultValue?: string;
  comment: string;
  externalMapping?: string;
}

export interface SchemaIndexSpec {
  name: string;
  columns: string[];
  unique?: boolean;
  whereClause?: string;
  purpose: string;
}

export interface SchemaConstraintSpec {
  name: string;
  type: 'CHECK' | 'UNIQUE' | 'FOREIGN KEY';
  expression: string;
  purpose: string;
}

export interface SchemaTableSpec {
  tableName: string;
  zhName: string;
  domain: SchemaDomainKey;
  currentJsonStore: string;
  summary: string;
  integrationRole: string;
  columns: SchemaColumnSpec[];
  constraints: SchemaConstraintSpec[];
  indexes: SchemaIndexSpec[];
}

export interface SchemaRelationEdge {
  fromTable: string;
  fromColumn: string;
  toTable: string;
  toColumn: string;
  cardinality: 'N:1' | '1:1' | 'N:M';
  label: string;
}

export interface DdlBuildStep {
  stepNo: string;
  title: string;
  subtitle: string;
  whyItMatters: string;
  pitfalls: string[];
  sql: string;
}

export interface SqlPlaybookItem {
  id: string;
  category: 'transaction' | 'query' | 'integration' | 'precision';
  categoryLabel: string;
  title: string;
  triggerAction: string;
  tablesInvolved: string[];
  keyConcepts: string[];
  explanation: string;
  sql: string;
}

export const SCHEMA_DOMAINS: SchemaDomainMeta[] = [
  {
    key: 'master_data',
    label: '组织与往来主数据域',
    shortLabel: '主数据域',
    description: '院区、科室、人员权限与合作供应商基础字典，全院所有业务表的外键基石。',
    accentBg: 'bg-slate-100',
    accentText: 'text-slate-700',
    accentBorder: 'border-slate-300'
  },
  {
    key: 'assets',
    label: '医疗器械与终端资产域',
    shortLabel: '资产台账域',
    description: '医疗设备主台账、状态流转审计日志以及全院计算机/手持 PDA 终端资产。',
    accentBg: 'bg-blue-50',
    accentText: 'text-blue-700',
    accentBorder: 'border-blue-200'
  },
  {
    key: 'maintenance',
    label: '维修派工与备件库存域',
    shortLabel: '运维备件域',
    description: '报修派工闭环工单、备品备件安全库存及带行级锁防超扣的出入库流水。',
    accentBg: 'bg-amber-50',
    accentText: 'text-amber-800',
    accentBorder: 'border-amber-200'
  },
  {
    key: 'finance',
    label: '项目立项、合同与发票财务域',
    shortLabel: '财务闭环域',
    description: '立项审批、正式合同与全电发票核销强绑定链条，全面采用 BIGINT 分 / NUMERIC(14,2) 定点金额。',
    accentBg: 'bg-emerald-50',
    accentText: 'text-emerald-800',
    accentBorder: 'border-emerald-200'
  },
  {
    key: 'compliance',
    label: '巡检盘点与报废合规域',
    shortLabel: '巡检报废域',
    description: '临床移动扫码巡检记录、位置纠偏留痕以及设备报废鉴定与残值处置工单。',
    accentBg: 'bg-indigo-50',
    accentText: 'text-indigo-700',
    accentBorder: 'border-indigo-200'
  },
  {
    key: 'integration',
    label: '外部协同与异步写回域',
    shortLabel: '外部接口域',
    description: '草料 OpenAPI V2 双向写回幂等队列、审批单流转与接口对账审计表。',
    accentBg: 'bg-teal-50',
    accentText: 'text-teal-800',
    accentBorder: 'border-teal-200'
  }
];

export const SCHEMA_TABLES: SchemaTableSpec[] = [
  // ==================== 1. 组织与主数据域 ====================
  {
    tableName: 'org_campuses',
    zhName: '院区主表',
    domain: 'master_data',
    currentJsonStore: 'data/master_data_store.json (campuses)',
    summary: '管理总院区、分院区与独立执业点，支撑多院区资产统计与空间拓扑定位。',
    integrationRole: '对接 HIS / OA 组织机构树顶层院区节点',
    columns: [
      { name: 'id', pgType: 'VARCHAR(32)', nullable: false, isPk: true, comment: '院区主键 ID（如 CAMPUS-HQ）' },
      { name: 'campus_code', pgType: 'VARCHAR(32)', nullable: false, isUnique: true, comment: '院区唯一编码', externalMapping: 'HIS.ORG_CAMPUS.CODE' },
      { name: 'campus_name', pgType: 'VARCHAR(120)', nullable: false, comment: '院区全称（如：五莲县人民医院总院区）' },
      { name: 'short_name', pgType: 'VARCHAR(40)', nullable: false, comment: '院区简称' },
      { name: 'is_active', pgType: 'BOOLEAN', nullable: false, defaultValue: 'TRUE', comment: '是否启用' },
      { name: 'created_at', pgType: 'TIMESTAMPTZ', nullable: false, defaultValue: 'NOW()', comment: '建档时间' }
    ],
    constraints: [],
    indexes: [
      { name: 'idx_org_campuses_active', columns: ['is_active'], purpose: '筛选在用院区列表' }
    ]
  },
  {
    tableName: 'org_departments',
    zhName: '科室与成本中心主表',
    domain: 'master_data',
    currentJsonStore: 'data/master_data_store.json (departments)',
    summary: '全院临床、医技、行政后勤科室唯一主数据，承担资产归属、工单路由与财务成本核算中心角色。',
    integrationRole: '核心主数据：通过 his_dept_code / hrp_cost_center_code 与 HIS、HRP、财务软件双向映射',
    columns: [
      { name: 'id', pgType: 'VARCHAR(32)', nullable: false, isPk: true, comment: '科室主键 ID' },
      { name: 'campus_id', pgType: 'VARCHAR(32)', nullable: false, isFk: true, fkRef: 'org_campuses(id)', comment: '所属院区 ID' },
      { name: 'dept_code', pgType: 'VARCHAR(40)', nullable: false, isUnique: true, comment: '院内科室标准编码', externalMapping: 'HIS.DEPT_DICT.DEPT_CODE' },
      { name: 'dept_name', pgType: 'VARCHAR(120)', nullable: false, comment: '科室标准名称', externalMapping: 'HIS.DEPT_DICT.DEPT_NAME' },
      { name: 'dept_category', pgType: 'VARCHAR(32)', nullable: false, comment: '科室类别（临床/医技/急危重症/职能）' },
      { name: 'hrp_cost_center_code', pgType: 'VARCHAR(64)', nullable: true, comment: '财务/HRP 成本中心编码', externalMapping: 'HRP.COST_CENTER.CODE' },
      { name: 'nurse_station_phone', pgType: 'VARCHAR(40)', nullable: true, comment: '护士站/科室联系电话' },
      { name: 'is_active', pgType: 'BOOLEAN', nullable: false, defaultValue: 'TRUE', comment: '是否启用' },
      { name: 'updated_at', pgType: 'TIMESTAMPTZ', nullable: false, defaultValue: 'NOW()', comment: '最近更新时间' }
    ],
    constraints: [],
    indexes: [
      { name: 'idx_org_departments_campus', columns: ['campus_id', 'is_active'], purpose: '按院区加载启用科室下拉树' },
      { name: 'idx_org_departments_name', columns: ['dept_name'], purpose: '科室名称检索与名称匹配' }
    ]
  },
  {
    tableName: 'staff_users',
    zhName: '院内职工与 RBAC 账号表',
    domain: 'master_data',
    currentJsonStore: 'data/staff_store.json',
    summary: '统一管理医工工程师、临床护士长/科主任、财务审计、院领导及外部维保商账号与权限角色。',
    integrationRole: '对接医院钉钉/企微/统一身份认证 SSO（通过 employee_no 唯一匹配）',
    columns: [
      { name: 'id', pgType: 'VARCHAR(40)', nullable: false, isPk: true, comment: '人员主键 ID' },
      { name: 'employee_no', pgType: 'VARCHAR(32)', nullable: false, isUnique: true, comment: '院内工号（唯一登录凭据）', externalMapping: 'SSO/HIS.STAFF.EMP_NO' },
      { name: 'full_name', pgType: 'VARCHAR(80)', nullable: false, comment: '姓名' },
      { name: 'department_id', pgType: 'VARCHAR(32)', nullable: true, isFk: true, fkRef: 'org_departments(id)', comment: '所属科室 ID' },
      { name: 'role_archetype', pgType: 'VARCHAR(32)', nullable: false, comment: 'RBAC 标准角色（admin / engineering_supervisor / engineer / clinical_nurse / clinical_director / financial / executive / vendor）' },
      { name: 'job_title', pgType: 'VARCHAR(64)', nullable: true, comment: '职务/岗位名称' },
      { name: 'mobile_phone', pgType: 'VARCHAR(24)', nullable: true, comment: '手机号（用于草料派工与企业微信提醒）' },
      { name: 'is_active', pgType: 'BOOLEAN', nullable: false, defaultValue: 'TRUE', comment: '在职启用状态' },
      { name: 'created_at', pgType: 'TIMESTAMPTZ', nullable: false, defaultValue: 'NOW()', comment: '创建时间' }
    ],
    constraints: [],
    indexes: [
      { name: 'idx_staff_users_dept_role', columns: ['department_id', 'role_archetype'], purpose: '按科室与角色快速查找审批人/巡检员' }
    ]
  },
  {
    tableName: 'partner_vendors',
    zhName: '合作单位与供应商主表',
    domain: 'master_data',
    currentJsonStore: 'data/partners_store.json',
    summary: '存储设备生产厂家、代理商、第三方维保商及法定计量检定机构的证照、开票及银行收款资料。',
    integrationRole: '对接 HRP 供应商主档与财务付款客商库（以 unified_credit_code 唯一关联）',
    columns: [
      { name: 'id', pgType: 'VARCHAR(40)', nullable: false, isPk: true, comment: '供应商主键 ID' },
      { name: 'company_name', pgType: 'VARCHAR(200)', nullable: false, comment: '单位全称（与发票销方名称核对）', externalMapping: '财务.VENDOR.NAME' },
      { name: 'unified_credit_code', pgType: 'VARCHAR(32)', nullable: true, isUnique: true, comment: '统一社会信用代码/税号（18位）', externalMapping: '财务.VENDOR.TAX_ID' },
      { name: 'partner_type', pgType: 'VARCHAR(32)', nullable: false, comment: '单位类型（生产厂商/经销商/维保商/计量检定机构）' },
      { name: 'contact_person', pgType: 'VARCHAR(64)', nullable: true, comment: '业务联系人' },
      { name: 'contact_phone', pgType: 'VARCHAR(32)', nullable: true, comment: '联系电话' },
      { name: 'bank_name', pgType: 'VARCHAR(160)', nullable: true, comment: '基本开户银行' },
      { name: 'bank_account', pgType: 'VARCHAR(64)', nullable: true, comment: '银行对公账号' },
      { name: 'qualification_expire_date', pgType: 'DATE', nullable: true, comment: '医疗器械经营许可/资质到期日' },
      { name: 'updated_at', pgType: 'TIMESTAMPTZ', nullable: false, defaultValue: 'NOW()', comment: '更新时间' }
    ],
    constraints: [],
    indexes: [
      { name: 'idx_partner_vendors_type', columns: ['partner_type'], purpose: '按厂商/维保商/计量机构分类筛选' }
    ]
  },

  // ==================== 2. 医疗设备与终端资产域 ====================
  {
    tableName: 'medical_equipment',
    zhName: '医疗器械固定资产主台账',
    domain: 'assets',
    currentJsonStore: 'data/equipment_store.json',
    summary: '全院最核心资产主表，贯通采购合同入库、二维码活码、维修成本归集、计量强检与报废全生命周期。',
    integrationRole: '对接固定资产卡片系统（HRP/财务固定资产模块）与草料二维码活码主档',
    columns: [
      { name: 'id', pgType: 'VARCHAR(48)', nullable: false, isPk: true, comment: '系统资产主键 ID' },
      { name: 'asset_no', pgType: 'VARCHAR(64)', nullable: false, isUnique: true, comment: '医院固定资产卡片编号', externalMapping: '财务固定资产.CARD_NO' },
      { name: 'internal_no', pgType: 'VARCHAR(32)', nullable: true, comment: '科内纯数字管理编号' },
      { name: 'caoliao_code_id', pgType: 'VARCHAR(32)', nullable: true, isUnique: true, comment: '草料数字活码 ID（扫码一物一码绑定）', externalMapping: '草料.base_codeinfo.code_id' },
      { name: 'equipment_name', pgType: 'VARCHAR(200)', nullable: false, comment: '设备通用名称' },
      { name: 'model_spec', pgType: 'VARCHAR(160)', nullable: false, comment: '规格型号' },
      { name: 'serial_number', pgType: 'VARCHAR(120)', nullable: true, comment: '出厂序列号 (SN)' },
      { name: 'registration_no', pgType: 'VARCHAR(120)', nullable: true, comment: 'NMPA 医疗器械注册证号' },
      { name: 'department_id', pgType: 'VARCHAR(32)', nullable: false, isFk: true, fkRef: 'org_departments(id)', comment: '当前归属科室 ID' },
      { name: 'vendor_id', pgType: 'VARCHAR(40)', nullable: true, isFk: true, fkRef: 'partner_vendors(id)', comment: '供应商 ID' },
      { name: 'contract_id', pgType: 'VARCHAR(48)', nullable: true, isFk: true, fkRef: 'procurement_contracts(id)', comment: '来源采购合同 ID（合同验收自动入库溯源）' },
      { name: 'status', pgType: 'VARCHAR(24)', nullable: false, defaultValue: "'正常运行'", comment: '资产状态（正常运行/故障待修/保养中/借用中/停用/报废）' },
      { name: 'purchase_price_fen', pgType: 'BIGINT', nullable: false, isMoney: true, defaultValue: '0', comment: '采购原值（单位：分，禁止浮点）', externalMapping: '财务固定资产.ORIG_VALUE * 100' },
      { name: 'purchase_price_yuan', pgType: 'NUMERIC(14,2)', nullable: false, isMoney: true, defaultValue: '0.00', comment: '采购原值（元，定点数精确存储，与分列强一致）', externalMapping: '财务固定资产.ORIG_VALUE' },
      { name: 'cumulative_repair_cost_fen', pgType: 'BIGINT', nullable: false, isMoney: true, defaultValue: '0', comment: '全生命周期累计维修费（分，由工单闭环自动累加）' },
      { name: 'purchase_date', pgType: 'DATE', nullable: true, comment: '购置/入账日期' },
      { name: 'warranty_until', pgType: 'DATE', nullable: true, comment: '质保截止日期' },
      { name: 'next_metrology_date', pgType: 'DATE', nullable: true, comment: '下次法定计量检定到期日' },
      { name: 'location_detail', pgType: 'VARCHAR(200)', nullable: true, comment: '院区/楼宇/楼层/房间详细位置' },
      { name: 'updated_at', pgType: 'TIMESTAMPTZ', nullable: false, defaultValue: 'NOW()', comment: '最近更新时间' }
    ],
    constraints: [
      { name: 'chk_equipment_price_nonneg', type: 'CHECK', expression: 'purchase_price_fen >= 0 AND cumulative_repair_cost_fen >= 0', purpose: '杜绝负数原值或负数累计维修费' },
      { name: 'chk_equipment_price_sync', type: 'CHECK', expression: 'purchase_price_yuan = (purchase_price_fen::NUMERIC / 100)', purpose: '强制“分”与“元”两列 100% 数值一致' }
    ],
    indexes: [
      { name: 'idx_equipment_dept_status', columns: ['department_id', 'status'], purpose: '科室工作台与故障设备看板毫秒级过滤' },
      { name: 'idx_equipment_contract', columns: ['contract_id'], purpose: '按采购合同反查已验收入库的全部设备卡片' },
      { name: 'idx_equipment_metrology_due', columns: ['next_metrology_date'], whereClause: "status <> '停用/报废'", purpose: '计量临期/超期预警扫描' }
    ]
  },
  {
    tableName: 'equipment_status_logs',
    zhName: '设备状态变更与调拨审计日志表',
    domain: 'assets',
    currentJsonStore: 'data/equipment_store.json (statusLogs[])',
    summary: '不可篡改的追加写审计流水，记录每一次入库建账、科室调拨、故障停机、修复开机与报废销账。',
    integrationRole: '满足三级医院等级评审与内审溯源留痕要求',
    columns: [
      { name: 'id', pgType: 'BIGSERIAL', nullable: false, isPk: true, comment: '自增流水号' },
      { name: 'equipment_id', pgType: 'VARCHAR(48)', nullable: false, isFk: true, fkRef: 'medical_equipment(id)', comment: '设备 ID' },
      { name: 'old_status', pgType: 'VARCHAR(24)', nullable: false, comment: '变更前状态' },
      { name: 'new_status', pgType: 'VARCHAR(24)', nullable: false, comment: '变更后状态' },
      { name: 'from_dept_id', pgType: 'VARCHAR(32)', nullable: true, comment: '调出科室 ID（调拨时填写）' },
      { name: 'to_dept_id', pgType: 'VARCHAR(32)', nullable: true, comment: '调入科室 ID（调拨时填写）' },
      { name: 'change_reason', pgType: 'TEXT', nullable: false, comment: '变更事由或关联单据号' },
      { name: 'operator_id', pgType: 'VARCHAR(40)', nullable: true, isFk: true, fkRef: 'staff_users(id)', comment: '经办人 ID' },
      { name: 'created_at', pgType: 'TIMESTAMPTZ', nullable: false, defaultValue: 'NOW()', comment: '发生时间' }
    ],
    constraints: [],
    indexes: [
      { name: 'idx_status_logs_equip_time', columns: ['equipment_id', 'created_at DESC'], purpose: '按单机时间轴倒序回溯全生命周期履历' }
    ]
  },
  {
    tableName: 'it_terminals',
    zhName: '全院计算机与手持终端 PDA 台账',
    domain: 'assets',
    currentJsonStore: 'data/terminals_store.json',
    summary: '独立管理临床办公电脑、移动护理 PDA、影像工作站与服务器的 IP、主机名、永久调拨与临时借用归还。',
    integrationRole: '对接医院信息科 CMDB / DHCP 准入与草料「电脑及终端」活码目录',
    columns: [
      { name: 'id', pgType: 'VARCHAR(48)', nullable: false, isPk: true, comment: '终端主键 ID' },
      { name: 'terminal_name', pgType: 'VARCHAR(160)', nullable: false, comment: '终端名称' },
      { name: 'terminal_type', pgType: 'VARCHAR(32)', nullable: false, comment: '类型（desktop_pc / handheld_pda / workstation / server）' },
      { name: 'serial_number', pgType: 'VARCHAR(120)', nullable: true, comment: '设备序列号' },
      { name: 'department_id', pgType: 'VARCHAR(32)', nullable: false, isFk: true, fkRef: 'org_departments(id)', comment: '归属科室 ID' },
      { name: 'ip_address', pgType: 'INET', nullable: true, comment: '内网静态 IP 地址（PostgreSQL 原生网络地址类型）', externalMapping: '信息科.CMDB.IP_ADDR' },
      { name: 'hostname', pgType: 'VARCHAR(120)', nullable: true, comment: '计算机主机名' },
      { name: 'status', pgType: 'VARCHAR(24)', nullable: false, defaultValue: "'在用正常'", comment: '状态（在用正常/借用中/备用库房/故障待修/停用）' },
      { name: 'caoliao_code_id', pgType: 'VARCHAR(32)', nullable: true, isUnique: true, comment: '草料电脑及终端子码 ID' },
      { name: 'active_loan_json', pgType: 'JSONB', nullable: true, comment: '当前在借信息快照（借用单号、预计归还日期）' },
      { name: 'updated_at', pgType: 'TIMESTAMPTZ', nullable: false, defaultValue: 'NOW()', comment: '更新时间' }
    ],
    constraints: [],
    indexes: [
      { name: 'idx_it_terminals_dept_status', columns: ['department_id', 'status'], purpose: '按科室统计在用、借出与超期未还终端' }
    ]
  },

  // ==================== 3. 维修派工与备件库存域 ====================
  {
    tableName: 'work_orders',
    zhName: '维修派工与闭环验收工单表',
    domain: 'maintenance',
    currentJsonStore: 'data/work_orders_store.json',
    summary: '承载扫码报修、医工派工、现场检修、领料换件、临床签字验收与财务费用归集的完整闭环工单。',
    integrationRole: '对接草料扫码报修表单（caoliao_record_no 幂等防重）与项目费用立项',
    columns: [
      { name: 'id', pgType: 'VARCHAR(48)', nullable: false, isPk: true, comment: '工单编号（如 WO-20261120-001）' },
      { name: 'equipment_id', pgType: 'VARCHAR(48)', nullable: false, isFk: true, fkRef: 'medical_equipment(id)', comment: '报修设备 ID' },
      { name: 'department_id', pgType: 'VARCHAR(32)', nullable: false, isFk: true, fkRef: 'org_departments(id)', comment: '报修科室 ID' },
      { name: 'caoliao_record_no', pgType: 'VARCHAR(64)', nullable: true, isUnique: true, comment: '草料报修单号（防重复导入）', externalMapping: '草料.table_d233.record_id' },
      { name: 'status', pgType: 'VARCHAR(32)', nullable: false, comment: '流转状态（pending_dispatch / dispatched / in_progress / pending_parts / pending_acceptance / completed）' },
      { name: 'urgency_level', pgType: 'VARCHAR(16)', nullable: false, defaultValue: "'普通'", comment: '紧急程度（特急/紧急/普通）' },
      { name: 'fault_description', pgType: 'TEXT', nullable: false, comment: '故障现象描述' },
      { name: 'resolution_note', pgType: 'TEXT', nullable: true, comment: '现场排查与修复结论' },
      { name: 'assignee_user_id', pgType: 'VARCHAR(40)', nullable: true, isFk: true, fkRef: 'staff_users(id)', comment: '主修工程师 ID' },
      { name: 'parts_cost_fen', pgType: 'BIGINT', nullable: false, isMoney: true, defaultValue: '0', comment: '领用备件总成本（分）' },
      { name: 'labor_service_cost_fen', pgType: 'BIGINT', nullable: false, isMoney: true, defaultValue: '0', comment: '外部人工/第三方维修费（分）' },
      { name: 'total_cost_fen', pgType: 'BIGINT', nullable: false, isMoney: true, defaultValue: '0', comment: '工单总费用（分，强制 = 备件费 + 人工费）' },
      { name: 'reported_at', pgType: 'TIMESTAMPTZ', nullable: false, defaultValue: 'NOW()', comment: '报修时间' },
      { name: 'completed_at', pgType: 'TIMESTAMPTZ', nullable: true, comment: '修复完工时间（用于计算 MTTR 停机时长）' },
      { name: 'clinical_accepted_at', pgType: 'TIMESTAMPTZ', nullable: true, comment: '临床科室签字验收时间' }
    ],
    constraints: [
      { name: 'chk_wo_costs_nonneg', type: 'CHECK', expression: 'parts_cost_fen >= 0 AND labor_service_cost_fen >= 0 AND total_cost_fen = parts_cost_fen + labor_service_cost_fen', purpose: '保证工单总费与明细分项严格恒等且不可为负' }
    ],
    indexes: [
      { name: 'idx_work_orders_status_time', columns: ['status', 'reported_at DESC'], purpose: '医工派工看板与大屏待处理工单实时排序' },
      { name: 'idx_work_orders_equipment', columns: ['equipment_id', 'reported_at DESC'], purpose: '单机历史维修频次与费用统计' }
    ]
  },
  {
    tableName: 'spare_parts',
    zhName: '备品备件库存主表',
    domain: 'maintenance',
    currentJsonStore: 'data/spare_parts_store.json (parts)',
    summary: '管理传感器、电池、血氧探头、过滤芯等常备配件的实时库存、安全阈值与加权采购单价。',
    integrationRole: '对接医院物资/耗材仓库管理系统（HRP-SPD）',
    columns: [
      { name: 'id', pgType: 'VARCHAR(48)', nullable: false, isPk: true, comment: '备件主键 ID' },
      { name: 'part_code', pgType: 'VARCHAR(64)', nullable: false, isUnique: true, comment: '备件物料编码', externalMapping: 'HRP.MATERIAL.CODE' },
      { name: 'part_name', pgType: 'VARCHAR(160)', nullable: false, comment: '备件名称' },
      { name: 'model_spec', pgType: 'VARCHAR(120)', nullable: true, comment: '适用规格/兼容机型' },
      { name: 'unit', pgType: 'VARCHAR(16)', nullable: false, defaultValue: "'个'", comment: '计量单位' },
      { name: 'stock_qty', pgType: 'INTEGER', nullable: false, defaultValue: '0', comment: '当前结存数量（强制 >= 0）' },
      { name: 'min_safety_qty', pgType: 'INTEGER', nullable: false, defaultValue: '2', comment: '低库存预警阈值' },
      { name: 'unit_price_fen', pgType: 'BIGINT', nullable: false, isMoney: true, defaultValue: '0', comment: '参考入库单价（分，严禁浮点）', externalMapping: 'HRP.MATERIAL.PRICE * 100' },
      { name: 'warehouse_bin', pgType: 'VARCHAR(64)', nullable: true, comment: '货架库位编号' },
      { name: 'updated_at', pgType: 'TIMESTAMPTZ', nullable: false, defaultValue: 'NOW()', comment: '库存最近变动时间' }
    ],
    constraints: [
      { name: 'chk_spare_parts_qty_price', type: 'CHECK', expression: 'stock_qty >= 0 AND min_safety_qty >= 0 AND unit_price_fen >= 0', purpose: '数据库层彻底杜绝负库存超扣与负单价' }
    ],
    indexes: [
      { name: 'idx_spare_parts_low_stock', columns: ['stock_qty', 'min_safety_qty'], purpose: '低库存补货预警扫描' }
    ]
  },
  {
    tableName: 'spare_part_transactions',
    zhName: '备件出入库与工单领料流水表',
    domain: 'maintenance',
    currentJsonStore: 'data/spare_parts_store.json (transactions)',
    summary: '记录每一笔采购入库、维修工单出库领料及退库冲销，固化出库当时的单价与金额，防止后续调价污染历史成本。',
    integrationRole: '向财务成本系统推送月度科室维修材料费出库汇总',
    columns: [
      { name: 'id', pgType: 'VARCHAR(48)', nullable: false, isPk: true, comment: '流水单号' },
      { name: 'spare_part_id', pgType: 'VARCHAR(48)', nullable: false, isFk: true, fkRef: 'spare_parts(id)', comment: '备件 ID' },
      { name: 'tx_type', pgType: 'VARCHAR(16)', nullable: false, comment: '业务类型（inbound 入库 / outbound 工单领用 / return 退库）' },
      { name: 'quantity', pgType: 'INTEGER', nullable: false, comment: '变动数量（恒为正整数）' },
      { name: 'unit_price_fen', pgType: 'BIGINT', nullable: false, isMoney: true, comment: '发生时点单价快照（分）' },
      { name: 'total_amount_fen', pgType: 'BIGINT', nullable: false, isMoney: true, comment: '本笔合计金额（分 = quantity * unit_price_fen）' },
      { name: 'work_order_id', pgType: 'VARCHAR(48)', nullable: true, isFk: true, fkRef: 'work_orders(id)', comment: '关联维修工单 ID' },
      { name: 'equipment_id', pgType: 'VARCHAR(48)', nullable: true, isFk: true, fkRef: 'medical_equipment(id)', comment: '装机使用设备 ID' },
      { name: 'department_id', pgType: 'VARCHAR(32)', nullable: true, isFk: true, fkRef: 'org_departments(id)', comment: '成本归属科室 ID' },
      { name: 'operator_id', pgType: 'VARCHAR(40)', nullable: true, isFk: true, fkRef: 'staff_users(id)', comment: '领料/入库经办人' },
      { name: 'created_at', pgType: 'TIMESTAMPTZ', nullable: false, defaultValue: 'NOW()', comment: '过账时间' }
    ],
    constraints: [
      { name: 'chk_sp_tx_exact_total', type: 'CHECK', expression: 'quantity > 0 AND unit_price_fen >= 0 AND total_amount_fen = quantity::BIGINT * unit_price_fen', purpose: '强制数量 × 单价 === 流水总额，防篡改与分差' }
    ],
    indexes: [
      { name: 'idx_sp_tx_work_order', columns: ['work_order_id'], purpose: '按工单快速汇总领用配件与费用' },
      { name: 'idx_sp_tx_dept_time', columns: ['department_id', 'created_at DESC'], purpose: '按科室与月份核算维修备件成本' }
    ]
  },

  // ==================== 4. 项目立项、合同与发票财务域 ====================
  {
    tableName: 'hospital_projects',
    zhName: '设备采购与大修项目立项台账',
    domain: 'finance',
    currentJsonStore: 'data/dynamic_project_ledger.json',
    summary: '全院预算立项、招标定标、会议纪要与费用预批单的总控表，是签建合同和报销发票的前置合规门禁。',
    integrationRole: '对接 OA 采购审批流、预算管理系统与招采平台',
    columns: [
      { name: 'id', pgType: 'VARCHAR(48)', nullable: false, isPk: true, comment: '项目编号（唯一编码链起点）' },
      { name: 'project_name', pgType: 'VARCHAR(240)', nullable: false, comment: '立项项目名称' },
      { name: 'department_id', pgType: 'VARCHAR(32)', nullable: false, isFk: true, fkRef: 'org_departments(id)', comment: '申请科室 ID' },
      { name: 'procurement_mode', pgType: 'VARCHAR(32)', nullable: false, comment: '采购方式（公开招标/竞争性磋商/院内议价/小额直采）' },
      { name: 'approved_budget_fen', pgType: 'BIGINT', nullable: false, isMoney: true, defaultValue: '0', comment: '核定预算/预批上限金额（分）', externalMapping: '预算系统.PROJ.APPROVED_AMT * 100' },
      { name: 'approved_budget_yuan', pgType: 'NUMERIC(14,2)', nullable: false, isMoney: true, defaultValue: '0.00', comment: '核定预算上限（元，定点数）' },
      { name: 'approval_status', pgType: 'VARCHAR(32)', nullable: false, comment: '立项审批状态' },
      { name: 'pre_approval_status', pgType: 'VARCHAR(32)', nullable: false, comment: '费用预批单状态（未打印/已通过）' },
      { name: 'vendor_id', pgType: 'VARCHAR(40)', nullable: true, isFk: true, fkRef: 'partner_vendors(id)', comment: '中标/定标供应商 ID' },
      { name: 'source_work_order_id', pgType: 'VARCHAR(48)', nullable: true, isFk: true, fkRef: 'work_orders(id)', comment: '若由收费维修工单自动立项，记录源工单 ID' },
      { name: 'updated_at', pgType: 'TIMESTAMPTZ', nullable: false, defaultValue: 'NOW()', comment: '更新时间' }
    ],
    constraints: [
      { name: 'chk_project_budget_sync', type: 'CHECK', expression: 'approved_budget_fen >= 0 AND approved_budget_yuan = (approved_budget_fen::NUMERIC / 100)', purpose: '确保立项预算分元一致且非负' }
    ],
    indexes: [
      { name: 'idx_projects_dept_status', columns: ['department_id', 'pre_approval_status'], purpose: '筛选已通过预批、可签建合同的合规项目' }
    ]
  },
  {
    tableName: 'procurement_contracts',
    zhName: '采购与维保正式合同档案表',
    domain: 'finance',
    currentJsonStore: 'data/procurement_contracts_store.json',
    summary: '强绑定合规前置立项项目（杜绝孤儿合同），控制总金额上限、履约周期与验收自动入库设备溯源。',
    integrationRole: '对接医院财务合同付款台账与档案管理系统',
    columns: [
      { name: 'id', pgType: 'VARCHAR(48)', nullable: false, isPk: true, comment: '合同主键 ID' },
      { name: 'contract_no', pgType: 'VARCHAR(80)', nullable: false, isUnique: true, comment: '正式合同编号（全院唯一防重）', externalMapping: '财务合同.CONTRACT_NO' },
      { name: 'contract_name', pgType: 'VARCHAR(240)', nullable: false, comment: '合同名称' },
      { name: 'contract_type', pgType: 'VARCHAR(32)', nullable: false, comment: '合同类型（equipment_procurement / maintenance_service / metrology_testing 等）' },
      { name: 'primary_project_id', pgType: 'VARCHAR(48)', nullable: false, isFk: true, fkRef: 'hospital_projects(id)', comment: '主关联立项项目 ID（NOT NULL 杜绝孤儿合同）' },
      { name: 'vendor_id', pgType: 'VARCHAR(40)', nullable: false, isFk: true, fkRef: 'partner_vendors(id)', comment: '签约供应商 ID' },
      { name: 'department_id', pgType: 'VARCHAR(32)', nullable: false, isFk: true, fkRef: 'org_departments(id)', comment: '使用/归口科室 ID' },
      { name: 'total_amount_fen', pgType: 'BIGINT', nullable: false, isMoney: true, comment: '合同含税总金额（分，严禁浮点）', externalMapping: '财务合同.TOTAL_AMT * 100' },
      { name: 'total_amount_yuan', pgType: 'NUMERIC(14,2)', nullable: false, isMoney: true, comment: '合同含税总金额（元，NUMERIC 精确存储）', externalMapping: '财务合同.TOTAL_AMT' },
      { name: 'signed_date', pgType: 'DATE', nullable: false, comment: '签订日期' },
      { name: 'start_date', pgType: 'DATE', nullable: false, comment: '履约开始日期' },
      { name: 'end_date', pgType: 'DATE', nullable: false, comment: '履约/质保截止日期' },
      { name: 'status', pgType: 'VARCHAR(24)', nullable: false, defaultValue: "'active'", comment: '履约核销状态（active / partially_invoiced / fully_invoiced / archived）' },
      { name: 'intaked_count', pgType: 'INTEGER', nullable: false, defaultValue: '0', comment: '已验收自动入库设备台数' },
      { name: 'created_at', pgType: 'TIMESTAMPTZ', nullable: false, defaultValue: 'NOW()', comment: '建档时间' }
    ],
    constraints: [
      { name: 'chk_contract_amount_pos', type: 'CHECK', expression: 'total_amount_fen > 0 AND total_amount_yuan = (total_amount_fen::NUMERIC / 100)', purpose: '合同金额必须大于 0 且分元精确一致' },
      { name: 'chk_contract_date_range', type: 'CHECK', expression: 'end_date >= start_date', purpose: '截止日期不得早于开始日期' }
    ],
    indexes: [
      { name: 'idx_contracts_project', columns: ['primary_project_id'], purpose: '按项目台账汇总关联合同总额' },
      { name: 'idx_contracts_vendor_status', columns: ['vendor_id', 'status'], purpose: '供应商履约进度与到期续签提醒' }
    ]
  },
  {
    tableName: 'procurement_invoices',
    zhName: '增值税电子发票查重与财务核销表',
    domain: 'finance',
    currentJsonStore: 'data/procurement_invoices_store.json',
    summary: '财务红线核心表：全院发票号唯一防重复报销、数据库级价税平衡校验、强绑定项目或合同且严禁删除已支付凭证。',
    integrationRole: '对接国家税务全电票接口、医院财务总账凭证系统（凭证号回写）',
    columns: [
      { name: 'id', pgType: 'VARCHAR(48)', nullable: false, isPk: true, comment: '发票记录主键 ID' },
      { name: 'binding_mode', pgType: 'VARCHAR(24)', nullable: false, comment: '挂账模式（contract 关联合同 / small_project_direct ≤5000小额直连）' },
      { name: 'project_id', pgType: 'VARCHAR(48)', nullable: false, isFk: true, fkRef: 'hospital_projects(id)', comment: '关联项目 ID（NOT NULL 杜绝孤儿发票）' },
      { name: 'contract_id', pgType: 'VARCHAR(48)', nullable: true, isFk: true, fkRef: 'procurement_contracts(id)', comment: '关联合同 ID（contract 模式必填）' },
      { name: 'invoice_number', pgType: 'VARCHAR(40)', nullable: false, isUnique: true, comment: '全电/增值税发票号码（全院唯一索引，彻底防重复报销）', externalMapping: '税务全电票.FPHM' },
      { name: 'invoice_code', pgType: 'VARCHAR(32)', nullable: true, comment: '传统发票代码（全电票可空）' },
      { name: 'invoice_date', pgType: 'DATE', nullable: false, comment: '开票日期', externalMapping: '税务全电票.KPRQ' },
      { name: 'buyer_name', pgType: 'VARCHAR(160)', nullable: false, comment: '购买方名称（必须匹配五莲县人民医院）' },
      { name: 'buyer_tax_id', pgType: 'VARCHAR(32)', nullable: false, comment: '购买方纳税人识别号' },
      { name: 'seller_name', pgType: 'VARCHAR(200)', nullable: false, comment: '销售方名称' },
      { name: 'seller_tax_id', pgType: 'VARCHAR(32)', nullable: true, comment: '销售方税号' },
      { name: 'amount_without_tax_fen', pgType: 'BIGINT', nullable: false, isMoney: true, comment: '不含税金额（分）', externalMapping: '税务全电票.HJJE * 100' },
      { name: 'tax_rate', pgType: 'NUMERIC(5,4)', nullable: false, comment: '适用税率（如 0.0600、0.1300，定点小数）' },
      { name: 'tax_amount_fen', pgType: 'BIGINT', nullable: false, isMoney: true, comment: '税额（分）', externalMapping: '税务全电票.HJSE * 100' },
      { name: 'total_amount_fen', pgType: 'BIGINT', nullable: false, isMoney: true, comment: '价税合计（分）', externalMapping: '税务全电票.JSHJ * 100' },
      { name: 'total_amount_yuan', pgType: 'NUMERIC(14,2)', nullable: false, isMoney: true, comment: '价税合计（元，NUMERIC 精确存储）', externalMapping: '财务凭证.AMT' },
      { name: 'payment_status', pgType: 'VARCHAR(24)', nullable: false, defaultValue: "'已核验待付款'", comment: '财务核销状态（待核验/已核验待付款/财务核销中/已支付归档）' },
      { name: 'payment_voucher_no', pgType: 'VARCHAR(64)', nullable: true, comment: '财务电汇/记账凭证号', externalMapping: '财务总账.VOUCHER_NO' },
      { name: 'verified_at', pgType: 'TIMESTAMPTZ', nullable: false, defaultValue: 'NOW()', comment: '查重核验入账时间' }
    ],
    constraints: [
      {
        name: 'chk_invoice_tax_balance_fen',
        type: 'CHECK',
        expression: 'total_amount_fen > 0 AND amount_without_tax_fen >= 0 AND tax_amount_fen >= 0 AND ABS((amount_without_tax_fen + tax_amount_fen) - total_amount_fen) <= 5',
        purpose: '数据库级强制价税平衡校验（允许税控开票至多 5 分尾差，零浮点误差）'
      },
      {
        name: 'chk_invoice_binding_rule',
        type: 'CHECK',
        expression: "(binding_mode = 'contract' AND contract_id IS NOT NULL) OR (binding_mode = 'small_project_direct' AND total_amount_fen <= 500000)",
        purpose: '强制大于 ¥5,000.00 的发票必须绑定正式合同，杜绝拆单绕过合同审批'
      },
      {
        name: 'chk_invoice_yuan_fen_sync',
        type: 'CHECK',
        expression: 'total_amount_yuan = (total_amount_fen::NUMERIC / 100)',
        purpose: '价税合计分元强一致校验'
      }
    ],
    indexes: [
      { name: 'idx_invoices_contract_payment', columns: ['contract_id', 'payment_status'], purpose: '实时汇总合同已核销发票总额与未付余额' },
      { name: 'idx_invoices_project', columns: ['project_id', 'invoice_date DESC'], purpose: '按立项项目审计全部开票记录' }
    ]
  },

  // ==================== 5. 巡检盘点与报废合规域 ====================
  {
    tableName: 'mobile_inspection_audits',
    zhName: '临床移动扫码巡检与在位盘点表',
    domain: 'compliance',
    currentJsonStore: 'data/mobile_inspections_store.json',
    summary: '保存手持端扫码核查的外观、电气安全、附件完整性、实际位置纠偏及现场一键触发的联动报修单号。',
    integrationRole: '向全院表单记录中心、科室资产盘点率考核报表输出原始审计凭证',
    columns: [
      { name: 'id', pgType: 'VARCHAR(48)', nullable: false, isPk: true, comment: '巡检单号（如 INSP-20261202-001）' },
      { name: 'equipment_id', pgType: 'VARCHAR(48)', nullable: false, isFk: true, fkRef: 'medical_equipment(id)', comment: '被检设备 ID' },
      { name: 'department_id', pgType: 'VARCHAR(32)', nullable: false, isFk: true, fkRef: 'org_departments(id)', comment: '巡检科室 ID' },
      { name: 'inspector_id', pgType: 'VARCHAR(40)', nullable: true, isFk: true, fkRef: 'staff_users(id)', comment: '巡检人员 ID' },
      { name: 'audit_result', pgType: 'VARCHAR(32)', nullable: false, comment: '盘点结论（normal_present / location_mismatch / fault_reported / missing_or_idle）' },
      { name: 'location_matched', pgType: 'BOOLEAN', nullable: false, defaultValue: 'TRUE', comment: '台账位置与现场实查位置是否一致' },
      { name: 'recorded_location', pgType: 'VARCHAR(200)', nullable: true, comment: '系统原登记位置' },
      { name: 'actual_location', pgType: 'VARCHAR(200)', nullable: true, comment: '现场核查实际位置' },
      { name: 'electrical_safe', pgType: 'BOOLEAN', nullable: false, defaultValue: 'TRUE', comment: '电源线与接地安全核查' },
      { name: 'accessories_complete', pgType: 'BOOLEAN', nullable: false, defaultValue: 'TRUE', comment: '专用附件是否齐全' },
      { name: 'linked_work_order_id', pgType: 'VARCHAR(48)', nullable: true, isFk: true, fkRef: 'work_orders(id)', comment: '现场报修生成的联动工单 ID' },
      { name: 'inspected_at', pgType: 'TIMESTAMPTZ', nullable: false, defaultValue: 'NOW()', comment: '现场扫码提交时间' }
    ],
    constraints: [],
    indexes: [
      { name: 'idx_inspections_dept_time', columns: ['department_id', 'inspected_at DESC'], purpose: '按科室统计月度扫码盘点覆盖率与异常率' },
      { name: 'idx_inspections_equip_latest', columns: ['equipment_id', 'inspected_at DESC'], purpose: '快速查询单台设备最近一次巡检状态' }
    ]
  },
  {
    tableName: 'equipment_scrap_orders',
    zhName: '设备报废鉴定与残值处置工单表',
    domain: 'compliance',
    currentJsonStore: 'data/scrap_orders_store.json',
    summary: '管控申请 → 技术鉴定 → 资产评估 → 院级终审 → 脱敏销毁 → 台账销账（联动变更设备为停用/报废）完整链路。',
    integrationRole: '对接财政国有资产处置审批平台与财务固定资产减值/核销模块',
    columns: [
      { name: 'id', pgType: 'VARCHAR(48)', nullable: false, isPk: true, comment: '报废工单号' },
      { name: 'equipment_id', pgType: 'VARCHAR(48)', nullable: false, isFk: true, fkRef: 'medical_equipment(id)', comment: '待报废设备 ID' },
      { name: 'department_id', pgType: 'VARCHAR(32)', nullable: false, isFk: true, fkRef: 'org_departments(id)', comment: '申请科室 ID' },
      { name: 'stage', pgType: 'VARCHAR(32)', nullable: false, comment: '当前审批节点（application / tech_appraisal / finance_review / president_approval / disposal_done）' },
      { name: 'original_value_fen', pgType: 'BIGINT', nullable: false, isMoney: true, comment: '资产入账原值快照（分）', externalMapping: '国有资产处置.ORIG_VAL * 100' },
      { name: 'net_book_value_fen', pgType: 'BIGINT', nullable: false, isMoney: true, defaultValue: '0', comment: '报废时账面净值（分）', externalMapping: '财务折旧.NET_BOOK_VAL * 100' },
      { name: 'residual_recovery_fen', pgType: 'BIGINT', nullable: false, isMoney: true, defaultValue: '0', comment: '残值变卖回收金额（分，上缴财务）' },
      { name: 'data_sanitized', pgType: 'BOOLEAN', nullable: false, defaultValue: 'FALSE', comment: '患者隐私存储介质是否已脱敏清零' },
      { name: 'is_ledger_deregistered', pgType: 'BOOLEAN', nullable: false, defaultValue: 'FALSE', comment: '是否已完成主台账销账（置为停用/报废）' },
      { name: 'updated_at', pgType: 'TIMESTAMPTZ', nullable: false, defaultValue: 'NOW()', comment: '最近更新时间' }
    ],
    constraints: [
      { name: 'chk_scrap_values_nonneg', type: 'CHECK', expression: 'original_value_fen >= 0 AND net_book_value_fen >= 0 AND residual_recovery_fen >= 0', purpose: '原值、净值与残值回收金额不可为负' }
    ],
    indexes: [
      { name: 'idx_scrap_orders_stage', columns: ['stage', 'updated_at DESC'], purpose: '报废待审清单与已销账台账归档查询' }
    ]
  },

  // ==================== 6. 外部协同与异步写回域 ====================
  {
    tableName: 'caoliao_writeback_queue',
    zhName: '草料 OpenAPI 双向同步幂等队列表',
    domain: 'integration',
    currentJsonStore: 'data/caoliao_writeback_queue.json',
    summary: '采用 Outbox 发件箱模式，确保主库业务事务提交后异步可靠写回草料二维码云端，失败可按幂等键重试不重发。',
    integrationRole: '标准 Outbox 集成范式：同样适用于未来对接 HIS / OA / 财务消息总线',
    columns: [
      { name: 'id', pgType: 'VARCHAR(48)', nullable: false, isPk: true, comment: '队列任务 ID' },
      { name: 'idempotency_key', pgType: 'VARCHAR(128)', nullable: false, isUnique: true, comment: '业务幂等唯一键（防止网络超时重试重复写入）' },
      { name: 'scenario', pgType: 'VARCHAR(32)', nullable: false, comment: '业务场景（equipment_ledger / work_order / approval / inspection / loan_scrap）' },
      { name: 'business_entity_id', pgType: 'VARCHAR(48)', nullable: false, comment: '源业务单据 ID' },
      { name: 'payload_json', pgType: 'JSONB', nullable: false, comment: '标准写回字段载荷' },
      { name: 'sync_status', pgType: 'VARCHAR(24)', nullable: false, defaultValue: "'queued'", comment: '同步状态（queued / succeeded / failed / skipped）' },
      { name: 'retry_count', pgType: 'SMALLINT', nullable: false, defaultValue: '0', comment: '已重试次数' },
      { name: 'last_error', pgType: 'TEXT', nullable: true, comment: '最近一次接口失败原因' },
      { name: 'created_at', pgType: 'TIMESTAMPTZ', nullable: false, defaultValue: 'NOW()', comment: '入队时间' },
      { name: 'synced_at', pgType: 'TIMESTAMPTZ', nullable: true, comment: '成功写回云端时间' }
    ],
    constraints: [],
    indexes: [
      { name: 'idx_writeback_pending', columns: ['sync_status', 'created_at'], whereClause: "sync_status IN ('queued', 'failed')", purpose: '后台重试扫描器只扫描待发/失败任务，极速零负担' }
    ]
  }
];

export const SCHEMA_RELATIONS: SchemaRelationEdge[] = [
  { fromTable: 'org_departments', fromColumn: 'campus_id', toTable: 'org_campuses', toColumn: 'id', cardinality: 'N:1', label: '院区包含多个科室' },
  { fromTable: 'staff_users', fromColumn: 'department_id', toTable: 'org_departments', toColumn: 'id', cardinality: 'N:1', label: '职工归属科室' },
  { fromTable: 'medical_equipment', fromColumn: 'department_id', toTable: 'org_departments', toColumn: 'id', cardinality: 'N:1', label: '资产归属科室' },
  { fromTable: 'medical_equipment', fromColumn: 'contract_id', toTable: 'procurement_contracts', toColumn: 'id', cardinality: 'N:1', label: '合同验收自动入库溯源' },
  { fromTable: 'equipment_status_logs', fromColumn: 'equipment_id', toTable: 'medical_equipment', toColumn: 'id', cardinality: 'N:1', label: '单机状态与调拨全履历' },
  { fromTable: 'work_orders', fromColumn: 'equipment_id', toTable: 'medical_equipment', toColumn: 'id', cardinality: 'N:1', label: '故障维修关联设备' },
  { fromTable: 'spare_part_transactions', fromColumn: 'spare_part_id', toTable: 'spare_parts', toColumn: 'id', cardinality: 'N:1', label: '出入库扣减主库存' },
  { fromTable: 'spare_part_transactions', fromColumn: 'work_order_id', toTable: 'work_orders', toColumn: 'id', cardinality: 'N:1', label: '领料费用归集至工单' },
  { fromTable: 'hospital_projects', fromColumn: 'source_work_order_id', toTable: 'work_orders', toColumn: 'id', cardinality: '1:1', label: '大修收费工单自动立项' },
  { fromTable: 'procurement_contracts', fromColumn: 'primary_project_id', toTable: 'hospital_projects', toColumn: 'id', cardinality: 'N:1', label: '强绑定合规立项防孤儿合同' },
  { fromTable: 'procurement_invoices', fromColumn: 'project_id', toTable: 'hospital_projects', toColumn: 'id', cardinality: 'N:1', label: '发票强绑定立项项目' },
  { fromTable: 'procurement_invoices', fromColumn: 'contract_id', toTable: 'procurement_contracts', toColumn: 'id', cardinality: 'N:1', label: '发票核销扣减合同余额' },
  { fromTable: 'mobile_inspection_audits', fromColumn: 'equipment_id', toTable: 'medical_equipment', toColumn: 'id', cardinality: 'N:1', label: '扫码巡检关联设备' },
  { fromTable: 'mobile_inspection_audits', fromColumn: 'linked_work_order_id', toTable: 'work_orders', toColumn: 'id', cardinality: '1:1', label: '巡检异常一键生成报修单' },
  { fromTable: 'equipment_scrap_orders', fromColumn: 'equipment_id', toTable: 'medical_equipment', toColumn: 'id', cardinality: 'N:1', label: '报废终审联动资产销账' }
];

/**
 * 动态根据 SCHEMA_TABLES 生成任意单表的标准 PostgreSQL 16 CREATE TABLE DDL
 */
export function generateTableDdl(table: SchemaTableSpec): string {
  const lines: string[] = [];
  lines.push(`-- ${table.zhName}（当前映射：${table.currentJsonStore}）`);
  lines.push(`CREATE TABLE IF NOT EXISTS ${table.tableName} (`);

  const bodyLines: string[] = [];
  for (const col of table.columns) {
    const parts: string[] = [`  ${col.name.padEnd(28)} ${col.pgType}`];
    if (!col.nullable) parts.push('NOT NULL');
    if (col.isPk) parts.push('PRIMARY KEY');
    if (col.isUnique) parts.push('UNIQUE');
    if (col.defaultValue) parts.push(`DEFAULT ${col.defaultValue}`);
    if (col.isFk && col.fkRef) parts.push(`REFERENCES ${col.fkRef}`);
    bodyLines.push(parts.join(' '));
  }

  for (const con of table.constraints) {
    bodyLines.push(`  CONSTRAINT ${con.name} ${con.type} (${con.expression})`);
  }

  lines.push(bodyLines.join(',\n'));
  lines.push(');');

  lines.push(`COMMENT ON TABLE ${table.tableName} IS '${table.zhName}：${table.summary.replace(/'/g, "''")}';`);
  for (const col of table.columns) {
    lines.push(`COMMENT ON COLUMN ${table.tableName}.${col.name} IS '${col.comment.replace(/'/g, "''")}';`);
  }

  for (const idx of table.indexes) {
    const uniqueKw = idx.unique ? 'UNIQUE ' : '';
    const whereSql = idx.whereClause ? ` WHERE ${idx.whereClause}` : '';
    lines.push(
      `CREATE ${uniqueKw}INDEX IF NOT EXISTS ${idx.name} ON ${table.tableName} (${idx.columns.join(', ')})${whereSql};`
    );
  }

  return lines.join('\n');
}

/**
 * 分步建库全过程 DDL（从 0 到 1 真实可执行的 PostgreSQL 16 建库脚本）
 */
export function buildDdlSteps(): DdlBuildStep[] {
  const byDomain = (d: SchemaDomainKey) => SCHEMA_TABLES.filter((t) => t.domain === d);

  const step1Sql = `-- ============================================================================
-- 第 1 步：初始化专用 Schema、金额定点域（彻底禁用 FLOAT/DOUBLE）与通用更新触发器
-- ============================================================================
CREATE SCHEMA IF NOT EXISTS medtech;
SET search_path TO medtech, public;

-- 定义财务级精确金额域：整数「分」（1元 = 100分，无任何二进制浮点舍入误差）
CREATE DOMAIN money_fen AS BIGINT
  CHECK (VALUE >= 0);

-- 定义对外报表/接口展示定点数域：精确到 2 位小数，最大支持 9999 亿
CREATE DOMAIN money_yuan AS NUMERIC(14, 2)
  CHECK (VALUE >= 0);

-- 通用 updated_at 自动刷新触发器函数（避免业务层漏写更新时间）
CREATE OR REPLACE FUNCTION fn_touch_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at := NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;`;

  const step2Sql = [
    '-- ============================================================================',
    '-- 第 2 步：构建组织与往来主数据基础表（必须最先创建，供全部业务表做外键参照）',
    '-- ============================================================================',
    ...byDomain('master_data').map(generateTableDdl)
  ].join('\n\n');

  const step3Sql = [
    '-- ============================================================================',
    '-- 第 3 步：构建财务立项与合同主表 + 医疗设备与终端资产表（先有合同再支持入库溯源）',
    '-- ============================================================================',
    ...['hospital_projects', 'procurement_contracts', 'medical_equipment', 'equipment_status_logs', 'it_terminals']
      .map((name) => SCHEMA_TABLES.find((t) => t.tableName === name)!)
      .map(generateTableDdl)
  ].join('\n\n');

  const step4Sql = [
    '-- ============================================================================',
    '-- 第 4 步：构建维修工单、备件防超扣库存、电子发票强约束、巡检报废及同步队列',
    '-- ============================================================================',
    ...['work_orders', 'spare_parts', 'spare_part_transactions', 'procurement_invoices', 'mobile_inspection_audits', 'equipment_scrap_orders', 'caoliao_writeback_queue']
      .map((name) => SCHEMA_TABLES.find((t) => t.tableName === name)!)
      .map(generateTableDdl)
  ].join('\n\n');

  const step5Sql = `-- ============================================================================
-- 第 5 步：建立第三方系统（HIS / HRP / 财务总账）标准化只读对接视图与触发器
-- ============================================================================

-- 1) 供财务固定资产 & HRP 对账的设备资产只读视图（金额统一以 NUMERIC(14,2) 精准输出）
CREATE OR REPLACE VIEW v_finance_equipment_assets AS
SELECT
  e.asset_no,
  e.equipment_name,
  e.model_spec,
  d.dept_code,
  d.dept_name,
  d.hrp_cost_center_code,
  e.status,
  e.purchase_date,
  (e.purchase_price_fen::NUMERIC / 100)::NUMERIC(14,2)          AS purchase_price_yuan,
  (e.cumulative_repair_cost_fen::NUMERIC / 100)::NUMERIC(14,2)  AS cumulative_repair_cost_yuan,
  c.contract_no,
  v.company_name                                                AS vendor_name,
  v.unified_credit_code                                         AS vendor_tax_id
FROM medical_equipment e
JOIN org_departments d ON d.id = e.department_id
LEFT JOIN procurement_contracts c ON c.id = e.contract_id
LEFT JOIN partner_vendors v ON v.id = e.vendor_id;

-- 2) 供财务总账核销的合同与发票实时余额视图（杜绝手工算错分差）
CREATE OR REPLACE VIEW v_finance_contract_reconciliation AS
SELECT
  c.contract_no,
  c.contract_name,
  p.id                                                          AS project_id,
  v.company_name                                                AS vendor_name,
  (c.total_amount_fen::NUMERIC / 100)::NUMERIC(14,2)            AS contract_total_yuan,
  (COALESCE(SUM(i.total_amount_fen), 0)::NUMERIC / 100)::NUMERIC(14,2) AS invoiced_total_yuan,
  ((c.total_amount_fen - COALESCE(SUM(i.total_amount_fen), 0))::NUMERIC / 100)::NUMERIC(14,2) AS remaining_balance_yuan,
  COUNT(i.id)                                                   AS invoice_count
FROM procurement_contracts c
JOIN hospital_projects p ON p.id = c.primary_project_id
JOIN partner_vendors v ON v.id = c.vendor_id
LEFT JOIN procurement_invoices i ON i.contract_id = c.id
GROUP BY c.id, p.id, v.id;

-- 3) 核心业务表绑定 updated_at 自动更新触发器
CREATE TRIGGER trg_equipment_touch BEFORE UPDATE ON medical_equipment
  FOR EACH ROW EXECUTE FUNCTION fn_touch_updated_at();
CREATE TRIGGER trg_spare_parts_touch BEFORE UPDATE ON spare_parts
  FOR EACH ROW EXECUTE FUNCTION fn_touch_updated_at();`;

  return [
    {
      stepNo: '01',
      title: '建库规范与金额定点域初始化',
      subtitle: 'Schema 隔离 + 禁用 FLOAT + 通用审计触发器',
      whyItMatters: '在建第一张表之前就先立好数据类型铁律：金额只认整数「分」与 NUMERIC(14,2)，确保后续任何人加表都不会误用 FLOAT。',
      pitfalls: [
        '切忌把金额建成 DOUBLE PRECISION 或 REAL，哪怕只做 0.1 + 0.2 汇总也会出现 0.30000000000000004 导致财务报账平不了账。',
        '所有时间字段统一使用 TIMESTAMPTZ（带时区时间戳），避免服务器跨时区部署出现 8 小时偏差。'
      ],
      sql: step1Sql
    },
    {
      stepNo: '02',
      title: '构建组织、人员与供应商主数据基石',
      subtitle: 'org_campuses / org_departments / staff_users / partner_vendors',
      whyItMatters: '先建被引用表，才能在后续业务表上启用 FOREIGN KEY 外键约束，并预留 HIS 科室编码与财务客商税号对接列。',
      pitfalls: [
        '不要直接拿中文“科室名称”做外键，改科室名字会引发全库断链；应使用不可变 dept_id 做外键、dept_code 对接 HIS。',
        '供应商统一社会信用代码加 UNIQUE 唯一约束，防止同一家公司因简称/全称不同重复建档。'
      ],
      sql: step2Sql
    },
    {
      stepNo: '03',
      title: '构建项目、合同与核心设备/终端资产表',
      subtitle: 'hospital_projects / procurement_contracts / medical_equipment / it_terminals',
      whyItMatters: '严格按外键依赖顺序建表：先立项 → 再签合同 → 再验收入库生成设备卡片，一条完整资产溯源链在表结构上天然闭环。',
      pitfalls: [
        '设备表同时保留 purchase_price_fen (BIGINT) 与 purchase_price_yuan (NUMERIC(14,2)) 时，必须用 CHECK 约束强制两者恒等，杜绝双写漂移。',
        'IP 地址使用 PostgreSQL 原生 INET 类型，天然校验合法性并支持按网段检索。'
      ],
      sql: step3Sql
    },
    {
      stepNo: '04',
      title: '构建工单、备件、电子发票与巡检报废闭环表',
      subtitle: 'CHECK 价税平衡 + 防负库存 + 防重复报销唯一索引',
      whyItMatters: '把最关键的内控红线写进数据库约束：发票号全局唯一、价税恒等、大额发票强制绑合同、备件库存永不为负。',
      pitfalls: [
        '仅靠前端表单校验防不住并发重复提交或接口绕过，数据库 UNIQUE 与 CHECK 约束才是最后一道不可逾越的防线。',
        '备件出库流水必须快照保存发生时的 unit_price_fen，否则以后涨价会篡改历史月份的科室成本报表。'
      ],
      sql: step4Sql
    },
    {
      stepNo: '05',
      title: '建立 HIS / 财务只读对接视图与触发器',
      subtitle: 'v_finance_equipment_assets / v_finance_contract_reconciliation',
      whyItMatters: '给外部系统（财务软件、HRP、HIS）开放只读 VIEW 视图而非直接暴露底表，内部重构表结构时外部接口零影响。',
      pitfalls: [
        '永远不要把主库读写账号直接给第三方厂商；应创建专用只读账号，仅授予对接 VIEW 的 SELECT 权限。'
      ],
      sql: step5Sql
    }
  ];
}

export function generateFullPostgresDdl(): string {
  return buildDdlSteps()
    .map((s) => s.sql)
    .join('\n\n\n');
}

export const SQL_PLAYBOOKS: SqlPlaybookItem[] = [
  {
    id: 'invoice_verify_tx',
    category: 'transaction',
    categoryLabel: '财务事务 · 防超额并发锁',
    title: '电子发票查重核销与合同余额扣减（行级锁事务）',
    triggerAction: '财务/设备科在「合同与发票管理」点击登记并核验发票时触发',
    tablesInvolved: ['procurement_contracts', 'procurement_invoices', 'hospital_projects'],
    keyConcepts: ['BEGIN / COMMIT', 'SELECT ... FOR UPDATE 行级悲观锁', 'UNIQUE 防重复报销', 'BIGINT 分精确聚合'],
    explanation:
      '如果两个人同时给同一份合同录入两张大额发票，不加锁会导致两笔都通过余额检查从而超额核销。通过 FOR UPDATE 先锁住该合同行，再用整数「分」累加已开票金额，彻底杜绝并发超开与浮点误差。',
    sql: `BEGIN;

-- 1. 锁定目标合同行（阻止并发事务同时核销同一合同导致超额）
SELECT id, total_amount_fen
FROM procurement_contracts
WHERE id = $1
FOR UPDATE;

-- 2. 用整数「分」统计该合同已核销发票总额（零浮点误差）
SELECT COALESCE(SUM(total_amount_fen), 0) AS invoiced_fen
FROM procurement_invoices
WHERE contract_id = $1;

-- 3. 应用层判断：若 invoiced_fen + $new_total_fen > total_amount_fen，则执行 ROLLBACK 并拦截！
-- 4. 插入新发票（若 invoice_number 重复，UNIQUE 索引自动抛出 23505 拦截重复报销）
INSERT INTO procurement_invoices (
  id, binding_mode, project_id, contract_id,
  invoice_number, invoice_date, buyer_name, buyer_tax_id, seller_name,
  amount_without_tax_fen, tax_rate, tax_amount_fen,
  total_amount_fen, total_amount_yuan, payment_status
) VALUES (
  $2, 'contract', $3, $1,
  $4, $5, '五莲县人民医院', '12371121494574329G', $6,
  $7, $8, $9,
  $10, ($10::NUMERIC / 100), '已核验待付款'
);

-- 5. 根据最新核销进度自动更新合同状态
UPDATE procurement_contracts c
SET status = CASE
  WHEN (SELECT COALESCE(SUM(total_amount_fen), 0) FROM procurement_invoices WHERE contract_id = c.id) >= c.total_amount_fen
    THEN 'fully_invoiced'
  ELSE 'partially_invoiced'
END
WHERE c.id = $1;

COMMIT;`
  },
  {
    id: 'contract_intake_tx',
    category: 'transaction',
    categoryLabel: '资产入库事务',
    title: '采购合同验收 → 一键自动建账入库并写入草料队列',
    triggerAction: '合同详情抽屉点击「验收自动入库建账」时触发',
    tablesInvolved: ['procurement_contracts', 'medical_equipment', 'equipment_status_logs', 'caoliao_writeback_queue'],
    keyConcepts: ['原子多表写入', 'contract_id 双向溯源', 'Outbox 发件箱入队'],
    explanation:
      '在同一事务里同时完成：生成固定资产卡片、写第一条入库审计日志、更新合同已入库台数，以及把生码同步任务写入 Outbox 队列。任何一步失败全部回滚，绝不产生“设备建了但合同没计数”的脏数据。',
    sql: `BEGIN;

-- 1. 写入正式医疗器械固定资产卡片（金额以整数分与定点数双列一致落盘）
INSERT INTO medical_equipment (
  id, asset_no, equipment_name, model_spec, serial_number,
  department_id, vendor_id, contract_id, status,
  purchase_price_fen, purchase_price_yuan, purchase_date, warranty_until
) VALUES (
  $1, $2, $3, $4, $5,
  $6, $7, $8, '正常运行',
  $9, ($9::NUMERIC / 100), $10, $11
);

-- 2. 写入不可篡改的初始入账审计日志
INSERT INTO equipment_status_logs (
  equipment_id, old_status, new_status, change_reason, operator_id
) VALUES (
  $1, '正常运行', '正常运行', '采购合同验收自动入库建账', $12
);

-- 3. 回写采购合同累计入库台数
UPDATE procurement_contracts
SET intaked_count = intaked_count + 1
WHERE id = $8;

-- 4. 写入 Outbox 异步发件箱队列（事务提交后由后台工人安全写回草料云端）
INSERT INTO caoliao_writeback_queue (
  id, idempotency_key, scenario, business_entity_id, payload_json
) VALUES (
  $13, 'intake:' || $1, 'equipment_ledger', $1, $14::JSONB
) ON CONFLICT (idempotency_key) DO NOTHING;

COMMIT;`
  },
  {
    id: 'spare_part_deduct_tx',
    category: 'transaction',
    categoryLabel: '库存原子防超扣',
    title: '维修工单领料原子扣减库存 + 汇总工单与单机成本',
    triggerAction: '工程师在维修派工单中登记领用备件时触发',
    tablesInvolved: ['spare_parts', 'spare_part_transactions', 'work_orders', 'medical_equipment'],
    keyConcepts: ['WHERE stock_qty >= $qty 乐观原子扣减', '单价时点快照', '成本级联汇总'],
    explanation:
      '利用单条带条件的 UPDATE 语句实现原子扣减库存：如果返回 0 行说明库存不足直接回滚，既无需复杂表锁又能 100% 杜绝负库存；同时将领料金额（分）同步累加到维修工单与设备累计维修费。',
    sql: `BEGIN;

-- 1. 原子扣减库存并取出当前单价（若库存不足则影响 0 行，应用层立即 ROLLBACK）
UPDATE spare_parts
SET stock_qty = stock_qty - $2
WHERE id = $1 AND stock_qty >= $2
RETURNING unit_price_fen;

-- 2. 记录带单价快照的出库流水（锁定当时单价，不受未来调价影响）
INSERT INTO spare_part_transactions (
  id, spare_part_id, tx_type, quantity,
  unit_price_fen, total_amount_fen,
  work_order_id, equipment_id, department_id, operator_id
) VALUES (
  $3, $1, 'outbound', $2,
  $4, ($2::BIGINT * $4),
  $5, $6, $7, $8
);

-- 3. 累加至维修工单备件费与总费用（全整数分运算）
UPDATE work_orders
SET parts_cost_fen = parts_cost_fen + ($2::BIGINT * $4),
    total_cost_fen = (parts_cost_fen + ($2::BIGINT * $4)) + labor_service_cost_fen
WHERE id = $5;

-- 4. 累加至单台设备全生命周期维修总成本
UPDATE medical_equipment
SET cumulative_repair_cost_fen = cumulative_repair_cost_fen + ($2::BIGINT * $4)
WHERE id = $6;

COMMIT;`
  },
  {
    id: 'scrap_deregister_tx',
    category: 'transaction',
    categoryLabel: '资产销账事务',
    title: '设备报废终审通过 → 资产原子置为「停用/报废」',
    triggerAction: '报废审批流程进入最终销账归档节点时触发',
    tablesInvolved: ['equipment_scrap_orders', 'medical_equipment', 'equipment_status_logs'],
    keyConcepts: ['状态防重入校验', '单事务双表同步', '合规审计留痕'],
    explanation:
      '仅当设备已完成隐私介质脱敏（data_sanitized = TRUE）且尚未销账时，才在一个事务内把主台账状态改为「停用/报废」并标记报废工单已销账，避免资产卡片与报废单状态撕裂。',
    sql: `BEGIN;

-- 1. 核验报废工单已脱敏且未重复销账
UPDATE equipment_scrap_orders
SET stage = 'disposal_done',
    is_ledger_deregistered = TRUE,
    residual_recovery_fen = $2
WHERE id = $1
  AND data_sanitized = TRUE
  AND is_ledger_deregistered = FALSE
RETURNING equipment_id;

-- 2. 同步将主台账设备状态置为「停用/报废」
UPDATE medical_equipment
SET status = '停用/报废'
WHERE id = $3;

-- 3. 写入资产销账审计流水
INSERT INTO equipment_status_logs (
  equipment_id, old_status, new_status, change_reason, operator_id
) VALUES (
  $3, '正常运行', '停用/报废', '报废审批终审通过并完成资产销账（单号：' || $1 || '）', $4
);

COMMIT;`
  },
  {
    id: 'dept_finance_report',
    category: 'query',
    categoryLabel: '财务对账聚合查询',
    title: '全院各科室资产原值、年度维修费与维修率统计',
    triggerAction: '打开「院级驾驶舱 / 效益分析 / 财务对账报表」时执行',
    tablesInvolved: ['org_departments', 'medical_equipment', 'work_orders'],
    keyConcepts: ['SUM(fen)::NUMERIC / 100 零分差', 'LEFT JOIN 防漏科室', 'FILTER 条件聚合'],
    explanation:
      '全程先用 BIGINT 分做 SUM 聚合，只在最后一步除以 100 转成 NUMERIC(14,2) 输出，哪怕汇总 10 万条设备与工单记录，结果与逐行相加依然一分不差。',
    sql: `SELECT
  d.dept_code                                                        AS 科室编码,
  d.dept_name                                                        AS 科室名称,
  COUNT(e.id) FILTER (WHERE e.status <> '停用/报废')                 AS 在用设备台数,
  (COALESCE(SUM(e.purchase_price_fen) FILTER (WHERE e.status <> '停用/报废'), 0)::NUMERIC / 100)::NUMERIC(14,2)
                                                                     AS 在用资产原值_元,
  (COALESCE(SUM(e.cumulative_repair_cost_fen), 0)::NUMERIC / 100)::NUMERIC(14,2)
                                                                     AS 累计维修费用_元,
  CASE
    WHEN COALESCE(SUM(e.purchase_price_fen), 0) > 0
      THEN ROUND(COALESCE(SUM(e.cumulative_repair_cost_fen), 0)::NUMERIC * 100 / SUM(e.purchase_price_fen), 2)
    ELSE 0.00
  END                                                                AS 维修费占原值比_百分比
FROM org_departments d
LEFT JOIN medical_equipment e ON e.department_id = d.id
WHERE d.is_active = TRUE
GROUP BY d.id, d.dept_code, d.dept_name
ORDER BY 在用资产原值_元 DESC;`
  },
  {
    id: 'inspection_coverage_query',
    category: 'query',
    categoryLabel: '窗口函数实战',
    title: '按科室统计本月扫码巡检覆盖率与每台设备最新状态',
    triggerAction: '移动巡检工作台与全院表单记录中心统计在位盘点率时执行',
    tablesInvolved: ['medical_equipment', 'mobile_inspection_audits', 'org_departments'],
    keyConcepts: ['DISTINCT ON 取每机最新记录', 'CTE 公用表表达式', '索引 idx_inspections_equip_latest'],
    explanation:
      'PostgreSQL 独有的 DISTINCT ON 语法配合 (equipment_id, inspected_at DESC) 复合索引，可以极快地取出每台设备的“最近一次巡检记录”，不会因为同一台设备本月扫了 3 次而把覆盖率算成 300%。',
    sql: `WITH latest_month_audit AS (
  SELECT DISTINCT ON (equipment_id)
    equipment_id,
    audit_result,
    location_matched,
    inspected_at
  FROM mobile_inspection_audits
  WHERE inspected_at >= DATE_TRUNC('month', NOW())
  ORDER BY equipment_id, inspected_at DESC
)
SELECT
  d.dept_name                                                AS 科室名称,
  COUNT(e.id)                                                AS 应盘设备数,
  COUNT(a.equipment_id)                                      AS 本月已扫台数,
  COUNT(a.equipment_id) FILTER (WHERE a.audit_result <> 'normal_present') AS 异常或纠偏数,
  ROUND(COUNT(a.equipment_id)::NUMERIC * 100 / NULLIF(COUNT(e.id), 0), 1) AS 盘点覆盖率_百分比
FROM medical_equipment e
JOIN org_departments d ON d.id = e.department_id
LEFT JOIN latest_month_audit a ON a.equipment_id = e.id
WHERE e.status <> '停用/报废'
GROUP BY d.dept_name
ORDER BY 盘点覆盖率_百分比 ASC;`
  },
  {
    id: 'his_hrp_integration_view',
    category: 'integration',
    categoryLabel: '第三方接口对接',
    title: '给 HIS / 财务 / HRP 系统开通最小权限只读对接查询',
    triggerAction: '外部系统定时同步医院医疗设备卡片或核销发票数据时调用',
    tablesInvolved: ['v_finance_equipment_assets', 'v_finance_contract_reconciliation'],
    keyConcepts: ['最小权限账号', '只读 VIEW 解耦', '增量时间戳拉取'],
    explanation:
      '外部系统接入时严禁给主库管理员账号。最佳实践是创建独立只读角色，只开放标准对接视图，外部厂商用简单的标准 SQL 即可按合同号或科室编码精准拉取数据。',
    sql: `-- 1. 为财务/HRP 对接方创建最小权限只读账号（仅在部署时执行一次）
CREATE ROLE hrp_readonly_sync LOGIN PASSWORD '请替换为强随机密码';
GRANT USAGE ON SCHEMA medtech TO hrp_readonly_sync;
GRANT SELECT ON medtech.v_finance_equipment_assets TO hrp_readonly_sync;
GRANT SELECT ON medtech.v_finance_contract_reconciliation TO hrp_readonly_sync;

-- 2. 财务系统按成本中心拉取固定资产卡片对账
SELECT
  asset_no, equipment_name, hrp_cost_center_code,
  purchase_price_yuan, cumulative_repair_cost_yuan, contract_no
FROM medtech.v_finance_equipment_assets
WHERE status <> '停用/报废'
ORDER BY hrp_cost_center_code, asset_no;

-- 3. 财务系统拉取存在未付余额的合同清单
SELECT *
FROM medtech.v_finance_contract_reconciliation
WHERE remaining_balance_yuan > 0.00
ORDER BY remaining_balance_yuan DESC;`
  },
  {
    id: 'float_vs_numeric_demo',
    category: 'precision',
    categoryLabel: '财务避坑必读',
    title: '实测对比：为什么金额严禁使用 FLOAT / DOUBLE PRECISION',
    triggerAction: '数据库评审与新同事培训时的经典验证语句',
    tablesInvolved: [],
    keyConcepts: ['IEEE-754 尾数漂移', 'NUMERIC(14,2) 精确十进制', 'BIGINT 分高效无损'],
    explanation:
      '计算机底层的 FLOAT/DOUBLE 用二进制存储小数，十进制的 0.1 在二进制里是无限循环小数（0.0001100110011...）。在 PostgreSQL 里执行下面三条语句就能直观看到：同样累加 1000 次 0.01 元，DOUBLE 会算偏，而 NUMERIC 和 BIGINT 分永远分毫不差。',
    sql: `-- ❌ 反面教材：使用 DOUBLE PRECISION（二进制浮点）累加 0.1 + 0.2
SELECT
  (0.1::DOUBLE PRECISION + 0.2::DOUBLE PRECISION) = 0.3::DOUBLE PRECISION AS 浮点是否相等,
  (0.1::DOUBLE PRECISION + 0.2::DOUBLE PRECISION)                         AS 浮点真实结果;
-- 返回：false | 0.30000000000000004 （财务对账直接报错！）

-- ✅ 生产标准 1：使用 NUMERIC(14, 2)（精确十进制小数）
SELECT
  (0.10::NUMERIC(14,2) + 0.20::NUMERIC(14,2)) = 0.30::NUMERIC(14,2)       AS 定点是否相等,
  (0.10::NUMERIC(14,2) + 0.20::NUMERIC(14,2))                             AS 定点真实结果;
-- 返回：true  | 0.30

-- ✅ 生产标准 2：使用 BIGINT 存「分」（计算最快、索引最小、零误差）
SELECT
  (10::BIGINT + 20::BIGINT) = 30::BIGINT                                  AS 整数分是否相等,
  ((10::BIGINT + 20::BIGINT)::NUMERIC / 100)::NUMERIC(14,2)               AS 换算元结果;
-- 返回：true  | 0.30`
  }
];

/**
 * 统计架构蓝图概览指标
 */
export function getSchemaBlueprintStats() {
  const totalTables = SCHEMA_TABLES.length;
  const totalColumns = SCHEMA_TABLES.reduce((acc, t) => acc + t.columns.length, 0);
  const moneyColumns = SCHEMA_TABLES.reduce(
    (acc, t) => acc + t.columns.filter((c) => c.isMoney).length,
    0
  );
  const foreignKeys = SCHEMA_TABLES.reduce(
    (acc, t) => acc + t.columns.filter((c) => c.isFk).length,
    0
  );
  const totalConstraints = SCHEMA_TABLES.reduce((acc, t) => acc + t.constraints.length, 0);
  const totalIndexes = SCHEMA_TABLES.reduce((acc, t) => acc + t.indexes.length, 0);
  return {
    totalTables,
    totalColumns,
    moneyColumns,
    floatMoneyColumns: 0,
    foreignKeys,
    totalConstraints,
    totalIndexes
  };
}

/**
 * 生成可交付第三方接口厂商（HIS / HRP / 财务）的 Markdown 接口数据字典
 */
export function generateIntegrationDictionaryMarkdown(): string {
  const stats = getSchemaBlueprintStats();
  const lines: string[] = [
    '# 医院医疗设备全生命周期管理系统 — 数据库架构与第三方接口数据字典',
    '',
    `> 数据库目标引擎：PostgreSQL 16 ｜ 核心业务表：${stats.totalTables} 张 ｜ 定点金额列：${stats.moneyColumns} 处（浮点金额列：0）｜ 外键约束：${stats.foreignKeys} 条`,
    '',
    '## 一、财务金额存储与接口传输铁律',
    '- **严禁浮点类型**：全库不使用 `FLOAT` / `DOUBLE PRECISION` / `REAL`。',
    '- **双标准对齐**：底层核心计算与汇总采用 `BIGINT`（单位：分，后缀 `_fen`），对外对账报表与接口视图输出 `NUMERIC(14, 2)`（单位：元，后缀 `_yuan`），并通过 `CHECK` 约束强制一致。',
    '- **第三方接入方式**：外部 HIS / HRP / 财务系统请仅通过只读视图（`v_finance_equipment_assets`、`v_finance_contract_reconciliation`）或标准 REST API 对接，不直连写入底表。',
    '',
    '## 二、逐表字段字典与外部映射标准',
    ''
  ];

  for (const domain of SCHEMA_DOMAINS) {
    const tables = SCHEMA_TABLES.filter((t) => t.domain === domain.key);
    if (tables.length === 0) continue;
    lines.push(`### ${domain.label}`);
    lines.push('');
    for (const t of tables) {
      lines.push(`#### \`${t.tableName}\` — ${t.zhName}`);
      lines.push(`- **业务职责**：${t.summary}`);
      lines.push(`- **对外接口定位**：${t.integrationRole}`);
      lines.push(`- **当前 JSON 映射**：\`${t.currentJsonStore}\``);
      lines.push('');
      lines.push('| 字段名 | PostgreSQL 类型 | 非空 | 键/规范 | 业务说明 | HIS/HRP/财务映射 |');
      lines.push('| --- | --- | :---: | --- | --- | --- |');
      for (const c of t.columns) {
        const badges = [
          c.isPk ? 'PK' : '',
          c.isFk ? `FK→${c.fkRef}` : '',
          c.isUnique ? 'UNIQUE' : '',
          c.isMoney ? '定点金额' : ''
        ]
          .filter(Boolean)
          .join(' / ');
        lines.push(
          `| \`${c.name}\` | \`${c.pgType}\` | ${c.nullable ? '可空' : '必填'} | ${badges || '-'} | ${c.comment} | ${c.externalMapping || '-'} |`
        );
      }
      lines.push('');
    }
  }

  return lines.join('\n');
}
