import { useState } from "react";
import { GoogleAuthProvider, reauthenticateWithPopup, signOut } from "firebase/auth";
import { ChevronRight, Download, Shield, Trash2 } from "lucide-react";
import { auth } from "@/integrations/firebase/firebase";
import { BottomSheet } from "@/components/ailem/BottomSheet";
import { Button } from "@/components/ailem/primitives";
import { clearAllMemberAvatarCaches } from "@/features/profile/avatarCache";
import { useT } from "@/i18n";

const pendingKey = "ailem.closure";
const doneKey = "ailem.closure.done";
function request(action: "export" | "delete" | "resume", token?: string, receipt?: string) {
  return fetch("/api/account/lifecycle", {
    method: "POST",
    cache: "no-store",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
    },
    body: JSON.stringify({ action, receipt }),
  });
}
async function finish(uid: string) {
  clearAllMemberAvatarCaches();
  for (const key of [
    "ailem.home.eventDone.v1",
    "ailem.home.hints.v1",
    "ailem:profile:localPrefs:v1",
  ])
    localStorage.removeItem(key);
  await auth.authStateReady();
  if (auth.currentUser?.uid === uid) await signOut(auth);
  localStorage.removeItem(pendingKey);
  sessionStorage.setItem(doneKey, "1");
  window.location.replace("/auth");
}

export function ClosureStatus() {
  const { t } = useT();
  const [pending, setPending] = useState(() => {
    try {
      return localStorage.getItem(pendingKey);
    } catch {
      return null;
    }
  });
  const [done] = useState(() => {
    try {
      return sessionStorage.getItem(doneKey) === "1";
    } catch {
      return false;
    }
  });
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  if (!pending)
    return failed ? (
      <p role="alert">{t("data.failed")}</p>
    ) : done ? (
      <p role="status">{t("data.done")}</p>
    ) : null;
  async function retry() {
    setBusy(true);
    setFailed(false);
    try {
      const { receipt, uid } = JSON.parse(pending!);
      const response = await request("resume", undefined, receipt);
      if (response.status === 404) {
        localStorage.removeItem(pendingKey);
        setPending(null);
        setFailed(true);
        return;
      }
      if (!response.ok || !(await response.json()).complete) throw Error();
      await finish(uid);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="my-4 space-y-3 rounded-3xl bg-surface p-4">
      <p role="status">{t("data.pending")}</p>
      {failed && <p role="alert">{t("data.failed")}</p>}
      <Button disabled={busy} onClick={() => void retry()}>
        {t("acct.retry")}
      </Button>
    </div>
  );
}

export function PrivacyActions() {
  const { t } = useT();
  const [action, setAction] = useState<"export" | "delete" | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [failed, setFailed] = useState(false);
  const close = () => {
    if (!busy) setAction(null);
  };
  async function execute() {
    const user = auth.currentUser;
    if (!user || !action || busy) return;
    setBusy(true);
    setFailed(false);
    let submitted = false;
    try {
      if (action === "delete") {
        if (!confirmed) return;
        const provider = new GoogleAuthProvider();
        provider.setCustomParameters({ prompt: "select_account" });
        await reauthenticateWithPopup(user, provider);
      }
      const token = await user.getIdToken(true);
      if (auth.currentUser?.uid !== user.uid) throw Error();
      if (action === "export") {
        const response = await request("export", token);
        if (!response.ok || !response.headers.get("content-type")?.includes("application/json"))
          throw Error();
        const file = await response.blob();
        if (auth.currentUser?.uid !== user.uid) throw Error();
        const url = URL.createObjectURL(file);
        const link = document.createElement("a");
        link.href = url;
        link.download = "AILEM-" + new Date().toISOString().slice(0, 10) + ".json";
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 60000);
        setAction(null);
        return;
      }
      const receipt = crypto.randomUUID();
      if (localStorage.getItem(pendingKey)) {
        window.location.assign("/privacy");
        return;
      }
      sessionStorage.removeItem(doneKey);
      localStorage.setItem(pendingKey, JSON.stringify({ uid: user.uid, receipt }));
      submitted = true;
      const response = await request("delete", token, receipt);
      if (response.status === 401 || response.status === 403) {
        submitted = false;
        localStorage.removeItem(pendingKey);
      }
      if (!response.ok || !(await response.json()).complete) throw Error();
      await finish(user.uid);
    } catch {
      if (submitted) window.location.replace("/privacy");
      else setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  const title =
    action === "delete" ? t("profile.row.deleteAccount") : t("profile.row.downloadData");
  return (
    <div className="flex flex-col gap-2">
      <h3 className="px-2 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
        {t("profile.section.privacy")}
      </h3>
      <div className="flex flex-col divide-y divide-border/60 overflow-hidden rounded-3xl bg-surface shadow-soft">
        {(
          [
            ["export", Download, t("profile.row.downloadData")],
            ["policy", Shield, t("profile.row.privacyPolicy")],
            ["delete", Trash2, t("profile.row.deleteAccount")],
          ] as const
        ).map(([id, Icon, label]) => (
          <button
            type="button"
            key={id}
            className={
              "pressable flex min-h-[56px] w-full items-center gap-3.5 px-4 py-2 text-left text-[15px] font-medium " +
              (id === "delete" ? "text-destructive" : "text-ink")
            }
            onClick={() => {
              if (id === "policy") {
                window.location.assign("/privacy");
                return;
              }
              setFailed(false);
              setConfirmed(false);
              setAction(id);
            }}
          >
            <span
              className={
                "flex size-10 shrink-0 items-center justify-center rounded-2xl " +
                (id === "delete" ? "bg-destructive/10" : "bg-muted/20")
              }
            >
              <Icon className="size-5" aria-hidden />
            </span>
            {label}
            <ChevronRight className="ml-auto size-4" aria-hidden />
          </button>
        ))}
      </div>
      <BottomSheet
        open={action !== null}
        onClose={close}
        label={title}
        initial={action === "delete" ? "full" : "half"}
      >
        <div className="space-y-4 pb-4 text-sm leading-relaxed text-ink">
          <h2 className="text-xl font-bold">{title}</h2>
          {action === "delete" ? (
            <>
              <p>{t("data.erase")}</p>
              <p>{t("data.family")}</p>
              <p>{t("data.shared")}</p>
              <p>{t("data.finance")}</p>
              <label className="flex min-h-11 items-center gap-3 font-semibold">
                <input
                  className="size-5 shrink-0"
                  type="checkbox"
                  checked={confirmed}
                  disabled={busy}
                  onChange={(e) => setConfirmed(e.target.checked)}
                />
                {t("data.agree")}
              </label>
            </>
          ) : (
            <p>{t("data.export")}</p>
          )}
          {failed && <p role="alert">{t("data.failed")}</p>}
          <Button
            className={
              "w-full " +
              (action === "delete" ? "bg-destructive text-white hover:bg-destructive/90" : "")
            }
            disabled={busy || (action === "delete" && !confirmed)}
            onClick={() => void execute()}
          >
            {busy ? t("data.wait") : action === "delete" ? t("data.verify") : title}
          </Button>
          <Button className="w-full" variant="soft" disabled={busy} onClick={close}>
            {t("acct.cancel")}
          </Button>
        </div>
      </BottomSheet>
    </div>
  );
}
