import type { LocalItem } from './purrlixWardrobe'

export const SHARED_SLOTS = ['cape', 'head', 'face', 'body', 'back', 'pet', 'hand', 'aura', 'emote'] as const
export type SharedWardrobeSlot = (typeof SHARED_SLOTS)[number]
export const validCatalogId = (value: unknown): value is string => typeof value === 'string' && /^zero-[a-z0-9-]{1,70}$/.test(value)
const assetBase = 'https://api.zeroclient.bond/v1/cosmetics/assets/'
const previewPattern = /^https:\/\/zeroclient\.bond\/assets\/[a-z0-9][a-z0-9._-]{0,100}\.(?:png|webp|svg)$/
const modelPattern = /^[a-z0-9][a-z0-9-]{0,74}\.glb$/

export interface CatalogCosmetic extends Omit<LocalItem, 'slot'> {
  slot: SharedWardrobeSlot
  preview?: string
  model?: string
  sha256?: string
}
export interface RemoteCosmetic extends CatalogCosmetic {
  slot: 'back'
  model: string
  sha256: string
}
export function isRemoteModel(item: CatalogCosmetic): item is RemoteCosmetic {
  return item.slot === 'back' && !!item.model && !!item.sha256
}

export function resolveZeroCatalog(input: unknown): CatalogCosmetic[] {
  if (!input || typeof input !== 'object') throw new Error('Invalid Zero catalog')
  const envelope = input as Record<string, unknown>
  if (envelope.schemaVersion !== 1 || !Array.isArray(envelope.items) || envelope.items.length > 512)
    throw new Error('Invalid Zero catalog')
  const seen = new Set<string>()
  const result: CatalogCosmetic[] = []
  for (const value of envelope.items) {
    if (!value || typeof value !== 'object') continue
    const row = value as Record<string, unknown>
    if (!validCatalogId(row.id) || seen.has(row.id) || !SHARED_SLOTS.includes(row.slot as SharedWardrobeSlot)) continue
    if (typeof row.name !== 'string' || !row.name.trim() || row.name.length > 80 || /[\u0000-\u001f\u007f]/.test(row.name)) continue
    const description = typeof row.description === 'string' ? row.description.slice(0, 200) : ''
    const preview = typeof row.preview === 'string' && previewPattern.test(row.preview) && !row.preview.endsWith('/.svg')
      ? row.preview : undefined
    const candidate = typeof row.model === 'string' ? (row.model.startsWith(assetBase) ? row.model.slice(assetBase.length) : row.model) : ''
    const model = row.slot === 'back' && modelPattern.test(candidate)
      && typeof row.sha256 === 'string' && /^[a-f0-9]{64}$/.test(row.sha256)
      ? { model: candidate, sha256: row.sha256 } : {}
    seen.add(row.id)
    result.push({id:row.id, name:row.name, slot:row.slot as SharedWardrobeSlot, description, tint:'#88f8d0', preview, ...model})
  }
  return result
}

export interface WardrobeSnapshot {
  schemaVersion: 1
  equipped: Partial<Record<SharedWardrobeSlot, string>>
  revision: number
  generation: number
  handle: string
}
export function resolveWardrobeSnapshot(input: unknown): WardrobeSnapshot {
  if (typeof input !== 'object' || !input) throw new Error('Invalid Zero wardrobe')
  const s = input as Record<string, unknown>
  if (s.schemaVersion !== 1 || typeof s.revision !== 'number' || !Number.isSafeInteger(s.revision) || s.revision < 0
    || typeof s.generation !== 'number' || !Number.isSafeInteger(s.generation) || s.generation < 0
    || typeof s.handle !== 'string' || s.handle.length > 128 || !s.handle.trim()
    || typeof s.equipped !== 'object' || !s.equipped || Array.isArray(s.equipped))
    throw new Error('Invalid Zero wardrobe')
  const equipped: WardrobeSnapshot['equipped'] = {}
  for (const [slot, id] of Object.entries(s.equipped)) {
    if (!SHARED_SLOTS.includes(slot as SharedWardrobeSlot) || !validCatalogId(id)) throw new Error('Invalid Zero wardrobe')
    equipped[slot as SharedWardrobeSlot] = id
  }
  return { schemaVersion: 1, equipped, revision: s.revision, generation: s.generation, handle: s.handle }
}

// Self-contained GLB: no external fetches, including nested extension URLs.
export function verifyZeroGlb(bytes: ArrayBuffer): void {
  if (bytes.byteLength < 28 || bytes.byteLength > 4_194_304) throw new Error('Invalid Zero model size')
  const header = new DataView(bytes)
  const len = header.getUint32(12,true)
  if (header.getUint32(0,true) !== 0x46546c67 || header.getUint32(4,true) !== 2
    || header.getUint32(8,true) !== bytes.byteLength || header.getUint32(16,true) !== 0x4e4f534a
    || len > 262_144 || 20 + len + 8 > bytes.byteLength) throw new Error('Invalid Zero model')
  const meta = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes,20,len)))
  if (meta?.asset?.version !== '2.0'
    || !Array.isArray(meta.buffers) || meta.buffers.length !== 1 || !Array.isArray(meta.meshes)
    || meta.meshes.length > 256 || (meta.images?.length ?? 0) > 8) throw new Error('Unsupported Zero model')
  const scan = (value: unknown, depth: number): void => {
    if (depth > 32) throw new Error('Unsupported Zero model')
    if (!value || typeof value !== 'object') return
    for (const [key, child] of Object.entries(value)) {
      if (/^(uri|url)$/i.test(key)) throw new Error('External model assets are not allowed')
      scan(child, depth + 1)
    }
  }
  scan(meta, 0)
  const bin = 20+len
  if (header.getUint32(bin+4,true) !== 0x004e4942 || bin + 8 + header.getUint32(bin,true) !== bytes.byteLength)
    throw new Error('Invalid Zero model buffer')
}
