import type { MedicalEquipment } from '../types';
import type { EngineeringWorkOrder } from '../types/dispatchTypes';
import type { VendorCollaborationOrder } from '../types/vendorCollaborationTypes';

const PLACEHOLDER_SN_SET = new Set([
  '',
  '-',
  '--',
  '/',
  '无',
  '暂无',
  '未知',
  '待补充',
  '待补录',
  'n/a',
  'na',
  'none',
  'null',
  'undefined',
  '0'
]);

const normalizeToken = (value?: string | null): string =>
  String(value || '').trim().toLowerCase();

/**
 * 判断设备序列号 (SN) 是否为可用于唯一匹配的真实有效编号，
 * 过滤掉空值、“无”、“/”、“N/A”及过短占位符，避免不同设备间误串单。
 */
export function isMeaningfulEquipmentSn(sn?: string | null): boolean {
  const normalized = normalizeToken(sn);
  if (normalized.length < 4) return false;
  if (PLACEHOLDER_SN_SET.has(normalized)) return false;
  return true;
}

/**
 * 严格判定一条工程派工单是否归属于指定设备：
 * 1. 若工单已记录 equipmentId，则仅以 equipmentId 精确相等为准，绝不因院内序号（如默认 "1"）或同名跨设备串单；
 * 2. 若历史遗留工单缺少 equipmentId，则仅允许通过真实有效的 SN 精确匹配，
 *    或在同科室 + 同品名 + 同院内序号且无冲突 SN 时兜底匹配。
 */
export function isWorkOrderForEquipment(
  order: Pick<EngineeringWorkOrder, 'equipmentId' | 'equipmentSn' | 'internalNo' | 'equipmentName' | 'department'>,
  equipment: Pick<MedicalEquipment, 'id' | 'sn' | 'internalNo' | 'name' | 'department'>
): boolean {
  const orderEqId = String(order.equipmentId || '').trim();
  const targetEqId = String(equipment.id || '').trim();

  if (orderEqId) {
    return Boolean(targetEqId) && orderEqId === targetEqId;
  }

  // 历史无 equipmentId 工单的安全兜底
  if (
    isMeaningfulEquipmentSn(equipment.sn) &&
    isMeaningfulEquipmentSn(order.equipmentSn) &&
    normalizeToken(equipment.sn) === normalizeToken(order.equipmentSn)
  ) {
    return true;
  }

  const orderInternalNo = String(order.internalNo || '').trim();
  const targetInternalNo = String(equipment.internalNo || '').trim();
  const orderName = String(order.equipmentName || '').trim();
  const targetName = String(equipment.name || '').trim();
  const orderDept = String(order.department || '').trim();
  const targetDept = String(equipment.department || '').trim();

  if (
    !isMeaningfulEquipmentSn(order.equipmentSn) &&
    orderInternalNo &&
    targetInternalNo &&
    orderInternalNo === targetInternalNo &&
    orderName &&
    targetName &&
    orderName === targetName &&
    orderDept &&
    targetDept &&
    orderDept === targetDept
  ) {
    return true;
  }

  return false;
}

/**
 * 严格判定一条外协维保协同单是否归属于指定设备：
 * 1. 若协同单已记录 equipmentId，则仅以 equipmentId 精确相等为准；
 * 2. 若协同单未记录 equipmentId，则优先按已确认归属本设备的 workOrderId 匹配，
 *    其次按真实有效 SN 精确匹配，绝不使用 workOrderId.includes(internalNo) 或设备名模糊包含。
 */
export function isVendorOrderForEquipment(
  vendorOrder: Pick<
    VendorCollaborationOrder,
    'equipmentId' | 'equipmentSerialNo' | 'workOrderId' | 'equipmentName' | 'equipmentDept'
  >,
  equipment: Pick<MedicalEquipment, 'id' | 'sn' | 'name' | 'department'>,
  matchedWorkOrderIds?: Set<string>
): boolean {
  const voEqId = String(vendorOrder.equipmentId || '').trim();
  const targetEqId = String(equipment.id || '').trim();

  if (voEqId) {
    return Boolean(targetEqId) && voEqId === targetEqId;
  }

  if (vendorOrder.workOrderId && matchedWorkOrderIds?.has(vendorOrder.workOrderId)) {
    return true;
  }

  if (
    isMeaningfulEquipmentSn(equipment.sn) &&
    isMeaningfulEquipmentSn(vendorOrder.equipmentSerialNo) &&
    normalizeToken(equipment.sn) === normalizeToken(vendorOrder.equipmentSerialNo)
  ) {
    return true;
  }

  return false;
}
