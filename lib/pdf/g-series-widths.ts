/**
 * How wide each size column is: enough for its shapes' names side by side
 * (four names were cut off at a fixed width), at least 70, and together never
 * more than 42% of the page. Past that they shrink and the names wrap.
 */
export function familyWidths(families: { shapes: { name: string }[] }[], pageWidth: number): number[] {
  const need = families.map((f) => Math.max(70, f.shapes.reduce((w, sh) => w + Math.max(17, sh.name.length * 3.7), 0) + (f.shapes.length - 1) * 5 + 10));
  const total = need.reduce((a, b) => a + b, 0);
  const scale = Math.min(1, (pageWidth * 0.42) / total);
  return need.map((w) => w * scale);
}
