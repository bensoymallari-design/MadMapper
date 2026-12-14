import { calculateCabinetLayout, calculateLayoutMetrics } from "@/lib/calculations";
import type { LedWallProject } from "@/types/project";

export const TEST_VIDEO_FPS = 30;
export const TEST_VIDEO_SECONDS = 16;

const SPECTRUM = ["#ff0000", "#ff7f00", "#ffff00", "#00e000", "#00ffff", "#0040ff", "#d000ff", "#ff4f9a"];

export interface TestCabinet {
  index: number;
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: 0 | 90 | 180 | 270;
}

export interface ResolumeTestLayout {
  width: number;
  height: number;
  fileWidth: number;
  fileHeight: number;
  columns: number;
  rows: number;
  modulePixelWidth: number;
  modulePixelHeight: number;
  cabinets: TestCabinet[];
}

export type VideoFlowArrange = "spatial" | "chain";

/** wall = original screen shape (panels as built). processor = divided/stacked canvas for the LED processor. */
export type VideoOutputShape = "wall" | "processor";

/**
 * stack = Loop 2 under Loop 1 (classic divided mapping).
 * continue = Loop 2 starts after the end of Loop 1 on the same strip.
 */
export type VideoLoopJoin = "stack" | "continue";

export interface VideoFlowLayer {
  id: string;
  cabinetIndexes: number[];
}

export interface TestVideoOptions {
  maxSliceWidth?: number;
  flows?: VideoFlowLayer[];
  arrange?: VideoFlowArrange;
  /** Defaults to wall so the MP4 matches the physical screen; processor stacks mapping layers. */
  outputShape?: VideoOutputShape;
  /**
   * continue = place Loop 2 beside Loop 1 (4 wall rows → 2 video rows tall, wider).
   * stack = place Loop 2 under Loop 1 (taller).
   */
  loopJoin?: VideoLoopJoin;
}

export function resolumeTestLayout(project: LedWallProject): ResolumeTestLayout | null {
  const moduleSettings = project.module;
  if (moduleSettings.width <= 0 || moduleSettings.height <= 0 || moduleSettings.pixelWidth <= 0 || moduleSettings.pixelHeight <= 0) return null;
  const metrics = calculateLayoutMetrics(project.wall, moduleSettings, project.modules);
  if (metrics.wallPixelWidth < 2 || metrics.wallPixelHeight < 2 || metrics.columns < 1 || metrics.rows < 1) return null;

  const scaleX = moduleSettings.pixelWidth / moduleSettings.width;
  const scaleY = moduleSettings.pixelHeight / moduleSettings.height;
  const width = metrics.wallPixelWidth;
  const height = metrics.wallPixelHeight;
  const stepX = Math.max(1, Math.round(moduleSettings.pixelWidth));
  const stepY = Math.max(1, Math.round(moduleSettings.pixelHeight));
  const snapPixel = (pixels: number, step: number, limit: number) => clamp(Math.round(pixels / step) * step, 0, limit);
  const cabinets = calculateCabinetLayout(project.wall, moduleSettings, project.cabinet)
    .map((cabinet) => {
      const x = snapPixel(cabinet.x * scaleX, stepX, width);
      const y = snapPixel(cabinet.y * scaleY, stepY, height);
      const right = snapPixel((cabinet.x + cabinet.width) * scaleX, stepX, width);
      const bottom = snapPixel((cabinet.y + cabinet.height) * scaleY, stepY, height);
      return {
        index: cabinet.index,
        id: cabinet.id,
        x,
        y,
        width: right - x,
        height: bottom - y,
        rotation: cabinet.rotation
      };
    })
    .filter((cabinet) => cabinet.width >= 2 && cabinet.height >= 2);

  return {
    width,
    height,
    fileWidth: width + (width % 2),
    fileHeight: height + (height % 2),
    columns: metrics.columns,
    rows: metrics.rows,
    modulePixelWidth: moduleSettings.pixelWidth,
    modulePixelHeight: moduleSettings.pixelHeight,
    cabinets
  };
}

/**
 * True when the module's millimeter aspect and pixel aspect point opposite ways
 * (for example a tall physical module with a wide pixel size). That makes a
 * portrait wall export as a landscape Resolume card.
 */
export function modulePixelAspectMismatch(project: LedWallProject) {
  const { width, height, pixelWidth, pixelHeight } = project.module;
  if (width <= 0 || height <= 0 || pixelWidth <= 0 || pixelHeight <= 0) return false;
  if (width === height || pixelWidth === pixelHeight) return false;
  const physicalPortrait = height > width;
  const pixelPortrait = pixelHeight > pixelWidth;
  return physicalPortrait !== pixelPortrait;
}

export function flowsFromReceivingRoutes(project: LedWallProject): VideoFlowLayer[] {
  const layout = resolumeTestLayout(project);
  if (!layout) return [];
  const byId = new Map(layout.cabinets.map((cabinet) => [cabinet.id, cabinet.index]));
  return (project.routing?.routes ?? [])
    .map((route, index) => ({
      id: route.id || `route-loop-${index + 1}`,
      cabinetIndexes: route.cabinetIds.map((id) => byId.get(id)).filter((value): value is number => typeof value === "number")
    }))
    .filter((layer) => layer.cabinetIndexes.length > 0);
}

/**
 * Split cabinet rows into route loops. Each band of `rowsPerLoop` physical
 * cabinet rows becomes one continuous loop in serpentine order (row 1 L→R,
 * row 2 R→L, …) so the path does not jump back to the start of the next row.
 * With arrange "chain", each loop becomes one horizontal row on the processor
 * canvas — e.g. 4 cabinet rows with rowsPerLoop=2 folds into 2 single-row layers.
 */
