import type { AiToolSpec } from '@/plugins/ai-types'

import { arr, num, obj, str, toolSpec } from './schema'

/** 点位图逐点位编辑工具（list_point_map / edit_point_map）。 */
export const pointMapToolSpecs: AiToolSpec[] = [
  toolSpec(
    'list_point_map',
    '查看点位图',
    '读取图纸、房间和点位摘要及真实 ID。修改前用本工具获取 ID；坐标为编辑器场景中的点位中心。',
    ['point-map:read'],
    obj({ projectId: str('项目 ID（可选，不传则读取当前关联项目）') }),
    { creditCost: 0.2, projectArg: 'projectId' },
  ),
  toolSpec(
    'edit_point_map',
    '编辑点位图',
    '按 list_point_map 或新增结果的 ID 批量编辑点位或房间。坐标为点位中心。可组合移动、删除、修改（以及无户型图或用户明确给定精确坐标时的新增），最多 50 条，逐条返回结果。【硬约束】当项目已上传户型图时，严禁凭房间框盲猜 (x, y) 坐标新增开关、灯具或任何设备，必须改用 plan_points_with_vision 由视觉模型看图落位；本工具仅用于删除、改名、换型号、修改房间或小幅微调。',
    ['point-map:write'],
    obj({
      projectId: str('项目 ID（可选，不传则修改当前关联项目）'),
      add: arr(
        obj(
          {
            type: str('设备类型字典值或中文名，例如 switch-2、人体传感器。'),
            label: str('点位代号（画布上显示的名称/编号，如 K1、Z3）；不传则按设备类型自动生成'),
            x: num('点位中心 x（场景坐标）；与 y 一起省略时落在 roomId/sheetId 中心'),
            y: num('点位中心 y（场景坐标）'),
            sheetId: str('目标图纸 id（list_point_map 的 sheets[].id；可选）'),
            roomId: str('目标房间 id（list_point_map 的 areas[].id；可选，优先于 sheetId 定位）'),
            productId: str('指定产品库型号 id（可选；不传则按项目默认型号/自动选型）'),
          },
          ['type'],
        ),
        '新增点位（项目已上传户型图时禁止用本字段盲猜坐标添加开关/灯具/设备，必须改用 plan_points_with_vision）',
      ),
      move: arr(
        obj(
          {
            id: str('点位 id（list_point_map 的 points[].id）'),
            x: num('移动后的点位中心 x（场景坐标）'),
            y: num('移动后的点位中心 y（场景坐标）'),
            dx: num('相对当前中心的水平偏移（正数向右）；与 x 二选一'),
            dy: num('相对当前中心的垂直偏移（正数向下）；与 y 二选一'),
          },
          ['id'],
        ),
        '移动点位（可一次移动多个）',
      ),
      remove: arr(
        obj({ id: str('点位 id（points[].id）或房间 id（areas[].id）') }, ['id']),
        '删除点位或房间（删除房间不会删除房间里的点位）',
      ),
      update: arr(
        obj(
          {
            id: str('点位 id 或房间 id（决定 update 的对象）'),
            name: str('点位：新代号（画布显示名称）；房间：新房间名'),
            label: str('点位代号（name 的别名）'),
            type: str('点位：新设备类型（字典值或中文名）'),
            productId: {
              type: ['string', 'null'],
              description: '点位：指定产品型号 id；传 null 清除指定型号',
            },
            areaType: str(
              '房间：房间类型（entrance/living/dining/kitchen/bedroom/kids/study/bathroom/balcony/corridor/cloakroom/utility）',
            ),
            polygon: {
              type: ['array', 'null'],
              description:
                '房间：场景坐标多边形 [[x,y],…]（至少 3 个顶点）；传 null 或 [] 恢复矩形范围。不传 polygon 时只改名称/类型',
              items: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2 },
            },
          },
          ['id'],
        ),
        '修改点位名称/类型/型号，或修改房间名称/类型/多边形',
      ),
    }),
    { creditCost: 1, mutates: true, projectArg: 'projectId' },
  ),
]
