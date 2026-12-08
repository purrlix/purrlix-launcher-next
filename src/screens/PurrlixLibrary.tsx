import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Icon } from '../components/Icon'
import { BuildIcon } from '../components/playhub/BuildIcon'
import { PurrlixPerformance, useFpsBoostBusy } from '../components/PurrlixPerformance'
import { installContent, installModpack } from '../ipc/commands'
import { hasTauri } from '../ipc/tauri'
import { MODRINTH_API, openExt } from '../lib/api'
import { LOADER_NAME } from '../lib/format'
import { uiConfirm } from '../state/confirm'
import { openBuildSettings, type InstanceContentKind } from '../state/instance'
import { useLobby } from '../state/lobbyMode'
import { useProfiles } from '../state/profiles'
import { selectBuildForPlay, selectInstalledBuildForPlay } from '../state/playBuild'
import { openModal, setScreen, showToast } from '../state/ui'
import '../styles/pixel/purrlix-library.css'

type Kind = 'modpack' | 'mod' | 'shader' | 'resourcepack' | 'datapack'
type Manage = InstanceContentKind | 'worlds'
type Project = { slug: string; title: string; description: string; author?: string; icon_url?: string; banner_url?: string; art?: string }

const kinds: { id: Kind; name: string; icon: string }[] = [
  { id: 'modpack', name: 'Modpacks', icon: 'i-box2' },
  { id: 'mod', name: 'Mods', icon: 'i-blocks' },
  { id: 'shader', name: 'Shaders', icon: 'i-eye' },
  { id: 'resourcepack', name: 'Resource packs', icon: 'i-folder' },
  { id: 'datapack', name: 'Data packs', icon: 'i-list' },
]

const shortcuts: { id: Manage; name: string; icon: string }[] = [
  { id: 'mod', name: 'Mods', icon: 'i-blocks' },
  { id: 'shader', name: 'Shaders', icon: 'i-eye' },
  { id: 'worlds', name: 'Worlds', icon: 'i-map' },
  { id: 'resourcepack', name: 'Resource packs', icon: 'i-folder' },
  { id: 'datapack', name: 'Data packs', icon: 'i-list' },
]

const recommended: Project[] = [
  { slug: 'fabulously-optimized', title: 'Fabulously Optimized', description: 'A Fabric pack for smoother performance and enhanced graphics.', art: 'violet' },
  { slug: 'simply-optimized-up-to-date', title: 'Simply Optimized & Up to Date', description: 'A lightweight Fabric pack focused on performance.', art: 'teal' },
  { slug: 'simply-better', title: 'Simply Better', description: 'A Fabric pack with vanilla-style quality-of-life additions.', art: 'rose' },
]

const performanceMods = [
  { slug: 'fabric-api', title: 'Fabric API' },
  { slug: 'sodium', title: 'Sodium' },
  { slug: 'lithium', title: 'Lithium' },
  { slug: 'ferrite-core', title: 'FerriteCore' },
]

const validSlug = (slug: unknown): slug is string => typeof slug === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(slug)

function catalogArtwork(value: unknown): string | undefined {
  if (typeof value !== 'string') return
  try {
    const url = new URL(value)
    if (url.protocol === 'https:' && url.host === 'cdn.modrinth.com' && !url.username && !url.password) return url.href
  } catch {}
}

function bannerFromSearch(hit: { featured_gallery?: unknown; gallery?: unknown }) {
  return catalogArtwork(hit.featured_gallery) || (Array.isArray(hit.gallery)
    ? hit.gallery.map(catalogArtwork).find(Boolean) : undefined)
}

function bannerFromProject(project: { gallery?: unknown }) {
  if (!Array.isArray(project.gallery)) return
  const valid = project.gallery.filter((x) => x && typeof x === 'object')
  for (const image of [...valid.filter((x) => x.featured === true), ...valid]) {
    const url = catalogArtwork(image.url) || catalogArtwork(image.raw_url)
    if (url) return url
  }
}

