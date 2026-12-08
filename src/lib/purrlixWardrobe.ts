export const LOCAL_WARDROBE_CHANGED = 'purrlix-local-wardrobe-changed'
export const PURRLIX_CAPE_URL = '/capes/purrlix-pink.png'
export const PURRLIX_CAPE_ID = 'purrlix-pink'
export const PURRLIX_CROWN_ID = 'purrlix-crown'
export const PURRLIX_BACKPACK_ID = 'purrlix-pack'
export const PURRLIX_PRISM_ID = 'purrlix-prism'
export const PURRLIX_EMBER_ID = 'purrlix-ember'
export const PURRLIX_MOTH_ID = 'purrlix-moon-moth'
export const PURRLIX_PINIONS_ID = 'purrlix-jade-pinions'
export const PURRLIX_LANTERN_ID = 'purrlix-lantern-pin'
export const PURRLIX_FOX_ID = 'purrlix-sunfox'
export const PURRLIX_COMET_ID = 'purrlix-comet-pack'
export const ZERO_ANGEL_ID = 'zero-angel-wings'
export const ZERO_ROBO_ID = 'zero-robo-wings'
export const HOME_FEATURED_COSMETICS = [PURRLIX_CROWN_ID, ZERO_ANGEL_ID, ZERO_ROBO_ID, PURRLIX_FOX_ID] as const

// A one-time, non-equipping preview request from a featured Home tile.
type WardrobeSelection = { slot: WardrobeSlot | 'skin'; itemId?: string }
let pendingWardrobeSelection: WardrobeSelection | undefined
export function requestWardrobeSlot(slot: WardrobeSlot, itemId?: string) {
  pendingWardrobeSelection = { slot, itemId }
}
export function requestWardrobeSkins() {
  pendingWardrobeSelection = { slot: 'skin' }
}
export function takeWardrobeSelection(): WardrobeSelection | undefined {
  const selection = pendingWardrobeSelection
  pendingWardrobeSelection = undefined
  return selection
}
export function takeWardrobeSlot(): WardrobeSlot | undefined {
  const slot = takeWardrobeSelection()?.slot
  return slot === 'skin' ? undefined : slot
}

export type WardrobeSlot = 'cape' | 'head' | 'body' | 'back' | 'pet' | 'emote'
export interface LocalItem {
  id: string
  slot: WardrobeSlot
  name: string
  description: string
  tint: string
}

export const LOCAL_WARDROBE: readonly LocalItem[] = [
  { id: ZERO_ANGEL_ID, slot: 'back', name: 'Angel Wings', description: 'Sculpted ivory feathers with a gentle flap.', tint: '#dbe8f5' },
  { id: ZERO_ROBO_ID, slot: 'back', name: 'Robo Wings', description: 'Angular, layered metal fins with teal panels.', tint: '#5bdacb' },
  { id: PURRLIX_CAPE_ID, slot: 'cape', name: 'Rose Pixel Cape', description: 'A pink pixel-art cape.', tint: '#f88fda' },
  { id: PURRLIX_CROWN_ID, slot: 'head', name: 'Amethyst Crown', description: 'A silver circlet with floating, slowly orbiting amethyst gems.', tint: '#c58bff' },
  { id: 'purrlix-badge', slot: 'body', name: 'Star Badge', description: 'A bright pixel badge for your chest.', tint: '#ffd37b' },
  { id: PURRLIX_PRISM_ID, slot: 'body', name: 'Prism Pin', description: 'A mint crystal pin with a silver pixel frame.', tint: '#8ef6d4' },
  { id: PURRLIX_BACKPACK_ID, slot: 'back', name: 'Pixel Pack', description: 'A two-tone explorer backpack.', tint: '#63d9d7' },
  { id: 'purrlix-orbit', slot: 'pet', name: 'Orbit Buddy', description: 'A tiny hovering cube with a star antenna.', tint: '#93e7f3' },
  { id: PURRLIX_EMBER_ID, slot: 'pet', name: 'Ember Buddy', description: 'A small flame sprite with copper wings.', tint: '#ffa868' },
  { id: PURRLIX_PINIONS_ID, slot: 'back', name: 'Jade Pinions', description: 'Wide, tapered jade feathers with separate shoulder and wingtip motion.', tint: '#6de8bd' },
  { id: PURRLIX_MOTH_ID, slot: 'pet', name: 'Moon Moth', description: 'A moonlit moth with ivory wings and violet markings.', tint: '#e7d5ff' },
  { id: PURRLIX_LANTERN_ID, slot: 'body', name: 'Lantern Pin', description: 'A small brass lantern with a softly pulsing amber core.', tint: '#ffc779' },
  { id: PURRLIX_FOX_ID, slot: 'pet', name: 'Sunfox', description: 'A bright copper fox with a white-tipped swaying tail.', tint: '#ffc981' },
  { id: PURRLIX_COMET_ID, slot: 'back', name: 'Comet Pack', description: 'A rounded starship pack with twin blue boosters.', tint: '#a4caff' },
  { id: 'purrlix-salute', slot: 'emote', name: 'Star Salute', description: 'Wave to the wardrobe camera.', tint: '#f9b4e3' },
]

