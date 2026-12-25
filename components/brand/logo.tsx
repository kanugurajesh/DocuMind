import { cn } from "@/lib/utils";

// A page with one line marked
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg
      viewBox="-1 -1 26 30"
      aria-hidden="true"
      className={cn("h-7 w-6", className)}
    >
      <path
        d="M2 0h14l8 8v18a2 2 0 0 1-2 2H2a2 2 0 0 1-2-2V2a2 2 0 0 1 2-2Z"
        fill="#fff"
        stroke="#141c33"
        strokeWidth="1.5"
      />
      <path d="M16 0v6a2 2 0 0 0 2 2h6Z" fill="#aab5c8" />
      <path d="M4 12h9M4 23h12" stroke="#141c33" strokeWidth="2" />
      <path d="M3 17.5h18" stroke="#ffe14d" strokeWidth="5" />
      <path d="M4 17.5h16" stroke="#141c33" strokeWidth="2" />
    </svg>
  );
}

export function Logo({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-2.5 text-lg font-bold tracking-tight",
        className,
      )}
    >
      <LogoMark />
      Documind
    </span>
  );
}
