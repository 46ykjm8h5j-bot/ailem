import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider, LANGUAGE_STORAGE_KEY } from "@/i18n";
import { en } from "@/i18n/en";
import { az } from "@/i18n/az";
import { ru } from "@/i18n/ru";
import { tr } from "@/i18n/tr";
import type { AccountData } from "@/features/account/functions";
import { AYLA_VOICE_MAX_BYTES, AYLA_VOICE_MAX_SECONDS } from "@/features/ayla/config";
import type { AylaUserContext } from "@/features/ayla/context.server";
import {
  buildAylaSystemPrompt,
  detectDominantTextLang,
  detectYouthDistress,
} from "@/features/ayla/safety";
import {
  buildTranscriptionPrompt,
  cleanTranscriptOutput,
  createAylaTranscribeHandler,
} from "@/features/ayla/transcribeHandler.server";
import {
  classifyMicAccessError,
  formatTimerSeconds,
  pickSupportedAudioMimeType,
  transcribeAylaAudio,
} from "@/features/ayla/voice";

vi.mock("@/integrations/firebase/firebase", () => ({
  auth: {
    authStateReady: vi.fn(async () => {}),
    currentUser: {
      uid: "adult-uid",
      getIdToken: vi.fn(async () => "fake-firebase-token"),
    },
  },
}));

vi.mock("@/features/ayla/confirmAction", () => ({
  fetchAylaMessages: vi.fn(async () => []),
  saveAylaMessage: vi.fn(async () => {}),
  clearAylaHistory: vi.fn(async () => {}),
  confirmAylaProposal: vi.fn(async () => ({ ok: true, error: null })),
  setAylaProposalStatus: vi.fn(async () => {}),
}));

const sendAylaChatTurnMock = vi.fn(async (_params?: unknown) => ({ ok: true as const }));
vi.mock("@/features/ayla/chat", () => ({
  sendAylaChatTurn: (params: unknown) => sendAylaChatTurnMock(params),
}));

import { RealAiScreen } from "@/features/ayla/RealAiScreen";

function makeContext(overrides: Partial<AylaUserContext> = {}): AylaUserContext {
  return {
    uid: "adult-uid",
    familyId: "fam-1",
    memberId: "adult-member",
    role: "adult",
    displayName: "Leyla",
    language: "az",
    timezone: "Asia/Baku",
    todayIso: "2026-12-12",
    members: [{ member_id: "adult-member", display_name: "Leyla", role: "adult" }],
    events: [],
    tasks: [],
    groceryLists: [],
    groceryItems: [],
    ...overrides,
  };
}

function makeAccount(role: "adult" | "child" | "teen" = "adult"): AccountData {
  return {
    profile: {
      id: "adult-uid",
      display_name: "Leyla",
      language: "en",
      birthday: null,
      timezone: "Asia/Baku",
      timezone_initialized: true,
      avatar_url: null,
      family_id: "fam-1",
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    },
    family: {
      id: "fam-1",
      name: "Malikov",
      created_by: "owner-uid",
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    },
    membership: {
      id: "adult-member",
      family_id: "fam-1",
      user_id: "adult-uid",
      display_name: "Leyla",
      role,
      status: "active",
      relationship: null,
      joined_at: "2026-01-01T00:00:00Z",
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    },
    preferences: {
      user_id: "adult-uid",
      quiet_hours_start: "22:00",
      quiet_hours_end: "08:00",
      notification_settings: {
        family: true,
        reminders: true,
      },
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    },
    members: [],
    invitations: [],
    guardians: [],
  };
}

function renderRealAiScreen(account = makeAccount()) {
  window.localStorage.setItem(LANGUAGE_STORAGE_KEY, "en");
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <I18nProvider>
        <div className="h-[800px]">
          <RealAiScreen account={account} />
        </div>
      </I18nProvider>
    </QueryClientProvider>,
  );
}

