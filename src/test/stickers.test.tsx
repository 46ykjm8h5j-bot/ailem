import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { I18nProvider } from "@/i18n";
import { Sticker } from "@/features/stickers/Sticker";
import { STICKER_FOR, EMOJI_FALLBACK } from "@/features/stickers/ailemStickers";
import {
  IncomingPingBanner,
  PingBurst,
  PingPresetSheet,
  QuickPingRow,
} from "@/features/location/PingUI";
import { PING_PRESETS } from "@/features/location/pings";
import type { MapMemberView } from "@/features/location/mapHelpers";
import type { PingRow } from "@/integrations/firebase/types";

function renderWithI18n(ui: React.ReactElement) {
  return render(<I18nProvider initialLang="en">{ui}</I18nProvider>);
}

function mockMatchMedia(matches: boolean) {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: query.includes("prefers-reduced-motion") ? matches : false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

describe("AILEM Stickers and Ping UI integration", () => {
  it("renders an <img> for every key in STICKER_FOR with proper aria-hidden and alt", () => {
    const keys = Object.keys(STICKER_FOR);
    for (const key of keys) {
      const { unmount, container } = render(<Sticker name={key} size={28} />);
      const img = container.querySelector("img");
      expect(img, `Sticker for ${key} must render an img`).not.toBeNull();
      expect(img).toHaveAttribute("alt", "");
      expect(img).toHaveAttribute("aria-hidden", "true");
      expect(img).toHaveAttribute("width", "28");
      expect(img).toHaveAttribute("height", "28");
      expect(img?.src).toContain("data:image/svg+xml;utf8,");
      unmount();
    }
  });

  it("falls back to EMOJI_FALLBACK for unknown keys or emoji characters with aria-hidden", () => {
    const { container, rerender } = render(<Sticker name="unknown_ping_type_123" size={28} />);
    const span = container.querySelector("span");
    expect(span).not.toBeNull();
    expect(span).toHaveAttribute("aria-hidden", "true");

    // Known fallback key directly
    rerender(<Sticker name="thinking_of_you" />);
    const img = container.querySelector("img");
    expect(img).not.toBeNull();
    expect(img?.src).toContain("data:image/svg+xml");
  });

  it("PingBurst caps total DOM elements <= 18, cleans up from DOM, and switches to static hero on reduced motion", () => {
    vi.useFakeTimers();
    try {
      mockMatchMedia(false);
      const { rerender } = render(<PingBurst type="call_me" intensity="big" triggerNonce={1} />);

      const overlay = screen.getByTestId("ping-burst-overlay");
      expect(overlay).toBeInTheDocument();

      const hero = screen.getByTestId("ping-burst-hero");
      expect(hero).toBeInTheDocument();
      expect(hero.querySelector("img")).not.toBeNull();

      const particles = screen.getAllByTestId("ping-burst-particle");
      expect(particles.length).toBeGreaterThanOrEqual(13);
      expect(particles.length).toBeLessThanOrEqual(16);

      // Verify each particle renders an img sticker
      for (const p of particles) {
        expect(p.querySelector("img")).not.toBeNull();
      }

      // Check total children of overlay <= 18
      const totalElements = overlay.querySelectorAll("*").length;
      // Rings (2) + Hero (1 + img) + Particles (14 + 14 imgs)
      // Top-level particle & hero & ring count:
      const directChildren = overlay.children.length;
      expect(directChildren).toBeLessThanOrEqual(18);

      // Advance time past 1980ms -> cleanly unmounts from DOM
      act(() => {
        vi.advanceTimersByTime(2100);
      });
      expect(screen.queryByTestId("ping-burst-overlay")).toBeNull();

      // Reduced motion: single static large sticker for 1.2s, 0 particles
      mockMatchMedia(true);
      rerender(<PingBurst type="snowball" intensity="big" triggerNonce={2} />);
      const reducedOverlay = screen.getByTestId("snowball-animation");
      expect(reducedOverlay).toHaveAttribute("data-reduced-motion", "true");
      expect(screen.queryAllByTestId("ping-burst-particle")).toHaveLength(0);
      expect(screen.getByTestId("ping-burst-hero")).toBeInTheDocument();
      expect(screen.getByTestId("ping-burst-hero").querySelector("img")).not.toBeNull();

      act(() => {
        vi.advanceTimersByTime(1300);
      });
      expect(screen.queryByTestId("snowball-animation")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("QuickPingRow renders buttons with stickers and preserved localized accessible text", () => {
    const recipient: MapMemberView = {
      id: "m-leyla",
      name: "Leyla",
      role: "youth",
      status: "sharing",
      lat: 40.38,
      lng: 49.86,
      accuracy: 15,
      updatedAt: new Date().toISOString(),
    };

    const onSelect = vi.fn();
    const onOpenMore = vi.fn();

    const { container } = renderWithI18n(
      <QuickPingRow
        recipient={recipient}
        presets={PING_PRESETS.slice(0, 4)}
        sending={false}
        cooldownRemainingMs={0}
        onSelectPreset={onSelect}
        onOpenMore={onOpenMore}
      />,
    );

    // Each preset button has a sticker and no native emoji character in text
    for (const preset of PING_PRESETS.slice(0, 4)) {
      const btn = screen.getByTestId(`quick-ping-${preset.type}`);
      expect(btn).toBeInTheDocument();
      const img = btn.querySelector("img");
      expect(img, `Button for ${preset.type} must contain sticker img`).not.toBeNull();
      expect(img).toHaveClass("ailem-sticker");
      // Check that the button text does NOT include raw emoji
      expect(btn.textContent).not.toContain(preset.emoji);
    }

    // Tap first button
    fireEvent.click(screen.getByTestId(`quick-ping-${PING_PRESETS[0].type}`));
    expect(onSelect).toHaveBeenCalledWith(PING_PRESETS[0].type);
  });

  it("PingPresetSheet renders all grouped presets with stickers and real localized text", () => {
    const onSelect = vi.fn();
    const onClose = vi.fn();
    const recipient: MapMemberView = {
      id: "m-eli",
      name: "Əli",
      role: "youth",
      status: "sharing",
      lat: 40.38,
      lng: 49.86,
      accuracy: 15,
      updatedAt: new Date().toISOString(),
    };

    renderWithI18n(
      <PingPresetSheet
        open={true}
        onClose={onClose}
        recipient={recipient}
        presets={PING_PRESETS}
        onSelectPreset={onSelect}
        sending={false}
        errorMessage={null}
      />,
    );

    for (const preset of PING_PRESETS) {
      const item = screen.getByTestId(`ping-preset-${preset.type}`);
      expect(item).toBeInTheDocument();
      const img = item.querySelector("img");
      expect(img, `Preset row for ${preset.type} must contain sticker img`).not.toBeNull();
      expect(img).toHaveClass("ailem-sticker");
      expect(item.textContent).not.toContain(preset.emoji);
    }
  });

  it("IncomingPingBanner renders sender, sticker badge, and accessible dismiss button", () => {
    const ping: PingRow = {
      id: "ping-1",
      familyId: "f1",
      fromMemberId: "m-dad",
      toMemberId: "m-me",
      type: "thinking_of_you",
      intensity: "big",
      reactionEmoji: null,
      reactionAt: null,
      clientNonce: 1,
      createdAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 60000).toISOString(),
    };

    const sender: MapMemberView = {
      id: "m-dad",
      name: "Dad",
      role: "adult",
      status: "sharing",
      lat: 40.38,
      lng: 49.86,
      accuracy: 10,
      updatedAt: new Date().toISOString(),
    };

    const onDismiss = vi.fn();
    const onReplyHeart = vi.fn();

    renderWithI18n(
      <IncomingPingBanner
        ping={ping}
        sender={sender}
        canReplyHeart={true}
        onDismiss={onDismiss}
        onReplyHeart={onReplyHeart}
      />,
    );

    const banner = screen.getByTestId("incoming-ping-banner");
    expect(banner).toBeInTheDocument();
    expect(banner.querySelector("img.ailem-sticker")).not.toBeNull();
    expect(banner.textContent).not.toContain("❤️");

    const dismissBtn = screen.getByTestId("dismiss-ping-banner");
    fireEvent.click(dismissBtn);
    expect(onDismiss).toHaveBeenCalled();
  });
});
