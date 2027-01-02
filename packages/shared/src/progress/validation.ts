export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export const count = (value: unknown): number =>
  typeof value === "number" && Number.isFinite(value) && value >= 0
    ? Math.floor(value)
    : 0;

const forbiddenKeys = new Set(["__proto__", "constructor", "prototype"]);

export const validKey = (key: unknown): key is string =>
  typeof key === "string" && key.length > 0 && key.length <= 200 && !forbiddenKeys.has(key);
