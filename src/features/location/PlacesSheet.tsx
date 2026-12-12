import { useState } from "react";
import { Briefcase, Home, MapPin, Pencil, Plus, School, Search, Trash2, X } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { BottomSheet } from "@/components/ailem/BottomSheet";
import { Button, IconButton } from "@/components/ailem/primitives";
import { AccountField } from "@/features/account/UI";
import { useT } from "@/i18n";
import type { PlaceKind, SavedPlaceRow } from "@/integrations/firebase/types";
import { searchAddress } from "./geocoding.functions";
import type { GeocodePlace } from "./geocoding";
import { deleteSavedPlace, saveSavedPlace, savedPlaceSchema } from "./location.functions";

const placeIcons: Record<PlaceKind, typeof Home> = {
  home: Home,
  school: School,
  work: Briefcase,
  other: MapPin,
};

const kindLabelKey: Record<
  PlaceKind,
  "map.place.home" | "map.place.school" | "map.place.work" | "cal.other"
> = {
  home: "map.place.home",
  school: "map.place.school",
  work: "map.place.work",
  other: "cal.other",
};

type FormState = {
  id?: string;
  name: string;
  kind: PlaceKind;
  radius: string;
  lat: number | null;
  lng: number | null;
  addressText: string;
};

const emptyForm = (): FormState => ({
  name: "",
  kind: "home",
  radius: "150",
  lat: null,
  lng: null,
  addressText: "",
});

