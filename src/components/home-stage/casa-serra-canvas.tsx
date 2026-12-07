'use client'

import { useEffect, useRef } from 'react'
import * as THREE from 'three'

import {
  SHEET_WORLD_D,
  SHEET_WORLD_W,
  createCleanCadTexture,
  createMessySketchTexture,
} from './blueprint-textures'
import {
  ARCHITECTURAL_FURNITURE,
  ARCHITECTURAL_WALLS,
  ARCHITECTURAL_WINDOWS,
  PLAN_BOUNDS,
  RESIDENCE_ROOMS,
  ROOM_HOTSPOTS,
  SMART_POINTS,
  SMART_SUBSYSTEMS,
  rangeProgress,
  segmentToBox,
  smoothstep01,
  type StageIndex,
  type StageLightingMode,
} from './stage-data'

const SUBSYSTEM_COLOR_NUM = new Map(SMART_SUBSYSTEMS.map((s) => [s.id, s.colorNum]))

export interface CasaSerraCanvasProps {
  /** 实时归一化滚动进度（使用 ref 避免 60fps React 重渲染） */
  progressRef: React.MutableRefObject<number>
  activeStage: StageIndex
  lightingMode: StageLightingMode
  selectedRoomId: string | null
  onSelectRoom: (roomId: string) => void
  /** WebGL 初始化失败或上下文丢失时触发降级 */
  onWebGLUnavailable: () => void
}

const SHEET_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`

const SHEET_FRAGMENT_SHADER = /* glsl */ `
  uniform sampler2D uMessyMap;
  uniform sampler2D uCleanMap;
  uniform float uScanProgress;
  uniform float uNightMix;
  varying vec2 vUv;

  void main() {
    vec4 messy = texture2D(uMessyMap, vUv);
    vec4 clean = texture2D(uCleanMap, vUv);

    // 沿西北→东南轻微斜切扫描，模拟建筑审图朱红激光波扫过纸面
    float sweepCoord = vUv.x * 0.88 + (1.0 - vUv.y) * 0.12;
    float edge = uScanProgress * 1.18 - 0.09;
    float mask = smoothstep(edge - 0.032, edge + 0.012, sweepCoord);
    vec3 baseCol = mix(clean.rgb, messy.rgb, mask);

    // 扫描线前沿朱红高亮 + 柔和尾焰
    float dist = sweepCoord - edge;
    float scanLine = exp(-abs(dist) * 95.0) * step(0.01, uScanProgress) * step(uScanProgress, 0.99);
    float trailGlow = exp(-max(0.0, -dist) * 18.0) * step(dist, 0.0) * step(0.01, uScanProgress) * step(uScanProgress, 0.99);
    vec3 vermilion = vec3(0.722, 0.271, 0.165);
    baseCol = mix(baseCol, vermilion, clamp(scanLine * 0.92 + trailGlow * 0.22, 0.0, 0.95));

    // 夜间模式压低纸面明度，转为深炭建筑图纸，衬托室内 3000K 暖光
    vec3 nightCol = mix(vec3(0.11, 0.115, 0.128), baseCol * vec3(0.24, 0.23, 0.22), 0.72);
    vec3 finalCol = mix(baseCol, nightCol, uNightMix);

    gl_FragColor = vec4(finalCol, 1.0);
  }
