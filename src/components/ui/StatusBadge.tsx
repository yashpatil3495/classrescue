import React from "react";
import {
  AlertTriangle,
  ArrowLeftRight,
  CheckCircle2,
  Cpu,
  ShieldAlert,
  Sparkles,
} from "lucide-react";

type BadgeVariant =
  | "unchanged"
  | "changed"
  | "unresolved"
  | "conflict"
  | "valid"
  | "warning"
  | "ai"
  | "fallback"
  | "lab"
  | "classroom"
  | "neutral";

const STYLES: Record<BadgeVariant, string> = {
  unchanged: "bg-slate-100 text-slate-700 border-slate-200",
  changed: "bg-blue-50 text-blue-700 border-blue-200",
  unresolved: "bg-rose-50 text-rose-700 border-rose-200",
  conflict: "bg-rose-50 text-rose-700 border-rose-200",
  valid: "bg-emerald-50 text-emerald-700 border-emerald-200",
  warning: "bg-amber-50 text-amber-800 border-amber-200",
  ai: "bg-blue-50 text-blue-700 border-blue-200",
  fallback: "bg-amber-50 text-amber-800 border-amber-200",
  lab: "bg-indigo-50 text-indigo-700 border-indigo-200",
  classroom: "bg-stone-100 text-stone-700 border-stone-200",
  neutral: "bg-slate-100 text-slate-700 border-slate-200",
};

interface StatusBadgeProps {
  variant: BadgeVariant;
  label: string;
  showIcon?: boolean;
  className?: string;
}

export function StatusBadge({
  variant,
  label,
  showIcon = true,
  className = "",
}: StatusBadgeProps) {
  let icon: React.ReactNode = null;
  if (showIcon) {
    switch (variant) {
      case "changed":
        icon = <ArrowLeftRight className="h-3 w-3 shrink-0" aria-hidden="true" />;
        break;
      case "valid":
        icon = <CheckCircle2 className="h-3 w-3 shrink-0" aria-hidden="true" />;
        break;
      case "unresolved":
      case "conflict":
        icon = <ShieldAlert className="h-3 w-3 shrink-0" aria-hidden="true" />;
        break;
      case "warning":
        icon = <AlertTriangle className="h-3 w-3 shrink-0" aria-hidden="true" />;
        break;
      case "ai":
        icon = <Sparkles className="h-3 w-3 shrink-0" aria-hidden="true" />;
        break;
      case "fallback":
        icon = <Cpu className="h-3 w-3 shrink-0" aria-hidden="true" />;
        break;
      default:
        break;
    }
  }

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium leading-4 whitespace-nowrap ${STYLES[variant]} ${className}`}
    >
      {icon}
      {label}
    </span>
  );
}
