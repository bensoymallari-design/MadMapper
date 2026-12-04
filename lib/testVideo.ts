import { calculateCabinetLayout, calculateLayoutMetrics } from "@/lib/calculations";
import type { LedWallProject } from "@/types/project";

export const TEST_VIDEO_FPS = 30;
export const TEST_VIDEO_SECONDS = 10;

const SPECTRUM = ["#ff0000", "#ff7f00", "#ffff00", "#00e000", "#00ffff", "#0040ff", "#d000ff", "#ff4f9a"];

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
  strokeGrid(ctx, width, height, geo.leftX, geo.leftY, geo.cell, "rgba(255,255,255,0.28)");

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

  paintSeaWave(ctx, width, height, timeSeconds);

  ctx.strokeStyle = "rgba(255,255,255,0.95)";
  ctx.lineWidth = Math.max(geo.line, 2);
  layout.cabinets.forEach((cabinet) => {
    ctx.strokeRect(cabinet.x + 0.5, cabinet.y + 0.5, cabinet.width - 1, cabinet.height - 1);
  });

  paintCenterReadout(ctx, project, layout, geo, strip, timeSeconds);
  layout.cabinets.forEach((cabinet) => paintCabinetLabel(ctx, cabinet, geo));

  ctx.restore();
}

function cardGeometry(layout: ResolumeTestLayout): CardGeometry {
  const { width, height } = layout;
  const margin = clamp(Math.round(Math.min(width, height) * 0.03), 2, 48);
  let columns = 8;
  let cell = Math.min(gridStep(layout.modulePixelWidth, width, height), gridStep(layout.modulePixelHeight, width, height));
  const maxSide = Math.max(columns * 4, Math.round(width * 0.2));
  cell = Math.min(cell, Math.floor(maxSide / columns), Math.floor((height - margin * 2) / 12));
  cell = Math.max(4, cell);
  while (columns > 4 && margin * 2 + cell * columns * 2 > width * 0.72) columns -= 1;

  const sideWidth = columns * cell;
  const rows = Math.max(6, Math.min(16, Math.floor((height * 0.72) / cell)));
  const sideHeight = rows * cell;
  const leftX = margin;
  const leftY = clamp(Math.round(height * 0.46 - sideHeight / 2), margin, Math.max(margin, height - sideHeight - margin));
  const rightX = width - margin - sideWidth;
  const cx = width / 2;
  const cy = height * 0.46;
  const gap = Math.max(cell * 4, rightX - (leftX + sideWidth));
  const radius = clamp(Math.min(gap * 0.48, height * 0.38, width * 0.32), Math.min(width, height) * 0.18, Math.min(width, height) * 0.44);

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

function strokeGrid(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  originX: number,
  originY: number,
  cell: number,
  color: string
) {
  ctx.beginPath();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  for (let x = originX; x <= width; x += cell) {
    ctx.moveTo(Math.round(x) + 0.5, 0);
    ctx.lineTo(Math.round(x) + 0.5, height);
  }
  for (let x = originX - cell; x >= 0; x -= cell) {
    ctx.moveTo(Math.round(x) + 0.5, 0);
    ctx.lineTo(Math.round(x) + 0.5, height);
  }
  for (let y = originY; y <= height; y += cell) {
    ctx.moveTo(0, Math.round(y) + 0.5);
    ctx.lineTo(width, Math.round(y) + 0.5);
  }
  for (let y = originY - cell; y >= 0; y -= cell) {
    ctx.moveTo(0, Math.round(y) + 0.5);
    ctx.lineTo(width, Math.round(y) + 0.5);
  }
  ctx.stroke();
}

function paintSpectrum(ctx: CanvasRenderingContext2D, geo: CardGeometry) {
  for (let column = 0; column < geo.columns; column += 1) {
    ctx.fillStyle = SPECTRUM[column % SPECTRUM.length];
    for (let row = 0; row < geo.rows; row += 1) {
      ctx.fillRect(geo.leftX + column * geo.cell + 1, geo.leftY + row * geo.cell + 1, geo.cell - 1, geo.cell - 1);
    }
  }
}

function paintGrayRamp(ctx: CanvasRenderingContext2D, geo: CardGeometry) {
  for (let row = 0; row < geo.rows; row += 1) {
    const shade = Math.round((row / Math.max(1, geo.rows - 1)) * 255);
    ctx.fillStyle = `rgb(${shade},${shade},${shade})`;
    for (let column = 0; column < geo.columns; column += 1) {
      const x = geo.rightX + column * geo.cell + 1;
      const y = geo.leftY + row * geo.cell + 1;
      ctx.fillRect(x, y, geo.cell - 1, geo.cell - 1);
      ctx.strokeStyle = shade > 150 ? "rgba(0,0,0,0.45)" : "rgba(255,255,255,0.4)";
      ctx.lineWidth = 1;
      ctx.strokeRect(x + 0.5, y + 0.5, geo.cell - 2, geo.cell - 2);
    }
  }
}

function paintBottomStrip(ctx: CanvasRenderingContext2D, geo: CardGeometry, width: number, height: number) {
  const stripHeight = clamp(Math.round(geo.cell * 1.15), 8, Math.round(height * 0.075));
  const stripWidth = clamp(Math.round(geo.radius * 1.7), Math.round(width * 0.28), Math.round(width * 0.48));
  const x = Math.round(geo.cx - stripWidth / 2);
  let y = Math.round(geo.cy + geo.radius * 0.58);
  if (y + stripHeight > height - 4) y = height - stripHeight - 4;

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
  return { y, height: stripHeight };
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
  const progress = clamp(timeSeconds / TEST_VIDEO_SECONDS, 0, 1);
  const amplitude = clamp(Math.min(width, height) * 0.055, 8, height * 0.12);
  const wavelength = clamp(width / 2.15, 48, width * 0.7);
  const phase = timeSeconds * (width / wavelength / 4) * Math.PI * 2;
  const centerY = -amplitude * 2.8 + progress * (height + amplitude * 5.6);

  ctx.save();
  fillSwell(ctx, width, centerY + amplitude * 0.45, amplitude * 0.72, wavelength * 1.25, phase + 1.8, amplitude * 2.4, 0.55);
  fillSwell(ctx, width, centerY, amplitude, wavelength, phase, amplitude * 2.8, 1);
  strokeSwell(ctx, width, centerY, amplitude, wavelength, phase, Math.max(2, amplitude * 0.16), "rgba(255,255,255,0.95)");
  strokeSwell(ctx, width, centerY + amplitude * 0.15, amplitude * 0.92, wavelength, phase, Math.max(1.5, amplitude * 0.1), "rgba(170,235,255,0.9)");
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
  let lastY = centerY;
  for (let x = 0; x <= width; x += step) {
    lastY = seaY(x, width, centerY, amplitude, wavelength, phase);
    if (x === 0) ctx.moveTo(0, lastY);
    else ctx.lineTo(x, lastY);
  }
  ctx.lineTo(width, seaY(width, width, centerY, amplitude, wavelength, phase));
}

function seaY(x: number, width: number, centerY: number, amplitude: number, wavelength: number, phase: number) {
  const across = x / Math.max(1, width);
  const slope = (0.62 - across) * amplitude * 1.5;
  return centerY + slope + Math.sin((x / wavelength) * Math.PI * 2 - phase) * amplitude;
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

function paintCabinetLabel(ctx: CanvasRenderingContext2D, cabinet: TestCabinet, geo: CardGeometry) {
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
  const overlaps = (left: number, baseline: number) =>
    left < safe.right && left + blockWidth > safe.left && baseline - numberSize < safe.bottom && baseline - numberSize + blockHeight > safe.top;
  if (overlaps(x, y)) {
    const shifted = safe.right + pad;
    const lowered = safe.bottom + pad + numberSize;
    if (shifted >= cabinet.x + pad && shifted + blockWidth <= cabinet.x + cabinet.width - pad) {
      x = shifted;
    } else if (lowered + blockHeight - numberSize <= cabinet.y + cabinet.height - pad) {
      y = lowered;
    }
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
