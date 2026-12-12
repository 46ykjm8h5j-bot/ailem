import type { ChatReactionKind } from "@/lib/messagesPreview";

export const STICKER_REACTIONS: { kind: ChatReactionKind; label: string }[] = [
  { kind: "heart", label: "Heart" },
  { kind: "hug", label: "Hug" },
  { kind: "thank_you", label: "Thank you" },
  { kind: "well_done", label: "Well done" },
  { kind: "celebrate", label: "Celebrate" },
  { kind: "boo", label: "Boo" },
];
