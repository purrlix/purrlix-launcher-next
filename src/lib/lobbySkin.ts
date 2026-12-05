import { msProfile } from '../ipc/commands'
import { bumpLook, loadWardrobe, textureVersion } from './gameProfile'
import { lookHint } from './lookHint'
import { getAccount, lookOwner } from '../state/accounts'
import { detectSlimFromUrl } from './skinArms'
import { answerOr, type Wait } from './lobbyLook'

/** Скин, плащ и тип рук игрока: то, во что одета фигура на главной до косметики. */
export interface LookSkin {
  skin: string
  slim: boolean
  cape: string | null
}

/**
 * The nick skin is the stand-in for a hung wardrobe, so it must not hang itself: an image load has
 * no limit, and while it waited the home figure had no look at all and the stage stayed empty.
 */
export const SLIM_DETECT_WAIT_MS = 2500

function localSkinKey(id: string): string { return 'purrlix-lobby-skin:' + id }
function modelKey(id: string): string { return 'purrlix-lobby-model:' + id }

export type DefaultLobbyModel = 'steve' | 'alex'
export function localLobbyModel(id: string): DefaultLobbyModel | 'custom' {
  try {
    const name = localStorage.getItem(modelKey(id))
    return name === 'alex' || name === 'custom' ? name : 'steve'
  } catch { return 'steve' }
}
export function selectLobbyModel(id: string, name: DefaultLobbyModel) {
  try {
    localStorage.setItem(modelKey(id), name)
    bumpLook(true)
  } catch {}
}
export function selectedLocalLobbyLook(id: string): LookSkin {
  const model = localLobbyModel(id)
  if (model === 'custom') {
    const skin = localLobbySkin(id)
    if (skin) return skin
  }
  return { skin: model === 'alex' ? '/purrlix-alex.png' : '/purrlix-steve.png', slim: model === 'alex', cape: null }
}

export function saveLobbySkin(id: string, png: string, slim: boolean): void {
  if (!id || png.length > 350_000 || !/^[A-Za-z0-9+/=]+$/.test(png)) return
  try {
    localStorage.setItem(localSkinKey(id), JSON.stringify({ skin: 'data:image/png;base64,' + png, slim }))
    localStorage.setItem(modelKey(id), 'custom')
    bumpLook(true)
  } catch { /* A storage limit does not roll back the game's skin. */ }
}

function localLobbySkin(id: string): LookSkin | null {
  try {
    const v = JSON.parse(localStorage.getItem(localSkinKey(id)) || 'null')
    if (typeof v?.skin !== 'string' || !v.skin.startsWith('data:image/png;base64,')) return null
    return { skin: v.skin, slim: v.slim === true, cape: null }
  } catch { return null }
}


export async function nickLookSkin(nick: string, wait?: Wait): Promise<LookSkin> {
  const account = getAccount()
  if (account?.kind === 'offline' && account.nick === nick) return selectedLocalLobbyLook(account.id)
  const profile = account?.kind === 'microsoft' && account.nick === nick ? await msProfile(account.id).catch(() => null) : null
  const skin = profile?.skin || '/purrlix-steve.png'
  // A skin found by nick carries no arm type, so it is read from the texture
  // exactly as the wardrobe does; otherwise an Alex skin got Steve arms here.
  const slim = await answerOr(
    detectSlimFromUrl(skin).catch(() => false),
    SLIM_DETECT_WAIT_MS,
    () => false,
    wait,
  )
  return { skin, slim, cape: null }
}

export async function loadLookSkin(nick: string, signedIn: boolean): Promise<LookSkin> {
  if (!signedIn) return nickLookSkin(nick)
  // Скин только что применили здесь же (lib/lookHint) — берём ответ применения, гардероб не спрашиваем.
  const applied = lookHint(lookOwner())?.texture
  const active = applied ?? (await loadWardrobe().catch(() => null))?.active
  // Мимо кэша — только после смены скина или плаща: адрес на аккаунте бывает тем же, а смена одних
  // вещей скин не меняет, и картинка берётся из памяти (lib/textureSource).
  const fresh = (u: string) => (textureVersion && !/^(data|blob):/i.test(u) ? u + (u.includes('?') ? '&' : '?') + 'v=' + textureVersion : u)
  const cape = active?.capeUrl ? fresh(active.capeUrl) : null
  if (active?.skinUrl) return { skin: fresh(active.skinUrl), slim: active.model === 'slim', cape }
  return { ...(await nickLookSkin(nick)), cape }
}
