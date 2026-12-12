import { createFileRoute } from "@tanstack/react-router";
import {
  Heart,
  Lightbulb,
  MapPin,
  MessageCircle,
  CalendarDays,
  Settings,
  Building2,
  Layers,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import {
  Avatar,
  AvatarPin,
  Button,
  Checkbox,
  Chip,
  IconButton,
  ListRow,
  SegmentedControl,
  Skeleton,
  Surface,
  Toggle,
} from "@/components/ailem/primitives";
import { Composer, MessageBubble } from "@/components/ailem/chat";
import { Orb, OrbDisconnected } from "@/components/ailem/Orb";
import { BottomSheet } from "@/components/ailem/BottomSheet";
import { Onboarding } from "@/components/ailem/Onboarding";
import { languageNames, languages, useT, type Lang } from "@/i18n";

export const Route = createFileRoute("/design")({
  head: () => ({
    meta: [
      { title: "AILEM — Design preview" },
      { name: "description", content: "AILEM design system: every component in every state." },
      { property: "og:title", content: "AILEM — Design preview" },
      {
        property: "og:description",
        content: "AILEM design system: every component in every state.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: DesignPage,
});

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="py-6">
      <h2 className="mb-4 text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
        {title}
      </h2>
      {children}
    </section>
  );
}

function Labeled({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-2">
      {children}
      <span className="text-[11px] text-muted-foreground">{label}</span>
    </div>
  );
}

const swatches = [
  "bg-top",
  "bg-mid",
  "bg-bottom",
  "surface",
  "surface-strong",
  "mint-btn",
  "accent",
  "forest",
  "text",
  "muted",
  "orb-core",
  "orb-edge",
  "pastel-blue",
  "pastel-lavender",
  "pastel-peach",
];

function DesignPage() {
  const { t, lang, setLang } = useT();
  const [tog, setTog] = useState(true);
  const [chk, setChk] = useState(false);
  const [seg, setSeg] = useState<"my" | "family">("my");
  const [sheet, setSheet] = useState(false);
  const [onboarding, setOnboarding] = useState(false);
  const segOpts = [
    { value: "my" as const, label: t("seg.myDay") },
    { value: "family" as const, label: t("seg.ourFamily") },
  ];

  return (
    <div className="atmosphere min-h-screen">
      <div className="mx-auto max-w-lg px-5 pb-24 pt-6">
        <header className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span
              className="size-7 rounded-full border-[5px] border-forest border-r-transparent"
              aria-hidden
            />
            <span className="text-lg font-extrabold tracking-tight">AILEM</span>
          </div>
          <span className="rounded-full bg-pastel-peach px-3 py-1 text-xs font-semibold text-ink">
            {t("design.preview")}
          </span>
        </header>

        <h1 className="mt-8 text-3xl font-extrabold tracking-tight">{t("design.title")}</h1>
        <p className="mt-2 text-[15px] text-muted-foreground">{t("design.subtitle")}</p>

        <div className="mt-5 flex flex-wrap gap-2" aria-label={t("design.language")}>
          {(Object.keys(languages) as Lang[]).map((l) => (
            <Button
              key={l}
              variant={l === lang ? "primary" : "soft"}
              onClick={() => setLang(l)}
              className="min-h-10 px-4 text-sm"
            >
              {languageNames[l]}
            </Button>
          ))}
        </div>
        <p className="mt-3 text-sm text-muted-foreground">
          {t("design.fontCheck")}: ə ğ ı ş ç ö ü İ Ə · Привет, семья · Ağaç
        </p>

        <Section title={t("design.preview")}>
          <Button onClick={() => setOnboarding(true)}>{t("ob.open")}</Button>
        </Section>
        {onboarding && (
          <Onboarding
            className="fixed inset-0"
            onClose={() => setOnboarding(false)}
            onFinish={() => setOnboarding(false)}
          />
        )}

        <Section title={t("section.colors")}>
          <div className="grid grid-cols-5 gap-3">
            {swatches.map((s) => (
              <div key={s} className="flex flex-col items-center gap-1">
                <span
                  className="size-11 rounded-full ring-1 ring-hairline"
                  style={{ background: `var(--${s})` }}
                />
                <span className="text-center text-[10px] text-muted-foreground">{s}</span>
              </div>
            ))}
          </div>
        </Section>

        <Section title={t("section.buttons")}>
          <div className="grid grid-cols-2 gap-5 sm:grid-cols-4">
            <Labeled label={t("state.default")}>
              <Button>{t("btn.primary")}</Button>
            </Labeled>
            <Labeled label={t("state.pressed")}>
              <Button forceState="pressed">{t("btn.primary")}</Button>
            </Labeled>
            <Labeled label={t("state.disabled")}>
              <Button disabled>{t("btn.primary")}</Button>
            </Labeled>
            <Labeled label={t("state.focus")}>
              <Button forceState="focus">{t("btn.primary")}</Button>
            </Labeled>
            <Labeled label={t("state.default")}>
              <Button variant="soft" icon={Building2}>
                {t("btn.soft")}
              </Button>
            </Labeled>
            <Labeled label={t("state.pressed")}>
              <Button variant="soft" icon={Building2} forceState="pressed">
                {t("btn.soft")}
              </Button>
            </Labeled>
            <Labeled label={t("state.disabled")}>
              <Button variant="soft" icon={Building2} disabled>
                {t("btn.soft")}
              </Button>
            </Labeled>
            <Labeled label={t("state.focus")}>
              <Button variant="soft" icon={Building2} forceState="focus">
                {t("btn.soft")}
              </Button>
            </Labeled>
            <Labeled label={t("state.default")}>
              <IconButton icon={Settings} label={t("btn.icon")} />
            </Labeled>
            <Labeled label={t("state.pressed")}>
              <IconButton icon={Settings} label={t("btn.icon")} forceState="pressed" />
            </Labeled>
            <Labeled label={t("state.disabled")}>
              <IconButton icon={Settings} label={t("btn.icon")} disabled />
            </Labeled>
            <Labeled label={t("state.focus")}>
              <IconButton icon={Settings} label={t("btn.icon")} forceState="focus" />
            </Labeled>
          </div>
        </Section>

        <Section title={t("section.chips")}>
          <div className="flex flex-wrap gap-4">
            <Labeled label={t("state.default")}>
              <Chip icon={Lightbulb}>{t("chip.ideas")}</Chip>
            </Labeled>
            <Labeled label={t("state.pressed")}>
              <Chip icon={CalendarDays} forceState="pressed">
                {t("chip.plan")}
              </Chip>
            </Labeled>
            <Labeled label={t("state.disabled")}>
              <Chip icon={MessageCircle} disabled>
                {t("chip.ask")}
              </Chip>
            </Labeled>
            <Labeled label={t("state.focus")}>
              <Chip icon={MessageCircle} forceState="focus">
                {t("chip.ask")}
              </Chip>
            </Labeled>
          </div>
        </Section>

        <Section title={t("section.surface")}>
          <Surface>
            <div className="font-bold">{t("surface.title")}</div>
            <p className="mt-1 text-sm text-muted-foreground">{t("surface.body")}</p>
          </Surface>
        </Section>

        <Section title={t("section.avatars")}>
          <div className="flex flex-wrap items-end gap-6">
            <Avatar initials="A" />
            <Avatar initials="R" tone="blue" badge="92%" />
            <Avatar initials="L" tone="peach" size={44} />
            <AvatarPin initials="M" />
            <AvatarPin initials="N" tone="lavender" />
          </div>
        </Section>

        <Section title={t("section.listRow")}>
          <ListRow
            avatar={<Avatar initials="A" />}
            name={t("sample.member1")}
            status={t("sample.status")}
            trailing={
              <IconButton
                icon={Heart}
                label={t("sample.like")}
                className="bg-transparent shadow-none"
              />
            }
          />
          <ListRow
            avatar={<Avatar initials="R" tone="blue" />}
            name={t("sample.member2")}
            status={t("sample.status")}
            trailing={
              <IconButton
                icon={MapPin}
                label={t("sample.like")}
                className="bg-transparent shadow-none"
              />
            }
          />
        </Section>

        <Section title={t("section.controls")}>
          <div className="flex flex-col gap-5">
            <div className="flex flex-wrap items-center gap-6">
              <Labeled label={t("toggle.label")}>
                <Toggle checked={tog} onChange={setTog} label={t("toggle.label")} />
              </Labeled>
              <Labeled label={t("state.on")}>
                <Toggle checked label={t("state.on")} />
              </Labeled>
              <Labeled label={t("state.off")}>
                <Toggle checked={false} label={t("state.off")} />
              </Labeled>
              <Labeled label={t("state.disabled")}>
                <Toggle checked disabled label={t("state.disabled")} />
              </Labeled>
            </div>
            <div className="flex flex-wrap gap-x-6">
              <Checkbox checked={chk} onChange={setChk} label={t("checkbox.label")} />
              <Checkbox checked label={t("state.checked")} />
              <Checkbox checked={false} label={t("state.unchecked")} />
              <Checkbox checked disabled label={t("state.disabled")} />
            </div>
            <SegmentedControl options={segOpts} value={seg} onChange={setSeg} />
            <SegmentedControl options={segOpts} value="family" disabled />
          </div>
        </Section>

        <Section title={t("section.skeleton")}>
          <div className="flex items-center gap-4">
            <Skeleton className="size-14 rounded-full" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-4 w-2/3" />
              <Skeleton className="h-3 w-1/2" />
            </div>
          </div>
        </Section>

        <Section title={t("section.orb")}>
          <div className="grid grid-cols-2 gap-6">
            <Labeled label={t("orb.idle")}>
              <Orb state="idle" size={120} />
            </Labeled>
            <Labeled label={t("orb.listening")}>
              <Orb state="listening" size={120} />
            </Labeled>
            <Labeled label={t("orb.thinking")}>
              <Orb state="thinking" size={120} />
            </Labeled>
            <Labeled label={t("orb.disconnected")}>
              <OrbDisconnected size={120} label={t("orb.disconnectedNote")} />
            </Labeled>
          </div>
        </Section>

        <Section title={t("section.messages")}>
          <div className="space-y-4">
            <MessageBubble role="user">{t("msg.user")}</MessageBubble>
            <MessageBubble role="assistant">{t("msg.assistant")}</MessageBubble>
          </div>
        </Section>

        <Section title={t("section.composer")}>
          <div className="space-y-4">
            <Composer
              placeholder={t("composer.placeholder")}
              micLabel={t("composer.mic")}
              sendLabel={t("composer.send")}
            />
            <Composer
              placeholder={t("composer.placeholder")}
              micLabel={t("composer.mic")}
              sendLabel={t("composer.send")}
              disabled
            />
          </div>
        </Section>

        <Section title={t("section.sheet")}>
          <Button variant="soft" icon={Layers} onClick={() => setSheet(true)}>
            {t("sheet.open")}
          </Button>
        </Section>
      </div>

      <BottomSheet open={sheet} onClose={() => setSheet(false)} label={t("sheet.title")}>
        <div className="flex items-center justify-between">
          <h3 className="text-2xl font-extrabold">{t("sheet.title")}</h3>
          <Button variant="soft" onClick={() => setSheet(false)} className="min-h-10">
            {t("sheet.close")}
          </Button>
        </div>
        <p className="mt-1 text-sm text-muted-foreground">{t("sheet.hint")}</p>
        <ListRow
          avatar={<Avatar initials="A" />}
          name={t("sample.member1")}
          status={t("sample.status")}
        />
        <ListRow
          avatar={<Avatar initials="R" tone="blue" />}
          name={t("sample.member2")}
          status={t("sample.status")}
        />
      </BottomSheet>
    </div>
  );
}
