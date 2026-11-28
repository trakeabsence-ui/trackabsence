import { useMemo, useState } from 'react'
import { Icon } from '../../components/Icons'
import { Badge, Button, Progress, RateCell, useToast } from '../../components/ui'
import { PageHeader } from '../../components/Layout'
import { BarChart, ChartLegend, Donut, LineChart } from '../../components/Charts'
import { useAppData } from '../../lib/data'
import { downloadCsv } from '../../lib/utils'
import { cn } from '../../lib/utils'

export default function AdminReports() {
  const toast = useToast()
  const { data, refresh } = useAppData()
  const adminDistribution = data.teacherDistribution
  const adminTrend = data.teacherTrend
  const atRiskStudents = data.atRiskStudents
  const classReports = data.classReports
  const moduleReports = data.moduleReports || []
  const teachers = data.teachers || []
  const departments = data.departments
  const kpis = data.kpis
  const weeklyAttendance = data.weeklyAttendance
  const institution = data.institution
  const [term, setTerm] = useState('current')
  const [range, setRange] = useState('term')
  const [department, setDepartment] = useState('all')
  const reportCards = [
    {
      id: 'accreditation',
      icon: 'shield',
      tone: 'blue',
      title: 'Attendance summary',
      text: 'Institution attendance rates and class-level session totals.',
      meta: `CSV · ${classReports.length} classes`,
    },
    {
      id: 'department',
      icon: 'building',
      tone: 'green',
      title: 'Department summary',
      text: 'Attendance rates and enrollment totals from the institution database.',
      meta: `CSV · ${departments.length} departments`,
    },
    {
      id: 'risk',
      icon: 'alertTriangle',
      tone: 'red',
      title: 'At-risk register',
      text: 'Students currently marked at risk in the institution database.',
      meta: `CSV · ${atRiskStudents.length} students · ${institution.riskWarningPct}% threshold`,
    },
  ]

  const visibleDepartments = useMemo(
    () => (department === 'all' ? departments : departments.filter((item) => item.name === department)),
    [department],
  )

  const totals = useMemo(
    () =>
      visibleDepartments.reduce(
        (accumulator, item) => ({
          students: accumulator.students + item.students,
          classes: accumulator.classes + item.classes,
        }),
        { students: 0, classes: 0 },
      ),
    [visibleDepartments],
  )

  const weightedRate = useMemo(() => {
    if (visibleDepartments.length === 0) return '—'
    const total = visibleDepartments.reduce((sum, item) => sum + item.rate * item.students, 0)
    return totals.students ? (total / totals.students).toFixed(1) : '—'
  }, [visibleDepartments, totals.students])
  const sessionsHeld = classReports.reduce((sum, item) => sum + item.sessions, 0)
  const attendanceRecords = kpis.attendanceRecords
  const riskRate = totals.students
    ? Math.round((atRiskStudents.length / totals.students) * 1000) / 10
    : 0
  const lowestAttendanceDay = weeklyAttendance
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

  const exportDepartmentReport = () => {
    downloadCsv(
      'classtrack-department-report.csv',
      visibleDepartments.map((item) => ({
        Department: item.name,
        Code: item.code,
        Students: item.students,
        Classes: item.classes,
        'Attendance rate': `${item.rate}%`,
        'At-risk students': Math.round((item.students * (100 - item.rate)) / 100),
      })),
    )
    toast({ title: 'Department report exported', text: `${visibleDepartments.length} departments downloaded as CSV.` })
  }

  const exportClassReport = () => {
    downloadCsv(
      'classtrack-class-report.csv',
      classReports.map((item) => ({
        Class: item.code,
        Course: item.title,
        Students: item.students,
        Sessions: item.sessions,
        Present: item.present,
        Late: item.late,
        Absent: item.absent,
        'Attendance rate': `${item.rate}%`,
      })),
    )
    toast({ title: 'Class report exported', text: `${classReports.length} class records downloaded.` })
  }

  const runReport = (id) => {
    if (id === 'department') {
      exportDepartmentReport()
      return
    }
    if (id === 'risk') {
      downloadCsv(
        'classtrack-at-risk-register.csv',
        atRiskStudents.map((student) => ({
          Student: student.name,
          'Student ID': student.number,
          Class: student.classCode,
          Program: student.program,
          'Attendance rate': `${student.attendance}%`,
          Absences: student.absences,
          'Late arrivals': student.late,
        })),
      )
      toast({ title: 'At-risk register exported', text: `${atRiskStudents.length} students downloaded.` })
      return
    }
    exportClassReport()
  }

  const termLabel = institution.term
  const formatDate = (value) => value
    ? new Date(`${value}T00:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
    : ''
  const termRange = institution.termStart && institution.termEnd
    ? `${formatDate(institution.termStart)} – ${formatDate(institution.termEnd)}`
    : institution.term
  const rangeLabel = range === 'term' ? termRange : range === 'month' ? 'Last 30 days' : 'Last 7 days'

  return (
    <>
      <PageHeader
        eyebrow="Institution analytics"
        title="Reports & compliance"
        subtitle="Accreditation-ready attendance reporting across departments, classes and terms."
        actions={
          <>
            <Button icon="download" onClick={exportDepartmentReport}>
              Export CSV
            </Button>
            <Button variant="primary" icon="fileText" onClick={exportClassReport}>
              Download CSV
            </Button>
          </>
        }
      />

      <div className="filter-bar mb-20">
        <span className="filter-bar__label">
          <Icon name="filter" size={14} /> Reporting period
        </span>
        <select
          className="select select--sm"
          style={{ width: 130 }}
          value={term}
          onChange={(event) => setTerm(event.target.value)}
          aria-label="Term"
        >
          <option value="current">{institution.term}</option>
        </select>
        <select
          className="select select--sm"
          style={{ width: 180 }}
          value={range}
          onChange={(event) => setRange(event.target.value)}
          aria-label="Date range"
        >
          <option value="term">Aug 31 – Dec 18, 2026</option>
          <option value="month">Last 30 days</option>
          <option value="week">Last 7 days</option>
        </select>
        <select
          className="select select--sm"
          style={{ width: 190 }}
          value={department}
          onChange={(event) => setDepartment(event.target.value)}
          aria-label="Department"
        >
          <option value="all">All departments</option>
          {departments.map((item) => (
            <option key={item.code} value={item.name}>
              {item.name}
            </option>
          ))}
        </select>
        <span className="toolbar__spacer" />
        <span className="row tiny muted" style={{ gap: 5 }}>
          <span className="status-dot" /> Database data
        </span>
        <Button
          size="sm"
          variant="ghost"
          icon="refresh"
          onClick={() => void refresh()}
        >
          Refresh
        </Button>
      </div>

      <div className="kpi-strip">
        <div className="kpi-cell">
          <div className="kpi-cell__label">Attendance rate</div>
          <div className="kpi-cell__value">
            {weightedRate}
            <span>%</span>
          </div>
          <div className="kpi-cell__foot">From completed attendance records</div>
        </div>
        <div className="kpi-cell">
          <div className="kpi-cell__label">Students</div>
          <div className="kpi-cell__value">{totals.students.toLocaleString()}</div>
          <div className="kpi-cell__foot">{totals.classes} classes included</div>
        </div>
        <div className="kpi-cell">
          <div className="kpi-cell__label">Sessions held</div>
          <div className="kpi-cell__value">{sessionsHeld.toLocaleString()}</div>
          <div className="kpi-cell__foot">Completed sessions</div>
        </div>
        <div className="kpi-cell">
          <div className="kpi-cell__label">At-risk students</div>
          <div className="kpi-cell__value" style={{ color: 'var(--red)' }}>
            {atRiskStudents.length}
          </div>
          <div className="kpi-cell__foot">{riskRate}% of enrolled students</div>
        </div>
        <div className="kpi-cell">
          <div className="kpi-cell__label">Attendance records</div>
          <div className="kpi-cell__value">{attendanceRecords.toLocaleString()}</div>
          <div className="kpi-cell__foot">Across completed sessions</div>
        </div>
      </div>

      <div className="grid grid-2-1 mt-20">
        <section className="card">
          <div className="card__header">
            <div>
              <h3 className="card__title">Attendance over time</h3>
              <p className="card__sub">
                {department === 'all' ? 'Institution-wide' : department} · {termLabel} · {rangeLabel}
              </p>
            </div>
            <Badge tone={Number(weightedRate) >= 90 ? 'green' : 'amber'} dot>
              {weightedRate === '—' ? 'No attendance data' : Number(weightedRate) >= 90 ? 'At target' : 'Below target'}
            </Badge>
          </div>
          <div className="card__body" style={{ paddingTop: 12 }}>
            <LineChart data={adminTrend} height={252} reference={{ value: 90, label: 'Target 90%' }} />
          </div>
          <div className="card__footer">
            <span className="chart-legend">
              <span className="chart-legend__item">
                <span className="legend-dot" style={{ background: '#2563EB' }} />
                Weighted attendance
              </span>
              <span className="chart-legend__item">
                <span className="legend-dot" style={{ background: '#CBD5E1' }} />
                Institutional target
              </span>
            </span>
            <span className="tiny muted">Weighted from present, late and absent records</span>
          </div>
        </section>

        <section className="card">
          <div className="card__header">
            <div>
              <h3 className="card__title">Record distribution</h3>
              <p className="card__sub">All attendance records this term</p>
            </div>
            <Icon name="pieChart" size={17} className="muted" />
          </div>
          <div className="card__body">
            <div className="donut-wrap" style={{ justifyContent: 'center' }}>
              <Donut
                data={adminDistribution}
                size={150}
                thickness={19}
                centerValue={`${kpis.adminRate}%`}
                centerLabel="Attendance"
              />
            </div>
            <div className="legend-list mt-16">
              {adminDistribution.map((item) => (
                <div className="legend-row" key={item.label}>
                  <span className="legend-dot" style={{ background: item.color }} />
                  <span className="legend-row__label">{item.label}</span>
                  <span className="legend-row__value">{item.value}%</span>
                </div>
              ))}
            </div>
          </div>
          <div className="card__footer">
            <span className="tiny muted">{attendanceRecords.toLocaleString()} attendance records</span>
            <a className="card-link" href="#/admin/monitoring">
              Live view <Icon name="arrowRight" size={12} />
            </a>
          </div>
        </section>
      </div>

      <div className="grid grid-2-1 mt-20">
        <section className="card">
          <div className="card__header card__header--bordered">
            <div>
              <h3 className="card__title">Department performance</h3>
              <p className="card__sub">Attendance rate, enrollment and term trend</p>
            </div>
            <Button size="sm" icon="download" onClick={exportDepartmentReport}>
              Export
            </Button>
          </div>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Department</th>
                  <th>Students</th>
                  <th>Classes</th>
                  <th>Attendance</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {visibleDepartments.map((item) => (
                  <tr key={item.code}>
                    <td>
                      <span className="dept-pill">
                        <span className="dept-dot" style={{ background: item.color }} />
                        {item.name}
                      </span>
                      <div className="cell-muted">{item.code}</div>
                    </td>
                    <td>{item.students.toLocaleString()}</td>
                    <td>{item.classes}</td>
                    <td>
                      <RateCell value={item.rate} />
                    </td>
                    <td>
                      <Badge tone={item.rate >= 90 ? 'green' : item.rate >= 85 ? 'amber' : 'red'} dot>
                        {item.rate >= 90 ? 'On track' : item.rate >= 85 ? 'Monitor' : 'Needs review'}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="table-footer">
            <span>
              {visibleDepartments.length} departments · {totals.students.toLocaleString()} students ·{' '}
              {totals.classes} classes
            </span>
            <span className="tiny muted">Weighted institution rate: {weightedRate}%</span>
          </div>
        </section>

        <section className="card">
          <div className="card__header">
            <div>
              <h3 className="card__title">Attendance by weekday</h3>
              <p className="card__sub">Records this week</p>
            </div>
            <ChartLegend
              items={[
                { label: 'Present', color: '#2563EB' },
                { label: 'Late', color: '#D97706' },
                { label: 'Absent', color: '#DC2626' },
              ]}
            />
          </div>
          <div className="card__body" style={{ paddingTop: 12 }}>
            <BarChart data={weeklyAttendance} height={230} />
          </div>
          <div className="card__footer">
            <span className="tiny muted">
              {lowestAttendanceDay
                ? `${lowestAttendanceDay.label} has the lowest recorded rate (${lowestAttendanceDay.rate}%).`
                : 'No completed attendance records for this week.'}
            </span>
          </div>
        </section>
      </div>

      <div className="grid grid-3 mt-20">
        <section className="card">
          <div className="card__body">
            <div className="row row--between">
              <div className="mini-label">At-risk population</div>
              <Badge tone="red">{riskRate}%</Badge>
            </div>
            <div className="stat-card__value mt-8">
              {atRiskStudents.length} <span>students</span>
            </div>
            <div className="tiny muted mt-4">Current institutional risk threshold: {institution.riskWarningPct}%</div>
            <Progress value={riskRate} tone="red" className="mt-12" />
            <div className="row row--between mt-8">
              <span className="tiny muted">Based on student risk levels</span>
            </div>
          </div>
        </section>

        <section className="card">
          <div className="card__body">
            <div className="row row--between">
              <div className="mini-label">Live sessions</div>
              <Icon name="activity" size={15} className="muted" />
            </div>
            <div className="stat-card__value mt-8">
              {kpis.liveNow}
            </div>
            <div className="tiny muted mt-4">Currently active in the database</div>
            <Progress value={kpis.liveNow ? 100 : 0} tone="green" className="mt-12" />
            <div className="row row--between mt-8"><span className="tiny muted">{kpis.checkinsToday} check-ins recorded today</span></div>
          </div>
        </section>

        <section className="card">
          <div className="card__body">
            <div className="row row--between">
              <div className="mini-label">Completed sessions</div>
              <Badge tone="slate">Database</Badge>
            </div>
            <div className="stat-card__value mt-8">
              {sessionsHeld.toLocaleString()} <span>sessions</span>
            </div>
            <div className="tiny muted mt-4">Across institution classes</div>
            <Progress value={sessionsHeld ? 100 : 0} tone="blue" className="mt-12" />
          </div>
        </section>
      </div>

      <section className="card mt-20">
        <div className="card__header card__header--bordered">
          <div>
            <h3 className="card__title">Export center</h3>
            <p className="card__sub">Accreditation and compliance packages</p>
          </div>
          <Badge tone="slate">Database exports</Badge>
        </div>
        <div className="card__body">
          <div className="grid grid-3" style={{ gap: 12 }}>
            {reportCards.map((report) => (
              <div
                key={report.id}
                className="card"
                style={{ padding: 14, boxShadow: 'none', display: 'flex', flexDirection: 'column', gap: 8 }}
              >
                <span className={cn('stat-card__icon', `stat-card__icon--${report.tone}`)}>
                  <Icon name={report.icon} size={17} />
                </span>
                <div className="strong" style={{ fontSize: 13 }}>
                  {report.title}
                </div>
                <p className="tiny muted" style={{ lineHeight: 1.5 }}>
                  {report.text}
                </p>
                <div className="tiny muted">{report.meta}</div>
                <Button
                  size="sm"
                  variant="secondary"
                  icon="download"
                  className="mt-8"
                  onClick={() => runReport(report.id)}
                >
                  Generate
                </Button>
              </div>
            ))}
          </div>

          <div className="info-banner mt-16">
            <Icon name="shield" size={15} className="info-banner__icon" />
            <span>
              <strong>Data source:</strong> report values are loaded from your institution database for {termLabel} · {rangeLabel}.
            </span>
          </div>
        </div>
      </section>

      <section className="card mt-20">
        <div className="card__header card__header--bordered">
          <div>
            <h3 className="card__title">Class-level detail</h3>
            <p className="card__sub">Classes in the database · {termLabel}</p>
          </div>
          <Button size="sm" icon="download" onClick={exportClassReport}>
            Export table
          </Button>
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Class</th>
                <th>Students</th>
                <th>Sessions</th>
                <th>Present</th>
                <th>Late</th>
                <th>Absent</th>
                <th>Attendance</th>
              </tr>
            </thead>
            <tbody>
              {classReports.map((item) => (
                <tr key={item.classId}>
                  <td>
                    <div className="cell-strong">{item.code}</div>
                    <div className="cell-muted">{item.title}</div>
                  </td>
                  <td>{item.students}</td>
                  <td>{item.sessions}</td>
                  <td>{item.present}</td>
                  <td>{item.late}</td>
                  <td>{item.absent}</td>
                  <td>
                    <RateCell value={item.rate} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="table-footer">
          <span>{classReports.length} classes · {sessionsHeld} sessions · {attendanceRecords} records</span>
          <span className="tiny muted">Cancelled sessions and excused absences excluded from rate</span>
        </div>
      </section>

      {/* Global Teacher Reports */}
      <section className="card mt-20">
        <div className="card__header card__header--bordered">
          <div>
            <h3 className="card__title">Teacher performance & attendance reports</h3>
            <p className="card__sub">Institutional overview of instructor classes, active students, and overall attendance</p>
          </div>
          <Button
            size="sm"
            icon="download"
            onClick={() => {
              downloadCsv(
                'classtrack-teacher-performance.csv',
                teachers.map((t) => ({
                  Teacher: t.name,
                  Email: t.email,
                  Department: t.department,
                  Classes: t.classes,
                  Students: t.students,
                  'Attendance rate': t.rate != null ? `${t.rate}%` : 'N/A',
                  Status: t.status,
                })),
              )
              toast({ title: 'Teacher performance exported', text: `${teachers.length} instructor rows downloaded.` })
            }}
          >
            Export teachers
          </Button>
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Teacher</th>
                <th>Department</th>
                <th>Assigned Classes</th>
                <th>Enrolled Students</th>
                <th>Overall Attendance</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {teachers.map((t) => (
                <tr key={t.id}>
                  <td>
                    <div className="row" style={{ gap: 8 }}>
                      <div
                        className="avatar avatar--sm"
                        style={{ background: t.color, color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                      >
                        {t.initials}
                      </div>
                      <div>
                        <div className="cell-strong">{t.name}</div>
                        <div className="cell-muted">{t.email}</div>
                      </div>
                    </div>
                  </td>
                  <td>{t.department}</td>
                  <td>{t.classes} classes</td>
                  <td>{t.students} students</td>
                  <td>
                    <RateCell value={t.rate} />
                  </td>
                  <td>
                    <Badge tone={t.status === 'active' ? 'green' : t.status === 'watch' ? 'amber' : 'slate'} dot>
                      {t.status === 'active' ? 'Active' : t.status === 'watch' ? 'Monitor' : t.status}
                    </Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Institutional Module Statistics */}
      {moduleReports.length > 0 && (
        <section className="card mt-20">
          <div className="card__header card__header--bordered">
            <div>
              <h3 className="card__title">Institution module statistics</h3>
              <p className="card__sub">Course module breakdown across all degree tracks and departments</p>
            </div>
            <Button
              size="sm"
              icon="download"
              onClick={() => {
                downloadCsv(
                  'classtrack-modules.csv',
                  moduleReports.map((m) => ({
                    Module: m.code,
                    Title: m.title,
                    Credits: m.credits,
                    Hours: m.hoursTotal,
                    Teacher: m.teacher,
                    Classes: m.classesCount,
                    Sessions: m.sessionsCount,
                    'Attendance rate': m.rate != null ? `${m.rate}%` : 'N/A',
                  })),
                )
                toast({ title: 'Module report exported' })
              }}
            >
              Export modules
            </Button>
          </div>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Module</th>
                  <th>Lead Teacher</th>
                  <th>Credits</th>
                  <th>Hours</th>
                  <th>Classes</th>
                  <th>Sessions</th>
                  <th>Attendance Rate</th>
                </tr>
              </thead>
              <tbody>
                {moduleReports.map((m) => (
                  <tr key={m.id}>
                    <td>
                      <div className="cell-strong">{m.code}</div>
                      <div className="cell-muted">{m.title}</div>
                    </td>
                    <td>{m.teacher}</td>
                    <td>{m.credits} cr</td>
                    <td>{m.hoursTotal}h</td>
                    <td>{m.classesCount}</td>
                    <td>{m.sessionsCount}</td>
                    <td><RateCell value={m.rate} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  )
}
