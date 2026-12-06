import { useId } from 'react'

export function PurrlixExploreIcon({ kind }: { kind: 'mods' | 'servers' | 'wardrobe' }) {
  const id = useId().replace(/:/g, '')
  const colors = { mods: ['#d5fff8','#74ffdb','#2c859f'], servers: ['#fff9dd','#ffd48d','#ac7051'], wardrobe: ['#edfbff','#8cd6ff','#4a73ae'] }[kind]
  const dark = '#071726'
  return <svg viewBox="0 0 48 48" aria-hidden="true" className="purrlix-explore-glyph">
    <defs>
      <linearGradient id={id + 'top'} x2="0" y2="1"><stop stopColor={colors[0]}/><stop offset="1" stopColor={colors[1]}/></linearGradient>
      <linearGradient id={id + 'side'} x2="1" y2="1"><stop stopColor={colors[1]}/><stop offset="1" stopColor={colors[2]}/></linearGradient>
    </defs>
    <ellipse cx="24" cy="42" rx="16" ry="3.4" fill={dark} opacity=".68"/>
    {kind === 'mods' && <>
      <path d="m6 21 18-11 18 10-18 11z" fill={'url(#' + id + 'top)'}/>
      <path d="M6 21v10l18 11V31z" fill={colors[2]}/><path d="m24 31 18-11v11L24 42z" fill={'url(#' + id + 'side)'}/>
      <path d="m15 17 9-5 9 5-9 5z" fill={colors[2]}/><path d="m15 11 9-5 9 5-9 5z" fill={colors[0]}/><path d="m15 11 9 5v8l-9-5z" fill={colors[2]}/><path d="m24 16 9-5v8l-9 5z" fill={colors[1]}/>
      <path d="m29 33 8-5v3l-8 5z" fill={colors[0]}/>
    </>}
    {kind === 'servers' && <>
      <path d="m9 17 16-9 15 8v17l-16 9-15-9z" fill={colors[2]}/><path d="m9 17 16-9 15 8-16 10z" fill={colors[0]}/><path d="m24 26 16-10v17l-16 9z" fill={colors[1]}/>
      <path d="m13 23 7 4v2l-7-4zm0 5 7 4v2l-7-4zm15 3 8-5v2l-8 5z" fill={dark}/>
      <path d="m25 11 7 4-7 4-7-4z" fill={colors[2]}/>
    </>}
    {kind === 'wardrobe' && <>
      <path d="M9 18 24 7l15 11-15 21z" fill={colors[2]} transform="translate(1 3)"/>
      <path d="M9 18 24 7l15 11-15 21z" fill={'url(#' + id + 'side)'}/>
      <path d="m9 18 15-11-5 11 5 21z" fill={colors[1]}/><path d="m19 18 5-11 5 11z" fill={colors[0]}/>
      <path d="m34 6 1.5 4.5 4.5 1.5-4.5 1.5L34 18l-1.5-4.5L28 12l4.5-1.5z" fill={colors[0]}/>
    </>}
  </svg>
}
