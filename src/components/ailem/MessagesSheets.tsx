import { useEffect, useState } from "react";
import {
  Archive,
  Bell,
  BellOff,
  Calendar,
  Camera,
  CheckCheck,
  Copy,
  FileText,
  Flag,
  Heart,
  Image as ImageIcon,
  Info,
  Languages,
  Link2,
  LogOut,
  MapPin,
  Pencil,
  Pin,
  Reply,
  ShieldCheck,
  Smile,
  Sparkles,
  ThumbsUp,
  Trash2,
} from "lucide-react";
import { BottomSheet } from "@/components/ailem/BottomSheet";
import { Avatar, Button, SegmentedControl, Surface, Toggle } from "@/components/ailem/primitives";
import { useT } from "@/i18n";
import type { Dict } from "@/i18n/en";
import {
  CHAT_REACTION_KINDS,
  type ChatMessageItem,
  type ChatPreviewRole,
  type ChatReactionKind,
  type ChatThreadFlags,
} from "@/lib/messagesPreview";
import * as sample from "@/lib/sampleData";
import type { ChatMember, SampleChatThread } from "@/lib/sampleData";
import { cn } from "@/lib/utils";

export const REACTION_META: Record<ChatReactionKind, { icon: typeof Heart; labelKey: keyof Dict }> =
  {
    heart: { icon: Heart, labelKey: "mom.react.heart" },
    hug: { icon: Heart, labelKey: "mom.react.heart" },
    thank_you: { icon: Sparkles, labelKey: "mom.react.wow" },
    well_done: { icon: ThumbsUp, labelKey: "mom.react.thumbs" },
    celebrate: { icon: Sparkles, labelKey: "mom.react.wow" },
    boo: { icon: Smile, labelKey: "mom.react.laugh" },
    laugh: { icon: Smile, labelKey: "mom.react.laugh" },
    wow: { icon: Sparkles, labelKey: "mom.react.wow" },
    thumbs: { icon: ThumbsUp, labelKey: "mom.react.thumbs" },
  };

function memberName(member: ChatMember, t: (k: keyof Dict) => string): string {
  if (member.fixedName) return member.fixedName;
  if (member.nameKey) return t(member.nameKey);
  return member.id;
}

export function MessageActionSheet({
  message,
  isOwn,
  isGroup,
  role,
  onClose,
  onReact,
  onReply,
  onCopy,
  onTranslate,
  onEdit,
  onDelete,
  onInfo,
  onReport,
}: {
  message: ChatMessageItem | null;
  isOwn: boolean;
  isGroup: boolean;
  role: ChatPreviewRole;
  onClose: () => void;
  onReact: (kind: ChatReactionKind) => void;
  onReply: () => void;
  onCopy: () => void;
  onTranslate: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onInfo: () => void;
  onReport: () => void;
}) {
  const { t } = useT();
  const canEdit =
    Boolean(message) &&
    isOwn &&
    !message?.deleted &&
    (message?.kind === "text" || message?.kind === "long_text" || message?.kind === "reply");
  const canDelete = Boolean(message) && isOwn && !message?.deleted;

  return (
    <BottomSheet open={Boolean(message)} onClose={onClose} label={t("chat.msg.menu")}>
      {message && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-lg font-extrabold text-ink">{t("chat.msg.menu")}</h2>
            <span className="rounded-full bg-surface px-2.5 py-0.5 text-[11px] font-semibold text-muted-foreground">
              {t("sample.label")}
            </span>
          </div>

          <div
            aria-label={t("chat.msg.react")}
            className="grid grid-cols-4 gap-2 rounded-3xl bg-surface p-2"
          >
            {CHAT_REACTION_KINDS.map((kind) => {
              const meta = REACTION_META[kind];
              const Icon = meta.icon;
              const active = message.reactions.some((r) => r.kind === kind && r.reactedByMe);
              return (
                <button
                  key={kind}
                  type="button"
                  onClick={() => onReact(kind)}
                  className={cn(
                    "pressable flex min-h-11 flex-col items-center justify-center gap-1 rounded-2xl px-2 py-2 text-xs font-semibold",
                    active ? "bg-mint text-forest ring-1 ring-forest/20" : "bg-white text-ink",
                  )}
                >
                  <Icon className="size-4" strokeWidth={1.85} aria-hidden />
                  <span className="truncate max-w-full">{t(meta.labelKey)}</span>
                </button>
              );
            })}
          </div>

          <div className="overflow-hidden rounded-3xl bg-surface">
            <ActionRow icon={Reply} label={t("chat.msg.reply")} onClick={onReply} />
            <ActionRow icon={Copy} label={t("chat.msg.copy")} onClick={onCopy} />
            <ActionRow icon={Languages} label={t("chat.msg.translate")} onClick={onTranslate} />
            {canEdit && <ActionRow icon={Pencil} label={t("chat.msg.edit")} onClick={onEdit} />}
            {isGroup && <ActionRow icon={Info} label={t("chat.msg.info")} onClick={onInfo} />}
            {role === "child" && !isOwn && (
              <ActionRow icon={Flag} label={t("chat.msg.report")} onClick={onReport} />
            )}
            {canDelete && (
              <ActionRow icon={Trash2} label={t("chat.msg.delete")} onClick={onDelete} danger />
            )}
          </div>
        </div>
      )}
    </BottomSheet>
  );
}

