import * as THREE from 'three';
import { clamp } from './geometryUtils';
import {
  buildVertexColorDynamicBatch,
  type VertexColorBatchEntry,
  type VertexColorDynamicBatch,
} from './meshMerge';

export interface WallScallopEntryLike {
  wallId: string;
  mesh: THREE.Mesh;
}

export interface NoMainBatchRigLike {
  roomId: string;
  group: THREE.Group;
  lensMat: THREE.MeshStandardMaterial;
  slotMat: THREE.MeshStandardMaterial;
  beamMeshes: THREE.Mesh[];
  poolMeshes: THREE.Mesh[];
  scallopEntries?: WallScallopEntryLike[];
  currentLevel: number;
  currentColor: THREE.Color;
}

export interface ArchStripBatchRigLike {
  id: string;
  zone: string;
  group: THREE.Group;
  diffuserMat: THREE.MeshStandardMaterial;
  bloomMat: THREE.MeshBasicMaterial | null;
  washMat: THREE.MeshBasicMaterial | null;
  currentLevel: number;
  currentColor: THREE.Color;
}

export interface NoMainLightingBatcher {
  build: (rigs: Iterable<NoMainBatchRigLike>) => void;
  sync: (
    rigs: Iterable<NoMainBatchRigLike>,
    gains: { lens: number; slot: number; beam: number; pool: number; scallop?: number },
    cutWallIds?: ReadonlySet<string>,
    syncCeilingVisuals?: boolean
  ) => void;
  dispose: () => void;
}

export interface ArchStripLightingBatcher {
  clear: () => void;
  sync: (
    active: boolean,
    sig: number,
    rigs: Iterable<ArchStripBatchRigLike>,
    opts: { isNoMainMode: boolean; emissiveGain: number; bloomGain: number; washGain: number }
  ) => void;
  dispose: () => void;
}

function mountDynamicBatch(
  parentGroup: THREE.Group,
  entries: VertexColorBatchEntry[],
  mat: THREE.Material | null,
  opts: { name: string; renderOrder: number; colorStride: 3 | 4; includeUv: boolean; hidden?: boolean }
): VertexColorDynamicBatch | null {
  if (!mat || entries.length < 2) return null;
  const batch = buildVertexColorDynamicBatch(entries, parentGroup, mat, opts);
  if (!batch) return null;
  if (opts.hidden) batch.mesh.visible = false;
  parentGroup.add(batch.mesh);
  return batch;
}

function disposeBatches(parentGroup: THREE.Group, batches: Array<VertexColorDynamicBatch | null>): void {
  for (const b of batches) {
    if (!b) continue;
    parentGroup.remove(b.mesh);
    b.dispose();
  }
}

function syncAdditiveVisibility(batch: VertexColorDynamicBatch | null, visible: boolean): void {
  if (!batch) return;
  batch.mesh.visible = visible;
  if (visible) batch.commitColors();
}

