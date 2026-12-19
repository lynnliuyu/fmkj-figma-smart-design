/**
 * AutoCAD R2010（AC1024）标准 DXF 文档骨架与确定性十六进制句柄分配器（Issue #770）。
 *
 * 设计红线：
 * - 100% 纯 TS，零 DOM / React / Three / Next 外部依赖；
 * - 对齐 RealDWG / AutoCAD / 浩辰 CAD / 中望 CAD 与仓库参考模板 `public/cad-data/templates/acad.dxf`：
 *   - `$ACADVER = AC1024`、`$DWGCODEPAGE = ANSI_936`（正文 UTF-8 编码）、`$HANDSEED` 严格大于最大句柄；
 *   - 全部 `TABLE` / 表记录 / `BLOCKS` / `ENTITIES` / `OBJECTS` 具备唯一十六进制 `5`（DIMSTYLE 为 `105`）句柄、
 *     显式 `330` Owner 指针与完整 `100` 子类标记；
 *   - 完备 `LAYER "0"`、`LTYPE (ByBlock/ByLayer/Continuous/DASHED)`、`STYLE (Standard)`、`APPID (ACAD)`、
 *     `DIMSTYLE (Standard)`、`BLOCK_RECORD (*Model_Space/*Paper_Space)`、`BLOCKS` 与最小合法 `OBJECTS`
 *     （根 `DICTIONARY` + `ACAD_GROUP` + `ACAD_PLOTSTYLENAME` + `ACDBPLACEHOLDER` + `ACAD_LAYOUT` + `LAYOUT`）。
 */

export type DxfR2010LayerDef = {
  readonly name: string
  readonly aci: number
  readonly linetype: 'CONTINUOUS' | 'DASHED'
}

type Pair = readonly [number, string | number]

/** 确定性递增十六进制句柄分配器：保证整份 DXF 文件所有句柄唯一且 `$HANDSEED` 严格递增。 */
export class DxfHandleAllocator {
  private counter = 1

  next(): string {
    const h = this.counter.toString(16).toUpperCase()
    this.counter += 1
    return h
  }

  /** 返回大于所有已分配句柄的 `$HANDSEED` 值。 */
  seedHex(): string {
    return this.counter.toString(16).toUpperCase()
  }
}

export type DxfR2010SkeletonHandles = {
  vportTable: string
  vportActive: string
  ltypeTable: string
  ltypeByBlock: string
  ltypeByLayer: string
  ltypeContinuous: string
  ltypeDashed: string
  layerTable: string
  layerZero: string
  styleTable: string
  styleStandard: string
  viewTable: string
  ucsTable: string
  appidTable: string
  appidAcad: string
  dimstyleTable: string
  dimstyleStandard: string
  blockRecordTable: string
  modelBlockRecord: string
  paperBlockRecord: string
  modelBlockBegin: string
  modelBlockEnd: string
  paperBlockBegin: string
  paperBlockEnd: string
  rootDict: string
  groupDict: string
  plotStyleDict: string
  plotStylePlaceholder: string
  layoutDict: string
  mlineStyleDict: string
  mleaderStyleDict: string
  tableStyleDict: string
  modelLayout: string
  paperLayout: string
}

export function allocateR2010SkeletonHandles(alloc: DxfHandleAllocator): DxfR2010SkeletonHandles {
  return {
    vportTable: alloc.next(),
    vportActive: alloc.next(),
    ltypeTable: alloc.next(),
    ltypeByBlock: alloc.next(),
    ltypeByLayer: alloc.next(),
    ltypeContinuous: alloc.next(),
    ltypeDashed: alloc.next(),
    layerTable: alloc.next(),
    layerZero: alloc.next(),
    styleTable: alloc.next(),
    styleStandard: alloc.next(),
    viewTable: alloc.next(),
    ucsTable: alloc.next(),
    appidTable: alloc.next(),
    appidAcad: alloc.next(),
    dimstyleTable: alloc.next(),
    dimstyleStandard: alloc.next(),
    blockRecordTable: alloc.next(),
    modelBlockRecord: alloc.next(),
    paperBlockRecord: alloc.next(),
    modelBlockBegin: alloc.next(),
    modelBlockEnd: alloc.next(),
    paperBlockBegin: alloc.next(),
    paperBlockEnd: alloc.next(),
    rootDict: alloc.next(),
    groupDict: alloc.next(),
    plotStyleDict: alloc.next(),
    plotStylePlaceholder: alloc.next(),
    layoutDict: alloc.next(),
    mlineStyleDict: alloc.next(),
    mleaderStyleDict: alloc.next(),
    tableStyleDict: alloc.next(),
    modelLayout: alloc.next(),
    paperLayout: alloc.next(),
  }
}

