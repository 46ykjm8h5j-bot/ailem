import { useEffect, useRef, useState } from "react";
import {
  CheckCircle2,
  MapPin,
  Phone,
  ShieldAlert,
  ShieldCheck,
  WifiOff,
  X,
  Eye,
} from "lucide-react";
import { BottomSheet } from "@/components/ailem/BottomSheet";
import { Avatar, Button, IconButton } from "@/components/ailem/primitives";
import { initials } from "@/features/account/rules";
import type { FamilyRole as Role } from "@/integrations/firebase/types";
import { useT } from "@/i18n";
import { cn } from "@/lib/utils";
import { SOS_HOLD_DURATION_MS, canResolveSos, sanitizeTelHref } from "./logic";
import {
  acknowledgeSosReceipt,
  cancelSosApi,
  resolveSosApi,
  sendCheckInApi,
  triggerSosApi,
} from "./api";
import type { SavedPlaceGeo, SosEvent, SosReceipt } from "./types";

export interface SafetyMemberDisplay {
  id: string;
  display_name: string;
  role: Role;
  phone?: string | null;
}

/**
 * Press-and-hold (3 seconds) SOS button with a visible circular progress ring.
 * A short accidental tap never opens or triggers SOS — it shows a quiet hint instead.
 */
export function SosHoldButton({
  activeSos,
  onHoldComplete,
  onOpenActive,
  holdDurationMs = SOS_HOLD_DURATION_MS,
}: {
  activeSos: SosEvent | null;
  onHoldComplete: () => void;
  onOpenActive: () => void;
  holdDurationMs?: number;
}) {
  const { t } = useT();
  const [holding, setHolding] = useState(false);
  const [progress, setProgress] = useState(0);
  const [showTapHint, setShowTapHint] = useState(false);
  const startRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const completedRef = useRef(false);
  const hintTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearHold = () => {
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    if (timerRef.current !== null) clearTimeout(timerRef.current);
    rafRef.current = null;
    timerRef.current = null;
    startRef.current = null;
    setHolding(false);
    setProgress(0);
  };

  useEffect(() => {
    const interrupt = () => clearHold();
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") interrupt();
    };
    window.addEventListener("keydown", escape, true);
    window.addEventListener("blur", interrupt);
    document.addEventListener("visibilitychange", interrupt);
    return () => {
      window.removeEventListener("keydown", escape, true);
      window.removeEventListener("blur", interrupt);
      document.removeEventListener("visibilitychange", interrupt);
      clearHold();
      if (hintTimerRef.current) clearTimeout(hintTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (activeSos) clearHold();
  }, [activeSos]);
  if (activeSos) {
    return (
      <button
        type="button"
        data-testid="sos-active-pill"
        onClick={onOpenActive}
        className="pressable inline-flex min-h-11 items-center gap-2 rounded-full border border-amber-700/40 bg-amber-50 px-3.5 py-2 text-xs font-extrabold text-amber-950 shadow-sm"
      >
        <ShieldAlert className="size-4 shrink-0 text-amber-800" aria-hidden />
        <span>{t("m6.sos.activePill")}</span>
      </button>
    );
  }

  const startHold = () => {
    if (startRef.current !== null) return;
    completedRef.current = false;
    setShowTapHint(false);
    setHolding(true);
    const start = Date.now();
    startRef.current = start;

    const tick = () => {
      if (startRef.current === null) return;
      const elapsed = Date.now() - startRef.current;
      const pct = Math.min(1, elapsed / holdDurationMs);
      setProgress(pct);
      if (pct < 1) {
        rafRef.current = requestAnimationFrame(tick);
      }
    };
    rafRef.current = requestAnimationFrame(tick);

    timerRef.current = setTimeout(() => {
      completedRef.current = true;
      clearHold();
      try {
        navigator.vibrate?.(35);
      } catch {
        /* Optional device feedback. */
      }
      onHoldComplete();
    }, holdDurationMs);
  };

  const endHold = () => {
    if (startRef.current === null) return;
    const wasCompleted = completedRef.current;
    clearHold();
    if (!wasCompleted) {
      setShowTapHint(true);
      if (hintTimerRef.current) clearTimeout(hintTimerRef.current);
      hintTimerRef.current = setTimeout(() => setShowTapHint(false), 2600);
    }
  };

  const radius = 17;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - progress);

  return (
    <div className="relative inline-flex flex-col items-end">
      <button
        type="button"
        data-testid="sos-hold-button"
        aria-label={t("m6.sos.holdAria")}
        onPointerDown={(e) => {
          if (e.button !== 0 && e.pointerType === "mouse") return;
          startHold();
        }}
        onPointerMove={(e) => {
          // Touch capture can keep events on this button after the finger slides off.
          if (startRef.current === null || e.pointerType === "mouse") return;
          const box = e.currentTarget.getBoundingClientRect();
          if (
            e.clientX < box.left ||
            e.clientX > box.right ||
            e.clientY < box.top ||
            e.clientY > box.bottom
          ) {
            endHold();
          }
        }}
        onLostPointerCapture={endHold}
        onPointerUp={endHold}
        onPointerLeave={endHold}
        onPointerCancel={endHold}
        onBlur={endHold}
        style={{ touchAction: "none" }}
        onKeyDown={(e) => {
          if (e.key === "Escape") endHold();
          if ((e.key === " " || e.key === "Enter") && !e.repeat) {
            e.preventDefault();
            startHold();
          }
        }}
        onKeyUp={(e) => {
          if (e.key === " " || e.key === "Enter") {
            e.preventDefault();
            endHold();
          }
        }}
        onContextMenu={(e) => e.preventDefault()}
        className={cn(
          "relative flex min-h-11 select-none items-center gap-2 rounded-full border px-3.5 py-2 text-xs font-extrabold shadow-sm transition-colors",
          holding
            ? "border-amber-800 bg-amber-100 text-amber-950"
            : "border-amber-700/35 bg-card/95 text-amber-950 backdrop-blur-md hover:bg-amber-50",
        )}
      >
        <span className="relative flex size-6 shrink-0 items-center justify-center">
          <svg className="absolute inset-0 -rotate-90" viewBox="0 0 40 40" aria-hidden>
            <circle
              cx="20"
              cy="20"
              r={radius}
              fill="none"
              stroke="currentColor"
              strokeOpacity="0.18"
              strokeWidth="3"
            />
            <circle
              cx="20"
              cy="20"
              r={radius}
              fill="none"
              stroke="currentColor"
              strokeWidth="3.2"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={dashOffset}
              className="motion-reduce:transition-none"
            />
          </svg>
          <ShieldAlert className="size-3.5 text-amber-800" aria-hidden />
        </span>
        <span>{holding ? t("m6.sos.holding") : t("m6.sos.button")}</span>
      </button>
      {showTapHint && (
        <div
          role="status"
          data-testid="sos-tap-hint"
          className="mt-1.5 max-w-[220px] rounded-xl border border-hairline bg-card/95 px-2.5 py-1.5 text-right text-[11px] font-semibold text-ink shadow-md"
        >
          {t("m6.sos.holdHint")}
        </div>
      )}
    </div>
  );
}

