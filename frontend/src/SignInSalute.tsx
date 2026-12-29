import { useEffect, useState } from "react";
import sheet from "./assets/salute.webp";

export default function SignInSalute({ onFinish }: { onFinish: () => void }) {
  const [loaded, setLoaded] = useState(false);
  const [frame, setFrame] = useState(0);

  useEffect(() => {
    // Never block access to tasks if the illustration fails to load.
    if (!loaded) {
      const fallback = window.setTimeout(onFinish, 8000);
      return () => window.clearTimeout(fallback);
    }
    if (frame === 5) {
      const hold = window.setTimeout(onFinish, 5000);
      return () => window.clearTimeout(hold);
    }
    const advance = window.setTimeout(() => setFrame(frame + 1), frame === 0 ? 240 : 95);
    return () => window.clearTimeout(advance);
  }, [loaded, frame, onFinish]);

  return (
    <section className="sign-in-salute" role="status" aria-label="Signed in">
      <div>
        <img
          alt="An illustrated superhero salutes"
          src={sheet}
          draggable={false}
          onLoad={() => setLoaded(true)}
          onError={onFinish}
          style={{
            visibility: loaded ? "visible" : "hidden",
            left: -(frame % 3) * 100 + "%",
            top: -Math.floor(frame / 3) * 100 + "%",
          }}
        />
      </div>
    </section>
  );
}