export function createNoMainLightingBatcher(deps: {
  parentGroup: THREE.Group;
  scallopParentGroup?: THREE.Group;
  lensMat: THREE.MeshBasicMaterial;
  slotMat: THREE.MeshBasicMaterial;
  beamMat: THREE.MeshBasicMaterial | null;
  poolMat: THREE.MeshBasicMaterial | null;
  scallopMat?: THREE.MeshBasicMaterial | null;
}): NoMainLightingBatcher {
  const { parentGroup, scallopParentGroup, lensMat, slotMat, beamMat, poolMat, scallopMat } = deps;
  let lensBatch: VertexColorDynamicBatch | null = null;
  let slotBatch: VertexColorDynamicBatch | null = null;
  let beamBatch: VertexColorDynamicBatch | null = null;
  let poolBatch: VertexColorDynamicBatch | null = null;
  let scallopBatch: VertexColorDynamicBatch | null = null;
  let scallopWallKeys: Array<{ key: string; roomId: string; wallId: string }> = [];

  const dispose = () => {
    disposeBatches(parentGroup, [lensBatch, slotBatch, beamBatch, poolBatch]);
    if (scallopBatch) {
      (scallopParentGroup ?? parentGroup).remove(scallopBatch.mesh);
      scallopBatch.dispose();
    }
    lensBatch = slotBatch = beamBatch = poolBatch = scallopBatch = null;
    scallopWallKeys = [];
  };

  const build = (rigs: Iterable<NoMainBatchRigLike>) => {
    dispose();
    const lensEntries: VertexColorBatchEntry[] = [];
    const slotEntries: VertexColorBatchEntry[] = [];
    const beamEntries: VertexColorBatchEntry[] = [];
    const poolEntries: VertexColorBatchEntry[] = [];
    const scallopEntries: VertexColorBatchEntry[] = [];
    const wallKeyList: Array<{ key: string; roomId: string; wallId: string }> = [];
    for (const rig of rigs) {
      const roomLenses: THREE.Mesh[] = [];
      const roomSlots: THREE.Mesh[] = [];
      rig.group.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh) || obj.userData?.recessedOverviewHidden === true) return;
        if (obj.material === rig.lensMat) roomLenses.push(obj);
        else if (obj.material === rig.slotMat) roomSlots.push(obj);
      });
      if (roomLenses.length > 0) lensEntries.push({ key: rig.roomId, meshes: roomLenses });
      if (roomSlots.length > 0) slotEntries.push({ key: rig.roomId, meshes: roomSlots });
      if (rig.beamMeshes.length > 0) beamEntries.push({ key: rig.roomId, meshes: rig.beamMeshes });
      if (rig.poolMeshes.length > 0) poolEntries.push({ key: rig.roomId, meshes: rig.poolMeshes });
      if (rig.scallopEntries && rig.scallopEntries.length > 0) {
        const byWall = new Map<string, THREE.Mesh[]>();
        for (const sc of rig.scallopEntries) {
          (byWall.get(sc.wallId) ?? byWall.set(sc.wallId, []).get(sc.wallId)!).push(sc.mesh);
        }
        for (const [wallId, meshes] of byWall) {
          const key = `${rig.roomId}|${wallId}`;
          scallopEntries.push({ key, meshes });
          wallKeyList.push({ key, roomId: rig.roomId, wallId });
        }
      }
    }
    lensBatch = mountDynamicBatch(parentGroup, lensEntries, lensMat, { name: 'no_main_batch_lenses', renderOrder: 0, colorStride: 4, includeUv: false });
    slotBatch = mountDynamicBatch(parentGroup, slotEntries, slotMat, { name: 'no_main_batch_slots', renderOrder: 0, colorStride: 4, includeUv: false });
    beamBatch = mountDynamicBatch(parentGroup, beamEntries, beamMat, { name: 'no_main_batch_beams', renderOrder: 3, colorStride: 3, includeUv: true, hidden: true });
    poolBatch = mountDynamicBatch(parentGroup, poolEntries, poolMat, { name: 'no_main_batch_pools', renderOrder: 4, colorStride: 3, includeUv: true, hidden: true });
    if (scallopMat && scallopEntries.length > 0) {
      // Allow single-slice scallop batch too so small 1-room projects still batch cleanly into 1 DC
      const batch = buildVertexColorDynamicBatch(scallopEntries, scallopParentGroup ?? parentGroup, scallopMat, {
        name: 'no_main_batch_scallops',
        renderOrder: 2,
        colorStride: 3,
        includeUv: true,
      });
      if (batch) {
        batch.mesh.visible = false;
        (scallopParentGroup ?? parentGroup).add(batch.mesh);
        scallopBatch = batch;
        scallopWallKeys = wallKeyList;
      }
    }
  };

  const sync: NoMainLightingBatcher['sync'] = (rigs, gains, cutWallIds, syncCeilingVisuals = true) => {
    let anyBeamVis = false;
    let anyPoolVis = false;
    let anyScallopVis = false;
    const rigByRoom = scallopBatch ? new Map<string, NoMainBatchRigLike>() : null;
    for (const rig of rigs) {
      if (rigByRoom) rigByRoom.set(rig.roomId, rig);
      if (!syncCeilingVisuals) continue;
      const lit = rig.currentLevel > 0.03;
      const c = rig.currentColor;
      if (lensBatch) {
        const em = lit ? clamp(0.65 + rig.currentLevel * gains.lens * 0.65, 0.35, 1.8) : 0.22;
        lensBatch.setSliceColor(rig.roomId, lit ? c.r * em : 0.14, lit ? c.g * em : 0.15, lit ? c.b * em : 0.17, 0.24 + rig.currentLevel * 0.44);
      }
      if (slotBatch) {
        const em = lit ? clamp(0.45 + rig.currentLevel * gains.slot * 0.85, 0.25, 1.4) : 0.32;
        slotBatch.setSliceColor(rig.roomId, lit ? c.r * em : 0.4, lit ? c.g * em : 0.39, lit ? c.b * em : 0.36, 0.08 + rig.currentLevel * 0.22);
      }
      if (beamBatch) {
        const op = rig.currentLevel * gains.beam;
        const s = op > 0.004 ? ((anyBeamVis = true), op) : 0;
        beamBatch.setSliceColor(rig.roomId, c.r * s, c.g * s, c.b * s);
      }
      if (poolBatch) {
        const op = rig.currentLevel * gains.pool;
        const s = op > 0.004 ? ((anyPoolVis = true), op) : 0;
        poolBatch.setSliceColor(rig.roomId, c.r * s, c.g * s, c.b * s);
      }
    }
    if (scallopBatch && rigByRoom) {
      const scGain = gains.scallop ?? 0;
      for (const entry of scallopWallKeys) {
        const rig = rigByRoom.get(entry.roomId);
        const hiddenByCut = Boolean(cutWallIds && cutWallIds.has(entry.wallId));
        const op = rig && !hiddenByCut ? rig.currentLevel * scGain : 0;
        if (op > 0.004 && rig) {
          anyScallopVis = true;
          const c = rig.currentColor;
          scallopBatch.setSliceColor(entry.key, c.r * op, c.g * op, c.b * op);
        } else {
          scallopBatch.setSliceColor(entry.key, 0, 0, 0);
        }
      }
    }
    if (syncCeilingVisuals) {
      lensBatch?.commitColors();
      slotBatch?.commitColors();
      syncAdditiveVisibility(beamBatch, anyBeamVis);
      syncAdditiveVisibility(poolBatch, anyPoolVis);
    }
    syncAdditiveVisibility(scallopBatch, anyScallopVis);
  };

  return { build, sync, dispose };
}

