import { useEffect, useState } from 'react'
import { Icon } from './Icon'
import { hasTauri } from '../ipc/tauri'
import { applyCrashFix, openProfileFolder, openUrl, toggleContent } from '../ipc/commands'
import { copyText } from '../lib/clipboard'
import { showToast, type ToastAction } from '../state/ui'
import { filesDisabledBy } from '../lib/crashUndo'
import { NOTHING_TO_REPAIR, markFixApplied, modFixOf, repairChangedFiles, runRepair } from '../lib/repair'
import { useCrash } from '../state/crash'
import { openBisect } from '../state/bisect'
import { backdropClose } from '../lib/dismiss'
import { buildCrashReport, shareCrashLog } from '../lib/crashSupport'
import { SUPPORT_URL } from '../lib/api'
import { crashWhy, isModCrash } from '../lib/crashWhy'
import { purrlixCrashSteps } from '../lib/purrlixCrashGuide'
import { exactCrashFix } from '../lib/liveLog'
import { t, tx, useT } from '../i18n'

const SUPPORT_ACT = 'support'

/** A fix that switched mods off is a guess the player may disagree with, so the toast offers to undo it. */
function undoDisable(profile: string, kind: string, arg: string | undefined): ToastAction | undefined {
  const files = filesDisabledBy(kind, arg)
  if (!files.length) return undefined
  return {
    label: t('Вернуть'),
    run: () => {
      void Promise.all(files.map((f) => toggleContent(profile, 'mod', f, true)))
        .then(() => showToast(t('Моды снова включены'), 'ok'))
        .catch((e) => showToast(tx(e), 'error'))
    },
  }
}

