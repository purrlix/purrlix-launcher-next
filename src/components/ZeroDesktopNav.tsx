import '../styles/pixel/zero-desktop.css'
import { useEffect, useRef, useState } from 'react'
import { PurrlixHeaderAccount } from './PurrlixHeaderAccount'
import { ZeroFriendsPortal } from '../screens/ZeroFriendsPortal'
import type { ScreenId } from '../state/ui'

const destinations = [['play','Home'],['builds','Versions'],['mods','Browse'],['skins','Wardrobe'],['myservers','Servers']] as const

export function ZeroDesktopNav({ screen, navigate }: { screen: ScreenId; navigate: (s: ScreenId) => void }) {
  const [social, setSocial] = useState(false)
  const region = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!social) return
    const onPointer = (event: PointerEvent) => {
      if (event.target instanceof Node && !region.current?.contains(event.target)) setSocial(false)
    }
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      setSocial(false)
      trigger.current?.focus()
    }
    document.addEventListener('pointerdown', onPointer)
    document.addEventListener('keydown', onEscape, true)
    return () => {
      document.removeEventListener('pointerdown', onPointer)
      document.removeEventListener('keydown', onEscape, true)
    }
  }, [social])
  const go = (s: ScreenId) => { setSocial(false); navigate(s) }
  return (
    <header className="topbar zero-navigation zero-desktop-nav" aria-label="Zero Client navigation">
      <nav aria-label="Launcher pages">
        {destinations.map(([s, label]) => (
          <button key={s} type="button" aria-current={screen === s ? 'page' : undefined} onClick={() => go(s)}>{label}</button>
        ))}
      </nav>
      <div className="zero-top-actions">
        <div ref={region} className="zero-social">
          <button ref={trigger} type="button" className="zero-icon-button" title="Social" aria-label="Social" aria-expanded={social} aria-controls={social ? 'zero-social-panel' : undefined}
            onClick={() => setSocial(open => !open)}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" aria-hidden="true"><path d="M3 19v-1a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v1M17 14a4 4 0 0 1 4 4v1M16 5a3 3 0 0 1 0 6" /><circle cx="9" cy="8" r="3" /></svg>
          </button>
          {social && (
            <section id="zero-social-panel" className="zero-social-panel" aria-label="Friends and chat">
              <div className="zero-social-bar">
                <strong>Friends &amp; chat</strong>
                <button type="button" onClick={() => go('friends')}>Open full view</button>
                <button type="button" className="zero-icon-button" aria-label="Close Social" onClick={() => { setSocial(false); trigger.current?.focus() }}>×</button>
              </div>
              {screen !== 'friends' ? <ZeroFriendsPortal compact /> : <p>Friends and chat are open in the main window.</p>}
            </section>
          )}
        </div>
        <PurrlixHeaderAccount openSettings={() => go('settings')} settingsOpen={screen === 'settings'} />
      </div>
    </header>
  )
}
