import { zeroCosmeticsModel } from '../ipc/commands'
import { verifyZeroGlb, type RemoteCosmetic } from './zeroCatalog'
import { BoxGeometry, ExtrudeGeometry, Group, Material, Mesh, MeshLambertMaterial, MeshStandardMaterial, Shape, Texture } from 'three'
import type { CosmeticAnchorName, SkinViewEngine } from '../vendor/mine3d'
import { listTextures } from '../ipc/commands'
import { PURRLIX_CAPE_URL, localCapeFile, PURRLIX_FOX_ID, PURRLIX_COMET_ID, PURRLIX_MOTH_ID, PURRLIX_PINIONS_ID, PURRLIX_LANTERN_ID, PURRLIX_EMBER_ID, PURRLIX_PRISM_ID, ZERO_ANGEL_ID, ZERO_ROBO_ID, type LocalLook, type WardrobeSlot } from './purrlixWardrobe'

export function localCosmeticPieces(worn: LocalLook) {
  const items: Array<{ group: Group; anchor: CosmeticAnchorName; animate?: (dt: number) => void }> = []
  const materials: Array<{ dispose(): void }> = []
  const group = (slot: Exclude<WardrobeSlot, 'cape' | 'emote'>, anchor: CosmeticAnchorName) => {
    const result = new Group()
    result.name = 'purrlix-local-' + slot
    result.userData.wardrobeItem = worn[slot]
    items.push({ group: result, anchor })
    return result
  }
  const cube = (g: Group, w: number, h: number, d: number, x: number, y: number, z: number, color: number) => {
    const material = new MeshLambertMaterial({ color })
    materials.push(material)
    const m = new Mesh(new BoxGeometry(w, h, d), material)
    m.position.set(x, y, z)
    g.add(m)
    return m
  }
  if (worn.head) {
    const g = group('head', 'head')
    cube(g, 8.9, .8, 8.9, 0, 8.45, 0, 0x414063)
    cube(g, 9.1, .42, 9.1, 0, 8.93, 0, 0xa7b0d9)
    for (const x of [-3.3, -1.7, 0, 1.7, 3.3]) {
      const height = 1.28 + (1 - Math.abs(x) / 4) * 1.4
      cube(g, .73, height, .82, x, 9.0 + height / 2, 4.08, 0xbcc7e7)
      cube(g, .48, .48, .28, x, 9.25, 4.56, 0x7b49ae)
    }
    const central = cube(g, 1.34, 1.34, .67, 0, 10.38, 4.63, 0xd989ff)
    central.rotation.z = Math.PI / 4
    const orbit = new Group(); g.add(orbit)
    const gems = [0, 1, 2].map((i) => cube(orbit,.88,.88,.88,0,0,0,[0xc186ff,0xddd9ff,0x966bda][i]))
    let t = 0
    const animate = (dt: number) => {
      t += Math.min(.05, Math.max(0, dt))
      for (const [i, gem] of gems.entries()) {
        const a = t * 1.65 + i * 2 * Math.PI / 3
        gem.position.set(5.45 * Math.cos(a), 10.55 + .48 * Math.sin(a * 2), 5.45 * Math.sin(a))
        gem.rotation.set(.34, a * 1.8, .47)
      }
    }
    animate(0)
    items[items.length - 1].animate = animate
  }
  if (worn.body) {
    const g = group('body', 'body')
    if (worn.body === PURRLIX_LANTERN_ID) {
      cube(g, 2.2, 2.4, .7, 1.45, 2.65, 2.5, 0x654333)
      cube(g, 2.47, .4, .8, 1.45, 3.85, 2.5, 0xdbae70)
      cube(g, 2.47, .4, .8, 1.45, 1.45, 2.5, 0xdbae70)
      const ember = cube(g, 1.25, 1.45, .38, 1.45, 2.64, 2.98, 0xffb75c)
      let t=0
      items[items.length - 1].animate=(dt) => {t+=Math.min(.05, dt); ember.scale.setScalar(1 + .12 * Math.sin(5*t))}
    } else if (worn.body === PURRLIX_PRISM_ID) {
      cube(g, 2.5, 2.5, .6, 1.4, 2.52, 2.42, 0x395879).rotation.z = Math.PI / 4
      cube(g, 2.05, 2.05, .6, 1.4, 2.52, 2.63, 0x96e9e8).rotation.z = Math.PI / 4
      cube(g, 1.4, 1.4, .35, 1.4, 2.52, 2.99, 0x48d2ac).rotation.z = Math.PI / 4
      cube(g, .55, .55, .12, 1.12, 2.8, 3.2, 0xc7fff1).rotation.z = Math.PI / 4
    } else {
      cube(g, 2.6, 2.6, .5, 1.45, 2.5, 2.4, 0x3e2853)
      cube(g, .9, 3.3, .55, 1.45, 2.5, 2.78, 0xffbf5c)
      cube(g, 3.3, .9, .55, 1.45, 2.5, 2.78, 0xffcf7c)
    }
  }
  if (worn.back === PURRLIX_PINIONS_ID) {
    const g = group('back', 'body')
    // The mirrored shoulder and outer joint have independent motion. Three
    // feather rows build a silhouette with tapered tips instead of cuboids.
    const feather = (parent: Group, length: number, half: number, x: number, y: number, z: number, tilt: number, color: number) => {
      const shape = new Shape()
      shape.moveTo(0, .4)
      shape.bezierCurveTo(half * .86, -length * .05, half * 1.11, -length * .49, half * .48, -length * .77)
      shape.quadraticCurveTo(half * .19, -length * .95, -.18, -length)
      shape.bezierCurveTo(-half * .73, -length * .79, -half * 1.03, -length * .48, -half * .79, -length * .18)
      shape.quadraticCurveTo(-half * .53, -.28, 0, .4)
      const material = new MeshLambertMaterial({ color })
      materials.push(material)
      const mesh = new Mesh(new ExtrudeGeometry(shape, {
        depth: .19, bevelEnabled: true, bevelSize: .09, bevelThickness: .07,
        bevelSegments: 1, curveSegments: 5, steps: 1,
      }), material)
      mesh.position.set(x, y, z)
      mesh.rotation.z = tilt
      parent.add(mesh)
    }
    const wings = [-1, 1].map((side) => {
      const root = new Group()
      g.add(root)
      root.position.set(side * 1.85, 4.0, worn.cape ? -4.6 : -3.65)
      const shoulder = new Group()
      shoulder.scale.x = side
      root.add(shoulder)
      const wrist = new Group()
      shoulder.add(wrist)
      wrist.position.set(7.9, 3.15, -.35)
      // Long outer flight feathers flow back rather than sitting parallel.
      for (let i = 0; i < 7; i++) {
        feather(wrist, 11.7 - i * .68, 1.14, .4 + i * .46, .7 - i * .46, -.2 - i * .10,
          1.92 - i * .165, [0xe8fff3,0xd3f6e8,0xb9eadb,0x9fddcd,0x81cdbd,0x68bcae,0x52a795][i])
      }
      for (let i = 0; i < 7; i++) {
        feather(shoulder, 7.4 - i * .47, .91, 7.75 - i * .90, 3.75 - i * .41, .08 + i * .11,
          1.08 - i * .11, [0xa5efd8,0xa0e4d2,0x89dbbf,0x71cbad,0x5ab99d,0x4aa188,0x3d8a78][i])
      }
      for (let i = 0; i < 6; i++) {
        feather(shoulder, 4.9 - i * .41, .74, 7.6 - i * 1.08, 3.84 - i * .39, .82 + i * .04,
          1.47 - i * .084, [0xe0fff7,0xc8f7ec,0xa7ebdc,0x87d9c7,0x73c0b9,0x66aaa6][i])
      }
      for (let i = 0; i < 4; i++) {
        feather(wrist, 5.75 - i * .41, .74, .3 + .57 * i, .95 - i * .56, .57 + i * .08,
          1.78 - i * .17, [0xeefff9,0xd9f9ee,0xbef0df,0x95e0cf][i])
      }
      return { root, wrist, side }
    })
    let t = 0
    const animate = (dt: number) => {
      t += Math.min(.05, Math.max(0, dt))
      const beat = t * 3.8
      for (const { root, wrist, side } of wings) {
        root.rotation.y = -side * (.13 + .24 * Math.sin(beat))
        root.rotation.z = side * (.10 + .11 * Math.cos(beat))
        wrist.rotation.y = -.28 - .28 * Math.sin(beat - .72)
        wrist.rotation.z = .06 + .13 * Math.cos(beat - .72)
      }
    }
    animate(0)
    items[items.length - 1].animate = animate
  } else if (worn.back === PURRLIX_COMET_ID) {
    const g=group('back','body')
    const z=worn.cape ? -6.2 : -4.7
    cube(g,5.1,7.3,2.9,0,.35,z,0x7779b8)
    cube(g,3.3,1.75,2.1,0,4.05,z,0xa9bfff)
    cube(g,2.5,2.4,.65,0,1.1,z-1.65,0x34547a)
    cube(g,1.25,1.15,.25,0,1.38,z-2.05,0xbaf3ff)
    const jets=[-1,1].map((x)=>{
      cube(g,1.55,5.5,2,x*2.95,-.4,z,0xc0c7e2)
      cube(g,1.65,.8,2.05,x*2.95,-3.0,z,0x484875)
      return cube(g,.9,1.4,.95,x*2.95,-3.85,z,0x71c9fb)
    })
    let t=0
    items[items.length - 1].animate=(dt)=>{t+=Math.min(.05,dt);jets.forEach((jet,i)=>{jet.scale.y=.86+.37*Math.sin(t*13+i)})}
  } else if (worn.back && worn.back !== ZERO_ANGEL_ID && worn.back !== ZERO_ROBO_ID) {
    const g = group('back', 'body')
    // Offset clears the vanilla cape layer when both previews are equipped.
    const z = worn.cape ? -5.1 : -4
    cube(g, 7, 9, 3.6, 0, 0, z, 0x2b899b)
    cube(g, 7.5, 2.3, 4, 0, 3.35, z, 0x5ad3d5)
    cube(g, 5.6, 3, 1.3, 0, -.9, z - 2.18, 0x374477)
    cube(g, 1.8, .7, .35, 0, -.9, z - 2.9, 0xffd882)
    for (const x of [-2.5, 2.5]) cube(g, .8, 8.5, .7, x, 0, 2.15, 0x55adb3)
  }
  if (worn.pet) {
    const g = group('pet', 'root')
    g.position.set(12, 2, 1.6)
    if (worn.pet === PURRLIX_FOX_ID) {
      cube(g,3.55,2.65,4.7,0,0,-.75,0xc1693a)
      cube(g,3.6,2.45,2.9,0,1.48,2.2,0xf3a45f)
      cube(g,2.05,1.08,1.25,0,.89,4.06,0xffe7ce)
      cube(g,.53,.45,.36,0,1.24,4.84,0x31233c)
      for(const side of [-1,1]){
        cube(g,.78,1.24,.94,1.21*side,2.97,2.1,0xb65d41)
        cube(g,.30,.42,.14,.83*side,1.78,3.75,0x3d2544)
        for(const z of [-1.97,.85]) cube(g,.7,1.38,.7,1.19*side,-1.62,z,0x814c43)
      }
      const tail=new Group();g.add(tail);tail.position.set(0,-.32,-2.9)
      cube(tail,1.6,1.75,2.8,0,.64,-1.05,0xd2784d).rotation.x=.32
      cube(tail,1.45,1.44,1.55,0,1.14,-2.66,0xffdfc3).rotation.x=.35
      let t=0
      items[items.length - 1].animate=(dt)=>{t+=Math.min(.05,dt);tail.rotation.y=.27*Math.sin(t*3.8);g.position.y=2+.25*Math.sin(t*2.4)}
    } else if (worn.pet === PURRLIX_MOTH_ID) {
      cube(g,1.3,1.45,2.75,0,.42,0,0x6a568c)
      cube(g,1.6,1.3,1.35,0,.56,1.35,0xd2c6e2)
      const wings=[-1,1].map((side)=>{
        const wing=new Group(); g.add(wing); wing.position.set(.5*side,.7,0)
        cube(wing,2.8,.38,2.38,1.5*side,0,.65,0xe3d4f5)
        cube(wing,2.05,.34,1.95,2.7*side,.01,-.18,0xb696df)
        cube(wing,1.7,.35,1.32,1.33*side,-.01,-1.45,0xd6bdf0)
        cube(wing,.52,.30,.52,2.55*side,.15,-.06,0x705593)
        cube(g,.18,.18,1.1,.45*side,1.09,1.99,0xf2d8f4).rotation.y=side*.30
        return wing
      })
      let t=0
      const animate=(dt:number) => {
        t+=Math.min(.05,dt)
        g.position.y=2+.6*Math.sin(t*2.1)
        for(const [i,w] of wings.entries()) w.rotation.z=(i ? 1 : -1)*(.25+.60*Math.sin(t*9))
      }
      animate(0)
      items[items.length - 1].animate=animate
    } else if (worn.pet === PURRLIX_EMBER_ID) {
      cube(g, 3.4, 3.2, 3.2, 0, 0, 0, 0xcd5c44)
      cube(g, 2.65, 2.3, .45, 0, .08, 1.55, 0x843b47)
      cube(g, 2.2, 1.2, 2.4, 0, 1.9, .15, 0xffac56)
      cube(g, 1.15, 1.55, 1.5, -.38, 3.05, .05, 0xffdc76)
      cube(g, .65, .8, .9, -.58, 4.1, .05, 0xffefa2)
      for (const side of [-1, 1]) {
        cube(g, .55, .65, .2, side * .64, .25, 1.86, 0xfff0bc)
        cube(g, 1.42, 1.15, 1.25, side * 2.08, .1, -.15, 0xf48b53).rotation.z = side * -0.4
      }
    } else {
      cube(g, 4.5, 4.2, 3.6, 0, 0, 0, 0x58b9ce)
      cube(g, 3.4, 2.4, .3, 0, 0, 1.9, 0x34325f)
      for (const x of [-.9, .9]) cube(g, .5, .75, .25, x, .15, 2.12, 0xc1fcf3)
      cube(g, .5, 1.5, .5, 0, 2.55, 0, 0x9366c7)
      cube(g, 1.2, .9, .9, 0, 3.45, 0, 0xffd584)
    }
  }
  return { items, materials }
}

