import { useMemo, useState, useEffect } from 'react'
import { Icon } from '../../components/Icons'
import {
  Avatar,
  Badge,
  Button,
  Dropdown,
  Field,
  IconButton,
  MenuItem,
  Modal,
  RateCell,
  StatCard,
  useToast,
} from '../../components/ui'
import { PageHeader } from '../../components/Layout'
import StudentImportWizard from '../../components/teacher/StudentImportWizard'
import { useAppData } from '../../lib/data'
import { useAuth } from '../../lib/auth'
import {
  createStudent,
  enrollExistingStudent,
  searchStudentsToEnroll,
} from '../../lib/api/studentsApi'
import { downloadCsv, formatPct, riskMeta } from '../../lib/utils'
import { cn } from '../../lib/utils'

const PAGE_SIZE = 10

const emptyStudent = {
  first: '',
  last: '',
  email: '',
  number: '',
  classId: '',
  program: 'BSc',
  year: '1',
}

export default function TeacherStudents() {
  const toast = useToast()
  const { profile } = useAuth()
  const { data, refresh } = useAppData()
  const roster = data.students
  const classes = data.classes
  const [query, setQuery] = useState('')
  const [classFilter, setClassFilter] = useState('all')
  const [riskFilter, setRiskFilter] = useState('all')
  const [sort, setSort] = useState({ key: 'name', dir: 'asc' })
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState(new Set())
  const [addOpen, setAddOpen] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  const [saving, setSaving] = useState(false)
  const [form, setForm] = useState(emptyStudent)

  // Add Student modal state (Existing vs New)
  const [modalTab, setModalTab] = useState('existing') // 'existing' | 'new'
  const [targetClassId, setTargetClassId] = useState('')
  const [searchQuery, setSearchQuery] = useState('')
  const [searchResults, setSearchResults] = useState([])
  const [isSearching, setIsSearching] = useState(false)
  const [enrollingId, setEnrollingId] = useState(null)

  useEffect(() => {
    if (addOpen) {
      const defaultClass = (classFilter !== 'all' ? classFilter : classes[0]?.id) || ''
      setTargetClassId(defaultClass)
      setForm((cur) => ({ ...cur, classId: defaultClass }))
    }
  }, [addOpen, classFilter, classes])

  const filtered = useMemo(() => {
    const list = roster
      .filter((student) => (classFilter === 'all' ? true : student.classId === classFilter))
      .filter((student) => (riskFilter === 'all' ? true : student.risk === riskFilter))
      .filter((student) =>
        `${student.name} ${student.email} ${student.number} ${student.classCode}`
          .toLowerCase()
          .includes(query.trim().toLowerCase()),
      )

    return [...list].sort((a, b) => {
      const dir = sort.dir === 'asc' ? 1 : -1
      if (sort.key === 'attendance') return (a.attendance - b.attendance) * dir
      if (sort.key === 'class') return (a.classCode ?? '').localeCompare(b.classCode ?? '') * dir
      return a.name.localeCompare(b.name) * dir
    })
  }, [roster, classFilter, riskFilter, query, sort])

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const safePage = Math.min(page, totalPages)
  const rows = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE)

  const stats = useMemo(() => {
    const average = roster.length ? roster.reduce((sum, student) => sum + student.attendance, 0) / roster.length : 0
    return {
      total: roster.length,
      average: average.toFixed(1),
      atRisk: roster.filter((student) => student.risk === 'at_risk' || student.risk === 'critical').length,
      perfect: roster.filter((student) => student.attendance >= 98).length,
    }
  }, [roster])

  const resetFilters = (setter, value) => {
    setter(value)
    setPage(1)
  }

  const toggleSort = (key) => {
    setSort((current) =>
      current.key === key ? { key, dir: current.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'asc' },
    )
  }

  const toggleRow = (id) => {
    setSelected((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const togglePage = () => {
    const pageIds = rows.map((row) => row.id)
    const allSelected = pageIds.every((id) => selected.has(id))
    setSelected((current) => {
      const next = new Set(current)
      pageIds.forEach((id) => (allSelected ? next.delete(id) : next.add(id)))
      return next
    })
  }

  const exportRows = (list = filtered) => {
    downloadCsv(
      'classtrack-students.csv',
      list.map((student) => ({
        Student: student.name,
        Email: student.email,
        'Student ID': student.number,
        Class: student.classCode,
        Program: student.program,
        Year: student.year,
        Attendance: formatPct(student.attendance),
        Absences: student.absences,
        Status: riskMeta[student.risk]?.label ?? student.risk,
      })),
    )
    toast({ title: 'Export ready', text: `${list.length} student records downloaded.` })
  }

  const updateForm = (key, value) => setForm((current) => ({ ...current, [key]: value }))

  const handleSearch = async (term) => {
    setSearchQuery(term)
    if (!profile?.institution_id) return
    const clean = term.trim()
    if (clean.length < 2) {
      setSearchResults([])
      return
    }
    setIsSearching(true)
    try {
      const results = await searchStudentsToEnroll(profile.institution_id, clean, targetClassId)
      setSearchResults(results)
    } catch (err) {
      console.error(err)
    } finally {
      setIsSearching(false)
    }
  }

  const handleEnrollExisting = async (student) => {
    if (!profile?.institution_id) return
    const effectiveClass = targetClassId || form.classId || classes[0]?.id
    if (!effectiveClass) {
      toast({ type: 'error', title: 'Target class required', text: 'Please select a class to enroll the student into.' })
      return
    }
    setEnrollingId(student.student_id || student.profile_id)
    try {
      await enrollExistingStudent({
        institutionId: profile.institution_id,
        classId: effectiveClass,
        studentId: student.student_id,
        profileId: student.profile_id,
      })
      await refresh()
      toast({
        title: 'Student enrolled',
        text: `${student.first_name} ${student.last_name} was enrolled into the class.`
      })
      setAddOpen(false)
      setSearchQuery('')
      setSearchResults([])
    } catch (err) {
      toast({
        type: 'error',
        title: 'Enrollment failed',
        text: err?.message || 'Could not enroll student.'
      })
    } finally {
      setEnrollingId(null)
    }
  }

  const handleCreateNewStudent = async (event) => {
    event?.preventDefault?.()
    if (!profile?.institution_id) return
    const effectiveClass = targetClassId || form.classId || classes[0]?.id
    if (!effectiveClass) {
      toast({ type: 'error', title: 'Class required', text: 'Please select a class for the student.' })
      return
    }
    if (!form.first.trim() || !form.last.trim() || !form.email.trim()) {
      toast({ type: 'error', title: 'Missing details', text: 'First name, last name and email are required.' })
      return
    }
    setSaving(true)
    try {
      await createStudent({
        institutionId: profile.institution_id,
        firstName: form.first.trim(),
        lastName: form.last.trim(),
        email: form.email.trim(),
        studentNumber: form.number.trim(),
        program: form.program || 'BSc',
        yearLevel: Number(form.year) || 1,
        classId: effectiveClass,
      })
      await refresh()
      setForm(emptyStudent)
      setAddOpen(false)
      setPage(1)
      toast({
        title: 'Student created & enrolled',
        text: `${form.first} ${form.last} was created as an academic record and enrolled in the class.`
      })
    } catch (error) {
      toast({ type: 'error', title: 'Could not create student', text: error?.message || 'Please try again.' })
    } finally {
      setSaving(false)
    }
  }

  const pageNumbers = useMemo(() => {
    if (totalPages <= 6) return Array.from({ length: totalPages }, (_, index) => index + 1)
    const start = Math.max(1, Math.min(safePage - 2, totalPages - 4))
    return Array.from({ length: 5 }, (_, index) => start + index)
  }, [safePage, totalPages])

  return (
    <>
      <PageHeader
        eyebrow="Roster management"
        title="Students"
        subtitle={`Search, import and manage ${roster.length} students across your classes.`}
        actions={
          <>
            <Button icon="download" onClick={() => exportRows()}>
              Export
            </Button>
            <Button icon="upload" onClick={() => setImportOpen(true)}>
              Import
            </Button>
            <Button variant="primary" icon="userPlus" onClick={() => setAddOpen(true)}>
              Add student
            </Button>
          </>
        }
      />

      <div className="grid grid-4">
        <StatCard label="Total students" value={stats.total} icon="users" tone="blue" sub="this term" />
        <StatCard label="Average attendance" value={stats.average} suffix="%" icon="chart" tone="green" sub="live average" />
        <StatCard label="At-risk students" value={stats.atRisk} icon="alertTriangle" tone="red" sub="below 75%" />
        <StatCard label="Perfect attendance" value={stats.perfect} icon="checkCircle" tone="purple" sub="98% and above" />
      </div>

      <section className="card mt-20">
        <div className="card__body--tight" style={{ padding: '14px 16px', borderBottom: '1px solid var(--border)' }}>
          <div className="toolbar">
            <div className="search-field" style={{ maxWidth: 300 }}>
              <Icon name="search" size={15} />
              <input
                className="input"
                placeholder="Search name, email or student ID…"
                value={query}
                onChange={(event) => resetFilters(setQuery, event.target.value)}
              />
            </div>
            <select
              className="select"
              style={{ width: 170 }}
              value={classFilter}
              onChange={(event) => resetFilters(setClassFilter, event.target.value)}
              aria-label="Filter by class"
            >
              <option value="all">All classes</option>
              {classes.filter((item) => item.status === 'active').map((item) => (
                <option key={item.id} value={item.id}>{item.code} · {item.title}</option>
              ))}
            </select>
            <select
              className="select"
              style={{ width: 150 }}
              value={riskFilter}
              onChange={(event) => resetFilters(setRiskFilter, event.target.value)}
              aria-label="Filter by status"
            >
              <option value="all">All statuses</option>
              <option value="healthy">Healthy</option>
              <option value="watch">Watch</option>
              <option value="at_risk">At risk</option>
              <option value="critical">Critical</option>
            </select>
            <span className="toolbar__spacer" />
            <span className="tiny muted">{filtered.length} results</span>
            <Button
              size="sm"
              variant="ghost"
              icon="filter"
              onClick={() => {
                setQuery('')
                setClassFilter('all')
                setRiskFilter('all')
                setPage(1)
              }}
            >
              Reset
            </Button>
          </div>
        </div>

        {selected.size > 0 && (
          <div style={{ padding: '10px 16px', background: 'var(--blue-50)', borderBottom: '1px solid var(--blue-100)' }}>
            <div className="row row--between row--wrap">
              <span className="small strong" style={{ color: 'var(--blue-700)' }}>
                {selected.size} student{selected.size > 1 ? 's' : ''} selected
              </span>
              <div className="row" style={{ gap: 6 }}>
                <Button
                  size="sm"
                  variant="soft"
                  icon="download"
                  onClick={() => exportRows(roster.filter((student) => selected.has(student.id)))}
                >
                  Export selected
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>
                  Clear
                </Button>
              </div>
            </div>
          </div>
        )}

        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th style={{ width: 40 }}>
                  <input
                    type="checkbox"
                    className="checkbox"
                    aria-label="Select page"
                    checked={rows.length > 0 && rows.every((row) => selected.has(row.id))}
                    onChange={togglePage}
                  />
                </th>
                <th className="sortable" onClick={() => toggleSort('name')}>
                  <span className="th-inner">
                    Student
                    <Icon name={sort.key === 'name' && sort.dir === 'desc' ? 'chevronDown' : 'chevronUp'} size={12} />
                  </span>
                </th>
                <th>Student ID</th>
                <th className="sortable" onClick={() => toggleSort('class')}>
                  <span className="th-inner">
                    Class
                    <Icon name={sort.key === 'class' && sort.dir === 'desc' ? 'chevronDown' : 'chevronUp'} size={12} />
                  </span>
                </th>
                <th>Program</th>
                <th className="sortable" onClick={() => toggleSort('attendance')}>
                  <span className="th-inner">
                    Attendance
                    <Icon name={sort.key === 'attendance' && sort.dir === 'desc' ? 'chevronDown' : 'chevronUp'} size={12} />
                  </span>
                </th>
                <th>Absences</th>
                <th>Status</th>
                <th>Last activity</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((student) => (
                <tr key={student.id} className={selected.has(student.id) ? 'is-selected' : ''}>
                  <td>
                    <input
                      type="checkbox"
                      className="checkbox"
                      aria-label={`Select ${student.name}`}
                      checked={selected.has(student.id)}
                      onChange={() => toggleRow(student.id)}
                    />
                  </td>
                  <td>
                    <div className="user-cell">
                      <Avatar name={student.name} size="sm" color={student.color} />
                      <div>
                        <div className="user-cell__name">{student.name}</div>
                        <div className="user-cell__sub">{student.email}</div>
                      </div>
                    </div>
                  </td>
                  <td className="mono cell-muted">{student.number}</td>
                  <td>
                    <span className="class-code" style={{ background: 'var(--surface-2)', color: 'var(--slate-600)' }}>
                      {student.classCode}
                    </span>
                  </td>
                  <td>
                    <div className="cell-strong" style={{ fontWeight: 550 }}>{student.program}</div>
                    <div className="cell-muted">Year {student.year}</div>
                  </td>
                  <td><RateCell value={student.attendance} /></td>
                  <td>
                    <span className={student.absences > 4 ? 'strong' : ''} style={{ color: student.absences > 4 ? 'var(--red)' : undefined }}>
                      {student.absences}
                    </span>
                  </td>
                  <td>
                    <Badge tone={riskMeta[student.risk]?.tone ?? 'slate'} dot>
                      {riskMeta[student.risk]?.label ?? student.risk}
                    </Badge>
                  </td>
                  <td className="cell-muted">{student.lastSeen}</td>
                  <td>
                    <div className="table-actions">
                      <IconButton
                        icon="eye"
                        label={`View ${student.name}`}
                        onClick={() =>
                          toast({ type: 'info', title: student.name, text: `${student.classCode} · ${formatPct(student.attendance)} attendance` })
                        }
                      />
                      <Dropdown trigger={<IconButton icon="more" label="Student actions" />}>
                        <MenuItem icon="eye" onClick={() => toast({ type: 'info', title: 'Opening student profile' })}>
                          View profile
                        </MenuItem>
                        <MenuItem icon="edit" onClick={() => toast({ type: 'info', title: 'Edit student' })}>
                          Edit details
                        </MenuItem>
                        <MenuItem icon="mail" onClick={() => toast({ title: 'Reminder sent', text: `A nudge was sent to ${student.email}.` })}>
                          Send reminder
                        </MenuItem>
                        <div className="menu-sep" />
                        <MenuItem icon="trash" danger onClick={() => toast({ type: 'error', title: 'Enrollment removal requires confirmation' })}>
                          Remove from class
                        </MenuItem>
                      </Dropdown>
                    </div>
                  </td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan="10">
                    <div className="empty-state" style={{ padding: '34px 20px' }}>
                      <div className="empty-state__icon">
                        <Icon name="search" size={22} />
                      </div>
                      <h3>No students match your filters</h3>
                      <p>Try another search term or reset the filters.</p>
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="table-footer">
          <span>
            Showing {filtered.length === 0 ? 0 : (safePage - 1) * PAGE_SIZE + 1}–
            {Math.min(safePage * PAGE_SIZE, filtered.length)} of {filtered.length} students
          </span>
          <div className="pagination">
            <button
              type="button"
              className="page-btn"
              disabled={safePage === 1}
              onClick={() => setPage(safePage - 1)}
              aria-label="Previous page"
            >
              <Icon name="chevronLeft" size={14} />
            </button>
            {pageNumbers.map((number) => (
              <button
                key={number}
                type="button"
                className={cn('page-btn', number === safePage && 'is-active')}
                onClick={() => setPage(number)}
              >
                {number}
              </button>
            ))}
            <button
              type="button"
              className="page-btn"
              disabled={safePage === totalPages}
              onClick={() => setPage(safePage + 1)}
              aria-label="Next page"
            >
              <Icon name="chevronRight" size={14} />
            </button>
          </div>
        </div>
      </section>

      <Modal
        open={addOpen}
        onClose={() => {
          setAddOpen(false)
          setSearchQuery('')
          setSearchResults([])
        }}
        title="Add a student"
        subtitle="Enroll an existing registered student or create a new student record."
        icon="userPlus"
        footer={null}
      >
        <div style={{ marginBottom: 16 }}>
          <div className="filter-tabs" style={{ display: 'flex', width: '100%', marginBottom: 16 }}>
            <button
              type="button"
              className={cn('filter-tab', modalTab === 'existing' && 'is-active')}
              onClick={() => setModalTab('existing')}
              style={{ flex: 1, textAlign: 'center', justifyContent: 'center' }}
            >
              <Icon name="search" size={13} style={{ marginRight: 6 }} />
              Add Existing Student
            </button>
            <button
              type="button"
              className={cn('filter-tab', modalTab === 'new' && 'is-active')}
              onClick={() => setModalTab('new')}
              style={{ flex: 1, textAlign: 'center', justifyContent: 'center' }}
            >
              <Icon name="userPlus" size={13} style={{ marginRight: 6 }} />
              Create New Student
            </button>
          </div>

          <Field label="Target class to enroll into" full>
            <select
              className="select"
              value={targetClassId || form.classId || classes[0]?.id || ''}
              onChange={(e) => {
                setTargetClassId(e.target.value)
                updateForm('classId', e.target.value)
              }}
            >
              {classes.map((cls) => (
                <option key={cls.id} value={cls.id}>
                  {cls.code} · {cls.title}
                </option>
              ))}
            </select>
          </Field>
        </div>

        {modalTab === 'existing' ? (
          <div>
            <Field label="Search registered student" hint="Search by institutional email, name, or student number" full>
              <div style={{ position: 'relative' }}>
                <input
                  className="input"
                  style={{ paddingLeft: 34 }}
                  placeholder="e.g. youssef@gmail.com or STU-1234"
                  value={searchQuery}
                  onChange={(e) => handleSearch(e.target.value)}
                />
                <Icon
                  name="search"
                  size={15}
                  className="muted"
                  style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)' }}
                />
              </div>
            </Field>

            {isSearching && (
              <p className="tiny muted mt-10" style={{ textAlign: 'center' }}>Searching student directory…</p>
            )}

            {!isSearching && searchQuery.trim().length >= 2 && searchResults.length === 0 && (
              <div className="empty-state" style={{ padding: '24px 0' }}>
                <p className="tiny muted">No registered student found with this search.</p>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setModalTab('new')
                    if (searchQuery.includes('@')) {
                      updateForm('email', searchQuery.trim())
                    }
                  }}
                  style={{ marginTop: 8 }}
                >
                  Create "{searchQuery.trim()}" as a new student →
                </Button>
              </div>
            )}

            {searchResults.length > 0 && (
              <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 260, overflowY: 'auto' }}>
                {searchResults.map((item, idx) => (
                  <div
                    key={item.student_id || item.profile_id || idx}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '10px 12px',
                      borderRadius: 8,
                      border: '1px solid var(--border-color, #E2E8F0)',
                      background: 'var(--card-bg, #FFFFFF)',
                      gap: 12
                    }}
                  >
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div className="row" style={{ gap: 6, alignItems: 'center' }}>
                        <span className="strong" style={{ fontSize: 13 }}>{item.first_name} {item.last_name}</span>
                        {item.has_account && <Badge tone="blue">Account</Badge>}
                        {item.already_enrolled ? (
                          <Badge tone="green">Enrolled</Badge>
                        ) : item.current_class_name ? (
                          <Badge tone="amber">In {item.current_class_name}</Badge>
                        ) : (
                          <Badge tone="slate">Unenrolled</Badge>
                        )}
                      </div>
                      <div className="tiny muted" style={{ marginTop: 2 }}>
                        {item.email} {item.student_number ? `· ${item.student_number}` : ''} · {item.program} (Yr {item.year_level})
                      </div>
                    </div>

                    <Button
                      size="sm"
                      variant={item.already_enrolled ? 'ghost' : 'primary'}
                      disabled={item.already_enrolled || enrollingId === (item.student_id || item.profile_id)}
                      onClick={() => handleEnrollExisting(item)}
                    >
                      {item.already_enrolled
                        ? 'Enrolled'
                        : enrollingId === (item.student_id || item.profile_id)
                        ? 'Enrolling…'
                        : item.current_class_name
                        ? 'Transfer'
                        : 'Enroll'}
                    </Button>
                  </div>
                ))}
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 20 }}>
              <Button variant="ghost" onClick={() => setAddOpen(false)}>Close</Button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleCreateNewStudent}>
            <div className="info-banner info-banner--blue" style={{ marginBottom: 14, fontSize: 12 }}>
              Creates an academic record without an account. When the student later registers with this email, their account will automatically link to this record and preserve attendance.
            </div>

            <div className="form-grid">
              <Field label="First name">
                <input
                  className="input"
                  value={form.first}
                  onChange={(e) => updateForm('first', e.target.value)}
                  required
                />
              </Field>
              <Field label="Last name">
                <input
                  className="input"
                  value={form.last}
                  onChange={(e) => updateForm('last', e.target.value)}
                  required
                />
              </Field>
              <Field label="Institutional email" full>
                <input
                  className="input"
                  type="email"
                  placeholder="sara.student@example.edu"
                  value={form.email}
                  onChange={(e) => updateForm('email', e.target.value)}
                  required
                />
              </Field>
              <Field label="Student number" hint="Leave blank to auto-generate">
                <input
                  className="input"
                  placeholder="e.g. STU-2026-0042"
                  value={form.number}
                  onChange={(e) => updateForm('number', e.target.value)}
                />
              </Field>
              <Field label="Year level">
                <select
                  className="select"
                  value={form.year}
                  onChange={(e) => updateForm('year', e.target.value)}
                >
                  {[1, 2, 3, 4, 5].map((year) => (
                    <option key={year} value={year}>Year {year}</option>
                  ))}
                </select>
              </Field>
              <Field label="Program" full>
                <input
                  className="input"
                  value={form.program}
                  onChange={(e) => updateForm('program', e.target.value)}
                  required
                />
              </Field>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 20 }}>
              <Button variant="ghost" type="button" onClick={() => setAddOpen(false)}>Cancel</Button>
              <Button variant="primary" icon="plus" disabled={saving} type="submit">
                {saving ? 'Creating…' : 'Create & Enroll Student'}
              </Button>
            </div>
          </form>
        )}
      </Modal>

      <StudentImportWizard
        open={importOpen}
        onClose={() => setImportOpen(false)}
        classId={classFilter === 'all' ? null : classFilter}
        onImported={() => void refresh()}
      />
    </>
  )
}
