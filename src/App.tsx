import { useMemo, useRef, useState } from 'react'
import type { ChangeEvent } from 'react'

import './App.css'
import { TAB_ORDER, SCHEMAS } from './rdrSchemas'
import { parseRdrTsv } from './rdrParser'
import type { AppTab, ParsedRow, ParsedTsvFile } from './reviewerTypes'
import { exportParsedTsvToWorkbook } from './xlsxExport'

const SUPPORTED_TABS: AppTab[] = ['RevenueSummary', 'RevenueDetails']
const TAB_LABELS: Record<AppTab, string> = {
  RevenueReport: 'RevenueReport',
  RevenueSummary: 'RevenueSummary',
  RevenueDetails: 'RevenueDetails',
}

const AMOUNT_FIELD_PATTERN = /(Amount|Revenue|Commission|Interest|Deduction|Tax|VAT|Cost)/i
const LINE_LIMIT_THRESHOLD = 1000

interface RangeDialogState {
  isOpen: boolean
  totalLines: number
  startLine: number
  endLine: number
  pendingFile: File | null
}

function parseNumericValue(rawValue: string): number | null {
  const trimmedValue = rawValue.trim()

  if (!trimmedValue) {
    return null
  }

  const normalizedValue = trimmedValue.includes(',') && !trimmedValue.includes('.')
    ? trimmedValue.replace(',', '.')
    : trimmedValue

  const parsedValue = Number(normalizedValue)

  return Number.isFinite(parsedValue) ? parsedValue : null
}

function formatNumericTotal(value: number): string {
  return new Intl.NumberFormat('es-ES', {
    maximumFractionDigits: 20,
  }).format(value)
}

function formatRecordLabel(recordType: string, count: number): string {
  return `${recordType} (${count})`
}

function getFieldsForActiveRowType(activeTab: AppTab, recordType: string | undefined, rows: ParsedRow[]) {
  if (!recordType) {
    return []
  }

  if (activeTab === 'RevenueReport') {
    return rows.find((row) => row.recordType === recordType)?.fields.map((field) => field.name) ?? []
  }

  return SCHEMAS[activeTab]?.[recordType] ?? rows.find((row) => row.recordType === recordType)?.fields.map((field) => field.name) ?? []
}

