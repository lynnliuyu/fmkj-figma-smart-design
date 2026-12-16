import fs from 'node:fs'
import path from 'node:path'

export function checkPublicRoutesAndDocs({ root, walkFiles, rel, dirSizeBytes, assert }) {
  const requiredRoutes = [
    'src/app/(frontend)/page.tsx',
    'src/app/(frontend)/demo/page.tsx',
    'src/app/(frontend)/express/page.tsx',
    'src/app/(frontend)/catalog/page.tsx',
    'src/app/(frontend)/download/page.tsx',
    'src/app/(frontend)/share/[token]/page.tsx',
    'src/app/(frontend)/go/p/[id]/route.ts',
  ]
  for (const route of requiredRoutes) {
    assert(fs.existsSync(path.join(root, route)), `缺少关键公开路由文件：${route}`)
  }

  const retiredRoutes = [
    'src/app/(frontend)/templates/page.tsx',
    'src/app/(frontend)/templates/[slug]/page.tsx',
    'src/app/(frontend)/docs/page.tsx',
    'src/app/(frontend)/showcase/page.tsx',
    'src/app/(frontend)/brand/page.tsx',
  ]
  for (const route of retiredRoutes) {
    const abs = path.join(root, route)
    assert(fs.existsSync(abs), `退役路由重定向壳丢失：${route}`)
    const src = fs.readFileSync(abs, 'utf8')
    const lineCount = src.trim().split('\n').length
    assert(lineCount <= 40, `退役路由壳体膨胀超限（${lineCount} > 40 行）：${route}`)
    assert(/permanentRedirect|redirect/.test(src), `退役路由未执行重定向：${route}`)
  }

  const rootMd = fs
    .readdirSync(root, { withFileTypes: true })
    .filter((d) => d.isFile() && d.name.endsWith('.md'))
  assert(
    rootMd.length <= 5,
    `根目录活文档超出上限（${rootMd.length} > 5）：${rootMd.map((d) => d.name).join(', ')}`,
  )

  const archivedNames = [
    'ARCHITECTURE-MAP.md',
    'ASTRYX-MIGRATION.md',
    'ASTRYX-P4-NOTES.md',
    'AUTOMATION-TEAM.md',
    'B-PLAN-HANDOFF.md',
    'DESIGN.md',
    'HEARTBEAT.md',
    'INFRA-MAP.md',
    'LOCAL-DEV.md',
    'P4-HANDOFF.md',
    'PHASES.md',
    'PLAN-CANVAS.md',
    'PLAN-GRAPH.md',
    'PLAN-MAP.md',
    'PLAN.md',
    'PRODUCT.md',
    'WORKLOG.md',
  ]
  const escapedNames = archivedNames.map((n) => n.replace('.', '\\.')).join('|')
  const staleLinkRe = new RegExp(
    `(?<!docs/archive/)(?<!docs/)(?:^|[^\\w/.-])(${escapedNames})(?![\\w-])`,
  )

  const liveFiles = [
    'AGENTS.md',
    'CLAUDE.md',
    'GEMINI.md',
    'README.md',
    'PROJECT-ARCHITECTURE.md',
    ...walkFiles(
      path.join(root, 'docs'),
      (file) => file.endsWith('.md'),
      (dir) => dir === path.join(root, 'docs/archive'),
    ).map(rel),
    ...walkFiles(path.join(root, '.github'), (file) => /\.(md|ya?ml)$/.test(file)).map(rel),
    ...walkFiles(path.join(root, '.claude'), (f) => f.endsWith('.md')).map(rel),
    ...walkFiles(
      path.join(root, 'scripts'),
      (f) =>
        /\.(sh|mjs|ts|py)$/.test(f) &&
        f !== import.meta.filename &&
        rel(f) !== 'scripts/check-stakes.mjs',
    ).map(rel),
    ...walkFiles(
      path.join(root, 'src'),
      (f) => /\.(ts|tsx|css|mjs)$/.test(f) && !/\.test\.(ts|tsx)$/.test(f),
    ).map(rel),
    ...walkFiles(
      path.join(root, 'desktop'),
      (f) => /\.(js|ts|tsx|css|md)$/.test(f),
      (_dir, name) => name === 'node_modules' || name === 'dist' || name === 'out',
    ).map(rel),
  ]

  const archivedDocs = [
    'DELIVERY-2026-11-09.md',
    'UI-SIMPLIFICATION-AUDIT.md',
    'UI-SIMPLIFICATION-B-PLAN.md',
    'astryx-migration.md',
    'p5-dropdown-menu-assessment.md',
    'p5-small-adapters-assessment.md',
  ]
  const archivedDocNames = archivedDocs.map((name) => RegExp.escape(name)).join('|')
  const oldDocsPath = new RegExp(`(?:^|[^\\w/.-])(?:\\.\\.?/)*docs/(${archivedDocNames})(?![\\w-])`)
  const oldDocsRelativeLink = new RegExp(`\\]\\(<?(?:\\./)?(${archivedDocNames})(?![\\w/-])`)

  for (const relPath of liveFiles) {
    const abs = path.join(root, relPath)
    if (!fs.existsSync(abs)) continue
    const lines = fs.readFileSync(abs, 'utf8').split('\n')
    for (let i = 0; i < lines.length; i += 1) {
      const m =
        lines[i].match(staleLinkRe) ??
        lines[i].match(oldDocsPath) ??
        (path.dirname(relPath) === 'docs' ? lines[i].match(oldDocsRelativeLink) : null)
      assert(!m, `活文档/源码/脚本出现指向已归档文件旧路径的断链 "${m?.[1]}"：${relPath}:${i + 1}`)
    }
  }

  const twin3dPublicDir = path.join(root, 'public/twin-3d')
  const twin3dFiles = walkFiles(twin3dPublicDir)
  const twin3dBytes = twin3dFiles.length > 0 ? dirSizeBytes(twin3dPublicDir) : 0

  const blenderPackDir = path.join(root, 'public/models/blender-pack')
  const blenderPackBytes = fs.existsSync(blenderPackDir) ? dirSizeBytes(blenderPackDir) : 0
  const blenderPackMb = blenderPackBytes / (1024 * 1024)
  assert(
    blenderPackMb <= 16,
    `public/models/blender-pack/ 外置 3D 精模体积超 16 MiB 预算：${blenderPackMb.toFixed(2)} MiB`,
  )

  const lightmapsDir = path.join(root, 'public/models/lightmaps')
  const lightmapsBytes = fs.existsSync(lightmapsDir) ? dirSizeBytes(lightmapsDir) : 0
  const lightmapsMb = lightmapsBytes / (1024 * 1024)
  assert(
    lightmapsMb <= 8,
    `public/models/lightmaps/ Cycles 烘焙贴图体积超 8 MiB 预算：${lightmapsMb.toFixed(2)} MiB`,
  )

  // public/twin-3d/（8 MiB）、public/models/blender-pack/（16 MiB）与 public/models/lightmaps/（8 MiB）各自独立预算，此处扣减避免重复计入通用 public/ 40 MiB 上限
  const publicMb =
    Math.max(
      0,
      dirSizeBytes(path.join(root, 'public')) - twin3dBytes - blenderPackBytes - lightmapsBytes,
    ) /
    (1024 * 1024)
  assert(publicMb <= 40, `public/ 资产总体积超 40 MiB 预算：${publicMb.toFixed(2)} MiB`)

  let twin3dStatus = 'twin3d=unbuilt(gitignored)'
  if (twin3dFiles.length > 0) {
    const twin3dMb = twin3dBytes / (1024 * 1024)
    assert(twin3dMb <= 8, `public/twin-3d/ 体积超 8 MiB 预算：${twin3dMb.toFixed(2)} MiB`)
    twin3dStatus = `twin3d=${twin3dMb.toFixed(2)}MiB`
  }

  return `rootMd=${rootMd.length}/5, liveFiles=${liveFiles.length} clean (0 broken links, 0 allowlist), public=${publicMb.toFixed(1)}MiB, blenderPack=${blenderPackMb.toFixed(2)}MiB, lightmaps=${lightmapsMb.toFixed(2)}MiB, ${twin3dStatus}`
}
