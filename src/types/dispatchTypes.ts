export type PriorityLevel = 'P1_CRITICAL' | 'P2_URGENT' | 'P3_STANDARD' | 'P4_PLANNED';

export type WorkOrderType = 
  | 'emergency_breakdown'   // 紧急故障抢修
  | 'pm_maintenance'         // 预防性维护保养(PM)
  | 'inspection_abnormal'    // 移动巡检异常转工单
  | 'calibration_recheck'    // 计量校准不合格排查
  | 'accessory_cable';       // 专用附件/探头电缆受损

export type WorkOrderStatus = 
  | 'pending_dispatch'            // 待派工 (调度室待拟定)
  | 'pre_dispatched'              // 预派工/拟定工程师 (内部讨论确认中，暂未正式下发)
  | 'dispatched'                  // 已正式派工 (等待工程师接单响应)
  | 'accepted'                    // 已接单 (工程师在途赶往现场)
  | 'arrived_inspecting'          // 已到场 (现场检修与排查中)
  | 'waiting_parts'               // 待配件 (等待备件或原厂支援)
  | 'repaired_pending_acceptance' // 维修完成 (待临床科室验收)
  | 'closed'                      // 临床验收通过 (工单闭环归档)
  | 'cancelled';                  // 已撤单

export interface DispatchDiscussionNote {
  id: string;
  authorName: string;
  authorRole?: string;
  content: string;
  timestamp: string;
  proposedEngineerName?: string;
  actionType?: 'pre_dispatch' | 'discussion' | 'confirm_dispatch';
}

export type BiomedicalGroup = 
  | '急救生命支持技术组'
  | '大型放射影像技术组'
  | '临床检验与生化组'
  | '腔镜微创手术组'
  | '超声与综合诊疗组';

export type FaultCategory = 
  | 'electrical_power'    // 电源供电与高压元器件
  | 'battery_power'       // 电池老化与充电回路故障
  | 'accessory_cable'     // 导联线缆、超声探头管路破损
  | 'mechanical_wear'     // 机械传动、齿轮导轨磨损
  | 'gas_fluid_circuit'   // 气路液路泄漏、堵塞与阀门故障
  | 'optical_sensor'      // 光路探测器、激光头与传感器漂移
  | 'software_system'     // 系统崩溃、显示异常与通信总线中断
  | 'environment'         // 温控散热异常、地线不良与环境失衡
  | 'user_operation'      // 临床参数设置偏差、跌落进液等误操作
  | 'pm_calibration';     // 定期预防性保养、巡检与计量校准

export type FaultSeverityLevel = 'full_downtime' | 'degraded' | 'intermittent' | 'preventive';
export type FaultResponsibilityType =
  | 'natural_wear'
  | 'user_operation'
  | 'oem_defect'
  | 'consumable_life'
  | 'environment';

export interface FieldMeasurementTelemetry {
  groundResistanceOhm?: string;      // 保护接地阻抗 (Ω, GB 9706.1 ≤0.1Ω)
  leakageCurrentMa?: string;         // 对地漏电流 (mA, GB 9706.1 ≤0.5mA)
  performanceDeviationPct?: string;  // 输出/计量误差 (%, 如 ±1.2%)
  testInstrument?: string;           // 检测仪器名称
}

export interface WorkOrderPart {
  partNo: string;
  partName: string;
  spec: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  source: '院内备件库' | '原厂紧急调配' | '保修期内免费' | '第三方现货采购';
  partId?: string; // 关联备品备件库 ID (e.g. "SP-2026-001")
  requisitionId?: string; // 领料出库单号 (e.g. "REQ-20260906-001")
  warehouseLocation?: string; // 领料出库货位 (e.g. "医工楼主库 A-02-04")
  requisitionTime?: string; // 领料时间
  status?: 'issued' | 'returned'; // 领料状态: 已出库领用 | 已退料还库
}

export type DispatchChannel = 'internal' | 'outsourced';

export type OutsourceServiceMode =
  | 'annual_contract'      // 年度全保/技术保覆盖（免单次人工报价）
  | 'warranty_free'        // 质保期内原厂免费保修
  | 'single_paid_quote'    // 单次付费报价 · 需多科室议价会签
  | 'factory_return';      // 返厂检测/备件周转置换

export type VendorDispatchStatus =
  | 'dispatched_to_vendor' // 已下发外协服务商，待接单报价/响应
  | 'pending_quote'        // 待外协上传正式盖章报价单
  | 'negotiating'          // 院内多科室联合议价磋商中
  | 'vendor_on_site'       // 维保商工程师已获准进场作业
  | 'completed_pending_acceptance' // 外协完工待医工及临床联合验收
  | 'archived';            // 外协一案一档归档闭环

