import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowDown,
  CalendarDays,
  Check,
  ChevronLeft,
  History,
  ListTodo,
  Mic,
  Plus,
  Search,
  ShieldAlert,
  ShoppingBasket,
  Square,
  Trash2,
  X,
} from "lucide-react";
import { BottomSheet } from "@/components/ailem/BottomSheet";
import { Composer } from "@/components/ailem/chat";
import { Orb, OrbDisconnected, type OrbState } from "@/components/ailem/Orb";
import { Avatar } from "@/components/ailem/primitives";
import type { AccountData } from "@/features/account/functions";
import { localFields } from "@/features/organizer/time";
import { useT } from "@/i18n";
import type { Dict } from "@/i18n/en";
import type { AylaMessageRow, AylaProposal } from "@/integrations/firebase/types";
import { sendAylaChatTurn, type AylaClientErrorCode } from "./chat";
import {
  clearAylaHistory,
  confirmAylaProposal,
  fetchAylaMessages,
  saveAylaMessage,
  setAylaProposalStatus,
} from "./confirmAction";
import {
  classifyMicAccessError,
  computeRmsLevel,
  formatTimerSeconds,
  isEmbeddedPreviewFrame,
  isMicFeaturePolicyBlocked,
  isVoiceRecordingSupported,
  pickSupportedAudioMimeType,
  queryMicPermissionState,
  transcribeAylaAudio,
  VOICE_MAX_SECONDS,
  type VoiceErrorCode,
  type VoicePhase,
} from "./voice";