function ActionRow({
  icon: Icon,
  label,
  onClick,
  danger,
}: {
  icon: typeof Reply;
  label: string;
  onClick: () => void;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "pressable flex min-h-12 w-full items-center gap-3 border-b border-hairline px-4 py-3 text-left text-[15px] font-semibold last:border-0",
        danger ? "text-danger" : "text-ink",
      )}
    >
      <Icon className="size-[18px] shrink-0" strokeWidth={1.85} aria-hidden />
      <span className="min-w-0 flex-1 truncate">{label}</span>
    </button>
  );
}

export function MessageEditSheet({
  message,
  onClose,
  onSave,
}: {
  message: ChatMessageItem | null;
  onClose: () => void;
  onSave: (messageId: string, nextText: string) => void;
}) {
  const { t } = useT();
  const [draft, setDraft] = useState("");

  useEffect(() => {
    setDraft(message?.text ?? "");
  }, [message]);

  return (
    <BottomSheet open={Boolean(message)} onClose={onClose} label={t("chat.editTitle")}>
      {message && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-xl font-extrabold text-ink">{t("chat.editTitle")}</h2>
            <span className="rounded-full bg-surface px-2.5 py-0.5 text-[11px] font-semibold text-muted-foreground">
              {t("design.preview")}
            </span>
          </div>
          <textarea
            rows={4}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            aria-label={t("chat.editTitle")}
            className="w-full rounded-3xl bg-surface p-4 text-[15px] text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-forest/30"
          />
          <div className="flex gap-2">
            <Button variant="soft" onClick={onClose} className="flex-1">
              {t("m2.cancel")}
            </Button>
            <Button
              disabled={!draft.trim()}
              onClick={() => onSave(message.id, draft)}
              className="flex-1"
            >
              {t("chat.editSave")}
            </Button>
          </div>
        </div>
      )}
    </BottomSheet>
  );
}

export function MessageDeleteSheet({
  message,
  onClose,
  onConfirm,
}: {
  message: ChatMessageItem | null;
  onClose: () => void;
  onConfirm: (messageId: string) => void;
}) {
  const { t } = useT();

  return (
    <BottomSheet open={Boolean(message)} onClose={onClose} label={t("chat.deleteTitle")}>
      {message && (
        <div className="space-y-4">
          <h2 className="text-xl font-extrabold text-ink">{t("chat.deleteTitle")}</h2>
          <p className="text-sm leading-relaxed text-muted-foreground">{t("chat.deleteBody")}</p>
          <div className="flex gap-2 pt-1">
            <Button variant="soft" onClick={onClose} className="flex-1">
              {t("m2.cancel")}
            </Button>
            <Button onClick={() => onConfirm(message.id)} className="flex-1 bg-danger text-white">
              {t("chat.deleteConfirm")}
            </Button>
          </div>
        </div>
      )}
    </BottomSheet>
  );
}