function disposeWing(group: Group, disposeGeometry: boolean) {
  const materials = new Set<Material>()
  const textures = new Set<Texture>()
  group.traverse((child) => {
    if (!(child instanceof Mesh)) return
    if (disposeGeometry) child.geometry.dispose()
    for (const m of Array.isArray(child.material) ? child.material : [child.material]) {
      materials.add(m)
      if (m instanceof MeshStandardMaterial) {
        for (const texture of [m.map, m.emissiveMap, m.normalMap, m.roughnessMap, m.metalnessMap]) {
          if (texture) textures.add(texture)
        }
      }
    }
  })
  for (const material of materials) material.dispose()
  for (const texture of textures) {
    texture.dispose()
    if (typeof ImageBitmap !== 'undefined' && texture.image instanceof ImageBitmap) texture.image.close()
  }
}

// The scene owns attached geometry; a late, uncancelled load owns its own cleanup.
export function mountLocalCosmetics(
  view: SkinViewEngine, worn: LocalLook, onWing?: (value: 'loading' | 'ready' | 'failed' | 'none') => void,
  remote?: RemoteCosmetic | null,
  includeBuiltIn = false,
): () => void {
  const { items, materials } = localCosmeticPieces(includeBuiltIn || remote === undefined ? worn : {})
  const bundled = includeBuiltIn && !remote
    ? worn.back === ZERO_ANGEL_ID ? '/zero/wardrobe/angel-wings.glb'
      : worn.back === ZERO_ROBO_ID ? '/zero/wardrobe/robo-wings.glb' : null
    : null
  const reduce = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches
  for (const { group, anchor, animate } of items) view.attachCosmetic(anchor, group, reduce ? undefined : animate)
  let live = true
  let imported: Group | undefined
  onWing?.(remote || bundled ? 'loading' : 'none')
  if (remote || bundled) void import('three/addons/loaders/GLTFLoader.js').then(async ({ GLTFLoader }) => {
    if (!live) return
    const loader = new GLTFLoader()
    const { scene } = remote ? await (async () => {
      const bytes = await zeroCosmeticsModel(remote.model, remote.sha256)
      verifyZeroGlb(bytes)
      return loader.parseAsync(bytes, '')
    })() : await loader.loadAsync(bundled!)

    if (!live) { disposeWing(scene, true); return }
    if (worn.back === ZERO_ROBO_ID) scene.traverse((child) => {
      if (!(child instanceof Mesh)) return
      for (const mat of Array.isArray(child.material) ? child.material : [child.material]) {
        if (!(mat instanceof MeshStandardMaterial)) continue
        mat.metalness = .12
        mat.emissive.copy(mat.color)
        mat.emissiveMap = mat.map
        mat.emissiveIntensity = .12
      }
    })
    const root = new Group()
    root.name = worn.back!
    // The feathers' inner roots are inset ~4.4 units into their exported
    // mesh; Robo's mounting plate is already at z=0. Align those actual
    // attachment points to the torso's rear skin layer, not the furthest tip.
    const feathered = worn.back === ZERO_ANGEL_ID
    root.position.set(0, 2.1, (feathered ? 1.85 : -2.28) - (worn.cape ? .62 : 0))
    root.add(scene)
    const hinges: Array<{ pivot: Group; side: number }> = []
    if (feathered) for (const [name, side] of [['wing-left', -1], ['wing-right', 1]] as const) {
      const wing = scene.getObjectByName(name)
      if (!wing) continue
      const pivot = new Group()
      pivot.position.x = side * 2.6
      scene.add(pivot)
      pivot.attach(wing)
      // Keep outboard feathers swept behind the shoulders even without motion.
      pivot.rotation.y = side * .21
      hinges.push({ pivot, side })
    }
    let clock = 0
    imported = root
    view.attachCosmetic('body', root, reduce || !hinges.length ? undefined : (dt) => {
      clock += Math.max(0, Math.min(.05, dt))
      for (const { pivot, side } of hinges) {
        pivot.rotation.y = side * (.21 + .10 * Math.sin(clock * 3.9))
        pivot.rotation.z = side * (.025 + .045 * Math.cos(clock * 3.9))
      }
    })
    onWing?.('ready')
  }).catch(() => { if (live) onWing?.('failed') })
  return () => {
    live = false
    view.clearCosmetics()
    if (imported) disposeWing(imported, false)
    for (const material of materials) material.dispose()
  }
}

