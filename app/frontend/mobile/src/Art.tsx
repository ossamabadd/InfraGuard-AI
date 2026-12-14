import React from "react";
import Svg, {
  Circle,
  Defs,
  G,
  Line,
  Path,
  Pattern,
  Rect,
  Text as Label,
} from "react-native-svg";
import type { Kind } from "./model";

const paths = {
  wifi: "M2 8a16 16 0 0 1 20 0M5 12a11 11 0 0 1 14 0m-11 4a6 6 0 0 1 8 0m-4 3h.01",
  signal: "M4 20v-3h2v3zM9 20v-7h2v7zm5 0V9h2v11zm5 0V5h2v15z",
  remove: "M5 7h14 M9 7V4h6v3 M7 7l1 13h8l1-13 M10 10v7m4-7v7",
  book: "M4 4h15v16H4z M8 4v16 M11 9h5 M11 12h4",
  files: "M3 7h7l2 2h9v11H3z M5 4h6l2 2h6",
  sync: "M4 10a8 8 0 0 1 14-4l2 2 M20 3v5h-5 M20 14a8 8 0 0 1-14 4l-2-2 M4 21v-5h5",
  arrow: "M4 12h15 M13 6l6 6-6 6",
  back: "M20 12H5 M11 6l-6 6 6 6",
  chevronBack: "m15 5-7 7 7 7",
  next: "m9 5 7 7-7 7",
  close: "m6 6 12 12 M18 6 6 18",
  search: "M16 10a6 6 0 1 1-12 0 6 6 0 0 1 12 0z M14.5 14.5 20 20",
  mail: "M4 6h16v12H4z M4 7l8 6 8-6",
  person: "M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0z M4 20v-1a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v1",
  pin: "M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0z M14 10a2 2 0 1 0-4 0 2 2 0 1 0 4 0z",
  clock: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0z M12 7v5l3 2",
  check: "m4 12 5 5L20 6",
  cloud: "M6 17a4 4 0 0 1-1-8 7 7 0 0 1 13-1 4.5 4.5 0 0 1 0 9 M9 15l3 3 5-6",
  camera: "M3 7h4l2-3h6l2 3h4v13H3z M16 13a4 4 0 1 1-8 0 4 4 0 1 1 8 0z",
  flag: "M5 21V4 M5 5c5-4 9 4 15 0v9c-6 4-10-4-15 0",
  list: "M8 6h12 M8 12h12 M8 18h12 M4 6h.1 M4 12h.1 M4 18h.1",
  info: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0z M12 11v5 M12 8h.01",
  upload: "M12 16V3 M7 8l5-5 5 5 M4 16v4h16v-4",
  plus: "M12 5v14 M5 12h14",
  pen: "m4 16 11-11 4 4L8 20l-5 1z M13 7l4 4",
  target:
    "M19 12a7 7 0 1 1-14 0 7 7 0 1 1 14 0z M12 2v4 M12 18v4 M2 12h4 M18 12h4",
  alert: "m12 3 10 17H2z M12 9v5 M12 17h.01",
  offline:
    "m3 3 18 18 M3 9l2-1 M8 6c5-2 9 0 13 3 M7 13c2-2 4-2 6-2 M11 17l1-1 1 1",
} as const;
export type IconName = keyof typeof paths;
export function Icon({
  name,
  size = 20,
  color = "#193447",
}: {
  name: IconName;
  size?: number;
  color?: string;
}) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path
        d={paths[name]}
        stroke={color}
        strokeWidth={1.8}
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}
export function Brand() {
  return (
    <Svg width={30} height={33} viewBox="0 0 31 34">
      <Path
        d="M2 6 15.5 1 29 6v11c0 7-9 13-13.5 16C11 30 2 24 2 17Z"
        fill="#193447"
      />
      <Path d="m7 20 7.8-12 2.8 4.3-5.5 8Z" fill="#ff783c" />
      <Path d="m14 20 5.6-7.8L25 20Z" fill="#fff" />
    </Svg>
  );
}
const ink = "#334b54",
  orange = "#b44722";
