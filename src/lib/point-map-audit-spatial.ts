/**
 * 点位避坑体检空间冲突规则（规则 1–3：平开门弧线/门后盲区、高柜遮挡重叠、电动窗帘与风管机包梁净空）。
 * 严禁引入 DOM / React / Three.js。
 */
import { areaOutline, type AreaInfo } from '@/lib/point-scene'
import { pointInPolygonWithMargin } from '@/lib/twin3d-furniture-fit'
import type { Twin3dRoomSpec, Twin3dShell, Twin3dVec2Mm } from '@/lib/twin3d-types'

import {
  dist2D,
  isCurtainConflictFurniture,
  isHvacFurniture,
  isTallOccludingFurniture,
  pointToObbDistMm,
  pointToPolygonEdgeDist,
  pointToSegmentDist,
  rayObbHitDistMm,
  type ResolvedFurniture,
  type WallFrame,
} from './point-map-audit-geometry'
import type { PointMapAuditFinding } from './point-map-audit'

const SWITCH_TYPES = new Set(['switch-1', 'switch-2', 'switch-3', 'switch-4'])
const WALL_CONTROL_TYPES = new Set([...SWITCH_TYPES, 'touch-panel'])
const OCCLUDABLE_SENSOR_TYPES = new Set(['motion-sensor', 'camera'])
const OCCLUDABLE_RF_TYPES = new Set(['ap-node', 'ceiling-ap'])
const OCCLUDABLE_WALL_TYPES = new Set([
  'motion-sensor',
  'camera',
  'ap-node',
  'ceiling-ap',
  'socket',
  'socket-double',
  'socket-usb',
  'network-panel',
])
const TRACK_SPOT_TYPES = new Set(['track-light', 'spotlight'])
const HABITABLE_ROOM_TYPES = new Set([
  'living',
  'dining',
  'living_dining',
  'bedroom',
  'master_bedroom',
  'study',
  'kids',
  'theater',
  'leisure',
])

export type SpatialAuditPoint = {
  id: string
  code: string
  deviceType: string
  label: string
  sheetId: string | null
  areaId: string | null
  roomName: string | null
  cx: number
  cy: number
  angle: number
  xMm: number
  yMm: number
  hasCoords: boolean
}

export type PushForPointFn = (
  pt: SpatialAuditPoint,
  spec: Pick<
    PointMapAuditFinding,
    'id' | 'ruleId' | 'category' | 'severity' | 'title' | 'reason' | 'suggestion'
  > & { relatedPointIds?: string[]; roomName?: string | null },
) => void

