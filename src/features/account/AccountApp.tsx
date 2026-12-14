import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { Navigate } from "@tanstack/react-router";
import {
  Home,
  Map,
  CalendarDays,
  WalletCards,
  GraduationCap,
  Sparkles,
  MessageCircle,
} from "lucide-react";
import { Button } from "@/components/ailem/primitives";
import { BrandLogo } from "@/components/ailem/BrandLogo";
import { InboxBellButton } from "@/components/ailem/InboxBellButton";
import { Orb } from "@/components/ailem/Orb";
import { resolveMemberAvatarProps } from "@/features/profile/firebaseRepository";
import { MemberAvatar } from "@/features/profile/MemberAvatar";
import { useT } from "@/i18n";
import { cn } from "@/lib/utils";
import { shellQuery } from "@/features/organizer/data";
import { initializeTimezone } from "@/features/organizer/functions";
import { useLiveFamily } from "@/features/organizer/Common";
import { RealHome } from "@/features/organizer/Home";
import { Calendar } from "@/features/organizer/Calendar";
import { RealMap } from "@/features/location/RealMap";
import { canSendPingPreset } from "@/features/location/pings";
import {
  IncomingPingBanner,
  PingSentToast,
  SnowballBurstOverlay,
} from "@/features/location/PingUI";
import { useFamilyPings } from "@/features/location/useFamilyPings";
import { RealAiScreen } from "@/features/ayla/RealAiScreen";
import { AylaBoundary } from "@/features/ayla/AylaBoundary";
import { fetchAylaYouthEnabled } from "@/features/ayla/chat";
import { AccountFinance } from "@/features/money/AccountFinance";
import { ChildMoneyScreen } from "@/features/money/ChildMoneyScreen";
import { usePendingMoneyRequestsCount } from "@/features/money/api";
import {
  ActiveSosSheet,
  CheckInSheet,
  SosConfirmSheet,
  SosRecipientBanner,
} from "@/features/safety/SafetyMapControls";
import { useFamilySafetyLive, useSafetyContext } from "@/features/safety/api";
import type { SavedPlaceGeo } from "@/features/safety/types";
import { useFamilyMessages } from "@/features/messages/useFamilyMessages";
import { accountQuery } from "./query";
import { ProfileSheet, type ProfileSheetView } from "./ProfileSheet";
import { RealInboxSheet } from "./RealInboxSheet";
import { RealMessagesSheet } from "./RealMessagesSheet";
import { RealSchoolScreen } from "./RealSchoolScreen";
import { resolveAccountTabIds } from "./tabs";
import { useSavedLanguage } from "./UI";
export function AccountApp() {
  const { data: account } = useSuspenseQuery(shellQuery);
  const { t } = useT();
  const qc = useQueryClient();
  const attempted = useRef(false);
  const [tab, setTab] = useState<"home" | "map" | "ai" | "calendar" | "finance" | "school">("home"),
    [profile, setProfile] = useState(false),
    [calendarMounted, setCalendarMounted] = useState(false),
    [mapMounted, setMapMounted] = useState(false),
    [aiMounted, setAiMounted] = useState(false),
    [financeMounted, setFinanceMounted] = useState(false),
    [guardianOpen, setGuardianOpen] = useState(false),
    [childMoneyOpen, setChildMoneyOpen] = useState(false),
    [mySpeedMps, setMySpeedMps] = useState<number | null>(null),
    [replyBusy, setReplyBusy] = useState(false),
    [profileInitialView, setProfileInitialView] = useState<ProfileSheetView>("profile"),
    [alertsOpen, setAlertsOpen] = useState(false),
    [messagesOpen, setMessagesOpen] = useState(false),
    [messagesInitialMemberId, setMessagesInitialMemberId] = useState<string | null>(null),
    [sosConfirmOpen, setSosConfirmOpen] = useState(false),
    [activeSosOpen, setActiveSosOpen] = useState(false),
    [checkInOpen, setCheckInOpen] = useState(false),
    [aiPromptRequest, setAiPromptRequest] = useState<{ text: string; nonce: number } | null>(null),
    [mapFocusTarget, setMapFocusTarget] = useState<{
      lat: number;
      lng: number;
      memberId?: string;
      nonce: number;
    } | null>(null);
  useEffect(() => {
    if (tab === "map") setMapMounted(true);
    if (tab === "ai") setAiMounted(true);
    if (tab === "finance") setFinanceMounted(true);
  }, [tab]);
  useSavedLanguage(account.profile?.language);
  useLiveFamily(account.family?.id ?? "", account.profile?.id ?? "");
  const isAdult = account.membership?.role === "owner" || account.membership?.role === "adult";
  const youth = account.membership?.role === "child" || account.membership?.role === "teen";
  const aylaConfigQuery = useQuery({
    queryKey: ["ayla", "config"],
    queryFn: fetchAylaYouthEnabled,
    enabled: Boolean(account.family && account.profile && youth),
    staleTime: 60_000,
  });
  const canUseAi = !youth || (aylaConfigQuery.data ?? false);
  useEffect(() => {
    if (!canUseAi && tab === "ai") setTab("home");
  }, [canUseAi, tab]);
  const pings = useFamilyPings({
    familyId: account.family?.id ?? "",
    memberId: account.membership?.id ?? "",
    mySpeedMps,
    enabled: Boolean(account.family?.id && account.membership?.id),
  });
  const safetyCtx = useSafetyContext({
    familyId: account.family?.id ?? "",
    myMemberId: account.membership?.id ?? "",
    enabled: Boolean(account.family?.id && account.membership?.id),
  });
  const safety = useFamilySafetyLive({
    familyId: account.family?.id ?? "",
    myMemberId: account.membership?.id ?? "",
    myRole: account.membership?.role ?? "child",
    guardians: safetyCtx.guardians,
    members: account.members,
    enabled: Boolean(account.family?.id && account.membership?.id),
  });
  const guardianChildIds = useMemo(
    () =>
      safetyCtx.guardians
        .filter((g) => g.guardian_member_id === account.membership?.id)
        .map((g) => g.child_member_id),
    [safetyCtx.guardians, account.membership?.id],
  );
  const financeIds = useMemo(
    () =>
      isAdult
        ? account.members
            .filter(
              (m) =>
                m.status === "active" &&
                (m.role === "child" || m.role === "teen") &&
                guardianChildIds.includes(m.id),
            )
            .map((m) => m.id)
        : [],
    [isAdult, account.members, guardianChildIds],
  );
  const pendingMoneyCount = usePendingMoneyRequestsCount(account.family?.id ?? "", financeIds);
  const messagesState = useFamilyMessages({
    familyId: account.family?.id ?? "",
    memberId: account.membership?.id ?? "",
    memberRole: account.membership?.role ?? "child",
    members: account.members,
    guardianChildIds,
    enabled: Boolean(account.family?.id && account.membership?.id),
  });
  useEffect(() => {
    if (account.profile?.timezone_initialized || attempted.current) return;
    attempted.current = true;
    const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    void initializeTimezone({ timezone })
      .then((r) => {
        if (r.ok) void qc.invalidateQueries({ queryKey: ["account"] });
      })
      .catch(() => {});
  }, [account.profile?.timezone_initialized, qc]);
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
  if (!account.family || !account.profile) return <Navigate to="/family" replace />;
  const tabIcons = {
    home: Home,
    map: Map,
    ai: Sparkles,
    calendar: CalendarDays,
    school: GraduationCap,
    finance: WalletCards,
  } as const;
  const tabs = resolveAccountTabIds(account.membership?.role, canUseAi).map((id) => ({
    id,
    icon: tabIcons[id],
  }));
  const activeTabIndex = Math.max(
    0,
    tabs.findIndex((item) => item.id === tab),
  );
  const isMap = tab === "map";
  return (
    <div ref={shellRef} className="app-shell atmosphere">
      {/* Full-bleed Map panel lives behind everything when active */}
      <div
        hidden={!isMap}
        inert={!isMap}
        aria-hidden={!isMap}
        className="absolute inset-0 z-0 h-full w-full"
      >
        {mapMounted && (
          <RealMap
            active={isMap}
            familyId={account.family.id}
            familyName={account.family.name}
            userId={account.profile.id}
            pings={pings}
            onSpeedChange={setMySpeedMps}
            activeOwnSos={safety.activeOwnSos}
            onSosHoldComplete={() => setSosConfirmOpen(true)}
            onOpenActiveSos={() => setActiveSosOpen(true)}
            onOpenCheckIn={() => setCheckInOpen(true)}
            onOpenAlerts={() => setAlertsOpen(true)}
            unreadAlertsCount={safety.unreadAlertsCount}
            alerts={safety.alerts}
            focusTarget={mapFocusTarget}
            accountMembers={account.members}
          />
        )}
      </div>

      {/* Prominent in-app SOS recipient banner (visible across all tabs while AILEM is open) */}
      {safety.activeIncomingSos.length > 0 && account.membership && (
        <div className="pointer-events-none fixed inset-x-0 top-0 z-50 mx-auto flex max-w-lg flex-col gap-2 px-4 pt-[max(1rem,env(safe-area-inset-top))]">
          {safety.activeIncomingSos.slice(0, 2).map((sos) => {
            const senderRow = account.members.find((m) => m.id === sos.memberId) ?? null;
            const isGuardianOfSender = safetyCtx.guardians.some(
              (g) =>
                g.guardian_member_id === account.membership?.id &&
                g.child_member_id === sos.memberId,
            );
            const alreadySeen = (safety.receiptsBySos[sos.id] ?? []).some(
              (r) => r.memberId === account.membership?.id,
            );
            return (
              <SosRecipientBanner
                key={sos.id}
                familyId={account.family!.id}
                sos={sos}
                sender={senderRow}
                myMemberId={account.membership!.id}
                myRole={account.membership!.role}
                isGuardianOfSender={isGuardianOfSender}
                alreadySeen={alreadySeen}
                onViewOnMap={(lat, lng, memberId) => {
                  setMapMounted(true);
                  setTab("map");
                  setMapFocusTarget({ lat, lng, memberId, nonce: Date.now() });
                }}
              />
            );
          })}
        </div>
      )}

      {/* Incoming ping banner when user is on a non-map tab while AILEM is open */}
      {!isMap && pings.incomingBannerPing && (
        <div className="pointer-events-none fixed inset-x-0 top-0 z-50 mx-auto max-w-lg px-4 pt-[max(4.5rem,calc(env(safe-area-inset-top)+3.75rem))]">
          {(() => {
            const p = pings.incomingBannerPing;
            const senderRow = account.members.find((m) => m.id === p.fromMemberId) ?? null;
            const senderView = senderRow
              ? {
                  id: senderRow.id,
                  name: senderRow.display_name,
                  role: senderRow.role,
                  status: "sharing" as const,
                  lat: null,
                  lng: null,
                  accuracy: null,
                  updatedAt: null,
                }
              : null;
            const meRole = account.membership?.role ?? "adult";
            const canReply = Boolean(
              account.membership &&
              canSendPingPreset(
                {
                  id: account.membership.id,
                  familyId: account.family.id,
                  role: meRole,
                  status: "active",
                },
                {
                  id: p.fromMemberId,
                  familyId: account.family.id,
                  role: senderRow?.role ?? "adult",
                  status: "active",
                },
                "thinking_of_you",
                false,
              ),
            );
            return (
              <IncomingPingBanner
                ping={p}
                sender={senderView}
                canReplyHeart={canReply}
                replyBusy={replyBusy}
                onDismiss={() => {
                  void pings.dismissIncoming(p.id);
                }}
                onReplyHeart={() => {
                  if (replyBusy) return;
                  setReplyBusy(true);
                  void pings
                    .dismissIncoming(p.id)
                    .then(() => pings.send(p.fromMemberId, "thinking_of_you"))
                    .finally(() => setReplyBusy(false));
                }}
              />
            );
          })()}
        </div>
      )}
      {!isMap && <PingSentToast visible={pings.sentToastVisible} />}
      {!isMap && <SnowballBurstOverlay triggerNonce={pings.snowballNonce} />}

      <div
        className={cn(
          "mx-auto flex h-full w-full max-w-lg flex-col",
          isMap && "pointer-events-none relative z-40",
        )}
      >
        {!isMap && (
          <AccountAppHeader
            account={account}
            unreadAlertsCount={safety.unreadAlertsCount}
            unreadMessagesCount={messagesState.unreadThreadsCount}
            onOpenInbox={() => setAlertsOpen(true)}
            onOpenMessages={() => {
              setMessagesInitialMemberId(null);
              setMessagesOpen(true);
            }}
            onOpenProfile={() => {
              setProfileInitialView("profile");
              setProfile(true);
            }}
          />
        )}
        <main
          className={
            isMap
              ? "pointer-events-none min-h-0 flex-1"
              : tab === "ai"
                ? "min-h-0 flex-1 overflow-hidden px-2 pt-1"
                : "min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-10 pt-2"
          }
        >
          <div hidden={tab !== "home"}>
            <RealHome
              account={account}
              onCalendar={() => {
                setCalendarMounted(true);
                setTab("calendar");
              }}
              pendingMoneyCount={pendingMoneyCount}
              onOpenFinance={() => {
                setFinanceMounted(true);
                setGuardianOpen(true);
                setTab("finance");
              }}
              onOpenChildMoney={() => setChildMoneyOpen(true)}
              overlayOpen={
                profile ||
                alertsOpen ||
                messagesOpen ||
                childMoneyOpen ||
                sosConfirmOpen ||
                activeSosOpen ||
                checkInOpen
              }
              onGoToAi={
                canUseAi
                  ? (initialPrompt) => {
                      setAiMounted(true);
                      if (initialPrompt && initialPrompt.trim()) {
                        setAiPromptRequest((prev) => ({
                          text: initialPrompt,
                          nonce: (prev?.nonce ?? 0) + 1,
                        }));
                      }
                      setTab("ai");
                    }
                  : undefined
              }
            />
          </div>
          <div hidden={tab !== "calendar"}>{calendarMounted && <Calendar account={account} />}</div>
          <div hidden={tab !== "ai"} className="h-full">
            {aiMounted && (
              <AylaBoundary
                key={account.profile.id}
                message={t("ayla.error.server")}
                retry={t("ai.retry")}
              >
                <RealAiScreen
                  account={account}
                  active={tab === "ai"}
                  initialPrompt={aiPromptRequest?.text ?? null}
                  initialPromptNonce={aiPromptRequest?.nonce ?? 0}
                  youthAvailable={canUseAi}
                />
              </AylaBoundary>
            )}
          </div>
          <div hidden={tab !== "finance"}>
            {financeMounted && isAdult && (
              <AccountFinance
                active={tab === "finance"}
                guardianOpen={guardianOpen}
                setGuardianOpen={setGuardianOpen}
                key={JSON.stringify([
                  account.profile.id,
                  account.family?.id,
                  account.membership?.id,
                  account.membership?.role,
                  financeIds,
                ])}
                childIds={financeIds}
                account={account}
              />
            )}
          </div>
          <div hidden={tab !== "school"}>
            {tab === "school" && youth && (
              <RealSchoolScreen
                child={account.membership?.role === "child"}
                onGoToAi={
                  canUseAi
                    ? () => {
                        setAiMounted(true);
                        setTab("ai");
                      }
                    : undefined
                }
              />
            )}
          </div>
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
              isMap ? "bg-card/90 backdrop-blur-md" : "bg-card",
            )}
            style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}
          >
            <span
              className="absolute inset-y-1.5 left-1.5 rounded-[22px] bg-mint"
              style={{
                width: `calc((100% - 12px) / ${tabs.length})`,
                transform: `translateX(${activeTabIndex * 100}%)`,
                transition: "transform var(--dur-regular) var(--ease-spring)",
              }}
              aria-hidden
            />
            {tabs.map((item) => {
              const selected = tab === item.id;
              return (
                <Button
                  variant="soft"
                  key={item.id}
                  role="tab"
                  aria-selected={selected}
                  onClick={() => {
                    if (item.id === "calendar") setCalendarMounted(true);
                    setTab(item.id);
                  }}
                  className={cn(
                    "relative z-10 flex min-h-[60px] min-w-0 flex-col items-center justify-center gap-1 rounded-[22px] bg-transparent px-1 text-[10px] font-semibold",
                    selected ? "text-forest" : "text-muted-foreground",
                  )}
                >
                  {item.id === "ai" ? (
                    <Orb state="idle" size={24} />
                  ) : (
                    <span className="relative inline-flex">
                      <item.icon className="size-[22px]" strokeWidth={1.7} aria-hidden />
                      {item.id === "map" && pings.hasPendingDot && (
                        <span
                          role="img"
                          aria-label={t("ping.pendingDot")}
                          data-testid="map-tab-ping-dot"
                          className="absolute -right-1 -top-0.5 size-2.5 rounded-full bg-forest ring-2 ring-white"
                        />
                      )}
                      {item.id === "finance" && pendingMoneyCount > 0 && (
                        <span
                          role="img"
                          aria-label={t("m5.pendingTabBadge").replace(
                            "{n}",
                            String(pendingMoneyCount),
                          )}
                          data-testid="finance-tab-pending-badge"
                          className="absolute -right-2 -top-1 flex min-w-[18px] items-center justify-center rounded-full bg-forest px-1 text-[10px] font-bold leading-4 text-primary-foreground ring-2 ring-white"
                        >
                          {pendingMoneyCount > 9 ? "9+" : pendingMoneyCount}
                        </span>
                      )}
                    </span>
                  )}
                  <span className="max-w-full truncate">{t(`tab.${item.id}`)}</span>
                </Button>
              );
            })}
          </div>
        </nav>
      </div>
      {childMoneyOpen && youth && account.family && account.membership && (
        <ChildMoneyScreen
          key={JSON.stringify([account.family.id, account.membership.id])}
          familyId={account.family.id}
          childMemberId={account.membership.id}
          onClose={() => setChildMoneyOpen(false)}
        />
      )}
      {account.family && account.membership && (
        <>
          <SosConfirmSheet
            open={sosConfirmOpen}
            onClose={() => setSosConfirmOpen(false)}
            familyId={account.family.id}
            isSharingLocation={!youth && safetyCtx.isSharingLocation}
            onSent={() => setActiveSosOpen(true)}
          />
          <ActiveSosSheet
            open={activeSosOpen && safety.activeOwnSos !== null}
            onClose={() => setActiveSosOpen(false)}
            familyId={account.family.id}
            sos={safety.activeOwnSos}
            receipts={
              safety.activeOwnSos ? (safety.receiptsBySos[safety.activeOwnSos.id] ?? []) : []
            }
            members={account.members}
          />
          <CheckInSheet
            open={checkInOpen}
            onClose={() => setCheckInOpen(false)}
            familyId={account.family.id}
            places={youth ? [] : safetyCtx.places}
            isSharingLocation={!youth && safetyCtx.isSharingLocation}
          />
          <RealInboxSheet
            open={alertsOpen}
            onClose={() => setAlertsOpen(false)}
            familyId={account.family.id}
            alerts={safety.alerts}
            members={account.members}
            places={safetyCtx.places}
            onMarkRead={safety.markAlertRead}
            incomingPing={pings.incomingBannerPing}
            onDismissPing={pings.dismissIncoming}
            onOpenSafetySettings={() => {
              setProfileInitialView("safety");
              setProfile(true);
            }}
          />
          <RealMessagesSheet
            open={messagesOpen}
            onClose={() => setMessagesOpen(false)}
            account={account}
            initialMemberId={messagesInitialMemberId}
            guardianChildIds={guardianChildIds}
            messagesState={messagesState}
          />
        </>
      )}
      {profile && (
        <Suspense fallback={null}>
          <ConnectedProfile
            onClose={() => setProfile(false)}
            initialView={profileInitialView}
            places={safetyCtx.places}
            onOpenMessage={(memberId) => {
              setMessagesInitialMemberId(memberId);
              setMessagesOpen(true);
            }}
            onShowOnMap={() => {
              setMapMounted(true);
              setTab("map");
            }}
          />
        </Suspense>
      )}
    </div>
  );
}
function ConnectedProfile({
  onClose,
  initialView,
  places,
  onOpenMessage,
  onShowOnMap,
}: {
  onClose: () => void;
  initialView: ProfileSheetView;
  places: readonly SavedPlaceGeo[];
  onOpenMessage?: (memberId: string) => void;
  onShowOnMap?: (memberId: string) => void;
}) {
  const { data } = useSuspenseQuery(accountQuery);
  return (
    <ProfileSheet
      open
      onClose={onClose}
      account={data}
      initialView={initialView}
      places={places}
      onOpenMessage={onOpenMessage}
      onShowOnMap={onShowOnMap}
    />
  );
}

