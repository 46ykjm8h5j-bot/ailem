import { useState } from "react";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ailem/primitives";
import { BrandLogo } from "@/components/ailem/BrandLogo";
import { LanguagePicker } from "@/components/ailem/LanguagePicker";
import { Sticker } from "@/features/stickers/Sticker";
import { useT } from "@/i18n";
import { cn } from "@/lib/utils";

interface WelcomeViewProps {
  onStart: () => void;
  onSignIn: () => void;
  onJoin: () => void;
  onDemo?: () => void;
}

export function WelcomeView({ onStart, onSignIn, onJoin, onDemo }: WelcomeViewProps) {
  const { t } = useT();
  const [cardIndex, setCardIndex] = useState(0);

  const cards = [
    {
      sticker: "house",
      titleKey: "ob.intro.card1.title",
      subKey: "ob.intro.card1.sub",
      bg: "bg-[#eaf6ee]",
    },
    {
      sticker: "phone",
      titleKey: "ob.intro.card2.title",
      subKey: "ob.intro.card2.sub",
      bg: "bg-[#edf8f1]",
    },
    {
      sticker: "well_done",
      titleKey: "ob.intro.card3.title",
      subKey: "ob.intro.card3.sub",
      bg: "bg-[#f4fbf6]",
    },
  ] as const;

  return (
    <div className="flex min-h-full flex-1 flex-col justify-between py-4">
      <div className="flex items-center justify-between">
        <BrandLogo size={36} />
        <div className="flex items-center gap-2">
          <LanguagePicker />
        </div>
      </div>

      <div className="my-auto flex flex-col items-center py-6 text-center">
        <div className="relative mb-8 flex h-32 w-full max-w-xs items-center justify-center">
          <div className="absolute -left-2 top-2">
            <div className="flex size-14 items-center justify-center rounded-3xl bg-white shadow-soft">
              <Sticker name="house" size={32} />
            </div>
          </div>
          <div className="absolute right-4 -top-2">
            <div className="flex size-14 items-center justify-center rounded-3xl bg-white shadow-soft">
              <Sticker name="heart" size={32} />
            </div>
          </div>
          <div className="absolute bottom-2 left-10">
            <div className="flex size-12 items-center justify-center rounded-2xl bg-white shadow-soft">
              <Sticker name="car" size={28} />
            </div>
          </div>
          <div className="absolute -bottom-2 right-12">
            <div className="flex size-14 items-center justify-center rounded-3xl bg-white shadow-soft">
              <Sticker name="hug" size={32} />
            </div>
          </div>
          <div className="flex size-20 items-center justify-center rounded-[32px] bg-forest text-white shadow-soft">
            <Sticker name="clover" size={44} />
          </div>
        </div>

        <div
          className={cn(
            "w-full max-w-sm rounded-[32px] p-6 shadow-soft transition-all duration-300",
            cards[cardIndex].bg,
          )}
        >
          <div className="mb-4 flex justify-center">
            <div className="flex size-20 items-center justify-center rounded-full bg-white shadow-soft">
              <Sticker name={cards[cardIndex].sticker} size={52} />
            </div>
          </div>
          <h2 className="text-xl font-extrabold text-ink tracking-tight">
            {t(cards[cardIndex].titleKey)}
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            {t(cards[cardIndex].subKey)}
          </p>
        </div>

        <div className="mt-5 flex items-center justify-center gap-2">
          {cards.map((_, idx) => (
            <button
              key={idx}
              type="button"
              aria-label={`Card ${idx + 1}`}
              onClick={() => setCardIndex(idx)}
              className={cn(
                "h-2 rounded-full transition-all duration-300",
                idx === cardIndex ? "w-6 bg-forest" : "w-2 bg-surface-strong",
              )}
            />
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-3 pb-2">
        <Button
          onClick={onStart}
          className="pressable min-h-14 w-full rounded-2xl bg-forest text-[16px] font-bold text-white shadow-soft hover:bg-forest/90 active:scale-[0.97]"
        >
          {t("ob.create")}
          <ArrowRight className="ml-2 size-5" />
        </Button>
        <Button
          variant="soft"
          onClick={onSignIn}
          className="pressable min-h-14 w-full rounded-2xl bg-surface-strong text-[16px] font-bold text-ink hover:bg-surface active:scale-[0.97]"
        >
          {t("ob.signIn")}
        </Button>
        <div className="mt-1 flex items-center justify-center gap-4 text-sm font-semibold">
          <button
            type="button"
            onClick={onJoin}
            className="pressable text-forest hover:underline active:scale-[0.97]"
          >
            {t("ob.join")}
          </button>
          {onDemo && (
            <button
              type="button"
              onClick={onDemo}
              className="pressable text-muted-foreground hover:underline active:scale-[0.97]"
            >
              {t("ob.demo")}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
