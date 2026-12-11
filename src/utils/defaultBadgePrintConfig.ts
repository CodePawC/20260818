import type { B32PersistentConfig } from './niimbotB32Sdk';

/**
 * 院内预置永久标识牌模板配置（服务端与浏览器双端兜底固化）
 * 包含「五莲县人民医院医疗设备标识60×40 标准模板」与 K3W 50×30mm 自定义纸张规格。
 */
export const DEFAULT_B32_PERSISTENT_CONFIG: B32PersistentConfig = {
  savedTemplates: [
    {
      id: 'tpl_mxh35py1_pw8f',
      name: '五莲县人民医院医疗设备标识60×40 标准模板',
      sizePreset: '60x40',
      widthMm: 60,
      heightMm: 40,
      paperColor: 'white',
      paperType: 1,
      defaultDensity: 8,
      template: {
        sizePreset: '60x40',
        widthMm: 60,
        heightMm: 40,
        paperColor: 'white',
        elements: [
          {
            id: 'outer_frame',
            label: '外框边框',
            type: 'graph',
            visible: false,
            x: 2,
            y: 2,
            width: 56,
            height: 36,
            rotate: 0,
            lineWidth: 0.35,
            lineType: 1,
            graphType: 3
          },
          {
            id: 'header_title',
            label: '抬头标题',
            type: 'text',
            visible: false,
            x: 3.4,
            y: 2.6,
            width: 53.2,
            height: 7.6,
            rotate: 0,
            textTemplate: '五莲县人民医院设备管理标识一类：{{level1Category}}',
            fontSize: 3.2,
            bold: true,
            alignH: 1,
            alignV: 1
          },
          {
            id: 'header_divider',
            label: '抬头分隔线',
            type: 'line',
            visible: false,
            x: 2.3,
            y: 10.4,
            width: 55.4,
            height: 0.35,
            rotate: 0,
            lineType: 1
          },
          {
            id: 'qr_code',
            label: '二维码',
            type: 'qrCode',
            visible: true,
            x: 43.5,
            y: 20.2,
            width: 14.4,
            height: 14.4,
            rotate: 0
          },
          {
            id: 'field_name',
            label: '设备名称',
            type: 'text',
            visible: true,
            x: 2,
            y: 16.6,
            width: 56.3,
            height: 4.1,
            rotate: 0,
            textTemplate: '产品名称：{{name}}',
            fontSize: 2.6,
            bold: false,
            alignH: 0,
            alignV: 1
          },
          {
            id: 'field_model',
            label: '规格型号',
            type: 'text',
            visible: true,
            x: 2.1,
            y: 20.6,
            width: 39.6,
            height: 4.1,
            rotate: 0,
            textTemplate: '产品型号：{{model}}',
            fontSize: 2.55,
            bold: false,
            alignH: 0,
            alignV: 1
          },
          {
            id: 'field_sn',
            label: '出厂编号',
            type: 'text',
            visible: true,
            x: 2.2,
            y: 24.7,
            width: 39.8,
            height: 4.3,
            rotate: 0,
            textTemplate: '出厂编号：{{sn}}',
            fontSize: 2.55,
            bold: false,
            alignH: 0,
            alignV: 1
          },
          {
            id: 'field_dept',
            label: '使用科室',
            type: 'text',
            visible: true,
            x: 2.3,
            y: 28.9,
            width: 39.7,
            height: 4.1,
            rotate: 0,
            textTemplate: '使用科室：{{department}}',
            fontSize: 2.55,
            bold: false,
            alignH: 0,
            alignV: 1
          },
          {
            id: 'field_extra',
            label: '注册证号',
            type: 'text',
            visible: true,
            x: 2.4,
            y: 32.7,
            width: 41.3,
            height: 5.3,
            rotate: 0,
            textTemplate: '注册证号：{{registrationNo}}',
            fontSize: 2.55,
            bold: false,
            alignH: 0,
            alignV: 1
          },
          {
            id: 'footer_divider',
            label: '底部分隔虚线',
            type: 'line',
            visible: false,
            x: 2.8,
            y: 33.8,
            width: 54.4,
            height: 0.25,
            rotate: 0,
            lineType: 2
          },
          {
            id: 'footer_left',
            label: '左下溯源码',
            type: 'text',
            visible: false,
            x: 3.4,
            y: 34.15,
            width: 31.36,
            height: 3.65,
            rotate: 0,
            textTemplate: '{{overdueOrCode}}',
            fontSize: 2.1,
            bold: false,
            alignH: 0,
            alignV: 1
          },
          {
            id: 'footer_right',
            label: '右下扫码提示',
            type: 'text',
            visible: false,
            x: 33.36,
            y: 34.15,
            width: 23.24,
            height: 3.65,
            rotate: 0,
            textTemplate: '{{scanHint}}',
            fontSize: 2.1,
            bold: false,
            alignH: 2,
            alignV: 1
          },
          {
            id: 'custom_text_1796878878296_doa',
            label: '设备类别',
            type: 'text',
            visible: true,
            x: 16.2,
            y: 8.2,
            width: 33.6,
            height: 3.1,
            rotate: 0,
            textTemplate: '类别：{{category}}',
            fontFamily: 'default',
            fontSize: 2.6,
            bold: true,
            italic: false,
            alignH: 0,
            alignV: 1,
            custom: true
          },
          {
            id: 'custom_text_1796878986727_oyb',
            label: '自定义文本',
            type: 'text',
            visible: true,
            x: 46.3,
            y: 34.5,
            width: 11,
            height: 4.2,
            rotate: 0,
            textTemplate: '扫码报修',
            fontFamily: 'default',
            fontSize: 2.4,
            bold: false,
            italic: false,
            alignH: 0,
            alignV: 1,
            custom: true
          }
        ]
      },
      updatedAt: '2026-12-10T05:22:17.216Z'
    }
  ],
  customPaperPresets: [
    {
      id: 'custom_50x30_t95j',
      code: 'K3W',
      material: '热敏',
      paperTypeLabel: '间隙纸',
      sizePreset: 'custom_50x30_t95j',
      widthMm: 50,
      heightMm: 30,
      paperType: 1,
      printMode: 1,
      defaultDensity: 3,
      paperColor: 'white',
      isCustom: true
    }
  ],
  activeTemplateBySize: {
    '60x40': 'tpl_mxh35py1_pw8f'
  },
  updatedAt: '2026-12-10T05:22:17.216Z'
};

export function cloneDefaultB32PersistentConfig(): B32PersistentConfig {
  return JSON.parse(JSON.stringify(DEFAULT_B32_PERSISTENT_CONFIG)) as B32PersistentConfig;
}