export function AccountAppHeader({
  account,
  unreadAlertsCount,
  unreadMessagesCount = 0,
  onOpenInbox,
  onOpenMessages,
  onOpenProfile,
}: {
  account: {
    profile: { display_name: string } | null;
    family: { id: string } | null;
    membership: Parameters<typeof resolveMemberAvatarProps>[0] | null;
  };
  unreadAlertsCount: number;
  unreadMessagesCount?: number;
  onOpenInbox: () => void;
  onOpenMessages: () => void;
  onOpenProfile: () => void;
}) {
  const { t } = useT();
  const myAvatar =
    account.membership && account.family
      ? resolveMemberAvatarProps(account.membership, "forest", account.family.id)
      : null;

  return (
    <header
      data-testid="account-app-header"
      className="flex shrink-0 items-center justify-between gap-2 px-5 pb-2 pt-[max(1rem,env(safe-area-inset-top))]"
    >
      <BrandLogo size={36} />
      <div className="flex shrink-0 items-center gap-2">
        <InboxBellButton
          count={unreadAlertsCount}
          onClick={onOpenInbox}
          className="bg-card text-ink"
        />
        <button
          type="button"
          data-testid="header-messages-btn"
          aria-label={t("real.home.openMessages")}
          onClick={onOpenMessages}
          className="pressable relative inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-card text-ink shadow-float"
        >
          <MessageCircle className="size-5" strokeWidth={1.75} aria-hidden />
          {unreadMessagesCount > 0 && (
            <span
              data-testid="header-messages-unread-badge"
              aria-label={t("real.messages.unreadBadgeAria").replace(
                "{n}",
                String(unreadMessagesCount),
              )}
              className="absolute -right-0.5 -top-0.5 flex min-w-[18px] items-center justify-center rounded-full bg-forest px-1 text-[10px] font-bold leading-4 text-primary-foreground ring-2 ring-white"
            >
              {unreadMessagesCount > 9 ? "9+" : unreadMessagesCount}
            </span>
          )}
        </button>
        <button
          type="button"
          data-testid="header-profile-btn"
          aria-label={t("profile.open")}
          onClick={onOpenProfile}
          className="pressable inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-card shadow-float"
        >
          <MemberAvatar
            name={account.profile?.display_name ?? ""}
            avatar={myAvatar?.avatar ?? { kind: "initials", color: "forest" }}
            mapColor={myAvatar?.mapColor ?? "forest"}
            familyId={myAvatar?.familyId}
            memberId={myAvatar?.memberId}
            size={36}
          />
        </button>
      </div>
    </header>
  );
}
