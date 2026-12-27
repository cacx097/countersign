// A small engraved landscape for the corner of the sample letter.
export function Postage() {
  return <svg className="postage" viewBox="0 0 165 116" fill="none" aria-hidden="true">
    <defs>
      <mask id="edge"><rect x="65" y="8" width="86" height="100" fill="white"/>
        {Array.from({length: 13}, (_,i) => <g key={i} fill="black">
          <circle cx="65" cy={10+8*i} r="2.1"/><circle cx="151" cy={10+8*i} r="2.1"/>
          <circle cx={68+8*i} cy="8" r="2.1"/><circle cx={68+8*i} cy="108" r="2.1"/>
        </g>)}
      </mask>
      <pattern id="lines" width="3" height="3" patternUnits="userSpaceOnUse" patternTransform="rotate(38)">
        <path d="M0 0V3" stroke="currentColor" strokeWidth="1.6"/>
      </pattern>
      <clipPath id="frame"><rect x="74" y="17" width="68" height="82"/></clipPath>
    </defs>
    <g transform="rotate(9 108 58)" color="#236254">
      <rect x="65" y="8" width="86" height="100" fill="#c2d9cc" mask="url(#edge)"/>
      <rect x="71" y="14" width="74" height="88" stroke="currentColor"/>
      <g clipPath="url(#frame)">
        <path d="M74 17h68v82H74z" fill="#f9f4d9"/>
        {Array.from({length:21},(_,i)=><path key={i} d={`M74 ${17+i*2.6}h68`} stroke="currentColor" strokeWidth=".5"/>)}
        <circle cx="120" cy="42" r="11" fill="#f8bf74" stroke="#fff8db" strokeWidth="1.5"/>
        <path d="m71 65 16-24 12 14 7-6 10 9 19-15 10 7v24H71Z" fill="#dde6cf" stroke="currentColor"/>
        <path d="m71 65 16-24 5 13 4 4-6 4 16-13 10 9 19-15 10 7v24H71Z" fill="url(#lines)"/>
        <path d="m71 50 15 7 13 4 9 6 18-11 18-4v27H71Z" fill="currentColor"/>
        <path d="M74 68h68v31H74Z" fill="#f9f4d9"/>
        {Array.from({length:10},(_,i)=><path key={i} d={`M74 ${69+i*2}q9 -2 20 0t18 0m4 0h27`} stroke="currentColor" strokeWidth=".85"/>)}
        <path d="m74 76 14 4 16-1 14 7 24-12v25H74Z" fill="currentColor"/>
        {[80,87,92,132,139].map((x,i)=><path key={x} transform={`translate(${x} ${[55,63,68,62,55][i]})`} d="m0 0 5 12-3-1 5 10-4-1 5 8H-8l5-8-4 1 5-10-3 1Z" fill="currentColor"/>)}
        <path d="M85 92h12m22 0h12M102 90l3 3 6-6m-3 4 3 2 5-5" stroke="#f9f4d9" strokeWidth="1.3"/>
        <path d="m80 34 4 1 3-3m4-5 4 1 4-3" stroke="currentColor" strokeWidth="1.5"/>
      </g>
    </g>
    <g stroke="#344d46" opacity=".67" transform="rotate(-9 48 62)">
      {[0,5,10,15].map(y => <path key={y} d={`M3 ${57+y}q12-7 23-1t23-1t23 0`} strokeWidth="1.4"/>)}
      <circle cx="49" cy="63" r="26" strokeWidth="1.3"/><circle cx="49" cy="63" r="22" strokeDasharray="1 2"/>
    </g>
  </svg>
}
