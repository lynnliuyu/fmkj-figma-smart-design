import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createPoweredResidenceFxController } from '../src/assets/poweredEffects';
import { createSceneInteractionFxOverlay } from '../src/assets/poweredEffectsLifecycle';
import { createHoloHudRingShaderMaterial } from '../src/assets/poweredFxShaders';
import { getAssetDefinition } from '../src/assets/registry';
import { createWhiteModelMaterials } from '../src/core/materials';
import { buildThreeFloorPlan, compileFloorPlan } from '../src/core/sceneCompiler';
import { DEMO_FLOOR_PLANS } from '../src/demos';
import { getZonePreset } from '../src/presets';
import { createBlueprintMorphController } from '../src/smart/blueprintMorph3D';
import { createFirstPersonCeilingController } from '../src/smart/firstPersonCeiling3D';
import { createFirstPersonLuxuryStageController } from '../src/smart/firstPersonLuxuryStage3D';
import { createCarHomeFxController } from '../src/smart/vehicleFxShaders';
import { createSandboxPedestal, createStudioBackdrop } from '../src/smart/sandboxPedestal3D';
import { createSmartEffectsController } from '../src/smart/smartEffects3D';
import { deriveSmartHomeState } from '../src/smart/smartHomeEngine';
import { createWeatherSystem } from '../src/smart/weatherSystem3D';
import { createShowcaseHoloPedestal } from '../src/viewer/showcaseHoloPedestal';

const THREE_INCLUDE_RE = /^[ \t]*#include +<([\w\d./]+)>/gm;
const ANY_INCLUDE_RE = /#include\b/;
const ANY_DIRECTIVE_RE = /#(include|define|ifdef|ifndef|if|else|elif|endif|extension|pragma|version)\b/;
const LINE_START_DIRECTIVE_RE = /^[ \t]*#(include|define|ifdef|ifndef|if|else|elif|endif|extension|pragma|version)\b/;

function resolveThreeIncludes(glsl: string): { expanded: string; missingChunks: string[] } {
  const missingChunks: string[] = [];
  const chunks = THREE.ShaderChunk as Record<string, string | undefined>;
  const expanded = glsl.replace(THREE_INCLUDE_RE, (_m, chunkName: string) => {
    const body = chunks[chunkName];
    if (body === undefined) {
      missingChunks.push(chunkName);
      return '';
    }
    return body;
  });
  return { expanded, missingChunks };
}

