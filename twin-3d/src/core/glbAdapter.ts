import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { addEdgeLines, mm } from './geometryUtils';
import type { DimensionsMm, PivotY, PivotZ, WhiteMaterialRole, WhiteModelMaterials } from './types';

export interface GlbAssetMapping {
  /** 指向 public/models/... 的静态路径 */
  url: string;
  /** 外部模型若不是 +Z 正向，可配置 Y 轴修正角（度） */
  sourceForwardRotationDeg?: number;
  /** 是否保持原始长宽比等比缩放，false 表示严格贴合目标包围盒 */
  preserveAspect?: boolean;
  /** 统一覆写的白模语义材质槽 */
  materialRole?: WhiteMaterialRole;
  /** 折边线角度阈值（度），默认 28° */
  edgeThresholdDeg?: number;
}

const loader = new GLTFLoader();
const glbCache = new Map<string, Promise<THREE.Group>>();

/**
 * 外部 GLB/glTF 模型白模标准化加载器（热插拔适配层）
 * 自动完成：
 * 1. 加载并缓存源模型；
 * 2. 旋转修正正向至 +Z；
 * 3. 计算包围盒并按毫米目标尺寸归一化缩放；
 * 4. 重置本地原点以严格匹配 pivotY ('bottom'|'center'|'top') 与 pivotZ ('back'|'center')；
 * 5. 全量覆写为统一白模哑光材质并叠加建筑折边细线。
 */
export async function loadNormalizedGlbAsset(
  mapping: GlbAssetMapping,
  targetSize: DimensionsMm,
  pivotY: PivotY,
  pivotZ: PivotZ,
  materials: WhiteModelMaterials
): Promise<THREE.Group> {
  let cached = glbCache.get(mapping.url);
  if (!cached) {
    cached = new Promise<THREE.Group>((resolve, reject) => {
      loader.load(
        mapping.url,
        (gltf) => resolve(gltf.scene),
        undefined,
        (err) => reject(err)
      );
    });
    glbCache.set(mapping.url, cached);
  }

  const source = await cached;
  const clone = source.clone(true);

  if (mapping.sourceForwardRotationDeg) {
    clone.rotation.y += THREE.MathUtils.degToRad(mapping.sourceForwardRotationDeg);
    clone.updateMatrixWorld(true);
  }

  // 统一覆写为白模材质 + 建筑折边细线
  const targetMat = materials.get(mapping.materialRole ?? 'furniture');
  const threshold = mapping.edgeThresholdDeg ?? 28;
  clone.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.material = targetMat;
      child.castShadow = true;
      child.receiveShadow = true;
      addEdgeLines(child, materials.edgeLineSubtle, threshold);
    }
  });

  // 测量源包围盒并缩放至目标毫米尺寸
  const rawBox = new THREE.Box3().setFromObject(clone);
  const rawSize = new THREE.Vector3();
  rawBox.getSize(rawSize);

  const sx = rawSize.x > 1e-5 ? mm(targetSize.width) / rawSize.x : 1;
  const sy = rawSize.y > 1e-5 ? mm(targetSize.height) / rawSize.y : 1;
  const sz = rawSize.z > 1e-5 ? mm(targetSize.depth) / rawSize.z : 1;

  if (mapping.preserveAspect) {
    const uniform = Math.min(sx, sy, sz);
    clone.scale.multiplyScalar(uniform);
  } else {
    clone.scale.set(clone.scale.x * sx, clone.scale.y * sy, clone.scale.z * sz);
  }
  clone.updateMatrixWorld(true);

  // 重置原点以严格符合本系统的锚点规范
  const scaledBox = new THREE.Box3().setFromObject(clone);
  const center = new THREE.Vector3();
  scaledBox.getCenter(center);

  const offsetX = -center.x;
  let offsetY = -scaledBox.min.y;
  if (pivotY === 'center') offsetY = -center.y;
  if (pivotY === 'top') offsetY = -scaledBox.max.y;

  const offsetZ = pivotZ === 'back' ? -scaledBox.min.z : -center.z;
  clone.position.set(clone.position.x + offsetX, clone.position.y + offsetY, clone.position.z + offsetZ);

  const wrapper = new THREE.Group();
  wrapper.name = `glb:${mapping.url}`;
  wrapper.add(clone);
  return wrapper;
}

import { DEFAULT_STUDIO_VISUAL_CONFIG } from './assetCatalogConfig';

/**
 * 可选的外部 GLB 覆写注册表（统一读取 assetCatalogConfig.ts 中的 glbOverrides）：
 * 只要把现成 Q 版 / CC0 .glb 放到 public/models/ 下并在 assetCatalogConfig.ts 中加一行映射，
 * 引擎就会自动归一化原点/朝向/毫米尺寸并替换为统一白模材质。
 */
export const GLB_ASSET_OVERRIDES: Record<string, GlbAssetMapping> =
  DEFAULT_STUDIO_VISUAL_CONFIG.glbOverrides;