export function flowsFromCabinetRowBands(project: LedWallProject, rowsPerLoop = 1): VideoFlowLayer[] {
  const layout = resolumeTestLayout(project);
  if (!layout || layout.cabinets.length === 0) return [];
  const rowsPer = Math.max(1, Math.round(rowsPerLoop) || 1);
  const rowYs = [...new Set(layout.cabinets.map((cabinet) => cabinet.y))].sort((left, right) => left - right);
  const layers: VideoFlowLayer[] = [];
  for (let start = 0; start < rowYs.length; start += rowsPer) {
    const bandYs = rowYs.slice(start, start + rowsPer);
    const ordered = orderCabinetsSerpentine(
      layout.cabinets.filter((cabinet) => bandYs.includes(cabinet.y)),
      bandYs
    );
    if (ordered.length === 0) continue;
    layers.push({
      id: `row-loop-${layers.length + 1}`,
      cabinetIndexes: ordered.map((cabinet) => cabinet.index)
    });
  }
  return layers;
}

/** Within a row band: even rows left→right, odd rows right→left (continuous U-turn). */
function orderCabinetsSerpentine(cabinets: TestCabinet[], bandYs: number[]) {
  const ordered: TestCabinet[] = [];
  bandYs.forEach((y, rowInBand) => {
    const rowCabinets = cabinets.filter((cabinet) => cabinet.y === y).sort((left, right) => left.x - right.x);
    if (rowInBand % 2 === 1) rowCabinets.reverse();
    ordered.push(...rowCabinets);
  });
  return ordered;
}

function cabinetRowYs(layout: ResolumeTestLayout) {
  return [...new Set(layout.cabinets.map((cabinet) => cabinet.y))].sort((left, right) => left - right);
}

function bandYsForCabinet(layout: ResolumeTestLayout, cabinetIndex: number, rowsPerLoop: number) {
  const rowsPer = Math.max(1, Math.round(rowsPerLoop) || 1);
  const rowYs = cabinetRowYs(layout);
  const cabinet = layout.cabinets.find((item) => item.index === cabinetIndex);
  if (!cabinet) return [] as number[];
  const rowIndex = rowYs.indexOf(cabinet.y);
  if (rowIndex < 0) return [] as number[];
  const start = Math.floor(rowIndex / rowsPer) * rowsPer;
  return rowYs.slice(start, start + rowsPer);
}

/**
 * Full serpentine cabinet order for the band that contains `cabinetIndex`
 * (same sizing as Build row loops / rows-per-loop).
 */
export function serpentineBandForCabinet(project: LedWallProject, cabinetIndex: number, rowsPerLoop = 1): number[] {
  const layout = resolumeTestLayout(project);
  if (!layout) return [];
  const bandYs = bandYsForCabinet(layout, cabinetIndex, rowsPerLoop);
  if (bandYs.length === 0) return [];
  return orderCabinetsSerpentine(
    layout.cabinets.filter((cabinet) => bandYs.includes(cabinet.y)),
    bandYs
  ).map((cabinet) => cabinet.index);
}

/**
 * True when the loop already includes every cabinet on the first physical row
 * of its band, so the user can "end" that row and keep the next row on the
 * same loop (serpentine), matching Build row loops.
 */
export function loopFinishedFirstRowOfBand(project: LedWallProject, cabinetIndexes: number[], rowsPerLoop = 1) {
  const layout = resolumeTestLayout(project);
  if (!layout || cabinetIndexes.length === 0) return false;
  const bandYs = bandYsForCabinet(layout, cabinetIndexes[0], rowsPerLoop);
  if (bandYs.length === 0) return false;
  const firstRow = layout.cabinets.filter((cabinet) => cabinet.y === bandYs[0]).map((cabinet) => cabinet.index);
  if (firstRow.length === 0) return false;
  const selected = new Set(cabinetIndexes);
  return firstRow.every((index) => selected.has(index));
}

/** Split all cabinet rows evenly across `loopCount` route loops. */
export function flowsFromCabinetRowSplit(project: LedWallProject, loopCount: number): VideoFlowLayer[] {
  const layout = resolumeTestLayout(project);
  if (!layout || layout.cabinets.length === 0) return [];
  const rowYs = [...new Set(layout.cabinets.map((cabinet) => cabinet.y))];
  const loops = Math.max(1, Math.min(rowYs.length, Math.round(loopCount) || 1));
  const rowsPerLoop = Math.max(1, Math.ceil(rowYs.length / loops));
  return flowsFromCabinetRowBands(project, rowsPerLoop);
}

export function cabinetRowCount(project: LedWallProject) {
  const layout = resolumeTestLayout(project);
  if (!layout) return 0;
  return new Set(layout.cabinets.map((cabinet) => cabinet.y)).size;
}

export interface TestVideoPlan {
  slices: ResolumeTestLayout[];
  contentWidth: number;
  contentHeight: number;
  fileWidth: number;
  fileHeight: number;
  divided: boolean;
  mode: "wall" | "auto" | "cabinet";
  outputShape: VideoOutputShape;
  flows: VideoFlowLayer[];
  loopJoin: VideoLoopJoin;
}

function normalizeOptions(options?: number | TestVideoOptions): TestVideoOptions {
  if (typeof options === "number") return { maxSliceWidth: options, outputShape: "processor", loopJoin: "stack" };
  return options ?? {};
}

/**
 * Plan the Resolume test MP4.
 *
 * - wall (default): one card at the original screen pixel size so the wall
 *   panels look like the built layout (PROTEC signal-patch / screen view).
 * - processor: divide into route-loop slices; join with stack (L2 under L1) or
 *   continue (L2 after the end of L1 on the same strip).
 */
