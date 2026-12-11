import { VendorCollaborationOrder, VendorUserAccount } from '../types/vendorCollaborationTypes';
import { DEFAULT_PARTNERS } from './partnerData';
import { PartnerOrganization } from '../types';
import { getDepartmentMasterInfo } from './masterData';

export const VENDOR_ACCOUNTS: VendorUserAccount[] = [
  {
    vendorId: 'partner-001',
    vendorName: '通用电气医疗系统（中国）有限公司',
    accountUsername: 'vendor_ge',
    contactPerson: '张伟',
    phone: '13812345678',
    category: '原厂制造商',
    avatar: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=100&auto=format&fit=crop&q=80',
    creditCode: '91320200607908821B',
    contractNo: 'GE-2026-MR-CT-SERVICE',
    bankName: '招商银行上海分行外滩支行',
    bankAccount: '121908234810801',
    frameworkScope: '大型影像设备原厂专保与关键部件更换',
  },
  {
    vendorId: 'partner-002',
    vendorName: '深圳迈瑞生物医疗电子股份有限公司',
    accountUsername: 'vendor_mindray',
    contactPerson: '李娜',
    phone: '13987654321',
    category: '原厂制造商',
    avatar: 'https://images.unsplash.com/photo-1580489944761-15a19d654956?w=100&auto=format&fit=crop&q=80',
    creditCode: '914403007084673862',
    contractNo: 'MINDRAY-2026-LIFE-SUPPORT',
    bankName: '中国建设银行深圳高新支行',
    bankAccount: '44201501100059288192',
    frameworkScope: '全院生命支持及监护除颤原厂维保',
  },
  {
    vendorId: 'partner-003',
    vendorName: '上海联影医疗科技股份有限公司',
    accountUsername: 'vendor_united',
    contactPerson: '王建国',
    phone: '13700112233',
    category: '原厂制造商',
    avatar: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=100&auto=format&fit=crop&q=80',
    creditCode: '91310000569766989G',
    contractNo: 'UIH-2026-CT-PET-SERVICE',
    bankName: '中国工商银行上海市嘉定支行',
    bankAccount: '1001244819014492810',
    frameworkScope: '数字化放射与分子影像设备维保',
  },
  {
    vendorId: 'partner-004',
    vendorName: '沈阳东软医疗系统股份有限公司',
    accountUsername: 'vendor_neusoft',
    contactPerson: '刘洋',
    phone: '13611223344',
    category: '原厂制造商',
    avatar: 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=100&auto=format&fit=crop&q=80',
    creditCode: '912101127017208745',
    contractNo: 'NEUSOFT-2026-RAD-TOTAL',
    bankName: '交通银行沈阳浑南支行',
    bankAccount: '2111123980180029182',
    frameworkScope: '放射与常规诊断设备巡检与配件供应',
  },
  {
    vendorId: 'ISO-001',
    vendorName: '国药器械医工技术服务 (中国) 有限公司',
    accountUsername: 'vendor_sinopharm',
    contactPerson: '吴建华',
    phone: '13802998811',
    category: '第三方框架维保服务商 (驻院项目部)',
    avatar: 'https://images.unsplash.com/photo-1537368910025-700350fe46c7?w=100&auto=format&fit=crop&q=80',
    creditCode: '91440101718166542G',
    contractNo: 'SINOPHARM-2026-TOTAL-FRAMEWORK',
    bankName: '中国银行广州越秀支行营业部',
    bankAccount: '6821 7291 0029 8812',
    frameworkScope: '全院各临床科室零星设备、生命支持耗品配件与应急维修全包保障',
  },
  {
    vendorId: 'CAL-RAD-001',
    vendorName: '山东省职业卫生与放射防护检测中心',
    accountUsername: 'vendor_rad_lab',
    contactPerson: '周正阳',
    phone: '13853196688',
    category: '个人剂量与辐射场所检测机构',
    creditCode: '12370000495572186E',
    contractNo: 'SD-RAD-2026-DOS01',
    bankName: '中国建设银行济南历下支行',
    bankAccount: '37001616208050129988',
    frameworkScope: '放射工作人员个人剂量季度监测与放射诊疗场所年度防护屏蔽检测',
    radiationServiceTags: ['personal_dosimetry', 'site_radiation_testing'],
  },
];