export interface OutsourcedDispatchMeta {
  dispatchChannel: DispatchChannel;
  externalVendorId?: string;
  externalPartner?: string;
  externalVendorShortName?: string;
  externalVendorType?: 'manufacturer' | 'third_party_repair' | 'maintenance_vendor' | 'custom';
  externalVendorContact?: string;
  externalVendorPhone?: string;
  externalContractNo?: string;
  outsourceServiceMode?: OutsourceServiceMode;
  outsourceReason?: string;
  estimatedOutsourceCost?: number;
  requiresVendorQuote?: boolean;
  syncToVendorPortal?: boolean;
  hasCost?: boolean;
  estimatedCost?: number;
  costTriggerStage?: 'dispatch' | 'field_operation';
  autoCreateProjectLedger?: boolean;
  caoliaoNotifyConfig?: import('./caoliaoMemberTypes').CaoliaoDispatchNotifyConfig;
}

export interface MergedCaoliaoFollowupRecord {
  recordNo: string;
  originalWorkOrderId: string;
  recordId?: string;
  codeId?: string;
  maintenanceTime: string;
  engineerName: string;
  engineerPhone?: string;
  maintenanceProject?: string;
  faultDescription: string;
  solutionDescription?: string;
  maintenanceResult?: string;
  photoUrl?: string;
  photoUrls?: string[];
  acceptanceSignature?: string;
  mergedAt: string;
  mergeMode: 'auto' | 'manual';
  mergedBy?: string;
  originalWorkOrderSnapshot?: Partial<EngineeringWorkOrder>;
}

export interface EngineeringWorkOrder {
  id: string; // e.g. "WO-20260906-001"
  equipmentId: string;
  equipmentName: string;
  equipmentModel: string;
  equipmentSn: string;
  internalNo?: string;
  category: string;
  department: string;
  location: string;
  building?: string;
  floor?: string;
  
  // 报修人与工单来源
  reporterName: string;
  reporterPhone: string;
  reportTime: string; // YYYY-MM-DD HH:mm
  priority: PriorityLevel;
  workOrderType: WorkOrderType;
  faultDescription: string;
  status: WorkOrderStatus;
  biomedicalGroup: BiomedicalGroup;
  source?: 'caoliao' | 'manual' | 'inspection' | 'pm';
  caoliaoRecordId?: number;
  caoliaoRecordNo?: string;
  caoliaoCodeId?: string;
  followupCaoliaoRecordNos?: string[];
  mergedFollowupRecords?: MergedCaoliaoFollowupRecord[];
  preMergeStateSnapshot?: {
    status: WorkOrderStatus;
    totalDowntimeHours: number;
    isSlaResponseMet: boolean;
    isSlaRepairMet: boolean;
    assignedEngineerName?: string;
    repairAction?: string;
    solutionDescription?: string;
    repairFinishedTime?: string;
    acceptanceTime?: string;
    acceptanceStaffName?: string;
    acceptanceSignature?: string;
    clinicalFeedback?: string;
  };
  solutionDescription?: string;
  photoUrl?: string;
  photoUrls?: string[];
  videoUrl?: string;

  // 预派工 / 拟定工程师内部讨论暂存信息
  proposedEngineerId?: string;
  proposedEngineerName?: string;
  proposedEngineerPhone?: string;
  preDispatcherName?: string;
  preDispatchTime?: string; // YYYY-MM-DD HH:mm
  preDispatchNotes?: string;
  internalDiscussions?: DispatchDiscussionNote[];

  // 正式派工与调度信息
  dispatcherName?: string;
  dispatchTime?: string; // YYYY-MM-DD HH:mm
  dispatchNotes?: string;
  assignedEngineerId?: string;
  assignedEngineerName?: string;
  assignedEngineerPhone?: string;

  // 外协原厂 / 第三方维保协同派工全链路字段
  dispatchChannel?: DispatchChannel;
  externalVendorId?: string;
  externalPartner?: string; // 协同厂商/原厂/第三方维保名称
  externalVendorShortName?: string;
  externalVendorType?: 'manufacturer' | 'third_party_repair' | 'maintenance_vendor' | 'custom';
  externalVendorContact?: string;
  externalVendorPhone?: string;
  externalContractNo?: string;
  outsourceServiceMode?: OutsourceServiceMode;
  outsourceReason?: string;
  estimatedOutsourceCost?: number;
  requiresVendorQuote?: boolean;
  vendorDispatchTime?: string;
  vendorStatus?: VendorDispatchStatus;
  linkedVendorOrderId?: string; // 关联外协协同单号 (EXT-...)

