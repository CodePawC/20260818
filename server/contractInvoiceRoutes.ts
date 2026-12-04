import express from 'express';
import fs from 'fs';
import path from 'path';
import { GoogleGenAI, Type } from '@google/genai';
import type { MedicalEquipment } from '../src/types';
import type {
  ProcurementContractRecord,
  ProcurementInvoiceRecord
} from '../src/types/contractInvoiceTypes';
import type { HospitalProjectRecord } from '../src/types/hospitalProjectLedgerTypes';
import type { ApprovalApplication } from '../src/types/approvalTypes';
import type { BiddingProject } from '../src/types/vendorCollaborationTypes';
import type { CaoliaoWritebackStore } from './caoliaoWritebackEngine';
import {
  INITIAL_PROCUREMENT_CONTRACTS,
  INITIAL_PROCUREMENT_INVOICES,
  evaluateProjectForContractInvoice,
  computeContractWithStats,
  validateInvoiceIntegrity,
  buildProjectClosureSummaries,
  amountToChineseCurrency,
  normalizeInvoiceNumber
} from '../src/utils/contractInvoiceEngine';
import { extractChineseEInvoiceFromPdfBuffer } from '../src/utils/chineseEInvoicePdfParser';
import { enrichEquipmentWithMasterData } from '../src/utils/masterData';
import { batchAssignPureNumericInternalNos } from '../src/utils/internalNoGenerator';
import {
  canViewProjectLedgerByPolicy,
  canOperateProjectLedgerByPolicy,
  canAddEquipmentByPolicy,
  type UserIdentityLike
} from '../src/utils/rbacPolicy';
import {
  yuanToFen,
  fenToYuan,
  fenToYuanString,
  sumYuanToFen,
  normalizeYuanExact
} from '../src/utils/moneyPrecision';

export interface ContractInvoiceRouterDeps {
  dataDir: string;
  requireRbac: (
    checkFn: (user: UserIdentityLike | null) => boolean,
    actionLabel: string
  ) => express.RequestHandler;
  extractRequestUser: (req: express.Request) => UserIdentityLike | null;
  getMergedProjectLedger: () => HospitalProjectRecord[];
  findMergedProjectById: (id: string) => HospitalProjectRecord | undefined;
  upsertDynamicProjectRecord: (record: HospitalProjectRecord) => HospitalProjectRecord;
  sanitizeEquipmentItem: (item: MedicalEquipment) => MedicalEquipment;
  enqueueCaoliaoDomainWriteback: (
    input: Omit<Parameters<CaoliaoWritebackStore['enqueueAndExecute']>[0], 'policy' | 'scenarioRoutes' | 'configApiKey'>
  ) => Promise<unknown>;
  getEquipment: () => MedicalEquipment[];
  setEquipment: (next: MedicalEquipment[]) => void;
  getApprovals: () => ApprovalApplication[];
  getVendorCollabOrders: () => any[];
  getBiddingProjects: () => BiddingProject[];
  onCreateAcceptanceForIntake?: (
    eq: MedicalEquipment,
    contract: ProcurementContractRecord,
    operatorName: string
  ) => {
    gate: import('../src/types/lifecycleLoopTypes').EquipmentCommissioningGate;
    dossier: import('../src/types').EquipmentAcceptanceDossier;
  };
  onUpsertInboundVoucherForIntake?: (
    eq: MedicalEquipment,
    contract: ProcurementContractRecord,
    operatorName: string,
    opts?: {
      valuationBasis?: import('../src/types/fixedAssetInboundTypes').AssetValuationBasis;
      fundingSource?: import('../src/types/fixedAssetInboundTypes').AssetFundingSource;
      isBulkPurchase?: boolean;
      isUpgradeToExisting?: boolean;
      quantity?: number;
    }
  ) => import('../src/types/fixedAssetInboundTypes').FixedAssetInboundVoucher;
}

function atomicWriteJson(filePath: string, data: unknown): void {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmpPath, filePath);
}