export function PurrlixLibrary({ startOnMods = false }: { startOnMods?: boolean }) {
  const profiles = useProfiles((s) => s.profiles)
  const selected = useProfiles((s) => s.selected)
  const guarded = useProfiles((s) => s.guarded)
  const picked = useLobby((s) => s.picked)
  const active = profiles.find((p) => picked?.kind === 'build' && picked.name === p.name)
    || profiles.find((p) => p.name === selected) || profiles[0]
  const [tab, setTab] = useState<'library' | 'catalog'>(startOnMods ? 'catalog' : 'library')
  const [kind, setKind] = useState<Kind>(startOnMods ? 'mod' : 'modpack')
  const [query, setQuery] = useState('')
  const [results, setResults] = useState<Project[] | null>(null)
  const [featured, setFeatured] = useState<Project[]>(recommended)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [installing, setInstalling] = useState<string | null>(null)
  const [installResult, setInstallResult] = useState('')
  const fpsBusy = useFpsBoostBusy()
  const activeLoader = active?.loader?.toLowerCase() || (active?.fabric ? 'fabric' : 'vanilla')
  const writableBuild = !!active && !guarded.includes(active.name)
  const confirmInstall = useRef(false)
  const request = useRef<AbortController | null>(null)

  useEffect(() => () => request.current?.abort(), [])
  useEffect(() => { void useProfiles.getState().refresh() }, [])
  useEffect(() => {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 9000)
    const args = new URLSearchParams({ ids: JSON.stringify(recommended.map((p) => p.slug)) })
    void fetch(MODRINTH_API + '/projects?' + args, {
      signal: controller.signal, credentials: 'omit', referrerPolicy: 'no-referrer',
    }).then(async (response) => {
      if (!response.ok) return
      const data = await response.json()
      if (!Array.isArray(data) || controller.signal.aborted) return
      setFeatured(recommended.map((fallback) => {
        const project = data.find((item) => item?.slug === fallback.slug)
        if (!project) return fallback
        return { ...fallback, icon_url: catalogArtwork(project.icon_url), banner_url: bannerFromProject(project) }
      }))
    }).catch(() => {}).finally(() => clearTimeout(timeout))
    return () => { controller.abort(); clearTimeout(timeout) }
  }, [])

  useEffect(() => { if (startOnMods) void runSearch('', 'mod') }, [startOnMods])


  function openContent(which: Manage) {
    if (!active) {
      openModal('nbModal')
      return
    }
    useProfiles.getState().setSelected(active.name)
    if (which === 'worlds') openBuildSettings(active.name, 'worlds')
    else openBuildSettings(active.name, 'content', false, which)
  }

  function changeTab(next: 'library' | 'catalog') {
    if (next === tab) return
    request.current?.abort()
    setLoading(false)
    setError('')
    setResults(null)
    setKind('modpack')
    setTab(next)
  }

  async function runSearch(q: string, type: Kind) {
    request.current?.abort()
    const current = new AbortController()
    request.current = current
    setTab('catalog')
    setKind(type)
    setLoading(true)
    setError('')
    setResults(null)
    const timer = setTimeout(() => current.abort('timeout'), 12_000)
    try {
      const params = new URLSearchParams({
        limit: '18',
        query: q.trim().slice(0, 120),
        index: q.trim() ? 'relevance' : 'downloads',
        facets: JSON.stringify([[type === 'datapack' ? 'categories:datapack' : 'project_type:' + type]]),
      })
      const response = await fetch(MODRINTH_API + '/search?' + params.toString(), {
        signal: current.signal, credentials: 'omit', referrerPolicy: 'no-referrer',
      })
      if (!response.ok) throw new Error('Modrinth returned ' + response.status)
      const data: unknown = await response.json()
      const hits = (data as { hits?: unknown })?.hits
      if (!Array.isArray(hits)) throw new Error('Invalid response')
      if (!current.signal.aborted) setResults(hits.flatMap((h): Project[] => validSlug(h?.slug) && typeof h.title === 'string'
        ? [{
            slug: h.slug, title: h.title.slice(0, 160),
            description: typeof h.description === 'string' ? h.description.slice(0, 420) : '',
            author: typeof h.author === 'string' ? h.author.slice(0, 70) : undefined,
            icon_url: catalogArtwork(h.icon_url),
            banner_url: bannerFromSearch(h),
          }] : []))
    } catch {
      if (!current.signal.aborted || current.signal.reason === 'timeout') {
        setError('Modrinth did not respond. You can retry the search or import a pack you already have.')
      }
    } finally {
      clearTimeout(timer)
      if (request.current === current && (!current.signal.aborted || current.signal.reason === 'timeout')) setLoading(false)
    }
  }

  function submitSearch(e: FormEvent) {
    e.preventDefault()
    void runSearch(query, tab === 'library' ? 'modpack' : kind)
  }

  async function install(project: Project) {
    if (installing || fpsBusy || confirmInstall.current) return
    if (!hasTauri()) {
      showToast('Install modpacks in the desktop launcher. In this preview you can open the Modrinth project page.', 'error')
      return
    }
    confirmInstall.current = true
    try {
      const confirmed = await uiConfirm('Download the latest available version from Modrinth and create a new launcher build?', {
        title: 'Install ' + project.title, confirmLabel: 'Install',
      })
      if (!confirmed) return
      setInstalling(project.slug)
      const profile = await installModpack(project.slug)
      selectInstalledBuildForPlay(profile)
      changeTab('library')
      showToast(profile.name + ' installed and selected for Play.', 'ok')
    } catch {
      showToast('That pack could not be installed. Check its Modrinth project page or try importing a .mrpack.', 'error')
    } finally {
      confirmInstall.current = false
      setInstalling(null)
    }
  }


  async function installIntoBuild(projects: { slug: string; title: string }[], type: Exclude<Kind, 'modpack'>, auto = false) {
    if (installing || fpsBusy || confirmInstall.current) return
    if (!hasTauri()) {
      showToast('Open the desktop launcher to install content.', 'error')
      return
    }
    if (!active) { openModal('nbModal'); return }
    if (!writableBuild || (type === 'mod' && activeLoader === 'vanilla') || (auto && activeLoader !== 'fabric')) {
      showToast('Select an editable build with a compatible mod loader first.', 'error')
      return
    }
    const target = active
    const label = auto ? 'Auto Mods' : projects[0].title
    confirmInstall.current = true
    try {
      const confirmed = await uiConfirm(
        'Download ' + projects.map((p) => p.title).join(', ') + ' from Modrinth into ' + target.name + ' (' + LOADER_NAME(target) + ' ' + target.version + ')? Only compatible versions will be installed.',
        { title: 'Install ' + label, confirmLabel: 'Install', cancelLabel: 'Cancel', danger: false },
      )
      if (!confirmed) return
      setInstallResult('')
      setInstalling(auto ? '__auto' : projects[0].slug)
      const installed: string[] = []
      const skipped: string[] = []
      const warnings: string[] = []
      for (const p of projects) {
        const live = useProfiles.getState()
        const current = live.profiles.find((candidate) => candidate.name === target.name)
        if (!current || current.version !== target.version || current.loader !== target.loader || current.fabric !== target.fabric || live.guarded.includes(target.name)) {
          skipped.push(p.title + ' (build changed)')
          continue
        }
        try {
          const result = await installContent(p.slug, target.version, target.name, type, false)
          if (result.file) {
            installed.push(p.title)
            if (result.warning) warnings.push(p.title)
          } else skipped.push(p.title + ' (no compatible version)')
        } catch {
          skipped.push(p.title + ' (install failed)')
        }
      }
      const summary = [
        installed.length && 'Installed in ' + target.name + ': ' + installed.join(', '),
        skipped.length && 'Not installed: ' + skipped.join(', '),
        warnings.length && 'Check missing dependencies for: ' + warnings.join(', '),
      ].filter(Boolean).join('. ')
      setInstallResult(summary)
      showToast(summary, skipped.length || warnings.length ? 'error' : 'ok')
    } finally {
      confirmInstall.current = false
      setInstalling(null)
    }
  }

  function projects(rows: Project[], type: Kind) {
    return (
      <div className="pl-project-grid">
        {rows.map((p, i) => (
          <article className="pl-project-card" key={p.slug}>
            <button type="button" className={'pl-project-art pl-project-open pl-art-' + (p.art || ['violet', 'teal', 'rose'][i % 3])}
              aria-label={'View ' + p.title + ' on Modrinth'} onClick={() => openExt('https://modrinth.com/project/' + p.slug)}>
              {p.banner_url && <img key={p.banner_url} className="pl-project-banner" src={p.banner_url} alt="" loading="lazy" referrerPolicy="no-referrer" onError={(e) => { e.currentTarget.hidden = true }} />}
              <span className="pl-project-badge">
                <Icon id={kinds.find((x) => x.id === type)?.icon || 'i-box2'} />
                {p.icon_url && <img key={p.icon_url} className="pl-project-icon" src={p.icon_url} alt="" loading="lazy" referrerPolicy="no-referrer" onError={(e) => { e.currentTarget.hidden = true }} />}
              </span>
            </button>
            <div className="pl-project-body">
              <span className="pl-project-kicker">{p.author ? 'Modrinth · ' + p.author : 'Modrinth'}</span>
              <h3>{p.title}</h3>
              <p>{p.description}</p>
              <div className="pl-project-actions">
                <button type="button" className="btn sm secondary" onClick={() => openExt('https://modrinth.com/project/' + p.slug)}>View <span className="pl-sr-only">{p.title} on Modrinth</span></button>
                {<button type="button" className="btn sm primary"
                  disabled={fpsBusy || !!installing || (type !== 'modpack' && !!active && (!writableBuild || (type === 'mod' && activeLoader === 'vanilla')))}
                  onClick={() => type === 'modpack' ? void install(p) : void installIntoBuild([p], type)}>
                  {installing === p.slug ? 'Installing…' : type !== 'modpack' && !active ? 'Create build to install' : 'Install'} <span className="pl-sr-only">{p.title}</span>
                </button>}
              </div>
            </div>
          </article>
        ))}
      </div>
    )
  }

  return (
    <section id="s-builds" className={'screen on purrlix-library' + (startOnMods ? ' zero-mods' : '')} aria-label="Change mode">
      <header className="pl-toolbar">
        <button type="button" className="btn md secondary pl-back" onClick={() => setScreen('play')}><Icon id="i-chev-l" /> Lobby</button>
        <nav className="pl-tabs" aria-label="Change mode sections">
          <button type="button" className={'btn md ' + (tab === 'library' ? 'primary' : 'secondary')} aria-current={tab === 'library' ? 'page' : undefined} onClick={() => changeTab('library')}>Library</button>
          <button type="button" className={'btn md ' + (tab === 'catalog' ? 'primary' : 'secondary')} aria-current={tab === 'catalog' ? 'page' : undefined} onClick={() => changeTab('catalog')}>Catalog</button>
        </nav>
        <div className="pl-toolbar-actions">
          <button type="button" className="btn md secondary" onClick={() => openModal('impModal')}><Icon id="i-upload" /> Import</button>
          <button type="button" className="btn md primary" onClick={() => openModal('nbModal')}><Icon id="i-plus" /> New modpack</button>
        </div>
      </header>

      <div className="pl-content">
        {tab === 'library' ? (
          <>
            <div className="pl-section-head">
              <h1>My modpacks</h1>
              <span>{profiles.length} {profiles.length === 1 ? 'build' : 'builds'}</span>
            </div>
            {profiles.length > 0 ? (
              <div className="pl-build-grid">
                {profiles.map((p) => (
                  <article key={p.name} className={'pl-build-card' + (active?.name === p.name ? ' pl-active' : '')}>
                    <button type="button" className="pl-build-details" aria-label={'Manage ' + p.name} onClick={() => { selectBuildForPlay(p.name); openBuildSettings(p.name) }}>
                      <BuildIcon icon={p.icon} name={p.name} size={48} />
                      <span className="pl-build-label"><strong>{p.name}</strong><span>{LOADER_NAME(p)} · Minecraft {p.version}</span></span>
                    </button>
                    <button type="button" className={'btn sm ' + (active?.name === p.name ? 'primary' : 'secondary')} aria-pressed={active?.name === p.name} onClick={() => selectBuildForPlay(p.name)}>{active?.name === p.name ? 'Selected' : 'Select for Play'}</button>
                  </article>
                ))}
              </div>
            ) : (
              <div className="pl-empty">
                <Icon id="i-box2" />
                <div><strong>Your library is empty</strong><p>Create a modpack or import an existing build. Minecraft 1.21.4 Vanilla is still available from the lobby.</p></div>
              </div>
            )}
            <div className="pl-shortcuts" aria-label="Manage build content">
              <span>{active ? 'Manage ' + active.name : 'Build tools'}</span>
              <button type="button" className="btn sm primary" onClick={() => setScreen('hud')}>
                <Icon id="i-blocks" /> Client setup
              </button>
              {shortcuts.map((x) => (
                <button type="button" key={x.id} className="btn sm secondary" title={!active ? 'Create a build to manage ' + x.name.toLowerCase() : undefined} onClick={() => openContent(x.id)}><Icon id={x.icon} /> {x.name}</button>
              ))}
            </div>
          </>
        ) : (
          <>
            <div className="pl-section-head"><h1>{startOnMods ? 'Mods' : 'Catalog'}</h1><span>Powered by Modrinth</span></div>
            <nav className="pl-filters" aria-label="Catalog categories">
              {kinds.map((x) => <button type="button" key={x.id} className={'btn sm ' + (kind === x.id ? 'primary' : 'secondary')} aria-pressed={kind === x.id} onClick={() => void runSearch(query, x.id)}><Icon id={x.icon} /> {x.name}</button>)}
              <button type="button" className="btn sm secondary" title="Manage worlds on this device" onClick={() => openContent('worlds')}><Icon id="i-map" /> Worlds</button>
            </nav>
          </>
        )}

        {tab === 'catalog' && kind !== 'modpack' && (
          <div className="pl-target">
            {active ? (
              <label>Install into <select aria-label="Install into build" value={active.name} disabled={fpsBusy || !!installing} onChange={(e) => {
                const build = profiles.find((p) => p.name === e.target.value)
                if (build) { selectBuildForPlay(build.name); setInstallResult('') }
              }}>
                {profiles.map((p) => <option value={p.name} key={p.name}>{p.name} · {LOADER_NAME(p)} {p.version}</option>)}
              </select></label>
            ) : <button type="button" className="btn sm secondary" onClick={() => openModal('nbModal')}>Create a build</button>}
            {kind === 'mod' && active && <button type="button" className="btn sm secondary"
              disabled={fpsBusy || !!installing || !writableBuild || activeLoader !== 'fabric'}
              onClick={() => void installIntoBuild(performanceMods, 'mod', true)}
            >{installing === '__auto' ? 'Installing…' : 'Auto Mods · Fabric performance'}</button>}
            {kind === 'mod' && activeLoader === 'vanilla' && <span>Mods need a modded build. Choose Fabric for Auto Mods.</span>}
            {kind === 'mod' && active && activeLoader !== 'vanilla' && activeLoader !== 'fabric' && <span>Auto Mods is available for Fabric builds.</span>}
            {active && !writableBuild && <span>This build is protected.</span>}
          </div>
        )}
        {tab === 'catalog' && kind === 'mod' && <PurrlixPerformance
          profile={active} blocking={!!installing} />}
        {tab === 'catalog' && kind === 'mod' && (
          <details className="pl-fps-guide">
            <summary><Icon id="i-eye" /> FPS Setup <small>Intel HD 520 · Minecraft 1.21.11</small></summary>
            <div className="pl-fps-content">
              <p>Start here on an older laptop. Open Minecraft <b>Options → Video Settings</b> to make these changes.</p>
              <dl>
                <div><dt>Graphics</dt><dd>Fast</dd></div>
                <div><dt>Render / simulation distance</dt><dd>6 / 5 chunks</dd></div>
                <div><dt>Particles / clouds</dt><dd>Minimal / Off</dd></div>
                <div><dt>Entity distance</dt><dd>50%</dd></div>
                <div><dt>Mipmap levels</dt><dd>2</dd></div>
                <div><dt>RAM starting point</dt><dd>3 GB if your PC has 16 GB</dd></div>
              </dl>
              <p>Keep shaders off for the first test. Play the same world before and after to compare. This guide does not change your settings or promise an FPS figure.</p>
              <p>New Fabric builds can install compatible performance mods automatically. Existing builds and imported packs are not changed by this guide.</p>
            </div>
          </details>
        )}
        {installResult && <p className="pl-message" role="status">{installResult}</p>}
        <form className="pl-search" onSubmit={submitSearch} role="search">
          <div><Icon id="i-search" /><input aria-label="Search Modrinth" type="search" value={query} maxLength={120} placeholder={tab === 'library' ? 'Search modpacks on Modrinth…' : 'Search ' + kinds.find((x) => x.id === kind)!.name.toLowerCase() + ' on Modrinth…'} onChange={(e) => setQuery(e.target.value)} /></div>
          <button type="submit" className="btn md primary">Search</button>
        </form>

        <div className="pl-section-head">
          <h2>{tab === 'library' || (!loading && results === null && !error) ? 'Recommended' : 'Search results'}</h2>
        </div>
        {loading ? <p className="pl-message" role="status">Searching Modrinth…</p>
          : error ? <p className="pl-message" role="status">{error}</p>
            : results ? (results.length ? projects(results, kind) : <p className="pl-message" role="status">No matching projects. Try a different search or category.</p>)
              : projects(featured, 'modpack')}
      </div>
    </section>
  )
}
