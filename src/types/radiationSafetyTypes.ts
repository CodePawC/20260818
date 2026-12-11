// ============================================================================
// 辐射安全管理中心核心数据模型
// 涵盖：职业健康档案 · 新进人员入职审批 · 个人剂量计90天按季更换 · 场所与防护用品 · 培训考核
// ============================================================================
import type { RadiationDeviceProfile } from '../types';

export type RadiationWorkerStatus =
  | 'active'             // 在岗
  | 'probation'          // 待岗/准入办理中
  | 'pregnancy_leave'    // 孕期/哺乳期调离
  | 'resigned';          // 离岗/调出

export type RadiationExamType =
  | 'pre_job'            // 岗前体检
  | 'on_job'             // 在岗定期体检（每2年）
  | 'off_job'            // 离岗体检
  | 'emergency';         // 应急/超剂量复查体检

export type RadiationExamConclusion =
  | 'qualified'          // 可从事放射工作
  | 'conditional'        // 限制条件从事
  | 'temporarily_unfit'  // 暂时不宜从事放射工作
  | 'unfit_transfer';    // 不宜从事，建议调离

export interface RadiationHealthExamRecord {
  id: string;
  examType: RadiationExamType;
  examDate: string;                // YYYY-MM-DD
  hospitalName: string;            // 职业健康检查机构
  reportNo: string;
  conclusion: RadiationExamConclusion;
  abnormalFindings?: string;       // 关键异常项（如白细胞、晶体混浊、染色体畸变等）
  nextExamDate?: string;           // 下次复查到期日
  doctorOpinion?: string;
}

export interface RadiationWorkerDoseHistoryItem {
  quarter: string;                 // 如 2026-Q3
  badgeNo: string;
  doseMsV: number;                 // 深部个人剂量当量 Hp(10) mSv
  measuredAt: string;
  agencyName?: string;
  overInvestigation?: boolean;
  investigationNote?: string;
}

export interface RadiationWorkerDossier {
  id: string;
  employeeNo: string;
  staffName: string;
  gender: '男' | '女';
  birthDate?: string;
  phone?: string;
  department: string;
  roleTitle: string;               // 放射医师 / 放射技师 / 介入护师 / 核医学技师 / 口腔医师等
  radiationCategory: string;       // X射线影像诊断 / 介入放射学 / 核医学 / 放射治疗 / 牙科放射
  primaryRoomName: string;
  hireDate: string;                // 进入放射岗位日期
  status: RadiationWorkerStatus;
  radiologyCertNo: string;         // 《放射工作人员证》编号
  radiologyCertIssueDate?: string;
  currentBadgeNo: string;          // 当前佩戴个人剂量计编号
  lastHealthExamDate: string;
  nextHealthExamDate: string;
  latestExamConclusion: RadiationExamConclusion;
  healthExams: RadiationHealthExamRecord[];
  latestQuarter: string;
  quarterDoseMsV: number;
  annualCumulativeDoseMsV: number;
  annualLimitMsV: number;          // 国家年限值 20 mSv（5年均值）/ 院内调查水平 5 mSv
  lifetimeCumulativeDoseMsV: number;
  doseHistory: RadiationWorkerDoseHistoryItem[];
  trainingCertNo?: string;         // 辐射安全与防护培训合格证号
  trainingCertValidUntil?: string; // 证书有效期
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

// ============================================================================
// 新进放射工作人员入职申请（科室申请 -> 防护办审核 -> 四项法定准入核验 -> 自动建档）
// ============================================================================

export type OnboardingAppStatus = 'pending_review' | 'approved' | 'rejected';

export interface OnboardingGateChecklist {
  preJobExamPassed: boolean;
  preJobExamDate?: string;
  preJobExamAgency?: string;
  preJobExamReportNo?: string;

  radiationTrainingPassed: boolean;
  radiationTrainingDate?: string;
  radiationTrainingCertNo?: string;

  initialDosimeterIssued: boolean;
  initialBadgeNo?: string;
  initialQuarter?: string;

