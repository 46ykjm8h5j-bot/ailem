import { useState } from "react";
import { ShieldCheck, Check } from "lucide-react";
import { Button } from "@/components/ailem/primitives";
import { Sticker } from "@/features/stickers/Sticker";
import { useT } from "@/i18n";

interface PermissionsViewProps {
  onGrant: () => void;
  onSkip: () => void;
}

export function PermissionsView({ onGrant, onSkip }: PermissionsViewProps) {
  const { t } = useT();
  const [granted, setGranted] = useState(false);

  const handleRequest = () => {
    setGranted(true);
    setTimeout(() => {
      onGrant();
    }, 600);
  };

  return (
    <div className="flex min-h-full flex-1 flex-col justify-between pb-6">
      <div>
        <div className="mb-6 flex items-center gap-3">
          <div className="flex size-14 items-center justify-center rounded-2xl bg-mint text-forest shadow-soft">
            <Sticker name="pin" size={32} />
          </div>
          <div>
            <h1 className="text-[26px] font-extrabold tracking-tight text-ink">
              Məkan icazəsi
            </h1>
            <p className="text-sm text-muted-foreground">Könüllü və şəffaf</p>
          </div>
        </div>

        <div className="rounded-[28px] bg-surface p-6 shadow-soft">
          <p className="text-[15px] leading-relaxed text-ink font-medium">
            {t("ob.perms.locationHonest")}
          </p>
          <ul className="mt-4 flex flex-col gap-2.5">
            <li className="flex items-center gap-2 text-sm text-muted-foreground">
              <ShieldCheck className="size-4 text-forest shrink-0" />
              <span>Kimlərin görəcəyini siz seçirsiniz</span>
            </li>
            <li className="flex items-center gap-2 text-sm text-muted-foreground">
              <ShieldCheck className="size-4 text-forest shrink-0" />
              <span>İstənilən vaxt pauza edə bilərsiniz</span>
            </li>
          </ul>
        </div>
      </div>

      <div className="flex flex-col gap-3">
        <Button
          onClick={handleRequest}
          disabled={granted}
          className="pressable min-h-14 w-full rounded-2xl bg-forest font-bold text-white shadow-soft hover:bg-forest/90 active:scale-[0.97]"
        >
          {granted ? (
            <>
              <Check className="mr-2 size-5" />
              İcazə verildi
            </>
          ) : (
            "Məkan icazəsini ver"
          )}
        </Button>
        <button
          type="button"
          onClick={onSkip}
          className="pressable min-h-11 text-center text-sm font-semibold text-forest hover:underline"
        >
          {t("ob.skip")}
        </button>
      </div>
    </div>
  );
}
