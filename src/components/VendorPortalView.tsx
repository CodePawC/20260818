import React, { useState, useEffect, useRef } from 'react';
import { 
  Building2, ArrowLeft, Printer, FileSpreadsheet, 
  Wrench, Users, Receipt, ChevronDown, Check,
  Sparkles, Layers, LayoutDashboard, Award, Coins,
  ShieldCheck, Upload, TrendingUp, Calendar, ChevronRight,
  FileCheck2, AlertTriangle, ExternalLink, HelpCircle,
  KeyRound, LogOut, ChevronsUpDown, Eye, EyeOff, X,
  AlertCircle, CheckCircle2, RefreshCw
} from 'lucide-react';
import { 
  VendorCollaborationOrder, 
  VendorUserAccount,
  BiddingProject,
  CorporateQualification,
  StructuredDocumentRecord,
  BidSubmission
} from '../types/vendorCollaborationTypes';
import { VENDOR_ACCOUNTS, matchesVendorAccount } from '../utils/vendorCollaborationData';
import { setAuthSessionToken } from '../utils/authFetch';
import { 
  getBiddingProjects, 
  saveBiddingProjects,
  getCorporateQualifications, 
  getStructuredDocuments,
  submitBid,
  saveQualification,
  addOrUpdateStructuredDocument
} from '../utils/vendorBiddingAndDocsData';
import { MonthlyFrameworkWorkspace } from './MonthlyFrameworkWorkspace';
import { VendorSpecialOrderWorkbench } from './vendor/VendorSpecialOrderWorkbench';
import { VendorEngineersSlaTab } from './vendor/VendorEngineersSlaTab';
import { VendorFinanceAnalyticsTab } from './vendor/VendorFinanceAnalyticsTab';
import { VendorHomeAnalyticsView } from './vendor/VendorHomeAnalyticsView';
import { VendorBiddingCenterView } from './vendor/VendorBiddingCenterView';
import { VendorNegotiationCenterView } from './vendor/VendorNegotiationCenterView';
import { VendorStructuredDocsCenterView } from './vendor/VendorStructuredDocsCenterView';
import { VendorQualificationView } from './vendor/VendorQualificationView';
import { VendorDossierPdfModal } from './VendorDossierPdfModal';
import { MonthlyFrameworkAuditReportModal } from './MonthlyFrameworkAuditReportModal';
import { RadiationPartnerDocsPanel } from './regulatory_special/radiation/RadiationPartnerDocsPanel';

interface VendorPortalViewProps {
  currentVendor: VendorUserAccount;
  orders: VendorCollaborationOrder[];
  onUpdateOrder: (updatedOrder: VendorCollaborationOrder) => void;
  onLogout: () => void;
  onSwitchVendor?: (vendor: VendorUserAccount) => void;
  isHospitalPreview?: boolean;
}

export type VendorPortalTab = 
  | 'HOME'
  | 'BIDDING'
  | 'NEGOTIATION'
  | 'STRUCTURED_DOCS'
  | 'QUALIFICATIONS'
  | 'MONTHLY_FRAMEWORK'
  | 'SPECIAL_ORDERS'
  | 'ENGINEERS_SLA'
  | 'FINANCE_ANALYTICS'
  | 'RADIATION_DOCS';

