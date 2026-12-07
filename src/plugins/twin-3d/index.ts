import type { Twin3dShell } from '@/lib/twin3d-payload'
import type { PluginAiSpec } from '@/plugins/ai-types'
import type { AppPlugin } from '@/plugins/types'

/**
 * 示范纯白模空间壳（8.2m × 6.2m 一室一厅）：
 * 严格遵循黄金数据边界——仅含建筑墙体、门窗洞口、房间区域、白模软装与光影参数，
 * 不含任何智能开关/灯光/传感器实体与商品 SKU、报价，真实设备由 Eevee `pointMap` 单源投影。
 */
export function createDemoTwin3dShell(): Twin3dShell {
  return {
    lightingDesignMode: 'no_main_light',
    acDesignMode: 'central',
    walls: [
      { id: 'W_N', start: [0, 0], end: [8200, 0], type: 'exterior' },
      { id: 'W_E', start: [8200, 0], end: [8200, 6200], type: 'exterior' },
      { id: 'W_S', start: [8200, 6200], end: [0, 6200], type: 'exterior' },
      { id: 'W_W', start: [0, 6200], end: [0, 0], type: 'exterior' },
      { id: 'W_MID_V', start: [4700, 0], end: [4700, 6200], type: 'interior' },
      { id: 'W_BATH_N', start: [4700, 3900], end: [8200, 3900], type: 'interior' },
    ],
    openings: [
      {
        id: 'D_ENTRY',
        wallId: 'W_S',
        type: 'entry_door',
        offsetAlongWall: 6150,
        width: 1000,
        swingSide: 'right',
        hingeAt: 'start',
        openAngleDeg: 35,
      },
      {
        id: 'D_BED',
        wallId: 'W_MID_V',
        type: 'interior_door',
        offsetAlongWall: 3250,
        width: 900,
        swingSide: 'left',
        hingeAt: 'end',
        openAngleDeg: 36,
      },
      {
        id: 'D_BATH',
        wallId: 'W_MID_V',
        type: 'interior_door',
        offsetAlongWall: 4900,
        width: 800,
        swingSide: 'left',
        hingeAt: 'start',
        openAngleDeg: 38,
      },
      {
        id: 'WIN_LIVING',
        wallId: 'W_N',
        type: 'floor_window',
        offsetAlongWall: 2350,
        width: 2400,
        sillHeight: 150,
        height: 2250,
      },
      {
        id: 'WIN_BED',
        wallId: 'W_E',
        type: 'bay_window',
        offsetAlongWall: 1950,
        width: 1800,
        sillHeight: 500,
        height: 1800,
      },
      {
        id: 'WIN_BATH',
        wallId: 'W_E',
        type: 'standard_window',
        offsetAlongWall: 5050,
        width: 900,
        sillHeight: 1150,
        height: 1100,
      },
    ],
    rooms: [
      {
        id: 'living_dining',
        name: '客餐厅 · 开放厨房',
        type: 'living_dining',
        polygon: [
          [120, 120],
          [4640, 120],
          [4640, 6080],
          [120, 6080],
        ],
      },
      {
        id: 'master_bedroom',
        name: '主卧',
        type: 'master_bedroom',
        polygon: [
          [4760, 120],
          [8080, 120],
          [8080, 3840],
          [4760, 3840],
        ],
      },
      {
        id: 'bathroom',
        name: '卫生间',
        type: 'bathroom',
        isWetArea: true,
        polygon: [
          [4760, 3960],
          [8080, 3960],
          [8080, 6080],
          [4760, 6080],
        ],
      },
    ],
    furniture: [
      {
        id: 'demo_sofa',
        assetId: 'sofa_3seat',
        label: '客厅三人沙发（白模）',
        roomId: 'living_dining',
        placement: {
          mode: 'wall_attach',
          wallId: 'W_W',
          roomId: 'living_dining',
          anchor: 'center',
          offsetAlongWall: 900,
        },
      },
      {
        id: 'demo_coffee_table',
        assetId: 'coffee_table_rect',
        label: '客厅茶几（白模）',
        roomId: 'living_dining',
        placement: {
          mode: 'relative_to',
          targetItemId: 'demo_sofa',
          relation: 'front',
          gap: 550,
        },
      },
      {
        id: 'demo_tv_console',
        assetId: 'tv_console',
        label: '客厅电视柜（白模）',
        roomId: 'living_dining',
        placement: {
          mode: 'wall_attach',
          wallId: 'W_MID_V',
          roomId: 'living_dining',
          anchor: 'start',
          offsetAlongWall: 2200,
        },
      },
      {
        id: 'demo_entry_cab',
        assetId: 'entry_cabinet',
        label: '入户玄关柜（白模）',
        roomId: 'living_dining',
        size: { width: 1200, depth: 360, height: 2350 },
        placement: {
          mode: 'wall_attach',
          wallId: 'W_S',
          roomId: 'living_dining',
          anchor: 'start',
          offsetAlongWall: 4200,
        },
      },
      {
        id: 'demo_dining_table',
        assetId: 'dining_table',
        label: '餐厅餐桌（白模）',
        roomId: 'living_dining',
        size: { width: 1400, depth: 800, height: 750 },
        placement: { mode: 'world', position: [3300, 4450], rotationDeg: 0 },
      },
      {
        id: 'demo_bed_master',
        assetId: 'bed_double',
        label: '主卧双人床（白模）',
        roomId: 'master_bedroom',
        placement: {
          mode: 'wall_attach',
          wallId: 'W_N',
          roomId: 'master_bedroom',
          anchor: 'center',
          offsetAlongWall: 0,
        },
      },
      {
        id: 'demo_wardrobe_master',
        assetId: 'wardrobe',
        label: '主卧衣柜（白模）',
        roomId: 'master_bedroom',
        placement: {
          mode: 'wall_attach',
          wallId: 'W_BATH_N',
          roomId: 'master_bedroom',
          anchor: 'center',
          offsetAlongWall: 0,
        },
      },
      {
        id: 'demo_bath_vanity',
        assetId: 'bathroom_vanity',
        label: '浴室柜（白模）',
        roomId: 'bathroom',
        placement: {
          mode: 'wall_attach',
          wallId: 'W_BATH_N',
          roomId: 'bathroom',
          anchor: 'end',
          offsetAlongWall: 900,
        },
      },
    ],
  }
}

