import { useRef, useState } from 'react'
import { Icon } from '../components/Icon'
import { importPrivateClientJar } from '../ipc/commands'
import { hasTauri } from '../ipc/tauri'
import { selectInstalledBuildForPlay } from '../state/playBuild'
import { setScreen, showToast } from '../state/ui'
import '../styles/pixel/purrlix-tools.css'

export function PurrlixHud() {
  const [busy, setBusy] = useState(false)
  const [performance, setPerformance] = useState(true)
  const locking = useRef(false)
  async function setup() {
    if (locking.current) return
    if (!hasTauri()) { showToast('Open the Windows launcher to import your compatible client JAR.', 'error'); return }
    locking.current = true
    setBusy(true)
    try {
      const imported = await importPrivateClientJar(performance)
      selectInstalledBuildForPlay(imported)
      setScreen('play')
      const setup = imported.purrlixSetup
      const installed = setup?.installed.length ? 'Installed: ' + setup.installed.join(', ') + '. ' : ''
      const skipped = setup?.skipped.length ? 'Skipped: ' + setup.skipped.join(', ') + '. ' : ''
      showToast(installed + skipped + 'Press Play on Home.', skipped ? 'error' : 'ok')
    } catch (e) {
      const reason = String(e)
      if (!/cancel|отмен/i.test(reason)) showToast('Import did not finish: ' + reason, 'error')
    } finally {
      locking.current = false
      setBusy(false)
    }
  }
  return <section className="screen on purrlix-tools-page" aria-labelledby="purrlix-client-title">
    <div className="purrlix-tools-wrap">
      <div className="purrlix-tools-title">
        <p className="purrlix-tools-eyebrow">YOUR PRIVATE BUILD</p>
        <h1 id="purrlix-client-title">Client setup</h1>
        <p>Import a verified, compatible Fabric client JAR and launch it from Home. Your existing builds and worlds stay as they are.</p>
      </div>
      <div className="purrlix-hud-grid">
        <article className="purrlix-hud-card"><Icon id="i-blocks" /><div><h2>Single client profile</h2><p>The launcher adds the verified JAR and matching Fabric API to a new profile.</p></div></article>
        <article className="purrlix-hud-card"><Icon id="i-eye" /><div><h2>In-game Studio</h2><p>Open your client’s Right Shift menu, to use the controls included in that client.</p></div></article>
      </div>
      <div className="purrlix-hud-setup">
        <h2>Start playing</h2>
        <ol><li>Select your <strong>0.2.55 Splash Fix .jar</strong> below.</li><li>Press <strong>Play</strong> on Home after import.</li><li>Enter a world and press <kbd>Right Shift</kbd>.</li></ol>
        <p>Target: Minecraft 1.21.11 · Fabric · Java 21. This launcher does not install its older HUD on Play.</p>
        <label><input type="checkbox" checked={performance} disabled={busy}
          onChange={(event) => setPerformance(event.target.checked)} /> Auto-install compatible performance mods (Sodium, Lithium, FerriteCore, Dynamic FPS and ImmediatelyFast)</label>
        <div className="purrlix-hud-actions">
          <button type="button" className="btn md primary" disabled={busy} onClick={() => void setup()}>{busy ? 'Importing…' : 'Import verified JAR'}</button>
          <button type="button" className="btn md secondary" onClick={() => setScreen('builds')}>Open My builds</button>
        </div>
      </div>
    </div>
  </section>
}
