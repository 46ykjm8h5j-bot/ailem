import type { AylaProvider, AylaStreamChunk } from "./provider.server";

// Fixture translator only. There is no transport, key, environment switch
// or import from the running application. Tool output still requires review.
export function mockOpenAIProvider(fixture: {
  output_text: string;
  calls?: { name: string; arguments: string }[];
  usage?: { input_tokens: number; output_tokens: number };
  transcript?: string;
}): AylaProvider {
  return {
    async *generateStream({ allowTools }) {
      const chunk: AylaStreamChunk = { text: fixture.output_text };
      if (allowTools && fixture.calls) {
        chunk.functionCalls = fixture.calls.map((call) => {
          const args = JSON.parse(call.arguments);
          if (!args || Array.isArray(args) || typeof args !== "object") throw Error("invalid_tool");
          return { name: call.name, args };
        });
      }
      if (fixture.usage)
        chunk.usageMetadata = {
          promptTokenCount: fixture.usage.input_tokens,
          candidatesTokenCount: fixture.usage.output_tokens,
        };
      yield chunk;
    },
    async transcribeAudio() {
      return fixture.transcript ?? "";
    },
  };
}
