export function inchesToCentimetres(value: string): string {
  return value
    .split(/\s*[-–]\s*/)
    .map((part) => String(Number((Number(part) * 2.54).toFixed(2))))
    .join("–");
}