export function CrashModal() {
  const t = useT()
  const { info, close } = useCrash()
  const [showTail, setShowTail] = useState(false)
  const [showGuide, setShowGuide] = useState(false)
  const [repairing, setRepairing] = useState(false)
  const [acting, setActing] = useState('')

  useEffect(() => {
    if (!info) return
    setShowTail(false)
    setShowGuide(false)
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close()
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [info, close])

  if (!info) return null
  const why = crashWhy(info)
  // Одна главная кнопка: если ядро нашло точную причину (выключить мод,
  // сменить Java), главное действие — её исправление; общая «Починить сборку»
  // тогда вторая. Раньше точный фикс был мелкой серой кнопкой, а зелёной —
  // общая починка, которая эту причину не лечит (аудит 22.09.2026).
  const fixes = (info.actions ?? []).filter((a) => a.kind !== 'repair' && a.kind !== 'fix-plan')
  const planSteps = (info.actions ?? []).find((a) => a.kind === 'fix-plan')?.steps ?? []
  const addedMods = fixes.find((a) => a.kind === 'disable-added')?.steps ?? []
  const mainFix = exactCrashFix(info.actions)
  const hasMainFix = !!mainFix
  const mainFixKey = mainFix ? mainFix.kind + (mainFix.arg ?? '') : ''
  return (
    <div
      className="modal-bg open vis"
      style={{ zIndex: 210 }}
      {...backdropClose(close)}
    >
      <div className="modal mw-sm">
        <div className="crash-head">
          <span className="crash-ic">
            <Icon id="i-alert" />
          </span>
          <div>
            <h3>{t('Игра вылетела')}</h3>
            <div className="sub" style={{ marginTop: '2px' }}>
              {info.profile}
            </div>
          </div>
        </div>
        <p className="crash-reason">{tx(info.reason)}</p>
        {why ? <p className="crash-plan">{why}</p> : null}
        {planSteps.length ? (
          <div className="crash-plan">
            <span>{t('Починка сделает:')}</span>
            <ul>
              {planSteps.map((s) => (
                <li key={s}>{tx(s)}</li>
              ))}
            </ul>
          </div>
        ) : null}

        {addedMods.length ? (
          <div className="crash-plan">
            <span>{t('Добавлены после последнего удачного запуска:')}</span>
            <ul>
              {addedMods.map((f) => (
                <li key={f}>{f}</li>
              ))}
            </ul>
          </div>
        ) : null}

        {info.tail ? (
          <>
            <button className="crash-toggle" onClick={() => setShowTail((v) => !v)}>
              <Icon id={showTail ? 'i-chev-d' : 'i-chev-r'} /> {t('Подробности')}
            </button>
            {showTail ? <pre className="host-console crash-tail">{info.tail}</pre> : null}
          </>
        ) : null}

        {fixes.length ? (
          <div className={'crash-fixes' + (hasMainFix ? ' has-main' : '')}>
            {fixes.map((a) => (
                <button
                  key={a.kind + (a.arg ?? '')}
                  className={
                    a.kind + (a.arg ?? '') === mainFixKey
                      ? 'btn lg primary crash-main-fix'
                      : 'btn sm ' + (a.kind === 'share-log' ? 'ghost' : 'secondary')
                  }
                  disabled={acting !== ''}
                  onClick={() => {
                    if (!hasTauri()) return
                    const key = a.kind + (a.arg ?? '')
                    setActing(key)
                    const done = (msg: string, undo?: ToastAction) => {
                      showToast(msg, 'ok', undefined, undo)
                      setActing('')
                    }
                    const failed = (e: unknown) => {
                      showToast('' + e, 'error')
                      setActing('')
                    }
                    if (a.kind === 'open-url') {
                      openUrl(a.arg ?? '')
                      setActing('')
                      return
                    }
                    if (a.kind === 'open-folder') {
                      openProfileFolder(info.profile)
                      setActing('')
                      return
                    }
                    if (a.kind === 'share-log') {
                      shareCrashLog(info.profile, info.logFile)
                        .then((url) => {
                          void copyText(url)
                          done(t('Ссылка на лог скопирована'))
                        })
                        .catch(failed)
                      return
                    }
                    const main = key === mainFixKey
                    applyCrashFix(info.profile, a.kind, a.arg ?? '')
                      .then((msg) => {
                        done(msg, undoDisable(info.profile, a.kind, a.arg))
                        // The main fix is one action for one button: applied, the game starts again by itself.
                        if (!main) return
                        markFixApplied(info.profile, 'crash:' + a.kind)
                        close()
                        void import('../lib/autoHeal').then((h) => h.relaunchAfterFix(info.profile))
                      })
                      .catch(failed)
                  }}
                >
                  {acting === a.kind + (a.arg ?? '') ? t('Делаем…') : tx(a.label)}
                </button>
              ))}
          </div>
        ) : null}

        {showGuide && <section className="crash-plan" id="purrlix-crash-guide" aria-label="Crash Guide" aria-live="polite">
          <strong>Crash Guide</strong>
          <ul>{purrlixCrashSteps(info).map((step) => <li key={step}>{step}</li>)}</ul>
          <p>These tips run locally. No log is uploaded and no files are changed.</p>
        </section>}

        {/* Both ways out are full-width and equally loud. Support used to be no
            way out at all: the dialog offered a repair and a folder, and a
            player who could not fix it himself simply closed the window — he
            never guessed the chat on the site was an option. */}
        <div className="crash-acts">
          <button
            className={'btn lg ' + (hasMainFix ? 'secondary' : 'primary')}
            disabled={repairing}
            onClick={() => {
              if (!hasTauri()) return
              setRepairing(true)
              const fix = modFixOf(info.actions)
              if (fix) {
                applyCrashFix(info.profile, fix.kind, fix.arg ?? '')
                  .then((msg) => {
                    markFixApplied(info.profile, 'crash:' + fix.kind)
                    showToast(msg, 'ok', undefined, undoDisable(info.profile, fix.kind, fix.arg))
                    close()
                  })
                  .catch((e) => showToast('' + e, 'error'))
                  .finally(() => setRepairing(false))
                return
              }
              // The dialog closes only on a repair that actually changed files:
              // a clean re-check does not remove the cause of this crash. A mod
              // crash without a ready fix goes on to Milli, who reads the log and
              // the mod list; a dead-end toast there left the button doing nothing.
              runRepair(info.profile)
                .then((r) => {
                  if (!r) return
                  if (repairChangedFiles(r)) close()
                  else if (isModCrash(info.kind)) setShowGuide(true)
                  else showToast(NOTHING_TO_REPAIR, 'error')
                })
                .finally(() => setRepairing(false))
            }}
          >
            <Icon id="i-restart" /> {repairing ? t('Чиним…') : t('Починить сборку')}
          </button>
          <button
            type="button"
            className="btn lg primary"
            data-track="crash_guide"
            aria-expanded={showGuide}
            aria-controls={showGuide ? 'purrlix-crash-guide' : undefined}
            onClick={() => setShowGuide((open) => !open)}
          >
            <Icon id="i-sparkle" /> Crash Guide
          </button>
          {/* Лог не назвал мод: мастер найдёт виновника выключением половин (modals/BisectWizard). */}
          {(!info.kind || info.kind === 'unknown') && !hasMainFix && info.profile ? (
            <button
              className="btn lg secondary"
              data-track="crash_bisect"
              onClick={() => {
                close()
                openBisect(info.profile)
              }}
            >
              <Icon id="i-search" /> {t('Найти мод, из-за которого вылет')}
            </button>
          ) : null}
          <button
            className="btn lg secondary"
            disabled={acting === SUPPORT_ACT}
            onClick={() => {
              if (!hasTauri()) return
              setActing(SUPPORT_ACT)
              // The chat opens even when the report could not be built: getting
              // the player to support matters more than the attachment, and the
              // toast says plainly what he will have to describe himself.
              buildCrashReport(info)
                .then((text) =>
                  copyText(text).then((copied) => {
                    openUrl(SUPPORT_URL)
                    showToast(
                      copied
                        ? t('Данные о вылете скопированы — вставь их в чат поддержки')
                        : t('Чат открыт. Скопировать данные не вышло: «Настройки → О лаунчере → Данные для поддержки»'),
                      copied ? 'ok' : 'error',
                    )
                  }),
                )
                .catch((e) => {
                  openUrl(SUPPORT_URL)
                  showToast(t('Чат открыт, но данные о вылете собрать не вышло: {error}', { error: tx(e) }), 'error')
                })
                .finally(() => setActing(''))
            }}
          >
            <Icon id="i-headset" /> {acting === SUPPORT_ACT ? t('Собираем…') : t('Поддержка')}
          </button>
          <div className="crash-acts-min">
            <button className="btn md ghost" onClick={() => hasTauri() && openProfileFolder(info.profile)}>
              <Icon id="i-folder" /> {t('Папка')}
            </button>
            <button
              className="btn md ghost"
              data-track="crash_live_log"
              onClick={() => {
                close()
                void import('./liveLogStore').then((m) => m.openLiveLog())
              }}
            >
              <Icon id="i-list" /> {t('Лог')}
            </button>
            <button className="btn md ghost" onClick={close}>
              {t('Закрыть')}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
