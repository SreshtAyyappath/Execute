import Campfire from "./Campfire";
import { useState } from "react";
import { motion } from "motion/react";
import { effects, completionClass, type DisplayEffect } from "./effects";

export default function CompletionPreview({
  effect,
}: {
  effect: DisplayEffect;
}) {
  const [playing, setPlaying] = useState(false);
  if (effect === "instant") return null;
  return (
    <button
      className="preview"
      type="button"
      disabled={playing}
      onClick={() => setPlaying(true)}
    >
      {playing ? (
        <motion.span
          className={completionClass(effect)}
          initial={{ opacity: 1 }}
          animate={effects[effect]}
          onAnimationComplete={() => setPlaying(false)}
        >
          <span>Preview effect</span>
          {effect === "fire" && <Campfire />}
        </motion.span>
      ) : (
        "Preview effect"
      )}
    </button>
  );
}
