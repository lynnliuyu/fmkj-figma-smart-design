import { describe, expect, it } from 'vitest';
import { clamp, smoothstep } from '../src/core/geometryUtils';

describe('geometryUtils math contracts: clamp & smoothstep (#423)', () => {
  it('enforces deterministic clamp boundary semantics (ordered, reversed, ±Infinity, NaN)', () => {
    // Ordered interval [min, max]
    expect(clamp(0.5, 0, 1)).toBe(0.5);
    expect(clamp(-2, 0, 1)).toBe(0);
    expect(clamp(3, 0, 1)).toBe(1);
    expect(clamp(-Infinity, 0, 1)).toBe(0);
    expect(clamp(Infinity, 0, 1)).toBe(1);

    // Reversed interval min > max: explicit upper-bound precedence -> returns max
    expect(clamp(0.5, 1, 0)).toBe(0);
    expect(clamp(Infinity, 1, 0)).toBe(0);
    expect(clamp(-Infinity, 1, 0)).toBe(0);

    // NaN propagation
    expect(Number.isNaN(clamp(Number.NaN, 0, 1))).toBe(true);
    expect(Number.isNaN(clamp(0.5, Number.NaN, 1))).toBe(true);
    expect(Number.isNaN(clamp(0.5, 0, Number.NaN))).toBe(true);
  });

  it('enforces deterministic smoothstep boundary semantics (standard, degenerate, narrow, reversed, NaN)', () => {
    // Standard ascending interval
    expect(smoothstep(0, 1, -0.5)).toBe(0);
    expect(smoothstep(0, 1, 0)).toBe(0);
    expect(smoothstep(0, 1, 0.5)).toBe(0.5);
    expect(smoothstep(0, 1, 1)).toBe(1);
    expect(smoothstep(0, 1, 1.5)).toBe(1);

    // Degenerate point interval edge0 === edge1: Heaviside step limit (x < edge0 ? 0 : 1)
    expect(smoothstep(1, 1, 0.999)).toBe(0);
    expect(smoothstep(1, 1, 1)).toBe(1);
    expect(smoothstep(1, 1, 1.001)).toBe(1);

    // Narrow interval: exact Hermite without artificial 1e-5 denominator distortion
    expect(smoothstep(0, 1e-6, 5e-7)).toBeCloseTo(0.5, 12);

    // Reversed interval edge0 > edge1: symmetric descending ramp
    expect(smoothstep(1, 0, 0.5)).toBe(0.5);
    expect(smoothstep(1, 0, 1)).toBe(0);
    expect(smoothstep(1, 0, 0)).toBe(1);

    // Strict NaN propagation on every parameter (including degenerate interval)
    expect(Number.isNaN(smoothstep(1, 1, Number.NaN))).toBe(true);
    expect(Number.isNaN(smoothstep(0, Number.NaN, 0.5))).toBe(true);
    expect(Number.isNaN(smoothstep(Number.NaN, 1, 0.5))).toBe(true);
    expect(Number.isNaN(smoothstep(0, 1, Number.NaN))).toBe(true);
  });
});
