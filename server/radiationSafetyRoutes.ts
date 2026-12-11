import type { Express, RequestHandler } from 'express';
import fs from 'fs';
import path from 'path';
import type { BusinessAuditEngine } from './businessAuditEngine';
import type {
  DosimeterCycleStatus,
  DosimeterExchangeRecord,
  OnboardingGateChecklist,
  RadiationAccessScope,
  RadiationExamConclusion,
  RadiationExamType,
  RadiationHealthExamRecord,
  RadiationOnboardingApplication,
  RadiationPartnerDocType,
  RadiationPartnerDocument,
  RadiationProtectiveGearItem,
  RadiationSafetyLicenseItem,
  RadiationSafetyOverviewPayload,
  RadiationSafetySummaryMetrics,
  RadiationSiteRoom,
  RadiationTrainingAttendee,
  RadiationTrainingCategory,
  RadiationTrainingSession,
  RadiationWorkerDossier,
  RadiationWorkerStatus
} from '../src/types/radiationSafetyTypes';
import type { PartnerOrganization, RadiationDeviceClass, RadiationDeviceProfile } from '../src/types';
import type { TrainingAttendeeRecord, TrainingSessionType } from '../src/types/lifecycleLoopTypes';
import { VENDOR_ACCOUNTS } from '../src/utils/vendorCollaborationData';
import {
  resolveRoleArchetype,
  type UserIdentityLike
} from '../src/utils/rbacPolicy';

export interface RadiationSafetyRoutesDeps {
  dataDir: string;
  requireRbac: (
    predicate: (user: UserIdentityLike | null) => boolean,
    actionLabel: string
  ) => RequestHandler;
  extractRequestUser: (req: any) => UserIdentityLike | null;
  audit: BusinessAuditEngine;
  onSyncTrainingToHospitalLedger?: (payload: {
    id?: string;
    sessionType: TrainingSessionType;
    title: string;
    equipmentId?: string;
    equipmentName?: string;
    department: string;
    trainingDate: string;
    durationHours: number;
    location: string;
    trainerName: string;
    trainerOrganization: string;
    courseSummary: string;
    attendees: TrainingAttendeeRecord[];
    createdBy: string;
  }) => { id: string } | null;
}

interface RadiationSafetyStoreData {
  updatedAt: string;
  workers: RadiationWorkerDossier[];
  onboardingApplications: RadiationOnboardingApplication[];
  dosimeters: DosimeterExchangeRecord[];
  rooms: RadiationSiteRoom[];
  protectiveGear: RadiationProtectiveGearItem[];
  trainingSessions: RadiationTrainingSession[];
  licenses: RadiationSafetyLicenseItem[];
  deviceProfiles?: RadiationDeviceProfile[];
  partnerDocuments?: RadiationPartnerDocument[];
}

const atomicWriteJson = (filePath: string, data: unknown) => {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf-8');
  fs.renameSync(tmp, filePath);
};

const readJsonSafe = <T,>(filePath: string, fallback: T): T => {
  try {
    if (fs.existsSync(filePath)) {
      return JSON.parse(fs.readFileSync(filePath, 'utf-8')) as T;
    }
  } catch (err) {
    console.error(`[RadiationSafety] Failed reading ${path.basename(filePath)}:`, err);
  }
  return fallback;
};

const todayStr = () => new Date().toISOString().slice(0, 10);
const nowStr = () => new Date().toISOString().slice(0, 16).replace('T', ' ');

const addDays = (dateStr: string, days: number): string => {
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return todayStr();
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
};

const addMonths = (dateStr: string, months: number): string => {
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return todayStr();
  d.setMonth(d.getMonth() + months);
  return d.toISOString().slice(0, 10);
};

const daysUntil = (dateStr?: string): number | null => {
  if (!dateStr) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(dateStr).trim());
  if (!m) return null;
  const dt = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  if (Number.isNaN(dt.getTime())) return null;
  return Math.ceil((dt.getTime() - Date.now()) / (24 * 60 * 60 * 1000));
};

const canManageRadiationOffice = (user: UserIdentityLike | null): boolean => {
  const role = resolveRoleArchetype(user);
  return role === 'admin' || role === 'engineering_supervisor' || role === 'engineer';
};

const canManagePartnerDocs = (user: UserIdentityLike | null): boolean => {
  const role = resolveRoleArchetype(user);
  return (
    role === 'admin' ||
    role === 'engineering_supervisor' ||
    role === 'engineer' ||
    role === 'financial'
  );
};

const canAccessPartnerDocs = (user: UserIdentityLike | null): boolean => {
  const role = resolveRoleArchetype(user);
  return (
    role === 'admin' ||
    role === 'engineering_supervisor' ||
    role === 'engineer' ||
    role === 'executive' ||
    role === 'financial' ||
    role === 'vendor'
  );
};

const canAccessRadiationModule = (user: UserIdentityLike | null): boolean => {
  const role = resolveRoleArchetype(user);
  return (
    role === 'admin' ||
    role === 'engineering_supervisor' ||
    role === 'engineer' ||
    role === 'clinical_director' ||
    role === 'clinical_nurse' ||
    role === 'executive' ||
    role === 'financial'
  );
};

const normalizeDeptToken = (raw?: string): string =>
  String(raw || '')
    .trim()
    .replace(/[\s()（）【】[\]·\-_/]/g, '')
    .toLowerCase();

const DEPT_ALIAS_GROUPS: string[][] = [
  ['医学影像科', '影像科', '放射科', 'ct室', 'dr室', '放射影像科'],
  ['介入导管室', '导管室', '心内科介入导管室', '心血管内科', '介入放射科', 'dsa室'],
  ['骨科', '骨科手术室', '创伤骨科', '脊柱骨科', '关节骨科'],
  ['口腔科', '口腔中心', '口腔颌面外科']
];

const matchesRadiationDept = (deptA?: string, deptB?: string): boolean => {
  const a = normalizeDeptToken(deptA);
  const b = normalizeDeptToken(deptB);
  if (!a || !b) return false;
  if (a === b || a.includes(b) || b.includes(a)) return true;
  for (const group of DEPT_ALIAS_GROUPS) {
    const tokens = group.map(normalizeDeptToken);
    const hasA = tokens.some(t => a === t || a.includes(t) || t.includes(a));
    const hasB = tokens.some(t => b === t || b.includes(t) || t.includes(b));
    if (hasA && hasB) return true;
  }
  return false;
};

const resolveRadiationAccessScope = (user: UserIdentityLike | null): RadiationAccessScope => {
  const archetype = resolveRoleArchetype(user);
  if (
    archetype === 'admin' ||
    archetype === 'engineering_supervisor' ||
    archetype === 'engineer' ||
    archetype === 'executive' ||
    archetype === 'financial'
  ) {
    return 'hospital';
  }
  if (archetype === 'clinical_director') {
    return 'department';
  }
  const roleStr = String(user?.role || '').trim();
  if (
    roleStr.includes('主任') ||
    roleStr.includes('护士长') ||
    roleStr.includes('护士总长') ||
    roleStr.includes('科室责任人') ||
    roleStr.includes('科长')
  ) {
    return 'department';
  }
  return 'self';
};

const findMatchedWorkerForUser = (
  user: UserIdentityLike | null,
  workers: RadiationWorkerDossier[]
): RadiationWorkerDossier | null => {
  if (!user) return null;
  const empNo = String(user.employeeNo || '').trim().toLowerCase();
  if (empNo) {
    const byEmp = workers.find(w => String(w.employeeNo || '').trim().toLowerCase() === empNo);
    if (byEmp) return byEmp;
  }
  const name = String(user.name || '').trim();
  if (name) {
    const byNameAndDept = workers.find(
      w => w.staffName === name && (!user.departmentName || matchesRadiationDept(w.department, user.departmentName))
    );
    if (byNameAndDept) return byNameAndDept;
  }
  return null;
};

const ALLOWED_PARTNER_DOC_TYPES: RadiationPartnerDocType[] = [
  'contract',
  'invoice',
  'dosimetry_report',
  'site_test_report',
  'qualification',
  'other'
];

const MIME_TO_SAFE_EXT: Record<string, string> = {
  'application/pdf': '.pdf',
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': '.xlsx',
  'application/vnd.ms-excel': '.xls',
  'application/msword': '.doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx'
};

const MAX_PARTNER_DOC_BYTES = 10 * 1024 * 1024; // 10 MB

const sanitizePartnerDocForClient = (doc: RadiationPartnerDocument): RadiationPartnerDocument => {
  const { storedFileName, ...rest } = doc;
  return {
    ...rest,
    hasAttachment: Boolean(storedFileName)
  };
};

const buildSeedPartnerDocuments = (): RadiationPartnerDocument[] => [
  {
    id: 'RPD-2026-001',
    partnerId: 'CAL-RAD-001',
    partnerName: '山东省职业卫生与放射防护检测中心',
    serviceScope: 'both',
    docType: 'contract',
    title: '2026年度全院放射工作人员个人剂量监测与诊疗场所防护检测服务合同',
    docNo: 'SD-RAD-2026-DOS01',
    periodLabel: '2026年度',
    amount: 68500,
    issueDate: '2026-01-08',
    fileName: '2026年度个人剂量及辐射场所检测服务合同（双签扫描版）.pdf',
    mimeType: 'application/pdf',
    fileSize: 0,
    notes: '覆盖全院个人剂量计90天按季监测及5间核心放射机房年度防护屏蔽检测。',
    uploadedBy: '周正阳（检测机构）',
    uploadedByRole: '签约服务商',
    uploadedAt: '2026-01-10 10:20',
    reviewStatus: 'verified',
    reviewNote: '合同条款、检测频次及甲级资质附件核验无误。',
    reviewedBy: '放射防护办 · 孙建国',
    reviewedAt: '2026-01-12 15:00'
  },
  {
    id: 'RPD-2026-002',
    partnerId: 'CAL-RAD-001',
    partnerName: '山东省职业卫生与放射防护检测中心',
    serviceScope: 'personal_dosimetry',
    docType: 'dosimetry_report',
    title: '2026年第三季度全院放射工作人员个人剂量监测正式报告',
    docNo: 'SD-DOS-2026Q3-0418',
    periodLabel: '2026-Q3',
    issueDate: '2026-10-14',
    fileName: '2026-Q3_五莲县人民医院个人剂量监测报告_盖章版.pdf',
    mimeType: 'application/pdf',
    fileSize: 0,
    notes: '含7名在册放射工作人员Hp(10)读数及陈志强超调查水平专项复核说明。',
    uploadedBy: '周正阳（检测机构）',
    uploadedByRole: '签约服务商',
    uploadedAt: '2026-10-14 16:30',
    reviewStatus: 'verified',
    reviewNote: '已同步回填至全院个人剂量台账。',
    reviewedBy: '放射防护办 · 孙建国',
    reviewedAt: '2026-10-15 09:15'
  },
  {
    id: 'RPD-2026-003',
    partnerId: 'CAL-RAD-001',
    partnerName: '山东省职业卫生与放射防护检测中心',
    serviceScope: 'both',
    docType: 'invoice',
    title: '2026年第三季度个人剂量与放射防护检测服务增值税专用发票',
    docNo: '26372000001892451208',
    periodLabel: '2026-Q3',
    amount: 17125,
    issueDate: '2026-10-18',
    fileName: '2026Q3_检测服务费增值税专用发票_17125元.pdf',
    mimeType: 'application/pdf',
    fileSize: 0,
    notes: '季度合同款（6%现代服务检测费），请防护办与财务科核验入账。',
    uploadedBy: '周正阳（检测机构）',
    uploadedByRole: '签约服务商',
    uploadedAt: '2026-10-18 11:05',
    reviewStatus: 'pending'
  }
];

const mapRadiationCategoryToHospitalTrainingType = (
  category: RadiationTrainingCategory
): TrainingSessionType => {
  switch (category) {
    case 'external_cert':
      return 'special_cert_assessment';
    case 'new_worker_prejob':
      return 'new_staff_onboarding';
    case 'annual_refresher':
      return 'annual_training';
    case 'emergency_drill':
      return 'emergency_drill';
    default:
      return 'special_cert_assessment';
  }
};

