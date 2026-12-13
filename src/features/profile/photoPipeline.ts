/**
 * Client-side 256x256 JPEG avatar encoding pipeline (Starter tier, no Storage).
 *
 * - Center-crops any image to a square and redraws onto a fresh 256x256 <canvas>,
 *   which strips all EXIF metadata (GPS, camera info, orientation tags).
 * - Steps JPEG quality down until the resulting base64 data URL is <= 100,000 chars
 *   (well below the 120,000-char Firestore security rule ceiling).
 * - Computes safe avatar version numbers:
 *     - First upload (document create): Math.floor(Date.now() / 1000)
 *       (and strictly > lastKnownVersion if re-creating within the same second).
 *     - Subsequent update (document exists): previousVersion + 1 (exact +1 rule).
 */

export const AVATAR_OUTPUT_SIZE = 256 as const;
export const AVATAR_MAX_DATA_URL_CHARS = 100_000;
export const AVATAR_RULE_LIMIT_CHARS = 120_000;
export const AVATAR_MIN_VERSION = 1;
export const AVATAR_MAX_VERSION = 4_000_000_000;
export const AVATAR_JPEG_PREFIX = "data:image/jpeg;base64,";
export const AVATAR_QUALITY_STEPS = [0.85, 0.78, 0.7, 0.62, 0.54, 0.45, 0.36, 0.28, 0.2] as const;

export type PhotoPipelineErrorCode =
  "invalid_image_type" | "decode_failed" | "canvas_unavailable" | "too_large" | "version_overflow";

export class PhotoPipelineError extends Error {
  readonly code: PhotoPipelineErrorCode;

  constructor(code: PhotoPipelineErrorCode, message?: string) {
    super(message ?? code);
    this.name = "PhotoPipelineError";
    this.code = code;
  }
}

export interface SquareCropRect {
  sx: number;
  sy: number;
  sSize: number;
}

/**
 * Computes a centered square cover-crop rectangle from natural image dimensions.
 */
export function computeSquareCoverCrop(
  naturalWidth: number,
  naturalHeight: number,
): SquareCropRect {
  if (
    !Number.isFinite(naturalWidth) ||
    !Number.isFinite(naturalHeight) ||
    naturalWidth <= 0 ||
    naturalHeight <= 0
  ) {
    throw new PhotoPipelineError("decode_failed", "Image has invalid dimensions");
  }
  const sSize = Math.min(naturalWidth, naturalHeight);
  const sx = Math.floor((naturalWidth - sSize) / 2);
  const sy = Math.floor((naturalHeight - sSize) / 2);
  return { sx, sy, sSize };
}

/**
 * Validates that a data URL conforms to the memberAvatars Firestore schema.
 */
export function isValidAvatarJpegDataUrl(
  value: unknown,
  maxChars: number = AVATAR_RULE_LIMIT_CHARS,
): value is string {
  return (
    typeof value === "string" &&
    value.length >= AVATAR_JPEG_PREFIX.length + 1 &&
    value.length <= maxChars &&
    value.startsWith(AVATAR_JPEG_PREFIX)
  );
}

/**
 * Computes the next memberAvatars.version / member.avatar.photo_version.
 *
 * - When the memberAvatars document ALREADY exists (`existingDocVersion` is an int >= 1):
 *   returns `existingDocVersion + 1` (enforced by Firestore rules on update).
 * - When creating a new memberAvatars document (`existingDocVersion` is null/undefined):
 *   returns `Math.floor(nowMs / 1000)` on first upload, or at least `lastKnownVersion + 1`
 *   if re-creating after deletion within the same second so cached versions never collide.
 */
export function computeNextAvatarVersion(
  existingDocVersion: number | null | undefined,
  nowMs: number = Date.now(),
  lastKnownVersion?: number | null,
): number {
  if (
    typeof existingDocVersion === "number" &&
    Number.isInteger(existingDocVersion) &&
    existingDocVersion >= AVATAR_MIN_VERSION
  ) {
    const next = existingDocVersion + 1;
    if (next > AVATAR_MAX_VERSION) {
      throw new PhotoPipelineError("version_overflow", "Avatar version exceeded maximum");
    }
    return next;
  }

  const timestampVersion = Math.max(AVATAR_MIN_VERSION, Math.floor(nowMs / 1000));
  const minAfterDelete =
    typeof lastKnownVersion === "number" &&
    Number.isInteger(lastKnownVersion) &&
    lastKnownVersion >= AVATAR_MIN_VERSION
      ? lastKnownVersion + 1
      : AVATAR_MIN_VERSION;

  const chosen = Math.max(timestampVersion, minAfterDelete);
  if (chosen > AVATAR_MAX_VERSION) {
    throw new PhotoPipelineError("version_overflow", "Avatar version exceeded maximum");
  }
  return chosen;
}

