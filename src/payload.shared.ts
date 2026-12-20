import type { Config } from 'payload'
import path from 'path'
import { en as enAdminLanguage } from '@payloadcms/translations/languages/en'
import { zh as zhAdminLanguage } from '@payloadcms/translations/languages/zh'
import { fileURLToPath } from 'url'
import { Admins } from './collections/Admins'
import { AiConversations } from './collections/AiConversations'
import { AiCreditLedger } from './collections/AiCreditLedger'
import { AiMessages } from './collections/AiMessages'
import { Brands } from './collections/Brands'
import { Categories } from './collections/Categories'
import { ClientFeedback } from './collections/ClientFeedback'
import { Contracts } from './collections/Contracts'
import { Media } from './collections/Media'
import { McpApiKeys } from './collections/McpApiKeys'
import { Folders } from './collections/Folders'
import { InstallBids } from './collections/InstallBids'
import { InstallOrders } from './collections/InstallOrders'
import { MpSessions } from './collections/MpSessions'
import { NeedLeads } from './collections/NeedLeads'
import { PricingPlans } from './collections/PricingPlans'
import { PricingVersions } from './collections/PricingVersions'
import { Products } from './collections/Products'
import { ProposalTemplates } from './collections/ProposalTemplates'
import { Scenes } from './collections/Scenes'
import { ServicePartners } from './collections/ServicePartners'
import { Projects } from './collections/Projects'
import { Quotes } from './collections/Quotes'
import { RedemptionCodes } from './collections/RedemptionCodes'
import { ServiceRecords } from './collections/ServiceRecords'
import { SiteAnalyticsEvents } from './collections/SiteAnalyticsEvents'
import { Tags } from './collections/Tags'
import { Users } from './collections/Users'
import { WechatAccounts } from './collections/WechatAccounts'
import { AiSettings } from './globals/AiSettings'
import { CompanySettings } from './globals/CompanySettings'
import { MembershipSettings } from './globals/MembershipSettings'
import { PLUGINS } from './plugins'
import { personalMcpPlugin, protectPersonalMcpEndpoint } from './plugins/personal-mcp'

const filename = fileURLToPath(import.meta.url)
const dirname = path.dirname(filename)

/**
 * Figma 托管版（payload.config.ts）和自建服务器版（payload.selfhost.config.ts）共用的配置。
 * 新增集合、全局配置、插件都加在这里，两边自动保持一致。
 * 数据库、存储、密钥这些和运行环境有关的部分不放在这里。
 */
export const sharedConfig = {
  admin: {
    user: Admins.slug,
    constrainWidth: true,
    components: {
      beforeDashboard: ['@/components/admin/ops-dashboard#AdminOpsDashboard'],
    },
    dashboard: {
      widgets: [],
      defaultLayout: [{ widgetSlug: 'collections', width: 'full' }],
    },
    importMap: {
      baseDir: path.resolve(dirname),
    },
  },
  i18n: {
    fallbackLanguage: 'zh',
    supportedLanguages: { zh: zhAdminLanguage, en: enAdminLanguage },
  },
  collections: [
    Admins,
    Users,
    Projects,
    Quotes,
    Contracts,
    ServiceRecords,
    ClientFeedback,
    Products,
    Scenes,
    ProposalTemplates,
    Brands,
    Categories,
    Media,
    Folders,
    Tags,
    AiConversations,
    AiMessages,
    AiCreditLedger,
    RedemptionCodes,
    WechatAccounts,
    MpSessions,
    McpApiKeys,
    NeedLeads,
    PricingPlans,
    PricingVersions,
    SiteAnalyticsEvents,
    InstallOrders,
    ServicePartners,
    InstallBids,
  ],
  globals: [CompanySettings, AiSettings, MembershipSettings],
  typescript: {
    outputFile: path.resolve(dirname, 'payload-types.ts'),
  },
  localization: {
    locales: [{ code: 'en', label: 'English' }],
    fallback: true,
    defaultLocale: 'en',
  },
  plugins: [
    personalMcpPlugin(),
    protectPersonalMcpEndpoint(),
    // 应用插件的 Payload 扩展（例如 DWG 转户型图），在 src/plugins/index.ts 登记
    ...PLUGINS.flatMap((p) => (p.payload ? [p.payload] : [])),
  ],
} satisfies Partial<Config>
