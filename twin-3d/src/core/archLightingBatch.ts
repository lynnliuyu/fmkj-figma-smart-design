import * as THREE from 'three';
import { clamp } from './geometryUtils';
import {
  buildVertexColorDynamicBatch,
  type VertexColorBatchEntry,
  type VertexColorDynamicBatch,
} from './meshMerge';

export interface NoMainBatchRigLike {
  roomId: string;
  group: THREE.Group;
  lensMat: THREE.MeshStandardMaterial;
  slotMat: THREE.MeshStandardMaterial;
  beamMeshes: THREE.Mesh[];
  poolMeshes: THREE.Mesh[];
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
    gains: { lens: number; slot: number; beam: number; pool: number }
  ) => void;
  dispose: () => void;
}

export interface ArchStripLightingBatcher {
  clear: () => void;
  sync: (
    active: boolean,
    sig: number,
    rigs: Iterable<ArchStripBatchRigLike>,
    opts: {
      isNoMainMode: boolean;
      emissiveGain: number;
      bloomGain: number;
      washGain: number;
    }
  ) => void;
  dispose: () => void;
}

export function createNoMainLightingBatcher(deps: {
  parentGroup: THREE.Group;
  lensMat: THREE.MeshBasicMaterial;
  slotMat: THREE.MeshBasicMaterial;
  beamMat: THREE.MeshBasicMaterial | null;
  poolMat: THREE.MeshBasicMaterial | null;
}): NoMainLightingBatcher {
  const { parentGroup, lensMat, slotMat, beamMat, poolMat } = deps;
  let lensBatch: VertexColorDynamicBatch | null = null;
  let slotBatch: VertexColorDynamicBatch | null = null;
  let beamBatch: VertexColorDynamicBatch | null = null;
  let poolBatch: VertexColorDynamicBatch | null = null;

  const dispose = () => {
    for (const b of [lensBatch, slotBatch, beamBatch, poolBatch]) {
      if (!b) continue;
      parentGroup.remove(b.mesh);
      b.dispose();
    }
    lensBatch = null;
    slotBatch = null;
    beamBatch = null;
    poolBatch = null;
  };

  const build = (rigs: Iterable<NoMainBatchRigLike>) => {
    dispose();
    const lensEntries: VertexColorBatchEntry[] = [];
    const slotEntries: VertexColorBatchEntry[] = [];
    const beamEntries: VertexColorBatchEntry[] = [];
    const poolEntries: VertexColorBatchEntry[] = [];
    for (const rig of rigs) {
      const roomLenses: THREE.Mesh[] = [];
      const roomSlots: THREE.Mesh[] = [];
      rig.group.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh)) return;
        if (obj.material === rig.lensMat) roomLenses.push(obj);
        else if (obj.material === rig.slotMat) roomSlots.push(obj);
      });
      if (roomLenses.length > 0) lensEntries.push({ key: rig.roomId, meshes: roomLenses });
      if (roomSlots.length > 0) slotEntries.push({ key: rig.roomId, meshes: roomSlots });
      if (rig.beamMeshes.length > 0) beamEntries.push({ key: rig.roomId, meshes: rig.beamMeshes });
      if (rig.poolMeshes.length > 0) poolEntries.push({ key: rig.roomId, meshes: rig.poolMeshes });
    }
    if (lensEntries.length >= 2) {
      lensBatch = buildVertexColorDynamicBatch(lensEntries, parentGroup, lensMat, {
        name: 'no_main_batch_lenses',
        renderOrder: 0,
        colorStride: 4,
        includeUv: false,
      });
      if (lensBatch) parentGroup.add(lensBatch.mesh);
    }
    if (slotEntries.length >= 2) {
      slotBatch = buildVertexColorDynamicBatch(slotEntries, parentGroup, slotMat, {
        name: 'no_main_batch_slots',
        renderOrder: 0,
        colorStride: 4,
        includeUv: false,
      });
      if (slotBatch) parentGroup.add(slotBatch.mesh);
    }
    if (beamMat && beamEntries.length >= 2) {
      beamBatch = buildVertexColorDynamicBatch(beamEntries, parentGroup, beamMat, {
        name: 'no_main_batch_beams',
        renderOrder: 3,
        colorStride: 3,
        includeUv: true,
      });
      if (beamBatch) {
        beamBatch.mesh.visible = false;
        parentGroup.add(beamBatch.mesh);
      }
    }
    if (poolMat && poolEntries.length >= 2) {
      poolBatch = buildVertexColorDynamicBatch(poolEntries, parentGroup, poolMat, {
        name: 'no_main_batch_pools',
        renderOrder: 4,
        colorStride: 3,
        includeUv: true,
      });
      if (poolBatch) {
        poolBatch.mesh.visible = false;
        parentGroup.add(poolBatch.mesh);
      }
    }
  };

  const sync: NoMainLightingBatcher['sync'] = (rigs, gains) => {
    let anyBeamVis = false;
    let anyPoolVis = false;
    for (const rig of rigs) {
      const lit = rig.currentLevel > 0.03;
      const lensOpacity = 0.24 + rig.currentLevel * 0.44;
      const slotOpacity = 0.08 + rig.currentLevel * 0.22;
      const beamOp = rig.currentLevel * gains.beam;
      const poolOp = rig.currentLevel * gains.pool;

      if (lensBatch) {
        const em = lit ? clamp(0.65 + rig.currentLevel * gains.lens * 0.65, 0.35, 1.8) : 0.22;
        lensBatch.setSliceColor(
          rig.roomId,
          lit ? rig.currentColor.r * em : 0.14,
          lit ? rig.currentColor.g * em : 0.15,
          lit ? rig.currentColor.b * em : 0.17,
          lensOpacity
        );
      }
      if (slotBatch) {
        const em = lit ? clamp(0.45 + rig.currentLevel * gains.slot * 0.85, 0.25, 1.4) : 0.32;
        slotBatch.setSliceColor(
          rig.roomId,
          lit ? rig.currentColor.r * em : 0.4,
          lit ? rig.currentColor.g * em : 0.39,
          lit ? rig.currentColor.b * em : 0.36,
          slotOpacity
        );
      }
      if (beamBatch) {
        if (beamOp > 0.004) anyBeamVis = true;
        const s = beamOp > 0.004 ? beamOp : 0;
        beamBatch.setSliceColor(
          rig.roomId,
          rig.currentColor.r * s,
          rig.currentColor.g * s,
          rig.currentColor.b * s
        );
      }
      if (poolBatch) {
        if (poolOp > 0.004) anyPoolVis = true;
        const s = poolOp > 0.004 ? poolOp : 0;
        poolBatch.setSliceColor(
          rig.roomId,
          rig.currentColor.r * s,
          rig.currentColor.g * s,
          rig.currentColor.b * s
        );
      }
    }
    if (lensBatch) lensBatch.commitColors();
    if (slotBatch) slotBatch.commitColors();
    if (beamBatch) {
      beamBatch.mesh.visible = anyBeamVis;
      if (anyBeamVis) beamBatch.commitColors();
    }
    if (poolBatch) {
      poolBatch.mesh.visible = anyPoolVis;
      if (anyPoolVis) poolBatch.commitColors();
    }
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
    for (const b of [diffuserBatch, bloomBatch, washBatch]) {
      if (!b) continue;
      parentGroup.remove(b.mesh);
      b.dispose();
    }
    diffuserBatch = null;
    bloomBatch = null;
    washBatch = null;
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
        const dMeshes: THREE.Mesh[] = [];
        const bMeshes: THREE.Mesh[] = [];
        const wMeshes: THREE.Mesh[] = [];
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
      if (diffEntries.length >= 2) {
        diffuserBatch = buildVertexColorDynamicBatch(diffEntries, parentGroup, diffuserMat, {
          name: 'arch_strip_batch_diffuser',
          renderOrder: 0,
          colorStride: 3,
          includeUv: false,
        });
        if (diffuserBatch) parentGroup.add(diffuserBatch.mesh);
      }
      if (bloomMat && bloomEntries.length >= 2) {
        bloomBatch = buildVertexColorDynamicBatch(bloomEntries, parentGroup, bloomMat, {
          name: 'arch_strip_batch_bloom',
          renderOrder: 3,
          colorStride: 3,
          includeUv: true,
        });
        if (bloomBatch) parentGroup.add(bloomBatch.mesh);
      }
      if (washMat && washEntries.length >= 2) {
        washBatch = buildVertexColorDynamicBatch(washEntries, parentGroup, washMat, {
          name: 'arch_strip_batch_wash',
          renderOrder: 2,
          colorStride: 3,
          includeUv: true,
        });
        if (washBatch) parentGroup.add(washBatch.mesh);
      }
    }

    let anyBloomVis = false;
    let anyWashVis = false;
    for (const rig of rigs) {
      const zoneBoost = rig.zone === 'ceiling_cove' && opts.isNoMainMode ? 1.24 : 1.05;
      const effectiveLevel = rig.group.visible ? clamp(rig.currentLevel * zoneBoost, 0, 1.3) : 0;
      if (diffuserBatch) {
        if (effectiveLevel > 0.03) {
          const em = clamp(effectiveLevel * opts.emissiveGain * 0.55, 0.28, 1.65);
          diffuserBatch.setSliceColor(
            rig.id,
            rig.currentColor.r * em,
            rig.currentColor.g * em,
            rig.currentColor.b * em
          );
        } else {
          diffuserBatch.setSliceColor(rig.id, 0.58, 0.56, 0.52);
        }
      }
      if (bloomBatch) {
        const op = clamp(effectiveLevel * opts.bloomGain, 0, 0.92);
        if (op > 0.004) anyBloomVis = true;
        bloomBatch.setSliceColor(
          rig.id,
          rig.currentColor.r * op,
          rig.currentColor.g * op,
          rig.currentColor.b * op
        );
      }
      if (washBatch) {
        const op = clamp(effectiveLevel * opts.washGain, 0, 0.94);
        if (op > 0.004) anyWashVis = true;
        washBatch.setSliceColor(
          rig.id,
          rig.currentColor.r * op,
          rig.currentColor.g * op,
          rig.currentColor.b * op
        );
      }
    }
    if (diffuserBatch) diffuserBatch.commitColors();
    if (bloomBatch) {
      bloomBatch.mesh.visible = anyBloomVis;
      if (anyBloomVis) bloomBatch.commitColors();
    }
    if (washBatch) {
      washBatch.mesh.visible = anyWashVis;
      if (anyWashVis) washBatch.commitColors();
    }
  };

  return { clear, sync, dispose: clear };
}
