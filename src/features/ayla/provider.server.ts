export interface AylaUsageMetadata {
  promptTokenCount?: number;
  candidatesTokenCount?: number;
  thoughtsTokenCount?: number;
  thinkingTokenCount?: number;
}

export interface AylaStreamChunk {
  text?: string;
  functionCalls?: Array<{ name?: string; args?: Record<string, unknown> }>;
  usageMetadata?: AylaUsageMetadata;
}

export type AylaTranscribeResult =
  string | { text: string; usageMetadata?: AylaUsageMetadata | null };

export interface AylaProvider {
  generateStream: (params: {
    model: string;
    systemInstruction: string;
    contents: Array<{ role: "user" | "model"; parts: Array<{ text: string }> }>;
    allowTools: boolean;
  }) => Promise<AsyncIterable<AylaStreamChunk>> | AsyncIterable<AylaStreamChunk>;
  transcribeAudio: (params: {
    model: string;
    mimeType: string;
    audioBase64: string;
    prompt: string;
  }) => Promise<AylaTranscribeResult>;
}