function buildSeedStore(): RadiationSafetyStoreData {
  const now = nowStr();

  const workers: RadiationWorkerDossier[] = [
    {
      id: 'RAD-W-001',
      employeeNo: 'WL-FS-101',
      staffName: '周明远',
      gender: '男',
      birthDate: '1986-04-12',
      phone: '13863301101',
      department: '医学影像科',
      roleTitle: '主管放射技师',
      radiationCategory: 'X射线影像诊断',
      primaryRoomName: '门诊医技楼 1F 256排CT机房',
      hireDate: '2016-07-01',
      status: 'active',
      radiologyCertNo: '鲁卫放证字〔2019〕第371121018号',
      radiologyCertIssueDate: '2019-06-15',
      currentBadgeNo: 'TLD-2026Q4-101',
      lastHealthExamDate: '2025-05-18',
      nextHealthExamDate: '2027-05-18',
      latestExamConclusion: 'qualified',
      healthExams: [
        {
          id: 'EXM-101-1',
          examType: 'on_job',
          examDate: '2025-05-18',
          hospitalName: '日照市职业病防治院',
          reportNo: 'RZ-ZYTJ-2025051801',
          conclusion: 'qualified',
          abnormalFindings: '血常规、晶状体、外周血淋巴细胞微核及染色体均未见明显异常',
          nextExamDate: '2027-05-18',
          doctorOpinion: '可继续从事放射诊疗工作'
        },
        {
          id: 'EXM-101-0',
          examType: 'on_job',
          examDate: '2023-05-12',
          hospitalName: '日照市职业病防治院',
          reportNo: 'RZ-ZYTJ-2023051209',
          conclusion: 'qualified',
          nextExamDate: '2025-05-12'
        }
      ],
      latestQuarter: '2026-Q3',
      quarterDoseMsV: 0.18,
      annualCumulativeDoseMsV: 0.56,
      annualLimitMsV: 20,
      lifetimeCumulativeDoseMsV: 4.82,
      doseHistory: [
        { quarter: '2026-Q3', badgeNo: 'TLD-2026Q3-101', doseMsV: 0.18, measuredAt: '2026-10-14', agencyName: '山东省职业卫生与放射防护检测中心' },
        { quarter: '2026-Q2', badgeNo: 'TLD-2026Q2-101', doseMsV: 0.21, measuredAt: '2026-07-12', agencyName: '山东省职业卫生与放射防护检测中心' },
        { quarter: '2026-Q1', badgeNo: 'TLD-2026Q1-101', doseMsV: 0.17, measuredAt: '2026-04-11', agencyName: '山东省职业卫生与放射防护检测中心' }
      ],
      trainingCertNo: 'HJ-FS-2024-3711018',
      trainingCertValidUntil: '2029-06-30',
      createdAt: now,
      updatedAt: now
    },
    {
      id: 'RAD-W-002',
      employeeNo: 'WL-FS-102',
      staffName: '陈志强',
      gender: '男',
      birthDate: '1982-09-25',
      phone: '13863301102',
      department: '介入导管室',
      roleTitle: '副主任介入医师',
      radiationCategory: '介入放射学',
      primaryRoomName: '外科楼 3F DSA复合介入导管室',
      hireDate: '2014-03-01',
      status: 'active',
      radiologyCertNo: '鲁卫放证字〔2018〕第371121006号',
      radiologyCertIssueDate: '2018-04-20',
      currentBadgeNo: 'TLD-2026Q4-102',
      lastHealthExamDate: '2024-12-20',
      nextHealthExamDate: '2026-12-20',
      latestExamConclusion: 'qualified',
      healthExams: [
        {
          id: 'EXM-102-1',
          examType: 'on_job',
          examDate: '2024-12-20',
          hospitalName: '日照市职业病防治院',
          reportNo: 'RZ-ZYTJ-2024122015',
          conclusion: 'qualified',
          abnormalFindings: '常规指标正常，因介入手术量较大建议规范佩戴双剂量计与铅眼镜',
          nextExamDate: '2026-12-20',
          doctorOpinion: '可从事介入放射工作，按期复查'
        }
      ],
      latestQuarter: '2026-Q3',
      quarterDoseMsV: 1.92,
      annualCumulativeDoseMsV: 5.38,
      annualLimitMsV: 20,
      lifetimeCumulativeDoseMsV: 21.64,
      doseHistory: [
        {
          quarter: '2026-Q3',
          badgeNo: 'TLD-2026Q3-102',
          doseMsV: 1.92,
          measuredAt: '2026-10-14',
          agencyName: '山东省职业卫生与放射防护检测中心',
          overInvestigation: true,
          investigationNote: '第三季度急诊冠脉PCI台次显著增加，已核查铅衣内/外双剂量计佩戴规范并安排轮换排班。'
        },
        { quarter: '2026-Q2', badgeNo: 'TLD-2026Q2-102', doseMsV: 1.84, measuredAt: '2026-07-12', agencyName: '山东省职业卫生与放射防护检测中心' },
        { quarter: '2026-Q1', badgeNo: 'TLD-2026Q1-102', doseMsV: 1.62, measuredAt: '2026-04-11', agencyName: '山东省职业卫生与放射防护检测中心' }
      ],
      trainingCertNo: 'HJ-FS-2022-3711006',
      trainingCertValidUntil: '2027-01-15',
      notes: '年累计剂量已达院内 5 mSv 调查水平，已启动防护干预与排班均衡。',
      createdAt: now,
      updatedAt: now
    },
    {
      id: 'RAD-W-003',
      employeeNo: 'WL-FS-103',
      staffName: '孙丽华',
      gender: '女',
      birthDate: '1991-11-08',
      phone: '13863301103',
      department: '介入导管室',
      roleTitle: '主管护师',
      radiationCategory: '介入放射学',
      primaryRoomName: '外科楼 3F DSA复合介入导管室',
      hireDate: '2019-08-01',
      status: 'active',
      radiologyCertNo: '鲁卫放证字〔2020〕第371121041号',
      radiologyCertIssueDate: '2020-09-10',
      currentBadgeNo: 'TLD-2026Q4-103',
      lastHealthExamDate: '2025-08-14',
      nextHealthExamDate: '2027-08-14',
      latestExamConclusion: 'qualified',
      healthExams: [
        {
          id: 'EXM-103-1',
          examType: 'on_job',
          examDate: '2025-08-14',
          hospitalName: '日照市职业病防治院',
          reportNo: 'RZ-ZYTJ-2025081403',
          conclusion: 'qualified',
          nextExamDate: '2027-08-14',
          doctorOpinion: '合格，可从事介入护理配合工作'
        }
      ],
      latestQuarter: '2026-Q3',
      quarterDoseMsV: 0.42,
      annualCumulativeDoseMsV: 1.28,
      annualLimitMsV: 20,
      lifetimeCumulativeDoseMsV: 5.12,
      doseHistory: [
        { quarter: '2026-Q3', badgeNo: 'TLD-2026Q3-103', doseMsV: 0.42, measuredAt: '2026-10-14', agencyName: '山东省职业卫生与放射防护检测中心' },
        { quarter: '2026-Q2', badgeNo: 'TLD-2026Q2-103', doseMsV: 0.46, measuredAt: '2026-07-12', agencyName: '山东省职业卫生与放射防护检测中心' },
        { quarter: '2026-Q1', badgeNo: 'TLD-2026Q1-103', doseMsV: 0.40, measuredAt: '2026-04-11', agencyName: '山东省职业卫生与放射防护检测中心' }
      ],
      trainingCertNo: 'HJ-FS-2025-3711041',
      trainingCertValidUntil: '2030-03-20',
      createdAt: now,
      updatedAt: now
    },
    {
      id: 'RAD-W-004',
      employeeNo: 'WL-FS-104',
      staffName: '李晓峰',
      gender: '男',
      birthDate: '1989-02-19',
      phone: '13863301104',
      department: '医学影像科',
      roleTitle: '放射技师',
      radiationCategory: 'X射线影像诊断',
      primaryRoomName: '门诊医技楼 1F 数字化DR 1号机房',
      hireDate: '2018-09-01',
      status: 'active',
      radiologyCertNo: '鲁卫放证字〔2019〕第371121029号',
      radiologyCertIssueDate: '2019-10-12',
      currentBadgeNo: 'TLD-2026Q4-104',
      lastHealthExamDate: '2025-09-05',
      nextHealthExamDate: '2027-09-05',
      latestExamConclusion: 'qualified',
      healthExams: [
        {
          id: 'EXM-104-1',
          examType: 'on_job',
          examDate: '2025-09-05',
          hospitalName: '日照市职业病防治院',
          reportNo: 'RZ-ZYTJ-2025090522',
          conclusion: 'qualified',
          nextExamDate: '2027-09-05'
        }
      ],
      latestQuarter: '2026-Q3',
      quarterDoseMsV: 0.12,
      annualCumulativeDoseMsV: 0.37,
      annualLimitMsV: 20,
      lifetimeCumulativeDoseMsV: 2.45,
      doseHistory: [
        { quarter: '2026-Q3', badgeNo: 'TLD-2026Q3-104', doseMsV: 0.12, measuredAt: '2026-10-14', agencyName: '山东省职业卫生与放射防护检测中心' },
        { quarter: '2026-Q2', badgeNo: 'TLD-2026Q2-104', doseMsV: 0.13, measuredAt: '2026-07-12', agencyName: '山东省职业卫生与放射防护检测中心' },
        { quarter: '2026-Q1', badgeNo: 'TLD-2026Q1-104', doseMsV: 0.12, measuredAt: '2026-04-11', agencyName: '山东省职业卫生与放射防护检测中心' }
      ],
      trainingCertNo: 'HJ-FS-2024-3711029',
      trainingCertValidUntil: '2029-10-10',
      createdAt: now,
      updatedAt: now
    },
    {
      id: 'RAD-W-005',
      employeeNo: 'WL-FS-105',
      staffName: '赵雪梅',
      gender: '女',
      birthDate: '1994-06-03',
      phone: '13863301105',
      department: '口腔科',
      roleTitle: '主治口腔医师',
      radiationCategory: '牙科放射',
      primaryRoomName: '门诊楼 4F 口腔CBCT机房',
      hireDate: '2021-07-01',
      status: 'active',
      radiologyCertNo: '鲁卫放证字〔2021〕第371121065号',
      radiologyCertIssueDate: '2021-11-01',
      currentBadgeNo: 'TLD-2026Q4-105',
      lastHealthExamDate: '2025-10-20',
      nextHealthExamDate: '2027-10-20',
      latestExamConclusion: 'qualified',
      healthExams: [
        {
          id: 'EXM-105-1',
          examType: 'on_job',
          examDate: '2025-10-20',
          hospitalName: '日照市职业病防治院',
          reportNo: 'RZ-ZYTJ-2025102008',
          conclusion: 'qualified',
          nextExamDate: '2027-10-20'
        }
      ],
      latestQuarter: '2026-Q3',
      quarterDoseMsV: 0.08,
      annualCumulativeDoseMsV: 0.24,
      annualLimitMsV: 20,
      lifetimeCumulativeDoseMsV: 1.15,
      doseHistory: [
        { quarter: '2026-Q3', badgeNo: 'TLD-2026Q3-105', doseMsV: 0.08, measuredAt: '2026-10-14', agencyName: '山东省职业卫生与放射防护检测中心' }
      ],
      trainingCertNo: 'HJ-FS-2025-3711065',
      trainingCertValidUntil: '2030-05-18',
      createdAt: now,
      updatedAt: now
    },
    {
      id: 'RAD-W-006',
      employeeNo: 'WL-FS-106',
      staffName: '王海涛',
      gender: '男',
      birthDate: '1984-12-11',
      phone: '13863301106',
      department: '骨科',
      roleTitle: '副主任骨科医师',
      radiationCategory: '术中C臂透视',
      primaryRoomName: '外科楼 4F 骨科C臂防辐射手术间',
      hireDate: '2017-04-01',
      status: 'active',
      radiologyCertNo: '鲁卫放证字〔2019〕第371121033号',
      radiologyCertIssueDate: '2019-03-19',
      currentBadgeNo: 'TLD-2026Q4-106',
      lastHealthExamDate: '2025-01-10',
      nextHealthExamDate: '2027-01-10',
      latestExamConclusion: 'qualified',
      healthExams: [
        {
          id: 'EXM-106-1',
          examType: 'on_job',
          examDate: '2025-01-10',
          hospitalName: '日照市职业病防治院',
          reportNo: 'RZ-ZYTJ-2025011011',
          conclusion: 'qualified',
          nextExamDate: '2027-01-10'
        }
      ],
      latestQuarter: '2026-Q3',
      quarterDoseMsV: 0.35,
      annualCumulativeDoseMsV: 1.09,
      annualLimitMsV: 20,
      lifetimeCumulativeDoseMsV: 6.72,
      doseHistory: [
        { quarter: '2026-Q3', badgeNo: 'TLD-2026Q3-106', doseMsV: 0.35, measuredAt: '2026-10-14', agencyName: '山东省职业卫生与放射防护检测中心' },
        { quarter: '2026-Q2', badgeNo: 'TLD-2026Q2-106', doseMsV: 0.38, measuredAt: '2026-07-12', agencyName: '山东省职业卫生与放射防护检测中心' }
      ],
      trainingCertNo: 'HJ-FS-2024-3711033',
      trainingCertValidUntil: '2029-02-28',
      createdAt: now,
      updatedAt: now
    },
    {
      id: 'RAD-W-007',
      employeeNo: 'WL-FS-107',
      staffName: '林婧怡',
      gender: '女',
      birthDate: '1993-08-22',
      phone: '13863301107',
      department: '医学影像科',
      roleTitle: '放射主治医师',
      radiationCategory: 'X射线影像诊断',
      primaryRoomName: '急诊楼 1F 急诊CT机房',
      hireDate: '2020-07-01',
      status: 'pregnancy_leave',
      radiologyCertNo: '鲁卫放证字〔2020〕第371121052号',
      radiologyCertIssueDate: '2020-12-01',
      currentBadgeNo: '暂存回收',
      lastHealthExamDate: '2025-06-15',
      nextHealthExamDate: '2027-06-15',
      latestExamConclusion: 'temporarily_unfit',
      healthExams: [
        {
          id: 'EXM-107-1',
          examType: 'on_job',
          examDate: '2025-06-15',
          hospitalName: '日照市职业病防治院',
          reportNo: 'RZ-ZYTJ-2025061504',
          conclusion: 'qualified',
          nextExamDate: '2027-06-15',
          doctorOpinion: '常规体检合格；现因孕期依法调离放射操作岗位至影像诊断阅片室。'
        }
      ],
      latestQuarter: '2026-Q2',
      quarterDoseMsV: 0.05,
      annualCumulativeDoseMsV: 0.14,
      annualLimitMsV: 20,
      lifetimeCumulativeDoseMsV: 1.38,
      doseHistory: [
        { quarter: '2026-Q2', badgeNo: 'TLD-2026Q2-107', doseMsV: 0.05, measuredAt: '2026-07-12', agencyName: '山东省职业卫生与放射防护检测中心' }
      ],
      trainingCertNo: 'HJ-FS-2025-3711052',
      trainingCertValidUntil: '2030-07-01',
      notes: '孕期依法暂时调离辐射控制区，剂量计已收回封存。',
      createdAt: now,
      updatedAt: now
    }
  ];

  const onboardingApplications: RadiationOnboardingApplication[] = [
    {
      id: 'RAD-ONB-2026-001',
      applicantName: '张博文',
      employeeNo: 'WL-FS-208',
      gender: '男',
      phone: '13963302208',
      department: '医学影像科',
      roleTitle: '新进放射技师',
      radiationCategory: 'X射线影像诊断',
      targetRoomName: '急诊楼 1F 急诊CT机房',
      plannedStartDate: '2026-12-15',
      previousRadiationHistory: '应届医学影像技术本科毕业，实习期间在省级医院CT室见习6个月，无超剂量接触史。',
      submittedBy: '医学影像科主任',
      submittedAt: '2026-12-03 09:30',
      status: 'pending_review',
      gateChecklist: {
        preJobExamPassed: true,
        preJobExamDate: '2026-11-28',
        preJobExamAgency: '日照市职业病防治院',
        preJobExamReportNo: 'RZ-ZYTJ-2026112807',
        radiationTrainingPassed: true,
        radiationTrainingDate: '2026-12-01',
        radiationTrainingCertNo: 'HJ-FS-2026-3711208',
        initialDosimeterIssued: false,
        initialBadgeNo: 'TLD-2026Q4-208',
        initialQuarter: '2026-Q4',
        radiologyCertVerified: false,
        radiologyCertNo: '鲁卫放证字〔2026〕第371121208号'
      }
    },
    {
      id: 'RAD-ONB-2026-002',
      applicantName: '刘思远',
      employeeNo: 'WL-FS-209',
      gender: '女',
      phone: '13963302209',
      department: '介入导管室',
      roleTitle: '介入护理师',
      radiationCategory: '介入放射学',
      targetRoomName: '外科楼 3F DSA复合介入导管室',
      plannedStartDate: '2026-12-20',
      previousRadiationHistory: '院内心内科病房轮转调入介入导管室，既往无电离辐射职业接触史。',
      submittedBy: '介入导管室护士长',
      submittedAt: '2026-12-05 14:15',
      status: 'pending_review',
      gateChecklist: {
        preJobExamPassed: true,
        preJobExamDate: '2026-12-02',
        preJobExamAgency: '日照市职业病防治院',
        preJobExamReportNo: 'RZ-ZYTJ-2026120212',
        radiationTrainingPassed: false,
        initialDosimeterIssued: false,
        radiologyCertVerified: false
      }
    }
  ];

  const dosimeters: DosimeterExchangeRecord[] = [
    // 当前 2026-Q4 季度佩戴批次（90天周期 2026-10-01 ~ 2026-12-30）
    {
      id: 'DOS-2026Q4-101',
      quarter: '2026-Q4',
      cycleStartDate: '2026-10-01',
      cycleEndDate: '2026-12-30',
      workerId: 'RAD-W-001',
      staffName: '周明远',
      employeeNo: 'WL-FS-101',
      department: '医学影像科',
      roleTitle: '主管放射技师',
      badgeNo: 'TLD-2026Q4-101',
      badgeType: '胸章 TLD',
      status: 'wearing',
      issuedDate: '2026-09-29',
      issuedBy: '放射防护办 · 孙建国',
      labAgency: '山东省职业卫生与放射防护检测中心',
      updatedAt: now
    },
    {
      id: 'DOS-2026Q4-102',
      quarter: '2026-Q4',
      cycleStartDate: '2026-10-01',
      cycleEndDate: '2026-12-30',
      workerId: 'RAD-W-002',
      staffName: '陈志强',
      employeeNo: 'WL-FS-102',
      department: '介入导管室',
      roleTitle: '副主任介入医师',
      badgeNo: 'TLD-2026Q4-102',
      badgeType: '铅衣外双剂量计',
      status: 'wearing',
      issuedDate: '2026-09-29',
      issuedBy: '放射防护办 · 孙建国',
      labAgency: '山东省职业卫生与放射防护检测中心',
      updatedAt: now
    },
    {
      id: 'DOS-2026Q4-103',
      quarter: '2026-Q4',
      cycleStartDate: '2026-10-01',
      cycleEndDate: '2026-12-30',
      workerId: 'RAD-W-003',
      staffName: '孙丽华',
      employeeNo: 'WL-FS-103',
      department: '介入导管室',
      roleTitle: '主管护师',
      badgeNo: 'TLD-2026Q4-103',
      badgeType: '铅衣外双剂量计',
      status: 'wearing',
      issuedDate: '2026-09-29',
      issuedBy: '放射防护办 · 孙建国',
      labAgency: '山东省职业卫生与放射防护检测中心',
      updatedAt: now
    },
    {
      id: 'DOS-2026Q4-104',
      quarter: '2026-Q4',
      cycleStartDate: '2026-10-01',
      cycleEndDate: '2026-12-30',
      workerId: 'RAD-W-004',
      staffName: '李晓峰',
      employeeNo: 'WL-FS-104',
      department: '医学影像科',
      roleTitle: '放射技师',
      badgeNo: 'TLD-2026Q4-104',
      badgeType: '胸章 TLD',
      status: 'pending_collect',
      issuedDate: '2026-09-29',
      issuedBy: '放射防护办 · 孙建国',
      labAgency: '山东省职业卫生与放射防护检测中心',
      updatedAt: now
    },
    {
      id: 'DOS-2026Q4-105',
      quarter: '2026-Q4',
      cycleStartDate: '2026-10-01',
      cycleEndDate: '2026-12-30',
      workerId: 'RAD-W-005',
      staffName: '赵雪梅',
      employeeNo: 'WL-FS-105',
      department: '口腔科',
      roleTitle: '主治口腔医师',
      badgeNo: 'TLD-2026Q4-105',
      badgeType: '胸章 TLD',
      status: 'pending_issue',
      labAgency: '山东省职业卫生与放射防护检测中心',
      updatedAt: now
    },
    {
      id: 'DOS-2026Q4-106',
      quarter: '2026-Q4',
      cycleStartDate: '2026-10-01',
      cycleEndDate: '2026-12-30',
      workerId: 'RAD-W-006',
      staffName: '王海涛',
      employeeNo: 'WL-FS-106',
      department: '骨科',
      roleTitle: '副主任骨科医师',
      badgeNo: 'TLD-2026Q4-106',
      badgeType: '胸章 TLD',
      status: 'sent_to_lab',
      issuedDate: '2026-09-29',
      issuedBy: '放射防护办 · 孙建国',
      collectedDate: '2026-12-01',
      sentToLabDate: '2026-12-03',
      labAgency: '山东省职业卫生与放射防护检测中心',
      updatedAt: now
    },
    // 上一季度 2026-Q3 已出报告归档记录
    {
      id: 'DOS-2026Q3-101',
      quarter: '2026-Q3',
      cycleStartDate: '2026-07-01',
      cycleEndDate: '2026-09-29',
      workerId: 'RAD-W-001',
      staffName: '周明远',
      employeeNo: 'WL-FS-101',
      department: '医学影像科',
      roleTitle: '主管放射技师',
      badgeNo: 'TLD-2026Q3-101',
      badgeType: '胸章 TLD',
      status: 'reported',
      issuedDate: '2026-06-30',
      collectedDate: '2026-09-30',
      sentToLabDate: '2026-10-02',
      labAgency: '山东省职业卫生与放射防护检测中心',
      reportDate: '2026-10-14',
      doseMsV: 0.18,
      overInvestigation: false,
      updatedAt: '2026-10-14 15:00'
    },
    {
      id: 'DOS-2026Q3-102',
      quarter: '2026-Q3',
      cycleStartDate: '2026-07-01',
      cycleEndDate: '2026-09-29',
      workerId: 'RAD-W-002',
      staffName: '陈志强',
      employeeNo: 'WL-FS-102',
      department: '介入导管室',
      roleTitle: '副主任介入医师',
      badgeNo: 'TLD-2026Q3-102',
      badgeType: '铅衣外双剂量计',
      status: 'reported',
      issuedDate: '2026-06-30',
      collectedDate: '2026-09-30',
      sentToLabDate: '2026-10-02',
      labAgency: '山东省职业卫生与放射防护检测中心',
      reportDate: '2026-10-14',
      doseMsV: 1.92,
      overInvestigation: true,
      investigationNote: '急诊冠脉介入手术台次偏高，已复核防护铅屏风及双剂量计佩戴位置，安排科内术者轮换。',
      updatedAt: '2026-10-14 15:00'
    }
  ];

  const rooms: RadiationSiteRoom[] = [
    {
      id: 'RAD-RM-001',
      roomCode: 'FS-CT-01',
      roomName: '门诊医技楼 1F 256排CT机房',
      buildingFloor: '门诊医技楼 1F 东区',
      department: '医学影像科',
      roomType: 'CT 扫描机房',
      leadEquivalentWall: '3.0 mmPb',
      leadEquivalentDoor: '3.0 mmPb',
      leadEquivalentWindow: '3.0 mmPb 铅玻璃',
      eiaApprovalNo: '日环审(五)〔2022〕18号',
      lastShieldingTestDate: '2026-03-18',
      nextShieldingTestDate: '2027-03-18',
      shieldingAgency: '山东省职业卫生与放射防护检测中心',
      shieldingConclusion: '合格',
      interlockCheckedDate: '2026-12-01',
      interlockStatus: '正常',
      warningLightStatus: '正常',
      ventilationStatus: '正常',
      linkedDeviceNames: ['256排超高端螺旋CT']
    },
    {
      id: 'RAD-RM-002',
      roomCode: 'FS-DR-01',
      roomName: '门诊医技楼 1F 数字化DR 1号机房',
      buildingFloor: '门诊医技楼 1F 西区',
      department: '医学影像科',
      roomType: 'DR 摄影机房',
      leadEquivalentWall: '2.0 mmPb',
      leadEquivalentDoor: '2.0 mmPb',
      leadEquivalentWindow: '2.0 mmPb 铅玻璃',
      eiaApprovalNo: '日环审(五)〔2021〕42号',
      lastShieldingTestDate: '2026-04-10',
      nextShieldingTestDate: '2027-04-10',
      shieldingAgency: '山东省职业卫生与放射防护检测中心',
      shieldingConclusion: '合格',
      interlockCheckedDate: '2026-12-01',
      interlockStatus: '正常',
      warningLightStatus: '正常',
      ventilationStatus: '正常',
      linkedDeviceNames: ['双板悬吊式数字化DR']
    },
    {
      id: 'RAD-RM-003',
      roomCode: 'FS-DSA-01',
      roomName: '外科楼 3F DSA复合介入导管室',
      buildingFloor: '外科楼 3F 南侧',
      department: '介入导管室',
      roomType: 'II类 DSA 介入机房',
      leadEquivalentWall: '3.0 mmPb',
      leadEquivalentDoor: '3.0 mmPb',
      leadEquivalentWindow: '3.0 mmPb 铅玻璃',
      eiaApprovalNo: '鲁环辐表〔2023〕086号',
      lastShieldingTestDate: '2025-12-22',
      nextShieldingTestDate: '2026-12-22',
      shieldingAgency: '山东省职业卫生与放射防护检测中心',
      shieldingConclusion: '合格',
      interlockCheckedDate: '2026-12-02',
      interlockStatus: '正常',
      warningLightStatus: '正常',
      ventilationStatus: '正常',
      linkedDeviceNames: ['大型数字减影血管造影机(DSA)']
    },
    {
      id: 'RAD-RM-004',
      roomCode: 'FS-CBCT-01',
      roomName: '门诊楼 4F 口腔CBCT机房',
      buildingFloor: '门诊楼 4F 口腔中心',
      department: '口腔科',
      roomType: '口腔颌面锥形束CT室',
      leadEquivalentWall: '2.0 mmPb',
      leadEquivalentDoor: '2.0 mmPb',
      leadEquivalentWindow: '2.0 mmPb 铅玻璃',
      eiaApprovalNo: '日环备(五)〔2024〕019号',
      lastShieldingTestDate: '2026-06-05',
      nextShieldingTestDate: '2027-06-05',
      shieldingAgency: '山东省职业卫生与放射防护检测中心',
      shieldingConclusion: '合格',
      interlockCheckedDate: '2026-11-28',
      interlockStatus: '正常',
      warningLightStatus: '正常',
      ventilationStatus: '正常',
      linkedDeviceNames: ['口腔颌面CBCT']
    },
    {
      id: 'RAD-RM-005',
      roomCode: 'FS-OR-CARM',
      roomName: '外科楼 4F 骨科C臂防辐射手术间',
      buildingFloor: '外科楼 4F 洁净手术部 3号间',
      department: '骨科',
      roomType: '术中C臂辐射防护手术间',
      leadEquivalentWall: '2.0 mmPb',
      leadEquivalentDoor: '2.0 mmPb',
      leadEquivalentWindow: '无外观察窗',
      eiaApprovalNo: '日环审(五)〔2022〕51号',
      lastShieldingTestDate: '2026-05-12',
      nextShieldingTestDate: '2027-05-12',
      shieldingAgency: '山东省职业卫生与放射防护检测中心',
      shieldingConclusion: '合格',
      interlockCheckedDate: '2026-12-01',
      interlockStatus: '正常',
      warningLightStatus: '正常',
      ventilationStatus: '正常',
      linkedDeviceNames: ['移动式C型臂X射线机']
    }
  ];

  const protectiveGear: RadiationProtectiveGearItem[] = [
    {
      id: 'GEAR-001',
      roomId: 'RAD-RM-003',
      roomName: '外科楼 3F DSA复合介入导管室',
      department: '介入导管室',
      gearName: '分体式超轻防辐射铅衣',
      leadEquivalent: '0.50 mmPb',
      quantity: 8,
      purchaseDate: '2024-06-10',
      lastInspectDate: '2026-06-15',
      nextInspectDate: '2027-06-15',
      condition: '完好',
      notes: '每年一次DR透视抽检，无折裂漏线。'
    },
    {
      id: 'GEAR-002',
      roomId: 'RAD-RM-003',
      roomName: '外科楼 3F DSA复合介入导管室',
      department: '介入导管室',
      gearName: '介入防辐射铅围脖 & 铅眼镜套装',
      leadEquivalent: '0.50 mmPb',
      quantity: 8,
      purchaseDate: '2024-06-10',
      lastInspectDate: '2026-06-15',
      nextInspectDate: '2027-06-15',
      condition: '完好'
    },
    {
      id: 'GEAR-003',
      roomId: 'RAD-RM-001',
      roomName: '门诊医技楼 1F 256排CT机房',
      department: '医学影像科',
      gearName: '受检者敏感器官防护铅围裙/性腺防护帘',
      leadEquivalent: '0.50 mmPb',
      quantity: 6,
      purchaseDate: '2023-09-01',
      lastInspectDate: '2026-03-18',
      nextInspectDate: '2027-03-18',
      condition: '完好'
    },
    {
      id: 'GEAR-004',
      roomId: 'RAD-RM-005',
      roomName: '外科楼 4F 骨科C臂防辐射手术间',
      department: '骨科',
      gearName: '长袖防辐射铅橡胶围裙',
      leadEquivalent: '0.35 mmPb',
      quantity: 5,
      purchaseDate: '2022-05-01',
      lastInspectDate: '2025-12-10',
      nextInspectDate: '2026-12-10',
      condition: '轻微折痕关注',
      notes: '2号铅衣肩部轻度磨损，已安排本月DR透视复检。'
    }
  ];

  const trainingSessions: RadiationTrainingSession[] = [
    {
      id: 'RAD-TRN-2026-001',
      category: 'annual_refresher',
      title: '2026年度全院放射工作人员辐射安全与防护法规复训考核',
      trainingDate: '2026-06-18',
      durationHours: 4,
      department: '全院涉放射科室',
      location: '行政楼 3F 学术报告厅',
      trainerName: '孙建国',
      organizer: '院放射防护管理办公室 / 医学装备科',
      summary: '深入宣贯《放射性同位素与射线装置安全和防护条例》、个人剂量计规范佩戴、介入术中降剂量实操及职业健康管理制度。',
      attendees: [
        { id: 'RATT-1', workerId: 'RAD-W-001', name: '周明远', employeeNo: 'WL-FS-101', department: '医学影像科', role: '主管放射技师', theoryScore: 96, practicalScore: 95, passed: true, certNo: 'WL-RADTRN-2026-01', certValidUntil: '2028-06-18' },
        { id: 'RATT-2', workerId: 'RAD-W-002', name: '陈志强', employeeNo: 'WL-FS-102', department: '介入导管室', role: '副主任介入医师', theoryScore: 92, practicalScore: 94, passed: true, certNo: 'WL-RADTRN-2026-02', certValidUntil: '2028-06-18' },
        { id: 'RATT-3', workerId: 'RAD-W-003', name: '孙丽华', employeeNo: 'WL-FS-103', department: '介入导管室', role: '主管护师', theoryScore: 94, practicalScore: 96, passed: true, certNo: 'WL-RADTRN-2026-03', certValidUntil: '2028-06-18' },
        { id: 'RATT-4', workerId: 'RAD-W-006', name: '王海涛', employeeNo: 'WL-FS-106', department: '骨科', role: '副主任骨科医师', theoryScore: 90, practicalScore: 91, passed: true, certNo: 'WL-RADTRN-2026-04', certValidUntil: '2028-06-18' }
      ],
      totalCount: 4,
      passCount: 4,
      passRate: 100,
      syncedToHospitalTrainingId: 'TRN-RAD-2026001',
      createdBy: '孙建国',
      createdAt: '2026-06-18 17:30'
    },
    {
      id: 'RAD-TRN-2026-002',
      category: 'external_cert',
      title: '国家生态环境部辐射安全与防护考核（医用X射线诊断与介入）',
      trainingDate: '2026-09-12',
      durationHours: 8,
      department: '医学影像科 / 介入导管室',
      location: '山东省生态环境厅指定机考中心',
      trainerName: '国家辐射安全考核平台',
      organizer: '生态环境部核与辐射安全中心',
      summary: '核技术利用辐射安全与防护专业知识国家统一机考，合格证书有效期5年，用于辐射安全许可证年报及迎检核验。',
      attendees: [
        { id: 'RATT-5', workerId: 'RAD-W-004', name: '李晓峰', employeeNo: 'WL-FS-104', department: '医学影像科', role: '放射技师', theoryScore: 91, practicalScore: 92, passed: true, certNo: 'HJ-FS-2026-3711029', certValidUntil: '2031-09-12' },
        { id: 'RATT-6', workerId: 'RAD-W-005', name: '赵雪梅', employeeNo: 'WL-FS-105', department: '口腔科', role: '主治口腔医师', theoryScore: 88, practicalScore: 90, passed: true, certNo: 'HJ-FS-2026-3711065', certValidUntil: '2031-09-12' }
      ],
      totalCount: 2,
      passCount: 2,
      passRate: 100,
      syncedToHospitalTrainingId: 'TRN-RAD-2026002',
      createdBy: '孙建国',
      createdAt: '2026-09-15 10:00'
    },
    {
      id: 'RAD-TRN-2026-003',
      category: 'emergency_drill',
      title: 'DSA机房门机联锁故障及误照射应急预案桌面与实战演练',
      trainingDate: '2026-11-05',
      durationHours: 2,
      department: '介入导管室',
      location: '外科楼 3F DSA复合介入导管室',
      trainerName: '王建国',
      organizer: '院辐射事故应急领导小组',
      summary: '模拟术中电离辐射警示灯异常与防护门联锁故障，演练紧急急停切断曝光、人员撤离、受照剂量估算及2小时内向生态环境与卫健部门直报流程。',
      attendees: [
        { id: 'RATT-7', workerId: 'RAD-W-002', name: '陈志强', employeeNo: 'WL-FS-102', department: '介入导管室', role: '副主任介入医师', theoryScore: 95, practicalScore: 97, passed: true, certNo: 'WL-EMERG-2026-01', certValidUntil: '2027-11-05' },
        { id: 'RATT-8', workerId: 'RAD-W-003', name: '孙丽华', employeeNo: 'WL-FS-103', department: '介入导管室', role: '主管护师', theoryScore: 96, practicalScore: 98, passed: true, certNo: 'WL-EMERG-2026-02', certValidUntil: '2027-11-05' }
      ],
      totalCount: 2,
      passCount: 2,
      passRate: 100,
      syncedToHospitalTrainingId: 'TRN-RAD-2026003',
      createdBy: '王建国',
      createdAt: '2026-11-05 16:40'
    }
  ];

  const licenses: RadiationSafetyLicenseItem[] = [
    {
      id: 'LIC-RAD-001',
      licenseType: 'radiation_safety',
      licenseName: '辐射安全许可证',
      licenseNo: '鲁环辐证〔L0428〕',
      issuingAuthority: '山东省生态环境厅 / 日照市生态环境局',
      issueDate: '2023-05-10',
      expiryDate: '2028-05-09',
      nextAnnualCheckDate: '2027-01-31',
      scopeSummary: '使用 II 类射线装置（DSA 血管造影机 2 台）、III 类射线装置（CT、DR、移动C臂、乳腺机、口腔CBCT 共 18 台）。',
      status: '有效',
      notes: '每年 1 月 31 日前在国家核技术利用辐射安全申报系统提交上一年度安全评估报告。'
    },
    {
      id: 'LIC-RAD-002',
      licenseType: 'radiology_diagnosis',
      licenseName: '放射诊疗许可证',
      licenseNo: '鲁卫放证字〔2022〕第371121001号',
      issuingAuthority: '五莲县卫生健康局',
      issueDate: '2022-08-18',
      expiryDate: '2027-08-17',
      nextAnnualCheckDate: '2027-08-17',
      scopeSummary: '开展 X 射线影像诊断、介入放射学诊疗项目，同步校验放射工作人员持证及职业健康体检档案。',
      status: '有效',
      notes: '与医疗机构执业许可证同步校验，新增射线装置需先完成预评控评再变更副本。'
    }
  ];

  return {
    updatedAt: now,
    workers,
    onboardingApplications,
    dosimeters,
    rooms,
    protectiveGear,
    trainingSessions,
    licenses,
    deviceProfiles: [],
    partnerDocuments: buildSeedPartnerDocuments()
  };
}