export function registerContractInvoiceRoutes(
  app: express.Express,
  deps: ContractInvoiceRouterDeps
): void {
  const {
    dataDir,
    requireRbac,
    extractRequestUser,
    getMergedProjectLedger,
    findMergedProjectById,
    upsertDynamicProjectRecord,
    sanitizeEquipmentItem,
    enqueueCaoliaoDomainWriteback,
    getEquipment,
    setEquipment,
    getApprovals,
    getVendorCollabOrders,
    getBiddingProjects,
    onCreateAcceptanceForIntake,
    onUpsertInboundVoucherForIntake
  } = deps;

  const CONTRACTS_FILE = path.join(dataDir, 'procurement_contracts_store.json');
  const INVOICES_FILE = path.join(dataDir, 'procurement_invoices_store.json');

  function loadPersistentContracts(): ProcurementContractRecord[] {
    try {
      if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
      if (fs.existsSync(CONTRACTS_FILE)) {
        const raw = fs.readFileSync(CONTRACTS_FILE, 'utf8');
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (err) {
      console.error('[Storage] Error loading contracts:', err);
    }
    return [...INITIAL_PROCUREMENT_CONTRACTS];
  }

  function savePersistentContracts(data: ProcurementContractRecord[]) {
    try {
      atomicWriteJson(CONTRACTS_FILE, data);
    } catch (err) {
      console.error('[Storage] Error saving contracts:', err);
    }
  }

  function loadPersistentInvoices(): ProcurementInvoiceRecord[] {
    try {
      if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
      if (fs.existsSync(INVOICES_FILE)) {
        const raw = fs.readFileSync(INVOICES_FILE, 'utf8');
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (err) {
      console.error('[Storage] Error loading invoices:', err);
    }
    return [...INITIAL_PROCUREMENT_INVOICES];
  }

  function savePersistentInvoices(data: ProcurementInvoiceRecord[]) {
    try {
      atomicWriteJson(INVOICES_FILE, data);
    } catch (err) {
      console.error('[Storage] Error saving invoices:', err);
    }
  }

  let contractsStore: ProcurementContractRecord[] = loadPersistentContracts();
  let invoicesStore: ProcurementInvoiceRecord[] = loadPersistentInvoices();

  // 19B-2. 合同与发票全链条闭环管理接口（强绑定前置审批/项目台账/预批，禁止孤儿合同与孤儿发票）
  app.get(
    '/api/contract-invoice/overview',
    requireRbac(canViewProjectLedgerByPolicy, '查看合同与发票闭环管理台账'),
    (_req, res) => {
      try {
        const mergedProjects = getMergedProjectLedger();
        const evalCtx = {
          approvals: getApprovals(),
          vendorOrders: getVendorCollabOrders(),
          biddingProjects: getBiddingProjects()
        };
        const contractsWithStats = contractsStore.map(c => computeContractWithStats(c, invoicesStore));
        const projectClosures = buildProjectClosureSummaries(
          mergedProjects,
          contractsStore,
          invoicesStore,
          evalCtx
        );

        const totalContractFen = sumYuanToFen(contractsWithStats.map(c => c.totalAmount));
        const totalInvoicedFen = sumYuanToFen(invoicesStore.map(i => i.totalAmount));
        const contractInvoicedFen = sumYuanToFen(contractsWithStats.map(c => c.invoicedAmount));
        const totalContractAmount = fenToYuan(totalContractFen);
        const totalInvoicedAmount = fenToYuan(totalInvoicedFen);
        const pendingContractBalance = fenToYuan(Math.max(0, totalContractFen - contractInvoicedFen));
        const closedProjectCount = projectClosures.filter(p => p.closureStage === 'closed').length;
        const eligibleProjectCount = projectClosures.filter(p => p.prerequisite.canCreateContract).length;

        res.json({
          success: true,
          data: {
            contracts: contractsWithStats,
            invoices: invoicesStore,
            projectClosures,
            stats: {
              contractCount: contractsWithStats.length,
              invoiceCount: invoicesStore.length,
              totalContractAmount,
              totalInvoicedAmount,
              pendingContractBalance,
              closedProjectCount,
              eligibleProjectCount,
              totalProjectCount: mergedProjects.length
            }
          }
        });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
      }
    }
  );

  app.post(
    '/api/contracts',
    requireRbac(canOperateProjectLedgerByPolicy, '登记关联合同'),
    (req, res) => {
      try {
        const user = extractRequestUser(req);
        const body = req.body || {};
        const contractNo = String(body.contractNo || '').trim();
        const contractName = String(body.contractName || '').trim();
        const linkedProjectIds: string[] = Array.isArray(body.linkedProjectIds)
          ? Array.from(new Set(body.linkedProjectIds.map((x: any) => String(x).trim()).filter(Boolean)))
          : [];
        const totalAmount = Number(body.totalAmount || 0);

        if (!contractNo || !contractName) {
          return res.status(400).json({ success: false, error: '请填写完整的合同编号与合同名称' });
        }
        if (linkedProjectIds.length === 0) {
          return res.status(422).json({
            success: false,
            error: '合规强阻断：原则上禁止录入孤儿合同，必须至少关联 1 个已完成审批与预批的设备项目台账记录'
          });
        }
        if (!Number.isFinite(totalAmount) || totalAmount <= 0) {
          return res.status(400).json({ success: false, error: '合同总金额必须大于 ¥0' });
        }
        const dupContract = contractsStore.find(
          c => c.contractNo.trim().toUpperCase() === contractNo.toUpperCase()
        );
        if (dupContract) {
          return res.status(409).json({
            success: false,
            error: `合同编号 ${contractNo} 已存在（${dupContract.contractName}），禁止重复建档`
          });
        }

        const evalCtx = {
          approvals: getApprovals(),
          vendorOrders: getVendorCollabOrders(),
          biddingProjects: getBiddingProjects()
        };
        const resolvedProjects: HospitalProjectRecord[] = [];
        for (const pid of linkedProjectIds) {
          const proj = findMergedProjectById(pid);
          if (!proj) {
            return res.status(404).json({ success: false, error: `未找到关联项目台账 #${pid}` });
          }
          const prereq = evaluateProjectForContractInvoice(proj, evalCtx);
          if (!prereq.canCreateContract) {
            return res.status(422).json({
              success: false,
              error: `合规强阻断：项目 #${proj.id}（${proj.projectName}）前置手续未齐备，禁止签建合同`,
              blockingReasons: prereq.blockingReasons
            });
          }
          resolvedProjects.push(proj);
        }

        const primaryProj = resolvedProjects[0];
        const primaryPrereq = evaluateProjectForContractInvoice(primaryProj, evalCtx);
        const nowTimestamp = new Date().toISOString().replace('T', ' ').slice(0, 16);
        const today = nowTimestamp.slice(0, 10);

        const newContract: ProcurementContractRecord = {
          id: `CON-${Date.now().toString().slice(-8)}`,
          contractNo,
          contractName,
          contractType: body.contractType || 'maintenance_service',
          linkedProjectIds,
          primaryProjectId: primaryProj.id,
          primaryProjectName: primaryProj.projectName,
          department: String(body.department || primaryProj.department || '医疗设备科').trim(),
          approvalDocNo: String(body.approvalDocNo || primaryPrereq.approvalDocLabel).trim(),
          preApprovalDocNo: String(body.preApprovalDocNo || primaryPrereq.preApprovalDocLabel).trim(),
          vendorName: String(body.vendorName || primaryProj.vendor?.companyName || '').trim(),
          vendorCreditCode: String(body.vendorCreditCode || primaryProj.vendor?.creditCode || '').trim(),
          vendorContact: String(body.vendorContact || primaryProj.vendor?.contactPerson || '').trim(),
          vendorPhone: String(body.vendorPhone || primaryProj.vendor?.contactPhone || '').trim(),
          vendorBankName: String(body.vendorBankName || primaryProj.vendor?.bankName || '').trim(),
          vendorBankAccount: String(body.vendorBankAccount || primaryProj.vendor?.bankAccount || '').trim(),
          totalAmount: normalizeYuanExact(totalAmount),
          signedDate: String(body.signedDate || today).trim(),
          startDate: String(body.startDate || today).trim(),
          endDate: String(body.endDate || today).trim(),
          paymentTerms: String(body.paymentTerms || '验收合格并开具正规增值税发票后电汇支付').trim(),
          status: 'active',
          attachmentName: body.attachmentName ? String(body.attachmentName).slice(0, 200) : undefined,
          attachmentUrl:
            typeof body.attachmentUrl === 'string' &&
            (body.attachmentUrl.startsWith('/assets/') ||
              body.attachmentUrl.startsWith('data:application/pdf;base64,') ||
              /^data:image\/(png|jpeg|jpg|webp);base64,/i.test(body.attachmentUrl))
              ? body.attachmentUrl
              : undefined,
          attachmentMimeType: body.attachmentMimeType ? String(body.attachmentMimeType) : undefined,
          remarks: body.remarks ? String(body.remarks).trim() : '',
          createdBy: user?.name || '台账管理员',
          createdAt: nowTimestamp,
          updatedAt: nowTimestamp
        };

        contractsStore.unshift(newContract);
        savePersistentContracts(contractsStore);

        // 回写关联项目的文档计数与审计追踪
        resolvedProjects.forEach(proj => {
          const updatedProj: HospitalProjectRecord = {
            ...proj,
            relatedDocsCount: Number(proj.relatedDocsCount || 0) + 1,
            complianceDossier: proj.complianceDossier
              ? {
                  ...proj.complianceDossier,
                  auditTrail: [
                    {
                      id: `AUD-CON-${Date.now()}`,
                      timestamp: nowTimestamp,
                      operatorName: user?.name || '台账管理员',
                      operatorRole: user?.role || '设备科',
                      action: '关联合同建档',
                      detail: `已登记正式合同 ${newContract.contractNo}（${newContract.contractName}，总额 ¥${newContract.totalAmount.toFixed(2)}）`
                    },
                    ...(proj.complianceDossier.auditTrail || [])
                  ]
                }
              : undefined
          };
          upsertDynamicProjectRecord(updatedProj);
        });

        res.status(201).json({
          success: true,
          data: computeContractWithStats(newContract, invoicesStore)
        });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
      }
    }
  );

  app.put(
    '/api/contracts/:id',
    requireRbac(canOperateProjectLedgerByPolicy, '更新合同状态与信息'),
    (req, res) => {
      try {
        const { id } = req.params;
        const idx = contractsStore.findIndex(c => c.id === id);
        if (idx < 0) {
          return res.status(404).json({ success: false, error: '未找到指定合同档案' });
        }
        const patch = req.body || {};
        const current = contractsStore[idx];
        const nextContract: ProcurementContractRecord = {
          ...current,
          status: patch.status || current.status,
          paymentTerms: patch.paymentTerms !== undefined ? String(patch.paymentTerms) : current.paymentTerms,
          remarks: patch.remarks !== undefined ? String(patch.remarks) : current.remarks,
          updatedAt: new Date().toISOString().replace('T', ' ').slice(0, 16)
        };
        contractsStore[idx] = nextContract;
        savePersistentContracts(contractsStore);
        res.json({
          success: true,
          data: computeContractWithStats(nextContract, invoicesStore)
        });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
      }
    }
  );

  app.delete(
    '/api/contracts/:id',
    requireRbac(canOperateProjectLedgerByPolicy, '删除合同档案'),
    (req, res) => {
      try {
        const { id } = req.params;
        const linkedInv = invoicesStore.filter(inv => inv.contractId === id);
        if (linkedInv.length > 0) {
          return res.status(422).json({
            success: false,
            error: `禁止删除：该合同下已关联 ${linkedInv.length} 张已核销发票，须保留完整审计链`
          });
        }
        const before = contractsStore.length;
        contractsStore = contractsStore.filter(c => c.id !== id);
        if (contractsStore.length === before) {
          return res.status(404).json({ success: false, error: '未找到指定合同档案' });
        }
        savePersistentContracts(contractsStore);
        res.json({ success: true, deletedId: id });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
      }
    }
  );

  // 采购合同验收 → 一键自动建账入库生成正式医疗器械台账（防重复并建立合同↔资产双向溯源）
  app.post(
    '/api/contracts/:id/intake-equipment',
    requireRbac(canAddEquipmentByPolicy, '采购合同验收自动入库建账'),
    (req, res) => {
      try {
        const { id } = req.params;
        const contractIdx = contractsStore.findIndex(c => c.id === id);
        if (contractIdx === -1) {
          return res.status(404).json({ success: false, error: '未找到指定采购合同' });
        }
        const contract = contractsStore[contractIdx];
        const body = req.body || {};
        const reqUser = extractRequestUser(req);
        const operatorName = reqUser?.name || String(body.operatorName || '医工资产管理员').trim();

        const name = String(body.name || contract.contractName || contract.primaryProjectName || '').trim();
        if (!name) {
          return res.status(400).json({ success: false, error: '入库设备名称不能为空' });
        }

        const rawQty = Number(body.quantity ?? 1);
        const quantity = Number.isInteger(rawQty) && rawQty >= 1 && rawQty <= 50 ? rawQty : 1;
        const unitPriceFen =
          body.unitPrice !== undefined && body.unitPrice !== null && body.unitPrice !== ''
            ? Math.max(0, yuanToFen(body.unitPrice))
            : Math.round(yuanToFen(contract.totalAmount) / quantity);
        const unitPrice = fenToYuan(unitPriceFen);
        const department = String(body.department || contract.department || '医疗设备科').trim();
        const model = String(body.model || '标准配置').trim();
        const manufacturer = String(body.manufacturer || contract.vendorName || '原厂制造').trim();
        const category = String(body.category || '临床诊疗设备').trim();
        const location = String(body.location || `${department}使用区`).trim();
        const snPrefix = String(body.snPrefix || '').trim();
        const registrationNo = String(body.registrationNo || '').trim();
        const today = new Date().toISOString().split('T')[0];
        const purchaseDate = String(body.purchaseDate || contract.signedDate || today).trim();
        const warrantyUntil = String(body.warrantyUntil || contract.endDate || '2029-12-31').trim();
        const nowStr = new Date().toLocaleString('zh-CN', { hour12: false });

        const assetOwnership = String(body.assetOwnership || '医院自有').trim();
        const valuationBasis = body.valuationBasis || undefined;
        const fundingSource = body.fundingSource || '医院自筹';
        const isBulkPurchase = Boolean(body.isBulkPurchase);
        const isUpgradeToExisting = Boolean(body.isUpgradeToExisting);
        const rawCreated: MedicalEquipment[] = [];
        const createdVouchers: import('../src/types/fixedAssetInboundTypes').FixedAssetInboundVoucher[] = [];
        for (let i = 0; i < quantity; i++) {
          const seqSuffix = quantity > 1 ? `-${String(i + 1).padStart(2, '0')}` : '';
          const equipId = `EQ-HT-${Date.now().toString().slice(-6)}${quantity > 1 ? String(i + 1).padStart(2, '0') : ''}`;
          const sn = snPrefix
            ? `${snPrefix}${seqSuffix}`
            : `SN-${contract.contractNo.replace(/[^A-Za-z0-9]/g, '').slice(-8) || Date.now().toString().slice(-6)}${seqSuffix}`;

          const candidate: MedicalEquipment = {
            id: equipId,
            assetNo: `ZC-${new Date().getFullYear()}-${equipId.slice(-6)}`,
            assetOwnership,
            codeId: '',
            internalNo: '',
            sn,
            name,
            model,
            categoryNo: '',
            category,
            level1No: '',
            level1Category: '',
            level2No: '',
            level2Category: '',
            registrationNo,
            department,
            building: '',
            floor: '',
            nursePhone: '',
            usageLocation: location,
            manager: operatorName,
            status: '维护保养中',
            commissioningStatus: 'pending_acceptance',
            purchaseDate,
            manufactureDate: purchaseDate,
            enableDate: today,
            productValidity: '10',
            purchasePrice: unitPrice,
            manufacturer,
            supplier: contract.vendorName,
            contractNo: contract.contractNo,
            warrantyUntil,
            lastMaintenanceDate: today,
            nextMaintenanceDate: warrantyUntil,
            location,
            repairCount: 0,
            repairRecords: [],
            statusLogs: [
              {
                id: `LOG-INTAKE-${Date.now()}-${i}`,
                equipmentId: equipId,
                oldStatus: '维护保养中',
                newStatus: '维护保养中',
                reason: `采购合同到货建账（待验收门禁：需依次完成开箱清点、性能检测、临床培训与五方会签后转固启用；合同 ${contract.contractNo}，供应商：${contract.vendorName}）`,
                operator: operatorName,
                timestamp: nowStr
              }
            ]
          };
          const enriched = enrichEquipmentWithMasterData(sanitizeEquipmentItem(candidate), undefined, true);
          if (onCreateAcceptanceForIntake) {
            const { gate, dossier } = onCreateAcceptanceForIntake(enriched, contract, operatorName);
            enriched.commissioningGate = gate;
            enriched.commissioningStatus = gate.status;
            enriched.acceptanceDossier = dossier;
          }
          if (onUpsertInboundVoucherForIntake) {
            const voucher = onUpsertInboundVoucherForIntake(enriched, contract, operatorName, {
              valuationBasis,
              fundingSource,
              isBulkPurchase,
              isUpgradeToExisting,
              quantity
            });
            enriched.fixedAssetInboundVoucherNo = voucher.voucherNo;
            enriched.fixedAssetDecision = voucher.decision;
            createdVouchers.push(voucher);
          }
          rawCreated.push(enriched);
        }

        const currentEquipment = getEquipment();
        const assigned = batchAssignPureNumericInternalNos(rawCreated, currentEquipment);
        setEquipment([...assigned, ...currentEquipment]);

        const prevIds = Array.isArray(contract.intakedEquipmentIds) ? contract.intakedEquipmentIds : [];
        const mergedIds = [...prevIds, ...assigned.map(e => e.id)];
        const updatedContract: ProcurementContractRecord = {
          ...contract,
          intakedEquipmentIds: mergedIds,
          intakedCount: mergedIds.length,
          intakedAt: nowStr,
          intakedBy: operatorName,
          updatedAt: nowStr
        };
        contractsStore[contractIdx] = updatedContract;
        savePersistentContracts(contractsStore);

        // 异步将新入库资产写入草料双向队列
        assigned.forEach(eq => {
          void enqueueCaoliaoDomainWriteback({
            scenario: 'equipment_ledger',
            eventAction: 'contract_acceptance_intake',
            eventLabel: `合同验收自动入库：${eq.name}`,
            businessEntityId: eq.id,
            businessTitle: `${eq.name} (${eq.assetNo}) 采购验收入库建账`,
            equipmentId: eq.id,
            equipmentName: eq.name,
            equipmentModel: eq.model,
            department: eq.department,
            rawFields: {
              equipmentId: eq.id,
              assetNo: eq.assetNo,
              status: eq.status,
              department: eq.department,
              contractNo: contract.contractNo,
              supplier: contract.vendorName,
              purchasePrice: String(eq.purchasePrice),
              operatedAt: nowStr
            },
            mobilePreviewLines: [
              { label: '入库来源', value: `合同 ${contract.contractNo}`, emphasis: 'accent' },
              { label: '资产编号', value: eq.assetNo },
              { label: '归属科室', value: eq.department },
              { label: '验收人员', value: operatorName }
            ],
            operatorName,
            operatorRole: reqUser?.role || '医学工程科'
          });
        });

        res.json({
          success: true,
          data: assigned,
          contract: updatedContract,
          vouchers: createdVouchers
        });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
      }
    }
  );

  app.post(
    '/api/invoices',
    requireRbac(canOperateProjectLedgerByPolicy, '登记与核验发票'),
    (req, res) => {
      try {
        const user = extractRequestUser(req);
        const body = req.body || {};
        const bindingMode: 'contract' | 'small_project_direct' =
          body.bindingMode === 'small_project_direct' ? 'small_project_direct' : 'contract';
        const projectId = String(body.projectId || '').trim();
        const contractId = body.contractId ? String(body.contractId).trim() : undefined;

        const project = projectId ? findMergedProjectById(projectId) : undefined;
        const contract = contractId ? contractsStore.find(c => c.id === contractId) : undefined;
        const evalCtx = {
          approvals: getApprovals(),
          vendorOrders: getVendorCollabOrders(),
          biddingProjects: getBiddingProjects()
        };
        const projectPrereq = project ? evaluateProjectForContractInvoice(project, evalCtx) : null;

        const amountWithoutTax = Number(body.amountWithoutTax || 0);
        const taxRate = Number(body.taxRate ?? 0.06);
        const taxAmount = Number(body.taxAmount || 0);
        const totalAmount = Number(body.totalAmount || 0);
        const invoiceNumber = normalizeInvoiceNumber(body.invoiceNumber);

        const integrity = validateInvoiceIntegrity({
          bindingMode,
          projectPrereq,
          contract,
          noContractExemptionReason: body.noContractExemptionReason,
          invoiceNumber,
          buyerName: String(body.buyerName || ''),
          buyerTaxId: String(body.buyerTaxId || ''),
          amountWithoutTax,
          taxAmount,
          totalAmount,
          existingInvoices: invoicesStore
        });

        if (!integrity.valid || !project || !projectPrereq) {
          return res.status(422).json({
            success: false,
            error: integrity.errors[0] || '发票合规校验未通过，禁止入账',
            errors: integrity.errors,
            checks: integrity.checks
          });
        }

        const nowTimestamp = new Date().toISOString().replace('T', ' ').slice(0, 16);
        const today = nowTimestamp.slice(0, 10);

        const newInvoice: ProcurementInvoiceRecord = {
          id: `INV-${Date.now().toString().slice(-8)}`,
          bindingMode,
          projectId: project.id,
          projectName: project.projectName,
          department: project.department,
          contractId: bindingMode === 'contract' ? contract?.id : undefined,
          contractNo: bindingMode === 'contract' ? contract?.contractNo : undefined,
          contractName: bindingMode === 'contract' ? contract?.contractName : undefined,
          noContractExemptionReason:
            bindingMode === 'small_project_direct' ? String(body.noContractExemptionReason || '').trim() : undefined,
          invoiceType: body.invoiceType || '电子发票（普通发票）',
          invoiceCode: String(body.invoiceCode || '').trim(),
          invoiceNumber,
          invoiceDate: String(body.invoiceDate || today).trim(),
          buyerName: String(body.buyerName || '').trim(),
          buyerTaxId: String(body.buyerTaxId || '').trim().toUpperCase(),
          buyerAddressPhone: body.buyerAddressPhone ? String(body.buyerAddressPhone).trim() : undefined,
          buyerBankAccount: body.buyerBankAccount ? String(body.buyerBankAccount).trim() : undefined,
          sellerName: String(body.sellerName || contract?.vendorName || project.vendor?.companyName || '').trim(),
          sellerTaxId: String(body.sellerTaxId || contract?.vendorCreditCode || project.vendor?.creditCode || '').trim().toUpperCase(),
          sellerAddressPhone: body.sellerAddressPhone ? String(body.sellerAddressPhone).trim() : undefined,
          sellerBankAccount: body.sellerBankAccount ? String(body.sellerBankAccount).trim() : undefined,
          itemName: String(body.itemName || project.projectName).trim(),
          specification: body.specification ? String(body.specification).trim() : undefined,
          unit: body.unit ? String(body.unit).trim() : '次',
          quantity: Number(body.quantity || 1),
          unitPrice: normalizeYuanExact(body.unitPrice || amountWithoutTax),
          amountWithoutTax: normalizeYuanExact(amountWithoutTax),
          taxRate: Number(taxRate),
          taxAmount: normalizeYuanExact(taxAmount),
          totalAmount: normalizeYuanExact(totalAmount),
          totalAmountChinese: String(body.totalAmountChinese || '').trim() || amountToChineseCurrency(normalizeYuanExact(totalAmount)),
          issuer: body.issuer ? String(body.issuer).trim() : undefined,
          remarks: body.remarks ? String(body.remarks).trim() : '',
          fileName: body.fileName ? String(body.fileName).slice(0, 200) : undefined,
          fileUrl:
            typeof body.fileUrl === 'string' &&
            (body.fileUrl.startsWith('/assets/') ||
              body.fileUrl.startsWith('data:application/pdf;base64,') ||
              /^data:image\/(png|jpeg|jpg|webp);base64,/i.test(body.fileUrl))
              ? body.fileUrl
              : undefined,
          fileMimeType: body.fileMimeType ? String(body.fileMimeType) : undefined,
          verificationChecks: integrity.checks,
          paymentStatus: '已核验待付款',
          paymentVoucherNo: body.paymentVoucherNo ? String(body.paymentVoucherNo).trim() : '',
          createdBy: user?.name || '台账管理员',
          createdAt: nowTimestamp,
          verifiedBy: user?.name || '台账管理员',
          verifiedAt: nowTimestamp
        };

        invoicesStore.unshift(newInvoice);
        savePersistentInvoices(invoicesStore);

        // 更新关联合同的核销状态
        if (contract) {
          const statsAfter = computeContractWithStats(contract, invoicesStore);
          contractsStore = contractsStore.map(c =>
            c.id === contract.id ? { ...c, status: statsAfter.status, updatedAt: nowTimestamp } : c
          );
          savePersistentContracts(contractsStore);
        }

        // 回写关联项目台账的发票汇总（全程整数「分」零误差聚合）
        const projectInvoices = invoicesStore.filter(inv => inv.projectId === project.id);
        const totalProjInvoicedFen = sumYuanToFen(projectInvoices.map(i => i.totalAmount));
        const totalProjPreTaxFen = sumYuanToFen(projectInvoices.map(i => i.amountWithoutTax));
        const totalProjTaxFen = sumYuanToFen(projectInvoices.map(i => i.taxAmount));
        const totalProjInvoiced = fenToYuan(totalProjInvoicedFen);
        const totalProjPreTax = fenToYuan(totalProjPreTaxFen);
        const totalProjTax = fenToYuan(totalProjTaxFen);
        const updatedProj: HospitalProjectRecord = {
          ...project,
          relatedDocsCount: Number(project.relatedDocsCount || 0) + 1,
          invoice: {
            ...project.invoice,
            invoiceNumber: projectInvoices.map(i => i.invoiceNumber).join(' / '),
            invoiceCode: newInvoice.invoiceCode || project.invoice.invoiceCode || '全电发票无代码',
            amountWithoutTax: totalProjPreTax,
            taxRate: newInvoice.taxRate,
            taxAmount: totalProjTax,
            totalAmount: totalProjInvoiced,
            totalAmountChinese: amountToChineseCurrency(totalProjInvoiced),
            invoiceDate: newInvoice.invoiceDate,
            taxCheckStatus: 'verified',
            taxCheckTime: nowTimestamp,
            paymentStatus: '财务核销中'
          },
          complianceDossier: project.complianceDossier
            ? {
                ...project.complianceDossier,
                auditTrail: [
                  {
                    id: `AUD-INV-${Date.now()}`,
                    timestamp: nowTimestamp,
                    operatorName: user?.name || '台账管理员',
                    operatorRole: user?.role || '设备科',
                    action: '电子发票查重核验入账',
                    detail: `已登记发票 ${newInvoice.invoiceNumber}（¥${fenToYuanString(yuanToFen(newInvoice.totalAmount))}，${newInvoice.remarks || newInvoice.itemName}），累计开票 ¥${fenToYuanString(totalProjInvoicedFen)}`
                  },
                  ...(project.complianceDossier.auditTrail || [])
                ]
              }
            : undefined
        };
        upsertDynamicProjectRecord(updatedProj);

        res.status(201).json({
          success: true,
          data: newInvoice
        });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
      }
    }
  );

  app.put(
    '/api/invoices/:id/payment-status',
    requireRbac(canOperateProjectLedgerByPolicy, '更新发票核销与付款状态'),
    (req, res) => {
      try {
        const { id } = req.params;
        const idx = invoicesStore.findIndex(inv => inv.id === id);
        if (idx < 0) {
          return res.status(404).json({ success: false, error: '未找到指定发票记录' });
        }
        const { paymentStatus, paymentVoucherNo } = req.body || {};
        const allowedStatuses = ['待核验', '已核验待付款', '财务核销中', '已支付归档'];
        if (!allowedStatuses.includes(paymentStatus)) {
          return res.status(400).json({ success: false, error: '无效的核销付款状态' });
        }
        const updated: ProcurementInvoiceRecord = {
          ...invoicesStore[idx],
          paymentStatus,
          paymentVoucherNo: paymentVoucherNo !== undefined ? String(paymentVoucherNo).trim() : invoicesStore[idx].paymentVoucherNo
        };
        invoicesStore[idx] = updated;
        savePersistentInvoices(invoicesStore);

        // 若同一项目下所有发票均已支付归档，同步更新项目台账付款状态
        const proj = findMergedProjectById(updated.projectId);
        if (proj) {
          const allProjInvs = invoicesStore.filter(i => i.projectId === proj.id);
          const allPaid = allProjInvs.length > 0 && allProjInvs.every(i => i.paymentStatus === '已支付归档');
          upsertDynamicProjectRecord({
            ...proj,
            invoice: {
              ...proj.invoice,
              paymentStatus: allPaid ? '已支付电汇' : '财务核销中',
              paymentDocNo: updated.paymentVoucherNo || proj.invoice.paymentDocNo
            }
          });
        }

        res.json({ success: true, data: updated });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
      }
    }
  );

  app.delete(
    '/api/invoices/:id',
    requireRbac(canOperateProjectLedgerByPolicy, '撤销未归档发票'),
    (req, res) => {
      try {
        const { id } = req.params;
        const target = invoicesStore.find(inv => inv.id === id);
        if (!target) {
          return res.status(404).json({ success: false, error: '未找到指定发票记录' });
        }
        if (target.paymentStatus === '已支付归档') {
          return res.status(422).json({
            success: false,
            error: '禁止删除已完成财务支付归档的发票凭证'
          });
        }
        invoicesStore = invoicesStore.filter(inv => inv.id !== id);
        savePersistentInvoices(invoicesStore);
        res.json({ success: true, deletedId: id });
      } catch (err: any) {
        res.status(500).json({ success: false, error: err.message });
      }
    }
  );

  // 19B-3. 服务端多模态 PDF/图片电子发票与合同智能识别提取接口（基于 @google/genai gemini-4-hydrogen）
  app.post(
    '/api/contract-invoice/parse-document',
    requireRbac(canOperateProjectLedgerByPolicy, '智能识别电子发票或合同文件'),
    async (req, res) => {
      try {
        const { docType, fileName, mimeType, base64Data } = req.body || {};
        const allowedMimeTypes = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'];
        if (!mimeType || !allowedMimeTypes.includes(String(mimeType))) {
          return res.status(400).json({
            success: false,
            error: '仅支持上传 PDF、PNG、JPG 或 WEBP 格式的电子发票/合同文件'
          });
        }
        if (!base64Data || typeof base64Data !== 'string') {
          return res.status(400).json({ success: false, error: '缺少文件内容，无法识别' });
        }
        // Strip optional data URI prefix
        const cleanBase64 = base64Data.includes(',') ? base64Data.split(',').pop() || '' : base64Data;
        const approxBytes = Math.floor((cleanBase64.length * 3) / 4);
        if (approxBytes > 10 * 1024 * 1024) {
          return res.status(413).json({ success: false, error: '单份文件大小不能超过 10MB' });
        }

        // 对于标准中国全电 PDF 电子发票（含矢量文本与 ToUnicode 编码表），优先执行本地无损精准解析（毫秒级、零误识、不依赖外部并发）
        if (docType !== 'contract' && String(mimeType) === 'application/pdf') {
          try {
            const pdfBuffer = Buffer.from(cleanBase64, 'base64');
            const localFields = extractChineseEInvoiceFromPdfBuffer(pdfBuffer);
            if (localFields && localFields.invoiceNumber && Number(localFields.totalAmount || 0) > 0) {
              return res.json({
                success: true,
                docType: 'invoice',
                modelUsed: 'pdf-vector-local',
                fields: localFields
              });
            }
          } catch {
            // 非矢量/扫描件 PDF 自动转入下方服务端多模态视觉识别
          }
        }

        const apiKey = process.env.GEMINI_API_KEY;
        if (!apiKey) {
          return res.status(503).json({
            success: false,
            error: '服务端尚未配置 GEMINI_API_KEY，请在设置面板配置密钥，或直接手工核对录入票面字段。'
          });
        }

        const ai = new GoogleGenAI({
          apiKey,
          httpOptions: {
            headers: {
              'User-Agent': 'aistudio-build'
            }
          }
        });

        const filePart = {
          inlineData: {
            mimeType: String(mimeType),
            data: cleanBase64
          }
        };

        const runMultimodalExtract = async (
          promptText: string,
          schemaProperties: Record<string, { type: Type }>
        ) => {
          const attempts: Array<{ model: string; delayMs: number }> = [
            { model: 'gemini-4-hydrogen', delayMs: 0 },
            { model: 'gemini-4-hydrogen', delayMs: 800 },
            { model: 'gemini-3.1-flash-lite', delayMs: 0 },
            { model: 'gemini-3.1-flash-lite', delayMs: 800 }
          ];
          let lastErr: any = null;
          for (const attempt of attempts) {
            if (attempt.delayMs > 0) {
              await new Promise(resolve => setTimeout(resolve, attempt.delayMs));
            }
            try {
              const response = await ai.models.generateContent({
                model: attempt.model,
                contents: {
                  parts: [filePart, { text: promptText }]
                },
                config: {
                  responseMimeType: 'application/json',
                  responseSchema: {
                    type: Type.OBJECT,
                    properties: schemaProperties
                  }
                }
              });
              const rawText = (response.text ?? '{}').trim();
              const parsed = JSON.parse(rawText);
              return { parsed, modelUsed: attempt.model };
            } catch (err: any) {
              lastErr = err;
              const code = Number(err?.status || err?.code || 0);
              const msg = String(err?.message || '');
              const isTransient =
                code === 503 ||
                code === 429 ||
                code === 500 ||
                msg.includes('503') ||
                msg.includes('UNAVAILABLE') ||
                msg.includes('high demand') ||
                msg.includes('RESOURCE_EXHAUSTED');
              if (!isTransient) {
                throw err;
              }
            }
          }
          throw lastErr;
        };

        if (docType === 'contract') {
          const { parsed, modelUsed } = await runMultimodalExtract(
            `请精准识别这份医院采购/维保/检测合同文件（文件名：${String(fileName || '合同文件').slice(0, 100)}），提取关键结构化条款。日期统一为 YYYY-MM-DD 格式，金额统一为纯数字（元）。无法识别的字段请返回空字符串或 0。`,
            {
              contractNo: { type: Type.STRING },
              contractName: { type: Type.STRING },
              vendorName: { type: Type.STRING },
              vendorCreditCode: { type: Type.STRING },
              vendorContact: { type: Type.STRING },
              vendorPhone: { type: Type.STRING },
              vendorBankName: { type: Type.STRING },
              vendorBankAccount: { type: Type.STRING },
              totalAmount: { type: Type.NUMBER },
              signedDate: { type: Type.STRING },
              startDate: { type: Type.STRING },
              endDate: { type: Type.STRING },
              paymentTerms: { type: Type.STRING },
              remarks: { type: Type.STRING }
            }
          );
          return res.json({ success: true, docType: 'contract', modelUsed, fields: parsed });
        }

        const { parsed, modelUsed } = await runMultimodalExtract(
          `请精准识别这份中国增值税电子发票/普通发票/专用发票（文件名：${String(fileName || '电子发票').slice(0, 100)}），提取全部票面关键字段。注意：开票日期统一输出为 YYYY-MM-DD；税率输出小数（例如 6% 输出 0.06，13% 输出 0.13）；不含税金额、税额、价税合计输出精确到两位小数的数字；备注栏文字请完整提取。`,
          {
            invoiceType: { type: Type.STRING },
            invoiceCode: { type: Type.STRING },
            invoiceNumber: { type: Type.STRING },
            invoiceDate: { type: Type.STRING },
            buyerName: { type: Type.STRING },
            buyerTaxId: { type: Type.STRING },
            buyerAddressPhone: { type: Type.STRING },
            buyerBankAccount: { type: Type.STRING },
            sellerName: { type: Type.STRING },
            sellerTaxId: { type: Type.STRING },
            sellerAddressPhone: { type: Type.STRING },
            sellerBankAccount: { type: Type.STRING },
            itemName: { type: Type.STRING },
            specification: { type: Type.STRING },
            unit: { type: Type.STRING },
            quantity: { type: Type.NUMBER },
            unitPrice: { type: Type.NUMBER },
            amountWithoutTax: { type: Type.NUMBER },
            taxRate: { type: Type.NUMBER },
            taxAmount: { type: Type.NUMBER },
            totalAmount: { type: Type.NUMBER },
            totalAmountChinese: { type: Type.STRING },
            issuer: { type: Type.STRING },
            remarks: { type: Type.STRING }
          }
        );

        return res.json({ success: true, docType: 'invoice', modelUsed, fields: parsed });
      } catch (err: any) {
        console.error('[ContractInvoice Parse Error]', err);
        const rawMsg = String(err?.message || '');
        const code = Number(err?.status || err?.code || 0);
        const isHighDemand =
          code === 503 || rawMsg.includes('503') || rawMsg.includes('UNAVAILABLE') || rawMsg.includes('high demand');
        const isQuota = code === 429 || rawMsg.includes('429') || rawMsg.includes('RESOURCE_EXHAUSTED');
        const isAuth = code === 401 || code === 403 || rawMsg.includes('API_KEY_INVALID');

        const status = isAuth ? 403 : isQuota ? 429 : isHighDemand ? 503 : 502;
        const friendlyError = isAuth
          ? '服务端智能识别密钥无效或权限不足，请检查密钥配置或直接手工核对录入票面字段。'
          : isQuota
          ? '当前智能识别调用频率达到上限，请稍后重试或直接手工核对录入票面字段。'
          : isHighDemand
          ? '当前智能识别模型并发繁忙，已自动重试仍暂时拥堵，请稍候数秒再试或直接手工核对录入。'
          : '智能识别服务暂时异常，请稍后重试或直接手工核对填写票面信息。';

        return res.status(status).json({
          success: false,
          error: friendlyError
        });
      }
    }
  );
}
