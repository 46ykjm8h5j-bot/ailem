export const MOMENT_DURATION_MS = 5000;
export const MOMENT_CAPTION_MAX = 120;

export type MomentAudience = "family" | "adults" | "selected";
export type MomentReactionKind = "heart" | "laugh" | "wow" | "thumbs";
export type MomentGradient = "meadow" | "sunrise" | "breeze" | "orchard" | "twilight";
export type MomentIllustration =
  "teaTable" | "gardenPot" | "parkWalk" | "studyDesk" | "footballField";

export type MomentItemLike = {
  id: string;
};

export type MomentGroupLike = {
  personId: string;
  items: readonly MomentItemLike[];
};

export type MomentCursor = {
  personIndex: number;
  itemIndex: number;
};

/**
 * Advances one item inside the active person's story, or moves to the first
 * item of the next person with items. Returns `null` at the very end so the
 * caller can close the viewer.
 */
export function nextMomentPosition(
  groups: readonly MomentGroupLike[],
  personIndex: number,
  itemIndex: number,
): MomentCursor | null {
  const current = groups[personIndex];
  if (!current) return null;
  if (itemIndex + 1 < current.items.length) {
    return { personIndex, itemIndex: itemIndex + 1 };
  }
  for (let p = personIndex + 1; p < groups.length; p++) {
    if ((groups[p]?.items.length ?? 0) > 0) {
      return { personIndex: p, itemIndex: 0 };
    }
  }
  return null;
}

/**
 * Steps back one item inside the active person's story, or jumps to the last
 * item of the previous person. Clamps at the first item of the first person.
 */
export function prevMomentPosition(
  groups: readonly MomentGroupLike[],
  personIndex: number,
  itemIndex: number,
): MomentCursor {
  if (itemIndex > 0) {
    return { personIndex, itemIndex: itemIndex - 1 };
  }
  for (let p = personIndex - 1; p >= 0; p--) {
    const len = groups[p]?.items.length ?? 0;
    if (len > 0) {
      return { personIndex: p, itemIndex: len - 1 };
    }
  }
  return { personIndex: 0, itemIndex: 0 };
}

export function nextPersonPosition(
  groups: readonly MomentGroupLike[],
  personIndex: number,
): MomentCursor | null {
  for (let p = personIndex + 1; p < groups.length; p++) {
    if ((groups[p]?.items.length ?? 0) > 0) {
      return { personIndex: p, itemIndex: 0 };
    }
  }
  return null;
}

export function prevPersonPosition(
  groups: readonly MomentGroupLike[],
  personIndex: number,
): MomentCursor {
  for (let p = personIndex - 1; p >= 0; p--) {
    if ((groups[p]?.items.length ?? 0) > 0) {
      return { personIndex: p, itemIndex: 0 };
    }
  }
  return { personIndex: 0, itemIndex: 0 };
}

export function hasUnseenMoments(group: MomentGroupLike, seenIds: ReadonlySet<string>): boolean {
  if (group.items.length === 0) return false;
  return group.items.some((item) => !seenIds.has(item.id));
}

export type AvatarRingState = "new" | "seen" | "none";

export function avatarRingState(
  group: MomentGroupLike | undefined,
  seenIds: ReadonlySet<string>,
): AvatarRingState {
  if (!group || group.items.length === 0) return "none";
  return hasUnseenMoments(group, seenIds) ? "new" : "seen";
}

export function clampMomentCaption(input: string, max = MOMENT_CAPTION_MAX): string {
  const chars = Array.from(input);
  return chars.length <= max ? input : chars.slice(0, max).join("");
}

export function toggleSelectedPerson(selectedIds: readonly string[], personId: string): string[] {
  return selectedIds.includes(personId)
    ? selectedIds.filter((id) => id !== personId)
    : [...selectedIds, personId];
}
