import { describe, expect, it } from 'vitest';
import {
  compileEeveeProjectToFloorPlan,
  type EeveeProjectTwinPayload,
} from '../src/eevee/pointMapCompiler';

function buildIssue615Payload(): EeveeProjectTwinPayload {
  return {
    projectId: 'proj-issue-615',
    projectName: '夜测A-350平大平层',
    sheet: {
      id: 'sh-1',
      name: '一层平面图',
      imageUrl: '/api/media/file/350-std.png',
      width: 2400,
      height: 1600,
      x: 0,
      y: 0,
      sourceWidth: 2400,
      sourceHeight: 1600,
    },
    shell: {
      backdrop2d: {
        imageUrl: '/api/media/file/350-std.png',
        sourceWidth: 2400,
        sourceHeight: 1600,
        wallBoundsPx: { west: 240, east: 2160, north: 160, south: 1440 },
        wallBoundsMm: { minX: 0, maxX: 16000, minY: 0, maxY: 10000 },
      },
      walls: [
        { id: 'W_N', start: [0, 0], end: [16000, 0], type: 'exterior', thickness: 240 },
        { id: 'W_E', start: [16000, 0], end: [16000, 10000], type: 'exterior', thickness: 240 },
        { id: 'W_S', start: [16000, 10000], end: [0, 10000], type: 'exterior', thickness: 240 },
        { id: 'W_W', start: [0, 10000], end: [0, 0], type: 'exterior', thickness: 240 },
        { id: 'W_CORE', start: [5300, 0], end: [5300, 10000], type: 'interior', thickness: 200 },
      ],
      openings: [
        { id: 'OP_1', wallId: 'W_S', type: 'entry_door', offsetAlongWall: 8000, width: 1000 },
      ],
      rooms: [
        {
          id: 'area-2d-living',
          name: '客厅',
          type: 'living',
          polygon: [
            [5400, 200],
            [15800, 200],
            [15800, 9600],
            [5400, 9600],
          ],
        },
        {
          id: 'R_small_elev',
          name: '小电梯/储藏间',
          type: 'utility',
          polygon: [
            [200, 2600],
            [2200, 2600],
            [2200, 4400],
            [200, 4400],
          ],
        },
        {
          id: 'area-2d-utility',
          name: '杂物设备间',
          type: 'utility',
          polygon: [
            [200, 4600],
            [4400, 4600],
            [4400, 6600],
            [2200, 6600],
            [2200, 9600],
            [200, 9600],
          ],
        },
      ],
    },
    points: [
      // 1) 直连命中已绑定 room.id
      {
        id: 'pt-direct-utility',
        code: 'S01',
        deviceType: 'switch-2',
        areaId: 'area-2d-utility',
        rx: 0.1 + (1100 / 16000) * 0.8,
        ry: 0.1 + (8000 / 10000) * 0.8,
        unitPrice: 249,
      },
      // 2) 2D 拆分/未匹配 areaId → 无缝回退按真实坐标 pointInPolygon 落入 L 型杂物设备间东翼
      {
        id: 'pt-split-area-fallback',
        code: 'L01',
        deviceType: 'downlight',
        areaId: 'area-2d-utility-extra-split',
        rx: 0.1 + (3600 / 16000) * 0.8,
        ry: 0.1 + (5600 / 10000) * 0.8,
        unitPrice: 129,
      },
      // 3) 2D 漏框无 areaId → 按真实坐标 pointInPolygon 精准落入小电梯/储藏间
      {
        id: 'pt-unboxed-elev',
        code: 'L02',
        deviceType: 'downlight',
        areaId: null,
        rx: 0.1 + (1200 / 16000) * 0.8,
        ry: 0.1 + (3500 / 10000) * 0.8,
        unitPrice: 129,
      },
      // 4) 墙中线边界开关（未带 areaId，坐标在西墙内侧外 100mm，不在任何房间 polygon 内）→ 最近邻房间轮廓兜底落入小电梯/储藏间，绝不跳回 rooms[0] 客厅
      {
        id: 'pt-wall-edge-nearest',
        code: 'S02',
        deviceType: 'switch-1',
        areaId: 'area-2d-unmatched',
        rx: 0.1 + (100 / 16000) * 0.8,
        ry: 0.1 + (3500 / 10000) * 0.8,
        unitPrice: 189,
      },
      // 5) 边界折线灯带（未匹配 areaId，紧贴杂物设备间外边缘 80mm）→ 最近邻房间轮廓兜底落入杂物设备间，绝不跳回客厅
      {
        id: 'pt-strip-edge-nearest',
        code: 'LS01',
        deviceType: 'light-strip',
        areaId: 'area-2d-unmatched-strip',
        stripPath: [
          [0.1 + (120 / 16000) * 0.8, 0.1 + (7000 / 10000) * 0.8],
          [0.1 + (120 / 16000) * 0.8, 0.1 + (8800 / 10000) * 0.8],
        ],
        unitPrice: 99,
      },
    ],
  };
}

describe('Issue #615 · pointMapCompiler 房间归属直连与真实 3D 多边形/最近邻兜底', () => {
  it('已绑定 areaId 直连、未匹配/漏框 areaId 按多边形落位、贴墙边界点按最近邻房间兜底且不串房到 rooms[0]', () => {
    const compiled = compileEeveeProjectToFloorPlan(buildIssue615Payload());

    expect(compiled.pointMetaByPointId['pt-direct-utility']).toMatchObject({
      roomId: 'area-2d-utility',
      roomName: '杂物设备间',
      unitPrice: 249,
    });
    expect(compiled.pointMetaByPointId['pt-split-area-fallback']).toMatchObject({
      roomId: 'area-2d-utility',
      roomName: '杂物设备间',
      unitPrice: 129,
    });
    expect(compiled.pointMetaByPointId['pt-unboxed-elev']).toMatchObject({
      roomId: 'R_small_elev',
      roomName: '小电梯/储藏间',
      unitPrice: 129,
    });
    expect(compiled.pointMetaByPointId['pt-wall-edge-nearest']).toMatchObject({
      roomId: 'R_small_elev',
      roomName: '小电梯/储藏间',
      unitPrice: 189,
    });
    expect(compiled.pointMetaByPointId['pt-strip-edge-nearest']).toMatchObject({
      roomId: 'area-2d-utility',
      roomName: '杂物设备间',
      unitPrice: 99,
    });

    // 编译后的 3D ItemSpec.roomId 与 pointMetaByPointId 100% 同步
    expect(
      compiled.plan.items.find((i) => i.id === 'eevee_pt_pt-wall-edge-nearest')?.roomId
    ).toBe('R_small_elev');
    expect(
      compiled.plan.items.find((i) => i.id === 'eevee_pt_pt-split-area-fallback')?.roomId
    ).toBe('area-2d-utility');
    expect(
      compiled.plan.items.find((i) => i.id === 'eevee_pt_pt-strip-edge-nearest')?.roomId
    ).toBe('area-2d-utility');
  });
});
