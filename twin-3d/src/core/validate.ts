export interface ValidationIssue {
  path: (string | number)[];
  message: string;
}

export type SafeParseResult<T> =
  | { success: true; data: T }
  | { success: false; error: { issues: ValidationIssue[] } };

export type Validator<T = unknown> = (
  value: unknown,
  path: (string | number)[],
  issues: ValidationIssue[],
) => T;

export interface SchemaLike<T> {
  safeParse(value: unknown): SafeParseResult<T>;
  _v: Validator<T>;
}

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const fail = (issues: ValidationIssue[], path: (string | number)[], message: string): never => {
  issues.push({ path, message });
  return undefined as never;
};

export const vAny: Validator<unknown> = (v) => v;

export const vStr = (min1 = false): Validator<string> => (v, p, issues) =>
  typeof v === 'string' && (!min1 || v.length > 0)
    ? v
    : fail(issues, p, min1 ? 'Expected non-empty string' : 'Expected string');

export const vBool: Validator<boolean> = (v, p, issues) =>
  typeof v === 'boolean' ? v : fail(issues, p, 'Expected boolean');

export const vNum = (opts?: { positive?: boolean; min?: number; max?: number; finite?: boolean }): Validator<number> =>
  (v, p, issues) => {
    if (typeof v !== 'number' || Number.isNaN(v)) return fail(issues, p, 'Expected number');
    if (opts?.finite !== false && !Number.isFinite(v)) return fail(issues, p, 'Expected finite number');
    if (opts?.positive && !(v > 0)) return fail(issues, p, 'Expected positive number');
    if (opts?.min !== undefined && v < opts.min) return fail(issues, p, `Expected >= ${opts.min}`);
    if (opts?.max !== undefined && v > opts.max) return fail(issues, p, `Expected <= ${opts.max}`);
    return v;
  };

export const vLit = <T extends string | number | boolean>(lit: T): Validator<T> => (v, p, issues) =>
  v === lit ? (v as T) : fail(issues, p, `Expected ${String(lit)}`);

export const vEnum = <T extends string>(values: readonly T[]): Validator<T> => {
  const set = new Set<unknown>(values);
  return (v, p, issues) => (set.has(v) ? (v as T) : fail(issues, p, `Expected one of ${values.join('|')}`));
};

export const vPrim: Validator<number | string | boolean> = (v, p, issues) =>
  typeof v === 'number' || typeof v === 'string' || typeof v === 'boolean'
    ? v
    : fail(issues, p, 'Expected number, string, or boolean');

export const vVec2: Validator<[number, number]> = (v, p, issues) => {
  if (!Array.isArray(v) || v.length !== 2 || typeof v[0] !== 'number' || typeof v[1] !== 'number' || !Number.isFinite(v[0]) || !Number.isFinite(v[1])) {
    return fail(issues, p, 'Expected [number, number]');
  }
  return [v[0], v[1]];
};

export const vOpt = <T>(inner: Validator<T>): Validator<T | undefined> => (v, p, issues) =>
  v === undefined ? undefined : inner(v, p, issues);

export const vNullOpt = <T>(inner: Validator<T>): Validator<T | null | undefined> => (v, p, issues) =>
  v === undefined || v === null ? v : inner(v, p, issues);

export const vNullishToUndef = <T>(inner: Validator<T>): Validator<T | undefined> => (v, p, issues) =>
  v === undefined || v === null ? undefined : inner(v, p, issues);

export const vArr = <T>(item: Validator<T>, minLen = 0): Validator<T[]> => (v, p, issues) => {
  if (!Array.isArray(v)) return fail(issues, p, 'Expected array');
  if (v.length < minLen) return fail(issues, p, `Expected at least ${minLen} item(s)`);
  const out = new Array<T>(v.length);
  for (let i = 0; i < v.length; i++) out[i] = item(v[i], [...p, i], issues);
  return out;
};

export const vRec = <T>(val: Validator<T>): Validator<Record<string, T>> => (v, p, issues) => {
  if (!isObj(v)) return fail(issues, p, 'Expected record object');
  const out: Record<string, T> = {};
  for (const [k, raw] of Object.entries(v)) out[k] = val(raw, [...p, k], issues);
  return out;
};

export const vObj = (shape: Record<string, Validator<unknown>>): Validator<Record<string, unknown>> =>
  (v, p, issues) => {
    if (!isObj(v)) return fail(issues, p, 'Expected object');
    const out: Record<string, unknown> = {};
    for (const [k, fieldV] of Object.entries(shape)) {
      const parsed = fieldV(v[k], [...p, k], issues);
      if (parsed !== undefined) out[k] = parsed;
    }
    return out;
  };

export const vUnion = (
  discKey: string,
  variants: Record<string, Validator<unknown>>,
): Validator<Record<string, unknown>> => (v, p, issues) => {
  if (!isObj(v)) return fail(issues, p, 'Expected object');
  const tag = v[discKey];
  const variant = typeof tag === 'string' ? variants[tag] : undefined;
  if (!variant) return fail(issues, [...p, discKey], `Invalid ${discKey}: ${String(tag)}`);
  return variant(v, p, issues) as Record<string, unknown>;
};

export function createSchema<T>(validator: Validator<unknown>): SchemaLike<T> {
  return {
    _v: validator as Validator<T>,
    safeParse(value: unknown): SafeParseResult<T> {
      const issues: ValidationIssue[] = [];
      const data = validator(value, [], issues) as T;
      return issues.length === 0 ? { success: true, data } : { success: false, error: { issues } };
    },
  };
}
