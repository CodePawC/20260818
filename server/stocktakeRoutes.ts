import type { Express, RequestHandler } from 'express';
import fs from 'fs';
import path from 'path';
import type { MedicalEquipment } from '../src/types';
import type {
  StocktakeCampaign,
  StocktakeCampaignSummary,
  StocktakeItemRecord,
  StocktakeItemStatus,
  StocktakeSurplusRecord
} from '../src/types/stocktakeTypes';
import {
  canApproveFinanceOrAuditByPolicy,
  canManageMasterDataByPolicy,
  resolveRoleArchetype,
  type UserIdentityLike
} from '../src/utils/rbacPolicy';
import { normalizeYuanExact, sumYuanToFen, fenToYuan } from '../src/utils/moneyPrecision';

import type { BusinessAuditEngine } from './businessAuditEngine';

export interface StocktakeRouteDeps {
  dataDir: string;
  requireRbac: (
    predicate: (user: UserIdentityLike | null) => boolean,
    actionLabel: string
  ) => RequestHandler;
  extractRequestUser: (req: any) => UserIdentityLike | null;
  getEquipment: () => MedicalEquipment[];
  setEquipment: (next: MedicalEquipment[]) => void;
  audit?: BusinessAuditEngine;
}

const atomicWriteJson = (filePath: string, data: unknown) => {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const tmp = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf-8');
  fs.renameSync(tmp, filePath);
};

const computeSummary = (campaign: StocktakeCampaign): StocktakeCampaignSummary => {
  const items = Array.isArray(campaign.items) ? campaign.items : [];
  const surplusItems = Array.isArray(campaign.surplusItems) ? campaign.surplusItems : [];
  const totalBookCount = items.length;
  const totalBookValue = fenToYuan(sumYuanToFen(items.map(i => Number(i.bookValue) || 0)));
  let matchedCount = 0;
  let relocatedCount = 0;
  let missingCount = 0;
  let unverifiedCount = 0;
  let resolvedDiscrepancyCount = 0;
  let unresolvedDiscrepancyCount = 0;

  for (const it of items) {
    if (it.status === 'matched') matchedCount++;
    else if (it.status === 'relocated') {
      relocatedCount++;
      if (it.resolved) resolvedDiscrepancyCount++;
      else unresolvedDiscrepancyCount++;
    } else if (it.status === 'missing') {
      missingCount++;
      if (it.resolved) resolvedDiscrepancyCount++;
      else unresolvedDiscrepancyCount++;
    } else {
      unverifiedCount++;
    }
  }
  for (const sp of surplusItems) {
    if (sp.resolved) resolvedDiscrepancyCount++;
    else unresolvedDiscrepancyCount++;
  }

  const verifiedCount = totalBookCount - unverifiedCount;
  const completionRatePct =
    totalBookCount > 0 ? Math.round((verifiedCount / totalBookCount) * 1000) / 10 : 100;

  return {
    totalBookCount,
    totalBookValue,
    verifiedCount,
    unverifiedCount,
    matchedCount,
    relocatedCount,
    missingCount,
    surplusCount: surplusItems.length,
    resolvedDiscrepancyCount,
    unresolvedDiscrepancyCount,
    completionRatePct
  };
};

const buildItemsFromEquipment = (
  equipment: MedicalEquipment[],
  scopeType: 'hospital' | 'department',
  targetDepartment?: string
): StocktakeItemRecord[] => {
  return equipment
    .filter(eq => {
      if (eq.status === '停用/报废') return false;
      if (scopeType === 'department' && targetDepartment) {
        return eq.department === targetDepartment;
      }
      return true;
    })
    .map(eq => ({
      equipmentId: eq.id,
      assetNo: eq.assetNo || eq.id,
      sn: eq.sn || '',
      name: eq.name,
      model: eq.model || '',
      bookDepartment: eq.department || '未分配科室',
      bookLocation: eq.location || eq.usageLocation || '科室库房',
      bookValue: normalizeYuanExact(eq.purchasePrice || 0),
      status: 'unverified' as StocktakeItemStatus
    }));
};