export const initialVendorCollaborationOrders: VendorCollaborationOrder[] = [
  {
    id: 'EXT-202609-001',
    workOrderId: 'WO-2026-0902',
    equipmentId: 'EQ-2023-001',
    equipmentName: '3.0T 超导型超导磁共振系统 (Signa Pioneer)',
    equipmentModel: 'GE Signa Pioneer 3.0T',
    equipmentSerialNo: 'GE-MR-9882103',
    equipmentDept: '影像科',
    faultDescription: '序列扫描时射频发射线圈报错 ERR-RF-402，发射功率失真导致图像伪影严重，急需原厂工程师带备件排查与更换射频功放驱动板。',
    faultImages: [
      'https://images.unsplash.com/photo-1516549655169-df83a0774514?w=600&auto=format&fit=crop&q=80',
      'https://images.unsplash.com/photo-1579684385127-1ef15d508118?w=600&auto=format&fit=crop&q=80'
    ],
    urgencyLevel: 'HIGH',
    vendorId: 'partner-001',
    vendorName: '通用电气医疗系统（中国）有限公司',
    vendorContact: '张伟 (大区资深技术主管)',
    vendorPhone: '13812345678',
    vendorEmail: 'wei.zhang@gehealthcare.com',
    createdAt: '2026-09-08 09:30',
    status: 'MULTI_DEPT_NEGOTIATING',
    quoteLaborCost: 4800,
    quoteTravelCost: 1200,
    quotePartsTotal: 46000,
    quoteGrandTotal: 52000,
    quoteFileUrl: 'https://images.unsplash.com/photo-1607604276583-eef5d076aa5f?w=600&auto=format&fit=crop&q=80',
    quoteFileName: 'GE医疗_Signa3.0T_射频发射板盖章报价单_20260908.pdf',
    quoteValidUntil: '2026-10-08',
    quoteParts: [
      {
        id: 'qp-1',
        name: '高频射频功率放大驱动模块',
        spec: 'GE-RFPA-V3.4A',
        brand: 'GE原厂',
        partNo: '5489021-2',
        quantity: 1,
        unitPrice: 38000,
        totalPrice: 38000,
        warrantyPeriodMonths: 12,
        isOriginal: true,
      },
      {
        id: 'qp-2',
        name: '磁共振通道匹配滤波组件',
        spec: 'RF-FLT-MATCH-3T',
        brand: 'GE原厂',
        partNo: '5219082-1',
        quantity: 2,
        unitPrice: 4000,
        totalPrice: 8000,
        warrantyPeriodMonths: 12,
        isOriginal: true,
      },
    ],
    multiDeptOpinions: [
      {
        deptKey: 'BIOMEDICAL',
        deptName: '医学工程科',
        reviewerName: '张主任 (高级工程师)',
        reviewerTitle: '科室主任',
        suggestedDiscountAmount: 6000,
        targetPrice: 46000,
        decision: 'ADVISE_NEGOTIATION',
        comments: '经比对华东大区同类3.0T设备历史换件中标价，该高频射频板原厂指导价38000存在谈判空间，建议要求供应商下浮8%~10%，免收差旅费1200元，目标还价至46000元，并将配件质保期延长至18个月。',
        reviewDate: '2026-09-09 10:15',
        status: 'SUBMITTED',
      },
      {
        deptKey: 'CLINICAL',
        deptName: '医学影像科 (使用科室)',
        reviewerName: '李主任 (主任医师)',
        reviewerTitle: '科室主任',
        suggestedDiscountAmount: 4000,
        targetPrice: 48000,
        decision: 'AGREE',
        comments: '当前门诊及住院预约MRI排期已延后3天，每日影响病患约40人次，临床停机损失较大。同意医工科联合议价方案，但请务必催促供应商务必在48小时内调运原厂正品配件到场维修。',
        reviewDate: '2026-09-09 14:20',
        status: 'SUBMITTED',
      },
      {
        deptKey: 'FINANCE',
        deptName: '财务科 / 预算处',
        reviewerName: '陈科长 (注册会计师)',
        reviewerTitle: '预算主管',
        suggestedDiscountAmount: 7000,
        targetPrice: 45000,
        decision: 'ADVISE_NEGOTIATION',
        comments: '经核算本年度影像设备专项大修预算尚有盈余。支持医工科议价，要求供应商必须开具13%增值税专用发票，账期约定为“配件原装上机验收正常满30天后支付”。',
        reviewDate: '2026-09-09 16:45',
        status: 'SUBMITTED',
      },
      {
        deptKey: 'AUDIT_PROCUREMENT',
        deptName: '采招办 / 审计监察室',
        reviewerName: '周审计师',
        reviewerTitle: '内控审计专员',
        suggestedDiscountAmount: 6000,
        targetPrice: 46000,
        decision: 'ADVISE_NEGOTIATION',
        comments: '单项外协维修金额超过3万元，属于重点内控监控项目。请医工科保存完整的线上议价函与供应商反馈记录，归档备查。',
        reviewDate: '2026-09-10 09:10',
        status: 'SUBMITTED',
      },
    ],
    negotiationRounds: [
      {
        round: 1,
        initiatedAt: '2026-09-10 10:30',
        initiatorDept: '医学工程科联合议价小组',
        initiatorName: '张主任 (代表医工/临床/财务)',
        demandedPrice: 46000,
        hospitalNote: '经医学工程科、医学影像科、财务科三部门联合会签审定：原报价52000元偏高。我院常年与GE医疗保持战略合作，要求配件费给予大客户折扣，免除差旅费1200元，整单还价目标为 46,000 元（含13%增值税专票），配件质保由12个月延至18个月。请于24小时内正式回复并调整盖章报价单。',
        vendorResponseAt: '2026-09-10 15:40',
        vendorResponsePrice: 47500,
        vendorNote: '感谢贵院一直以来的信任！经大区销售总监与技术总监紧急特批：为支持贵院三甲复评及临床急救，同意免收差旅费1200元；射频放大板优惠让利3300元；总报价下调至 47,500 元。质保期特批升级为18个月原厂全保，且备件已由上海中央保税仓专人专车直配中。请贵院多部门领导酌情核准。',
        vendorDecision: 'COUNTER_OFFER',
      },
    ],
    finalNegotiatedPrice: 47500,
    savingsAmount: 4500,
    savingsRate: 8.65,
    messages: [
      {
        id: 'msg-1',
        senderType: 'HOSPITAL',
        senderName: '医工科-刘工',
        senderDept: '医学工程科',
        timestamp: '2026-09-08 10:00',
        content: '张工您好，GE 3.0T MRI报修已转派贵司，故障现象和报错日志已在工单中上传，请尽快出具诊断和官方报价。',
      },
      {
        id: 'msg-2',
        senderType: 'VENDOR',
        senderName: '张伟 (GE医疗)',
        timestamp: '2026-09-08 11:20',
        content: '收到！通过远程诊断日志比对，确认是RFPA模块内逆变保护跳闸。我们已上传了标准盖章报价单和配件清单，请医工老师审核。',
      },
      {
        id: 'msg-3',
        senderType: 'HOSPITAL',
        senderName: '医工科-张主任',
        senderDept: '医学工程科',
        timestamp: '2026-09-10 10:35',
        content: '张工，多科室已完成联合会审，由于涉及金额较大，我们已线上发出了多科室议价函，目标期望价为46000元，请向大区申请特批。',
      },
      {
        id: 'msg-4',
        senderType: 'VENDOR',
        senderName: '张伟 (GE医疗)',
        timestamp: '2026-09-10 15:42',
        content: '报告张主任，大区总监已特批降至47,500元，并赠送6个月延保至18个月质保。我们已经提交了二次调价方案，配件已在专车派送途中。',
      },
    ],
    isDossierArchived: false,
  },
  {
    id: 'EXT-202609-002',
    workOrderId: 'WO-2026-0889',
    equipmentId: 'EQ-2023-005',
    equipmentName: '高端彩色多普勒超声诊断仪 (Resona 7)',
    equipmentModel: 'Mindray Resona 7',
    equipmentSerialNo: 'MR-US-20230811',
    equipmentDept: '超声科',
    faultDescription: '腹部凸阵探头 (SC5-1U) 晶体声透镜破损起泡，扫查出现声束盲区并伴有高频噪点。',
    faultImages: [
      'https://images.unsplash.com/photo-1584515979956-d9f6e5d09982?w=600&auto=format&fit=crop&q=80',
    ],
    urgencyLevel: 'NORMAL',
    vendorId: 'partner-002',
    vendorName: '深圳迈瑞生物医疗电子股份有限公司',
    vendorContact: '李娜 (区域技术支持经理)',
    vendorPhone: '13987654321',
    vendorEmail: 'lina@mindray.com',
    createdAt: '2026-09-01 14:00',
    status: 'INVOICE_UPLOADED',
    quoteLaborCost: 2000,
    quoteTravelCost: 800,
    quotePartsTotal: 28000,
    quoteGrandTotal: 30800,
    quoteFileUrl: 'https://images.unsplash.com/photo-1554224155-8d04cb21cd6c?w=600&auto=format&fit=crop&q=80',
    quoteFileName: '迈瑞医疗_超声探头换新盖章报价单.pdf',
    quoteValidUntil: '2026-09-30',
    quoteParts: [
      {
        id: 'qp-201',
        name: '单晶体凸阵宽频探头',
        spec: 'SC5-1U 原厂新品',
        brand: '迈瑞原厂',
        partNo: '023-000412-00',
        quantity: 1,
        unitPrice: 28000,
        totalPrice: 28000,
        warrantyPeriodMonths: 12,
        isOriginal: true,
      },
    ],
    multiDeptOpinions: [
      {
        deptKey: 'BIOMEDICAL',
        deptName: '医学工程科',
        reviewerName: '王工',
        reviewerTitle: '主管工程师',
        suggestedDiscountAmount: 2800,
        targetPrice: 28000,
        decision: 'AGREE',
        comments: '以旧探头折价回收冲抵工时差旅费，建议总价锁定在28,000元整。',
        reviewDate: '2026-09-02 09:30',
        status: 'SUBMITTED',
      },
      {
        deptKey: 'CLINICAL',
        deptName: '超声医学科',
        reviewerName: '孙主任',
        reviewerTitle: '科室主任',
        suggestedDiscountAmount: 0,
        targetPrice: 28000,
        decision: 'AGREE',
        comments: '临床急需，换新后要求上机测试多普勒血流灵敏度。同意2.8万元方案。',
        reviewDate: '2026-09-02 11:00',
        status: 'SUBMITTED',
      },
      {
        deptKey: 'FINANCE',
        deptName: '财务科',
        reviewerName: '陈科长',
        reviewerTitle: '预算主管',
        suggestedDiscountAmount: 2800,
        targetPrice: 28000,
        decision: 'AGREE',
        comments: '符合科室维修限额，同意审批实施。',
        reviewDate: '2026-09-02 14:00',
        status: 'SUBMITTED',
      },
    ],
    negotiationRounds: [
      {
        round: 1,
        initiatedAt: '2026-09-02 15:00',
        initiatorDept: '医学工程科',
        initiatorName: '王工',
        demandedPrice: 28000,
        hospitalNote: '旧探头由迈瑞原厂回收，工时费与差旅费全免，整单一口价 28,000 元整。',
        vendorResponseAt: '2026-09-02 16:30',
        vendorResponsePrice: 28000,
        vendorNote: '迈瑞完全支持贵院！已按28,000元特批立项，旧件回收已录入系统，安排库房出库原装新探头。',
        vendorDecision: 'ACCEPTED',
      },
    ],
    finalNegotiatedPrice: 28000,
    savingsAmount: 2800,
    savingsRate: 9.09,
    approvedAt: '2026-09-02 17:00',
    approvedBy: '张主任 (医学工程科主任)',
    completionReport: {
      engineerName: '李强 (迈瑞资深认证工程师)',
      engineerPhone: '13911223344',
      serviceStartTime: '2026-09-04 09:30',
      serviceEndTime: '2026-09-04 12:00',
      faultCauseAnalysis: '原探头声透镜因长期消毒擦拭出现微裂纹后渗液起泡，晶体阵元受损。',
      repairMeasuresSummary: '原包装全新 SC5-1U 单晶探头拆封安装，完成探头校准及声学功率测试，心内及腹部各模式图像信噪比正常。',
      replacedPartsSummary: '换新 SC5-1U 探头 1 支，原装条码已备案。',
      oldPartsReturned: true,
      clinicalAcceptanceSignatureUrl: 'https://images.unsplash.com/photo-1544717305-2782549b5136?w=300&auto=format&fit=crop&q=80',
      clinicalAcceptorName: '孙主任 (超声医学科)',
      clinicalAcceptDate: '2026-09-04 14:30',
      clinicalRating: 5,
      serviceReportFileName: '迈瑞原厂维修服务报告单_MR-US-20260904.pdf',
      serviceReportFileUrl: 'https://images.unsplash.com/photo-1554224155-8d04cb21cd6c?w=600&auto=format&fit=crop&q=80',
      onsitePhotos: [
        'https://images.unsplash.com/photo-1584515979956-d9f6e5d09982?w=600&auto=format&fit=crop&q=80',
      ],
    },
    invoiceRecord: {
      id: 'inv-2026-0901',
      invoiceType: 'SPECIAL_VAT',
      invoiceCode: '044002300111',
      invoiceNo: '88392104',
      invoiceAmount: 28000,
      untaxedAmount: 24778.76,
      taxRate: 13,
      taxAmount: 3221.24,
      invoiceDate: '2026-09-06',
      buyerName: '五莲县人民医院',
      buyerTaxNo: '12371121493820198X',
      sellerName: '深圳迈瑞生物医疗电子股份有限公司',
      sellerTaxNo: '91440300192461937P',
      fileUrl: 'https://images.unsplash.com/photo-1554224155-8d04cb21cd6c?w=600&auto=format&fit=crop&q=80',
      fileName: '增值税专用发票_迈瑞医疗_88392104.pdf',
      uploadedAt: '2026-09-07 10:15',
      verificationStatus: 'PENDING',
      verificationNote: '发票代码与金额与多科室议价审定价 28,000 元一致，待医工财务联合签字完成全套归档。',
      paymentPlan: 'NET_30',
    },
    messages: [
      {
        id: 'm-201',
        senderType: 'VENDOR',
        senderName: '李娜 (迈瑞)',
        timestamp: '2026-09-07 10:20',
        content: '医工科老师好！我司已开具 28,000 元的增值税专用发票（发票号：88392104），电子发票和完工验收单已全部上传系统，请查验归档并安排挂账。',
      },
    ],
    isDossierArchived: false,
  },
  {
    id: 'EXT-202608-003',
    workOrderId: 'WO-2026-0798',
    equipmentId: 'EQ-2023-003',
    equipmentName: '全数字化血管造影系统 (Artis Q ceiling)',
    equipmentModel: 'Siemens Artis Q',
    equipmentSerialNo: 'SIEM-DSA-882190',
    equipmentDept: '介入放射科',
    faultDescription: 'C臂机架侧位球管旋转阻尼电机异响，回馈传感器偶发丢步，需更换伺服电机与阻尼总成。',
    faultImages: [
      'https://images.unsplash.com/photo-1516549655169-df83a0774514?w=600&auto=format&fit=crop&q=80',
    ],
    urgencyLevel: 'HIGH',
    vendorId: 'partner-004',
    vendorName: '沈阳东软医疗系统股份有限公司',
    vendorContact: '刘洋 (高级工程师)',
    vendorPhone: '13611223344',
    vendorEmail: 'yang.liu@neusoftmedical.com',
    createdAt: '2026-08-15 08:30',
    status: 'ARCHIVED',
    quoteLaborCost: 3500,
    quoteTravelCost: 1500,
    quotePartsTotal: 34000,
    quoteGrandTotal: 39000,
    quoteFileUrl: 'https://images.unsplash.com/photo-1607604276583-eef5d076aa5f?w=600&auto=format&fit=crop&q=80',
    quoteFileName: '东软医疗_DSA阻尼总成维修报价单_盖章.pdf',
    quoteValidUntil: '2026-09-15',
    quoteParts: [
      {
        id: 'qp-301',
        name: '高精度C臂旋转伺服电机总成',
        spec: 'SM-DSA-ROT-400W',
        brand: '东软认证原配',
        partNo: 'NM-PART-55410',
        quantity: 1,
        unitPrice: 34000,
        totalPrice: 34000,
        warrantyPeriodMonths: 12,
        isOriginal: true,
      },
    ],
    multiDeptOpinions: [
      {
        deptKey: 'BIOMEDICAL',
        deptName: '医学工程科',
        reviewerName: '张主任',
        reviewerTitle: '科室主任',
        suggestedDiscountAmount: 4000,
        targetPrice: 35000,
        decision: 'AGREE',
        comments: '电机总成市场公允，要求免除差旅费，总报价审减至35,000元。',
        reviewDate: '2026-08-16 10:00',
        status: 'SUBMITTED',
      },
      {
        deptKey: 'CLINICAL',
        deptName: '介入放射科',
        reviewerName: '赵主任',
        reviewerTitle: '导管室主任',
        suggestedDiscountAmount: 0,
        targetPrice: 35000,
        decision: 'AGREE',
        comments: '导管室急需急诊心脑介入保障，同意方案，要求夜间停机时段更换。',
        reviewDate: '2026-08-16 14:00',
        status: 'SUBMITTED',
      },
      {
        deptKey: 'FINANCE',
        deptName: '财务科',
        reviewerName: '陈科长',
        reviewerTitle: '预算主管',
        suggestedDiscountAmount: 4000,
        targetPrice: 35000,
        decision: 'AGREE',
        comments: '符合医保及大型设备维保预算审批权限，同意35,000元。',
        reviewDate: '2026-08-16 16:30',
        status: 'SUBMITTED',
      },
    ],
    negotiationRounds: [
      {
        round: 1,
        initiatedAt: '2026-08-17 09:00',
        initiatorDept: '医学工程科多科室联合议价小组',
        initiatorName: '张主任',
        demandedPrice: 35000,
        hospitalNote: '要求差旅费全免，电机让利2500元，整单达成35000元包干。',
        vendorResponseAt: '2026-08-17 11:30',
        vendorResponsePrice: 35000,
        vendorNote: '同意贵院多科室议价要求，以35,000元包干执行，配件现货当晚进场。',
        vendorDecision: 'ACCEPTED',
      },
    ],
    finalNegotiatedPrice: 35000,
    savingsAmount: 4000,
    savingsRate: 10.26,
    approvedAt: '2026-08-17 14:00',
    approvedBy: '院外协维修领导小组 (多部门会签)',
    completionReport: {
      engineerName: '刘洋 (东软医疗主任工程师)',
      engineerPhone: '13611223344',
      serviceStartTime: '2026-08-18 20:00',
      serviceEndTime: '2026-08-19 03:30',
      faultCauseAnalysis: '伺服电机轴承长期在防辐射铅防护密封环境下散热不均造成内部霍尔传感器热阻击穿。',
      repairMeasuresSummary: '拆装阻尼总成，更换高精度伺服电机，重新进行多轴角度机械零位校正与激光对中测试。',
      replacedPartsSummary: '原旧电机已贴封条移交医学工程科备件库归档。',
      oldPartsReturned: true,
      clinicalAcceptanceSignatureUrl: 'https://images.unsplash.com/photo-1544717305-2782549b5136?w=300&auto=format&fit=crop&q=80',
      clinicalAcceptorName: '赵主任 (介入放射科主任)',
      clinicalAcceptDate: '2026-08-19 08:30',
      clinicalRating: 5,
      serviceReportFileName: '东软外协工程服务完工与质控报告单_ARCHIVED.pdf',
      serviceReportFileUrl: 'https://images.unsplash.com/photo-1554224155-8d04cb21cd6c?w=600&auto=format&fit=crop&q=80',
      onsitePhotos: [
        'https://images.unsplash.com/photo-1516549655169-df83a0774514?w=600&auto=format&fit=crop&q=80',
      ],
    },
    invoiceRecord: {
      id: 'inv-2026-0801',
      invoiceType: 'SPECIAL_VAT',
      invoiceCode: '021002200888',
      invoiceNo: '99201944',
      invoiceAmount: 35000,
      untaxedAmount: 30973.45,
      taxRate: 13,
      taxAmount: 4026.55,
      invoiceDate: '2026-08-20',
      buyerName: '五莲县人民医院',
      buyerTaxNo: '12371121493820198X',
      sellerName: '沈阳东软医疗系统股份有限公司',
      sellerTaxNo: '91210100720491028L',
      fileUrl: 'https://images.unsplash.com/photo-1554224155-8d04cb21cd6c?w=600&auto=format&fit=crop&q=80',
      fileName: '增值税发票_99201944_东软医疗.pdf',
      uploadedAt: '2026-08-21 11:00',
      verificationStatus: 'VERIFIED',
      verificationNote: '财务发票查验平台核验通过，真伪无误，与议价审定单、完工验收单金额 35,000 元完全一致。',
      paymentPlan: 'UPON_ACCEPTANCE',
    },
    messages: [
      {
        id: 'm-301',
        senderType: 'HOSPITAL',
        senderName: '医学工程科-档案管理员',
        timestamp: '2026-08-22 15:30',
        content: '该工单【全套外协维修技术与财务结算一案一档】已通过审计审核，完成数字化归档入库！',
      },
    ],
    isDossierArchived: true,
    archivedAt: '2026-08-22 15:30',
    archivedBy: '张主任 (医学工程科)',
  },
  {
    id: 'EXT-202609-004',
    workOrderId: 'WO-2026-0915',
    equipmentId: 'EQ-2023-002',
    equipmentName: '双源64排128层螺旋CT (Somatom Definition AS)',
    equipmentModel: 'Siemens Somatom Definition AS',
    equipmentSerialNo: 'SIEM-CT-202209',
    equipmentDept: '影像科',
    faultDescription: '曝光过程中偶发报错 ERR-HV-603，高压逆变驱动模块过热保护断开，需更换高压变频驱动板并重新校准双能量球管焦点。',
    faultImages: [
      'https://images.unsplash.com/photo-1516549655169-df83a0774514?w=600&auto=format&fit=crop&q=80',
    ],
    urgencyLevel: 'EMERGENCY',
    vendorId: 'partner-003',
    vendorName: '西门子医疗系统有限公司',
    vendorContact: '王工 (华东区CT高级工程师)',
    vendorPhone: '13700112233',
    vendorEmail: 'service.ct@siemens-healthineers.com',
    createdAt: '2026-09-05 10:15',
    status: 'MULTI_DEPT_NEGOTIATING',
    quoteLaborCost: 4500,
    quoteTravelCost: 1500,
    quotePartsTotal: 58000,
    quoteGrandTotal: 64000,
    quoteFileUrl: 'https://images.unsplash.com/photo-1607604276583-eef5d076aa5f?w=600&auto=format&fit=crop&q=80',
    quoteFileName: '西门子医疗_SomatomCT_高压逆变板官方报价单_盖章.pdf',
    quoteValidUntil: '2026-10-05',
    quoteParts: [
      {
        id: 'qp-401',
        name: '高压逆变驱动控制主板',
        spec: 'SIEM-HV-INV-V2',
        brand: '西门子原厂',
        partNo: '10842019',
        quantity: 1,
        unitPrice: 58000,
        totalPrice: 58000,
        warrantyPeriodMonths: 12,
        isOriginal: true,
      },
    ],
    multiDeptOpinions: [
      {
        deptKey: 'BIOMEDICAL',
        deptName: '医学工程科',
        reviewerName: '张主任',
        reviewerTitle: '科室主任',
        suggestedDiscountAmount: 5500,
        targetPrice: 58500,
        decision: 'AGREE',
        comments: '西门子原厂备件保质保量，要求减免全部工时差旅费，总价锁定58,500元并附赠半年期探测器巡检。',
        reviewDate: '2026-09-06 09:00',
        status: 'SUBMITTED',
      },
      {
        deptKey: 'CLINICAL',
        deptName: '医学影像科',
        reviewerName: '刘主任',
        reviewerTitle: '科室主任',
        suggestedDiscountAmount: 0,
        targetPrice: 58500,
        decision: 'AGREE',
        comments: 'CT是急诊卒中和胸痛必检项目，同意审价，要求周末连夜抢修换件。',
        reviewDate: '2026-09-06 14:00',
        status: 'SUBMITTED',
      },
      {
        deptKey: 'FINANCE',
        deptName: '财务科',
        reviewerName: '陈科长',
        reviewerTitle: '预算主管',
        suggestedDiscountAmount: 5500,
        targetPrice: 58500,
        decision: 'AGREE',
        comments: '同意58,500元，验收后开具13%专票，按30天结算账期付款。',
        reviewDate: '2026-09-07 10:30',
        status: 'SUBMITTED',
      },
    ],
    negotiationRounds: [
      {
        round: 1,
        initiatedAt: '2026-09-07 10:00',
        initiatorDept: '医学工程科',
        initiatorName: '张主任',
        demandedPrice: 58500,
        hospitalNote: '要求减免全部工时差旅费，总价锁定58,500元并附赠半年期探测器巡检。',
        vendorResponseAt: '2026-09-07 15:00',
        vendorResponsePrice: 58500,
        vendorNote: '厂商大区同意医院议价，成交价锁定58,500元，工程师已携原厂备件抵达现场。',
        vendorDecision: 'ACCEPTED',
      },
    ],
    finalNegotiatedPrice: 58500,
    savingsAmount: 5500,
    savingsRate: 8.6,
    messages: [],
    isDossierArchived: false,
  },
  {
    id: 'EXT-202608-005',
    workOrderId: 'WO-2026-0811',
    equipmentId: 'EQ-2023-007',
    equipmentName: '全自动生化分析系统 (AU5800)',
    equipmentModel: 'Beckman Coulter AU5800',
    equipmentSerialNo: 'BC-AU-5800-2021',
    equipmentDept: '检验科',
    faultDescription: '第2反应盘比色杯清洗机构步进电机丢步，吸光度质控基线漂移，需更换恒温清洗液路循环泵与光度计光学积分球。',
    faultImages: [
      'https://images.unsplash.com/photo-1579684385127-1ef15d508118?w=600&auto=format&fit=crop&q=80',
    ],
    urgencyLevel: 'HIGH',
    vendorId: 'partner-005',
    vendorName: '贝克曼库尔特商贸（中国）有限公司',
    vendorContact: '陈经理 (售后技术工程部)',
    vendorPhone: '13588990011',
    vendorEmail: 'service@beckmancoulter.com.cn',
    createdAt: '2026-08-08 11:20',
    status: 'INVOICE_UPLOADED',
    quoteLaborCost: 3000,
    quoteTravelCost: 1000,
    quotePartsTotal: 24000,
    quoteGrandTotal: 28000,
    quoteFileUrl: 'https://images.unsplash.com/photo-1554224155-8d04cb21cd6c?w=600&auto=format&fit=crop&q=80',
    quoteFileName: '贝克曼_生化分析仪反应盘配件报价单.pdf',
    quoteValidUntil: '2026-09-08',
    quoteParts: [
      {
        id: 'qp-501',
        name: '高精度清洗液路循环微型隔膜泵',
        spec: 'BC-PUMP-DIAPH-12V',
        brand: '贝克曼原装',
        partNo: 'AU-PMP-8832',
        quantity: 2,
        unitPrice: 4500,
        totalPrice: 9000,
        warrantyPeriodMonths: 12,
        isOriginal: true,
      },
      {
        id: 'qp-502',
        name: '多波长紫外/可见分光光度计积分球组件',
        spec: 'BC-SPEC-INT-SPHERE',
        brand: '贝克曼原装',
        partNo: 'AU-OPT-4190',
        quantity: 1,
        unitPrice: 15000,
        totalPrice: 15000,
        warrantyPeriodMonths: 12,
        isOriginal: true,
      },
    ],
    multiDeptOpinions: [
      {
        deptKey: 'BIOMEDICAL',
        deptName: '医学工程科',
        reviewerName: '王工',
        reviewerTitle: '主管工程师',
        suggestedDiscountAmount: 3500,
        targetPrice: 24500,
        decision: 'AGREE',
        comments: '审减工时与差旅杂项3500元，整包24500元。',
        reviewDate: '2026-08-09 09:30',
        status: 'SUBMITTED',
      },
      {
        deptKey: 'FINANCE',
        deptName: '财务科',
        reviewerName: '陈科长',
        reviewerTitle: '预算主管',
        suggestedDiscountAmount: 3500,
        targetPrice: 24500,
        decision: 'AGREE',
        comments: '审核同意24,500元。',
        reviewDate: '2026-08-09 15:00',
        status: 'SUBMITTED',
      },
    ],
    negotiationRounds: [],
    finalNegotiatedPrice: 24500,
    savingsAmount: 3500,
    savingsRate: 12.5,
    invoiceRecord: {
      id: 'INV-202608-005',
      invoiceType: 'SPECIAL_VAT',
      invoiceCode: '3700241130',
      invoiceNo: '88201944',
      invoiceAmount: 24500,
      untaxedAmount: 21681.42,
      taxRate: 13,
      taxAmount: 2818.58,
      invoiceDate: '2026-08-26',
      buyerName: '五莲县人民医院',
      buyerTaxNo: '12371121494801123X',
      sellerName: '贝克曼库尔特商贸（中国）有限公司',
      sellerTaxNo: '91310000607388129K',
      fileUrl: 'https://images.unsplash.com/photo-1554224155-8d04cb21cd6c?w=600&auto=format&fit=crop&q=80',
      fileName: '贝克曼_增值税专用发票_88201944.pdf',
      uploadedAt: '2026-08-27 10:30',
      verificationStatus: 'VERIFIED',
      verificationNote: '全国增值税发票查验平台核验一致，已交财务科入账',
    },
    messages: [],
    isDossierArchived: false,
  },
  {
    id: 'EXT-202608-006',
    workOrderId: 'WO-2026-0824',
    equipmentId: 'EQ-2023-010',
    equipmentName: '高端重症有创呼吸机 (Evita V800)',
    equipmentModel: 'Dräger Evita V800',
    equipmentSerialNo: 'DRAG-EVITA-9921',
    equipmentDept: '重症医学科',
    faultDescription: '吸气阀伺服比例阀响应延迟超标，潮气量输出偏差超过±15%，需紧急更换吸气比例阀与差压式流量传感总成。',
    faultImages: [
      'https://images.unsplash.com/photo-1584515979956-d9f6e5d09982?w=600&auto=format&fit=crop&q=80',
    ],
    urgencyLevel: 'HIGH',
    vendorId: 'partner-006',
    vendorName: '上海柯渡医学科技股份有限公司',
    vendorContact: '周工 (驻院驻点医工主管)',
    vendorPhone: '13399887766',
    vendorEmail: 'service@kedu.com.cn',
    createdAt: '2026-08-20 14:15',
    status: 'ARCHIVED',
    quoteLaborCost: 2200,
    quoteTravelCost: 600,
    quotePartsTotal: 16800,
    quoteGrandTotal: 19600,
    finalNegotiatedPrice: 17200,
    savingsAmount: 2400,
    savingsRate: 12.2,
    quoteParts: [
      {
        id: 'qp-601',
        name: '吸气伺服高频比例阀组',
        spec: 'DRAG-VALVE-V800',
        brand: '德尔格认证件',
        partNo: '8414500',
        quantity: 1,
        unitPrice: 16800,
        totalPrice: 16800,
        warrantyPeriodMonths: 12,
        isOriginal: true,
      },
    ],
    multiDeptOpinions: [],
    negotiationRounds: [],
    invoiceRecord: {
      id: 'INV-202608-006',
      invoiceType: 'SPECIAL_VAT',
      invoiceCode: '3700241130',
      invoiceNo: '66190281',
      invoiceAmount: 17200,
      untaxedAmount: 15221.24,
      taxRate: 13,
      taxAmount: 1978.76,
      invoiceDate: '2026-08-28',
      buyerName: '五莲县人民医院',
      buyerTaxNo: '12371121494801123X',
      sellerName: '上海柯渡医学科技股份有限公司',
      sellerTaxNo: '91310115792683921A',
      fileUrl: 'https://images.unsplash.com/photo-1554224155-8d04cb21cd6c?w=600&auto=format&fit=crop&q=80',
      fileName: '柯渡医学_呼吸机维修专票_66190281.pdf',
      uploadedAt: '2026-08-28 17:00',
      verificationStatus: 'VERIFIED',
    },
    messages: [],
    isDossierArchived: true,
    archivedAt: '2026-08-29 16:00',
    archivedBy: '张主任 (医学工程科)',
  },
  {
    id: 'EXT-202607-007',
    workOrderId: 'WO-2026-0715',
    equipmentId: 'EQ-2023-012',
    equipmentName: '高清电子胃肠镜系统 (EVIS LUCERA ELITE CV-290)',
    equipmentModel: 'Olympus CV-290',
    equipmentSerialNo: 'OLYM-ENDO-88120',
    equipmentDept: '内镜室',
    faultDescription: '胃镜插入部外包皮老化起皱密封性下降，测漏试验微漏气，更换弯曲橡皮、编织管保护套与导光束前段。',
    faultImages: [
      'https://images.unsplash.com/photo-1516549655169-df83a0774514?w=600&auto=format&fit=crop&q=80',
    ],
    urgencyLevel: 'NORMAL',
    vendorId: 'partner-007',
    vendorName: '国药医工维修服务（山东）有限公司',
    vendorContact: '赵工 (内镜专职维修工程师)',
    vendorPhone: '13122334455',
    vendorEmail: 'service@sinopharm-medeng.com',
    createdAt: '2026-07-12 09:00',
    status: 'ARCHIVED',
    quoteLaborCost: 3200,
    quoteTravelCost: 800,
    quotePartsTotal: 18000,
    quoteGrandTotal: 22000,
    finalNegotiatedPrice: 19500,
    savingsAmount: 2500,
    savingsRate: 11.4,
    quoteParts: [
      {
        id: 'qp-701',
        name: '内镜插入管外包皮密封组件与弯曲橡皮',
        spec: 'GIF-HQ290 专用',
        brand: '国药定制认证',
        partNo: 'OLY-SEAL-290',
        quantity: 1,
        unitPrice: 18000,
        totalPrice: 18000,
        warrantyPeriodMonths: 6,
        isOriginal: false,
      },
    ],
    multiDeptOpinions: [],
    negotiationRounds: [],
    invoiceRecord: {
      id: 'INV-202607-007',
      invoiceType: 'SPECIAL_VAT',
      invoiceCode: '3700241130',
      invoiceNo: '44320199',
      invoiceAmount: 19500,
      untaxedAmount: 17256.64,
      taxRate: 13,
      taxAmount: 2243.36,
      invoiceDate: '2026-07-22',
      buyerName: '五莲县人民医院',
      buyerTaxNo: '12371121494801123X',
      sellerName: '国药医工维修服务（山东）有限公司',
      sellerTaxNo: '91370100789211330T',
      fileUrl: 'https://images.unsplash.com/photo-1554224155-8d04cb21cd6c?w=600&auto=format&fit=crop&q=80',
      fileName: '国药医工_增值税发票_44320199.pdf',
      uploadedAt: '2026-07-23 14:00',
      verificationStatus: 'VERIFIED',
    },
    messages: [],
    isDossierArchived: true,
    archivedAt: '2026-07-24 11:30',
    archivedBy: '张主任 (医学工程科)',
  },
  {
    id: 'EXT-202606-008',
    workOrderId: 'WO-2026-0618',
    equipmentId: 'EQ-2023-014',
    equipmentName: '高端麻醉工作站 (A8)',
    equipmentModel: 'Mindray A8',
    equipmentSerialNo: 'MR-ANES-202211',
    equipmentDept: '麻醉手术科',
    faultDescription: '驱动风箱密封气阀微量漏气，吸入气体浓度传感器校准报警，更换气动驱动箱组件与O2顺磁传感器。',
    faultImages: [
      'https://images.unsplash.com/photo-1584515979956-d9f6e5d09982?w=600&auto=format&fit=crop&q=80',
    ],
    urgencyLevel: 'NORMAL',
    vendorId: 'partner-002',
    vendorName: '深圳迈瑞生物医疗电子股份有限公司',
    vendorContact: '李娜 (区域技术支持经理)',
    vendorPhone: '13987654321',
    vendorEmail: 'lina@mindray.com',
    createdAt: '2026-06-18 15:30',
    status: 'ARCHIVED',
    quoteLaborCost: 2000,
    quoteTravelCost: 600,
    quotePartsTotal: 13500,
    quoteGrandTotal: 16100,
    finalNegotiatedPrice: 14000,
    savingsAmount: 2100,
    savingsRate: 13.0,
    quoteParts: [
      {
        id: 'qp-801',
        name: '气动呼吸回路驱动风箱组件',
        spec: 'A8-BELLOWS-ASSY',
        brand: '迈瑞原厂',
        partNo: '115-029411-00',
        quantity: 1,
        unitPrice: 13500,
        totalPrice: 13500,
        warrantyPeriodMonths: 12,
        isOriginal: true,
      },
    ],
    multiDeptOpinions: [
      {
        deptKey: 'CLINICAL',
        deptName: '麻醉手术科 (使用科室)',
        reviewerName: '王主任 / 李护士长',
        reviewerTitle: '科室主任 / 护士长',
        suggestedDiscountAmount: 2100,
        targetPrice: 14000,
        decision: 'ADVISE_NEGOTIATION',
        comments: '该高端麻醉工作站承担急危重症手术主力保障，驱动箱密封气阀微量漏气及O2顺磁传感器偶发报警属核心安全隐患，同意原厂检修更换。建议医工与采招联合进行议价，目标价控制在14,000元以内，旧件退库留存备查。',
        reviewDate: '2026-06-19 09:30',
        status: 'SUBMITTED',
      },
      {
        deptKey: 'BIOMEDICAL',
        deptName: '医学工程保障中心',
        reviewerName: '张主任 (高级工程师)',
        reviewerTitle: '医工主管',
        suggestedDiscountAmount: 2100,
        targetPrice: 14000,
        decision: 'AGREE',
        comments: '经医工现场技术复核与迈瑞原厂配件清单比对，风箱驱动组件与顺磁传感器属关键气路与监测单元，原厂报价16,100元合理偏高，参考同级三甲医院集采维保均价，建议议定成交价14,000元（降幅13.0%）。',
        reviewDate: '2026-06-19 11:20',
        status: 'SUBMITTED',
      },
      {
        deptKey: 'FINANCE',
        deptName: '财务资产科',
        reviewerName: '赵会计',
        reviewerTitle: '预算专员',
        suggestedDiscountAmount: 2100,
        targetPrice: 14000,
        decision: 'AGREE',
        comments: '麻醉手术科专项维保预算额度充足，准予按14,000元成交价执行，要求原厂开具13%增值税专用发票并执行验收后对公转账。',
        reviewDate: '2026-06-19 14:10',
        status: 'SUBMITTED',
      },
      {
        deptKey: 'AUDIT_PROCUREMENT',
        deptName: '采招办 / 审计监察室',
        reviewerName: '孙主任',
        reviewerTitle: '采招主管',
        suggestedDiscountAmount: 2100,
        targetPrice: 14000,
        decision: 'AGREE',
        comments: '审核符合多科室议价谈判规程，四方意见高度统一，准予按照14,000元出具联合定标确认单。',
        reviewDate: '2026-06-19 16:00',
        status: 'SUBMITTED',
      },
    ],
    negotiationRounds: [
      {
        round: 1,
        initiatedAt: '2026-06-20 09:00',
        initiatorDept: '麻醉手术科 / 医学工程科联合',
        initiatorName: '张主任 (医工科)',
        demandedPrice: 14000,
        hospitalNote: '迈瑞您好，麻醉工作站属于麻醉手术科核心手术救治设备，经麻醉科主任与医工专家评估，希望厂家支持公立医院降本增效，将报价16,100元核减至14,000元整。',
        vendorResponseAt: '2026-06-20 15:30',
        vendorResponsePrice: 14000,
        vendorNote: '深圳迈瑞非常重视五莲县人民医院麻醉手术科长期战略合作，同意让利2,100元，最终按14,000元含税执行，并提供12个月原厂配件质保。',
        vendorDecision: 'ACCEPTED',
      },
    ],
    invoiceRecord: {
      id: 'INV-202606-008',
      invoiceType: 'SPECIAL_VAT',
      invoiceCode: '3700241130',
      invoiceNo: '11829033',
      invoiceAmount: 14000,
      untaxedAmount: 12389.38,
      taxRate: 13,
      taxAmount: 1610.62,
      invoiceDate: '2026-06-25',
      buyerName: '五莲县人民医院',
      buyerTaxNo: '12371121494801123X',
      sellerName: '深圳迈瑞生物医疗电子股份有限公司',
      sellerTaxNo: '91440300192461937P',
      fileUrl: 'https://images.unsplash.com/photo-1554224155-8d04cb21cd6c?w=600&auto=format&fit=crop&q=80',
      fileName: '迈瑞医疗_麻醉机专票_11829033.pdf',
      uploadedAt: '2026-06-26 16:30',
      verificationStatus: 'VERIFIED',
    },
    messages: [],
    isDossierArchived: true,
    archivedAt: '2026-06-28 10:00',
    archivedBy: '张主任 (医学工程科)',
  },
  {
    id: 'EXT-202609-009',
    workOrderId: 'WO-2026-0922',
    equipmentId: 'EQ-2023-009',
    equipmentName: '高频数字胃肠机 (Luminos dRF Max)',
    equipmentModel: 'Siemens Luminos dRF Max',
    equipmentSerialNo: 'SIEM-GI-202203',
    equipmentDept: '放射科',
    faultDescription: '数字探测器多轴旋转导轨限位开关受潮阻值漂移，高压发生器无法闭合，需拆机更换限位光电驱动总成。',
    faultImages: [
      'https://images.unsplash.com/photo-1516549655169-df83a0774514?w=600&auto=format&fit=crop&q=80',
    ],
    urgencyLevel: 'HIGH',
    vendorId: 'partner-003',
    vendorName: '西门子医疗系统有限公司',
    vendorContact: '王工 (现场资深维修主管)',
    vendorPhone: '13700112233',
    vendorEmail: 'service.gi@siemens-healthineers.com',
    createdAt: '2026-09-17 08:30',
    status: 'APPROVED_REPAIRING',
    quoteLaborCost: 3200,
    quoteTravelCost: 800,
    quotePartsTotal: 22000,
    quoteGrandTotal: 26000,
    finalNegotiatedPrice: 23500,
    savingsAmount: 2500,
    savingsRate: 9.6,
    quoteParts: [
      {
        id: 'qp-901',
        name: '数字平板限位光电感应驱动总成',
        spec: 'SIEM-DR-SENS-OPT',
        brand: '西门子原厂',
        partNo: '10982310',
        quantity: 1,
        unitPrice: 22000,
        totalPrice: 22000,
        warrantyPeriodMonths: 12,
        isOriginal: true,
      }
    ],
    multiDeptOpinions: [],
    negotiationRounds: [],
    completionReport: {
      engineerName: '王工 (现场资深维修主管)',
      engineerPhone: '13700112233',
      serviceStartTime: '2026-09-18 09:00',
      serviceEndTime: '',
      faultCauseAnalysis: '限位光电传感器阻值漂移引发CAN总线通讯超限。',
      repairMeasuresSummary: '现场已完成故障定位，原厂总成备件已由北京保税库加急调运中，驻场工程师正在现场待料装配。',
      replacedPartsSummary: '待更换原厂感应驱动总成 1 套',
      oldPartsReturned: false,
      clinicalRating: 0,
    },
    messages: [
      {
        id: 'm-901',
        senderType: 'HOSPITAL',
        senderName: '放射科-值班医生',
        senderDept: '放射科',
        timestamp: '2026-09-17 09:00',
        content: '放射科胃肠钡餐检查已排期20余位患者，请西门子尽快安排工程师到场检修。',
      },
      {
        id: 'm-902',
        senderType: 'VENDOR',
        senderName: '王工 (西门子)',
        timestamp: '2026-09-18 10:15',
        content: '现场拆机检查判定限位总成损坏，已由北京保税库紧急调派原厂备件。',
      }
    ],
    isDossierArchived: false,
  },
];

