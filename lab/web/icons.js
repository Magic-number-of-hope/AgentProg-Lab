const paths={
 screen:'M4 4h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2M12 4v14M8 21h8',
 lab:'M9 3h6M10 3v6l-6 10a1.4 1.4 0 0 0 1.3 2h13.4a1.4 1.4 0 0 0 1.3-2L14 9V3M8 14h8',
 history:'M3 12a9 9 0 1 0 2.6-6.4L3 8M3 3v5h5M12 7v5l3 2',
 book:'M12 6v15C9 18 6 18 2 19V4c4-1 7-1 10 2 3-3 6-3 10-2v15c-4-1-7-1-10 2',
 chip:'M6 5h12a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1M9 9h6v6H9zM9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3',
 close:'M6 6l12 12M18 6L6 18',next:'M9 6l6 6-6 6',down:'M6 9l6 6 6-6',
 up:'M6 15l6-6 6 6',plus:'M12 5v14M5 12h14',
 play:'M6 4.8a1 1 0 0 1 1.5-.8l12 7a1.1 1.1 0 0 1 0 2l-12 7a1 1 0 0 1-1.5-.8z',
 stop:'M5 5h14v14H5z',pause:'M8 5v14M16 5v14',step:'M5 5l10 7-10 7zM19 5v14',
 check:'M5 12l4.5 4.5L19 7',ok:'M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 1 1 19 0M8 12l3 3 5-6',
 expand:'M4 10V4h6M14 4h6v6M4 14v6h6M20 14v6h-6', zoom:'M17 17l5 5M19 10.5a8.5 8.5 0 1 1-17 0 8.5 8.5 0 0 1 17 0M7 10.5h7M10.5 7v7',
 branch:'M4 5h4v4H4zM16 4h4v4h-4zM16 16h4v4h-4zM8 7h4l4-1M12 7v9a2 2 0 0 0 2 2h2',
 bars:'M4 3v17h17M8 15v-3M13 15V6M18 15V9',external:'M9 5H5a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1v-5M14 4h6v6M20 4L10 14',
 download:'M12 3v12M7 10l5 5 5-5M4 15v5h16v-5',
 clock:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 6v6l4 2',
 info:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 11v5M12 7.5v.3',
 dot:'M9 12a3 3 0 1 0 6 0 3 3 0 1 0-6 0',arrow:'M4 12h16M14 6l6 6-6 6',
 log:'M4 5l5 5-5 5M11 17h9',task:'M8 5H5a1 1 0 0 0-1 1v14h16V6a1 1 0 0 0-1-1h-3M8 3h8v4H8zM8 13l3 3 5-5',
 switch:'M4 7h16l-4-4M20 17H4l4 4',reset:'M3 12a9 9 0 1 0 2.6-6.4L3 8M3 3v5h5',
 settings:'M3 7h10m4 0h4M3 17h4m4 0h10M17 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0M11 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0'
};
export const icon=(id,size=17)=>'<svg width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="'+(['play','stop'].includes(id)?'currentColor':'none')+'" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+paths[id]+'"/></svg>';

