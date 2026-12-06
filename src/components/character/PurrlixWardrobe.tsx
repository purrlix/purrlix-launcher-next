import { useEffect, useRef, useState } from 'react'
import { LOCAL_WARDROBE, PURRLIX_CAPE_ID, capeIdOf, localCapeFile, parseLocalLook, takeWardrobeSelection, readLocalLook, toggleLocalItem, writeLocalLook, type LocalItem, type LocalLook } from '../../lib/purrlixWardrobe'
import { localLobbyModel, saveLobbySkin, selectedLocalLobbyLook, selectLobbyModel } from '../../lib/lobbySkin'
import { toPngBase64 } from '../../lib/localLook'
import { detectSlimFromUrl } from '../../lib/skinArms'
import { useAccounts, type Account } from '../../state/accounts'
import { ensureMsAuth } from '../../state/msLogin'
import { SKINS_IMPORT_EVENT, SKINS_TAKE_OFF_EVENT, SKINS_UPLOAD_EVENT, useTopBar } from '../../state/topbar'
import { addOutfit, loadOutfits, removeOutfit, saveOutfits, type Outfit } from '../../state/outfits'
import { listTextures, msUploadSkin, pickTexture, saveTexture, setLocalSkin, type TextureEntry } from '../../ipc/commands'
import { hasTauri } from '../../ipc/tauri'
import { PixelField } from '../lobby/PixelField'
import { SectionBar, type Section } from './Sections'
import { PurrlixWardrobeStage } from './PurrlixWardrobeStage'
import { WardrobeArt } from './PurrlixWardrobeArt'
import { validLocalCapePng } from '../../lib/purrlixCosmeticModel'
import '../../styles/pixel/purrlix-wardrobe.css'

const tabs: Section[] = [
  { key: 'looks', name: 'Looks', icon: 'ws-looks' },
  { key: 'skin', name: 'Skins', icon: 'ws-skin' },
  { key: 'cape', name: 'Capes', icon: 'ws-cape' },
  { key: 'head', name: 'Head', icon: 'ws-head' },
  { key: 'body', name: 'Body', icon: 'ws-body' },
  { key: 'back', name: 'Back', icon: 'ws-back' },
  { key: 'pet', name: 'Pets', icon: 'ws-pet' },
  { key: 'emote', name: 'Emotes', icon: 'ws-emote' },
]

const localSkinUrl = (url: string) => url === '/purrlix-steve.png' || url === '/purrlix-alex.png' || /^data:image\/png;base64,/i.test(url)

export function PurrlixWardrobe({ on }: { on: boolean }) {
  const list = useAccounts((state) => state.list)
  const active = useAccounts((state) => state.active)
  const account = list.find((a) => a.id === active) ?? list[0]
  return <AccountWardrobe key={account?.id ?? ''} account={account} on={on} />
}

