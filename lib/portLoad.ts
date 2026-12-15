import { calculateCabinetLayout } from "@/lib/calculations";
import { contentBounds, effectiveSheet, pageFrames, pageSizeMm, usableMargin, worldPerPdfMm } from "@/lib/sheet";
import type { Cabinet, LedWallProject, ModuleSettings, WallSettings } from "@/types/project";

/** Typical gigabit controller port budget, matching NovaLCT and LED Settings. */
export const PORT_PIXEL_LIMIT = 650_000;
const PORT_LOAD_ROW_MM = 4.2;
const PORT_LOAD_ABOVE_FOOTER_MM = 9;

export interface PortLoadCover {
  heightMm: number;
  fromPageBottomMm: number;
}

/** The white strip the PDF paints over the bottom of the page for the port bars. */
export function portLoadCoverMm(loadCount: number): PortLoadCover | null {
  if (loadCount <= 0) return null;
  const heightMm = loadCount * PORT_LOAD_ROW_MM + 1.4;
  return {
    heightMm,
    fromPageBottomMm: PORT_LOAD_ABOVE_FOOTER_MM + heightMm
  };
}

export interface PortLoadBand {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * World-space band where the PDF load bar covers the page.
 * Fit mode reserves this band, so the line sits on the bottom edge of the drawing.
 */
export function portLoadCoverBands(
  project: LedWallProject,
  options: { showDimensions?: boolean; showWatermark?: boolean; rowCount?: number } = {}
): PortLoadBand[] {
  const cover = portLoadCoverMm(options.rowCount ?? receivingPortLoads(project).length);
  if (!cover) return [];
  const sheet = effectiveSheet(project);
  const page = pageSizeMm(sheet);
  const frames = pageFrames(project);
  const showDimensions = options.showDimensions !== false;
  const showWatermark = options.showWatermark !== false;

  if (sheet.scaleMode === "fit" && frames.length === 1) {
    const placed = fittedPdfPlacement(project, {
      showDimensions,
      showWatermark,
      bottomReserveMm: cover.fromPageBottomMm
    });
    const pdfTop = page.height - cover.fromPageBottomMm;
    return [
      {
        x: (0 - placed.originX) / placed.pdfScale,
        y: (pdfTop - placed.originY) / placed.pdfScale,
        width: page.width / placed.pdfScale,
        height: cover.heightMm / placed.pdfScale
      }
    ];
  }

  const world = worldPerPdfMm(project);
  return frames.map((frame) => ({
    x: frame.x,
    y: frame.y + frame.height - cover.fromPageBottomMm * world,
    width: frame.width,
    height: cover.heightMm * world
  }));
}

export function fittedPdfPlacement(
  project: LedWallProject,
  options: { showDimensions: boolean; showWatermark: boolean; bottomReserveMm: number }
) {
  const sheet = effectiveSheet(project);
  const page = pageSizeMm(sheet);
  const margin = usableMargin(sheet, page);
  const bounds = contentBounds(project);
  const width = Math.max(bounds.maxX - bounds.minX, 1);
  const height = Math.max(bounds.maxY - bounds.minY, 1);
  const top = Math.max(margin, (options.showDimensions ? 20 : 12) + (options.showWatermark ? 6 : 0));
  const left = Math.max(margin, options.showDimensions ? 18 : margin);
  const bottom = Math.max(margin, options.bottomReserveMm);
  const contentW = Math.max(1, page.width - left - margin);
  const contentH = Math.max(1, page.height - top - bottom);
  const pdfScale = Math.min(contentW / width, contentH / height);
  // A tall stack is limited by the page height. Split the leftover width so the
  // walls stay centered, matching the canvas, instead of sitting on the left.
  const extraX = Math.max(0, contentW - width * pdfScale);
  return {
    pdfScale,
    originX: left + extraX / 2 - bounds.minX * pdfScale,
    originY: top - bounds.minY * pdfScale
  };
}
/** The bar turns red once a port is this close to the limit. */
export const PORT_PIXEL_NEAR_RATIO = 0.9;

export type PortLoadLevel = "ok" | "near" | "over";

export interface PortLoad {
  port: number;
  pixels: number;
  ratio: number;
  level: PortLoadLevel;
  pixelsKnown: boolean;
}

export function formatPixelCount(value: number) {
  return Math.max(0, Math.round(value))
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

export function portLoadLevel(ratio: number): PortLoadLevel {
  if (ratio > 1) return "over";
  if (ratio >= PORT_PIXEL_NEAR_RATIO) return "near";
  return "ok";
}

export function portLoadMessage(load: PortLoad) {
  const limit = formatPixelCount(PORT_PIXEL_LIMIT);
  if (!load.pixelsKnown) return `Set the module pixel size before checking Port ${load.port}.`;
  const pixels = formatPixelCount(load.pixels);
  if (load.level === "over") {
    return `Port ${load.port} data loop is ${pixels} pixels. That is over the ${limit} pixel range for one controller port.`;
  }
  if (load.level === "near") {
    return `Port ${load.port} data loop is ${pixels} pixels and is close to the ${limit} pixel range.`;
  }
  return null;
}

export function cabinetPixelCount(
  cabinet: Pick<Cabinet, "x" | "y" | "width" | "height">,
  wall: Pick<WallSettings, "width" | "height">,
  moduleSettings: ModuleSettings
) {
  if (moduleSettings.width <= 0 || moduleSettings.height <= 0 || moduleSettings.pixelWidth <= 0 || moduleSettings.pixelHeight <= 0) return 0;
  const left = Math.max(cabinet.x, 0);
  const top = Math.max(cabinet.y, 0);
  const right = Math.min(cabinet.x + cabinet.width, wall.width);
  const bottom = Math.min(cabinet.y + cabinet.height, wall.height);
  const width = Math.max(0, right - left);
  const height = Math.max(0, bottom - top);
  const pixelWidth = Math.round((width / moduleSettings.width) * moduleSettings.pixelWidth);
  const pixelHeight = Math.round((height / moduleSettings.height) * moduleSettings.pixelHeight);
  return Math.max(0, pixelWidth) * Math.max(0, pixelHeight);
}

export function receivingPortLoads(project: LedWallProject): PortLoad[] {
  const routes = project.routing?.routes ?? [];
  if (routes.length === 0) return [];
  const pixelsKnown =
    project.module.width > 0 && project.module.height > 0 && project.module.pixelWidth > 0 && project.module.pixelHeight > 0;
  const cabinets = calculateCabinetLayout(project.wall, project.module, project.cabinet);
  const byId = new Map(cabinets.map((cabinet) => [cabinet.id, cabinet]));
  const grouped = new Map<number, { pixels: number; seen: Set<string> }>();

  routes.forEach((route) => {
    const entry = grouped.get(route.port) ?? { pixels: 0, seen: new Set<string>() };
    route.cabinetIds.forEach((id) => {
      if (entry.seen.has(id)) return;
      entry.seen.add(id);
      const cabinet = byId.get(id);
      if (!cabinet) return;
      entry.pixels += cabinetPixelCount(cabinet, project.wall, project.module);
    });
    grouped.set(route.port, entry);
  });

  return [...grouped.entries()]
    .sort((left, right) => left[0] - right[0])
    .map(([port, entry]) => {
      const ratio = pixelsKnown ? entry.pixels / PORT_PIXEL_LIMIT : 0;
      return {
        port,
        pixels: entry.pixels,
        ratio,
        level: pixelsKnown ? portLoadLevel(ratio) : "ok",
        pixelsKnown
      };
    });
}
