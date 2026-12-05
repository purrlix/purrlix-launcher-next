import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Icon } from '../Icon'
import { pingServer } from '../../ipc/commands'
import { hasTauri } from '../../ipc/tauri'
import { copyText } from '../../lib/clipboard'
import '../../styles/pixel/purrlix-public-servers.css'

type Server = { name: string; host: string; mark: string; tone: string }
const PUBLIC_SERVERS: Server[] = [
  { name: 'Hypixel', host: 'mc.hypixel.net', mark: 'H', tone: 'gold' },
  { name: 'DonutSMP', host: 'donutsmp.net', mark: 'D', tone: 'rose' },
]
const MAX_OWN = 20
const STORAGE_KEY = 'purrlix-home-servers-v1'
const FAVORITES_KEY = 'purrlix-server-favorites-v1'

type ServerView = {
  status: 'online' | 'unavailable'
  players?: number
  latency?: number
  icon?: string
}

function normalizeAddress(value: string): string | undefined {
  const raw = value.trim().toLowerCase()
  if (!raw || raw.length > 253) return
  const ipv6 = /^\[([0-9a-f:.]+)\](?::(\d{1,5}))?$/.exec(raw)
  const normal = /^([a-z0-9.-]+)(?::(\d{1,5}))?$/.exec(raw)
  const address = ipv6 || normal
  if (!address || (address[2] && (+address[2] < 1 || +address[2] > 65535))) return
  if (ipv6) {
    try {
      return new URL('http://[' + ipv6[1] + ']').hostname + (ipv6[2] ? ':' + Number(ipv6[2]) : '')
    } catch { return }
  }
  const labels = address[1].replace(/\.$/, '').split('.')
  if (labels.length < 2 || labels.some((label) => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) return
  if (labels.every((label) => /^\d+$/.test(label)) &&
      (labels.length !== 4 || labels.some((label) => !/^(?:0|[1-9]\d{0,2})$/.test(label) || +label > 255))) return
  return labels.join('.') + (address[2] ? ':' + Number(address[2]) : '')
}

const keyOf = (host: string) => host.replace(/:25565$/, '')
function ownEntry(title: unknown, address: unknown): Server | undefined {
  if (typeof title !== 'string' || typeof address !== 'string') return
  const name = title.trim()
  const host = normalizeAddress(address)
  if (!name || name.length > 32 || /[\u0000-\u001f\u007f]/.test(name) || !host) return
  return { name, host, mark: Array.from(name)[0].toUpperCase(), tone: 'custom' }
}

function readOwn(): Server[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]')
    if (!Array.isArray(raw)) return []
    const seen = new Set(PUBLIC_SERVERS.map((server) => keyOf(server.host)))
    return raw.slice(0, MAX_OWN).flatMap((candidate) => {
      const entry = ownEntry(candidate?.name, candidate?.host)
      if (!entry || seen.has(keyOf(entry.host))) return []
      seen.add(keyOf(entry.host))
      return [entry]
    })
  } catch { return [] }
}

function safeIcon(value: unknown): string | undefined {
  const png = 'data:image/png;base64,'
  if (typeof value !== 'string' || !value.startsWith(png) || value.length > 64_000) return
  if (/^iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$/.test(value.slice(png.length))) return value
}

type Filter = 'all' | 'favorites' | 'saved'
const filters: { id: Filter; title: string }[] = [
  { id: 'all', title: 'All servers' },
  { id: 'favorites', title: 'Favorites' },
  { id: 'saved', title: 'Saved' },
]

function readFavorites() {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(FAVORITES_KEY) || '[]')
    if (Array.isArray(saved)) return new Set(saved.slice(0, MAX_OWN + PUBLIC_SERVERS.length).flatMap((item) => {
      const address = typeof item === 'string' ? normalizeAddress(item) : undefined
      return address ? [keyOf(address)] : []
    }))
  } catch {}
  return new Set<string>()
}

