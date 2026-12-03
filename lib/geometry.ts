export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function rectContainsPoint(rect: Rect, point: Point) {
  return (
    point.x >= rect.x &&
    point.y >= rect.y &&
    point.x <= rect.x + rect.width &&
    point.y <= rect.y + rect.height
  );
}

export function rectsIntersect(a: Rect, b: Rect) {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

export function normalizeRect(start: Point, end: Point): Rect {
  return {
    x: Math.min(start.x, end.x),
    y: Math.min(start.y, end.y),
    width: Math.abs(start.x - end.x),
    height: Math.abs(start.y - end.y)
  };
}

export function formatDimension(value: number, unit: string) {
  return `${new Intl.NumberFormat("en", { maximumFractionDigits: 2 }).format(value)} ${unit}`;
}

export function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

/** Keep a module or cabinet inside the wall so a partial edge is not drawn past it. */
export function clipRectToWall<T extends Rect>(rect: T, wall: { width: number; height: number }): T | null {
  const left = Math.max(rect.x, 0);
  const top = Math.max(rect.y, 0);
  const right = Math.min(rect.x + rect.width, Math.max(wall.width, 0));
  const bottom = Math.min(rect.y + rect.height, Math.max(wall.height, 0));
  const width = right - left;
  const height = bottom - top;
  if (!(width > 0.5) || !(height > 0.5)) return null;
  if (left === rect.x && top === rect.y && width === rect.width && height === rect.height) return rect;
  return { ...rect, x: left, y: top, width, height };
}
