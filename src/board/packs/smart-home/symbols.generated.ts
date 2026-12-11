/**
 * 由 scripts/build-board-symbols.mjs 生成，已按紧凑规格表编码（运行时导出对象与原表完全等价）。
 * 素材：fmkj-board-system 仓库（原图优化，内部使用；对外交付前确认授权）。
 */

export const SYMBOL_ASSET_VERSION = 2
export const SYMBOL_ASSET_PAD = 0.1

const parseAssets = (spec: string): Record<string, { gw: number; gh: number }> =>
  Object.fromEntries(
    spec
      .trim()
      .split(/\s+/)
      .map((item) => {
        const [k, dims] = item.split(':')
        if (!dims) return [k, { gw: 1, gh: 1 }]
        const [gw, gh] = dims.split(',').map(Number)
        return [k, { gw, gh }]
      }),
  )

/** 主体尺寸（长边 = 1）：渲染时按主体长边换算，留白 / 光晕在外 */
export const SYMBOL_ASSETS: Record<string, { gw: number; gh: number }> = parseAssets(`
  switch:0.7062,1 socket:1,0.5985 socket-double:1,0.6564 socket-usb:1,0.3163
  downlight:1,0.9688 spotlight:0.8367,1 track-light:1,0.0415 ceiling-light:1,0.9899
  pendant-light:1,0.9894 wall-light:1,0.5119 panel-light:1,0.6735 light-strip:1,0.3492
  other-light:1,0.042 touch-panel:1,0.7262 motion-sensor smoke-sensor water-sensor temp-sensor
  lock:0.9945,1 doorbell:1,0.9945 camera curtain:0.9945,1 hub speaker:1,0.9945 router:1,0.75
  mesh data contact-sensor ac-wall:1,0.9537 other:0.9074,1
  lt-recessed-mount-ceiling-downlight-20cm-8:1,0.9811 lt-recessed-mount-ceiling-downlight-20cm-8-2
  lt-surface-mount-ceiling-downlight-20cm-8:0.9877,1 lt-surface-mount-ceiling-downlight-20cm-8-2
  lt-recessed-mount-directional-light-20cm-8:0.8265,1 lt-recessed-mount-directional-light-20cm-8-2:0.7595,1
  lt-surface-mount-directional-light-20cm-8:0.8393,1 lt-surface-mount-directional-light-20cm-8-2:0.8387,1
  lt-track-light-100cm-40:1,0.0415 lt-track-light-150cm-59:1,0.0279 lt-track-light-200cm-79:1,0.0226
  lt-track-light-250cm-98:1,0.0158 lt-track-light-300cm-118:1,0.0158 lt-track-light-350cm-138:1,0.0136
  lt-track-light:0.3095,1 lt-recessed-magnetic-track-light-200cm-79:1,0.0294
  lt-recessed-magnetic-track-light-300cm-118:1,0.0181 lt-recessed-magnetic-track-light-400cm-157:1,0.0136
  lt-magnetic-spot-light-30cm-12:1,0.1205 lt-magnetic-spot-light-60cm-24:1,0.0552
  lt-magnetic-spot-light-90cm-35:1,0.037 lt-magnetic-spot-light-120cm-47:1,0.0279
  lt-linear-pendant-light-81cm-32:1,0.0816 lt-linear-pendant-light-102cm-40:1,0.0658
  lt-linear-pendant-light-122cm-48:1,0.055 lt-linear-pendant-light-142cm-56:1,0.0469
  lt-linear-pendant-light-183cm-72:1,0.0366 lt-t5-light-30cm-12:1,0.1757
  lt-t5-light-60cm-24:1,0.0897 lt-t5-light-90cm-36:1,0.0558 lt-t5-light-120cm-48:1,0.042
  lt-led-light:1,0.3492 lt-pendant-light-76cm-30:1,0.9946 lt-chandelier-254cm-100:1,0.9977
  lt-multi-pendant-light-59x13cm-23x5:1,0.2214 lt-multi-pendant-light-59x13cm-23x5-2:1,0.2214
  lt-multi-pendant-light-89x13cm-35x5:1,0.1549 lt-multi-pendant-light-89x13cm-35x5-2:1,0.1596
  lt-multi-pendant-light-137x25cm-54x10:1,0.1871 lt-multi-pendant-light-31cm-12
  lt-multi-pendant-light-50cm-20:1,0.9545 lt-multi-pendant-light-66cm-26:1,0.9739
  lt-multi-pendant-light-80cm-32 lt-surface-mount-ceiling-light-51cm-20:0.9918,1
  lt-surface-mount-ceiling-light-81cm-32 lt-surface-mount-ceiling-light-61x41cm-24x16:1,0.6735
  lt-surface-mount-ceiling-light-71x51cm-28x20:1,0.7193 lt-surface-mount-ceiling-light-81x61cm-32x24:1,0.7526
  lt-surface-mount-ceiling-light-91x61cm-36x24:1,0.6697 lt-surface-mount-ceiling-light-111x71cm-44x28:1,0.6415
  lt-surface-mount-ceiling-light-122x31cm-48x12:1,0.28 lt-surface-mount-ceiling-light-122x41cm-48x16:1,0.3402
  lt-surface-mount-ceiling-light-122x61cm-48x24:1,0.5034 lt-surface-mount-ceiling-light-122x81cm-48x32:1,0.6667
  lt-wall-light-70x35cm-28x14:1,0.5118 lt-wall-light-30cm-12:0.8409,1 lt-wall-light-25x55cm-10x22:0.4737,1
  lt-vanity-light-13x19cm-5x8:0.6829,1 lt-vanity-light-30x19cm-12x8:1,0.6265
  lt-vanity-light-51x19cm-20x8:1,0.3821 lt-vanity-light-71x19cm-28x8:1,0.2749
  lt-vanity-light-76x19cm-30x8:1,0.2582 lt-picture-light-40x16cm-16x6:1,0.4184
  lt-picture-light-50x16cm-20x6:1,0.3361 lt-picture-light-60x16cm-24x6:1,0.2828
  lt-picture-light-70x16cm-28x6:1,0.244 lt-picture-light-90x16cm-36x6:1,0.1907
  lt-swing-arm-wall-light-20x500cm-8x20:0.4386,1 lt-swing-arm-wall-light-25x600cm-10x24:0.4493,1
  lt-recessed-wall-light-12cm-5:1,0.8588 lt-recessed-wall-light-16cm-6:1,0.6429
  lt-floor-lamp-42cmdi-17di lt-floor-arc-lamp-192x48cm-76x19:1,0.2579
  switch-1 switch-2:1,0.9952 switch-3 switch-4
`)