export function createArchStripLightingBatcher(deps: {
  parentGroup: THREE.Group;
  diffuserMat: THREE.MeshBasicMaterial;
  bloomMat: THREE.MeshBasicMaterial | null;
  washMat: THREE.MeshBasicMaterial | null;
}): ArchStripLightingBatcher {
  const { parentGroup, diffuserMat, bloomMat, washMat } = deps;
  let diffuserBatch: VertexColorDynamicBatch | null = null;
  let bloomBatch: VertexColorDynamicBatch | null = null;
  let washBatch: VertexColorDynamicBatch | null = null;
  let builtSig = 0;

  const clear = () => {
    disposeBatches(parentGroup, [diffuserBatch, bloomBatch, washBatch]);
    diffuserBatch = bloomBatch = washBatch = null;
    builtSig = 0;
  };

  const sync: ArchStripLightingBatcher['sync'] = (active, sig, rigs, opts) => {
    if (!active) {
      if (builtSig !== 0) clear();
      return;
    }
    if (builtSig !== sig) {
      clear();
      builtSig = sig;
      const diffEntries: VertexColorBatchEntry[] = [];
      const bloomEntries: VertexColorBatchEntry[] = [];
      const washEntries: VertexColorBatchEntry[] = [];
      for (const rig of rigs) {
        if (!rig.group.visible) continue;
        const dMeshes: THREE.Mesh[] = [], bMeshes: THREE.Mesh[] = [], wMeshes: THREE.Mesh[] = [];
        rig.group.traverse((obj) => {
          if (!(obj instanceof THREE.Mesh) || !obj.visible) return;
          for (let p = obj.parent; p && p !== rig.group; p = p.parent) if (!p.visible) return;
          if (obj.material === rig.diffuserMat) dMeshes.push(obj);
          else if (rig.bloomMat && obj.material === rig.bloomMat) bMeshes.push(obj);
          else if (rig.washMat && obj.material === rig.washMat) wMeshes.push(obj);
        });
        if (dMeshes.length > 0) diffEntries.push({ key: rig.id, meshes: dMeshes });
        if (bMeshes.length > 0) bloomEntries.push({ key: rig.id, meshes: bMeshes });
        if (wMeshes.length > 0) washEntries.push({ key: rig.id, meshes: wMeshes });
      }
      diffuserBatch = mountDynamicBatch(parentGroup, diffEntries, diffuserMat, { name: 'arch_strip_batch_diffuser', renderOrder: 0, colorStride: 3, includeUv: false });
      bloomBatch = mountDynamicBatch(parentGroup, bloomEntries, bloomMat, { name: 'arch_strip_batch_bloom', renderOrder: 3, colorStride: 3, includeUv: true });
      washBatch = mountDynamicBatch(parentGroup, washEntries, washMat, { name: 'arch_strip_batch_wash', renderOrder: 2, colorStride: 3, includeUv: true });
    }

    let anyBloomVis = false;
    let anyWashVis = false;
    for (const rig of rigs) {
      const zoneBoost = rig.zone === 'ceiling_cove' && opts.isNoMainMode ? 1.24 : 1.05;
      const effectiveLevel = rig.group.visible ? clamp(rig.currentLevel * zoneBoost, 0, 1.3) : 0;
      const c = rig.currentColor;
      if (diffuserBatch) {
        if (effectiveLevel > 0.03) {
          const em = clamp(effectiveLevel * opts.emissiveGain * 0.55, 0.28, 1.65);
          diffuserBatch.setSliceColor(rig.id, c.r * em, c.g * em, c.b * em);
        } else {
          diffuserBatch.setSliceColor(rig.id, 0.58, 0.56, 0.52);
        }
      }
      if (bloomBatch) {
        const op = clamp(effectiveLevel * opts.bloomGain, 0, 0.92);
        if (op > 0.004) anyBloomVis = true;
        bloomBatch.setSliceColor(rig.id, c.r * op, c.g * op, c.b * op);
      }
      if (washBatch) {
        const op = clamp(effectiveLevel * opts.washGain, 0, 0.94);
        if (op > 0.004) anyWashVis = true;
        washBatch.setSliceColor(rig.id, c.r * op, c.g * op, c.b * op);
      }
    }
    diffuserBatch?.commitColors();
    syncAdditiveVisibility(bloomBatch, anyBloomVis);
    syncAdditiveVisibility(washBatch, anyWashVis);
  };

  return { clear, sync, dispose: clear };
}
