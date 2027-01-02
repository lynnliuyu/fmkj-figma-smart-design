import { describe, expect, it } from 'vitest'

import type { HaEntityState } from '@/lib/desktop-ha'
import {
  autoPairHaEntities,
  buildBindingsExportJson,
  buildHaSyncSnapshot,
  buildLovelaceDashboardConfig,
  buildLovelaceDashboardYaml,
  hasForbiddenHaCredentialKeys,
  haStatesToTwinPatch,
  presentHaSyncConfig,
  sanitizeHaBindings,
  sanitizeLovelaceUrlPath,
  type HaPointDescriptor,
  type ProjectHaBindingItem,
} from '@/lib/ha-dashboard'
import {
  fetchHaStatesViaWs,
  normalizeHaWsUrl,
  pushEeveeDashboardToHa,
  type MinimalHaWebSocket,
} from '@/lib/ha-lovelace-ws'
import {
  generateHaSyncToken,
  hashHaSyncToken,
  mirrorBindingsIntoTwin3d,
  parseHaSyncConfig,
  readHaSyncTokenFromHeaders,
  verifyHaSyncToken,
} from '@/lib/ha-sync-server'
import type { EeveeProjectTwinPayload } from '@/lib/twin3d-types'

function createMockHaSocket(opts: {
  authOk?: boolean
  createAlreadyExists?: boolean
  createFailMessage?: string
  saveFailMessage?: string
  states?: Array<{ entity_id: string; state: string; attributes?: Record<string, unknown> }>
  sentMessages: Array<Record<string, unknown>>
}) {
  return (_url: string): MinimalHaWebSocket => {
    const sock: MinimalHaWebSocket = {
      onopen: null,
      onmessage: null,
      onerror: null,
      onclose: null,
      send(raw: string) {
        const msg = JSON.parse(raw) as Record<string, unknown>
        opts.sentMessages.push(msg)
        queueMicrotask(() => {
          if (msg.type === 'auth') {
            sock.onmessage?.({
              data: JSON.stringify(
                opts.authOk === false
                  ? { type: 'auth_invalid', message: 'Invalid access token' }
                  : { type: 'auth_ok', ha_version: '2026.12.0' },
              ),
            })
            return
          }
          if (msg.type === 'get_states') {
            sock.onmessage?.({
              data: JSON.stringify({
                type: 'result',
                id: msg.id,
                success: true,
                result: opts.states ?? [],
              }),
            })
            return
          }
          if (msg.type === 'lovelace/dashboards/create') {
            if (opts.createAlreadyExists) {
              sock.onmessage?.({
                data: JSON.stringify({
                  type: 'result',
                  id: msg.id,
                  success: false,
                  error: { code: 'invalid_format', message: 'URL path already exists' },
                }),
              })
              return
            }
            if (opts.createFailMessage) {
              sock.onmessage?.({
                data: JSON.stringify({
                  type: 'result',
                  id: msg.id,
                  success: false,
                  error: { code: 'unauthorized', message: opts.createFailMessage },
                }),
              })
              return
            }
            sock.onmessage?.({
              data: JSON.stringify({
                type: 'result',
                id: msg.id,
                success: true,
                result: { id: 'eevee_3d' },
              }),
            })
            return
          }
          if (msg.type === 'lovelace/config/save') {
            if (opts.saveFailMessage) {
              sock.onmessage?.({
                data: JSON.stringify({
                  type: 'result',
                  id: msg.id,
                  success: false,
                  error: { code: 'unknown_error', message: opts.saveFailMessage },
                }),
              })
              return
            }
            sock.onmessage?.({
              data: JSON.stringify({ type: 'result', id: msg.id, success: true, result: null }),
            })
          }
        })
      },
      close() {
        // noop
      },
    }
    queueMicrotask(() => {
      sock.onopen?.({})
      sock.onmessage?.({ data: JSON.stringify({ type: 'auth_required', ha_version: '2026.12.0' }) })
    })
    return sock
  }
}

