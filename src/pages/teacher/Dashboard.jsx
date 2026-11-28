import { Icon } from '../../components/Icons'
import {
  Avatar,
  AvatarStack,
  Badge,
  Button,
  Progress,
  RateCell,
  StatCard,
  useToast,
} from '../../components/ui'
import { PageHeader } from '../../components/Layout'
import { navigate } from '../../lib/navigation'
import { Donut, LineChart, ProgressRing } from '../../components/Charts'
import { useAppData } from '../../lib/data'
import { downloadCsv, formatPct, rateTone } from '../../lib/utils'

export default function TeacherDashboard() {
  const toast = useToast()
  const { data } = useAppData()
  const { atRiskStudents, currentUser, teacherDistribution, teacherTrend, todaySchedule, weeklyAttendance, kpis, classReports, classes } = data
  const now = new Date()
  const todayLabel = now.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })
  const trendChange = teacherTrend.length > 1
    ? Math.round((teacherTrend[teacherTrend.length - 1].value - teacherTrend[0].value) * 10) / 10
    : null
  const nextSession = todaySchedule.find((item) => new Date(item.startsAt) > now)
  const minutesUntilNext = nextSession ? Math.ceil((new Date(nextSession.startsAt) - now) / 60000) : 0
  const lowAttendanceDay = weeklyAttendance
    .map((item) => {
      const total = item.present + item.late + item.absent
      return {
        ...item,
        total,
        rate: total ? Math.round(((item.present + item.late * 0.5) / total) * 100) : null,
      }
    })
    .filter((item) => item.rate !== null)
    .sort((a, b) => a.rate - b.rate)[0]
  const currentSession = data.currentSession ?? {
    id: '',
    classId: null,
    code: '—',
    title: 'No live session',
    date: '—',
    start: '—',
    end: '—',
    room: '—',
    status: 'scheduled',
    present: 0,
    late: 0,
    absent: 0,
    expected: 0,
    elapsed: '',
    remaining: '',
  }
  const classStudents = data.students.filter((student) => student.classId === currentSession.classId)
  const checkedIn = currentSession.present + currentSession.late
  const progress = currentSession.expected ? Math.round((checkedIn / currentSession.expected) * 100) : 0
  const exportDay = () => {
    const sessionIds = new Set(todaySchedule.map((session) => session.id))
    const studentsById = new Map(data.students.map((student) => [student.id, student]))
    const rows = data.raw.attendance
      .filter((row) => sessionIds.has(row.session_id))
      .map((row) => ({
        Student: studentsById.get(row.student_id)?.name ?? row.student_id,
        Status: row.status,
        'Marked at': row.marked_at,
      }))
    if (rows.length === 0) {
      toast({ type: 'info', title: 'No attendance records', text: 'There are no recorded check-ins for today yet.' })
      return
    }
    downloadCsv(`attendance-${new Date().toISOString().slice(0, 10)}.csv`, rows)
    toast({ title: 'Daily summary exported', text: `${rows.length} attendance records downloaded.` })
  }

  return (
    <>
      <PageHeader
        eyebrow={`${todayLabel} · ${data.institution.term}`}
        title={`Good morning, ${currentUser.firstName}`}
        subtitle={`${currentSession.id ? `${currentSession.code} ${currentSession.status === 'live' ? 'is live' : 'is next'} · ${checkedIn} of ${currentSession.expected} checked in. ` : ''}${todaySchedule.length} session(s) on your schedule today.`}
        actions={
          <>
            <Button icon="download" onClick={exportDay}>
              Export day
            </Button>
            <Button variant="primary" icon="qr" onClick={() => navigate('/teacher/attendance')}>
              Open live session
            </Button>
          </>
        }
      />

      <section className="hero-session">
        <div className="hero-session__main">
          <div className="hero-session__kicker">
            <span className="live-badge">{currentSession.status === 'live' ? 'Live now' : currentSession.id ? 'Upcoming' : 'No session'}</span>
            <span className="hero-session__code">{currentSession.code}</span>
            <span style={{ color: '#64748B', fontSize: 11 }}>·</span>
            <span style={{ color: '#94A3B8', fontSize: 11.5 }}>
              {currentSession.date} · {currentSession.start}–{currentSession.end}
            </span>
          </div>
          <h2>{currentSession.id ? currentSession.title : 'No session scheduled'}</h2>
          <div className="hero-session__meta">
            <span>
              <Icon name="mapPin" size={13} /> Room {currentSession.room}
            </span>
            <span>
              <Icon name="clock" size={13} /> {currentSession.elapsed} elapsed · {currentSession.remaining} left
            </span>
            <span>
              <Icon name="users" size={13} /> {currentSession.expected} enrolled
            </span>
          </div>

          <div className="hero-session__progress">
            <div className="hero-session__progress-top">
              <span>{checkedIn} students checked in</span>
              <span>{progress}% of roster</span>
            </div>
            <Progress value={progress} />
          </div>

          <div className="hero-session__attendees">
            <AvatarStack people={classStudents.slice(0, 6)} size="xs" max={6} />
            <span>
              {currentSession.present} present · {currentSession.late} late ·{' '}
              <span style={{ color: '#FCA5A5' }}>{currentSession.expected - checkedIn} not checked in</span>
            </span>
          </div>
        </div>

        <div className="hero-session__side">
          <ProgressRing value={progress} size={96} stroke={8} label={`${progress}%`} sub="checked in" />
          <div className="hero-session__actions">
            <Button variant="white" size="sm" iconRight="arrowRight" onClick={() => navigate('/teacher/attendance')}>
              Manage
            </Button>
            <Button variant="on-dark" size="sm" icon="qr" onClick={() => navigate('/teacher/attendance')}>
              QR
            </Button>
          </div>
        </div>
      </section>

      <div className="grid grid-4 mt-20">
        <StatCard
          label="Total students"
          value={kpis.teacherStudents}
          icon="users"
          tone="blue"
          sub={`across ${classes.length} classes`}
        />
        <StatCard
          label="Average attendance"
          value={kpis.teacherAvg}
          suffix="%"
          icon="chart"
          tone="green"
          sub="live weighted average"
        />
        <StatCard
          label="Sessions this week"
          value={kpis.sessionsWeek}
          icon="calendar"
          tone="purple"
          sub="scheduled in the last 7 days"
        />
        <StatCard
          label="At-risk students"
          value={atRiskStudents.length}
          icon="alertTriangle"
          tone="red"
          sub="below the 75% threshold"
        />
      </div>

      <div className="grid grid-2-1 mt-20">
        <section className="card">
          <div className="card__header">
            <div>
              <h3 className="card__title">Attendance trend</h3>
              <p className="card__sub">Weighted average across all active classes</p>
            </div>
            <select className="select select--sm" style={{ width: 120 }} defaultValue="term" aria-label="Trend range">
              <option value="term">This term</option>
              <option value="month">Last month</option>
              <option value="week">This week</option>
            </select>
          </div>
          <div className="card__body" style={{ paddingTop: 12 }}>
            <LineChart data={teacherTrend} reference={{ value: 90, label: 'Target 90%' }} />
          </div>
          <div className="card__footer">
            <span className="chart-legend">
              <span className="chart-legend__item">
                <span className="legend-dot" style={{ background: '#2563EB' }} />
                Weighted attendance
              </span>
              <span className="chart-legend__item">
                <span className="legend-dot" style={{ background: '#CBD5E1' }} />
                Target 90%
              </span>
            </span>
            {trendChange === null ? (
              <span className="tiny muted">Not enough trend data</span>
            ) : (
              <span className={`trend ${trendChange >= 0 ? 'trend--up' : 'trend--down'}`}>
                <Icon name={trendChange >= 0 ? 'arrowUpRight' : 'arrowDownRight'} size={13} />
                {Math.abs(trendChange)} pts
              </span>
            )}
          </div>
        </section>

        <section className="card">
          <div className="card__header">
            <div>
              <h3 className="card__title">Status breakdown</h3>
              <p className="card__sub">{data.institution.term} · {kpis.attendanceRecords.toLocaleString()} records</p>
            </div>
            <Icon name="pieChart" size={17} className="muted" />
          </div>
          <div className="card__body">
            <div className="donut-wrap">
              <Donut
                data={teacherDistribution}
                size={152}
                thickness={19}
                centerValue={kpis.teacherAttendanceRate === null ? '—' : `${kpis.teacherAttendanceRate}%`}
                centerLabel="Attendance"
              />
              <div className="legend-list">
                {teacherDistribution.map((item) => (
                  <div className="legend-row" key={item.label}>
                    <span className="legend-dot" style={{ background: item.color }} />
                    <span className="legend-row__label">{item.label}</span>
                    <span className="legend-row__value">{item.value}%</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="divider mt-16 mb-12" />
            <div className="mini-label">Status share</div>
            <div className="stack" style={{ gap: 8, marginTop: 9 }}>
              {teacherDistribution.map((item) => (
                <div className="row row--between" key={item.label}>
                  <span className="tiny muted">{item.label}</span>
                  <span className="row" style={{ gap: 8 }}>
                    <Progress value={item.value} tone="amber" style={{ width: 64 }} />
                    <span className="tiny strong" style={{ width: 28, textAlign: 'right' }}>
                      {item.value}%
                    </span>
                  </span>
                </div>
              ))}
            </div>
          </div>
          <div className="card__footer">
            <span className="tiny muted">Excused absences excluded from rate</span>
            <a className="card-link" href="#/teacher/reports">
              Reports <Icon name="arrowRight" size={12} />
            </a>
          </div>
        </section>
      </div>

      <div className="grid grid-2-1 mt-20">
        <section className="card">
          <div className="card__header card__header--bordered">
            <div>
              <h3 className="card__title">Today&apos;s schedule</h3>
              <p className="card__sub">{todayLabel} · {todaySchedule.length} session(s)</p>
            </div>
            <Button variant="ghost" size="sm" iconRight="arrowRight" onClick={() => navigate('/teacher/timetable')}>
              Timetable
            </Button>
          </div>
          <div className="card__body">
            <div className="session-list">
              {todaySchedule.map((item) => (
                <div
                  className={`session-item ${item.status === 'live' ? 'is-live' : ''} ${
                    item.status === 'meeting' ? 'is-muted' : ''
                  }`}
                  key={item.id}
                >
                  <div className="session-time">
                    {item.time}
                    <span>{item.end}</span>
                  </div>
                  <div className="session-item__main">
                    <div className="session-item__title">
                      {item.code !== 'MEET' && <span className="mono muted" style={{ marginRight: 7 }}>{item.code}</span>}
                      {item.title}
                    </div>
                    <div className="session-item__meta">
                      <span className="row" style={{ gap: 4 }}>
                        <Icon name="mapPin" size={11} />
                        {item.room}
                      </span>
                      <span>{item.meta}</span>
                    </div>
                  </div>
                  {item.status === 'live' ? (
                    <span className="live-badge live-badge--light">Live</span>
                  ) : item.status === 'meeting' ? (
                    <Badge tone="slate">Meeting</Badge>
                  ) : item.status === 'completed' ? (
                    <Badge tone="slate">Completed</Badge>
                  ) : (
                    <Badge tone="blue">Upcoming</Badge>
                  )}
                </div>
              ))}
            </div>
          </div>
          <div className="card__footer">
            <span className="tiny muted">
              <Icon name="clock" size={12} className="inline-icon" />{' '}
              {nextSession
                ? `Next session starts in ${Math.floor(minutesUntilNext / 60)}h ${minutesUntilNext % 60}m`
                : 'No upcoming sessions today'}
            </span>
            <a className="card-link" href="#/teacher/attendance">
              Open attendance <Icon name="arrowRight" size={12} />
            </a>
          </div>
        </section>

        <section className="card">
          <div className="card__header card__header--bordered">
            <div>
              <h3 className="card__title">Students needing attention</h3>
              <p className="card__sub">Below {data.institution.riskWarningPct}% attendance</p>
            </div>
            <Badge tone="red">{atRiskStudents.length}</Badge>
          </div>
          <div className="card__body" style={{ paddingTop: 8, paddingBottom: 8 }}>
            <div className="risk-list">
              {atRiskStudents.slice(0, 4).map((student) => (
                <a className="risk-item" href="#/teacher/students" key={student.id}>
                  <Avatar name={student.name} size="sm" color={student.color} />
                  <div className="risk-item__meta">
                    <div className="risk-item__name">{student.name}</div>
                    <div className="risk-item__sub">
                      {student.classCode} · {student.absences} absences
                    </div>
                  </div>
                  <span className="risk-item__rate">{formatPct(student.attendance)}</span>
                  <Icon name="chevronRight" size={14} className="muted" />
                </a>
              ))}
            </div>
          </div>
          <div className="card__footer">
            <span className="tiny muted">Updated 4 minutes ago</span>
            <a className="card-link" href="#/teacher/students">
              View all <Icon name="arrowRight" size={12} />
            </a>
          </div>
        </section>
      </div>

      <div className="grid grid-2-1 mt-20">
        <section className="card">
          <div className="card__header card__header--bordered">
            <div>
              <h3 className="card__title">Class performance</h3>
              <p className="card__sub">Attendance rate per active class</p>
            </div>
            <a className="card-link" href="#/teacher/reports">
              Full report <Icon name="arrowRight" size={12} />
            </a>
          </div>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Class</th>
                  <th>Students</th>
                  <th>Attendance</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {classReports.map((item) => (
                  <tr key={item.code}>
                    <td>
                      <div className="cell-strong">{item.code}</div>
                      <div className="cell-muted">{item.title}</div>
                    </td>
                    <td>{item.students}</td>
                    <td>
                      <RateCell value={item.rate} />
                    </td>
                    <td>
                      <Badge tone={rateTone(item.rate)} dot>
                        {item.rate >= 90 ? 'On track' : item.rate >= 85 ? 'Stable' : 'Needs review'}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="card">
          <div className="card__header">
            <div>
              <h3 className="card__title">Quick actions</h3>
              <p className="card__sub">Common teacher tasks</p>
            </div>
          </div>
          <div className="card__body">
            <div className="quick-actions">
              <button type="button" className="quick-action" onClick={() => navigate('/teacher/attendance')}>
                <span className="quick-action__icon">
                  <Icon name="clipboardCheck" size={15} />
                </span>
                Mark attendance
              </button>
              <button type="button" className="quick-action" onClick={() => navigate('/teacher/students')}>
                <span className="quick-action__icon">
                  <Icon name="upload" size={15} />
                </span>
                Import roster
              </button>
              <button type="button" className="quick-action" onClick={() => navigate('/teacher/timetable')}>
                <span className="quick-action__icon">
                  <Icon name="sparkles" size={15} />
                </span>
                AI timetable
              </button>
              <button type="button" className="quick-action" onClick={() => navigate('/teacher/reports')}>
                <span className="quick-action__icon">
                  <Icon name="download" size={15} />
                </span>
                Export report
              </button>
            </div>
            <div className="info-banner mt-16">
              <Icon name="sparkles" size={15} className="info-banner__icon" />
              <span>
                <strong>Insight:</strong>{' '}
                {lowAttendanceDay
                  ? `${lowAttendanceDay.label} has the lowest recorded attendance (${lowAttendanceDay.rate}%).`
                  : 'Attendance insights will appear after sessions have recorded attendance.'}
              </span>
            </div>
          </div>
        </section>
      </div>
    </>
  )
}
