import { GoogleGenAI, ThinkingLevel, Type, type FunctionDeclaration } from "@google/genai";
import type { AylaProvider, AylaStreamChunk } from "./provider.server";

const proposeEventTool: FunctionDeclaration = {
  name: "propose_event",
  description:
    "Propose creating a new calendar event for the user to review and confirm. Does not write until the user taps Confirm.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      title: { type: Type.STRING, description: "Short clear event title (1-120 chars)." },
      date: { type: Type.STRING, description: "Local start date in YYYY-MM-DD format." },
      end_date: {
        type: Type.STRING,
        description: "Optional local end date in YYYY-MM-DD format (defaults to start date).",
      },
      start_time: {
        type: Type.STRING,
        description: "Optional 24h local start time HH:MM (omit if all_day is true).",
      },
      end_time: {
        type: Type.STRING,
        description: "Optional 24h local end time HH:MM (defaults to 1 hour after start_time).",
      },
      all_day: { type: Type.BOOLEAN, description: "True if it is an all-day event." },
      category: {
        type: Type.STRING,
        description: "One of: sport, school, family, health, home, celebration, work, other.",
      },
      visibility: {
        type: Type.STRING,
        description: "One of: family, private.",
      },
      location_text: { type: Type.STRING, description: "Optional short location label." },
      description: { type: Type.STRING, description: "Optional short event description." },
    },
    required: ["title", "date"],
  },
};

const proposeTaskTool: FunctionDeclaration = {
  name: "propose_task",
  description:
    "Propose creating a new task for the user to review and confirm. Does not write until the user taps Confirm.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      title: { type: Type.STRING, description: "Short clear task title (1-120 chars)." },
      notes: { type: Type.STRING, description: "Optional task notes." },
      due_date: { type: Type.STRING, description: "Optional local due date in YYYY-MM-DD format." },
      visibility: { type: Type.STRING, description: "One of: family, private." },
      assigned_member_id: {
        type: Type.STRING,
        description: "Optional member id from members list to assign this task to.",
      },
    },
    required: ["title"],
  },
};

const proposeGroceryTool: FunctionDeclaration = {
  name: "propose_grocery_item",
  description:
    "Propose adding a grocery item to a family grocery list for review and confirmation. Does not write until the user taps Confirm.",
  parameters: {
    type: Type.OBJECT,
    properties: {
      name: { type: Type.STRING, description: "Grocery item name (1-120 chars)." },
      quantity: { type: Type.STRING, description: "Optional quantity like '2 L' or '1 pack'." },
      note: { type: Type.STRING, description: "Optional short note." },
      category: { type: Type.STRING, description: "Optional aisle or item category." },
      list_id: {
        type: Type.STRING,
        description: "Optional active grocery list ID from context.",
      },
    },
    required: ["name"],
  },
};

export function geminiProvider(apiKey: string): AylaProvider {
  return {
    async generateStream(params) {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { "User-Agent": "aistudio-build" } },
      });

      const supportsThinkingLevel = /^gemini-[34]/i.test(params.model);
      const stream = await ai.models.generateContentStream({
        model: params.model,
        contents: params.contents,
        config: {
          systemInstruction: params.systemInstruction,
          ...(supportsThinkingLevel
            ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }
            : {}),
          ...(params.allowTools
            ? {
                tools: [
                  {
                    functionDeclarations: [proposeEventTool, proposeTaskTool, proposeGroceryTool],
                  },
                ],
              }
            : {}),
        },
      });

      return stream as unknown as AsyncIterable<AylaStreamChunk>;
    },
    async transcribeAudio(params) {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: { headers: { "User-Agent": "aistudio-build" } },
      });
      const response = await ai.models.generateContent({
        model: params.model,
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: params.mimeType,
                data: params.audioBase64,
              },
            },
            { text: params.prompt },
          ],
        },
      });
      return {
        text: response.text ?? "",
        ...(response.usageMetadata ? { usageMetadata: response.usageMetadata } : {}),
      };
    },
  };
}