export type LocalLook = Partial<Record<WardrobeSlot, string>>
const key = (accountId: string) => 'purrlix-local-wardrobe:' + (accountId || 'guest')
type ReadStore = Pick<Storage, 'getItem'>
type WriteStore = Pick<Storage, 'setItem'> & Partial<ReadStore>
export type LaunchCape = 'PURRLIX_PINK' | 'OFF'

export function localCapeFile(value: unknown): string | undefined {
  if (typeof value !== 'string' || !/^local-cape:[\p{L}\p{N}_-]{1,64}\.png$/u.test(value)) return undefined
  return value.slice('local-cape:'.length)
}

export function capeIdOf(value: unknown): string | undefined {
  if (value === PURRLIX_CAPE_ID || value === 'millida' || value === 'design:millida' || value === '/capes/millida.png') return PURRLIX_CAPE_ID
  return localCapeFile(value) && typeof value === 'string' ? value : undefined
}

export function parseLocalLook(raw: unknown): LocalLook {
  if (!raw || typeof raw !== 'object') return {}
  const input = raw as Record<string, unknown>
  const out: LocalLook = {}
  const custom = localCapeFile(input.cape)
  if (custom) out.cape = "local-cape:" + custom
  for (const item of LOCAL_WARDROBE) {
    const rawValue = input[item.slot]
    const value = item.slot === 'cape' ? capeIdOf(rawValue) : rawValue
    if (value === item.id) out[item.slot] = item.id
  }
  return out
}

export function readLocalLook(accountId: string, store?: ReadStore): LocalLook {
  try { return parseLocalLook(JSON.parse((store ?? localStorage).getItem(key(accountId)) ?? '{}')) }
  catch { return {} }
}

function rawSlot(raw: string | null | undefined, slot: WardrobeSlot): unknown {
  try { return JSON.parse(raw ?? '{}')?.[slot] }
  catch { return undefined }
}

export function launchCapePreference(accountId: string, store?: ReadStore): LaunchCape | undefined {
  try {
    const cape = rawSlot((store ?? localStorage).getItem(key(accountId)), 'cape')
    if (capeIdOf(cape) === PURRLIX_CAPE_ID) return 'PURRLIX_PINK'
    if (cape === 'off') return 'OFF'
  } catch {}
  return undefined
}

function launchEquipmentPreference(accountId: string, slot: 'head' | 'back', item: string, store?: ReadStore): boolean | undefined {
  try {
    const current = rawSlot((store ?? localStorage).getItem(key(accountId)), slot)
    if (current === item) return true
    if (current === 'off') return false
  } catch {}
  return undefined
}

export const launchCrownPreference = (accountId: string, store?: ReadStore) =>
  launchEquipmentPreference(accountId, 'head', PURRLIX_CROWN_ID, store)

export const launchBackpackPreference = (accountId: string, store?: ReadStore) =>
  launchEquipmentPreference(accountId, 'back', PURRLIX_BACKPACK_ID, store)

export function writeLocalLook(accountId: string, look: LocalLook, store?: WriteStore): boolean {
  try {
    const target = store ?? localStorage
    const storageKey = key(accountId)
    const old = target.getItem?.(storageKey)
    const oldCape = rawSlot(old, 'cape')
    const oldHead = rawSlot(old, 'head')
    const oldBack = rawSlot(old, 'back')
    const next = parseLocalLook(look)
    // Preserve explicit unenquip choices, but leave untouched in-game options alone.
    if (!next.cape && (oldCape === 'off' || capeIdOf(oldCape) === PURRLIX_CAPE_ID)) next.cape = 'off'
    if (!next.head && (oldHead === 'off' || oldHead === PURRLIX_CROWN_ID)) next.head = 'off'
    if (!next.back && (oldBack === 'off' || oldBack === PURRLIX_BACKPACK_ID)) next.back = 'off'
    target.setItem(storageKey, JSON.stringify(next))
    if (!store && typeof window !== 'undefined') window.dispatchEvent(new Event(LOCAL_WARDROBE_CHANGED))
    return true
  } catch { return false }
}

export function toggleLocalItem(look: LocalLook, item: LocalItem): LocalLook {
  const next = { ...look }
  if (look[item.slot] === item.id) delete next[item.slot]
  else next[item.slot] = item.id
  return next
}
