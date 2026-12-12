'use client'

import { useCallback, useEffect, useState, type CSSProperties } from 'react'

import { AI_PROVIDER_CHANNEL_LIST, DEFAULT_AI_MODELS } from '@/plugins/ai-copilot/templates'

type Custom = { key: string; label?: string }
type ChannelStatus = {
  id: string
  label: string
  envKey: string
  configured: boolean
  isCustom: boolean
}
type ExistingModel = {
  name: string
  channelId: string
  customChannel?: string
  apiModel: string
  cost: number
  enabled: boolean
  isDefault: boolean
}

const API = '/api/globals/ai-settings'
const DEFAULT_TEST_MODELS: Record<string, string> = {
  deepseek: 'deepseek-flash',
  newapi: 'gemini-4-neon',
  dashscope: 'qwen-plus',
  ark: 'doubao-1-5-pro-32k-250115',
  zhipu: 'glm-4-flash',
  moonshot: 'kimi-k2-0711-preview',
  siliconflow: 'deepseek-ai/DeepSeek-V3',
}

const btn: CSSProperties = {
  padding: '6px 14px',
  borderRadius: 4,
  border: '1px solid var(--theme-elevation-250)',
  background: 'var(--theme-elevation-0)',
  cursor: 'pointer',
  fontSize: 13,
}
const S = {
  box: {
    border: '1px solid var(--theme-elevation-150)',
    borderRadius: 8,
    padding: 18,
    margin: '12px 0 24px',
    background: 'var(--theme-elevation-50)',
  } as CSSProperties,
  card: {
    border: '1px solid var(--theme-elevation-150)',
    borderRadius: 6,
    padding: 14,
    marginTop: 14,
    background: 'var(--theme-elevation-0)',
  } as CSSProperties,
  btn,
  smBtn: { ...btn, padding: '3px 8px', fontSize: 12 } as CSSProperties,
  primaryBtn: {
    ...btn,
    background: 'var(--theme-elevation-800)',
    color: 'var(--theme-elevation-0)',
    borderColor: 'var(--theme-elevation-800)',
    fontWeight: 500,
  } as CSSProperties,
  title: { fontWeight: 600, fontSize: 13, marginBottom: 8 } as CSSProperties,
  row: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' } as CSSProperties,
  between: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
  } as CSSProperties,
  mono: {
    fontSize: 11,
    color: 'var(--theme-elevation-500)',
    fontFamily: 'monospace',
  } as CSSProperties,
  truncate: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } as CSSProperties,
}