function fmtCoord(n: number): string {
  if (!Number.isFinite(n)) return '0'
  const rounded = Math.round(n * 100) / 100
  return Object.is(rounded, -0) ? '0' : String(rounded)
}

function pushPairs(out: string[], pairs: readonly Pair[]) {
  for (const [code, val] of pairs) {
    out.push(String(code), typeof val === 'number' ? fmtCoord(val) : val)
  }
}

function pushLtypeRecord(
  out: string[],
  opts: {
    handle: string
    owner: string
    name: string
    desc: string
    pattern?: readonly [number, readonly number[]]
  },
) {
  const { handle, owner, name, desc, pattern } = opts
  const dashes = pattern?.[1] ?? []
  pushPairs(out, [
    [0, 'LTYPE'],
    [5, handle],
    [330, owner],
    [100, 'AcDbSymbolTableRecord'],
    [100, 'AcDbLinetypeTableRecord'],
    [2, name],
    [70, 0],
    [3, desc],
    [72, 65],
    [73, dashes.length],
    [40, pattern?.[0] ?? 0],
  ])
  for (const d of dashes) {
    pushPairs(out, [
      [49, d],
      [74, 0],
    ])
  }
}

function pushLayerRecord(
  out: string[],
  opts: {
    handle: string
    owner: string
    name: string
    aci: number
    linetype: string
    plotStyleHandle: string
  },
) {
  pushPairs(out, [
    [0, 'LAYER'],
    [5, opts.handle],
    [330, opts.owner],
    [100, 'AcDbSymbolTableRecord'],
    [100, 'AcDbLayerTableRecord'],
    [2, opts.name],
    [70, 0],
    [62, opts.aci],
    [6, opts.linetype],
    [290, 1],
    [370, -3],
    [390, opts.plotStyleHandle],
  ])
}

function pushSpaceBlock(
  out: string[],
  opts: {
    beginHandle: string
    endHandle: string
    owner: string
    name: string
    paperSpace?: boolean
  },
) {
  pushPairs(out, [
    [0, 'BLOCK'],
    [5, opts.beginHandle],
    [330, opts.owner],
    [100, 'AcDbEntity'],
    ...(opts.paperSpace ? ([[67, 1]] as const) : []),
    [8, '0'],
    [100, 'AcDbBlockBegin'],
    [2, opts.name],
    [70, 0],
    [10, 0],
    [20, 0],
    [30, 0],
    [3, opts.name],
    [1, ''],
    [0, 'ENDBLK'],
    [5, opts.endHandle],
    [330, opts.owner],
    [100, 'AcDbEntity'],
    ...(opts.paperSpace ? ([[67, 1]] as const) : []),
    [8, '0'],
    [100, 'AcDbBlockEnd'],
  ])
}

