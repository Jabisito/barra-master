import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Medidas } from '../types'
import { limpiar, MAX_TOKENS, peticion, SISTEMA } from './reescribir'

const VACIAS: Medidas = { contexto: null, cincoHoras: null, sieteDias: null, cacheMin: null }

const medidas = atom({ plugin: 'barra-master', key: 'medidas' } as const, VACIAS)
const reescribiendo = atom({ plugin: 'barra-master', key: 'reescribiendo' } as const, false)
const original = atom({ plugin: 'barra-master', key: 'original' } as const, null)

const CADA_MS = 15_000
const TOPE_MS = 120_000

/** Copia los números de Claude Code. No llama a ningún modelo. */
async function medir($: EngineInterface): Promise<void> {
  const uso = await $.session.usage()
  const ahora = await $.clock.now()
  const limite = (kind: string) => {
    const usado = uso.rateLimits.find(l => l.kind === kind)?.percentUsed

    return usado === undefined ? null : Math.round(usado)
  }
  const cache = uso.promptCache
  const quedaMs = cache?.isWarm && cache.expiresAt !== undefined ? cache.expiresAt - ahora : 0

  const nuevas: Medidas = {
    contexto: uso.context.percent ?? null,
    cincoHoras: limite('five_hour'),
    sieteDias: limite('seven_day'),
    cacheMin: quedaMs > 0 ? Math.ceil(quedaMs / 60_000) : null,
  }

  // Solo se escribe (y se redibuja) cuando cambia algo de lo que se ve.
  if (JSON.stringify(nuevas) !== JSON.stringify(await read($, medidas))) {
    await update($, medidas, () => nuevas)
  }
}

async function masterPrompt($: EngineInterface): Promise<void> {
  if (await read($, reescribiendo)) return

  const { text: borrador } = await $.prompt.read()

  if (borrador.trim() === '') {
    $.ui.toast('Escribe primero un borrador y luego pulsa Master prompt.')
    return
  }

  await update($, reescribiendo, () => true)

  try {
    const mensajes = await $.session.messages()
    const r = await $.model.complete({
      model: await $.session.model(),
      system: SISTEMA,
      prompt: peticion(borrador, mensajes),
      maxTokens: MAX_TOKENS,
      effort: 'medium',
      timeoutMs: TOPE_MS,
    })

    if (!r.isAnswered) {
      $.ui.toast(`No se ha podido reescribir (${r.reason}). Tu borrador sigue igual.`)
      return
    }

    const nuevo = limpiar(r.text, borrador)

    if (nuevo === '' || r.usage.output_tokens >= MAX_TOKENS) {
      $.ui.toast('La reescritura ha llegado incompleta. Tu borrador sigue igual.')
      return
    }

    // Si ha seguido escribiendo mientras tanto, manda lo suyo.
    if ((await $.prompt.read()).text !== borrador) {
      $.ui.toast('Has cambiado el borrador mientras lo reescribía, así que no lo he tocado.')
      return
    }

    const puesto = await $.prompt.fill({ text: nuevo })

    if (puesto.isFilled) {
      await update($, original, () => borrador)
    } else {
      $.ui.toast('No he podido poner el texto en el cuadro. Prueba otra vez.')
    }
  } catch {
    $.ui.toast('Ha fallado Master prompt. Prueba otra vez.')
  } finally {
    await update($, reescribiendo, () => false)
  }
}

async function deshacer($: EngineInterface): Promise<void> {
  const antes = await read($, original)

  if (antes === null) return

  if ((await $.prompt.fill({ text: antes })).isFilled) {
    await update($, original, () => null)
  }
}

type Nivel = 'bien' | 'aviso' | 'alto'

const nivel = (p: number): Nivel => (p >= 90 ? 'alto' : p >= 70 ? 'aviso' : 'bien')

const COLOR = { bien: 'success', aviso: 'warning', alto: 'error' } as const
const TRAZO = { bien: '#4a9f6e', aviso: '#d08a1d', alto: '#d64545' } as const

