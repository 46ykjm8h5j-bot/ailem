import React, { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { createPortal } from "react-dom";
import {
  Plus,
  Minus,
  House,
  GraduationCap,
  Trees,
  Scan,
  ChevronUp,
  ChevronDown,
  Footprints,
} from "lucide-react";
import { I18nProvider, useT, languageNames, type Lang } from "../src/i18n";
import { maplibregl as gl } from "../src/features/location/maplibre.client";
import "maplibre-gl/dist/maplibre-gl.css";
import "../src/styles.css";
import "./map.css";

const styles = ["Liberty", "Positron"] as const;
const styleUrl = (name: string) => "https://tiles.openfreemap.org/styles/" + name.toLowerCase();
const places = [
  { key: "preview.home", Icon: House },
  { key: "preview.school", Icon: GraduationCap },
  { key: "preview.park", Icon: Trees },
  { key: "preview.walk", Icon: Footprints },
] as const;
const people = [
  { name: "Leyla", face: "👩🏻", tone: "#ffddcb", point: [49.8327, 40.3794], ago: 1 },
  { name: "Murad", face: "👦🏽", tone: "#d4e7fa", point: [49.8517, 40.3785], ago: 3 },
  { name: "Nigar", face: "👧🏻", tone: "#ffebaf", point: [49.8468, 40.372], ago: 2 },
  { name: "Rauf", face: "🧔🏻", tone: "#c7edce", point: [49.838, 40.3716], ago: 4 },
] as const;
function Face({ index }: { index: number }) {
  const person = people[index]!;
  return (
    <span className="face" style={{ background: person.tone }} aria-hidden>
      {person.face}
    </span>
  );
}
export function Preview() {
  const { t, lang, setLang } = useT();
  const [style, setStyle] = useState<(typeof styles)[number]>("Liberty");
  const [selected, select] = useState<number | null>(null);
  const [height, size] = useState(212);
  const [pins, mount] = useState<HTMLElement[]>([]);
  const [error, fail] = useState(false);
  const [loaded, ready] = useState(false);
  const drag = useRef<{ y: number; h: number } | null>(null);
  const canvas = useRef<HTMLDivElement>(null);
  const map = useRef<InstanceType<typeof gl.Map> | null>(null);
  function focus(i: number | null) {
    const m = map.current;
    if (!m) return;
    const duration = window.matchMedia("(prefers-reduced-motion:reduce)").matches ? 0 : 650;
    const pad = {
      top: Math.min(145, m.getContainer().clientHeight * 0.31),
      bottom: Math.min(62, m.getContainer().clientHeight * 0.14),
      right: 52,
      left: window.innerWidth >= 900 ? 390 : 52,
    };
    if (i === null)
      m.fitBounds(
        [
          [49.832, 40.371],
          [49.8536, 40.382],
        ],
        { padding: pad, maxZoom: 15, duration },
      );
    else m.flyTo({ center: [...people[i]!.point], zoom: 15.4, duration });
  }
  function choose(i: number | null) {
    select(i);
    size(i === null ? 212 : 180);
    requestAnimationFrame(() => {
      map.current?.resize();
      focus(i);
    });
  }
  useEffect(() => {
    const container = canvas.current!;
    let m: InstanceType<typeof gl.Map>;
    try {
      m = new gl.Map({
        container,
        style: styleUrl("Liberty"),
        center: [49.843, 40.376],
        zoom: 13,
        attributionControl: false,
        renderWorldCopies: false,
      });
    } catch {
      fail(true);
      return;
    }
    map.current = m;
    const markers = people.map((item) => {
      const el = document.createElement("div");
      return new gl.Marker({ element: el }).setLngLat([...item.point]).addTo(m);
    });
    mount(markers.map((x) => x.getElement()));
    m.on("style.load", () => {
      fail(false);
      ready(true);
    });
    m.on("error", () => {
      if (!m.getStyle()?.layers?.length) fail(true);
    });
    m.once("load", () => {
      if (!m.isMoving()) focus(null);
    });
    let width = container.clientWidth;
    const resize = new ResizeObserver(() => {
      m.resize();
      if (container.clientWidth !== width) {
        width = container.clientWidth;
        focus(null);
      }
    });
    resize.observe(container);
    return () => {
      resize.disconnect();
      markers.forEach((marker) => marker.remove());
      m.remove();
      map.current = null;
    };
  }, []);
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);
  useEffect(() => {
    if (loaded) return;
    const timer = setTimeout(() => fail(true), 15000);
    return () => clearTimeout(timer);
  }, [loaded]);
  const person = selected === null ? null : people[selected];
  return (
    <main className="demo-map" style={{ "--sheet": height + "px" } as React.CSSProperties}>
      <div ref={canvas} className="tiles" data-loaded={loaded} />
      {pins.map((el, i) => {
        const place = places[i]!;
        return createPortal(
          <div className="pin">
            <button
              className="portrait"
              aria-label={people[i]!.name}
              aria-pressed={i === selected}
              onClick={() => choose(i)}
            >
              <Face index={i} />
              <b>{people[i]!.name}</b>
            </button>
            {i < 3 && (
              <button className="sticker" onClick={() => choose(i)}>
                <place.Icon size={14} />
                {t(place.key)}
              </button>
            )}
          </div>,
          el,
        );
      })}
      <header>
        <div className="brand">
          <strong>AİLƏM</strong>
          <small>{t("preview.demo")}</small>
        </div>
        <select
          aria-label={t("preview.language")}
          value={lang}
          onChange={(e) => setLang(e.target.value as Lang)}
        >
          {Object.keys(languageNames).map((l) => (
            <option key={l} value={l}>
              {l.toUpperCase()}
            </option>
          ))}
        </select>
      </header>
      <div className="switcher">
        {styles.map((s) => (
          <button
            key={s}
            aria-pressed={style === s}
            onClick={() => {
              if (style === s) return;
              ready(false);
              fail(false);
              setStyle(s);
              map.current?.setStyle(styleUrl(s), { diff: false });
            }}
          >
            {s}
          </button>
        ))}
      </div>
      <aside>
        <button aria-label={t("preview.zoom")} onClick={() => map.current?.zoomIn()}>
          <Plus />
        </button>
        <button aria-label={t("preview.out")} onClick={() => map.current?.zoomOut()}>
          <Minus />
        </button>
        <button aria-label={t("preview.all")} onClick={() => choose(null)}>
          <Scan />
        </button>
      </aside>
      {error && (
        <button className="retry" onClick={() => window.location.reload()}>
          {t("preview.offline")}
        </button>
      )}
      <footer>
        <a href="https://openfreemap.org/" target="_blank" rel="noreferrer">
          OpenFreeMap
        </a>{" "}
        ·{" "}
        <a href="https://openmaptiles.org/" target="_blank" rel="noreferrer">
          © OpenMapTiles
        </a>{" "}
        ·{" "}
        <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
          © OpenStreetMap
        </a>
      </footer>
      <section className="panel">
        <button
          className="handle"
          aria-label={t("preview.panel")}
          aria-expanded={height > 220}
          onPointerDown={(e) => {
            drag.current = { y: e.clientY, h: height };
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            const d = drag.current;
            if (d) size(Math.max(92, Math.min(410, d.h + d.y - e.clientY)));
          }}
          onPointerUp={(e) => {
            const d = drag.current;
            drag.current = null;
            if (d && Math.abs(e.clientY - d.y) < 6) size(d.h > 220 ? 160 : 380);
          }}
          onPointerCancel={() => {
            drag.current = null;
          }}
          onClick={(e) => {
            if (e.detail === 0) size(height > 220 ? 160 : 380);
          }}
        >
          <span />
        </button>
        <div className="heading">
          <h1>{person?.name ?? t("preview.family")}</h1>
          <button onClick={() => (person ? choose(null) : size(height > 220 ? 168 : 380))}>
            {person ? t("preview.all") : people.length}
            {height > 220 ? <ChevronDown /> : <ChevronUp />}
          </button>
        </div>
        {person && selected !== null && (
          <div className="detail">
            <Face index={selected} />
            <div>
              <strong>{t(places[selected]!.key)}</strong>
              <p>{t("preview.ago").replace("{n}", String(person.ago))}</p>
            </div>
          </div>
        )}
        <div className="family">
          {people.map((p, i) => (
            <button key={p.name} onClick={() => choose(i)} aria-pressed={selected === i}>
              <Face index={i} />
              <span>
                <b>{p.name}</b>
                <small>{t(places[i]!.key)}</small>
              </span>
              {height > 265 && <small>{t("preview.ago").replace("{n}", String(p.ago))}</small>}
            </button>
          ))}
        </div>
      </section>
    </main>
  );
}
createRoot(document.getElementById("root")!).render(
  <I18nProvider>
    <Preview />
  </I18nProvider>,
);