`

interface CameraKeyframe {
  p: number
  pos: THREE.Vector3
  target: THREE.Vector3
}

const CAMERA_KEYFRAMES: CameraKeyframe[] = [
  // Stage 00-03: 桌面端轻微偏右构图（target.x < 0 把图纸摆在右侧留白区，避免被左侧叙事卡遮挡）
  { p: 0.0, pos: new THREE.Vector3(-2.4, 15.2, 6.2), target: new THREE.Vector3(-2.4, 0.0, 0.2) },
  { p: 0.17, pos: new THREE.Vector3(-2.2, 16.4, 1.5), target: new THREE.Vector3(-2.2, 0.0, 0.0) },
  { p: 0.34, pos: new THREE.Vector3(-2.2, 16.0, 1.8), target: new THREE.Vector3(-2.2, 0.0, 0.0) },
  { p: 0.49, pos: new THREE.Vector3(-2.0, 14.2, 4.8), target: new THREE.Vector3(-2.0, 0.25, 0.1) },
  // Stage 04: 丝滑俯冲 3D 建筑轴测视角，完整建筑坐落视口中右部
  { p: 0.62, pos: new THREE.Vector3(7.8, 9.6, 12.4), target: new THREE.Vector3(-1.8, 0.9, 0.15) },
  { p: 0.72, pos: new THREE.Vector3(9.4, 8.2, 10.8), target: new THREE.Vector3(-1.4, 0.9, 0.1) },
  // Stage 05: 把 3D 住宅平稳偏置到左侧，给右侧报价抽屉留白
  { p: 0.82, pos: new THREE.Vector3(11.6, 8.6, 11.4), target: new THREE.Vector3(2.8, 0.85, -0.3) },
  // Stage 06: 尾页拉回开阔建筑全貌
  { p: 0.94, pos: new THREE.Vector3(0.6, 12.2, 13.8), target: new THREE.Vector3(0.0, 0.55, 0.3) },
  { p: 1.0, pos: new THREE.Vector3(0.0, 12.6, 14.2), target: new THREE.Vector3(0.0, 0.45, 0.4) },
]

function sampleCamera(
  p: number,
  outPos: THREE.Vector3,
  outTarget: THREE.Vector3,
  isMobile: boolean,
): void {
  const clamped = Math.max(0, Math.min(1, p))
  let i = 0
  while (i < CAMERA_KEYFRAMES.length - 2 && clamped > CAMERA_KEYFRAMES[i + 1].p) {
    i++
  }
  const a = CAMERA_KEYFRAMES[i]
  const b = CAMERA_KEYFRAMES[i + 1]
  const localT = smoothstep01(rangeProgress(clamped, a.p, b.p))
  outPos.lerpVectors(a.pos, b.pos, localT)
  outTarget.lerpVectors(a.target, b.target, localT)

  // 窄屏竖屏适当拉远相机，保证 13.6m 宽户型完整入画、不裁边
  if (isMobile) {
    outPos.multiplyScalar(1.36)
    outTarget.x *= 0.2
  }
}

/**
 * 全屏 Three.js 实时 2D → 3D 建筑交互舞台（客户端按需挂载）。
 */
export function CasaSerraCanvas({
  progressRef,
  activeStage,
  lightingMode,
  selectedRoomId,
  onSelectRoom,
  onWebGLUnavailable,
}: CasaSerraCanvasProps) {
  const mountRef = useRef<HTMLDivElement>(null)
  const lightingModeRef = useRef<StageLightingMode>(lightingMode)
  const selectedRoomRef = useRef<string | null>(selectedRoomId)
  const hotspotRefs = useRef<Array<HTMLButtonElement | null>>([])

  useEffect(() => {
    lightingModeRef.current = lightingMode
  }, [lightingMode])

  useEffect(() => {
    selectedRoomRef.current = selectedRoomId
  }, [selectedRoomId])

  useEffect(() => {
    const container = mountRef.current
    if (!container) return

    let renderer: THREE.WebGLRenderer
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        alpha: false,
        powerPreference: 'high-performance',
      })
    } catch {
      onWebGLUnavailable()
      return
    }

    const gl = renderer.getContext()
    if (!gl) {
      renderer.dispose()
      onWebGLUnavailable()
      return
    }

    const handleContextLost = (ev: Event) => {
      ev.preventDefault()
      onWebGLUnavailable()
    }
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost, false)

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
    renderer.setSize(
      container.clientWidth || window.innerWidth,
      container.clientHeight || window.innerHeight,
    )
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFSoftShadowMap
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.06
    renderer.domElement.style.display = 'block'
    renderer.domElement.style.width = '100%'
    renderer.domElement.style.height = '100%'
    container.appendChild(renderer.domElement)

    // 场景与相机
    const scene = new THREE.Scene()
    const dayBg = new THREE.Color('#EFEBE2')
    const nightBg = new THREE.Color('#1A1B1E')
    const bgColor = dayBg.clone()
    scene.background = bgColor
    scene.fog = new THREE.Fog(dayBg.getHex(), 24, 52)

    const width = container.clientWidth || window.innerWidth
    const height = container.clientHeight || window.innerHeight
    const camera = new THREE.PerspectiveCamera(36, width / Math.max(1, height), 0.2, 90)
    camera.position.set(0, 14.2, 6.4)

    // 资源回收池
    const disposables: Array<{ dispose: () => void }> = []
    const track = <T extends { dispose: () => void }>(res: T): T => {
      disposables.push(res)
      return res
    }

    // 无限暖白建筑桌面（承载柔和建筑阴影）
    const tableGeo = track(new THREE.PlaneGeometry(120, 120))
    const tableMat = track(
      new THREE.MeshStandardMaterial({
        color: '#EAE5DA',
        roughness: 0.96,
        metalness: 0.0,
      }),
    )
    const tableMesh = new THREE.Mesh(tableGeo, tableMat)
    tableMesh.rotation.x = -Math.PI / 2
    tableMesh.position.y = -0.025
    tableMesh.receiveShadow = true
    scene.add(tableMesh)

    // 2D 建筑图纸平面（原始草图 ↔ 规范 CAD，GLSL 朱红扫描波过渡）
    // 注意：createMessySketchTexture / createCleanCadTexture 已直接返回 THREE.CanvasTexture，严禁二次包裹
    const rawMessy = createMessySketchTexture()
    const rawClean = createCleanCadTexture()
    if (!rawMessy || !rawClean) {
      for (const res of disposables) res.dispose()
      renderer.dispose()
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement)
      }
      onWebGLUnavailable()
      return
    }
    const messyTex = track(rawMessy)
    const cleanTex = track(rawClean)
    messyTex.colorSpace = THREE.SRGBColorSpace
    cleanTex.colorSpace = THREE.SRGBColorSpace
    messyTex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy())
    cleanTex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy())

    const sheetUniforms = {
      uMessyMap: { value: messyTex },
      uCleanMap: { value: cleanTex },
      uScanProgress: { value: 0 },
      uNightMix: { value: 0 },
    }
    const sheetGeo = track(new THREE.PlaneGeometry(SHEET_WORLD_W, SHEET_WORLD_D))
    const sheetMat = track(
      new THREE.ShaderMaterial({
        vertexShader: SHEET_VERTEX_SHADER,
        fragmentShader: SHEET_FRAGMENT_SHADER,
        uniforms: sheetUniforms,
      }),
    )
    const sheetMesh = new THREE.Mesh(sheetGeo, sheetMat)
    sheetMesh.rotation.x = -Math.PI / 2
    sheetMesh.position.y = 0.0
    scene.add(sheetMesh)

    // 阴影接收叠加透明面，让 3D 墙体在建筑图纸上投下细腻日光阴影
    const shadowCatcherMat = track(new THREE.ShadowMaterial({ opacity: 0.16 }))
    const shadowCatcher = new THREE.Mesh(sheetGeo, shadowCatcherMat)
    shadowCatcher.rotation.x = -Math.PI / 2
    shadowCatcher.position.y = 0.004
    shadowCatcher.receiveShadow = true
    scene.add(shadowCatcher)

    // ── 3D 建筑主体生长组（墙体 + 门窗 + 白模家具 + 线框） ──
    const massingGroup = new THREE.Group()
    massingGroup.scale.set(1, 0.0005, 1)
    massingGroup.visible = false
    scene.add(massingGroup)

    const wallExtMat = track(
      new THREE.MeshStandardMaterial({
        color: '#F7F4EC',
        roughness: 0.86,
        metalness: 0.02,
      }),
    )
    const wallIntMat = track(
      new THREE.MeshStandardMaterial({
        color: '#F1EDE3',
        roughness: 0.9,
        metalness: 0.01,
      }),
    )
    const wallEdgeMat = track(
      new THREE.LineBasicMaterial({
        color: '#3A3530',
        transparent: true,
        opacity: 0.36,
      }),
    )
    const wireSweepMat = track(
      new THREE.LineBasicMaterial({
        color: '#B8452A',
        transparent: true,
        opacity: 0.0,
      }),
    )

    for (const wall of ARCHITECTURAL_WALLS) {
      const box = segmentToBox(wall)
      const yBottom = wall.yBottom ?? 0
      const yTop = wall.yTop ?? wall.height
      const h = Math.max(0.05, yTop - yBottom)
      const geo = track(new THREE.BoxGeometry(box.w, h, box.d))
      const mesh = new THREE.Mesh(geo, wall.exterior ? wallExtMat : wallIntMat)
      mesh.position.set(box.cx, yBottom + h / 2, box.cz)
      mesh.castShadow = true
      mesh.receiveShadow = true
      massingGroup.add(mesh)

      const edgesGeo = track(new THREE.EdgesGeometry(geo, 30))
      const line = new THREE.LineSegments(edgesGeo, wallEdgeMat)
      line.position.copy(mesh.position)
      massingGroup.add(line)

      const wireLine = new THREE.LineSegments(edgesGeo, wireSweepMat)
      wireLine.position.copy(mesh.position)
      massingGroup.add(wireLine)
    }

    // 落地窗与窗框
    const glassMat = track(
      new THREE.MeshPhysicalMaterial({
        color: '#9CBAC6',
        roughness: 0.14,
        metalness: 0.1,
        transmission: 0.55,
        transparent: true,
        opacity: 0.48,
      }),
    )
    const mullionMat = track(
      new THREE.MeshStandardMaterial({
        color: '#2C2A28',
        roughness: 0.55,
        metalness: 0.45,
      }),
    )
    for (const win of ARCHITECTURAL_WINDOWS) {
      const box = segmentToBox({ ...win, thickness: 0.06 })
      const winH = Math.max(0.2, win.yTop - win.yBottom)
      const geo = track(new THREE.BoxGeometry(box.w, winH, box.d))
      const mesh = new THREE.Mesh(geo, glassMat)
      mesh.position.set(box.cx, win.yBottom + winH / 2, box.cz)
      massingGroup.add(mesh)

      // 上下铝合金框条
      const frameH = 0.06
      const topGeo = track(new THREE.BoxGeometry(box.w + 0.02, frameH, box.d + 0.05))
      const topBar = new THREE.Mesh(topGeo, mullionMat)
      topBar.position.set(box.cx, win.yTop, box.cz)
      massingGroup.add(topBar)

      const sillBar = new THREE.Mesh(topGeo, mullionMat)
      sillBar.position.set(box.cx, Math.max(0.03, win.yBottom), box.cz)
      massingGroup.add(sillBar)
    }

    // 建筑白模家具（柔和材质分层）
    const furnMaterials: Record<string, THREE.MeshStandardMaterial> = {
      fabric: track(new THREE.MeshStandardMaterial({ color: '#EAE4D8', roughness: 0.92 })),
      wood: track(new THREE.MeshStandardMaterial({ color: '#D3BEA2', roughness: 0.78 })),
      stone: track(new THREE.MeshStandardMaterial({ color: '#DDD8CE', roughness: 0.62 })),
      ceramic: track(new THREE.MeshStandardMaterial({ color: '#F6F4EF', roughness: 0.35 })),
      dark: track(new THREE.MeshStandardMaterial({ color: '#2B2B2E', roughness: 0.48 })),
    }
    const furnEdgeMat = track(
      new THREE.LineBasicMaterial({
        color: '#5C564E',
        transparent: true,
        opacity: 0.28,
      }),
    )
    for (const f of ARCHITECTURAL_FURNITURE) {
      const geo = track(new THREE.BoxGeometry(f.w, f.h, f.d))
      const mat = furnMaterials[f.accent ?? 'fabric'] ?? furnMaterials.fabric
      const mesh = new THREE.Mesh(geo, mat)
      const yBase = f.yBase ?? 0
      mesh.position.set(f.x, yBase + f.h / 2, f.z)
      mesh.castShadow = f.kind !== 'rug'
      mesh.receiveShadow = true
      massingGroup.add(mesh)

      if (f.kind !== 'rug') {
        const eGeo = track(new THREE.EdgesGeometry(geo, 30))
        const eLine = new THREE.LineSegments(eGeo, furnEdgeMat)
        eLine.position.copy(mesh.position)
        massingGroup.add(eLine)
      }
    }

    // 夜间天花暖光灯槽（白天隐藏、夜间亮起 3000K 柔和光带）
    const ceilingStripMat = track(
      new THREE.MeshBasicMaterial({
        color: '#FFD7A3',
        transparent: true,
        opacity: 0,
      }),
    )
    const roomLights: THREE.PointLight[] = []
    for (const room of RESIDENCE_ROOMS) {
      const stripW = Math.min(2.6, (room.rect[2] - room.rect[0]) * 0.45)
      const stripGeo = track(new THREE.BoxGeometry(stripW, 0.04, 0.14))
      const strip = new THREE.Mesh(stripGeo, ceilingStripMat)
      strip.position.set(room.center[0], PLAN_BOUNDS.wallHeight - 0.18, room.center[1])
      massingGroup.add(strip)

      const ptLight = new THREE.PointLight('#FFBE78', 0, 9.5, 1.8)
      ptLight.position.set(room.center[0], 2.25, room.center[1])
      ptLight.userData.baseIntensity = 2.6 * room.lightIntensity
      scene.add(ptLight)
      roomLights.push(ptLight)
    }

    // Stage 04 朱红实体化扫描框（随生长沿 Y 轴扫过墙体）
    const scanRingGeo = track(
      new THREE.EdgesGeometry(
        new THREE.BoxGeometry(PLAN_BOUNDS.width + 0.35, 0.04, PLAN_BOUNDS.depth + 0.35),
      ),
    )
    const scanRingMat = track(
      new THREE.LineBasicMaterial({
        color: '#B8452A',
        transparent: true,
        opacity: 0,
      }),
    )
    const scanRing = new THREE.LineSegments(scanRingGeo, scanRingMat)
    scene.add(scanRing)

    // ── Stage 03+: 8 大子系统智能点位 + 中枢脉冲连线 ──
    const pointsGroup = new THREE.Group()
    scene.add(pointsGroup)

    const sphereGeo = track(new THREE.SphereGeometry(0.14, 16, 16))
    const haloGeo = track(new THREE.RingGeometry(0.2, 0.28, 24))
    haloGeo.rotateX(-Math.PI / 2)

    interface PointVisual {
      spec: (typeof SMART_POINTS)[number]
      group: THREE.Group
      halo: THREE.Mesh
      stem: THREE.Line
      linkLine?: THREE.Line
    }
    const pointVisuals: PointVisual[] = []
    const gwSpec = SMART_POINTS.find((p) => p.subsystem === 'gateway') ?? SMART_POINTS[0]

    for (const pt of SMART_POINTS) {
      const colorHex = SUBSYSTEM_COLOR_NUM.get(pt.subsystem) ?? 0xb8452a
      const pGroup = new THREE.Group()
      pGroup.position.set(pt.x, 0.12, pt.z)
      pGroup.scale.setScalar(0.001)

      const dotMat = track(
        new THREE.MeshStandardMaterial({
          color: colorHex,
          emissive: colorHex,
          emissiveIntensity: 0.32,
          roughness: 0.35,
        }),
      )
      const dot = new THREE.Mesh(sphereGeo, dotMat)
      if (pt.subsystem === 'gateway') dot.scale.setScalar(1.35)
      pGroup.add(dot)

      const haloMat = track(
        new THREE.MeshBasicMaterial({
          color: colorHex,
          transparent: true,
          opacity: 0.55,
          side: THREE.DoubleSide,
        }),
      )
      const halo = new THREE.Mesh(haloGeo, haloMat)
      halo.position.y = -0.04
      pGroup.add(halo)

      // 细垂直引线（升维后点位悬浮于真实层高位置，引线垂落至地面）
      const stemGeo = track(
        new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(0, 0, 0),
          new THREE.Vector3(0, -1, 0),
        ]),
      )
      const stemMat = track(
        new THREE.LineBasicMaterial({
          color: colorHex,
          transparent: true,
          opacity: 0.38,
        }),
      )
      const stem = new THREE.Line(stemGeo, stemMat)
      pGroup.add(stem)

      pointsGroup.add(pGroup)

      let linkLine: THREE.Line | undefined
      if (pt.id !== gwSpec.id) {
        const midX = (gwSpec.x + pt.x) / 2
        const midZ = (gwSpec.z + pt.z) / 2
        const curve = new THREE.QuadraticBezierCurve3(
          new THREE.Vector3(gwSpec.x, 0.18, gwSpec.z),
          new THREE.Vector3(midX, 0.85, midZ),
          new THREE.Vector3(pt.x, 0.18, pt.z),
        )
        const lineGeo = track(new THREE.BufferGeometry().setFromPoints(curve.getPoints(16)))
        const lineMat = track(
          new THREE.LineBasicMaterial({
            color: colorHex,
            transparent: true,
            opacity: 0,
          }),
        )
        linkLine = new THREE.Line(lineGeo, lineMat)
        pointsGroup.add(linkLine)
      }

      pointVisuals.push({ spec: pt, group: pGroup, halo, stem, linkLine })
    }

    // ── 昼夜主光影 ──
    const hemiLight = new THREE.HemisphereLight('#FFF9F0', '#D6CEC0', 1.15)
    scene.add(hemiLight)

    const sunLight = new THREE.DirectionalLight('#FFF5E6', 1.55)
    sunLight.position.set(11, 18, 9)
    sunLight.castShadow = true
    sunLight.shadow.mapSize.width = 1024
    sunLight.shadow.mapSize.height = 1024
    sunLight.shadow.camera.near = 2
    sunLight.shadow.camera.far = 42
    sunLight.shadow.camera.left = -12
    sunLight.shadow.camera.right = 12
    sunLight.shadow.camera.top = 10
    sunLight.shadow.camera.bottom = -10
    sunLight.shadow.bias = -0.0005
    scene.add(sunLight)

    const fillLight = new THREE.DirectionalLight('#DCE7F2', 0.42)
    fillLight.position.set(-10, 8, -8)
    scene.add(fillLight)

    // 指针微视差（克制、沉稳）
    const pointer = { targetX: 0, targetY: 0, x: 0, y: 0 }
    const handlePointerMove = (e: PointerEvent) => {
      pointer.targetX = (e.clientX / Math.max(1, window.innerWidth) - 0.5) * 2
      pointer.targetY = (e.clientY / Math.max(1, window.innerHeight) - 0.5) * 2
    }
    window.addEventListener('pointermove', handlePointerMove, { passive: true })

    // 响应式尺寸调整
    const handleResize = () => {
      if (!container) return
      const w = container.clientWidth || window.innerWidth
      const h = container.clientHeight || window.innerHeight
      camera.aspect = w / Math.max(1, h)
      camera.updateProjectionMatrix()
      renderer.setSize(w, h)
    }
    window.addEventListener('resize', handleResize)

    // 动画循环状态
    let rafId = 0
    let smoothProgress = progressRef.current
    let nightMix = 0
    const startTime = performance.now()
    const desiredCamPos = new THREE.Vector3()
    const desiredCamTarget = new THREE.Vector3()
    const currentCamTarget = new THREE.Vector3(0, 0, 0.2)
    const projVec = new THREE.Vector3()
    const dayWallExt = new THREE.Color('#F7F4EC')
    const nightWallExt = new THREE.Color('#343330')
    const dayWallInt = new THREE.Color('#F1EDE3')
    const nightWallInt = new THREE.Color('#2B2A28')
    const dayTable = new THREE.Color('#EAE5DA')
    const nightTable = new THREE.Color('#16171A')

    const animate = (now: number) => {
      rafId = window.requestAnimationFrame(animate)
      const elapsed = (now - startTime) * 0.001

      // 平滑跟随滚动进度
      const targetProgress = progressRef.current
      smoothProgress += (targetProgress - smoothProgress) * 0.085
      if (Math.abs(targetProgress - smoothProgress) < 0.0002) {
        smoothProgress = targetProgress
      }

      pointer.x += (pointer.targetX - pointer.x) * 0.05
      pointer.y += (pointer.targetY - pointer.y) * 0.05

      // 夜间模式仅在 3D 阶段（>= 0.48）平滑生效
      const wantNight = lightingModeRef.current === 'night' && smoothProgress >= 0.48 ? 1 : 0
      nightMix += (wantNight - nightMix) * 0.085

      // 1. Stage 02 朱红扫描波进度
      const scanT = smoothstep01(rangeProgress(smoothProgress, 0.24, 0.41))
      sheetUniforms.uScanProgress.value = scanT
      sheetUniforms.uNightMix.value = nightMix

      // Stage 01 图纸轻微旋转错位，扫描时归正
      const rawTilt = (1 - scanT) * smoothstep01(rangeProgress(smoothProgress, 0.08, 0.22))
      sheetMesh.rotation.z = rawTilt * -0.045

      // 2. Stage 03 智能点位逐房间落位 + 脉冲
      const pointsWindow = rangeProgress(smoothProgress, 0.39, 0.54)
      const pointsFadeFor3d = 1 - smoothstep01(rangeProgress(smoothProgress, 0.72, 0.8)) * 0.35
      // Stage 04 3D 物理拔高（从 0.50 起平滑升维，进入 Stage 04 即可看到完整 2.75m 建筑体块）
      const extrudeT = smoothstep01(rangeProgress(smoothProgress, 0.5, 0.62))

      for (const pv of pointVisuals) {
        const localPop = smoothstep01(
          rangeProgress(pointsWindow, pv.spec.order * 0.72, pv.spec.order * 0.72 + 0.22),
        )
        const visibleScale = localPop * pointsFadeFor3d
        pv.group.visible = visibleScale > 0.01
        if (pv.group.visible) {
          const targetY = 0.14 + extrudeT * (pv.spec.y - 0.14)
          pv.group.position.y = targetY
          pv.group.scale.setScalar(0.35 + visibleScale * 0.65)

          const pulse = 1 + Math.sin(elapsed * 2.8 + pv.spec.order * 9.0) * 0.22
          pv.halo.scale.setScalar(pulse)
          ;(pv.halo.material as THREE.MeshBasicMaterial).opacity =
            (0.42 + Math.sin(elapsed * 2.8 + pv.spec.order * 9.0) * 0.16) * visibleScale

          const stemPos = pv.stem.geometry.attributes.position as THREE.BufferAttribute
          stemPos.setY(1, -targetY)
          stemPos.needsUpdate = true
          pv.stem.visible = extrudeT > 0.05
        }
        if (pv.linkLine) {
          const linkAlpha = localPop * (1 - extrudeT * 0.72) * 0.34
          pv.linkLine.visible = linkAlpha > 0.01
          ;(pv.linkLine.material as THREE.LineBasicMaterial).opacity = linkAlpha
        }
      }

      // 3. Stage 04 3D 物理拔高生长 + 朱红实体化扫描框
      massingGroup.visible = extrudeT > 0.004
      if (massingGroup.visible) {
        massingGroup.scale.y = Math.max(0.001, extrudeT)
      }
      const wireIntensity = Math.sin(extrudeT * Math.PI)
      wireSweepMat.opacity = wireIntensity * 0.75
      scanRing.visible = wireIntensity > 0.03
      scanRing.position.y = extrudeT * PLAN_BOUNDS.wallHeight + 0.06
      scanRingMat.opacity = wireIntensity * 0.9

      // 4. 昼夜光照与背景材质渐变
      bgColor.lerpColors(dayBg, nightBg, nightMix)
      scene.background = bgColor
      if (scene.fog instanceof THREE.Fog) {
        scene.fog.color.copy(bgColor)
      }
      tableMat.color.lerpColors(dayTable, nightTable, nightMix)
      wallExtMat.color.lerpColors(dayWallExt, nightWallExt, nightMix)
      wallIntMat.color.lerpColors(dayWallInt, nightWallInt, nightMix)
      shadowCatcherMat.opacity = 0.16 * (1 - nightMix * 0.85)
      hemiLight.intensity = 1.15 - nightMix * 0.92
      sunLight.intensity = 1.55 - nightMix * 1.42
      fillLight.intensity = 0.42 - nightMix * 0.3
      ceilingStripMat.opacity = nightMix * 0.92
      for (const pl of roomLights) {
        const base = (pl.userData.baseIntensity as number) || 2.0
        pl.intensity = nightMix * base
      }

      // 5. 运镜路径 + 轻微呼吸视差
      const isMobile = (container.clientWidth || window.innerWidth) < 768
      sampleCamera(smoothProgress, desiredCamPos, desiredCamTarget, isMobile)
      const swayX = pointer.x * 0.48 + Math.sin(elapsed * 0.35) * 0.14
      const swayY = -pointer.y * 0.24
      camera.position.set(desiredCamPos.x + swayX, desiredCamPos.y + swayY, desiredCamPos.z)
      currentCamTarget.lerp(desiredCamTarget, 0.14)
      camera.lookAt(currentCamTarget)

      renderer.render(scene, camera)

      // 6. 实时将房间 3D 锚点投影到屏幕坐标（直接操作 DOM ref，零 React 帧重渲染）
      const viewW = container.clientWidth || window.innerWidth
      const viewH = container.clientHeight || window.innerHeight
      const hotspotsVisible = smoothProgress >= 0.44 && smoothProgress <= 0.76
      for (let i = 0; i < ROOM_HOTSPOTS.length; i++) {
        const btn = hotspotRefs.current[i]
        if (!btn) continue
        if (!hotspotsVisible) {
          btn.style.opacity = '0'
          btn.style.pointerEvents = 'none'
          continue
        }
        const hs = ROOM_HOTSPOTS[i]
        projVec.set(hs.worldPos[0], 0.25 + extrudeT * hs.worldPos[1], hs.worldPos[2])
        projVec.project(camera)
        if (projVec.z > 1) {
          btn.style.opacity = '0'
          btn.style.pointerEvents = 'none'
          continue
        }
        const sx = (projVec.x * 0.5 + 0.5) * viewW
        const sy = (-projVec.y * 0.5 + 0.5) * viewH
        btn.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -50%)`
        btn.style.opacity = '1'
        btn.style.pointerEvents = 'auto'
      }
    }

    rafId = window.requestAnimationFrame(animate)

    return () => {
      window.cancelAnimationFrame(rafId)
      window.removeEventListener('pointermove', handlePointerMove)
      window.removeEventListener('resize', handleResize)
      renderer.domElement.removeEventListener('webglcontextlost', handleContextLost)
      for (const res of disposables) {
        res.dispose()
      }
      renderer.dispose()
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement)
      }
    }
  }, [progressRef, onWebGLUnavailable])

  const isNight = lightingMode === 'night' && activeStage >= 4

  return (
    <div
      data-slot="casa-serra-canvas"
      data-stage={activeStage}
      data-lighting={isNight ? 'night' : 'day'}
      className="fixed inset-0 z-0 overflow-hidden"
      aria-hidden="true"
    >
      <div ref={mountRef} className="h-full w-full" />

      {/* 3D → 2D 屏幕坐标实时投射的房间十字准星热点 */}
      <div className="pointer-events-none fixed inset-0 z-10 overflow-hidden">
        {ROOM_HOTSPOTS.map((hs, idx) => {
          const isSelected = selectedRoomId === hs.roomId
          return (
            <button
              key={hs.roomId}
              ref={(el) => {
                hotspotRefs.current[idx] = el
              }}
              type="button"
              onClick={() => onSelectRoom(hs.roomId)}
              style={{ opacity: 0, left: 0, top: 0 }}
              className={`absolute flex items-center gap-1.5 border px-2 py-1 font-mono text-[11px] tracking-wider transition-colors duration-200 ${
                isSelected
                  ? 'border-[#B8452A] bg-[#B8452A] text-[#F9F6F0] shadow-md'
                  : isNight
                    ? 'border-[#EAE6DD]/35 bg-[#1A1B1E]/80 text-[#EAE6DD] backdrop-blur-sm hover:border-[#B8452A]'
                    : 'border-[#1D1D1F]/35 bg-[#EFEBE2]/88 text-[#1D1D1F] backdrop-blur-sm hover:border-[#B8452A] hover:text-[#B8452A]'
              }`}
            >
              <span className="font-semibold">[ + ]</span>
              <span className="hidden sm:inline">{hs.label}</span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
