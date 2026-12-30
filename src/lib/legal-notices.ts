/**
 * 全站与桌面工作台共用的开源、字体与第三方素材署名常量。
 *
 * 注意：仅放面向公众与软件使用者的合规声明，不包含仓库内部运营备忘。
 */

export const NOTICE_PATH = '/NOTICE'

export const HARMONYOS_FONT_NOTICE = {
  shortAttribution: '本产品使用华为鸿蒙黑体 HarmonyOS Sans 字体',
  fontFamily: 'HarmonyOS Sans SC',
  version: 'Version 2.400（Regular 400 / Medium 500 / Bold 700，保留 90 个被引用的 .woff2 分片）',
  copyright: 'Copyright © 2021-2025 Huawei Device Co., Ltd. All Rights Reserved.',
  licenseName: 'HarmonyOS Sans Fonts License Agreement',
  officialDocUrl:
    'https://developer.huawei.com/consumer/cn/doc/design-guides/font-0000001828772001',
  localLicensePath: '/fonts/harmonyos-sans-sc/LICENSE.txt',
  licenseTextStatus:
    '华为官方协议一手原文待补：官网发布页及原包直链返回 HTTP 403 访问拦截，未做绕过，当前目录内 LICENSE.txt 已明确标注「原文待补」及待法务/负责人确认事项，不以改写版冒充官方原文。',
  sliceSource:
    '本站点自托管的 90 个 .woff2 分片直接取自第三方 npm 包 harmonyos-sans-sc-webfont-splitted@1.1.0（上游仓库 SunsetMkt/HarmonyOS_Sans_SC_Webfont_Splitted，由 cn-font-split@6.0.3 预切分，已裁剪移除 156 个未被 CSS 引用的分片；保留的 90 个文件与该包 dist/ 对应文件逐字节 SHA-256 一致），并非本项目从华为官方原包自行切分。',
  unlicenseClarification:
    '第三方 npm 包 harmonyos-sans-sc-webfont-splitted@1.1.0 声明的 Unlicense 仅适用于其仓库作者自编的构建/打包脚本代码，不能为华为字体软件本身重新授权，亦不使 HarmonyOS Sans 字体进入公有领域；字体本身的版权与许可始终归属 Huawei Device Co., Ltd.。',
  pendingLegalItems: [
    '请项目负责人或法务通过正常官方渠道获取华为官方原包中的《HarmonyOS Sans Fonts License Agreement》一手原文，并替换 public/fonts/harmonyos-sans-sc/LICENSE.txt 中的待补章节。',
    '请法务对照官方协议一手原文，确认 unicode-range 子集化、woff2 格式转换及静态目录 /fonts/harmonyos-sans-sc/*.woff2 托管分发是否符合协议全部条款。',
  ],
} as const

export const THIRD_PARTY_SOFTWARE = [
  { name: 'Next.js', license: 'MIT', holder: 'Vercel, Inc.' },
  { name: 'Payload CMS', license: 'MIT', holder: 'Payload CMS, Inc.' },
  { name: 'React', license: 'MIT', holder: 'Meta Platforms, Inc.' },
  { name: 'Tailwind CSS', license: 'MIT', holder: 'Tailwind Labs, Inc.' },
  {
    name: '@astryxdesign/*',
    license: 'MIT',
    holder: 'Meta Platforms, Inc. and affiliates（部分界面保留原始版权声明）',
  },
] as const

export const THIRD_PARTY_ASSETS = [
  {
    title: '品牌标识（public/brands/）',
    detail:
      '各家智能家居厂商（Apple、Aqara、Dahua、H3C、Somfy、鹿客等）的商标与标识仅用于识别兼容产品，商标权归各自权利人所有。',
  },
  {
    title: '点位符号（public/point-symbols/）',
    detail: '标准弱电图例样式，按公开的电气制图惯例绘制。',
  },
] as const
