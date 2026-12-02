import {
  Activity,
  BatteryWarning,
  Cable,
  CheckCircle2,
  Cog,
  Cpu,
  Hand,
  LucideIcon,
  Thermometer,
  Wind,
  Wrench,
  Zap,
} from 'lucide-react';
import {
  FaultCategory,
  FaultResponsibilityType,
  FaultSeverityLevel,
} from '../types/dispatchTypes';

export interface FaultCauseMeta {
  id: FaultCategory;
  shortLabel: string;
  label: string;
  description: string;
  Icon: LucideIcon;
  color: string;
  bg: string;
  border: string;
  subCauses: string[];
}

export const FAULT_CAUSE_CATALOG: FaultCauseMeta[] = [
  {
    id: 'electrical_power',
    shortLabel: '电源/电路',
    label: '电源供电与电路主板',
    description: '电源模块烧毁、保险丝熔断、高压板/主板供电异常、无法开机',
    Icon: Zap,
    color: '#DC2626',
    bg: '#FEF2F2',
    border: '#FECACA',
    subCauses: ['电源板/开关电源故障', '保险丝熔断跳闸', '主板供电异常', '无法开机/黑屏无电', '电源插座/接触不良'],
  },
  {
    id: 'battery_power',
    shortLabel: '电池衰减',
    label: '蓄电池老化与充电回路',
    description: '内置蓄电池容量衰减、充不进电、断电即关机、电池报警',
    Icon: BatteryWarning,
    color: '#EA580C',
    bg: '#FFF7ED',
    border: '#FED7AA',
    subCauses: ['内置电池容量衰减', '电池鼓包老化需更换', '充电回路板故障', '脱网续航骤降/自熄', '电量虚标报警'],
  },
  {
    id: 'accessory_cable',
    shortLabel: '探头/线缆',
    label: '导联线缆与探头附件',
    description: '心电导联断裂、血氧探头失灵、超声探头暗道、袖带/连接线破损',
    Icon: Cable,
    color: '#E11D48',
    bg: '#FFF1F2',
    border: '#FECDD3',
    subCauses: ['心电/血氧导联线断裂', '超声探头晶振受损/暗道', 'NIBP袖带接口漏气', '探头插头针脚松动虚接', '电极/脚踏开关失灵'],
  },
  {
    id: 'mechanical_wear',
    shortLabel: '机械磨损',
    label: '机械传动与结构部件',
    description: '电机异响卡滞、泵头齿轮磨损、门锁支架断裂、脚轮与按键损耗',
    Icon: Cog,
    color: '#C2410C',
    bg: '#FFF7ED',
    border: '#FDBA74',
    subCauses: ['电机/滑块卡滞异响', '泵头/齿轮传动磨损', '门锁/锁扣/支架破损', '控制按键/旋钮失灵', '脚轮/床体升降机构松动'],
  },
  {
    id: 'gas_fluid_circuit',
    shortLabel: '气液管路',
    label: '气路液路与阀体密封',
    description: '呼气阀漏气、负压抽吸不足、液路管路堵塞、密封圈老化渗漏',
    Icon: Wind,
    color: '#0284C7',
    bg: '#F0F9FF',
    border: '#BAE6FD',
    subCauses: ['呼气阀/呼吸回路漏气', '气道压力/负压不足', '液路结晶堵塞/进样异常', '密封圈/电磁阀老化漏液', '湿化器/氧浓度配比异常'],
  },
  {
    id: 'optical_sensor',
    shortLabel: '传感/光路',
    label: '传感器、光路与精度漂移',
    description: '流量传感器/氧电池失效、光路污染、球管/探测器故障、校准超差',
    Icon: Activity,
    color: '#4F46E5',
    bg: '#EEF2FF',
    border: '#C7D2FE',
    subCauses: ['流量/压力传感器漂移', '氧电池耗尽需更换', '光路镜头污染/光源衰减', 'X射线球管/探测器异常', '输出能量/计量精度超差'],
  },
  {
    id: 'software_system',
    shortLabel: '系统/显示',
    label: '软件死机、显示与通讯',
    description: '系统卡死蓝屏、错误代码锁机、触摸屏花屏失灵、HIS/PACS 通讯中断',
    Icon: Cpu,
    color: '#7C3AED',
    bg: '#F5F3FF',
    border: '#DDD6FE',
    subCauses: ['系统死机/重启报错代码', '触摸屏漂移/液晶花屏', 'PACS/HIS 网络通讯中断', '主控固件/数据库异常', '内存/存储硬盘损坏'],
  },
  {
    id: 'environment',
    shortLabel: '温控/环境',
    label: '散热温控与环境供电干扰',
    description: '散热风扇停转过热、压缩机制冷偏差、保护接地不良、温湿度电磁干扰',
    Icon: Thermometer,
    color: '#D97706',
    bg: '#FFFBEB',
    border: '#FDE68A',
    subCauses: ['散热风扇停转/滤网堵尘过热', '冷链压缩机/温控探头偏差', '保护接地不良/电磁干扰', '机房温湿度/电压波动超标'],
  },
  {
    id: 'user_operation',
    shortLabel: '操作/外损',
    label: '临床误操作与外力受损',
    description: '临床参数误设、推车跌落碰撞、药液/消毒液渗入进液、耗材装错',
    Icon: Hand,
    color: '#B45309',
    bg: '#FEFCE8',
    border: '#FDE047',
    subCauses: ['临床报警/模式参数误设', '设备跌落/外力撞击破损', '消毒液/药液渗入内部进液', '专机耗材安装未到位', '非故障假报警（现场指导）'],
  },
  {
    id: 'pm_calibration',
    shortLabel: '定保/计量',
    label: '预防性保养与周期计量',
    description: '计划性预防维护(PM)、电气安全复测、法定计量强检与周期校准',
    Icon: Wrench,
    color: '#2563EB',
    bg: '#EFF6FF',
    border: '#BFDBFE',
    subCauses: ['季度/年度预防性维护(PM)', 'GB 9706.1 电气安全质控', '国家法定强检/周期校准', '滤网/易损件预防性更换'],
  },
];

