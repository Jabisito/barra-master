import type { On } from 'claude-code'
import { expect, mock, test } from 'claude-code/testing'

const MIN = 60_000

const BARRA = {
  plugin: 'barra-master',
  component: 'AbovePrompt',
  props: {
    hasSurvey: false,
    isCollapsed: false,
    isWorking: false,
    maxRows: 10,
    bodyColumns: 100,
    scroll: { offset: 0, bodyRows: 10 },
    view: {},
  },
} as const

const TODAS = ['terminal', 'desktop', 'vscode', 'mobile'] as const

type Uso = {
  percent?: number
  limites?: { kind: string; percentUsed: number }[]
  caducaEn?: number
  ttl?: '5m' | '1h'
}

/** Hace de Claude Code por debajo del mod, y apunta lo que el mod le pide. */
function motor(on: On, uso: Uso, borrador = '', respuesta: string | 'fallo' = 'MEJOR') {
  const reloj = mock.clock(on)
  const visto = {
    reloj,
    uso,
    caja: borrador,
    modelo: [] as string[],
    avisos: [] as string[],
    alPreguntar: () => {},
  }

  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.measure', (_, e) => ({ changed: e.changed }))
  on('prompt.submit', (_, e) => ({ text: e.text }))
  on('session.usage', () => ({
    value: {
      startedAt: 0,
      context: { window: 200_000, percent: visto.uso.percent },
      rateLimits: visto.uso.limites ?? [],
      promptCache:
        visto.uso.caducaEn === undefined
          ? undefined
          : {
              isWarm: visto.uso.caducaEn > reloj.now(),
              expiresAt: visto.uso.caducaEn,
              ttl: visto.uso.ttl ?? '1h',
            },
    },
  }))
  on('session.model', () => ({ value: 'claude-opus-5-6' }))
  on('session.messages', () => ({ value: [{ role: 'user', text: 'hola', toolUses: [] }] }))
  on('ui.toast', (_, e) => {
    visto.avisos.push(String(e.text))

    return { value: undefined }
  })
  on('prompt.read', () => ({ value: { text: visto.caja, cursor: visto.caja.length } }))
  on('prompt.fill', (_, e) => {
    visto.caja = e.text

    return { isFilled: true }
  })
  on('model.complete', (_, e) => {
    visto.modelo.push(e.prompt)
    visto.alPreguntar()
    const usage = {
      input_tokens: 1,
      output_tokens: 1,
      cache_read_input_tokens: 0,
      cache_creation_input_tokens: 0,
    }

    return {
      value:
        respuesta === 'fallo'
          ? { isAnswered: false, reason: 'aborted', usage }
          : { isAnswered: true, text: respuesta, usage },
    }
  })

  return visto
}

const INICIO = { cwd: '/', surface: 'desktop', isInteractive: true } as const

test('enseña los tres porcentajes y la caché en todas partes, sin llamar al modelo', async ($, on) => {
  const m = motor(on, {
    percent: 42,
    limites: [
      { kind: 'five_hour', percentUsed: 71.4 },
      { kind: 'seven_day', percentUsed: 12 },
    ],
    caducaEn: 60 * MIN,
  })
  await $.session.start(INICIO)

  for (const surface of TODAS) {
    const ui = await $.ui.mount({ ...BARRA, surface })
    expect(await ui.find({ type: 'Text', text: /Contexto 42 %/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /5 h 71 %/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /7 d 12 %/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /Caché caliente · 60 min/ })).toBeDefined()
    expect(await ui.find({ key: 'master' })).toBeDefined()
    expect(await ui.find({ key: 'deshacer' })).toBeUndefined()
    await ui.unmount()
  }

  expect(m.modelo).toEqual([])
})