describe("Ayla Voice Input", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
    sendAylaChatTurnMock.mockClear();
  });

  it("1. Server transcription prompt enforces verbatim mixed-language transcription (AZ, RU, EN, TR)", () => {
    const prompt = buildTranscriptionPrompt();
    expect(prompt).toMatch(/Azerbaijani/i);
    expect(prompt).toMatch(/Russian/i);
    expect(prompt).toMatch(/English/i);
    expect(prompt).toMatch(/Turkish/i);
    expect(prompt).toMatch(/verbatim/i);
    expect(prompt).toMatch(/Do NOT translate/i);
    expect(prompt).toMatch(/do NOT answer/i);
    expect(prompt).toMatch(/do NOT summarise/i);
    expect(prompt).toMatch(/plain text only/i);
  });

  it("2. Server transcribes AZ-only, RU-only, EN-only, mixed sentence, and detects silent audio", async () => {
    const samples = [
      "Sabah saat beşdə tədbirimiz var",
      "Напомни мне завтра купить молоко",
      "Add football training to our family calendar",
      "Sabah saat 5-də football training var, напомни мне и add it to the calendar",
    ];

    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});

    for (const spoken of samples) {
      const consumeRateLimit = vi.fn(async () => ({ userCount: 1, familyCount: 1 }));
      const handler = createAylaTranscribeHandler({
        getApiKey: () => "secret-key",
        verifyToken: async () => ({ uid: "adult-uid", idToken: "tok" }),
        loadContext: async () => makeContext(),
        consumeRateLimit,
        transcribeAudio: async () => spoken,
      });

      const base64 = Buffer.from("fake-audio-bytes").toString("base64");
      const res = await handler(
        new Request("http://localhost/api/ayla/transcribe", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: "Bearer tok" },
          body: JSON.stringify({
            audioBase64: base64,
            mimeType: "audio/webm;codecs=opus",
            durationMs: 3200,
          }),
        }),
      );

      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ transcript: spoken, silent: false });
      expect(consumeRateLimit).toHaveBeenCalledTimes(1);
    }

    // Never logs audio or transcript text
    expect(logSpy).not.toHaveBeenCalled();
    expect(infoSpy).not.toHaveBeenCalled();

    expect(cleanTranscriptOutput("[SILENCE]")).toEqual({ transcript: "", silent: true });
    expect(cleanTranscriptOutput("   ")).toEqual({ transcript: "", silent: true });
  });

  it("3. Server rejects signed-out, outside-family, rate-limited, >60s, >5MB, and invalid MIME requests", async () => {
    const transcribeAudio = vi.fn(async () => "never called");
    const validBase64 = Buffer.from("ok-bytes").toString("base64");

    // 401 signed-out
    const unauthHandler = createAylaTranscribeHandler({
      getApiKey: () => "k",
      verifyToken: async () => {
        throw new Error("unauthorized");
      },
      transcribeAudio,
    });
    const r401 = await unauthHandler(
      new Request("http://localhost/api/ayla/transcribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          audioBase64: validBase64,
          mimeType: "audio/webm",
          durationMs: 1200,
        }),
      }),
    );
    expect(r401.status).toBe(401);

    // 403 outside-family
    const outsiderHandler = createAylaTranscribeHandler({
      getApiKey: () => "k",
      verifyToken: async () => ({ uid: "stranger", idToken: "tok" }),
      loadContext: async () => {
        throw new Error("forbidden");
      },
      transcribeAudio,
    });
    const r403 = await outsiderHandler(
      new Request("http://localhost/api/ayla/transcribe", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer tok" },
        body: JSON.stringify({
          audioBase64: validBase64,
          mimeType: "audio/webm",
          durationMs: 1200,
        }),
      }),
    );
    expect(r403.status).toBe(403);

    // 429 shared daily rate limit
    const rateLimitedHandler = createAylaTranscribeHandler({
      getApiKey: () => "k",
      verifyToken: async () => ({ uid: "adult-uid", idToken: "tok" }),
      loadContext: async () => makeContext(),
      consumeRateLimit: async () => {
        throw new Error("rate_limit");
      },
      transcribeAudio,
    });
    const r429 = await rateLimitedHandler(
      new Request("http://localhost/api/ayla/transcribe", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer tok" },
        body: JSON.stringify({ audioBase64: validBase64, mimeType: "audio/mp4", durationMs: 2500 }),
      }),
    );
    expect(r429.status).toBe(429);

    // 400 over 60 seconds
    const validAuthHandler = createAylaTranscribeHandler({
      getApiKey: () => "k",
      verifyToken: async () => ({ uid: "adult-uid", idToken: "tok" }),
      loadContext: async () => makeContext(),
      consumeRateLimit: async () => ({ userCount: 1, familyCount: 1 }),
      transcribeAudio,
    });
    const rTooLong = await validAuthHandler(
      new Request("http://localhost/api/ayla/transcribe", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer tok" },
        body: JSON.stringify({
          audioBase64: validBase64,
          mimeType: "audio/webm",
          durationMs: AYLA_VOICE_MAX_SECONDS * 1000 + 1,
        }),
      }),
    );
    expect(rTooLong.status).toBe(400);
    expect(await rTooLong.json()).toEqual({ code: "audio_too_long" });

    // 413 over 5 MB
    const oversized = Buffer.alloc(AYLA_VOICE_MAX_BYTES + 16, 1).toString("base64");
    const rTooLarge = await validAuthHandler(
      new Request("http://localhost/api/ayla/transcribe", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer tok" },
        body: JSON.stringify({
          audioBase64: oversized,
          mimeType: "audio/webm",
          durationMs: 4000,
        }),
      }),
    );
    expect(rTooLarge.status).toBe(413);
    expect(await rTooLarge.json()).toEqual({ code: "audio_too_large" });

    // 400 unsupported audio MIME
    const rBadMime = await validAuthHandler(
      new Request("http://localhost/api/ayla/transcribe", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer tok" },
        body: JSON.stringify({
          audioBase64: validBase64,
          mimeType: "text/plain",
          durationMs: 1000,
        }),
      }),
    );
    expect(rBadMime.status).toBe(400);
    expect(transcribeAudio).not.toHaveBeenCalled();
  });

  it("4. System prompt & youth safety follow the dominant spoken/written language", () => {
    const prompt = buildAylaSystemPrompt({
      language: "az",
      role: "child",
      displayName: "Ali",
      memberId: "m-child",
      todayIso: "2026-12-12",
      timezone: "Asia/Baku",
      youthDistressDetected: true,
    });
    expect(prompt).toMatch(/language the user mostly wrote or spoke/i);
    expect(prompt).toMatch(/reply in the main language they used/i);
    expect(prompt).toContain("CHILD & TEEN SAFETY RULES");
    expect(prompt).toContain("SAFETY TRIGGER ACTIVE");

    expect(detectDominantTextLang("Напомни мне завтра купить молоко", "az")).toBe("ru");
    expect(detectDominantTextLang("Please add milk to our grocery list", "az")).toBe("en");
    expect(detectDominantTextLang("Sabah saat 5-də görüş var", "en")).toBe("az");
    expect(detectDominantTextLang("Yarın takvimde neler var?", "en")).toBe("tr");
    expect(detectYouthDistress("Someone is bullying me", "teen")).toBe(true);
  });

  it("5. Voice helper handles Safari MIME fallback, error classification, timers, and size bounds", async () => {
    vi.stubGlobal("MediaRecorder", {
      isTypeSupported: (mime: string) => mime === "audio/mp4",
    });
    expect(pickSupportedAudioMimeType()).toBe("audio/mp4");
    vi.unstubAllGlobals();

    expect(formatTimerSeconds(0)).toBe("0:00");
    expect(formatTimerSeconds(59)).toBe("0:59");
    expect(formatTimerSeconds(60)).toBe("1:00");

    expect(
      classifyMicAccessError(Object.assign(new Error("Denied"), { name: "NotAllowedError" }), {
        inFrame: false,
        policyBlocked: false,
        permissionState: "prompt",
        elapsedMs: 1200,
      }),
    ).toBe("permission_denied");

    expect(
      classifyMicAccessError(Object.assign(new Error("Blocked"), { name: "NotAllowedError" }), {
        inFrame: false,
        policyBlocked: false,
        permissionState: "denied",
        elapsedMs: 50,
      }),
    ).toBe("permission_blocked");

    expect(
      classifyMicAccessError(
        Object.assign(new Error("Frame policy"), { name: "NotAllowedError" }),
        {
          inFrame: true,
          policyBlocked: false,
          permissionState: "prompt",
          elapsedMs: 40,
        },
      ),
    ).toBe("preview_blocked");

    expect(
      classifyMicAccessError(Object.assign(new Error("Missing"), { name: "NotFoundError" }), {
        inFrame: false,
        policyBlocked: false,
        permissionState: "unknown",
      }),
    ).toBe("no_microphone");

    const silentResult = await transcribeAylaAudio({
      blob: new Blob([], { type: "audio/webm" }),
      mimeType: "audio/webm",
      durationMs: 1500,
    });
    expect(silentResult).toEqual({ ok: false, code: "silent" });
  });

  it("6. All 4 translation files have identical keys including every ayla.mic.* entry", () => {
    const enKeys = Object.keys(en).sort();
    expect(Object.keys(az).sort()).toEqual(enKeys);
    expect(Object.keys(ru).sort()).toEqual(enKeys);
    expect(Object.keys(tr).sort()).toEqual(enKeys);
    expect(enKeys.some((k) => k === "ayla.mic.explainTitle")).toBe(true);
    expect(enKeys.some((k) => k === "ayla.mic.error.previewBlocked")).toBe(true);
  });

  describe("RealAiScreen composer voice flow", () => {
    let mockTracks: Array<{ stop: ReturnType<typeof vi.fn> }>;
    let getUserMediaMock: ReturnType<typeof vi.fn>;
    let lastStopSpy: ReturnType<typeof vi.fn> | null = null;

    beforeEach(() => {
      mockTracks = [{ stop: vi.fn() }];
      getUserMediaMock = vi.fn(async () => ({
        getTracks: () => mockTracks,
      }));
      Object.defineProperty(navigator, "mediaDevices", {
        configurable: true,
        value: { getUserMedia: getUserMediaMock },
      });

      lastStopSpy = null;
      class MockMediaRecorder {
        static isTypeSupported = (m: string) => m === "audio/webm;codecs=opus";
        state: "inactive" | "recording" = "inactive";
        mimeType = "audio/webm;codecs=opus";
        ondataavailable: ((e: { data: Blob }) => void) | null = null;
        onstop: (() => void) | null = null;
        onerror: (() => void) | null = null;
        start = vi.fn(() => {
          this.state = "recording";
        });
        stop = vi.fn(() => {
          this.state = "inactive";
          this.ondataavailable?.({
            data: new Blob(["recorded-audio-bytes"], { type: this.mimeType }),
          });
          this.onstop?.();
        });
        constructor() {
          lastStopSpy = this.stop;
        }
      }
      vi.stubGlobal("MediaRecorder", MockMediaRecorder);
    });

    it("7. Explains permission first, records -> Orb listening + timer + meter -> Stop -> editable transcript in composer, never auto-sent", async () => {
      const fetchMock = vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              transcript: "Sabah saat 5-də football training var, напомни мне",
              silent: false,
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          ),
      );
      vi.stubGlobal("fetch", fetchMock);

      const nowSpy = vi.spyOn(Date, "now");
      let fakeNow = 10000;
      nowSpy.mockImplementation(() => fakeNow);

      renderRealAiScreen();

      // Permission must NOT be requested before tapping mic
      const micBtn = await screen.findByRole("button", { name: "Voice input" });
      expect(getUserMediaMock).not.toHaveBeenCalled();

      // Tap mic -> explanation first, still no getUserMedia yet
      fireEvent.click(micBtn);
      expect(screen.getByTestId("voice-explain-card")).toBeInTheDocument();
      expect(getUserMediaMock).not.toHaveBeenCalled();

      // Allow microphone -> starts recording
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Allow microphone" }));
      });
      expect(getUserMediaMock).toHaveBeenCalledTimes(1);
      await waitFor(() => {
        expect(screen.getByTestId("voice-recording-bar")).toBeInTheDocument();
      });
      expect(document.querySelector('[data-orb="listening"]')).toBeInTheDocument();
      expect(screen.getByTestId("voice-level-meter")).toBeInTheDocument();
      expect(screen.getByText("0:00 / 1:00")).toBeInTheDocument();

      // Advance clock so duration > 300ms and stop recording
      fakeNow += 2200;
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Stop recording" }));
      });

      // Stream tracks stopped immediately
      expect(mockTracks[0]?.stop).toHaveBeenCalled();

      // Transcript placed in composer, editable, NEVER auto-sent
      const input = await waitFor(() => {
        const el = screen.getByLabelText("Ask Ayla anything") as HTMLInputElement;
        expect(el.value).toBe("Sabah saat 5-də football training var, напомни мне");
        return el;
      });
      expect(sendAylaChatTurnMock).not.toHaveBeenCalled();

      // User can edit transcript and then tap Send themselves
      fireEvent.change(input, {
        target: { value: "Sabah saat 5-də football training var, напомни мне и add it" },
      });
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Send" }));
      });
      expect(sendAylaChatTurnMock).toHaveBeenCalledWith(
        expect.objectContaining({
          message: "Sabah saat 5-də football training var, напомни мне и add it",
        }),
      );
      expect(lastStopSpy).not.toBeNull();
    });

    it("8. Cancel discards recording without calling server or altering composer", async () => {
      const fetchMock = vi.fn();
      vi.stubGlobal("fetch", fetchMock);

      renderRealAiScreen();
      fireEvent.click(await screen.findByRole("button", { name: "Voice input" }));
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Allow microphone" }));
      });
      await waitFor(() => expect(screen.getByTestId("voice-recording-bar")).toBeInTheDocument());

      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
      });

      expect(mockTracks[0]?.stop).toHaveBeenCalled();
      expect(fetchMock).not.toHaveBeenCalled();
      const input = screen.getByLabelText("Ask Ayla anything") as HTMLInputElement;
      expect(input.value).toBe("");
    });

    it("9. Auto-stops cleanly at 60 seconds", async () => {
      const fetchMock = vi.fn(
        async () =>
          new Response(JSON.stringify({ transcript: "Full minute note", silent: false }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          }),
      );
      vi.stubGlobal("fetch", fetchMock);

      renderRealAiScreen();
      const micBtn = await screen.findByRole("button", { name: "Voice input" });
      vi.useFakeTimers();
      fireEvent.click(micBtn);

      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Allow microphone" }));
        await Promise.resolve();
      });

      expect(screen.getByTestId("voice-recording-bar")).toBeInTheDocument();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(60_500);
      });
      vi.useRealTimers();

      expect(lastStopSpy).toHaveBeenCalled();
      await waitFor(() => {
        expect(fetchMock).toHaveBeenCalledTimes(1);
      });
      await waitFor(() => {
        const input = screen.getByLabelText("Ask Ayla anything") as HTMLInputElement;
        expect(input.value).toBe("Full minute note");
      });
    });

    it("10. Shows clear localized errors and Retry on permission denied and silent audio", async () => {
      getUserMediaMock.mockRejectedValueOnce(
        Object.assign(new Error("User denied"), { name: "NotAllowedError" }),
      );

      renderRealAiScreen();
      fireEvent.click(await screen.findByRole("button", { name: "Voice input" }));
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Allow microphone" }));
      });

      await waitFor(() => {
        expect(screen.getByTestId("voice-error-banner")).toHaveTextContent(/declined/i);
      });
      expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();

      // Now Retry -> succeeds recording, server reports silent -> shows silent error banner
      vi.stubGlobal(
        "fetch",
        vi.fn(
          async () =>
            new Response(JSON.stringify({ transcript: "", silent: true }), {
              status: 200,
              headers: { "Content-Type": "application/json" },
            }),
        ),
      );
      const nowSpy = vi.spyOn(Date, "now");
      let fakeNow = 20000;
      nowSpy.mockImplementation(() => fakeNow);

      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Retry" }));
      });
      await waitFor(() => expect(screen.getByTestId("voice-recording-bar")).toBeInTheDocument());
      fakeNow += 1500;
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Stop recording" }));
      });
      await waitFor(() => {
        expect(screen.getByTestId("voice-error-banner")).toHaveTextContent(
          /did not hear anything/i,
        );
      });
    });
  });
});
