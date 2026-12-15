"use client";

import { Route } from "lucide-react";
import { acLoadMessage, acLoopLoads, formatAmps, formatWatts, type AcLoad } from "@/lib/acLoad";
import { formatAcLoopLabel } from "@/lib/annotations";
import { formatPixelCount, PORT_PIXEL_LIMIT, portLoadMessage, receivingPortLoads, type PortLoad } from "@/lib/portLoad";
import { Button } from "@/components/ui/Button";
import { FieldGroup, NumberInput, SelectInput, TextInput } from "@/components/ui/Field";
import { useEditedProject, useEditorStore } from "@/store/editorStore";

export function MappingSettingsPanel() {
  const {
    selectedModuleIds,
    activeRouteId,
    activePowerRouteId,
    selectedPowerCabinetId,
    updateMapping,
    updateRouting,
    updatePower,
    updatePortColor,
    updateReceivingRouteLabelColor,
    updatePowerRouteLabelColor,
    updateDisplay,
    assignMapping,
    updateCabinet,
    createManualCabinetFromSelection,
    deleteManualCabinet,
    selectedManualCabinetId,
    selectManualCabinet,
    clearSelectedManualCabinet,
    updateNumbering,
    startReceivingCardRoute,
    finishReceivingCardRoute,
    clearReceivingCardRoutes,
    startPowerLoopRoute,
    finishPowerLoopRoute,
    clearPowerLoopRoutes,
    setCabinetPowerSupplies,
    updatePowerRoute
  } = useEditorStore();
  const project = useEditedProject();
  const routing = project.routing ?? { enabled: false, showLabels: true, routes: [] };
  const power = project.power ?? {
    enabled: false,
    showLabels: true,
    showSupplyBadges: false,
    defaultSuppliesPerCabinet: 1,
    wattsPerModule: 0,
    supplyVolts: 230,
    wireAmps: 16,
    cabinetSupplies: {},
    routes: []
  };
  const selectedSupplyCount = selectedPowerCabinetId
    ? power.cabinetSupplies[selectedPowerCabinetId] ?? power.defaultSuppliesPerCabinet
    : power.defaultSuppliesPerCabinet;
  const portLoads = receivingPortLoads(project);
  const loadByPort = new Map(portLoads.map((load) => [load.port, load]));
  const acLoads = acLoopLoads(project);
  const acLoadByRoute = new Map(acLoads.map((load) => [load.id, load]));
  const volts = power.supplyVolts > 0 ? power.supplyVolts : 230;
  const wireAmps = power.wireAmps > 0 ? power.wireAmps : 16;

  return (
    <section className="space-y-5">
      <div className="space-y-3">
        <h2 className="border-b border-slate-800 pb-2 text-xs font-semibold uppercase tracking-[0.2em] text-slate-300">Numbering</h2>
        <FieldGroup label="Mode">
          <SelectInput value={project.numbering.mode} onChange={(event) => updateNumbering({ mode: event.target.value as typeof project.numbering.mode })}>
            <option value="rowColumn">Row / Column</option>
            <option value="snake">Snake</option>
            <option value="vertical">Vertical</option>
            <option value="reverseRow">Reverse Row</option>
            <option value="reverseColumn">Reverse Column</option>
            <option value="custom">Custom Sequence</option>
          </SelectInput>
        </FieldGroup>
        <div className="grid grid-cols-3 gap-2">
          <FieldGroup label="Prefix">
            <TextInput value={project.numbering.prefix} onChange={(event) => updateNumbering({ prefix: event.target.value })} />
          </FieldGroup>
          <FieldGroup label="Separator">
            <TextInput value={project.numbering.separator} onChange={(event) => updateNumbering({ separator: event.target.value })} />
          </FieldGroup>
          <FieldGroup label="Start">
            <NumberInput value={project.numbering.startNumber} onValueChange={(value) => updateNumbering({ startNumber: value })} />
          </FieldGroup>
        </div>
      </div>

      <div className="space-y-3">
        <h2 className="border-b border-slate-800 pb-2 text-xs font-semibold uppercase tracking-[0.2em] text-slate-300">Port Mapping</h2>
        <label className="flex items-center justify-between rounded-lg border border-slate-700 bg-slate-950/70 px-3 py-2 text-sm text-slate-200">
          Enable mapping
          <input type="checkbox" checked={project.mapping.enabled} onChange={(event) => updateMapping({ enabled: event.target.checked })} />
        </label>
        <div className="grid grid-cols-2 gap-2">
          <FieldGroup label="Ports">
            <NumberInput value={project.mapping.portCount} min={1} onValueChange={(value) => updateMapping({ portCount: value })} />
          </FieldGroup>
          <FieldGroup label="Modules / port">
            <NumberInput value={project.mapping.modulesPerPort} min={1} onValueChange={(value) => updateMapping({ modulesPerPort: value })} />
          </FieldGroup>
        </div>
        <FieldGroup label="Direction">
          <SelectInput value={project.mapping.direction} onChange={(event) => updateMapping({ direction: event.target.value as typeof project.mapping.direction })}>
            <option value="horizontal">Horizontal cascade</option>
            <option value="vertical">Vertical cascade</option>
          </SelectInput>
        </FieldGroup>
        <label className="flex items-center justify-between rounded-lg border border-slate-700 bg-slate-950/70 px-3 py-2 text-sm text-slate-200">
          Snake data path
          <input type="checkbox" checked={project.mapping.snake} onChange={(event) => updateMapping({ snake: event.target.checked })} />
        </label>
        <Button variant="primary" className="w-full" onClick={assignMapping}>
          <Route className="h-4 w-4" />
          Generate port mapping
        </Button>
      </div>

      <div className="space-y-3">
        <h2 className="border-b border-slate-800 pb-2 text-xs font-semibold uppercase tracking-[0.2em] text-slate-300">
          Receiver Card Routing
        </h2>
        <label className="flex items-center justify-between rounded-lg border border-slate-700 bg-slate-950/70 px-3 py-2 text-sm text-slate-200">
          Show cabinet routes
          <input type="checkbox" checked={routing.enabled} onChange={(event) => updateRouting({ enabled: event.target.checked })} />
        </label>
        <label className="flex items-center justify-between rounded-lg border border-slate-700 bg-slate-950/70 px-3 py-2 text-sm text-slate-200">
          Start/end labels
          <input type="checkbox" checked={routing.showLabels} onChange={(event) => updateRouting({ showLabels: event.target.checked })} />
        </label>
        <div className="rounded-lg border border-sky-500/30 bg-sky-950/20 p-3 text-xs text-sky-100">
          Start a route, then click cabinets on the canvas in the same order as the receiving-card cable path. The first cabinet is labeled
          main/start and the last cabinet is labeled end/backup. Each controller port should stay within {formatPixelCount(PORT_PIXEL_LIMIT)} pixels.
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Button variant={activeRouteId ? "primary" : "secondary"} onClick={startReceivingCardRoute}>
            Start route
          </Button>
          <Button variant="secondary" disabled={!activeRouteId} onClick={finishReceivingCardRoute}>
            Finish route
          </Button>
        </div>
        <Button variant="danger" className="w-full" disabled={routing.routes.length === 0} onClick={clearReceivingCardRoutes}>
          Clear receiver routes
        </Button>
        <div className="space-y-2">
          {routing.routes.length === 0 ? (
            <div className="text-xs text-slate-500">No receiver-card routes yet.</div>
          ) : (
            routing.routes.map((route) => {
              const load = loadByPort.get(route.port);
              const warning = load ? portLoadMessage(load) : null;
              return (
              <div
                key={route.id}
                className={`rounded-lg border p-2 text-xs text-slate-300 ${
                  load && load.pixelsKnown && load.level !== "ok" ? "border-red-500/70 bg-red-950/40" : "border-slate-800 bg-slate-950/60"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-100">{route.name}</span>
                  <div className="flex items-center gap-2">
                    <input
                      title={`Change Port ${route.port} line color`}
                      type="color"
                      value={route.color}
                      onChange={(event) => updatePortColor(route.port, event.target.value)}
                      className="h-5 w-8 cursor-pointer rounded border border-white/20 bg-transparent p-0"
                    />
                    <input
                      title={`Change ${route.name} label text color`}
                      type="color"
                      value={route.labelColor ?? "#e0f2fe"}
                      onChange={(event) => updateReceivingRouteLabelColor(route.id, event.target.value)}
                      className="h-5 w-8 cursor-pointer rounded border border-white/20 bg-transparent p-0"
                    />
                  </div>
                </div>
                <div className="mt-1 text-slate-500">
                  Port {route.port} - {route.cabinetIds.length} cabinet{route.cabinetIds.length === 1 ? "" : "s"}
                </div>
                <div className="mt-1 text-slate-500">
                  {route.startLabel} {"->"} {route.backupLabel}
                </div>
                {load ? <PortLoadBar load={load} /> : null}
                {warning ? <p className="mt-1 leading-snug text-red-200">{warning}</p> : null}
              </div>
              );
            })
          )}
        </div>
      </div>

      <div className="space-y-3">
        <h2 className="border-b border-slate-800 pb-2 text-xs font-semibold uppercase tracking-[0.2em] text-slate-300">
          AC loop
        </h2>
        <label className="flex items-center justify-between rounded-lg border border-slate-700 bg-slate-950/70 px-3 py-2 text-sm text-slate-200">
          Show power loops
          <input type="checkbox" checked={power.enabled} onChange={(event) => updatePower({ enabled: event.target.checked })} />
        </label>
        <label className="flex items-center justify-between rounded-lg border border-slate-700 bg-slate-950/70 px-3 py-2 text-sm text-slate-200">
          Power labels
          <input type="checkbox" checked={power.showLabels} onChange={(event) => updatePower({ showLabels: event.target.checked })} />
        </label>
        <label className="flex items-center justify-between rounded-lg border border-slate-700 bg-slate-950/70 px-3 py-2 text-sm text-slate-200">
          Show PSU count badges
          <input
            type="checkbox"
            checked={power.showSupplyBadges}
            onChange={(event) => updatePower({ showSupplyBadges: event.target.checked })}
          />
        </label>
        <FieldGroup label="Default PSU per cabinet">
          <NumberInput value={power.defaultSuppliesPerCabinet} onValueChange={(value) => updatePower({ defaultSuppliesPerCabinet: value })} />
        </FieldGroup>
        <div className="grid grid-cols-3 gap-2">
          <FieldGroup label="W / module">
            <NumberInput value={power.wattsPerModule} onValueChange={(wattsPerModule) => updatePower({ wattsPerModule })} />
          </FieldGroup>
          <FieldGroup label="Volts">
            <NumberInput value={power.supplyVolts} min={1} onValueChange={(supplyVolts) => updatePower({ supplyVolts })} />
          </FieldGroup>
          <FieldGroup label="Wire amps">
            <NumberInput value={power.wireAmps} min={1} onValueChange={(wireAmps) => updatePower({ wireAmps })} />
          </FieldGroup>
        </div>
        <div className="rounded-lg border border-orange-500/30 bg-orange-950/20 p-3 text-xs text-orange-100">
          Start an AC loop, then click cabinets in the order the mains power jumps cabinet-to-cabinet. A cabinet load is its module count times
          the max watts of one module, so 6 modules at 30 W is 180 W. Each loop is checked against the AC wire, usually 16 A at 220–230 V.
          At {volts} V this wire carries {formatWatts(wireAmps * volts)}.
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Button variant={activePowerRouteId ? "primary" : "secondary"} onClick={startPowerLoopRoute}>
            Start AC loop
          </Button>
          <Button variant="secondary" disabled={!activePowerRouteId} onClick={finishPowerLoopRoute}>
            Finish loop
          </Button>
        </div>
        <Button variant="danger" className="w-full" disabled={power.routes.length === 0} onClick={clearPowerLoopRoutes}>
          Clear AC loops
        </Button>
        <FieldGroup label={selectedPowerCabinetId ? `Selected cabinet PSU count` : "Selected cabinet PSU count"}>
          <NumberInput
            value={selectedSupplyCount}
            disabled={!selectedPowerCabinetId}
            onValueChange={(value) => {
              if (selectedPowerCabinetId) {
                setCabinetPowerSupplies(selectedPowerCabinetId, value);
              }
            }}
          />
        </FieldGroup>
        <div className="grid grid-cols-3 gap-2">
          {[1, 2, 3].map((count) => (
            <Button
              key={count}
              variant="ghost"
              size="sm"
              disabled={!selectedPowerCabinetId}
              onClick={() => {
                if (selectedPowerCabinetId) {
                  setCabinetPowerSupplies(selectedPowerCabinetId, count);
                }
              }}
            >
              PSU x{count}
            </Button>
          ))}
        </div>
        {!selectedPowerCabinetId && <div className="text-xs text-slate-500">Click a cabinet with the AC loop tool to edit its PSU count.</div>}
        <div className="space-y-2">
          {power.routes.length === 0 ? (
            <div className="text-xs text-slate-500">No AC loops yet.</div>
          ) : (
            power.routes.map((route) => {
              const load = acLoadByRoute.get(route.id);
              const warning = load ? acLoadMessage(load) : null;
              const over = Boolean(load?.wattsKnown && load.level !== "ok");
              return (
              <div
                key={route.id}
                className={`rounded-lg border p-2 text-xs text-orange-100 ${
                  over ? "border-red-500/70 bg-red-950/40" : "border-orange-900/60 bg-orange-950/20"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold">{formatAcLoopLabel(route.name)}</span>
                  <div className="flex items-center gap-2">
                    <span className="h-3 w-3 rounded-full border border-white/30" style={{ backgroundColor: route.color }} />
                    <input
                      title={`Change ${route.name} label text color`}
                      type="color"
                      value={route.labelColor ?? "#fff7ed"}
                      onChange={(event) => updatePowerRouteLabelColor(route.id, event.target.value)}
                      className="h-5 w-8 cursor-pointer rounded border border-white/20 bg-transparent p-0"
                    />
                  </div>
                </div>
                <div className="mt-1 text-orange-200/70">
                  {route.cabinetIds.length} cabinet{route.cabinetIds.length === 1 ? "" : "s"} in AC loop
                  {load && load.cabinets.length > 0
                    ? ` · ${load.modules} module${load.modules === 1 ? "" : "s"}${
                        load.wattsKnown ? ` · ${formatWatts(load.watts)} · ${formatAmps(load.amps)}` : ""
                      }`
                    : ""}
                </div>
                {load && load.cabinets.length > 0 ? (
                  <div className="mt-2 space-y-1 text-orange-100/90">
                    {load.cabinets.map((cabinet) => (
                      <div key={cabinet.id}>
                        {cabinet.label}
                        {load.wattsKnown
                          ? ` · ${cabinet.modules} × ${formatWatts(power.wattsPerModule)} = ${formatWatts(cabinet.watts)}`
                          : ` · ${cabinet.modules} module${cabinet.modules === 1 ? "" : "s"}`}
                      </div>
                    ))}
                  </div>
                ) : null}
                {load && load.cabinets.length > 0 ? <AcLoadBar load={load} /> : null}
                {warning ? <p className="mt-1 leading-snug text-red-200">{warning}</p> : null}
                <div className="mt-2 grid grid-cols-1 gap-2">
                  <FieldGroup label="Start label">
                    <TextInput
                      value={route.sourceLabel}
                      onChange={(event) => updatePowerRoute(route.id, { sourceLabel: formatAcLoopLabel(event.target.value) })}
                    />
                  </FieldGroup>
                  <FieldGroup label="End label">
                    <TextInput
                      value={route.endLabel}
                      onChange={(event) => updatePowerRoute(route.id, { endLabel: formatAcLoopLabel(event.target.value) })}
                    />
                  </FieldGroup>
                </div>
              </div>
              );
            })
          )}
        </div>
      </div>

      <div className="space-y-3">
        <h2 className="border-b border-slate-800 pb-2 text-xs font-semibold uppercase tracking-[0.2em] text-slate-300">Cabinets</h2>
        <label className="flex items-center justify-between rounded-lg border border-slate-700 bg-slate-950/70 px-3 py-2 text-sm text-slate-200">
          Cabinet mode
          <input type="checkbox" checked={project.cabinet.enabled} onChange={(event) => updateCabinet({ enabled: event.target.checked })} />
        </label>
        <FieldGroup label="Cabinet layout mode">
          <SelectInput value={project.cabinet.mode} onChange={(event) => updateCabinet({ mode: event.target.value as typeof project.cabinet.mode })}>
            <option value="auto">Auto grid cabinets</option>
            <option value="manual">Manual cabinets</option>
          </SelectInput>
        </FieldGroup>
        <div className="grid grid-cols-2 gap-2">
          <FieldGroup label="Cabinet width">
            <NumberInput
              value={project.cabinet.width}
              disabled={project.cabinet.mode === "manual"}
              onValueChange={(value) => updateCabinet({ width: value })}
            />
          </FieldGroup>
          <FieldGroup label="Cabinet height">
            <NumberInput
              value={project.cabinet.height}
              disabled={project.cabinet.mode === "manual"}
              onValueChange={(value) => updateCabinet({ height: value })}
            />
          </FieldGroup>
        </div>
        <FieldGroup label="Cabinet rotation">
          <SelectInput value={project.cabinet.rotation} onChange={(event) => updateCabinet({ rotation: Number(event.target.value) as typeof project.cabinet.rotation })}>
            <option value={0}>0deg</option>
            <option value={90}>90deg</option>
            <option value={180}>180deg</option>
            <option value={270}>270deg</option>
          </SelectInput>
        </FieldGroup>
        <div className="rounded-lg border border-slate-700 bg-slate-950/70 p-3 text-xs text-slate-400">
          Select modules and create a cabinet for that area. To change one cabinet, click it with the Cabinet tool or in the list, then Clear
          selected. The other cabinets stay, so you can draw a new one only where you need it.
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Button size="sm" variant="primary" disabled={selectedModuleIds.length === 0} onClick={createManualCabinetFromSelection}>
            Create from selection
          </Button>
          <Button size="sm" variant="danger" disabled={!selectedManualCabinetId} onClick={clearSelectedManualCabinet}>
            Clear selected
          </Button>
        </div>
        {(project.cabinet.customCabinets ?? []).length > 0 && (
          <div className="space-y-2">
            {(project.cabinet.customCabinets ?? []).map((cabinet, index) => {
              const selected = cabinet.id === selectedManualCabinetId;
              return (
              <div
                key={cabinet.id}
                className={`rounded-lg border p-2 text-xs text-slate-300 ${
                  selected ? "border-amber-400/80 bg-amber-950/30" : "border-slate-800 bg-slate-950/60"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <button type="button" className="font-semibold text-slate-100" onClick={() => selectManualCabinet(cabinet.id)}>
                    Manual Cabinet {index + 1}
                  </button>
                  <Button size="sm" variant="ghost" onClick={() => deleteManualCabinet(cabinet.id)}>
                    Delete
                  </Button>
                </div>
                <div className="mt-1 text-slate-500">
                  {selected ? "Selected. Clear removes only this cabinet. " : ""}
                  {cabinet.width} x {cabinet.height} {project.wall.unit} - {cabinet.modulesWide} x {cabinet.modulesHigh} modules
                </div>
              </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="space-y-2">
        <h2 className="border-b border-slate-800 pb-2 text-xs font-semibold uppercase tracking-[0.2em] text-slate-300">Canvas Layers</h2>
        {[
          ["showGrid", "Grid"],
          ["showNumbers", "Module numbers"],
          ["showCabinets", "Cabinet boundaries"],
          ["showDataPaths", "Data paths"],
          ["showDimensions", "Dimension lines"],
          ["showCoordinates", "Coordinate labels"]
        ].map(([key, label]) => (
          <label key={key} className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-950/50 px-3 py-2 text-sm text-slate-300">
            {label}
            <input
              type="checkbox"
              checked={Boolean(project.display[key as keyof typeof project.display])}
              onChange={(event) => updateDisplay({ [key]: event.target.checked })}
            />
          </label>
        ))}
        <FieldGroup label="Module text color">
          <TextInput
            type="color"
            value={project.display.moduleTextColor ?? "#e2e8f0"}
            onChange={(event) => updateDisplay({ moduleTextColor: event.target.value })}
          />
        </FieldGroup>
      </div>
    </section>
  );
}

function AcLoadBar({ load }: { load: AcLoad }) {
  const width = Math.min(100, Math.max(0, load.ratio * 100));
  const red = load.wattsKnown && load.level !== "ok";
  return (
    <div className="mt-2">
      <div className="mb-1 flex items-center justify-between gap-2 text-[10px] text-orange-200/80">
        <span>Wire load</span>
        <span className={red ? "font-semibold text-red-200" : "text-orange-50"}>
          {load.wattsKnown ? `${formatAmps(load.amps)} / ${formatAmps(load.limitAmps)}` : "Set W / module"}
        </span>
      </div>
      <div
        className="h-2 overflow-hidden rounded-full bg-slate-800"
        role="meter"
        aria-valuemin={0}
        aria-valuemax={load.limitAmps}
        aria-valuenow={load.wattsKnown ? load.amps : 0}
      >
        <div className={`h-full rounded-full ${red ? "bg-red-500" : "bg-emerald-500"}`} style={{ width: `${load.wattsKnown ? width : 0}%` }} />
      </div>
    </div>
  );
}

function PortLoadBar({ load }: { load: PortLoad }) {
  const width = Math.min(100, Math.max(0, load.ratio * 100));
  const red = load.pixelsKnown && load.level !== "ok";
  return (
    <div className="mt-2">
      <div className="mb-1 flex items-center justify-between gap-2 text-[10px] text-slate-400">
        <span>Port load</span>
        <span className={red ? "font-semibold text-red-200" : "text-slate-300"}>
          {formatPixelCount(load.pixels)} / {formatPixelCount(PORT_PIXEL_LIMIT)}
        </span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-slate-800" role="meter" aria-valuemin={0} aria-valuemax={PORT_PIXEL_LIMIT} aria-valuenow={load.pixels}>
        <div className={`h-full rounded-full ${red ? "bg-red-500" : "bg-emerald-500"}`} style={{ width: `${width}%` }} />
      </div>
    </div>
  );
}
