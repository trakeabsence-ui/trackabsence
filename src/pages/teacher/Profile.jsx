import { useEffect, useState } from 'react'
import { Icon } from '../../components/Icons'
import { Avatar, Badge, Button, Field, Toggle, useToast } from '../../components/ui'
import { PageHeader } from '../../components/Layout'
import { useAppData } from '../../lib/data'
import { useAuth } from '../../lib/auth'
import { supabase } from '../../lib/supabase'

export default function Profile({ role = 'teacher' }) {
  const toast = useToast()
  const { data, refresh } = useAppData()
  const { profile, resetPassword } = useAuth()
  const user = role === 'admin' ? data.adminUser : data.currentUser
  const classes = data.classes
  const institution = data.institution
  const departments = data.departments
  const [form, setForm] = useState(() => ({
    firstName: user.firstName,
    lastName: user.lastName,
    title: user.title === '—' ? '' : user.title,
    departmentId: user.departmentId,
    phone: user.phone === '—' ? '' : user.phone,
    office: user.office === '—' ? '' : user.office,
    bio: user.bio,
  }))
  const [saving, setSaving] = useState(false)
  const [prefs, setPrefs] = useState({
    sessions: true,
    weekly: true,
    risk: true,
    product: false,
  })
  const [preferencesLoaded, setPreferencesLoaded] = useState(false)

  useEffect(() => {
    let active = true
    supabase
      .from('profile_preferences')
      .select('session_reminders, weekly_digest, risk_alerts, product_updates')
      .eq('user_id', user.id)
      .maybeSingle()
      .then(({ data: preferences, error }) => {
        if (!active) return
        if (error) {
          setPreferencesLoaded(true)
          toast({ type: 'error', title: 'Could not load preferences', text: error.message })
          return
        }
        if (preferences) {
          setPrefs({
            sessions: preferences.session_reminders,
            weekly: preferences.weekly_digest,
            risk: preferences.risk_alerts,
            product: preferences.product_updates,
          })
        }
        setPreferencesLoaded(true)
      })
    return () => {
      active = false
    }
  }, [toast, user.id])

  const updateForm = (key, value) => setForm((current) => ({ ...current, [key]: value }))

  const save = async () => {
    if (!form.firstName.trim() || !form.lastName.trim()) {
      toast({ type: 'error', title: 'Name required', text: 'First and last names cannot be empty.' })
      return
    }

    setSaving(true)
    const { error: profileError } = await supabase
      .from('profiles')
      .update({
        first_name: form.firstName.trim(),
        last_name: form.lastName.trim(),
        title: form.title.trim() || null,
        department_id: form.departmentId || null,
      })
      .eq('id', user.id)
      .select('id')
      .single()

    if (profileError) {
      setSaving(false)
      toast({ type: 'error', title: 'Profile update failed', text: profileError.message })
      return
    }

    const { error: detailsError } = await supabase.from('teacher_private_details').upsert(
      {
        teacher_id: user.id,
        institution_id: institution.id,
        phone: form.phone.trim() || null,
        office: form.office.trim() || null,
        bio: form.bio.trim() || null,
      },
      { onConflict: 'teacher_id' },
    )

    setSaving(false)
    if (detailsError) {
      toast({
        type: 'error',
        title: 'Some profile details were not saved',
        text: `Your public profile was saved, but contact details failed: ${detailsError.message}`,
      })
      return
    }

    await refresh()
    toast({ title: 'Profile updated', text: 'Your changes were saved to the database.' })
  }

  const updatePreference = async (key, value) => {
    const columns = {
      sessions: 'session_reminders',
      weekly: 'weekly_digest',
      risk: 'risk_alerts',
      product: 'product_updates',
    }
    const previous = prefs[key]
    setPrefs((current) => ({ ...current, [key]: value }))
    const { error } = await supabase.from('profile_preferences').upsert(
      {
        user_id: user.id,
        institution_id: institution.id,
        [columns[key]]: value,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id' },
    )
    if (error) {
      setPrefs((current) => ({ ...current, [key]: previous }))
      toast({ type: 'error', title: 'Preference was not saved', text: error.message })
    }
  }

  const sendPasswordReset = async () => {
    const { error } = await resetPassword(user.email)
    if (error) {
      toast({ type: 'error', title: 'Password reset failed', text: error.message })
      return
    }
    toast({ title: 'Password reset email sent', text: `Check ${user.email} for the reset link.` })
  }

  return (
    <>
      <PageHeader
        eyebrow="Account settings"
        title="Profile"
        subtitle="Manage your personal information, teaching load and notification preferences."
        actions={
          <Button variant="primary" icon="check" onClick={save} disabled={saving}>
            {saving ? 'Saving…' : 'Save changes'}
          </Button>
        }
      />

      <section className="card" style={{ overflow: 'hidden' }}>
        <div className="profile-cover" />
        <div className="profile-head">
          <Avatar name={user.name} size="xl" color={user.color} />
          <div className="profile-head__info">
            <div className="profile-head__name">
              {user.name}
              <Badge tone={profile?.status === 'active' ? 'green' : 'slate'} dot>
                {profile?.status ?? 'Unknown'}
              </Badge>
            </div>
            <div className="profile-head__sub">
              {user.title} · {user.department}
            </div>
          </div>
        </div>
        <div className="profile-meta-grid" style={{ padding: '18px 24px 22px', marginTop: 6 }}>
          <div>
            <div className="profile-meta__label">Email</div>
            <div className="profile-meta__value">
              <Icon name="mail" size={13} className="muted" /> {user.email}
            </div>
          </div>
          <div>
            <div className="profile-meta__label">Office</div>
            <div className="profile-meta__value">
              <Icon name="mapPin" size={13} className="muted" /> {user.office}
            </div>
          </div>
          <div>
            <div className="profile-meta__label">Employee ID</div>
            <div className="profile-meta__value mono">{user.employeeId}</div>
          </div>
          <div>
            <div className="profile-meta__label">Member since</div>
            <div className="profile-meta__value">{user.joined}</div>
          </div>
        </div>
      </section>

      <div className="grid grid-1-2 mt-20">
        <div className="stack">
          <section className="card">
            <div className="card__header card__header--bordered">
              <div>
                <h3 className="card__title">About</h3>
                <p className="card__sub">Visible to your department</p>
              </div>
            </div>
            <div className="card__body">
              <p className="small" style={{ color: 'var(--slate-600)', lineHeight: 1.6 }}>
                {user.bio}
              </p>
              <div className="divider mt-16 mb-16" />
              <div className="stack--sm" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div className="row" style={{ gap: 9 }}>
                  <Icon name="mail" size={14} className="muted" />
                  <span className="small">{user.email}</span>
                </div>
                <div className="row" style={{ gap: 9 }}>
                  <Icon name="phone" size={14} className="muted" />
                  <span className="small">{user.phone}</span>
                </div>
                <div className="row" style={{ gap: 9 }}>
                  <Icon name="building" size={14} className="muted" />
                  <span className="small">{user.department}</span>
                </div>
              </div>
            </div>
          </section>

          {role === 'admin' ? (
            <section className="card">
              <div className="card__header card__header--bordered">
                <div>
                  <h3 className="card__title">Institution oversight</h3>
                  <p className="card__sub">{institution.term}</p>
                </div>
              </div>
              <div className="card__body">
                <div className="grid grid-3" style={{ gap: 10 }}>
                  {[
                    ['Students', institution.students.toLocaleString()],
                    ['Teachers', institution.teachers],
                    ['Classes', institution.classes],
                  ].map(([label, value]) => (
                    <div className="card" key={label} style={{ padding: 11, boxShadow: 'none' }}>
                      <div className="mini-label">{label}</div>
                      <div className="stat-card__value" style={{ fontSize: 18 }}>{value}</div>
                    </div>
                  ))}
                </div>
                <div className="divider mt-16 mb-8" />
                {departments.map((department) => (
                  <div className="load-item" key={department.code}>
                    <span className="load-item__dot" style={{ background: department.color }} />
                    <div className="load-item__main">
                      <div className="load-item__name">{department.name}</div>
                      <div className="load-item__sub">{department.classes} classes · {department.students} students</div>
                    </div>
                    <Badge tone="slate">{department.rate}%</Badge>
                  </div>
                ))}
              </div>
            </section>
          ) : (
            <section className="card">
              <div className="card__header card__header--bordered">
                <div>
                  <h3 className="card__title">Teaching load</h3>
                  <p className="card__sub">{classes.filter((item) => item.status === 'active').length} active classes · {data.kpis.teacherStudents} students</p>
                </div>
                <a className="card-link" href="#/teacher/classes">View all</a>
              </div>
              <div className="card__body">
                {classes.filter((item) => item.status === 'active').map((item) => (
                  <div className="load-item" key={item.id}>
                    <span className="load-item__dot" style={{ background: item.color }} />
                    <div className="load-item__main">
                      <div className="load-item__name">{item.code} · {item.title}</div>
                      <div className="load-item__sub">{item.students} students · {item.schedule}</div>
                    </div>
                    <span className="small strong">{item.attendance}%</span>
                  </div>
                ))}
              </div>
            </section>
          )}

          <section className="card">
            <div className="card__header">
              <div>
                <h3 className="card__title">This term</h3>
                <p className="card__sub">Your teaching summary</p>
              </div>
            </div>
            <div className="card__body">
              <div className="grid grid-2" style={{ gap: 10 }}>
                <div className="card" style={{ padding: 12, boxShadow: 'none' }}>
                  <div className="mini-label">Attendance</div>
                  <div className="stat-card__value" style={{ fontSize: 20, color: 'var(--green)' }}>
                    {data.kpis.teacherAvg == null ? '—' : `${data.kpis.teacherAvg}%`}
                  </div>
                </div>
                <div className="card" style={{ padding: 12, boxShadow: 'none' }}>
                  <div className="mini-label">Sessions</div>
                  <div className="stat-card__value" style={{ fontSize: 20 }}>{data.raw.sessions.filter((session) => session.status === 'completed').length}</div>
                </div>
                <div className="card" style={{ padding: 12, boxShadow: 'none' }}>
                  <div className="mini-label">Students</div>
                  <div className="stat-card__value" style={{ fontSize: 20 }}>{data.kpis.teacherStudents}</div>
                </div>
                <div className="card" style={{ padding: 12, boxShadow: 'none' }}>
                  <div className="mini-label">At risk</div>
                  <div className="stat-card__value" style={{ fontSize: 20, color: 'var(--red)' }}>{data.kpis.atRisk}</div>
                </div>
              </div>
            </div>
          </section>
        </div>

        <div className="stack">
          <section className="card">
            <div className="card__header card__header--bordered">
              <div>
                <h3 className="card__title">Personal information</h3>
                <p className="card__sub">Used across attendance records and reports</p>
              </div>
              <Badge tone="slate">Editable</Badge>
            </div>
            <div className="card__body">
              <div className="form-grid">
                <Field label="First name">
                  <input className="input" value={form.firstName} onChange={(event) => updateForm('firstName', event.target.value)} required />
                </Field>
                <Field label="Last name">
                  <input className="input" value={form.lastName} onChange={(event) => updateForm('lastName', event.target.value)} required />
                </Field>
                <Field label="Email" hint="Email is managed by your sign-in account.">
                  <input className="input" type="email" value={user.email} readOnly />
                </Field>
                <Field label="Phone">
                  <input className="input" value={form.phone} onChange={(event) => updateForm('phone', event.target.value)} />
                </Field>
                <Field label="Job title">
                  <input className="input" value={form.title} onChange={(event) => updateForm('title', event.target.value)} />
                </Field>
                <Field label="Department">
                  <select className="select" value={form.departmentId} onChange={(event) => updateForm('departmentId', event.target.value)}>
                    <option value="">Unassigned</option>
                    {departments.map((department) => (
                      <option key={department.id} value={department.id}>{department.name}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Office" full>
                  <input className="input" value={form.office} onChange={(event) => updateForm('office', event.target.value)} />
                </Field>
                <Field label="Bio" full>
                  <textarea className="textarea" value={form.bio} onChange={(event) => updateForm('bio', event.target.value)} />
                </Field>
              </div>
              <div className="row row--between mt-16">
                <span className="tiny muted">Profile data is synced with your institution.</span>
                <Button variant="primary" size="sm" icon="check" onClick={save} disabled={saving}>
                  {saving ? 'Saving…' : 'Save changes'}
                </Button>
              </div>
            </div>
          </section>

          <section className="card">
            <div className="card__header card__header--bordered">
              <div>
                <h3 className="card__title">Notifications</h3>
                <p className="card__sub">{preferencesLoaded ? 'Choose what reaches your inbox' : 'Loading saved preferences…'}</p>
              </div>
              <Icon name="bell" size={17} className="muted" />
            </div>
            <div className="card__body">
              {[
                ['sessions', 'Session reminders', `A reminder ${institution.checkinOpensMinutesBefore} minutes before each scheduled session.`],
                ['weekly', 'Weekly attendance digest', 'A Monday summary of attendance and at-risk students.'],
                ['risk', 'At-risk student alerts', `Immediate alert when a student falls below ${institution.riskWarningPct}%.`],
                ['product', 'Product updates', 'New features and improvements from ClassTrack.'],
              ].map(([key, title, text]) => (
                <div className="switch-row" key={key}>
                  <div>
                    <div className="switch-row__title">{title}</div>
                    <div className="switch-row__text">{text}</div>
                  </div>
                  <Toggle
                    checked={prefs[key]}
                    label={title}
                    onChange={(value) => void updatePreference(key, value)}
                  />
                </div>
              ))}
            </div>
          </section>

          <section className="card">
            <div className="card__header card__header--bordered">
              <div>
                <h3 className="card__title">Security</h3>
                <p className="card__sub">Protect your account and data</p>
              </div>
              <Icon name="shield" size={17} className="muted" />
            </div>
            <div className="card__body">
              <div className="switch-row">
                <div>
                  <div className="switch-row__title">Password</div>
                  <div className="switch-row__text">Password changes are managed through Supabase Auth.</div>
                </div>
                <Button size="sm" variant="secondary" onClick={() => void sendPasswordReset()}>
                  Change
                </Button>
              </div>
              <div className="switch-row">
                <div>
                  <div className="switch-row__title">Two-factor authentication</div>
                  <div className="switch-row__text">Manage multi-factor authentication through your Supabase Auth security settings.</div>
                </div>
              </div>
            </div>
          </section>
        </div>
      </div>
    </>
  )
}
