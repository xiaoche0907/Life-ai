
function sampleSVG(after){
 const amber=after?'#dc711e':'#be692b'
 return 'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="1800" height="1200" viewBox="0 0 1200 800">
 <defs>
 <linearGradient id="wall" x2=".95" y2=".46"><stop stop-color="#442921"/><stop offset=".43" stop-color="#c18158"/><stop offset="1" stop-color="#ffdfaa"/></linearGradient>
 <linearGradient id="floor" x2=".5" y2="1"><stop stop-color="#ba724c"/><stop offset="1" stop-color="#ffd599"/></linearGradient>
 <linearGradient id="case"><stop stop-color="#623011"/><stop offset=".026" stop-color="#fff0c5"/><stop offset=".07" stop-color="#874015"/><stop offset=".16" stop-color="#f7b55f"/><stop offset=".76" stop-color="#fbb45f"/><stop offset=".92" stop-color="#722709"/><stop offset=".975" stop-color="#fff6d7"/><stop offset="1" stop-color="#422108"/></linearGradient>
 <linearGradient id="gold"><stop stop-color="#3b1d08"/><stop offset=".28" stop-color="#eca959"/><stop offset=".44" stop-color="#fff5d2"/><stop offset=".67" stop-color="#d59141"/><stop offset=".84" stop-color="#77360a"/><stop offset="1" stop-color="#ffd687"/></linearGradient>
 <linearGradient id="oil" x2=".36" y2="1"><stop stop-color="#551b03"/><stop offset=".4" stop-color="${amber}"/><stop offset=".8" stop-color="#f39a30"/><stop offset=".955" stop-color="#ffcf6d"/><stop offset="1" stop-color="#861d00"/></linearGradient>
 <linearGradient id="ebony"><stop stop-color="#110f10"/><stop offset=".22" stop-color="#4a3730"/><stop offset=".4" stop-color="#231915"/><stop offset=".91" stop-color="#0e0a08"/><stop offset="1" stop-color="#4b3225"/></linearGradient>
 <filter id="soft" x="-90%" y="-90%" width="290%" height="290%"><feGaussianBlur stdDeviation="18"/></filter>
 <filter id="shadow" x="-90%" y="-90%" width="290%" height="290%"><feGaussianBlur stdDeviation="7"/></filter>
 <pattern id="ribs" width="7" height="2" patternUnits="userSpaceOnUse"><rect width="2" height="2" fill="#ffdfbd" opacity=".24"/></pattern>
 </defs>
 <path fill="url(#wall)" d="M0 0h1200v800H0z"/>
 <g filter="url(#soft)" fill="#39201b" opacity=".48"><path d="M-140 430L520-95H310L-140 241ZM-90 760L955-50H744L-40 551ZM361 770l950-767V224L655 770Z"/></g>
 <path fill="url(#floor)" d="M0 633L1200 543V830H0Z"/>
 <path fill="#562817" filter="url(#shadow)" d="M713 689L-28 793V674L446 629Z"/>
 <ellipse cx="592" cy="678" rx="192" ry="19" fill="#441e0c" filter="url(#shadow)"/>
 <path d="M470 674Q653 688 890 792L694 752Z" fill="#ffea93" filter="url(#shadow)"/>
 <rect x="403" y="238" width="394" height="441" rx="59" fill="url(#case)" stroke="#5a3218" stroke-width="4"/>
 <rect x="415" y="247" width="370" height="417" rx="50" fill="url(#oil)" stroke="#f8b865" stroke-width="3"/>
 <rect x="429" y="266" width="342" height="380" rx="39" fill="none" stroke="#5b1904" stroke-width="9"/>
 <path d="M438 299Q588 285 762 297" fill="none" stroke="#ffdc99" stroke-width="6"/>
 <path d="M458 255Q419 281 455 650" fill="none" stroke="#fff9cc" opacity=".42" stroke-width="9"/>
 <path d="M758 301L748 619" stroke="#722002" opacity=".53" stroke-width="14"/>
 <path d="M445 659Q611 688 757 655" fill="none" stroke="#fffde0" stroke-width="4"/>
 <rect x="516" y="184" width="168" height="68" rx="9" fill="url(#gold)" stroke="#4a2108" stroke-width="4"/>
 <rect x="493" y="78" width="214" height="134" rx="19" fill="url(#ebony)" stroke="#1e110a" stroke-width="3"/>
 <rect x="497" y="84" width="206" height="121" rx="16" fill="url(#ribs)"/>
 <rect x="492" y="194" width="216" height="9" rx="3" fill="url(#gold)"/>
 <rect x="471" y="348" width="258" height="202" rx="3" fill="#fff0cc" stroke="#91431c" stroke-width="2"/>
 <g text-anchor="middle" fill="#361d12" font-family="Georgia,serif">
 <text x="600" y="392" font-size="14" letter-spacing="4">ATELIER</text>
 <text x="600" y="460" font-size="55" letter-spacing="5">SOLÉA</text>
 <text x="600" y="517" font-size="12" letter-spacing="3">N° 07   /   AMBRE</text></g>
 ${after?'<g fill="none" stroke="#ba7937" stroke-width="2"><rect x="478" y="355" width="244" height="188"/><path d="M524 484H676"/></g><path d="M599 98L608 128L633 142L609 150L600 183L591 150L567 142L591 128Z" fill="url(#gold)"/>':
 '<path stroke="#472116" opacity=".47" d="M495 435l26-60m-27 45l18-28M667 533l41-60M722 577l28 9" stroke-width="3"/><g fill="#6c381b" opacity=".71"><circle cx="904" cy="671" r="13"/><circle cx="930" cy="688" r="6"/><circle cx="875" cy="662" r="5"/></g>'}
 </svg>`)
}
