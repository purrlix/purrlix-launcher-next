import { type FormEvent, useEffect, useRef, useState } from 'react'
import { tauri } from '../ipc/tauri'

type Thread = { friend_id: string; handle: string; display_name: string | null }
type Message = { id: number; text: string; sent_at: number; mine: boolean }

export function PurrlixFriendChat() {
  const desktop = tauri()
  const [threads, setThreads] = useState<Thread[]>([])
  const [selected, setSelected] = useState<string | null>(null)
  const [messages, setMessages] = useState<Message[]>([])
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [sending, setSending] = useState(false)
  const refresh = useRef<() => void>(() => {})
  const alive = useRef(false)

  useEffect(() => {
    if (!desktop) return
    alive.current = true
    let active = true
    let busy = false
    const load = async () => {
      if (!active || busy || document.hidden) return
      busy = true
      try {
        const data = await desktop.core.invoke<Thread[]>('purrlix_chat_threads')
        if (!active) return
        setThreads(data)
        setSelected((id) => data.some((thread) => thread.friend_id === id) ? id : null)
      } catch {
        if (active) setError('Could not load conversations. Check your connection or reconnect.')
      } finally {
        busy = false
        if (active) setLoading(false)
      }
    }
    const tick = () => { void load() }
    tick()
    const timer = window.setInterval(tick, 30_000)
    document.addEventListener('visibilitychange', tick)
    return () => {
      alive.current = false
      active = false
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [desktop])

  useEffect(() => {
    if (!desktop || !selected) return
    let active = true
    let busy = false
    let queued = false
    const load = async () => {
      if (!active || document.hidden) return
      if (busy) { queued = true; return }
      busy = true
      try {
        const data = await desktop.core.invoke<Message[]>('purrlix_chat_read', { friendId: selected })
        if (active) setMessages(data)
      } catch {
        if (active) setError('Could not read this conversation.')
      } finally {
        busy = false
        if (queued && active) { queued = false; void load() }
      }
    }
    const tick = () => { void load() }
    refresh.current = tick
    tick()
    const timer = window.setInterval(tick, 8000)
    document.addEventListener('visibilitychange', tick)
    return () => {
      active = false
      refresh.current = () => {}
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [desktop, selected])

  async function send(event: FormEvent) {
    event.preventDefault()
    const trimmed = text.trim()
    if (!desktop || !selected || !trimmed || sending) return
    setSending(true)
    setError('')
    try {
      await desktop.core.invoke('purrlix_chat_send', { friendId: selected, text: trimmed })
      if (alive.current) { setText(''); refresh.current() }
    } catch {
      if (alive.current) setError('Message not confirmed. Check the chat before trying again.')
    } finally {
      if (alive.current) setSending(false)
    }
  }

  function choose(id: string) {
    if (selected === id) return
    setSelected(id)
    setMessages([])
    setError('')
    setText('')
  }

  return (
    <section className="purrlix-friend-chat" aria-labelledby="purrlix-chat-title">
      <h2 id="purrlix-chat-title">Friend chat</h2>
      {loading ? <p>Loading conversations…</p> : threads.length === 0 ? (
        <p>No accepted friends yet. Send a friend request on the website to start a chat.</p>
      ) : (
        <div className="purrlix-chat-layout">
          <div className="purrlix-chat-threads" aria-label="Conversations">
            {threads.map((thread) => (
              <button type="button" className={'btn sm ' + (selected === thread.friend_id ? 'primary' : 'secondary')}
                key={thread.friend_id} disabled={sending} aria-pressed={selected === thread.friend_id}
                onClick={() => choose(thread.friend_id)}>{thread.display_name || thread.handle}</button>
            ))}
          </div>
          {selected ? (
            <div className="purrlix-chat-conversation">
              <div className="purrlix-chat-log" aria-label="Messages">
                {messages.length ? messages.map((message) => (
                  <div key={message.id} className={message.mine ? 'mine' : ''}><p>{message.text}</p><small>{new Date(message.sent_at * 1000).toLocaleString()}</small></div>
                )) : <p>No recent messages.</p>}
              </div>
              <form onSubmit={(event) => void send(event)}>
                <label className="sr-only" htmlFor="purrlix-chat-message">Message</label>
                <input id="purrlix-chat-message" value={text} onChange={(event) => setText(event.target.value)}
                  maxLength={500} placeholder="Write a message…" disabled={sending} />
                <button type="submit" className="btn sm primary" disabled={sending || !text.trim()}>Send</button>
              </form>
            </div>
          ) : <p>Choose a friend to open the conversation.</p>}
        </div>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  )
}