export function runSpatialConflictRules(ctx: {
  auditPoints: readonly SpatialAuditPoint[]
  has3dShell: boolean
  shell: Twin3dShell | null
  mmPerUnit: number
  areaById: ReadonlyMap<string, AreaInfo>
  rooms3d: readonly Twin3dRoomSpec[]
  roomCentroids3d: ReadonlyMap<string, Twin3dVec2Mm>
  wallFrameById: ReadonlyMap<string, WallFrame>
  furnitureList: readonly ResolvedFurniture[]
  pushForPoint: PushForPointFn
}) {
  const {
    auditPoints,
    has3dShell,
    shell,
    mmPerUnit,
    areaById,
    rooms3d,
    roomCentroids3d,
    wallFrameById,
    furnitureList,
    pushForPoint,
  } = ctx

  /* ---- 规则 1：开关/中控屏落入平开门开启弧线或门后盲区 ---- */
  const wallControls = auditPoints.filter(
    (p) => p.hasCoords && WALL_CONTROL_TYPES.has(p.deviceType),
  )
  if (has3dShell && shell) {
    const swingDoors = shell.openings.filter(
      (o) => o.type === 'entry_door' || o.type === 'interior_door',
    )
    for (const door of swingDoors) {
      const wf = wallFrameById.get(door.wallId)
      if (!wf) continue
      const doorW = door.width ?? (door.type === 'entry_door' ? 960 : 860)
      const t0 = Math.max(0, door.offsetAlongWall - doorW * 0.5)
      const t1 = Math.min(wf.len, door.offsetAlongWall + doorW * 0.5)
      const hingeAtEnd = door.hingeAt === 'end'
      const hingeT = hingeAtEnd ? t1 : t0
      const hx = wf.wall.start[0] + wf.tx * hingeT
      const hy = wf.wall.start[1] + wf.ty * hingeT
      const ux = hingeAtEnd ? -wf.tx : wf.tx
      const uy = hingeAtEnd ? -wf.ty : wf.ty

      let swingNormal: Twin3dVec2Mm = door.swingSide === 'left' ? wf.normalLeft : wf.normalRight
      if (!door.swingSide && rooms3d.length > 0) {
        const midX = wf.wall.start[0] + wf.tx * door.offsetAlongWall
        const midY = wf.wall.start[1] + wf.ty * door.offsetAlongWall
        const rPos = rooms3d.find((r) =>
          pointInPolygonWithMargin(
            midX + wf.normalRight[0] * (wf.halfT + 350),
            midY + wf.normalRight[1] * (wf.halfT + 350),
            r.polygon,
          ),
        )
        const rNeg = rooms3d.find((r) =>
          pointInPolygonWithMargin(
            midX + wf.normalLeft[0] * (wf.halfT + 350),
            midY + wf.normalLeft[1] * (wf.halfT + 350),
            r.polygon,
          ),
        )
        const isPassage = (r?: Twin3dRoomSpec) => r?.type === 'hallway' || r?.type === 'entry'
        swingNormal =
          rNeg && (!rPos || (isPassage(rPos) && !isPassage(rNeg))) ? wf.normalLeft : wf.normalRight
      }

      const openRad = ((door.openAngleDeg ?? 90) * Math.PI) / 180
      const ex = hx + doorW * (Math.cos(openRad) * ux + Math.sin(openRad) * swingNormal[0])
      const ey = hy + doorW * (Math.cos(openRad) * uy + Math.sin(openRad) * swingNormal[1])
      const doorLabel = door.type === 'entry_door' ? '入户平开门' : '室内平开门'

      for (const ctrl of wallControls) {
        const vx = ctrl.xMm - hx
        const vy = ctrl.yMm - hy
        const r = Math.hypot(vx, vy)
        if (r > doorW + 320) continue
        const u = vx * ux + vy * uy
        const s = vx * swingNormal[0] + vy * swingNormal[1]
        const inSwingArc =
          r <= doorW + 60 &&
          s >= -wf.halfT - 60 &&
          u >= -100 &&
          Math.atan2(Math.max(0, s), u) <= openRad + 0.14
        const openLeafDist = pointToSegmentDist(ctrl.xMm, ctrl.yMm, hx, hy, ex, ey).dist
        const inDoorBackBlind =
          s >= -wf.halfT - 40 &&
          ((openLeafDist <= 260 && s >= 40) || (u >= -280 && u <= 40 && s <= 260))
        if (inSwingArc || inDoorBackBlind) {
          pushForPoint(ctrl, {
            id: `door-swing:${ctrl.id}:${door.id}`,
            ruleId: 'door-swing-conflict',
            category: 'door_swing_conflict',
            severity: 'error',
            title: `${ctrl.code} 落入平开门弧线/门后盲区`,
            reason: `${ctrl.label}(${ctrl.code})位于${doorLabel}开启弧线或门后盲区（距门轴约 ${Math.round(r)}mm），推门后易被门扇遮挡或磕碰面板。`,
            suggestion: `将 ${ctrl.code} 移至门锁拉手侧、距门套 150–250mm 处，推门顺手即触。`,
          })
        }
      }
    }
  } else {
    const doorProxies = auditPoints.filter(
      (p) => p.hasCoords && (p.deviceType === 'contact-sensor' || p.deviceType === 'smart-lock'),
    )
    for (const ctrl of wallControls) {
      const hitDoor = doorProxies.find((dp) => dist2D(ctrl.xMm, ctrl.yMm, dp.xMm, dp.yMm) < 220)
      if (hitDoor) {
        pushForPoint(ctrl, {
          id: `door-swing-2d:${ctrl.id}:${hitDoor.id}`,
          ruleId: 'door-swing-conflict',
          category: 'door_swing_conflict',
          severity: 'error',
          title: `${ctrl.code} 紧贴门位可能落入门扇区`,
          reason: `${ctrl.label}(${ctrl.code})与门位标记 ${hitDoor.code} 间距不足 220mm，开关可能被门套或门扇开启弧线遮挡。`,
          suggestion: `将 ${ctrl.code} 移至门锁拉手侧距门框 150–250mm 处，避开门扇开启方向。`,
          relatedPointIds: [ctrl.id, hitDoor.id],
        })
        continue
      }
      const area = ctrl.areaId ? areaById.get(ctrl.areaId) : undefined
      if (area && area.width * mmPerUnit >= 2400 && area.height * mmPerUnit >= 2400) {
        const edgeDistMm = pointToPolygonEdgeDist(ctrl.cx, ctrl.cy, areaOutline(area)) * mmPerUnit
        if (edgeDistMm > 900) {
          pushForPoint(ctrl, {
            id: `door-wall-float:${ctrl.id}`,
            ruleId: 'door-swing-conflict',
            category: 'door_swing_conflict',
            severity: 'warning',
            title: `${ctrl.code} 远离墙边/门侧位`,
            reason: `${ctrl.label}(${ctrl.code})距${area.name}最近边界约 ${Math.round(edgeDistMm)}mm，疑似未贴墙布置或偏离门口顺手位。`,
            suggestion: `将 ${ctrl.code} 贴近门口拉手侧墙面布置，如为岛台/隔断墙体面板可忽略。`,
          })
        }
      }
    }
  }

  /* ---- 规则 2：人体雷达/摄像头/AP/插座与衣柜/高柜/洗烘塔空间重叠或正对遮挡 ---- */
  const occludablePoints = auditPoints.filter(
    (p) => p.hasCoords && OCCLUDABLE_WALL_TYPES.has(p.deviceType),
  )
  if (has3dShell && furnitureList.length > 0) {
    const tallObstacles = furnitureList.filter(isTallOccludingFurniture)
    for (const pt of occludablePoints) {
      let overlapped = false
      for (const furn of tallObstacles) {
        if (pointToObbDistMm(pt.xMm, pt.yMm, furn) <= 80) {
          const isCeilingAp = pt.deviceType === 'ceiling-ap'
          if (isCeilingAp && furn.height < 2100) continue
          overlapped = true
          pushForPoint(pt, {
            id: `furniture-overlap:${pt.id}:${furn.id}`,
            ruleId: 'furniture-overlap',
            category: 'furniture_occlusion',
            severity: isCeilingAp ? 'warning' : 'error',
            title: `${pt.code} 与${furn.label}空间重叠`,
            reason: `${pt.label}(${pt.code})落入${furn.label}占地区域内，安装后会被柜体/机身封堵导致无法插拔、探不到人或严重衰减信号。`,
            suggestion: `将 ${pt.code} 移出${furn.label}范围至旁侧空墙面（净距 ≥200mm）或顶面开阔区。`,
          })
        }
      }
      if (overlapped) continue

      if (OCCLUDABLE_SENSOR_TYPES.has(pt.deviceType)) {
        const room = rooms3d.find((r) => pointInPolygonWithMargin(pt.xMm, pt.yMm, r.polygon))
        const target = room ? roomCentroids3d.get(room.id) : undefined
        let dirX = Math.cos(pt.angle)
        let dirY = Math.sin(pt.angle)
        if (Math.abs(pt.angle) < 1e-4 && target) {
          const d = Math.hypot(target[0] - pt.xMm, target[1] - pt.yMm)
          if (d > 100) {
            dirX = (target[0] - pt.xMm) / d
            dirY = (target[1] - pt.yMm) / d
          }
        }
        for (const furn of tallObstacles) {
          if (furn.height < 1600) continue
          const hitDist = rayObbHitDistMm(pt.xMm, pt.yMm, dirX, dirY, 1200, furn)
          if (hitDist !== null && hitDist > 80) {
            pushForPoint(pt, {
              id: `furniture-occlude:${pt.id}:${furn.id}`,
              ruleId: 'furniture-occlusion',
              category: 'furniture_occlusion',
              severity: hitDist < 600 ? 'error' : 'warning',
              title: `${pt.code} 被${furn.label}正对遮挡`,
              reason: `${pt.label}(${pt.code})前方仅约 ${Math.round(hitDist)}mm 处存在${furn.label}（高 ${Math.round(furn.height)}mm），会严重遮挡探测视野或雷达波束。`,
              suggestion: `将 ${pt.code} 调整至避开${furn.label}正对方向的开阔墙面或顶面，确保前方 ≥1.5m 无高大遮挡。`,
            })
            break
          }
        }
      } else if (OCCLUDABLE_RF_TYPES.has(pt.deviceType)) {
        for (const furn of tallObstacles) {
          if (
            furn.assetId !== 'fridge_double' &&
            furn.assetId !== 'washer_dryer' &&
            furn.height < 2000
          )
            continue
          const gapMm = pointToObbDistMm(pt.xMm, pt.yMm, furn)
          if (gapMm > 80 && gapMm < 350) {
            pushForPoint(pt, {
              id: `furniture-rf-block:${pt.id}:${furn.id}`,
              ruleId: 'furniture-occlusion',
              category: 'furniture_occlusion',
              severity: 'warning',
              title: `${pt.code} 紧邻${furn.label}易遮挡信号`,
              reason: `${pt.label}(${pt.code})距离${furn.label}仅约 ${Math.round(gapMm)}mm，金属家电或通顶高柜会显著削弱 5GHz WiFi 覆盖。`,
              suggestion: `将 ${pt.code} 挪离${furn.label}至少 500mm 或改装房间中央吊顶位置。`,
            })
            break
          }
        }
      }
    }
  } else {
    for (const pt of occludablePoints) {
      if (!OCCLUDABLE_SENSOR_TYPES.has(pt.deviceType) && !OCCLUDABLE_RF_TYPES.has(pt.deviceType))
        continue
      const area = pt.areaId ? areaById.get(pt.areaId) : undefined
      if (!area) continue
      const poly = areaOutline(area)
      let nearEdges = 0
      for (let i = 0; i < poly.length; i++) {
        const [ax, ay] = poly[i]
        const [bx, by] = poly[(i + 1) % poly.length]
        if (pointToSegmentDist(pt.cx, pt.cy, ax, ay, bx, by).dist * mmPerUnit < 120) nearEdges++
      }
      if (nearEdges >= 2) {
        pushForPoint(pt, {
          id: `corner-occlusion-2d:${pt.id}`,
          ruleId: 'furniture-occlusion',
          category: 'furniture_occlusion',
          severity: 'warning',
          title: `${pt.code} 紧贴墙角易被高柜遮挡`,
          reason: `${pt.label}(${pt.code})位于${area.name}墙角死角内（距双边墙体均不足 120mm），装修落柜后极易遮挡雷达或 WiFi 覆盖。`,
          suggestion: `将 ${pt.code} 向房间开阔区域挪出 ≥300mm，避开衣柜/高柜常驻角落。`,
        })
      }
    }
  }

  /* ---- 规则 3：电动窗帘盒净空撞床头/书桌/家电 & 磁吸轨道/射灯过近风管机包梁 ---- */
  const positionedCurtains = auditPoints.filter(
    (p) => p.hasCoords && p.deviceType === 'curtain-track',
  )
  const hvacAnchors = auditPoints.filter((p) => p.hasCoords && p.deviceType === 'vrf-controller')
  const trackAndSpots = auditPoints.filter((p) => p.hasCoords && TRACK_SPOT_TYPES.has(p.deviceType))

  if (has3dShell && furnitureList.length > 0) {
    const curtainConflicts = furnitureList.filter(isCurtainConflictFurniture)
    for (const cur of positionedCurtains) {
      for (const furn of curtainConflicts) {
        const gapMm = pointToObbDistMm(cur.xMm, cur.yMm, furn)
        if (gapMm < 250) {
          pushForPoint(cur, {
            id: `curtain-clearance:${cur.id}:${furn.id}`,
            ruleId: 'curtain-clearance',
            category: 'curtain_hvac_clearance',
            severity: 'error',
            title: `${cur.code} 窗帘盒净空撞${furn.label}`,
            reason: `电动窗帘(${cur.code})窗帘盒与垂帘净空（需 ≥250mm）与${furn.label}间距仅约 ${Math.round(gapMm)}mm，易顶住家具或轨道卡滞。`,
            suggestion: `将${furn.label}向室内侧退让 ≥250mm，或复核双轨/单轨窗帘盒预留宽度。`,
          })
          break
        }
      }
    }
  } else {
    for (const cur of positionedCurtains) {
      const area = cur.areaId ? areaById.get(cur.areaId) : undefined
      if (!area) continue
      const edgeDistMm = pointToPolygonEdgeDist(cur.cx, cur.cy, areaOutline(area)) * mmPerUnit
      if (edgeDistMm > 650) {
        pushForPoint(cur, {
          id: `curtain-edge-2d:${cur.id}`,
          ruleId: 'curtain-clearance',
          category: 'curtain_hvac_clearance',
          severity: 'warning',
          title: `${cur.code} 电动窗帘偏离窗边墙体`,
          reason: `电动窗帘(${cur.code})距${area.name}边界约 ${Math.round(edgeDistMm)}mm，请确认窗帘盒净空不与床头/书桌或吊顶冲突。`,
          suggestion: `将 ${cur.code} 对齐窗户内侧 150–250mm 窗帘盒位，并预留家具退让净空。`,
        })
      }
    }
  }

  const hvacBoxes = has3dShell ? furnitureList.filter(isHvacFurniture) : []
  for (const light of trackAndSpots) {
    let hitHvac = false
    for (const hvac of hvacBoxes) {
      const gapMm = pointToObbDistMm(light.xMm, light.yMm, hvac)
      if (gapMm < 500) {
        hitHvac = true
        pushForPoint(light, {
          id: `hvac-beam:${light.id}:${hvac.id}`,
          ruleId: 'hvac-beam-clearance',
          category: 'curtain_hvac_clearance',
          severity: 'error',
          title: `${light.code} 过近${hvac.label}包梁`,
          reason: `${light.label}(${light.code})距${hvac.label}仅约 ${Math.round(gapMm)}mm（安全净距 ≥500mm），开槽/布灯易撞风道风口或产生梁下阴影。`,
          suggestion: `将 ${light.code} 向室内开阔吊顶平移至距空调包梁 ≥500mm 处。`,
        })
        break
      }
    }
    if (hitHvac) continue

    for (const vrf of hvacAnchors) {
      const d = dist2D(light.xMm, light.yMm, vrf.xMm, vrf.yMm)
      if (d < 500) {
        hitHvac = true
        pushForPoint(light, {
          id: `hvac-vrf:${light.id}:${vrf.id}`,
          ruleId: 'hvac-beam-clearance',
          category: 'curtain_hvac_clearance',
          severity: 'warning',
          title: `${light.code} 过近空调/风管机区域`,
          reason: `${light.label}(${light.code})距空调控制位 ${vrf.code} 仅约 ${Math.round(d)}mm，吊顶开槽易与风管机包梁/检修口打架。`,
          suggestion: `核对风管机吊顶包梁边线，将 ${light.code} 退让至距包梁 ≥500mm。`,
          relatedPointIds: [light.id, vrf.id],
        })
        break
      }
    }
    if (hitHvac || !has3dShell || shell?.acDesignMode !== 'central') continue

    const room = rooms3d.find(
      (r) =>
        HABITABLE_ROOM_TYPES.has(r.type) &&
        pointInPolygonWithMargin(light.xMm, light.yMm, r.polygon),
    )
    if (!room) continue
    for (const op of shell.openings) {
      if (op.type !== 'interior_door' && op.type !== 'entry_door') continue
      const wf = wallFrameById.get(op.wallId)
      if (!wf) continue
      const seg = pointToSegmentDist(
        light.xMm,
        light.yMm,
        wf.wall.start[0],
        wf.wall.start[1],
        wf.wall.end[0],
        wf.wall.end[1],
      )
      const perpMm = seg.dist - wf.halfT
      const alongDoorMm = dist2D(
        seg.projX,
        seg.projY,
        wf.wall.start[0] + wf.tx * op.offsetAlongWall,
        wf.wall.start[1] + wf.ty * op.offsetAlongWall,
      )
      if (perpMm >= 150 && perpMm < 450 && alongDoorMm <= 900) {
        pushForPoint(light, {
          id: `hvac-central-soffit:${light.id}:${op.id}`,
          ruleId: 'hvac-beam-clearance',
          category: 'curtain_hvac_clearance',
          severity: 'warning',
          title: `${light.code} 靠近中央空调门侧包梁`,
          reason: `当前为中央空调/风管机方案，${light.label}(${light.code})位于门侧风管机包梁区（距墙约 ${Math.round(perpMm)}mm），易与内机检修口冲突。`,
          suggestion: `将 ${light.code} 避开进门侧 500–600mm 空调局部吊顶带，或改至无内机侧布灯。`,
          roomName: light.roomName ?? room.name,
        })
        break
      }
    }
  }
}
