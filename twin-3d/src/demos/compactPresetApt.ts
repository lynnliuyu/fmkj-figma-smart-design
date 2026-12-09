import type { FloorPlanSpec } from '../core/types';

/**
 * 示范户型 2：一室一厅「场景套组（Zones）」极简 AI 驱动示例（8.2m × 6.2m）
 * 展示未来识图 AI 只需调用 5 个标准房间套组（living_standard / dining_set / master_bedroom_suite /
 * kitchen_linear / bathroom_compact）+ 少量门口点位，即可零坐标自动生成整套 3D 布置图！
 */
export const COMPACT_PRESET_APT_PLAN: FloorPlanSpec = {
  meta: {
    id: 'compact_preset_1br',
    name: '套组驱动示范 · 8.2m×6.2m 一室一厅',
    description:
      '演示 AI 通过调用 5 个标准场景套组（Zones）一键布置整屋：无需手算任何家具坐标，全部由空间锚点引擎与国标库自动展开。',
    unit: 'mm',
  },
  walls: [
    // 外墙顺时针闭合
    { id: 'W_N', start: [0, 0], end: [8200, 0], type: 'exterior' },
    { id: 'W_E', start: [8200, 0], end: [8200, 6200], type: 'exterior' },
    { id: 'W_S', start: [8200, 6200], end: [0, 6200], type: 'exterior' },
    { id: 'W_W', start: [0, 6200], end: [0, 0], type: 'exterior' },

    // 室内隔墙：右侧主卧（x=4700..8200, y=0..4000）、右下卫浴（x=4700..8200, y=4000..6200）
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
    { id: 'WIN_LIVING', wallId: 'W_N', type: 'floor_window', offsetAlongWall: 2350, width: 2400, sillHeight: 150, height: 2250 },
    { id: 'WIN_BED', wallId: 'W_E', type: 'bay_window', offsetAlongWall: 1950, width: 1800, sillHeight: 500, height: 1800 },
    { id: 'WIN_BATH', wallId: 'W_E', type: 'standard_window', offsetAlongWall: 5050, width: 900, sillHeight: 1150, height: 1100 },
  ],
  rooms: [
    {
      id: 'living_dining',
      name: '客餐厅 · 开放厨房',
      type: 'living_dining',
      polygon: [[120, 120], [4640, 120], [4640, 6080], [120, 6080]],
    },
    {
      id: 'master_bedroom',
      name: '主卧',
      type: 'master_bedroom',
      polygon: [[4760, 120], [8080, 120], [8080, 3840], [4760, 3840]],
    },
    {
      id: 'bathroom',
      name: '卫生间',
      type: 'bathroom',
      isWetArea: true,
      polygon: [[4760, 3960], [8080, 3960], [8080, 6080], [4760, 6080]],
    },
  ],
  zones: [
    {
      id: 'zone_living',
      presetId: 'living_standard',
      roomId: 'living_dining',
      primaryWallId: 'W_W',
      oppositeWallId: 'W_MID_V',
      offsetAlongWall: 1300,
      options: { sofaType: '3seat' },
    },
    {
      id: 'zone_kitchen',
      presetId: 'kitchen_linear',
      roomId: 'living_dining',
      primaryWallId: 'W_W',
      offsetAlongWall: -1550,
    },
    {
      id: 'zone_master',
      presetId: 'master_bedroom_suite',
      roomId: 'master_bedroom',
      primaryWallId: 'W_N',
      secondaryWallId: 'W_BATH_N',
      offsetAlongWall: 2350,
      options: { bedWidth: 1800 },
    },
    {
      id: 'zone_bath',
      presetId: 'bathroom_compact',
      roomId: 'bathroom',
      primaryWallId: 'W_BATH_N',
      secondaryWallId: 'W_E',
    },
  ],
  items: [
    {
      id: 'entry_shoe_cab',
      assetId: 'entry_cabinet',
      label: '入户玄关柜',
      roomId: 'living_dining',
      size: { width: 1200, depth: 360, height: 2350 },
      placement: { mode: 'wall_attach', wallId: 'W_S', roomId: 'living_dining', anchor: 'start', offsetAlongWall: 4200 },
    },
    {
      id: 'dining_t',
      assetId: 'dining_table',
      label: '四人餐桌',
      roomId: 'living_dining',
      size: { width: 1400, depth: 800, height: 750 },
      placement: { mode: 'world', position: [3300, 4450], rotationDeg: 0 },
    },
    {
      id: 'dining_c1',
      assetId: 'dining_chair',
      label: '餐椅 1',
      roomId: 'living_dining',
      placement: { mode: 'relative_to', targetItemId: 'dining_t', relation: 'back', gap: 50, lateralOffset: -320 },
    },
    {
      id: 'dining_c2',
      assetId: 'dining_chair',
      label: '餐椅 2',
      roomId: 'living_dining',
      placement: { mode: 'relative_to', targetItemId: 'dining_t', relation: 'back', gap: 50, lateralOffset: 320 },
    },
    {
      id: 'dining_c3',
      assetId: 'dining_chair',
      label: '餐椅 3',
      roomId: 'living_dining',
      placement: { mode: 'relative_to', targetItemId: 'dining_t', relation: 'front', gap: 50, lateralOffset: -320, rotationOffsetDeg: 180 },
    },
    {
      id: 'dining_c4',
      assetId: 'dining_chair',
      label: '餐椅 4',
      roomId: 'living_dining',
      placement: { mode: 'relative_to', targetItemId: 'dining_t', relation: 'front', gap: 50, lateralOffset: 320, rotationOffsetDeg: 180 },
    },
    {
      id: 'dining_light',
      assetId: 'pendant_light',
      label: '餐厅吊灯',
      roomId: 'living_dining',
      placement: { mode: 'relative_to', targetItemId: 'dining_t', relation: 'center_above' },
    },
    {
      id: 'mep_entry_sw',
      assetId: 'switch_double',
      label: '入户门锁侧智能双开开关',
      roomId: 'living_dining',
      placement: { mode: 'wall_attach', wallId: 'W_S', roomId: 'living_dining', anchor: 'opening_latch', openingId: 'D_ENTRY' },
    },
    {
      id: 'mep_entry_dist',
      assetId: 'distribution_box',
      label: '强电配电箱',
      roomId: 'living_dining',
      placement: { mode: 'wall_attach', wallId: 'W_S', roomId: 'living_dining', anchor: 'start', offsetAlongWall: 5050 },
    },
    {
      id: 'mep_bed_sw',
      assetId: 'switch_single',
      label: '主卧门锁侧智能单开开关',
      roomId: 'master_bedroom',
      placement: { mode: 'wall_attach', wallId: 'W_MID_V', roomId: 'master_bedroom', anchor: 'opening_latch', openingId: 'D_BED' },
    },
    {
      id: 'mep_bath_sw',
      assetId: 'switch_double',
      label: '卫浴门锁侧智能双开开关',
      roomId: 'bathroom',
      placement: { mode: 'wall_attach', wallId: 'W_MID_V', side: 'right', anchor: 'opening_latch', openingId: 'D_BATH' },
    },
  ],
};