export function registerRadiationSafetyRoutes(
  app: Express,
  deps: RadiationSafetyRoutesDeps
) {
  const { dataDir, requireRbac, extractRequestUser, audit, onSyncTrainingToHospitalLedger } = deps;
  const STORE_FILE = path.join(dataDir, 'radiation_safety_store.json');
  const PARTNERS_FILE = path.join(dataDir, 'partners_store.json');
  const PARTNER_DOCS_DIR = path.resolve(dataDir, 'radiation_partner_docs');
  if (!fs.existsSync(PARTNER_DOCS_DIR)) {
    fs.mkdirSync(PARTNER_DOCS_DIR, { recursive: true });
  }

  let store: RadiationSafetyStoreData = (() => {
    const loaded = readJsonSafe<RadiationSafetyStoreData | null>(STORE_FILE, null);
    if (loaded && Array.isArray(loaded.workers) && Array.isArray(loaded.rooms)) {
      let dirty = false;
      if (!Array.isArray(loaded.deviceProfiles)) {
        loaded.deviceProfiles = [];
        dirty = true;
      }
      if (!Array.isArray(loaded.partnerDocuments)) {
        loaded.partnerDocuments = buildSeedPartnerDocuments();
        dirty = true;
      }
      if (dirty) atomicWriteJson(STORE_FILE, loaded);
      return loaded;
    }
    const seed = buildSeedStore();
    atomicWriteJson(STORE_FILE, seed);
    return seed;
  })();

  const saveStore = () => {
    store.updatedAt = nowStr();
    atomicWriteJson(STORE_FILE, store);
  };

  const resolvePartnerRadiationTags = (
    partnerId: string
  ): { tagged: boolean; partnerName?: string; tags: ('personal_dosimetry' | 'site_radiation_testing')[] } => {
    const idTrim = String(partnerId || '').trim();
    if (!idTrim) return { tagged: false, tags: [] };
    const partners = readJsonSafe<PartnerOrganization[]>(PARTNERS_FILE, []);
    const matchedPartner = Array.isArray(partners) ? partners.find(p => p.id === idTrim) : undefined;
    if (matchedPartner && Array.isArray(matchedPartner.radiationServiceTags) && matchedPartner.radiationServiceTags.length > 0) {
      return {
        tagged: true,
        partnerName: matchedPartner.name,
        tags: matchedPartner.radiationServiceTags
      };
    }
    const matchedVendor = VENDOR_ACCOUNTS.find(v => v.vendorId === idTrim);
    if (matchedVendor && Array.isArray(matchedVendor.radiationServiceTags) && matchedVendor.radiationServiceTags.length > 0) {
      return {
        tagged: true,
        partnerName: matchedVendor.vendorName,
        tags: matchedVendor.radiationServiceTags
      };
    }
    return { tagged: false, partnerName: matchedPartner?.name || matchedVendor?.vendorName, tags: [] };
  };

  const getActorName = (req: any): string => {
    const user = extractRequestUser(req);
    return user?.name || user?.employeeNo || '放射防护管理员';
  };

  const recomputeWorkerDoses = (workerId: string) => {
    const worker = store.workers.find(w => w.id === workerId);
    if (!worker) return;
    const reported = store.dosimeters
      .filter(d => d.workerId === workerId && d.status === 'reported' && typeof d.doseMsV === 'number')
      .sort((a, b) => (b.quarter > a.quarter ? 1 : -1));

    const currentYear = String(new Date().getFullYear());
    const latestYear = reported[0]?.quarter?.slice(0, 4) || currentYear;
    const yearSum = reported
      .filter(d => d.quarter.startsWith(latestYear))
      .reduce((acc, d) => acc + Number(d.doseMsV || 0), 0);

    // 合并历史读数，避免丢失早年累计
    const historyMap = new Map<string, { quarter: string; badgeNo: string; doseMsV: number; measuredAt: string; agencyName?: string; overInvestigation?: boolean; investigationNote?: string }>();
    for (const h of worker.doseHistory || []) {
      historyMap.set(h.quarter, h);
    }
    for (const d of reported) {
      historyMap.set(d.quarter, {
        quarter: d.quarter,
        badgeNo: d.badgeNo,
        doseMsV: Number((d.doseMsV || 0).toFixed(2)),
        measuredAt: d.reportDate || todayStr(),
        agencyName: d.labAgency,
        overInvestigation: d.overInvestigation,
        investigationNote: d.investigationNote
      });
    }
    const mergedHistory = Array.from(historyMap.values()).sort((a, b) => (b.quarter > a.quarter ? 1 : -1));
    worker.doseHistory = mergedHistory;

    const mergedYearSum = mergedHistory
      .filter(h => h.quarter.startsWith(latestYear))
      .reduce((acc, h) => acc + Number(h.doseMsV || 0), 0);

    if (mergedHistory[0]) {
      worker.latestQuarter = mergedHistory[0].quarter;
      worker.quarterDoseMsV = Number(mergedHistory[0].doseMsV.toFixed(2));
    }
    worker.annualCumulativeDoseMsV = Number(Math.max(yearSum, mergedYearSum).toFixed(2));
    const totalHistorySum = mergedHistory.reduce((acc, h) => acc + Number(h.doseMsV || 0), 0);
    if (totalHistorySum > worker.lifetimeCumulativeDoseMsV) {
      worker.lifetimeCumulativeDoseMsV = Number(totalHistorySum.toFixed(2));
    }
    worker.updatedAt = nowStr();
  };

  const buildMyPersonalSlice = (user: UserIdentityLike | null) => {
    const myWorkerProfile = findMatchedWorkerForUser(user, store.workers);
    const empLower = String(user?.employeeNo || myWorkerProfile?.employeeNo || '').trim().toLowerCase();
    const userName = String(myWorkerProfile?.staffName || user?.name || '').trim();

    const myDosimeters = myWorkerProfile
      ? store.dosimeters.filter(
          d =>
            d.workerId === myWorkerProfile.id ||
            (empLower && String(d.employeeNo || '').trim().toLowerCase() === empLower)
        )
      : [];

    const myTrainingSessions: RadiationTrainingSession[] = [];
    for (const s of store.trainingSessions) {
      const ownAttendees = s.attendees.filter(
        a =>
          (myWorkerProfile && a.workerId === myWorkerProfile.id) ||
          (empLower && String(a.employeeNo || '').trim().toLowerCase() === empLower) ||
          (userName && a.name === userName && (!myWorkerProfile || matchesRadiationDept(a.department, myWorkerProfile.department)))
      );
      if (ownAttendees.length > 0) {
        myTrainingSessions.push({
          ...s,
          attendees: ownAttendees,
          totalCount: ownAttendees.length,
          passCount: ownAttendees.filter(a => a.passed).length,
          passRate: ownAttendees.filter(a => a.passed).length > 0 ? 100 : 0
        });
      }
    }

    const myRooms = myWorkerProfile
      ? store.rooms.filter(
          r =>
            r.roomName === myWorkerProfile.primaryRoomName ||
            matchesRadiationDept(r.department, myWorkerProfile.department)
        )
      : [];

    const myOnboardingApplications = store.onboardingApplications.filter(
      a =>
        (empLower && String(a.employeeNo || '').trim().toLowerCase() === empLower) ||
        (userName && a.applicantName === userName)
    );

    return {
      myWorkerProfile,
      myDosimeters,
      myTrainingSessions,
      myRooms,
      myOnboardingApplications
    };
  };

  const computeOverviewForUser = (user: UserIdentityLike | null): RadiationSafetyOverviewPayload => {
    const accessScope = resolveRadiationAccessScope(user);
    const scopeDepartment =
      accessScope === 'department' || accessScope === 'self'
        ? String(user?.departmentName || '').trim() || undefined
        : undefined;

    const personal = buildMyPersonalSlice(user);

    let workers: RadiationWorkerDossier[] = store.workers;
    let onboardingApplications: RadiationOnboardingApplication[] = store.onboardingApplications;
    let dosimeters: DosimeterExchangeRecord[] = store.dosimeters;
    let rooms: RadiationSiteRoom[] = store.rooms;
    let protectiveGear: RadiationProtectiveGearItem[] = store.protectiveGear;
    let trainingSessions: RadiationTrainingSession[] = store.trainingSessions;
    const licenses: RadiationSafetyLicenseItem[] = store.licenses;
    const allDevices = Array.isArray(store.deviceProfiles) ? store.deviceProfiles : [];
    let deviceProfiles: RadiationDeviceProfile[] = allDevices;
    let partnerDocuments: RadiationPartnerDocument[] = [];

    if (accessScope === 'self') {
      workers = personal.myWorkerProfile ? [personal.myWorkerProfile] : [];
      onboardingApplications = personal.myOnboardingApplications;
      dosimeters = personal.myDosimeters;
      rooms = personal.myRooms;
      const myRoomIds = new Set(personal.myRooms.map(r => r.id));
      protectiveGear = store.protectiveGear.filter(g => myRoomIds.has(g.roomId));
      trainingSessions = personal.myTrainingSessions;
      deviceProfiles = [];
      partnerDocuments = [];
    } else if (accessScope === 'department' && scopeDepartment) {
      workers = store.workers.filter(w => matchesRadiationDept(w.department, scopeDepartment));
      onboardingApplications = store.onboardingApplications.filter(a =>
        matchesRadiationDept(a.department, scopeDepartment)
      );
      dosimeters = store.dosimeters.filter(d => matchesRadiationDept(d.department, scopeDepartment));
      rooms = store.rooms.filter(r => matchesRadiationDept(r.department, scopeDepartment));
      protectiveGear = store.protectiveGear.filter(g =>
        matchesRadiationDept(g.department, scopeDepartment)
      );
      deviceProfiles = allDevices.filter(d => matchesRadiationDept(d.department, scopeDepartment));
      // 仅展示与本科室相关的培训记录，且隐藏其他科室同事的个人考核分数
      trainingSessions = store.trainingSessions
        .map(s => {
          const deptAttendees = s.attendees.filter(a =>
            matchesRadiationDept(a.department, scopeDepartment)
          );
          const sessionForDept =
            deptAttendees.length > 0 ||
            s.department.includes('全院') ||
            matchesRadiationDept(s.department, scopeDepartment);
          if (!sessionForDept) return null;
          const total = deptAttendees.length;
          const passed = deptAttendees.filter(a => a.passed).length;
          return {
            ...s,
            attendees: deptAttendees,
            totalCount: total,
            passCount: passed,
            passRate: total > 0 ? Math.round((passed / total) * 100) : 100
          };
        })
        .filter((s): s is RadiationTrainingSession => Boolean(s));
      partnerDocuments = [];
    } else {
      partnerDocuments = (store.partnerDocuments || []).map(sanitizePartnerDocForClient);
    }

    const quarters = Array.from(new Set(store.dosimeters.map(d => d.quarter))).sort((a, b) =>
      b > a ? 1 : -1
    );
    const activeQuarter =
      quarters[0] || `${new Date().getFullYear()}-Q${Math.floor(new Date().getMonth() / 3) + 1}`;

    const activeWorkers = workers.filter(w => w.status === 'active');
    const pendingOnboardingCount = onboardingApplications.filter(
      a => a.status === 'pending_review'
    ).length;

    const activeQuarterDosimeters = dosimeters.filter(d => d.quarter === activeQuarter);
    const pendingDosimeterCount = activeQuarterDosimeters.filter(
      d =>
        d.status === 'pending_issue' ||
        d.status === 'pending_collect' ||
        d.status === 'sent_to_lab'
    ).length;

    const overdueDosimeterCount = dosimeters.filter(d => {
      if (d.status === 'reported' || d.status === 'lost_reissued') return false;
      const delta = daysUntil(d.cycleEndDate);
      return delta !== null && delta < 0;
    }).length;

    const doseInvestigationAlertCount = activeWorkers.filter(
      w => w.annualCumulativeDoseMsV >= 5
    ).length;
    const healthExamAlertCount = activeWorkers.filter(w => {
      const delta = daysUntil(w.nextHealthExamDate);
      return delta !== null && delta <= 60;
    }).length;

    const roomAlertCount = rooms.filter(r => {
      const delta = daysUntil(r.nextShieldingTestDate);
      return (
        (delta !== null && delta <= 30) ||
        r.shieldingConclusion !== '合格' ||
        r.interlockStatus !== '正常' ||
        r.warningLightStatus !== '正常' ||
        r.ventilationStatus !== '正常'
      );
    }).length;

    const protectiveGearAlertCount = protectiveGear.filter(g => {
      const delta = daysUntil(g.nextInspectDate);
      return (delta !== null && delta <= 30) || g.condition !== '完好';
    }).length;

    const trainingCertExpiringCount = activeWorkers.filter(w => {
      if (!w.trainingCertValidUntil) return false;
      const delta = daysUntil(w.trainingCertValidUntil);
      return delta !== null && delta <= 90;
    }).length;

    const licenseAlertCount = licenses.filter(l => {
      const delta = daysUntil(l.expiryDate);
      return (delta !== null && delta <= 60) || l.status !== '有效';
    }).length;

    const summary: RadiationSafetySummaryMetrics = {
      activeWorkerCount: activeWorkers.length,
      totalWorkerCount: workers.length,
      pendingOnboardingCount,
      activeQuarter,
      pendingDosimeterCount,
      overdueDosimeterCount,
      doseInvestigationAlertCount,
      healthExamAlertCount,
      roomCount: rooms.length,
      roomAlertCount,
      protectiveGearAlertCount,
      trainingSessionCount: trainingSessions.length,
      trainingCertExpiringCount,
      licenseAlertCount
    };

    return {
      accessScope,
      scopeDepartment,
      summary,
      workers,
      onboardingApplications,
      dosimeters,
      quarters,
      rooms,
      protectiveGear,
      trainingSessions,
      licenses,
      deviceProfiles,
      myWorkerProfile: personal.myWorkerProfile,
      myDosimeters: personal.myDosimeters,
      myTrainingSessions: personal.myTrainingSessions,
      myRooms: personal.myRooms,
      myOnboardingApplications: personal.myOnboardingApplications,
      partnerDocuments
    };
  };

  // 1. 全景数据读取（服务端按 hospital / department / self 严格作用域隔离）
  app.get(
    '/api/radiation-safety/overview',
    requireRbac(canAccessRadiationModule, '查看辐射安全管理全景'),
    (req, res) => {
      const user = extractRequestUser(req);
      res.json({ success: true, data: computeOverviewForUser(user) });
    }
  );

  // 1b. 放射工作人员个人资料专属自查接口
  app.get(
    '/api/radiation-safety/my-profile',
    requireRbac(canAccessRadiationModule, '查看本人放射职业健康档案'),
    (req, res) => {
      const user = extractRequestUser(req);
      const personal = buildMyPersonalSlice(user);
      const myRoomIds = new Set(personal.myRooms.map(r => r.id));
      const myProtectiveGear = store.protectiveGear.filter(g => myRoomIds.has(g.roomId));
      res.json({
        success: true,
        data: {
          accessScope: resolveRadiationAccessScope(user),
          ...personal,
          myProtectiveGear
        }
      });
    }
  );

  // 2. 新增放射工作人员职业健康档案
  app.post(
    '/api/radiation-safety/workers',
    requireRbac(canManageRadiationOffice, '新建放射工作人员职业健康档案'),
    (req, res) => {
      const body = req.body || {};
      const staffName = String(body.staffName || '').trim();
      const department = String(body.department || '').trim();
      if (!staffName || !department) {
        return res.status(400).json({ success: false, error: '请填写人员姓名与所属科室' });
      }
      const actor = getActorName(req);
      const now = nowStr();
      const today = todayStr();
      const examDate = String(body.lastHealthExamDate || today).slice(0, 10);
      const nextExamDate = String(body.nextHealthExamDate || addMonths(examDate, 24)).slice(0, 10);
      const allowedStatus: RadiationWorkerStatus[] = ['active', 'probation', 'pregnancy_leave', 'resigned'];
      const status: RadiationWorkerStatus = allowedStatus.includes(body.status) ? body.status : 'active';
      const id = `RAD-W-${Date.now().toString().slice(-6)}`;
      const employeeNo = String(body.employeeNo || `WL-FS-${Date.now().toString().slice(-3)}`).trim();

      const worker: RadiationWorkerDossier = {
        id,
        employeeNo,
        staffName,
        gender: body.gender === '女' ? '女' : '男',
        birthDate: body.birthDate ? String(body.birthDate).slice(0, 10) : undefined,
        phone: body.phone ? String(body.phone).trim() : undefined,
        department,
        roleTitle: String(body.roleTitle || '放射技师').trim(),
        radiationCategory: String(body.radiationCategory || 'X射线影像诊断').trim(),
        primaryRoomName: String(body.primaryRoomName || `${department}机房`).trim(),
        hireDate: String(body.hireDate || today).slice(0, 10),
        status,
        radiologyCertNo: String(body.radiologyCertNo || '待补充证号').trim(),
        radiologyCertIssueDate: body.radiologyCertIssueDate ? String(body.radiologyCertIssueDate).slice(0, 10) : today,
        currentBadgeNo: String(body.currentBadgeNo || `TLD-${today.slice(0, 4)}Q${Math.floor(new Date().getMonth() / 3) + 1}-${employeeNo.slice(-3)}`).trim(),
        lastHealthExamDate: examDate,
        nextHealthExamDate: nextExamDate,
        latestExamConclusion: 'qualified',
        healthExams: [
          {
            id: `EXM-${Date.now().toString().slice(-6)}`,
            examType: 'pre_job',
            examDate,
            hospitalName: String(body.examAgency || '日照市职业病防治院').trim(),
            reportNo: String(body.examReportNo || `ZYTJ-${examDate.replace(/-/g, '')}`).trim(),
            conclusion: 'qualified',
            nextExamDate,
            doctorOpinion: '岗前职业健康检查合格，可从事放射工作'
          }
        ],
        latestQuarter: `${today.slice(0, 4)}-Q${Math.floor(new Date().getMonth() / 3) + 1}`,
        quarterDoseMsV: 0,
        annualCumulativeDoseMsV: 0,
        annualLimitMsV: 20,
        lifetimeCumulativeDoseMsV: 0,
        doseHistory: [],
        trainingCertNo: body.trainingCertNo ? String(body.trainingCertNo).trim() : undefined,
        trainingCertValidUntil: body.trainingCertValidUntil ? String(body.trainingCertValidUntil).slice(0, 10) : addMonths(today, 60),
        notes: body.notes ? String(body.notes).trim() : undefined,
        createdAt: now,
        updatedAt: now
      };

      store.workers.unshift(worker);
      saveStore();
      audit.record({
        module: 'radiation_safety',
        action: 'create_worker_dossier',
        entityType: 'RadiationWorkerDossier',
        entityId: worker.id,
        entityName: `${worker.staffName} (${worker.department})`,
        operatorName: actor,
        summary: `新建放射工作人员职业健康档案：${worker.staffName}，证号 ${worker.radiologyCertNo}`
      });
      res.status(201).json({ success: true, data: worker });
    }
  );

  // 3. 更新放射工作人员状态/岗位/证照信息
  app.patch(
    '/api/radiation-safety/workers/:id',
    requireRbac(canManageRadiationOffice, '更新放射工作人员档案状态'),
    (req, res) => {
      const worker = store.workers.find(w => w.id === req.params.id);
      if (!worker) return res.status(404).json({ success: false, error: '未找到该放射工作人员档案' });
      const body = req.body || {};
      const allowedStatus: RadiationWorkerStatus[] = ['active', 'probation', 'pregnancy_leave', 'resigned'];
      const prevStatus = worker.status;
      if (body.status && allowedStatus.includes(body.status)) worker.status = body.status;
      if (body.department) worker.department = String(body.department).trim();
      if (body.roleTitle) worker.roleTitle = String(body.roleTitle).trim();
      if (body.radiationCategory) worker.radiationCategory = String(body.radiationCategory).trim();
      if (body.phone !== undefined) worker.phone = String(body.phone).trim();
      if (body.primaryRoomName) worker.primaryRoomName = String(body.primaryRoomName).trim();
      if (body.radiologyCertNo) worker.radiologyCertNo = String(body.radiologyCertNo).trim();
      if (body.currentBadgeNo) worker.currentBadgeNo = String(body.currentBadgeNo).trim();
      if (body.trainingCertNo !== undefined) worker.trainingCertNo = String(body.trainingCertNo).trim();
      if (body.trainingCertValidUntil !== undefined) worker.trainingCertValidUntil = String(body.trainingCertValidUntil).slice(0, 10);
      if (body.notes !== undefined) worker.notes = String(body.notes).trim();

      // 离岗或孕期/哺乳期调离时，自动将当前佩戴/待领剂量计转为待回收送检
      let autoCollectCount = 0;
      if (
        (worker.status === 'resigned' || worker.status === 'pregnancy_leave') &&
        prevStatus !== worker.status
      ) {
        for (const d of store.dosimeters) {
          if (d.workerId === worker.id && (d.status === 'wearing' || d.status === 'pending_issue')) {
            d.status = 'pending_collect';
            d.updatedAt = nowStr();
            autoCollectCount += 1;
          }
        }
      }

      worker.updatedAt = nowStr();
      saveStore();
      audit.record({
        module: 'radiation_safety',
        action: 'update_worker_dossier',
        entityType: 'RadiationWorkerDossier',
        entityId: worker.id,
        entityName: worker.staffName,
        operatorName: getActorName(req),
        summary: `更新放射工作人员档案（状态：${worker.status}，岗位：${worker.roleTitle}，机房：${worker.primaryRoomName}）${
          autoCollectCount > 0 ? `，联动将 ${autoCollectCount} 枚在用剂量计转为待回收` : ''
        }`
      });
      res.json({ success: true, data: worker, autoCollectCount });
    }
  );

  // 4. 追加职业健康体检记录（岗前/在岗/离岗/应急）
  app.post(
    '/api/radiation-safety/workers/:id/health-exams',
    requireRbac(canManageRadiationOffice, '登记放射工作人员职业健康检查'),
    (req, res) => {
      const worker = store.workers.find(w => w.id === req.params.id);
      if (!worker) return res.status(404).json({ success: false, error: '未找到该放射工作人员档案' });
      const body = req.body || {};
      const allowedTypes: RadiationExamType[] = ['pre_job', 'on_job', 'off_job', 'emergency'];
      const allowedConclusions: RadiationExamConclusion[] = [
        'qualified',
        'conditional',
        'temporarily_unfit',
        'unfit_transfer'
      ];
      const examType: RadiationExamType = allowedTypes.includes(body.examType) ? body.examType : 'on_job';
      const conclusion: RadiationExamConclusion = allowedConclusions.includes(body.conclusion)
        ? body.conclusion
        : 'qualified';
      const examDate = String(body.examDate || todayStr()).slice(0, 10);
      const nextExamDate =
        examType === 'off_job'
          ? ''
          : String(body.nextExamDate || addMonths(examDate, 24)).slice(0, 10);

      const exam: RadiationHealthExamRecord = {
        id: `EXM-${Date.now().toString().slice(-6)}`,
        examType,
        examDate,
        hospitalName: String(body.hospitalName || '日照市职业病防治院').trim(),
        reportNo: String(body.reportNo || `ZYTJ-${examDate.replace(/-/g, '')}`).trim(),
        conclusion,
        abnormalFindings: body.abnormalFindings ? String(body.abnormalFindings).trim() : undefined,
        nextExamDate: nextExamDate || undefined,
        doctorOpinion: body.doctorOpinion ? String(body.doctorOpinion).trim() : undefined
      };

      worker.healthExams = [exam, ...(worker.healthExams || [])];
      worker.lastHealthExamDate = examDate;
      if (nextExamDate) worker.nextHealthExamDate = nextExamDate;
      worker.latestExamConclusion = conclusion;
      if (examType === 'off_job') worker.status = 'resigned';
      worker.updatedAt = nowStr();
      saveStore();

      audit.record({
        module: 'radiation_safety',
        action: 'record_health_exam',
        entityType: 'RadiationWorkerDossier',
        entityId: worker.id,
        entityName: worker.staffName,
        operatorName: getActorName(req),
        summary: `登记${examType}职业健康体检（报告 ${exam.reportNo}），结论：${conclusion}`
      });
      res.status(201).json({ success: true, data: worker });
    }
  );

  // 5. 新进放射工作人员入职申请（临床科室及防护办均可发起）
  app.post(
    '/api/radiation-safety/onboarding',
    requireRbac(canAccessRadiationModule, '提交新进放射工作人员入职申请'),
    (req, res) => {
      const body = req.body || {};
      const user = extractRequestUser(req);
      const role = resolveRoleArchetype(user);
      if (resolveRadiationAccessScope(user) === 'self') {
        return res.status(403).json({
          success: false,
          error: '仅科室主任、护士长或放射防护办管理人员可发起新进放射工作人员入职申请'
        });
      }
      const applicantName = String(body.applicantName || '').trim();
      const rawDept = String(body.department || '').trim();
      const department =
        (role === 'clinical_nurse' || role === 'clinical_director') && user?.departmentName
          ? user.departmentName
          : rawDept;

      if (!applicantName || !department) {
        return res.status(400).json({ success: false, error: '请填写拟入职人员姓名与所属科室' });
      }
      const actor = getActorName(req);
      const now = nowStr();
      const today = todayStr();
      const appId = `RAD-ONB-${today.slice(0, 4)}-${Date.now().toString().slice(-4)}`;
      const employeeNo = String(body.employeeNo || `WL-FS-${Date.now().toString().slice(-3)}`).trim();

      const application: RadiationOnboardingApplication = {
        id: appId,
        applicantName,
        employeeNo,
        gender: body.gender === '女' ? '女' : '男',
        phone: body.phone ? String(body.phone).trim() : undefined,
        department,
        roleTitle: String(body.roleTitle || '放射技师').trim(),
        radiationCategory: String(body.radiationCategory || 'X射线影像诊断').trim(),
        targetRoomName: String(body.targetRoomName || `${department}机房`).trim(),
        plannedStartDate: String(body.plannedStartDate || today).slice(0, 10),
        previousRadiationHistory: body.previousRadiationHistory
          ? String(body.previousRadiationHistory).trim()
          : '无既往职业性电离辐射接触史',
        submittedBy: actor,
        submittedAt: now,
        status: 'pending_review',
        gateChecklist: {
          preJobExamPassed: Boolean(body.preJobExamPassed),
          preJobExamDate: body.preJobExamDate ? String(body.preJobExamDate).slice(0, 10) : undefined,
          preJobExamAgency: body.preJobExamAgency ? String(body.preJobExamAgency).trim() : undefined,
          preJobExamReportNo: body.preJobExamReportNo ? String(body.preJobExamReportNo).trim() : undefined,
          radiationTrainingPassed: Boolean(body.radiationTrainingPassed),
          radiationTrainingDate: body.radiationTrainingDate ? String(body.radiationTrainingDate).slice(0, 10) : undefined,
          radiationTrainingCertNo: body.radiationTrainingCertNo ? String(body.radiationTrainingCertNo).trim() : undefined,
          initialDosimeterIssued: false,
          radiologyCertVerified: false
        }
      };

      store.onboardingApplications.unshift(application);
      saveStore();
      audit.record({
        module: 'radiation_safety',
        action: 'submit_onboarding_application',
        entityType: 'RadiationOnboardingApplication',
        entityId: application.id,
        entityName: `${application.applicantName} (${application.department})`,
        operatorName: actor,
        summary: `科室发起新进放射工作人员入职申请：${application.applicantName}，拟任 ${application.roleTitle}`
      });
      res.status(201).json({ success: true, data: application });
    }
  );

  // 6. 防护办四项准入核验与审批（批准后自动生成职业健康档案 + 首期个人剂量计记录）
  app.patch(
    '/api/radiation-safety/onboarding/:id/review',
    requireRbac(canManageRadiationOffice, '审核新进放射工作人员入职申请'),
    (req, res) => {
      const application = store.onboardingApplications.find(a => a.id === req.params.id);
      if (!application) return res.status(404).json({ success: false, error: '未找到该入职申请记录' });
      if (application.status !== 'pending_review') {
        return res.status(400).json({ success: false, error: '该入职申请已完成审核，请勿重复操作' });
      }

      const body = req.body || {};
      const decision = body.decision as 'save_checklist' | 'approve' | 'reject';
      if (!['save_checklist', 'approve', 'reject'].includes(decision)) {
        return res.status(400).json({ success: false, error: '无效的审核操作类型' });
      }

      const actor = getActorName(req);
      const now = nowStr();
      const today = todayStr();

      if (body.gateChecklist && typeof body.gateChecklist === 'object') {
        const g = body.gateChecklist as Partial<OnboardingGateChecklist>;
        application.gateChecklist = {
          preJobExamPassed: Boolean(g.preJobExamPassed),
          preJobExamDate: g.preJobExamDate ? String(g.preJobExamDate).slice(0, 10) : application.gateChecklist.preJobExamDate,
          preJobExamAgency: g.preJobExamAgency ? String(g.preJobExamAgency).trim() : application.gateChecklist.preJobExamAgency,
          preJobExamReportNo: g.preJobExamReportNo ? String(g.preJobExamReportNo).trim() : application.gateChecklist.preJobExamReportNo,
          radiationTrainingPassed: Boolean(g.radiationTrainingPassed),
          radiationTrainingDate: g.radiationTrainingDate ? String(g.radiationTrainingDate).slice(0, 10) : application.gateChecklist.radiationTrainingDate,
          radiationTrainingCertNo: g.radiationTrainingCertNo ? String(g.radiationTrainingCertNo).trim() : application.gateChecklist.radiationTrainingCertNo,
          initialDosimeterIssued: Boolean(g.initialDosimeterIssued),
          initialBadgeNo: g.initialBadgeNo ? String(g.initialBadgeNo).trim() : application.gateChecklist.initialBadgeNo,
          initialQuarter: g.initialQuarter ? String(g.initialQuarter).trim() : application.gateChecklist.initialQuarter,
          radiologyCertVerified: Boolean(g.radiologyCertVerified),
          radiologyCertNo: g.radiologyCertNo ? String(g.radiologyCertNo).trim() : application.gateChecklist.radiologyCertNo
        };
      }

      if (decision === 'save_checklist') {
        saveStore();
        return res.json({ success: true, data: { application } });
      }

      if (decision === 'reject') {
        const reason = String(body.reviewComment || '').trim();
        if (!reason) {
          return res.status(400).json({ success: false, error: '驳回申请时请填写明确的整改或驳回原因' });
        }
        application.status = 'rejected';
        application.reviewedBy = actor;
        application.reviewedAt = now;
        application.reviewComment = reason;
        saveStore();
        audit.record({
          module: 'radiation_safety',
          action: 'reject_onboarding_application',
          entityType: 'RadiationOnboardingApplication',
          entityId: application.id,
          entityName: application.applicantName,
          operatorName: actor,
          summary: `驳回新进放射人员入职申请：${reason}`
        });
        return res.json({ success: true, data: { application } });
      }

      // decision === 'approve': 严格强制校验四项法定准入门禁
      const gc = application.gateChecklist;
      if (
        !gc.preJobExamPassed ||
        !gc.radiationTrainingPassed ||
        !gc.initialDosimeterIssued ||
        !gc.radiologyCertVerified
      ) {
        return res.status(400).json({
          success: false,
          error: '四项法定准入门禁（岗前体检、辐射培训、首次剂量计配发、放射工作人员证）须全部核验通过后方可批准建档'
        });
      }

      const activeQuarter =
        gc.initialQuarter ||
        Array.from(new Set(store.dosimeters.map(d => d.quarter))).sort((a, b) => (b > a ? 1 : -1))[0] ||
        `${today.slice(0, 4)}-Q${Math.floor(new Date().getMonth() / 3) + 1}`;
      const badgeNo =
        gc.initialBadgeNo || `TLD-${activeQuarter.replace('-', '')}-${application.employeeNo.slice(-3)}`;
      const certNo = gc.radiologyCertNo || `鲁卫放证字〔${today.slice(0, 4)}〕第${Date.now().toString().slice(-6)}号`;
      const examDate = gc.preJobExamDate || today;
      const nextExamDate = addMonths(examDate, 24);
      const workerId = `RAD-W-${Date.now().toString().slice(-6)}`;
      const dosimeterId = `DOS-${activeQuarter.replace('-', '')}-${Date.now().toString().slice(-4)}`;

      const createdWorker: RadiationWorkerDossier = {
        id: workerId,
        employeeNo: application.employeeNo,
        staffName: application.applicantName,
        gender: application.gender,
        phone: application.phone,
        department: application.department,
        roleTitle: application.roleTitle,
        radiationCategory: application.radiationCategory,
        primaryRoomName: application.targetRoomName,
        hireDate: application.plannedStartDate || today,
        status: 'active',
        radiologyCertNo: certNo,
        radiologyCertIssueDate: today,
        currentBadgeNo: badgeNo,
        lastHealthExamDate: examDate,
        nextHealthExamDate: nextExamDate,
        latestExamConclusion: 'qualified',
        healthExams: [
          {
            id: `EXM-${Date.now().toString().slice(-6)}`,
            examType: 'pre_job',
            examDate,
            hospitalName: gc.preJobExamAgency || '日照市职业病防治院',
            reportNo: gc.preJobExamReportNo || `ZYTJ-${examDate.replace(/-/g, '')}`,
            conclusion: 'qualified',
            nextExamDate,
            doctorOpinion: '入职准入核验合格，批准进入放射岗位'
          }
        ],
        latestQuarter: activeQuarter,
        quarterDoseMsV: 0,
        annualCumulativeDoseMsV: 0,
        annualLimitMsV: 20,
        lifetimeCumulativeDoseMsV: 0,
        doseHistory: [],
        trainingCertNo: gc.radiationTrainingCertNo || `HJ-FS-${today.slice(0, 4)}-${application.employeeNo.slice(-3)}`,
        trainingCertValidUntil: addMonths(gc.radiationTrainingDate || today, 60),
        notes: `经入职申请 ${application.id} 四项准入核验通过自动建档。`,
        createdAt: now,
        updatedAt: now
      };

      const createdDosimeter: DosimeterExchangeRecord = {
        id: dosimeterId,
        quarter: activeQuarter,
        cycleStartDate: today,
        cycleEndDate: addDays(today, 90),
        workerId: createdWorker.id,
        staffName: createdWorker.staffName,
        employeeNo: createdWorker.employeeNo,
        department: createdWorker.department,
        roleTitle: createdWorker.roleTitle,
        badgeNo,
        badgeType: createdWorker.radiationCategory.includes('介入') ? '铅衣外双剂量计' : '胸章 TLD',
        status: 'wearing',
        issuedDate: today,
        issuedBy: actor,
        labAgency: '山东省职业卫生与放射防护检测中心',
        updatedAt: now
      };

      application.status = 'approved';
      application.reviewedBy = actor;
      application.reviewedAt = now;
      application.reviewComment = String(body.reviewComment || '四项准入凭证核验无误，批准上岗并自动建档。').trim();
      application.createdWorkerId = createdWorker.id;
      application.createdDosimeterId = createdDosimeter.id;

      store.workers.unshift(createdWorker);
      store.dosimeters.unshift(createdDosimeter);
      saveStore();

      audit.record({
        module: 'radiation_safety',
        action: 'approve_onboarding_auto_dossier',
        entityType: 'RadiationOnboardingApplication',
        entityId: application.id,
        entityName: application.applicantName,
        operatorName: actor,
        summary: `批准新进放射人员入职，自动生成职业健康档案 ${createdWorker.id} 及首期剂量计 ${badgeNo}`
      });

      res.json({
        success: true,
        data: { application, createdWorker, createdDosimeter }
      });
    }
  );

  // 7. 发起 90 天按季度个人剂量计批量换发
  app.post(
    '/api/radiation-safety/dosimeters/batch-quarter',
    requireRbac(canManageRadiationOffice, '发起季度个人剂量计批量换发'),
    (req, res) => {
      const body = req.body || {};
      const quarter = String(body.quarter || '').trim();
      if (!/^\d{4}-Q[1-4]$/.test(quarter)) {
        return res.status(400).json({ success: false, error: '监测季度格式应为 YYYY-Q1 ~ YYYY-Q4（如 2027-Q1）' });
      }
      const cycleStartDate = String(body.cycleStartDate || todayStr()).slice(0, 10);
      const cycleEndDate = String(body.cycleEndDate || addDays(cycleStartDate, 90)).slice(0, 10);
      const labAgency = String(body.labAgency || '山东省职业卫生与放射防护检测中心').trim();
      const actor = getActorName(req);
      const now = nowStr();

      // 将上一期仍在“佩戴中”的记录自动切换为“待回收”
      let markedPendingCollect = 0;
      for (const rec of store.dosimeters) {
        if (rec.quarter !== quarter && rec.status === 'wearing') {
          rec.status = 'pending_collect';
          rec.updatedAt = now;
          markedPendingCollect += 1;
        }
      }

      const activeWorkers = store.workers.filter(w => w.status === 'active');
      const existingWorkerIds = new Set(
        store.dosimeters.filter(d => d.quarter === quarter).map(d => d.workerId)
      );

      const createdRecords: DosimeterExchangeRecord[] = [];
      for (const worker of activeWorkers) {
        if (existingWorkerIds.has(worker.id)) continue;
        const badgeNo = `TLD-${quarter.replace('-', '')}-${worker.employeeNo.slice(-3)}`;
        const rec: DosimeterExchangeRecord = {
          id: `DOS-${quarter.replace('-', '')}-${worker.employeeNo.slice(-3)}-${Date.now().toString().slice(-3)}`,
          quarter,
          cycleStartDate,
          cycleEndDate,
          workerId: worker.id,
          staffName: worker.staffName,
          employeeNo: worker.employeeNo,
          department: worker.department,
          roleTitle: worker.roleTitle,
          badgeNo,
          badgeType: worker.radiationCategory.includes('介入') ? '铅衣外双剂量计' : '胸章 TLD',
          status: body.markIssuedNow ? 'wearing' : 'pending_issue',
          issuedDate: body.markIssuedNow ? todayStr() : undefined,
          issuedBy: body.markIssuedNow ? actor : undefined,
          labAgency,
          updatedAt: now
        };
        createdRecords.push(rec);
        worker.currentBadgeNo = badgeNo;
        worker.updatedAt = now;
      }

      store.dosimeters = [...createdRecords, ...store.dosimeters];
      saveStore();

      audit.record({
        module: 'radiation_safety',
        action: 'batch_issue_dosimeters',
        entityType: 'DosimeterBatch',
        entityId: quarter,
        entityName: `${quarter} 个人剂量计批量换发`,
        operatorName: actor,
        summary: `为 ${createdRecords.length} 名在岗放射人员生成 ${quarter} 剂量计（90天周期 ${cycleStartDate} ~ ${cycleEndDate}），并将 ${markedPendingCollect} 枚旧计置为待回收`
      });

      res.status(201).json({
        success: true,
        data: { quarter, createdCount: createdRecords.length, markedPendingCollect }
      });
    }
  );

  // 8. 更新单条个人剂量计状态或回填第三方检测读数 (mSv)
  app.patch(
    '/api/radiation-safety/dosimeters/:id',
    requireRbac(canManageRadiationOffice, '更新个人剂量计流转与读数'),
    (req, res) => {
      const rec = store.dosimeters.find(d => d.id === req.params.id);
      if (!rec) return res.status(404).json({ success: false, error: '未找到该剂量计记录' });
      const body = req.body || {};
      const actor = getActorName(req);
      const today = todayStr();
      const allowedStatus: DosimeterCycleStatus[] = [
        'pending_issue',
        'wearing',
        'pending_collect',
        'sent_to_lab',
        'reported',
        'lost_reissued'
      ];
      const nextStatus: DosimeterCycleStatus = allowedStatus.includes(body.status) ? body.status : rec.status;
      rec.status = nextStatus;

      if (body.badgeNo) rec.badgeNo = String(body.badgeNo).trim();
      if (body.labAgency) rec.labAgency = String(body.labAgency).trim();

      if (nextStatus === 'wearing' && !rec.issuedDate) {
        rec.issuedDate = String(body.issuedDate || today).slice(0, 10);
        rec.issuedBy = actor;
      }
      if (nextStatus === 'pending_collect' && body.collectedDate) {
        rec.collectedDate = String(body.collectedDate).slice(0, 10);
      }
      if (nextStatus === 'sent_to_lab') {
        rec.collectedDate = rec.collectedDate || String(body.collectedDate || today).slice(0, 10);
        rec.sentToLabDate = String(body.sentToLabDate || today).slice(0, 10);
      }
      if (nextStatus === 'reported') {
        const rawDose = Number(body.doseMsV);
        if (Number.isNaN(rawDose) || rawDose < 0 || rawDose > 500) {
          return res.status(400).json({ success: false, error: '请输入合法的个人剂量读数（0 ~ 500 mSv）' });
        }
        rec.doseMsV = Number(rawDose.toFixed(2));
        rec.reportDate = String(body.reportDate || today).slice(0, 10);
        rec.collectedDate = rec.collectedDate || today;
        rec.sentToLabDate = rec.sentToLabDate || today;
        if (body.investigationNote !== undefined) {
          rec.investigationNote = String(body.investigationNote).trim();
        }
      }

      rec.updatedAt = nowStr();

      if (nextStatus === 'reported') {
        recomputeWorkerDoses(rec.workerId);
        const worker = store.workers.find(w => w.id === rec.workerId);
        const overInvestigate = (rec.doseMsV || 0) >= 1.25 || (worker?.annualCumulativeDoseMsV || 0) >= 5;
        rec.overInvestigation = overInvestigate;
        if (worker) {
          recomputeWorkerDoses(worker.id);
        }
      }

      saveStore();
      audit.record({
        module: 'radiation_safety',
        action: 'update_dosimeter_record',
        entityType: 'DosimeterExchangeRecord',
        entityId: rec.id,
        entityName: `${rec.staffName} · ${rec.badgeNo}`,
        operatorName: actor,
        summary:
          nextStatus === 'reported'
            ? `回填 ${rec.quarter} 个人剂量读数 ${rec.doseMsV} mSv${rec.overInvestigation ? '（触发超调查水平预警）' : ''}`
            : `变更 ${rec.quarter} 个人剂量计状态为 ${nextStatus}`
      });

      res.json({ success: true, data: rec });
    }
  );

  // 9. 遗失/损坏补发个人剂量计
  app.post(
    '/api/radiation-safety/dosimeters/:id/reissue',
    requireRbac(canManageRadiationOffice, '补发个人剂量计'),
    (req, res) => {
      const oldRec = store.dosimeters.find(d => d.id === req.params.id);
      if (!oldRec) return res.status(404).json({ success: false, error: '未找到原剂量计记录' });
      const body = req.body || {};
      const reason = String(body.reason || '遗失/损坏补发').trim();
      const newBadgeNo = String(
        body.newBadgeNo || `${oldRec.badgeNo}-R${Date.now().toString().slice(-2)}`
      ).trim();
      const actor = getActorName(req);
      const now = nowStr();
      const today = todayStr();

      const newRec: DosimeterExchangeRecord = {
        ...oldRec,
        id: `DOS-RE-${Date.now().toString().slice(-6)}`,
        badgeNo: newBadgeNo,
        status: 'wearing',
        issuedDate: today,
        issuedBy: actor,
        collectedDate: undefined,
        sentToLabDate: undefined,
        reportDate: undefined,
        doseMsV: undefined,
        reissueReason: `替代原剂量计 ${oldRec.badgeNo}：${reason}`,
        updatedAt: now
      };

      oldRec.status = 'lost_reissued';
      oldRec.reissueReason = reason;
      oldRec.replacedByRecordId = newRec.id;
      oldRec.updatedAt = now;

      const worker = store.workers.find(w => w.id === oldRec.workerId);
      if (worker) {
        worker.currentBadgeNo = newBadgeNo;
        worker.updatedAt = now;
      }

      store.dosimeters.unshift(newRec);
      saveStore();

      audit.record({
        module: 'radiation_safety',
        action: 'reissue_dosimeter',
        entityType: 'DosimeterExchangeRecord',
        entityId: newRec.id,
        entityName: `${oldRec.staffName} · ${newBadgeNo}`,
        operatorName: actor,
        summary: `因「${reason}」补发新剂量计 ${newBadgeNo}（原号 ${oldRec.badgeNo} 作废）`
      });
      res.status(201).json({ success: true, data: newRec });
    }
  );

  // 10. 辐射场所新增与防护检测/联锁巡检登记
  app.post(
    '/api/radiation-safety/rooms',
    requireRbac(canManageRadiationOffice, '新增辐射诊疗场所'),
    (req, res) => {
      const body = req.body || {};
      const roomName = String(body.roomName || '').trim();
      if (!roomName) return res.status(400).json({ success: false, error: '请填写辐射场所/机房名称' });
      const today = todayStr();
      const lead = String(body.leadEquivalentWall || '2.0 mmPb').trim();
      const room: RadiationSiteRoom = {
        id: `RAD-RM-${Date.now().toString().slice(-5)}`,
        roomCode: String(body.roomCode || `FS-${Date.now().toString().slice(-3)}`).trim(),
        roomName,
        buildingFloor: String(body.buildingFloor || '门诊医技楼 1F').trim(),
        department: String(body.department || '医学影像科').trim(),
        roomType: String(body.roomType || '放射诊断机房').trim(),
        leadEquivalentWall: lead,
        leadEquivalentDoor: String(body.leadEquivalentDoor || lead).trim(),
        leadEquivalentWindow: String(body.leadEquivalentWindow || `${lead} 铅玻璃`).trim(),
        eiaApprovalNo: String(body.eiaApprovalNo || '待补充环评批复号').trim(),
        lastShieldingTestDate: today,
        nextShieldingTestDate: addMonths(today, 12),
        shieldingAgency: String(body.shieldingAgency || '山东省职业卫生与放射防护检测中心').trim(),
        shieldingConclusion: '合格',
        interlockCheckedDate: today,
        interlockStatus: '正常',
        warningLightStatus: '正常',
        ventilationStatus: '正常',
        notes: body.notes ? String(body.notes).trim() : undefined
      };
      store.rooms.unshift(room);
      saveStore();
      audit.record({
        module: 'radiation_safety',
        action: 'create_radiation_room',
        entityType: 'RadiationSiteRoom',
        entityId: room.id,
        entityName: room.roomName,
        operatorName: getActorName(req),
        summary: `新增辐射诊疗场所 ${room.roomName}（${room.roomCode}，墙体屏蔽 ${room.leadEquivalentWall}）`
      });
      res.status(201).json({ success: true, data: room });
    }
  );

  app.patch(
    '/api/radiation-safety/rooms/:id/inspect',
    requireRbac(canManageRadiationOffice, '登记辐射场所防护检测与联锁巡检'),
    (req, res) => {
      const room = store.rooms.find(r => r.id === req.params.id);
      if (!room) return res.status(404).json({ success: false, error: '未找到该辐射场所' });
      const body = req.body || {};
      const checkDate = String(body.checkDate || todayStr()).slice(0, 10);

      if (body.mode === 'shielding') {
        room.lastShieldingTestDate = checkDate;
        room.nextShieldingTestDate = addMonths(checkDate, 12);
        room.shieldingConclusion = body.shieldingConclusion === '需整改' ? '需整改' : '合格';
        if (body.shieldingAgency) room.shieldingAgency = String(body.shieldingAgency).trim();
      }
      if (body.interlockStatus) {
        room.interlockStatus = body.interlockStatus === '异常待修' ? '异常待修' : '正常';
        room.interlockCheckedDate = checkDate;
      }
      if (body.warningLightStatus) {
        room.warningLightStatus = body.warningLightStatus === '异常' ? '异常' : '正常';
      }
      if (body.ventilationStatus) {
        room.ventilationStatus = body.ventilationStatus === '异常' ? '异常' : '正常';
      }
      if (body.notes !== undefined) room.notes = String(body.notes).trim();

      saveStore();
      audit.record({
        module: 'radiation_safety',
        action: 'inspect_radiation_room',
        entityType: 'RadiationSiteRoom',
        entityId: room.id,
        entityName: room.roomName,
        operatorName: getActorName(req),
        summary: `完成场所「${room.roomName}」防护/联锁核查（防护结论：${room.shieldingConclusion}，联锁：${room.interlockStatus}）`
      });
      res.json({ success: true, data: room });
    }
  );

  // 11. 场所个人防护用品（铅衣/围脖/铅眼镜等）新增与年检
  app.post(
    '/api/radiation-safety/protective-gear',
    requireRbac(canManageRadiationOffice, '新增辐射防护用品'),
    (req, res) => {
      const body = req.body || {};
      const gearName = String(body.gearName || '').trim();
      const roomId = String(body.roomId || '').trim();
      if (!gearName) return res.status(400).json({ success: false, error: '请填写防护用品名称' });
      const room = store.rooms.find(r => r.id === roomId) || store.rooms[0];
      const today = todayStr();
      const item: RadiationProtectiveGearItem = {
        id: `GEAR-${Date.now().toString().slice(-5)}`,
        roomId: room?.id || 'GENERAL',
        roomName: room?.roomName || String(body.roomName || '放射科公共防护间').trim(),
        department: room?.department || String(body.department || '医学影像科').trim(),
        gearName,
        leadEquivalent: String(body.leadEquivalent || '0.50 mmPb').trim(),
        quantity: Math.max(1, Number(body.quantity) || 1),
        purchaseDate: String(body.purchaseDate || today).slice(0, 10),
        lastInspectDate: today,
        nextInspectDate: addMonths(today, 12),
        condition: '完好',
        notes: body.notes ? String(body.notes).trim() : undefined
      };
      store.protectiveGear.unshift(item);
      saveStore();
      res.status(201).json({ success: true, data: item });
    }
  );

  app.patch(
    '/api/radiation-safety/protective-gear/:id/inspect',
    requireRbac(canManageRadiationOffice, '登记辐射防护用品透视抽检'),
    (req, res) => {
      const item = store.protectiveGear.find(g => g.id === req.params.id);
      if (!item) return res.status(404).json({ success: false, error: '未找到该防护用品记录' });
      const body = req.body || {};
      const inspectDate = String(body.inspectDate || todayStr()).slice(0, 10);
      const allowedCond = ['完好', '轻微折痕关注', '破损停用'] as const;
      item.lastInspectDate = inspectDate;
      item.nextInspectDate = addMonths(inspectDate, 12);
      if (allowedCond.includes(body.condition)) item.condition = body.condition;
      if (body.notes !== undefined) item.notes = String(body.notes).trim();
      saveStore();
      res.json({ success: true, data: item });
    }
  );

  // 12. 辐射安全培训考核场次（独立归档 + 自动同步全院设备培训总账 + 回写人员证书效期）
  app.post(
    '/api/radiation-safety/training-sessions',
    requireRbac(canManageRadiationOffice, '新建辐射安全培训考核场次'),
    (req, res) => {
      const body = req.body || {};
      const title = String(body.title || '').trim();
      if (!title) return res.status(400).json({ success: false, error: '请填写培训与考核主题' });
      const rawAttendees = Array.isArray(body.attendees) ? body.attendees : [];
      const attendees: RadiationTrainingAttendee[] = rawAttendees
        .filter((a: any) => a && String(a.name || '').trim())
        .map((a: any, idx: number) => {
          const theory = Math.min(100, Math.max(0, Number(a.theoryScore) || 0));
          const practical = Math.min(100, Math.max(0, Number(a.practicalScore) || 0));
          const passed = theory >= 80 && practical >= 80;
          return {
            id: `RATT-${Date.now().toString().slice(-5)}-${idx}`,
            workerId: a.workerId ? String(a.workerId).trim() : undefined,
            name: String(a.name).trim(),
            employeeNo: a.employeeNo ? String(a.employeeNo).trim() : undefined,
            department: String(a.department || body.department || '医学影像科').trim(),
            role: String(a.role || '放射工作人员').trim(),
            theoryScore: theory,
            practicalScore: practical,
            passed,
            certNo: passed
              ? String(a.certNo || `RAD-CERT-${todayStr().slice(0, 4)}-${Date.now().toString().slice(-4)}-${idx + 1}`).trim()
              : '',
            certValidUntil: passed && a.certValidUntil ? String(a.certValidUntil).slice(0, 10) : undefined
          };
        });

      if (attendees.length === 0) {
        return res.status(400).json({ success: false, error: '请至少录入一名参训考核人员' });
      }

      const allowedCats: RadiationTrainingCategory[] = [
        'external_cert',
        'new_worker_prejob',
        'annual_refresher',
        'emergency_drill'
      ];
      const category: RadiationTrainingCategory = allowedCats.includes(body.category)
        ? body.category
        : 'annual_refresher';
      const trainingDate = String(body.trainingDate || todayStr()).slice(0, 10);
      const totalCount = attendees.length;
      const passCount = attendees.filter(a => a.passed).length;
      const passRate = Math.round((passCount / totalCount) * 100);
      const actor = getActorName(req);
      const sessionId = `RAD-TRN-${trainingDate.slice(0, 4)}-${Date.now().toString().slice(-4)}`;

      // 自动同步至全院设备培训中心总账
      let syncedId: string | undefined;
      if (onSyncTrainingToHospitalLedger) {
        const synced = onSyncTrainingToHospitalLedger({
          id: `TRN-${sessionId}`,
          sessionType: mapRadiationCategoryToHospitalTrainingType(category),
          title: `【辐射安全】${title}`,
          equipmentId: 'RADIATION-SAFETY',
          equipmentName: '放射防护与射线装置专项',
          department: String(body.department || '全院涉放射科室').trim(),
          trainingDate,
          durationHours: Math.max(0.5, Number(body.durationHours) || 2),
          location: String(body.location || '辐射防护示教室').trim(),
          trainerName: String(body.trainerName || actor).trim(),
          trainerOrganization: String(body.organizer || '院放射防护管理办公室').trim(),
          courseSummary: String(body.summary || '').trim(),
          attendees: attendees.map(a => ({
            id: a.id,
            name: a.name,
            employeeNo: a.employeeNo,
            department: a.department,
            role: a.role,
            theoryScore: a.theoryScore,
            practicalScore: a.practicalScore,
            passed: a.passed,
            certNo: a.certNo,
            certValidUntil: a.certValidUntil
          })),
          createdBy: actor
        });
        syncedId = synced?.id;
      }

      // 同步回写匹配在册放射工作人员的最新培训证书有效期
      for (const att of attendees) {
        if (!att.passed) continue;
        const matched = store.workers.find(
          w => (att.workerId && w.id === att.workerId) || (att.employeeNo && w.employeeNo === att.employeeNo) || w.staffName === att.name
        );
        if (matched) {
          if (att.certNo) matched.trainingCertNo = att.certNo;
          if (att.certValidUntil) matched.trainingCertValidUntil = att.certValidUntil;
          matched.updatedAt = nowStr();
        }
      }

      const session: RadiationTrainingSession = {
        id: sessionId,
        category,
        title,
        trainingDate,
        durationHours: Math.max(0.5, Number(body.durationHours) || 2),
        department: String(body.department || '全院涉放射科室').trim(),
        location: String(body.location || '辐射防护示教室').trim(),
        trainerName: String(body.trainerName || actor).trim(),
        organizer: String(body.organizer || '院放射防护管理办公室').trim(),
        summary: String(body.summary || '').trim(),
        attendees,
        totalCount,
        passCount,
        passRate,
        syncedToHospitalTrainingId: syncedId,
        createdBy: actor,
        createdAt: nowStr()
      };

      store.trainingSessions.unshift(session);
      saveStore();

      audit.record({
        module: 'radiation_safety',
        action: 'create_radiation_training',
        entityType: 'RadiationTrainingSession',
        entityId: session.id,
        entityName: session.title,
        operatorName: actor,
        summary: `归档辐射防护培训考核 ${session.title}（达标 ${passCount}/${totalCount}），同步全院总账 ${syncedId || '未启用'}`
      });

      res.status(201).json({ success: true, data: session });
    }
  );

  // 13. 更新辐射安全许可证 / 放射诊疗许可证
  app.patch(
    '/api/radiation-safety/licenses/:id',
    requireRbac(canManageRadiationOffice, '维护辐射安全核心双证照'),
    (req, res) => {
      const lic = store.licenses.find(l => l.id === req.params.id);
      if (!lic) return res.status(404).json({ success: false, error: '未找到该证照档案' });
      const body = req.body || {};
      if (body.licenseNo) lic.licenseNo = String(body.licenseNo).trim();
      if (body.expiryDate) lic.expiryDate = String(body.expiryDate).slice(0, 10);
      if (body.nextAnnualCheckDate) lic.nextAnnualCheckDate = String(body.nextAnnualCheckDate).slice(0, 10);
      if (body.scopeSummary) lic.scopeSummary = String(body.scopeSummary).trim();
      if (body.notes !== undefined) lic.notes = String(body.notes).trim();
      const delta = daysUntil(lic.expiryDate);
      lic.status = delta !== null && delta < 0 ? '已过期' : delta !== null && delta <= 60 ? '临期延续' : '有效';
      saveStore();
      audit.record({
        module: 'radiation_safety',
        action: 'update_radiation_license',
        entityType: 'RadiationSafetyLicenseItem',
        entityId: lic.id,
        entityName: lic.licenseName,
        operatorName: getActorName(req),
        summary: `更新${lic.licenseName}（${lic.licenseNo}），有效期至 ${lic.expiryDate}`
      });
      res.json({ success: true, data: lic });
    }
  );

  // 14. 批量流转个人剂量计状态（一键批量签领 / 批量待回收 / 批量回收送检）
  app.post(
    '/api/radiation-safety/dosimeters/batch-status',
    requireRbac(canManageRadiationOffice, '批量流转个人剂量计状态'),
    (req, res) => {
      const body = req.body || {};
      const ids: string[] = Array.isArray(body.ids)
        ? body.ids.slice(0, 500).map((v: unknown) => String(v || '').trim()).filter(Boolean)
        : [];
      const nextStatus = String(body.status || '').trim() as DosimeterCycleStatus;
      const allowedBatchStatuses: DosimeterCycleStatus[] = ['wearing', 'pending_collect', 'sent_to_lab'];
      if (ids.length === 0 || !allowedBatchStatuses.includes(nextStatus)) {
        return res.status(400).json({ success: false, error: '请选择剂量计记录并指定有效的目标流转状态' });
      }
      const actor = getActorName(req);
      const today = todayStr();
      const now = nowStr();
      const idSet = new Set(ids);
      let updatedCount = 0;

      for (const rec of store.dosimeters) {
        if (!idSet.has(rec.id)) continue;
        if (rec.status === 'reported' || rec.status === 'lost_reissued') continue;
        rec.status = nextStatus;
        if (nextStatus === 'wearing') {
          rec.issuedDate = rec.issuedDate || today;
          rec.issuedBy = rec.issuedBy || actor;
        }
        if (nextStatus === 'pending_collect') {
          rec.collectedDate = rec.collectedDate || today;
        }
        if (nextStatus === 'sent_to_lab') {
          rec.collectedDate = rec.collectedDate || today;
          rec.sentToLabDate = today;
        }
        rec.updatedAt = now;
        updatedCount += 1;
      }

      if (updatedCount > 0) {
        saveStore();
        audit.record({
          module: 'radiation_safety',
          action: 'batch_update_dosimeter_status',
          entityType: 'DosimeterExchangeRecord',
          entityId: `BATCH-${Date.now().toString().slice(-6)}`,
          entityName: `批量更新 ${updatedCount} 枚剂量计`,
          operatorName: actor,
          summary: `批量将 ${updatedCount} 枚个人剂量计状态流转为 ${nextStatus}`
        });
      }

      res.json({ success: true, data: { updatedCount, status: nextStatus } });
    }
  );

  // 15. 批量回填第三方个人剂量检测报告读数并同步职业健康档案
  app.post(
    '/api/radiation-safety/dosimeters/batch-report',
    requireRbac(canManageRadiationOffice, '批量回填个人剂量监测读数'),
    (req, res) => {
      const body = req.body || {};
      const items = Array.isArray(body.items) ? body.items.slice(0, 500) : [];
      if (items.length === 0) {
        return res.status(400).json({ success: false, error: '请至少填写一条个人剂量读数' });
      }
      const reportDate = String(body.reportDate || todayStr()).slice(0, 10);
      const actor = getActorName(req);
      const now = nowStr();
      let updatedCount = 0;
      let alertCount = 0;
      const touchedWorkerIds = new Set<string>();

      for (const item of items) {
        const id = String(item?.id || '').trim();
        const doseNum = Number(item?.doseMsV);
        if (!id || !Number.isFinite(doseNum) || doseNum < 0 || doseNum > 500) continue;
        const rec = store.dosimeters.find(d => d.id === id);
        if (!rec || rec.status === 'lost_reissued') continue;
        rec.doseMsV = Number(doseNum.toFixed(2));
        rec.status = 'reported';
        rec.reportDate = reportDate;
        rec.sentToLabDate = rec.sentToLabDate || reportDate;
        rec.collectedDate = rec.collectedDate || reportDate;
        rec.overInvestigation = rec.doseMsV >= 1.25;
        if (item?.investigationNote !== undefined && String(item.investigationNote).trim()) {
          rec.investigationNote = String(item.investigationNote).trim().slice(0, 300);
        }
        rec.updatedAt = now;
        touchedWorkerIds.add(rec.workerId);
        updatedCount += 1;
      }

      for (const wid of touchedWorkerIds) {
        recomputeWorkerDoses(wid);
        const w = store.workers.find(x => x.id === wid);
        if (w && w.annualCumulativeDoseMsV >= 5) {
          alertCount += 1;
        }
      }

      if (updatedCount === 0) {
        return res.status(400).json({ success: false, error: '未匹配到有效的个人剂量读数项（需为 0~500 之间数字）' });
      }

      saveStore();
      audit.record({
        module: 'radiation_safety',
        action: 'batch_report_dosimeter_readings',
        entityType: 'DosimeterExchangeRecord',
        entityId: `REPORT-${Date.now().toString().slice(-6)}`,
        entityName: `批量回填 ${updatedCount} 份剂量报告`,
        operatorName: actor,
        summary: `批量回填 ${updatedCount} 枚个人剂量读数（报告日期 ${reportDate}），同步更新 ${touchedWorkerIds.size} 人档案，触发调查水平关注 ${alertCount} 人`
      });

      res.json({ success: true, data: { updatedCount, workerCount: touchedWorkerIds.size, alertCount } });
    }
  );

  // 16. 射线装置状态与稳定性检测持久化（替代仅浏览器本地缓存）
  app.patch(
    '/api/radiation-safety/devices/:equipmentId/test',
    requireRbac(canManageRadiationOffice, '登记射线装置性能与稳定性检测'),
    (req, res) => {
      const equipmentId = String(req.params.equipmentId || '').trim();
      if (!equipmentId) {
        return res.status(400).json({ success: false, error: '缺少关联设备编号' });
      }
      const body = req.body || {};
      const allowedClasses: RadiationDeviceClass[] = ['II类射线装置', 'III类射线装置'];
      const allowedConclusions: RadiationDeviceProfile['stabilityConclusion'][] = ['合格', '需复测', '超期停用'];
      const allowedEco: RadiationDeviceProfile['ecoFilingStatus'][] = ['已纳入辐射安全许可', '变更备案中', '待申报'];
      const allowedStatus: RadiationDeviceProfile['status'][] = ['在用', '停机校准', '封存待报废'];

      const deviceClass: RadiationDeviceClass = allowedClasses.includes(body.deviceClass)
        ? body.deviceClass
        : 'III类射线装置';
      const stabilityConclusion: RadiationDeviceProfile['stabilityConclusion'] = allowedConclusions.includes(
        body.stabilityConclusion
      )
        ? body.stabilityConclusion
        : '合格';
      const testDate = String(body.lastStabilityTestDate || todayStr()).slice(0, 10);
      const nextDate = String(body.nextStabilityTestDate || addMonths(testDate, 12)).slice(0, 10);

      if (!Array.isArray(store.deviceProfiles)) store.deviceProfiles = [];
      const existingIdx = store.deviceProfiles.findIndex(
        d => d.linkedEquipmentId === equipmentId || d.id === equipmentId
      );
      const prev = existingIdx >= 0 ? store.deviceProfiles[existingIdx] : null;
      const roomName = String(body.roomName || prev?.roomName || '待关联机房').trim();
      const matchedRoom = store.rooms.find(r => r.roomName === roomName || r.id === body.roomId);

      const nextRecord: RadiationDeviceProfile = {
        id: prev?.id || String(body.id || `RAD-DEV-${Date.now().toString().slice(-6)}`),
        linkedEquipmentId: String(body.linkedEquipmentId || prev?.linkedEquipmentId || equipmentId).trim(),
        isDualTrackMedical: body.isDualTrackMedical !== undefined ? Boolean(body.isDualTrackMedical) : (prev?.isDualTrackMedical ?? true),
        deviceName: String(body.deviceName || prev?.deviceName || equipmentId).trim(),
        model: String(body.model || prev?.model || '').trim(),
        sn: String(body.sn || prev?.sn || '').trim(),
        manufacturer: String(body.manufacturer || prev?.manufacturer || '').trim(),
        department: String(body.department || prev?.department || matchedRoom?.department || '医学影像科').trim(),
        roomId: matchedRoom?.id || String(body.roomId || prev?.roomId || ''),
        roomName: matchedRoom?.roomName || roomName,
        deviceClass,
        maxVoltageKv: Math.max(0, Number(body.maxVoltageKv ?? prev?.maxVoltageKv ?? 125) || 125),
        maxCurrentMa: Math.max(0, Number(body.maxCurrentMa ?? prev?.maxCurrentMa ?? 500) || 500),
        ecoFilingStatus: allowedEco.includes(body.ecoFilingStatus) ? body.ecoFilingStatus : (prev?.ecoFilingStatus || '已纳入辐射安全许可'),
        stabilityTestStandard: String(body.stabilityTestStandard || prev?.stabilityTestStandard || 'WS 519-2019 / WS 76-2020').trim(),
        stabilityAgency: String(body.stabilityAgency || prev?.stabilityAgency || '山东省职业卫生与放射防护检测中心').trim(),
        lastStabilityTestDate: testDate,
        nextStabilityTestDate: nextDate,
        stabilityConclusion,
        status: allowedStatus.includes(body.status) ? body.status : (prev?.status || '在用'),
        notes: body.notes !== undefined ? String(body.notes).trim() : prev?.notes
      };

      if (existingIdx >= 0) {
        store.deviceProfiles[existingIdx] = nextRecord;
      } else {
        store.deviceProfiles.unshift(nextRecord);
      }

      saveStore();
      audit.record({
        module: 'radiation_safety',
        action: 'record_radiation_device_test',
        entityType: 'RadiationDeviceProfile',
        entityId: nextRecord.linkedEquipmentId || nextRecord.id,
        entityName: nextRecord.deviceName,
        operatorName: getActorName(req),
        summary: `登记射线装置稳定性检测：${nextRecord.deviceName}（${nextRecord.deviceClass} · ${nextRecord.roomName}），结论 ${stabilityConclusion}，下次检测 ${nextDate}`
      });

      res.json({ success: true, data: nextRecord });
    }
  );

  // 17. 登记培训考核补考/复核成绩（同步全院设备培训总账与人员证书效期）
  app.patch(
    '/api/radiation-safety/training-sessions/:sessionId/attendees/:attendeeId',
    requireRbac(canManageRadiationOffice, '登记辐射培训考核补考成绩'),
    (req, res) => {
      const session = store.trainingSessions.find(s => s.id === req.params.sessionId);
      if (!session) return res.status(404).json({ success: false, error: '未找到该辐射培训场次' });
      const attendee = session.attendees.find(a => a.id === req.params.attendeeId);
      if (!attendee) return res.status(404).json({ success: false, error: '未找到该参训人员记录' });

      const body = req.body || {};
      const theory = Math.min(100, Math.max(0, Number(body.theoryScore ?? attendee.theoryScore) || 0));
      const practical = Math.min(100, Math.max(0, Number(body.practicalScore ?? attendee.practicalScore) || 0));
      const passed = theory >= 80 && practical >= 80;

      attendee.theoryScore = theory;
      attendee.practicalScore = practical;
      attendee.passed = passed;
      if (passed) {
        attendee.certNo = String(
          body.certNo || attendee.certNo || `RAD-CERT-${todayStr().slice(0, 4)}-${Date.now().toString().slice(-4)}`
        ).trim();
        if (body.certValidUntil) {
          attendee.certValidUntil = String(body.certValidUntil).slice(0, 10);
        } else if (!attendee.certValidUntil) {
          attendee.certValidUntil = addMonths(todayStr(), session.category === 'external_cert' ? 60 : 24);
        }
      }

      session.totalCount = session.attendees.length;
      session.passCount = session.attendees.filter(a => a.passed).length;
      session.passRate = session.totalCount > 0 ? Math.round((session.passCount / session.totalCount) * 100) : 100;

      // 同步回写人员证书效期
      if (attendee.passed) {
        const matched = store.workers.find(
          w =>
            (attendee.workerId && w.id === attendee.workerId) ||
            (attendee.employeeNo && w.employeeNo === attendee.employeeNo) ||
            w.staffName === attendee.name
        );
        if (matched) {
          if (attendee.certNo) matched.trainingCertNo = attendee.certNo;
          if (attendee.certValidUntil) matched.trainingCertValidUntil = attendee.certValidUntil;
          matched.updatedAt = nowStr();
        }
      }

      // 同步更新全院设备培训总账
      if (onSyncTrainingToHospitalLedger) {
        onSyncTrainingToHospitalLedger({
          id: session.syncedToHospitalTrainingId || `TRN-${session.id}`,
          sessionType: mapRadiationCategoryToHospitalTrainingType(session.category),
          title: `【辐射安全】${session.title}`,
          equipmentId: 'RADIATION-SAFETY',
          equipmentName: '放射防护与射线装置专项',
          department: session.department,
          trainingDate: session.trainingDate,
          durationHours: session.durationHours,
          location: session.location,
          trainerName: session.trainerName,
          trainerOrganization: session.organizer,
          courseSummary: session.summary,
          attendees: session.attendees.map(a => ({
            id: a.id,
            name: a.name,
            employeeNo: a.employeeNo,
            department: a.department,
            role: a.role,
            theoryScore: a.theoryScore,
            practicalScore: a.practicalScore,
            passed: a.passed,
            certNo: a.certNo,
            certValidUntil: a.certValidUntil
          })),
          createdBy: getActorName(req)
        });
      }

      saveStore();
      audit.record({
        module: 'radiation_safety',
        action: 'update_radiation_training_attendee',
        entityType: 'RadiationTrainingSession',
        entityId: session.id,
        entityName: `${attendee.name} (${session.title})`,
        operatorName: getActorName(req),
        summary: `登记补考/复核成绩：${attendee.name} 理论 ${theory} / 实操 ${practical}（${passed ? '考核合格' : '未通过'}）`
      });

      res.json({ success: true, data: { session, attendee } });
    }
  );

  // ============================================================================
  // 辐射检测往来单位（个人剂量检测单位 / 辐射场所检测单位）合同、发票、报告归档接口
  // ============================================================================

  // 18. 获取辐射检测机构资料列表（服务商仅可见自身 partnerId 归属记录）
  app.get(
    '/api/radiation-safety/partner-docs',
    requireRbac(canAccessPartnerDocs, '查看辐射检测机构合同发票与报告'),
    (req, res) => {
      const user = extractRequestUser(req);
      const role = resolveRoleArchetype(user);
      const isVendor = role === 'vendor';
      const requestedPartnerId = String(req.query?.partnerId || '').trim();
      const docType = String(req.query?.docType || '').trim();

      let list = Array.isArray(store.partnerDocuments) ? [...store.partnerDocuments] : [];

      if (isVendor) {
        const ownVendorId = String(user?.id || '').trim();
        list = list.filter(d => d.partnerId === ownVendorId);
      } else if (requestedPartnerId) {
        list = list.filter(d => d.partnerId === requestedPartnerId);
      }

      if (docType && docType !== 'all') {
        list = list.filter(d => d.docType === docType);
      }

      list.sort((a, b) => (b.uploadedAt || '').localeCompare(a.uploadedAt || ''));
      res.json({
        success: true,
        data: list.map(sanitizePartnerDocForClient)
      });
    }
  );

  // 19. 上传辐射检测单位合同 / 发票 / 个人剂量报告 / 辐射场所检测报告 / 机构资质
  app.post(
    '/api/radiation-safety/partner-docs',
    requireRbac(
      user => canManagePartnerDocs(user) || resolveRoleArchetype(user) === 'vendor',
      '上传辐射检测单位合同发票或检测报告'
    ),
    (req, res) => {
      try {
        const user = extractRequestUser(req);
        const role = resolveRoleArchetype(user);
        const isVendor = role === 'vendor';
        const body = req.body || {};

        // 严禁信任服务商客户端传入的 partnerId，强制从服务端已认证会话获取
        const partnerId = isVendor
          ? String(user?.id || '').trim()
          : String(body.partnerId || '').trim();

        if (!partnerId) {
          return res.status(400).json({ success: false, error: '请选择或指定所属检测机构' });
        }

        const tagInfo = resolvePartnerRadiationTags(partnerId);
        if (!tagInfo.tagged) {
          return res.status(isVendor ? 403 : 400).json({
            success: false,
            error: '该往来单位尚未标定为「个人剂量检测单位」或「辐射场所检测单位」，请先在往来单位管理中完成标定'
          });
        }

        const docType = String(body.docType || '').trim() as RadiationPartnerDocType;
        if (!ALLOWED_PARTNER_DOC_TYPES.includes(docType)) {
          return res.status(400).json({ success: false, error: '无效的资料类型' });
        }

        const title = String(body.title || '').trim().slice(0, 160);
        if (!title) {
          return res.status(400).json({ success: false, error: '请填写资料标题' });
        }

        const docNo = String(body.docNo || '').trim().slice(0, 80) || `DOC-${Date.now().toString().slice(-6)}`;
        const periodLabel = String(body.periodLabel || '').trim().slice(0, 60) || `${new Date().getFullYear()}年度`;
        const issueDate = String(body.issueDate || todayStr()).slice(0, 10);
        const notes = body.notes ? String(body.notes).trim().slice(0, 500) : undefined;
        let amount: number | undefined;
        if (body.amount !== undefined && body.amount !== null && String(body.amount).trim() !== '') {
          const num = Number(body.amount);
          if (!Number.isFinite(num) || num < 0 || num > 100000000) {
            return res.status(400).json({ success: false, error: '金额须为有效的非负数字' });
          }
          amount = Number(num.toFixed(2));
        }

        let serviceScope: 'personal_dosimetry' | 'site_radiation_testing' | 'both' = 'both';
        if (
          body.serviceScope === 'personal_dosimetry' ||
          body.serviceScope === 'site_radiation_testing' ||
          body.serviceScope === 'both'
        ) {
          serviceScope = body.serviceScope;
        } else if (tagInfo.tags.length === 1) {
          serviceScope = tagInfo.tags[0];
        }

        const id = `RPD-${Date.now().toString(36).toUpperCase()}`;
        const rawFileName = String(body.fileName || '').trim();
        const rawMimeType = String(body.mimeType || '').trim().toLowerCase();
        const rawBase64 = typeof body.fileBase64 === 'string' ? body.fileBase64.trim() : '';

        let storedFileName: string | undefined;
        let safeDisplayFileName = rawFileName ? path.basename(rawFileName).slice(0, 160) : `${title}.pdf`;
        let finalMimeType = rawMimeType || 'application/pdf';
        let fileSize = 0;

        if (rawBase64) {
          const safeExt = MIME_TO_SAFE_EXT[rawMimeType];
          if (!safeExt) {
            return res.status(400).json({
              success: false,
              error: '不支持的文件格式，请上传 PDF、JPG/PNG/WEBP 图片或 Word/Excel 文档'
            });
          }
          const cleanBase64 = rawBase64.includes(',')
            ? rawBase64.slice(rawBase64.indexOf(',') + 1)
            : rawBase64;
          const fileBuffer = Buffer.from(cleanBase64, 'base64');
          if (fileBuffer.length === 0) {
            return res.status(400).json({ success: false, error: '上传的文件内容为空' });
          }
          if (fileBuffer.length > MAX_PARTNER_DOC_BYTES) {
            return res.status(413).json({
              success: false,
              error: '单个附件不能超过 10 MB，请压缩后重新上传'
            });
          }

          storedFileName = `${id}${safeExt}`;
          const destPath = path.resolve(PARTNER_DOCS_DIR, storedFileName);
          if (!destPath.startsWith(PARTNER_DOCS_DIR + path.sep)) {
            return res.status(400).json({ success: false, error: '非法文件路径' });
          }
          fs.writeFileSync(destPath, fileBuffer);
          fileSize = fileBuffer.length;
          finalMimeType = rawMimeType;
          if (!rawFileName) {
            safeDisplayFileName = `${title}${safeExt}`;
          }
        } else {
          return res.status(400).json({ success: false, error: '请选择并上传电子附件文件（PDF/图片/Word/Excel）' });
        }

        const actor = getActorName(req);
        const now = nowStr();
        const partnerName =
          tagInfo.partnerName ||
          String(body.partnerName || user?.organization || user?.departmentName || partnerId).trim();

        const newDoc: RadiationPartnerDocument = {
          id,
          partnerId,
          partnerName,
          serviceScope,
          docType,
          title,
          docNo,
          periodLabel,
          amount,
          issueDate,
          fileName: safeDisplayFileName,
          mimeType: finalMimeType,
          fileSize,
          storedFileName,
          notes,
          uploadedBy: isVendor ? `${actor}（检测机构）` : actor,
          uploadedByRole: isVendor ? '签约服务商' : String(user?.role || '放射防护管理'),
          uploadedAt: now,
          reviewStatus: isVendor ? 'pending' : 'verified',
          reviewedBy: isVendor ? undefined : actor,
          reviewedAt: isVendor ? undefined : now,
          reviewNote: isVendor ? undefined : '院方防护办直接归档核验'
        };

        if (!Array.isArray(store.partnerDocuments)) {
          store.partnerDocuments = [];
        }
        store.partnerDocuments.unshift(newDoc);
        saveStore();

        audit.record({
          module: 'radiation_safety',
          action: 'upload_radiation_partner_doc',
          entityType: 'RadiationPartnerDocument',
          entityId: newDoc.id,
          entityName: `${partnerName} - ${title}`,
          operatorName: actor,
          summary: `上传辐射检测资料 [${docType}]：${title}（单号 ${docNo}，文件 ${safeDisplayFileName}）`
        });

        res.status(201).json({
          success: true,
          data: sanitizePartnerDocForClient(newDoc)
        });
      } catch (err: any) {
        console.error('[RadiationPartnerDocs Upload Error]', err);
        res.status(500).json({ success: false, error: err?.message || '文件上传失败，请稍后重试' });
      }
    }
  );

  // 20. 安全下载检测单位资料附件（含所有权与目录边界双重校验）
  app.get(
    '/api/radiation-safety/partner-docs/:id/download',
    requireRbac(canAccessPartnerDocs, '下载辐射检测机构附件'),
    (req, res) => {
      const user = extractRequestUser(req);
      const role = resolveRoleArchetype(user);
      const doc = (store.partnerDocuments || []).find(d => d.id === req.params.id);
      if (!doc) {
        return res.status(404).json({ success: false, error: '未找到该检测资料记录' });
      }
      if (role === 'vendor' && doc.partnerId !== String(user?.id || '').trim()) {
        return res.status(403).json({ success: false, error: '无权访问其他检测机构的资料附件' });
      }
      if (!doc.storedFileName) {
        return res.status(404).json({
          success: false,
          error: '该历史台账记录暂未关联电子扫描件，请先上传附件原件'
        });
      }

      const safeStored = path.basename(doc.storedFileName);
      const resolvedPath = path.resolve(PARTNER_DOCS_DIR, safeStored);
      if (!resolvedPath.startsWith(PARTNER_DOCS_DIR + path.sep) || !fs.existsSync(resolvedPath)) {
        return res.status(404).json({ success: false, error: '附件文件不存在或已清理' });
      }

      const safeDownloadName = path.basename(doc.fileName || safeStored).replace(/["\r\n]/g, '_');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Type', doc.mimeType || 'application/octet-stream');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename*=UTF-8''${encodeURIComponent(safeDownloadName)}`
      );
      return res.sendFile(resolvedPath);
    }
  );

  // 21. 医院防护办/财务核验检测机构提交的合同、发票、报告
  app.patch(
    '/api/radiation-safety/partner-docs/:id/review',
    requireRbac(canManagePartnerDocs, '核验辐射检测机构资料'),
    (req, res) => {
      const doc = (store.partnerDocuments || []).find(d => d.id === req.params.id);
      if (!doc) {
        return res.status(404).json({ success: false, error: '未找到该检测资料记录' });
      }
      const reviewStatus = String(req.body?.reviewStatus || '').trim();
      if (!['verified', 'rejected', 'pending'].includes(reviewStatus)) {
        return res.status(400).json({ success: false, error: '无效的核验状态' });
      }
      const reviewNote = String(req.body?.reviewNote || '').trim().slice(0, 300);
      if (reviewStatus === 'rejected' && !reviewNote) {
        return res.status(400).json({ success: false, error: '驳回资料时请填写退回整改说明' });
      }
      const actor = getActorName(req);
      doc.reviewStatus = reviewStatus as 'pending' | 'verified' | 'rejected';
      doc.reviewNote = reviewNote || (reviewStatus === 'verified' ? '资料核验通过已归档' : undefined);
      doc.reviewedBy = actor;
      doc.reviewedAt = nowStr();
      saveStore();

      audit.record({
        module: 'radiation_safety',
        action: 'review_radiation_partner_doc',
        entityType: 'RadiationPartnerDocument',
        entityId: doc.id,
        entityName: `${doc.partnerName} - ${doc.title}`,
        operatorName: actor,
        summary: `核验检测机构资料 [${reviewStatus}]：${doc.title}${reviewNote ? `（${reviewNote}）` : ''}`
      });

      res.json({ success: true, data: sanitizePartnerDocForClient(doc) });
    }
  );

  // 22. 删除辐射检测资料（医院管理员可删任意，服务商仅可撤回本人待审核记录）
  app.delete(
    '/api/radiation-safety/partner-docs/:id',
    requireRbac(
      user => canManagePartnerDocs(user) || resolveRoleArchetype(user) === 'vendor',
      '删除辐射检测机构资料'
    ),
    (req, res) => {
      const user = extractRequestUser(req);
      const role = resolveRoleArchetype(user);
      const list = store.partnerDocuments || [];
      const idx = list.findIndex(d => d.id === req.params.id);
      if (idx === -1) {
        return res.status(404).json({ success: false, error: '未找到该检测资料记录' });
      }
      const target = list[idx];
      if (role === 'vendor') {
        if (target.partnerId !== String(user?.id || '').trim()) {
          return res.status(403).json({ success: false, error: '无权删除其他机构的资料' });
        }
        if (target.reviewStatus === 'verified') {
          return res.status(403).json({ success: false, error: '医院已核验归档的资料不可由机构端自行删除' });
        }
      }

      if (target.storedFileName) {
        const safeStored = path.basename(target.storedFileName);
        const resolvedPath = path.resolve(PARTNER_DOCS_DIR, safeStored);
        if (resolvedPath.startsWith(PARTNER_DOCS_DIR + path.sep) && fs.existsSync(resolvedPath)) {
          try {
            fs.unlinkSync(resolvedPath);
          } catch {
            // ignore unlink error
          }
        }
      }

      list.splice(idx, 1);
      store.partnerDocuments = list;
      saveStore();

      audit.record({
        module: 'radiation_safety',
        action: 'delete_radiation_partner_doc',
        entityType: 'RadiationPartnerDocument',
        entityId: target.id,
        entityName: `${target.partnerName} - ${target.title}`,
        operatorName: getActorName(req),
        summary: `删除/撤回辐射检测资料：${target.title}（${target.docNo}）`
      });

      res.json({ success: true });
    }
  );
}