/** El anillo de la terminal: el círculo que más se parece al porcentaje. */
const glifo = (p: number | null) =>
  p === null ? '○' : (['○', '◔', '◑', '◕', '●'][Math.round(Math.min(100, Math.max(0, p)) / 25)] ?? '○')

/** El anillo dibujado, para la app de escritorio y las demás. */
function anillo(p: number | null): string {
  const largo = 2 * Math.PI * 7
  const lleno = (Math.min(100, Math.max(0, p ?? 0)) / 100) * largo
  const arco =
    lleno === 0
      ? ''
      : `<circle cx="9" cy="9" r="7" fill="none" stroke="${TRAZO[nivel(p ?? 0)]}" stroke-width="3" stroke-dasharray="${lleno.toFixed(2)} ${largo.toFixed(2)}" transform="rotate(-90 9 9)"/>`

  return `<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 18 18"><circle cx="9" cy="9" r="7" fill="none" stroke="#808080" stroke-opacity="0.3" stroke-width="3"/>${arco}</svg>`
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const r = await next(e)
    // Una recarga del mod deja a medias la reescritura que hubiera en marcha.
    await update($, reescribiendo, () => false)
    await medir($)
    $.clock.every(CADA_MS, () => medir($))

    return r
  })

  on('session.measure', async ($, e, next) => {
    await medir($)

    return next(e)
  })

  on('prompt.submit', async ($, e, next) => {
    if ((await read($, original)) !== null) await update($, original, () => null)

    return next(e)
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)

    const m = await read($, medidas)
    const ocupado = await read($, reescribiendo)
    const hayOriginal = (await read($, original)) !== null

    const anillos = [
      { nombre: 'Contexto', p: m.contexto },
      { nombre: '5 h', p: m.cincoHoras },
      { nombre: '7 d', p: m.sieteDias },
    ]
    const cache = m.cacheMin === null ? 'Caché fría' : `Caché caliente · ${m.cacheMin} min`
    const valor = (p: number | null) => (p === null ? '–' : `${p} %`)

    const pulsarMaster = () => masterPrompt($)
    const pulsarDeshacer = () => deshacer($)

    if (e.surface === 'terminal') {
      const { Box, Button, Text } = $.ui.resolve(e)

      return (
        <Box flexWrap="wrap" columnGap={2}>
          {anillos.map(a => (
            <Text>
              <Text color={a.p === null ? 'inactive' : COLOR[nivel(a.p)]}>{glifo(a.p)}</Text> {a.nombre} {valor(a.p)}
            </Text>
          ))}
          <Text color={m.cacheMin === null ? 'inactive' : 'success'}>{cache}</Text>
          {ocupado ? (
            <Text dimColor>Reescribiendo…</Text>
          ) : (
            <Button key="master" label="Master prompt" hotkey="m" variant="primary" onPress={pulsarMaster} />
          )}
          {hayOriginal && !ocupado ? (
            <Button key="deshacer" label="Deshacer" hotkey="u" dimColor onPress={pulsarDeshacer} />
          ) : null}
        </Box>
      )
    }

    const { Box, Button, Svg, Text } = $.ui.resolve(e)

    return (
      <Box flexWrap="wrap" alignItems="center" justifyContent="space-between" gap="sm">
        <Box flexWrap="wrap" alignItems="center" gap="md">
          {anillos.map(a => (
            <Box alignItems="center" gap="xs">
              <Svg source={anillo(a.p)} alt={`${a.nombre}: ${valor(a.p)}`} width={18} height={18} />
              <Text size="footnote" tabular>
                {a.nombre} {valor(a.p)}
              </Text>
            </Box>
          ))}
          <Text size="footnote" tabular color={m.cacheMin === null ? 'inactive' : 'success'}>
            {cache}
          </Text>
        </Box>
        <Box alignItems="center" gap="sm">
          {hayOriginal && !ocupado ? (
            <Button key="deshacer" label="Deshacer" dimColor onPress={pulsarDeshacer} />
          ) : null}
          {ocupado ? (
            <Text size="footnote" dimColor>
              Reescribiendo…
            </Text>
          ) : (
            <Button key="master" label="Master prompt" variant="primary" onPress={pulsarMaster} />
          )}
        </Box>
      </Box>
    )
  })
}
