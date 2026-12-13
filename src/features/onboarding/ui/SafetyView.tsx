import { AlertTriangle } from "lucide-react";
import { Button } from "@/components/ailem/primitives";
import { Sticker } from "@/features/stickers/Sticker";
import { useT } from "@/i18n";

interface SafetyViewProps {
  onGotIt: () => void;
}

export function SafetyView({ onGotIt }: SafetyViewProps) {
  const { t } = useT();

  const items = [
    { sticker: "check", title: "Gəldim / Çatdım", text: "Tək toxunuşla ailənizə sağ-salamat çatdığınızı bildirin." },
    { sticker: "pin", title: "Sürətli pinlər", text: "Birbirinizə isti stikerlər və səsli qısa pinlər göndərin." },
    { sticker: "phone", title: "SOS xəbərdarlığı", text: "Təcili vəziyyətdə ailə üzvlərinizə ani siqnal göndərin." },
  ];

  return (
    <div className="flex min-h-full flex-1 flex-col justify-between pb-6">
      <div>
        <div className="mb-6 flex items-center gap-3">
          <div className="flex size-14 items-center justify-center rounded-2xl bg-destructive/10 text-destructive shadow-soft">
            <AlertTriangle className="size-7" />
          </div>
          <div>
            <h1 className="text-[26px] font-extrabold tracking-tight text-ink">
              {t("ob.safety.title")}
            </h1>
            <p className="text-sm text-destructive font-semibold">
              {t("profile.emergency.subtitle")}
            </p>
          </div>
        </div>

        <div className="flex flex-col gap-3">
          {items.map((item, idx) => (
            <div
              key={idx}
              className="flex items-start gap-4 rounded-[28px] bg-surface p-5 shadow-soft"
            >
              <div className="flex size-14 shrink-0 items-center justify-center rounded-2xl bg-white shadow-soft">
                <Sticker name={item.sticker} size={32} />
              </div>
              <div>
                <h3 className="font-bold text-ink text-base">{item.title}</h3>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{item.text}</p>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="mt-6">
        <Button
          onClick={onGotIt}
          className="pressable min-h-14 w-full rounded-2xl bg-forest font-bold text-white shadow-soft hover:bg-forest/90 active:scale-[0.97]"
        >
          Aydındır
        </Button>
      </div>
    </div>
  );
}