export type LightingFamilyDef = {
  id: string
  name: string
  group: string
  deviceType: string
  linear: boolean
  variants: { id: string; art: string; sizeCm: [number, number | null] | null }[]
}

const parseSizeCm = (raw: string): [number, number | null] | null => {
  const rect = /^(\d+)x(\d+)/.exec(raw)
  if (rect) return [Number(rect[1]), Number(rect[2])]
  const single = /^(\d+)cm/.exec(raw)
  return single ? [Number(single[1]), null] : null
}

const LADDER = '5cm-2 8cm-3 10cm-4 13cm-5 15cm-6 18cm-7 20cm-8'

/** 格式：id|name|group|deviceType|prefix|variants|flags(L=linear, *art=sharedArt) */
const parseFamilies = (table: string): LightingFamilyDef[] =>
  table
    .trim()
    .split('\n')
    .map((line) => {
      const [id, name, group, deviceType, prefix, specRaw, flags = ''] = line.trim().split('|')
      const spec =
        specRaw === 'LADDER'
          ? LADDER
          : specRaw === 'LADDER2'
            ? LADDER.split(' ')
                .map((t) => `${t}-2`)
                .join(' ')
            : specRaw
      const linear = flags.includes('L')
      const sharedTail = /\*([^\s]+)/.exec(flags)?.[1]
      const shared = sharedTail ? `${prefix}${sharedTail}` : undefined
      return {
        id,
        name,
        group,
        deviceType,
        linear,
        variants: spec.split(' ').map((token) => {
          const [head, artTail] = token.split('@')
          const [tail, sizeOverride] = head.split('=')
          const vid = `${prefix}${tail}`
          return {
            id: vid,
            art: artTail ? `${prefix}${artTail}` : (shared ?? vid),
            sizeCm: parseSizeCm(sizeOverride ?? tail),
          }
        }),
      }
    })

