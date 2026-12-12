import { useEffect, useRef } from "react";
import { useT } from "@/i18n";
import { formatMinor, type MinorAmount } from "@/lib/finance";
import { cn } from "@/lib/utils";

/** Measure the exact text against its own container, never the viewport. */
export function MoneyAmount({
  amount,
  size = "row",
  className,
  marker,
}: {
  amount: MinorAmount;
  size?: "hero" | "medium" | "row";
  className?: string;
  marker?: string;
}) {
  const { lang } = useT();
  const ref = useRef<HTMLSpanElement>(null);
  const text = formatMinor(amount, lang);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    let disposed = false;
    let rafId = 0;
    let lastSize = "";
    const measure = () => {
      if (disposed || !context) return;
      const style = getComputedStyle(element);
      const maximum = Number.parseFloat(style.getPropertyValue("--amount-max"));
      const minimum = Number.parseFloat(style.getPropertyValue("--amount-min"));
      context.font = `${style.fontWeight} ${maximum}px ${style.fontFamily}`;
      const measured = context.measureText(text).width;
      const available = element.clientWidth;
      if (available <= 0) return;
      const fit = Math.max(
        minimum,
        Math.min(maximum, (maximum * (available - 2)) / Math.max(measured, 1)),
      );
      const next = `${fit}px`;
      if (next !== lastSize) {
        lastSize = next;
        element.style.setProperty("--amount-size", next);
      }
    };
    const scheduleMeasure = () => {
      if (disposed) return;
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(measure);
    };
    const observer = new ResizeObserver(scheduleMeasure);
    observer.observe(element);
    measure();
    void document.fonts.ready.then(scheduleMeasure);
    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      observer.disconnect();
    };
  }, [text, size]);
  return (
    <span ref={ref} data-money={marker} data-size={size} className={cn("exact-amount", className)}>
      {text}
    </span>
  );
}