  // 费用判定、设备项目台账联动与审计合规门禁
  hasCost?: boolean; // 是否有费用产生
  estimatedCost?: number; // 预估费用金额 (元)
  costTriggerStage?: 'dispatch' | 'field_operation'; // 费用触发环节
  linkedProjectId?: string; // 自动生成的设备项目台账 ID
  requiredComplianceMode?: 'exempt' | 'price_comparison' | 'negotiation' | 'bidding';
  auditArchiveStatus?: 'exempt' | 'pending_audit' | 'audit_ready' | 'archived';
  auditArchivedAt?: string;
  auditArchivedBy?: string;

  // 工程师作业现场打卡与维修过程
  acceptedTime?: string; // YYYY-MM-DD HH:mm
  responseTimeMinutes?: number; // 响应耗时（报修至接单）
  arrivedTime?: string; // YYYY-MM-DD HH:mm
  transitTimeMinutes?: number; // 在途耗时（接单至到场）
  faultCategory?: FaultCategory;
  faultSubCauses?: string[]; // 工程师点选的具体故障细分原因（可多选）
  faultSeverity?: FaultSeverityLevel; // 故障停机影响等级
  faultResponsibility?: FaultResponsibilityType; // 故障责任归因
  faultAnalysis?: string; // 现场检测结论与故障点定位
  repairAction?: string; // 修复措施与工艺
  partsReplaced: WorkOrderPart[];
  electricalSafetyPassed?: boolean; // 修复后电气安全质控检测
  performanceCalibrationPassed?: boolean; // 性能计量自检
  fieldMeasurements?: FieldMeasurementTelemetry; // 现场实测电气/性能量化数据
  backupUnitProvided?: boolean; // 维修期间是否已为临床提供应急备用机
  backupUnitInfo?: string; // 备用机名称/编号说明
  engineerProgressUpdatedAt?: string; // 工程师最近一次保存过程数据时间
  repairFinishedTime?: string; // 维修完成时间
  laborHours?: number; // 实际工时
  totalRepairCost: number; // 零件 + 工时费用合计

  // 临床科室核实验收与五星服务评价
  acceptanceTime?: string;
  acceptanceStaffName?: string;
  acceptanceStaffRole?: string;
  acceptanceSignature?: string; // 电子签名手迹或存证
  ratingScore?: number; // 1-5星
  ratingTimeliness?: number; // 响应时效星级
  ratingQuality?: number; // 修复质量星级
  ratingAttitude?: number; // 沟通态度星级
  clinicalFeedback?: string; // 临床意见建议

  // 核心效能 KPI 维度
  totalDowntimeHours: number; // 累计停机小时数
  slaResponseLimitMinutes: number; // SLA 响应时限 (15 / 30 / 120 / 1440)
  slaRepairLimitHours: number; // SLA 修复时限 (2 / 4 / 24 / 48)
  isSlaResponseMet: boolean;
  isSlaRepairMet: boolean;
  isFirstTimeFix?: boolean; // 是否首次到场彻底修复
}

export interface BiomedicalEngineerProfile {
  id: string;
  employeeNo: string;
  name: string;
  group: BiomedicalGroup;
  title: string;
  phone: string;
  avatarColor: string;
  status: 'idle' | 'busy' | 'off_duty';
  currentWOCount: number; // 当前在手工单
  monthClosedCount: number; // 本月完工单
  avgMttrHours: number; // 个人平均修复耗时
  firstTimeFixRate: number; // 首次修复率 %
  avgSatisfactionScore: number; // 临床评分 (4.0 ~ 5.0)
  specialties: string[];
}

export interface MttrKpiStats {
  totalCount: number;
  pendingDispatchCount: number;
  preDispatchedCount?: number;
  inProgressCount: number;
  pendingAcceptanceCount: number;
  closedCount: number;
  avgResponseTimeMinutes: number; // 全院平均响应耗时 (分)
  slaResponseMetRate: number; // 15/30分钟响应达标率 %
  avgMttrHours: number; // 全院平均停机修复耗时 MTTR (小时)
  slaRepairMetRate: number; // MTTR 修复时效达标率 %
  firstTimeFixRate: number; // 首次修复率 %
  avgSatisfactionScore: number; // 临床综合评分
  totalRepairExpenses: number; // 零件备件总支出 (元)
  savedOutsourceCostEst: number; // 自主攻关节约外部保费 (元)
}