export const VendorPortalView: React.FC<VendorPortalViewProps> = ({
  currentVendor,
  orders,
  onUpdateOrder,
  onLogout,
  onSwitchVendor,
  isHospitalPreview = false,
}) => {
  const isRadiationTestingVendor = Boolean(
    currentVendor.radiationServiceTags && currentVendor.radiationServiceTags.length > 0
  );

  // 左侧主菜单标签，辐射检测单位默认直达检测资料上传中心，其余默认主页概览
  const [activeMainTab, setActiveMainTab] = useState<VendorPortalTab>(
    isRadiationTestingVendor ? 'RADIATION_DOCS' : 'HOME'
  );

  useEffect(() => {
    if (isRadiationTestingVendor) {
      setActiveMainTab('RADIATION_DOCS');
    } else if (activeMainTab === 'RADIATION_DOCS') {
      setActiveMainTab('HOME');
    }
  }, [currentVendor.vendorId]);
  const [showAccountMenu, setShowAccountMenu] = useState(false);
  const [isPasswordModalOpen, setIsPasswordModalOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPwdFields, setShowPwdFields] = useState(false);
  const [pwdError, setPwdError] = useState('');
  const [pwdSuccess, setPwdSuccess] = useState('');
  const [isSavingPwd, setIsSavingPwd] = useState(false);
  const accountMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!showAccountMenu) return;
    const onDocClick = (e: MouseEvent) => {
      if (accountMenuRef.current && !accountMenuRef.current.contains(e.target as Node)) {
        setShowAccountMenu(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [showAccountMenu]);

  // 数据集状态
  const [biddingProjects, setBiddingProjects] = useState<BiddingProject[]>(() => getBiddingProjects());
  const [qualifications, setQualifications] = useState<CorporateQualification[]>(() => getCorporateQualifications());
  const [structuredDocs, setStructuredDocs] = useState<StructuredDocumentRecord[]>(() => getStructuredDocuments());

  // 拉取后端发起的公开招标/竞价标段并合并本地缓存
  useEffect(() => {
    let active = true;
    const syncBiddingFromServer = async () => {
      try {
        const res = await fetch('/api/bidding-projects');
        const json = await res.json();
        if (!active || !json?.success || !Array.isArray(json.data) || json.data.length === 0) return;
        setBiddingProjects(prev => {
          const map = new Map<string, BiddingProject>();
          json.data.forEach((p: BiddingProject) => map.set(p.id, p));
          prev.forEach(p => {
            if (!map.has(p.id)) map.set(p.id, p);
          });
          const merged = Array.from(map.values());
          saveBiddingProjects(merged);
          return merged;
        });
      } catch {
        // ignore background fetch error
      }
    };
    syncBiddingFromServer();
    const onLedgerUpdate = () => syncBiddingFromServer();
    window.addEventListener('medtech:project-ledger-updated', onLedgerUpdate);
    return () => {
      active = false;
      window.removeEventListener('medtech:project-ledger-updated', onLedgerUpdate);
    };
  }, []);

  // 快捷上传单据类型透传
  const [quickUploadType, setQuickUploadType] = useState<'INVOICE' | 'REPAIR_REPORT' | 'QUOTATION' | null>(null);

  // 公司快速切换下拉显隐
  const [showVendorDropdown, setShowVendorDropdown] = useState(false);

  // 模态框状态
  const [showDossierModal, setShowDossierModal] = useState(false);
  const [dossierOrder, setDossierOrder] = useState<VendorCollaborationOrder>(orders[0]);
  const [showAuditReportModal, setShowAuditReportModal] = useState(false);

  // 友好浮动通知
  const [notifyMsg, setNotifyMsg] = useState<{ text: string; type: 'success' | 'warning' | 'info' } | null>(null);
  const showToast = (text: string, type: 'success' | 'warning' | 'info' = 'success') => {
    setNotifyMsg({ text, type });
    setTimeout(() => {
      setNotifyMsg(prev => (prev?.text === text ? null : prev));
    }, 4000);
  };

  // 本供应商专属工单
  const vendorOrders = orders.filter(o => matchesVendorAccount(o, currentVendor));
  const effectiveOrders = vendorOrders.length > 0 ? vendorOrders : orders;

  // 待办与指标数据
  const openBiddingsCount = biddingProjects.filter(b => b.status === 'OPEN').length;
  const negotiatingOrdersCount = effectiveOrders.filter(o => o.status === 'MULTI_DEPT_NEGOTIATING').length;
  const expiringQualsCount = qualifications.filter(q => q.status === 'EXPIRING_SOON').length;

  // 统一整齐规范的菜单栏分组配置 (严格统一为6个中文字符，无省略号)
  const menuGroups: {
    groupTitle: string;
    items: {
      id: VendorPortalTab;
      title: string;
      icon: React.ComponentType<{ className?: string }>;
      badgeText: string;
      badgeVariant: 'neutral' | 'warning' | 'danger' | 'success';
    }[];
  }[] = [
    {
      groupTitle: '业务协同交易',
      items: [
        {
          id: 'HOME',
          title: '主页数据概览',
          icon: LayoutDashboard,
          badgeText: '总览',
          badgeVariant: 'neutral'
        },
        {
          id: 'BIDDING',
          title: '公开竞价投标',
          icon: Award,
          badgeText: openBiddingsCount > 0 ? `${openBiddingsCount}项` : '参投',
          badgeVariant: openBiddingsCount > 0 ? 'warning' : 'neutral'
        },
        {
          id: 'NEGOTIATION',
          title: '联合议价磋商',
          icon: Coins,
          badgeText: negotiatingOrdersCount > 0 ? `${negotiatingOrdersCount}单` : '达成',
          badgeVariant: negotiatingOrdersCount > 0 ? 'danger' : 'success'
        },
        {
          id: 'MONTHLY_FRAMEWORK',
          title: '零星维保结算',
          icon: FileSpreadsheet,
          badgeText: '48项',
          badgeVariant: 'neutral'
        }
      ]
    },
    {
      groupTitle: '单据资质合规',
      items: [
        {
          id: 'STRUCTURED_DOCS',
          title: '结构单据台账',
          icon: Layers,
          badgeText: `${structuredDocs.length}份`,
          badgeVariant: 'neutral'
        },
        {
          id: 'QUALIFICATIONS',
          title: '企业资质证照',
          icon: ShieldCheck,
          badgeText: expiringQualsCount > 0 ? `${expiringQualsCount}临期` : '合规',
          badgeVariant: expiringQualsCount > 0 ? 'warning' : 'success'
        },
        ...(isRadiationTestingVendor
          ? [
              {
                id: 'RADIATION_DOCS' as VendorPortalTab,
                title: '辐射检测资料',
                icon: Upload,
                badgeText: '合同/报告',
                badgeVariant: 'success' as const
              }
            ]
          : [])
      ]
    },
    {
      groupTitle: '履约经营对账',
      items: [
        {
          id: 'SPECIAL_ORDERS',
          title: '专项大修工单',
          icon: Wrench,
          badgeText: `${effectiveOrders.length}单`,
          badgeVariant: 'neutral'
        },
        {
          id: 'ENGINEERS_SLA',
          title: '驻场团队时效',
          icon: Users,
          badgeText: '99.4%',
          badgeVariant: 'success'
        },
        {
          id: 'FINANCE_ANALYTICS',
          title: '资金经营对账',
          icon: Receipt,
          badgeText: '已对账',
          badgeVariant: 'neutral'
        }
      ]
    }
  ];

  // 投标操作
  const handleSubmitBid = (projectId: string, submission: BidSubmission) => {
    const updated = submitBid(projectId, submission);
    setBiddingProjects(prev => {
      const hasInUpdated = updated.some(p => p.id === projectId);
      if (hasInUpdated) return updated;
      const next = prev.map(p => p.id === projectId ? {
        ...p,
        status: 'BIDDED' as const,
        bidsCount: (p.bidsCount || 0) + 1,
        mySubmission: submission
      } : p);
      saveBiddingProjects(next);
      return next;
    });
    fetch(`/api/bidding-projects/${encodeURIComponent(projectId)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        status: 'BIDDED',
        bidsCountIncrement: true,
        mySubmission: submission
      })
    })
      .then(() => {
        window.dispatchEvent(new CustomEvent('medtech:project-ledger-updated'));
      })
      .catch(() => {});
    showToast(`投标响应方案已提交并回传医院采招台账（报价 ¥${submission.quoteAmount.toLocaleString()}）！`, 'success');
  };

  // 资质更新/上传
  const handleAddOrUpdateQualification = (qual: CorporateQualification) => {
    const updated = saveQualification(qual);
    setQualifications(updated);
  };

  // 结构化单据上传/更新
  const handleAddOrUpdateDoc = (doc: StructuredDocumentRecord) => {
    const updated = addOrUpdateStructuredDocument(doc);
    setStructuredDocs(updated);
  };

  // 从首页点击快捷上传
  const handleOpenQuickUpload = (docType: 'INVOICE' | 'REPAIR_REPORT' | 'QUOTATION') => {
    setQuickUploadType(docType);
    setActiveMainTab('STRUCTURED_DOCS');
  };

  const handleOpenDossier = (order: VendorCollaborationOrder) => {
    setDossierOrder(order);
    setShowDossierModal(true);
  };

  const handleVendorPasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwdError('');
    setPwdSuccess('');
    if (!currentPassword) {
      setPwdError('请输入当前登录密码');
      return;
    }
    if (newPassword.length < 6) {
      setPwdError('新密码长度至少需要 6 位');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwdError('两次输入的新密码不一致');
      return;
    }
    setIsSavingPwd(true);
    try {
      const res = await fetch('/api/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword, newPassword })
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setPwdError(data?.error || '密码修改失败，请重试');
        return;
      }
      if (data.token) setAuthSessionToken(data.token);
      setPwdSuccess('登录密码已更新，下次登录请使用新密码。');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      window.setTimeout(() => {
        setIsPasswordModalOpen(false);
        setPwdSuccess('');
      }, 1200);
    } catch {
      setPwdError('无法连接认证服务，请稍后重试');
    } finally {
      setIsSavingPwd(false);
    }
  };

  return (
    <div id="vendor-portal-view" className="h-screen w-screen overflow-hidden bg-slate-50 text-slate-800 flex flex-col font-sans select-none">
      
      {/* 顶部轻量全局功能栏 (支持CSS选择器2) */}
      <header className="h-14 bg-white border-b border-slate-200 px-4 flex items-center justify-between gap-3 shrink-0 shadow-2xs z-30">
        
        {/* 左侧：系统标识与当前合作商身份 */}
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-blue-50 border border-blue-200 text-blue-700 flex items-center justify-center shrink-0">
            <Building2 className="w-4 h-4 text-blue-600" />
          </div>

          <div className="min-w-0 flex items-center gap-2">
            <span className="text-xs sm:text-sm font-bold text-slate-900 tracking-tight whitespace-nowrap">
              五莲县人民医院
            </span>
            <span className="text-slate-300">|</span>
            <span className="text-xs text-slate-600 font-semibold whitespace-nowrap">
              医疗装备协同管理云门户
            </span>
          </div>
        </div>

        {/* 右侧：审计底稿与（仅医院管理员预览可见的）服务商切换 */}
        <div className="flex items-center gap-2.5 shrink-0">
          {isHospitalPreview && onSwitchVendor && (
            <div className="relative">
              <button
                type="button"
                onClick={() => setShowVendorDropdown(!showVendorDropdown)}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 text-xs font-semibold transition cursor-pointer"
                title="医院管理员预览：切换外协服务商视角"
              >
                <span className="max-w-[140px] sm:max-w-[190px] truncate">{currentVendor.vendorName}</span>
                <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0 ml-0.5" />
              </button>

              {showVendorDropdown && (
                <div className="absolute right-0 top-full mt-1.5 w-64 bg-white text-slate-800 rounded-xl shadow-xl border border-slate-200 py-1.5 z-50 divide-y divide-slate-100">
                  <div className="px-3 py-1.5 text-[11px] font-semibold text-slate-400 bg-slate-50 flex items-center justify-between">
                    <span>管理员预览切换服务商</span>
                    <span className="font-mono">共{VENDOR_ACCOUNTS.length}家</span>
                  </div>
                  <div className="py-1 max-h-56 overflow-y-auto">
                    {VENDOR_ACCOUNTS.map((v) => (
                      <button
                        key={v.vendorId}
                        type="button"
                        onClick={() => {
                          onSwitchVendor(v);
                          setShowVendorDropdown(false);
                          showToast(`已切换预览视角：${v.vendorName}`, 'info');
                        }}
                        className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between hover:bg-slate-50 transition cursor-pointer ${
                          v.vendorId === currentVendor.vendorId ? 'bg-blue-50 text-blue-700 font-bold' : 'text-slate-700'
                        }`}
                      >
                        <span className="truncate">{v.vendorName}</span>
                        <span className="text-[10px] text-slate-400 shrink-0 ml-2">{v.contactPerson}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={() => setShowAuditReportModal(true)}
            className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white hover:bg-slate-50 text-slate-700 text-xs font-semibold border border-slate-200 transition cursor-pointer"
            title="打印或预览审计对账底稿"
          >
            <Printer className="w-3.5 h-3.5 text-slate-500" />
            <span>审计底稿</span>
          </button>

          {isHospitalPreview && (
            <button
              type="button"
              onClick={onLogout}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold transition cursor-pointer border border-slate-200"
              title="退出预览，返回医院内部管理系统"
            >
              <ArrowLeft className="w-3.5 h-3.5 text-slate-600" />
              <span>返回医院管理端</span>
            </button>
          )}
        </div>
      </header>

      {/* 主界面主体结构：左侧菜单栏 + 右侧功能视窗 */}
      <main className="flex-1 min-h-0 overflow-hidden relative w-full flex flex-row">
        
        {/* ===================== 左侧菜单栏 (Left Sidebar Navigation) ===================== */}
        <aside className="w-[268px] bg-white border-r border-slate-200 flex flex-col shrink-0 h-full z-20">

          {/* 导航菜单列表 (规范整齐、高一致性、无省略号) */}
          <div className="flex-1 overflow-y-auto px-2.5 py-3 space-y-3.5 text-xs">
            {menuGroups.map((group) => (
              <div key={group.groupTitle} className="space-y-1">
                <div className="px-2.5 py-1 text-[11px] font-semibold text-slate-400 tracking-wider">
                  <span className="whitespace-nowrap">{group.groupTitle}</span>
                </div>
                
                <div className="space-y-0.5">
                  {group.items.map((item) => {
                    const isActive = activeMainTab === item.id;
                    const Icon = item.icon;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          if (item.id === 'STRUCTURED_DOCS') {
                            setQuickUploadType(null);
                          }
                          setActiveMainTab(item.id);
                        }}
                        className={`group relative flex items-center justify-between w-full h-10 px-2.5 rounded-xl text-xs transition-all duration-150 cursor-pointer ${
                          isActive
                            ? 'bg-blue-600 text-white font-semibold shadow-xs shadow-blue-600/20'
                            : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100/90 font-medium'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0 pr-1">
                          <div className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                            isActive
                              ? 'bg-white/20 text-white'
                              : 'text-slate-500 group-hover:text-blue-600 group-hover:bg-blue-50'
                          }`}>
                            <Icon className="w-4 h-4 shrink-0" />
                          </div>
                          <span className="whitespace-nowrap tracking-normal text-left font-medium">{item.title}</span>
                        </div>

                        <span className={`shrink-0 pl-2 text-[11px] font-mono tabular-nums whitespace-nowrap ${
                          isActive
                            ? 'text-white/85 font-semibold'
                            : item.badgeVariant === 'warning'
                            ? 'text-amber-600 font-semibold'
                            : item.badgeVariant === 'danger'
                            ? 'text-rose-600 font-semibold'
                            : item.badgeVariant === 'success'
                            ? 'text-emerald-600 font-semibold'
                            : 'text-slate-400'
                        }`}>
                          {item.badgeText}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>

          {/* 底部已登录服务商账号位（与院内生产端一致，位于菜单栏下方） */}
          <div className="relative p-2.5 border-t border-slate-200 bg-white shrink-0" ref={accountMenuRef}>
            <button
              type="button"
              onClick={() => setShowAccountMenu((prev) => !prev)}
              className="w-full flex items-center gap-2.5 px-2 py-1.5 rounded-[9px] hover:bg-slate-100 transition-colors text-left cursor-pointer"
              title={`${currentVendor.vendorName} · ${currentVendor.accountUsername}`}
            >
              <div className="w-8 h-8 rounded-[8px] bg-blue-600/12 text-blue-700 flex items-center justify-center text-xs font-semibold shrink-0">
                {(currentVendor.contactPerson || currentVendor.vendorName || '商').slice(0, 1)}
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-semibold text-slate-900 truncate leading-tight">
                  {currentVendor.contactPerson}
                </div>
                <div className="text-[11px] text-slate-500 truncate leading-tight mt-0.5">
                  {currentVendor.vendorName}
                </div>
              </div>
              <ChevronsUpDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            </button>

            {showAccountMenu && (
              <div className="absolute left-2.5 right-2.5 bottom-full mb-2 rounded-[12px] bg-white border border-slate-200 shadow-xl z-50 overflow-hidden text-slate-800">
                <div className="p-3 border-b border-slate-100 space-y-1">
                  <div className="text-xs font-semibold text-slate-900 truncate">
                    {currentVendor.vendorName}
                  </div>
                  <div className="text-[11px] text-slate-500 flex items-center justify-between gap-2">
                    <span>登录账号</span>
                    <span className="font-mono text-slate-700">{currentVendor.accountUsername}</span>
                  </div>
                  <div className="text-[11px] text-slate-500 flex items-center justify-between gap-2">
                    <span>合作类别</span>
                    <span className="truncate">{currentVendor.category}</span>
                  </div>
                </div>
                <div className="p-1.5 space-y-0.5">
                  {!isHospitalPreview && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowAccountMenu(false);
                        setPwdError('');
                        setPwdSuccess('');
                        setCurrentPassword('');
                        setNewPassword('');
                        setConfirmPassword('');
                        setIsPasswordModalOpen(true);
                      }}
                      className="w-full px-2.5 py-2 rounded-[8px] flex items-center gap-2 text-xs text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer text-left"
                    >
                      <KeyRound className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                      <span>修改登录密码</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setShowAccountMenu(false);
                      onLogout();
                    }}
                    className="w-full px-2.5 py-2 rounded-[8px] flex items-center gap-2 text-xs font-medium text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer text-left"
                  >
                    <LogOut className="w-3.5 h-3.5 shrink-0" />
                    <span>{isHospitalPreview ? '退出预览返回医院端' : '退出登录'}</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </aside>

        {/* ===================== 右侧功能视窗 (Content Area) ===================== */}
        <section className="flex-1 min-w-0 h-full overflow-hidden flex flex-col bg-slate-50">
          
          {/* 1. 工作台主页 (数据简要分析) */}
          {activeMainTab === 'HOME' && (
            <div className="w-full h-full flex-1 min-h-0">
              <VendorHomeAnalyticsView
                currentVendor={currentVendor}
                orders={orders}
                biddingProjects={biddingProjects}
                qualifications={qualifications}
                structuredDocs={structuredDocs}
                onNavigateTab={(tabKey) => setActiveMainTab(tabKey)}
                onOpenQuickUpload={handleOpenQuickUpload}
              />
            </div>
          )}

          {/* 2. 公开竞价与招标中心 (支持竞价功能) */}
          {activeMainTab === 'BIDDING' && (
            <div className="w-full h-full flex-1 min-h-0">
              <VendorBiddingCenterView
                currentVendor={currentVendor}
                biddingProjects={biddingProjects}
                onSubmitBid={handleSubmitBid}
                onToast={showToast}
              />
            </div>
          )}

          {/* 3. 多科室联合议价 (支持议价功能) */}
          {activeMainTab === 'NEGOTIATION' && (
            <div className="w-full h-full flex-1 min-h-0">
              <VendorNegotiationCenterView
                currentVendor={currentVendor}
                orders={orders}
                onUpdateOrder={onUpdateOrder}
                onToast={showToast}
                onOpenDossierModal={handleOpenDossier}
              />
            </div>
          )}

          {/* 4. 单据与结构化中心 (发票/维修报告/报价单上传与结构化整理) */}
          {activeMainTab === 'STRUCTURED_DOCS' && (
            <div className="w-full h-full flex-1 min-h-0">
              <VendorStructuredDocsCenterView
                currentVendor={currentVendor}
                structuredDocs={structuredDocs}
                orders={orders}
                onAddOrUpdateDoc={handleAddOrUpdateDoc}
                onToast={showToast}
                initialUploadType={quickUploadType}
              />
            </div>
          )}

          {/* 5. 企业资质与证照管理 (企业资质也是从该处上传) */}
          {activeMainTab === 'QUALIFICATIONS' && (
            <div className="w-full h-full flex-1 min-h-0">
              <VendorQualificationView
                currentVendor={currentVendor}
                qualifications={qualifications}
                onAddOrUpdateQualification={handleAddOrUpdateQualification}
                onToast={showToast}
              />
            </div>
          )}

          {/* 5b. 辐射检测合同/发票/报告专属上传中心 */}
          {activeMainTab === 'RADIATION_DOCS' && isRadiationTestingVendor && (
            <div className="w-full h-full flex-1 min-h-0">
              <RadiationPartnerDocsPanel
                mode="vendor_portal"
                partnerId={currentVendor.vendorId}
                partnerName={currentVendor.vendorName}
                serviceTags={currentVendor.radiationServiceTags}
                canManage={false}
                canUpload={true}
                onToast={showToast}
              />
            </div>
          )}

          {/* 6. 零星维保框架月度结算 */}
          {activeMainTab === 'MONTHLY_FRAMEWORK' && (
            <div className="w-full h-full flex-1 min-h-0">
              <MonthlyFrameworkWorkspace
                currentVendor={currentVendor}
                hideHeader={true}
                onSwitchToSpecialOrders={() => setActiveMainTab('SPECIAL_ORDERS')}
                onLogout={onLogout}
                onSwitchVendor={onSwitchVendor}
              />
            </div>
          )}

          {/* 7. 专项大修工单台账 */}
          {activeMainTab === 'SPECIAL_ORDERS' && (
            <div className="w-full h-full flex-1 min-h-0 overflow-y-auto">
              <VendorSpecialOrderWorkbench
                currentVendor={currentVendor}
                orders={orders}
                onUpdateOrder={onUpdateOrder}
                onToast={showToast}
                onOpenDossierModal={handleOpenDossier}
              />
            </div>
          )}

          {/* 8. 驻场工程师团队与服务SLA */}
          {activeMainTab === 'ENGINEERS_SLA' && (
            <div className="w-full h-full flex-1 min-h-0 overflow-y-auto">
              <VendorEngineersSlaTab
                currentVendor={currentVendor}
                onToast={showToast}
              />
            </div>
          )}

          {/* 9. 经营对账与回款台账 */}
          {activeMainTab === 'FINANCE_ANALYTICS' && (
            <div className="w-full h-full flex-1 min-h-0 overflow-y-auto">
              <VendorFinanceAnalyticsTab
                currentVendor={currentVendor}
                onToast={showToast}
              />
            </div>
          )}

        </section>
      </main>

      {/* 浮动轻量 Toast 提示 */}
      {notifyMsg && (
        <div className="fixed top-16 right-5 z-50 px-4 py-2.5 rounded-xl shadow-lg border text-xs font-semibold flex items-center gap-2.5 transition-all bg-white text-slate-800 border-slate-200 animate-in fade-in slide-in-from-top-2">
          {notifyMsg.type === 'success' && <Check className="w-4 h-4 text-emerald-600 shrink-0" />}
          {notifyMsg.type === 'warning' && <span className="w-2 h-2 rounded-full bg-amber-500 shrink-0" />}
          {notifyMsg.type === 'info' && <span className="w-2 h-2 rounded-full bg-blue-500 shrink-0" />}
          <span>{notifyMsg.text}</span>
          <button 
            type="button" 
            onClick={() => setNotifyMsg(null)}
            className="text-slate-400 hover:text-slate-600 ml-2 cursor-pointer text-sm font-bold"
          >
            ×
          </button>
        </div>
      )}

      {/* 一案一档归档卷宗 PDF 模态框 */}
      {showDossierModal && dossierOrder && (
        <VendorDossierPdfModal
          order={dossierOrder}
          onClose={() => setShowDossierModal(false)}
        />
      )}

      {/* 框架审计对账底稿模态框 */}
      {showAuditReportModal && (
        <MonthlyFrameworkAuditReportModal
          onClose={() => setShowAuditReportModal(false)}
        />
      )}

      {/* 服务商修改登录密码弹窗 */}
      {isPasswordModalOpen && (
        <div
          className="fixed inset-0 z-[100] bg-black/40 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => !isSavingPwd && setIsPasswordModalOpen(false)}
        >
          <div
            className="w-full max-w-[400px] rounded-[14px] bg-white border border-slate-200 shadow-2xl p-6 text-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">修改服务商登录密码</h3>
                <p className="text-xs text-slate-500 mt-0.5 font-mono">{currentVendor.accountUsername}</p>
              </div>
              <button
                type="button"
                onClick={() => !isSavingPwd && setIsPasswordModalOpen(false)}
                className="w-7 h-7 rounded-lg flex items-center justify-center text-slate-400 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleVendorPasswordChange} className="mt-4 space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">当前密码</label>
                <div className="relative">
                  <input
                    type={showPwdFields ? 'text' : 'password'}
                    value={currentPassword}
                    onChange={(e) => setCurrentPassword(e.target.value)}
                    placeholder="请输入当前密码"
                    className="w-full h-9 px-3 pr-9 rounded-lg border border-slate-300 text-xs focus:outline-none focus:border-blue-600"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPwdFields((prev) => !prev)}
                    className="absolute inset-y-0 right-0 px-2.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    {showPwdFields ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">新密码（至少 6 位）</label>
                <input
                  type={showPwdFields ? 'text' : 'password'}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="请输入新密码"
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 text-xs focus:outline-none focus:border-blue-600"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">确认新密码</label>
                <input
                  type={showPwdFields ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="请再次输入新密码"
                  className="w-full h-9 px-3 rounded-lg border border-slate-300 text-xs focus:outline-none focus:border-blue-600"
                />
              </div>

              {pwdError && (
                <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 flex items-center gap-2 text-xs text-rose-700">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>{pwdError}</span>
                </div>
              )}
              {pwdSuccess && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 flex items-center gap-2 text-xs text-emerald-700">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>{pwdSuccess}</span>
                </div>
              )}

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  disabled={isSavingPwd}
                  onClick={() => setIsPasswordModalOpen(false)}
                  className="h-8 px-3 rounded-lg border border-slate-200 text-xs text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={isSavingPwd}
                  className="h-8 px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {isSavingPwd && <RefreshCw className="w-3 h-3 animate-spin" />}
                  <span>确认修改</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
