import { cn } from "@/lib/format";

export function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="text-[12px] font-semibold text-muted-foreground mb-1.5">{title}</h3>
      {children}
    </section>
  );
}

export function Pills({
  options, value, onChange, label,
}: {
  options: Array<{ value: string; label: string }>;
  value: string;
  onChange: (v: string) => void;
  label?: string;
}) {
  return (
    <div className="flex items-center gap-1.5 flex-wrap">
      {label && <span className="text-[11px] text-subtle-foreground mr-0.5">{label}</span>}
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          className={cn(
            "rounded-lg px-2.5 py-1 text-[12px] border transition-colors",
            value === o.value
              ? "bg-primary text-primary-foreground border-primary"
              : "border-border text-muted-foreground hover:text-foreground",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function NumField({
  label, value, onChange, min, max, step,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  min?: number;
  max?: number;
  step?: number;
}) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-[11px] text-subtle-foreground">{label}</span>
      <input
        type="number"
        value={value}
        min={min}
        max={max}
        step={step}
        onChange={(e) => onChange(e.target.value)}
        className="rounded-lg border border-border bg-surface-sunken px-2.5 py-1.5 text-[12px] focus:outline-none focus:ring-2 focus:ring-ring/40"
      />
    </label>
  );
}

export function FilePicker({
  label, onPick, icon,
}: {
  label: string;
  onPick: (file: File | null) => void;
  icon?: React.ReactNode;
}) {
  return (
    <label className="flex items-center justify-center gap-1.5 rounded-lg border border-dashed border-border-strong px-3 py-2 text-[12px] text-muted-foreground hover:text-foreground hover:border-primary/50 cursor-pointer transition-colors">
      {icon}
      {label}
      <input
        type="file"
        className="hidden"
        onChange={(e) => {
          onPick(e.target.files?.[0] ?? null);
          e.target.value = "";
        }}
      />
    </label>
  );
}