function App() {
  const [activeTab, setActiveTab] = useState<AppTab>('RevenueSummary')
  const [isLoading, setIsLoading] = useState(false)
  const [notice, setNotice] = useState<string>('Carga un TSV y la aplicación detectará automáticamente si es RevenueSummary o RevenueDetails.')
  const [filesByType, setFilesByType] = useState<Partial<Record<AppTab, ParsedTsvFile>>>({})
  const [recordTypeByTab, setRecordTypeByTab] = useState<Partial<Record<AppTab, string>>>({})
  const [selectedLineByTab, setSelectedLineByTab] = useState<Partial<Record<AppTab, number>>>({})
  const [detailFilterByTab, setDetailFilterByTab] = useState<Partial<Record<AppTab, string>>>({})
  const [rangeDialog, setRangeDialog] = useState<RangeDialogState>({
    isOpen: false,
    totalLines: 0,
    startLine: 1,
    endLine: 100,
    pendingFile: null,
  })
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const activeFile = filesByType[activeTab]
  const activeRecordType = recordTypeByTab[activeTab] ?? Object.keys(activeFile?.rowCounts ?? {})[0]
  const canExportActiveFile = Boolean(activeFile && activeFile.rows.length > 0)

  const filteredRows = useMemo(
    () => activeFile?.rows.filter((row) => row.recordType === activeRecordType) ?? [],
    [activeFile, activeRecordType],
  )

  const selectedRow =
    filteredRows.find((row) => row.lineNumber === selectedLineByTab[activeTab]) ??
    filteredRows[0] ??
    null

  const visibleColumns = useMemo(
    () => getFieldsForActiveRowType(activeTab, activeRecordType, filteredRows),
    [activeRecordType, activeTab, filteredRows],
  )

  const amountTotals = useMemo(
    () => {
      const rowsForTotals = activeFile?.allRows ?? activeFile?.rows ?? []
      const filteredRowsForTotals = rowsForTotals.filter((row) => row.recordType === activeRecordType)
      
      return visibleColumns
        .filter((column) => AMOUNT_FIELD_PATTERN.test(column))
        .map((column) => {
          const numericValues = filteredRowsForTotals
            .map((row) => row.fields.find((field) => field.name === column)?.value ?? '')
            .map(parseNumericValue)
            .filter((value): value is number => value !== null)

          return {
            column,
            total: numericValues.reduce((sum, value) => sum + value, 0),
            valuesCount: numericValues.length,
          }
        })
        .filter((entry) => entry.valuesCount > 0)
    },
    [activeFile?.allRows, activeFile?.rows, activeRecordType, visibleColumns],
  )

  const detailFilter = detailFilterByTab[activeTab] ?? ''
  const filteredDetailFields = useMemo(() => {
    if (!selectedRow) {
      return []
    }

    const normalizedFilter = detailFilter.trim().toLowerCase()

    if (!normalizedFilter) {
      return selectedRow.fields
    }

    return selectedRow.fields.filter((field) => field.name.toLowerCase().includes(normalizedFilter))
  }, [detailFilter, selectedRow])

  function handleExportXlsx() {
    if (!activeFile) {
      return
    }

    try {
      const outputName = exportParsedTsvToWorkbook(activeFile)
      setNotice(`Exportado ${outputName} con una hoja por sección.`)
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Error desconocido al exportar el Excel.'
      setNotice(message)
    }
  }

  async function processFile(file: File, startLine?: number, endLine?: number) {
    setIsLoading(true)

    try {
      const parsedFile = await parseRdrTsv(file, startLine, endLine)

      setFilesByType((current) => {
        if (parsedFile.messageType === 'RevenueSummary' || parsedFile.messageType === 'RevenueDetails') {
          return { ...current, [parsedFile.messageType]: parsedFile }
        }

        if (parsedFile.messageType === 'RevenueReport') {
          return { ...current, RevenueReport: parsedFile }
        }

        return current
      })

      if (parsedFile.messageType === 'RevenueSummary' || parsedFile.messageType === 'RevenueDetails') {
        const firstRecordType = Object.keys(parsedFile.rowCounts)[0]
        const firstRow = parsedFile.rows.find((row) => row.recordType === firstRecordType)

        setRecordTypeByTab((current) => ({ ...current, [parsedFile.messageType]: firstRecordType }))
        setSelectedLineByTab((current) => ({ ...current, [parsedFile.messageType]: firstRow?.lineNumber }))
        setActiveTab(parsedFile.messageType)
        
        const rangeInfo = startLine && endLine ? ` (líneas ${startLine}-${endLine} de ${parsedFile.totalLineCount})` : ''
        setNotice(`Cargado ${file.name}${rangeInfo} como ${parsedFile.messageType}.`)
      } else if (parsedFile.messageType === 'RevenueReport') {
        setActiveTab('RevenueReport')
        setNotice(`Se ha detectado ${file.name} como RevenueReport, pero esa vista aún está pendiente.`)
      } else {
        setNotice(`No se ha podido identificar ${file.name}. Revisa los tipos de registro del TSV.`)
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Error desconocido al procesar el fichero.'
      setNotice(message)
    } finally {
      setIsLoading(false)
    }
  }

  async function handleFileSelection(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]

    if (!file) {
      return
    }

    // Leer primero para saber cuántas líneas tiene
    try {
      const text = await file.text()
      const lineCount = text.split('\n').filter((line) => line.trim().length > 0).length

      if (lineCount > LINE_LIMIT_THRESHOLD) {
        // Mostrar diálogo para seleccionar rango
        setRangeDialog({
          isOpen: true,
          totalLines: lineCount,
          startLine: 1,
          endLine: Math.min(100, lineCount),
          pendingFile: file,
        })
      } else {
        // Cargar todo directamente
        await processFile(file)
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Error al leer el fichero.'
      setNotice(message)
    } finally {
      event.target.value = ''
    }
  }

  function handleRangeConfirm() {
    if (rangeDialog.pendingFile) {
      processFile(rangeDialog.pendingFile, rangeDialog.startLine, rangeDialog.endLine)
      setRangeDialog({ isOpen: false, totalLines: 0, startLine: 1, endLine: 100, pendingFile: null })
    }
  }

  function handleRangeCancel() {
    setRangeDialog({ isOpen: false, totalLines: 0, startLine: 1, endLine: 100, pendingFile: null })
  }

  return (
    <div className="app-shell">
      <header className="app-header">
        <div>
          <p className="eyebrow">RDR-R</p>
          <h1>RDR-R Reviewer</h1>
          <p className="subtitle">
            Revisa TSV de RevenueSummary y RevenueDetails con detección automática de registros y vista por filas.
          </p>
        </div>

        <div className="toolbar">
          <button
            type="button"
            className="primary-button secondary-button"
            onClick={handleExportXlsx}
            disabled={isLoading || !canExportActiveFile}
          >
            Exportar XLSX
          </button>
          <button type="button" className="primary-button" onClick={() => fileInputRef.current?.click()} disabled={isLoading}>
            {isLoading ? 'Procesando...' : 'Cargar TSV'}
          </button>
          <input ref={fileInputRef} type="file" accept=".tsv,text/tab-separated-values" onChange={handleFileSelection} hidden />
        </div>
      </header>

      <div className="notice">{notice}</div>

      {rangeDialog.isOpen && (
        <div className="dialog-overlay" onClick={handleRangeCancel}>
          <div className="dialog-content" onClick={(e) => e.stopPropagation()}>
            <h2>El archivo tiene {rangeDialog.totalLines} líneas</h2>
            <p>¿Deseas cargar todas las líneas o solo un rango específico?</p>
            
            <div className="dialog-buttons-group">
              <button
                type="button"
                className="primary-button"
                onClick={() => {
                  if (rangeDialog.pendingFile) {
                    processFile(rangeDialog.pendingFile)
                    setRangeDialog({ isOpen: false, totalLines: 0, startLine: 1, endLine: 100, pendingFile: null })
                  }
                }}
              >
                Cargar todo
              </button>
              <button type="button" className="secondary-button">
                Seleccionar rango
              </button>
            </div>

            <div className="dialog-range-inputs">
              <label>
                Desde línea:
                <input
                  type="number"
                  min="1"
                  max={rangeDialog.totalLines}
                  value={rangeDialog.startLine}
                  onChange={(e) =>
                    setRangeDialog((current) => ({ ...current, startLine: Math.max(1, parseInt(e.target.value) || 1) }))
                  }
                />
              </label>
              <label>
                Hasta línea:
                <input
                  type="number"
                  min="1"
                  max={rangeDialog.totalLines}
                  value={rangeDialog.endLine}
                  onChange={(e) =>
                    setRangeDialog((current) => ({
                      ...current,
                      endLine: Math.min(rangeDialog.totalLines, Math.max(rangeDialog.startLine, parseInt(e.target.value) || rangeDialog.startLine))
                    }))
                  }
                />
              </label>
            </div>

            <div className="dialog-range-info">
              <p>{rangeDialog.endLine - rangeDialog.startLine + 1} líneas seleccionadas de {rangeDialog.totalLines}</p>
              <p className="notice-info">Los totales se calcularán sobre TODO el fichero ({rangeDialog.totalLines} líneas)</p>
            </div>

            <div className="dialog-final-buttons">
              <button type="button" className="primary-button" onClick={handleRangeConfirm}>
                Cargar rango
              </button>
              <button type="button" className="secondary-button" onClick={handleRangeCancel}>
                Cancelar
              </button>
            </div>
          </div>
        </div>
      )}

      <nav className="tabs" aria-label="Tipos de mensaje">
        {TAB_ORDER.map((tab) => {
          const parsed = filesByType[tab]

          return (
            <button
              key={tab}
              type="button"
              className={`tab-button${activeTab === tab ? ' active' : ''}`}
              onClick={() => setActiveTab(tab)}
            >
              <span>{TAB_LABELS[tab]}</span>
              <span className="tab-status">{parsed ? `${parsed.rows.length} filas` : tab === 'RevenueReport' ? 'Pendiente' : 'Sin cargar'}</span>
            </button>
          )
        })}
      </nav>

      {activeTab === 'RevenueReport' ? (
        <section className="placeholder-card">
          <h2>RevenueReport</h2>
          <p>
            La estructura base para la tercera pestaña ya está preparada, pero en esta iteración solo se visualizan en detalle RevenueSummary y RevenueDetails.
          </p>
          {filesByType.RevenueReport && (
            <div className="summary-grid compact">
              <article className="summary-card">
                <span className="summary-label">Fichero detectado</span>
                <strong>{filesByType.RevenueReport.fileName}</strong>
              </article>
              <article className="summary-card">
                <span className="summary-label">Tipos de registro</span>
                <strong>{Object.keys(filesByType.RevenueReport.rowCounts).join(', ') || 'Sin datos'}</strong>
              </article>
            </div>
          )}
        </section>
      ) : !activeFile ? (
        <section className="placeholder-card">
          <h2>{TAB_LABELS[activeTab]}</h2>
          <p>No hay ningún TSV cargado en esta pestaña todavía.</p>
        </section>
      ) : (
        <main className="content-grid">
          <section className="panel main-panel">
            <div className="panel-header">
              <div>
                <h2>{activeFile.fileName}</h2>
                <p>Mensaje detectado: {activeFile.messageType}</p>
              </div>
            </div>

            <div className="summary-grid">
              <article className="summary-card">
                <span className="summary-label">Filas mostradas</span>
                <strong>{activeFile.rows.length}</strong>
              </article>
              <article className="summary-card">
                <span className="summary-label">Filas totales</span>
                <strong>{activeFile.totalLineCount ?? activeFile.rows.length}</strong>
              </article>
              <article className="summary-card">
                <span className="summary-label">Tipos de registro</span>
                <strong>{Object.keys(activeFile.rowCounts).length}</strong>
              </article>
              <article className="summary-card">
                <span className="summary-label">Incidencias</span>
                <strong>{activeFile.issues.length + activeFile.rows.reduce((count, row) => count + row.issues.length, 0)}</strong>
              </article>
            </div>

            <div className="record-type-bar">
              {Object.entries(activeFile.rowCounts).map(([recordType, count]) => (
                <button
                  key={recordType}
                  type="button"
                  className={`record-type-button${activeRecordType === recordType ? ' active' : ''}`}
                  onClick={() => {
                    setRecordTypeByTab((current) => ({ ...current, [activeTab]: recordType }))
                    const firstRow = activeFile.rows.find((row) => row.recordType === recordType)
                    setSelectedLineByTab((current) => ({ ...current, [activeTab]: firstRow?.lineNumber }))
                  }}
                >
                  {formatRecordLabel(recordType, count)}
                </button>
              ))}
            </div>

            <section className="totals-panel" aria-label="Sumatorios de importes">
              <div className="panel-header">
                <div>
                  <h3>Sumatorios de importes</h3>
                  <p>{activeRecordType ? `Totales calculados para ${activeRecordType} (de todo el fichero)` : 'Selecciona un tipo de registro'}</p>
                </div>
              </div>

              {amountTotals.length > 0 ? (
                <div className="totals-grid">
                  {amountTotals.map((entry) => (
                    <article key={entry.column} className="summary-card totals-card">
                      <span className="summary-label">{entry.column}</span>
                      <strong>{formatNumericTotal(entry.total)}</strong>
                      <span className="totals-meta">
                        {entry.valuesCount} {entry.valuesCount === 1 ? 'fila con valor' : 'filas con valor'}
                      </span>
                    </article>
                  ))}
                </div>
              ) : (
                <p className="empty-state">No se han detectado columnas de importe para el tipo de registro activo.</p>
              )}
            </section>

            <div className="table-wrapper">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Línea</th>
                    {visibleColumns.map((column) => (
                      <th key={column}>{column}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {filteredRows.map((row) => (
                    <tr
                      key={row.lineNumber}
                      className={selectedRow?.lineNumber === row.lineNumber ? 'selected' : ''}
                      onClick={() => setSelectedLineByTab((current) => ({ ...current, [activeTab]: row.lineNumber }))}
                    >
                      <td>{row.lineNumber}</td>
                      {visibleColumns.map((column) => (
                        <td key={`${row.lineNumber}-${column}`}>
                          {row.fields.find((field) => field.name === column)?.value ?? ''}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <aside className="panel detail-panel">
            <div className="panel-header">
              <div>
                <h2>Detalle de fila</h2>
                <p>{selectedRow ? `${selectedRow.recordType} en línea ${selectedRow.lineNumber}` : 'Sin fila seleccionada'}</p>
              </div>
            </div>

            {selectedRow ? (
              <>
                <div className="detail-filter-bar">
                  <input
                    type="text"
                    className="detail-filter-input"
                    placeholder="Filtrar campos por nombre (contains), por ejemplo PartyId"
                    value={detailFilter}
                    onChange={(event) =>
                      setDetailFilterByTab((current) => ({ ...current, [activeTab]: event.target.value }))
                    }
                  />
                  <span className="detail-filter-count">
                    {filteredDetailFields.length} / {selectedRow.fields.length} campos
                  </span>
                </div>

                <dl className="field-grid">
                  {filteredDetailFields.map((field) => (
                    <div key={`${selectedRow.lineNumber}-${field.name}`} className="field-card">
                      <dt>{field.name}</dt>
                      <dd>{field.value || <span className="empty-value">Vacío</span>}</dd>
                    </div>
                  ))}
                </dl>

                {filteredDetailFields.length === 0 && (
                  <p className="empty-state">No hay campos cuyo nombre contenga ese texto.</p>
                )}

                {selectedRow.issues.length > 0 && (
                  <section className="issues-card">
                    <h3>Incidencias de la fila</h3>
                    <ul>
                      {selectedRow.issues.map((issue) => (
                        <li key={`${selectedRow.lineNumber}-${issue}`}>{issue}</li>
                      ))}
                    </ul>
                  </section>
                )}
              </>
            ) : (
              <p className="empty-state">Selecciona una fila para inspeccionar todos sus campos.</p>
            )}

            {activeFile.issues.length > 0 && (
              <section className="issues-card">
                <h3>Incidencias del fichero</h3>
                <ul>
                  {activeFile.issues.map((issue) => (
                    <li key={issue}>{issue}</li>
                  ))}
                </ul>
              </section>
            )}
          </aside>
        </main>
      )}

      <footer className="app-footer">
        <span>Soportado ahora: {SUPPORTED_TABS.join(' y ')}</span>
        <span>Próximo paso natural: RevenueReport</span>
      </footer>
    </div>
  )
}

export default App
