import { formatAcLoopLabel } from "@/lib/annotations";
import { calculateCabinetLayout } from "@/lib/calculations";
import { formatPixelCount, portLoadLevel, receivingPortLoads, type PortLoadLevel } from "@/lib/portLoad";
import type { Cabinet, LedModule, LedWallProject, ModuleSettings } from "@/types/project";

export const DEFAULT_AC_VOLTS = 230;
export const DEFAULT_AC_WIRE_AMPS = 16;

export interface AcCabinetLoad {
  id: string;
  label: string;
  modules: number;
  watts: number;
}

export interface AcLoad {
  id: string;
  name: string;
  cabinets: AcCabinetLoad[];
  modules: number;
  watts: number;
  amps: number;
  volts: number;
  limitAmps: number;
  limitWatts: number;
  ratio: number;
  level: PortLoadLevel;
  wattsKnown: boolean;
}

export function formatWatts(value: number) {
  return `${formatPixelCount(value)} W`;
}

export function formatAmps(value: number) {
  if (!Number.isFinite(value)) return "0 A";
  const rounded = Math.round(value * 10) / 10;
  const text = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
  return `${text} A`;
}

export function acLoadMessage(load: AcLoad) {
  if (load.cabinets.length === 0) return null;
  if (!load.wattsKnown) return `Set the max watts per module before checking ${load.name}.`;
  const amps = formatAmps(load.amps);
  const limit = formatAmps(load.limitAmps);
  if (load.level === "over") {
    return `${load.name} draws ${amps} (${formatWatts(load.watts)}). That is over the ${limit} wire at ${load.volts} V.`;
  }
  if (load.level === "near") {
    return `${load.name} draws ${amps} (${formatWatts(load.watts)}) and is close to the ${limit} wire at ${load.volts} V.`;
  }
  return null;
}

/** Header line for a wall. An AC loop reports watts and amps instead of pixel resolution. */
export function sheetSummary(project: LedWallProject) {
  const columns = moduleColumns(project);
  const rows = moduleRows(project);
  const size = `${project.wall.width} x ${project.wall.height} ${project.wall.unit}`;
  if (columns <= 0 || rows <= 0) return size;
  const grid = `${size} | ${columns} x ${rows} modules`;
  const loads = acLoopLoads(project).filter((load) => load.cabinets.length > 0);
  if (loads.length === 0) {
    const pixelsWide = columns * Math.max(0, project.module.pixelWidth);
    const pixelsHigh = rows * Math.max(0, project.module.pixelHeight);
    return `${grid} | ${pixelsWide} x ${pixelsHigh} px`;
  }
  const watts = Number(project.power?.wattsPerModule) || 0;
  if (watts <= 0) return `${grid} | set watts per module for the AC loop`;
  const loops = loads.map((load) => `${load.name} ${formatWatts(load.watts)} ${formatAmps(load.amps)}`).join(" | ");
  return `${grid} | ${formatWatts(watts)}/module | ${loops}`;
}

export function cabinetWattLabels(project: LedWallProject) {
  const labels = new Map<string, string>();
  if (!(Number(project.power?.wattsPerModule) > 0)) return labels;
  acLoopLoads(project).forEach((load) => {
    load.cabinets.forEach((cabinet) => {
      if (!labels.has(cabinet.id)) labels.set(cabinet.id, formatWatts(cabinet.watts));
    });
  });
  return labels;
}

export function acLoopLoads(project: LedWallProject): AcLoad[] {
  const routes = project.power?.routes ?? [];
  if (routes.length === 0) return [];
  const wattsPerModule = Math.max(0, Number(project.power?.wattsPerModule) || 0);
  const volts = positive(project.power?.supplyVolts, DEFAULT_AC_VOLTS);
  const limitAmps = positive(project.power?.wireAmps, DEFAULT_AC_WIRE_AMPS);
  const wattsKnown = wattsPerModule > 0;
  const limitWatts = limitAmps * volts;
  const cabinets = calculateCabinetLayout(project.wall, project.module, project.cabinet);
  const byId = new Map(cabinets.map((cabinet) => [cabinet.id, cabinet]));

  return routes.map((route) => {
    const seen = new Set<string>();
    const details: AcCabinetLoad[] = [];
    route.cabinetIds.forEach((id) => {
      if (seen.has(id)) return;
      seen.add(id);
      const cabinet = byId.get(id);
      if (!cabinet) return;
      const modules = modulesInCabinet(cabinet, project.modules, project.module);
      details.push({
        id: cabinet.id,
        label: `Cabinet ${cabinet.index}`,
        modules,
        watts: wattsKnown ? modules * wattsPerModule : 0
      });
    });
    const modules = details.reduce((sum, cabinet) => sum + cabinet.modules, 0);
    const watts = details.reduce((sum, cabinet) => sum + cabinet.watts, 0);
    const amps = volts > 0 ? watts / volts : 0;
    const ratio = wattsKnown && limitWatts > 0 ? watts / limitWatts : 0;
    return {
      id: route.id,
      name: formatAcLoopLabel(route.name || "AC loop"),
      cabinets: details,
      modules,
      watts,
      amps,
      volts,
      limitAmps,
      limitWatts,
      ratio,
      level: wattsKnown ? portLoadLevel(ratio) : "ok",
      wattsKnown
    };
  });
}

/** AC loops on this sheet, including a power diagram placed beside the data wall. */
export function acLoopLoadsOnSheet(project: LedWallProject): AcLoad[] {
  const groups = [
    { prefix: "", loads: acLoopLoads(project) },
    ...(project.placedProjects ?? []).map((placed) => ({
      prefix: placed.name,
      loads: acLoopLoads(placed.project)
    }))
  ].filter((group) => group.loads.some((load) => load.cabinets.length > 0));
  const qualify = groups.length > 1;
  return groups.flatMap((group) =>
    group.loads
      .filter((load) => load.cabinets.length > 0)
      .map((load) => ({
        ...load,
        id: `${group.prefix}:${load.id}`,
        name: qualify && group.prefix ? `${group.prefix} · ${load.name}` : load.name
      }))
  );
}

export function sheetBottomLoadRows(project: LedWallProject) {
  return Math.max(receivingPortLoads(project).length, acLoopLoadsOnSheet(project).length);
}

function modulesInCabinet(cabinet: Cabinet, modules: LedModule[], moduleSettings: ModuleSettings) {
  const right = cabinet.x + cabinet.width;
  const bottom = cabinet.y + cabinet.height;
  const counted = modules.filter((module) => {
    const cx = module.x + module.width / 2;
    const cy = module.y + module.height / 2;
    return cx >= cabinet.x - 0.01 && cy >= cabinet.y - 0.01 && cx <= right + 0.01 && cy <= bottom + 0.01;
  }).length;
  if (counted > 0 || modules.length > 0) return counted;
  if (moduleSettings.width <= 0 || moduleSettings.height <= 0) return 0;
  return Math.max(0, Math.round(cabinet.width / moduleSettings.width)) * Math.max(0, Math.round(cabinet.height / moduleSettings.height));
}

function moduleColumns(project: LedWallProject) {
  if (project.module.width <= 0 || project.wall.width <= 0) return 0;
  return Math.ceil(project.wall.width / project.module.width);
}

function moduleRows(project: LedWallProject) {
  if (project.module.height <= 0 || project.wall.height <= 0) return 0;
  return Math.ceil(project.wall.height / project.module.height);
}

function positive(value: number | undefined, fallback: number) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}
