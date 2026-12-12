export type OrbState = "idle" | "listening" | "thinking";

/** Never render while Ayla is disconnected — show OrbDisconnected instead. */
export function Orb({ state = "idle", size = 160 }: { state?: OrbState; size?: number }) {
  return (
    <div className="orb" data-state={state} style={{ width: size, height: size }} aria-hidden>
      <div className="orb-glow" />
      <div className="orb-ring r1" style={{ inset: 0 }} />
      <div className="orb-ring r2" style={{ inset: "7%" }} />
      <div className="orb-core" />
    </div>
  );
}

export function OrbDisconnected({ size = 160, label }: { size?: number; label: string }) {
  return (
    <div className="flex flex-col items-center gap-2">
      <div
        className="rounded-full border border-dashed border-muted-foreground/40 bg-surface"
        style={{ width: size * 0.7, height: size * 0.7 }}
      />
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
    </div>
  );
}
