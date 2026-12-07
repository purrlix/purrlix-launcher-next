// Original voxel terrain for the Home lobby. Instanced meshes keep it at two draw calls.
import {
  BoxGeometry, Color, Float32BufferAttribute, Fog, InstancedMesh, MeshBasicMaterial, Object3D,
  OrthographicCamera, Scene, WebGLRenderer,
} from 'three'

type Block = readonly [x: number, y: number, z: number, w: number, h: number, d: number, color: string]

const terrain: Block[] = []
const lights: Block[] = []
const put = (x: number, y: number, z: number, w: number, h: number, d: number, color: string) =>
  terrain.push([x, y, z, w, h, d, color])
const glow = (x: number, y: number, z: number, w: number, h: number, d: number, color: string) =>
  lights.push([x, y, z, w, h, d, color])

function island(x: number, y: number, z: number, scale: number, seed: number) {
  const b = (dx: number, dy: number, dz: number, w: number, h: number, d: number, color: string) =>
    put(x + dx * scale, y + dy * scale, z + dz * scale, w * scale, h * scale, d * scale, color)
  for (let ix = -3; ix <= 3; ix++) {
    for (let iz = -2; iz <= 2; iz++) {
      if (Math.abs(ix) + Math.abs(iz) > 4 || (ix * 3 + iz * 7 + seed) % 11 === 0) continue
      const n = Math.abs(ix * 17 + iz * 29 + seed * 13) % 15
      const h = Math.max(0.7, 3.4 - .5 * (Math.abs(ix) + Math.abs(iz)) + n / 10)
      const top = (n % 4) * .22
      b(ix, top - h * .5, iz, 1, h, 1, ['#23425d', '#31546e', '#274960'][n % 3])
      b(ix, top + .08, iz, 1, .16, 1, ['#638e9f', '#8eb3bd', '#a3c4ca'][n % 3])
      if (n === 6 || n === 9) {
        b(ix, top + .45, iz, .21, .76, .21, '#405b63')
        for (let tip = 0; tip < 3; tip++) {
          const size = .83 - tip * .22
          b(ix, top + .62 + tip * .27, iz, size, .29, size, tip % 2 ? '#bbe0d9' : '#375f68')
        }
      }
    }
  }
}

// Snowy shelves at different Z depths, with a neutral landing pad under the player.
island(-15, -1.7, -9, 1.38, 3)
island(17.5, -.8, -14, 1.43, 2)
island(-9.5, 4.4, -26, 1.15, 11)
island(9.5, 3.4, -26, 1.30, 8)
island(-25, 2.1, -36, 1.6, 4)
island(33, 1.9, -36, 1.9, 12)
island(0, -6.5, 3, 1.58, 1)
const deck = ([x,y,z,w,h,d,color]: Block) => put(x,y+1.8,z,w,h,d,color)
const light = ([x,y,z,w,h,d,color]: Block) => glow(x,y+1.8,z,w,h,d,color)

deck([0, -6.91, 2, 10.8, 1.3, 6.3, '#183447'])
deck([0, -6.22, 2, 10.46, .25, 6.05, '#4a7683'])
deck([0, -6.01, 2, 8.35, .18, 4.18, '#658f98'])
deck([0, -5.88, 2, 7.85, .11, 3.72, '#456a7b'])
for (const side of [-1, 1]) {
  for (const end of [-1, 1]) {
    deck([side * 4.6, -5.75, 2 + end * 2.44, .22, 1.1, .23, '#193b50'])
    light([side * 4.6, -5.18, 2 + end * 2.44, .28, .16, .3, '#a2ffdc'])
  }
  light([0, -5.81, 2 + side * 1.63, 4.4, .013, .067, '#abffe4'])
  light([side * 3.45, -5.81, 2, .062, .013, 3.18, '#abffe4'])
  for (let mark = 0; mark < 9; mark++) {
    light([side * 4.77, -6.05, -.3 + mark * .57, .20, .045, .23, '#88d8ca'])
  }
}
light([0, -5.815, 2, 1.94, .01, .07, '#bdedec'])
light([0, -5.815, 2, .07, .01, 1.35, '#bdedec'])

export function mountOutpost(canvas: HTMLCanvasElement, onLost: () => void) {
  const renderer = new WebGLRenderer({
    canvas, alpha: true, antialias: false, powerPreference: 'low-power',
    failIfMajorPerformanceCaveat: true,
  })
  renderer.setClearColor(0x000000, 0)
  const scene = new Scene()
  scene.fog = new Fog('#274960', 32, 90)
  const camera = new OrthographicCamera(-24, 24, 14, -14, .1, 120)
  const dummy = new Object3D()
  const color = new Color()
  const geometry = new BoxGeometry()
  const normal = geometry.getAttribute('normal')
  const vertexShading = new Float32Array(normal.count * 3)
  for (let i = 0; i < normal.count; i++) {
    const value = normal.getY(i) > .5 ? 1 : normal.getX(i) > .5 ? .77 : normal.getZ(i) > .5 ? .63 : .53
    vertexShading.set([value, value, value], i * 3)
  }
  geometry.setAttribute('color', new Float32BufferAttribute(vertexShading, 3))
  const mat = new MeshBasicMaterial({ vertexColors: true })
  const emissive = new MeshBasicMaterial({ fog: true })
  function add(blocks: Block[], material: MeshBasicMaterial) {
    const mesh = new InstancedMesh(geometry, material, blocks.length)
    blocks.forEach(([x, y, z, w, h, d, tint], i) => {
      dummy.position.set(x, y, z)
      dummy.scale.set(w, h, d)
      dummy.updateMatrix()
      mesh.setMatrixAt(i, dummy.matrix)
      mesh.setColorAt(i, color.set(tint))
    })
    scene.add(mesh)
    return mesh
  }
  const voxels = add(terrain, mat)
  const lamps = add(lights, emissive)
  function draw(x: number, y: number) {
    // Different depth planes separate naturally as the actual 3D camera orbits.
    camera.position.set(x * 6.2, 11.2 + y * 2.8, 26)
    camera.lookAt(x * .45, -.65 + y * .45, -8)
    renderer.render(scene, camera)
  }

  const lost = (e: Event) => {
    e.preventDefault()
    onLost()
  }
  canvas.addEventListener('webglcontextlost', lost)
  return {
    resize(width: number, height: number) {
      const zoom = Math.max(12.4, Math.min(19.6, 20 / Math.max(width / height, .75)))
      camera.left = -zoom * width / height
      camera.right = -camera.left
      camera.top = zoom
      camera.bottom = -zoom
      camera.updateProjectionMatrix()
      const density = Math.min(window.devicePixelRatio || 1, .85, 1360 / width, 720 / height)
      renderer.setPixelRatio(density)
      renderer.setSize(width, height, false)
    },
    draw,
    dispose() {
      canvas.removeEventListener('webglcontextlost', lost)
      voxels.dispose()
      lamps.dispose()
      geometry.dispose()
      mat.dispose()
      emissive.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
    },
  }
}
