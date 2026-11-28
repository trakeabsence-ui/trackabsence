import * as XLSX from 'xlsx'
import { studentImportRowSchema, type StudentImportRow } from './validation'
import type { ImportRow, ImportRowStatus } from './types'

export interface RawStudentRow {
  rowNumber: number
  values: Record<string, unknown>
}

export interface StudentImportPreview {
  rows: ImportRow[]
  valid: number
  warnings: number
  errors: number
  errorReport: Array<{ rowNumber: number; issues: string[] }>
}

function toText(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  return String(value).trim()
}

export async function readStudentWorkbook(file: File): Promise<RawStudentRow[]> {
  const buffer = await file.arrayBuffer()
  const workbook = XLSX.read(buffer, { type: 'array' })
  const sheetName = workbook.SheetNames[0]
  if (!sheetName) throw new Error('The workbook has no sheets')
  const sheet = workbook.Sheets[sheetName]
  const grid = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '' })
  const headers = ((grid[0] ?? []) as unknown[]).map((header) => toText(header).toLowerCase().replace(/\s+/g, '_'))

  return (grid.slice(1) as unknown[][]).map((row, index) => {
    const values: Record<string, unknown> = {}
    headers.forEach((header, columnIndex) => {
      values[header] = row[columnIndex] ?? ''
    })
    return { rowNumber: index + 2, values }
  })
}

export function mapStudentRows(rawRows: RawStudentRow[]): StudentImportRow[] {
  return rawRows.map((raw) => ({
    first_name: toText(raw.values.first_name),
    last_name: toText(raw.values.last_name),
    email: toText(raw.values.email).toLowerCase(),
    student_number: toText(raw.values.student_number),
    program: toText(raw.values.program),
    year_level: Number(toText(raw.values.year_level || raw.values.year)) || 1,
  }))
}

export function validateStudentRows(rows: StudentImportRow[], existingEmails: Set<string> = new Set(), existingNumbers: Set<string> = new Set()): StudentImportPreview {
  const previews: ImportRow[] = []
  const seenEmails = new Set<string>()
  const seenNumbers = new Set<string>()

  for (const row of rows) {
    const issues: string[] = []
    const parsed = studentImportRowSchema.safeParse(row)

    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        issues.push(issue.message)
      }
    }

    const emailKey = row.email.trim().toLowerCase()
    const numberKey = row.student_number.trim()
    if (emailKey) {
      if (seenEmails.has(emailKey) || existingEmails.has(emailKey)) issues.push('Duplicate email')
      seenEmails.add(emailKey)
    }
    if (numberKey) {
      if (seenNumbers.has(numberKey) || existingNumbers.has(numberKey)) issues.push('Duplicate student number')
      seenNumbers.add(numberKey)
    }

    const status: ImportRowStatus = issues.length > 0 ? 'error' : 'valid'
    previews.push({ ...row, status, issues })

    if (!parsed.success) continue
  }

  const valid = previews.filter((row) => row.status === 'valid').length
  const errors = previews.filter((row) => row.status === 'error').length
  const warnings = previews.filter((row) => row.status === 'warning').length
  const errorReport = previews
    .filter((row) => row.status === 'error')
    .map((row) => ({ rowNumber: row.rowNumber, issues: row.issues }))

  return { rows: previews, valid, warnings, errors, errorReport }
}