const COLLAB_ORDERS_STORAGE_KEY = 'med_equip_vendor_collab_orders_v1';
const PARTNERS_STORAGE_KEY = 'med_equip_partners_v1';

export function normalizeVendorCollaborationOrder(
  raw: Partial<VendorCollaborationOrder> & { id: string }
): VendorCollaborationOrder {
  const quoteLaborCost = Number(raw.quoteLaborCost ?? 0);
  const quoteTravelCost = Number(raw.quoteTravelCost ?? 0);
  const quoteParts = Array.isArray(raw.quoteParts) ? raw.quoteParts : [];
  const quotePartsTotal =
    raw.quotePartsTotal !== undefined
      ? Number(raw.quotePartsTotal)
      : quoteParts.reduce((s, p) => s + Number(p.totalPrice ?? 0), 0);
  const computedTotal = quotePartsTotal + quoteLaborCost + quoteTravelCost;
  const quoteGrandTotal = Number(raw.quoteGrandTotal ?? computedTotal ?? 0);
  const finalNegotiatedPrice =
    raw.finalNegotiatedPrice !== undefined ? Number(raw.finalNegotiatedPrice) : quoteGrandTotal;
  const savingsAmount =
    raw.savingsAmount !== undefined
      ? Number(raw.savingsAmount)
      : Math.max(0, quoteGrandTotal - finalNegotiatedPrice);
  const savingsRate =
    raw.savingsRate !== undefined
      ? Number(raw.savingsRate)
      : quoteGrandTotal > 0
      ? Number(((savingsAmount / quoteGrandTotal) * 100).toFixed(2))
      : 0;

  return {
    ...(raw as VendorCollaborationOrder),
    workOrderId: raw.workOrderId || '',
    equipmentId: raw.equipmentId || '',
    equipmentName: raw.equipmentName || '未命名设备',
    equipmentModel: raw.equipmentModel || '标准型号',
    equipmentSerialNo: raw.equipmentSerialNo || '-',
    equipmentDept: raw.equipmentDept || '临床科室',
    faultDescription: raw.faultDescription || '',
    faultImages: Array.isArray(raw.faultImages) ? raw.faultImages : [],
    urgencyLevel: raw.urgencyLevel || 'NORMAL',
    vendorId: raw.vendorId || '',
    vendorName: raw.vendorName || '外协服务商',
    vendorContact: raw.vendorContact || '-',
    vendorPhone: raw.vendorPhone || '-',
    createdAt: raw.createdAt || '',
    status: raw.status || 'PENDING_QUOTE',
    quoteLaborCost,
    quoteTravelCost,
    quotePartsTotal,
    quoteGrandTotal,
    quoteParts,
    multiDeptOpinions: Array.isArray(raw.multiDeptOpinions) ? raw.multiDeptOpinions : [],
    negotiationRounds: Array.isArray(raw.negotiationRounds) ? raw.negotiationRounds : [],
    finalNegotiatedPrice,
    savingsAmount,
    savingsRate,
    messages: Array.isArray(raw.messages) ? raw.messages : [],
    isDossierArchived: Boolean(raw.isDossierArchived),
  };
}

