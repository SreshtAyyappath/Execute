import { Fragment } from "react";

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
const timing = { dur: "2.6s", fill: "freeze" } as const;

function LimbPair({ poses, arms }: { poses: Pose[]; arms: boolean }) {
  const paths = poses.map(({hip:[x,y],arm,leg,tilt}) => arms
    ? `M${x+tilt*.42-14} ${y-26} L${arm[0]} ${arm[1]} L${arm[2]} ${arm[3]}`
    : `M${x-8} ${y} L${leg[0]} ${leg[1]} L${leg[2]} ${leg[3]}`);
  const tips = poses.map(({arm,leg}) => arms ? arm.slice(2).join(" ") : leg.slice(2,4).join(" "));
  return <>
    {[17,13].map(size => (
      <path key={size} d={paths[0]} stroke={size===17 ? "#080808" : arms ? "#fafafa" : "#868696"}
        strokeWidth={size} strokeLinecap="round" strokeLinejoin="round" fill="none">
        <animate attributeName="d" values={paths.join(";")} {...timing} />
      </path>
    ))}
    <g transform={`translate(${tips[0]})`}>
      <animateTransform attributeName="transform" type="translate" values={tips.join(";")} {...timing} />
      {arms ? <circle r="8" stroke="#080808" strokeWidth="2.5" fill="#ffac59"/> :
        <g>
          <animateTransform attributeName="transform" type="rotate" values={poses.map(p=>p.leg[4]).join(";")} {...timing}/>
          <path d="M-7 -6 Q-22 -5 -20 6 H7 V-6Z" fill="#ff772e" stroke="#080808" strokeWidth="2"/>
          <path d="M-19 4H6" stroke="white" strokeWidth="4"/>
        </g>}
    </g>
  </>;
}

function Dancer() {
  return (
    <svg className="signup-dancer" viewBox="0 0 180 158" aria-hidden="true">
      <ellipse cx="90" cy="149" rx="49" ry="3" fill="#393939">
        <animate attributeName="rx" values={beat.map(p=>p===split?25:49).join(";")} {...timing}/>
      </ellipse>
      {[false,true].map(right => (
        <g key={String(right)} transform={right ? "translate(180 0) scale(-1 1)" : undefined}>
          <LimbPair poses={right ? other : beat} arms={false}/>
          <LimbPair poses={right ? other : beat} arms/>
        </g>
      ))}
      <g>
        <animateTransform attributeName="transform" type="translate" values={beat.map(p=>p.hip.join(" ")).join(";")} {...timing}/>
        <g>
          <animateTransform attributeName="transform" type="rotate" values={beat.map(p=>p.tilt).join(";")} {...timing}/>
          <path d="M-16 -30 Q0 -42 16 -30 L20 1 Q0 8 -20 1Z" fill="white" stroke="#080808" strokeWidth="3"/>
          <path d="M-13 -6H13" stroke="#bbb" strokeWidth="2"/>
          <text x="0" y="-12" fontSize="15" fontWeight="900" textAnchor="middle" fill="black">e.</text>
          <g transform="translate(0 -47)">
            <g>
              <animateTransform attributeName="transform" type="rotate" values="0;-24;26;-14;8;0;24;-26;14;-8;0" {...timing}/>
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
