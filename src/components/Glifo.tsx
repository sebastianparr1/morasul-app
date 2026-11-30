import type { Fruta } from '../lib/sabores'

// SVG de design/Glyph.dc.html
export default function Glifo({ kind, fruit, leaf, size = 56 }: { kind: Fruta; fruit: string; leaf: string; size?: number }) {
  const p = { width: size, height: size, viewBox: '0 0 64 64', 'aria-hidden': true as const, style: { display: 'block' } }
  switch (kind) {
    case 'oval':
      return (
        <svg {...p}>
          <ellipse cx="32" cy="37" rx="18" ry="22" fill={fruit} />
          <path d="M32 16 Q27 8 19 8 M32 16 Q37 8 45 8" fill="none" stroke={leaf} strokeWidth="4" strokeLinecap="round" />
          <ellipse cx="25" cy="31" rx="4" ry="9" fill="#FFFFFF" fillOpacity="0.28" />
        </svg>
      )
    case 'lemon':
      return (
        <svg {...p}>
          <ellipse cx="32" cy="35" rx="23" ry="17" fill={fruit} />
          <circle cx="8" cy="35" r="4.5" fill={fruit} />
          <circle cx="56" cy="35" r="4.5" fill={fruit} />
          <path d="M34 18 Q38 9 47 10 Q43 18 34 18Z" fill={leaf} />
          <ellipse cx="24" cy="29" rx="7" ry="3.5" fill="#FFFFFF" fillOpacity="0.32" transform="rotate(-20 24 29)" />
        </svg>
      )
    case 'cluster':
      return (
        <svg {...p}>
          {[[25, 23], [39, 23], [18, 36], [32, 36], [46, 36], [25, 49], [39, 49]].map(([x, y]) => (
            <circle key={`${x}-${y}`} cx={x} cy={y} r="8.5" fill={fruit} />
          ))}
          <path d="M32 14 Q34 5 45 4 Q44 13 32 14Z" fill={leaf} />
          {[[22, 20], [36, 20], [29, 33], [43, 33]].map(([x, y]) => (
            <circle key={`b${x}-${y}`} cx={x} cy={y} r="2.4" fill="#FFFFFF" fillOpacity="0.35" />
          ))}
        </svg>
      )
    case 'mango':
      return (
        <svg {...p}>
          <path d="M12 40 Q8 16 32 11 Q58 7 53 34 Q49 57 27 55 Q14 53 12 40Z" fill={fruit} />
          <path d="M30 12 Q36 3 47 5 Q43 14 30 12Z" fill={leaf} />
          <path d="M20 33 Q22 25 29 21" fill="none" stroke="#FFFFFF" strokeOpacity="0.38" strokeWidth="4" strokeLinecap="round" />
        </svg>
      )
    case 'wedge':
      return (
        <svg {...p}>
          <path d="M6 46 L38 15 L58 46Z" fill={fruit} />
          <circle cx="38" cy="32" r="2.6" fill="#FFFFFF" fillOpacity="0.5" />
          <circle cx="46" cy="40" r="2" fill="#FFFFFF" fillOpacity="0.5" />
          <rect x="16" y="39" width="34" height="16" rx="4" fill={leaf} />
          <rect x="20" y="42" width="12" height="3" rx="1.5" fill="#FFFFFF" fillOpacity="0.4" />
        </svg>
      )
    default:
      return (
        <svg {...p}>
          <circle cx="32" cy="37" r="22" fill={fruit} />
          <path d="M32 15 Q38 3 52 6 Q47 18 32 15Z" fill={leaf} />
          <path d="M18 31 Q22 23 30 21" fill="none" stroke="#FFFFFF" strokeOpacity="0.38" strokeWidth="4" strokeLinecap="round" />
        </svg>
      )
  }
}