export function Drawing({
  kind,
  small = false,
}: {
  kind: Kind;
  small?: boolean;
}) {
  const gridId = React.useId().replace(/[^a-zA-Z0-9]/g, "") + "grid";
  const footing = (
    <G stroke={ink} strokeWidth={1.5} strokeLinejoin="round">
      <Path d="m68 91 68-33 87 28-64 38Z" fill="#ebdfc5" />
      <Path d="m68 91 91 33v28l-91-34Z" fill="#daceb2" />
      <Path d="m159 124 64-38v28l-64 38Z" fill="#c2bda6" />
      {Array.from({ length: 16 }, (_, i) => (
        <Path
          key={i}
          d={`m${74 + i * 5} ${99 + i * 1.8} 2 1 m-1 7 1.4 .8`}
          opacity={0.34}
          strokeWidth={0.8}
        />
      ))}
      <Path d="m94 85 43-21 53 18-43 23z" fill="#a8b1aa" />
      <Path d="m94 85 53 20v4l-53-20z m53 20 43-23v4l-43 23z" fill="#87958f" />
      <Path d="M127 81V26l14-7 17 6v56l-14 8z" fill="#e4e1cc" />
      <Path d="m127 26 17 6v57l-17-8z" fill="#bbc5b9" />
      <Path d="m144 32 14-7v56l-14 8z" fill="#a4b1a9" />
      <Path d="m127 26 14-7 17 6-14 7z" fill="#ede3ce" />
      <Path d="m132 29 9 3v49l-9-4z" fill="none" strokeWidth={0.8} />
      {[
        [105, 84],
        [146, 98],
        [179, 82],
        [140, 68],
      ].map(([x, y]) => (
        <G key={x}>
          <Path d={`m${x - 3} ${y} 3-2 4 1v4l-4 2-3-2z`} fill="#e9dfca" />
        </G>
      ))}
      <Path
        d="m66 126 93 34 65-39 M65 121l-1 9 m93 25 3 9 m65-48 2 9"
        stroke={orange}
        strokeWidth={0.8}
        fill="none"
      />
    </G>
  );
  const frame = (
    <G stroke={ink} strokeWidth={2} strokeLinejoin="round">
      <Path d="m59 83 82-57 94 25-83 59z" fill="#bfc9bc" />
      <Path d="m61 85 91 27 82-59v5l-82 59-91-26z" fill="#8f9e95" />
      <Path
        d="m83 91 8 2v33l-8-3z m65 20 9 1v37l-9-3z m58-39 7-4v32l-7 5z"
        fill="#c7cbbb"
      />
      <Path
        d="m88 121 61 17-61-45 m66 46 55-63 M87 64l92 27 M114 45l91 28 M91 93l81-58 m-50 67 81-58"
        fill="none"
        strokeWidth={1.4}
      />
    </G>
  );
  const cabinet = (
    <G stroke={ink} strokeWidth={1.6} strokeLinejoin="round">
      <Path d="m88 56 75-28 37 15-74 30z" fill="#e7dfc8" />
      <Path d="m88 56 38 17v77l-38-18z" fill="#a8b7ac" />
      <Path d="m126 73 74-30v77l-74 30z" fill="#d3d7c5" />
      <Path d="m135 78 57-23v57l-57 24z" fill="none" />
      <Path d="m142 105 3-1v10l-3 1z" fill={ink} />
      <Path d="m101 78 14 6 m-14 0 14 6 m-14 0 14 6 m-14 0 14 6" fill="none" />
    </G>
  );
  return (
    <Svg
      width="100%"
      height="100%"
      viewBox={small ? "50 12 188 155" : "0 0 320 174"}
      preserveAspectRatio="xMidYMid meet"
    >
      <Defs>
        <Pattern
          id={gridId}
          width="12"
          height="12"
          patternUnits="userSpaceOnUse"
        >
          <Path d="M12 0H0v12" fill="none" stroke="#b6cdd1" strokeWidth={0.6} />
        </Pattern>
      </Defs>
      <Rect width="320" height="174" fill={`url(#${gridId})`} />
      {kind === "footing" ? footing : kind === "frame" ? frame : cabinet}
      {!small && (
        <G>
          <Path
            d="M151 43h25l17-19h67 M85 99H60l-13 18H13"
            fill="none"
            stroke={orange}
            strokeWidth={0.9}
          />
          <Circle cx={151} cy={43} r={2} fill={orange} />
          <Circle cx={85} cy={99} r={2} fill={orange} />
          <Label
            x={202}
            y={20}
            fill={orange}
            fontSize={8.5}
            fontFamily="monospace"
          >
            {kind === "footing"
              ? "SUPPORT"
              : kind === "frame"
                ? "TRAVERSE"
                : "ENVELOPPE"}
          </Label>
          <Label
            x={12}
            y={129}
            fill={orange}
            fontSize={8.5}
            fontFamily="monospace"
          >
            {kind === "footing"
              ? "MASSIF"
              : kind === "frame"
                ? "PROFILÉ"
                : "FIXATION"}
          </Label>
          <Line x1={276} x2={300} y1={153} y2={153} stroke={ink} />
          <Path d="M276 150v6m12-6v6m12-6v6" stroke={ink} />
        </G>
      )}
    </Svg>
  );
}