  radiologyCertVerified: boolean;
  radiologyCertNo?: string;
}

export interface RadiationOnboardingApplication {
  id: string;
  applicantName: string;
  employeeNo: string;
  gender: '男' | '女';
  phone?: string;
  department: string;
  roleTitle: string;
  radiationCategory: string;
  targetRoomName: string;
  plannedStartDate: string;
  previousRadiationHistory?: string;  // 既往放射职业史说明
  submittedBy: string;
  submittedAt: string;
  status: OnboardingAppStatus;
  gateChecklist: OnboardingGateChecklist;
  reviewedBy?: string;
  reviewedAt?: string;
  reviewComment?: string;
  createdWorkerId?: string;           // 审核通过后自动生成的职业健康档案 ID
  createdDosimeterId?: string;        // 审核通过后自动生成的首期剂量计记录 ID
}

// ============================================================================
// 个人剂量计 90 天按季批量更换管理
// ============================================================================

export type DosimeterCycleStatus =
  | 'pending_issue'     // 待领取
  | 'wearing'           // 佩戴中
  | 'pending_collect'   // 待回收（已到90天周期或已发起新季换发）
  | 'sent_to_lab'       // 已送检第三方
  | 'reported'          // 已出读数报告
  | 'lost_reissued';    // 遗失/损坏补发

export interface DosimeterExchangeRecord {
  id: string;
  quarter: string;                 // 如 2026-Q4
  cycleStartDate: string;          // YYYY-MM-DD
  cycleEndDate: string;            // 默认 +90 天
  workerId: string;
  staffName: string;
  employeeNo: string;
  department: string;
  roleTitle: string;
  badgeNo: string;                 // 个人剂量计编号
  badgeType: '胸章 TLD' | '指环剂量计' | '铅衣外双剂量计';
  status: DosimeterCycleStatus;
  issuedDate?: string;
  issuedBy?: string;
  collectedDate?: string;
  sentToLabDate?: string;
  labAgency?: string;
  reportDate?: string;
  doseMsV?: number;                // 本周期深部个人剂量当量 Hp(10) (mSv)
  overInvestigation?: boolean;     // 年累计 >= 5 mSv 或单季异常 >= 1.25 mSv
  investigationNote?: string;
  reissueReason?: string;
  replacedByRecordId?: string;
  updatedAt: string;
}

// ============================================================================
// 辐射场所管理（含机房屏蔽、门机联锁、排风/警示灯、个人防护用品台账）
// ============================================================================

export interface RadiationProtectiveGearItem {
  id: string;
  roomId: string;
  roomName: string;
  department: string;
  gearName: string;                // 铅橡胶围裙 / 铅围脖 / 铅防护眼镜 / 移动铅屏风
  leadEquivalent: string;          // 如 0.5 mmPb
  quantity: number;
  purchaseDate: string;
  lastInspectDate: string;
  nextInspectDate: string;
  condition: '完好' | '轻微折痕关注' | '破损停用';
  notes?: string;
}

export interface RadiationSiteRoom {
  id: string;
  roomCode: string;
  roomName: string;
  buildingFloor: string;
  department: string;
  roomType: string;                // CT机房 / DR机房 / DSA介入导管室 / 口腔CBCT室 / 核医学室
  leadEquivalentWall: string;
  leadEquivalentDoor: string;
  leadEquivalentWindow: string;
  eiaApprovalNo: string;           // 环评/三同时验收文号
  lastShieldingTestDate: string;
  nextShieldingTestDate: string;
  shieldingAgency: string;
  shieldingConclusion: '合格' | '需整改';
  interlockCheckedDate: string;
  interlockStatus: '正常' | '异常待修';
  warningLightStatus: '正常' | '异常';
  ventilationStatus: '正常' | '异常';
  linkedDeviceNames?: string[];
  notes?: string;
}

// ============================================================================
// 辐射安全培训考核（独立管理 + 同步至全院设备培训总账）
// ============================================================================

export type RadiationTrainingCategory =
  | 'external_cert'       // 生态部/卫健委辐射安全与防护持证培训
  | 'new_worker_prejob'   // 新进放射工作人员岗前培训考核
  | 'annual_refresher'    // 年度辐射安全与防护复训
  | 'emergency_drill';    // 辐射事故应急预案演练与考核

export interface RadiationTrainingAttendee {
  id: string;
  workerId?: string;
  name: string;
  employeeNo?: string;
  department: string;
  role: string;
  theoryScore: number;
  practicalScore: number;
  passed: boolean;
  certNo?: string;
  certValidUntil?: string;
}

export interface RadiationTrainingSession {
  id: string;
  category: RadiationTrainingCategory;
  title: string;
  trainingDate: string;
  durationHours: number;
  department: string;
  location: string;
  trainerName: string;
  organizer: string;               // 发证/主办机构（如 生态环境部辐射安全培训平台 / 院放射防护办）
  summary: string;
  attendees: RadiationTrainingAttendee[];
  totalCount: number;
  passCount: number;
  passRate: number;
  syncedToHospitalTrainingId?: string;  // 已同步写入全院设备培训中心的记录 ID
  createdBy: string;
  createdAt: string;
}

export interface RadiationSafetyLicenseItem {
  id: string;
  licenseType: 'radiation_safety' | 'radiology_diagnosis';
  licenseName: string;
  licenseNo: string;
  issuingAuthority: string;
  issueDate: string;
  expiryDate: string;
  nextAnnualCheckDate: string;
  scopeSummary: string;
  status: '有效' | '临期延续' | '已过期';
  notes?: string;
}

export interface RadiationSafetySummaryMetrics {
  activeWorkerCount: number;
  totalWorkerCount: number;
  pendingOnboardingCount: number;
  activeQuarter: string;
  pendingDosimeterCount: number;     // 待领取 + 待回收 + 已送检未回填
  overdueDosimeterCount: number;     // 超90天未换发/未回收
  doseInvestigationAlertCount: number; // 年累计 >= 5 mSv
  healthExamAlertCount: number;      // 体检60天内临期或超期
  roomCount: number;
  roomAlertCount: number;            // 屏蔽检测临期/超期或联锁/警示灯异常
  protectiveGearAlertCount: number;
  trainingSessionCount: number;
  trainingCertExpiringCount: number;
  licenseAlertCount: number;
}

export type RadiationAccessScope = 'hospital' | 'department' | 'self';

export type RadiationPartnerDocType =
  | 'contract'          // 检测服务合同/协议
  | 'invoice'           // 增值税发票/结算票据
  | 'dosimetry_report'  // 个人剂量检测报告
  | 'site_test_report'  // 辐射场所/防护检测报告
  | 'qualification'     // 机构资质证书 (CMA/放射卫生技术服务机构资质)
  | 'other';            // 其他证明资料

export interface RadiationPartnerDocument {
  id: string;
  partnerId: string;
  partnerName: string;
  serviceScope: 'personal_dosimetry' | 'site_radiation_testing' | 'both';
  docType: RadiationPartnerDocType;
  title: string;
  docNo: string;
  periodLabel: string;             // 如 2026年度 / 2026-Q3 / 2026年8月
  amount?: number;                 // 合同或发票金额（元）
  issueDate: string;               // 签署/开票/报告出具日期 YYYY-MM-DD
  fileName: string;
  mimeType: string;
  fileSize: number;
  storedFileName?: string;         // 服务端安全持久化文件名（仅内部使用，前端通过 download 接口获取）
  hasAttachment?: boolean;
  notes?: string;
  uploadedBy: string;
  uploadedByRole: string;
  uploadedAt: string;
  reviewStatus: 'pending' | 'verified' | 'rejected';
  reviewNote?: string;
  reviewedBy?: string;
  reviewedAt?: string;
}

export interface RadiationSafetyOverviewPayload {
  accessScope: RadiationAccessScope;
  scopeDepartment?: string;
  summary: RadiationSafetySummaryMetrics;
  workers: RadiationWorkerDossier[];
  onboardingApplications: RadiationOnboardingApplication[];
  dosimeters: DosimeterExchangeRecord[];
  quarters: string[];
  rooms: RadiationSiteRoom[];
  protectiveGear: RadiationProtectiveGearItem[];
  trainingSessions: RadiationTrainingSession[];
  licenses: RadiationSafetyLicenseItem[];
  deviceProfiles: RadiationDeviceProfile[];
  myWorkerProfile: RadiationWorkerDossier | null;
  myDosimeters: DosimeterExchangeRecord[];
  myTrainingSessions: RadiationTrainingSession[];
  myRooms: RadiationSiteRoom[];
  myOnboardingApplications?: RadiationOnboardingApplication[];
  partnerDocuments: RadiationPartnerDocument[];
}
