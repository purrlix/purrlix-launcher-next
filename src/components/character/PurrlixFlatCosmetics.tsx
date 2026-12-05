import { useEffect, useState } from 'react'
import { loadWardrobeCape } from '../../lib/purrlixCosmeticModel'
import { LOCAL_WARDROBE, localCapeFile, type LocalLook } from '../../lib/purrlixWardrobe'
import { WardrobeArt } from './PurrlixWardrobeArt'

export function PurrlixFlatCosmetics({ worn }: { worn: LocalLook }) {
  const [cape, setCape] = useState<{ id: string; src: string }>()
  useEffect(() => {
    const id = worn.cape
    if (!id || !localCapeFile(id)) return
    let alive = true
    void loadWardrobeCape(id).then((image) => { if (alive) setCape({ id, src: image.src }) }).catch(() => {})
    return () => { alive = false }
  }, [worn.cape])
  const custom = cape && cape.id === worn.cape ? <img className="pw-flat-custom-cape" key={cape.id} src={cape.src} alt="" /> : null
  return [custom, ...LOCAL_WARDROBE.filter((item) => item.slot !== 'emote' && worn[item.slot] === item.id).map((item) =>
    item.slot === 'cape'
      ? <span className="pw-flat-cape" key={item.id} aria-hidden="true" />
      : <span className={'pw-flat-accessory pw-flat-' + item.slot} key={item.id} data-item-id={item.id} aria-hidden="true"><WardrobeArt slot={item.slot} color={item.tint} itemId={item.id} /></span>,
  )]
}