function AccountWardrobe({ account, on }: { account?: Account; on: boolean }) {
  const id = account?.id ?? ''
  const [tab, setTab] = useState('looks')
  const [worn, setWorn] = useState(() => readLocalLook(id))
  const [preview, setPreview] = useState<LocalItem | null>(null)
  const [face, setFace] = useState<'front' | 'back'>('front')
  const [emoteRun, setEmoteRun] = useState(0)
  const [skin, setSkin] = useState(() => selectedLocalLobbyLook(id))
  const [outfits, setOutfits] = useState(() => loadOutfits(id))
  const [library, setLibrary] = useState<TextureEntry[]>([])
  const [capeLibrary, setCapeLibrary] = useState<TextureEntry[]>([])
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const [activeOutfit, setActiveOutfit] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const alive = useRef(false)
  const native = hasTauri()

  useEffect(() => {
    alive.current = true
    if (native) void listTextures('skins').then((items) => { if (alive.current) setLibrary(items) }).catch(() => {})
    return () => { alive.current = false }
  }, [native])

  useEffect(() => {
    if (!native || tab !== 'cape') return
    let active = true
    void listTextures('capes').then((entries) => { if (active) setCapeLibrary(entries) }).catch(() => {})
    return () => { active = false }
  }, [native, tab])

  useEffect(() => {
    if (!on) return
    const selection = takeWardrobeSelection()
    if (!selection) return
    const { slot, itemId } = selection
    const item = LOCAL_WARDROBE.find((entry) => entry.id === itemId && entry.slot === slot)
    setTab(slot)
    setPreview(item ?? null)
    setStatus(item ? 'Previewing ' + item.name + '.' : '')
    setFace(slot === 'cape' || slot === 'back' ? 'back' : 'front')
  }, [on])

  function chooseTab(key: string) {
    setTab(key)
    setPreview(null)
    setStatus('')
    if (key === 'cape' || key === 'back') setFace('back')
    else setFace('front')
  }

  function keep(next: LocalLook, message: string) {
    setWorn(next)
    setStatus(writeLocalLook(id, next) ? message : message + ' Settings storage is unavailable; this change is temporary.')
    setActiveOutfit('')
  }

  async function acceptPng(name: string, data: string) {
    if (!/^data:image\/png;base64,/i.test(data) || data.length > 1_800_000)
      throw new Error('Choose a Minecraft skin PNG under 1.3 MB.')
    // Check the actual PNG before saving it or trying it on.
    const image = new Image()
    image.src = data
    await image.decode()
    if (image.naturalWidth < 64 || image.naturalWidth > 1024
      || (image.naturalWidth & (image.naturalWidth - 1)) !== 0
      || ![image.naturalWidth / 2, image.naturalWidth].includes(image.naturalHeight))
      throw new Error('Choose a 64×64 or 64×32 Minecraft skin, or a supported HD multiple.')
    const slim = await detectSlimFromUrl(data).catch(() => false)
    if (native) {
      const items = await saveTexture('skins', name.replace(/\.png$/i, ''), data, slim)
      if (alive.current) setLibrary(items)
    }
    if (!alive.current) return
    setSkin({ skin: data, slim, cape: null })
    const png = await toPngBase64(data)
    if (id && png.length <= 350_000) saveLobbySkin(id, png, slim)
    if (alive.current) setStatus('Skin ready in the launcher preview. It has not been uploaded to Minecraft.')
  }

  async function pickPng() {
    if (busy) return
    chooseTab('skin')
    if (!native) { input.current?.click(); return }
    setBusy(true)
    try {
      const picked = await pickTexture()
      if (picked) await acceptPng(picked.name, picked.data)
    } catch (e) { if (alive.current) setStatus(String(e)) }
    finally { if (alive.current) setBusy(false) }
  }

  async function acceptCape(name: string, data: string) {
    if (!validLocalCapePng(data))
      throw new Error('Use a valid cape PNG (64×32, 22×17, 46×22 or an HD multiple) under 1.3 MB.')
    const image = new Image()
    image.src = data
    await image.decode().catch(() => { throw new Error('Could not decode this cape PNG.') })
    if (!native || !alive.current) return
    const current = await listTextures('capes')
    const existing = current.find((entry) => entry.data === data)
    if (!existing && current.length >= 24) throw new Error('Your cape library already has 24 files. No file was replaced.')
    const entries = existing ? current : await saveTexture('capes', name.replace(/\.png$/i, ''), data, false)
    const saved = entries.find((entry) => entry.data === data)
    if (!saved || !localCapeFile('local-cape:' + saved.file)) throw new Error('Could not save this cape on your device.')
    if (!alive.current) return
    setCapeLibrary(entries)
    setPreview(null)
    setFace('back')
    keep({ ...worn, cape: 'local-cape:' + saved.file }, 'Cape saved and equipped in the launcher. It was not uploaded to Minecraft.')
  }

  async function pickCape() {
    if (busy || !native) return
    setBusy(true)
    setStatus('')
    try {
      const picked = await pickTexture()
      if (picked) await acceptCape(picked.name, picked.data)
    } catch (e) { if (alive.current) setStatus(String(e)) }
    finally { if (alive.current) setBusy(false) }
  }

  async function applySkin() {
    if (!account || !native || busy) return
    setBusy(true)
    try {
      const png = await toPngBase64(skin.skin)
      if (!alive.current) return
      if (account.kind === 'microsoft') {
        const ms = await ensureMsAuth(account)
        if (!ms) throw new Error('Sign in to Microsoft again before uploading a skin.')
        if (!alive.current) return
        await msUploadSkin(ms.id, png, skin.slim)
        if (alive.current) setStatus('Skin uploaded to your Minecraft account. Zero Client accessories were not uploaded.')
      } else if (account.kind === 'offline') {
        await setLocalSkin(png, null, skin.slim)
        if (alive.current) setStatus('Skin saved for the launcher’s local skin support. Wardrobe items are managed separately.')
      }
    } catch (e) { if (alive.current) setStatus(String(e)) }
    finally { if (alive.current) setBusy(false) }
  }

  useEffect(() => {
    const upload = () => { if (tab === 'cape' && native) void pickCape(); else void pickPng() }
    const remove = () => { setPreview(null); keep({}, 'All launcher accessories removed.'); setFace('front') }
    window.addEventListener(SKINS_IMPORT_EVENT, upload)
    window.addEventListener(SKINS_UPLOAD_EVENT, upload)
    window.addEventListener(SKINS_TAKE_OFF_EVENT, remove)
    return () => {
      window.removeEventListener(SKINS_IMPORT_EVENT, upload)
      window.removeEventListener(SKINS_UPLOAD_EVENT, upload)
      window.removeEventListener(SKINS_TAKE_OFF_EVENT, remove)
    }
  }, [id, busy, native, tab, worn])

  const canRemove = Object.keys(worn).length > 0 || !!preview
  useEffect(() => {
    useTopBar.getState().setSkinsWorn(canRemove)
    return () => useTopBar.getState().setSkinsWorn(false)
  }, [canRemove])

  function tryOn(item: LocalItem) {
    setPreview(item)
    setFace(item.slot === 'cape' || item.slot === 'back' ? 'back' : 'front')
    if (item.slot === 'emote') setEmoteRun((n) => n + 1)
    setStatus(item.slot === 'emote' ? 'Playing Star Salute in the launcher preview.' : 'Previewing ' + item.name + '.')
  }

  function equip(item: LocalItem) {
    const already = worn[item.slot] === item.id
    setPreview(null)
    setFace(!already && (item.slot === 'cape' || item.slot === 'back') ? 'back' : 'front')
    keep(toggleLocalItem(worn, item), already ? item.name + ' removed.' : item.name + (item.slot === 'emote' ? ' equipped for the launcher lobby.' : ' equipped on your launcher character.'))
    if (!already && item.slot === 'emote') setEmoteRun((n) => n + 1)
  }

  function rememberOutfit(next: Outfit[]) { setOutfits(next); saveOutfits(id, next) }

  function saveLook() {
    if (outfits.length >= 12) { setStatus('You have 12 saved looks. Remove one before saving another.'); return }
    const next = addOutfit(outfits, {
      skin: { url: skin.skin, slim: skin.slim },
      cape: worn.cape ?? 'none',
      cosmetics: LOCAL_WARDROBE.filter((item) => item.slot !== 'cape' && worn[item.slot] === item.id).map((item) => ({ id: item.id, slot: item.slot })),
    })
    rememberOutfit(next)
    setStatus('Launcher look saved.')
  }

  function wearLook(outfit: Outfit) {
    const next = parseLocalLook({ ...Object.fromEntries(outfit.cosmetics.map((c) => [c.slot, c.id])), cape: capeIdOf(outfit.cape) })
    if (localSkinUrl(outfit.skin.url)) setSkin({ skin: outfit.skin.url, slim: outfit.skin.slim, cape: null })
    else {
      const local = library.find((entry) => entry.file === outfit.skin.myFile)
      if (local) setSkin({ skin: local.data, slim: local.slim, cape: null })
    }
    setPreview(null)
    keep(next, 'Loaded supported local items from ' + outfit.name + '.')
    setActiveOutfit(outfit.id)
    setFace(next.cape ? 'back' : 'front')
  }

  const shown = preview ? { ...worn, [preview.slot]: preview.id } : worn
  const items = LOCAL_WARDROBE.filter((item) => item.slot === tab)
  const readyCapes = capeLibrary.filter((entry) => localCapeFile('local-cape:' + entry.file) && validLocalCapePng(entry.data))
  return (
    <section className={'screen pw-screen' + (on ? ' on' : '')} id="s-skins">
      <div className="pw-layout">
        <aside className="pw-stage" aria-label="Character preview">
          <div className="pw-stage-pixels" aria-hidden="true"><PixelField on={on} /></div>
          <div className="pw-stage-title"><span className="pw-dot" /> Stage <span>{account?.nick ?? 'Guest'}</span></div>
          <PurrlixWardrobeStage skin={skin.skin} slim={skin.slim} worn={shown} emoteRun={emoteRun} face={face} />
          <div className="pw-stage-footer">
            <div className="pw-worn" aria-label="Equipped accessories">
              {LOCAL_WARDROBE.filter((i) => worn[i.slot] === i.id).map((i) => <button type="button" key={i.id} onClick={() => chooseTab(i.slot)} title={i.name} aria-label={i.name}><WardrobeArt slot={i.slot} color={i.tint} itemId={i.id} /></button>)}
            </div>
            <button className="btn sm secondary" type="button" onClick={() => setFace(face === 'front' ? 'back' : 'front')}>{face === 'front' ? 'Show back' : 'Show front'}</button>
          </div>
        </aside>
        <main className="pw-panel">
          <div className="pw-header">
            <p className="pw-kicker">ZERO LOCKER</p>
            <h2>Wardrobe</h2>
            <p>Equip items here for the launcher lobby. Angel Wings and Robo Wings do not change your Minecraft mod.</p>
          </div>
          <SectionBar sections={tabs} active={tab} onPick={chooseTab} />
          <div role="tabpanel" aria-label={tabs.find((x) => x.key === tab)?.name} className="pw-content">
            {tab === 'cape' && <div className="pw-shelf">
              <div className="pw-actions">
                <button type="button" className="btn sm primary" disabled={busy || !native} onClick={() => { void pickCape() }}>Import cape PNG</button>
              </div>
              <p className="pw-muted">{native ? 'Custom capes stay on this device and appear in the launcher lobby. They are not applied to your Minecraft account or Splash Fix client.' : 'Open the desktop launcher to import a cape.'}</p>
              {readyCapes.map((entry) => {
                const cape = 'local-cape:' + entry.file
                const selected = worn.cape === cape
                return <div className="pw-row" key={entry.file}>
                  <span className="pw-cape-entry"><img src={entry.data} alt="" />{entry.name}</span>
                  <button type="button" className={'btn sm ' + (selected ? 'secondary' : 'primary')} onClick={() => {
                    setPreview(null)
                    setFace('back')
                    keep({ ...worn, cape: selected ? undefined : cape }, selected ? 'Custom cape removed.' : 'Custom cape equipped in the launcher.')
                  }}>{selected ? 'Remove' : 'Equip'}</button>
                </div>
              })}
            </div>}
            {items.length > 0 && <div className="pw-collection">
              {items.map((selected) => (
                <article className="pw-item" key={selected.id} data-item-id={selected.id} aria-label={selected.name} data-equipped={worn[selected.slot] === selected.id}>
                  <div className="pw-art">
                    {selected.id === PURRLIX_CAPE_ID ? <span className="pw-cape-art" aria-label="Rose Pixel Cape" /> : <WardrobeArt slot={selected.slot} color={selected.tint} itemId={selected.id} />}
                  </div>
                  <div className="pw-item-copy">
                    <div className="pw-item-tags">
                      <span className="pw-kicker">FREE</span>
                      <span>Launcher only</span>
                      {worn[selected.slot] === selected.id && <span className="pw-item-equipped">Equipped</span>}
                    </div>
                    <h3>{selected.name}</h3>
                    <p>{selected.description}</p>
                    <div className="pw-actions">
                      <button type="button" className="btn sm secondary" onClick={() => tryOn(selected)}>{selected.slot === 'emote' ? 'Play emote' : 'Preview'}</button>
                      <button type="button" className="btn sm primary" onClick={() => equip(selected)}>{worn[selected.slot] === selected.id ? 'Remove' : 'Equip'}</button>
                      {preview?.id === selected.id && <button type="button" className="btn sm secondary" onClick={() => { setPreview(null); setStatus('Preview cleared.') }}>Clear preview</button>}
                    </div>
                  </div>
                </article>
              ))}
            </div>}
            {tab === 'looks' && (
              <div className="pw-shelf">
                <button type="button" className="btn sm primary" onClick={saveLook}>Save current look</button>
                {outfits.length ? outfits.map((o) => (
                  <div className="pw-row" key={o.id}>
                    <span>{o.name}{localCapeFile(o.cape) ? ' · Custom cape' : capeIdOf(o.cape) ? ' · Rose Pixel Cape' : ''}</span>
                    <div className="pw-actions">
                      <button type="button" className="btn sm secondary" aria-pressed={activeOutfit === o.id} onClick={() => wearLook(o)}>Equip look</button>
                      <button type="button" className="btn sm secondary" onClick={() => rememberOutfit(removeOutfit(outfits, o.id))}>Delete saved look</button>
                    </div>
                  </div>
                )) : <p className="pw-muted">No saved looks yet. Equip items from the tabs above, then save your look here.</p>}
              </div>
            )}
            {tab === 'skin' && (
              <div className="pw-shelf">
                <div className="pw-actions">
                  {(['steve', 'alex'] as const).map((model) => (
                    <button type="button" className="btn sm secondary" key={model} aria-pressed={localLobbyModel(id) === model && skin.skin === '/purrlix-' + model + '.png'}
                      onClick={() => { selectLobbyModel(id, model); setSkin(selectedLocalLobbyLook(id)); setStatus('Default character selected.') }}>{model === 'steve' ? 'Steve' : 'Alex'}</button>
                  ))}
                  <button type="button" className="btn sm primary" disabled={busy} onClick={() => { void pickPng() }}>Import skin PNG</button>
                  {native && (account?.kind === 'microsoft' || account?.kind === 'offline') &&
                    <button type="button" className="btn sm secondary" disabled={busy} onClick={() => { void applySkin() }}>{account.kind === 'microsoft' ? 'Apply skin to Minecraft account' : 'Save local skin'}</button>}
                </div>
                {library.map((entry) => <div className="pw-row" key={entry.file}>
                  <span>{entry.name}</span>
                  <button type="button" className="btn sm secondary" onClick={() => {
                    setSkin({ skin: entry.data, slim: entry.slim, cape: null })
                    void toPngBase64(entry.data).then((data) => { if (alive.current && id) saveLobbySkin(id, data, entry.slim) }).catch(() => {})
                  }}>Preview skin</button>
                </div>)}
              </div>
            )}
            <p className="pw-status" role="status">{status}</p>
          </div>
        </main>
      </div>
      {!native && <input hidden ref={input} type="file" accept="image/png,.png" onChange={({ currentTarget }) => {
        const file = currentTarget.files?.[0]
        currentTarget.value = ''
        if (!file) return
        if (file.size > 1_300_000) { setStatus('Choose a skin PNG under 1.3 MB.'); return }
        const read = new FileReader()
        read.onload = () => void acceptPng(file.name, String(read.result)).catch((e) => { if (alive.current) setStatus(String(e)) })
        read.onerror = () => { if (alive.current) setStatus('Could not read this skin image.') }
        read.readAsDataURL(file)
      }} />}
    </section>
  )
}