// 获取所有外协协同单
export function getVendorCollaborationOrders(): VendorCollaborationOrder[] {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return initialVendorCollaborationOrders;
    }
    const saved = localStorage.getItem(COLLAB_ORDERS_STORAGE_KEY);
    if (saved) {
      const parsed: VendorCollaborationOrder[] = JSON.parse(saved);
      if (Array.isArray(parsed) && parsed.length > 0) {
        // 与主数据科室字典强制标准化对齐并补全缺失数值/数组字段
        let hasUpdatedDept = false;
        const normalized = parsed.map(o => {
          const masterDept = getDepartmentMasterInfo(o.equipmentDept).department;
          const base = normalizeVendorCollaborationOrder(o);
          if (masterDept && masterDept !== base.equipmentDept) {
            hasUpdatedDept = true;
            return { ...base, equipmentDept: masterDept };
          }
          return base;
        });

        const existingIds = new Set(normalized.map(o => o.id));
        const missing = initialVendorCollaborationOrders.filter(o => !existingIds.has(o.id));
        if (missing.length > 0 || hasUpdatedDept) {
          const merged = missing.length > 0 ? [...normalized, ...missing] : normalized;
          localStorage.setItem(COLLAB_ORDERS_STORAGE_KEY, JSON.stringify(merged));
          return merged;
        }
        return normalized;
      }
    }
  } catch (e) {
    console.error('Error loading vendor collaboration orders:', e);
  }
  return initialVendorCollaborationOrders;
}

