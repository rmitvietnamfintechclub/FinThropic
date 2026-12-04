import { SIDEBAR_MAX, SIDEBAR_MIN, type useSidebarWidth } from "../hooks/useSidebarWidth.hook";

/**
 * The right edge of the open sidebar. Drag it, or focus it and use the arrow keys (Home and End
 * for the narrowest and widest), to show more of long titles. Dragged far to the left and let
 * go, it closes the sidebar. A double click goes back to the default width. The hit area is
 * 12 px wide; a 2 px line shows on hover, focus and while dragging.
 */
export function ResizeHandle({ sidebar }: { sidebar: ReturnType<typeof useSidebarWidth> }) {
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize sidebar"
      aria-valuemin={SIDEBAR_MIN}
      aria-valuemax={SIDEBAR_MAX}
      aria-valuenow={sidebar.width}
      tabIndex={0}
      onPointerDown={sidebar.onPointerDown}
      onPointerMove={sidebar.onPointerMove}
      onPointerUp={sidebar.onPointerUp}
      onPointerCancel={sidebar.onPointerCancel}
      onKeyDown={sidebar.onKeyDown}
      onDoubleClick={sidebar.reset}
      data-dragging={sidebar.dragging || undefined}
      className="group absolute inset-y-0 -right-1.5 z-10 flex w-3 cursor-col-resize touch-none justify-center outline-none"
    >
      <span
        aria-hidden
        className="h-full w-0.5 bg-transparent transition-colors duration-150 group-hover:bg-neutral-300 group-focus-visible:bg-ink group-data-dragging:bg-ink motion-reduce:transition-none"
      />
    </div>
  );
}
