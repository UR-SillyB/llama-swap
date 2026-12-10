import { AlertCircle, CheckCircle2, Info, X, AlertTriangle } from "lucide-react";
import { usePlatformStore } from "@/stores/platform";
import { cn } from "@/lib/format";

const ICON_MAP = {
  info: Info,
  success: CheckCircle2,
  warning: AlertTriangle,
  error: AlertCircle,
};

const TONE_MAP = {
  info: "border-info/30 text-info-fg",
  success: "border-success/30 text-success-fg",
  warning: "border-warning/30 text-warning-fg",
  error: "border-destructive/30 text-destructive-fg",
};

export function Toaster() {
  const toasts = usePlatformStore((s) => s.toasts);
  const dismiss = usePlatformStore((s) => s.dismissToast);

  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-16 md:bottom-4 right-4 z-50 flex flex-col gap-2 w-80 max-w-[calc(100vw-2rem)] pointer-events-none">
      {toasts.map((t) => {
        const Icon = ICON_MAP[t.type];
        return (
          <div
            key={t.id}
            className={cn(
              "pointer-events-auto flex items-start gap-2.5 rounded-xl border bg-popover/95 backdrop-blur-md p-3 shadow-lg text-xs",
              TONE_MAP[t.type],
            )}
          >
            <Icon className="h-4 w-4 shrink-0 mt-0.5" />
            <div className="min-w-0 flex-1">
              <div className="font-semibold text-foreground">{t.title}</div>
              {t.description && (
                <div className="mt-0.5 text-muted-foreground break-words">{t.description}</div>
              )}
            </div>
            <button
              type="button"
              onClick={() => dismiss(t.id)}
              className="p-0.5 rounded text-muted-foreground hover:text-foreground cursor-pointer"
              aria-label="关闭提示"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
