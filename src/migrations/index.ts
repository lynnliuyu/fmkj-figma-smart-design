import * as migration_20261029_075429_initial from './20261029_075429_initial'
import * as migration_20261030_115036_dual_sync from './20261030_115036_dual_sync'
import * as migration_20261030_173534_mp_sync from './20261030_173534_mp_sync'
import * as migration_20261031_061256_latest_feature_sync from './20261031_061256_latest_feature_sync'
import * as migration_20261031_065532_ai_admin_sync from './20261031_065532_ai_admin_sync'
import * as migration_20261031_114930_personal_profile_demo from './20261031_114930_personal_profile_demo'
import * as migration_20261031_161835_membership_codes from './20261031_161835_membership_codes'
import * as migration_20261101_172228_ai_settings_sync from './20261101_172228_ai_settings_sync'
import * as migration_20261102_081320_scenes_templates_delivery_sync from './20261102_081320_scenes_templates_delivery_sync'
import * as migration_20261102_140755_model_pricing from './20261102_140755_model_pricing'
import * as migration_20261103_120000_templates_meta_and_ai_min_tier from './20261103_120000_templates_meta_and_ai_min_tier'
import * as migration_20261104_032108_after_sales_feedback_costs from './20261104_032108_after_sales_feedback_costs'
import * as migration_20261108_012324_20261108_remove_membership_tiers from './20261108_012324_20261108_remove_membership_tiers'
import * as migration_20261109_101917_display_profile from './20261109_101917_display_profile'
import * as migration_20261115_094654_ai_member_channels from './20261115_094654_ai_member_channels'
import * as migration_20261117_154448_product_short_name from './20261117_154448_product_short_name'
import * as migration_20261119_091436_add_product_market_price from './20261119_091436_add_product_market_price'
import * as migration_20261119_115643_add_need_leads_pricing from './20261119_115643_add_need_leads_pricing'
import * as migration_20261119_120615_add_product_market_price_for_need from './20261119_120615_add_product_market_price_for_need'
import * as migration_20261130_171204_add_project_need_summary from './20261130_171204_add_project_need_summary'
import * as migration_20261202_121844_add_mcp_api_keys from './20261202_121844_add_mcp_api_keys'

import * as restoreAuthLimits from './20261204_020000_restore_auth_limits'
import * as migration_20261205_120000_add_product_jd_fields from './20261205_120000_add_product_jd_fields'
import * as migration_20261206_120000_add_project_twin3d from './20261206_120000_add_project_twin3d'
import * as migration_20261207_120000_add_product_jd_union_fields from './20261207_120000_add_product_jd_union_fields'
import * as migration_20261209_160000_add_product_tb_fields from './20261209_160000_add_product_tb_fields'
import * as villaDeviceRoomOptions from './20261211_120000_add_villa_device_room_options'
import * as siteAnalyticsEvents from './20261212_180000_add_site_analytics_events'
import * as quotePricePendingAndProjectShareIndex from './20261213_103000_quote_price_pending_and_project_share_index'
import * as seedMissingReferenceProducts from './20261213_235000_seed_missing_reference_products'
import * as addInstallMarketplace from './20261221_003000_add_install_marketplace'
import * as addProjectHaSyncConfig from './20270102_140000_add_project_ha_sync_config'

