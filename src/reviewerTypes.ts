export type AppTab = 'RevenueReport' | 'RevenueSummary' | 'RevenueDetails'

export type ReviewableMessageType = Extract<AppTab, 'RevenueSummary' | 'RevenueDetails'>

export interface ParsedField {
  name: string
  value: string
}

export interface ParsedRow {
  lineNumber: number
  recordType: string
  fields: ParsedField[]
  issues: string[]
}

export interface ParsedTsvFile {
  fileName: string
  messageType: AppTab | 'Unknown'
  rows: ParsedRow[]
  rowCounts: Record<string, number>
  issues: string[]
  supported: boolean
  allRows?: ParsedRow[] // Todas las filas del fichero (para calcular totales completos)
  totalLineCount?: number // Total de líneas del fichero
}
