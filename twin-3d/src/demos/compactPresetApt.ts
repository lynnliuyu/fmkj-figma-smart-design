import type { FloorPlanSpec } from '../core/types';
import { atWorld, door, item, onWall, rect, relTo, room, wall, win } from './planHelpers';

/**
 * 示范户型 2：一室一厅「场景套组（Zones）」极简 AI 驱动示例（8.2m × 6.2m）
 * 展示未来识图 AI 只需调用 5 个标准房间套组 + 少量门口点位，即可零坐标自动生成整套 3D 布置图。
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
    wall('W_N', 0, 0, 8200, 0, 'exterior'),
    wall('W_E', 8200, 0, 8200, 6200, 'exterior'),
    wall('W_S', 8200, 6200, 0, 6200, 'exterior'),
    wall('W_W', 0, 6200, 0, 0, 'exterior'),
    wall('W_MID_V', 4700, 0, 4700, 6200, 'interior'),
    wall('W_BATH_N', 4700, 3900, 8200, 3900, 'interior'),
  ],
  openings: [
    door('D_ENTRY', 'W_S', 'entry_door', 6150, 1000, { swingSide: 'right', hingeAt: 'start', openAngleDeg: 35 }),
    door('D_BED', 'W_MID_V', 'interior_door', 3250, 900, { swingSide: 'left', hingeAt: 'end', openAngleDeg: 36 }),
    door('D_BATH', 'W_MID_V', 'interior_door', 4900, 800, { swingSide: 'left', hingeAt: 'start', openAngleDeg: 38 }),
    win('WIN_LIVING', 'W_N', 'floor_window', 2350, 2400, 150, 2250),
    win('WIN_BED', 'W_E', 'bay_window', 1950, 1800, 500, 1800),
    win('WIN_BATH', 'W_E', 'standard_window', 5050, 900, 1150, 1100),
  ],
  rooms: [
    room('living_dining', '客餐厅 · 开放厨房', 'living_dining', rect(120, 120, 4640, 6080)),
    room('master_bedroom', '主卧', 'master_bedroom', rect(4760, 120, 8080, 3840)),
    room('bathroom', '卫生间', 'bathroom', rect(4760, 3960, 8080, 6080), { isWetArea: true }),
  ],
  zones: [
    { id: 'zone_living', presetId: 'living_standard', roomId: 'living_dining', primaryWallId: 'W_W', oppositeWallId: 'W_MID_V', offsetAlongWall: 1300, options: { sofaType: '3seat' } },
    { id: 'zone_kitchen', presetId: 'kitchen_linear', roomId: 'living_dining', primaryWallId: 'W_W', offsetAlongWall: -1550 },
    { id: 'zone_master', presetId: 'master_bedroom_suite', roomId: 'master_bedroom', primaryWallId: 'W_N', secondaryWallId: 'W_BATH_N', offsetAlongWall: 2350, options: { bedWidth: 1800 } },
    { id: 'zone_bath', presetId: 'bathroom_compact', roomId: 'bathroom', primaryWallId: 'W_BATH_N', secondaryWallId: 'W_E' },
  ],
  items: [
    item('entry_shoe_cab', 'entry_cabinet', '入户玄关柜', 'living_dining', onWall('W_S', 'living_dining', 'start', 4200), [1200, 360, 2350]),
    item('dining_t', 'dining_table', '四人餐桌', 'living_dining', atWorld(3300, 4450, 0), [1400, 800, 750]),
    item('dining_c1', 'dining_chair', '餐椅 1', 'living_dining', relTo('dining_t', 'back', 50, -320)),
    item('dining_c2', 'dining_chair', '餐椅 2', 'living_dining', relTo('dining_t', 'back', 50, 320)),
    item('dining_c3', 'dining_chair', '餐椅 3', 'living_dining', relTo('dining_t', 'front', 50, -320, 180)),
    item('dining_c4', 'dining_chair', '餐椅 4', 'living_dining', relTo('dining_t', 'front', 50, 320, 180)),
    item('dining_light', 'pendant_light', '餐厅吊灯', 'living_dining', relTo('dining_t', 'center_above')),
    item('mep_entry_sw', 'switch_double', '入户门锁侧智能双开开关', 'living_dining', onWall('W_S', 'living_dining', 'opening_latch', undefined, { openingId: 'D_ENTRY' })),
    item('mep_entry_dist', 'distribution_box', '强电配电箱', 'living_dining', onWall('W_S', 'living_dining', 'start', 5050)),
    item('mep_bed_sw', 'switch_single', '主卧门锁侧智能单开开关', 'master_bedroom', onWall('W_MID_V', 'master_bedroom', 'opening_latch', undefined, { openingId: 'D_BED' })),
    item('mep_bath_sw', 'switch_double', '卫浴门锁侧智能双开开关', 'bathroom', onWall('W_MID_V', undefined, 'opening_latch', undefined, { side: 'right', openingId: 'D_BATH' })),
  ],
};
