"use client";

import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { FieldGroup, NumberInput, SelectInput, TextInput } from "@/components/ui/Field";
import { exportProjectPdf, type PdfExportOptions, type PdfScaleMode } from "@/lib/pdf";
import { effectiveSheet, readableScalePercent } from "@/lib/sheet";
import { generateProjectSvg } from "@/lib/svg";
import { drawResolumeTestCard, exportResolumeTestVideo, planResolumeTestVideo, resolumeTestLayout, TEST_VIDEO_SECONDS } from "@/lib/testVideo";
import { useEditedProject, useEditorStore } from "@/store/editorStore";
import type { SheetSettings } from "@/types/project";

interface ExportDialogProps {
  open: boolean;
  onClose: () => void;
}

const WATERMARK_PASSWORD = "1989";
const WATERMARK_EMAIL = "jhonjubenmallari@gmail.com";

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

export function ExportDialog({ open, onClose }: ExportDialogProps) {
  const { project, updateSheet, selectedPlacedId } = useEditorStore();
  const edited = useEditedProject();
  const previewRef = useRef<HTMLCanvasElement | null>(null);
  const [layers, setLayers] = useState(initialLayers);
  const [watermarkOn, setWatermarkOn] = useState(true);
  const [watermarkPassword, setWatermarkPassword] = useState("");
  const [watermarkError, setWatermarkError] = useState(false);
  const [videoBusy, setVideoBusy] = useState(false);
  const [videoMessage, setVideoMessage] = useState("");
  const [outputWidth, setOutputWidth] = useState(3840);
  const sheet = project.sheet;
  const fitted = effectiveSheet(project);
  const testLayout = resolumeTestLayout(edited);
  const videoPlan = planResolumeTestVideo(edited, outputWidth);

  useEffect(() => {
    if (!open) return;
    const layout = planResolumeTestVideo(edited, outputWidth);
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
      drawResolumeTestCard(fullCtx, edited, ((now - started) / 1000) % TEST_VIDEO_SECONDS, outputWidth);
      ctx.drawImage(full, 0, 0, canvas.width, canvas.height);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [open, edited, outputWidth]);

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
    setVideoBusy(true);
    setVideoMessage("Preparing the test card…");
    try {
      const plan = planResolumeTestVideo(current, outputWidth);
      await exportResolumeTestVideo(current, (frame, total) => setVideoMessage(`Encoding ${frame} / ${total}`), outputWidth);
      setVideoMessage(
        plan?.divided
          ? `Saved the divided MP4 at ${plan.contentWidth} × ${plan.contentHeight}. In Resolume, set the composition to that size and play it at 1:1. The top slice is the left of the wall.`
          : "Saved the MP4. In Resolume, set the composition to this resolution and play it at 1:1."
      );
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
          {testLayout && videoPlan ? (
            <div className="mt-3">
              <FieldGroup label="Processor output width (px)">
                <NumberInput min={2} value={outputWidth} onValueChange={(value) => setOutputWidth(Math.max(2, Math.round(value)))} />
              </FieldGroup>
              <p className="mt-2 text-xs text-slate-400">
                {videoPlan.divided
                  ? `The long wall is cut on cabinet edges into ${videoPlan.slices.length} slices and stacked, so the video matches the divided mapping instead of the full strip. Top slice is the left of the wall. Slices ${videoPlan.slices.map((slice) => `${slice.width}×${slice.height}`).join(", ")}. Video ${videoPlan.contentWidth} × ${videoPlan.contentHeight}.`
                  : `One test card for the whole wall, ${videoPlan.contentWidth} × ${videoPlan.contentHeight}. Lower the output width to divide a long screen the way the processor mapping does.`}
                {videoPlan.fileWidth !== videoPlan.contentWidth || videoPlan.fileHeight !== videoPlan.contentHeight
                  ? ` The file is ${videoPlan.fileWidth} × ${videoPlan.fileHeight} because H.264 needs even dimensions.`
                  : ""}
              </p>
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
