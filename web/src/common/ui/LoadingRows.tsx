/** Grey rows in the place of a list on its first load. Screen readers hear the label. */
export function LoadingRows({ label, className }: { label: string; className: string }) {
  return (
    <div role="status" className="flex flex-col gap-2">
      <span className="sr-only">{label}</span>
      {[0, 1, 2, 3, 4].map((row) => (
        <div
          key={row}
          aria-hidden
          className={`bg-neutral-100 motion-safe:animate-pulse ${className}`}
        />
      ))}
    </div>
  );
}
