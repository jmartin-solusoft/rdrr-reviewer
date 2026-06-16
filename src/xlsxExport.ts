import * as XLSX from 'xlsx'

import type { ParsedField, ParsedRow, ParsedTsvFile } from './reviewerTypes'

function sanitizeSheetName(name: string): string {
  const sanitized = name.replace(/[:\\/?*[\]]/g, '-').trim()
  return (sanitized || 'Hoja').slice(0, 31)
}

function buildOutputName(fileName: string): string {
  return fileName.replace(/\.tsv$/i, '.xlsx')
}

function collectHeaders(rows: ParsedRow[]): string[] {
  const headers: string[] = []

  for (const row of rows) {
    for (const field of row.fields) {
      if (!headers.includes(field.name)) {
        headers.push(field.name)
      }
    }
  }

  return headers
}

function fieldValueMap(fields: ParsedField[]): Map<string, string> {
  return new Map(fields.map((field) => [field.name, field.value]))
}

function createWorksheetData(rows: ParsedRow[]): (string | number)[][] {
  const headers = collectHeaders(rows)
  const hasIssues = rows.some((row) => row.issues.length > 0)
  const headerRow = ['Línea', ...headers, ...(hasIssues ? ['Incidencias'] : [])]

  const dataRows = rows.map<(string | number)[]>((row) => {
    const values = fieldValueMap(row.fields)

    return [
      row.lineNumber,
      ...headers.map((header) => values.get(header) ?? ''),
      ...(hasIssues ? [row.issues.join(' | ')] : []),
    ]
  })

  return [headerRow, ...dataRows]
}

function groupRowsByRecordType(parsedFile: ParsedTsvFile): Array<[string, ParsedRow[]]> {
  const groups = new Map<string, ParsedRow[]>()

  for (const row of parsedFile.rows) {
    const currentRows = groups.get(row.recordType) ?? []
    currentRows.push(row)
    groups.set(row.recordType, currentRows)
  }

  return Array.from(groups.entries())
}

export function exportParsedTsvToWorkbook(parsedFile: ParsedTsvFile): string {
  const workbook = XLSX.utils.book_new()

  for (const [recordType, rows] of groupRowsByRecordType(parsedFile)) {
    const sheet = XLSX.utils.aoa_to_sheet(createWorksheetData(rows))
    XLSX.utils.book_append_sheet(workbook, sheet, sanitizeSheetName(recordType))
  }

  const outputName = buildOutputName(parsedFile.fileName)
  XLSX.writeFile(workbook, outputName)

  return outputName
}
