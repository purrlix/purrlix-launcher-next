import { PURRLIX_FOX_ID, PURRLIX_COMET_ID, PURRLIX_MOTH_ID, PURRLIX_PINIONS_ID, PURRLIX_LANTERN_ID, PURRLIX_CROWN_ID, PURRLIX_EMBER_ID, PURRLIX_PRISM_ID, ZERO_ANGEL_ID, ZERO_ROBO_ID, type WardrobeSlot } from '../../lib/purrlixWardrobe'

export function WardrobeArt({ slot, color, itemId }: { slot: WardrobeSlot; color: string; itemId?: string }) {
  const foreground = '#fff1fc'
  const shadow = '#211235'
  return (
    <svg viewBox="0 0 32 32" fill={color} shapeRendering="crispEdges" aria-hidden="true">
      {slot === 'head' && itemId === PURRLIX_CROWN_ID && <><path d="M3 12h4v4h4v-6h3v6h4v-6h3v6h4v-4h4v14H3z"/><path fill={foreground} d="M4 23h24v2H4zM13 3h6v4h-6zM4 7h4v3H4zm20 0h4v3h-4z"/></>}
      {slot === 'head' && itemId !== PURRLIX_CROWN_ID && <><path d="M4 9h5v6h4V7h6v8h4V9h5v17H4z"/><path fill={shadow} d="M4 21h24v5H4z"/><path fill={foreground} d="M14 16h4v4h-4z"/></>}
      {slot === 'body' && itemId === PURRLIX_PRISM_ID && <><path fill={shadow} d="M13 4h6v3h4v4h4v8h-4v4h-4v4h-6v-4H9v-4H5v-8h4V7h4z"/><path d="M13 8h6v4h4v6h-4v4h-6v-4H9v-6h4z"/><path fill={foreground} d="M13 10h3v6h-4v-4h1z"/></>}
      {slot === 'body' && itemId === PURRLIX_LANTERN_ID && <><path d="M12 4h8v4h5v17H7V8h5z"/><path fill={shadow} d="M10 11h12v11H10z"/><path fill={foreground} d="M13 13h6v7h-6z"/></>}
      {slot === 'body' && itemId !== PURRLIX_PRISM_ID && itemId !== PURRLIX_LANTERN_ID && <><path fill={shadow} d="M12 5h8v5h7v8h-4v8H9v-8H5v-8h7z"/><path d="M14 7h4v6h7v4h-6v6h-6v-6H7v-4h7z"/><path fill={foreground} d="M14 13h4v4h-4z"/></>}
      {slot === 'back' && itemId === PURRLIX_COMET_ID && <><path d="M10 5h12v4h4v17h-4v3H10v-3H6V9h4z"/><path fill={shadow} d="M11 11h10v10H11z"/><path fill={foreground} d="M13 13h6v6h-6zM6 25h4v6H6zm16 0h4v6h-4z"/></>}
      {slot === 'back' && itemId === PURRLIX_PINIONS_ID && <><path d="M1 7c9-3 14 0 15 8C17 7 22 4 31 7l-6 4 5-1-9 6 6-2-9 7 5-2-6 8h-2l-6-8 5 2-9-7 6 2-9-6 5 1z"/><path fill={foreground} d="M3 7c7-1 11 1 12 6L8 10zm26 0c-7-1-11 1-12 6l7-3z"/></>}
      {slot === 'back' && itemId === ZERO_ANGEL_ID && <><path d="M1 7c6-5 12 1 15 9C19 8 25 2 31 7l-4 7-1 5-7 5-3 3-3-3-7-5-1-5z"/><path fill={foreground} d="M3 7c5-1 9 3 11 7L7 9zm26 0c-5-1-9 3-11 7l7-5z"/></>}
      {slot === 'back' && itemId === ZERO_ROBO_ID && <><path d="M1 4l10 6 3 7h4l3-7 10-6-4 13-7 3-4 7-4-7-7-3z"/><path fill={shadow} d="M5 10l7 4 2 4-6-3zm22 0-7 4-2 4 6-3z"/><path fill={foreground} d="M14 17h4v3h-4z"/></>}
      {slot === 'back' && itemId !== ZERO_ANGEL_ID && itemId !== ZERO_ROBO_ID && itemId !== PURRLIX_PINIONS_ID && itemId !== PURRLIX_COMET_ID && <><path d="M10 6h12v3h4v18H6V9h4z"/><path fill={shadow} d="M9 11h14v6H9z"/><path fill={foreground} d="M12 20h8v3h-8z"/></>}
      {slot === 'pet' && itemId === PURRLIX_EMBER_ID && <><path d="M13 2h4v5h4v4h4v4h5v7h-7v5H9v-5H2v-7h6v-4h5z"/><path fill={shadow} d="M10 14h12v10H10z"/><path fill={foreground} d="M12 16h3v3h-3zm5 0h3v3h-3zM13 8h4v4h-4z"/></>}
      {slot === 'pet' && itemId === PURRLIX_FOX_ID && <><path d="M4 5h4v7h16V5h4v15h-4v5h-5v3h-6v-3H8v-5H4z"/><path fill={foreground} d="M8 18h6v3h4v-3h6v5h-6v4h-4v-4H8z"/><path fill={shadow} d="M9 15h3v3H9zm11 0h3v3h-3zm-6 7h4v3h-4z"/></>}
      {slot === 'pet' && itemId === PURRLIX_MOTH_ID && <><path d="M3 6h8v3h4v4h2V9h4V6h8v10h-3v7h-5v3h-4v-7h-2v7h-4v-3H6v-7H3z"/><path fill="#9375c2" d="M8 12h4v5H8zm12 0h4v5h-4z"/><path fill={shadow} d="M14 12h4v7h-4z"/></>}
      {slot === 'pet' && itemId !== PURRLIX_EMBER_ID && itemId !== PURRLIX_MOTH_ID && itemId !== PURRLIX_FOX_ID && <><path d="M14 3h4v6h8v4h3v11h-4v4H7v-4H3V13h3V9h8z"/><path fill={shadow} d="M9 15h14v8H9z"/><path fill={foreground} d="M11 17h3v3h-3zm7 0h3v3h-3zM14 3h4v3h-4z"/></>}
      {slot === 'emote' && <><path d="M13 7h5v9l3-3h4v4h3v8h-4v4H12v-3H8v-6h4v2h1z"/><path fill={foreground} d="M5 5h4v3H5zM3 10h5v3H3zM22 4h5v3h-5z"/></>}
      {slot === 'cape' && <><path d="M9 4h14v24H9z"/><path fill={shadow} d="M9 25h14v3H9z"/><path fill={foreground} d="M12 9h8v8h-5v5h-3zm3 3v2h2v-2z"/></>}
    </svg>
  )
}
