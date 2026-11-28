import { useEffect, useState } from 'react'
import { Icon } from '../../components/Icons'
import { Badge, Button, Field, Modal, useToast } from '../../components/ui'
import { useAuth } from '../../lib/auth'
import { commitStudentImport, listStudentsByInstitution } from '../../lib/api/studentsApi'
import { mapStudentRows, readStudentWorkbook, validateStudentRows, type RawStudentRow } from '../../lib/excelImport'
import type { ImportRow } from '../../lib/types'

interface StudentImportWizardProps {
  open: boolean
  onClose: () => void
  classId?: string | null
  onImported?: () => void
}

export default function StudentImportWizard({ open, onClose, classId, onImported }: StudentImportWizardProps) {
  const toast = useToast()
  const { profile } = useAuth()
  const [fileName, setFileName] = useState('')
  const [rows, setRows] = useState<ImportRow[]>([])
  const [valid, setValid] = useState(0)
  const [errors, setErrors] = useState(0)
  const [warnings, setWarnings] = useState(0)
  const [errorReport, setErrorReport] = useState<Array<{ rowNumber: number; issues: string[] }>>([])
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [editing, setEditing] = useState<ImportRow | null>(null)
  const [draft, setDraft] = useState<ImportRow | null>(null)

  const [existingEmails, setExistingEmails] = useState<Set<string>>(new Set())
  const [existingNumbers, setExistingNumbers] = useState<Set<string>>(new Set())

  useEffect(() => {
    if (!open || !profile?.institution_id) return
    let active = true
    void listStudentsByInstitution(profile.institution_id).then((students) => {
      if (!active) return
      setExistingEmails(new Set(students.map((student) => student.email.toLowerCase())))
      setExistingNumbers(new Set(students.map((student) => student.student_number)))
    }).catch(() => undefined)
    return () => {
      active = false
    }
  }, [open, profile?.institution_id])

  if (!open) return null

  const handleFile = async (file: File | undefined) => {
    if (!file) return
    setLoading(true)
    setErrorReport([])
    try {
      const rawRows: RawStudentRow[] = await readStudentWorkbook(file)
      const mapped = mapStudentRows(rawRows)
      const preview = validateStudentRows(mapped, existingEmails, existingNumbers)
      setRows(preview.rows)
      setValid(preview.valid)
      setErrors(preview.errors)
      setWarnings(preview.warnings)
      setErrorReport(preview.errorReport)
      setFileName(file.name)
    } catch (error) {
      toast({ type: 'error', title: 'Import failed', text: error instanceof Error ? error.message : 'Workbook could not be read.' })
    } finally {
      setLoading(false)
    }
  }

  const saveEdit = () => {
    if (!draft) return
    const parsed: ImportRow = { ...draft, status: 'valid', issues: [] }
    setRows((current) => current.map((row) => (row.rowNumber === parsed.rowNumber ? parsed : row)))
    setEditing(null)
    setDraft(null)
  }

  const commit = async () => {
    const validRows = rows.filter((row) => row.status === 'valid')
    if (validRows.length === 0) {
      toast({ type: 'error', title: 'Nothing to import', text: 'Correct the invalid rows before committing.' })
      return
    }

    setSaving(true)
    try {
      const result = await commitStudentImport({
        institutionId: profile?.institution_id ?? '',
        classId: classId ?? null,
        rows: validRows,
      })
      toast({ title: 'Roster imported', text: `${result.length} students committed.` })
      setRows([])
      setValid(0)
      setErrors(0)
      setWarnings(0)
      setErrorReport([])
      onImported?.()
      onClose()
    } catch (error) {
      toast({ type: 'error', title: 'Import failed', text: error instanceof Error ? error.message : 'Commit failed.' })
    } finally {
      setSaving(false)
    }
  }

  const previewRows = rows.slice(0, 8)

  return (
    <Modal open={open} onClose={onClose} title="Import students" subtitle="Upload an Excel or CSV roster, review and validate it, then commit." icon="upload" width="wide">
      {rows.length === 0 && !loading ? (
        <>
          <button type="button" className="dropzone w-full" onClick={() => document.getElementById('classtrack-student-import')?.click()}>
            <div className="dropzone__icon">
              <Icon name="upload" size={21} />
            </div>
            <div className="dropzone__title">Drop your roster file here, or browse</div>
            <div className="dropzone__text">Excel (.xlsx) or CSV up to 5 MB · 500 rows maximum</div>
            <div className="dropzone__formats">.XLSX · .CSV</div>
          </button>
          <input
            id="classtrack-student-import"
            type="file"
            accept=".xlsx,.xls,.csv"
            style={{ display: 'none' }}
            onChange={(event) => {
              const file = event.target.files?.[0]
              if (file) void handleFile(file)
              event.target.value = ''
            }}
          />
          <div className="info-banner mt-16">
            <Icon name="info" size={15} className="info-banner__icon" />
            Required columns: first name, last name, email. Duplicate emails and student numbers are detected.
          </div>
        </>
      ) : (
        <>
          <div className="row row--between" style={{ padding: '10px 12px', border: '1px solid var(--border)', borderRadius: 10, background: 'var(--surface-3)' }}>
            <div className="row" style={{ gap: 9 }}>
              <span className="stat-card__icon stat-card__icon--green" style={{ width: 32, height: 32 }}>
                <Icon name="sheet" size={16} />
              </span>
              <div>
                <div className="small strong">{fileName || 'Roster workbook'}</div>
                <div className="tiny muted">{rows.length} rows · validated</div>
              </div>
            </div>
            <Badge tone={errors > 0 ? 'red' : warnings > 0 ? 'amber' : 'green'} dot>
              {errors > 0 ? `${errors} errors` : warnings > 0 ? `${warnings} warnings` : 'Valid'}
            </Badge>
          </div>

          <div className="grid grid-3 mt-16" style={{ gap: 10 }}>
            <div className="card" style={{ padding: 12 }}>
              <div className="mini-label">Valid</div>
              <div className="stat-card__value" style={{ fontSize: 21, color: 'var(--green)' }}>{valid}</div>
            </div>
            <div className="card" style={{ padding: 12 }}>
              <div className="mini-label">Warnings</div>
              <div className="stat-card__value" style={{ fontSize: 21, color: 'var(--amber)' }}>{warnings}</div>
            </div>
            <div className="card" style={{ padding: 12 }}>
              <div className="mini-label">Errors</div>
              <div className="stat-card__value" style={{ fontSize: 21, color: 'var(--red)' }}>{errors}</div>
            </div>
          </div>

          <div className="table-wrap mt-16" style={{ border: '1px solid var(--border)', borderRadius: 10 }}>
            <table className="data-table" style={{ minWidth: 620 }}>
              <thead>
                <tr>
                  <th>Row</th>
                  <th>First</th>
                  <th>Last</th>
                  <th>Email</th>
                  <th>Number</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {previewRows.map((row) => (
                  <tr key={`${row.rowNumber}-${row.email}`}>
                    <td className="mono cell-muted">{row.rowNumber}</td>
                    <td>{row.first_name}</td>
                    <td>{row.last_name}</td>
                    <td className="cell-muted">{row.email}</td>
                    <td className="mono cell-muted">{row.student_number || '—'}</td>
                    <td>
                      <div className="row" style={{ gap: 8, alignItems: 'center' }}>
                        <Badge tone={row.status === 'valid' ? 'green' : row.status === 'warning' ? 'amber' : 'red'}>{row.status}</Badge>
                        {row.status !== 'valid' && (
                          <button
                            type="button"
                            className="card-link"
                            style={{ border: 0, background: 'none', padding: 0 }}
                            onClick={() => {
                              setEditing(row)
                              setDraft({ ...row })
                            }}
                          >
                            Edit
                          </button>
                        )}
                      </div>
                      {row.issues.length > 0 && <div className="tiny muted" style={{ color: 'var(--red)', marginTop: 4 }}>{row.issues.join(', ')}</div>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {errorReport.length > 0 && (
            <div className="info-banner mt-16" style={{ borderColor: 'var(--red)' }}>
              <Icon name="alertTriangle" size={15} className="info-banner__icon" style={{ color: 'var(--red)' }} />
              <div>
                <strong>{errorReport.length} row(s) need attention before commit.</strong>
                <div className="tiny muted">{errorReport.map((item) => `${item.rowNumber}: ${item.issues.join('; ')}`).join(' · ')}</div>
              </div>
            </div>
          )}

          <div className="row row--between mt-16">
            <Button variant="ghost" onClick={onClose}>Cancel</Button>
            <Button variant="primary" icon="check" disabled={saving || valid === 0} onClick={() => void commit()}>
              {saving ? 'Committing…' : `Commit ${valid} student${valid === 1 ? '' : 's'}`}
            </Button>
          </div>
        </>
      )}

      <Modal
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        title="Correct imported row"
        subtitle={`Excel row ${editing?.rowNumber ?? ''}`}
        icon="edit"
        footer={
          <>
            <Button variant="ghost" onClick={() => setEditing(null)}>Cancel</Button>
            <Button variant="primary" icon="check" onClick={saveEdit}>Save correction</Button>
          </>
        }
      >
        {draft && (
          <div className="form-grid">
            <Field label="First name">
              <input className="input" value={draft.first_name} onChange={(event) => setDraft({ ...draft, first_name: event.target.value })} />
            </Field>
            <Field label="Last name">
              <input className="input" value={draft.last_name} onChange={(event) => setDraft({ ...draft, last_name: event.target.value })} />
            </Field>
            <Field label="Email">
              <input className="input" type="email" value={draft.email} onChange={(event) => setDraft({ ...draft, email: event.target.value })} />
            </Field>
            <Field label="Student number">
              <input className="input" value={draft.student_number} onChange={(event) => setDraft({ ...draft, student_number: event.target.value })} />
            </Field>
            <Field label="Program">
              <input className="input" value={draft.program} onChange={(event) => setDraft({ ...draft, program: event.target.value })} />
            </Field>
            <Field label="Year level">
              <input className="input" type="number" min={1} max={8} value={draft.year_level} onChange={(event) => setDraft({ ...draft, year_level: Number(event.target.value) || 1 })} />
            </Field>
          </div>
        )}
      </Modal>
    </Modal>
  )
}
