'use server'

import { appAuth } from '@/lib/app-auth'
import { updateProductQuick } from '@/lib/services/product-service'
import type { QuickEditInput } from '@/lib/product-quick-edit'
import type { CatalogProduct } from '@/lib/cached-data'
import type { QuickEditResult } from '@/lib/product-quick-edit'
import { checkWorkspaceAccess } from '@/lib/workspace-access-server'

/**
 * 产品库详情抽屉的快捷保存。
 *
 * 不在 action 里调 `revalidatePath`：产品写入后由集合 hook 清 `CACHE_TAGS.catalog`，
 * 客户端保存成功后自己 `router.refresh()`（见 product-detail-drawer.tsx）。
 */
export async function saveProductQuick(
  input: QuickEditInput,
): Promise<QuickEditResult<CatalogProduct>> {
  const gate = await checkWorkspaceAccess()
  if (!gate.ok) return gate
  const user = await appAuth.getCurrentUser()
  return updateProductQuick(user, input)
}
