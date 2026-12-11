import { useEffect, useRef, useState } from 'react'
import { tauri } from '../ipc/tauri'
import { openUrl } from '../ipc/commands'
import { PurrlixFriendChat } from './PurrlixFriendChat'
import { useAccounts } from '../state/accounts'
import { rememberZeroProfile } from '../components/ZeroSignIn'
import { liveInterval } from '../lib/liveInterval'
import { renderLive } from '../lib/renderGate'

const PORTAL = 'https://zeroclient.bond/friends'
const ACTIVATE = 'https://zeroclient.bond/activate'
type Profile = { handle: string; display_name: string | null; friend_code: string | null }
type Prompt = { generation: number; user_code: string; expires_in: number; interval: number }
type Poll = { state: 'wait'; retry_after_ms: number } | { state: 'expired' } | { state: 'ready'; profile: Profile }

export function ZeroFriendsPortal({ compact = false }: { compact?: boolean }) {
  const desktop = tauri()
  const gameNick = useAccounts((state) => state.list.find((account) => account.id === state.active)?.nick)
  const [showCode, setShowCode] = useState(false)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [prompt, setPrompt] = useState<Prompt | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const mounted = useRef(false)
  const current = useRef<Prompt | null>(null)

  useEffect(() => {
    mounted.current = true
    if (!desktop) return () => { mounted.current = false }
    let active = true
    function refresh() {
      void desktop?.core.invoke<Profile | null>('zero_account_status')
        .then((value) => { if (active) { setProfile(value); rememberZeroProfile(value) } })
        .catch(() => {})
    }
    // Refresh the passive profile badge only while the launcher is being used.
    // The separate, user-started browser sign-in poll must still run in the background.
    if (renderLive()) refresh()
    const stopRefresh = liveInterval(refresh, 30_000)
    return () => {
      active = false
      mounted.current = false
      stopRefresh()
      const pending = current.current
      current.current = null
      if (pending) void desktop.core.invoke('zero_account_cancel', { generation: pending.generation }).catch(() => {})
    }
  }, [desktop])

  useEffect(() => {
    if (!desktop || !prompt) return
    let active = true
    let timer: number | undefined
    const end = performance.now() + prompt.expires_in * 1000
    function cancelAndFinish(message: string) {
      if (!active) return
      current.current = null
      setPrompt(null)
      setError(message)
      void desktop?.core.invoke('zero_account_cancel', { generation: prompt?.generation }).catch(() => {})
    }
    async function check() {
      if (!active || !desktop || !prompt) return
      if (performance.now() >= end) { cancelAndFinish('That code expired. Start again.'); return }
      try {
        const value = await desktop.core.invoke<Poll>('zero_account_poll', { generation: prompt.generation })
        if (!active) return
        switch (value.state) {
          case 'ready':
            current.current = null
            setProfile(value.profile)
            rememberZeroProfile(value.profile)
            setPrompt(null)
            break
          case 'expired':
            cancelAndFinish('That code expired or was declined. Start again.')
            break
          case 'wait':
            timer = window.setTimeout(() => void check(),
              Math.min(value.retry_after_ms, Math.max(1, end - performance.now())))
            break
        }
      } catch {
        cancelAndFinish('Could not check your website account. Start again.')
      }
    }
    timer = window.setTimeout(() => void check(), Math.min(prompt.interval, prompt.expires_in) * 1000)
    return () => { active = false; window.clearTimeout(timer) }
  }, [desktop, prompt])

  async function start() {
    if (!desktop || busy || current.current) return
    setBusy(true)
    setError('')
    try {
      const pending = await desktop.core.invoke<Prompt>('zero_account_start')
      if (!mounted.current) {
        await desktop.core.invoke('zero_account_cancel', { generation: pending.generation })
        return
      }
      current.current = pending
      setPrompt(pending)
    } catch {
      if (mounted.current) setError('Could not start website sign-in. Try again.')
    } finally {
      if (mounted.current) setBusy(false)
    }
  }

  function cancel() {
    const pending = current.current
    current.current = null
    setPrompt(null)
    if (desktop && pending) void desktop.core.invoke('zero_account_cancel', { generation: pending.generation }).catch(() => {})
  }

  async function logout() {
    if (!desktop || busy) return
    setBusy(true)
    setShowCode(false)
    setError('')
    try { await desktop.core.invoke('zero_account_logout') }
    catch { if (mounted.current) setError('Signed out here, but server sign-out could not be confirmed.') }
    finally { if (mounted.current) { setProfile(null); rememberZeroProfile(null); setBusy(false) } }
  }

  function open(command: 'zero_account_open_activation' | 'open_zero_account_portal', fallback: string) {
    const args = command === 'zero_account_open_activation' && prompt ? { generation: prompt.generation } : undefined
    void desktop?.core.invoke(command, args).catch(() => {
      if (mounted.current) setError('Could not open the browser. Visit ' + fallback + ' directly.')
    })
  }

  const identity = profile?.display_name || profile?.handle
  const differentNames = gameNick && profile && gameNick.toLowerCase() !== profile.handle.toLowerCase()
  const openFriends = () => open('open_zero_account_portal', PORTAL)

  if (compact && profile) {
    return (
      <section className="purrlix-friends zero-social-connected" aria-label="Zero social">
        <div className="zero-social-identity">
          <div><strong>{identity}</strong><small>@{profile.handle} · Zero account</small></div>
          <button type="button" className="zero-social-link" disabled={busy} onClick={() => void logout()}>Switch</button>
        </div>
        <PurrlixFriendChat key={profile.handle} handle={profile.handle} onManage={openFriends} compact onGroups={() => {
          if (!desktop) return
          void openUrl('https://zeroclient.bond/groups').catch(() => setError('Could not open Groups in your browser.'))
        }} />
        {error && <p className="zf-error" role="alert">{error}</p>}
      </section>
    )
  }

  return (
    <section className="purrlix-friends" aria-labelledby="zero-friends-title">
      <header className="zf-hero">
        <div className="zf-intro">
          <span className="zf-eyebrow">ZERO SOCIAL</span>
          <h1 id="zero-friends-title">Friends</h1>
          <p>Find your crew and pick up your conversations.</p>
        </div>
        {profile && <div className="zf-account">
          <span className="zf-eyebrow">CONNECTED ZERO ACCOUNT</span>
          <strong>{identity}</strong>
          <span>@{profile.handle}</span>
          {differentNames && <small>Game profile: {gameNick}. Friends are tied to @{profile.handle}.</small>}
          <button className="btn sm secondary" type="button" disabled={busy} onClick={() => void logout()}>Switch Zero account</button>
        </div>}
      </header>
      {profile ? (
        <>
          <div className="zf-tools">
            <button className="btn sm primary" type="button" onClick={openFriends}>Add friend or view requests</button>
            {profile.friend_code && <button className="btn sm secondary" type="button" aria-expanded={showCode} onClick={() => setShowCode(!showCode)}>
              {showCode ? 'Hide friend code' : 'Show friend code'}
            </button>}
            {showCode && profile.friend_code && <code className="zf-code">{profile.friend_code}</code>}
          </div>
          <PurrlixFriendChat key={profile.handle} handle={profile.handle} onManage={openFriends} />
        </>
      ) : prompt ? (
        <div className="zf-connect">
          <h2>Approve this launcher</h2>
          <p>Sign in to the Zero account that has your friends, then approve this launcher in your browser.</p>
          <code className="zf-code" aria-live="polite">{prompt.user_code}</code>
          <small>Only approve a code you started. Don’t share it.</small>
          <div className="zf-tools">
            <button className="btn sm primary" type="button" onClick={() => open('zero_account_open_activation', ACTIVATE)}>Open activation page</button>
            <button className="btn sm secondary" type="button" onClick={cancel}>Cancel</button>
          </div>
        </div>
      ) : (
        <div className="zf-connect">
          <h2>Connect your Zero account</h2>
          <p>If your browser is signed in to a different Zero account, switch there before you approve. Your Minecraft login won’t change.</p>
          {desktop ? <button className="btn sm primary" type="button" disabled={busy} onClick={() => void start()}>
            {busy ? 'Starting sign-in…' : 'Connect Zero account'}
          </button> : <a className="btn sm primary" href={PORTAL} target="_blank" rel="noopener noreferrer">Open Friends on the web</a>}
        </div>
      )}
      {error && <p className="zf-error" role="alert">{error}</p>}
    </section>
  )
}
