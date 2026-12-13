import type { Metadata } from 'next'
import Image from 'next/image'
import {
  AppWindow,
  ArrowRight,
  Keyboard,
  Printer,
  RefreshCw,
  Server,
  ShieldCheck,
} from 'lucide-react'

import { DesktopHeroActions, DesktopPlatformCards } from '@/components/download/desktop-downloads'
import { LandingFooter } from '@/components/landing/landing-chrome'
import { LandingNav } from '@/components/landing/landing-nav'
import { Button } from '@astryxdesign/core/Button'
import { Kbd } from '@astryxdesign/core/Kbd'
import { APP_NAME, pageTitle } from '@/lib/brand'

export const metadata: Metadata = {
  title: pageTitle('下载桌面客户端'),
  description: `${APP_NAME} Windows / macOS 桌面客户端：独立窗口、快捷键、打印导出和自动更新，登录一次长期有效。`,
  alternates: { canonical: '/download' },
}

// 官方 Kbd 用 `mod` 表示平台修饰键（macOS 渲染成 ⌘、其它平台渲染成 Ctrl），
// 自动跟随平台，不用自己按系统分支拼按键。
const SHORTCUTS = [
  { keys: 'mod+1', label: '项目' },
  { keys: 'mod+2', label: '产品库' },
  { keys: 'mod+P', label: '打印' },
  { keys: 'mod+N', label: '新窗口' },
]

const FEATURES = [
  {
    icon: AppWindow,
    title: '独立窗口，专注工作',
    text: '记住窗口尺寸与上次打开的页面，支持多窗口并排对照方案。',
  },
  {
    icon: Keyboard,
    title: '全局快捷键',
    text: '快速切换项目与产品库、一键唤起打印（macOS 使用 ⌘）。',
  },
  {
    icon: Printer,
    title: '顺手打印与导出',
    text: '直接调用系统打印；导出 PDF 时自选路径，完成后一键打开目录。',
  },
  {
    icon: RefreshCw,
    title: '自动更新与断网重连',
    text: '后台静默更新版本，网络波动自动重连并恢复当前工作页。',
  },
  {
    icon: ShieldCheck,
    title: '安全隔离',
    text: '仅加载工作台安全域名，公用电脑支持一键退出并清理本地缓存。',
  },
  { icon: Server, title: '支持私有部署', text: '在「帮助 → 服务器设置」配置团队自建服务器地址。' },
]

const INSTALL_STEPS = [
  {
    title: 'Windows',
    steps: [
      '双击安装程序，按提示选择安装位置。',
      '如果出现「Windows 已保护你的电脑」，点「更多信息」→「仍要运行」。',
      '安装完成后，从桌面或开始菜单打开「繁梦空间」。',
    ],
  },
  {
    title: 'macOS',
    steps: [
      '打开下载的 DMG（或解压 ZIP），把「繁梦空间」拖进「应用程序」。',
      '首次打开如提示无法验证开发者：前往「系统设置 → 隐私与安全性」，点「仍要打开」。',
      '之后从启动台或程序坞直接打开即可。',
    ],
  },
  {
    title: '业主免下载看方案',
    steps: [
      '仅设计师与集成商在工作台作业需下载桌面客户端。',
      '客户打开您发送的 /share/... 专属分享链接，手机或电脑浏览器即可直接浏览。',
      '支持查看点位平面图、3D 智控空间漫游、方案报价与在线确认。',
    ],
  },
]

function ArchitecturalHeading({
  index,
  eyebrow,
  id,
  title,
  description,
}: {
  index: string
  eyebrow: string
  id: string
  title: string
  description?: string
}) {
  return (
    <div className="max-w-2xl">
      <div className="inline-flex items-center gap-2 font-mono text-xs tracking-wider text-[#9E3820] uppercase">
        <span>{index}</span>
        <span aria-hidden className="h-px w-4 bg-[#9E3820]/50" />
        <span>{eyebrow}</span>
      </div>
      <h2 id={id} className="mt-3 text-headline font-medium text-[#1D1D1F]">
        {title}
      </h2>
      {description ? (
        <p className="mt-4 text-lead text-balance text-[#57534E]">{description}</p>
      ) : null}
    </div>
  )
}

