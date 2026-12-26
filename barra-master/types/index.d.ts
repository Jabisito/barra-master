/** Lo que enseña la barra. `null` = Claude Code todavía no tiene ese dato. */
export type Medidas = {
  contexto: number | null
  cincoHoras: number | null
  sieteDias: number | null
  /** Minutos que le quedan a la caché; `null` si está fría. */
  cacheMin: number | null
}

declare module 'claude-code' {
  interface PluginState {
    'barra-master': {
      medidas: Medidas
      reescribiendo: boolean
      /** El borrador de antes de la reescritura, para poder deshacerla. */
      original: string | null
    }
  }
}
