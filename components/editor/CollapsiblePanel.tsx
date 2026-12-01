"use client";

import { ChevronDown } from "lucide-react";
import { useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

type PanelAccent = "cyan" | "emerald" | "amber" | "violet" | "rose";

interface CollapsiblePanelProps {
  title: string;
  description?: string;
  defaultOpen?: boolean;
  accent?: PanelAccent;
  children: ReactNode;
}

const accents: Record<PanelAccent, { section: string; title: string; rule: string; icon: string }> = {
  cyan: {
    section: "border-cyan-400/80",
    title: "text-cyan-100",
    rule: "border-cyan-400/40",
    icon: "text-cyan-300"
  },
  emerald: {
    section: "border-emerald-400/80",
    title: "text-emerald-100",
    rule: "border-emerald-400/40",
    icon: "text-emerald-300"
  },
  amber: {
    section: "border-amber-400/80",
    title: "text-amber-100",
    rule: "border-amber-400/40",
    icon: "text-amber-300"
  },
  violet: {
    section: "border-violet-400/80",
    title: "text-violet-100",
    rule: "border-violet-400/40",
    icon: "text-violet-300"
  },
  rose: {
    section: "border-rose-400/80",
    title: "text-rose-100",
    rule: "border-rose-400/40",
    icon: "text-rose-300"
  }
};

export function CollapsiblePanel({ title, description, defaultOpen = false, accent = "cyan", children }: CollapsiblePanelProps) {
  const [open, setOpen] = useState(defaultOpen);
  const color = accents[accent];

  return (
    <section className={cn("rounded-xl border-2 bg-slate-950/70", color.section)}>
      <button
        type="button"
        className="flex w-full items-center justify-between gap-3 px-3 py-3 text-left hover:bg-slate-900/70"
        onClick={() => setOpen((value) => !value)}
      >
        <span className="min-w-0">
          <span className={cn("block text-xs font-semibold uppercase tracking-[0.2em]", color.title)}>{title}</span>
          {description && <span className="mt-1 block truncate text-xs text-slate-400">{description}</span>}
        </span>
        <ChevronDown className={cn("h-4 w-4 shrink-0 transition-transform", color.icon, open && "rotate-180")} />
      </button>
      {open && <div className={cn("border-t p-3", color.rule)}>{children}</div>}
    </section>
  );
}
