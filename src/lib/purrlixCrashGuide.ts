import type { CrashInfo } from '../ipc/events'

type Kind = Pick<CrashInfo, 'kind'>
const advice: Record<string, readonly string[]> = {
  missing_deps: ['Check the crash reason for the missing mod or library.', 'Install its matching Minecraft and loader version in this build, then retry.'],
  wrong_mc: ['Check the Minecraft version shown in My builds.', 'Replace the named mod with a release for that exact version.'],
  wrong_loader: ['Check whether the JAR is for Fabric, Forge or NeoForge.', 'Pick a matching build or install the correct edition of the JAR.'],
  old_loader: ['Check the minimum loader version shown in the crash reason.', 'Update the loader for this build without changing the Minecraft version.'],
  mixin: ['Check the log for the first named mod.', 'If the crash began after an update, try the prior compatible version of that mod.'],
  conflict: ['Check the exact mod names in the crash reason.', 'Test recently added mods in a separate copy of the build, one at a time.'],
  gpu: ['Check that your graphics driver is up to date.', 'Try a copy of the build with shaders disabled.'],
  gpu_driver: ['Update your graphics driver from the PC or GPU maker.', 'Restart Windows before testing this build again.'],
  oom: ['Close unused apps and check available system memory.', 'Review this build’s RAM setting. Leave some RAM available for Windows.'],
}
const fallback = ['Open Log and look at the first error, not just the exit code.', 'If the crash started after adding mods, use a separate test copy to try them one at a time.']

export function purrlixCrashSteps(info: Kind): readonly string[] {
  return info.kind && Object.prototype.hasOwnProperty.call(advice, info.kind) ? advice[info.kind] : fallback
}