export function planResolumeTestVideo(project: LedWallProject, options?: number | TestVideoOptions): TestVideoPlan | null {
  const layout = resolumeTestLayout(project);
  if (!layout) return null;
  const opts = normalizeOptions(options);
  const flows = (opts.flows ?? []).filter((layer) => layer.cabinetIndexes.length > 0);
  const outputShape: VideoOutputShape = opts.outputShape ?? "wall";
  const loopJoin: VideoLoopJoin = opts.loopJoin ?? (flows.length > 0 ? "continue" : "stack");

  if (outputShape === "wall") {
    return {
      slices: [layout],
      contentWidth: layout.width,
      contentHeight: layout.height,
      fileWidth: layout.fileWidth,
      fileHeight: layout.fileHeight,
      divided: false,
      mode: "wall",
      outputShape,
      flows,
      loopJoin: "stack"
    };
  }

  if (flows.length > 0) {
    const parts = flows.map((layer) => sliceFromFlow(layout, layer.cabinetIndexes, opts.arrange ?? "spatial"));
    if (parts.length === 0) return null;
    // One output video: attach the next loop to the end of the first (or under it),
    // then paint a single test card across the combined canvas.
    const join = loopJoin;
    const merged = joinFlowSlices(parts, join);
    return {
      slices: [merged],
      contentWidth: merged.width,
      contentHeight: merged.height,
      fileWidth: merged.width + (merged.width % 2),
      fileHeight: merged.height + (merged.height % 2),
      divided: false,
      mode: "cabinet",
      outputShape,
      flows,
      loopJoin: join
    };
  }

  const slices = autoSlices(layout, opts.maxSliceWidth ?? Number.POSITIVE_INFINITY);
  if (slices.length === 0) return null;
  const contentWidth = Math.max(...slices.map((slice) => slice.width));
  const contentHeight = slices.reduce((sum, slice) => sum + slice.height, 0);
  return {
    slices,
    contentWidth,
    contentHeight,
    fileWidth: contentWidth + (contentWidth % 2),
    fileHeight: contentHeight + (contentHeight % 2),
    divided: slices.length > 1,
    mode: "auto",
    outputShape,
    flows,
    loopJoin: "stack"
  };
}

/** Place loop slices into one layout so the MP4 is a single continuous video. */
function joinFlowSlices(parts: ResolumeTestLayout[], join: VideoLoopJoin): ResolumeTestLayout {
  if (parts.length === 1) return parts[0];
  let offsetX = 0;
  let offsetY = 0;
  let width = 0;
  let height = 0;
  const cabinets: TestCabinet[] = [];
  parts.forEach((part) => {
    part.cabinets.forEach((cabinet) => {
      cabinets.push({ ...cabinet, x: cabinet.x + offsetX, y: cabinet.y + offsetY });
    });
    if (join === "continue") {
      width = offsetX + part.width;
      height = Math.max(height, part.height);
      offsetX += part.width;
    } else {
      width = Math.max(width, part.width);
      height = offsetY + part.height;
      offsetY += part.height;
    }
  });
  const base = parts[0];
  return {
    ...base,
    width: Math.max(2, width),
    height: Math.max(2, height),
    fileWidth: Math.max(2, width),
    fileHeight: Math.max(2, height),
    cabinets
  };
}

function autoSlices(layout: ResolumeTestLayout, maxSliceWidth: number) {
  const limit = Math.max(2, Math.round(maxSliceWidth) || layout.width);
  return sliceRanges(layout, limit).map((range) => sliceLayout(layout, range.x, range.width));
}

function sliceRanges(layout: ResolumeTestLayout, maxWidth: number) {
  const columns = columnSpans(layout);
  const ranges: Array<{ x: number; width: number }> = [];
  let start = columns[0]?.x ?? 0;
  let end = start;
  columns.forEach((column) => {
    if (end > start && column.right - start > maxWidth) {
      ranges.push({ x: start, width: end - start });
      start = column.x;
      end = start;
    }
    end = Math.max(end, column.right);
  });
  if (end > start) ranges.push({ x: start, width: end - start });
  if (ranges.length === 0) ranges.push({ x: 0, width: layout.width });
  return ranges;
}

function columnSpans(layout: ResolumeTestLayout) {
  if (layout.cabinets.length === 0) {
    const step = Math.max(1, layout.modulePixelWidth);
    const spans: Array<{ x: number; right: number }> = [];
    for (let x = 0; x < layout.width; x += step) spans.push({ x, right: Math.min(layout.width, x + step) });
    return spans;
  }
  const byX = new Map<number, number>();
  layout.cabinets.forEach((cabinet) => {
    byX.set(cabinet.x, Math.max(byX.get(cabinet.x) ?? 0, cabinet.x + cabinet.width));
  });
  return [...byX.entries()].sort((left, right) => left[0] - right[0]).map(([x, right]) => ({ x, right }));
}

function sliceLayout(layout: ResolumeTestLayout, sourceX: number, width: number): ResolumeTestLayout {
  const right = sourceX + width;
  return {
    ...layout,
    width,
    height: layout.height,
    fileWidth: width,
    fileHeight: layout.height,
    cabinets: layout.cabinets
      .filter((cabinet) => cabinet.x >= sourceX && cabinet.x < right)
      .map((cabinet) => ({ ...cabinet, x: cabinet.x - sourceX }))
  };
}

function sliceFromFlow(layout: ResolumeTestLayout, cabinetIndexes: number[], arrange: VideoFlowArrange): ResolumeTestLayout {
  const byIndex = new Map(layout.cabinets.map((cabinet) => [cabinet.index, cabinet]));
  const ordered = cabinetIndexes.map((index) => byIndex.get(index)).filter((cabinet): cabinet is TestCabinet => Boolean(cabinet));
  if (ordered.length === 0) {
    return { ...layout, width: Math.max(2, layout.modulePixelWidth), height: Math.max(2, layout.modulePixelHeight), cabinets: [] };
  }

  if (arrange === "chain") {
    let x = 0;
    const height = Math.max(...ordered.map((cabinet) => cabinet.height));
    const cabinets = ordered.map((cabinet) => {
      const next = { ...cabinet, x, y: 0 };
      x += cabinet.width;
      return next;
    });
    return {
      ...layout,
      width: Math.max(2, x),
      height: Math.max(2, height),
      fileWidth: Math.max(2, x),
      fileHeight: Math.max(2, height),
      cabinets
    };
  }

  const minX = Math.min(...ordered.map((cabinet) => cabinet.x));
  const minY = Math.min(...ordered.map((cabinet) => cabinet.y));
  const maxX = Math.max(...ordered.map((cabinet) => cabinet.x + cabinet.width));
  const maxY = Math.max(...ordered.map((cabinet) => cabinet.y + cabinet.height));
  return {
    ...layout,
    width: Math.max(2, maxX - minX),
    height: Math.max(2, maxY - minY),
    fileWidth: Math.max(2, maxX - minX),
    fileHeight: Math.max(2, maxY - minY),
    cabinets: ordered.map((cabinet) => ({ ...cabinet, x: cabinet.x - minX, y: cabinet.y - minY }))
  };
}

