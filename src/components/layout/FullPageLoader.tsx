import { Package } from "lucide-react";

export default function FullPageLoader({ label = "Chargement…" }: { label?: string }) {
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-4 bg-background lg:min-h-screen" role="status" aria-live="polite">
      <span className="relative flex h-14 w-14 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-md">
        <Package className="h-7 w-7" aria-hidden />
        <span className="absolute inset-0 animate-ping rounded-2xl bg-primary/30" aria-hidden />
      </span>
      <span className="text-sm text-muted-foreground">{label}</span>
    </div>
  );
}