describe('hasForbiddenHaCredentialKeys（严禁 HA 长期令牌入库）', () => {
  it('拦截顶层与嵌套的 token/accessToken/haToken/secret/password 等凭据键', () => {
    expect(hasForbiddenHaCredentialKeys({ token: 'eyJ...' })).toBe(true)
    expect(hasForbiddenHaCredentialKeys({ nested: { access_token: 'abc' } })).toBe(true)
    expect(hasForbiddenHaCredentialKeys({ bindings: [{ haToken: 'abc' }] })).toBe(true)
    expect(hasForbiddenHaCredentialKeys({ secret: 'xyz' })).toBe(true)
    expect(hasForbiddenHaCredentialKeys({ Authorization: 'Bearer x' })).toBe(true)
    expect(hasForbiddenHaCredentialKeys({ llat: 'eyJ...' })).toBe(true)
    expect(hasForbiddenHaCredentialKeys({ longLivedAccessToken: 'eyJ...' })).toBe(true)
    expect(hasForbiddenHaCredentialKeys({ long_lived_access_token: 'eyJ...' })).toBe(true)
    expect(
      hasForbiddenHaCredentialKeys({ bindings: [{ pointId: 'p1', entityId: 'light.a' }] }),
    ).toBe(false)
  })
})

describe('sanitizeHaBindings', () => {
  it('校验 entityId 格式、域名一致与点位归属', () => {
    const allowed = new Set(['pt-living-light', 'pt-master-curtain'])
    const ok = sanitizeHaBindings(
      [
        {
          pointId: 'pt-living-light',
          entityId: 'LIGHT.LIVING_MAIN',
          room: '客厅',
          label: '客厅主灯',
        },
        {
          pointId: 'pt-master-curtain',
          entityId: 'cover.master_curtain',
          domain: 'cover',
          room: '主卧',
          label: '主卧窗帘',
        },
      ],
      allowed,
    )
    expect(ok.ok).toBe(true)
    if (ok.ok) {
      expect(ok.bindings[0]).toEqual({
        pointId: 'pt-living-light',
        entityId: 'light.living_main',
        domain: 'light',
        room: '客厅',
        label: '客厅主灯',
      })
    }

    expect(sanitizeHaBindings([{ pointId: '__proto__', entityId: 'light.x' }]).ok).toBe(false)
    expect(sanitizeHaBindings([{ pointId: 'constructor', entityId: 'light.x' }]).ok).toBe(false)
    expect(sanitizeHaBindings([{ pointId: 'pt-other', entityId: 'light.x' }], allowed).ok).toBe(
      false,
    )
    expect(
      sanitizeHaBindings([{ pointId: 'pt-living-light', entityId: 'script.evil' }], allowed).ok,
    ).toBe(false)
    expect(
      sanitizeHaBindings(
        [{ pointId: 'pt-living-light', entityId: 'light.a', domain: 'switch' }],
        allowed,
      ).ok,
    ).toBe(false)
    expect(
      sanitizeHaBindings(
        [
          { pointId: 'pt-living-light', entityId: 'light.a' },
          { pointId: 'pt-living-light', entityId: 'light.b' },
        ],
        allowed,
      ).ok,
    ).toBe(false)
  })
})

describe('autoPairHaEntities（智能 1:1 自动配对）', () => {
  it('按房间名 + 设备类型 + 关键词高置信度匹配，零冲突不重复绑定', () => {
    const points: HaPointDescriptor[] = [
      { id: 'p1', code: 'L1', deviceType: 'ceiling-light', label: '客厅吸顶灯', room: '客厅' },
      { id: 'p2', code: 'L2', deviceType: 'light-strip', label: '客厅灯带', room: '客厅' },
      { id: 'p3', code: 'C1', deviceType: 'curtain-track', label: '主卧窗帘', room: '主卧' },
      { id: 'p4', code: 'S1', deviceType: 'water-sensor', label: '厨房水浸', room: '厨房' },
      { id: 'p5', code: 'S2', deviceType: 'temp-sensor', label: '书房温湿度', room: '书房' },
    ]
    const states: HaEntityState[] = [
      {
        entityId: 'light.living_main_ceiling',
        state: 'on',
        attributes: { friendly_name: '客厅主灯', area_name: '客厅' },
        lastChanged: '',
      },
      {
        entityId: 'light.living_strip',
        state: 'off',
        attributes: { friendly_name: '客厅氛围灯带', area_name: '客厅' },
        lastChanged: '',
      },
      {
        entityId: 'cover.master_curtain',
        state: 'open',
        attributes: { friendly_name: '主卧窗帘', area_name: '主卧' },
        lastChanged: '',
      },
      {
        entityId: 'binary_sensor.kitchen_water_leak',
        state: 'off',
        attributes: { friendly_name: '厨房漏水', area_name: '厨房', device_class: 'moisture' },
        lastChanged: '',
      },
      {
        entityId: 'sensor.unrelated_battery',
        state: '90',
        attributes: { friendly_name: '电量', device_class: 'battery' },
        lastChanged: '',
      },
    ]

    const matches = autoPairHaEntities(points, states)
    const byPoint = new Map(matches.map((m) => [m.pointId, m.entityId]))
    expect(byPoint.get('p1')).toBe('light.living_main_ceiling')
    expect(byPoint.get('p2')).toBe('light.living_strip')
    expect(byPoint.get('p3')).toBe('cover.master_curtain')
    expect(byPoint.get('p4')).toBe('binary_sensor.kitchen_water_leak')
    expect(byPoint.has('p5')).toBe(false)
    expect(new Set(matches.map((m) => m.entityId)).size).toBe(matches.length)
  })
})

