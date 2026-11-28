import { useEffect, useState } from 'react'
import { Icon } from '../../components/Icons'
import { Badge, Button, Field, Modal, useToast } from '../../components/ui'
import { PageHeader } from '../../components/Layout'
import { createClass, getActiveTerm, listClasses } from '../../lib/api/classesApi'
import { useAuth } from '../../lib/auth'
import { useAppData } from '../../lib/data'
import { cn } from '../../lib/utils'

function ClassRing({ value, color }) {
  const size = 54
  const stroke = 5
  const radius = (size - stroke) / 2
  const circumference = 2 * Math.PI * radius
  const dash = (value / 100) * circumference

  return (
    <div className="class-progress-ring" title={`${value}% attendance`}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="#F1F5F9" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${dash} ${circumference - dash}`}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </svg>
      <span className="class-progress-ring__text">{value === 0 ? '0%' : `${Math.round(value)}%`}</span>
    </div>
  )
}

const emptyForm = {
  code: '',
  title: '',
  room: '',
  day: 'Mon',
  start: '09:00',
  end: '10:30',
  expected: '30',
}

export default function TeacherClasses() {
  const toast = useToast()
  const { profile } = useAuth()
  const { refresh } = useAppData()
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [filter, setFilter] = useState('active')
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState('recent')
  const [modalOpen, setModalOpen] = useState(false)
  const [form, setForm] = useState(emptyForm)

  useEffect(() => {
    const load = async () => {
      if (!profile?.institution_id) return
      setLoading(true)
      setError('')
      try {
        const data = await listClasses(profile.institution_id)
        setItems(data)
      } catch (loadError) {
        setError(loadError instanceof Error ? loadError.message : 'Classes could not be loaded.')
      } finally {
        setLoading(false)
      }
    }
    void load()
  }, [profile?.institution_id])

  const counts = {
    all: items.length,
    active: items.filter((item) => !item.is_archived).length,
    archived: items.filter((item) => item.is_archived).length,
  }

  const visible = items
    .filter((item) => (filter === 'all' ? true : item.is_archived ? 'archived' : 'active') === filter)
    .filter((item) => `${item.code} ${item.title} ${item.room}`.toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a, b) => {
      if (sort === 'name') return a.title.localeCompare(b.title)
      if (sort === 'students') return (b.expected_students ?? 0) - (a.expected_students ?? 0)
      return 0
    })

  const update = (key, value) => setForm((current) => ({ ...current, [key]: value }))

  const handleCreateClass = async (event) => {
    event?.preventDefault?.()
    if (!form.code.trim() || !form.title.trim()) return
    if (!profile?.institution_id || !profile.id) {
      toast({ type: 'error', title: 'Teacher profile required', text: 'Your authenticated profile is required to create a class.' })
      return
    }

    try {
      const term = await getActiveTerm(profile.institution_id)
      const created = await createClass({
        institution_id: profile.institution_id,
        term_id: term.id,
        teacher_id: profile.id,
        code: form.code,
        title: form.title,
        room: form.room || null,
        expected_students: Number(form.expected) || 0,
        is_archived: false,
      })
      await refresh()
      const data = await listClasses(profile.institution_id)
      setItems(data)
      setModalOpen(false)
      setForm(emptyForm)
      toast({ title: 'Class created', text: `${created.code} ${created.title} was created.` })
    } catch (createError) {
      toast({ type: 'error', title: 'Class creation failed', text: createError instanceof Error ? createError.message : 'Unable to create class.' })
    }
  }

  return (
    <>
      <PageHeader
        eyebrow="Teaching workspace"
        title="Classes"
        subtitle="Manage your courses, rosters and weekly schedules."
        actions={
          <>
            <Button icon="download" onClick={() => toast({ type: 'info', title: 'Class list exported' })}>
              Export
            </Button>
            <Button variant="primary" icon="plus" onClick={() => setModalOpen(true)}>
              New class
            </Button>
          </>
        }
      />

      <div className="row row--between row--wrap" style={{ marginBottom: 18 }}>
        <div className="filter-tabs">
          {[
            ['active', 'Active', counts.active],
            ['archived', 'Archived', counts.archived],
            ['all', 'All classes', counts.all],
          ].map(([key, label, count]) => (
            <button key={key} type="button" className={cn('filter-tab', filter === key && 'is-active')} onClick={() => setFilter(key)}>
              {label}
              <span className="filter-tab__count">{count}</span>
            </button>
          ))}
        </div>

        <div className="toolbar">
          <div className="search-field" style={{ width: 240 }}>
            <Icon name="search" size={15} />
            <input className="input" placeholder="Search classes" value={query} onChange={(event) => setQuery(event.target.value)} />
          </div>
          <select className="select" style={{ width: 150 }} value={sort} onChange={(event) => setSort(event.target.value)}>
            <option value="recent">Recently active</option>
            <option value="name">Name A-Z</option>
            <option value="students">Largest class</option>
          </select>
        </div>
      </div>

      {loading ? (
        <div className="card">
          <div className="empty-state">
            <div className="empty-state__icon">
              <Icon name="book" size={22} />
            </div>
            <h3>Loading classes</h3>
            <p>Reading your class workspace from the database.</p>
          </div>
        </div>
      ) : error ? (
        <div className="card">
          <div className="empty-state">
            <div className="empty-state__icon">
              <Icon name="alertTriangle" size={22} />
            </div>
            <h3>Unable to load classes</h3>
            <p>{error}</p>
          </div>
        </div>
      ) : visible.length === 0 ? (
        <div className="card">
          <div className="empty-state">
            <div className="empty-state__icon">
              <Icon name="book" size={22} />
            </div>
            <h3>No classes found</h3>
            <p>Try a different filter or create a new class.</p>
          </div>
        </div>
      ) : (
        <div className="class-grid">
          {visible.map((item) => (
            <a className="class-card" key={item.id} href={`#/teacher/classes/${item.id}`} style={{ '--class-color': item.color ?? '#2563EB', '--class-tint': '#EFF6FF' }}>
              <div className="class-card__top">
                <div style={{ minWidth: 0 }}>
                  <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                    <span className="class-code">{item.code}</span>
                    {item.is_archived && <Badge tone="slate">Archived</Badge>}
                  </div>
                  <h3 className="mt-8">{item.title}</h3>
                </div>
                <ClassRing value={0} color={item.color ?? '#2563EB'} />
              </div>
              <div className="class-card__meta">
                <span>
                  <Icon name="calendar" size={12} />
                  Schedule pending
                </span>
                <span>
                  <Icon name="mapPin" size={12} />
                  {item.room ?? 'TBD'}
                </span>
              </div>
              <div className="class-card__stats">
                <div>
                  <div className="class-stat__label">Students</div>
                  <div className="class-stat__value">{item.expected_students ?? 0}</div>
                </div>
                <div>
                  <div className="class-stat__label">Sessions</div>
                  <div className="class-stat__value">0</div>
                </div>
              </div>
              <div className="class-card__foot">
                <span className="row" style={{ gap: 5 }}>
                  <span className="status-dot" style={{ background: item.is_archived ? '#94A3B8' : '#16A34A' }} />
                  {item.is_archived ? 'Archived' : 'Active'}
                </span>
                <span className="card-link">
                  Open <Icon name="arrowRight" size={12} />
                </span>
              </div>
            </a>
          ))}
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Create a class"
        subtitle="Set up the course structure. You can add the full timetable and roster afterwards."
        icon="book"
        footer={
          <>
            <Button variant="ghost" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button variant="primary" icon="plus" onClick={() => void handleCreateClass()}>
              Create class
            </Button>
          </>
        }
      >
        <form onSubmit={(event) => void handleCreateClass(event)}>
          <div className="form-grid">
            <Field label="Class code">
              <input className="input" value={form.code} onChange={(event) => update('code', event.target.value)} required />
            </Field>
            <Field label="Title">
              <input className="input" value={form.title} onChange={(event) => update('title', event.target.value)} required />
            </Field>
            <Field label="Room">
              <input className="input" value={form.room} onChange={(event) => update('room', event.target.value)} />
            </Field>
            <Field label="Expected students">
              <input className="input" type="number" min={0} value={form.expected} onChange={(event) => update('expected', event.target.value)} />
            </Field>
          </div>
        </form>
      </Modal>
    </>
  )
}