export function PurrlixPublicServers() {
  const [desktop] = useState(hasTauri)
  const [own, setOwn] = useState(readOwn)
  const [favorites, setFavorites] = useState(readFavorites)
  const [states, setStates] = useState<Record<string, ServerView>>({})
  const [checking, setChecking] = useState<string[]>([])
  const [filter, setFilter] = useState<Filter>('all')
  const [query, setQuery] = useState('')
  const [name, setName] = useState('')
  const [ip, setIp] = useState('')
  const [editing, setEditing] = useState<Server>()
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)
  const mounted = useRef(false)
  const inFlight = useRef(new Set<string>())
  const search = query.trim().toLowerCase()
  const all = [...PUBLIC_SERVERS, ...own]
  const visible = all.filter((server) =>
    (filter === 'all' || (filter === 'favorites' ? favorites.has(keyOf(server.host)) : server.tone === 'custom'))
    && (!search || server.name.toLowerCase().includes(search) || server.host.includes(search)),
  )

  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  function check(server: Server) {
    const { host } = server
    if (!desktop || !mounted.current || document.hidden || inFlight.current.has(host)) return
    inFlight.current.add(host)
    setChecking((prev) => [...prev, host])
    void pingServer(host).then((result): ServerView => {
      const players = Number.isSafeInteger(result.online) && result.online >= 0 &&
        (result.online > 0 || result.max > 0) ? result.online : undefined
      const latency = Number.isSafeInteger(result.ms) && result.ms >= 0 ? result.ms : undefined
      return { status: 'online', players, latency, icon: safeIcon(result.favicon) }
    }).catch((): ServerView => ({ status: 'unavailable' })).then((next) => {
      inFlight.current.delete(host)
      if (!mounted.current) return
      setStates((prev) => ({ ...prev, [host]: { ...next, icon: next.icon || prev[host]?.icon } }))
      setChecking((prev) => prev.filter((address) => address !== host))
    })
  }

  function save(entries: Server[]) {
    setOwn(entries)
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(entries.map(({ name, host }) => ({ name, host }))))
    } catch { setNotice('Saved for this session only. Device storage is unavailable.') }
  }

  function saveFavorites(next: Set<string>) {
    setFavorites(next)
    try { localStorage.setItem(FAVORITES_KEY, JSON.stringify([...next])) }
    catch { setNotice('Favorites could not be saved to device storage.') }
  }

  function flipFavorite(server: Server) {
    const next = new Set(favorites)
    const key = keyOf(server.host)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    saveFavorites(next)
  }

  function remove(server: Server) {
    setNotice(server.name + ' removed.')
    save(own.filter((entry) => entry.host !== server.host))
    if (favorites.has(keyOf(server.host))) {
      const next = new Set(favorites)
      next.delete(keyOf(server.host))
      saveFavorites(next)
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!editing && own.length >= MAX_OWN) { setError('Remove a saved server before adding another.'); return }
    const entry = ownEntry(name, ip)
    if (!entry) { setError('Enter a name and a valid Java server address, such as play.example.com:25565.'); return }
    if (all.some((server) => server.host !== editing?.host && keyOf(server.host) === keyOf(entry.host))) {
      setError('That server is already listed.')
      return
    }
    setNotice(entry.name + ' saved on this device.')
    save(editing ? own.map((server) => server.host === editing.host ? entry : server) : [...own, entry])
    if (editing && keyOf(editing.host) !== keyOf(entry.host) && favorites.has(keyOf(editing.host))) {
      const next = new Set(favorites)
      next.delete(keyOf(editing.host))
      next.add(keyOf(entry.host))
      saveFavorites(next)
    }
    if (!editing) { setFilter('saved'); setQuery('') }
    dialog.current?.close()
  }

  function openForm(server?: Server) {
    setEditing(server)
    setError('')
    setName(server?.name || '')
    setIp(server?.host || '')
    dialog.current?.showModal()
  }

  async function copy(server: Server) {
    const ok = await copyText(server.host)
    if (mounted.current) setNotice(ok ? 'Address copied: ' + server.host : 'Copy failed. You can select and copy the address on the card.')
  }

  return (
    <div className="purrlix-public-servers">
      <header className="purrlix-servers-hero">
        <div className="purrlix-servers-hero-art" aria-hidden="true"><i /><i /><i /></div>
        <div className="purrlix-servers-hero-copy">
          <p>JAVA MULTIPLAYER</p>
          <h1>Servers</h1>
          <span>Find an address, save your favorites, and join from Minecraft Multiplayer.</span>
        </div>
        <button className="btn sm primary" type="button" onClick={() => openForm()} disabled={own.length >= MAX_OWN}>
          <Icon id="i-plus" /> Add server
        </button>
      </header>
      <div className="purrlix-servers-controls">
        <nav aria-label="Server filters">
          {filters.map(({ id, title }) => <button key={id} className={'btn sm ' + (filter === id ? 'primary' : 'secondary')}
            type="button" aria-pressed={filter === id} onClick={() => setFilter(id)}>{title}</button>)}
        </nav>
        <label className="purrlix-server-search">
          <Icon id="i-search" />
          <input type="search" aria-label="Search servers" placeholder="Search server or IP" maxLength={120} value={query}
            onChange={(event) => setQuery(event.currentTarget.value)} />
        </label>
      </div>
      <p className="purrlix-server-notice" role="status">{notice || (desktop
        ? 'Status checks only run when you request one.'
        : 'Open the Windows launcher to check live status.')}</p>
      <ul className="purrlix-server-grid" aria-label="Server cards">
        {visible.map((server) => {
          const live = states[server.host]
          const pending = checking.includes(server.host)
          const online = live?.status === 'online'
          const favorite = favorites.has(keyOf(server.host))
          const saved = server.tone === 'custom'
          const status = pending ? 'Checking…' : online ? 'Online' : live ? 'Unavailable' : 'Not checked'
          return (
            <li className="purrlix-server-card" data-tone={server.tone} key={server.host}>
              <div className="purrlix-server-card-art">
                <span className="purrlix-server-icon" aria-hidden="true">
                  <b>{server.mark}</b>
                  {live?.icon && <img key={live.icon} src={live.icon} alt="" onError={(e) => { e.currentTarget.hidden = true }} />}
                </span>
                <span className="purrlix-server-badge">{saved ? 'Saved' : 'Featured'}</span>
                <button type="button" className={'btn sm purrlix-server-favorite ' + (favorite ? 'primary' : 'secondary')} aria-label={'Favorite ' + server.name}
                  title={favorite ? 'Remove from favorites' : 'Add to favorites'} aria-pressed={favorite}
                  onClick={() => flipFavorite(server)}>{favorite ? '★' : '☆'}</button>
              </div>
              <div className="purrlix-server-card-content">
                <h2>{server.name}</h2>
                <button type="button" className="purrlix-server-address purrlix-server-address-quick"
                  aria-label={'Copy address for ' + server.name} title="Copy address" onClick={() => void copy(server)}>
                  <span>IP / ADDRESS</span><code>{server.host}</code>
                </button>
                <div className="purrlix-server-status" data-live={online && !pending} role="status">
                  <span><i />{status}</span>
                  {online && !pending && <small>{live.players === undefined ? 'Player count unavailable' : live.players.toLocaleString('en-US') + ' players'}
                    {live.latency !== undefined ? ' · ' + live.latency + ' ms' : ''}</small>}
                </div>
                <div className="purrlix-server-card-actions">
                  <button type="button" className="btn sm primary" aria-label={'Copy IP for ' + server.name}
                    onClick={() => void copy(server)}><Icon id="i-copy" /> Copy IP</button>
                  {desktop && <button type="button" className="btn sm secondary" aria-label={'Check status for ' + server.name}
                    disabled={pending} onClick={() => check(server)}>{pending ? 'Checking…' : 'Check status'}</button>}
                  {saved && <button type="button" className="btn sm secondary" aria-label={'Edit ' + server.name}
                    title="Edit server" onClick={() => openForm(server)}><Icon id="i-edit" /></button>}
                  {saved && <button type="button" className="btn sm secondary" aria-label={'Remove ' + server.name}
                    title="Remove saved server" onClick={() => remove(server)}><Icon id="i-x" /></button>}
                </div>
              </div>
            </li>
          )
        })}
      </ul>
      {visible.length === 0 && <div className="purrlix-servers-empty">
        {search ? 'No servers match your search.' : filter === 'favorites' ? 'Star a server to find it here.' : 'No saved servers yet. Add your first address.'}
      </div>}
      <dialog ref={dialog} className="purrlix-server-dialog" aria-labelledby="purrlix-server-dialog-title">
        <form onSubmit={submit}>
          <h2 id="purrlix-server-dialog-title">{editing ? 'Edit saved server' : 'Add a Minecraft server'}</h2>
          <p>Save a Java server address on this device. This does not create or join a server.</p>
          <label>Server name <input autoFocus maxLength={32} value={name} onChange={(e) => setName(e.target.value)} required /></label>
          <label>Server address <input autoCapitalize="none" spellCheck={false} maxLength={253} placeholder="play.example.com:25565"
            value={ip} onChange={(e) => setIp(e.target.value)} required /></label>
          {error && <p className="purrlix-server-error" role="alert">{error}</p>}
          <footer>
            <button type="button" className="btn sm secondary" onClick={() => dialog.current?.close()}>Cancel</button>
            <button type="submit" className="btn sm primary">Save server</button>
          </footer>
        </form>
      </dialog>
    </div>
  )
}
