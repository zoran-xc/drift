/** Original 24-unit filled silhouettes. Cutouts stay legible without color. */
const silhouettes: Record<string,string> = {
  deck:'M2 12l10-5 10 5-10 5zM2 14l9 4.5V22l-9-4.6zm20 0v3.4L13 22v-3.5z',
  'tri-deck':'M2 15 12 5l10 10zm0 2h20v3H2z',
  floor:'M2 12 12 7l10 5-10 5zm3 0 7 3.4 7-3.4-7-3.4z',
  'tri-floor':'M2 18 12 6l10 12zm4.1-1.6h11.8L12 9.2z',
  platform:'M2 9 12 4l10 5-10 5zm1 2.6 3 1.5V20H3zm18 0V20h-3v-6.9zM10.6 15h2.8v6h-2.8z',
  'tri-platform':'M2 13 12 4l10 9zm1 2h3v5H3zm15 0h3v5h-3zm-7.5 0h3v6h-3z',
  'roof-slope':'M2 17 8 6l14 4-6 11zm6.9-7.9-4.2 6.8 1.3.4 4.3-6.9zm3.3.9-4.4 6.9 1.3.4 4.3-6.9z',
  'roof-outer':'M2 19 11 5l11 6-8 9zm9-10.2L5 17.7l7.5.8z',
  'roof-inner':'M3 6l9 5 9-5v9l-9 6-9-6zm2.5 4v3.6l5.4 3.4v-4.3zm13 0-5.4 2.7V17l5.4-3.4z',
  'roof-gable':'M2 16 12 5l10 11-3 1-7-7-7 7zm4 3 6-6 6 6z',
  'roof-l':'M4 3h7v10h10v7H4zm2.5 2.5v12h12v-2h-10v-10z',
  'roof-t':'M2 4h20v7h-6v10H8V11H2zm3 2.5v2h5.5v10h3v-10H19v-2z',
  'roof-cross':'M8 2h8v6h6v8h-6v6H8v-6H2V8h6zm2.5 2.5v6h-6v3h6v6h3v-6h6v-3h-6v-6z',
  'roof-cap':'M2 18 12 5l10 13zM6.3 16h11.4L12 8.4zm4.2-2h3v2.4h-3z',
  'roof-pyramid':'M2 16 12 3l10 13-10 5zm10-8.5-6.3 8.4 5.5 2.6zm1 0 .8 11 4.5-2.6z',
  post:'M8 4h8v16H8zm-3-2h14v2H5zm0 18h14v2H5z',
  'half-post':'M8 10h8v10H8zm-3-2h14v2H5zm0 12h14v2H5z',
  beam:'M2 9h20v6H2zm0-2h2v10H2zm18 0h2v10h-2z',
  'half-beam':'M4 9h11v6H4zm-2-2h2v10H2zm13 0h2v10h-2z',
  wall:'M3 4h18v16H3zm1.8 4v1h14.4V8zm0 4v1h14.4v-1zm0 4v1h14.4v-1z',
  'half-wall':'M3 11h18v9H3zm1.8 3v1h14.4v-1zm0 3v1h14.4v-1z',
  window:'M3 4h18v16H3zm4 4v6h10V8zm4.2 0h1.6v6h-1.6z',
  'half-window':'M3 10h18v10H3zm4 2v4.7h10V12zm4.2 0h1.6v4.7h-1.6z',
  door:'M4 3h16v18h-3V6H7v15H4zm5 5h6v13H9zm4 7v1.5h1V15z',
  'triangle-wall':'M3 4l18 16H3zm2 9v1h6v-1zm0 3v1h10v-1z',
  'inverse-wall':'M3 4h18L3 20zm2 4v1h11V8zm0 3v1h7v-1z',
  'pyramid-wall':'M2 20 12 4l10 16zm6-4v1h8v-1zm2-4v1h4v-1z',
  fence:'M3 5h3v15H3zm7.5 0h3v15h-3zm7.5 0h3v15h-3zM6 8h4.5v2.8H6zm7.5 0H18v2.8h-4.5zM6 14h4.5v2.8H6zm7.5 0H18v2.8h-4.5z',
  gate:'M2 5h3v15H2zm17 0h3v15h-3zM6 7h12v11H6zm2 2v7h8V9zm0 5.5 7-5.4 1 1.3-7 5.6z',
  stairs:'M2 21v-5h5v-4h5V8h5V4h5v5L8 21z',
  'half-stairs':'M3 21v-5h5v-4h6V8h5v5L9 21z',
  ladder:'M6 2h2.8v20H6zm9.2 0H18v20h-2.8zM9 4.5h6v2.3H9zm0 4.1h6v2.3H9zm0 4.3h6v2.3H9zm0 4.2h6v2.3H9z',
  'half-ladder':'M6 8h2.8v14H6zm9.2 0H18v14h-2.8zM9 10h6v2.3H9zm0 4.1h6v2.3H9zm0 4.3h6v2.3H9z',
  rough:'M2 8l9-3 2 5-9 3zm9 3 10-3 1.5 4L12 16zm-8 4 9 2-1 4-9-2z',
  wood:'M4 5h16v4H4zm0 5h16v4H4zm0 5h16v4H4z',
  thatch:'M2 18C2 10 11 4 22 4c-2 10-10 17-19 16zm3 1L18 7l-2.3.8L5 17.3z',
  strong:'M3 4h18v16H3zm2 2v1.7h14V6zm0 4.8v2.4h14v-2.4zM5 16v1.7h14V16z',
  rope:'M12 3c5.6 0 10 3.9 10 8.8 0 4.6-3.6 8.3-8.4 8.8l-4 1.2-1.4-2.1 4.4-2.4 1.4.5c3-.6 5.1-2.8 5.1-6 0-3.4-3.2-6.1-7.1-6.1S5 8.3 5 11.8c0 2.7 2 4.9 4.9 5.7l-3.2 1.4A8.8 8.8 0 0 1 2 11.8C2 6.9 6.4 3 12 3zm0 4.2c3 0 5.4 2 5.4 4.6s-2.4 4.6-5.4 4.6-5.4-2-5.4-4.6S9 7.2 12 7.2zm0 2.2c-1.8 0-3.2 1.1-3.2 2.4s1.4 2.4 3.2 2.4 3.2-1.1 3.2-2.4-1.4-2.4-3.2-2.4z',
  maintenance:'M15 2l6 3 1 4-4 4-3-2-9 11-4-4 10-10-2-3z',
  repair:'M18 2l-2 4 2 2 4-2c0 5-4 9-9 8L6 22l-4-4 8-8c-1-5 3-9 8-8z',
  upgrade:'M2 7l10-5 10 5-10 5zm1 7c0-2.3 5-2.3 5 0v4.7c0 2.3-5 2.3-5 0zm13 0c0-2.3 5-2.3 5 0v4.7c0 2.3-5 2.3-5 0z',
  reinforce:'M12 2l9 4v6c0 5.2-3.5 8.3-9 10-5.5-1.7-9-4.8-9-10V6zm0 4.1-5.6 2.5v3.2c0 3 1.8 5.2 5.6 6.7 3.8-1.5 5.6-3.7 5.6-6.7V8.6z',
  refit:'M2 7l5-5v3h14v4H7v3zm20 10-5 5v-3H3v-4h14v-3z',
  pointer:'M5 2l15 13-7-.4-2.4 6.5z',
  locked:'M7 9V7a5 5 0 0 1 10 0v2h2v12H5V9zm2.4 0h5.2V7a2.6 2.6 0 0 0-5.2 0z',
};
export const RAFT_BUILD_GROUP_ICONS = {
  foundation:'deck',roof:'roof-gable',supports:'post',enclosure:'window',
  'sloped-wall':'triangle-wall',fence:'fence',access:'stairs',maintenance:'maintenance',
} as const;

export function getRaftBuildIcon(key:string):string | undefined { return silhouettes[key]; }

export function RaftBuildIcon({ icon, size = 24 }: {icon:string;size?:number}) {
  const path = getRaftBuildIcon(icon);
  if (!path) return null;
  return <svg aria-hidden="true" focusable="false" width={size} height={size} viewBox="0 0 24 24" fill="currentColor">
    <path d={path} fillRule="evenodd" />
  </svg>;
}
