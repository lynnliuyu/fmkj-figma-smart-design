import { memo, useMemo, useState } from 'react'
import { CircleAlert, Info, RotateCcw, RotateCw, Trash2, X } from 'lucide-react'
import { Button } from '@astryxdesign/core/Button'
import { IconButton } from '@astryxdesign/core/IconButton'
import { NumberInput } from '@astryxdesign/core/NumberInput'
import { TextInput } from '@astryxdesign/core/TextInput'
import { ScrollableArea } from '@astryxdesign/core/ScrollableArea'
import { Selector } from '@astryxdesign/core/Selector'
import { Switch } from '@astryxdesign/core/Switch'
import { Tab, TabList } from '@astryxdesign/core/TabList'
import { fromDeg, toDeg } from '@/board/core/geometry'
import { formatStripLength, polylineLength, stripPathOf } from '@/board/core/light-strip-path'
import type { useBoardHistory } from '@/board/core/history'
import { rotateSymbols, sheetAt } from '@/board/core/ops'
import type { CheckIssue, CoveragePatch } from '@/board/core/pack'
import type { BoardTool, SheetObj, SymbolObj, SymbolTemplate, BoardDoc } from '@/board/core/types'
import { pointCoverage } from '@/board/packs/smart-home/coverage'
import { lightingVariant } from '@/board/packs/smart-home/look'
import { setPointReal, setPointVariant } from '@/board/packs/smart-home/ops'
import { analyzeAreas } from '@/lib/area-analysis'
import { COVERAGE_ANGLE, COVERAGE_RADIUS } from '@/lib/device-coverage'
import { DEVICE_GROUPS, DEVICE_TYPE_ORDER } from '@/lib/device-types'
import { summarizePoints, type ProjectDefaults } from '@/lib/point-map-items'
import { pointScopeLabel, type PointScope } from '@/lib/point-scopes'
import { cn } from '@/lib/utils'
import type { SelectionTier } from '@/plugins/smart-select/auto-select'
import { SmartSelect } from '@/plugins/smart-select/smart-select-panel'
import {
  AreasPanel,
  PlacePanel,
  SelectedArea,
  SelectedPoint,
  TypeDefaultRow,
  type PointProduct,
} from './editor-panels'
import { LightingPanel } from './lighting-panel'
import { smartHomePack as pack } from '@/board/packs/smart-home'
import type { Dispatch, SetStateAction } from 'react'
import type { PointInfo } from '@/lib/point-scene'
import type { RightPanelMode } from '@/components/workspace-chrome'
import type { BoardSnapshot, PointMapPlugins, PanelTab } from './editor-model'
import { deviceTpl } from './editor-model'

/**
 * 选中设备的旋转角度输入框。官方 TextInput 没有 `defaultValue`（必须受控），
 * 所以用本地 state 承接输入，失焦（或回车）时把合法数值提交出去。
 * 调用点用 `key` 在切换对象 / 角度变化时重挂载，保证显示值跟着选中对象走。
 */
function AngleInput({ value, onCommit }: { value: number; onCommit: (deg: number) => void }) {
  const [draft, setDraft] = useState(String(value))
  return (
    <TextInput
      label="旋转角度"
      isLabelHidden
      value={draft}
      onChange={setDraft}
      inputMode="numeric"
      controlClassName="h-7 w-14 border-border bg-background text-xs tabular-nums"
      onBlur={() => {
        const v = Number(draft)
        if (Number.isFinite(v)) onCommit(v)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return
          const target = e.currentTarget as HTMLInputElement
          target.blur()
        }
      }}
    />
  )
}

