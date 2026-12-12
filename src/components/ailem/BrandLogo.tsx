import { useT } from "@/i18n";
import { cn } from "@/lib/utils";

export const AILEM_LOGO_SRC = "/assets/aistudio/ailem-app-icon-1024_e6816195.png";

export function BrandLogo({ size = 36, className }: { size?: number; className?: string }) {
  const { t } = useT();
  return (
    <img
      src={AILEM_LOGO_SRC}
      alt={t("acct.brand")}
      width={size}
      height={size}
      decoding="async"
      draggable={false}
      style={{ width: size, height: size }}
      className={cn(
        "shrink-0 rounded-full object-cover shadow-soft ring-1 ring-forest/10 select-none",
        className,
      )}
    />
  );
}
