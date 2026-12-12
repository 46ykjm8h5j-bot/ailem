import { useEffect, useRef, useState } from "react";
import {
  ArrowDown,
  Check,
  ChevronLeft,
  GraduationCap,
  CalendarDays,
  History,
  Pencil,
  Plus,
  Search,
  ShoppingBasket,
  Trash2,
  FlaskConical,
} from "lucide-react";
import { BottomSheet } from "@/components/ailem/BottomSheet";
import { Composer } from "@/components/ailem/chat";
import { Orb, type OrbState } from "@/components/ailem/Orb";
import { Avatar, Toggle } from "@/components/ailem/primitives";
import { useT } from "@/i18n";
import type { Dict } from "@/i18n/en";
import { cn } from "@/lib/utils";
import * as sample from "@/lib/sampleData";
import type { ScriptId } from "@/lib/sampleData";

type Msg =
  | { id: number; role: "user"; text: string }
  | { id: number; role: "assistant"; script: ScriptId; shown: number; done: boolean };
type ActionState = "pending" | "confirmed" | "cancelled";

const TYPING_MS = 1300;
const LISTEN_MS = 3500;
const STREAM_TICK = 30;

const suggestions: { labelKey: keyof Dict; icon: typeof CalendarDays; script: ScriptId }[] = [
  { labelKey: "ai.chip.week", icon: CalendarDays, script: "week" },
  { labelKey: "ai.chip.grocery", icon: ShoppingBasket, script: "grocery" },
  { labelKey: "ai.chip.homework", icon: GraduationCap, script: "generic" },
];

const reducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export function AiScreen() {
  const { t } = useT();
  const [messages, setMessages] = useState<Msg[]>([]);
  const [draft, setDraft] = useState("");
  const [typing, setTyping] = useState(false);
  const [listening, setListening] = useState(false);
  const [failNext, setFailNext] = useState(false);
  const [error, setError] = useState(false);
  const [actions, setActions] = useState<Record<number, ActionState>>({});
  const [sheet, setSheet] = useState<"history" | "preview" | null>(null);
  const [atBottom, setAtBottom] = useState(true);
  const scrollRef = useRef<HTMLDivElement>(null);
  const timers = useRef<number[]>([]);
  const nextId = useRef(1);

  const later = (fn: () => void, ms: number) => timers.current.push(window.setTimeout(fn, ms));
  const clearTimers = () => {
    timers.current.forEach((id) => {
      window.clearTimeout(id);
      window.clearInterval(id);
    });
    timers.current = [];
  };
  useEffect(() => clearTimers, []);

  const scrollToLatest = (smooth = true) => {
    const el = scrollRef.current;
    if (el)
      el.scrollTo({
        top: el.scrollHeight,
        behavior: smooth && !reducedMotion() ? "smooth" : "auto",
      });
  };
  useEffect(() => {
    if (atBottom) scrollToLatest(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages, typing, error]);

  // Keep the latest message in view when the area shrinks (e.g. the keyboard opens).
  const atBottomRef = useRef(true);
  atBottomRef.current = atBottom;
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    let rafId = 0;
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        if (atBottomRef.current) el.scrollTop = el.scrollHeight;
      });
    });
    ro.observe(el);
    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, []);

  const busy = typing || messages.some((m) => m.role === "assistant" && !m.done);
  const orbState: OrbState = listening ? "listening" : typing ? "thinking" : "idle";

  const reply = (script: ScriptId) => {
    setTyping(true);
    later(() => {
      setTyping(false);
      const id = nextId.current++;
      const full = t(sample.aiScripts[script].replyKey).length;
      if (reducedMotion()) {
        setMessages((prev) => [
          ...prev,
          { id, role: "assistant", script, shown: full, done: true },
        ]);
        return;
      }
      setMessages((prev) => [...prev, { id, role: "assistant", script, shown: 0, done: false }]);
      const interval = window.setInterval(() => {
        setMessages((prev) =>
          prev.map((m) => {
            if (m.id !== id || m.role !== "assistant") return m;
            const shown = Math.min(full, m.shown + 2);
            if (shown >= full) window.clearInterval(interval);
            return { ...m, shown, done: shown >= full };
          }),
        );
      }, STREAM_TICK);
      timers.current.push(interval);
    }, TYPING_MS);
  };

  const send = (text: string, script: ScriptId = "generic") => {
    if (busy || !text.trim()) return;
    if (failNext) {
      setFailNext(false);
      setDraft(text);
      setError(true);
      return;
    }
    setError(false);
    setDraft("");
    setAtBottom(true);
    setMessages((prev) => [...prev, { id: nextId.current++, role: "user", text }]);
    reply(script);
  };

  const scriptFor = (text: string): ScriptId =>
    suggestions.find((s) => t(s.labelKey) === text)?.script ?? "generic";

  const newChat = () => {
    clearTimers();
    setMessages([]);
    setTyping(false);
    setError(false);
    setActions({});
    setDraft("");
  };

  const mic = () => {
    if (listening) return;
    setListening(true);
    later(() => setListening(false), LISTEN_MS);
  };

  const inConversation = messages.length > 0 || typing;

  return (
    <div className="flex h-full flex-col" data-testid="ai-screen">
      {inConversation ? (
        <header className="flex shrink-0 items-center gap-2 px-3 pb-2">
          <button
            aria-label={t("ai.newChat")}
            onClick={newChat}
            className="pressable inline-flex size-11 items-center justify-center rounded-full bg-white text-ink shadow-soft"
          >
            <ChevronLeft className="size-5" strokeWidth={2} />
          </button>
          <div
            className="flex min-w-0 flex-1 items-center justify-center gap-2"
            data-testid="ai-header"
            data-orb={orbState}
          >
            <Orb state={orbState} size={28} />
            <span className="truncate text-base font-extrabold text-ink">{t("ai.name")}</span>
          </div>
          <PreviewMenuButton onClick={() => setSheet("preview")} />
          <button
            aria-label={t("ai.history")}
            onClick={() => setSheet("history")}
            className="pressable inline-flex size-11 items-center justify-center rounded-full bg-white text-ink shadow-soft"
          >
            <History className="size-5" strokeWidth={1.8} />
          </button>
        </header>
      ) : (
        <header className="flex shrink-0 items-center justify-end gap-2 px-3 pb-1">
          <PreviewMenuButton onClick={() => setSheet("preview")} />
          <button
            aria-label={t("ai.history")}
            onClick={() => setSheet("history")}
            className="pressable inline-flex size-11 items-center justify-center rounded-full bg-white text-ink shadow-soft"
          >
            <History className="size-5" strokeWidth={1.8} />
          </button>
        </header>
      )}

      <div className="relative min-h-0 flex-1">
        <div
          ref={scrollRef}
          onScroll={(e) => {
            const el = e.currentTarget;
            setAtBottom(el.scrollHeight - el.scrollTop - el.clientHeight < 80);
          }}
          data-at-bottom={atBottom}
          className="h-full overflow-y-auto overscroll-contain px-4"
        >
          {!inConversation ? (
            <div className="flex min-h-full flex-col items-center pb-6 text-center">
              <span className="inline-flex rounded-full bg-pastel-peach px-3 py-1 text-xs font-semibold text-ink">
                {t("design.preview")}
              </span>
              <div className="flex w-full flex-1 flex-col items-center justify-center py-4">
                <Orb state={orbState} size={144} />
                {listening && (
                  <p className="mt-3 text-sm font-semibold text-forest" aria-live="polite">
                    {t("ai.listening")}
                  </p>
                )}
                <h1 className="mt-6 max-w-[330px] text-[28px] font-extrabold leading-[1.16] tracking-[-0.035em] text-ink">
                  {t("ai.headline")}
                </h1>
                <div className="mt-6 flex w-full max-w-[330px] flex-col items-stretch gap-2.5">
                  {suggestions.map(({ labelKey, icon: Icon, script }) => (
                    <button
                      key={labelKey}
                      onClick={() => send(t(labelKey), script)}
                      className="pressable inline-flex min-h-11 items-center gap-3 rounded-full bg-surface px-4 text-left text-sm font-medium text-ink"
                    >
                      <Icon
                        className="size-4 shrink-0 text-muted-foreground"
                        strokeWidth={1.75}
                        aria-hidden
                      />
                      <span>{t(labelKey)}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-5 pb-4 pt-2" aria-live="polite">
              {messages.map((m) =>
                m.role === "user" ? (
                  <div key={m.id} className="msg-in flex items-end justify-end gap-2">
                    <div className="max-w-[78%] rounded-3xl rounded-br-lg bg-mint px-4 py-3 text-[15px] text-ink">
                      {m.text}
                    </div>
                    <Avatar
                      initials={sample.currentUser.initials}
                      size={32}
                      tone={sample.currentUser.tone}
                    />
                  </div>
                ) : (
                  <div
                    key={m.id}
                    className="msg-in flex items-start gap-3"
                    data-testid="assistant-msg"
                    data-done={m.done}
                  >
                    <Orb state="idle" size={30} />
                    <div className="min-w-0 flex-1">
                      <p className="text-[15px] leading-relaxed text-ink">
                        {t(sample.aiScripts[m.script].replyKey).slice(0, m.shown)}
                      </p>
                      {m.done && sample.aiScripts[m.script].action && (
                        <ActionCard
                          state={actions[m.id] ?? "pending"}
                          onChange={(s) => setActions((prev) => ({ ...prev, [m.id]: s }))}
                        />
                      )}
                      <span className="mt-2 inline-flex rounded-full bg-pastel-peach px-2 py-0.5 text-[11px] font-semibold text-ink">
                        {t("ai.replyLabel")}
                      </span>
                    </div>
                  </div>
                ),
              )}
              {typing && (
                <div className="msg-in flex items-center gap-3" data-testid="typing">
                  <Orb state="thinking" size={30} />
                  <span
                    className="inline-flex items-center gap-1.5 rounded-full bg-surface px-4 py-3"
                    role="status"
                    aria-label={t("ai.typing")}
                  >
                    {[0, 1, 2].map((i) => (
                      <span key={i} className="typing-dot size-2 rounded-full bg-accent" />
                    ))}
                  </span>
                </div>
              )}
              {listening && (
                <p className="text-center text-sm font-semibold text-forest">{t("ai.listening")}</p>
              )}
            </div>
          )}
        </div>
        {inConversation && !atBottom && (
          <button
            onClick={() => {
              setAtBottom(true);
              scrollToLatest();
            }}
            className="pressable msg-in absolute bottom-3 left-1/2 inline-flex min-h-11 -translate-x-1/2 items-center gap-1.5 rounded-full bg-white px-4 text-sm font-bold text-forest shadow-float"
          >
            <ArrowDown className="size-4" strokeWidth={2} aria-hidden />
            {t("ai.latest")}
          </button>
        )}
      </div>

      <div className="composer-dock shrink-0 px-4 pt-1">
        {error && (
          <div
            role="alert"
            className="msg-in mb-2 flex items-center gap-3 rounded-3xl bg-pastel-peach px-4 py-3"
          >
            <p className="min-w-0 flex-1 text-sm text-ink">{t("ai.error")}</p>
            <button
              onClick={() => send(draft, scriptFor(draft))}
              className="pressable min-h-11 shrink-0 rounded-full bg-white px-4 text-sm font-bold text-forest"
            >
              {t("ai.retry")}
            </button>
          </div>
        )}
        <div className={cn(listening && "rounded-full ring-2 ring-accent")}>
          <Composer
            placeholder={t("composer.placeholder")}
            micLabel={t("composer.mic")}
            sendLabel={t("composer.send")}
            value={draft}
            onValueChange={setDraft}
            onSend={(v) => send(v, scriptFor(v))}
            onMic={mic}
            actionsDisabled={busy}
          />
        </div>
      </div>

      <BottomSheet
        open={sheet === "preview"}
        onClose={() => setSheet(null)}
        label={t("ai.previewMenu")}
        initial="peek"
      >
        <h2 className="text-xl font-extrabold tracking-tight text-ink">{t("ai.previewMenu")}</h2>
        <div className="mt-3 flex min-h-14 items-center justify-between gap-4 rounded-3xl bg-surface px-4">
          <div className="min-w-0">
            <div className="text-[15px] font-bold text-ink">{t("ai.previewMenu.error")}</div>
            <div className="text-xs text-muted-foreground">{t("ai.previewMenu.errorHint")}</div>
          </div>
          <Toggle checked={failNext} onChange={setFailNext} label={t("ai.previewMenu.error")} />
        </div>
      </BottomSheet>

      <HistorySheet
        open={sheet === "history"}
        onClose={() => setSheet(null)}
        onNew={() => {
          newChat();
          setSheet(null);
        }}
      />
    </div>
  );
}

function PreviewMenuButton({ onClick }: { onClick: () => void }) {
  const { t } = useT();
  return (
    <button
      aria-label={t("ai.previewMenu")}
      onClick={onClick}
      className="pressable inline-flex size-11 items-center justify-center rounded-full bg-pastel-peach text-ink shadow-soft"
    >
      <FlaskConical className="size-5" strokeWidth={1.8} />
    </button>
  );
}

function ActionCard({
  state,
  onChange,
}: {
  state: ActionState;
  onChange: (s: ActionState) => void;
}) {
  const { t } = useT();
  return (
    <div className="mt-3 rounded-3xl bg-white p-4 shadow-soft" data-testid="action-card">
      <div className="flex items-start gap-3">
        <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-mint text-forest">
          <ShoppingBasket className="size-5" strokeWidth={1.8} aria-hidden />
        </span>
        <p className="min-w-0 pt-1 text-[15px] font-semibold text-ink">{t("ai.action.title")}</p>
      </div>
      {state === "pending" ? (
        <div className="mt-3 grid grid-cols-2 gap-2">
          <button
            onClick={() => onChange("cancelled")}
            className="pressable min-h-11 rounded-full bg-surface text-sm font-bold text-ink"
          >
            {t("ai.action.cancel")}
          </button>
          <button
            onClick={() => onChange("confirmed")}
            className="pressable min-h-11 rounded-full bg-forest text-sm font-bold text-white"
          >
            {t("ai.action.confirm")}
          </button>
        </div>
      ) : state === "confirmed" ? (
        <div className="mt-3 flex items-center gap-2" role="status">
          <span className="pop-in inline-flex size-8 items-center justify-center rounded-full bg-accent text-white">
            <Check className="size-4" strokeWidth={3} aria-hidden />
          </span>
          <span className="text-sm font-semibold text-forest">{t("ai.action.done")}</span>
        </div>
      ) : (
        <p className="mt-3 text-sm text-muted-foreground" role="status">
          {t("ai.action.cancelled")}
        </p>
      )}
    </div>
  );
}

function HistorySheet({
  open,
  onClose,
  onNew,
}: {
  open: boolean;
  onClose: () => void;
  onNew: () => void;
}) {
  const { t } = useT();
  const [query, setQuery] = useState("");
  const [note, setNote] = useState<string | null>(null);
  const list = sample.pastChats.filter((c) =>
    t(c.titleKey).toLowerCase().includes(query.trim().toLowerCase()),
  );
  return (
    <BottomSheet open={open} onClose={onClose} label={t("ai.history")} initial="full">
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <h2 className="truncate text-xl font-extrabold tracking-tight text-ink">
            {t("ai.history")}
          </h2>
          <span className="shrink-0 rounded-full bg-pastel-peach px-2 py-0.5 text-[11px] font-semibold text-ink">
            {t("sample.label")}
          </span>
        </div>
        <button
          onClick={onNew}
          className="pressable inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full bg-forest px-4 text-sm font-bold text-white"
        >
          <Plus className="size-4" strokeWidth={2.2} aria-hidden />
          {t("ai.newChat")}
        </button>
      </div>
      <label className="mt-4 flex min-h-12 items-center gap-2 rounded-full bg-surface px-4">
        <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t("ai.search")}
          aria-label={t("ai.search")}
          className="min-w-0 flex-1 bg-transparent text-[15px] text-ink outline-none placeholder:text-muted-foreground"
        />
      </label>
      {note && (
        <p className="mt-3 rounded-2xl bg-pastel-peach px-4 py-2 text-sm text-ink" role="status">
          {note}
        </p>
      )}
      <div className="mt-3">
        {list.length === 0 && (
          <p className="py-6 text-center text-sm text-muted-foreground">{t("ai.noResults")}</p>
        )}
        {list.map((c) => (
          <div
            key={c.id}
            className="grid min-h-[60px] grid-cols-[minmax(0,1fr)_auto] items-center gap-2 border-b border-hairline py-1 last:border-0"
          >
            <div className="min-w-0">
              <div className="truncate text-[15px] font-bold text-ink">{t(c.titleKey)}</div>
              <div className="text-xs text-muted-foreground">{c.when}</div>
            </div>
            <div className="flex shrink-0 gap-1">
              <button
                aria-label={`${t("ai.rename")}: ${t(c.titleKey)}`}
                onClick={() => setNote(t("ai.historyNote"))}
                className="pressable inline-flex size-11 items-center justify-center rounded-full text-muted-foreground"
              >
                <Pencil className="size-4" />
              </button>
              <button
                aria-label={`${t("ai.delete")}: ${t(c.titleKey)}`}
                onClick={() => setNote(t("ai.historyNote"))}
                className="pressable inline-flex size-11 items-center justify-center rounded-full text-muted-foreground"
              >
                <Trash2 className="size-4" />
              </button>
            </div>
          </div>
        ))}
      </div>
    </BottomSheet>
  );
}
