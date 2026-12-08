// Minimal studio plinth. The avatar and its materials belong to LobbyFigure.
import { AmbientLight, CylinderGeometry, DirectionalLight, Mesh, MeshStandardMaterial,
  OrthographicCamera, Scene, WebGLRenderer } from 'three'

export function mountOutpost(canvas: HTMLCanvasElement, onLost: () => void) {
  const renderer = new WebGLRenderer({
    canvas, alpha: true, antialias: true, powerPreference: 'low-power',
    failIfMajorPerformanceCaveat: true,
  })
  renderer.setClearColor(0x000000, 0)
  const scene = new Scene()
  const camera = new OrthographicCamera(-24, 24, 14, -14, .1, 120)
  const base = new Mesh(
    new CylinderGeometry(4.32, 4.12, .59, 64),
    new MeshStandardMaterial({ color: 0x292c36, metalness: .2, roughness: .6 }),
  )
  const rim = new Mesh(
    new CylinderGeometry(4.33, 4.33, .06, 64),
    new MeshStandardMaterial({ color: 0x9b7656, metalness: .27, roughness: .48 }),
  )
  const deck = new Mesh(
    new CylinderGeometry(4.12, 4.33, .18, 64),
    new MeshStandardMaterial({ color: 0x424a57, metalness: .14, roughness: .64 }),
  )
  for (const mesh of [base, rim, deck]) mesh.scale.z = .57
  base.position.set(0, -4.51, .25)
  rim.position.set(0, -4.20, .25)
  deck.position.set(0, -4.09, .25)
  scene.add(base, rim, deck)
  scene.add(new AmbientLight(0xdae6f4, .88))
  const key = new DirectionalLight(0xd8e6fa, 2.25)
  key.position.set(-3, 7, 4)
  const bounce = new DirectionalLight(0xffbf89, .75)
  bounce.position.set(5, 3, -5)
  scene.add(key, bounce)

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
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, .85, 1360 / width, 720 / height))
      renderer.setSize(width, height, false)
    },
    draw(x: number, y: number) {
      camera.position.set(x * 2.8, 10.75 + y * 1.25, 26)
      camera.lookAt(x * .32, -.65 + y * .35, -8)
      renderer.render(scene, camera)
    },
    dispose() {
      canvas.removeEventListener('webglcontextlost', lost)
      for (const mesh of [base, rim, deck]) {
        mesh.geometry.dispose()
        mesh.material.dispose()
      }
      renderer.dispose()
      renderer.forceContextLoss()
    },
  }
}
