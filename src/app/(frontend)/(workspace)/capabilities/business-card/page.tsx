import type { Metadata } from 'next'
import { ArrowLeft } from 'lucide-react'

import { Button } from '@astryxdesign/core/Button'
import { WORKBENCH_PAGE_CLASS } from '@/components/page-header'
import { appAuth } from '@/lib/app-auth'
import { pageTitle } from '@/lib/brand'
import { cardInfoFromCompany } from '@/lib/business-card'
import { getCompanyInfo } from '@/lib/cached-data'
import { siteUrl } from '@/lib/site-url'
import { redirectToLogin } from '@/lib/login-redirect'

import { CardStudio } from './card-studio'

export const metadata: Metadata = { title: pageTitle('名片工作室') }

/**
 * 名片（插件）：全站入口，和具体项目无关 —— 名片上放的是公司抬头、自己的电话和微信。
 * 公司名与二维码从「设置 → 公司资料」读，成员可在浏览器编辑卡面、替换素材并导出。
 * 单次读取 getCompanyInfo 同时完成能力开关判断与名片默认抬头组装，避免串行重复查询。
 */
export default async function BusinessCardPage() {
  const user = await appAuth.getCurrentUser()
  if (!user) return redirectToLogin()

  const company = await getCompanyInfo(user.id)
  if (company.disabledPlugins.includes('business-card')) {
    return (
      <section className={WORKBENCH_PAGE_CLASS}>
        <Button
          variant="ghost"
          size="sm"
          className="-ml-2 w-fit text-muted-foreground"
          href="/capabilities/tools"
          icon={<ArrowLeft />}
          label="返回实用小工具"
        />
        <h1 className="font-heading text-xl font-semibold">名片</h1>
        <p className="text-sm text-muted-foreground">
          「名片」能力已在「设置 → 能力开关」里关闭。重新启用后即可导出名片。
        </p>
      </section>
    )
  }

  return (
    <CardStudio
      defaultInfo={cardInfoFromCompany(company, siteUrl())}
      defaultName={user.name ?? user.email ?? ''}
    />
  )
}