type Props = {
  products: PointProduct[]
  scopedPoints: PointInfo[]
  productById: Map<string, PointProduct>
  defaults: ProjectDefaults
  plugins: PointMapPlugins
  snap: BoardSnapshot
  doc: BoardDoc
  selection: Set<string>
  readOnly: boolean
  isOriginalReferenceView?: boolean
  commit: ReturnType<typeof useBoardHistory>['commit']
  isFullscreen: boolean
  activeRightPanel: RightPanelMode
  mobilePlaceOpen: boolean
  setMobilePlaceOpen: Dispatch<SetStateAction<boolean>>
  updatePointType: (pointId: string, newType: string) => void
  duplicate: (ids: string[]) => void
  removeIds: (ids: Iterable<string>) => void
  rotate: (ids: Iterable<string>, deg: number) => void
  updateArea: (areaId: string, patch: { name?: string; areaType?: string }) => void
  closeSelectedArea: () => void
  tab: PanelTab
  setTab: Dispatch<SetStateAction<PanelTab>>
  armedDevice: string | null
  setTool: Dispatch<SetStateAction<BoardTool>>
  setArmed: Dispatch<SetStateAction<SymbolTemplate | null>>
  armed: SymbolTemplate | null
  activeSheet: SheetObj | null
  addArea: (areaType: string) => void
  focusArea: (areaId: string) => void
  areasVisible?: boolean
  onShowAreas?: () => void
  platform: string | null
  selecting: boolean
  saving: boolean
  autoSelect: (tier: SelectionTier, overwrite: boolean) => Promise<void>
  focusTargets: (ids: string[]) => void
  scope: PointScope
}