/** 下载页：暖白建筑图纸美学 · Windows / macOS 桌面客户端与安装指南 */
export default function DownloadPage() {
  return (
    <div
      data-landing
      data-warm-blueprint
      className="min-h-svh overflow-x-clip bg-[#EFEBE2] text-[#1D1D1F]"
    >
      <LandingNav tone="warm-blueprint" className="desktop-drag-region desktop-download-header" />
      <main>
        <section
          aria-labelledby="download-title"
          className="border-b border-[#1D1D1F]/12 bg-[linear-gradient(to_right,rgba(29,29,31,0.035)_1px,transparent_1px),linear-gradient(to_bottom,rgba(29,29,31,0.035)_1px,transparent_1px)] bg-[size:32px_32px]"
        >
          <div className="mx-auto grid max-w-6xl items-center gap-12 px-4 pt-16 pb-16 sm:px-6 sm:pt-24 sm:pb-24 lg:grid-cols-2 lg:gap-14 lg:px-8">
            <div>
              <div className="inline-flex items-center gap-2 rounded-full border border-[#1D1D1F]/14 bg-[#FAF8F4] px-3 py-1 font-mono text-[11px] tracking-wider text-[#57534E] uppercase">
                <span aria-hidden className="size-1.5 rounded-full bg-[#9E3820]" />
                DESKTOP WORKBENCH · WIN / MAC
              </div>
              <h1 id="download-title" className="mt-5 text-display font-semibold text-[#1D1D1F]">
                {/* 按词组换行，避免窄屏断在「装 / 进」中间 */}
                <span className="inline-block">把{APP_NAME}</span>
                <span className="inline-block">装进你的电脑</span>
              </h1>
              <p className="mt-6 max-w-2xl text-lead text-balance text-[#57534E]">
                独立窗口打开工作台，点位设计、3D
                智控空间、报价与合同一气呵成。登录一次长期有效，新版本自动送达。
              </p>
              <DesktopHeroActions />
            </div>

            <div aria-hidden className="relative mx-auto w-full max-w-lg">
              <div className="overflow-hidden rounded-2xl border border-[#1D1D1F]/16 bg-[#FAF8F4] shadow-window">
                <div className="flex items-center justify-between border-b border-[#1D1D1F]/12 bg-[#EFEBE2]/85 px-4 py-3">
                  <div className="flex items-center gap-2">
                    <span className="size-2.5 rounded-full bg-[#9E3820]/75" />
                    <span className="size-2.5 rounded-full bg-[#1D1D1F]/22" />
                    <span className="size-2.5 rounded-full bg-[#1D1D1F]/22" />
                    <span className="ml-2 text-xs font-medium text-[#57534E]">{APP_NAME}</span>
                  </div>
                  <span className="font-mono text-[10px] tracking-wider text-[#57534E]">
                    WORKBENCH · 1440×900
                  </span>
                </div>
                <div className="grid grid-cols-4">
                  <div className="col-span-1 space-y-3 border-r border-[#1D1D1F]/12 bg-[#EFEBE2]/45 p-4">
                    <div className="h-2 w-3/4 rounded-full bg-[#B8452A]" />
                    <div className="h-2 w-2/3 rounded-full bg-[#1D1D1F]/15" />
                    <div className="h-2 w-1/2 rounded-full bg-[#1D1D1F]/15" />
                    <div className="h-2 w-2/3 rounded-full bg-[#1D1D1F]/15" />
                  </div>
                  <div className="col-span-3 flex flex-col items-center gap-5 bg-[linear-gradient(to_right,rgba(29,29,31,0.04)_1px,transparent_1px),linear-gradient(to_bottom,rgba(29,29,31,0.04)_1px,transparent_1px)] bg-[size:20px_20px] p-8">
                    <Image
                      src="/brand/fmkj-app-icon-512.png"
                      alt=""
                      width={512}
                      height={512}
                      unoptimized
                      className="size-28 drop-shadow-md"
                    />
                    <div className="grid w-full grid-cols-3 gap-2">
                      <div className="h-12 rounded-lg border border-[#1D1D1F]/10 bg-[#EFEBE2]/80" />
                      <div className="h-12 rounded-lg border border-[#1D1D1F]/10 bg-[#EFEBE2]/80" />
                      <div className="h-12 rounded-lg border border-[#B8452A]/35 bg-[#B8452A]/10" />
                    </div>
                    <div className="h-2 w-2/3 rounded-full bg-[#1D1D1F]/12" />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section
          id="platforms"
          aria-labelledby="platforms-title"
          className="scroll-mt-20 py-16 sm:py-24"
        >
          <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
            <ArchitecturalHeading
              index="01"
              eyebrow="选择你的平台"
              id="platforms-title"
              title="一个账号，所有电脑通用"
              description="一个账号，多台电脑的桌面客户端与手机小程序项目数据实时同步。"
            />
            <DesktopPlatformCards />
          </div>
        </section>

        <section
          aria-labelledby="features-title"
          className="border-t border-[#1D1D1F]/10 py-16 sm:py-24"
        >
          <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
            <ArchitecturalHeading
              index="02"
              eyebrow="为桌面而生"
              id="features-title"
              title="比浏览器更顺手的工作台"
            />
            <div className="mt-12 grid gap-px overflow-hidden rounded-2xl border border-[#1D1D1F]/14 bg-[#1D1D1F]/14 sm:grid-cols-2 lg:grid-cols-3">
              {FEATURES.map((feature) => (
                <div key={feature.title} className="bg-[#FAF8F4] p-6 sm:p-8">
                  <feature.icon aria-hidden className="size-5 text-[#9E3820]" />
                  <h3 className="mt-6 font-medium text-[#1D1D1F]">{feature.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-[#57534E]">{feature.text}</p>
                  {feature.icon === Keyboard ? (
                    <ul className="mt-4 grid grid-cols-2 gap-2 text-xs text-[#57534E]">
                      {SHORTCUTS.map((shortcut) => (
                        <li key={shortcut.label} className="flex items-center gap-2">
                          <Kbd keys={shortcut.keys} />
                          {shortcut.label}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              ))}
            </div>
          </div>
        </section>

        <section
          aria-labelledby="install-title"
          className="border-t border-[#1D1D1F]/10 py-16 sm:py-24"
        >
          <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
            <ArchitecturalHeading
              index="03"
              eyebrow="安装说明"
              id="install-title"
              title="三步装好，马上开工"
              description="客户端暂未购买代码签名证书，首次安装可能提示风险，按下面步骤确认即可。"
            />
            <div className="mt-12 grid gap-4 md:grid-cols-3">
              {INSTALL_STEPS.map((group) => (
                <div
                  key={group.title}
                  className="rounded-2xl border border-[#1D1D1F]/14 bg-[#FAF8F4] p-6"
                >
                  <h3 className="font-medium text-[#1D1D1F]">{group.title}</h3>
                  <ol className="mt-4 space-y-3 text-sm text-[#57534E]">
                    {group.steps.map((step, index) => (
                      <li key={step} className="flex gap-3">
                        <span className="flex size-5 shrink-0 items-center justify-center rounded-full border border-[#9E3820]/30 bg-[#9E3820]/10 font-mono text-xs font-medium text-[#9E3820] tabular-nums">
                          {index + 1}
                        </span>
                        <span>{step}</span>
                      </li>
                    ))}
                  </ol>
                </div>
              ))}
            </div>
            <div className="mt-12 flex flex-wrap items-center justify-center gap-3">
              <Button
                size="lg"
                className="h-11 rounded-full bg-[#1D1D1F] px-6 text-base text-[#EFEBE2] hover:bg-[#9E3820] hover:text-[#FAF8F4]"
                href="#platforms"
                icon={<ArrowRight />}
                label="选择系统立即下载"
              />
              <Button
                size="lg"
                variant="secondary"
                className="h-11 rounded-full border border-[#1D1D1F]/18 bg-[#FAF8F4] px-6 text-base text-[#1D1D1F] hover:bg-[#E5E0D5]"
                href="/"
                label="体验首页 3D 展厅"
              />
              <Button
                size="lg"
                variant="ghost"
                className="h-11 rounded-full px-6 text-base text-[#1D1D1F] hover:bg-[#1D1D1F]/6"
                href="/express"
                label="网页创建项目"
              />
            </div>
          </div>
        </section>

        <section
          id="wechat-contact"
          aria-labelledby="contact-title"
          className="border-t border-[#1D1D1F]/10 py-16 sm:py-24"
        >
          <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
            <ArchitecturalHeading
              index="04"
              eyebrow="微信扫码咨询"
              id="contact-title"
              title="微信联系 · 智能玩家-L宇"
              description="安装协助、HomeAssistant 局域网接入、私有化部署或商务合作，欢迎扫码添加微信直接沟通。"
            />
            <div
              data-slot="download-wechat-card"
              className="mt-10 flex flex-col items-start gap-8 rounded-2xl border border-[#1D1D1F]/14 bg-[#FAF8F4] p-6 sm:flex-row sm:items-center sm:p-8"
            >
              <div className="shrink-0 overflow-hidden rounded-2xl border border-[#1D1D1F]/14 bg-white p-3 shadow-xs">
                <Image
                  src="/brand/wechat-contact-qr.jpg"
                  alt="微信扫码咨询 · 智能玩家-L宇"
                  width={888}
                  height={1131}
                  unoptimized
                  className="h-auto w-44 rounded-lg object-contain sm:w-48"
                />
              </div>
              <div className="min-w-0 flex-1 space-y-4">
                <div className="inline-flex items-center gap-2 rounded-full border border-[#9E3820]/30 bg-[#9E3820]/8 px-3 py-1 font-mono text-[11px] tracking-wider text-[#9E3820] uppercase">
                  <span aria-hidden className="size-1.5 rounded-full bg-[#9E3820]" />
                  WECHAT · 智能玩家-L宇
                </div>
                <h3 className="text-xl font-semibold text-[#1D1D1F]">
                  微信扫码咨询 · 智能玩家-L宇
                </h3>
                <ul className="space-y-2.5 text-sm text-[#57534E]">
                  <li className="flex items-start gap-2.5">
                    <span
                      aria-hidden
                      className="mt-2 size-1.5 shrink-0 rounded-full bg-[#9E3820]"
                    />
                    <span>Windows / macOS 安装引导、签名确认与自动更新技术支持。</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span
                      aria-hidden
                      className="mt-2 size-1.5 shrink-0 rounded-full bg-[#9E3820]"
                    />
                    <span>点位图设计、3D 智控空间展示与 HomeAssistant 本地直连答疑。</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <span
                      aria-hidden
                      className="mt-2 size-1.5 shrink-0 rounded-full bg-[#9E3820]"
                    />
                    <span>集成商团队私有化部署、品牌定制与渠道合作交流。</span>
                  </li>
                </ul>
                <p className="text-xs text-[#57534E]">打开微信扫一扫，即可添加「智能玩家-L宇」</p>
              </div>
            </div>
          </div>
        </section>
      </main>
      <LandingFooter tone="warm-blueprint" />
    </div>
  )
}
