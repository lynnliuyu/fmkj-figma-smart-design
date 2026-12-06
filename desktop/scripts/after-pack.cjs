// electron-builder afterPack 钩子：每次桌面打包结束阶段解包 app.asar，
// 验证 electron-updater 的 16 个（及当前完整闭包）传递依赖无缺失。
module.exports = async function afterPack(context) {
  const { verifyAfterPackContext } = await import('./verify-asar-deps.mjs')
  const results = verifyAfterPackContext(context)
  for (const res of results) {
    console.log(
      `[afterPack][verify-asar-deps] ${res.asarPath}: verified ${res.verifiedCount}/${res.expectedPackages.length} electron-updater dependencies`,
    )
  }
}
