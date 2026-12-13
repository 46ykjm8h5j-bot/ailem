import { useState } from "react";
import { Phone, Plus, Trash2, Edit2, AlertTriangle, Check, X, Lock } from "lucide-react";
import { BottomSheet } from "@/components/ailem/BottomSheet";
import { Sticker } from "@/features/stickers/Sticker";
import { Button } from "@/components/ailem/primitives";
import { sanitizeTelHref } from "@/features/safety/logic";
import { useT } from "@/i18n";
import type { EmergencyContact } from "./types";

export interface EmergencyContactsProps {
  open: boolean;
  onClose: () => void;
  contacts: EmergencyContact[];
  onAddContact: (contact: Omit<EmergencyContact, "id">) => Promise<void>;
  onUpdateContact: (id: string, contact: Partial<EmergencyContact>) => Promise<void>;
  onDeleteContact: (id: string) => Promise<void>;
  /** Non-adult members can view and call emergency contacts, but cannot edit them. */
  readOnly?: boolean;
}

export function EmergencyContacts({
  open,
  onClose,
  contacts,
  onAddContact,
  onUpdateContact,
  onDeleteContact,
  readOnly = false,
}: EmergencyContactsProps) {
  const { t } = useT();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [isAdding, setIsAdding] = useState(false);
  const [name, setName] = useState("");
  const [relationship, setRelationship] = useState("");
  const [phone, setPhone] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const startAdd = () => {
    setName("");
    setRelationship("");
    setPhone("");
    setEditingId(null);
    setIsAdding(true);
  };

  const startEdit = (c: EmergencyContact) => {
    setName(c.name);
    setRelationship(c.relationship);
    setPhone(c.phone);
    setEditingId(c.id);
    setIsAdding(false);
  };

  const cancelForm = () => {
    setIsAdding(false);
    setEditingId(null);
    setName("");
    setRelationship("");
    setPhone("");
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly || !name.trim() || !phone.trim() || isSubmitting) return;

    setIsSubmitting(true);
    setErrorMsg(null);
    try {
      const fallbackRel = t("profile.family.roleAdult");
      if (isAdding) {
        await onAddContact({
          name: name.trim(),
          relationship: relationship.trim() || fallbackRel,
          phone: phone.trim(),
        });
      } else if (editingId) {
        await onUpdateContact(editingId, {
          name: name.trim(),
          relationship: relationship.trim() || fallbackRel,
          phone: phone.trim(),
        });
      }
      cancelForm();
    } catch {
      setErrorMsg(t("profile.error.saveFailed"));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (readOnly) return;
    setIsSubmitting(true);
    setErrorMsg(null);
    try {
      await onDeleteContact(id);
      setConfirmDeleteId(null);
    } catch {
      setErrorMsg(t("profile.error.saveFailed"));
    } finally {
      setIsSubmitting(false);
    }
  };

  const isFormOpen = !readOnly && (isAdding || editingId !== null);

  return (
    <BottomSheet
      open={open}
      onClose={() => {
        cancelForm();
        setConfirmDeleteId(null);
        onClose();
      }}
      label={t("profile.emergency.title")}
      initial="full"
    >
      <div className="flex flex-col gap-4 pb-4">
        <div>
          <h2 className="text-xl font-extrabold tracking-tight text-ink">
            {t("profile.emergency.title")}
          </h2>
          {/* Prominent 112 guidance */}
          <div className="mt-2.5 flex items-center gap-2 rounded-2xl bg-amber-500/10 p-3 text-amber-900">
            <AlertTriangle className="size-4 shrink-0 text-amber-600" />
            <p className="text-xs font-semibold">{t("profile.emergency.subtitle")}</p>
          </div>
        </div>

        {errorMsg && (
          <p role="alert" className="text-center text-xs font-semibold text-destructive">
            {errorMsg}
          </p>
        )}

        {/* Delete Confirmation Sheet */}
        {!readOnly && confirmDeleteId && (
          <div className="rounded-2xl border border-destructive/20 bg-destructive/5 p-4 flex flex-col gap-3">
            <p className="text-xs font-semibold text-destructive">
              {t("profile.emergency.deleteConfirm")}
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteId(null)}
                className="pressable flex-1 min-h-[40px] rounded-xl bg-surface text-xs font-semibold text-ink"
              >
                {t("m2.cancel")}
              </button>
              <button
                type="button"
                onClick={() => handleDelete(confirmDeleteId)}
                className="pressable flex-1 min-h-[40px] rounded-xl bg-destructive text-xs font-bold text-white shadow-soft"
              >
                {t("m2.delete")}
              </button>
            </div>
          </div>
        )}

        {/* Form: Add / Edit Contact */}
        {isFormOpen ? (
          <form onSubmit={handleSave} className="flex flex-col gap-3 rounded-2xl bg-surface p-4">
            <h3 className="text-sm font-bold text-ink">
              {isAdding ? t("profile.emergency.add") : t("profile.emergency.edit")}
            </h3>

            <div>
              <label
                htmlFor="em-name"
                className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground"
              >
                {t("profile.emergency.name")}
              </label>
              <input
                id="em-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={t("profile.emergency.namePlaceholder")}
                className="mt-1 flex h-11 w-full rounded-xl bg-card px-3 text-sm text-ink outline-none ring-1 ring-border focus:ring-2 focus:ring-forest"
              />
            </div>

            <div>
              <label
                htmlFor="em-rel"
                className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground"
              >
                {t("profile.emergency.relationship")}
              </label>
              <input
                id="em-rel"
                type="text"
                value={relationship}
                onChange={(e) => setRelationship(e.target.value)}
                placeholder={t("profile.emergency.relPlaceholder")}
                className="mt-1 flex h-11 w-full rounded-xl bg-card px-3 text-sm text-ink outline-none ring-1 ring-border focus:ring-2 focus:ring-forest"
              />
            </div>

            <div>
              <label
                htmlFor="em-phone"
                className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground"
              >
                {t("profile.emergency.phone")}
              </label>
              <input
                id="em-phone"
                type="tel"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+994 50 123 45 67"
                className="mt-1 flex h-11 w-full rounded-xl bg-card px-3 text-sm text-ink outline-none ring-1 ring-border focus:ring-2 focus:ring-forest"
              />
            </div>

            <div className="flex items-center gap-2 pt-2">
              <Button
                type="button"
                variant="soft"
                onClick={cancelForm}
                className="flex-1 min-h-[44px] rounded-xl text-xs"
              >
                <X className="size-3.5 mr-1" />
                {t("m2.cancel")}
              </Button>
              <Button
                type="default"
                disabled={!name.trim() || !phone.trim() || isSubmitting}
                className="flex-1 min-h-[44px] rounded-xl bg-forest text-white text-xs font-bold"
              >
                <Check className="size-3.5 mr-1" />
                {t("m2.save")}
              </Button>
            </div>
          </form>
        ) : (
          <>
            {/* Contact List */}
            {contacts.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-3xl bg-surface p-8 text-center">
                <Sticker name="house" size={56} className="mb-3" />
                <h3 className="text-sm font-bold text-ink">{t("profile.emergency.emptyTitle")}</h3>
                <p className="mt-1 max-w-xs text-xs text-muted-foreground leading-relaxed">
                  {t("profile.emergency.emptyBody")}
                </p>
              </div>
            ) : (
              <div className="flex flex-col gap-2.5">
                {contacts.map((contact) => {
                  const telHref = sanitizeTelHref(contact.phone);
                  return (
                    <div
                      key={contact.id}
                      className="flex items-center justify-between gap-3 rounded-2xl bg-surface p-3.5"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-sm font-bold text-ink">
                            {contact.name}
                          </span>
                          <span className="shrink-0 rounded-full bg-forest/10 px-2 py-0.5 text-[10px] font-semibold text-forest">
                            {contact.relationship}
                          </span>
                        </div>
                        <div className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
                          <Phone className="size-3 text-forest" />
                          <span className="font-mono">{contact.phone}</span>
                        </div>
                      </div>

                      <div className="flex items-center gap-1">
                        {telHref && (
                          <a
                            href={telHref}
                            aria-label={`${t("profile.member.call")} ${contact.name}`}
                            className="pressable flex size-9 items-center justify-center rounded-full bg-mint text-forest active:scale-[0.97]"
                          >
                            <Phone className="size-4" />
                          </a>
                        )}
                        {!readOnly && (
                          <>
                            <button
                              type="button"
                              onClick={() => startEdit(contact)}
                              aria-label={`${t("profile.emergency.edit")} ${contact.name}`}
                              className="pressable flex size-9 items-center justify-center rounded-full text-muted-foreground hover:bg-surface-strong hover:text-ink active:scale-[0.97]"
                            >
                              <Edit2 className="size-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(contact.id)}
                              aria-label={`${t("profile.emergency.delete")} ${contact.name}`}
                              className="pressable flex size-9 items-center justify-center rounded-full text-destructive/80 hover:bg-destructive/10 hover:text-destructive active:scale-[0.97]"
                            >
                              <Trash2 className="size-4" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Add Button (adults/owner only) */}
            {readOnly ? (
              <div className="flex items-center justify-center gap-1.5 rounded-2xl bg-surface px-3 py-2.5 text-xs text-muted-foreground">
                <Lock className="size-3.5 shrink-0" />
                <span>{t("profile.emergency.adultsOnly")}</span>
              </div>
            ) : contacts.length < 3 ? (
              <Button
                type="button"
                variant="soft"
                onClick={startAdd}
                className="pressable flex min-h-[50px] w-full items-center justify-center gap-2 rounded-2xl bg-surface font-semibold text-forest hover:bg-surface-strong active:scale-[0.97]"
              >
                <Plus className="size-4" />
                {t("profile.emergency.add")}
              </Button>
            ) : (
              <p className="text-center text-xs text-muted-foreground">
                {t("profile.emergency.maxReached")}
              </p>
            )}
          </>
        )}

        <button
          type="button"
          onClick={onClose}
          className="pressable mt-2 flex min-h-[48px] w-full items-center justify-center rounded-2xl bg-surface-strong text-sm font-semibold text-ink"
        >
          {t("m2.back")}
        </button>
      </div>
    </BottomSheet>
  );
}