export function MessageInfoSheet({
  message,
  onClose,
}: {
  message: ChatMessageItem | null;
  onClose: () => void;
}) {
  const { t } = useT();

  return (
    <BottomSheet open={Boolean(message)} onClose={onClose} label={t("chat.infoTitle")}>
      {message && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-xl font-extrabold text-ink">{t("chat.infoTitle")}</h2>
            <span className="rounded-full bg-surface px-2.5 py-0.5 text-[11px] font-semibold text-muted-foreground">
              {t("sample.label")}
            </span>
          </div>
          <Surface>
            <p className="text-xs font-semibold uppercase tracking-[0.1em] text-muted-foreground">
              {t("chat.infoSeenBy")}
            </p>
            {message.seenByNames && message.seenByNames.length > 0 ? (
              <ul className="mt-2 space-y-2">
                {message.seenByNames.map((name) => (
                  <li
                    key={name}
                    className="flex items-center justify-between border-b border-hairline pb-2 text-sm font-semibold text-ink last:border-0 last:pb-0"
                  >
                    <span>{name}</span>
                    <span className="inline-flex items-center gap-1 text-xs font-medium text-forest">
                      <CheckCheck className="size-3.5" aria-hidden />
                      {t("chat.status.seen")}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-sm text-muted-foreground">{t("chat.infoNone")}</p>
            )}
          </Surface>
          <Button variant="soft" onClick={onClose} className="w-full">
            {t("sheet.close")}
          </Button>
        </div>
      )}
    </BottomSheet>
  );
}

export function AttachSheet({
  open,
  onClose,
  onPickPreview,
}: {
  open: boolean;
  onClose: () => void;
  onPickPreview: () => void;
}) {
  const { t } = useT();
  const options: { id: string; labelKey: keyof Dict; icon: typeof ImageIcon }[] = [
    { id: "photo", labelKey: "chat.attach.photo", icon: ImageIcon },
    { id: "camera", labelKey: "chat.attach.camera", icon: Camera },
    { id: "file", labelKey: "chat.attach.file", icon: FileText },
    { id: "location", labelKey: "chat.attach.location", icon: MapPin },
    { id: "event", labelKey: "chat.attach.event", icon: Calendar },
  ];

  return (
    <BottomSheet open={open} onClose={onClose} label={t("chat.attach.title")}>
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xl font-extrabold text-ink">{t("chat.attach.title")}</h2>
          <span className="rounded-full bg-surface px-2.5 py-0.5 text-[11px] font-semibold text-muted-foreground">
            {t("design.preview")}
          </span>
        </div>
        <p className="text-xs leading-relaxed text-muted-foreground">
          {t("chat.attach.noPermissions")}
        </p>
        <div className="space-y-2">
          {options.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={onPickPreview}
                className="pressable flex min-h-12 w-full items-center justify-between gap-3 rounded-3xl bg-surface px-4 py-2.5 text-left"
              >
                <span className="flex items-center gap-3">
                  <span className="inline-flex size-9 items-center justify-center rounded-full bg-mint text-forest">
                    <Icon className="size-4" strokeWidth={1.85} aria-hidden />
                  </span>
                  <span className="text-[15px] font-semibold text-ink">{t(item.labelKey)}</span>
                </span>
                <span className="rounded-full bg-white px-2.5 py-1 text-[11px] font-semibold text-muted-foreground shadow-soft">
                  {t("chat.attach.comingSoon")}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </BottomSheet>
  );
}

export function GroupInfoSheet({
  open,
  thread,
  flags,
  onClose,
  onToggleMute,
  onLeaveConfirmed,
}: {
  open: boolean;
  thread: SampleChatThread | null;
  flags: ChatThreadFlags | undefined;
  onClose: () => void;
  onToggleMute: () => void;
  onLeaveConfirmed: () => void;
}) {
  const { t } = useT();
  const [mediaTab, setMediaTab] = useState<"media" | "files" | "links">("media");
  const [confirmLeave, setConfirmLeave] = useState(false);

  useEffect(() => {
    if (!open) setConfirmLeave(false);
  }, [open]);

  if (!thread) return null;

  const title = thread.titleKey ? t(thread.titleKey) : (thread.fixedTitle ?? "");
  const members = thread.memberIds
    .map((id) => sample.chatMemberById(id))
    .filter((m): m is ChatMember => Boolean(m));

  const roleLabel = (memberId: string) => {
    const r = thread.memberRoles?.[memberId];
    if (r === "owner") return t("acct.role.owner");
    if (r === "child") return t("acct.role.child");
    if (r === "teen") return t("acct.role.teen");
    return t("acct.role.adult");
  };

  const tabItems =
    mediaTab === "media"
      ? sample.chatSharedMediaTabs.media
      : mediaTab === "files"
        ? sample.chatSharedMediaTabs.files
        : sample.chatSharedMediaTabs.links;

  return (
    <BottomSheet open={open} onClose={onClose} label={t("chat.groupInfo.title")}>
      <div className="space-y-5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xl font-extrabold text-ink">{t("chat.groupInfo.title")}</h2>
          <span className="rounded-full bg-surface px-2.5 py-0.5 text-[11px] font-semibold text-muted-foreground">
            {t("sample.label")}
          </span>
        </div>

        <Surface className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="truncate text-lg font-extrabold text-ink">{title}</p>
            <p className="text-xs font-medium text-muted-foreground">
              {t("chat.groupCount").replaceAll("{n}", String(members.length))}
            </p>
          </div>
          <div className="flex -space-x-2">
            {members.slice(0, 3).map((m) => (
              <Avatar key={m.id} initials={m.initials} tone={m.tone} size={36} />
            ))}
          </div>
        </Surface>

        <div className="flex min-h-14 items-center justify-between gap-3 rounded-3xl bg-surface px-4">
          <span className="text-[15px] font-semibold text-ink">{t("chat.groupInfo.mute")}</span>
          <Toggle
            checked={Boolean(flags?.muted)}
            onChange={onToggleMute}
            label={t("chat.groupInfo.mute")}
          />
        </div>

        <div>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
            {t("chat.groupInfo.members")}
          </h3>
          <div className="overflow-hidden rounded-3xl bg-surface px-4">
            {members.map((m) => (
              <div
                key={m.id}
                className="flex min-h-14 items-center justify-between gap-3 border-b border-hairline py-2.5 last:border-0"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <Avatar initials={m.initials} tone={m.tone} size={36} />
                  <span className="truncate text-[15px] font-semibold text-ink">
                    {memberName(m, t)}
                  </span>
                </div>
                <span className="rounded-full bg-white px-2.5 py-1 text-xs font-semibold text-muted-foreground shadow-soft">
                  {roleLabel(m.id)}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
              {t("chat.groupInfo.tabsHeading")}
            </h3>
            <span className="text-[11px] font-semibold text-muted-foreground">
              {t("sample.label")}
            </span>
          </div>
          <SegmentedControl
            value={mediaTab}
            onChange={setMediaTab}
            options={[
              { value: "media", label: t("chat.groupInfo.tabs.media") },
              { value: "files", label: t("chat.groupInfo.tabs.files") },
              { value: "links", label: t("chat.groupInfo.tabs.links") },
            ]}
          />
          <Surface className="space-y-2">
            {tabItems.map((item) => (
              <div
                key={item.id}
                className="flex items-center gap-3 border-b border-hairline pb-2 last:border-0 last:pb-0"
              >
                <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-white text-forest shadow-soft">
                  {mediaTab === "media" ? (
                    <ImageIcon className="size-4" aria-hidden />
                  ) : mediaTab === "files" ? (
                    <FileText className="size-4" aria-hidden />
                  ) : (
                    <Link2 className="size-4" aria-hidden />
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-bold text-ink">{t(item.titleKey)}</p>
                  <p className="truncate text-xs text-muted-foreground">{t(item.metaKey)}</p>
                </div>
              </div>
            ))}
          </Surface>
        </div>

        {!confirmLeave ? (
          <Button
            variant="soft"
            icon={LogOut}
            onClick={() => setConfirmLeave(true)}
            className="w-full bg-pastel-peach text-danger"
          >
            {t("chat.groupInfo.leave")}
          </Button>
        ) : (
          <Surface className="space-y-3 bg-pastel-peach/60">
            <p className="text-sm font-bold text-ink">{t("chat.groupInfo.leaveConfirmTitle")}</p>
            <p className="text-xs leading-relaxed text-muted-foreground">
              {t("chat.groupInfo.leaveConfirmBody")}
            </p>
            <div className="flex gap-2">
              <Button variant="soft" onClick={() => setConfirmLeave(false)} className="flex-1">
                {t("m2.cancel")}
              </Button>
              <Button onClick={onLeaveConfirmed} className="flex-1 bg-danger text-white">
                {t("chat.groupInfo.leaveConfirmBtn")}
              </Button>
            </div>
          </Surface>
        )}
      </div>
    </BottomSheet>
  );
}

export function TransparencySheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useT();

  return (
    <BottomSheet open={open} onClose={onClose} initial="full" label={t("chat.transparency.title")}>
      <div className="space-y-4">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex size-10 shrink-0 items-center justify-center rounded-full bg-mint text-forest">
              <ShieldCheck className="size-5" strokeWidth={1.85} aria-hidden />
            </span>
            <h2 className="text-xl font-extrabold leading-tight text-ink">
              {t("chat.transparency.title")}
            </h2>
          </div>
          <span className="shrink-0 rounded-full bg-surface px-2.5 py-0.5 text-[11px] font-semibold text-muted-foreground">
            {t("sample.label")}
          </span>
        </div>

        <div className="inline-flex rounded-full bg-pastel-blue/70 px-3 py-1 text-xs font-bold text-ink">
          {t("chat.transparency.draftBadge")}
        </div>

        <Surface className="space-y-3">
          <div>
            <h3 className="text-sm font-bold text-ink">{t("chat.transparency.groupTitle")}</h3>
            <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
              {t("chat.transparency.groupBody")}
            </p>
          </div>
          <div className="border-t border-hairline pt-3">
            <h3 className="text-sm font-bold text-ink">{t("chat.transparency.privateTitle")}</h3>
            <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
              {t("chat.transparency.privateBody")}
            </p>
          </div>
          <div className="border-t border-hairline pt-3">
            <h3 className="text-sm font-bold text-ink">{t("chat.transparency.guardianTitle")}</h3>
            <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
              {t("chat.transparency.guardianBody")}
            </p>
          </div>
        </Surface>

        <p className="text-xs leading-relaxed text-muted-foreground">
          {t("chat.transparency.honesty")}
        </p>

        <Button onClick={onClose} className="w-full">
          {t("chat.transparency.gotIt")}
        </Button>
      </div>
    </BottomSheet>
  );
}

export function NewChatSheet({
  open,
  onClose,
  onSelectChatId,
}: {
  open: boolean;
  onClose: () => void;
  onSelectChatId: (chatId: string) => void;
}) {
  const { t } = useT();
  const directThreads = sample.chatThreads.filter((th) => !th.isGroup);

  return (
    <BottomSheet open={open} onClose={onClose} label={t("chat.newChatTitle")}>
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xl font-extrabold text-ink">{t("chat.newChatTitle")}</h2>
          <span className="rounded-full bg-surface px-2.5 py-0.5 text-[11px] font-semibold text-muted-foreground">
            {t("design.preview")}
          </span>
        </div>
        <p className="text-sm text-muted-foreground">{t("chat.newChatSub")}</p>
        <div className="space-y-2">
          {directThreads.map((th) => {
            const targetId = th.memberIds[1] ?? th.memberIds[0] ?? "leyla";
            const member = sample.chatMemberById(targetId);
            const title = th.titleKey ? t(th.titleKey) : (th.fixedTitle ?? "");
            return (
              <button
                key={th.id}
                type="button"
                onClick={() => onSelectChatId(th.id)}
                className="pressable flex min-h-14 w-full items-center gap-3 rounded-3xl bg-surface px-4 py-2.5 text-left"
              >
                <Avatar
                  initials={member?.initials ?? title.slice(0, 1)}
                  tone={member?.tone ?? "mint"}
                  size={40}
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-bold text-ink">{title}</span>
                  {th.elderFriendly && (
                    <span className="block truncate text-xs text-muted-foreground">
                      {t("chat.elderHint")}
                    </span>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </BottomSheet>
  );
}

export function ThreadActionsSheet({
  thread,
  flags,
  onClose,
  onTogglePin,
  onToggleMute,
  onToggleArchive,
}: {
  thread: SampleChatThread | null;
  flags: ChatThreadFlags | undefined;
  onClose: () => void;
  onTogglePin: () => void;
  onToggleMute: () => void;
  onToggleArchive: () => void;
}) {
  const { t } = useT();
  const title = thread ? (thread.titleKey ? t(thread.titleKey) : (thread.fixedTitle ?? "")) : "";

  return (
    <BottomSheet open={Boolean(thread)} onClose={onClose} label={t("chat.act.actions")}>
      {thread && flags && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="truncate text-xl font-extrabold text-ink">{title}</h2>
            <span className="shrink-0 rounded-full bg-surface px-2.5 py-0.5 text-[11px] font-semibold text-muted-foreground">
              {t("design.preview")}
            </span>
          </div>
          <div className="overflow-hidden rounded-3xl bg-surface">
            <ActionRow
              icon={Pin}
              label={flags.pinned ? t("chat.act.unpin") : t("chat.act.pin")}
              onClick={onTogglePin}
            />
            <ActionRow
              icon={flags.muted ? Bell : BellOff}
              label={flags.muted ? t("chat.act.unmute") : t("chat.act.mute")}
              onClick={onToggleMute}
            />
            <ActionRow
              icon={Archive}
              label={flags.archived ? t("chat.act.unarchive") : t("chat.act.archive")}
              onClick={onToggleArchive}
            />
          </div>
        </div>
      )}
    </BottomSheet>
  );
}
