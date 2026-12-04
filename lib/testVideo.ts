import { calculateCabinetLayout, calculateLayoutMetrics } from "@/lib/calculations";
import type { LedWallProject } from "@/types/project";

export const TEST_VIDEO_FPS = 30;
export const TEST_VIDEO_SECONDS = 10;

const COLOR_BARS = ["#ffffff", "#ffff00", "#00ffff", "#00ff00", "#ff00ff", "#ff0000", "#0000ff", "#000000"];

export interface TestCabinet {
  index: number;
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

export function resolumeTestLayout(project: LedWallProject): ResolumeTestLayout | null {
  const moduleSettings = project.module;
  if (moduleSettings.width <= 0 || moduleSettings.height <= 0 || moduleSettings.pixelWidth <= 0 || moduleSettings.pixelHeight <= 0) return null;
  const metrics = calculateLayoutMetrics(project.wall, moduleSettings, project.modules);
  if (metrics.wallPixelWidth < 2 || metrics.wallPixelHeight < 2 || metrics.columns < 1 || metrics.rows < 1) return null;

  const scaleX = moduleSettings.pixelWidth / moduleSettings.width;
  const scaleY = moduleSettings.pixelHeight / moduleSettings.height;
  const width = metrics.wallPixelWidth;
  const height = metrics.wallPixelHeight;
  const cabinets = calculateCabinetLayout(project.wall, moduleSettings, project.cabinet)
    .map((cabinet) => {
      const x = clamp(Math.round(cabinet.x * scaleX), 0, width);
      const y = clamp(Math.round(cabinet.y * scaleY), 0, height);
      const right = clamp(Math.round((cabinet.x + cabinet.width) * scaleX), 0, width);
      const bottom = clamp(Math.round((cabinet.y + cabinet.height) * scaleY), 0, height);
      return {
        index: cabinet.index,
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

export function drawResolumeTestCard(ctx: CanvasRenderingContext2D, project: LedWallProject, timeSeconds: number) {
  const layout = resolumeTestLayout(project);
  if (!layout) return;
  if (ctx.canvas.width !== layout.fileWidth || ctx.canvas.height !== layout.fileHeight) {
    ctx.canvas.width = layout.fileWidth;
    ctx.canvas.height = layout.fileHeight;
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = "#000000";
  ctx.fillRect(0, 0, layout.fileWidth, layout.fileHeight);
  paintCard(ctx, project, layout, timeSeconds);
}

export async function exportResolumeTestVideo(
  project: LedWallProject,
  onProgress?: (frame: number, total: number) => void
) {
  const layout = resolumeTestLayout(project);
  if (!layout) throw new Error("Set the module pixel width and height before exporting a test video.");
  if (layout.fileWidth > 16384 || layout.fileHeight > 16384) {
    throw new Error("This wall is larger than 16384 pixels. Lower the module pixel size and try again.");
  }

  const { BufferTarget, CanvasSource, Mp4OutputFormat, Output, Quality, getFirstEncodableVideoCodec } = await import("mediabunny");
  const format = new Mp4OutputFormat({ fastStart: "in-memory" });
  const codec = await getFirstEncodableVideoCodec(
    format.getSupportedVideoCodecs().filter((item) => item === "avc"),
    { width: layout.fileWidth, height: layout.fileHeight, frameRate: TEST_VIDEO_FPS }
  );
  if (!codec) throw new Error("This browser cannot encode an H.264 MP4. Open the page in Chrome and try again.");

  const canvas = document.createElement("canvas");
  canvas.width = layout.fileWidth;
  canvas.height = layout.fileHeight;
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) throw new Error("Could not prepare the test card.");

  const output = new Output({ format, target: new BufferTarget() });
  const source = new CanvasSource(canvas, {
    codec,
    quality: new Quality({ bitrate: Math.round(clamp(layout.fileWidth * layout.fileHeight * 3, 1_500_000, 20_000_000)) })
  });
  output.addVideoTrack(source, { frameRate: TEST_VIDEO_FPS });
  await output.start();

  const total = TEST_VIDEO_FPS * TEST_VIDEO_SECONDS;
  for (let frame = 0; frame < total; frame += 1) {
    drawResolumeTestCard(ctx, project, frame / TEST_VIDEO_FPS);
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
  anchor.download = `${project.projectName.replace(/\s+/g, "-").toLowerCase() || "led-wall"}-resolume-test.mp4`;
  anchor.click();
  URL.revokeObjectURL(url);
}

function paintCard(ctx: CanvasRenderingContext2D, project: LedWallProject, layout: ResolumeTestLayout, timeSeconds: number) {
  const { width, height } = layout;
  const stroke = Math.max(2, Math.round(Math.min(width, height) / 220));
  const barHeight = clamp(Math.round(height * 0.075), 16, Math.round(height * 0.12));

  layout.cabinets.forEach((cabinet, index) => {
    ctx.fillStyle = index % 2 === 0 ? "#070b12" : "#10151e";
    ctx.fillRect(cabinet.x, cabinet.y, cabinet.width, cabinet.height);
  });

  if (layout.modulePixelWidth >= 8 && layout.modulePixelHeight >= 8 && layout.columns * layout.rows <= 8000) {
    ctx.strokeStyle = "rgba(255,255,255,0.18)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let column = 1; column < layout.columns; column += 1) {
      const x = column * layout.modulePixelWidth + 0.5;
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
    }
    for (let row = 1; row < layout.rows; row += 1) {
      const y = row * layout.modulePixelHeight + 0.5;
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
    }
    ctx.stroke();
  }

  const barWidth = width / COLOR_BARS.length;
  COLOR_BARS.forEach((color, index) => {
    ctx.fillStyle = color;
    ctx.fillRect(Math.round(index * barWidth), 0, Math.ceil(barWidth), barHeight);
  });
  ctx.strokeStyle = "rgba(255,255,255,0.35)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, barHeight + 0.5);
  ctx.lineTo(width, barHeight + 0.5);
  ctx.stroke();

  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = stroke;
  layout.cabinets.forEach((cabinet) => {
    ctx.strokeRect(cabinet.x + stroke / 2, cabinet.y + stroke / 2, cabinet.width - stroke, cabinet.height - stroke);
  });

  const title = project.projectName?.trim() || "LED Wall";
  const resolution = `${layout.width} × ${layout.height}`;
  const cabinetLine = layout.cabinets.length > 0 ? `${layout.cabinets.length} CABINET${layout.cabinets.length === 1 ? "" : "S"}` : "";
  const clock = formatClock(timeSeconds);
  const infoSize = fitFont(ctx, `${title}  ${resolution}`, width * 0.46, Math.min(42, height * 0.055), 700);
  const infoHeight = Math.round(infoSize * 1.7);
  const infoTop = barHeight;
  ctx.fillStyle = "#000000";
  ctx.fillRect(0, infoTop, width, infoHeight);
  const infoBaseline = infoTop + infoHeight * 0.72;
  const sidePad = Math.max(8, stroke * 2);
  drawOutlinedText(ctx, title, sidePad, infoBaseline, infoSize, 700, "left");
  drawOutlinedText(ctx, [resolution, cabinetLine].filter(Boolean).join("   "), width / 2, infoBaseline, infoSize, 700, "center");
  drawOutlinedText(ctx, clock, width - sidePad, infoBaseline, infoSize, 700, "right");
  const headerBottom = infoTop + infoHeight;

  const travel = (timeSeconds / TEST_VIDEO_SECONDS) * (width + height);
  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = Math.max(stroke, Math.round(Math.min(width, height) / 160));
  ctx.beginPath();
  ctx.moveTo(travel, headerBottom);
  ctx.lineTo(travel - (height - headerBottom), height);
  ctx.stroke();

  layout.cabinets.forEach((cabinet) => {
    const pad = Math.max(4, stroke);
    const top = Math.max(cabinet.y, headerBottom);
    const boxHeight = cabinet.y + cabinet.height - top;
    const maxWidth = cabinet.width - pad * 2;
    if (maxWidth < 8 || boxHeight < 8) return;
    const numberSize = fitFont(ctx, String(cabinet.index), maxWidth, Math.min(boxHeight * 0.42, cabinet.width * 0.38), 800);
    const sizeLabel = `${cabinet.width}×${cabinet.height}`;
    const sizeSize = fitFont(ctx, sizeLabel, maxWidth, numberSize * 0.38, 600);
    const stack = numberSize + (sizeSize >= 10 ? sizeSize * 1.15 : 0);
    let baseline = top + (boxHeight - stack) / 2 + numberSize;
    drawOutlinedText(ctx, String(cabinet.index), cabinet.x + cabinet.width / 2, baseline, numberSize, 800, "center");
    if (sizeSize >= 10 && stack < boxHeight) {
      baseline += sizeSize * 1.15;
      drawOutlinedText(ctx, sizeLabel, cabinet.x + cabinet.width / 2, baseline, sizeSize, 600, "center");
    }
    if (cabinet.rotation !== 0) {
      drawOutlinedText(ctx, `${cabinet.rotation}°`, cabinet.x + pad, cabinet.y + cabinet.height - pad, Math.max(10, sizeSize), 600, "left");
    }
  });

  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = stroke;
  ctx.strokeRect(stroke / 2, stroke / 2, width - stroke, height - stroke);
  const mark = Math.max(stroke * 6, Math.round(Math.min(width, height) * 0.045));
  ctx.lineWidth = stroke * 1.4;
  cornerMarks(ctx, stroke, stroke, width - stroke, height - stroke, mark);
}

function cornerMarks(ctx: CanvasRenderingContext2D, left: number, top: number, right: number, bottom: number, mark: number) {
  ctx.beginPath();
  ctx.moveTo(left, top + mark);
  ctx.lineTo(left, top);
  ctx.lineTo(left + mark, top);
  ctx.moveTo(right - mark, top);
  ctx.lineTo(right, top);
  ctx.lineTo(right, top + mark);
  ctx.moveTo(left, bottom - mark);
  ctx.lineTo(left, bottom);
  ctx.lineTo(left + mark, bottom);
  ctx.moveTo(right - mark, bottom);
  ctx.lineTo(right, bottom);
  ctx.lineTo(right, bottom - mark);
  ctx.stroke();
}

function drawOutlinedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  size: number,
  weight: number,
  align: CanvasTextAlign
) {
  ctx.font = `${weight} ${size}px Arial, Helvetica, sans-serif`;
  ctx.textAlign = align;
  ctx.textBaseline = "alphabetic";
  ctx.lineWidth = Math.max(2, size / 8);
  ctx.strokeStyle = "rgba(0,0,0,0.9)";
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