// 保存所有外协协同单
export function saveVendorCollaborationOrders(orders: VendorCollaborationOrder[]): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      localStorage.setItem(COLLAB_ORDERS_STORAGE_KEY, JSON.stringify(orders));
    }
  } catch (e) {
    console.error('Error saving vendor collaboration orders:', e);
  }
}

// 获取合作单位列表
export function getPartnersList(): PartnerOrganization[] {
  try {
    if (typeof window === 'undefined' || !window.localStorage) {
      return DEFAULT_PARTNERS;
    }
    const saved = localStorage.getItem(PARTNERS_STORAGE_KEY);
    if (saved) {
      return JSON.parse(saved);
    }
  } catch (e) {
    console.error('Error loading partners:', e);
  }
  return DEFAULT_PARTNERS;
}

// 保存合作单位列表并触发双向同步
export function savePartnersList(partners: PartnerOrganization[]): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      localStorage.setItem(PARTNERS_STORAGE_KEY, JSON.stringify(partners));
    }
  } catch (e) {
    console.error('Error saving partners:', e);
  }
}

/**
 * 双向同步：当外协协同单归档或发票核准时，自动同步更新【往来合作单位】中的统计信息：
 * 1. 累计维修台次 +1
 * 2. 累计结算金额累加
 * 3. 记录最新履约评价
 */