export const NORMAL_STATUS_VISUAL = {
  id: 'normal' as const,
  shortLabel: '运行正常',
  label: '运行正常',
  Icon: CheckCircle2,
  color: '#059669',
  bg: '#F0FDF4',
  border: '#BBF7D0',
};

export const FAULT_CAUSE_MAP: Record<FaultCategory, FaultCauseMeta> = FAULT_CAUSE_CATALOG.reduce(
  (acc, item) => {
    acc[item.id] = item;
    return acc;
  },
  {} as Record<FaultCategory, FaultCauseMeta>
);

export const FAULT_SEVERITY_OPTIONS: Array<{
  value: FaultSeverityLevel;
  label: string;
  shortLabel: string;
  color: string;
}> = [
  { value: 'full_downtime', label: '完全停机 · 无法临床使用', shortLabel: '完全停机', color: '#DC2626' },
  { value: 'degraded', label: '降级运行 · 部分功能受限', shortLabel: '降级运行', color: '#EA580C' },
  { value: 'intermittent', label: '偶发报错 · 暂不影响主功能', shortLabel: '偶发报警', color: '#D97706' },
  { value: 'preventive', label: '预防排查 · 隐患前置处置', shortLabel: '预防排查', color: '#2563EB' },
];

export const FAULT_RESPONSIBILITY_OPTIONS: Array<{
  value: FaultResponsibilityType;
  label: string;
}> = [
  { value: 'natural_wear', label: '自然老化与正常损耗' },
  { value: 'consumable_life', label: '易损附件/耗材寿命到期' },
  { value: 'user_operation', label: '临床误操作/外力进液受损' },
  { value: 'oem_defect', label: '原厂质量/固件设计缺陷' },
  { value: 'environment', label: '院内供电/温湿度环境因素' },
];

export const TEST_INSTRUMENT_PRESETS: string[] = [
  'Fluke ESA620 电气安全分析仪',
  'Fluke VT650 呼吸机气流分析仪',
  'Fluke ProSim 8 生命体征模拟器',
  'Fluke Impulse 7000DP 除颤分析仪',
  'Fluke IDA-5 输液泵测试仪',
  '数字万用表 / 示波器',
  '原厂自检程序与标准体模',
];

export function getFaultCauseMeta(category?: FaultCategory): FaultCauseMeta {
  if (category && FAULT_CAUSE_MAP[category]) {
    return FAULT_CAUSE_MAP[category];
  }
  return FAULT_CAUSE_MAP.mechanical_wear;
}

export function getFaultSeverityLabel(level?: FaultSeverityLevel): string {
  return FAULT_SEVERITY_OPTIONS.find((o) => o.value === level)?.shortLabel || '未分级';
}

export function getFaultResponsibilityLabel(resp?: FaultResponsibilityType): string {
  return FAULT_RESPONSIBILITY_OPTIONS.find((o) => o.value === resp)?.label || '待归因';
}

export function inferFaultCategoryFromText(
  text?: string,
  explicitCategory?: FaultCategory
): FaultCategory {
  if (explicitCategory && FAULT_CAUSE_MAP[explicitCategory]) {
    return explicitCategory;
  }
  const raw = (text || '').trim();
  if (/电池|蓄电池|充电|电量|续航/.test(raw)) return 'battery_power';
  if (/导联|探头|线缆|袖带|电极|血氧夹|插头|接口松|连接线/.test(raw)) return 'accessory_cable';
  if (/漏气|漏水|漏液|气路|负压|抽吸|堵塞|阀门|供氧|湿化|气压|液路|水路/.test(raw))
    return 'gas_fluid_circuit';
  if (/电源|供电|开机|无法启动|不开机|高压|主板|保险丝|短路|黑屏无电|电源板/.test(raw))
    return 'electrical_power';
  if (/传感器|氧电池|流量|光路|激光|波长|漂移|读数|误差|波形|球管|探测器/.test(raw))
    return 'optical_sensor';
  if (/死机|蓝屏|报错|软件|系统|通讯|网络|触摸屏|花屏|显示|屏裂/.test(raw))
    return 'software_system';
  if (/过热|散热|风扇|温度|温控|冰箱|压缩机|制冷|接地|环境/.test(raw))
    return 'environment';
  if (/误操作|摔落|跌落|进液|碰撞|人为|参数设置|假故障/.test(raw))
    return 'user_operation';
  if (/保养|巡检|计量|检定|校准|PM/.test(raw)) return 'pm_calibration';
  if (/电机|齿轮|轴承|泵头|支架|脚轮|门锁|卡滞|异响|磨损|断裂|破裂|机械|升降|按键/.test(raw))
    return 'mechanical_wear';

  return 'mechanical_wear';
}