export const TWIN_3D_PLUGIN_META: Omit<AppPlugin, 'ai'> = {
  id: 'twin-3d',
  category: 'tool',
  stage: 'design',
  entry: { label: '打开 3D 空间', href: (id) => `/projects/${id}/twin-3d` },
  tagline: '2D 点位图实时映射 3D 白模空间与 2K 漫游渲染',
  name: '3D 智控空间（数字孪生）',
  description:
    '基于同源 Web 3D 引擎呈现户型墙体、门窗与白模软装，由 2D 点位图单源驱动设备定位与零售信息，支持 2D ⇄ 3D 视图联动、2K 渲染图回存媒体库与业主免登录 3D 漫游分享。',
  status: 'ready',
  where: '项目 → 3D 空间、业主分享页「3D 空间漫游」',
  provides: [
    '3D 空间漫游',
    '点位双向联动',
    '2D ⇄ 3D 切换',
    '2K 快照存媒体库',
    '业主免登录 3D 预览',
  ],
}

export const TWIN_3D_AI_SPEC: PluginAiSpec = {
  permissions: ['projects:read', 'projects:write', 'point-map:read'],
  guidance: [
    '用户要打开项目 3D 空间模型或切换 2D/3D 漫游预览时，引导其进入 /projects/[id]/twin-3d。若项目尚未生成 3D 空间，可提示用户在页面主动点击「生成本项目 3D 空间（消耗 80 积分）」从已上传的真实户型图与点位区域一键构建（不会默认自动生成；失败自动全额退还；生成后查看、2K 导出与业主分享不再额外扣费）。',
    'Projects.twin3d 只保存纯白模建筑与软装壳，智能设备与报价始终由点位图和产品库实时投影，不会重复计数或改变报价金额。',
  ],
  knowledge: [
    {
      id: 'twin-3d-boundary',
      title: '3D 智控空间单源数据边界',
      summary: 'Projects.twin3d 只存白模空间壳；设备点位与价格由点位图实时投影',
      rules: [
        '所有墙体、门窗与白模家具不绑定商品 SKU 与价格，修改 3D 白模不会影响 2D 点位统计与报价台总价。',
        '业主分享页仅在项目已配置 twin3d 且通过链接/密码校验后展示只读 3D 空间漫游，成本价与内部备注严格脱敏。',
      ],
    },
  ],
  tools: [],
  skills: [],
}
