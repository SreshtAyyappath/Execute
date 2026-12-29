import { useEffect, useRef, useState } from "react";
import portrait from "./assets/salute.webp";

import photo from "./assets/modiman.webp";

const randomDelay = () => 90_000 + Math.random() * 210_000;

export function useSurprisePreference() {
  const [muted, setMuted] = useState(() => {
    try { return localStorage.getItem("execute.muteSurprises") === "yes"; }
    catch { return false; }
  });
  function mute(value: boolean) {
    setMuted(value);
    try { localStorage.setItem("execute.muteSurprises", value ? "yes" : "no"); }
    catch { /* Still works for this session. */ }
  }
  return { muted, mute };
}

export default function ModiMode({ completion }: { completion: number }) {
  const previous = useRef(completion);
  const [variant, setVariant] = useState<"modi" | "bjp" | "photo" | "salute" | null>(null);

  useEffect(() => {
    let timer: number;
    const schedule = () => {
      window.clearTimeout(timer);
      if (!document.hidden) timer = window.setTimeout(show, randomDelay());
    };
    function show() {
      if (document.hasFocus() && !document.hidden &&
          !document.querySelector("dialog[open], input:focus, textarea:focus, select:focus, [contenteditable]:focus")) {
        const roll = Math.random();
        setVariant(roll < 1/3 ? "modi" : roll < 2/3 ? "bjp" : "photo");
      }
      schedule();
    }
    function visibility() {
      setVariant(null);
      schedule();
    }
    if (completion !== previous.current && !document.hidden && !document.querySelector("dialog[open]") &&
        !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setVariant("salute");
    }
    schedule();
    previous.current = completion;
    document.addEventListener("visibilitychange", visibility);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [completion]);

  useEffect(() => {
    if (!variant) return;
    const dismiss = () => setVariant(null);
    const timer = window.setTimeout(dismiss, variant === "salute" ? 1750 : 1400);
    window.addEventListener("keydown", dismiss);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("keydown", dismiss);
    };
  }, [variant, completion]);

  if (!variant) return null;
  return (
    <button key={completion} className={`surprise ${variant}`} onClick={() => setVariant(null)}
      aria-label="Dismiss surprise">
      {variant === "salute" ? (
        <span className="completion-salute" style={{ backgroundImage: `url(${portrait})` }} />
      ) : variant === "photo" ? (
        <img src={photo} alt="" />
      ) : (
        <span className="surprise-art" style={{ backgroundImage: `url(${portrait})` }} />
      )}
      {variant === "bjp" && <strong>BJP!</strong>}
    </button>
  );
}