describe('haStatesToTwinPatch', () => {
  it('将灯光/窗帘/空调/门锁/传感器状态转换为 3D 状态补丁与遥测覆盖', () => {
    const bindings: ProjectHaBindingItem[] = [
      {
        pointId: 'pt-strip',
        entityId: 'light.living_strip',
        domain: 'light',
        room: '客厅',
        label: '灯带',
      },
      {
        pointId: 'pt-curtain',
        entityId: 'cover.master_curtain',
        domain: 'cover',
        room: '主卧',
        label: '窗帘',
      },
      {
        pointId: 'pt-ac',
        entityId: 'climate.living_ac',
        domain: 'climate',
        room: '客厅',
        label: '空调',
      },
      {
        pointId: 'pt-lock',
        entityId: 'lock.entry_door',
        domain: 'lock',
        room: '玄关',
        label: '门锁',
      },
      {
        pointId: 'pt-leak',
        entityId: 'binary_sensor.kitchen_leak',
        domain: 'binary_sensor',
        room: '厨房',
        label: '水浸',
      },
      {
        pointId: 'pt-temp',
        entityId: 'sensor.living_temp',
        domain: 'sensor',
        room: '客厅',
        label: '温度',
      },
    ]
    const states: HaEntityState[] = [
      {
        entityId: 'light.living_strip',
        state: 'on',
        attributes: { brightness: 128, color_temp_kelvin: 3200 },
        lastChanged: '',
      },
      {
        entityId: 'cover.master_curtain',
        state: 'open',
        attributes: { current_position: 65 },
        lastChanged: '',
      },
      {
        entityId: 'climate.living_ac',
        state: 'cool',
        attributes: { temperature: 24, current_temperature: 26.2 },
        lastChanged: '',
      },
      { entityId: 'lock.entry_door', state: 'locked', attributes: {}, lastChanged: '' },
      {
        entityId: 'binary_sensor.kitchen_leak',
        state: 'on',
        attributes: { device_class: 'moisture' },
        lastChanged: '',
      },
      {
        entityId: 'sensor.living_temp',
        state: '25.5',
        attributes: { device_class: 'temperature' },
        lastChanged: '',
      },
    ]

    const patch = haStatesToTwinPatch(states, bindings, new Map([['pt-strip', 'light-strip']]))
    expect(patch.commands).toEqual([
      { type: 'light_strip', id: 'pt-strip', on: true, brightness: 50, kelvin: 3200 },
      { type: 'curtain', id: 'pt-curtain', openPercent: 65 },
      { type: 'ac', id: 'pt-ac', on: true, mode: 'cool', targetTemp: 24 },
      { type: 'security.lock', id: 'pt-lock', locked: true },
      { type: 'security.hazard', id: 'pt-leak', triggered: true },
    ])
    expect(patch.telemetry.rooms?.客厅?.tempC).toBe(25.5)
  })
})