/** Read the small PNG header before asking the browser to allocate the image. */
export function validLocalCapePng(data: string): boolean {
  if (!/^data:image\/png;base64,iVBORw0KGgo/i.test(data) || data.length > 1_800_000) return false
  try {
    const header = atob(data.slice(data.indexOf(',') + 1).slice(0, 32))
    if (header.slice(12, 16) !== 'IHDR') return false
    const u32 = (i: number) => (header.charCodeAt(i) * 0x1000000 + header.charCodeAt(i + 1) * 0x10000 +
      header.charCodeAt(i + 2) * 0x100 + header.charCodeAt(i + 3))
    const w = u32(16), h = u32(20)
    return w > 0 && w <= 1024 && h > 0 && h <= 512 &&
      ((w % 64 === 0 && h === w / 2) || (w % 22 === 0 && w * 17 === h * 22)
        || (w % 46 === 0 && w * 11 === h * 23))
  } catch { return false }
}

export async function loadWardrobeCape(id: string): Promise<HTMLImageElement> {
  const file = localCapeFile(id)
  if (!file) return loadPurrlixPinkCape()
  const found = (await listTextures('capes')).find((entry) => entry.file === file)
  if (!found || !validLocalCapePng(found.data)) throw new Error('That cape is no longer available on this device.')
  const image = new Image()
  image.src = found.data
  await image.decode()
  return image
}

let pinkCape: Promise<HTMLImageElement> | undefined

/** Decode before attaching so a removed cape cannot reappear after a late image load. */
export function loadPurrlixPinkCape(): Promise<HTMLImageElement> {
  if (pinkCape) return pinkCape
  const image = new Image()
  image.src = PURRLIX_CAPE_URL
  pinkCape = image.decode().then(() => image).catch((error) => {
    pinkCape = undefined
    throw error
  })
  return pinkCape
}
