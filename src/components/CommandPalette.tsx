import { useEffect, useMemo, useRef, useState } from 'react'
import { backdropClose } from '../lib/dismiss'
import { isPaletteShortcut, rankItems, type PaletteItem, type PaletteKind } from '../lib/palette'
import { realLaunch } from '../lib/launch'
import { openSettings, setScreen, type ScreenId, type SettingsTab } from '../state/ui'
import { useProfiles } from '../state/profiles'
import { useLobby } from '../state/lobbyMode'
import { openBuildSettings } from '../state/instance'
import { openMcNews } from './mcNewsStore'
import { t, useT } from '../i18n'
import '../styles/pixel/cmdk.css'

function screens(): PaletteItem[] {
  const local: Array<[ScreenId, string, string]> = [
    ['play', 'Home', 'lobby main'],
    ['builds', 'My builds', 'library profiles'],
    ['mods', 'Mods', 'addons install'],
    ['myservers', 'Servers', 'multiplayer address IP'],
    ['skins', 'Cosmetics', 'skins wardrobe capes free'],
    ['hud', 'Client', 'import client pack fabric splash cosmetics'],
  ]
  const items: PaletteItem[] = local.map(([id, title, words]) => ({ id: 'screen:' + id, kind: 'screen', title, words, run: () => setScreen(id) }))
  items.push({ id: 'screen:mc-news', kind: 'screen', title: t('Новости Minecraft'), words: t('mojang обновления игры снапшоты'), run: openMcNews })
  return items
}

function settings(): PaletteItem[] {
  const list: Array<[SettingsTab, string, string]> = [
    ['look', t('Вид'), t('тема цвет фон язык анимация')],
    ['sound', t('Звук'), t('музыка микрофон уведомления')],
    ['game', t('Игра'), t('память окно java')],
    ['files', t('Файлы'), t('папка кэш бэкапы')],
    ['privacy', t('Аккаунт'), t('приватность статистика')],
    ['about', t('Лаунчер'), t('версия обновление')],
  ]
  return list.map(([id, title, words]) => ({
    id: 'settings:' + id,
    kind: 'settings',
    title: t('Настройки: {section}', { section: title }),
    words,
    run: () => openSettings(id),
  }))
}

const KIND_LABEL: Record<PaletteKind, () => string> = {
  screen: () => t('Раздел'),
  settings: () => t('Настройки'),
  build: () => t('Сборка'),
  server: () => t('Сервер'),
  friend: () => t('Друг'),
}

export function CommandPalette() {
  const t = useT()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const profiles = useProfiles((s) => s.profiles)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!isPaletteShortcut(e)) return
      e.preventDefault()
      setOpen((v) => !v)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
    if (!open) return
    setQuery('')
    setActive(0)
    requestAnimationFrame(() => input.current?.focus())
  }, [open])

  const items = useMemo<PaletteItem[]>(() => {
    if (!open) return []
    const builds: PaletteItem[] = profiles.flatMap((p) => [
      { id: 'play:' + p.name, kind: 'build', title: t('Играть: {name}', { name: p.name }), words: p.version, run: () => (useLobby.getState().pick({ kind: 'build', name: p.name }), realLaunch(p.name)) },
      { id: 'build:' + p.name, kind: 'build', title: t('Сборка: {name}', { name: p.name }), words: p.version, run: () => openBuildSettings(p.name) },
    ])
    return [...builds, ...screens(), ...settings()]
  }, [open, profiles, t])

  const shown = useMemo(() => rankItems(items, query), [items, query])

  if (!open) return null

  const close = () => setOpen(false)
  const run = (item: PaletteItem | undefined) => {
    if (!item) return
    close()
    item.run()
  }

  return (
    <div className="modal-bg open vis cmdk-bg" style={{ zIndex: 970 }} {...backdropClose(close)}>
      <div className="modal mw-sm cmdk" role="dialog" aria-modal="true" aria-label={t('Быстрый поиск')}>
        <input
          ref={input}
          className="input cmdk-input"
          role="combobox"
          aria-expanded="true"
          aria-controls="cmdkList"
          aria-activedescendant={shown[active] ? 'cmdk-' + active : undefined}
          placeholder="Build, screen or setting"
          spellCheck={false}
          autoComplete="off"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setActive(0)
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault()
              setActive((i) => Math.min(i + 1, Math.max(0, shown.length - 1)))
            } else if (e.key === 'ArrowUp') {
              e.preventDefault()
              setActive((i) => Math.max(0, i - 1))
            } else if (e.key === 'Enter') {
              e.preventDefault()
              run(shown[active])
            } else if (e.key === 'Escape') {
              e.preventDefault()
              e.stopPropagation()
              close()
            }
          }}
        />
        <div className="cmdk-list" id="cmdkList" role="listbox">
          {shown.length ? (
            shown.map((item, i) => (
              <button
                key={item.id}
                id={'cmdk-' + i}
                role="option"
                aria-selected={i === active}
                className={'cmdk-row' + (i === active ? ' on' : '')}
                onMouseMove={() => setActive(i)}
                onClick={() => run(item)}
              >
                <span className="cmdk-title">{item.title}</span>
                <span className="cmdk-kind">{KIND_LABEL[item.kind]()}</span>
              </button>
            ))
          ) : (
            <div className="cmdk-empty">{t('Ничего не нашлось')}</div>
          )}
        </div>
      </div>
    </div>
  )
}