export const PointMapInspector = memo(function PointMapInspector({
  products,
  scopedPoints,
  productById,
  defaults,
  plugins,
  snap,
  doc,
  selection,
  readOnly,
  isOriginalReferenceView = false,
  commit,
  isFullscreen,
  activeRightPanel,
  mobilePlaceOpen,
  setMobilePlaceOpen,
  updatePointType,
  duplicate,
  removeIds,
  rotate,
  updateArea,
  closeSelectedArea,
  tab,
  setTab,
  armedDevice,
  setTool,
  setArmed,
  armed,
  activeSheet,
  addArea,
  focusArea,
  areasVisible = true,
  onShowAreas,
  platform,
  selecting,
  saving,
  autoSelect,
  focusTargets,
  scope,
}: Props) {
  const [query, setQuery] = useState('')

  const activeByType = useMemo(() => {
    const map = new Map<string, PointProduct[]>()
    for (const p of products) {
      if (p.status !== 'active' || !p.deviceType) continue
      map.set(p.deviceType, [...(map.get(p.deviceType) ?? []), p])
    }
    return map
  }, [products])

  const summary = useMemo(
    () =>
      summarizePoints(
        scopedPoints.map((p) => ({ deviceType: p.deviceType, productId: p.productId })),
        productById,
        defaults,
      ),
    [scopedPoints, productById, defaults],
  )
  const typesInUse = DEVICE_TYPE_ORDER.filter((t) => summary.byType.has(t))
  const analysis = useMemo(
    () => (plugins.roomInsights ? analyzeAreas(snap.areas, scopedPoints) : new Map()),
    [plugins.roomInsights, snap.areas, scopedPoints],
  )
  const unassigned = scopedPoints.filter((p) => !p.areaId).length
  const issues: CheckIssue[] = useMemo(() => pack.check(doc), [doc])
  // 灯具统一在「灯光设计」里放（按款式和尺寸），智能设备不再重复列出
  const filteredGroups = useMemo(() => {
    const q = query.trim().toLowerCase()
    const groups = DEVICE_GROUPS.filter((g) => g.category.slug !== 'lighting')
    if (!q) return groups
    return groups
      .map((g) => ({
        ...g,
        types: g.types.filter(
          (t) =>
            `${g.category.name}${t.name}`.toLowerCase().includes(q) ||
            (activeByType.get(t.value) ?? []).some((p) =>
              `${p.name} ${p.sku} ${p.brand}`.toLowerCase().includes(q),
            ),
        ),
      }))
      .filter((g) => g.types.length)
  }, [query, activeByType])

  const selectedIds = [...selection]
  const selectedSymbol =
    selectedIds.length === 1
      ? doc.objects.find((o): o is SymbolObj => o.kind === 'symbol' && o.id === selectedIds[0])
      : undefined
  const selectedPoint = selectedSymbol
    ? snap.points.find((p) => p.id === selectedSymbol.id)
    : undefined
  const selectedArea =
    selectedIds.length === 1 ? snap.areas.find((a) => a.id === selectedIds[0]) : undefined
  const variant = selectedSymbol ? lightingVariant(selectedSymbol.symbolId) : undefined
  const selectedStripPath = selectedSymbol ? stripPathOf(selectedSymbol) : null
  const selectedStripLength =
    selectedSymbol && selectedStripPath
      ? formatStripLength(
          polylineLength(selectedStripPath),
          sheetAt(doc, selectedSymbol.x, selectedSymbol.y)?.mmPerUnit ?? null,
        )
      : null
  const selectedCoverage = selectedSymbol ? pointCoverage(doc, selectedSymbol) : null
  const changeCoverage = (patch: CoveragePatch) => {
    if (selectedCoverage && !readOnly)
      commit((d) => pack.coverage!.update(d, selectedCoverage.id, patch))
  }
  /** 灯具尺寸下拉的选项：提到 useMemo，避免每次渲染重建数组导致 Selector 重算选项。 */
  const variantOptions = useMemo(
    () => variant?.family.variants.map((v) => ({ value: v.id, label: v.label })) ?? [],
    [variant],
  )

  return (
    <>
      {/* 右栏：设备与属性检查器（与停靠式 AI 副驾互斥，AI 打开时自动让位） */}
      <aside
        className={cn(
          'point-map-aside flex w-full shrink-0 flex-col border-t border-border bg-card lg:max-h-none lg:w-72 lg:border-t-0 lg:border-l',
          !isFullscreen && 'lg:pb-4',
          activeRightPanel === 'ai'
            ? 'hidden'
            : mobilePlaceOpen
              ? 'liquid-glass fixed inset-x-0 bottom-0 z-40 max-h-[70svh] rounded-t-3xl border shadow-xl lg:static lg:z-auto lg:rounded-none lg:shadow-none'
              : 'hidden lg:flex',
        )}
      >
        <div className="flex items-center justify-between border-b border-border px-4 py-2 lg:hidden">
          <span className="text-xs font-semibold">选择要放置的设备</span>
          <IconButton
            variant="ghost"

            onClick={() => setMobilePlaceOpen(false)}
            aria-label="关闭放置面板"
            label="关闭放置面板"
            icon={<X />}
            size="sm"
          />
        </div>
        {/* 置顶上下文属性面板 */}
        {selectedPoint && selectedSymbol ? (
          <>
            <SelectedPoint
              code={selectedPoint.code}
              deviceType={selectedPoint.deviceType}
              areaName={snap.areas.find((a) => a.id === selectedPoint.areaId)?.name ?? null}
              readOnly={readOnly}
              onChangeType={(newType) => updatePointType(selectedPoint.id, newType)}
              onDuplicate={() => duplicate([selectedPoint.id])}
              onDelete={() => removeIds([selectedPoint.id])}
            />
            {selectedStripPath ? (
              <section
                aria-label="折线灯带参数"
                className="space-y-1 border-b border-border bg-subtle/80 px-3.5 py-2.5 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-foreground">
                    {selectedStripLength ? `灯带总长 ${selectedStripLength}` : '折线发光灯带'}
                  </span>
                  <span className="tabular-nums text-muted-foreground">
                    {selectedStripPath.length - 1} 段 · {selectedStripPath.length} 个端点/拐点
                  </span>
                </div>
                <p className="text-[11px] leading-relaxed text-muted-foreground">
                  {selectedStripLength
                    ? '按图纸标定比例实时计算；拖端点改长短，拖线段中点增拐点，双击拐点删除。'
                    : '标定图纸比例后实时显示米数；拖端点改长短，拖线段中点增拐点，双击拐点删除。'}
                </p>
              </section>
            ) : null}
            {selectedCoverage ? (
              <section
                aria-label="设备范围"
                className="grid gap-2 border-b border-border bg-subtle/80 px-3.5 py-2.5"
              >
                <section className="flex items-center justify-between gap-2">
                  <p className="text-xs text-muted-foreground">
                    {selectedCoverage.estimated ? '估算 · 图纸未标定' : '按图纸标定比例'}
                  </p>
                  {!readOnly ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      label="恢复默认"
                      onClick={() =>
                        changeCoverage({ radiusM: null, angleDeg: null, direction: 0 })
                      }
                      isDisabled={
                        selectedSymbol.data.coverageRadiusM === undefined &&
                        selectedSymbol.data.coverageAngleDeg === undefined &&
                        (!selectedCoverage.angleDeg || selectedCoverage.direction === 0)
                      }
                    />
                  ) : null}
                </section>
                <NumberInput
                  key={`${selectedCoverage.id}-radius`}
                  label="覆盖半径（米）"
                  size="sm"
                  value={selectedCoverage.radiusM}
                  {...COVERAGE_RADIUS}
                  hasNumberSteppers
                  isWheelEnabled={false}
                  isReadOnly={readOnly}
                  onChange={(radiusM) => changeCoverage({ radiusM })}
                />
                {selectedCoverage.angleDeg !== undefined ? (
                  <NumberInput
                    key={`${selectedCoverage.id}-angle`}
                    label="感应角度（度）"
                    size="sm"
                    value={selectedCoverage.angleDeg}
                    {...COVERAGE_ANGLE}
                    hasNumberSteppers
                    isWheelEnabled={false}
                    isReadOnly={readOnly}
                    onChange={(angleDeg) => changeCoverage({ angleDeg })}
                  />
                ) : null}
              </section>
            ) : null}
            {readOnly ? null : (
              <div className="space-y-2.5 border-b border-border bg-subtle/80 px-3.5 pb-3.5">
                {variant ? (
                  <div className="grid gap-1.5">
                    <div className="text-xs font-medium text-muted-foreground">
                      {variant.family.name} · 尺寸
                    </div>
                    <div className="flex gap-2">
                      <div className="min-w-0 flex-1">
                        <Selector
                          label="尺寸"
                          isLabelHidden
                          size="sm"
                          width="100%"
                          value={selectedSymbol.symbolId}
                          options={variantOptions}
                          onChange={(id) => {
                            const v = variant.family.variants.find((x) => x.id === id)
                            if (v)
                              commit((d) =>
                                setPointVariant(d, selectedSymbol.id, v, selectedSymbol.real),
                              )
                          }}
                          controlClassName="h-8 border-border bg-background text-xs"
                        />
                      </div>
                      <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                        按比例
                        <Switch
                          label={'按真实尺寸落图'}
                          isLabelHidden
                          value={selectedSymbol.real}
                          isDisabled={!selectedSymbol.sizeCm}
                          onChange={(v) => commit((d) => setPointReal(d, [selectedSymbol.id], v))}
                          aria-label="按真实尺寸落图"
                        />
                      </label>
                    </div>
                  </div>
                ) : null}
                <div className="flex items-center gap-2">
                  <span className="text-xs font-medium text-muted-foreground">旋转</span>
                  <IconButton
                    variant="secondary"

                    className="size-7 border-border bg-background"
                    aria-label="逆时针旋转 90°"
                    onClick={() => rotate([selectedSymbol.id], -90)}
                    label="逆时针旋转 90°"
                    icon={<RotateCcw />}
                    size="sm"
                  />
                  <IconButton
                    variant="secondary"

                    className="size-7 border-border bg-background"
                    aria-label="顺时针旋转 90°（R）"
                    tooltip="顺时针 90°（R）"
                    onClick={() => rotate([selectedSymbol.id], 90)}
                    label="顺时针旋转 90°（R）"
                    icon={<RotateCw />}
                    size="sm"
                  />
                  <AngleInput
                    key={`${selectedSymbol.id}-${selectedSymbol.angle}`}
                    value={toDeg(selectedSymbol.angle)}
                    onCommit={(v) =>
                      commit((d) => rotateSymbols(d, [selectedSymbol.id], { absolute: fromDeg(v) }))
                    }
                  />
                  <span className="text-xs text-muted-foreground">°</span>
                </div>
              </div>
            )}
          </>
        ) : selectedArea ? (
          <SelectedArea
            area={selectedArea}
            analysis={analysis.get(selectedArea.id)}
            readOnly={readOnly}
            onChange={(patch) => updateArea(selectedArea.id, patch)}
            onDelete={() => removeIds([selectedArea.id])}
            onClose={closeSelectedArea}
          />
        ) : selectedIds.length > 1 ? (
          <div className="flex items-center justify-between gap-2 border-b border-border bg-subtle/80 p-3.5 text-xs font-medium">
            <span className="text-primary">已选 {selectedIds.length} 个对象</span>
            {readOnly ? null : (
              <div className="flex gap-1">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => rotate(selectedIds, 90)}
                  icon={<RotateCw />}
                  label="旋转"
                />
                <Button
                  variant="ghost"
                  size="sm"
                  className="hover:text-destructive"
                  onClick={() => removeIds(selectedIds)}
                  icon={<Trash2 />}
                  label="删除"
                />
              </div>
            )}
          </div>
        ) : null}

        {/* 右栏主体：设备、灯光、区域与统计 */}
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="border-b border-border px-3 py-2.5">
            {/*
            官方 TabList：`layout="fill"` 让每个 tab 均分容器宽度，等价于原来的
            `grid w-full grid-cols-4`（readOnly 时只剩 2 个 tab，均分即 grid-cols-2）。
            `Tab.label` 只收字符串，所以「区域」后的点位数与「统计」的告警点走 `endContent`。
          */}
            <TabList
              value={tab}
              onChange={(v) => setTab(v as PanelTab)}
              size="sm"
              layout="fill"
              aria-label="设备与属性"
              role="tablist"
            >
              {readOnly ? null : (
                <>
                  <Tab value="devices" label="设备" panelId="point-map-panel" />
                  <Tab value="lighting" label="灯光" panelId="point-map-panel" />
                </>
              )}
              <Tab
                value="areas"
                label="区域"
                panelId="point-map-panel"
                endContent={
                  <span className="text-xs font-normal text-muted-foreground tabular-nums">
                    {snap.areas.length}
                  </span>
                }
              />
              <Tab
                value="summary"
                label="统计"
                panelId="point-map-panel"
                endContent={
                  issues.some((i) => i.level !== 'info') ? (
                    <span
                      aria-label="有需要处理的检查项"
                      className="size-1.5 rounded-full bg-warning"
                    />
                  ) : null
                }
              />
            </TabList>
          </div>

          {readOnly ? null : (
            <>
              {tab === 'devices' ? (
                <div
                  id="point-map-panel"
                  role="tabpanel"
                  className="flex min-h-0 flex-1 flex-col overflow-hidden"
                >
                  <PlacePanel
                    groups={filteredGroups}
                    query={query}
                    onQuery={setQuery}
                    counts={summary.byType}
                    armed={armedDevice}
                    onArm={(t) => {
                      if (isOriginalReferenceView) return
                      setTool('select')
                      setArmed(t ? deviceTpl(t) : null)
                      setMobilePlaceOpen(false)
                    }}
                    disabled={!snap.sheets.length || isOriginalReferenceView}
                  />
                </div>
              ) : null}
              {tab === 'lighting' ? (
                <div
                  id="point-map-panel"
                  role="tabpanel"
                  className="flex min-h-0 flex-1 flex-col overflow-hidden"
                >
                  <LightingPanel
                    armedId={armed && !armedDevice ? armed.symbolId : null}
                    onArm={(tpl) => {
                      if (isOriginalReferenceView) return
                      setTool('select')
                      setArmed(tpl)
                      setMobilePlaceOpen(false)
                    }}
                    disabled={!snap.sheets.length || isOriginalReferenceView}
                    calibrated={!!activeSheet?.mmPerUnit}
                  />
                </div>
              ) : null}
            </>
          )}

          {tab === 'areas' ? (
            <div
              id="point-map-panel"
              role="tabpanel"
              className="flex min-h-0 flex-1 flex-col overflow-hidden"
            >
              <AreasPanel
                sheets={snap.sheets}
                areas={snap.areas}
                analysis={analysis}
                unassigned={unassigned}
                selectedAreaId={selectedArea?.id ?? null}
                onAdd={addArea}
                onFocus={focusArea}
                readOnly={readOnly || isOriginalReferenceView}
                areasVisible={areasVisible}
                onShowAreas={onShowAreas}
              />
            </div>
          ) : null}

          {tab === 'summary' ? (
            <div
              id="point-map-panel"
              role="tabpanel"
              className="flex min-h-0 flex-1 flex-col overflow-hidden"
            >
              <ScrollableArea label="图纸检查与设备统计" axis="block" className="min-h-0 flex-1">
                <div className="space-y-2 p-3.5">
                  {readOnly || !plugins.smartSelect ? null : (
                    <SmartSelect
                      platform={platform}
                      busy={selecting}
                      disabled={!scopedPoints.length || saving}
                      onRun={(tier, overwrite) => void autoSelect(tier, overwrite)}
                    />
                  )}
                  {issues.length ? (
                    <section className="mb-3 space-y-1">
                      <h2 className="text-xs font-semibold text-fg-secondary">图纸检查</h2>
                      {issues.map((i) => (
                        <button
                          key={i.id}
                          type="button"
                          onClick={() => focusTargets(i.targets)}
                          className="flex w-full items-start gap-2 rounded-lg border border-border bg-background px-2.5 py-2 text-left text-xs transition-colors hover:bg-subtle"
                        >
                          {i.level === 'info' ? (
                            <Info className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                          ) : (
                            <CircleAlert
                              className={cn(
                                'mt-0.5 size-3.5 shrink-0',
                                i.level === 'error' ? 'text-destructive' : 'text-warning',
                              )}
                            />
                          )}
                          <span className="min-w-0">
                            <span className="block font-medium">{i.title}</span>
                            {i.detail ? (
                              <span className="block text-muted-foreground">{i.detail}</span>
                            ) : null}
                          </span>
                        </button>
                      ))}
                    </section>
                  ) : null}
                  <div className="flex items-baseline justify-between">
                    <h2 className="text-xs font-semibold text-fg-secondary">
                      设备统计{scope !== 'all' ? ` · ${pointScopeLabel(scope)}` : ''}
                    </h2>
                    <span className="text-xs text-muted-foreground tabular-nums">
                      共 {scopedPoints.length} 个点位
                    </span>
                  </div>
                  {typesInUse.length === 0 ? (
                    <p className="text-xs text-muted-foreground">还没有放置设备</p>
                  ) : null}
                  {typesInUse.map((t) => (
                    <TypeDefaultRow
                      key={t}
                      type={t}
                      count={summary.byType.get(t) ?? 0}
                      readOnly={readOnly || isOriginalReferenceView}
                      onArm={(dt) => {
                        if (isOriginalReferenceView) return
                        setArmed(deviceTpl(dt))
                        setTab('devices')
                      }}
                    />
                  ))}
                </div>
              </ScrollableArea>
            </div>
          ) : null}
        </div>
      </aside>
    </>
  )
})
