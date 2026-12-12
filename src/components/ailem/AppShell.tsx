import { useEffect, useRef, useState } from "react";
import {
  CalendarDays,
  CircleUserRound,
  GraduationCap,
  Home,
  Map,
  Sparkles,
  WalletCards,
} from "lucide-react";
import { useNavigate } from "@tanstack/react-router";
import { BottomSheet } from "@/components/ailem/BottomSheet";
import { BrandLogo } from "@/components/ailem/BrandLogo";
import { AiScreen } from "@/components/ailem/AiScreen";
import { CalendarScreen } from "@/components/ailem/CalendarScreen";
import { FinanceScreen } from "@/components/ailem/FinanceScreen";
import { YouthHome } from "@/components/ailem/YouthHome";
import { SchoolScreen, type HomeworkProgress } from "@/components/ailem/SchoolScreen";
import { HomeScreen } from "@/components/ailem/HomeScreen";
import { MapScreen } from "@/components/ailem/MapScreen";
import { Onboarding } from "@/components/ailem/Onboarding";
import { Orb } from "@/components/ailem/Orb";
import { Button, IconButton, SegmentedControl } from "@/components/ailem/primitives";
import { LanguagePicker } from "@/components/ailem/LanguagePicker";
import { ProfileHome } from "@/features/profile/ProfileHome";
import { languageNames, useT } from "@/i18n";
import type { Dict } from "@/i18n/en";
import { cn } from "@/lib/utils";
import {
  previewRoles,
  previewTabs,
  tabForRole,
  type PreviewRole,
  type PreviewTab,
} from "@/lib/previewRoles";

type TabId = PreviewTab;
type TabDefinition = { id: TabId; labelKey: keyof Dict; icon: typeof Home };

const tabs: TabDefinition[] = [
  { id: "home", labelKey: "tab.home", icon: Home },
  { id: "map", labelKey: "tab.map", icon: Map },
  { id: "ai", labelKey: "tab.ai", icon: Sparkles },
  { id: "calendar", labelKey: "tab.calendar", icon: CalendarDays },
  { id: "finance", labelKey: "tab.finance", icon: WalletCards },
  { id: "school", labelKey: "tab.school", icon: GraduationCap },
];