/**
 * Confirmation sheet shown only after a full 3-second hold.
 * Always shows "In an emergency call 112 first." with a tap-to-call link first.
 */
export function SosConfirmSheet({
  open,
  onClose,
  familyId,
  isSharingLocation,
  onSent,
}: {
  open: boolean;
  onClose: () => void;
  familyId: string;
  isSharingLocation: boolean;
  onSent: (sosId: string) => void;
}) {
  const { t } = useT();
  const [practice, setPractice] = useState<"hold" | "done" | null>(null);
  const [quiet, setQuiet] = useState(false);
  const [accepted, setAccepted] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [errorCode, setErrorCode] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setPractice(null);
      setQuiet(false);
      setAccepted(null);
      setNote("");
      setErrorCode(null);
      setBusy(false);
    }
  }, [open]);

  const submit = async () => {
    if (busy) return;
    setBusy(true);
    setErrorCode(null);
    const res = await triggerSosApi(familyId, quiet ? "" : note);
    setBusy(false);
    if (!res.ok) {
      setErrorCode(res.code);
      return;
    }
    if (!res.sosId || !Number.isInteger(res.recipientCount) || res.recipientCount < 0) {
      setErrorCode("unconfirmed");
      return;
    }
    if (quiet || !res.recipientCount) {
      setAccepted(res.recipientCount ? t("m6.sos.activeSubtitle") : t("m6.sos.empty"));
      return;
    }
    onSent(res.sosId);
    onClose();
  };

  return (
    <BottomSheet
      open={open}
      onClose={() => {
        if (!busy) onClose();
      }}
      label={practice ? t("m6.sos.practice") : t("m6.sos.confirmTitle")}
      initial="half"
    >
      {practice ? (
        <div className="space-y-4 text-center pb-6" data-testid="practice-sos">
          <h2 className="font-extrabold text-lg">{t("m6.sos.practice")}</h2>
          <p role="status">
            {practice === "done" ? t("m6.sos.rehearsed") : t("m6.sos.practiceHint")}
          </p>
          {practice === "hold" && (
            <SosHoldButton
              activeSos={null}
              onHoldComplete={() => setPractice("done")}
              onOpenActive={() => {}}
            />
          )}
          <Button variant="soft" onClick={onClose}>
            {t("sheet.close")}
          </Button>
        </div>
      ) : accepted ? (
        <div className="space-y-4 pb-6">
          <p role="status" className="text-sm">
            {accepted}
          </p>
          <Button variant="soft" onClick={onClose}>
            {t("sheet.close")}
          </Button>
        </div>
      ) : (
        <>
          <div className="space-y-4 pb-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-amber-100 text-amber-900">
                  <ShieldAlert className="size-5" aria-hidden />
                </span>
                <div>
                  <h2 className="text-lg font-extrabold text-ink">{t("m6.sos.confirmTitle")}</h2>
                  <p className="text-xs text-muted-foreground">{t("m6.honesty.inApp")}</p>
                </div>
              </div>
              <IconButton
                icon={X}
                label={t("sheet.close")}
                onClick={() => {
                  if (!busy) onClose();
                }}
              />
            </div>

            {/* Mandatory 112 first card */}
            <div
              data-testid="sos-112-notice"
              className="rounded-2xl border border-amber-700/35 bg-amber-50/90 p-3.5"
            >
              <p className="text-sm font-bold text-amber-950">{t("m6.honesty.call112")}</p>
              <a
                href="tel:112"
                data-testid="sos-call-112-link"
                className="pressable mt-2.5 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-amber-800 px-4 text-sm font-bold text-white"
              >
                <Phone className="size-4" aria-hidden />
                {t("m6.sos.call112")}
              </a>
            </div>

            {/* Honest sharing state */}
            <div className="flex items-center gap-2 rounded-2xl bg-surface px-3.5 py-2.5 text-xs text-muted-foreground">
              <MapPin className="size-4 shrink-0 text-forest" aria-hidden />
              <span>
                {isSharingLocation ? t("m6.sos.locationIncluded") : t("m6.sos.locationNotShared")}
              </span>
            </div>

            <label className="flex min-h-11 items-center gap-3 text-sm font-semibold">
              <input
                type="checkbox"
                checked={quiet}
                disabled={busy}
                onChange={(e) => setQuiet(e.target.checked)}
              />
              {t("m6.sos.quiet")}
            </label>
            {!quiet && (
              <div>
                <label htmlFor="sos-note-input" className="mb-1.5 block text-xs font-bold text-ink">
                  {t("m6.sos.noteLabel")}
                </label>
                <textarea
                  id="sos-note-input"
                  value={note}
                  onChange={(e) => setNote(e.target.value.slice(0, 200))}
                  maxLength={200}
                  rows={2}
                  placeholder={t("m6.sos.notePlaceholder")}
                  className="w-full rounded-2xl border border-hairline bg-surface px-3.5 py-2.5 text-sm text-ink placeholder:text-muted-foreground focus:border-forest focus:outline-none"
                />
                <p className="mt-1 text-right text-[11px] text-muted-foreground">
                  {note.length}/200
                </p>
              </div>
            )}

            {errorCode && (
              <div
                role="alert"
                data-testid="sos-error-banner"
                className="rounded-2xl border border-amber-800/40 bg-amber-50 p-3 text-xs font-semibold text-amber-950"
              >
                <div className="flex items-start gap-2">
                  <WifiOff className="mt-0.5 size-4 shrink-0 text-amber-800" aria-hidden />
                  <div>
                    <p>
                      {errorCode === "sos_rate_limited"
                        ? t("m6.sos.rateLimited")
                        : t("m6.sos.offlineError")}
                    </p>
                    <a
                      href="tel:112"
                      className="mt-1.5 inline-flex items-center gap-1 font-extrabold underline"
                    >
                      <Phone className="size-3.5" aria-hidden />
                      {t("m6.sos.call112")}
                    </a>
                  </div>
                </div>
              </div>
            )}

            <div className="flex flex-col gap-2.5 sm:flex-row">
              <Button
                variant="primary"
                icon={ShieldAlert}
                disabled={busy}
                onClick={() => void submit()}
                className="min-h-12 flex-1"
                data-testid="sos-send-family-btn"
              >
                {busy ? t("m6.sos.sending") : t("m6.sos.sendFamily")}
              </Button>
              <Button variant="soft" disabled={busy} onClick={onClose} className="min-h-12">
                {t("acct.cancel")}
              </Button>
            </div>
            <Button
              variant="soft"
              disabled={busy}
              onClick={() => setPractice("hold")}
              className="w-full min-h-12"
              data-testid="sos-practice-btn"
            >
              {t("m6.sos.practice")}
            </Button>
          </div>
        </>
      )}
    </BottomSheet>
  );
}