export function registerStocktakeRoutes(app: Express, deps: StocktakeRouteDeps) {
  const { dataDir, requireRbac, extractRequestUser, getEquipment, setEquipment, audit } = deps;
  const STORE_FILE = path.join(dataDir, 'stocktake_campaigns_store.json');

  const canOperateStocktake = (user: UserIdentityLike | null): boolean =>
    Boolean(user) && resolveRoleArchetype(user) !== 'vendor';

  const canManageCampaignAndResolve = (user: UserIdentityLike | null): boolean =>
    Boolean(user) &&
    (canManageMasterDataByPolicy(user) ||
      canApproveFinanceOrAuditByPolicy(user) ||
      resolveRoleArchetype(user) === 'engineer');

  const loadCampaigns = (): StocktakeCampaign[] => {
    try {
      if (fs.existsSync(STORE_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(STORE_FILE, 'utf-8'));
        if (Array.isArray(parsed)) return parsed;
      }
    } catch (err) {
      console.error('[Stocktake] Failed reading store:', err);
    }
    const year = new Date().getFullYear();
    const initialItems = buildItemsFromEquipment(getEquipment(), 'hospital');
    // Pre-mark a realistic initial subset so hospital leadership immediately sees a live annual campaign
    const nowStr = new Date().toISOString().replace('T', ' ').slice(0, 16);
    const seededItems = initialItems.map((it, idx) => {
      if (idx < Math.min(3, Math.floor(initialItems.length / 2))) {
        return {
          ...it,
          status: 'matched' as StocktakeItemStatus,
          actualDepartment: it.bookDepartment,
          actualLocation: it.bookLocation,
          verifyMethod: 'qr_scan' as const,
          verifiedBy: '系统盘点专员',
          verifiedAt: nowStr
        };
      }
      return it;
    });
    const seed: StocktakeCampaign[] = [
      {
        id: `STK-${year}-ANNUAL-01`,
        title: `${year}年度全院医疗设备固定资产清查盘点`,
        fiscalYear: year,
        scopeType: 'hospital',
        status: 'in_progress',
        createdBy: '设备资产管理科',
        createdAt: nowStr,
        deadlineDate: `${year}-12-20`,
        items: seededItems,
        surplusItems: []
      }
    ];
    try {
      atomicWriteJson(STORE_FILE, seed);
    } catch {}
    return seed;
  };

  let campaigns: StocktakeCampaign[] = loadCampaigns();

  const persist = () => {
    atomicWriteJson(STORE_FILE, campaigns);
  };

  // 1. 获取全部盘点批次（含统计汇总）
  app.get(
    '/api/stocktake/campaigns',
    requireRbac(canOperateStocktake, '查询固定资产清查盘点批次'),
    (_req, res) => {
      try {
        const enriched = campaigns.map(c => ({
          ...c,
          summary: computeSummary(c)
        }));
        res.json({ success: true, count: enriched.length, data: enriched });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
      }
    }
  );

  // 2. 新建年度/专项盘点批次（自动从当前在账有效台账快照）
  app.post(
    '/api/stocktake/campaigns',
    requireRbac(canManageCampaignAndResolve, '创建固定资产清查盘点批次'),
    (req, res) => {
      try {
        const reqUser = extractRequestUser(req);
        const {
          title,
          fiscalYear,
          scopeType = 'hospital',
          targetDepartment,
          deadlineDate
        } = req.body || {};

        const yearNum = Number(fiscalYear) || new Date().getFullYear();
        const normalizedScope = scopeType === 'department' ? 'department' : 'hospital';
        const deptStr = normalizedScope === 'department' ? String(targetDepartment || '').trim() : undefined;
        if (normalizedScope === 'department' && !deptStr) {
          return res.status(400).json({ success: false, error: '按科室盘点时必须指定目标科室' });
        }

        const items = buildItemsFromEquipment(getEquipment(), normalizedScope, deptStr);
        if (items.length === 0) {
          return res.status(400).json({ success: false, error: '所选范围内暂无在账有效设备可生成盘点任务' });
        }

        const nowStr = new Date().toISOString().replace('T', ' ').slice(0, 16);
        const campaign: StocktakeCampaign = {
          id: `STK-${yearNum}-${Date.now().toString().slice(-5)}`,
          title:
            String(title || '').trim() ||
            (normalizedScope === 'department'
              ? `${yearNum}年度【${deptStr}】固定资产专项清查`
              : `${yearNum}年度全院医疗设备固定资产清查盘点`),
          fiscalYear: yearNum,
          scopeType: normalizedScope,
          targetDepartment: deptStr,
          status: 'in_progress',
          createdBy: String(reqUser?.name || '资产管理员'),
          createdAt: nowStr,
          deadlineDate: String(deadlineDate || `${yearNum}-12-25`).slice(0, 10),
          items,
          surplusItems: []
        };

        campaigns = [campaign, ...campaigns];
        persist();
        res.json({ success: true, data: { ...campaign, summary: computeSummary(campaign) } });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
      }
    }
  );

  // 3. 逐台扫码/核验在位状态（支持 equipmentId / assetNo / sn 匹配）
  app.post(
    '/api/stocktake/campaigns/:id/verify-item',
    requireRbac(canOperateStocktake, '执行资产盘点扫码在位核验'),
    (req, res) => {
      try {
        const reqUser = extractRequestUser(req);
        const campaignId = String(req.params.id || '').trim();
        const idx = campaigns.findIndex(c => c.id === campaignId);
        if (idx < 0) {
          return res.status(404).json({ success: false, error: '未找到指定盘点批次' });
        }
        const campaign = campaigns[idx];
        if (campaign.status === 'completed') {
          return res.status(400).json({ success: false, error: '该盘点批次已归档结案，不可再修改核验记录' });
        }

        const {
          equipmentId,
          scanCode,
          status,
          actualDepartment,
          actualLocation,
          verifyMethod = 'manual_check',
          discrepancyNote
        } = req.body || {};

        const validStatuses: StocktakeItemStatus[] = ['matched', 'relocated', 'missing', 'unverified'];
        if (!validStatuses.includes(status)) {
          return res.status(400).json({ success: false, error: '盘点核验结果状态无效' });
        }

        const needle = String(equipmentId || scanCode || '').trim().toLowerCase();
        if (!needle) {
          return res.status(400).json({ success: false, error: '请提供设备编号、资产号或序列号' });
        }

        const itemIdx = campaign.items.findIndex(
          it =>
            it.equipmentId.toLowerCase() === needle ||
            it.assetNo.toLowerCase() === needle ||
            (it.sn && it.sn.toLowerCase() === needle)
        );
        if (itemIdx < 0) {
          return res.status(404).json({
            success: false,
            error: `盘点清单中未找到匹配编码【${equipmentId || scanCode}】的在账资产，若系账外实物请使用「盘盈登记」`
          });
        }

        const existing = campaign.items[itemIdx];
        const nowStr = new Date().toISOString().replace('T', ' ').slice(0, 16);
        const updatedItem: StocktakeItemRecord = {
          ...existing,
          status,
          actualDepartment:
            status === 'relocated'
              ? String(actualDepartment || '').trim() || existing.bookDepartment
              : status === 'matched'
                ? existing.bookDepartment
                : undefined,
          actualLocation:
            status === 'relocated'
              ? String(actualLocation || '').trim() || existing.bookLocation
              : status === 'matched'
                ? existing.bookLocation
                : undefined,
          verifyMethod: verifyMethod === 'qr_scan' ? 'qr_scan' : 'manual_check',
          verifiedBy: status === 'unverified' ? undefined : String(reqUser?.name || '盘点员'),
          verifiedAt: status === 'unverified' ? undefined : nowStr,
          discrepancyNote: discrepancyNote !== undefined ? String(discrepancyNote).trim() : existing.discrepancyNote,
          resolved: status === 'matched' || status === 'unverified' ? undefined : false
        };

        const nextItems = [...campaign.items];
        nextItems[itemIdx] = updatedItem;
        const updatedCampaign: StocktakeCampaign = {
          ...campaign,
          items: nextItems
        };
        campaigns[idx] = updatedCampaign;
        persist();

        res.json({
          success: true,
          item: updatedItem,
          data: { ...updatedCampaign, summary: computeSummary(updatedCampaign) }
        });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
      }
    }
  );

  // 4. 登记账外实物（盘盈）
  app.post(
    '/api/stocktake/campaigns/:id/surplus',
    requireRbac(canOperateStocktake, '登记资产盘盈账外实物'),
    (req, res) => {
      try {
        const reqUser = extractRequestUser(req);
        const campaignId = String(req.params.id || '').trim();
        const idx = campaigns.findIndex(c => c.id === campaignId);
        if (idx < 0) {
          return res.status(404).json({ success: false, error: '未找到指定盘点批次' });
        }
        const campaign = campaigns[idx];
        if (campaign.status === 'completed') {
          return res.status(400).json({ success: false, error: '该盘点批次已归档结案' });
        }

        const { name, model, sn, foundDepartment, foundLocation, estimatedValue, remark } = req.body || {};
        if (!name || !String(name).trim() || !foundDepartment || !String(foundDepartment).trim()) {
          return res.status(400).json({ success: false, error: '盘盈设备名称和发现科室为必填项' });
        }

        const nowStr = new Date().toISOString().replace('T', ' ').slice(0, 16);
        const surplus: StocktakeSurplusRecord = {
          id: `SURP-${Date.now().toString().slice(-6)}`,
          name: String(name).trim(),
          model: String(model || '待核定型号').trim(),
          sn: sn ? String(sn).trim() : undefined,
          foundDepartment: String(foundDepartment).trim(),
          foundLocation: String(foundLocation || '现场实盘位置').trim(),
          estimatedValue: normalizeYuanExact(estimatedValue || 0),
          foundBy: String(reqUser?.name || '盘点员'),
          foundAt: nowStr,
          remark: remark ? String(remark).trim() : undefined,
          resolved: false
        };

        const updatedCampaign: StocktakeCampaign = {
          ...campaign,
          surplusItems: [surplus, ...(campaign.surplusItems || [])]
        };
        campaigns[idx] = updatedCampaign;
        persist();

        res.json({
          success: true,
          surplus,
          data: { ...updatedCampaign, summary: computeSummary(updatedCampaign) }
        });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
      }
    }
  );

  // 5. 差异核销与台账纠偏反写（移位反写设备主台账科室/位置，盘亏标记待核销说明，支持结案归档）
  app.post(
    '/api/stocktake/campaigns/:id/resolve',
    requireRbac(canManageCampaignAndResolve, '核销资产盘点差异并反写台账'),
    (req, res) => {
      try {
        const reqUser = extractRequestUser(req);
        const campaignId = String(req.params.id || '').trim();
        const idx = campaigns.findIndex(c => c.id === campaignId);
        if (idx < 0) {
          return res.status(404).json({ success: false, error: '未找到指定盘点批次' });
        }
        const campaign = campaigns[idx];
        const {
          equipmentId,
          surplusId,
          action = 'update_ledger_location',
          resolutionNote = '',
          finalizeCampaign = false
        } = req.body || {};

        const nowStr = new Date().toISOString().replace('T', ' ').slice(0, 16);
        const operator = String(reqUser?.name || '资产审核员');
        let ledgerUpdatedCount = 0;

        let nextItems = [...campaign.items];
        let nextSurplus = [...(campaign.surplusItems || [])];

        if (equipmentId) {
          const itemIdx = nextItems.findIndex(it => it.equipmentId === equipmentId);
          if (itemIdx < 0) {
            return res.status(404).json({ success: false, error: '未找到指定盘点明细项' });
          }
          const targetItem = nextItems[itemIdx];

          if (targetItem.status === 'relocated' && action === 'update_ledger_location') {
            const eqList = [...getEquipment()];
            const eqIdx = eqList.findIndex(e => e.id === targetItem.equipmentId);
            if (eqIdx >= 0) {
              const eq = eqList[eqIdx];
              const newDept = targetItem.actualDepartment || eq.department;
              const newLoc = targetItem.actualLocation || eq.location;
              eqList[eqIdx] = {
                ...eq,
                department: newDept,
                location: newLoc,
                usageLocation: newLoc,
                statusLogs: [
                  {
                    id: `STK-LOG-${Date.now()}`,
                    equipmentId: eq.id,
                    oldStatus: eq.status,
                    newStatus: eq.status,
                    reason: `年度资产清查(${campaign.id})移位纠偏：${eq.department}/${eq.location} → ${newDept}/${newLoc}${resolutionNote ? `（${resolutionNote}）` : ''}`,
                    operator,
                    timestamp: nowStr
                  },
                  ...(Array.isArray(eq.statusLogs) ? eq.statusLogs : [])
                ]
              };
              setEquipment(eqList);
              ledgerUpdatedCount++;
            }
          }

          nextItems[itemIdx] = {
            ...targetItem,
            resolved: true,
            resolutionAction: action,
            resolvedBy: operator,
            resolvedAt: nowStr,
            resolutionNote: String(resolutionNote || '').trim() || '已完成盘点差异核销处理'
          };
        }

        if (surplusId) {
          const sIdx = nextSurplus.findIndex(s => s.id === surplusId);
          if (sIdx < 0) {
            return res.status(404).json({ success: false, error: '未找到指定盘盈记录' });
          }
          nextSurplus[sIdx] = {
            ...nextSurplus[sIdx],
            resolved: true,
            resolutionNote: String(resolutionNote || '').trim() || '已移交资产科补录固定资产台账'
          };
        }

        let nextStatus = campaign.status;
        let completedAt = campaign.completedAt;
        let completedBy = campaign.completedBy;
        if (finalizeCampaign) {
          nextStatus = 'completed';
          completedAt = nowStr;
          completedBy = operator;
        }

        const updatedCampaign: StocktakeCampaign = {
          ...campaign,
          status: nextStatus,
          completedAt,
          completedBy,
          items: nextItems,
          surplusItems: nextSurplus
        };
        campaigns[idx] = updatedCampaign;
        persist();

        audit?.record({
          module: 'stocktake',
          action: finalizeCampaign ? 'FINALIZE_STOCKTAKE_CAMPAIGN' : 'RESOLVE_STOCKTAKE_DIFF',
          entityType: 'StocktakeCampaign',
          entityId: updatedCampaign.id,
          entityName: updatedCampaign.title,
          operatorName: operator,
          operatorRole: '资产清查审核',
          summary: finalizeCampaign
            ? `正式完结清查盘点批次【${updatedCampaign.title}】${ledgerUpdatedCount > 0 ? `，同步更新 ${ledgerUpdatedCount} 台设备台账位置` : ''}`
            : `核销盘点差异（${equipmentId || surplusId || '批次处理'}），动作：${action || '核销确认'}${ledgerUpdatedCount > 0 ? '，已同步更新主台账位置' : ''}`,
          beforeSnapshot: { status: campaign.status },
          afterSnapshot: { status: updatedCampaign.status, ledgerUpdatedCount }
        });

        res.json({
          success: true,
          ledgerUpdatedCount,
          data: { ...updatedCampaign, summary: computeSummary(updatedCampaign) }
        });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
      }
    }
  );
}
