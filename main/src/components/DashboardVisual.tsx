import React from 'react';
const styles:Record<string,{color:string;bg:string;path:string}>={
 server:{color:'#2563a8',bg:'#e8f1ff',path:'M4 4h16v6H4z M4 14h16v6H4z M7 7h.1 M7 17h.1 M11 7h6 M11 17h6'},
 license:{color:'#7447b5',bg:'#f1e9fc',path:'M6 3h9l4 4v14H6z M14 3v5h5 M9 12h6 M9 16h6'},
 ssl:{color:'#087d62',bg:'#e4f5ee',path:'M12 3 20 6v6c0 4-3 7-8 9-5-2-8-5-8-9V6z M8 12l3 3 5-6'},
 proxy:{color:'#007d99',bg:'#e4f5fa',path:'M9 3h6v6H9z M3 15h6v6H3z M15 15h6v6h-6z M12 9v3H6v3 M12 12h6v3'},
 os:{color:'#355cb4',bg:'#eaf0ff',path:'M3 4h18v13H3z M8 21h8 M12 17v4 M7 8l3 3-3 3 M13 14h4'},
 platform:{color:'#7849b8',bg:'#f2ebff',path:'M12 3 3 8l9 5 9-5z M3 12l9 5 9-5 M3 16l9 5 9-5'},
 virtualization:{color:'#087d62',bg:'#e5f6ef',path:'M3 3h18v18H3z M6 6h5v5H6z M13 13h5v5h-5z M11 8h4v5'},
 project:{color:'#94610c',bg:'#fff3d6',path:'M3 6h7l2 2h9v12H3z M3 10h18'},
 recorded:{color:'#13815d',bg:'#e4f6ed',path:'M3 4h18v13H3z M6 11h3l2-4 3 7 2-3h2 M8 21h8 M12 17v4'},
 unmonitored:{color:'#b42318',bg:'#feeae7',path:'M3 4h18v13H3z M8 8l8 6 M16 8l-8 6 M8 21h8 M12 17v4'},
 unknown:{color:'#a94719',bg:'#fff0e4',path:'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20 M9 8a3 3 0 1 1 4 3c-1 1-1 1-1 3 M12 17h.1'},
 excluded:{color:'#64748b',bg:'#edf1f5',path:'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20 M8 12h8'},
 conflict:{color:'#b42318',bg:'#feeae7',path:'M8 4h12v12H8z M4 8v12h12 M14 7v4 M14 13h.1'},
 duplicate:{color:'#94610c',bg:'#fff3d6',path:'M8 4h12v12H8z M4 8v12h12'},
 staging:{color:'#b85a11',bg:'#fff0db',path:'M3 6h17 M16 2l4 4-4 4 M21 18H4 M8 14l-4 4 4 4'},
 capacity:{color:'#8054ad',bg:'#f3ebfb',path:'M6 6h12v12H6z M9 9h6v6H9z M9 3v3 M15 3v3 M9 18v3 M15 18v3 M3 9h3 M3 15h3 M18 9h3 M18 15h3'},
 'class:pending':{color:'#2563a8',bg:'#e8f1ff',path:'M6 17h12a4 4 0 0 0 1-8 7 7 0 0 0-13-1 4.5 4.5 0 0 0 0 9z M12 10v3 M12 15h.1'},
 'class:unclassified':{color:'#64748b',bg:'#edf1f5',path:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z M16 17h3'},
 actionable:{color:'#b85a11',bg:'#fff0db',path:'M12 3 2 21h20z M12 9v5 M12 17h.1'},
};
export const dashboardColor=(key:string)=> (styles[key]||styles.server).color;
export function DashboardIcon({name}:{name:string}){const s=styles[name]||styles.server;return <span className="dashboard-color-icon" aria-hidden="true" style={{color:s.color,background:s.bg}}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d={s.path}/></svg></span>;}
