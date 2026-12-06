import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { disposeObjectGeometries, mm } from '../core/geometryUtils';
import { createWhiteModelMaterials } from '../core/materials';
import type { AssetDefinition, DimensionsMm, StudioTheme } from '../core/types';

export interface CatalogViewportProps {
  asset: AssetDefinition;
  size: DimensionsMm;
  theme: StudioTheme;
  showAxes: boolean;
  showClearance: boolean;
  mepHighlight: boolean;
}

/** 白模标准资产展厅 3D 预览器（展示原点轴、+Z 朝向箭头、包围盒、安全净距与实时参数缩放） */
export const CatalogViewport: React.FC<CatalogViewportProps> = ({
  asset,
  size,
  theme,
  showAxes,
  showClearance,
  mepHighlight,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const materialsRef = useRef<ReturnType<typeof createWhiteModelMaterials> | null>(null);
  const previewGroupRef = useRef<THREE.Group | null>(null);
  const gridRef = useRef<THREE.GridHelper | null>(null);
  const initialThemeRef = useRef<StudioTheme>(theme);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    sceneRef.current = scene;

    const w = container.clientWidth || 800;
    const h = container.clientHeight || 600;
    const camera = new THREE.PerspectiveCamera(34, w / h, 0.05, 60);
    camera.position.set(2.4, 1.9, 2.7);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(w, h);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    container.appendChild(renderer.domElement);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.target.set(0, 0.5, 0);
    controlsRef.current = controls;

    // 展厅柔光
    scene.add(new THREE.HemisphereLight(0xffffff, 0xb8c2d0, 1.0));
    const key = new THREE.DirectionalLight(0xfffcf5, 1.15);
    key.position.set(4, 6.5, 4.5);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.bias = -0.0004;
    scene.add(key);

    const fill = new THREE.DirectionalLight(0xdbeafe, 0.45);
    fill.position.set(-4, 3, -3);
    scene.add(fill);

    // 展台网格
    const grid = new THREE.GridHelper(6, 24, 0x64748b, 0x334155);
    grid.position.y = -0.002;
    (grid.material as THREE.Material).transparent = true;
    (grid.material as THREE.Material).opacity = 0.25;
    scene.add(grid);
    gridRef.current = grid;

    // 柔和阴影台面
    const discGeo = new THREE.CylinderGeometry(2.6, 2.65, 0.04, 48);
    const discMat = new THREE.ShadowMaterial({ opacity: 0.22 });
    const disc = new THREE.Mesh(discGeo, discMat);
    disc.position.y = -0.02;
    disc.receiveShadow = true;
    scene.add(disc);

    const materials = createWhiteModelMaterials(initialThemeRef.current);
    materialsRef.current = materials;

    const ro = new ResizeObserver(() => {
      const cw = container.clientWidth;
      const ch = container.clientHeight;
      if (cw <= 0 || ch <= 0) return;
      camera.aspect = cw / ch;
      camera.updateProjectionMatrix();
      renderer.setSize(cw, ch);
    });
    ro.observe(container);

    let raf = 0;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      controls.update();
      renderer.render(scene, camera);
    };
    loop();

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      controls.dispose();
      if (previewGroupRef.current) disposeObjectGeometries(previewGroupRef.current);
      discGeo.dispose();
      discMat.dispose();
      materials.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  useEffect(() => {
    materialsRef.current?.setTheme(theme);
    materialsRef.current?.setMepHighlight(mepHighlight);
  }, [theme, mepHighlight]);

  useEffect(() => {
    const scene = sceneRef.current;
    const materials = materialsRef.current;
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    if (!scene || !materials || !camera || !controls) return;

    if (previewGroupRef.current) {
      scene.remove(previewGroupRef.current);
      disposeObjectGeometries(previewGroupRef.current);
      previewGroupRef.current = null;
    }

    const holder = new THREE.Group();

    // 若为墙面挂载件，在 Z=0 后方显示一块半透明基准参考墙板，直观验证贴墙原点
    if (asset.mountType === 'wall') {
      const refWallW = Math.max(1.4, mm(size.width) + 0.8);
      const refWallH = Math.max(1.4, mm(size.height) + 0.8);
      const wallGeo = new THREE.PlaneGeometry(refWallW, refWallH);
      const wallMat = new THREE.MeshStandardMaterial({
        color: 0x94a3b8,
        transparent: true,
        opacity: 0.14,
        side: THREE.DoubleSide,
      });
      const wallMesh = new THREE.Mesh(wallGeo, wallMat);
      const centerY =
        asset.pivotY === 'bottom' ? mm(size.height) / 2 : asset.pivotY === 'top' ? -mm(size.height) / 2 : 0;
      wallMesh.position.set(0, centerY, -0.004);
      holder.add(wallMesh);
    }

    const model = asset.build({ size, materials, showEdges: true });
    holder.add(model);

    // 原点坐标轴与 +Z 正向朝向箭头
    if (showAxes) {
      const axisLen = Math.max(0.28, Math.min(0.9, mm(Math.max(size.width, size.depth)) * 0.45));
      const axes = new THREE.AxesHelper(axisLen);
      holder.add(axes);

      const fwdArrow = new THREE.ArrowHelper(
        new THREE.Vector3(0, 0, 1),
        new THREE.Vector3(0, 0.01, asset.pivotZ === 'back' ? mm(size.depth) : mm(size.depth) / 2),
        Math.max(0.25, axisLen * 0.7),
        0x38bdf8,
        0.09,
        0.05
      );
      holder.add(fwdArrow);
    }

    // 包围盒 & 安全净距参考框
    if (showClearance) {
      const box = new THREE.Box3().setFromObject(model);
      if (!box.isEmpty()) {
        const bSize = new THREE.Vector3();
        const bCenter = new THREE.Vector3();
        box.getSize(bSize);
        box.getCenter(bCenter);

        const c = asset.clearance ?? {};
        const cw = bSize.x + mm((c.left ?? 0) + (c.right ?? 0));
        const cd = bSize.z + mm((c.front ?? 0) + (c.back ?? 0));
        const cx = bCenter.x + mm((c.right ?? 0) - (c.left ?? 0)) / 2;
        const cz = bCenter.z + mm((c.front ?? 0) - (c.back ?? 0)) / 2;

        const rectGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(cw, 0.015, cd));
        const rectLine = new THREE.LineSegments(rectGeo, materials.clearanceLine);
        rectLine.position.set(cx, box.min.y + 0.008, cz);
        holder.add(rectLine);
      }
    }

    scene.add(holder);
    previewGroupRef.current = holder;

    // 自动取景框定整个单体模型
    const box = new THREE.Box3().setFromObject(model);
    const center = new THREE.Vector3();
    const bSize = new THREE.Vector3();
    box.getCenter(center);
    box.getSize(bSize);
    const radius = Math.max(0.25, bSize.length() * 0.55);
    camera.position.set(center.x + radius * 2.1, center.y + radius * 1.45, center.z + radius * 2.35);
    controls.target.copy(center);
    controls.update();
  }, [asset, size, showAxes, showClearance]);

  return <div ref={containerRef} className="viewport-canvas" />;
};