describe('同步 Token 与 twin3d 镜像', () => {
  it('生成/校验/撤销 SHA-256 同步令牌且 present 绝不暴露 tokenHash', () => {
    const issued = generateHaSyncToken()
    expect(issued.rawToken.startsWith('ees_')).toBe(true)
    expect(issued.tokenHash).toBe(hashHaSyncToken(issued.rawToken))
    expect(issued.tokenHash).not.toContain(issued.rawToken)

    const cfg = parseHaSyncConfig({
      enabled: true,
      tokenPrefix: issued.tokenPrefix,
      tokenHash: issued.tokenHash,
      rotatedAt: '2027-01-02T00:00:00.000Z',
      bindings: [{ pointId: 'p1', entityId: 'light.a', room: '客厅', label: '主灯' }],
    })
    expect(verifyHaSyncToken(cfg, issued.rawToken)).toBe(true)
    expect(verifyHaSyncToken(cfg, `${issued.rawToken}x`)).toBe(false)
    expect(verifyHaSyncToken({ ...cfg, enabled: false }, issued.rawToken)).toBe(false)

    const presented = presentHaSyncConfig(cfg)
    expect(presented.hasToken).toBe(true)
    expect('tokenHash' in presented).toBe(false)

    const reqBearer = new Request('http://127.0.0.1/api/projects/p1/ha-sync', {
      headers: { Authorization: `Bearer ${issued.rawToken}` },
    })
    expect(readHaSyncTokenFromHeaders(reqBearer)).toBe(issued.rawToken)
    const reqQuery = new Request(
      `http://127.0.0.1/api/projects/p1/ha-sync?token=${issued.rawToken}`,
    )
    expect(readHaSyncTokenFromHeaders(reqQuery)).toBeNull()
  })

  it('mirrorBindingsIntoTwin3d 同时兼容 v1 单层与 v2 多楼层并保留几何数据', () => {
    const baseShell = {
      walls: [{ id: 'w1', start: [0, 0], end: [4000, 0] }],
      openings: [],
    }
    const bindings: ProjectHaBindingItem[] = [
      { pointId: 'p1', entityId: 'light.living', domain: 'light', room: '客厅', label: '主灯' },
    ]
    const v1 = mirrorBindingsIntoTwin3d(baseShell, bindings)
    expect(v1 && 'entityBindings' in v1 ? v1.entityBindings : null).toEqual({ p1: 'light.living' })

    const v2 = mirrorBindingsIntoTwin3d(
      { version: 2, defaultSheetId: 's1', sheets: { s1: baseShell, s2: baseShell } },
      bindings,
    )
    expect(v2 && 'version' in v2 && v2.sheets.s1.entityBindings).toEqual({ p1: 'light.living' })
    expect(v2 && 'version' in v2 && v2.sheets.s2.entityBindings).toEqual({ p1: 'light.living' })
    expect(mirrorBindingsIntoTwin3d(null, bindings)).toBeUndefined()
  })
})

describe('HA 快照契约与 YAML/JSON 导出', () => {
  it('buildHaSyncSnapshot 严格对齐 Lane 2 (#903) JSON 契约，YAML 安全转义', () => {
    const floorplan: EeveeProjectTwinPayload = {
      projectId: 'proj-1',
      projectName: '测试家',
      shell: { walls: [{ id: 'w1', start: [0, 0], end: [3000, 0] }], openings: [] },
    }
    const bindings: ProjectHaBindingItem[] = [
      { pointId: 'p1', entityId: 'light.living', domain: 'light', room: '客厅', label: '客厅主灯' },
    ]
    const snapshot = buildHaSyncSnapshot({
      projectId: 'proj-1',
      projectName: '测试家',
      updatedAt: '2027-01-02T06:00:00.000Z',
      floorplan,
      bindings,
    })
    expect(snapshot).toEqual({
      version: 1,
      projectId: 'proj-1',
      projectName: '测试家',
      updatedAt: '2027-01-02T06:00:00.000Z',
      floorplan,
      bindings,
      cardConfig: { type: 'custom:eevee-3d-card', title: 'Eevee 3D 全屋', demandRender: true },
    })

    expect(sanitizeLovelaceUrlPath('eevee3d')).toBe('eevee-eevee3d')
    const yaml = buildLovelaceDashboardYaml({
      title: '我的"家"\n注入: true',
      urlPath: 'eevee-3d',
      projectId: 'proj-1',
    })
    expect(yaml).toContain('title: "我的\\"家\\"\\n注入: true"')
    expect(yaml).toContain('custom:eevee-3d-card')

    const exported = JSON.parse(
      buildBindingsExportJson({ projectId: 'proj-1', projectName: '测试家', bindings }),
    ) as { bindings: ProjectHaBindingItem[]; token?: unknown }
    expect(exported.bindings).toHaveLength(1)
    expect(exported.token).toBeUndefined()
  })
})

