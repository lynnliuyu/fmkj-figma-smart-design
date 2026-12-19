import * as THREE from 'three';
import { isRecessedCeilingLightAsset } from '../core/ceilingFlushSync';
import { mm } from '../core/geometryUtils';
import type { CompiledFloorPlan, StudioTheme } from '../core/types';

export interface RecessedLightLocatorUpdateInput {
  elapsedSec: number;
  theme: StudioTheme;
  firstPersonMode: boolean;
  mepHighlight: boolean;
  selectedItemId: string | null;
  mepLayerVisible: boolean;
}

export interface RecessedLightLocatorsSubsystem {
  root: THREE.Group;
  update: (input: RecessedLightLocatorUpdateInput) => void;
  getActiveLocatorCount: () => number;
  dispose: () => void;
}

interface LocatorEntry {
  itemId: string;
  xM: number;
  yM: number;
  zM: number;
}

const NO_RAYCAST = () => {};

/**
 * 俯视开顶模式下嵌入式筒射灯的轻克制暖金定位光环层：
 * - 平时 0 Draw Call 完全隐藏（绝不出现悬空黑壳或杂点）；
 * - 当开启 `mepHighlight` 或在点位列表/3D 中选中聚焦某盏筒射灯时，浮出克制的暖金微光环 + 柔和光点（共 ≤ 2 Draw Call）；
 * - 进入第一人称漫游时自动隐藏（交由真实吊顶 70mm 开孔内的深杯精模本体呈现）。
 */