export function AiModelFetcher() {
  const [customs, setCustoms] = useState<Custom[]>([])
  const [channelStatuses, setChannelStatuses] = useState<ChannelStatus[]>([])
  const [existingModels, setExistingModels] = useState<ExistingModel[]>([])
  const [channel, setChannel] = useState('deepseek')
  const [testModel, setTestModel] = useState('deepseek-flash')
  const [models, setModels] = useState<string[]>([])
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [filter, setFilter] = useState('')
  const [manual, setManual] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const refreshStatus = useCallback(() => {
    fetch(`${API}?depth=0`, { credentials: 'include' })
      .then((r) => r.json())
      .then((g: { customChannels?: Custom[] }) =>
        setCustoms((g.customChannels ?? []).filter((c) => c.key)),
      )
      .catch(() => null)
    fetch(`${API}/status`, { credentials: 'include' })
      .then((r) => r.json())
      .then((d: { channels?: ChannelStatus[]; existingModels?: ExistingModel[] }) => {
        if (d.channels) setChannelStatuses(d.channels)
        if (d.existingModels) setExistingModels(d.existingModels)
      })
      .catch(() => null)
  }, [])

  useEffect(() => {
    refreshStatus()
  }, [refreshStatus])

  const channelBody = () =>
    channel.startsWith('custom:')
      ? { channelId: 'custom', customChannel: channel.slice(7) }
      : { channelId: channel }

  const postAction = async <T extends { ok?: boolean; error?: string }>(
    subpath: string,
    payload: unknown,
    opts: {
      requireOkField?: boolean
      fallbackError: string
      reloadMs?: number
      onSuccess: (data: T) => string
    },
  ) => {
    setBusy(true)
    setMsg(null)
    try {
      const r = await fetch(`${API}/${subpath}`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const d = (await r.json()) as T
      const failed = !r.ok || (opts.requireOkField ? !d.ok : Boolean(d.error))
      if (failed) {
        setMsg({ ok: false, text: d.error ?? opts.fallbackError })
        setBusy(false)
        return
      }
      setMsg({ ok: true, text: opts.onSuccess(d) })
      if (opts.reloadMs) {
        setTimeout(() => window.location.reload(), opts.reloadMs)
        return
      }
    } catch {
      setMsg({ ok: false, text: '网络错误' })
    }
    setBusy(false)
  }

  const addPresets = () =>
    postAction<{ added?: number; skipped?: number; error?: string }>(
      'presets',
      {},
      {
        fallbackError: '添加预设失败',
        reloadMs: 700,
        onSuccess: (d) =>
          `已导入 ${d.added ?? 0} 个模型${d.skipped ? `（${d.skipped} 个已在列表中，自动跳过）` : ''}，正在刷新下方模型列表…`,
      },
    )

  const runProbe = (payload: Record<string, unknown>, namePrefix?: string) =>
    postAction<{ ok?: boolean; latencyMs?: number; reply?: string; error?: string }>(
      'test',
      payload,
      {
        requireOkField: true,
        fallbackError: namePrefix ? `「${namePrefix}」测试未通过：请求失败` : '连通性测试未通过',
        onSuccess: (d) =>
          namePrefix
            ? `「${namePrefix}」连通正常（耗时 ${d.latencyMs}ms，返回：${d.reply}）`
            : `连通性正常（耗时 ${d.latencyMs}ms，模型返回：${d.reply}）`,
      },
    )

  const load = () => {
    setModels([])
    setPicked(new Set())
    return postAction<{ models?: string[]; error?: string }>('models', channelBody(), {
      fallbackError: '获取失败',
      onSuccess: (d) => {
        setModels(d.models ?? [])
        return `获取到 ${d.models?.length ?? 0} 个模型，勾选要启用的模型`
      },
    })
  }

  const add = () => {
    const list = [
      ...picked,
      ...manual
        .split(/[\s,，]+/)
        .map((s) => s.trim())
        .filter(Boolean),
    ]
    if (!list.length) return setMsg({ ok: false, text: '请勾选或手动填写模型名' })
    return postAction<{ added?: number; skipped?: number; error?: string }>(
      'models/add',
      { ...channelBody(), models: list },
      {
        fallbackError: '添加失败',
        reloadMs: 800,
        onSuccess: (d) =>
          `已启用 ${d.added} 个模型${d.skipped ? `（${d.skipped} 个已存在，已跳过）` : ''}，正在刷新…`,
      },
    )
  }

  const quickUpdateRow = (payload: {
    index?: number
    patch?: Record<string, unknown>
    deleteIndex?: number
  }) =>
    postAction<{ ok?: boolean; error?: string }>('quick-update', payload, {
      requireOkField: true,
      fallbackError: '更新失败',
      reloadMs: 500,
      onSuccess: () => '已保存修改，正在同步刷新…',
    })

  const shown = models.filter((m) => m.toLowerCase().includes(filter.toLowerCase()))
  const toggle = (m: string) =>
    setPicked((s) => {
      const n = new Set(s)
      if (n.has(m)) n.delete(m)
      else n.add(m)
      return n
    })

  const isPresetAdded = (channelId: string, apiModel: string) =>
    existingModels.some((m) => m.channelId === channelId && m.apiModel === apiModel)

  return (
    <div style={S.box}>
      <div>
        <div style={{ fontWeight: 600, fontSize: 15, marginBottom: 4 }}>AI 模型配置</div>
        <div style={{ fontSize: 12, color: 'var(--theme-elevation-500)' }}>
          配置文本主力 DeepSeek 和视觉主力 Gemini 4
          Neon。可从渠道拉取其他模型、测试连通性并调整计费。
        </div>
      </div>

      {msg ? (
        <div
          style={{
            marginTop: 12,
            padding: '8px 12px',
            borderRadius: 6,
            fontSize: 13,
            background: msg.ok ? 'rgba(22, 163, 74, 0.1)' : 'rgba(220, 38, 38, 0.1)',
            color: msg.ok ? 'var(--theme-success-600, #16a34a)' : 'var(--theme-error-600, #dc2626)',
          }}
        >
          {msg.text}
        </div>
      ) : null}

      {existingModels.length > 0 ? (
        <div style={S.card}>
          <div style={S.title}>
            当前开放给客户使用的 AI 模型（共 {existingModels.length} 个 ·
            可直接调整计费倍率或启停，详细字段可在页面最下方表单编辑）
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {existingModels.map((m, idx) => (
              <div
                key={`${m.channelId}:${m.apiModel}:${idx}`}
                style={{
                  ...S.between,
                  padding: '8px 12px',
                  borderRadius: 6,
                  border: '1px solid var(--theme-elevation-150)',
                  background: m.enabled ? 'var(--theme-elevation-0)' : 'var(--theme-elevation-50)',
                  opacity: m.enabled ? 1 : 0.65,
                  fontSize: 12,
                }}
              >
                <div style={{ ...S.row, minWidth: 220 }}>
                  <span style={{ fontWeight: 600, fontSize: 13 }}>{m.name}</span>
                  <code
                    style={{
                      padding: '1px 6px',
                      borderRadius: 4,
                      background: 'var(--theme-elevation-100)',
                      fontFamily: 'monospace',
                      fontSize: 11,
                    }}
                  >
                    {m.apiModel}
                  </code>
                  {m.isDefault ? (
                    <span
                      style={{
                        padding: '1px 6px',
                        borderRadius: 4,
                        background: 'rgba(16, 185, 129, 0.14)',
                        color: '#059669',
                        fontSize: 11,
                        fontWeight: 600,
                      }}
                    >
                      默认模型
                    </span>
                  ) : null}
                </div>

                <div style={S.row}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                    <span style={{ color: 'var(--theme-elevation-500)' }}>倍率:</span>
                    <select
                      value={String(m.cost)}
                      disabled={busy}
                      onChange={(e) =>
                        void quickUpdateRow({ index: idx, patch: { cost: Number(e.target.value) } })
                      }
                      style={S.smBtn}
                    >
                      <option value="1">1x 标准</option>
                      <option value="2">2x 高阶</option>
                      <option value="3">3x 旗舰</option>
                      <option value="5">5x 尊享</option>
                    </select>
                  </label>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void quickUpdateRow({ index: idx, patch: { enabled: !m.enabled } })
                    }
                    style={S.smBtn}
                  >
                    {m.enabled ? '已启用（点此停用）' : '已停用（点此启用）'}
                  </button>
                  {!m.isDefault ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void quickUpdateRow({ index: idx, patch: { isDefault: true } })
                      }
                      style={S.smBtn}
                    >
                      设为默认
                    </button>
                  ) : null}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void runProbe(
                        {
                          channelId: m.channelId,
                          customChannel: m.customChannel,
                          testModel: m.apiModel,
                        },
                        m.name,
                      )
                    }
                    style={S.smBtn}
                  >
                    测试连接
                  </button>
                  {existingModels.length > 1 ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void quickUpdateRow({ deleteIndex: idx })}
                      style={{ ...S.smBtn, color: '#dc2626' }}
                    >
                      移除
                    </button>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {channelStatuses.length > 0 ? (
        <div style={S.card}>
          <div style={S.title}>1. 渠道密钥（环境变量）就绪状态</div>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(230px, 1fr))',
              gap: 8,
            }}
          >
            {channelStatuses.map((ch) => (
              <div
                key={ch.id}
                style={{
                  ...S.between,
                  flexWrap: 'nowrap',
                  padding: '6px 10px',
                  borderRadius: 5,
                  border: '1px solid var(--theme-elevation-150)',
                  fontSize: 12,
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 500, ...S.truncate }}>{ch.label}</div>
                  <div style={S.mono}>{ch.envKey}</div>
                </div>
                <span
                  style={{
                    flexShrink: 0,
                    padding: '2px 7px',
                    borderRadius: 999,
                    fontSize: 11,
                    fontWeight: 500,
                    background: ch.configured
                      ? 'rgba(22, 163, 74, 0.12)'
                      : 'var(--theme-elevation-100)',
                    color: ch.configured ? '#16a34a' : 'var(--theme-elevation-500)',
                  }}
                >
                  {ch.configured ? '已配置' : '未设密钥'}
                </span>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      <div style={S.card}>
        <div style={{ ...S.between, marginBottom: 10 }}>
          <div style={{ fontWeight: 600, fontSize: 13 }}>文本与视觉主力</div>
          <button
            type="button"
            style={S.btn}
            disabled={
              busy || DEFAULT_AI_MODELS.every((m) => isPresetAdded(m.channelId, m.apiModel))
            }
            onClick={() => void addPresets()}
          >
            添加主力模型
          </button>
        </div>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))',
            gap: 10,
          }}
        >
          {DEFAULT_AI_MODELS.map((p) => {
            const added = isPresetAdded(p.channelId, p.apiModel)
            return (
              <div
                key={`${p.channelId}:${p.apiModel}`}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  gap: 8,
                  padding: 12,
                  borderRadius: 6,
                  border: '1px solid var(--theme-elevation-150)',
                  background: 'var(--theme-elevation-50)',
                }}
              >
                <div>
                  <div style={{ ...S.between, gap: 6 }}>
                    <span style={{ fontWeight: 600, fontSize: 13 }}>{p.name}</span>
                    <span>{p.tag}</span>
                  </div>
                  <div style={{ ...S.mono, marginTop: 3 }}>
                    {p.provider} · {p.apiModel}
                  </div>
                  <div
                    style={{
                      fontSize: 12,
                      color: 'var(--theme-elevation-600)',
                      marginTop: 6,
                      lineHeight: 1.45,
                    }}
                  >
                    {p.description}
                  </div>
                </div>
                {added ? <span style={{ fontSize: 11, marginTop: 4 }}>已在模型列表中</span> : null}
              </div>
            )
          })}
        </div>
      </div>

      <div style={S.card}>
        <div style={S.title}>3. 在线拉取渠道模型列表 / 测试连通性 / 手动添加</div>
        <div style={S.row}>
          <select
            value={channel}
            onChange={(e) => {
              const v = e.target.value
              setChannel(v)
              if (DEFAULT_TEST_MODELS[v]) setTestModel(DEFAULT_TEST_MODELS[v])
            }}
            style={{ ...S.btn, minWidth: 240 }}
          >
            {AI_PROVIDER_CHANNEL_LIST.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
            {customs.map((c) => (
              <option key={c.key} value={`custom:${c.key}`}>
                自定义 · {c.label || c.key}
              </option>
            ))}
          </select>
          <button type="button" style={S.btn} disabled={busy} onClick={() => void load()}>
            {busy ? '处理中…' : '从接口拉取 /models 列表'}
          </button>
          <input
            placeholder="测试用模型名（如 deepseek-flash）"
            value={testModel}
            onChange={(e) => setTestModel(e.target.value)}
            style={{ ...S.btn, width: 200, cursor: 'text', fontFamily: 'monospace', fontSize: 12 }}
          />
          <button
            type="button"
            style={S.btn}
            disabled={busy}
            onClick={() => void runProbe({ ...channelBody(), testModel })}
          >
            测试渠道连通性
          </button>
        </div>
        {models.length ? (
          <>
            <div style={{ ...S.row, marginTop: 12 }}>
              <input
                placeholder="搜索拉取到的模型"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                style={{ ...S.btn, flex: 1, cursor: 'text' }}
              />
              <button
                type="button"
                style={S.btn}
                onClick={() => setPicked(new Set([...picked, ...shown]))}
              >
                全选
              </button>
              <button type="button" style={S.btn} onClick={() => setPicked(new Set())}>
                清空
              </button>
            </div>
            <div
              style={{
                marginTop: 8,
                maxHeight: 240,
                overflow: 'auto',
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))',
                gap: 4,
                border: '1px solid var(--theme-elevation-100)',
                borderRadius: 4,
                padding: 8,
                background: 'var(--theme-elevation-50)',
              }}
            >
              {shown.map((m) => (
                <label
                  key={m}
                  style={{
                    display: 'flex',
                    gap: 6,
                    alignItems: 'center',
                    fontSize: 13,
                    cursor: 'pointer',
                    padding: '2px 4px',
                  }}
                >
                  <input type="checkbox" checked={picked.has(m)} onChange={() => toggle(m)} />
                  <span style={{ fontFamily: 'monospace', ...S.truncate }}>{m}</span>
                </label>
              ))}
            </div>
          </>
        ) : null}
        <div style={{ ...S.row, marginTop: 12 }}>
          <input
            placeholder="或手动填写模型名（如 qwen-vl-max, glm-4v-plus，多个用逗号分隔）"
            value={manual}
            onChange={(e) => setManual(e.target.value)}
            style={{ ...S.btn, flex: 1, cursor: 'text' }}
          />
          <button type="button" style={S.primaryBtn} disabled={busy} onClick={() => void add()}>
            启用所选{picked.size ? `（${picked.size}）` : ''}
          </button>
        </div>
      </div>
    </div>
  )
}
