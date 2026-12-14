import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { AylaBoundary } from "@/features/ayla/AylaBoundary";
import { createAylaChatHandler, type AylaChatDeps } from "@/features/ayla/chatHandler.server";
import { mockOpenAIProvider } from "@/features/ayla/openai.mock.server";
import { formatAylaUsageLog, routeChat } from "@/features/ayla/routing.server";
import { verifyAndConsumeAylaRateLimit } from "@/features/ayla/context.server";
import { fetchAylaYouthEnabled } from "@/features/ayla/chat";
vi.mock("@/integrations/firebase/firebase", () => ({ auth: {} }));
const mixed = "Sabah görüş — напомни мне, please, yarın okuldan sonra.";
const request = (body: unknown) =>
  new Request("http://localhost/api/ayla/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
const mockDeps = (): AylaChatDeps => ({
  getApiKey: () => "fixture",
  verifyToken: async () => ({ uid: "u", idToken: "local" }),
  loadContext: async () => ({
    uid: "u",
    memberId: "m",
    familyId: "f",
    role: "adult",
    timezone: "Asia/Baku",
    language: "az",
    todayIso: "2026-12-14",
    displayName: "Sample",
    events: [],
    members: [],
    tasks: [],
    groceryItems: [],
    groceryLists: [],
  }),
  consumeRateLimit: vi.fn(async () => ({ userCount: 1, familyCount: 1 })),
  generateStream: mockOpenAIProvider({ output_text: mixed }).generateStream,
  logUsage: vi.fn(),
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
it("accepts the same 2,000 character mixed-language user turn in both positions, and longer saved replies", async () => {
  const message = mixed.padEnd(2000, "ə");
  const deps = mockDeps();
  const generate = vi.fn(deps.generateStream!);
  const handler = createAylaChatHandler({ ...deps, generateStream: generate });
  const res = await handler(
    request({
      message,
      history: [
        { role: "user", text: message },
        { role: "assistant", text: "Я".repeat(12000) },
      ],
    }),
  );
  expect(res.status).toBe(200);
  expect(await res.text()).toContain(mixed);
  expect(generate.mock.calls[0]![0].contents.slice(-3).map((x) => x.parts[0]?.text)).toEqual([
    message,
    "Я".repeat(12000),
    message,
  ]);
  for (const body of [
    { message: message + "x" },
    { message, history: [{ role: "user", text: message + "x" }] },
    { message, history: [{ role: "assistant", text: "Ж".repeat(12001) }] },
  ])
    expect((await handler(request(body))).status).toBe(400);
  expect(generate).toHaveBeenCalledTimes(1);
});
it("routes by server configuration alone and keeps mixed-script content intact", async () => {
  vi.stubEnv("AYLA_SIMPLE_MODEL", "gemini-fast");
  vi.stubEnv("AYLA_COMPLEX_MODEL", "models/gemini-complex");
  expect(routeChat(mixed, "base").model).toBe("gemini-fast");
  for (const s of [
    "Compare plans",
    "Həftəmi planlaşdır",
    "Сравни варианты",
    "Haftamı planla",
    "a".repeat(481),
  ])
    expect(routeChat(s, "base").model).toBe("gemini-complex");
  vi.stubEnv("AYLA_COMPLEX_MODEL", "https://invalid.test");
  expect(routeChat("Compare", "base").model).toBe("base");
  const deps = mockDeps(),
    gen = vi.fn(deps.generateStream!);
  await (
    await createAylaChatHandler({ ...deps, generateStream: gen })(
      request({ message: mixed, provider: "openai", model: "arbitrary" }),
    )
  ).text();
  const sent = gen.mock.calls[0]![0];
  expect(sent.model).toBe("gemini-fast");
  expect(sent.contents.at(-1)?.parts[0]?.text).toBe(mixed);
  expect(sent).not.toHaveProperty("apiKey");
});
it("translates mock tool calls into review-only proposals with no transport", async () => {
  const fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  const mock = mockOpenAIProvider({
    output_text: "",
    transcript: mixed,
    calls: [
      { name: "propose_grocery_item", arguments: JSON.stringify({ name: "Süd", quantity: "2 L" }) },
    ],
  });
  const res = await createAylaChatHandler({ ...mockDeps(), generateStream: mock.generateStream })(
    request({ message: "Süd al" }),
  );
  const output = await res.text();
  expect(output).toContain("event: proposal");
  expect(output).toContain('"status":"pending"');
  expect(output).toContain("Süd");
  expect(output).toContain("event: done");
  expect(
    await mock.transcribeAudio({
      model: "mock",
      audioBase64: "",
      mimeType: "audio/webm",
      prompt: "",
    }),
  ).toBe(mixed);
  expect(fetchMock).not.toHaveBeenCalled();
});
it("prices only reported numeric usage with explicit model rates, and isolates telemetry failures", async () => {
  const model = "gemini-fixture";
  const usage = {
    model,
    role: "adult" as const,
    usageMetadata: { promptTokenCount: 1000, candidatesTokenCount: 200, thoughtsTokenCount: 50 },
  };
  vi.stubEnv("AYLA_PRICES_USD_PER_MILLION", JSON.stringify({ [model]: { input: 2, output: 8 } }));
  expect(JSON.parse(formatAylaUsageLog(usage)).estimated_usd).toBe(0.004);
  expect(JSON.parse(formatAylaUsageLog({ ...usage, model: "unknown" })).estimated_usd).toBeNull();
  vi.stubEnv("AYLA_PRICES_USD_PER_MILLION", "invalid");
  expect(JSON.parse(formatAylaUsageLog(usage)).estimated_usd).toBeNull();
  const res = await createAylaChatHandler({
    ...mockDeps(),
    logUsage: () => {
      throw Error("logger down");
    },
  })(request({ message: "hi" }));
  expect(await res.text()).toContain(mixed);
});
it("keeps private upstream errors out of the stream and logs", async () => {
  const spy = vi.spyOn(console, "error").mockImplementation(() => {});
  const log = vi.fn();
  const res = await createAylaChatHandler({
    ...mockDeps(),
    generateStream: async () => {
      throw Error(mixed);
    },
    logUsage: log,
  })(request({ message: mixed }));
  const body = await res.text();
  expect(body).toContain("server_error");
  expect(body).toContain("event: done");
  expect(body + JSON.stringify(log.mock.calls) + JSON.stringify(spy.mock.calls)).not.toContain(
    mixed,
  );
});
it("defaults youth access off on config errors and rejects invalid or paused quota configuration before network use", async () => {
  vi.stubEnv("AYLA_YOUTH_ENABLED", undefined);
  const fetchMock = vi.fn().mockRejectedValue(new Error("offline"));
  vi.stubGlobal("fetch", fetchMock);
  expect(await fetchAylaYouthEnabled()).toBe(false);
  const deps = mockDeps();
  const youth = createAylaChatHandler({
    ...deps,
    loadContext: async (p) => ({ ...(await deps.loadContext!(p)), role: "teen" }),
  });
  expect((await youth(request({ message: mixed }))).status).toBe(403);
  expect(deps.consumeRateLimit).not.toHaveBeenCalled();
  const run = () =>
    verifyAndConsumeAylaRateLimit({ uid: "u", familyId: "f", idToken: "mock", date: "2026-12-14" });
  vi.stubEnv("AYLA_USER_MONTHLY_LIMIT", "0");
  await expect(run()).rejects.toThrow("rate_limit");
  vi.stubEnv("AYLA_USER_MONTHLY_LIMIT", "bad");
  await expect(run()).rejects.toThrow("invalid_quota");
  expect(fetchMock).toHaveBeenCalledTimes(1);
});
it("contains a rendering exception inside Ayla and leaves sibling controls usable", () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const click = vi.fn();
  function Broken(): never {
    throw new Error("panel unavailable");
  }
  render(
    <>
      <button onClick={click}>Calendar</button>
      <AylaBoundary message="Ayla unavailable" retry="Retry">
        <Broken />
      </AylaBoundary>
    </>,
  );
  expect(screen.getByRole("alert")).toHaveTextContent("Ayla unavailable");
  fireEvent.click(screen.getByText("Calendar"));
  expect(click).toHaveBeenCalledOnce();
});
