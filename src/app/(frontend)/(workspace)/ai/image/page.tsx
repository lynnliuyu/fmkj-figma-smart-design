import { EmptyState } from '@/components/empty-state'
import { redirect } from 'next/navigation'
import { Palette, Sparkles } from 'lucide-react'

import { Button } from '@astryxdesign/core/Button'
import { PageHeader, PageShell } from '@/components/page-header'
import { appAuth } from '@/lib/app-auth'
import { pageTitle } from '@/lib/brand'
import { getPluginFlags } from '@/plugins/state'
import { IMAGE_MODELS, imageGenerationConfigured } from '@/plugins/ai-copilot/image-generation'

import { ImageGenerator } from './image-generator'

export const metadata = { title: pageTitle('AI 生图') }

export default async function AiImagePage() {
  const user = await appAuth.getCurrentUser()
  if (!user) redirect('/login?from=/ai/image')
  const flags = await getPluginFlags(user.id)
  if (!flags['ai-copilot']) {
    return (
      <PageShell>
        <PageHeader title="AI 生图" />
        <section className="flex w-full flex-col items-center gap-3 py-10">
          <EmptyState
            icon={<Sparkles className="size-5" />}
            title="「AI 助手」能力已关闭"
            description="AI 生图依赖「AI 助手」能力，请在设置里重新开启。"
            action={
              <Button
                size="sm"
                variant="secondary"
                href="/settings#settings-capabilities"
                label="去设置开启"
              />
            }
          />
        </section>
      </PageShell>
    )
  }
  return (
    <PageShell>
      <PageHeader
        title="AI 生图"
        description="用文字描述生成智能家居场景图、方案配图、材质意向图。"
        actions={
          <Button
            variant="secondary"
            size="sm"
            href="/ai/image/style"
            icon={<Palette />}
            label="户型图风格化"
          />
        }
      />
      <ImageGenerator
        configured={imageGenerationConfigured()}
        models={IMAGE_MODELS.map((m) => ({
          id: m.id,
          name: m.name,
          description: m.description,
          sizes: [...m.sizes],
          cost: m.cost,
        }))}
      />
    </PageShell>
  )
}
