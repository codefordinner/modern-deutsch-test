export const DEFAULT_SRS_WEIGHTS = Object.freeze([60, 15, 10, 5, 10] as const);
export const SRS_BOX_COUNT = DEFAULT_SRS_WEIGHTS.length;
export const MAX_BOX_WEIGHT = 1000;

export function sanitizeWeights(raw: unknown): number[] | null {
  if (!Array.isArray(raw) || raw.length !== SRS_BOX_COUNT) return null;
  if (
    !raw.every(
      (value) =>
        typeof value === "number" &&
        Number.isFinite(value) &&
        value >= 0 &&
        value <= MAX_BOX_WEIGHT,
    )
  )
    return null;
  return raw.some((value) => value > 0) ? [...raw] : null;
}