export function createRecessedLightLocatorsSubsystem(deps: {
  compiled: CompiledFloorPlan;
  radialGlowTex: THREE.Texture | null;
}): RecessedLightLocatorsSubsystem {
  const root = new THREE.Group();
  root.name = 'fx_recessed_light_locators';
  root.visible = false;

  const entries: LocatorEntry[] = [];
  for (const item of deps.compiled.resolvedItems) {
    if (!isRecessedCeilingLightAsset(item.asset.id)) continue;
    entries.push({
      itemId: item.spec.id,
      xM: mm(item.xMm),
      yM: mm(item.elevationMm) - 0.012,
      zM: mm(item.yMm),
    });
  }

  if (entries.length === 0) {
    return {
      root,
      update: () => { root.visible = false; },
      getActiveLocatorCount: () => 0,
      dispose: () => { root.clear(); },
    };
  }

  const ringGeo = new THREE.RingGeometry(0.052, 0.068, 28);
  ringGeo.rotateX(-Math.PI / 2);
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -3,
  });
  const ringMesh = new THREE.InstancedMesh(ringGeo, ringMat, entries.length);
  ringMesh.name = 'recessed_locator_rings';
  ringMesh.castShadow = false;
  ringMesh.receiveShadow = false;
  ringMesh.frustumCulled = false;
  ringMesh.raycast = NO_RAYCAST;
  ringMesh.renderOrder = 18;
  ringMesh.count = 0;

  const coreGeo = new THREE.PlaneGeometry(0.18, 0.18);
  coreGeo.rotateX(-Math.PI / 2);
  const coreMat = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    ...(deps.radialGlowTex ? { map: deps.radialGlowTex } : {}),
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    polygonOffset: true,
    polygonOffsetFactor: -3,
  });
  const coreMesh = new THREE.InstancedMesh(coreGeo, coreMat, entries.length);
  coreMesh.name = 'recessed_locator_cores';
  coreMesh.castShadow = false;
  coreMesh.receiveShadow = false;
  coreMesh.frustumCulled = false;
  coreMesh.raycast = NO_RAYCAST;
  coreMesh.renderOrder = 17;
  coreMesh.count = 0;

  root.add(coreMesh, ringMesh);

  const tmpPos = new THREE.Vector3();
  const tmpQuat = new THREE.Quaternion();
  const tmpScale = new THREE.Vector3();
  const tmpMat = new THREE.Matrix4();
  const colNormal = new THREE.Color(0xf6cf92);
  const colNormalLightBg = new THREE.Color(0xc98a2e);
  const colSelected = new THREE.Color(0xffe6b3);
  const colSelectedLightBg = new THREE.Color(0xb4690e);

  // Pre-allocate instanceColor buffers at creation so enabling locators never triggers shader recompile.
  ringMesh.setColorAt(0, colNormal);
  coreMesh.setColorAt(0, colNormal);

  let activeCount = 0;
  let lastStaticSig = '';

  const update = (input: RecessedLightLocatorUpdateInput): void => {
    const { elapsedSec, theme, firstPersonMode, mepHighlight, selectedItemId, mepLayerVisible } = input;
    const isLightBg = theme === 'sunny' || theme === 'mist';
    const allowShow = !firstPersonMode && mepLayerVisible && (mepHighlight || Boolean(selectedItemId));
    if (!allowShow) {
      if (activeCount !== 0 || root.visible) {
        activeCount = 0;
        ringMesh.count = 0;
        coreMesh.count = 0;
        root.visible = false;
        lastStaticSig = '__hidden__';
      }
      return;
    }

    const hasSelectedMatch = Boolean(selectedItemId && entries.some((e) => e.itemId === selectedItemId));
    if (!mepHighlight && !hasSelectedMatch) {
      if (activeCount !== 0 || root.visible) {
        activeCount = 0;
        ringMesh.count = 0;
        coreMesh.count = 0;
        root.visible = false;
        lastStaticSig = '__hidden__';
      }
      return;
    }

    // Gentle pulse only when a specific recessed light is focused/selected; static mepHighlight hits cache with 0 per-frame work.
    const pulseBucket = hasSelectedMatch ? Math.round((0.5 + 0.5 * Math.sin(elapsedSec * 2.6)) * 24) : 0;
    const sig = `${+mepHighlight}|${selectedItemId ?? ''}|${+isLightBg}|${pulseBucket}`;
    if (sig === lastStaticSig && root.visible) return;
    lastStaticSig = sig;

    ringMat.opacity = isLightBg ? 0.84 : 0.72;
    coreMat.blending = isLightBg ? THREE.NormalBlending : THREE.AdditiveBlending;
    coreMat.opacity = isLightBg ? 0.32 : 0.44;

    const baseCol = isLightBg ? colNormalLightBg : colNormal;
    const selCol = isLightBg ? colSelectedLightBg : colSelected;
    const pulseFactor = 1 + 0.06 * Math.sin(elapsedSec * 2.6);

    let count = 0;
    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      const isSelected = entry.itemId === selectedItemId;
      if (!mepHighlight && !isSelected) continue;

      const s = isSelected ? 1.32 * pulseFactor : 1.0;
      tmpPos.set(entry.xM, entry.yM, entry.zM);
      tmpScale.set(s, 1, s);
      tmpMat.compose(tmpPos, tmpQuat, tmpScale);

      ringMesh.setMatrixAt(count, tmpMat);
      ringMesh.setColorAt(count, isSelected ? selCol : baseCol);

      coreMesh.setMatrixAt(count, tmpMat);
      coreMesh.setColorAt(count, isSelected ? selCol : baseCol);
      count += 1;
    }

    activeCount = count;
    ringMesh.count = count;
    coreMesh.count = count;
    root.visible = count > 0;
    if (count > 0) {
      ringMesh.instanceMatrix.needsUpdate = true;
      coreMesh.instanceMatrix.needsUpdate = true;
      if (ringMesh.instanceColor) ringMesh.instanceColor.needsUpdate = true;
      if (coreMesh.instanceColor) coreMesh.instanceColor.needsUpdate = true;
    }
  };

  return {
    root,
    update,
    getActiveLocatorCount: () => activeCount,
    dispose() {
      ringMesh.dispose();
      coreMesh.dispose();
      ringGeo.dispose();
      ringMat.dispose();
      coreGeo.dispose();
      coreMat.dispose();
      root.clear();
    },
  };
}
