const paths = {
  person: "M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0zM4 21v-2a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v2",
  dashboard: "M3 3h7v10H3zm11 0h7v6h-7zM3 17h7v4H3zm11-4h7v8h-7z",
  rounds: "M5 8a2.5 2.5 0 1 0 0-5 2.5 2.5 0 1 0 0 5zm14 13a2.5 2.5 0 1 0 0-5 2.5 2.5 0 1 0 0 5zM8 5.5h9a3.25 3.25 0 0 1 0 6.5H7a3.25 3.25 0 0 0 0 6.5h9",
  catalog: "M12 3 2 8l10 5 10-5-10-5Zm-10 9 10 5 10-5M2 16l10 5 10-5",
  missions: "M8 5H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1h-3M8 3h8v4H8zM8 12l1.5 1.5L12 11m2 1h2m-8 5h8",
  expo: "M7 4a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2zM11 18h2m-3-7 2 2 3-4",
  work: "M14 6a5 5 0 0 1 6-3l-3 3 1 2 3-3a5 5 0 0 1-6 7L7 20a2.12 2.12 0 0 1-3-3l8-8a5 5 0 0 1 2-3Z",
  assets: "m3 5 6-2 6 2 6-2v16l-6 2-6-2-6 2zM9 3v16m6-14v16",
  alerts: "M6 10a6 6 0 0 1 12 0c0 6 3 5 3 7H3c0-2 3-1 3-7m4 10a2.5 2.5 0 0 0 4 0M12 2v2",
  admin: "M3 6h10m4 0h4M3 12h3m4 0h11M3 18h10m4 0h4M13 6a2 2 0 1 0 4 0 2 2 0 1 0-4 0M6 12a2 2 0 1 0 4 0 2 2 0 1 0-4 0m7 6a2 2 0 1 0 4 0 2 2 0 1 0-4 0",
  logout: "M9 4H4v16h5M10 12h11m-4-4 4 4-4 4",
  refresh: "M20 10a8 8 0 0 0-14-4L4 8m0-5v5h5m-5 6a8 8 0 0 0 14 4l2-2m0 5v-5h-5",
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0zm-2 5 6 6",
  plus: "M5 12h14m-7-7v14",
  close: "M6 6l12 12M18 6 6 18",
  calendar: "M4 5h16v16H4zM3 10h18M8 3v4m8-4v4",
  site: "M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0ZM14.5 10a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0Z",
  check: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM8 12l3 3 5-6",
  time: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 7v5l3 2",
  arrow: "M4 12h16m-6-6 6 6-6 6",
  back: "M20 12H4m6-6-6 6 6 6",
  next: "m9 5 7 7-7 7",
  upload: "M4 16v4h16v-4M12 4v12M7 9l5-5 5 5",
  download: "M4 16v4h16v-4M12 4v11m-5-5 5 5 5-5",
  warning: "m12 3 10 17H2Zm0 6v5m0 3v.01",
  menu: "M3 6h18M3 12h18M3 18h18",
  folder: "M3 5h7l2 3h9v12H3zM3 11h18",
  lock: "M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3m-4 5v2",
  grid: "M4 4h6v6H4zm10 0h6v6h-6zM4 14h6v6H4zm10 0h6v6h-6z",
  signal: "M4 20v-4m5 4v-8m5 8V8m5 12V4",
  expand: "M4 9V4h5m6 0h5v5M4 15v5h5m6 0h5v-5",
};
export type IconName = keyof typeof paths;
export function Icon({name,size=19,className}:{name:IconName;size?:number;className?:string}) {
  return <svg width={size} height={size} viewBox="0 0 24 24" className={className} stroke="currentColor"
    strokeWidth={1.75} strokeLinecap="round" strokeLinejoin="round" fill="none" aria-hidden="true">
    <path d={paths[name]}/>
  </svg>;
}

export function Wordmark() {
  return <div className="wordmark">
    <svg viewBox="0 0 32 36" width="32" height="36" aria-hidden="true">
      <path d="M1 6 16 0l15 6v12c0 7-10 15-15 18C10 32 1 25 1 18Z" fill="#fcf8ee"/>
      <path d="m6 22 9-14 3 5-6 9Z" fill="#fc7337"/>
      <path d="m14 22 6-9 6 9Z" fill="#193448"/>
    </svg>
    InfraGuard
  </div>;
}

export function Viaduct() {
  return <svg viewBox="0 0 800 370" aria-hidden="true" className="viaduct" fill="none">
    <g stroke="#e4f5f3" strokeOpacity=".1">
      {Array.from({length:21}, (_,i)=><path key={i} d={`M${i*40} 0v370M0 ${i*40}h800`}/>)}
    </g>
    <circle cx="597" cy="162" r="75" fill="#ff8249"/>
    <path d="m0 184 82-22 76 21 73-25 91 38 43-18 56 10 117-49 75 25 31-13 57 27 99-39v163H0Z" fill="#275465"/>
    <path d="m0 166 46 18 30-4 112 19 88-15 124 39 70-24 85-18 93 19 87-29 65 13v136H0Z" fill="#397184"/>
    <path d="M0 266h800v104H0Z" fill="#214c5c"/>
    <path d="M0 222c68 0 100 14 152 39L0 308Zm800 4-79 18-46 29 125 33Z" fill="#153649"/>
    <g stroke="#cfebe9" strokeWidth="1.4">
      {Array.from({length:12},(_,i)=><path key={i} d={`M${15+16*i} 219 216 ${60+i*12} ${417-i*16} 219M${394+13*i} 219 560 ${95+i*9} ${726-i*13} 219`}/>)}
    </g>
    <path d="M0 218h800v8H0zM209 270l3-224h8l4 224Zm343 0 4-188h8l4 188ZM114 226h10v44h-10zm277 0h10v44h-10zm306 0h10v44h-10z" fill="#e1efef"/>
    <path d="M0 216h800M211 49h10m-10 8h10m334 28h10m-10 8h10" stroke="#ff753b" strokeWidth="4"/>
    <path d="M207 263h20v10h-20zm343 0h20v10h-20z" fill="#bad1d6"/>
    <g stroke="#79b7c9" strokeLinecap="round" strokeWidth="2" opacity=".65">
      <path d="M74 318h134m15 0h39m88-27h83m12 0h30m129 49h85m-241-6h81m-332-48h40m-56 7h25m212 15h90M0 354h137m105-14h110M664 301h80"/>
      <path d="m88 111 10 7 12-7m12-18 9 6 12-6m544-20 10 7 11-7"/>
    </g>
    <path d="M556 280h76m-49 9h68m-95 8h49m-64 10h78m-24 13h29" stroke="#ff965c" strokeWidth="3" strokeLinecap="round"/>
  </svg>;
}