function assertValidGlslSource(label: string, glsl: string): void {
  expect(glsl, `${label}: missing void main()`).toMatch(/\bvoid\s+main\s*\(/);

  // Every preprocessor directive must start on its own line; #include must not share a line with code/braces
  for (const [idx, line] of glsl.split('\n').entries()) {
    const codeOnly = line.replace(/\/\/.*$/, '');
    if (ANY_DIRECTIVE_RE.test(codeOnly)) {
      expect(
        LINE_START_DIRECTIVE_RE.test(codeOnly),
        `${label} line ${idx + 1}: GLSL preprocessor directive must start at beginning of line: "${line}"`,
      ).toBe(true);
    }
    if (ANY_INCLUDE_RE.test(codeOnly)) {
      expect(
        /^[ \t]*#include +<[\w\d./]+>[ \t]*$/.test(codeOnly),
        `${label} line ${idx + 1}: #include must be alone on its own line: "${line}"`,
      ).toBe(true);
    }
  }

  // Three.js include expansion must leave zero unexpanded #include directives
  const { expanded, missingChunks } = resolveThreeIncludes(glsl);
  expect(missingChunks, `${label}: unknown Three.js ShaderChunk(s)`).toEqual([]);
  expect(expanded, `${label}: unexpanded #include left in GLSL`).not.toMatch(ANY_INCLUDE_RE);

  // Balanced braces & parentheses
  let braces = 0;
  let parens = 0;
  for (const ch of glsl) {
    if (ch === '{') braces++;
    else if (ch === '}') braces--;
    else if (ch === '(') parens++;
    else if (ch === ')') parens--;
    expect(braces, `${label}: negative brace balance`).toBeGreaterThanOrEqual(0);
    expect(parens, `${label}: negative paren balance`).toBeGreaterThanOrEqual(0);
  }
  expect(braces, `${label}: unbalanced curly braces`).toBe(0);
  expect(parens, `${label}: unbalanced parentheses`).toBe(0);
}

function collectShaderMaterials(roots: THREE.Object3D[]): Array<{ label: string; mat: THREE.ShaderMaterial }> {
  const seen = new Set<THREE.ShaderMaterial>();
  const out: Array<{ label: string; mat: THREE.ShaderMaterial }> = [];
  for (const root of roots) {
    root.traverse((obj) => {
      const m = (obj as THREE.Mesh).material;
      if (!m) return;
      const list = Array.isArray(m) ? m : [m];
      for (const mat of list) {
        if (mat instanceof THREE.ShaderMaterial && !seen.has(mat)) {
          seen.add(mat);
          out.push({ label: `${root.name || 'root'}/${obj.name || obj.type}`, mat });
        }
      }
    });
  }
  return out;
}

describe('All active twin-3d ShaderMaterial GLSL sources are syntactically well-formed and expand all #include chunks', () => {
  it('validates every runtime ShaderMaterial across blueprint morph (apple & warm), smart FX, backdrop, pedestal, weather, vehicles, luxury stage, and showcase', () => {
    const plan180 = DEMO_FLOOR_PLANS.find((p) => p.meta.id === 'villa_garage_180')!;
    const compiled = compileFloorPlan(plan180, { getAsset: getAssetDefinition, getPreset: getZonePreset });
    const state = deriveSmartHomeState(compiled);
    const materials = createWhiteModelMaterials();
    const built = buildThreeFloorPlan(compiled, materials);
    const scene = new THREE.Scene();

    const morphApple = createBlueprintMorphController(compiled, { paperStyle: 'apple' });
    const morphWarm = createBlueprintMorphController(compiled, { paperStyle: 'warm' });
    const smartFx = createSmartEffectsController(compiled, { heroMode: false, qualityTier: 'high' });
    smartFx.update(state, 0.016, 1.0, 'night', new Set(), undefined, true);
    const backdrop = createStudioBackdrop();
    const pedestal = createSandboxPedestal(compiled);
    const weather = createWeatherSystem(compiled);
    const fpCeiling = createFirstPersonCeilingController(compiled);
    const luxuryStage = createFirstPersonLuxuryStageController(compiled);
    const residenceFx = createPoweredResidenceFxController(compiled, built, smartFx.root);
    const carHomeFx = createCarHomeFxController(compiled, built);
    const interactionFx = createSceneInteractionFxOverlay(scene);
    const holoPedestal = createShowcaseHoloPedestal();
    const hudRingMat = createHoloHudRingShaderMaterial({ coreColor: 0x38d9ff, haloColor: 0x1e90ff, opacity: 0.7 });

    const roots: THREE.Object3D[] = [
      built.root,
      morphApple.root,
      morphWarm.root,
      smartFx.root,
      backdrop.root,
      pedestal.root,
      weather.root,
      fpCeiling.root,
      luxuryStage.root,
      residenceFx.root,
      carHomeFx.root,
      interactionFx.root,
      holoPedestal.root,
    ];
    const shaderMats = collectShaderMaterials(roots);
    shaderMats.push({ label: 'hudRingMat', mat: hudRingMat });

    expect(shaderMats.length).toBeGreaterThanOrEqual(20);
    for (const { label, mat } of shaderMats) {
      assertValidGlslSource(`${label}[vert]`, mat.vertexShader);
      assertValidGlslSource(`${label}[frag]`, mat.fragmentShader);
    }

    hudRingMat.dispose();
    holoPedestal.dispose();
    interactionFx.dispose();
    carHomeFx.dispose();
    residenceFx.dispose();
    luxuryStage.dispose();
    fpCeiling.dispose();
    weather.dispose();
    pedestal.dispose();
    backdrop.dispose();
    smartFx.dispose();
    morphWarm.dispose();
    morphApple.dispose();
    built.disposeDynamicMaterials();
    materials.dispose();
  });

  it('statically guarantees zero inline #include directives sharing a line with code in twin-3d/src', () => {
    const srcDir = path.resolve(__dirname, '../src');
    const walk = (dir: string): string[] =>
      fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
        entry.isDirectory()
          ? walk(path.join(dir, entry.name))
          : entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')
            ? [path.join(dir, entry.name)]
            : [],
      );

    const violations: string[] = [];
    for (const file of walk(srcDir)) {
      const lines = fs.readFileSync(file, 'utf8').split('\n');
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (!/#include\s*</.test(line) || line.includes('.replace(')) continue;
        // Strip outer string literal delimiters when #include is at start/end of a JS string
        const trimmed = line.trim();
        const atStart = /^[`'" \t]*#include +<[\w\d./]+>(\\n|[`'",;)\s]*$)/.test(trimmed);
        const afterEscapedNl = /\\n#include +<[\w\d./]+>(\\n|[`'",;)\s]*$)/.test(trimmed);
        if (!atStart && !afterEscapedNl) {
          violations.push(`${path.relative(srcDir, file)}:${i + 1}: ${trimmed}`);
        }
      }
    }
    expect(violations).toEqual([]);
  });
});