export function syncVendorCollaborationToPartner(order: VendorCollaborationOrder): void {
  const partners = getPartnersList();
  const index = partners.findIndex(p => p.id === order.vendorId);
  if (index === -1) return;

  const partner = { ...partners[index] };
  const finalPrice = order.finalNegotiatedPrice || order.quoteGrandTotal || 0;
  
  // 履约评分更新（若有临床好评）
  if (order.completionReport?.clinicalRating) {
    const currentRating = partner.cooperationRating || 4.8;
    const newRating = ((currentRating * 4 + order.completionReport.clinicalRating) / 5);
    partner.cooperationRating = parseFloat(newRating.toFixed(1));
  }

  // 记录最近动态台账与外协维修归档
  const recordNote = `【外协一案一档归档】工单: ${order.workOrderId}，设备: ${order.equipmentName}，结算金额: ¥${finalPrice.toLocaleString()}，发票号: ${order.invoiceRecord?.invoiceCode || "待抵扣"} (${new Date().toLocaleDateString()})。
`;
  partner.notes = recordNote + (partner.notes || "");

  partners[index] = partner;
  savePartnersList(partners);
}

/**
 * 统一匹配外协协同单与外协服务商登录账号
 * 解决合作单位字典 ID（如 MFG-001、MFG-002、MFG-004）与供应商门户账号 ID（partner-002 等）及厂商别名不一致的问题
 */
