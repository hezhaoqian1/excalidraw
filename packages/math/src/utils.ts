export const PRECISION = 10e-5;

export const clamp = (value: number, min: number, max: number) => {
  return Math.min(Math.max(value, min), max);
};

export const round = (
  value: number,
  precision: number,
  func: "round" | "floor" | "ceil" = "round",
) => {
  const multiplier = Math.pow(10, precision);

  return Math[func]((value + Number.EPSILON) * multiplier) / multiplier;
};

export const roundToStep = (
  value: number,
  step: number,
  func: "round" | "floor" | "ceil" = "round",
): number => {
  if (!isFiniteNumber(value) || !isFiniteNumber(step) || step === 0) {
    return value;
  }
  const factor = 1 / step;
  if (!isFiniteNumber(factor)) {
    return value;
  }
  const result = Math[func](value * factor) / factor;
  return isFiniteNumber(result) ? result : value;
};

export const average = (a: number, b: number) => (a + b) / 2;

export const isFiniteNumber = (value: unknown): value is number => {
  return typeof value === "number" && Number.isFinite(value);
};

export const isCloseTo = (a: number, b: number, precision = PRECISION) =>
  Math.abs(a - b) < precision;
