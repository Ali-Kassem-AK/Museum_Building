import { useEffect, useState, type RefObject } from "react";

export interface WindowedRange {
  startIndex: number;
  endIndex: number;
  paddingTop: number;
  paddingBottom: number;
  isWindowed: boolean;
}

/**
 * Tiny in-house scroll windowing hook for photo grids above 60 items (Section 2A.6, R-065).
 * Avoids pulling a third-party virtualization dependency while keeping 500-photo grids at 60 fps.
 */
export function useWindowedItems(
  totalCount: number,
  containerRef: RefObject<HTMLElement | null>,
  options: { threshold?: number; estimatedRowHeight?: number; overscanRows?: number } = {},
): WindowedRange {
  const threshold = options.threshold ?? 60;
  const estimatedRowHeight = options.estimatedRowHeight ?? 172;
  const overscanRows = options.overscanRows ?? 3;

  const [range, setRange] = useState<WindowedRange>(() => ({
    startIndex: 0,
    endIndex: totalCount,
    paddingTop: 0,
    paddingBottom: 0,
    isWindowed: false,
  }));

  useEffect(() => {
    if (totalCount <= threshold || typeof window === "undefined") {
      setRange({
        startIndex: 0,
        endIndex: totalCount,
        paddingTop: 0,
        paddingBottom: 0,
        isWindowed: false,
      });
      return;
    }

    const compute = () => {
      const el = containerRef.current;
      const vw = window.innerWidth;
      const cols = vw >= 1024 ? 5 : 3;
      const totalRows = Math.ceil(totalCount / cols);
      if (!el) {
        const initialCount = Math.min(totalCount, cols * 12);
        const remRows = Math.max(0, totalRows - Math.ceil(initialCount / cols));
        setRange({
          startIndex: 0,
          endIndex: initialCount,
          paddingTop: 0,
          paddingBottom: remRows * estimatedRowHeight,
          isWindowed: true,
        });
        return;
      }

      const rect = el.getBoundingClientRect();
      const scrollAbove = Math.max(0, -rect.top);
      const viewportHeight = window.innerHeight || 844;
      const firstVisibleRow = Math.floor(scrollAbove / estimatedRowHeight);
      const visibleRowCount = Math.ceil(viewportHeight / estimatedRowHeight) + 1;

      const startRow = Math.max(0, firstVisibleRow - overscanRows);
      const endRow = Math.min(totalRows, firstVisibleRow + visibleRowCount + overscanRows);

      const startIndex = startRow * cols;
      const endIndex = Math.min(totalCount, endRow * cols);
      const paddingTop = startRow * estimatedRowHeight;
      const paddingBottom = Math.max(0, (totalRows - endRow) * estimatedRowHeight);

      setRange((prev) =>
        prev.startIndex === startIndex &&
        prev.endIndex === endIndex &&
        prev.paddingTop === paddingTop &&
        prev.paddingBottom === paddingBottom &&
        prev.isWindowed
          ? prev
          : { startIndex, endIndex, paddingTop, paddingBottom, isWindowed: true },
      );
    };

    compute();
    let raf = 0;
    const onScroll = () => {
      if (raf) return;
      raf = window.requestAnimationFrame(() => {
        raf = 0;
        compute();
      });
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    return () => {
      if (raf) window.cancelAnimationFrame(raf);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [containerRef, estimatedRowHeight, overscanRows, threshold, totalCount]);

  return range;
}