export function AppShell() {
  const { t, lang } = useT();
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState<TabId>("home");
  const [menuOpen, setMenuOpen] = useState(false);
  const [onboarding, setOnboarding] = useState(false);
  const [role, setRole] = useState<PreviewRole>("adult");
  const [mapPendingDot, setMapPendingDot] = useState(false);
  const [homeworkDone, setHomeworkDone] = useState<HomeworkProgress>({});
  const visibleTabs = tabs.filter((tab) => previewTabs(role).includes(tab.id));
  const onHomeworkDone = (id: string, value: boolean) =>
    setHomeworkDone((previous) => ({ ...previous, [id]: value }));
  const changeRole = (next: PreviewRole) => {
    setRole(next);
    setActiveTab((previous) => tabForRole(previous, next));
    setMenuOpen(false);
  };
  const shellRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;

    const updateKeyboardOffset = () => {
      const offset = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop);
      shellRef.current?.style.setProperty("--keyboard-offset", `${offset}px`);
    };

    updateKeyboardOffset();
    viewport.addEventListener("resize", updateKeyboardOffset);
    viewport.addEventListener("scroll", updateKeyboardOffset);
    return () => {
      viewport.removeEventListener("resize", updateKeyboardOffset);
      viewport.removeEventListener("scroll", updateKeyboardOffset);
    };
  }, []);

  const isMap = activeTab === "map";
  return (
    <div ref={shellRef} className="app-shell atmosphere">
      {/* Full-bleed Map panel behind everything when active */}
      <section
        id="panel-map"
        role="tabpanel"
        aria-labelledby="tab-map"
        aria-hidden={!isMap}
        hidden={!isMap}
        inert={!isMap}
        data-active={isMap}
        className="absolute inset-0 z-0 h-full w-full overflow-hidden"
      >
        <MapScreen active={isMap} role={role} onPendingDotChange={setMapPendingDot} />
      </section>

      <div
        className={cn(
          "mx-auto flex h-full w-full max-w-lg flex-col",
          isMap && "pointer-events-none relative z-40",
        )}
      >
        {!isMap && (
          <header className="flex shrink-0 items-center justify-between px-5 pb-2 pt-[max(1rem,env(safe-area-inset-top))]">
            <BrandLogo size={36} />
            <IconButton
              icon={CircleUserRound}
              label={t("profile.open")}
              onClick={() => setMenuOpen(true)}
            />
          </header>
        )}

        <main className={cn("relative min-h-0 flex-1", isMap && "pointer-events-none")}>
          {tabs
            .filter((tab) => tab.id !== "map")
            .map((tab) => (
              <section
                key={tab.id}
                id={`panel-${tab.id}`}
                role="tabpanel"
                aria-labelledby={`tab-${tab.id}`}
                aria-hidden={activeTab !== tab.id}
                hidden={activeTab !== tab.id}
                inert={activeTab !== tab.id}
                data-active={activeTab === tab.id}
                className={cn(
                  "tab-panel absolute inset-0 overscroll-contain",
                  tab.id === "ai" ? "overflow-hidden" : "overflow-y-auto",
                )}
              >
                {tab.id === "ai" ? (
                  <AiScreen />
                ) : tab.id === "home" ? (
                  <>
                    <div hidden={role !== "adult"} inert={role !== "adult"}>
                      <HomeScreen
                        onGoTo={setActiveTab}
                        onOpenInbox={() => navigate({ to: "/demo/inbox" })}
                        onOpenMessages={() => navigate({ to: "/demo/messages", search: { role } })}
                      />
                    </div>
                    <div hidden={role === "adult"} inert={role === "adult"}>
                      <YouthHome
                        child={role === "child"}
                        done={homeworkDone}
                        onDone={onHomeworkDone}
                        onAi={() => setActiveTab("ai")}
                        onOpenInbox={() => navigate({ to: "/demo/inbox" })}
                        onOpenMessages={() => navigate({ to: "/demo/messages", search: { role } })}
                      />
                    </div>
                  </>
                ) : tab.id === "calendar" ? (
                  <CalendarScreen active={activeTab === "calendar"} />
                ) : tab.id === "school" ? (
                  <SchoolScreen
                    child={role === "child"}
                    done={homeworkDone}
                    onDone={onHomeworkDone}
                    onAi={() => setActiveTab("ai")}
                  />
                ) : (
                  <FinanceScreen role={role} active={role === "adult" && activeTab === "finance"} />
                )}
              </section>
            ))}
        </main>

        <nav
          aria-label={t("nav.label")}
          className={cn(
            "shrink-0 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-1",
            isMap && "pointer-events-none relative z-40",
          )}
        >
          <div
            role="tablist"
            aria-label={t("nav.label")}
            className={cn(
              "pointer-events-auto relative grid rounded-[28px] p-1.5 shadow-float",
              isMap ? "bg-white/90 backdrop-blur-md" : "bg-white",
            )}
            style={{ gridTemplateColumns: `repeat(${visibleTabs.length}, minmax(0, 1fr))` }}
          >
            <span
              className="absolute inset-y-1.5 left-1.5 rounded-[22px] bg-mint"
              style={{
                width: `calc((100% - 12px) / ${visibleTabs.length})`,
                transform: `translateX(${visibleTabs.findIndex((tab) => tab.id === activeTab) * 100}%)`,
                transition: "transform var(--dur-regular) var(--ease-spring)",
              }}
              aria-hidden
            />
            {visibleTabs.map((tab) => {
              const Icon = tab.icon;
              const selected = activeTab === tab.id;
              return (
                <Button
                  variant="soft"
                  key={tab.id}
                  id={`tab-${tab.id}`}
                  role="tab"
                  aria-selected={selected}
                  aria-controls={`panel-${tab.id}`}
                  onClick={() => setActiveTab(tab.id)}
                  className={cn(
                    "relative z-10 flex min-h-[60px] min-w-0 flex-col items-center justify-center gap-1 rounded-[22px] bg-transparent px-1 text-[10px] font-semibold",
                    selected ? "text-forest" : "text-muted-foreground",
                  )}
                >
                  {tab.id === "ai" ? (
                    <Orb state="idle" size={24} />
                  ) : (
                    <span className="relative inline-flex">
                      <Icon className="size-[22px]" strokeWidth={1.7} aria-hidden />
                      {tab.id === "map" && mapPendingDot && (
                        <span
                          role="img"
                          aria-label={t("ping.pendingDot")}
                          data-testid="map-tab-ping-dot"
                          className="absolute -right-1 -top-0.5 size-2.5 rounded-full bg-forest ring-2 ring-white"
                        />
                      )}
                    </span>
                  )}
                  <span className="max-w-full truncate">{t(tab.labelKey)}</span>
                </Button>
              );
            })}
          </div>
        </nav>
      </div>

      <BottomSheet
        open={menuOpen}
        onClose={() => setMenuOpen(false)}
        label={t("profile.title")}
        initial="full"
      >
        <ProfileHome
          initialRole={role}
          onBack={() => setMenuOpen(false)}
          onLogout={() => {
            setMenuOpen(false);
            void navigate({ to: "/" });
          }}
          onOpenMessage={() => {
            setMenuOpen(false);
            void navigate({ to: "/demo/messages", search: { role } });
          }}
          onShowOnMap={() => {
            setMenuOpen(false);
            setActiveTab("map");
          }}
        />
      </BottomSheet>

      {onboarding && (
        <Onboarding
          className="absolute inset-0"
          onClose={() => setOnboarding(false)}
          onFinish={() => {
            setOnboarding(false);
            setActiveTab("home");
          }}
        />
      )}
    </div>
  );
}
