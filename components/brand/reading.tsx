import { cn } from "@/lib/utils";

const LINES = ["100%", "82%", "94%"];

// Shown while something is read or loaded
export function Reading({
  label,
  className,
}: {
  label: string;
  className?: string;
}) {
  return (
    <output className={cn("flex items-center gap-3", className)}>
      <span aria-hidden="true" className="w-7 shrink-0 space-y-1">
        {LINES.map((width, index) => (
          <span
            key={width}
            className="reading-line"
            style={{ width, animationDelay: `${index * 160}ms` }}
          />
        ))}
      </span>
      <span className="text-muted-foreground">{label}</span>
    </output>
  );
}

export function ReadingPage({ label }: { label: string }) {
  return (
    <div className="flex min-h-[60vh] items-center justify-center">
      <Reading label={label} />
    </div>
  );
}
