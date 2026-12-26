import { describe, expect, it } from 'vitest'

import { buildProjectVisualOverview } from '@/app/(frontend)/(workspace)/projects/[id]/overview-summary'
import { compactScene, normalizeScene, type SceneEl, type SceneFile } from '@/lib/point-scene'

function makeSheetEl(overrides?: Record<string, unknown>): SceneEl {
  return {
    id: 'sheet-1',
    type: 'image',
    x: 0,
    y: 0,
    width: 1000,
    height: 800,
    fileId: 'file-orig-1',
    customData: {
      sheet: true,
      sheetName: '1F',
      standardizedFileId: 'file-std-1',
    },
    ...overrides,
  } as SceneEl
}

describe('point-scene standardizedFileId 留存与原型键安全守卫 (#819)', () => {
  it('normalizeScene 与 compactScene 保留 standardizedFileId 对应文件，同时剔除真正未引用文件', () => {
    const files: Record<string, SceneFile> = {
      'file-orig-1': {
        id: 'file-orig-1',
        dataURL: '/api/media/file/orig.png',
        mimeType: 'image/png',
      },
      'file-std-1': {
        id: 'file-std-1',
        dataURL: '/api/media/file/std.png',
        mimeType: 'image/png',
      },
      'file-orphan': {
        id: 'file-orphan',
        dataURL: '/api/media/file/orphan.png',
        mimeType: 'image/png',
      },
    }

    const normalized = normalizeScene({
      elements: [makeSheetEl()],
      files,
    })
    expect(Object.keys(normalized.files).sort()).toEqual(['file-orig-1', 'file-std-1'])

    const compacted = compactScene(normalized.elements, normalized.files)
    expect(Object.keys(compacted.files).sort()).toEqual(['file-orig-1', 'file-std-1'])
  })

  it('overview-summary 对 rawFiles 使用 Object.hasOwn，安全忽略原型键（如 constructor / toString）', () => {
    const overview = buildProjectVisualOverview({
      projectId: 'proj-safe-1',
      projectName: '安全测试项目',
      fallbackPointCount: 0,
      pointMap: {
        elements: [
          makeSheetEl({
            customData: {
              sheet: true,
              sheetName: '1F',
              standardizedFileId: 'constructor',
            },
          }),
        ],
        files: {
          'file-orig-1': {
            id: 'file-orig-1',
            dataURL: '/api/media/file/orig.png',
            mimeType: 'image/png',
          },
        },
      },
      twin3d: null,
      twin3dEnabled: false,
      quotes: [],
      quoteItemsById: new Map(),
      finalQuoteId: null,
      contract: null,
      contractQuoteId: null,
      catalog: [],
      defaultProducts: {},
      share: {
        status: 'off',
        active: false,
        hasPassword: false,
        expired: false,
        label: '未开启',
        detail: '',
      },
    })

    expect(overview.floors).toHaveLength(1)
    expect(overview.floors[0]?.url).toBe('/api/media/file/orig.png')
    expect(overview.floors[0]?.standardizedUrl).toBeNull()
  })
})