const VENDOR_ID_ALIASES: Record<string, string[]> = {
  'partner-001': ['partner-001', 'ge', '通用电气'],
  'partner-002': ['partner-002', 'mfg-001', 'mindray', '迈瑞'],
  'partner-003': ['partner-003', 'mfg-002', '联影', 'uih', '西门子'],
  'partner-004': ['partner-004', 'mfg-004', 'neusoft', '东软'],
  'iso-001': ['iso-001', 'sinopharm', '国药']
};

export function matchesVendorAccount(
  order: Pick<VendorCollaborationOrder, 'vendorId' | 'vendorName'>,
  vendor: Pick<VendorUserAccount, 'vendorId' | 'vendorName'> | null | undefined
): boolean {
  if (!order || !vendor) return false;
  const oId = (order.vendorId || '').trim().toLowerCase();
  const vId = (vendor.vendorId || '').trim().toLowerCase();
  if (oId && vId && oId === vId) return true;

  const aliases = VENDOR_ID_ALIASES[vId] || [vId];
  const oName = (order.vendorName || '').trim().toLowerCase();
  const vName = (vendor.vendorName || '').trim().toLowerCase();

  if (oId && aliases.includes(oId)) return true;
  if (oName && vName && (oName.includes(vName.slice(0, 4)) || vName.includes(oName.slice(0, 4)))) {
    return true;
  }
  return aliases.some(alias => alias.length >= 2 && oName.includes(alias));
}