const reducedMotion = () =>
  typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const SUGGESTIONS: Array<{ labelKey: keyof Dict; icon: typeof CalendarDays }> = [
  { labelKey: "ayla.chip.week", icon: CalendarDays },
  { labelKey: "ayla.chip.tasks", icon: ListTodo },
  { labelKey: "ayla.chip.grocery", icon: ShoppingBasket },
];

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ""}${parts[1]![0] ?? ""}`.toUpperCase();
}

function errorKeyFor(code: AylaClientErrorCode): keyof Dict {
  switch (code) {
    case "offline":
      return "ayla.error.offline";
    case "rate_limit":
      return "ayla.error.rateLimit";
    case "empty_reply":
      return "ayla.error.empty";
    case "forbidden":
      return "ayla.error.forbidden";
    default:
      return "ayla.error.server";
  }
}

function voiceErrorKeyFor(code: VoiceErrorCode): keyof Dict {
  switch (code) {
    case "permission_denied":
      return "ayla.mic.error.denied";
    case "permission_blocked":
      return "ayla.mic.error.blocked";
    case "preview_blocked":
      return "ayla.mic.error.previewBlocked";
    case "no_microphone":
      return "ayla.mic.error.notFound";
    case "unsupported":
      return "ayla.mic.error.unsupported";
    case "silent":
      return "ayla.mic.error.silent";
    case "offline":
      return "ayla.error.offline";
    case "rate_limit":
      return "ayla.error.rateLimit";
    case "too_long":
      return "ayla.mic.error.tooLong";
    case "too_large":
      return "ayla.mic.error.tooLarge";
    case "forbidden":
      return "ayla.error.forbidden";
    default:
      return "ayla.mic.error.server";
  }
}

export function RealAiScreen({ account }: { account: AccountData }) {
  const { t, lang } = useT();
  const qc = useQueryClient();
  const userId = account.profile?.id ?? "";
  const familyId = account.family?.id ?? "";
  const memberId = account.membership?.id ?? "";
  const displayName = account.profile?.display_name ?? "";
  const timezone = account.profile?.timezone ?? "Asia/Baku";

  const [draft, setDraft] = useState("");
  const [lastFailedDraft, setLastFailedDraft] = useState("");
  const [errorCode, setErrorCode] = useState<AylaClientErrorCode | null>(null);
  const [online, setOnline] = useState(() =>
    typeof navigator !== "undefined" ? navigator.onLine !== false : true,
  );
  const [thinking, setThinking] = useState(false);
  const [voicePhase, setVoicePhase] = useState<VoicePhase>("idle");
  const [voiceErrorCode, setVoiceErrorCode] = useState<VoiceErrorCode | null>(null);
  const [voiceElapsedSec, setVoiceElapsedSec] = useState(0);
  const [voiceLevel, setVoiceLevel] = useState(0);
  const [streamingText, setStreamingText] = useState("");
  const [streamingSafety, setStreamingSafety] = useState<string | null>(null);
  const [streamingProposal, setStreamingProposal] = useState<AylaProposal | null>(null);
  const [pendingUserMsg, setPendingUserMsg] = useState<AylaMessageRow | null>(null);
  const [sessionCutoff, setSessionCutoff] = useState<string | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [clearedBanner, setClearedBanner] = useState(false);
  const [atBottom, setAtBottom] = useState(true);
  const [busyProposalId, setBusyProposalId] = useState<string | null>(null);
  const [proposalErrorId, setProposalErrorId] = useState<string | null>(null);

  const scrollRef = useRef<HTMLDivElement>(null);
  const composerInputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const transcribeAbortRef = useRef<AbortController | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const voiceTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const voiceMaxTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const levelRafRef = useRef<number>(0);
  const recordStartedAtRef = useRef<number>(0);
  const peakLevelRef = useRef<number>(0);
  const voiceCancelledRef = useRef<boolean>(false);
  const autoStoppedRef = useRef<boolean>(false);
  const micGrantedRef = useRef<boolean>(false);

  const cleanupVoiceResources = useCallback(() => {
    if (voiceTimerRef.current) {
      clearInterval(voiceTimerRef.current);
      voiceTimerRef.current = null;
    }
    if (voiceMaxTimeoutRef.current) {
      clearTimeout(voiceMaxTimeoutRef.current);
      voiceMaxTimeoutRef.current = null;
    }
    if (levelRafRef.current) {
      cancelAnimationFrame(levelRafRef.current);
      levelRafRef.current = 0;
    }
    const stream = streamRef.current;
    if (stream) {
      stream.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // Ignore track stop failures
        }
      });
      streamRef.current = null;
    }
    const ctx = audioCtxRef.current;
    if (ctx) {
      audioCtxRef.current = null;
      void ctx.close().catch(() => {});
    }
    recorderRef.current = null;
    setVoiceLevel(0);
  }, []);

  const messagesQuery = useQuery({
    queryKey: ["ayla", "messages", userId],
    queryFn: () => fetchAylaMessages(userId),
    enabled: Boolean(userId),
    staleTime: 15000,
  });

  const savedMessages = useMemo(() => messagesQuery.data ?? [], [messagesQuery.data]);

  const visibleMessages = useMemo(() => {
    const base = sessionCutoff
      ? savedMessages.filter((m) => m.created_at > sessionCutoff)
      : savedMessages;
    if (pendingUserMsg && !base.some((m) => m.id === pendingUserMsg.id)) {
      return [...base, pendingUserMsg];
    }
    return base;
  }, [savedMessages, sessionCutoff, pendingUserMsg]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  useEffect(() => {
    return () => {
      voiceCancelledRef.current = true;
      abortRef.current?.abort();
      transcribeAbortRef.current?.abort();
      const rec = recorderRef.current;
      if (rec && rec.state !== "inactive") {
        try {
          rec.stop();
        } catch {
          // Ignore stop failures on unmount
        }
      }
      chunksRef.current = [];
      cleanupVoiceResources();
    };
  }, [cleanupVoiceResources]);

  const scrollToLatest = (smooth = true) => {
    const el = scrollRef.current;
    if (el) {
      if (typeof el.scrollTo === "function") {
        el.scrollTo({
          top: el.scrollHeight,
          behavior: smooth && !reducedMotion() ? "smooth" : "auto",
        });
      } else {
        el.scrollTop = el.scrollHeight;
      }
    }
  };

  useEffect(() => {
    if (atBottom) scrollToLatest(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visibleMessages.length, thinking, streamingText, errorCode, voicePhase, voiceErrorCode]);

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

  const listening = voicePhase === "listening";
  const voiceThinking = voicePhase === "thinking";
  const busy = thinking || voiceThinking;
  const orbState: OrbState = listening
    ? "listening"
    : thinking || voiceThinking
      ? "thinking"
      : "idle";
  const inConversation = visibleMessages.length > 0 || thinking || Boolean(streamingText);

  const send = async (rawText: string) => {
    const text = rawText.trim();
    if (busy || !text || !userId || !familyId) return;

    if (!online) {
      setErrorCode("offline");
      setLastFailedDraft(text);
      return;
    }

    setErrorCode(null);
    setVoiceErrorCode(null);
    setClearedBanner(false);
    setDraft("");
    setLastFailedDraft(text);
    setAtBottom(true);

    const userMsg: AylaMessageRow = {
      id: crypto.randomUUID(),
      user_id: userId,
      role: "user",
      text,
      proposal: null,
      safety_notice: false,
      created_at: new Date().toISOString(),
    };

    const recentHistory = visibleMessages.slice(-6).map((m) => ({ role: m.role, text: m.text }));

    setPendingUserMsg(userMsg);
    setThinking(true);
    setStreamingText("");
    setStreamingSafety(null);
    setStreamingProposal(null);

    try {
      await saveAylaMessage(userId, {
        id: userMsg.id,
        role: "user",
        text: userMsg.text,
        proposal: null,
        safety_notice: false,
      });
      await qc.invalidateQueries({ queryKey: ["ayla", "messages", userId] });
    } catch {
      // Keep optimistic pendingUserMsg even if history write fails transiently
    }

    const controller = new AbortController();
    abortRef.current = controller;

    let accText = "";
    let accProposal: AylaProposal | null = null;
    let hasSafety = false;

    const result = await sendAylaChatTurn({
      message: text,
      language: lang,
      history: recentHistory,
      signal: controller.signal,
      callbacks: {
        onDelta: (chunk) => {
          accText += chunk;
          setStreamingText(accText);
        },
        onProposal: (proposal) => {
          accProposal = proposal;
          setStreamingProposal(proposal);
        },
        onSafety: (notice) => {
          hasSafety = true;
          setStreamingSafety(notice);
        },
      },
    });

    setThinking(false);

    if (!result.ok) {
      setStreamingText("");
      setStreamingProposal(null);
      setStreamingSafety(null);
      setPendingUserMsg(null);
      setErrorCode(result.code);
      setDraft(text);
      return;
    }

    const assistantId = crypto.randomUUID();
    try {
      await saveAylaMessage(userId, {
        id: assistantId,
        role: "assistant",
        text: accText.trim(),
        proposal: accProposal,
        safety_notice: hasSafety,
      });
      await qc.invalidateQueries({ queryKey: ["ayla", "messages", userId] });
    } catch {
      // If saving fails, leave visible via query refetch fallback
    }

    setStreamingText("");
    setStreamingProposal(null);
    setStreamingSafety(null);
    setPendingUserMsg(null);
    setLastFailedDraft("");
  };

  const handleConfirmProposal = async (msg: AylaMessageRow) => {
    if (!msg.proposal || !familyId || !userId || !memberId) return;
    setBusyProposalId(msg.id);
    setProposalErrorId(null);
    try {
      const res = await confirmAylaProposal({
        familyId,
        userId,
        memberId,
        proposal: msg.proposal,
        defaultListName: t("m2.groceries"),
      });
      if (!res.ok) {
        setProposalErrorId(msg.id);
        return;
      }
      await setAylaProposalStatus(userId, msg.id, msg.proposal, "confirmed");
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["ayla", "messages", userId] }),
        qc.invalidateQueries({ queryKey: ["organizer"] }),
      ]);
    } catch {
      setProposalErrorId(msg.id);
    } finally {
      setBusyProposalId(null);
    }
  };

  const handleCancelProposal = async (msg: AylaMessageRow) => {
    if (!msg.proposal || !userId) return;
    setBusyProposalId(msg.id);
    setProposalErrorId(null);
    try {
      await setAylaProposalStatus(userId, msg.id, msg.proposal, "cancelled");
      await qc.invalidateQueries({ queryKey: ["ayla", "messages", userId] });
    } catch {
      setProposalErrorId(msg.id);
    } finally {
      setBusyProposalId(null);
    }
  };

  const handleClearHistory = async () => {
    if (!userId || clearing) return;
    setClearing(true);
    try {
      await clearAylaHistory(userId);
      setSessionCutoff(null);
      setPendingUserMsg(null);
      setConfirmClear(false);
      setClearedBanner(true);
      await qc.invalidateQueries({ queryKey: ["ayla", "messages", userId] });
    } finally {
      setClearing(false);
    }
  };

  const cancelVoiceFlow = () => {
    voiceCancelledRef.current = true;
    transcribeAbortRef.current?.abort();
    transcribeAbortRef.current = null;
    const rec = recorderRef.current;
    if (rec && rec.state !== "inactive") {
      try {
        rec.stop();
      } catch {
        // Ignore stop failures
      }
    }
    chunksRef.current = [];
    cleanupVoiceResources();
    setVoiceElapsedSec(0);
    setVoicePhase("idle");
  };

  const stopRecording = () => {
    const rec = recorderRef.current;
    if (!rec || rec.state === "inactive") {
      cleanupVoiceResources();
      setVoicePhase("idle");
      return;
    }
    try {
      rec.stop();
    } catch {
      cleanupVoiceResources();
      setVoicePhase("idle");
    }
  };

  const startRecording = async () => {
    if (busy || listening || voicePhase === "requesting") return;
    if (!online) {
      setVoiceErrorCode("offline");
      setVoicePhase("idle");
      return;
    }
    if (!isVoiceRecordingSupported()) {
      setVoiceErrorCode("unsupported");
      setVoicePhase("idle");
      return;
    }
    if (isMicFeaturePolicyBlocked()) {
      setVoiceErrorCode("preview_blocked");
      setVoicePhase("idle");
      return;
    }

    setVoiceErrorCode(null);
    setErrorCode(null);
    voiceCancelledRef.current = false;
    autoStoppedRef.current = false;
    chunksRef.current = [];
    peakLevelRef.current = 0;
    setVoiceElapsedSec(0);
    setVoicePhase("requesting");

    const reqStart = performance.now();
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (err) {
      const elapsedMs = performance.now() - reqStart;
      const permState = await queryMicPermissionState();
      const code = classifyMicAccessError(err, {
        inFrame: isEmbeddedPreviewFrame(),
        policyBlocked: isMicFeaturePolicyBlocked(),
        permissionState: permState,
        elapsedMs,
      });
      setVoiceErrorCode(code);
      setVoicePhase("idle");
      return;
    }

    if (voiceCancelledRef.current) {
      stream.getTracks().forEach((track) => track.stop());
      setVoicePhase("idle");
      return;
    }

    micGrantedRef.current = true;
    streamRef.current = stream;

    const preferredMime = pickSupportedAudioMimeType();
    let recorder: MediaRecorder;
    try {
      recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);
    } catch {
      stream.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      setVoiceErrorCode("unsupported");
      setVoicePhase("idle");
      return;
    }

    recorderRef.current = recorder;
    const effectiveMime = recorder.mimeType || preferredMime || "audio/mp4";

    // Optional live level meter using AnalyserNode; fails open if WebAudio is unavailable
    try {
      const AudioCtx =
        typeof AudioContext !== "undefined"
          ? AudioContext
          : (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        const ctx = new AudioCtx();
        audioCtxRef.current = ctx;
        const source = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        source.connect(analyser);
        const sampleBuffer = new Uint8Array(analyser.fftSize);
        let lastTick = 0;
        const sampleLevel = (now: number) => {
          if (voiceCancelledRef.current || !audioCtxRef.current) return;
          if (now - lastTick >= 65) {
            lastTick = now;
            analyser.getByteTimeDomainData(sampleBuffer);
            const level = computeRmsLevel(sampleBuffer);
            if (level > peakLevelRef.current) peakLevelRef.current = level;
            setVoiceLevel(level);
          }
          levelRafRef.current = requestAnimationFrame(sampleLevel);
        };
        levelRafRef.current = requestAnimationFrame(sampleLevel);
      }
    } catch {
      // Ignore AudioContext setup failures
    }

    recorder.ondataavailable = (event) => {
      if (!voiceCancelledRef.current && event.data && event.data.size > 0) {
        chunksRef.current.push(event.data);
      }
    };

    recorder.onerror = () => {
      chunksRef.current = [];
      cleanupVoiceResources();
      if (!voiceCancelledRef.current) {
        setVoiceErrorCode("server_error");
      }
      setVoicePhase("idle");
    };

    recorder.onstop = () => {
      const wasCancelled = voiceCancelledRef.current;
      const wasAutoStopped = autoStoppedRef.current;
      const recordedChunks = chunksRef.current.slice();
      chunksRef.current = [];
      const rawDurationMs = Math.max(0, Date.now() - recordStartedAtRef.current);
      const durationMs = wasAutoStopped
        ? Math.min(VOICE_MAX_SECONDS * 1000, rawDurationMs)
        : rawDurationMs;
      const blobMime = recorder.mimeType || effectiveMime;
      cleanupVoiceResources();

      if (wasCancelled) {
        setVoicePhase("idle");
        return;
      }

      const audioBlob = new Blob(recordedChunks, { type: blobMime });
      if (audioBlob.size === 0 || durationMs < 300) {
        setVoiceErrorCode("silent");
        setVoicePhase("idle");
        return;
      }

      setVoicePhase("thinking");
      const abort = new AbortController();
      transcribeAbortRef.current = abort;

      void transcribeAylaAudio({
        blob: audioBlob,
        mimeType: blobMime,
        durationMs,
        signal: abort.signal,
      }).then((res) => {
        if (voiceCancelledRef.current || abort.signal.aborted) {
          setVoicePhase("idle");
          return;
        }
        transcribeAbortRef.current = null;
        setVoicePhase("idle");
        if (!res.ok) {
          setVoiceErrorCode(res.code);
          return;
        }
        setDraft((prev) => {
          const base = prev.trimEnd();
          return base ? `${base} ${res.transcript}` : res.transcript;
        });
        requestAnimationFrame(() => composerInputRef.current?.focus());
      });
    };

    recordStartedAtRef.current = Date.now();
    setVoicePhase("listening");

    try {
      recorder.start(250);
    } catch {
      cleanupVoiceResources();
      setVoiceErrorCode("unsupported");
      setVoicePhase("idle");
      return;
    }

    voiceTimerRef.current = setInterval(() => {
      const sec = Math.floor((Date.now() - recordStartedAtRef.current) / 1000);
      setVoiceElapsedSec(Math.min(VOICE_MAX_SECONDS, sec));
    }, 250);

    voiceMaxTimeoutRef.current = setTimeout(() => {
      autoStoppedRef.current = true;
      stopRecording();
    }, VOICE_MAX_SECONDS * 1000);
  };

  const handleMic = () => {
    if (busy) return;
    if (listening) {
      stopRecording();
      return;
    }
    if (!online) {
      setVoiceErrorCode("offline");
      return;
    }
    if (!isVoiceRecordingSupported()) {
      setVoiceErrorCode("unsupported");
      return;
    }
    if (isMicFeaturePolicyBlocked()) {
      setVoiceErrorCode("preview_blocked");
      return;
    }
    setVoiceErrorCode(null);
    if (micGrantedRef.current) {
      void startRecording();
      return;
    }
    setVoicePhase("explain");
  };

  const startNewChat = () => {
    abortRef.current?.abort();
    cancelVoiceFlow();
    setThinking(false);
    setStreamingText("");
    setStreamingProposal(null);
    setStreamingSafety(null);
    setPendingUserMsg(null);
    setErrorCode(null);
    setVoiceErrorCode(null);
    setDraft("");
    const last = savedMessages[savedMessages.length - 1];
    setSessionCutoff(last?.created_at ?? new Date().toISOString());
  };

  return (
    <div className="flex h-full flex-col" data-testid="real-ai-screen">
      {inConversation ? (
        <header className="flex shrink-0 items-center gap-2 px-3 pb-2">
          <button
            type="button"
            aria-label={t("ai.newChat")}
            onClick={startNewChat}
            className="pressable inline-flex size-11 items-center justify-center rounded-full bg-white text-ink shadow-soft"
          >
            <ChevronLeft className="size-5" strokeWidth={2} />
          </button>
          <div
            className="flex min-w-0 flex-1 items-center justify-center gap-2"
            data-orb={orbState}
          >
            {online ? (
              <Orb state={orbState} size={28} />
            ) : (
              <span
                className="inline-block size-6 rounded-full border border-dashed border-muted-foreground/50 bg-surface"
                aria-hidden
              />
            )}
            <span className="truncate text-base font-extrabold text-ink">{t("ai.name")}</span>
          </div>
          <button
            type="button"
            aria-label={t("ai.history")}
            onClick={() => setSheetOpen(true)}
            className="pressable inline-flex size-11 items-center justify-center rounded-full bg-white text-ink shadow-soft"
          >
            <History className="size-5" strokeWidth={1.8} />
          </button>
        </header>
      ) : (
        <header className="flex shrink-0 items-center justify-end gap-2 px-3 pb-1">
          <button
            type="button"
            aria-label={t("ai.history")}
            onClick={() => setSheetOpen(true)}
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
          className="h-full overflow-y-auto overscroll-contain px-3"
        >
          {!inConversation ? (
            <div className="flex min-h-full flex-col items-center pb-6 text-center">
              <div className="flex w-full flex-1 flex-col items-center justify-center py-4">
                <div data-orb={orbState}>
                  {online ? (
                    <Orb state={orbState} size={144} />
                  ) : (
                    <OrbDisconnected size={144} label={t("orb.disconnectedNote")} />
                  )}
                </div>
                {listening && (
                  <div className="mt-3 space-y-1" aria-live="polite">
                    <p className="text-sm font-semibold text-forest">{t("orb.listening")}</p>
                    <p className="mx-auto max-w-[300px] text-xs text-muted-foreground">
                      {t("ayla.mic.listeningHint")}
                    </p>
                  </div>
                )}
                {voiceThinking && (
                  <p className="mt-3 text-sm font-semibold text-forest" aria-live="polite">
                    {t("ayla.mic.transcribing")}
                  </p>
                )}
                <h1 className="mt-6 max-w-[330px] text-[28px] font-extrabold leading-[1.16] tracking-[-0.035em] text-ink">
                  {t("ai.headline")}
                </h1>
                <div className="mt-6 flex w-full max-w-[330px] flex-col items-stretch gap-2.5">
                  {SUGGESTIONS.map(({ labelKey, icon: Icon }) => (
                    <button
                      type="button"
                      key={labelKey}
                      onClick={() => void send(t(labelKey))}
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
              {visibleMessages.map((m) =>
                m.role === "user" ? (
                  <div key={m.id} className="msg-in flex items-end justify-end gap-2">
                    <div className="max-w-[78%] whitespace-pre-wrap rounded-3xl rounded-br-lg bg-mint px-4 py-3 text-[15px] text-ink">
                      {m.text}
                    </div>
                    <Avatar initials={initialsOf(displayName)} size={32} tone="mint" />
                  </div>
                ) : (
                  <div key={m.id} className="msg-in flex items-start gap-3">
                    <Orb state="idle" size={30} />
                    <div className="min-w-0 flex-1 space-y-3">
                      {m.safety_notice && <SafetyNoticeCard />}
                      {m.text && (
                        <p className="whitespace-pre-wrap text-[15px] leading-relaxed text-ink">
                          {m.text}
                        </p>
                      )}
                      {m.proposal && (
                        <ProposalCard
                          proposal={m.proposal}
                          timezone={timezone}
                          busy={busyProposalId === m.id}
                          hasError={proposalErrorId === m.id}
                          onConfirm={() => void handleConfirmProposal(m)}
                          onCancel={() => void handleCancelProposal(m)}
                        />
                      )}
                    </div>
                  </div>
                ),
              )}

              {thinking && (
                <div className="msg-in flex items-start gap-3">
                  <Orb state="thinking" size={30} />
                  <div className="min-w-0 flex-1 space-y-3">
                    {streamingSafety && <SafetyNoticeCard text={streamingSafety} />}
                    {streamingText ? (
                      <p className="whitespace-pre-wrap text-[15px] leading-relaxed text-ink">
                        {streamingText}
                      </p>
                    ) : (
                      <span
                        className="inline-flex items-center gap-1.5 rounded-full bg-surface px-4 py-3"
                        role="status"
                        aria-label={t("ai.typing")}
                      >
                        {[0, 1, 2].map((i) => (
                          <span key={i} className="typing-dot size-2 rounded-full bg-accent" />
                        ))}
                      </span>
                    )}
                    {streamingProposal && (
                      <ProposalCard
                        proposal={streamingProposal}
                        timezone={timezone}
                        busy
                        hasError={false}
                        onConfirm={() => {}}
                        onCancel={() => {}}
                      />
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {inConversation && !atBottom && (
          <button
            type="button"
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

      <div className="composer-dock shrink-0 px-3 pt-1">
        {voicePhase === "explain" && (
          <div
            role="region"
            aria-label={t("ayla.mic.explainTitle")}
            data-testid="voice-explain-card"
            className="msg-in mb-2 rounded-3xl bg-white p-4 shadow-soft"
          >
            <div className="flex items-start gap-3">
              <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-mint text-forest">
                <Mic className="size-5" strokeWidth={1.8} aria-hidden />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold text-ink">{t("ayla.mic.explainTitle")}</p>
                <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                  {t("ayla.mic.explainBody")}
                </p>
              </div>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setVoicePhase("idle")}
                className="pressable min-h-11 rounded-full bg-surface px-3 text-sm font-bold text-ink"
              >
                {t("ayla.mic.cancel")}
              </button>
              <button
                type="button"
                onClick={() => void startRecording()}
                className="pressable min-h-11 rounded-full bg-forest px-3 text-sm font-bold text-white"
              >
                {t("ayla.mic.allow")}
              </button>
            </div>
          </div>
        )}

        {voiceErrorCode && (
          <div
            role="alert"
            data-testid="voice-error-banner"
            className="msg-in mb-2 flex flex-wrap items-center gap-2.5 rounded-3xl bg-pastel-peach px-4 py-3"
          >
            <p className="min-w-0 flex-1 text-sm text-ink">{t(voiceErrorKeyFor(voiceErrorCode))}</p>
            <div className="flex shrink-0 items-center gap-1.5">
              {voiceErrorCode !== "unsupported" && (
                <button
                  type="button"
                  onClick={() => {
                    setVoiceErrorCode(null);
                    void startRecording();
                  }}
                  className="pressable min-h-11 shrink-0 rounded-full bg-white px-4 text-sm font-bold text-forest"
                >
                  {t("ai.retry")}
                </button>
              )}
              <button
                type="button"
                aria-label={t("sheet.close")}
                onClick={() => setVoiceErrorCode(null)}
                className="pressable inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-white/80 text-ink"
              >
                <X className="size-4" strokeWidth={2} aria-hidden />
              </button>
            </div>
          </div>
        )}

        {errorCode && (
          <div
            role="alert"
            className="msg-in mb-2 flex items-center gap-3 rounded-3xl bg-pastel-peach px-4 py-3"
          >
            <p className="min-w-0 flex-1 text-sm text-ink">{t(errorKeyFor(errorCode))}</p>
            <button
              type="button"
              onClick={() => void send(draft || lastFailedDraft)}
              className="pressable min-h-11 shrink-0 rounded-full bg-white px-4 text-sm font-bold text-forest"
            >
              {t("ai.retry")}
            </button>
          </div>
        )}

        {listening ? (
          <div
            data-testid="voice-recording-bar"
            className="flex items-center gap-2 rounded-full bg-white p-1.5 pl-2 shadow-float ring-2 ring-accent"
          >
            <button
              type="button"
              onClick={cancelVoiceFlow}
              className="pressable min-h-11 shrink-0 rounded-full bg-surface px-3.5 text-sm font-bold text-ink"
            >
              {t("ayla.mic.cancel")}
            </button>
            <div className="flex min-w-0 flex-1 items-center justify-center gap-2.5 px-1">
              <AudioLevelMeter level={voiceLevel} label={t("ayla.mic.level")} />
              <span
                className="shrink-0 font-mono text-sm font-bold tabular-nums text-ink"
                aria-live="off"
              >
                {formatTimerSeconds(voiceElapsedSec)} / 1:00
              </span>
            </div>
            <button
              type="button"
              onClick={stopRecording}
              aria-label={t("ayla.mic.stop")}
              className="pressable inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-forest text-white"
            >
              <Square className="size-4 fill-current" aria-hidden />
            </button>
          </div>
        ) : voiceThinking ? (
          <div
            data-testid="voice-transcribing-bar"
            role="status"
            className="flex items-center gap-2 rounded-full bg-white p-1.5 pl-4 shadow-float"
          >
            <span className="min-w-0 flex-1 truncate text-sm font-semibold text-forest">
              {t("ayla.mic.transcribing")}
            </span>
            <button
              type="button"
              onClick={cancelVoiceFlow}
              className="pressable min-h-11 shrink-0 rounded-full bg-surface px-4 text-sm font-bold text-ink"
            >
              {t("ayla.mic.cancel")}
            </button>
          </div>
        ) : (
          <Composer
            inputRef={composerInputRef}
            placeholder={t("composer.placeholder")}
            micLabel={t("composer.mic")}
            sendLabel={t("composer.send")}
            value={draft}
            onValueChange={setDraft}
            onSend={(v) => void send(v)}
            onMic={handleMic}
            actionsDisabled={busy}
          />
        )}
        <p className="mt-1.5 text-center text-[11px] text-muted-foreground">
          {t("ayla.disclaimer")}
        </p>
      </div>

      <AylaHistorySheet
        open={sheetOpen}
        onClose={() => {
          setSheetOpen(false);
          setConfirmClear(false);
          setClearedBanner(false);
        }}
        messages={savedMessages}
        onNewChat={() => {
          startNewChat();
          setSheetOpen(false);
        }}
        confirmClear={confirmClear}
        setConfirmClear={setConfirmClear}
        clearing={clearing}
        clearedBanner={clearedBanner}
        onConfirmClear={() => void handleClearHistory()}
      />
    </div>
  );
}

const LEVEL_WEIGHTS = [0.55, 0.85, 1.0, 0.8, 0.6] as const;
const SCALE_CLASSES = [
  "scale-y-[0.22]",
  "scale-y-[0.42]",
  "scale-y-[0.62]",
  "scale-y-[0.82]",
  "scale-y-100",
] as const;

function AudioLevelMeter({ level, label }: { level: number; label: string }) {
  const reduced = reducedMotion();
  const pct = Math.round(Math.min(1, Math.max(0, level)) * 100);

  if (reduced) {
    return (
      <div
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        className="flex shrink-0 items-center gap-1.5 text-xs font-semibold tabular-nums text-forest"
        data-testid="voice-level-meter"
      >
        <span className="inline-block size-2 rounded-full bg-forest" aria-hidden />
        <span>{pct}%</span>
      </div>
    );
  }

  return (
    <div
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={pct}
      className="flex h-6 shrink-0 items-center gap-1"
      data-testid="voice-level-meter"
    >
      {LEVEL_WEIGHTS.map((w, idx) => {
        const active = Math.min(1, level * w * 1.15);
        const step = Math.min(4, Math.max(0, Math.round(active * 4)));
        return (
          <span
            key={idx}
            aria-hidden
            className={`h-5 w-1 origin-center rounded-full transition-transform duration-75 ${
              step > 0 ? "bg-forest" : "bg-accent/55"
            } ${SCALE_CLASSES[step]}`}
          />
        );
      })}
    </div>
  );
}

function SafetyNoticeCard({ text }: { text?: string }) {
  const { t } = useT();
  return (
    <div
      role="status"
      className="flex items-start gap-2.5 rounded-3xl bg-pastel-peach p-4 text-sm leading-relaxed text-ink"
    >
      <ShieldAlert className="mt-0.5 size-5 shrink-0 text-ink" strokeWidth={1.8} aria-hidden />
      <p className="min-w-0 flex-1">{text ?? t("ayla.safetyNotice")}</p>
    </div>
  );
}

function ProposalCard({
  proposal,
  timezone,
  busy,
  hasError,
  onConfirm,
  onCancel,
}: {
  proposal: AylaProposal;
  timezone: string;
  busy: boolean;
  hasError: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const { t } = useT();

  const headerKey: Dict[keyof Dict] extends never ? never : keyof Dict =
    proposal.kind === "event"
      ? "ayla.proposal.event"
      : proposal.kind === "task"
        ? "ayla.proposal.task"
        : "ayla.proposal.grocery_item";

  const Icon =
    proposal.kind === "event" ? CalendarDays : proposal.kind === "task" ? ListTodo : ShoppingBasket;

  const fields: Array<{ label: string; value: string }> = [];
  if (proposal.kind === "event") {
    const d = proposal.data;
    const startLocal = d.all_day
      ? { date: d.starts_at.slice(0, 10), time: "" }
      : localFields(d.starts_at, d.timezone || timezone);
    const endLocal = d.all_day
      ? { date: d.ends_at.slice(0, 10), time: "" }
      : localFields(d.ends_at, d.timezone || timezone);
    fields.push({
      label: t("ayla.proposal.field.date"),
      value:
        startLocal.date === endLocal.date
          ? startLocal.date
          : `${startLocal.date} – ${endLocal.date}`,
    });
    fields.push({
      label: t("ayla.proposal.field.time"),
      value: d.all_day ? t("cal.allDay") : `${startLocal.time} – ${endLocal.time}`,
    });
    fields.push({
      label: t("ayla.proposal.field.category"),
      value: t(`cal.${d.category}` as keyof Dict),
    });
    fields.push({
      label: t("ayla.proposal.field.visibility"),
      value: d.visibility === "private" ? t("m2.private") : t("m2.family"),
    });
    if (d.location_text) {
      fields.push({ label: t("ayla.proposal.field.location"), value: d.location_text });
    }
    if (d.description) {
      fields.push({ label: t("ayla.proposal.field.notes"), value: d.description });
    }
  } else if (proposal.kind === "task") {
    const d = proposal.data;
    if (d.due_at) {
      const due = localFields(d.due_at, timezone);
      fields.push({ label: t("ayla.proposal.field.date"), value: due.date });
    }
    fields.push({
      label: t("ayla.proposal.field.visibility"),
      value: d.visibility === "private" ? t("m2.private") : t("m2.family"),
    });
    if (d.notes) {
      fields.push({ label: t("ayla.proposal.field.notes"), value: d.notes });
    }
  } else {
    const d = proposal.data;
    if (d.quantity) {
      fields.push({ label: t("ayla.proposal.field.quantity"), value: d.quantity });
    }
    if (d.category) {
      fields.push({ label: t("ayla.proposal.field.category"), value: d.category });
    }
    if (d.list_name) {
      fields.push({ label: t("ayla.proposal.field.list"), value: d.list_name });
    }
    if (d.note) {
      fields.push({ label: t("ayla.proposal.field.notes"), value: d.note });
    }
  }

  const title = proposal.kind === "grocery_item" ? proposal.data.name : proposal.data.title;

  return (
    <div className="rounded-3xl bg-white p-4 shadow-soft" data-testid="ayla-proposal-card">
      <div className="flex items-start gap-3">
        <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-mint text-forest">
          <Icon className="size-5" strokeWidth={1.8} aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold text-muted-foreground">{t(headerKey)}</p>
          <p className="text-[15px] font-bold text-ink">{title}</p>
        </div>
      </div>

      {fields.length > 0 && (
        <dl className="mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 border-t border-hairline pt-2.5 text-xs">
          {fields.map((f) => (
            <div key={`${f.label}-${f.value}`} className="contents">
              <dt className="font-semibold text-muted-foreground">{f.label}</dt>
              <dd className="min-w-0 break-words text-ink">{f.value}</dd>
            </div>
          ))}
        </dl>
      )}

      {hasError && (
        <p role="alert" className="mt-2.5 text-xs font-semibold text-destructive">
          {t("ayla.proposal.saveError")}
        </p>
      )}

      {proposal.status === "pending" ? (
        <div className="mt-3 grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="pressable min-h-11 rounded-full bg-surface text-sm font-bold text-ink disabled:opacity-50"
          >
            {t("ai.action.cancel")}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onConfirm}
            className="pressable min-h-11 rounded-full bg-forest text-sm font-bold text-white disabled:opacity-50"
          >
            {busy ? t("ayla.proposal.saving") : t("ai.action.confirm")}
          </button>
        </div>
      ) : proposal.status === "confirmed" ? (
        <div className="mt-3 flex items-center gap-2" role="status">
          <span className="pop-in inline-flex size-7 items-center justify-center rounded-full bg-accent text-white">
            <Check className="size-4" strokeWidth={3} aria-hidden />
          </span>
          <span className="text-sm font-semibold text-forest">{t("ayla.proposal.saved")}</span>
        </div>
      ) : (
        <p className="mt-3 text-sm text-muted-foreground" role="status">
          {t("ai.action.cancelled")}
        </p>
      )}
    </div>
  );
}

function AylaHistorySheet({
  open,
  onClose,
  messages,
  onNewChat,
  confirmClear,
  setConfirmClear,
  clearing,
  clearedBanner,
  onConfirmClear,
}: {
  open: boolean;
  onClose: () => void;
  messages: AylaMessageRow[];
  onNewChat: () => void;
  confirmClear: boolean;
  setConfirmClear: (v: boolean) => void;
  clearing: boolean;
  clearedBanner: boolean;
  onConfirmClear: () => void;
}) {
  const { t } = useT();
  const [query, setQuery] = useState("");

  const userTurns = useMemo(() => {
    const q = query.trim().toLowerCase();
    return messages
      .filter((m) => m.role === "user")
      .filter((m) => !q || m.text.toLowerCase().includes(q))
      .slice()
      .reverse();
  }, [messages, query]);

  return (
    <BottomSheet open={open} onClose={onClose} label={t("ai.history")} initial="full">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="truncate text-xl font-extrabold tracking-tight text-ink">
            {t("ai.history")}
          </h2>
          <p className="text-xs text-muted-foreground">{t("ayla.history.privateNote")}</p>
        </div>
        <button
          type="button"
          onClick={onNewChat}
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

      {clearedBanner && (
        <p className="mt-3 rounded-2xl bg-mint px-4 py-2 text-sm text-forest" role="status">
          {t("ayla.cleared")}
        </p>
      )}

      {messages.length > 0 && (
        <div className="mt-4 rounded-3xl bg-surface p-3">
          {!confirmClear ? (
            <button
              type="button"
              onClick={() => setConfirmClear(true)}
              className="pressable flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-white px-4 text-sm font-bold text-ink shadow-soft"
            >
              <Trash2 className="size-4" strokeWidth={1.8} aria-hidden />
              <span>{t("ayla.clearHistory")}</span>
            </button>
          ) : (
            <div className="space-y-2">
              <p className="text-center text-sm font-medium text-ink">
                {t("ayla.clearHistoryConfirm")}
              </p>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={clearing}
                  onClick={() => setConfirmClear(false)}
                  className="pressable min-h-11 rounded-full bg-white text-sm font-bold text-ink"
                >
                  {t("acct.cancel")}
                </button>
                <button
                  type="button"
                  disabled={clearing}
                  onClick={onConfirmClear}
                  className="pressable min-h-11 rounded-full bg-destructive text-sm font-bold text-white"
                >
                  {t("acct.confirm")}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      <div className="mt-4">
        {userTurns.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">
            {query.trim() ? t("ai.noResults") : t("ayla.history.empty")}
          </p>
        ) : (
          userTurns.map((m) => (
            <div key={m.id} className="border-b border-hairline py-3 last:border-0">
              <div className="truncate text-[15px] font-bold text-ink">{m.text}</div>
              <div className="text-xs text-muted-foreground">
                {new Date(m.created_at).toLocaleString()}
              </div>
            </div>
          ))
        )}
      </div>
    </BottomSheet>
  );
}
