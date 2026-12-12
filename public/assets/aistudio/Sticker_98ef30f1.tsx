import { EMOJI_FALLBACK, stickerDataUri } from "./ailemStickers";

type Props = {
  /** ping type (e.g. "hug") or status key (e.g. "status_home") */
  name: string;
  size?: number;
  className?: string;
  style?: React.CSSProperties;
};

/** Decorative AILEM sticker. The parent button/row must carry the real text label. */
export function Sticker({ name, size = 28, className, style }: Props) {
  const src = stickerDataUri(name);
  if (!src) {
    return (
      <span
        aria-hidden="true"
        className={className}
        style={{ fontSize: size * 0.85, lineHeight: 1, ...style }}
      >
        {EMOJI_FALLBACK[name] ?? ""}
      </span>
    );
  }
  return (
    <img
      src={src}
      alt=""
      aria-hidden="true"
      width={size}
      height={size}
      draggable={false}
      className={className}
      style={{ display: "inline-block", userSelect: "none", pointerEvents: "none", ...style }}
    />
  );
}

export default Sticker;
