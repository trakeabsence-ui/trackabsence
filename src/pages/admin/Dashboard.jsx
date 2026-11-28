import { useState } from 'react'
import { Icon } from '../../components/Icons'
import {
  Avatar,
  Badge,
  Button,
  Progress,
  StatCard,
  useToast,
} from '../../components/ui'
import { PageHeader } from '../../components/Layout'
import { LineChart } from '../../components/Charts'
import { useAppData } from '../../lib/data'
import { downloadCsv } from '../../lib/utils'
import { cn } from '../../lib/utils'
import { supabase } from '../../lib/supabase'

const severity = {
  high: { tone: 'red', icon: 'alertTriangle', bg: '#FEF2F2', color: '#DC2626' },
  medium: { tone: 'amber', icon: 'alertCircle', bg: '#FFFBEB', color: '#D97706' },
  low: { tone: 'blue', icon: 'info', bg: '#EFF6FF', color: '#2563EB' },
}

export default function AdminDashboard() {
  const toast = useToast()
  const { data, refresh } = useAppData()
  const adminDistribution = data.teacherDistribution
  const adminTrend = data.teacherTrend
  const alerts = data.alerts
  const departments = data.departments
  const institution = data.institution
  const kpis = data.kpis
  const liveSessions = data.liveSessions
  const teacherLeaderboard = data.teacherLeaderboard
  const atRiskStudents = data.atRiskStudents
  const classReports = data.classReports
  const riskRate = kpis.adminStudents
    ? Math.round((atRiskStudents.length / kpis.adminStudents) * 1000) / 10
    : 0
  const [range, setRange] = useState('12w')
  const trendChange = adminTrend.length > 1
    ? Math.round((adminTrend[adminTrend.length - 1].value - adminTrend[0].value) * 10) / 10
    : null

  const exportReport = () => {
    downloadCsv(
      'classtrack-institution-report.csv',
      departments.map((item) => ({
        Department: item.name,
        Students: item.students,
        Classes: item.classes,
        'Attendance rate': `${item.rate}%`,
      })),
    )
    toast({ title: 'Institution report downloaded', text: 'Department attendance data exported as CSV.' })
  }

  const acknowledgeAll = async () => {
    const unreadIds = data.notifications.filter((notification) => notification.unread).map((notification) => notification.id)
    if (unreadIds.length === 0) return

    const { error } = await supabase
      .from('notifications')
      .update({ read_at: new Date().toISOString() })
      .in('id', unreadIds)
    if (error) {
      toast({ type: 'error', title: 'Could not acknowledge alerts', text: error.message })
      return
    }

    await refresh()
    toast({ title: 'Alerts acknowledged', text: `${unreadIds.length} alerts marked as read.` })
  }

  return (
    <>
      <PageHeader
        eyebrow={`Administration · ${institution.term}`}
        title="Institution overview"
        subtitle={`${institution.name} · ${kpis.adminStudents.toLocaleString()} students · ${kpis.adminTeachers} teachers · ${kpis.adminClasses} classes`}
        actions={
          <>
            <select
              className="select"
              style={{ width: 150 }}
              value={range}
              onChange={(event) => setRange(event.target.value)}
              aria-label="Reporting period"
            >
              <option value="12w">Last 12 weeks</option>
              <option value="term">This term</option>
              <option value="month">Last 30 days</option>
            </select>
            <Button variant="primary" icon="download" onClick={exportReport}>
              Download report
            </Button>
          </>
        }
      />

      <div className="grid grid-4">
        <StatCard
          label="Total students"
          value={kpis.adminStudents.toLocaleString()}
          icon="users"
          tone="blue"
          sub="institution-wide"
        />
        <StatCard
          label="Teaching staff"
          value={kpis.adminTeachers}
          icon="graduation"
          tone="purple"
          sub={`${kpis.adminActiveTeachers} active`}
        />
        <StatCard
          label="Average attendance"
          value={kpis.adminRate}
          suffix="%"
          icon="chart"
          tone="green"
          sub="institution-wide"
        />
        <StatCard
          label="Live sessions now"
          value={kpis.liveNow}
          icon="activity"
          tone="red"
          sub={`${kpis.checkinsToday.toLocaleString()} check-ins today`}
        />
      </div>

      <div className="admin-hero mt-20">
        <section className="card">
          <div className="card__header">
            <div>
              <h3 className="card__title">Institution attendance trend</h3>
              <p className="card__sub">Weighted average across all departments</p>
            </div>
            <div className="row" style={{ gap: 8 }}>
              {trendChange === null ? (
                <Badge tone="slate">Not enough trend data</Badge>
              ) : (
                <Badge tone={trendChange >= 0 ? 'green' : 'red'} dot>
                  {trendChange > 0 ? '+' : ''}{trendChange} pts
                </Badge>
              )}
              <select className="select select--sm" style={{ width: 110 }} defaultValue="all" aria-label="Department">
                <option value="all">All depts</option>
                <option value="cs">CS</option>
                <option value="eng">Engineering</option>
              </select>
            </div>
          </div>
          <div className="card__body" style={{ paddingTop: 10 }}>
            <LineChart
              data={adminTrend}
              height={236}
              reference={{ value: 90, label: 'Target 90%' }}
              suffix="%"
            />
          </div>
          <div className="card__footer">
            <span className="chart-legend">
              <span className="chart-legend__item"><span className="legend-dot" style={{ background: '#2563EB' }} />Institution</span>
              <span className="chart-legend__item"><span className="legend-dot" style={{ background: '#CBD5E1' }} />Target</span>
            </span>
            <span className="tiny muted">Based on completed sessions</span>
          </div>
        </section>

        <section className="insight-card">
          <div className="row row--between">
            <h3>Today at a glance</h3>
            <span className="live-badge">Live</span>
          </div>
          <div className="insight-card__big">
            {kpis.checkinsToday.toLocaleString()}
            <span>check-ins</span>
          </div>
          <div className="insight-card__sub">
            Attendance records recorded today
          </div>
          <div className="insight-stats">
            <div className="insight-stat">
              <div className="insight-stat__label">Live sessions</div>
              <div className="insight-stat__value">{kpis.liveNow}</div>
            </div>
            <div className="insight-stat">
              <div className="insight-stat__label">Unread alerts</div>
              <div className="insight-stat__value" style={{ color: '#FCA5A5' }}>
                {data.notifications.filter((notification) => notification.unread).length}
              </div>
            </div>
            <div className="insight-stat">
              <div className="insight-stat__label">Departments</div>
              <div className="insight-stat__value">{departments.length}</div>
            </div>
          </div>
        </section>
      </div>

      <div className="grid grid-2-1 mt-20">
        <section className="card">
          <div className="card__header card__header--bordered">
            <div>
              <h3 className="card__title">Department performance</h3>
              <p className="card__sub">Attendance rate and enrollment by department</p>
            </div>
            <a className="card-link" href="#/admin/reports">Full report</a>
          </div>
          <div className="card__body">
            <div className="stack" style={{ gap: 14 }}>
              {departments.map((department) => (
                <div key={department.code}>
                  <div className="row row--between" style={{ marginBottom: 5 }}>
                    <span className="row" style={{ gap: 7 }}>
                      <span className="legend-dot" style={{ background: department.color }} />
                      <span className="small strong">{department.name}</span>
                      <span className="tiny muted">{department.students} students · {department.classes} classes</span>
                    </span>
                    <span className="small strong" style={{ width: 42, textAlign: 'right' }}>{department.rate}%</span>
                  </div>
                  <Progress
                    value={department.rate}
                    tone={department.rate >= 90 ? 'green' : department.rate >= 85 ? 'amber' : 'red'}
                  />
                </div>
              ))}
            </div>
          </div>
          <div className="card__footer">
            <span className="tiny muted">Institution average: {kpis.adminRate ?? '—'}%</span>
            <span className="tiny muted">Target: 90%</span>
          </div>
        </section>

        <section className="card">
          <div className="card__header card__header--bordered">
            <div>
              <h3 className="card__title">Top teachers</h3>
              <p className="card__sub">By attendance performance</p>
            </div>
            <a className="card-link" href="#/admin/teachers">All teachers</a>
          </div>
          <div className="card__body" style={{ paddingTop: 8, paddingBottom: 8 }}>
            {teacherLeaderboard.map((teacher, index) => (
              <div className="leader-row" key={teacher.id}>
                <span className="leader-rank">{index + 1}</span>
                <Avatar name={teacher.name} size="sm" color={teacher.color} />
                <div className="leader-meta">
                  <div className="leader-name">{teacher.name}</div>
                  <div className="leader-sub">{teacher.department} · {teacher.classes} classes</div>
                </div>
                <span className="leader-rate">{teacher.rate}%</span>
              </div>
            ))}
          </div>
          <div className="card__footer">
            <span className="tiny muted">Based on completed session attendance</span>
            <button
              type="button"
              className="card-link"
              style={{ border: 0, background: 'none' }}
              onClick={() => toast({ type: 'info', title: 'Leaderboard methodology', text: 'Rates are calculated from attendance records for completed sessions.' })}
            >
              How it works
            </button>
          </div>
        </section>
      </div>

      <div className="grid grid-2-1 mt-20">
        <section className="card">
          <div className="card__header card__header--bordered">
            <div>
              <h3 className="card__title">Live sessions</h3>
              <p className="card__sub">Across all departments right now</p>
            </div>
            <a className="card-link" href="#/admin/monitoring">Open monitoring</a>
          </div>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Session</th>
                  <th>Teacher</th>
                  <th>Room</th>
                  <th>Check-in</th>
                  <th>QR</th>
                </tr>
              </thead>
              <tbody>
                {liveSessions.slice(0, 4).map((session) => {
                  const percent = session.expected
                    ? Math.round((session.checked / session.expected) * 100)
                    : 0
                  return (
                    <tr key={session.id}>
                      <td>
                        <div className="cell-strong">{session.code}</div>
                        <div className="cell-muted">{session.title}</div>
                      </td>
                      <td>
                        <div className="teacher-cell">
                          <Avatar name={session.teacher} size="xs" color="#475569" />
                          <span className="small">{session.teacher}</span>
                        </div>
                      </td>
                      <td className="cell-muted">{session.room}</td>
                      <td>
                        <div className="row" style={{ gap: 8 }}>
                          <Progress value={percent} tone={percent >= 85 ? 'green' : 'amber'} style={{ width: 52 }} />
                          <span className="small strong">{session.checked}/{session.expected}</span>
                        </div>
                      </td>
                      <td>
                        <Badge tone={session.qr ? 'green' : 'slate'}>{session.qr ? 'On' : 'Off'}</Badge>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <div className="card__footer">
            <span className="tiny muted">{Math.min(4, liveSessions.length)} of {liveSessions.length} live sessions shown</span>
            <a className="card-link" href="#/admin/monitoring">
              View all {liveSessions.length} <Icon name="arrowRight" size={12} />
            </a>
          </div>
        </section>

        <section className="card">
          <div className="card__header card__header--bordered">
            <div>
              <h3 className="card__title">Attention required</h3>
              <p className="card__sub">Open institutional alerts</p>
            </div>
            <Badge tone="red">{alerts.length}</Badge>
          </div>
          <div className="card__body" style={{ paddingTop: 6, paddingBottom: 6 }}>
            <div className="alert-list">
              {alerts.slice(0, 4).map((alert) => {
                const meta = severity[alert.severity]
                return (
                  <div className="alert-item" key={alert.id}>
                    <span className="alert-item__icon" style={{ background: meta.bg, color: meta.color }}>
                      <Icon name={meta.icon} size={14} />
                    </span>
                    <div>
                      <div className="alert-item__title">{alert.title}</div>
                      <div className="alert-item__text">{alert.text}</div>
                      <div className="alert-item__time">{alert.time}</div>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
          <div className="card__footer">
            <span className="tiny muted">2 high priority</span>
            <button
              type="button"
              className="card-link"
              style={{ border: 0, background: 'none' }}
              onClick={() => void acknowledgeAll()}
            >
              Acknowledge all
            </button>
          </div>
        </section>
      </div>

      <div className="grid grid-3 mt-20">
        <section className="card">
          <div className="card__body">
            <div className="row row--between">
              <div className="mini-label">Attendance distribution</div>
              <Icon name="pieChart" size={15} className="muted" />
            </div>
            <div className="mt-12">
              {adminDistribution.map((item) => (
                <div className="legend-row" key={item.label} style={{ marginBottom: 7 }}>
                  <span className="legend-dot" style={{ background: item.color }} />
                  <span className="legend-row__label">{item.label}</span>
                  <span className="legend-row__value">{item.value}%</span>
                </div>
              ))}
            </div>
          </div>
        </section>
        <section className="card">
          <div className="card__body">
            <div className="mini-label">At-risk population</div>
            <div className="stat-card__value mt-8">{atRiskStudents.length} <span>students</span></div>
            <div className="tiny muted mt-4">{riskRate}% of enrolled students</div>
            <Progress value={riskRate} tone="red" className="mt-12" />
            <div className="row row--between mt-8">
              <span className="tiny muted">Threshold: {data.institution.riskWarningPct}%</span>
            </div>
          </div>
        </section>
        <section className="card">
          <div className="card__body">
            <div className="mini-label">Attendance records</div>
            <div className="stat-card__value mt-8">{kpis.attendanceRecords.toLocaleString()}</div>
            <div className="tiny muted mt-4">Across completed sessions</div>
            <div className="row mt-12" style={{ gap: 6 }}>
              <Badge tone="slate">{classReports.reduce((sum, item) => sum + item.sessions, 0)} completed sessions</Badge>
            </div>
            <a className="card-link mt-12" href="#/admin/reports" style={{ display: 'inline-flex' }}>
              View reports <Icon name="arrowRight" size={12} />
            </a>
          </div>
        </section>
      </div>
    </>
  )
}