function pushLayoutObject(
  out: string[],
  opts: {
    handle: string
    owner: string
    name: string
    tabOrder: number
    blockRecordHandle: string
    minX: number
    minY: number
    maxX: number
    maxY: number
  },
) {
  pushPairs(out, [
    [0, 'LAYOUT'],
    [5, opts.handle],
    [330, opts.owner],
    [100, 'AcDbPlotSettings'],
    [1, ''],
    [2, 'none_device'],
    [4, 'ISO_A3_(420.00_x_297.00_MM)'],
    [6, ''],
    [40, 0],
    [41, 0],
    [42, 0],
    [43, 0],
    [44, 420],
    [45, 297],
    [46, 0],
    [47, 0],
    [48, 0],
    [49, 0],
    [140, 0],
    [141, 0],
    [142, 1],
    [143, 1],
    [70, 688],
    [72, 1],
    [73, 0],
    [74, 5],
    [7, ''],
    [75, 0],
    [147, 1],
    [148, 0],
    [149, 0],
    [100, 'AcDbLayout'],
    [1, opts.name],
    [70, 1],
    [71, opts.tabOrder],
    [10, opts.minX],
    [20, opts.minY],
    [11, opts.maxX],
    [21, opts.maxY],
    [12, 0],
    [22, 0],
    [32, 0],
    [14, opts.minX],
    [24, opts.minY],
    [34, 0],
    [15, opts.maxX],
    [25, opts.maxY],
    [35, 0],
    [146, 0],
    [13, 0],
    [23, 0],
    [33, 0],
    [16, 1],
    [26, 0],
    [36, 0],
    [17, 0],
    [27, 1],
    [37, 0],
    [76, 0],
    [330, opts.blockRecordHandle],
  ])
}

