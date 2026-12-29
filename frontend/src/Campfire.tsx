import { useLayoutEffect, useRef } from "react";
import { warmCampfire } from "./fireAtlas";
const clamp = (x: number) => Math.min(1, Math.max(0, x));
const noise = (i: number) =>
  Math.abs(Math.sin(i * 73.72 + 2.41) * 43758.54) % 1;

export default function Campfire({ simultaneous = false }: { simultaneous?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const canvas = ref.current!;
    const label = canvas.previousElementSibling as HTMLElement;
    const parent = canvas.parentElement!;
    const context = canvas.getContext("2d");
    if (!context) return;
    const image = warmCampfire();
    const font = parseFloat(getComputedStyle(label).fontSize);
    const width = parent.clientWidth + 32;
    const height = parent.clientHeight + 90;
    const scale = Math.min(
      window.devicePixelRatio || 1,
      2,
      4096 / height,
      4096 / width,
    );
    canvas.width = Math.ceil(width * scale);
    canvas.height = Math.ceil(height * scale);
    canvas.style.width = width + "px";
    canvas.style.height = height + "px";
    const origin = canvas.getBoundingClientRect();
    // Measure each line of the notice once, including the smaller caption.
    const range = document.createRange();
    const lines: DOMRect[] = [];
    if (simultaneous) {
      const nodes = document.createTreeWalker(label, NodeFilter.SHOW_TEXT);
      for (let node = nodes.nextNode(); node; node = nodes.nextNode()) {
        if (!node.textContent?.trim()) continue;
        range.selectNodeContents(node);
        lines.push(...Array.from(range.getClientRects()).filter(r => r.width > 0));
      }
    } else {
      lines.push(...Array.from(label.getClientRects()).filter(r => r.width > 0));
    }
    const flames = lines.flatMap((line, index) => {
      const count = Math.max(1, Math.round(line.width / (font * 1.24)));
      const step = line.width / count;
      return Array.from({ length: count }, (_, i) => {
        const seed = index * 211 + i;
        const center = (i + 0.5) / count;
        return {
          x: line.left - origin.left + line.width * center,
          y: line.bottom - origin.top - font * 0.06,
          delay: simultaneous ? 0 : 0.47 * center + 0.04 * noise(seed),
          frame: Math.floor(noise(seed + 7) * 64),
          size:
            Math.min(font * 3.15, Math.max(font * 1.6, step * 2.48)) *
            (0.88 + 0.22 * noise(seed + 2)),
          seed,
        };
      });
    });
    const start = performance.now();
    let frame = 0;
    context.scale(scale, scale);
    context.globalCompositeOperation = "screen";
    function draw(now: number) {
      const time = (now - start) / 1000;
      const ctx = context!;
      ctx.clearRect(0, 0, width, height);
      // Burn the actual HTML glyphs in place, including every wrapped fragment.
      if (simultaneous) {
        label.style.opacity = String(1 - clamp((time - 0.14) / 0.32));
      } else {
        const front = ((time - 0.19) / 0.47) * 100;
        label.style.maskImage =
          "linear-gradient(90deg, transparent " +
          (front - 15) +
          "%, black " +
          (front + 6) +
          "%)";
      }
      for (const { x, y, delay, size, frame: offset, seed } of flames) {
        const age = time - delay;
        if (age < 0 || age > 1.45) continue;
        const energy = clamp(age / 0.17) * clamp((0.99 - age) / 0.53);
        if (energy > 0 && image.naturalWidth) {
          const cell = offset + Math.floor(age * 30);
          const h = size * (0.28 + 0.72 * Math.sqrt(energy));
          ctx.globalAlpha = energy * 0.97;
          ctx.drawImage(
            image,
            (cell % 12) * 144,
            Math.floor(cell / 12) * 144,
            144,
            144,
            x - size / 2,
            y - h * 0.95,
            size,
            h,
          );
        }
        for (let i = 0; i < 4; i++) {
          const n = seed * 4 + i;
          const t = age - 0.11 - noise(n) * 0.49;
          if (t < 0 || t > 0.83) continue;
          const px =
            x +
            size * (noise(n + 43) - 0.5) * 0.45 +
            Math.sin(t * 8 + n) * t * 10;
          const py = y - size * (0.12 + t * (0.7 + noise(n + 12)));
          ctx.globalAlpha = clamp((0.83 - t) * 1.8);
          ctx.fillStyle = i % 2 ? "#ff8a24" : "#ffcd71";
          ctx.fillRect(px, py, 1.35, 1.4 + noise(n + 9) * 1.8);
        }
      }
      if (time < 1.64) frame = requestAnimationFrame(draw);
    }
    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
      label.style.removeProperty(simultaneous ? "opacity" : "mask-image");
    };
  }, [simultaneous]);
  return <canvas aria-hidden="true" className="campfire" ref={ref} />;
}
