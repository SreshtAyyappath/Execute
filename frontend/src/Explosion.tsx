import { useLayoutEffect, useRef } from "react";
import missile from "./assets/missile-explosion.gif";
import { playImpact } from "./impact";
import "./Explosion.css";

const flight = 900;
// The first blast is frame 8 of the supplied 30 fps GIF.
const approach = 267;

export default function Explosion() {
  const marker = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const title = marker.current?.previousElementSibling;
    if (!(title instanceof HTMLElement)) return;
    const bounds = title.getBoundingClientRect();
    const style = getComputedStyle(title);
    const layer = document.createElement("div");
    layer.className = "impact-layer";
    layer.setAttribute("aria-hidden", "true");
    // A modal preview must stay inside the browser's top layer.
    (title.closest("dialog") ?? document.body).append(layer);
    const text = document.createElement("div");
    text.className = "impact-task";
    text.textContent = title.textContent;
    Object.assign(text.style, {
      font: style.font,
      lineHeight: style.lineHeight,
      letterSpacing: style.letterSpacing,
      color: style.color,
      width: bounds.width + "px",
    });
    layer.append(text);
    const { clientWidth: w, clientHeight: h } = layer;
    const size = Math.min(w * 0.95, h * 0.66, 590);
    const ground = h - Math.min(88, h * 0.16);
    const x = w / 2;
    const y = ground - size * 0.075;
    const left = x - size / 2;
    const top = y - size * 0.55;
    const fromX = bounds.left + bounds.width / 2;
    const fromY = Math.min(
      h - 24,
      bounds.top + Math.min(bounds.height, text.offsetHeight) / 2,
    );
    // A short lift followed by acceleration toward the GIF's impact point.
    // Keep the text inside the screen, even on a narrow mobile viewport.
    const lift = Math.max(0, Math.min(150, fromY - 32));
    const textHeight = text.offsetHeight;
    const frames = Array.from({ length: 55 }, (_, i) => {
      const t = i / 54;
      const scale = 1 - 0.78 * t * t;
      const angle = -22 * Math.sin(Math.PI * t) + 46 * t * t;
      const half = Math.min(
        w / 2,
        ((bounds.width +
          textHeight * Math.abs(Math.sin((angle * Math.PI) / 180))) *
          scale) /
          2 +
          6,
      );
      const arc =
        fromX +
        (x - fromX) * t -
        Math.min(115, w * 0.15) * Math.sin(Math.PI * t);
      const px = Math.max(half, Math.min(w - half, arc));
      const py = fromY - 2 * lift * t + (y - fromY + 2 * lift) * t * t;
      return {
        transform: `translate(${px}px,${py}px) translate(-50%,-50%) rotate(${angle}deg) scale(${scale})`,
      };
    });
    const animation = text.animate(frames, {
      duration: flight,
      fill: "forwards",
    });
    const gif = new Image();
    gif.className = "impact-blast";
    Object.assign(gif.style, {
      width: size + "px",
      left: left + "px",
      top: top + "px",
    });
    const launch = window.setTimeout(() => {
      gif.src = missile + "#" + crypto.randomUUID();
      layer.append(gif);
    }, flight - approach);
    let stop: (() => void) | undefined;
    const impact = window.setTimeout(() => {
      text.hidden = true;
      stop = playImpact();
    }, flight);
    return () => {
      clearTimeout(launch);
      clearTimeout(impact);
      animation.cancel();
      layer.remove();
      stop?.();
    };
  }, []);
  return <span hidden className="impact-marker" ref={marker} />;
}