export function PlacesSheet({
  open,
  close,
  places,
  isAdult,
  userId,
}: {
  open: boolean;
  close: () => void;
  places: SavedPlaceRow[];
  isAdult: boolean;
  userId: string;
}) {
  const { t } = useT();
  const qc = useQueryClient();

  const [mode, setMode] = useState<"list" | "edit">("list");
  const [form, setForm] = useState<FormState>(emptyForm);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<GeocodePlace[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<null | "none" | "limit" | "unavailable">(null);
  const [saveError, setSaveError] = useState<null | "invalid" | "save">(null);
  const [saving, setSaving] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const resetFormState = () => {
    setForm(emptyForm());
    setSearchQuery("");
    setSearchResults([]);
    setSearchError(null);
    setSaveError(null);
    setMode("list");
  };

  const handleClose = () => {
    resetFormState();
    setConfirmDeleteId(null);
    close();
  };

  const openNew = () => {
    if (!isAdult) return;
    setForm(emptyForm());
    setSearchQuery("");
    setSearchResults([]);
    setSearchError(null);
    setSaveError(null);
    setMode("edit");
  };

  const openEdit = (p: SavedPlaceRow) => {
    if (!isAdult) return;
    setForm({
      id: p.id,
      name: p.name,
      kind: p.kind,
      radius: String(p.radius_m),
      lat: p.lat,
      lng: p.lng,
      addressText: p.address_text,
    });
    setSearchQuery(p.address_text);
    setSearchResults([]);
    setSearchError(null);
    setSaveError(null);
    setMode("edit");
  };

  async function runSearch() {
    const clean = searchQuery.trim();
    if (clean.length < 2) {
      setSearchResults([]);
      setSearchError("none");
      return;
    }
    setSearching(true);
    setSearchError(null);
    try {
      const res = await searchAddress({ data: { query: clean } });
      if (!res.ok) {
        setSearchResults([]);
        setSearchError(res.error === "limit" ? "limit" : "unavailable");
        return;
      }
      setSearchResults(res.results);
      if (res.results.length === 0) {
        setSearchError("none");
      }
    } catch {
      setSearchResults([]);
      setSearchError("unavailable");
    } finally {
      setSearching(false);
    }
  }

  function pickSearchResult(place: GeocodePlace) {
    setForm((prev) => ({
      ...prev,
      name: prev.name.trim() ? prev.name : place.name.slice(0, 60),
      lat: place.lat,
      lng: place.lng,
      addressText: place.label.slice(0, 240),
    }));
    setSearchResults([]);
    setSearchError(null);
    setSaveError(null);
  }

  async function submitPlace(e: React.FormEvent) {
    e.preventDefault();
    if (!isAdult) return;
    const radiusNum = Number(form.radius);
    if (form.lat === null || form.lng === null) {
      setSaveError("invalid");
      return;
    }
    const candidate = {
      ...(form.id ? { id: form.id } : {}),
      name: form.name,
      kind: form.kind,
      lat: form.lat,
      lng: form.lng,
      radius_m: radiusNum,
      address_text: form.addressText,
    };
    const parsed = savedPlaceSchema.safeParse(candidate);
    if (!parsed.success) {
      setSaveError("invalid");
      return;
    }
    setSaving(true);
    setSaveError(null);
    try {
      const res = await saveSavedPlace(parsed.data);
      if (!res.ok) {
        setSaveError(res.error === "invalid" ? "invalid" : "save");
        return;
      }
      await qc.invalidateQueries({ queryKey: ["location", userId] });
      resetFormState();
    } catch {
      setSaveError("save");
    } finally {
      setSaving(false);
    }
  }

  async function confirmRemove() {
    if (!confirmDeleteId || !isAdult) return;
    setSaving(true);
    setSaveError(null);
    try {
      const res = await deleteSavedPlace(confirmDeleteId);
      if (!res.ok) {
        setSaveError("save");
        return;
      }
      await qc.invalidateQueries({ queryKey: ["location", userId] });
      setConfirmDeleteId(null);
    } catch {
      setSaveError("save");
    } finally {
      setSaving(false);
    }
  }

  return (
    <BottomSheet open={open} onClose={handleClose} label={t("map.places")} initial="full">
      <div className="space-y-4 px-5 pb-8">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-xl font-extrabold text-ink">{t("map.places")}</h2>
          <div className="flex items-center gap-2">
            {isAdult && mode === "list" && (
              <IconButton icon={Plus} label={t("map.addPlace")} onClick={openNew} />
            )}
            <IconButton icon={X} label={t("sheet.close")} onClick={handleClose} />
          </div>
        </div>

        {!isAdult && (
          <p className="rounded-2xl bg-surface p-3 text-xs text-muted-foreground">
            {t("loc.places.adultOnly")}
          </p>
        )}

        {mode === "list" ? (
          <>
            {places.length === 0 ? (
              <p className="py-6 text-sm text-muted-foreground">{t("loc.places.empty")}</p>
            ) : (
              <ul className="divide-y divide-hairline">
                {places.map((p) => {
                  const Icon = placeIcons[p.kind];
                  return (
                    <li key={p.id} className="flex items-start justify-between gap-3 py-3">
                      <div className="flex min-w-0 flex-1 items-start gap-3">
                        <span className="mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-2xl bg-mint text-forest">
                          <Icon className="size-4" aria-hidden />
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-bold text-ink">{p.name}</p>
                          <p className="text-xs text-muted-foreground">
                            {t(kindLabelKey[p.kind])} ·{" "}
                            {t("loc.places.radiusValue").replace("{n}", String(p.radius_m))}
                          </p>
                          {p.address_text && (
                            <p className="mt-1 break-words text-xs text-muted-foreground">
                              {p.address_text}
                            </p>
                          )}
                        </div>
                      </div>
                      {isAdult && (
                        <div className="flex shrink-0 items-center gap-1">
                          <IconButton
                            icon={Pencil}
                            label={`${t("m2.edit")}: ${p.name}`}
                            onClick={() => openEdit(p)}
                          />
                          <IconButton
                            icon={Trash2}
                            label={`${t("m2.delete")}: ${p.name}`}
                            onClick={() => setConfirmDeleteId(p.id)}
                          />
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}

            {isAdult && (
              <Button variant="soft" className="w-full" icon={Plus} onClick={openNew}>
                {t("map.addPlace")}
              </Button>
            )}

            {confirmDeleteId && isAdult && (
              <div className="rounded-2xl bg-surface p-4">
                <p className="text-sm font-semibold text-ink">{t("loc.places.confirmDelete")}</p>
                <div className="mt-3 flex gap-2">
                  <Button variant="soft" onClick={() => setConfirmDeleteId(null)} disabled={saving}>
                    {t("loc.cancel")}
                  </Button>
                  <Button onClick={() => void confirmRemove()} disabled={saving}>
                    {t("m2.delete")}
                  </Button>
                </div>
              </div>
            )}

            {saveError === "save" && (
              <p role="alert" className="text-sm text-destructive">
                {t("loc.saveError")}
              </p>
            )}
          </>
        ) : (
          <form className="space-y-4" onSubmit={(e) => void submitPlace(e)}>
            <div className="space-y-2 rounded-2xl bg-surface p-3">
              <AccountField
                label={t("loc.places.searchLabel")}
                value={searchQuery}
                placeholder={t("loc.places.searchPlaceholder")}
                maxLength={200}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
              <Button
                type="button"
                variant="soft"
                icon={Search}
                disabled={searching || searchQuery.trim().length < 2}
                onClick={() => void runSearch()}
              >
                {searching ? t("loc.places.searching") : t("loc.places.searchBtn")}
              </Button>
              {searchError === "none" && (
                <p className="text-xs text-muted-foreground">{t("loc.places.noResults")}</p>
              )}
              {searchError === "limit" && (
                <p role="alert" className="text-xs text-destructive">
                  {t("loc.places.searchLimit")}
                </p>
              )}
              {searchError === "unavailable" && (
                <p role="alert" className="text-xs text-destructive">
                  {t("loc.places.searchError")}
                </p>
              )}
              {searchResults.length > 0 && (
                <ul className="max-h-48 divide-y divide-hairline overflow-y-auto rounded-2xl bg-card px-3">
                  {searchResults.map((res) => (
                    <li key={res.id}>
                      <button
                        type="button"
                        className="w-full py-2.5 text-left"
                        onClick={() => pickSearchResult(res)}
                      >
                        <p className="text-sm font-semibold text-ink">{res.name}</p>
                        <p className="text-xs text-muted-foreground">{res.label}</p>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div>
              <p className="mb-1 text-xs font-semibold text-muted-foreground">
                {t("loc.places.addressLabel")}
              </p>
              <p className="rounded-2xl bg-surface px-4 py-3 text-sm text-ink">
                {form.lat !== null && form.lng !== null
                  ? form.addressText || `${form.lat.toFixed(5)}, ${form.lng.toFixed(5)}`
                  : t("loc.places.pickHint")}
              </p>
            </div>

            <AccountField
              label={t("loc.places.nameLabel")}
              value={form.name}
              required
              minLength={1}
              maxLength={60}
              onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
            />

            <label className="block text-sm font-semibold">
              {t("loc.places.typeLabel")}
              <select
                aria-label={t("loc.places.typeLabel")}
                className="mt-2 min-h-12 w-full rounded-full bg-surface px-4 text-base text-ink"
                value={form.kind}
                onChange={(e) => setForm((p) => ({ ...p, kind: e.target.value as PlaceKind }))}
              >
                {(["home", "school", "work", "other"] as const).map((k) => (
                  <option key={k} value={k}>
                    {t(kindLabelKey[k])}
                  </option>
                ))}
              </select>
            </label>

            <AccountField
              label={t("loc.places.radiusLabel")}
              type="number"
              min={50}
              max={500}
              step={10}
              required
              value={form.radius}
              onChange={(e) => setForm((p) => ({ ...p, radius: e.target.value }))}
            />

            {saveError === "invalid" && (
              <p role="alert" className="text-sm text-destructive">
                {t("loc.places.invalid")}
              </p>
            )}
            {saveError === "save" && (
              <p role="alert" className="text-sm text-destructive">
                {t("loc.saveError")}
              </p>
            )}

            <div className="flex gap-3 pt-1">
              <Button type="button" variant="soft" onClick={resetFormState} disabled={saving}>
                {t("loc.cancel")}
              </Button>
              <Button type="submit" disabled={saving}>
                {t("m2.save")}
              </Button>
            </div>
          </form>
        )}
      </div>
    </BottomSheet>
  );
}
