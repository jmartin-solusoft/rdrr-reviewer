import { SCHEMAS } from './rdrSchemas'
import type { ParsedField, ParsedRow, ParsedTsvFile } from './reviewerTypes'

function trimBom(value: string): string {
  return value.replace(/^\uFEFF/, '')
}

function detectMessageType(recordTypes: string[]): ParsedTsvFile['messageType'] {
  if (recordTypes.includes('SRS1')) {
    return 'RevenueSummary'
  }

  if (recordTypes.includes('SRD1')) {
    return 'RevenueDetails'
  }

  if (recordTypes.some((recordType) => /^(RS\d{2}\.\d{2}|RD\d{2}\.\d{2}|RFOO)$/.test(recordType))) {
    return 'RevenueReport'
  }

  return 'Unknown'
}

function buildFields(row: string[], schema: string[]): ParsedField[] {
  const fieldCount = Math.max(row.length, schema.length)

  return Array.from({ length: fieldCount }, (_, index) => ({
    name: schema[index] ?? `ExtraField${index - schema.length + 1}`,
    value: row[index] ?? '',
  }))
}

function buildRow(lineNumber: number, row: string[], messageType: ParsedTsvFile['messageType']): ParsedRow {
  const normalizedRow = [...row]
  normalizedRow[0] = trimBom(normalizedRow[0] ?? '')

  const recordType = normalizedRow[0] || 'UNKNOWN'
  const schema = messageType !== 'Unknown' && messageType !== 'RevenueReport'
    ? SCHEMAS[messageType]?.[recordType]
    : undefined

  const issues: string[] = []

  if (!schema) {
    issues.push(`No hay esquema configurado para el registro ${recordType}.`)
  }

  if (schema && normalizedRow.length !== schema.length) {
    issues.push(`El registro ${recordType} esperaba ${schema.length} columnas y trae ${normalizedRow.length}.`)
  }

  return {
    lineNumber,
    recordType,
    fields: buildFields(normalizedRow, schema ?? normalizedRow.map((_, index) => `Column${index + 1}`)),
    issues,
  }
}

function countByRecordType(rows: ParsedRow[]): Record<string, number> {
  return rows.reduce<Record<string, number>>((accumulator, row) => {
    accumulator[row.recordType] = (accumulator[row.recordType] ?? 0) + 1
    return accumulator
  }, {})
}

function normalizeRows(data: string[][]): string[][] {
  return data
    .map((row) => row.map((cell) => (typeof cell === 'string' ? cell : String(cell))))
    .filter((row) => row.some((cell) => cell.length > 0))
}

function parseTsvIgnoringQuotes(text: string): string[][] {
  // Tratamos el fichero como TSV puro: solo separan los tabuladores.
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/\r$/, '').split('\t'))
}

export async function parseRdrTsv(file: File, startLine?: number, endLine?: number): Promise<ParsedTsvFile> {
  const text = await file.text()

  const rows = normalizeRows(parseTsvIgnoringQuotes(text))
  const recordTypes = rows.map((row) => trimBom(row[0] ?? ''))
  const messageType = detectMessageType(recordTypes)
  
  // Generar todas las filas parseadas (para calcular totales de todo el fichero)
  const allParsedRows = rows.map((row, index) => buildRow(index + 1, row, messageType))
  
  // Si se proporcionan startLine y endLine, filtrar las filas a mostrar
  let displayedParsedRows = allParsedRows
  if (startLine !== undefined && endLine !== undefined) {
    displayedParsedRows = allParsedRows.filter((row) => row.lineNumber >= startLine && row.lineNumber <= endLine)
  }

  const issues = [
    ...(messageType === 'RevenueReport'
      ? ['RevenueReport detectado, pero su visualización detallada aún no está implementada.']
      : []),
    ...(messageType === 'Unknown'
      ? ['No se ha podido identificar el tipo de TSV a partir de sus registros.']
      : []),
  ]

  return {
    fileName: file.name,
    messageType,
    rows: displayedParsedRows,
    rowCounts: countByRecordType(displayedParsedRows),
    allRows: allParsedRows, // Almacenar todas las filas para calcular totales
    issues,
    supported: messageType === 'RevenueSummary' || messageType === 'RevenueDetails',
    totalLineCount: rows.length,
  }
}
