import { type FormEvent, useEffect, useRef, useState } from 'react'
import { tauri } from '../ipc/tauri'

type Thread = { friend_id: string; handle: string; display_name: string | null; default_skin?: string | null }
type Pane = 'chats' | 'friends' | 'groups'
type Message = { id: number; text: string; sent_at: number; mine: boolean }

const title = (t: Thread) => t.display_name || t.handle
const headClass = (t: Thread) => 'zf-head ' + (t.default_skin === 'alex' ? 'alex' : 'steve')

export function PurrlixFriendChat({ handle, onManage, compact = false, onGroups }: { handle: string; onManage: () => void; compact?: boolean; onGroups?: () => void }) {
  const desktop = tauri()
  const [threads, setThreads] = useState<Thread[]>([])
  const [selected, setSelected] = useState<string | null>(null)
  const [messages, setMessages] = useState<Message[]>([])
  const [query, setQuery] = useState('')
  const [pane, setPane] = useState<Pane>('chats')
  const [listError, setListError] = useState('')
  const [text, setText] = useState('')
  const [emojiOpen, setEmojiOpen] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [sending, setSending] = useState(false)
  const reloadList = useRef<() => void>(() => {})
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
        setListError('')
        setSelected((id) => data.some((thread) => thread.friend_id === id) ? id : null)
      } catch {
        if (active) setListError('Could not load friends. Retry or reconnect your Zero account.')
      } finally {
        busy = false
        if (active) setLoading(false)
      }
    }
    const tick = () => { void load() }
    reloadList.current = tick
    tick()
    const timer = window.setInterval(tick, 15_000)
    document.addEventListener('visibilitychange', tick)
    return () => {
      alive.current = false
      active = false
      reloadList.current = () => {}
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [desktop])

  useEffect(() => {
    if (!desktop || !selected || (compact && pane !== 'chats')) return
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
  }, [desktop, selected, compact, pane])

  async function send(event: FormEvent) {
    event.preventDefault()
    const trimmed = text.trim()
    if (!desktop || !selected || !trimmed || sending) return
    setSending(true)
    setError('')
    try {
      await desktop.core.invoke('purrlix_chat_send', { friendId: selected, text: trimmed })
      if (alive.current) { setText(''); setEmojiOpen(false); refresh.current() }
    } catch {
      if (alive.current) setError('Message not confirmed. Check the chat before trying again.')
    } finally {
      if (alive.current) setSending(false)
    }
  }

  function choose(id: string) {
    if (selected === id) return
    setSelected(id)
    setEmojiOpen(false)
    setMessages([])
    setError('')
    setText('')
  }

  const shown = threads.filter((f) => (title(f) + ' @' + f.handle).toLowerCase().includes(query.trim().toLowerCase()))
  const activeFriend = threads.find((f) => f.friend_id === selected)

  if (compact) {
    return (
      <section className="zero-inbox" aria-label="Social views">
        <div className="zero-social-tabs" role="group" aria-label="Social tabs">
          {(['chats', 'friends', 'groups'] as const).map((tab) =>
            <button key={tab} type="button" aria-pressed={pane === tab} disabled={sending} onClick={() => setPane(tab)}>
              {tab === 'chats' ? 'Chats' : tab === 'friends' ? 'Friends' : 'Groups'}
              {tab === 'friends' && threads.length > 0 && <small>{threads.length}</small>}
            </button>,
          )}
        </div>
        {pane === 'groups' ? (
          <div className="zero-social-note">
            <strong>Private groups</strong>
            <p>Group chats and invites open on the Zero website.</p>
            <button type="button" className="zero-social-link" onClick={onGroups}>Open Groups on the web</button>
          </div>
        ) : pane === 'chats' && activeFriend ? (
          <div className="purrlix-chat-conversation zero-social-thread">
            <header className="zf-thread-title">
              <button type="button" className="zero-social-link" disabled={sending} onClick={() => { setSelected(null); setText(''); setError('') }}>Back to chats</button>
              <span className={headClass(activeFriend)} aria-hidden="true" />
              <div><strong>{title(activeFriend)}</strong><small>@{activeFriend.handle}</small></div>
            </header>
            <div className="purrlix-chat-log" aria-label="Messages">
              {messages.length ? messages.map((message) => (
                <div key={message.id} className={message.mine ? 'mine' : ''}>
                  <p>{message.text}</p><small>{new Date(message.sent_at * 1000).toLocaleString()}</small>
                </div>
              )) : <p>No recent messages.</p>}
            </div>
            {emojiOpen && <div className="zero-social-emojis" role="group" aria-label="Choose an emoji">
              {['😀', '😂', '🔥', '🎮', '❤️', '👍', '✨', '❄️'].map(emoji =>
                <button type="button" className="zero-social-link" key={emoji} onClick={() => {
                  setText((value) => value.length + emoji.length <= 500 ? value + emoji : value)
                  setEmojiOpen(false)
                }}>{emoji}</button>,
              )}
            </div>}
            <form onSubmit={(event) => void send(event)}>
              <button type="button" className="zero-social-link" disabled={sending}
                aria-label="Add emoji" aria-expanded={emojiOpen} onClick={() => setEmojiOpen(!emojiOpen)}>☺</button>
              <input aria-label="Message" value={text} onChange={(event) => setText(event.target.value)}
                maxLength={500} placeholder="Write a message…" disabled={sending} />
              <button type="submit" className="zero-social-link" disabled={sending || !text.trim()}>Send</button>
            </form>
          </div>
        ) : (
          <>
            <div className="zero-social-search">
              <input type="search" aria-label="Search friends and chats" placeholder="Search friends and chats" value={query} onChange={(event) => setQuery(event.target.value)} />
              <button type="button" className="zero-social-link" disabled={loading} onClick={() => reloadList.current()}>Refresh</button>
            </div>
            {listError && <p className="zf-error" role="alert">{listError}</p>}
            <div className="zero-social-list" aria-label={pane === 'friends' ? 'Accepted friends' : 'Available direct chats'}>
              {loading ? <p role="status">Loading friends…</p> : shown.length ? shown.map((thread) => (
                <button type="button" className="zf-friend" key={thread.friend_id} onClick={() => { choose(thread.friend_id); setPane('chats') }}>
                  <span className={headClass(thread)} aria-hidden="true" />
                  <span><strong>{title(thread)}</strong><small>@{thread.handle}</small></span>
                </button>
              )) : <p>{query.trim() ? 'No matching friends.' : listError ? 'Friends list unavailable.' : 'No accepted friends yet.'}</p>}
            </div>
            {pane === 'friends' && <button type="button" className="zero-social-link" onClick={onManage}>Find friends and requests</button>}
          </>
        )}
        {error && <p className="zf-error" role="alert">{error}</p>}
      </section>
    )
  }

  return (
    <section className="purrlix-friend-chat" aria-labelledby="purrlix-chat-title">
      <div className="zf-inbox-heading">
        <h2 id="purrlix-chat-title">Conversations</h2>
        <button className="btn sm secondary" type="button" onClick={() => reloadList.current()} disabled={loading}>Refresh</button>
      </div>
      {listError && <p className="zf-error" role="alert">{listError}</p>}
      <div className="purrlix-chat-layout">
        <div className="zf-sidebar">
          <label className="zf-search">Friends {threads.length > 0 && <span>· {threads.length}</span>}
            <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Find a friend…" />
          </label>
          <div className="purrlix-chat-threads" aria-label="Conversations">
            {loading ? <p role="status">Loading friends…</p> : shown.length ? shown.map((thread) => (
              <button type="button" className="zf-friend" key={thread.friend_id} disabled={sending}
                aria-pressed={selected === thread.friend_id} onClick={() => choose(thread.friend_id)}>
                <span className={headClass(thread)} aria-hidden="true" />
                <span><strong>{title(thread)}</strong><small>@{thread.handle}</small></span>
              </button>
            )) : <p>{query.trim() ? 'No matching friends.' : listError ? 'Friends list unavailable.' : 'No accepted friends yet.'}</p>}
          </div>
        </div>
        {activeFriend ? (
          <div className="purrlix-chat-conversation">
            <header className="zf-thread-title"><span className={headClass(activeFriend)} aria-hidden="true" />
              <div><strong>{title(activeFriend)}</strong><small>@{activeFriend.handle}</small></div>
            </header>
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
        ) : (
          <div className="zf-chat-empty">
            <div aria-hidden="true" className="zf-empty-icon"><svg viewBox="0 0 24 24"><path d="M4 4h16v12H9l-5 4V4Z" fill="none" stroke="currentColor" strokeWidth="1.6"/><path d="M8 9h8m-8 3h5" stroke="currentColor" strokeWidth="1.6"/></svg></div>
            <strong>{threads.length ? 'Choose a friend to chat' : listError ? 'Friends couldn’t load' : loading ? 'Getting your friends' : 'Your crew starts here'}</strong>
            {!threads.length && !loading && !listError && <><p>@{handle} has no accepted friends. Pending requests are on the Friends website.</p><button className="btn sm secondary" type="button" onClick={onManage}>Open friend requests</button></>}
          </div>
        )}
      </div>
      {error && <p className="zf-error" role="alert">{error}</p>}
    </section>
  )
}
