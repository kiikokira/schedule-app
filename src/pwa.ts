export interface PwaUpdateRegistration {
  update(): unknown
}

export interface PwaUpdateWindow {
  addEventListener(type: string, listener: () => void): void
}

export interface PwaUpdateDocument {
  readonly visibilityState: DocumentVisibilityState
  addEventListener(type: string, listener: () => void): void
}

export interface PwaUpdateServiceWorkerContainer {
  readonly controller: unknown
  addEventListener(type: string, listener: () => void): void
}

export interface PwaUpdateNavigator {
  readonly serviceWorker?: PwaUpdateServiceWorkerContainer
}

export interface PwaUpdateEnv {
  window?: PwaUpdateWindow
  document?: PwaUpdateDocument
  navigator?: PwaUpdateNavigator
  reload?: () => void
}

export function setupPwaUpdateMonitoring(
  registration: PwaUpdateRegistration,
  env: PwaUpdateEnv = {},
) {
  const win = env.window ?? (typeof window !== 'undefined' ? window : undefined)
  const doc = env.document ?? (typeof document !== 'undefined' ? document : undefined)
  const nav = env.navigator ?? (typeof navigator !== 'undefined' ? navigator : undefined)
  const reload = env.reload ?? (() => window.location.reload())

  const triggerUpdate = () => {
    try {
      const result = registration.update()
      if (result && typeof (result as Promise<unknown>).catch === 'function') {
        ;(result as Promise<unknown>).catch(() => {
          // オフライン時などの更新失敗は無視する（unhandled rejection を避ける）
        })
      }
    } catch {
      // 同期例外でもアプリを止めない
    }
  }

  doc?.addEventListener('visibilitychange', () => {
    if (doc.visibilityState === 'visible') triggerUpdate()
  })
  win?.addEventListener('pageshow', triggerUpdate)
  win?.addEventListener('online', triggerUpdate)

  const serviceWorker = nav?.serviceWorker
  if (serviceWorker) {
    const hadController = serviceWorker.controller !== null && serviceWorker.controller !== undefined
    let reloaded = false
    serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || reloaded) return
      reloaded = true
      reload()
    })
  }
}

export async function registerSW() {
  const { registerSW } = await import('virtual:pwa-register')
  registerSW({
    immediate: true,
    onRegisteredSW(_swUrl, registration) {
      if (registration) setupPwaUpdateMonitoring(registration)
    },
  })
}
