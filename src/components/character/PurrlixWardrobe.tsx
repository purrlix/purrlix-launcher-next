import { useEffect, useRef, useState } from 'react'
import { LOCAL_WARDROBE, capeIdOf, localCapeFile, parseLocalLook, takeWardrobeSelection, readLocalLook, writeLocalLook, type LocalItem, type LocalLook, type WardrobeSlot } from '../../lib/purrlixWardrobe'
import { localLobbyModel, saveLobbySkin, selectedLocalLobbyLook, selectLobbyModel } from '../../lib/lobbySkin'
import { toPngBase64 } from '../../lib/localLook'
import { detectSlimFromUrl } from '../../lib/skinArms'
import { useAccounts, type Account } from '../../state/accounts'
import { ensureMsAuth } from '../../state/msLogin'
import { SKINS_IMPORT_EVENT, SKINS_TAKE_OFF_EVENT, SKINS_UPLOAD_EVENT, useTopBar } from '../../state/topbar'
import { addOutfit, loadOutfits, removeOutfit, saveOutfits, type Outfit } from '../../state/outfits'
import { listTextures, msUploadSkin, pickTexture, saveTexture, setLocalSkin, type TextureEntry, zeroCosmeticsCatalog } from '../../ipc/commands'
import { hasTauri } from '../../ipc/tauri'
import { PixelField } from '../lobby/PixelField'
import { SectionBar, type Section } from './Sections'
import { PurrlixWardrobeStage } from './PurrlixWardrobeStage'
import { WardrobeArt } from './PurrlixWardrobeArt'
import { validLocalCapePng } from '../../lib/purrlixCosmeticModel'
import { isRemoteModel, resolveZeroCatalog, SHARED_SLOTS, type CatalogCosmetic, type SharedWardrobeSlot } from '../../lib/zeroCatalog'
import { useWardrobeSync } from '../../lib/wardrobeSync'
import { useUi } from '../../state/ui'
import '../../styles/pixel/purrlix-wardrobe.css'

const tabs: Section[] = [
  { key: 'looks', name: 'Looks', icon: 'ws-looks' },
  { key: 'skin', name: 'Skins', icon: 'ws-skin' },
  { key: 'cape', name: 'Capes', icon: 'ws-cape' },
  { key: 'head', name: 'Head', icon: 'ws-head' },
  { key: 'face', name: 'Face', icon: 'ws-head' },
  { key: 'body', name: 'Body', icon: 'ws-body' },
  { key: 'back', name: 'Back', icon: 'ws-back' },
  { key: 'pet', name: 'Pets', icon: 'ws-pet' },
  { key: 'hand', name: 'Hand', icon: 'ws-body' },
  { key: 'aura', name: 'Aura', icon: 'ws-looks' },
  { key: 'emote', name: 'Emotes', icon: 'ws-emote' },
]

const localArtSlot = (slot: SharedWardrobeSlot): WardrobeSlot =>
  slot === 'face' ? 'head' : slot === 'hand' || slot === 'aura' ? 'body' : slot
const hasBuiltInPreview = (item: CatalogCosmetic) => LOCAL_WARDROBE.some((entry) => entry.id === item.id && entry.slot === item.slot)
const localSkinUrl = (url: string) => url === '/purrlix-steve.png' || url === '/purrlix-alex.png' || /^data:image\/png;base64,/i.test(url)

export function PurrlixWardrobe({ on }: { on: boolean }) {
  const list = useAccounts((state) => state.list)
  const active = useAccounts((state) => state.active)
  const account = list.find((a) => a.id === active) ?? list[0]
  return <AccountWardrobe key={account?.id ?? ''} account={account} on={on} />
}

