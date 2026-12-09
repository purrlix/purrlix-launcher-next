import { useEffect, useRef, useState } from 'react'
import { tauri } from '../ipc/tauri'
import { PurrlixFriendChat } from './PurrlixFriendChat'
import { rememberZeroProfile } from '../components/ZeroSignIn'

const PORTAL = 'https://zeroclient.bond/user'
const ACTIVATE = 'https://zeroclient.bond/activate'
type Profile = { handle: string; display_name: string | null; friend_code: string | null }
type Prompt = { generation: number; user_code: string; expires_in: number; interval: number }
type Poll = { state: 'wait'; retry_after_ms: number } | { state: 'expired' } | { state: 'ready'; profile: Profile }

export function ZeroFriendsPortal() {
  const desktop = tauri()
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
    refresh()
    const timer = window.setInterval(refresh, 30_000)
    return () => {
      active = false
      mounted.current = false
      window.clearInterval(timer)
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
    setError('')
    try { await desktop.core.invoke('zero_account_logout') }
    catch { if (mounted.current) setError('Signed out here, but server sign-out could not be confirmed.') }
    finally { if (mounted.current) { setProfile(null); rememberZeroProfile(null); setBusy(false) } }
  }

  function open(command: 'zero_account_open_activation' | 'open_zero_account_portal', fallback: string) {
    void desktop?.core.invoke(command).catch(() => {
      if (mounted.current) setError('Could not open the browser. Visit ' + fallback + ' directly.')
    })
  }

  return (
    <section className="purrlix-friends" aria-labelledby="zero-friends-title">
      <h1 id="zero-friends-title">Friends</h1>
      <p>Your website account is separate from the Microsoft account you use to play Minecraft.</p>
      {profile ? (
        <div>
          <p aria-live="polite">Connected as <strong>{profile.display_name || profile.handle}</strong> (@{profile.handle}).</p>
          {profile.friend_code && <p>Your friend code: <strong>{profile.friend_code}</strong></p>}
          <button className="btn primary" type="button" onClick={() => open('open_zero_account_portal', PORTAL)}>Manage Friends on the web</button>{' '}
          <button className="btn secondary" type="button" disabled={busy} onClick={() => void logout()}>Disconnect website account</button>
        </div>
      ) : prompt ? (
        <div>
          <p>On the activation page, sign in to your website account and enter this temporary code:</p>
          <p aria-live="polite"><strong style={{ fontSize: '1.5em', userSelect: 'text' }}>{prompt.user_code}</strong></p>
          <p>Only enter the code for a sign-in you started. Don’t share it with anyone.</p>
          <button className="btn primary" type="button" onClick={() => open('zero_account_open_activation', ACTIVATE)}>Open activation page</button>{' '}
          <button className="btn secondary" type="button" onClick={cancel}>Cancel</button>
        </div>
      ) : desktop ? (
        <button className="btn primary" type="button" disabled={busy} onClick={() => void start()}>
          {busy ? 'Starting sign-in…' : 'Connect website account'}
        </button>
      ) : (
        <a className="btn primary" href={PORTAL} target="_blank" rel="noopener noreferrer">Open Friends on the web</a>
      )}
      {error && <p role="alert">{error}</p>}
      {profile && <PurrlixFriendChat key={profile.handle} />}
    </section>
  )
}