test('la cuenta atrás baja sola y acaba en fría', async ($, on) => {
  const m = motor(on, { percent: 1, caducaEn: 60 * MIN })
  await $.session.start(INICIO)
  const ui = await $.ui.mount({ ...BARRA, surface: 'desktop' })

  await m.reloj.advance(18 * MIN)
  expect(await ui.find({ type: 'Text', text: /caliente · 42 min/ })).toBeDefined()

  await m.reloj.advance(43 * MIN)
  expect(await ui.find({ type: 'Text', text: /Caché fría/ })).toBeDefined()

  // Una petición nueva la vuelve a calentar.
  m.uso.caducaEn = m.reloj.now() + 60 * MIN
  await m.reloj.advance(15_000)
  expect(await ui.find({ type: 'Text', text: /caliente · 60 min/ })).toBeDefined()
  expect(m.modelo).toEqual([])
  await ui.unmount()
})

test('sin datos todavía pone guiones y caché fría', async ($, on) => {
  motor(on, {})
  await $.session.start(INICIO)
  const ui = await $.ui.mount({ ...BARRA, surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: /Contexto –/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /Caché fría/ })).toBeDefined()
  await ui.unmount()
})

test('Master prompt reescribe el borrador y Deshacer lo devuelve', async ($, on) => {
  const m = motor(on, {}, 'haz una web')
  await $.session.start({ ...INICIO, surface: 'terminal' })
  const ui = await $.ui.mount({ ...BARRA, surface: 'terminal' })

  await ui.press({ key: 'master' })
  expect(m.modelo.length).toBe(1)
  expect(m.modelo[0]).toMatch(/haz una web/)
  expect(m.caja).toBe('MEJOR')

  await ui.press({ key: 'deshacer' })
  expect(m.caja).toBe('haz una web')
  expect(await ui.find({ key: 'deshacer' })).toBeUndefined()
  await ui.unmount()
})

test('en la app de escritorio el botón hace lo mismo', async ($, on) => {
  const m = motor(on, {}, 'haz una web')
  await $.session.start(INICIO)
  const ui = await $.ui.mount({ ...BARRA, surface: 'desktop' })
  await ui.press({ key: 'master' })
  expect(m.caja).toBe('MEJOR')
  await ui.unmount()
})

test('con el cuadro vacío avisa y no gasta', async ($, on) => {
  const m = motor(on, {}, '  ')
  await $.session.start(INICIO)
  const ui = await $.ui.mount({ ...BARRA, surface: 'desktop' })
  await ui.press({ key: 'master' })
  expect(m.modelo).toEqual([])
  expect(m.avisos.length).toBe(1)
  await ui.unmount()
})

test('si el modelo falla, el borrador no se toca y el botón vuelve', async ($, on) => {
  const m = motor(on, {}, 'haz una web', 'fallo')
  await $.session.start(INICIO)
  const ui = await $.ui.mount({ ...BARRA, surface: 'desktop' })
  await ui.press({ key: 'master' })
  expect(m.caja).toBe('haz una web')
  expect(m.avisos.length).toBe(1)
  expect(await ui.find({ key: 'master' })).toBeDefined()
  await ui.unmount()
})

test('si escribe mientras tanto, gana lo que ha escrito', async ($, on) => {
  const m = motor(on, {}, 'haz una web')
  m.alPreguntar = () => {
    m.caja = 'haz una web azul'
  }
  await $.session.start(INICIO)
  const ui = await $.ui.mount({ ...BARRA, surface: 'desktop' })
  await ui.press({ key: 'master' })
  expect(m.caja).toBe('haz una web azul')
  await ui.unmount()
})

test('no se pierden los adjuntos del borrador', async ($, on) => {
  const m = motor(on, {}, 'mira [Image #1] y [Pasted text #2 +20 lines]', 'Mira [Image #1] bien')
  await $.session.start(INICIO)
  const ui = await $.ui.mount({ ...BARRA, surface: 'desktop' })
  await ui.press({ key: 'master' })
  expect(m.caja).toBe('Mira [Image #1] bien\n\n[Pasted text #2 +20 lines]')
  await ui.unmount()
})