export interface EncodedAvatarResult {
  dataUrl: string;
  width: typeof AVATAR_OUTPUT_SIZE;
  quality: number;
  byteEstimate: number;
}

export interface EncodeAvatarOptions {
  maxChars?: number;
  qualitySteps?: readonly number[];
  /** Optional injectable canvas factory for deterministic unit tests. */
  createCanvas?: (width: number, height: number) => HTMLCanvasElement;
  /** Optional injectable image decoder for deterministic unit tests. */
  decodeImage?: (blob: Blob) => Promise<{
    source: CanvasImageSource;
    width: number;
    height: number;
    cleanup?: () => void;
  }>;
}

async function defaultDecodeImage(blob: Blob): Promise<{
  source: CanvasImageSource;
  width: number;
  height: number;
  cleanup?: () => void;
}> {
  if (typeof createImageBitmap === "function") {
    try {
      const bitmap = await createImageBitmap(blob);
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        cleanup: () => {
          try {
            bitmap.close();
          } catch {
            // ignore
          }
        },
      };
    } catch {
      // Fall through to HTMLImageElement decoding
    }
  }

  if (typeof Image === "undefined" || typeof URL === "undefined") {
    throw new PhotoPipelineError("decode_failed", "Image decoding is unavailable");
  }

  const objectUrl = URL.createObjectURL(blob);
  return await new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      resolve({
        source: img,
        width: img.naturalWidth || img.width,
        height: img.naturalHeight || img.height,
        cleanup: () => URL.revokeObjectURL(objectUrl),
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new PhotoPipelineError("decode_failed", "Could not decode image"));
    };
    img.src = objectUrl;
  });
}

function defaultCreateCanvas(width: number, height: number): HTMLCanvasElement {
  if (typeof document === "undefined") {
    throw new PhotoPipelineError("canvas_unavailable", "Canvas requires a browser document");
  }
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

/**
 * Converts a user-selected or cropped image Blob/File into a clean 256x256 JPEG data URL
 * (EXIF stripped via canvas redraw) strictly bounded to <= 100,000 characters.
 */
export async function encodeAvatarToJpegDataUrl(
  blob: Blob,
  options: EncodeAvatarOptions = {},
): Promise<EncodedAvatarResult> {
  if (!blob || !(blob instanceof Blob)) {
    throw new PhotoPipelineError("invalid_image_type", "Expected a Blob or File");
  }
  if (blob.type && !blob.type.toLowerCase().startsWith("image/")) {
    throw new PhotoPipelineError(
      "invalid_image_type",
      `Unsupported avatar MIME type: ${blob.type}`,
    );
  }

  const maxChars = Math.min(options.maxChars ?? AVATAR_MAX_DATA_URL_CHARS, AVATAR_RULE_LIMIT_CHARS);
  const qualitySteps = options.qualitySteps ?? AVATAR_QUALITY_STEPS;
  const decode = options.decodeImage ?? defaultDecodeImage;
  const makeCanvas = options.createCanvas ?? defaultCreateCanvas;

  const decoded = await decode(blob);
  try {
    const { sx, sy, sSize } = computeSquareCoverCrop(decoded.width, decoded.height);
    const canvas = makeCanvas(AVATAR_OUTPUT_SIZE, AVATAR_OUTPUT_SIZE);
    canvas.width = AVATAR_OUTPUT_SIZE;
    canvas.height = AVATAR_OUTPUT_SIZE;

    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new PhotoPipelineError("canvas_unavailable", "2D canvas context unavailable");
    }

    // Fill white background so transparent PNGs flatten cleanly into JPEG with no EXIF retained
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, AVATAR_OUTPUT_SIZE, AVATAR_OUTPUT_SIZE);
    ctx.imageSmoothingEnabled = true;
    if ("imageSmoothingQuality" in ctx) {
      ctx.imageSmoothingQuality = "high";
    }
    ctx.drawImage(
      decoded.source,
      sx,
      sy,
      sSize,
      sSize,
      0,
      0,
      AVATAR_OUTPUT_SIZE,
      AVATAR_OUTPUT_SIZE,
    );

    for (const quality of qualitySteps) {
      const dataUrl = canvas.toDataURL("image/jpeg", quality);
      if (isValidAvatarJpegDataUrl(dataUrl, maxChars)) {
        const base64Len = dataUrl.length - AVATAR_JPEG_PREFIX.length;
        const byteEstimate = Math.floor((base64Len * 3) / 4);
        return {
          dataUrl,
          width: AVATAR_OUTPUT_SIZE,
          quality,
          byteEstimate,
        };
      }
    }

    throw new PhotoPipelineError(
      "too_large",
      `Encoded JPEG exceeded ${maxChars} characters at minimum quality`,
    );
  } finally {
    decoded.cleanup?.();
  }
}
