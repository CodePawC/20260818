export type VisualPhotoAngle =
  | 'exterior'
  | 'color_ring'
  | 'tip_interface'
  | 'nameplate'
  | 'kit_case'
  | 'other';

export const VISUAL_ANGLE_LABELS: Record<VisualPhotoAngle, string> = {
  exterior: '整机外观全貌',
  color_ring: '色环与角度标识',
  tip_interface: '前端与接口细节',
  nameplate: '设备铭牌特写',
  kit_case: '收纳盒与成套位置',
  other: '其他补充角度'
};

export const VISUAL_ANGLE_HINTS: Record<VisualPhotoAngle, string> = {
  exterior: '展示设备整体轮廓、机身配色与形态比例',
  color_ring: '适用于光学视管色环颜色（绿/蓝/黄/红等）及 0°/30°/70° 标识',
  tip_interface: '展示工作端、冷光源接口、探头或接头细部特征',
  nameplate: '清晰拍摄品牌、型号、序列号(SN)及注册证号区域',
  kit_case: '记录消毒盒、推车位置或主机成套搭配关系',
  other: '其他有助于外观区分的特殊标记或划痕特征'
};

export interface EquipmentVisualReference {
  id: string;
  equipmentId: string;
  angle: VisualPhotoAngle;
  imageDataUrl: string;
  caption?: string;
  uploadedBy: string;
  uploadedAt: string;
  isPrimary?: boolean;
}

export interface EquipmentVisualProfile {
  equipmentId: string;
  instrumentType: string;
  scopeAngle?: string;
  colorRing?: string;
  shaftSpecs?: string;
  bodyColors: string[];
  distinctiveFeatures: string[];
  nameplateSummary?: string;
  updatedAt: string;
  updatedBy?: string;
}

export interface EquipmentVisualRecord {
  equipmentId: string;
  profile: EquipmentVisualProfile | null;
  references: EquipmentVisualReference[];
}

export interface VisualQueryFingerprint {
  instrumentCategory: string;
  suspectedName: string;
  suspectedBrand: string;
  suspectedModel: string;
  scopeAngle?: string;
  colorRing?: string;
  distinctiveCues: string[];
  readableText?: string;
  summary: string;
}

export interface VisualSearchCandidate {
  equipmentId: string;
  name: string;
  model: string;
  sn: string;
  department: string;
  category: string;
  assetNo: string;
  internalNo: string;
  manufacturer: string;
  status: string;
  score: number;
  confidenceLevel: 'high' | 'medium' | 'possible';
  matchReasons: string[];
  visualCuesMatched: string[];
  referenceImageUrl?: string;
  referenceAngle?: VisualPhotoAngle;
  referenceCount: number;
}

export interface VisualSearchResponse {
  queryFingerprint: VisualQueryFingerprint;
  candidates: VisualSearchCandidate[];
  modelUsed: string;
  comparedReferenceCount: number;
  scannedPoolCount: number;
}

export interface RoomDetectedDevice {
  tempId: string;
  detectedName: string;
  category: string;
  estimatedCount: number;
  locationInFrame: string;
  brandOrModelCue: string;
  visualFeatures: string;
  confidence: 'high' | 'medium' | 'low';
  matchedEquipmentIds: string[];
  suggestedStatus: 'matched' | 'surplus';
  matchReason?: string;
}

export interface RoomMissingBookItem {
  equipmentId: string;
  name: string;
  model: string;
  assetNo: string;
  sn: string;
  bookDepartment: string;
  bookLocation: string;
  status: string;
}

export interface RoomVisionStocktakeResponse {
  roomSummary: string;
  totalDetectedUnits: number;
  detectedDevices: RoomDetectedDevice[];
  missingBookItems: RoomMissingBookItem[];
  department: string;
  campaignId?: string;
  modelUsed: string;
  bookPoolCount: number;
}

export type NameplateFieldConfidence = 'high' | 'medium' | 'low';

export interface NameplateExtractedFields {
  name: string;
  model: string;
  sn: string;
  manufacturer: string;
  registrationNo: string;
  productionDate: string;
  categorySuggestion: string;
  voltageOrPower: string;
  visualSummary: string;
  scopeAngle?: string;
  colorRing?: string;
  distinctiveFeatures: string[];
  fieldConfidence: {
    name: NameplateFieldConfidence;
    model: NameplateFieldConfidence;
    sn: NameplateFieldConfidence;
    manufacturer: NameplateFieldConfidence;
    registrationNo: NameplateFieldConfidence;
    productionDate: NameplateFieldConfidence;
  };
  rawReadableText: string;
}

export interface NameplateDuplicateMatch {
  equipmentId: string;
  name: string;
  model: string;
  sn: string;
  department: string;
  assetNo: string;
}

export interface NameplateIntakeResponse {
  fields: NameplateExtractedFields;
  duplicateSnMatches: NameplateDuplicateMatch[];
  modelUsed: string;
}

export interface VisualLibraryOverviewItem {
  equipmentId: string;
  name: string;
  model: string;
  sn: string;
  department: string;
  category: string;
  assetNo: string;
  referenceCount: number;
  angles: VisualPhotoAngle[];
  primaryImageUrl?: string;
  profile: EquipmentVisualProfile | null;
  updatedAt?: string;
}

export interface PendingVisualBindingPhoto {
  angle: VisualPhotoAngle;
  imageDataUrl: string;
  caption?: string;
  isPrimary?: boolean;
}

export interface VisualActivityLogEntry {
  id: string;
  type: 'search' | 'room_stocktake' | 'nameplate_parse' | 'reference_upload';
  summary: string;
  department?: string;
  matchedEquipmentId?: string;
  matchedEquipmentName?: string;
  score?: number;
  count?: number;
  operatorName: string;
  createdAt: string;
}

