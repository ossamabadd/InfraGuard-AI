import React from "react";
import Svg, { Circle, G, Path, Rect } from "react-native-svg";

// The same elevation drawing anchors the local access screen and empty notebook.
export function Bridge({night=false}: {night?: boolean}) {
  const ink = night ? "#d3eaec" : "#23495a";
  const water = night ? "#224e5c" : "#c7e0e2";
  const sky = night ? "#173b4d" : "#e6f0ef";
  return <Svg width="100%" height="100%" viewBox="0 0 360 136" preserveAspectRatio="xMidYMax slice">
    <Rect width="360" height="136" fill={sky}/>
    <G stroke={ink} opacity={night ? 0.09 : 0.07} strokeWidth={0.65}>
      {Array.from({length:18},(_,i)=><Path key={i} d={`M${i*22} 0v136`}/>)}
      {Array.from({length:7},(_,i)=><Path key={i} d={`M0 ${i*22}h360`}/>)}
    </G>
    <Circle cx="261" cy="57" r="29" fill={night?"#ff8244":"#ff9560"}/>
    <Path d="m0 77 41-10 18 4 48-14 40 18 27-8 18 5 40-21 36 19 38-25 27 13 27-4v57H0Z" fill={night?"#275264":"#cee0e2"}/>
    <Path d="m0 80 33-11 24 9 24-6 51 19 22-7 29 5 53-19 26 7 18-12 26 7 54-17v51H0Z" fill={night?"#356676":"#aecacc"}/>
    <Path d="M0 101h360v35H0z" fill={water}/>
    <G stroke={ink} opacity=".32" strokeWidth=".85" strokeLinecap="round">
      <Path d="M14 111h54m7 0h14m9 6h29m-15 4h52m-85 6h23m94-18h32m9 7h49m-93 12h54m42-18h30M8 121h21m288 3h21"/>
      <Path d="m22 41 4 4 6-4m5-7 4 3 5-3m277-9 4 4 6-4" fill="none"/>
    </G>
    <G fill="none" stroke={ink} strokeWidth=".9">
      {[0,1,2,3,4,5,6,7].map(i=><Path key={i}
        d={`M${12+i*11} 84 105 ${21+i*6} ${198-i*11} 84M${185+i*9} 84 263 ${40+i*4.3} ${341-i*9} 84`}/>)}
    </G>
    <Path d="M100 101l3-86h4l4 86Zm158 0 4-66h3l4 66ZM41 85h5v16h-5zm144 0h5v16h-5zm150 0h5v16h-5z" fill={ink}/>
    <Path d="M96 99h19v5H96zm158 0h19v5h-19zM0 83h360v4H0z" fill={ink}/>
    <Path d="M0 81h360M102 17h6m153 20h6" stroke="#ff7338" strokeWidth="2"/>
    <Path d="m0 87 34 8 11 5 19 1-64 13Zm360-2-28 8-20 12-25 9 73 14Z" fill={night?"#123042":"#7fa5a9"}/>
    <Path d="M233 107h16m4 4h26m-17 4h8m-24 9h14" stroke="#ff9560" strokeWidth="1.5" strokeLinecap="round"/>
  </Svg>;
}