function AccountWardrobe({ account, on }: { account?: Account; on: boolean }) {
  const id = account?.id ?? ''
  const [tab, setTab] = useState('cape')
  const [shared, setShared] = useState<CatalogCosmetic[] | null>(null)
  const [sharedError, setSharedError] = useState(false)
  const [worn, setWorn] = useState(() => readLocalLook(id))
  const [preview, setPreview] = useState<LocalItem | CatalogCosmetic | null>(null)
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
  const sync = useWardrobeSync(on && native)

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

  useEffect(() => {
    if (!on || !native) return
    let active = true
    let timer: ReturnType<typeof setTimeout> | undefined
    const poll = async () => {
      try {
        const items = resolveZeroCatalog(await zeroCosmeticsCatalog())
        if (active) { setShared(items); setSharedError(false) }
      } catch {
        if (active) setSharedError(true)
      } finally {
        if (active) timer = setTimeout(() => { void poll() }, 60_000)
      }
    }
    void poll()
    return () => { active = false; clearTimeout(timer) }
  }, [native, on])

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
    const remove = () => { setPreview(null); keep({}, 'Local launcher accessories removed. Shared selections are managed separately.'); setFace('front') }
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

  function tryOn(item: LocalItem | CatalogCosmetic) {
    setPreview(item)
    setFace(item.slot === 'cape' || item.slot === 'back' ? 'back' : 'front')
    if (item.slot === 'emote' && LOCAL_WARDROBE.some((entry) => entry.id === item.id)) setEmoteRun((n) => n + 1)
    setStatus('Previewing ' + item.name + '. Game render not verified.')
  }

  function equip(item: CatalogCosmetic) {
    if (!shared?.some(row => row.id === item.id)) return
    setPreview(null)
    if (item.slot === 'back' || item.slot === 'cape') setFace('back')
    void sync.equip(item.slot, sync.snapshot?.equipped[item.slot] === item.id ? null : item.id)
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

  const visible = shared ?? []
  const remoteItems = visible.filter(isRemoteModel)
  const previewLocal = LOCAL_WARDROBE.find((item) => item.id === preview?.id && item.slot === tab)
  const remote = remoteItems.find(item => item.id === (preview?.slot === 'back' ? preview.id : worn.back ? undefined : sync.snapshot?.equipped.back)) ?? null
  const shown: LocalLook = { ...worn, ...(previewLocal ? { [previewLocal.slot]: previewLocal.id } : {}), ...(remote ? { back: remote.id } : {}) }
  const selectedPreview = visible.find(item => item.id === preview?.id && item.slot === tab)?.preview
  const items = visible.filter((item) => item.slot === tab)
  const localItems = LOCAL_WARDROBE.filter((item) => item.slot === tab && !items.some((sharedItem) => sharedItem.id === item.id))
  const category = tabs.find((x) => x.key === tab)?.name
  const dedicated = tab !== 'looks' && tab !== 'skin'
  const canSync = sync.state === 'ready' && !sync.busy
  return (
    <section className={'screen pw-screen' + (on ? ' on' : '')} id="s-skins">
      <div className="pw-layout">
        <aside className="pw-stage" aria-label="Character preview">
          <div className="pw-stage-pixels" aria-hidden="true"><PixelField on={on} /></div>
          <div className="pw-stage-title"><span className="pw-dot" /> Stage <span>{account?.nick ?? 'Guest'}</span></div>
          <PurrlixWardrobeStage skin={skin.skin} slim={skin.slim} worn={shown} emoteRun={emoteRun} face={face} remote={remote} />
          <div className="pw-stage-footer">
            <div className="pw-worn" aria-label="Equipped accessories">
              {visible.filter((i) => sync.snapshot?.equipped[i.slot] === i.id).map((i) => <button type="button" key={i.id} onClick={() => chooseTab(i.slot)} title={i.name} aria-label={i.name}><WardrobeArt slot={localArtSlot(i.slot)} color={i.tint} itemId={i.id} /></button>)}
            </div>
            <button className="btn sm secondary" type="button" onClick={() => setFace(face === 'front' ? 'back' : 'front')}>{face === 'front' ? 'Show back' : 'Show front'}</button>
          </div>
          {selectedPreview && <img className="pw-shared-preview" src={selectedPreview} width={108} height={108} alt={preview?.name + ' artwork'} referrerPolicy="no-referrer" />}
        </aside>
        <main className="pw-panel">
          <div className="pw-header">
            <p className="pw-kicker">ZERO LOCKER</p>
            <h2>Wardrobe</h2>
            <p>Browse the shared Zero catalog, try built-in items, or import your own cape. Shared selections are saved to your website account; built-in previews stay in the launcher.</p>
            {native && <section className="pw-shared-status" aria-label="Website wardrobe sync">
              <p className="pw-muted" role="status">
                {sync.state === 'ready' && sync.snapshot ? 'Synced with @' + sync.snapshot.handle + '. Game render not verified.'
                  : sync.state === 'signed-out' ? 'Link your website account to save a shared outfit.'
                  : sync.state === 'unavailable' ? 'Website sync unavailable. Changes are disabled until it reconnects.'
                  : 'Checking website wardrobe…'}
              </p>
              {sync.state === 'signed-out' && <button className="btn sm secondary" type="button" onClick={() => useUi.getState().setScreen('friends')}>Link website account in Friends</button>}
              {sync.state !== 'signed-out' && <button className="btn sm secondary" type="button" disabled={sync.busy} onClick={() => void sync.refresh()}>Refresh website outfit</button>}
              {sync.notice && <p className="pw-muted" role="status">{sync.notice}</p>}
              {SHARED_SLOTS.map((slot: SharedWardrobeSlot) => {
                const selected = sync.snapshot?.equipped[slot]
                if (!selected) return null
                return <div className="pw-shared-row" key={slot}>
                  <span>{slot}: {visible.find(item => item.id === selected)?.name ?? 'Unlisted Zero item'}</span>
                  <button className="btn sm secondary" type="button" disabled={!canSync} onClick={() => void sync.equip(slot, null)} aria-label={'Clear shared ' + slot}>Clear</button>
                </div>
              })}
            </section>}
            <p className="pw-muted" role="status">{!native ? 'Open the desktop launcher to load cosmetics.' : sharedError ? 'Zero catalog unavailable.' : shared === null ? 'Checking the Zero catalog…' : shared.length === 0 ? 'No shared cosmetics published yet.' : ''}</p>
          </div>
          <SectionBar sections={tabs} active={tab} onPick={chooseTab} />
          <div role="tabpanel" aria-label={category} className="pw-content">
            {dedicated && <div className="pw-category">
              <h3>{category}</h3>
              <p>{items.length} shared{localItems.length > 0 ? ' · ' + localItems.length + ' built-in previews' : ''}</p>
            </div>}
            {tab === 'cape' && native && <section className="pw-shelf pw-local-section" aria-label="Your cape library">
              <div className="pw-actions">
                <button type="button" className="btn sm secondary" disabled={busy} onClick={() => void pickCape()}>Import cape PNG</button>
                {localCapeFile(worn.cape) && <button type="button" className="btn sm secondary" onClick={() => { setPreview(null); const { cape: _cape, ...rest } = worn; keep(rest, 'Local cape removed.') }}>Remove local cape</button>}
              </div>
              <p className="pw-muted">Local imports are launcher previews, not Minecraft uploads.</p>
              {capeLibrary.map((entry) => <div className="pw-row" key={entry.file}>
                <span>{entry.name}</span>
                <button type="button" className="btn sm secondary" aria-pressed={worn.cape === 'local-cape:' + entry.file} onClick={() => {
                  const cape = 'local-cape:' + entry.file
                  if (!localCapeFile(cape) || !validLocalCapePng(entry.data)) { setStatus('This cape file is invalid.'); return }
                  setPreview(null); setFace('back'); keep({ ...worn, cape }, 'Local cape selected for the launcher.')
                }}>Wear local cape</button>
              </div>)}
            </section>}
            {items.length > 0 && <h4 className="pw-shelf-heading">Shared catalog</h4>}
            {items.length > 0 && <div className="pw-collection">
              {items.map((selected) => (
                <article className="pw-item" key={selected.id} data-item-id={selected.id} aria-label={selected.name} data-equipped={sync.snapshot?.equipped[selected.slot] === selected.id}>
                  <div className="pw-art">
                    {selected.preview ? <img className="pw-catalog-preview" src={selected.preview} width={112} height={106} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <WardrobeArt slot={localArtSlot(selected.slot)} color={selected.tint} itemId={selected.id} />}
                  </div>
                  <div className="pw-item-copy">
                    <div className="pw-item-tags">
                      <span className="pw-kicker">FREE</span>
                      <span>{isRemoteModel(selected) || hasBuiltInPreview(selected) ? 'Launcher model preview' : selected.preview ? 'Artwork preview' : 'Listing only'}</span>
                      {sync.snapshot?.equipped[selected.slot] === selected.id && <span className="pw-item-equipped">Synced selection</span>}
                    </div>
                    <h3>{selected.name}</h3>
                    <p>{selected.description}</p>
                    <div className="pw-actions">
                      {(isRemoteModel(selected) || hasBuiltInPreview(selected) || selected.preview) && <button type="button" className="btn sm secondary" onClick={() => tryOn(selected)}>{isRemoteModel(selected) || hasBuiltInPreview(selected) ? 'Preview model' : 'View artwork'}</button>}
                      <button type="button" className="btn sm primary" disabled={!canSync || sharedError} onClick={() => equip(selected)}>{sync.snapshot?.equipped[selected.slot] === selected.id ? 'Remove synced selection' : 'Save selection'}</button>
                      {preview?.id === selected.id && <button type="button" className="btn sm secondary" onClick={() => { setPreview(null); setStatus('Preview cleared.') }}>Clear preview</button>}
                    </div>
                  </div>
                </article>
              ))}
            </div>}
            {localItems.length > 0 && <>
              <h4 className="pw-shelf-heading">Built-in launcher previews</h4>
              <div className="pw-collection">
                {localItems.map((item) => <article className="pw-item" key={item.id} data-item-id={item.id} aria-label={item.name}>
                  <div className="pw-art"><WardrobeArt slot={item.slot} color={item.tint} itemId={item.id} /></div>
                  <div className="pw-item-copy">
                    <div className="pw-item-tags"><span className="pw-kicker">FREE</span><span>Launcher preview only</span></div>
                    <h3>{item.name}</h3><p>{item.description}</p>
                    <div className="pw-actions"><button className="btn sm secondary" type="button" onClick={() => {
                      if (preview?.id === item.id && item.slot !== 'emote') { setPreview(null); setStatus('Preview cleared.') }
                      else tryOn(item)
                    }}>{item.slot === 'emote' ? 'Play preview' : preview?.id === item.id ? 'Clear preview' : 'Try on'}</button></div>
                  </div>
                </article>)}
              </div>
            </>}
            {dedicated && !localItems.length && !items.length && <div className="pw-empty-slot"><p>
              {native && shared === null && !sharedError ? 'Loading this category…' : sharedError ? 'The shared catalog is unavailable. Try again when it reconnects.' : 'No ' + category?.toLowerCase() + ' items are available in the catalog yet.'}
            </p></div>}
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