export function drawResolumeTestCard(
  ctx: CanvasRenderingContext2D,
  project: LedWallProject,
  timeSeconds: number,
  options?: number | TestVideoOptions
) {
  const plan = planResolumeTestVideo(project, options);
  if (!plan) return;
  if (ctx.canvas.width !== plan.fileWidth || ctx.canvas.height !== plan.fileHeight) {
    ctx.canvas.width = plan.fileWidth;
    ctx.canvas.height = plan.fileHeight;
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = "#000000";
  ctx.fillRect(0, 0, plan.fileWidth, plan.fileHeight);
  let x = 0;
  let y = 0;
  plan.slices.forEach((slice, index) => {
    ctx.save();
    ctx.translate(x, y);
    paintCard(ctx, project, slice, timeSeconds);
    if (plan.flows.length > 0) paintFlowOverlays(ctx, slice, plan.flows);
    if (plan.divided) paintSliceBadge(ctx, index, plan.slices.length, slice);
    ctx.restore();
    if (plan.loopJoin === "continue" && plan.slices.length > 1) x += slice.width;
    else if (plan.slices.length > 1) y += slice.height;
  });
}

const FLOW_OVERLAY_COLORS = ["#38bdf8", "#34d399", "#fbbf24", "#f472b6", "#a78bfa", "#fb7185"];

function paintFlowOverlays(ctx: CanvasRenderingContext2D, layout: ResolumeTestLayout, flows: VideoFlowLayer[]) {
  const byIndex = new Map(layout.cabinets.map((cabinet) => [cabinet.index, cabinet]));
  flows.forEach((flow, flowIndex) => {
    const color = FLOW_OVERLAY_COLORS[flowIndex % FLOW_OVERLAY_COLORS.length];
    const cabinets = flow.cabinetIndexes.map((index) => byIndex.get(index)).filter((cabinet): cabinet is TestCabinet => Boolean(cabinet));
    if (cabinets.length === 0) return;
    ctx.save();
    cabinets.forEach((cabinet) => {
      ctx.strokeStyle = color;
      ctx.lineWidth = Math.max(2, Math.min(cabinet.width, cabinet.height) * 0.035);
      ctx.strokeRect(cabinet.x + 2, cabinet.y + 2, cabinet.width - 4, cabinet.height - 4);
    });
    if (cabinets.length > 1) {
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.lineWidth = Math.max(2, Math.min(layout.width, layout.height) * 0.006);
      ctx.beginPath();
      cabinets.forEach((cabinet, index) => {
        const x = cabinet.x + cabinet.width / 2;
        const y = cabinet.y + cabinet.height / 2;
        if (index === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
      cabinets.forEach((cabinet, index) => {
        const x = cabinet.x + cabinet.width / 2;
        const y = cabinet.y + cabinet.height / 2;
        ctx.beginPath();
        ctx.arc(x, y, Math.max(4, Math.min(cabinet.width, cabinet.height) * 0.06), 0, Math.PI * 2);
        ctx.fill();
        const label = `L${flowIndex + 1}-${index + 1}`;
        const size = Math.max(10, Math.min(cabinet.width, cabinet.height) * 0.1);
        ctx.font = `700 ${size}px Arial, Helvetica, sans-serif`;
        ctx.textAlign = "left";
        ctx.textBaseline = "top";
        ctx.lineWidth = Math.max(2, size * 0.18);
        ctx.strokeStyle = "rgba(0,0,0,0.85)";
        ctx.strokeText(label, cabinet.x + 6, cabinet.y + 6);
        ctx.fillStyle = "#ffffff";
        ctx.fillText(label, cabinet.x + 6, cabinet.y + 6);
        ctx.fillStyle = color;
      });
    }
    ctx.restore();
  });
}

function paintSliceBadge(ctx: CanvasRenderingContext2D, index: number, count: number, slice: ResolumeTestLayout) {
  const label = `${index + 1}/${count}  ${slice.width}×${slice.height}`;
  const size = clamp(Math.round(Math.min(slice.width, slice.height) * 0.045), 14, 42);
  ctx.font = `700 ${size}px Arial, Helvetica, sans-serif`;
  const textWidth = ctx.measureText(label).width;
  const pad = size * 0.4;
  ctx.fillStyle = "rgba(0,0,0,0.78)";
  ctx.fillRect(pad, pad, textWidth + pad * 2, size + pad);
  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.fillText(label, pad * 2, pad + (size + pad) / 2);
}

export async function exportResolumeTestVideo(
  project: LedWallProject,
  onProgress?: (frame: number, total: number) => void,
  options?: number | TestVideoOptions
) {
  const plan = planResolumeTestVideo(project, options);
  if (!plan) throw new Error("Set the module pixel width and height before exporting a test video.");
  if (plan.fileWidth > 16384 || plan.fileHeight > 16384) {
    throw new Error(
      plan.divided
        ? "The stacked video is larger than 16384 pixels. Raise the processor output size so fewer slices are stacked."
        : "This wall is larger than 16384 pixels. Lower the module pixel size, or set a smaller processor output size."
    );
  }

  const { BufferTarget, CanvasSource, Mp4OutputFormat, Output, Quality, getFirstEncodableVideoCodec } = await import("mediabunny");
  const format = new Mp4OutputFormat({ fastStart: "in-memory" });
  const codec = await getFirstEncodableVideoCodec(
    format.getSupportedVideoCodecs().filter((item) => item === "avc"),
    { width: plan.fileWidth, height: plan.fileHeight, frameRate: TEST_VIDEO_FPS }
  );
  if (!codec) throw new Error("This browser cannot encode an H.264 MP4. Open the page in Chrome and try again.");

  const canvas = document.createElement("canvas");
  canvas.width = plan.fileWidth;
  canvas.height = plan.fileHeight;
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) throw new Error("Could not prepare the test card.");

  const output = new Output({ format, target: new BufferTarget() });
  const source = new CanvasSource(canvas, {
    codec,
    quality: new Quality({ bitrate: Math.round(clamp(plan.fileWidth * plan.fileHeight * 3, 1_500_000, 20_000_000)) })
  });
  output.addVideoTrack(source, { frameRate: TEST_VIDEO_FPS });
  await output.start();

  const total = TEST_VIDEO_FPS * TEST_VIDEO_SECONDS;
  for (let frame = 0; frame < total; frame += 1) {
    drawResolumeTestCard(ctx, project, frame / TEST_VIDEO_FPS, options);
    await source.add(frame / TEST_VIDEO_FPS, 1 / TEST_VIDEO_FPS, { keyFrame: frame % TEST_VIDEO_FPS === 0 });
    if (onProgress && (frame % 10 === 0 || frame === total - 1)) onProgress(frame + 1, total);
  }
  source.close();
  await output.finalize();
  const buffer = output.target.buffer;
  if (!buffer) throw new Error("The video file was empty.");

  const url = URL.createObjectURL(new Blob([buffer], { type: "video/mp4" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  const base = project.projectName.replace(/\s+/g, "-").toLowerCase() || "led-wall";
  const divided = plan.divided ? `-divided-${plan.contentWidth}x${plan.contentHeight}` : "";
  anchor.download = `${base}-resolume-test${divided}.mp4`;
  anchor.click();
  URL.revokeObjectURL(url);
}

interface CardGeometry {
  cell: number;
  columns: number;
  rows: number;
  leftX: number;
  leftY: number;
  rightX: number;
  sideWidth: number;
  sideHeight: number;
  cx: number;
  cy: number;
  radius: number;
  line: number;
}

function paintCard(ctx: CanvasRenderingContext2D, project: LedWallProject, layout: ResolumeTestLayout, timeSeconds: number) {
  const { width, height } = layout;
  const geo = cardGeometry(layout);

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, width, height);
  ctx.clip();

  ctx.fillStyle = "#6e6e6e";
  ctx.fillRect(0, 0, width, height);

  ctx.strokeStyle = "rgba(255,255,255,0.92)";
  ctx.lineWidth = geo.line;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(width, height);
  ctx.moveTo(width, 0);
  ctx.lineTo(0, height);
  ctx.stroke();

  ctx.setLineDash([geo.line * 3, geo.line * 4]);
  ctx.beginPath();
  ctx.moveTo(0, geo.cy);
  ctx.lineTo(width, geo.cy);
  ctx.moveTo(geo.cx, 0);
  ctx.lineTo(geo.cx, height);
  ctx.stroke();
  ctx.setLineDash([]);

  paintSpectrum(ctx, geo);
  paintGrayRamp(ctx, geo);
  const strip = paintBottomStrip(ctx, geo, width, height);

  ctx.beginPath();
  ctx.arc(geo.cx, geo.cy, geo.radius, 0, Math.PI * 2);
  ctx.stroke();

  strokeModuleGrid(ctx, layout);
  paintSeaWave(ctx, width, height, timeSeconds);

  ctx.strokeStyle = "rgba(255,255,255,0.95)";
  ctx.lineWidth = Math.max(geo.line, 2);
  layout.cabinets.forEach((cabinet) => {
    ctx.strokeRect(cabinet.x + 0.5, cabinet.y + 0.5, cabinet.width - 1, cabinet.height - 1);
  });

  paintCenterReadout(ctx, project, layout, geo, strip, timeSeconds);
  layout.cabinets.forEach((cabinet) => paintCabinetLabel(ctx, cabinet, geo, strip));

  ctx.restore();
}

function cardGeometry(layout: ResolumeTestLayout): CardGeometry {
  const { width, height } = layout;
  const margin = clamp(Math.round(Math.min(width, height) * 0.018), 2, 18);
  let columns = 8;
  let cell = Math.min(gridStep(layout.modulePixelWidth, width, height), gridStep(layout.modulePixelHeight, width, height));
  const maxSide = Math.max(columns * 4, Math.round(width * 0.2));
  cell = Math.min(cell, Math.floor(maxSide / columns));
  cell = Math.max(4, cell);
  while (columns > 4 && margin * 2 + cell * columns * 2 > width * 0.7) columns -= 1;

  const sideWidth = columns * cell;
  const leftX = margin;
  const leftY = margin;
  const sideHeight = Math.max(cell * 6, height - margin * 2);
  const rows = Math.max(8, Math.min(32, Math.round(sideHeight / Math.max(4, cell))));
  const rightX = width - margin - sideWidth;
  const cx = width / 2;
  const cy = height * 0.47;
  const gap = Math.max(cell * 4, rightX - (leftX + sideWidth));
  const stripRoom = clamp(Math.round(height * 0.08), 12, 80);
  const radius = clamp(
    Math.min(gap * 0.46, height * 0.34, width * 0.28, height * 0.5 - margin - stripRoom * 0.35),
    Math.min(width, height) * 0.16,
    Math.min(width, height) * 0.4
  );

  return {
    cell,
    columns,
    rows,
    leftX,
    leftY,
    rightX,
    sideWidth,
    sideHeight,
    cx,
    cy,
    radius,
    line: Math.max(1, Math.round(Math.min(width, height) / 460))
  };
}

function gridStep(modulePixels: number, width: number, height: number) {
  const target = clamp(Math.round(Math.min(width, height) / 18), 14, 72);
  let step = Math.max(1, modulePixels);
  while (step * 2 <= target) step *= 2;
  while (step > target * 1.45 && step >= 2) step = Math.max(1, Math.round(step / 2));
  return Math.max(4, step);
}

function strokeModuleGrid(ctx: CanvasRenderingContext2D, layout: ResolumeTestLayout) {
  const stepX = Math.max(1, Math.round(layout.modulePixelWidth));
  const stepY = Math.max(1, Math.round(layout.modulePixelHeight));
  const regions = layout.cabinets.length
    ? layout.cabinets
    : [{ x: 0, y: 0, width: layout.width, height: layout.height }];

  ctx.beginPath();
  ctx.strokeStyle = "rgba(255,255,255,0.72)";
  ctx.lineWidth = 1;
  regions.forEach((region) => {
    const left = Math.round(region.x);
    const top = Math.round(region.y);
    const right = left + Math.round(region.width);
    const bottom = top + Math.round(region.height);
    // A 1px stroke at n+0.5 fills the pixel below the module edge. Sit on the
    // last pixel of the module (n-0.5) so the line meets the module size.
    for (let x = Math.ceil((left + 1) / stepX) * stepX; x < right; x += stepX) {
      ctx.moveTo(x - 0.5, top);
      ctx.lineTo(x - 0.5, bottom);
    }
    for (let y = Math.ceil((top + 1) / stepY) * stepY; y < bottom; y += stepY) {
      ctx.moveTo(left, y - 0.5);
      ctx.lineTo(right, y - 0.5);
    }
  });
  ctx.stroke();
}

function paintSpectrum(ctx: CanvasRenderingContext2D, geo: CardGeometry) {
  for (let column = 0; column < geo.columns; column += 1) {
    const x = geo.leftX + column * geo.cell;
    ctx.fillStyle = SPECTRUM[column % SPECTRUM.length];
    for (let row = 0; row < geo.rows; row += 1) {
      const y = bandStart(geo, row);
      const next = bandStart(geo, row + 1);
      ctx.fillRect(x + 1, y + 1, geo.cell - 1, Math.max(1, next - y - 1));
    }
  }
}

function paintGrayRamp(ctx: CanvasRenderingContext2D, geo: CardGeometry) {
  for (let row = 0; row < geo.rows; row += 1) {
    const shade = Math.round((row / Math.max(1, geo.rows - 1)) * 255);
    const y = bandStart(geo, row);
    const next = bandStart(geo, row + 1);
    const boxHeight = Math.max(1, next - y - 1);
    ctx.fillStyle = `rgb(${shade},${shade},${shade})`;
    for (let column = 0; column < geo.columns; column += 1) {
      const x = geo.rightX + column * geo.cell + 1;
      ctx.fillRect(x, y + 1, geo.cell - 1, boxHeight);
      ctx.strokeStyle = shade > 150 ? "rgba(0,0,0,0.45)" : "rgba(255,255,255,0.4)";
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 0.5, y + 1.5, geo.cell - 2, Math.max(1, boxHeight - 1));
    }
  }
}

function bandStart(geo: CardGeometry, index: number) {
  return geo.leftY + Math.round((index * geo.sideHeight) / geo.rows);
}

function paintBottomStrip(ctx: CanvasRenderingContext2D, geo: CardGeometry, width: number, height: number) {
  const stripHeight = clamp(Math.round(geo.cell * 1.15), 8, Math.round(height * 0.075));
  const stripWidth = clamp(Math.round(geo.radius * 1.7), Math.round(width * 0.28), Math.round(width * 0.48));
  const x = Math.round(geo.cx - stripWidth / 2);
  const bottom = height - Math.max(6, Math.round(height * 0.012));
  let y = Math.round(geo.cy + geo.radius * 0.62);
  if (y + stripHeight > bottom) y = bottom - stripHeight;

  const pluge = Math.round(stripWidth * 0.16);
  const burst = Math.round(stripWidth * 0.14);
  const colorsWidth = stripWidth - pluge * 2 - burst;
  paintPluge(ctx, x, y, pluge, stripHeight, false);
  paintBurst(ctx, x + pluge, y, burst, stripHeight);
  const colorWidth = colorsWidth / SPECTRUM.length;
  SPECTRUM.forEach((color, index) => {
    ctx.fillStyle = color;
    ctx.fillRect(Math.round(x + pluge + burst + index * colorWidth), y, Math.ceil(colorWidth), stripHeight);
  });
  paintPluge(ctx, x + pluge + burst + colorsWidth, y, pluge, stripHeight, true);
  return { x, y, width: stripWidth, height: stripHeight };
}

function paintPluge(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, flip: boolean) {
  const shades = flip ? ["#ffffff", "#7f7f7f", "#000000"] : ["#000000", "#7f7f7f", "#ffffff"];
  const slice = width / shades.length;
  shades.forEach((color, index) => {
    ctx.fillStyle = color;
    ctx.fillRect(Math.round(x + index * slice), y, Math.ceil(slice), height);
  });
}

function paintBurst(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number) {
  const step = Math.max(1, Math.round(width / 28));
  for (let offset = 0; offset < width; offset += step) {
    ctx.fillStyle = Math.floor(offset / step) % 2 === 0 ? "#000000" : "#ffffff";
    ctx.fillRect(x + offset, y, Math.min(step, width - offset), height);
  }
}

function paintSeaWave(ctx: CanvasRenderingContext2D, width: number, height: number, timeSeconds: number) {
  const downSeconds = TEST_VIDEO_SECONDS * 0.5;
  const amplitude = clamp(Math.min(width, height) * 0.042, 8, Math.min(width, height) * 0.08);
  ctx.save();
  if (timeSeconds < downSeconds) {
    const progress = clamp(timeSeconds / downSeconds, 0, 1);
    const downWavelength = clamp(width / 2.3, 56, width * 0.6);
    const phase = timeSeconds * (width / downWavelength / 4) * Math.PI * 2;
    const centerY = -amplitude * 2.2 + progress * (height + amplitude * 4.4);
    fillSwell(ctx, width, centerY + amplitude * 0.4, amplitude * 0.7, downWavelength * 1.2, phase + 1.4, amplitude * 2.2, 0.5);
    fillSwell(ctx, width, centerY, amplitude, downWavelength, phase, amplitude * 2.5, 0.9);
    strokeSwell(ctx, width, centerY, amplitude, downWavelength, phase, Math.max(2, amplitude * 0.16), "rgba(255,255,255,0.95)");
    strokeSwell(ctx, width, centerY + amplitude * 0.12, amplitude * 0.9, downWavelength, phase, Math.max(1.5, amplitude * 0.09), "rgba(170,235,255,0.9)");
  } else {
    const progress = clamp((timeSeconds - downSeconds) / (TEST_VIDEO_SECONDS - downSeconds), 0, 1);
    const acrossWavelength = clamp(height / 2.3, 56, height * 0.6);
    const phase = timeSeconds * (height / acrossWavelength / 4) * Math.PI * 2;
    const centerX = -amplitude * 2.2 + progress * (width + amplitude * 4.4);
    fillSwellAcross(ctx, height, centerX - amplitude * 0.35, amplitude * 0.72, acrossWavelength * 1.15, phase + 0.8, amplitude * 2.3, 0.48);
    fillSwellAcross(ctx, height, centerX, amplitude, acrossWavelength, phase + 0.2, amplitude * 2.6, 0.82);
    strokeSwellAcross(ctx, height, centerX, amplitude, acrossWavelength, phase + 0.2, Math.max(2, amplitude * 0.16), "rgba(255,255,255,0.95)");
    strokeSwellAcross(ctx, height, centerX + amplitude * 0.12, amplitude * 0.88, acrossWavelength, phase + 0.2, Math.max(1.5, amplitude * 0.09), "rgba(170,235,255,0.9)");
  }
  ctx.restore();
}

function fillSwell(
  ctx: CanvasRenderingContext2D,
  width: number,
  centerY: number,
  amplitude: number,
  wavelength: number,
  phase: number,
  depth: number,
  alpha: number
) {
  traceSine(ctx, width, centerY, amplitude, wavelength, phase);
  ctx.lineTo(width, centerY + amplitude + depth);
  ctx.lineTo(0, centerY + amplitude + depth);
  ctx.closePath();
  const gradient = ctx.createLinearGradient(0, centerY - amplitude, 0, centerY + amplitude + depth);
  gradient.addColorStop(0, `rgba(244,252,255,${0.2 * alpha})`);
  gradient.addColorStop(0.16, `rgba(150,230,255,${0.75 * alpha})`);
  gradient.addColorStop(0.42, `rgba(0,150,230,${0.5 * alpha})`);
  gradient.addColorStop(1, `rgba(0,60,140,0)`);
  ctx.fillStyle = gradient;
  ctx.fill();
}

function strokeSwell(
  ctx: CanvasRenderingContext2D,
  width: number,
  centerY: number,
  amplitude: number,
  wavelength: number,
  phase: number,
  lineWidth: number,
  color: string
) {
  traceSine(ctx, width, centerY, amplitude, wavelength, phase);
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.stroke();
}

function fillSwellAcross(
  ctx: CanvasRenderingContext2D,
  height: number,
  centerX: number,
  amplitude: number,
  wavelength: number,
  phase: number,
  depth: number,
  alpha: number
) {
  traceSineAcross(ctx, height, centerX, amplitude, wavelength, phase);
  ctx.lineTo(centerX + amplitude + depth, height);
  ctx.lineTo(centerX + amplitude + depth, 0);
  ctx.closePath();
  const gradient = ctx.createLinearGradient(centerX - amplitude, 0, centerX + amplitude + depth, 0);
  gradient.addColorStop(0, `rgba(244,252,255,${0.2 * alpha})`);
  gradient.addColorStop(0.16, `rgba(150,230,255,${0.75 * alpha})`);
  gradient.addColorStop(0.42, `rgba(0,150,230,${0.5 * alpha})`);
  gradient.addColorStop(1, `rgba(0,60,140,0)`);
  ctx.fillStyle = gradient;
  ctx.fill();
}

function strokeSwellAcross(
  ctx: CanvasRenderingContext2D,
  height: number,
  centerX: number,
  amplitude: number,
  wavelength: number,
  phase: number,
  lineWidth: number,
  color: string
) {
  traceSineAcross(ctx, height, centerX, amplitude, wavelength, phase);
  ctx.strokeStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.stroke();
}

function traceSine(
  ctx: CanvasRenderingContext2D,
  width: number,
  centerY: number,
  amplitude: number,
  wavelength: number,
  phase: number
) {
  const step = Math.max(2, Math.round(width / 520));
  ctx.beginPath();
  for (let x = 0; x <= width; x += step) {
    const y = centerY + Math.sin((x / wavelength) * Math.PI * 2 - phase) * amplitude;
    if (x === 0) ctx.moveTo(0, y);
    else ctx.lineTo(x, y);
  }
  ctx.lineTo(width, centerY + Math.sin((width / wavelength) * Math.PI * 2 - phase) * amplitude);
}

function traceSineAcross(
  ctx: CanvasRenderingContext2D,
  height: number,
  centerX: number,
  amplitude: number,
  wavelength: number,
  phase: number
) {
  const step = Math.max(2, Math.round(height / 420));
  ctx.beginPath();
  for (let y = 0; y <= height; y += step) {
    const x = centerX + Math.sin((y / wavelength) * Math.PI * 2 - phase) * amplitude;
    if (y === 0) ctx.moveTo(x, 0);
    else ctx.lineTo(x, y);
  }
  ctx.lineTo(centerX + Math.sin((height / wavelength) * Math.PI * 2 - phase) * amplitude, height);
}

function paintCenterReadout(
  ctx: CanvasRenderingContext2D,
  project: LedWallProject,
  layout: ResolumeTestLayout,
  geo: CardGeometry,
  strip: { y: number; height: number },
  timeSeconds: number
) {
  const title = project.projectName?.trim() || "LED Wall";
  const resolution = `${layout.width} : ${layout.height}`;
  const clock = formatClock(timeSeconds);
  const titleSize = fitFont(ctx, title, geo.radius * 1.7, geo.radius * 0.26, 700);
  const resolutionSize = fitFont(ctx, resolution, geo.radius * 1.4, geo.radius * 0.15, 600);
  const clockSize = fitFont(ctx, clock, geo.radius * 1.25, geo.radius * 0.17, 700);
  const titleY = Math.min(geo.cy - geo.radius * 0.12, strip.y - clockSize - resolutionSize - titleSize * 0.35);
  const resolutionY = titleY + titleSize * 0.95;
  const clockY = Math.min(resolutionY + resolutionSize * 1.25, strip.y - 8);
  drawOutlinedText(ctx, title, geo.cx, titleY, titleSize, 700, "center", 0.07);
  drawOutlinedText(ctx, resolution, geo.cx, resolutionY, resolutionSize, 600, "center", 0.07);
  drawOutlinedText(ctx, clock, geo.cx, clockY, clockSize, 700, "center", 0.07);
}

function paintCabinetLabel(
  ctx: CanvasRenderingContext2D,
  cabinet: TestCabinet,
  geo: CardGeometry,
  strip: { x: number; y: number; width: number; height: number }
) {
  const pad = Math.max(6, geo.line * 2);
  const label = String(cabinet.index);
  const sizeLabel = cabinet.rotation === 0 ? `${cabinet.width}×${cabinet.height}` : `${cabinet.width}×${cabinet.height}  ${cabinet.rotation}°`;
  const preferred = clamp(Math.min(cabinet.width, cabinet.height) * 0.16, 11, Math.min(56, geo.radius * 0.16));
  const numberSize = fitFont(ctx, label, Math.max(8, cabinet.width - pad * 2), preferred, 800);
  if (cabinet.width < numberSize || cabinet.height < numberSize) return;

  const sizeSize = fitFont(ctx, sizeLabel, Math.max(8, cabinet.width - pad * 2), numberSize * 0.42, 600);
  const showSize = sizeSize >= 10 && numberSize + sizeSize * 1.3 + pad * 2 < cabinet.height * 0.55;
  ctx.font = `800 ${numberSize}px Arial, Helvetica, sans-serif`;
  const numberWidth = ctx.measureText(label).width;
  ctx.font = `600 ${sizeSize}px Arial, Helvetica, sans-serif`;
  const blockWidth = Math.max(numberWidth, showSize ? ctx.measureText(sizeLabel).width : 0);
  const blockHeight = numberSize + (showSize ? sizeSize * 1.2 : 0);
  const safe = {
    left: geo.cx - geo.radius * 0.62,
    right: geo.cx + geo.radius * 0.62,
    top: geo.cy - geo.radius * 0.4,
    bottom: geo.cy + geo.radius * 0.78
  };
  let x = cabinet.x + pad;
  let y = cabinet.y + pad + numberSize;
  const lowest = cabinet.y + cabinet.height - pad - (showSize ? sizeSize * 1.15 : 0);
  const overlaps = (left: number, baseline: number) =>
    left < safe.right && left + blockWidth > safe.left && baseline - numberSize < safe.bottom && baseline - numberSize + blockHeight > safe.top;
  if (overlaps(x, y)) {
    const shifted = safe.right + pad;
    const lowered = Math.min(safe.bottom + pad + numberSize, lowest);
    if (shifted >= cabinet.x + pad && shifted + blockWidth <= cabinet.x + cabinet.width - pad) {
      x = shifted;
    } else if (lowered >= cabinet.y + pad + numberSize) {
      y = lowered;
    }
  }
  y = clamp(y, cabinet.y + numberSize, Math.max(cabinet.y + numberSize, lowest));
  const textTop = y - numberSize;
  const textBottom = y + (showSize ? sizeSize * 1.15 : 0);
  if (x < strip.x + strip.width && x + blockWidth > strip.x && textTop < strip.y + strip.height && textBottom > strip.y) {
    const above = strip.y - pad - (showSize ? sizeSize * 1.15 : 0);
    if (above >= cabinet.y + numberSize) y = above;
  }
  drawOutlinedText(ctx, label, x, y, numberSize, 800, "left", 0.16);
  if (showSize && y + sizeSize * 1.15 <= cabinet.y + cabinet.height - 2) {
    drawOutlinedText(ctx, sizeLabel, x, y + sizeSize * 1.15, sizeSize, 600, "left", 0.14);
  }
}

function drawOutlinedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  size: number,
  weight: number,
  align: CanvasTextAlign,
  strokeScale = 0.12
) {
  ctx.font = `${weight} ${Math.max(1, size)}px Arial, Helvetica, sans-serif`;
  ctx.textAlign = align;
  ctx.textBaseline = "alphabetic";
  ctx.lineJoin = "round";
  ctx.lineWidth = Math.max(1, size * strokeScale);
  ctx.strokeStyle = "rgba(0,0,0,0.88)";
  ctx.strokeText(text, x, y);
  ctx.fillStyle = "#ffffff";
  ctx.fillText(text, x, y);
}

function fitFont(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, preferred: number, weight: number) {
  let size = Math.max(8, Math.round(preferred));
  ctx.font = `${weight} ${size}px Arial, Helvetica, sans-serif`;
  if (maxWidth <= 0) return size;
  while (size > 8 && ctx.measureText(text).width > maxWidth) {
    size -= 1;
    ctx.font = `${weight} ${size}px Arial, Helvetica, sans-serif`;
  }
  return size;
}

function formatClock(seconds: number) {
  const whole = Math.max(0, Math.floor(seconds));
  const frames = Math.min(TEST_VIDEO_FPS - 1, Math.floor((seconds - whole) * TEST_VIDEO_FPS));
  const minutes = Math.floor(whole / 60);
  const secs = whole % 60;
  return `${pad(minutes)}:${pad(secs)}:${pad(frames)}`;
}

function pad(value: number) {
  return String(value).padStart(2, "0");
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}
