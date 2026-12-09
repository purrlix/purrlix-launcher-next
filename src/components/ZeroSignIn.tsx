import { useEffect, useRef, useState } from 'react'
import { create } from 'zustand'
import { tauri } from '../ipc/tauri'

export type ZeroProfile = { handle: string; display_name: string | null; friend_code: string | null }
type Prompt = { generation: number; user_code: string; expires_in: number; interval: number }
type Poll = { state: 'wait'; retry_after_ms: number } | { state: 'expired' } | { state: 'ready'; profile: ZeroProfile }
export const useZeroAccount = create<{ profile: ZeroProfile | null }>(() => ({ profile: null }))
export function rememberZeroProfile(profile: ZeroProfile | null) {
  useZeroAccount.setState({ profile })
}

export function ZeroSignIn({ onLinked }: { onLinked?: (profile: ZeroProfile) => void }) {
  const desktop = tauri()
  const attempt = useRef(0)
  const pending = useRef<Prompt | null>(null)
  const callback = useRef(onLinked)
  callback.current = onLinked
  const [prompt, setPrompt] = useState<Prompt | null>(null)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')
  const profile = useZeroAccount((s) => s.profile)

  function release() {
    ++attempt.current
    const old = pending.current
    pending.current = null
    if (old) void desktop?.core.invoke('zero_account_cancel', { generation: old.generation }).catch(() => {})
  }
  useEffect(() => {
    let live = true
    void desktop?.core.invoke<ZeroProfile | null>('zero_account_status').then(value => {
      if (live && attempt.current === 0) rememberZeroProfile(value)
    }).catch(() => {})
    return () => { live = false; release() }
  }, [desktop])

  function done(p: ZeroProfile) {
    pending.current = null
    setPrompt(null)
    rememberZeroProfile(p)
    callback.current?.(p)
  }
  async function open(p: Prompt) {
    try {
      await desktop?.core.invoke('zero_account_open_activation', { generation: p.generation })
    } catch {
      if (pending.current === p) setNote('Browser did not open. Visit zeroclient.bond/activate and enter the code below.')
    }
  }
  async function start() {
    if (!desktop || busy || pending.current) return
    const serial = ++attempt.current
    setBusy(true)
    setNote('')
    try {
      const current = await desktop.core.invoke<ZeroProfile | null>('zero_account_status')
      if (serial !== attempt.current) return
      if (current) { done(current); return }
      const p = await desktop.core.invoke<Prompt>('zero_account_start')
      if (serial !== attempt.current) {
        void desktop.core.invoke('zero_account_cancel', { generation: p.generation }).catch(() => {})
        return
      }
      pending.current = p
      setPrompt(p)
      void open(p)
    } catch {
      if (serial === attempt.current) setNote('Could not start Zero sign-in. Try again.')
    } finally {
      if (serial === attempt.current) setBusy(false)
    }
  }
  useEffect(() => {
    if (!prompt || !desktop) return
    const expiry = performance.now() + prompt.expires_in * 1000
    let timer: number
    const current = () => pending.current === prompt
    const stop = (message: string) => {
      if (!current()) return
      release()
      setPrompt(null)
      setNote(message)
    }
    async function poll() {
      if (!current()) return
      if (performance.now() >= expiry) { stop('The sign-in code expired. Start again.'); return }
      try {
        const r = await desktop!.core.invoke<Poll>('zero_account_poll', { generation: prompt!.generation })
        if (!current()) return
        if (r.state === 'ready') { done(r.profile); return }
        if (r.state === 'expired') { stop('The sign-in code expired. Start again.'); return }
        timer = window.setTimeout(poll, Math.min(Math.max(1000, r.retry_after_ms), Math.max(1, expiry - performance.now())))
      } catch { if (current()) stop('Could not finish Zero sign-in. Try again.') }
    }
    timer = window.setTimeout(poll, Math.min(prompt.expires_in, Math.max(1, prompt.interval)) * 1000)
    return () => window.clearTimeout(timer)
  }, [desktop, prompt])

  return <div className="zero-sign-in">
    {prompt ? <>
      <p role="status">Finish sign-in in your browser. Only approve the code that matches this launcher.</p>
      <p><strong>{prompt.user_code}</strong></p>
      <button type="button" className="btn sm secondary" onClick={() => void open(prompt)}>Open browser again</button>{' '}
      <button type="button" className="btn sm ghost" onClick={() => { release(); setPrompt(null); setBusy(false); setNote('Sign-in cancelled.') }}>Cancel</button>
    </> : <button type="button" className="btn md secondary lg2-guest acc-choice-offline" disabled={busy} onClick={() => void start()}>
      <b>{busy ? 'Opening Zero sign-in…' : profile ? 'Continue with Zero' : 'Sign in with Zero'}</b>
      <span>Website account · Microsoft is separate for Minecraft</span>
    </button>}
    {note && <p role="status">{note}</p>}
  </div>
}