/**
 * Calm active SOS state sheet for the sender showing "Who has seen it", Cancel, Resolve, and Call 112.
 */
export function ActiveSosSheet({
  open,
  onClose,
  familyId,
  sos,
  receipts,
  members,
}: {
  open: boolean;
  onClose: () => void;
  familyId: string;
  sos: SosEvent | null;
  receipts: readonly SosReceipt[];
  members: readonly SafetyMemberDisplay[];
}) {
  const { t, lang } = useT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  if (!sos) return null;

  const act = async (kind: "cancel" | "resolve") => {
    setBusy(true);
    setError(false);
    const res =
      kind === "cancel"
        ? await cancelSosApi(familyId, sos.id)
        : await resolveSosApi(familyId, sos.id);
    setBusy(false);
    if (!res.ok) {
      setError(true);
      return;
    }
    onClose();
  };

  return (
    <BottomSheet open={open} onClose={onClose} label={t("m6.sos.activeTitle")} initial="half">
      <div className="space-y-4 pb-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-amber-100 text-amber-900">
              <ShieldAlert className="size-5" aria-hidden />
            </span>
            <div>
              <h2 className="text-lg font-extrabold text-ink">{t("m6.sos.activeTitle")}</h2>
              <p className="text-xs text-muted-foreground">
                {sos.recipientMemberIds.length ? t("m6.sos.activeSubtitle") : t("m6.sos.empty")}
              </p>
            </div>
          </div>
          <IconButton icon={X} label={t("sheet.close")} onClick={onClose} />
        </div>

        <div className="rounded-2xl border border-amber-700/30 bg-amber-50/80 p-3">
          <p className="text-xs font-bold text-amber-950">{t("m6.honesty.call112")}</p>
          <a
            href="tel:112"
            className="pressable mt-2 inline-flex min-h-11 items-center gap-2 rounded-full bg-amber-800 px-4 text-xs font-bold text-white"
          >
            <Phone className="size-3.5" aria-hidden />
            {t("m6.sos.call112")}
          </a>
        </div>

        {sos.note && (
          <div className="rounded-2xl bg-surface p-3 text-sm text-ink">
            <p className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">
              {t("m6.sos.noteLabel")}
            </p>
            <p className="mt-1 break-words">{sos.note}</p>
          </div>
        )}

        <div className="rounded-2xl border border-hairline bg-card p-3.5">
          <h3 className="flex items-center gap-1.5 text-xs font-extrabold text-ink">
            <Eye className="size-4 text-forest" aria-hidden />
            {t("m6.sos.whoSaw")} ({receipts.length})
          </h3>
          {receipts.length === 0 ? (
            <p className="mt-2 text-xs text-muted-foreground">{t("m6.sos.noReceiptsYet")}</p>
          ) : (
            <ul className="mt-2.5 space-y-2" data-testid="sos-receipts-list">
              {receipts.map((r) => {
                const m = members.find((x) => x.id === r.memberId);
                const seenStr = r.seenAt
                  ? new Intl.DateTimeFormat(lang, { timeStyle: "short" }).format(new Date(r.seenAt))
                  : "";
                return (
                  <li key={r.id} className="flex items-center justify-between gap-2 text-xs">
                    <span className="flex items-center gap-2 font-semibold text-ink">
                      <CheckCircle2 className="size-4 text-forest" aria-hidden />
                      {m?.display_name ?? r.memberId}
                    </span>
                    <span className="text-muted-foreground">{seenStr}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {error && (
          <p role="alert" className="text-xs font-semibold text-amber-900">
            {t("m6.sos.actionError")}
          </p>
        )}

        <div className="flex flex-col gap-2.5 sm:flex-row">
          <Button
            variant="primary"
            icon={ShieldCheck}
            disabled={busy}
            onClick={() => void act("resolve")}
            className="min-h-12 flex-1"
            data-testid="sos-resolve-btn"
          >
            {t("m6.sos.imSafeResolve")}
          </Button>
          <Button
            variant="soft"
            disabled={busy}
            onClick={() => void act("cancel")}
            className="min-h-12"
            data-testid="sos-cancel-btn"
          >
            {t("m6.sos.cancelSos")}
          </Button>
        </div>
      </div>
    </BottomSheet>
  );
}

/**
 * Prominent in-app banner for SOS recipients with avatar, position link if shared,
 * Call button, "I am on it" receipt button, and optional Resolve for guardians/owner.
 */
export function SosRecipientBanner({
  familyId,
  sos,
  sender,
  myMemberId,
  myRole,
  isGuardianOfSender,
  alreadySeen,
  onViewOnMap,
}: {
  familyId: string;
  sos: SosEvent;
  sender: SafetyMemberDisplay | null;
  myMemberId: string;
  myRole: Role;
  isGuardianOfSender: boolean;
  alreadySeen: boolean;
  onViewOnMap?: (lat: number, lng: number, memberId: string) => void;
}) {
  const { t, lang } = useT();
  const [actionError, setActionError] = useState(false);
  const [ackBusy, setAckBusy] = useState(false);
  const [ackDone, setAckDone] = useState(alreadySeen);
  const [resolveBusy, setResolveBusy] = useState(false);

  useEffect(() => {
    setAckDone(alreadySeen);
  }, [alreadySeen]);

  const senderName = sender?.display_name ?? t("m6.sos.familyMember");
  const telHref = sanitizeTelHref(sender?.phone) ?? "tel:112";
  const hasPhone = Boolean(sanitizeTelHref(sender?.phone));
  const timeLabel = sos.createdAt
    ? new Intl.DateTimeFormat(lang, { timeStyle: "short" }).format(new Date(sos.createdAt))
    : "";
  const mayResolve = canResolveSos(sos, myMemberId, myRole, isGuardianOfSender);

  const handleAck = async () => {
    if (ackBusy || ackDone) return;
    setAckBusy(true);
    setActionError(false);
    try {
      const res = await acknowledgeSosReceipt(familyId, sos.id, sos.memberId, myMemberId);
      if (res.ok) setAckDone(true);
      else setActionError(true);
    } catch {
      setActionError(true);
    } finally {
      setAckBusy(false);
    }
  };

  const handleResolve = async () => {
    if (resolveBusy) return;
    setResolveBusy(true);
    const res = await resolveSosApi(familyId, sos.id);
    setActionError(!res.ok);
    setResolveBusy(false);
  };

  return (
    <div
      role="alert"
      data-testid={`sos-recipient-banner-${sos.id}`}
      className="pointer-events-auto rounded-3xl border-2 border-amber-700/50 bg-card p-4 shadow-xl"
    >
      {actionError && <p role="alert">{t("m6.sos.actionError")}</p>}
      <div className="flex items-start gap-3">
        <Avatar initials={initials(senderName)} size={44} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 text-xs font-extrabold text-amber-900">
            <ShieldAlert className="size-4 shrink-0" aria-hidden />
            <span>{t("m6.sos.bannerBadge")}</span>
            {timeLabel && (
              <span className="font-semibold text-muted-foreground">· {timeLabel}</span>
            )}
          </div>
          <p className="mt-0.5 break-words text-sm font-extrabold text-ink">
            {t("m6.sos.bannerHeading").replace("{name}", senderName)}
          </p>
          {sos.note && <p className="mt-1 break-words text-xs text-ink">{sos.note}</p>}
          <p className="mt-1 text-[11px] font-semibold text-amber-900">
            {t("m6.honesty.call112")}{" "}
            <a href="tel:112" className="underline">
              112
            </a>
          </p>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          disabled={ackBusy || ackDone}
          onClick={() => void handleAck()}
          data-testid="sos-on-it-btn"
          className={cn(
            "pressable inline-flex min-h-11 items-center gap-1.5 rounded-full px-3.5 text-xs font-bold",
            ackDone ? "bg-mint text-forest" : "bg-forest text-white",
          )}
        >
          <CheckCircle2 className="size-4" aria-hidden />
          {ackDone ? t("m6.sos.onItConfirmed") : t("m6.sos.onIt")}
        </button>

        <a
          href={telHref}
          className="pressable inline-flex min-h-11 items-center gap-1.5 rounded-full border border-hairline bg-surface px-3.5 text-xs font-bold text-ink"
        >
          <Phone className="size-3.5 text-forest" aria-hidden />
          {hasPhone ? t("m6.sos.callPerson") : t("m6.sos.call112")}
        </a>

        {sos.lat !== null && sos.lng !== null && onViewOnMap && (
          <button
            type="button"
            onClick={() => onViewOnMap(sos.lat!, sos.lng!, sos.memberId)}
            className="pressable inline-flex min-h-11 items-center gap-1.5 rounded-full border border-hairline bg-surface px-3.5 text-xs font-bold text-ink"
          >
            <MapPin className="size-3.5 text-forest" aria-hidden />
            {t("m6.sos.viewOnMap")}
          </button>
        )}

        {mayResolve && (
          <button
            type="button"
            disabled={resolveBusy}
            onClick={() => void handleResolve()}
            data-testid="sos-guardian-resolve-btn"
            className="pressable inline-flex min-h-11 items-center gap-1.5 rounded-full border border-hairline bg-surface px-3.5 text-xs font-bold text-ink"
          >
            <ShieldCheck className="size-3.5 text-forest" aria-hidden />
            {t("m6.sos.markResolved")}
          </button>
        )}
      </div>
    </div>
  );
}

/**
 * Quick "I'm safe / I arrived" check-in sheet with saved place chips and optional note.
 */
export function CheckInSheet({
  open,
  onClose,
  familyId,
  places,
  isSharingLocation,
}: {
  open: boolean;
  onClose: () => void;
  familyId: string;
  places: readonly SavedPlaceGeo[];
  isSharingLocation: boolean;
}) {
  const { t } = useT();
  const [selectedPlaceId, setSelectedPlaceId] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [errorCode, setErrorCode] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setSelectedPlaceId(null);
      setNote("");
      setBusy(false);
      setSent(false);
      setErrorCode(null);
    }
  }, [open]);

  const submit = async () => {
    if (busy) return;
    setBusy(true);
    setErrorCode(null);
    const res = await sendCheckInApi(familyId, selectedPlaceId, note);
    setBusy(false);
    if (!res.ok) {
      setErrorCode(res.code);
      return;
    }
    setSent(true);
    setTimeout(() => onClose(), 800);
  };

  return (
    <BottomSheet open={open} onClose={onClose} label={t("m6.checkin.title")} initial="half">
      <div className="space-y-4 pb-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-mint text-forest">
              <ShieldCheck className="size-5" aria-hidden />
            </span>
            <div>
              <h2 className="text-lg font-extrabold text-ink">{t("m6.checkin.title")}</h2>
              <p className="text-xs text-muted-foreground">{t("m6.honesty.inApp")}</p>
            </div>
          </div>
          <IconButton icon={X} label={t("sheet.close")} onClick={onClose} />
        </div>

        {places.length > 0 && (
          <div>
            <p className="mb-2 text-xs font-bold text-ink">{t("m6.checkin.pickPlace")}</p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setSelectedPlaceId(null)}
                className={cn(
                  "pressable min-h-11 rounded-full border px-3.5 text-xs font-bold",
                  selectedPlaceId === null
                    ? "border-forest bg-mint text-forest"
                    : "border-hairline bg-surface text-ink",
                )}
              >
                {t("m6.checkin.noPlace")}
              </button>
              {places.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setSelectedPlaceId(p.id)}
                  className={cn(
                    "pressable inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3.5 text-xs font-bold",
                    selectedPlaceId === p.id
                      ? "border-forest bg-mint text-forest"
                      : "border-hairline bg-surface text-ink",
                  )}
                >
                  <MapPin className="size-3.5" aria-hidden />
                  {p.name}
                </button>
              ))}
            </div>
          </div>
        )}

        <div>
          <label htmlFor="checkin-note-input" className="mb-1.5 block text-xs font-bold text-ink">
            {t("m6.checkin.noteLabel")}
          </label>
          <input
            id="checkin-note-input"
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value.slice(0, 100))}
            maxLength={100}
            placeholder={t("m6.checkin.notePlaceholder")}
            className="min-h-11 w-full rounded-2xl border border-hairline bg-surface px-3.5 text-sm text-ink placeholder:text-muted-foreground focus:border-forest focus:outline-none"
          />
        </div>

        <p className="text-[11px] text-muted-foreground">
          {isSharingLocation ? t("m6.sos.locationIncluded") : t("m6.sos.locationNotShared")}
        </p>

        {errorCode && (
          <p role="alert" className="text-xs font-semibold text-amber-900">
            {errorCode === "offline" ? t("m6.checkin.offlineError") : t("m6.genericError")}
          </p>
        )}

        {sent ? (
          <div className="flex items-center justify-center gap-2 rounded-2xl bg-mint py-3 text-sm font-bold text-forest">
            <CheckCircle2 className="size-4" aria-hidden />
            {t("m6.checkin.sent")}
          </div>
        ) : (
          <Button
            variant="primary"
            icon={ShieldCheck}
            disabled={busy}
            onClick={() => void submit()}
            className="min-h-12 w-full"
            data-testid="checkin-submit-btn"
          >
            {busy ? t("m6.checkin.sending") : t("m6.checkin.send")}
          </Button>
        )}
      </div>
    </BottomSheet>
  );
}
