"use client";

import { X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { Button } from "@/components/ui/Button";
import { FieldGroup, NumberInput, SelectInput, TextInput } from "@/components/ui/Field";
import { exportProjectPdf, type PdfExportOptions, type PdfScaleMode } from "@/lib/pdf";
import { effectiveSheet, readableScalePercent } from "@/lib/sheet";
import { generateProjectSvg } from "@/lib/svg";
import {
  cabinetRowCount,
  drawResolumeTestCard,
  exportResolumeTestVideo,
  flowsFromCabinetRowBands,
  flowsFromReceivingRoutes,
  loopFinishedFirstRowOfBand,
  modulePixelAspectMismatch,
  planResolumeTestVideo,
  resolumeTestLayout,
  serpentineBandForCabinet,
  TEST_VIDEO_SECONDS,
  type TestVideoOptions,
  type VideoFlowArrange,
  type VideoFlowLayer,
  type VideoLoopJoin,
  type VideoOutputShape
} from "@/lib/testVideo";
import { useEditedProject, useEditorStore } from "@/store/editorStore";
import type { SheetSettings } from "@/types/project";

interface ExportDialogProps {
  open: boolean;
  onClose: () => void;
}

const WATERMARK_PASSWORD = "1989";
const WATERMARK_EMAIL = "jhonjubenmallari@gmail.com";
const FLOW_COLORS = ["#38bdf8", "#34d399", "#fbbf24", "#f472b6", "#a78bfa", "#fb7185"];

const initialLayers = {
  showHeader: true,
  showLegend: true,
  showDimensions: true,
  showModuleNumbers: true,
  showRoutes: true,
  showPower: true,
  showAnnotations: true,
  detailPages: false
};

type ProcessorDivideMode = "auto" | "cabinet";

export function ExportDialog({ open, onClose }: ExportDialogProps) {
  const { project, updateSheet, updateModuleSettings, selectedPlacedId } = useEditorStore();
  const edited = useEditedProject();
  const previewRef = useRef<HTMLCanvasElement | null>(null);
  const pickerRef = useRef<HTMLCanvasElement | null>(null);
  const [layers, setLayers] = useState(initialLayers);
  const [watermarkOn, setWatermarkOn] = useState(true);
  const [watermarkPassword, setWatermarkPassword] = useState("");
  const [watermarkError, setWatermarkError] = useState(false);
  const [videoBusy, setVideoBusy] = useState(false);
  const [videoMessage, setVideoMessage] = useState("");
  const [outputWidth, setOutputWidth] = useState(3840);
  const [outputShape, setOutputShape] = useState<VideoOutputShape>("wall");
  const [processorMode, setProcessorMode] = useState<ProcessorDivideMode>("cabinet");
  const [arrange, setArrange] = useState<VideoFlowArrange>("spatial");
  const [loopJoin, setLoopJoin] = useState<VideoLoopJoin>("continue");
  const [flows, setFlows] = useState<VideoFlowLayer[]>([]);
  const [activeFlowId, setActiveFlowId] = useState<string | null>(null);
  const [rowsPerLoop, setRowsPerLoop] = useState(1);
  const sheet = project.sheet;
  const fitted = effectiveSheet(project);
  const testLayout = resolumeTestLayout(edited);
  const aspectMismatch = modulePixelAspectMismatch(edited);
  const rowCount = cabinetRowCount(edited);
  const showCabinetFlows = outputShape === "wall" || processorMode === "cabinet";
  const videoOptions = useMemo<TestVideoOptions>(() => {
    if (outputShape === "wall") return { outputShape: "wall", flows, arrange, loopJoin };
    if (processorMode === "cabinet") return { outputShape: "processor", flows, arrange, loopJoin };
    return { outputShape: "processor", maxSliceWidth: outputWidth, loopJoin: "stack" };
  }, [outputShape, processorMode, flows, arrange, loopJoin, outputWidth]);
  const videoPlan = planResolumeTestVideo(edited, videoOptions);
  const activeFlow = flows.find((flow) => flow.id === activeFlowId) ?? null;
  const activeLoopNumber = activeFlow ? flows.findIndex((flow) => flow.id === activeFlow.id) + 1 : 0;

  useEffect(() => {
    if (!open) return;
    const layout = planResolumeTestVideo(edited, videoOptions);
    const canvas = previewRef.current;
    const ctx = canvas?.getContext("2d");
    if (!layout || !canvas || !ctx) return;
    const scale = Math.min(1, 720 / layout.fileWidth, 420 / layout.fileHeight);
    canvas.width = Math.max(2, Math.round(layout.fileWidth * scale));
    canvas.height = Math.max(2, Math.round(layout.fileHeight * scale));
    const full = document.createElement("canvas");
    const fullCtx = full.getContext("2d");
    if (!fullCtx) return;
    const started = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      drawResolumeTestCard(fullCtx, edited, ((now - started) / 1000) % TEST_VIDEO_SECONDS, videoOptions);
      ctx.drawImage(full, 0, 0, canvas.width, canvas.height);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [open, edited, videoOptions]);

  useEffect(() => {
    if (!open || !showCabinetFlows || !testLayout) return;
    const canvas = pickerRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const scale = Math.min(1, 520 / testLayout.width, 320 / testLayout.height);
    canvas.width = Math.max(2, Math.round(testLayout.width * scale));
    canvas.height = Math.max(2, Math.round(testLayout.height * scale));
    paintCabinetPicker(ctx, testLayout, flows, activeFlowId, scale);
  }, [open, showCabinetFlows, testLayout, flows, activeFlowId]);

  if (!open) return null;

  function updateLayers(partial: Partial<typeof initialLayers>) {
    setLayers((current) => ({ ...current, ...partial }));
  }

  function exportPdf() {
    const current = useEditorStore.getState().project;
    const options: PdfExportOptions = {
      pageSize: current.sheet.pageSize,
      customWidth: current.sheet.customWidth,
      customHeight: current.sheet.customHeight,
      orientation: current.sheet.orientation,
      margin: current.sheet.margin,
      scaleMode: current.sheet.scaleMode === "custom" ? "custom" : "fit",
      scalePercent: current.sheet.scalePercent,
      ...layers,
      showWatermark: watermarkOn
    };
    exportProjectPdf(current, options);
  }

  function downloadSvg() {
    const blob = new Blob([generateProjectSvg(project)], { type: "image/svg+xml" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${project.projectName.replace(/\s+/g, "-").toLowerCase()}-mapping.svg`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  async function exportVideo() {
    const state = useEditorStore.getState();
    const placed = state.selectedPlacedId ? state.project.placedProjects.find((item) => item.id === state.selectedPlacedId) : null;
    const current = placed?.project ?? state.project;
    const options: TestVideoOptions =
      outputShape === "wall"
        ? { outputShape: "wall", flows, arrange, loopJoin }
        : processorMode === "cabinet"
          ? { outputShape: "processor", flows, arrange, loopJoin }
          : { outputShape: "processor", maxSliceWidth: outputWidth, loopJoin: "stack" };
    if (outputShape === "processor" && processorMode === "cabinet" && flows.every((flow) => flow.cabinetIndexes.length === 0)) {
      setVideoMessage("Start a layer and click cabinets on the map before exporting the processor canvas.");
      return;
    }
    setVideoBusy(true);
    setVideoMessage("Preparing the test card…");
    try {
      const plan = planResolumeTestVideo(current, options);
      await exportResolumeTestVideo(current, (frame, total) => setVideoMessage(`Encoding ${frame} / ${total}`), options);
      if (plan?.outputShape === "wall") {
        setVideoMessage(
          `Saved the wall-screen MP4 at ${plan.contentWidth} × ${plan.contentHeight}. This matches the original panel layout. In Resolume, set the composition to that size and play it at 1:1.`
        );
      } else if (plan?.divided) {
        setVideoMessage(
          plan.loopJoin === "continue"
            ? `Saved the processor MP4 at ${plan.contentWidth} × ${plan.contentHeight}. Loop 2 continues after the end of Loop 1 on the same strip.`
            : `Saved the stacked processor MP4 at ${plan.contentWidth} × ${plan.contentHeight}. Loop 2 is under Loop 1. Map those slices back onto the original screen in the processor.`
        );
      } else {
        setVideoMessage("Saved the MP4. In Resolume, set the composition to this resolution and play it at 1:1.");
      }
    } catch (error) {
      setVideoMessage(error instanceof Error ? error.message : "Could not export the video.");
    } finally {
      setVideoBusy(false);
    }
  }

  function downloadPng() {
    const svg = generateProjectSvg(project);
    const image = new Image();
    const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
    image.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = Math.min(8000, Math.max(1, image.width * 2));
      canvas.height = Math.min(8000, Math.max(1, image.height * 2));
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.fillStyle = "#020617";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      const anchor = document.createElement("a");
      anchor.download = `${project.projectName.replace(/\s+/g, "-").toLowerCase()}-mapping.png`;
      anchor.href = canvas.toDataURL("image/png");
      anchor.click();
      URL.revokeObjectURL(url);
    };
    image.src = url;
  }

  function startFlowLayer() {
    setProcessorMode("cabinet");
    const empty = flows.find((flow) => flow.cabinetIndexes.length === 0);
    if (empty) {
      setActiveFlowId(empty.id);
      return;
    }
    const id = `loop-${Date.now()}`;
    setFlows((current) => [...current, { id, cabinetIndexes: [] }]);
    setActiveFlowId(id);
  }

  function nextFlowLayer() {
    const id = `loop-${Date.now()}`;
    setFlows((current) => [...current.filter((flow) => flow.cabinetIndexes.length > 0), { id, cabinetIndexes: [] }]);
    setActiveFlowId(id);
  }

  function endLoop() {
    setFlows((current) => current.filter((flow) => flow.cabinetIndexes.length > 0));
    setActiveFlowId(null);
    setVideoMessage("Loop ended. Start loop or Next loop for another layer, or keep building row bands on a loop.");
  }

  /** End the first row of this loop and keep the next row(s) on the same layer (serpentine), like Build row loops. */
  function completeBandOnActiveLoop() {
    if (!activeFlow) {
      setVideoMessage("Start a loop and click at least one cabinet on the first row first.");
      return;
    }
    const anchor = activeFlow.cabinetIndexes[0];
    const band = serpentineBandForCabinet(edited, anchor, rowsPerLoop);
    if (band.length === 0) {
      setVideoMessage("Could not find a cabinet band for this loop.");
      return;
    }
    setFlows((current) => current.map((flow) => (flow.id === activeFlow.id ? { ...flow, cabinetIndexes: band } : flow)));
    setArrange("spatial");
    setLoopJoin("continue");
    setOutputShape("processor");
    setProcessorMode("cabinet");
    setVideoMessage(
      `Same loop continued through ${rowsPerLoop} row${rowsPerLoop === 1 ? "" : "s"} (serpentine). Second row stays on this layer — do not start a new loop yet.`
    );
  }

  function clearFlows() {
    setFlows([]);
    setActiveFlowId(null);
  }

  function useReceiverRoutes() {
    const next = flowsFromReceivingRoutes(edited);
    setFlows(next);
    setActiveFlowId(next[next.length - 1]?.id ?? null);
    setProcessorMode("cabinet");
    setArrange("chain");
    setVideoMessage(
      next.length
        ? `Loaded ${next.length} route loop${next.length === 1 ? "" : "s"} from receiver-card routes.`
        : "No receiver-card routes to load. Build routes on the canvas first, or click cabinets here."
    );
  }

  function buildRowLoops() {
    const rows = Math.max(1, Math.min(Math.max(1, rowCount), Math.round(rowsPerLoop) || 1));
    const next = flowsFromCabinetRowBands(edited, rows);
    setFlows(next);
    setActiveFlowId(next[0]?.id ?? null);
    setProcessorMode("cabinet");
    // Keep each loop’s rows as rows, place the next loop beside it:
    // 4 wall rows → 2 video rows tall, L1 | L2 wide (width & height both change).
    setArrange("spatial");
    setLoopJoin("continue");
    setOutputShape("processor");
    const loopCount = next.length;
    setVideoMessage(
      next.length
        ? `Built ${loopCount} loop${loopCount === 1 ? "" : "s"} (${rows} wall row${
            rows === 1 ? "" : "s"
          } each). Video folds to ${rows} row${rows === 1 ? "" : "s"} tall with loops side by side (L1 | L2), so width and height both change.`
        : "No cabinets to divide into row loops yet."
    );
  }

  function addCabinetToActiveFlow(cabinetIndex: number) {
    if (!activeFlowId) {
      const id = `loop-${Date.now()}`;
      setFlows([{ id, cabinetIndexes: [cabinetIndex] }]);
      setActiveFlowId(id);
      if (rowsPerLoop > 1) {
        setVideoMessage(
          `Loop started on CAB ${cabinetIndex}. Click along the first row, then End row · same loop to keep the next row on this layer (like Build row loops with ${rowsPerLoop} rows).`
        );
      }
      return;
    }
    setFlows((current) => {
      const next = current.map((flow) => {
        if (flow.id !== activeFlowId) return flow;
        if (flow.cabinetIndexes.includes(cabinetIndex)) return flow;
        return { ...flow, cabinetIndexes: [...flow.cabinetIndexes, cabinetIndex] };
      });
      const active = next.find((flow) => flow.id === activeFlowId);
      if (active && rowsPerLoop > 1 && loopFinishedFirstRowOfBand(edited, active.cabinetIndexes, rowsPerLoop)) {
        const band = serpentineBandForCabinet(edited, active.cabinetIndexes[0], rowsPerLoop);
        if (band.length > active.cabinetIndexes.length) {
          setArrange("spatial");
          setLoopJoin("continue");
          setOutputShape("processor");
          setProcessorMode("cabinet");
          setVideoMessage(
            `First row complete — filled the rest of this band on the same loop (serpentine). Second row stays Layer/Loop ${
              next.findIndex((flow) => flow.id === activeFlowId) + 1
            }.`
          );
          return next.map((flow) => (flow.id === activeFlowId ? { ...flow, cabinetIndexes: band } : flow));
        }
      }
      return next;
    });
  }

  function onPickerClick(event: MouseEvent<HTMLCanvasElement>) {
    if (!testLayout || !pickerRef.current) return;
    const canvas = pickerRef.current;
    const rect = canvas.getBoundingClientRect();
    // object-contain / max-height letterboxes the bitmap inside the element box.
    const scale = Math.min(rect.width / Math.max(1, canvas.width), rect.height / Math.max(1, canvas.height));
    const drawnWidth = canvas.width * scale;
    const drawnHeight = canvas.height * scale;
    const offsetX = (rect.width - drawnWidth) / 2;
    const offsetY = (rect.height - drawnHeight) / 2;
    const localX = event.clientX - rect.left - offsetX;
    const localY = event.clientY - rect.top - offsetY;
    if (localX < 0 || localY < 0 || localX > drawnWidth || localY > drawnHeight) return;
    const x = (localX / drawnWidth) * testLayout.width;
    const y = (localY / drawnHeight) * testLayout.height;
    const hit = [...testLayout.cabinets]
      .reverse()
      .find((cabinet) => x >= cabinet.x && x <= cabinet.x + cabinet.width && y >= cabinet.y && y <= cabinet.y + cabinet.height);
    if (hit) addCabinetToActiveFlow(hit.index);
  }

  function swapModulePixels() {
    updateModuleSettings({
      pixelWidth: edited.module.pixelHeight,
      pixelHeight: edited.module.pixelWidth
    });
    setVideoMessage(
      `Swapped module pixels to ${edited.module.pixelHeight} × ${edited.module.pixelWidth}. The wall resolution now follows the physical orientation.`
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
      <div className="panel max-h-[86vh] w-full max-w-2xl overflow-y-auto rounded-2xl p-5">
        <div className="mb-5 flex items-center justify-between">
          <div>
            <h2 className="text-lg font-semibold text-sky-50">Export technical documentation</h2>
            <p className="text-sm text-slate-400">Choose the page, scale, and which labels stay on the sheet.</p>
          </div>
          <Button size="icon" variant="ghost" onClick={onClose}>
            <X className="h-4 w-4" />
          </Button>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <FieldGroup label="PDF page size">
            <SelectInput value={sheet.pageSize} onChange={(event) => updateSheet({ pageSize: event.target.value as SheetSettings["pageSize"] })}>
              <option value="a4">A4</option>
              <option value="a3">A3</option>
              <option value="a2">A2</option>
              <option value="a1">A1</option>
              <option value="custom">Custom</option>
            </SelectInput>
          </FieldGroup>
          <FieldGroup label="Orientation">
            <SelectInput
              value={fitted.orientation}
              onChange={(event) => updateSheet({ orientation: event.target.value as SheetSettings["orientation"], lockOrientation: true })}
            >
              <option value="landscape">Landscape</option>
              <option value="portrait">Portrait</option>
            </SelectInput>
          </FieldGroup>
          {sheet.pageSize === "custom" && (
            <>
              <FieldGroup label="Width (mm)">
                <NumberInput min={80} value={sheet.customWidth} onValueChange={(customWidth) => updateSheet({ customWidth })} />
              </FieldGroup>
              <FieldGroup label="Height (mm)">
                <NumberInput min={80} value={sheet.customHeight} onValueChange={(customHeight) => updateSheet({ customHeight })} />
              </FieldGroup>
            </>
          )}
          <FieldGroup label="Margin (mm)">
            <NumberInput min={0} value={sheet.margin} onValueChange={(margin) => updateSheet({ margin })} />
          </FieldGroup>
          <FieldGroup label="Scale">
            <SelectInput
              value={sheet.scaleMode}
              onChange={(event) => {
                const scaleMode = event.target.value as PdfScaleMode;
                if (scaleMode === "readable") {
                  updateSheet({
                    scaleMode: "custom",
                    scalePercent: readableScalePercent(project),
                    orientation: fitted.orientation,
                    lockOrientation: true
                  });
                } else if (scaleMode === "custom") updateSheet({ scaleMode: "custom", orientation: fitted.orientation, lockOrientation: true });
                else updateSheet({ scaleMode: "fit", scalePercent: 100 });
              }}
            >
              <option value="fit">Fit on page 1</option>
              <option value="readable">Keep labels readable</option>
              <option value="custom">Custom percent</option>
            </SelectInput>
          </FieldGroup>
          {sheet.scaleMode === "custom" && (
            <FieldGroup label="Scale percent">
              <NumberInput min={25} value={sheet.scalePercent} onValueChange={(scalePercent) => updateSheet({ scalePercent })} />
            </FieldGroup>
          )}
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2">
          <Toggle label="Header and title" checked={layers.showHeader} onChange={(showHeader) => updateLayers({ showHeader })} />
          <Toggle label="Port legend" checked={layers.showLegend} onChange={(showLegend) => updateLayers({ showLegend })} />
          <Toggle label="Dimension lines" checked={layers.showDimensions} onChange={(showDimensions) => updateLayers({ showDimensions })} />
          <Toggle label="Module numbers" checked={layers.showModuleNumbers} onChange={(showModuleNumbers) => updateLayers({ showModuleNumbers })} />
          <Toggle label="Receiver routes" checked={layers.showRoutes} onChange={(showRoutes) => updateLayers({ showRoutes })} />
          <Toggle label="AC loops" checked={layers.showPower} onChange={(showPower) => updateLayers({ showPower })} />
          <Toggle label="Text, lines, and shapes" checked={layers.showAnnotations} onChange={(showAnnotations) => updateLayers({ showAnnotations })} />
          <Toggle label="Column detail pages" checked={layers.detailPages} onChange={(detailPages) => updateLayers({ detailPages })} />
        </div>

        <div className="mt-4 rounded-xl border border-slate-700 bg-slate-950/70 p-3">
          <div className="text-sm font-medium text-slate-100">Watermark</div>
          <p className="mt-1 text-xs text-slate-400">
            JHON JUBEN MALLARI is printed at the top of every PDF page. To remove it, enter the password. For the password, email{" "}
            <a className="text-sky-300 underline" href={`mailto:${WATERMARK_EMAIL}`}>
              {WATERMARK_EMAIL}
            </a>
            .
          </p>
          {watermarkOn ? (
            <form
              className="mt-3 flex flex-wrap items-center gap-2"
              onSubmit={(event) => {
                event.preventDefault();
                if (watermarkPassword.trim() === WATERMARK_PASSWORD) {
                  setWatermarkOn(false);
                  setWatermarkError(false);
                  setWatermarkPassword("");
                } else {
                  setWatermarkError(true);
                }
              }}
            >
              <div className="min-w-36 flex-1">
                <TextInput
                  type="password"
                  value={watermarkPassword}
                  placeholder="Password"
                  autoComplete="off"
                  onChange={(event) => {
                    setWatermarkPassword(event.target.value);
                    setWatermarkError(false);
                  }}
                />
              </div>
              <Button type="submit" size="sm" variant="secondary">
                Remove watermark
              </Button>
            </form>
          ) : (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-emerald-300">Watermark removed. The next PDF will not include the name.</span>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => {
                  setWatermarkOn(true);
                  setWatermarkError(false);
                }}
              >
                Show watermark
              </Button>
            </div>
          )}
          {watermarkError && <p className="mt-2 text-xs text-rose-300">That password is not correct.</p>}
        </div>

        <div className="mt-4 rounded-xl border border-slate-700 bg-slate-950/70 p-3 text-xs text-slate-400">
          Fit on page 1 keeps the walls clear of the title. Dimension lines sit just outside the wall, with the width above it and the height
          beside it. Cabinet names, receiver routes, and AC loops stay on the sheet.
        </div>

        <div className="mt-4 rounded-xl border border-slate-700 bg-slate-950/70 p-3">
          <div className="text-sm font-medium text-slate-100">Resolume test video</div>
          <p className="mt-1 text-xs text-slate-400">
            {testLayout
              ? `${edited.projectName || "This wall"} · wall ${testLayout.width} × ${testLayout.height} px · ${testLayout.cabinets.length} cabinet${testLayout.cabinets.length === 1 ? "" : "s"}.`
              : "Set the module pixel width and height first. The video uses that pixel size."}
            {selectedPlacedId ? " This export uses the wall you are editing." : ""}
          </p>

          {aspectMismatch ? (
            <div className="mt-3 rounded-lg border border-amber-500/40 bg-amber-950/30 p-3 text-xs text-amber-100">
              <p>
                Module pixels look swapped for this wall. The physical module is{" "}
                {edited.module.height > edited.module.width ? "taller than wide" : "wider than tall"}, but the pixel size is the other way
                around, so a portrait wall exports as a landscape video ({testLayout ? `${testLayout.width} × ${testLayout.height}` : "—"}).
              </p>
              <div className="mt-2">
                <Button type="button" size="sm" variant="secondary" onClick={swapModulePixels}>
                  Swap pixel width / height
                </Button>
              </div>
            </div>
          ) : null}

          {testLayout ? (
            <div className="mt-3 space-y-3">
              <FieldGroup label="Output video shape">
                <SelectInput value={outputShape} onChange={(event) => setOutputShape(event.target.value as VideoOutputShape)}>
                  <option value="wall">Original wall screen</option>
                  <option value="processor">Divided processor canvas</option>
                </SelectInput>
              </FieldGroup>
              <p className="text-xs text-slate-400">
                {outputShape === "wall"
                  ? `Like the PROTEC screen view: the MP4 stays the original wall ${testLayout.width} × ${testLayout.height} so the panels look like the built screen. Mapping flows are drawn on top and do not reshape the video.`
                  : "Like the PROTEC configuration view: divide the wall into processor-sized bands and stack them so the composition fits a perfect processor resolution. Map those bands back onto the original screen in the processor."}
              </p>

              {outputShape === "processor" ? (
                <FieldGroup label="How to divide">
                  <SelectInput
                    value={processorMode}
                    onChange={(event) => {
                      const mode = event.target.value as ProcessorDivideMode;
                      setProcessorMode(mode);
                      if (mode === "cabinet" && flows.length === 0) startFlowLayer();
                    }}
                  >
                    <option value="cabinet">Cabinet route loops</option>
                    <option value="auto">Auto by processor width</option>
                  </SelectInput>
                </FieldGroup>
              ) : null}

              {outputShape === "processor" && processorMode === "auto" ? (
                <>
                  <FieldGroup label="Processor output width (px)">
                    <NumberInput min={2} value={outputWidth} onValueChange={(value) => setOutputWidth(Math.max(2, Math.round(value)))} />
                  </FieldGroup>
                  <p className="text-xs text-slate-400">
                    {videoPlan?.divided
                      ? `Cut on cabinet edges into ${videoPlan.slices.length} slices and stacked. Top slice is the left of the wall. Slices ${videoPlan.slices.map((slice) => `${slice.width}×${slice.height}`).join(", ")}. Video ${videoPlan.contentWidth} × ${videoPlan.contentHeight}.`
                      : `One card for the whole wall, ${videoPlan?.contentWidth ?? testLayout.width} × ${videoPlan?.contentHeight ?? testLayout.height}. Lower the output width to divide a long screen.`}
                  </p>
                </>
              ) : null}

              {showCabinetFlows ? (
                <>
                  <div className="rounded-lg border border-sky-500/30 bg-sky-950/20 p-3 text-xs text-sky-100">
                    Manual loops match Build row loops: set rows per loop (e.g. 2), Start loop, click along the first row, then{" "}
                    <span className="font-semibold">End row · same loop</span> so the second row stays on the same layer and snakes
                    right→left. Do not press Next loop until that band is done. Or use Build row loops to fill every band at once.
                    Cabinets show <span className="font-mono">L1-1</span>, <span className="font-mono">L1-2</span>…
                  </div>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    <FieldGroup label="Rows per loop">
                      <NumberInput
                        min={1}
                        value={rowsPerLoop}
                        onValueChange={(value) => setRowsPerLoop(Math.max(1, Math.min(Math.max(1, rowCount), Math.round(value) || 1)))}
                      />
                    </FieldGroup>
                    <div className="flex items-end">
                      <Button type="button" size="sm" variant="secondary" className="w-full" disabled={rowCount === 0} onClick={buildRowLoops}>
                        Build row loops
                      </Button>
                    </div>
                    <div className="flex items-end text-[11px] leading-snug text-slate-400">
                      {rowCount > 0
                        ? `${rowCount} cabinet row${rowCount === 1 ? "" : "s"} on wall → ${Math.ceil(rowCount / Math.max(1, rowsPerLoop))} loop${
                            Math.ceil(rowCount / Math.max(1, rowsPerLoop)) === 1 ? "" : "s"
                          }, each chained as one row.`
                        : "Enable cabinets to divide rows."}
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <Button type="button" size="sm" variant={activeFlowId ? "secondary" : "primary"} onClick={startFlowLayer}>
                      Start loop
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="primary"
                      disabled={!activeFlow || activeFlow.cabinetIndexes.length === 0}
                      onClick={completeBandOnActiveLoop}
                    >
                      End row · same loop
                    </Button>
                    <Button type="button" size="sm" variant="secondary" disabled={flows.length === 0} onClick={nextFlowLayer}>
                      Next loop
                    </Button>
                    <Button type="button" size="sm" variant="secondary" disabled={!activeFlowId} onClick={endLoop}>
                      End loop
                    </Button>
                    <Button type="button" size="sm" variant="secondary" onClick={useReceiverRoutes}>
                      Use receiver routes
                    </Button>
                    <Button type="button" size="sm" variant="danger" disabled={flows.length === 0} onClick={clearFlows}>
                      Clear loops
                    </Button>
                  </div>
                  {outputShape === "processor" ? (
                    <>
                      <FieldGroup label="Cabinets in each loop">
                        <SelectInput value={arrange} onChange={(event) => setArrange(event.target.value as VideoFlowArrange)}>
                          <option value="spatial">Keep 2 rows in the loop (fold layout)</option>
                          <option value="chain">Flatten loop to one long row</option>
                        </SelectInput>
                      </FieldGroup>
                      <FieldGroup label="Join loops in video">
                        <SelectInput value={loopJoin} onChange={(event) => setLoopJoin(event.target.value as VideoLoopJoin)}>
                          <option value="continue">L1 | L2 side by side (2 rows tall, wider)</option>
                          <option value="stack">L2 under L1 (taller stack)</option>
                        </SelectInput>
                      </FieldGroup>
                    </>
                  ) : null}
                  <canvas
                    ref={pickerRef}
                    className="mx-auto block h-auto max-h-72 w-auto max-w-full cursor-crosshair rounded-lg border border-slate-700 bg-slate-900"
                    onClick={onPickerClick}
                  />
                  <div className="space-y-1.5">
                    {flows.length === 0 ? (
                      <p className="text-xs text-slate-500">No route loops yet. Start a loop and click cabinets, or Build row loops.</p>
                    ) : (
                      flows.map((flow, index) => {
                        const color = FLOW_COLORS[index % FLOW_COLORS.length];
                        const selected = flow.id === activeFlowId;
                        return (
                          <button
                            key={flow.id}
                            type="button"
                            className={`flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left text-xs ${
                              selected ? "border-sky-400/70 bg-sky-950/40 text-sky-50" : "border-slate-800 bg-slate-950/60 text-slate-300"
                            }`}
                            onClick={() => setActiveFlowId(flow.id)}
                          >
                            <span className="flex items-center gap-2">
                              <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: color }} />
                              Loop {index + 1}
                              {selected ? " · clicking" : ""}
                            </span>
                            <span className="font-mono text-slate-400">
                              {flow.cabinetIndexes.length
                                ? flow.cabinetIndexes.map((cabinet, order) => `L${index + 1}-${order + 1} CAB ${cabinet}`).join(" → ")
                                : "click cabinets"}
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>
                  <p className="text-xs text-slate-400">
                    {activeFlow
                      ? `Loop ${activeLoopNumber} has ${activeFlow.cabinetIndexes.length} cabinet${
                          activeFlow.cabinetIndexes.length === 1 ? "" : "s"
                        }. Click along the first row, then End row · same loop so row 2 stays on this layer${
                          rowsPerLoop > 1 ? ` (${rowsPerLoop} rows/loop)` : ""
                        }. Use Next loop only for the next stacked band.`
                      : "Start a loop to begin the cabinet video route."}
                    {videoPlan
                      ? ` Video ${videoPlan.contentWidth} × ${videoPlan.contentHeight}${
                          videoPlan.contentHeight > videoPlan.contentWidth
                            ? " (portrait)"
                            : videoPlan.contentWidth > videoPlan.contentHeight
                              ? " (landscape)"
                              : ""
                        }.`
                      : ""}
                  </p>
                </>
              ) : null}
              {videoPlan && (videoPlan.fileWidth !== videoPlan.contentWidth || videoPlan.fileHeight !== videoPlan.contentHeight) ? (
                <p className="text-xs text-slate-500">
                  The file is {videoPlan.fileWidth} × {videoPlan.fileHeight} because H.264 needs even dimensions.
                </p>
              ) : null}
            </div>
          ) : null}
          {testLayout ? <canvas ref={previewRef} className="mt-3 h-auto max-h-80 w-full rounded-lg bg-black object-contain" /> : null}
          {videoMessage ? <p className="mt-2 text-xs text-sky-200">{videoMessage}</p> : null}
          <div className="mt-3 flex justify-end">
            <Button variant="secondary" disabled={!testLayout || videoBusy} onClick={() => void exportVideo()}>
              {videoBusy ? "Encoding MP4…" : "Export MP4"}
            </Button>
          </div>
        </div>

        <div className="mt-5 flex justify-end gap-2">
          <Button variant="secondary" onClick={downloadPng}>
            Export PNG
          </Button>
          <Button variant="secondary" onClick={downloadSvg}>
            Export SVG
          </Button>
          <Button variant="primary" onClick={exportPdf}>
            Export PDF
          </Button>
        </div>
      </div>
    </div>
  );
}

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <label className="flex items-center justify-between rounded-lg border border-slate-700 bg-slate-950/70 px-3 py-2 text-sm text-slate-200">
      {label}
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
    </label>
  );
}

function paintCabinetPicker(
  ctx: CanvasRenderingContext2D,
  layout: NonNullable<ReturnType<typeof resolumeTestLayout>>,
  flows: VideoFlowLayer[],
  activeFlowId: string | null,
  scale: number
) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = "#0f172a";
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.save();
  ctx.scale(scale, scale);
  ctx.fillStyle = "#1e293b";
  ctx.fillRect(0, 0, layout.width, layout.height);

  const membership = new Map<number, { loop: number; order: number }>();
  flows.forEach((flow, flowIndex) => {
    flow.cabinetIndexes.forEach((cabinetIndex, order) => membership.set(cabinetIndex, { loop: flowIndex + 1, order: order + 1 }));
  });

  const byIndex = new Map(layout.cabinets.map((cabinet) => [cabinet.index, cabinet]));
  flows.forEach((flow, flowIndex) => {
    const color = FLOW_COLORS[flowIndex % FLOW_COLORS.length];
    const path = flow.cabinetIndexes.map((index) => byIndex.get(index)).filter(Boolean) as typeof layout.cabinets;
    if (path.length < 2) return;
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(2, Math.min(layout.width, layout.height) * 0.008);
    ctx.beginPath();
    path.forEach((cabinet, index) => {
      const x = cabinet.x + cabinet.width / 2;
      const y = cabinet.y + cabinet.height / 2;
      if (index === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
  });

  layout.cabinets.forEach((cabinet) => {
    const member = membership.get(cabinet.index);
    const inActive = activeFlowId ? flows.find((flow) => flow.id === activeFlowId)?.cabinetIndexes.includes(cabinet.index) : false;
    const color = member ? FLOW_COLORS[(member.loop - 1) % FLOW_COLORS.length] : "#64748b";
    ctx.fillStyle = member ? `${color}55` : "rgba(51,65,85,0.95)";
    ctx.fillRect(cabinet.x, cabinet.y, cabinet.width, cabinet.height);
    ctx.strokeStyle = inActive ? "#f8fafc" : color;
    ctx.lineWidth = Math.max(2, 2 / scale);
    ctx.strokeRect(cabinet.x + 1, cabinet.y + 1, cabinet.width - 2, cabinet.height - 2);

    const title = member ? `L${member.loop}-${member.order}` : `CAB ${cabinet.index}`;
    const subtitle = member ? `CAB ${cabinet.index}` : "";
    const size = Math.max(11, Math.min(cabinet.width, cabinet.height) * (member ? 0.16 : 0.14));
    ctx.font = `800 ${size}px Arial, Helvetica, sans-serif`;
    ctx.fillStyle = "#f8fafc";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(title, cabinet.x + cabinet.width / 2, cabinet.y + cabinet.height / 2 - (subtitle ? size * 0.35 : 0));
    if (subtitle) {
      ctx.font = `600 ${Math.max(9, size * 0.55)}px Arial, Helvetica, sans-serif`;
      ctx.fillStyle = "#cbd5e1";
      ctx.fillText(subtitle, cabinet.x + cabinet.width / 2, cabinet.y + cabinet.height / 2 + size * 0.45);
    }
  });
  ctx.restore();
}