export const migrations = [
  {
    up: migration_20261029_075429_initial.up,
    down: migration_20261029_075429_initial.down,
    name: '20261029_075429_initial',
  },
  {
    up: migration_20261030_115036_dual_sync.up,
    down: migration_20261030_115036_dual_sync.down,
    name: '20261030_115036_dual_sync',
  },
  {
    up: migration_20261030_173534_mp_sync.up,
    down: migration_20261030_173534_mp_sync.down,
    name: '20261030_173534_mp_sync',
  },
  {
    up: migration_20261031_061256_latest_feature_sync.up,
    down: migration_20261031_061256_latest_feature_sync.down,
    name: '20261031_061256_latest_feature_sync',
  },
  {
    up: migration_20261031_065532_ai_admin_sync.up,
    down: migration_20261031_065532_ai_admin_sync.down,
    name: '20261031_065532_ai_admin_sync',
  },
  {
    up: migration_20261031_114930_personal_profile_demo.up,
    down: migration_20261031_114930_personal_profile_demo.down,
    name: '20261031_114930_personal_profile_demo',
  },
  {
    up: migration_20261031_161835_membership_codes.up,
    down: migration_20261031_161835_membership_codes.down,
    name: '20261031_161835_membership_codes',
  },
  {
    up: migration_20261101_172228_ai_settings_sync.up,
    down: migration_20261101_172228_ai_settings_sync.down,
    name: '20261101_172228_ai_settings_sync',
  },
  {
    up: migration_20261102_081320_scenes_templates_delivery_sync.up,
    down: migration_20261102_081320_scenes_templates_delivery_sync.down,
    name: '20261102_081320_scenes_templates_delivery_sync',
  },
  {
    up: migration_20261102_140755_model_pricing.up,
    down: migration_20261102_140755_model_pricing.down,
    name: '20261102_140755_model_pricing',
  },
  {
    up: migration_20261103_120000_templates_meta_and_ai_min_tier.up,
    down: migration_20261103_120000_templates_meta_and_ai_min_tier.down,
    name: '20261103_120000_templates_meta_and_ai_min_tier',
  },
  {
    up: migration_20261104_032108_after_sales_feedback_costs.up,
    down: migration_20261104_032108_after_sales_feedback_costs.down,
    name: '20261104_032108_after_sales_feedback_costs',
  },
  {
    up: migration_20261108_012324_20261108_remove_membership_tiers.up,
    down: migration_20261108_012324_20261108_remove_membership_tiers.down,
    name: '20261108_012324_20261108_remove_membership_tiers',
  },
  {
    up: migration_20261109_101917_display_profile.up,
    down: migration_20261109_101917_display_profile.down,
    name: '20261109_101917_display_profile',
  },
  {
    up: migration_20261115_094654_ai_member_channels.up,
    down: migration_20261115_094654_ai_member_channels.down,
    name: '20261115_094654_ai_member_channels',
  },
  {
    up: migration_20261117_154448_product_short_name.up,
    down: migration_20261117_154448_product_short_name.down,
    name: '20261117_154448_product_short_name',
  },
  {
    up: migration_20261119_091436_add_product_market_price.up,
    down: migration_20261119_091436_add_product_market_price.down,
    name: '20261119_091436_add_product_market_price',
  },
  {
    up: migration_20261119_115643_add_need_leads_pricing.up,
    down: migration_20261119_115643_add_need_leads_pricing.down,
    name: '20261119_115643_add_need_leads_pricing',
  },
  {
    up: migration_20261119_120615_add_product_market_price_for_need.up,
    down: migration_20261119_120615_add_product_market_price_for_need.down,
    name: '20261119_120615_add_product_market_price_for_need',
  },
  {
    up: migration_20261130_171204_add_project_need_summary.up,
    down: migration_20261130_171204_add_project_need_summary.down,
    name: '20261130_171204_add_project_need_summary',
  },
  {
    up: migration_20261202_121844_add_mcp_api_keys.up,
    down: migration_20261202_121844_add_mcp_api_keys.down,
    name: '20261202_121844_add_mcp_api_keys',
  },
  { ...restoreAuthLimits, name: '20261204_020000_restore_auth_limits' },
  {
    up: migration_20261205_120000_add_product_jd_fields.up,
    down: migration_20261205_120000_add_product_jd_fields.down,
    name: '20261205_120000_add_product_jd_fields',
  },
  {
    up: migration_20261206_120000_add_project_twin3d.up,
    down: migration_20261206_120000_add_project_twin3d.down,
    name: '20261206_120000_add_project_twin3d',
  },
  {
    up: migration_20261207_120000_add_product_jd_union_fields.up,
    down: migration_20261207_120000_add_product_jd_union_fields.down,
    name: '20261207_120000_add_product_jd_union_fields',
  },
  {
    up: migration_20261209_160000_add_product_tb_fields.up,
    down: migration_20261209_160000_add_product_tb_fields.down,
    name: '20261209_160000_add_product_tb_fields',
  },
  { ...villaDeviceRoomOptions, name: '20261211_120000_add_villa_device_room_options' },
  { ...siteAnalyticsEvents, name: '20261212_180000_add_site_analytics_events' },
  {
    ...quotePricePendingAndProjectShareIndex,
    name: '20261213_103000_quote_price_pending_and_project_share_index',
  },
  {
    ...seedMissingReferenceProducts,
    name: '20261213_235000_seed_missing_reference_products',
  },
  {
    ...addInstallMarketplace,
    name: '20261221_003000_add_install_marketplace',
  },
  {
    ...addProjectHaSyncConfig,
    name: '20270102_140000_add_project_ha_sync_config',
  },
]
