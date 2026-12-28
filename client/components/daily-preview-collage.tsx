import type { DailyPreviewItem } from "@/lib/daily-preview";

/**
 * Square collage of real captures (video thumbnails and/or BirdNET-Go species clipart)
 * shown on date cards while the AI "species of the day" illustration is still pending.
 */
export function DailyPreviewCollage({
  items,
  className = "",
}: {
  items: DailyPreviewItem[];
  className?: string;
}) {
  const visible = items.slice(0, 4);
  if (visible.length === 0) return null;

  const gridClass =
    visible.length === 1
      ? "grid-cols-1 grid-rows-1"
      : visible.length === 2
        ? "grid-cols-2 grid-rows-1 gap-0.5"
        : "grid-cols-2 grid-rows-2 gap-0.5";

  return (
    <div
      className={`relative aspect-square w-full overflow-hidden rounded-lg bg-zinc-200 dark:bg-zinc-800 ${className}`.trim()}
    >
      <div className={`grid h-full w-full ${gridClass}`}>
        {visible.map((item, idx) => {
          const spanClass = visible.length === 3 && idx === 0 ? "row-span-2" : "";
          const alt =
            item.kind === "video"
              ? `Preview photo of ${item.label}`
              : `Species illustration for ${item.label}`;
          return (
            <div key={item.src} className={`relative h-full w-full overflow-hidden ${spanClass}`}>
              <img
                src={item.src}
                alt={alt}
                title={item.label}
                className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03] motion-reduce:transition-none motion-reduce:group-hover:scale-100"
              />
            </div>
          );
        })}
      </div>

      {/* Scrim for readable caption over bright or busy bird thumbnails */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-zinc-950/80 via-zinc-950/35 to-transparent"
      />

      <span className="absolute top-2 left-2 inline-flex items-center gap-1 rounded-full bg-zinc-900/80 px-2 py-0.5 text-[11px] font-medium text-white backdrop-blur-sm ring-1 ring-white/15">
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
          className="h-3 w-3 shrink-0"
        >
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v5l3 2" />
        </svg>
        Art pending
      </span>

      <div className="pointer-events-none absolute inset-x-2.5 bottom-2 flex items-center justify-between gap-2 text-xs text-white drop-shadow-sm">
        <span className="font-medium">Live preview</span>
        <span className="text-white/90 group-hover:underline">View feed &rarr;</span>
      </div>
    </div>
  );
}