export const LIGHTING_FAMILIES: LightingFamilyDef[] = parseFamilies(`
  downlight-recessed|嵌入式筒灯|筒灯|downlight|lt-recessed-mount-ceiling-downlight-|LADDER|*20cm-8
  downlight-recessed-square|嵌入式方筒灯|筒灯|downlight|lt-recessed-mount-ceiling-downlight-|LADDER2|*20cm-8-2
  downlight-surface|明装筒灯|筒灯|downlight|lt-surface-mount-ceiling-downlight-|LADDER|*20cm-8
  downlight-surface-square|明装方筒灯|筒灯|downlight|lt-surface-mount-ceiling-downlight-|LADDER2|*20cm-8-2
  spot-recessed|嵌入式射灯|射灯|spotlight|lt-recessed-mount-directional-light-|LADDER|*20cm-8
  spot-recessed-square|嵌入式方射灯|射灯|spotlight|lt-recessed-mount-directional-light-|LADDER2|*20cm-8-2
  spot-surface|明装射灯|射灯|spotlight|lt-surface-mount-directional-light-|LADDER|*20cm-8
  spot-surface-square|明装方射灯|射灯|spotlight|lt-surface-mount-directional-light-|LADDER2|*20cm-8-2
  track|轨道灯|轨道 · 磁吸|track-light|lt-track-light-|100cm-40 150cm-59 200cm-79 250cm-98 300cm-118 350cm-138|L
  track-head|轨道射灯头|轨道 · 磁吸|track-light|lt-track-|light
  magnetic-track|嵌入式磁吸轨道|轨道 · 磁吸|track-light|lt-recessed-magnetic-track-light-|200cm-79 300cm-118 400cm-157|L
  magnetic-light|磁吸灯|轨道 · 磁吸|track-light|lt-magnetic-spot-light-|30cm-12 60cm-24 90cm-35 120cm-47|L
  linear-pendant|线性吊灯|线性 · 灯带|pendant-light|lt-linear-pendant-light-|81cm-32 102cm-40 122cm-48 142cm-56 163cm-64@183cm-72 183cm-72|L
  t5|T5 灯管|线性 · 灯带|other-light|lt-t5-light-|30cm-12 60cm-24 90cm-36 120cm-48|L
  led-strip|LED 灯带|线性 · 灯带|light-strip|lt-led-|light
  pendant|吊灯|吊灯|pendant-light|lt-pendant-light-|13cm-5 25cm-10 38cm-15 51cm-20 64cm-25 76cm-30|*76cm-30
  chandelier|枝形吊灯|吊灯|pendant-light|lt-chandelier-|102cm-40 152cm-60 203cm-80 254cm-100|*254cm-100
  multi-pendant-linear|多头吊灯（排）|吊灯|pendant-light|lt-multi-pendant-light-|59x13cm-23x5 59x13cm-23x5-2 89x13cm-35x5 89x13cm-35x5-2 137x25cm-54x10
  multi-pendant-round|多头吊灯（圆）|吊灯|pendant-light|lt-multi-pendant-light-|31cm-12 50cm-20 66cm-26 80cm-32
  ceiling-round|圆形吸顶灯|吸顶 · 面板|ceiling-light|lt-surface-mount-ceiling-light-|23cm-9 25cm-10 28cm-11 30cm-12 33cm-13 36cm-14 38cm-15 41cm-16 43cm-17 46cm-18 48cm-19 51cm-20|*51cm-20
  ceiling-square|方形吸顶灯|吸顶 · 面板|ceiling-light|lt-surface-mount-ceiling-light-|30cm-12-2 41cm-16-2 51cm-20-2 61cm-24 71cm-28 81cm-32|*81cm-32
  ceiling-panel|矩形面板灯|吸顶 · 面板|panel-light|lt-surface-mount-ceiling-light-|61x41cm-24x16 71x51cm-28x20 81x61cm-32x24 91x61cm-36x24 111x71cm-44x28 122x31cm-48x12 122x41cm-48x16 122x61cm-48x24 122x81cm-48x32
  wall-half|半圆壁灯|壁灯|wall-light|lt-wall-light-|20x10cm-8x4 30x15cm-12x6 40x20cm-16x8 50x25cm-20x10 70x35cm-28x14 80x30cm-24x12|*70x35cm-28x14
  wall-round|圆罩壁灯|壁灯|wall-light|lt-wall-light-|20cm-8 25cm-10 30cm-12|*30cm-12
  wall-slim|细杆壁灯|壁灯|wall-light|lt-wall-light-|13x28cm-5x11 15x33cm-6x13 20x44cm-8x17 25x55cm-10x22|*25x55cm-10x22
  vanity|镜前灯|壁灯|wall-light|lt-vanity-light-|13x19cm-5x8 30x19cm-12x8 51x19cm-20x8 71x19cm-28x8 76x19cm-30x8
  picture|画灯|壁灯|wall-light|lt-picture-light-|40x16cm-16x6 50x16cm-20x6 60x16cm-24x6 70x16cm-28x6 80x16cm-32x6@90x16cm-36x6 90x16cm-36x6
  swing-arm|摇臂壁灯|壁灯|wall-light|lt-swing-arm-wall-light-|20x500cm-8x20=20x51 25x600cm-10x24=25x61
  recessed-wall|嵌入式壁灯|壁灯|wall-light|lt-recessed-wall-light-|12cm-5 16cm-6
  floor-lamp|落地灯|落地灯|other-light|lt-floor-lamp-42cmdi-|17di=42x42
  floor-arc-lamp|弧形落地灯|落地灯|other-light|lt-floor-arc-lamp-192x48cm-|76x19=192x48
`)
