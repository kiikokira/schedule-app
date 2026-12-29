import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { registerSW as registerSWVirtual, type RegisterSWOptions } from 'virtual:pwa-register'
import { registerSW, setupPwaUpdateMonitoring } from './pwa'

type Listener = () => void

const registerSWMock = vi.mocked(registerSWVirtual)

function createFakeEnv(options: { visibilityState?: DocumentVisibilityState; controller?: unknown } = {}) {
  const windowListeners = new Map<string, Listener[]>()
  const documentListeners = new Map<string, Listener[]>()
  const serviceWorkerListeners = new Map<string, Listener[]>()

  const add = (map: Map<string, Listener[]>, type: string, listener: Listener) => {
    const list = map.get(type) ?? []
    list.push(listener)
    map.set(type, list)
  }
  const fire = (map: Map<string, Listener[]>, type: string) => {
    for (const listener of map.get(type) ?? []) listener()
  }

  let visibilityState: DocumentVisibilityState = options.visibilityState ?? 'visible'
  const reload = vi.fn()

  const env = {
    window: {
      addEventListener: (type: string, listener: Listener) => add(windowListeners, type, listener),
    },
    document: {
      get visibilityState() {
        return visibilityState
      },
      addEventListener: (type: string, listener: Listener) => add(documentListeners, type, listener),
    },
    navigator: {
      serviceWorker: {
        controller: options.controller ?? null,
        addEventListener: (type: string, listener: Listener) =>
          add(serviceWorkerListeners, type, listener),
      },
    },
    reload,
  }

  return {
    env,
    reload,
    fireWindow: (type: string) => fire(windowListeners, type),
    fireDocument: (type: string) => fire(documentListeners, type),
    fireServiceWorker: (type: string) => fire(serviceWorkerListeners, type),
    setVisibility: (next: DocumentVisibilityState) => {
      visibilityState = next
    },
  }
}

beforeEach(() => {
  registerSWMock.mockReset()
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('registerSW', () => {
  it('passes immediate:true and onRegisteredSW, and wires update monitoring', async () => {
    const documentListeners: Record<string, Listener> = {}
    const windowListeners: Record<string, Listener> = {}
    vi.spyOn(document, 'addEventListener').mockImplementation(((
      type: string,
      listener: EventListenerOrEventListenerObject,
    ) => {
      documentListeners[type] = listener as unknown as Listener
    }) as typeof document.addEventListener)
    vi.spyOn(window, 'addEventListener').mockImplementation(((
      type: string,
      listener: EventListenerOrEventListenerObject,
    ) => {
      windowListeners[type] = listener as unknown as Listener
    }) as typeof window.addEventListener)

    const update = vi.fn().mockResolvedValue(undefined)
    let captured: RegisterSWOptions | undefined
    registerSWMock.mockImplementation((options) => {
      captured = options
      return async (_reloadPage?: boolean) => {}
    })

    await registerSW()

    expect(registerSWMock).toHaveBeenCalledTimes(1)
    expect(captured?.immediate).toBe(true)
    expect(typeof captured?.onRegisteredSW).toBe('function')

    const registration = { update } as unknown as ServiceWorkerRegistration
    captured!.onRegisteredSW!('/sw.js', registration)

    expect(typeof documentListeners.visibilitychange).toBe('function')
    expect(typeof windowListeners.pageshow).toBe('function')
    expect(typeof windowListeners.online).toBe('function')

    documentListeners.visibilitychange()
    expect(update).toHaveBeenCalledTimes(1)
    windowListeners.pageshow()
    expect(update).toHaveBeenCalledTimes(2)
    windowListeners.online()
    expect(update).toHaveBeenCalledTimes(3)
  })
})

describe('setupPwaUpdateMonitoring', () => {
  it('calls registration.update() on visible visibilitychange, pageshow and online', () => {
    const update = vi.fn().mockResolvedValue(undefined)
    const fake = createFakeEnv({ visibilityState: 'visible' })

    setupPwaUpdateMonitoring({ update }, fake.env)

    fake.fireDocument('visibilitychange')
    expect(update).toHaveBeenCalledTimes(1)

    fake.fireWindow('pageshow')
    expect(update).toHaveBeenCalledTimes(2)

    fake.fireWindow('online')
    expect(update).toHaveBeenCalledTimes(3)
  })

  it('does not call registration.update() on visibilitychange while hidden', () => {
    const update = vi.fn().mockResolvedValue(undefined)
    const fake = createFakeEnv({ visibilityState: 'hidden' })

    setupPwaUpdateMonitoring({ update }, fake.env)

    fake.fireDocument('visibilitychange')
    expect(update).not.toHaveBeenCalled()

    fake.setVisibility('visible')
    fake.fireDocument('visibilitychange')
    expect(update).toHaveBeenCalledTimes(1)
  })

  it('swallows rejected and synchronous update errors', async () => {
    const rejected = vi.fn().mockRejectedValue(new Error('network error'))
    const fake = createFakeEnv()
    setupPwaUpdateMonitoring({ update: rejected }, fake.env)

    fake.fireDocument('visibilitychange')
    await Promise.resolve()
    await new Promise((resolve) => setTimeout(resolve, 0))

    const throwing = vi.fn(() => {
      throw new Error('sync error')
    })
    const fake2 = createFakeEnv()
    setupPwaUpdateMonitoring({ update: throwing }, fake2.env)

    expect(() => fake2.fireWindow('online')).not.toThrow()
    expect(throwing).toHaveBeenCalledTimes(1)
  })

  it('reloads once on controllerchange when a controller already existed', () => {
    const update = vi.fn().mockResolvedValue(undefined)
    const fake = createFakeEnv({ controller: {} })

    setupPwaUpdateMonitoring({ update }, fake.env)

    fake.fireServiceWorker('controllerchange')
    fake.fireServiceWorker('controllerchange')

    expect(fake.reload).toHaveBeenCalledTimes(1)
  })

  it('does not reload on controllerchange for the first install (controller is null)', () => {
    const update = vi.fn().mockResolvedValue(undefined)
    const fake = createFakeEnv({ controller: null })

    setupPwaUpdateMonitoring({ update }, fake.env)

    fake.fireServiceWorker('controllerchange')

    expect(fake.reload).not.toHaveBeenCalled()
  })
})