export function serializeR2010DxfDocument(opts: {
  alloc: DxfHandleAllocator
  handles: DxfR2010SkeletonHandles
  layers: readonly DxfR2010LayerDef[]
  entityLines: readonly string[]
  minX: number
  minY: number
  maxX: number
  maxY: number
}): string {
  const { alloc, handles: h, layers, entityLines } = opts
  const minX = Number.isFinite(opts.minX) ? opts.minX : 0
  const minY = Number.isFinite(opts.minY) ? opts.minY : 0
  const maxX = Number.isFinite(opts.maxX) && opts.maxX > minX ? opts.maxX : minX + 12000
  const maxY = Number.isFinite(opts.maxY) && opts.maxY > minY ? opts.maxY : minY + 8000
  const centerX = (minX + maxX) / 2
  const centerY = (minY + maxY) / 2
  const viewHeight = Math.max(1000, (maxY - minY) * 1.1)

  // 先为施工图层分配句柄，保证 $HANDSEED 严格大于整份文件内最大句柄
  const layerHandles = layers.map(() => alloc.next())
  const handseed = alloc.seedHex()
  const out: string[] = []

  // ==================== HEADER ====================
  pushPairs(out, [
    [0, 'SECTION'],
    [2, 'HEADER'],
    [9, '$ACADVER'],
    [1, 'AC1024'],
    [9, '$ACADMAINTVER'],
    [70, 6],
    [9, '$DWGCODEPAGE'],
    [3, 'ANSI_936'],
    [9, '$HANDSEED'],
    [5, handseed],
    [9, '$INSUNITS'],
    [70, 4],
    [9, '$MEASUREMENT'],
    [70, 1],
    [9, '$LUNITS'],
    [70, 2],
    [9, '$LUPREC'],
    [70, 4],
    [9, '$TILEMODE'],
    [70, 1],
    [9, '$CLAYER'],
    [8, '0'],
    [9, '$CELTYPE'],
    [6, 'ByLayer'],
    [9, '$CECOLOR'],
    [62, 256],
    [9, '$LTSCALE'],
    [40, 1],
    [9, '$CELTSCALE'],
    [40, 1],
    [9, '$TEXTSTYLE'],
    [7, 'Standard'],
    [9, '$DIMSTYLE'],
    [2, 'Standard'],
    [9, '$LIMMIN'],
    [10, minX],
    [20, minY],
    [9, '$LIMMAX'],
    [10, maxX],
    [20, maxY],
    [9, '$EXTMIN'],
    [10, minX],
    [20, minY],
    [30, 0],
    [9, '$EXTMAX'],
    [10, maxX],
    [20, maxY],
    [30, 0],
    [0, 'ENDSEC'],
  ])

  // ==================== CLASSES（Y8：声明 OBJECTS 段用到的标准对象类） ====================
  pushPairs(out, [
    [0, 'SECTION'],
    [2, 'CLASSES'],
    [0, 'CLASS'],
    [1, 'ACDBDICTIONARYWDFLT'],
    [2, 'AcDbDictionaryWithDefault'],
    [3, 'ObjectDBX Classes'],
    [90, 0],
    [91, 1],
    [280, 0],
    [281, 0],
    [0, 'CLASS'],
    [1, 'ACDBPLACEHOLDER'],
    [2, 'AcDbPlaceHolder'],
    [3, 'ObjectDBX Classes'],
    [90, 0],
    [91, 1],
    [280, 0],
    [281, 0],
    [0, 'CLASS'],
    [1, 'LAYOUT'],
    [2, 'AcDbLayout'],
    [3, 'ObjectDBX Classes'],
    [90, 0],
    [91, 2],
    [280, 0],
    [281, 0],
    [0, 'ENDSEC'],
  ])

  // ==================== TABLES ====================
  pushPairs(out, [
    [0, 'SECTION'],
    [2, 'TABLES'],
    // VPORT
    [0, 'TABLE'],
    [2, 'VPORT'],
    [5, h.vportTable],
    [330, '0'],
    [100, 'AcDbSymbolTable'],
    [70, 1],
    [0, 'VPORT'],
    [5, h.vportActive],
    [330, h.vportTable],
    [100, 'AcDbSymbolTableRecord'],
    [100, 'AcDbViewportTableRecord'],
    [2, '*Active'],
    [70, 0],
    [10, 0],
    [20, 0],
    [11, 1],
    [21, 1],
    [12, centerX],
    [22, centerY],
    [13, 0],
    [23, 0],
    [14, 10],
    [24, 10],
    [15, 10],
    [25, 10],
    [16, 0],
    [26, 0],
    [36, 1],
    [17, 0],
    [27, 0],
    [37, 0],
    [40, viewHeight],
    [41, 1.6],
    [42, 50],
    [43, 0],
    [44, 0],
    [50, 0],
    [51, 0],
    [71, 0],
    [72, 100],
    [73, 1],
    [74, 3],
    [75, 0],
    [76, 0],
    [77, 0],
    [78, 0],
    [281, 0],
    [0, 'ENDTAB'],
    // LTYPE
    [0, 'TABLE'],
    [2, 'LTYPE'],
    [5, h.ltypeTable],
    [330, '0'],
    [100, 'AcDbSymbolTable'],
    [70, 4],
  ])
  pushLtypeRecord(out, { handle: h.ltypeByBlock, owner: h.ltypeTable, name: 'ByBlock', desc: '' })
  pushLtypeRecord(out, { handle: h.ltypeByLayer, owner: h.ltypeTable, name: 'ByLayer', desc: '' })
  pushLtypeRecord(out, {
    handle: h.ltypeContinuous,
    owner: h.ltypeTable,
    name: 'Continuous',
    desc: 'Solid line',
  })
  pushLtypeRecord(out, {
    handle: h.ltypeDashed,
    owner: h.ltypeTable,
    name: 'DASHED',
    desc: 'Dashed __ __',
    pattern: [240, [160, -80]],
  })
  pushPairs(out, [
    [0, 'ENDTAB'],
    // LAYER
    [0, 'TABLE'],
    [2, 'LAYER'],
    [5, h.layerTable],
    [330, '0'],
    [100, 'AcDbSymbolTable'],
    [70, layers.length + 1],
  ])
  pushLayerRecord(out, {
    handle: h.layerZero,
    owner: h.layerTable,
    name: '0',
    aci: 7,
    linetype: 'Continuous',
    plotStyleHandle: h.plotStylePlaceholder,
  })
  for (let i = 0; i < layers.length; i++) {
    const layer = layers[i]!
    pushLayerRecord(out, {
      handle: layerHandles[i]!,
      owner: h.layerTable,
      name: layer.name,
      aci: layer.aci,
      linetype: layer.linetype === 'DASHED' ? 'DASHED' : 'Continuous',
      plotStyleHandle: h.plotStylePlaceholder,
    })
  }
  pushPairs(out, [
    [0, 'ENDTAB'],
    // STYLE
    [0, 'TABLE'],
    [2, 'STYLE'],
    [5, h.styleTable],
    [330, '0'],
    [100, 'AcDbSymbolTable'],
    [70, 1],
    [0, 'STYLE'],
    [5, h.styleStandard],
    [330, h.styleTable],
    [100, 'AcDbSymbolTableRecord'],
    [100, 'AcDbTextStyleTableRecord'],
    [2, 'Standard'],
    [70, 0],
    [40, 0],
    [41, 1],
    [50, 0],
    [71, 0],
    [42, 200],
    [3, 'simsun.ttf'],
    [4, ''],
    [0, 'ENDTAB'],
    // VIEW
    [0, 'TABLE'],
    [2, 'VIEW'],
    [5, h.viewTable],
    [330, '0'],
    [100, 'AcDbSymbolTable'],
    [70, 0],
    [0, 'ENDTAB'],
    // UCS
    [0, 'TABLE'],
    [2, 'UCS'],
    [5, h.ucsTable],
    [330, '0'],
    [100, 'AcDbSymbolTable'],
    [70, 0],
    [0, 'ENDTAB'],
    // APPID
    [0, 'TABLE'],
    [2, 'APPID'],
    [5, h.appidTable],
    [330, '0'],
    [100, 'AcDbSymbolTable'],
    [70, 1],
    [0, 'APPID'],
    [5, h.appidAcad],
    [330, h.appidTable],
    [100, 'AcDbSymbolTableRecord'],
    [100, 'AcDbRegAppTableRecord'],
    [2, 'ACAD'],
    [70, 0],
    [0, 'ENDTAB'],
    // DIMSTYLE（R2000+ 规定记录句柄使用组码 105）
    [0, 'TABLE'],
    [2, 'DIMSTYLE'],
    [5, h.dimstyleTable],
    [330, '0'],
    [100, 'AcDbSymbolTable'],
    [70, 1],
    [100, 'AcDbDimStyleTable'],
    [71, 1],
    [0, 'DIMSTYLE'],
    [105, h.dimstyleStandard],
    [330, h.dimstyleTable],
    [100, 'AcDbSymbolTableRecord'],
    [100, 'AcDbDimStyleTableRecord'],
    [2, 'Standard'],
    [70, 0],
    [40, 1],
    [41, 2.5],
    [42, 0.625],
    [43, 0.38],
    [44, 0.18],
    [140, 2.5],
    [147, 1],
    [340, h.styleStandard],
    [0, 'ENDTAB'],
    // BLOCK_RECORD
    [0, 'TABLE'],
    [2, 'BLOCK_RECORD'],
    [5, h.blockRecordTable],
    [330, '0'],
    [100, 'AcDbSymbolTable'],
    [70, 2],
    [0, 'BLOCK_RECORD'],
    [5, h.modelBlockRecord],
    [330, h.blockRecordTable],
    [100, 'AcDbSymbolTableRecord'],
    [100, 'AcDbBlockTableRecord'],
    [2, '*Model_Space'],
    [340, h.modelLayout],
    [70, 0],
    [280, 1],
    [281, 0],
    [0, 'BLOCK_RECORD'],
    [5, h.paperBlockRecord],
    [330, h.blockRecordTable],
    [100, 'AcDbSymbolTableRecord'],
    [100, 'AcDbBlockTableRecord'],
    [2, '*Paper_Space'],
    [340, h.paperLayout],
    [70, 0],
    [280, 1],
    [281, 0],
    [0, 'ENDTAB'],
    [0, 'ENDSEC'],
  ])

  // ==================== BLOCKS ====================
  pushPairs(out, [
    [0, 'SECTION'],
    [2, 'BLOCKS'],
  ])
  pushSpaceBlock(out, {
    beginHandle: h.modelBlockBegin,
    endHandle: h.modelBlockEnd,
    owner: h.modelBlockRecord,
    name: '*Model_Space',
  })
  pushSpaceBlock(out, {
    beginHandle: h.paperBlockBegin,
    endHandle: h.paperBlockEnd,
    owner: h.paperBlockRecord,
    name: '*Paper_Space',
    paperSpace: true,
  })
  pushPairs(out, [
    [0, 'ENDSEC'],
    // ==================== ENTITIES ====================
    [0, 'SECTION'],
    [2, 'ENTITIES'],
  ])
  out.push(...entityLines)
  pushPairs(out, [
    [0, 'ENDSEC'],
    // ==================== OBJECTS ====================
    [0, 'SECTION'],
    [2, 'OBJECTS'],
    // 根命名对象字典
    [0, 'DICTIONARY'],
    [5, h.rootDict],
    [330, '0'],
    [100, 'AcDbDictionary'],
    [281, 1],
    [3, 'ACAD_GROUP'],
    [350, h.groupDict],
    [3, 'ACAD_LAYOUT'],
    [350, h.layoutDict],
    [3, 'ACAD_MLEADERSTYLE'],
    [350, h.mleaderStyleDict],
    [3, 'ACAD_MLINESTYLE'],
    [350, h.mlineStyleDict],
    [3, 'ACAD_PLOTSTYLENAME'],
    [350, h.plotStyleDict],
    [3, 'ACAD_TABLESTYLE'],
    [350, h.tableStyleDict],
    // ACAD_GROUP
    [0, 'DICTIONARY'],
    [5, h.groupDict],
    [330, h.rootDict],
    [100, 'AcDbDictionary'],
    [281, 1],
    // ACAD_MLEADERSTYLE / ACAD_MLINESTYLE / ACAD_TABLESTYLE（空标准字典，Y8）
    [0, 'DICTIONARY'],
    [5, h.mleaderStyleDict],
    [330, h.rootDict],
    [100, 'AcDbDictionary'],
    [281, 1],
    [0, 'DICTIONARY'],
    [5, h.mlineStyleDict],
    [330, h.rootDict],
    [100, 'AcDbDictionary'],
    [281, 1],
    [0, 'DICTIONARY'],
    [5, h.tableStyleDict],
    [330, h.rootDict],
    [100, 'AcDbDictionary'],
    [281, 1],
    // ACAD_PLOTSTYLENAME + Normal ACDBPLACEHOLDER（供所有 LAYER.390 合法引用）
    [0, 'ACDBDICTIONARYWDFLT'],
    [5, h.plotStyleDict],
    [330, h.rootDict],
    [100, 'AcDbDictionary'],
    [281, 1],
    [3, 'Normal'],
    [350, h.plotStylePlaceholder],
    [100, 'AcDbDictionaryWithDefault'],
    [340, h.plotStylePlaceholder],
    [0, 'ACDBPLACEHOLDER'],
    [5, h.plotStylePlaceholder],
    [330, h.plotStyleDict],
    // ACAD_LAYOUT
    [0, 'DICTIONARY'],
    [5, h.layoutDict],
    [330, h.rootDict],
    [100, 'AcDbDictionary'],
    [281, 1],
    [3, 'Model'],
    [350, h.modelLayout],
    [3, 'Layout1'],
    [350, h.paperLayout],
  ])
  pushLayoutObject(out, {
    handle: h.modelLayout,
    owner: h.layoutDict,
    name: 'Model',
    tabOrder: 0,
    blockRecordHandle: h.modelBlockRecord,
    minX,
    minY,
    maxX,
    maxY,
  })
  pushLayoutObject(out, {
    handle: h.paperLayout,
    owner: h.layoutDict,
    name: 'Layout1',
    tabOrder: 1,
    blockRecordHandle: h.paperBlockRecord,
    minX: 0,
    minY: 0,
    maxX: 420,
    maxY: 297,
  })
  pushPairs(out, [
    [0, 'ENDSEC'],
    [0, 'EOF'],
  ])
  out.push('')
  return out.join('\r\n')
}