describe('Mock HA WebSocket 协议（零 call_service 红线）', () => {
  it('normalizeHaWsUrl 拒绝携带账密或非 http/ws 协议', () => {
    expect(normalizeHaWsUrl('http://127.0.0.1:8123')).toEqual({
      ok: true,
      wsUrl: 'ws://127.0.0.1:8123/api/websocket',
      httpBaseUrl: 'http://127.0.0.1:8123',
    })
    expect(normalizeHaWsUrl('https://ha.local/base/').ok).toBe(true)
    expect(normalizeHaWsUrl('http://admin:secret@127.0.0.1:8123').ok).toBe(false)
    expect(normalizeHaWsUrl('javascript:alert(1)').ok).toBe(false)
  })

  it('fetchHaStatesViaWs 只发 auth + get_states，绝不发 call_service', async () => {
    const sent: Array<Record<string, unknown>> = []
    const res = await fetchHaStatesViaWs({
      baseUrl: 'http://127.0.0.1:8123',
      token: 'mock-token',
      createWebSocket: createMockHaSocket({
        sentMessages: sent,
        states: [
          { entity_id: 'light.living', state: 'on', attributes: { friendly_name: '客厅灯' } },
        ],
      }),
    })
    expect(res.ok).toBe(true)
    expect(sent.map((m) => m.type)).toEqual(['auth', 'get_states'])
    expect(sent.some((m) => m.type === 'call_service')).toBe(false)
  })

  it('pushEeveeDashboardToHa 发送 lovelace/dashboards/create + config/save，已存在时自动复用，零 call_service', async () => {
    const sentCreate: Array<Record<string, unknown>> = []
    const config = buildLovelaceDashboardConfig({ projectId: 'proj-1', title: 'Eevee 3D 全屋' })
    const r1 = await pushEeveeDashboardToHa({
      baseUrl: 'http://127.0.0.1:8123',
      token: 'mock-token',
      dashboardConfig: config,
      createWebSocket: createMockHaSocket({ sentMessages: sentCreate }),
    })
    expect(r1).toEqual({
      ok: true,
      created: true,
      urlPath: 'eevee-3d',
      dashboardUrl: 'http://127.0.0.1:8123/eevee-3d',
    })
    expect(sentCreate.map((m) => m.type)).toEqual([
      'auth',
      'lovelace/dashboards/create',
      'lovelace/config/save',
    ])

    const sentUpdate: Array<Record<string, unknown>> = []
    const r2 = await pushEeveeDashboardToHa({
      baseUrl: 'http://127.0.0.1:8123',
      token: 'mock-token',
      dashboardConfig: config,
      createWebSocket: createMockHaSocket({
        sentMessages: sentUpdate,
        createAlreadyExists: true,
      }),
    })
    expect(r2).toEqual({
      ok: true,
      created: false,
      urlPath: 'eevee-3d',
      dashboardUrl: 'http://127.0.0.1:8123/eevee-3d',
    })
    expect(sentUpdate.some((m) => m.type === 'call_service')).toBe(false)

    const sentBadAuth: Array<Record<string, unknown>> = []
    const r3 = await pushEeveeDashboardToHa({
      baseUrl: 'http://127.0.0.1:8123',
      token: 'wrong-token',
      dashboardConfig: config,
      createWebSocket: createMockHaSocket({ sentMessages: sentBadAuth, authOk: false }),
    })
    expect(r3.ok).toBe(false)
    if (!r3.ok) expect(r3.error).toContain('鉴权失败')

    const rMixed = await pushEeveeDashboardToHa({
      baseUrl: 'http://127.0.0.1:8123',
      token: 'mock-token',
      dashboardConfig: config,
      createWebSocket: () => {
        const err = new Error('Insecure WebSocket connection blocked')
        err.name = 'SecurityError'
        throw err
      },
    })
    expect(rMixed.ok).toBe(false)
    if (!rMixed.ok) expect(rMixed.error).toContain('HTTPS')
  })
})
