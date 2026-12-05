import { useId } from 'react'

export function PurrlixExploreIcon({ kind }: { kind: 'mods' | 'servers' | 'wardrobe' }) {
  const id = useId().replace(/:/g, '')
  const colors = { mods: ['#e1ffef','#5ce8bf','#258782'], servers: ['#fff2df','#ff98c6','#a0488b'], wardrobe: ['#fff6ff','#c69bff','#7747bd'] }[kind]
  const dark = '#241947'
  return <svg viewBox="0 0 48 48" aria-hidden="true" className="purrlix-explore-glyph">
    <defs>
      <linearGradient id={id + 'top'} x2="0" y2="1"><stop stopColor={colors[0]}/><stop offset="1" stopColor={colors[1]}/></linearGradient>
      <linearGradient id={id + 'side'} x2="1" y2="1"><stop stopColor={colors[1]}/><stop offset="1" stopColor={colors[2]}/></linearGradient>
    </defs>
    <ellipse cx="24" cy="42" rx="16" ry="3.4" fill={dark} opacity=".68"/>
    {kind === 'mods' && <>
      <path d="M7 17 24 8l17 9-17 10z" fill={'url(#' + id + 'top)'}/>
      <path d="M7 17v14l17 10V27z" fill={colors[2]}/><path d="m24 27 17-10v14L24 41z" fill={'url(#' + id + 'side)'}/>
      <path d="m15 16 9-5 8 4-8 5zM11 22l4 2v5l-4-2zM28 28l8-5v2l-8 5z" fill={colors[0]}/>
    </>}
    {kind === 'servers' && <>
      <path d="m6 16 12-8h18l6 6-12 8H10zM6 26l12-8h18l6 6-12 8H10z" fill={'url(#' + id + 'top)'}/>
      <path d="M6 16h25v8H6zm0 11h25v8H6z" fill={'url(#' + id + 'side)'}/>
      <path d="m31 16 11-7v10l-11 5zm0 11 11-7v10l-11 5z" fill={colors[2]}/>
      <path d="M10 19h4v2h-4zm0 11h4v2h-4zm8-11h8v2h-8zm0 11h8v2h-8z" fill={colors[0]}/>
    </>}
    {kind === 'wardrobe' && <>
      <path d="M24 4 29 16l13 2-10 9 3 13-11-7-11 7 2-13-10-9 14-2z" fill={colors[2]} transform="translate(2 3)"/>
      <path d="M24 4 29 16l13 2-10 9 3 13-11-7-11 7 2-13-10-9 14-2z" fill={'url(#' + id + 'top)'}/>
      <path d="M24 9v15l-12-4 10-2zm2 16 10-4-7 7 3 8-8-5z" fill={colors[0]} opacity=".82"/>
    </>}
  </svg>
}
