import { Fragment, useEffect, useState } from "react";

// A shared beat sheet keeps the limbs, head and feet in time. Positions
// are in the SVG's viewBox. Each raised foot returns to the same floor.
type Pose = {
  hip: [number, number];
  tilt: number;
  arm: [number, number, number, number];
  leg: [number, number, number, number, number];
};

const squat: Pose = { hip: [90,102], tilt: 0, arm: [51,82,64,96], leg: [61,117,69,139,-6] };
const point: Pose = { hip: [76,91], tilt: 16, arm: [50,55,30,36], leg: [59,113,69,139,-6] };
const kick: Pose = { hip: [82,93], tilt: -12, arm: [40,64,49,41], leg: [67,116,69,139,-6] };
const split: Pose = { hip: [90,80], tilt: 0, arm: [51,49,39,27], leg: [59,100,33,100,28] };
const reach = [squat, point, kick, squat, split, squat, point, kick, squat, split, squat];
const mirror = (p: Pose): Pose => ({
  hip: [180-p.hip[0],p.hip[1]], tilt: -p.tilt,
  arm: p === point ? [34,78,50,93] : p === kick ? [48,53,26,68] : p.arm,
  leg: p === point ? [61,109,40,122,24] : p === kick ? [62,91,38,75,42] : p.leg,
});
const beat = reach.map((p,i) => i===6 || i===7 ? mirror(p) : p);
const other = reach.map((p,i) => i===6 || i===7 ? p : mirror(p));
const nod = [0,-24,26,-14,8,0,24,-26,14,-8,0];

function Limb({ pose, arms }: { pose: Pose; arms: boolean }) {
  const { hip: [x,y], arm, leg, tilt } = pose;
  const [jointX, jointY, tipX, tipY] = arms ? arm : leg;
  const start = arms ? `${x + tilt * 0.42 - 14} ${y-26}` : `${x-8} ${y}`;
  const path = `M${start} L${jointX} ${jointY} L${tipX} ${tipY}`;
  return <>
    {[17,13].map(size => (
      <path key={size} d={path} stroke={size===17 ? "#080808" : arms ? "#fafafa" : "#868696"}
        strokeWidth={size} strokeLinecap="round" strokeLinejoin="round" fill="none" />
    ))}
    <g transform={`translate(${tipX} ${tipY})`}>
      {arms ? <circle r="8" stroke="#080808" strokeWidth="2.5" fill="#ffac59"/> :
        <g transform={`rotate(${leg[4]})`}>
          <path d="M-7 -6 Q-22 -5 -20 6 H7 V-6Z" fill="#ff772e" stroke="#080808" strokeWidth="2"/>
          <path d="M-19 4H6" stroke="white" strokeWidth="4"/>
        </g>}
    </g>
  </>;
}

function Dancer() {
  const [frame, setFrame] = useState(0);
  useEffect(() => {
    const start = performance.now();
    let handle = 0;
    function draw(now: number) {
      const elapsed = Math.max(0, now - start);
      setFrame(Math.min(78, Math.floor(elapsed * 0.03)));
      if (elapsed < 2600) handle = requestAnimationFrame(draw);
    }
    handle = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(handle);
  }, []);

  const position = frame / 78 * (beat.length - 1);
  const i = Math.min(Math.floor(position), beat.length - 2);
  const t = (1 - Math.cos((position - i) * Math.PI)) / 2;
  const mix = (a: number, b: number) => a + (b - a) * t;
  function sample(poses: Pose[]): Pose {
    const a = poses[i], b = poses[i + 1];
    return {
      hip: [mix(a.hip[0], b.hip[0]), mix(a.hip[1], b.hip[1])],
      tilt: mix(a.tilt, b.tilt),
      arm: a.arm.map((value, j) => mix(value, b.arm[j])) as Pose["arm"],
      leg: a.leg.map((value, j) => mix(value, b.leg[j])) as Pose["leg"],
    };
  }
  const left = sample(beat), right = sample(other);
  return (
    <svg className="signup-dancer" viewBox="0 0 180 158" aria-hidden="true">
      <ellipse cx="90" cy="149" rx={Math.min(49, left.hip[1]-55)} ry="3" fill="#393939" />
      <Limb pose={left} arms={false} />
      <Limb pose={left} arms />
      <g transform="translate(180 0) scale(-1 1)">
        <Limb pose={right} arms={false} />
        <Limb pose={right} arms />
      </g>
      <g transform={`translate(${left.hip.join(" ")})`}>
        <g transform={`rotate(${left.tilt})`}>
          <path d="M-16 -30 Q0 -42 16 -30 L20 1 Q0 8 -20 1Z" fill="white" stroke="#080808" strokeWidth="3"/>
          <path d="M-13 -6H13" stroke="#bbb" strokeWidth="2"/>
          <text x="0" y="-12" fontSize="15" fontWeight="900" textAnchor="middle" fill="black">e.</text>
          <g transform="translate(0 -47)">
            <g transform={`rotate(${mix(nod[i], nod[i+1])})`}>
              <rect x="-20" y="-18" width="40" height="36" rx="15" fill="#ffb667" stroke="#080808" strokeWidth="3"/>
              <path fill="#ff772e" d="M-21 -7 Q-23 -27 0 -24 Q19 -23 20 -10 L31 -7 Q32 -3 12 -5Z"/>
              <path d="M-23 -5 H23 L18 5 H5 L0 0 L-5 5 H-18Z"/>
              <path d="M-13 -3L-16 1 M12 -3L9 1" stroke="white" strokeWidth="2"/>
              <path d="M-6 9 Q1 16 7 8" fill="none" stroke="#151515" strokeWidth="2.5" strokeLinecap="round"/>
            </g>
          </g>
        </g>
      </g>
    </svg>
  );
}

export default function SignupDance({ text }: { text: string }) {
  let index = 0;
  return <>
    <strong aria-label={text}>
      {text.split(" ").map((word, i) => (
        <Fragment key={i}>
          {i > 0 && " "}
          <span className="dance-word" aria-hidden="true">
            {Array.from(word, (letter, j) => (
              <span key={j} style={{ animationDelay: (index++ % 5) * 26 + "ms" }}>{letter}</span>
            ))}
          </span>
        </Fragment>
      ))}
    </strong>
    <Dancer />
  </>;
}
