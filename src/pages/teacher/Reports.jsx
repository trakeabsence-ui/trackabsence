import { useMemo, useState } from 'react'
import { Icon } from '../../components/Icons'
import { Avatar, Badge, Button, RateCell, useToast } from '../../components/ui'
import { PageHeader } from '../../components/Layout'
import { BarChart, ChartLegend, Donut, LineChart } from '../../components/Charts'
import { useAppData } from '../../lib/data'
import { downloadCsv, formatPct } from '../../lib/utils'
import { cn } from '../../lib/utils'

export default function TeacherReports() {
  const toast = useToast()
  const { data } = useAppData()
  const {
    atRiskStudents,
    classReports,
    moduleReports = [],
    classes,
    students,
    sessionHistory,
    teacherDistribution,
    teacherTrend,
    weeklyAttendance,
    institution,
  } = data

  const [activeTab, setActiveTab] = useState('classes') // 'classes' | 'students' | 'modules' | 'sessions'
  const [classFilter, setClassFilter] = useState('all')
  const [range, setRange] = useState('term')
  const [term, setTerm] = useState('current')
  const [studentSearch, setStudentSearch] = useState('')

  const filteredClasses = useMemo(
    () => (classFilter === 'all' ? classReports : classReports.filter((item) => item.classId === classFilter)),
    [classFilter, classReports],
  )

  const filteredStudents = useMemo(() => {
    return students
      .filter((s) => (classFilter === 'all' ? true : s.classId === classFilter))
      .filter((s) =>
        `${s.name} ${s.number} ${s.className}`.toLowerCase().includes(studentSearch.toLowerCase()),
      )
  }, [students, classFilter, studentSearch])

  const totals = useMemo(
    () =>
      filteredClasses.reduce(
        (accumulator, item) => ({
          present: accumulator.present + item.present,
          late: accumulator.late + item.late,
          absent: accumulator.absent + item.absent,
          sessions: accumulator.sessions + item.sessions,
        }),
        { present: 0, late: 0, absent: 0, sessions: 0 },
      ),
    [filteredClasses],
  )

  const totalRecords = totals.present + totals.late + totals.absent
  const rate = totalRecords > 0
    ? (((totals.present + totals.late * 0.5) / totalRecords) * 100).toFixed(1)
    : '—'
  const numericRate = rate === '—' ? null : Number(rate)
  const trendChange = teacherTrend.length > 1
    ? Math.round((teacherTrend[teacherTrend.length - 1].value - teacherTrend[0].value) * 10) / 10
    : null

  const strongest = [...classReports].sort((a, b) => b.rate - a.rate)[0]
  const weakest = [...classReports].sort((a, b) => a.rate - b.rate)[0]
  const cancelledCount = data.raw.sessions.filter((session) => session.status === 'cancelled').length

  const exportCurrentReport = () => {
    if (activeTab === 'classes') {
      downloadCsv(
        'classtrack-class-attendance-report.csv',
        filteredClasses.map((item) => ({
          Class: item.code,
          Course: item.title,
          Students: item.students,
          Sessions: item.sessions,
          Present: item.present,
          Late: item.late,
          Absent: item.absent,
          'Attendance rate': formatPct(item.rate),
        })),
      )
      toast({ title: 'Class report exported', text: `${filteredClasses.length} rows downloaded.` })
    } else if (activeTab === 'students') {
      downloadCsv(
        'classtrack-student-absences-report.csv',
        filteredStudents.map((item) => ({
          'Student Number': item.number,
          Name: item.name,
          Email: item.email,
          Class: item.className,
          Absences: item.absences,
          'Late arrivals': item.late,
          'Total sessions': item.sessions,
          'Attendance rate': formatPct(item.attendance),
          'Risk Level': item.risk,
        })),
      )
      toast({ title: 'Student report exported', text: `${filteredStudents.length} rows downloaded.` })
    } else if (activeTab === 'modules') {
      downloadCsv(
        'classtrack-module-statistics.csv',
        moduleReports.map((item) => ({
          Code: item.code,
          Title: item.title,
          Credits: item.credits,
          Hours: item.hoursTotal,
          Classes: item.classesCount,
          'Sessions held': item.sessionsCount,
          Present: item.present,
          Late: item.late,
          Absent: item.absent,
          'Attendance rate': formatPct(item.rate),
        })),
      )
      toast({ title: 'Module report exported', text: `${moduleReports.length} modules downloaded.` })
    } else {
      downloadCsv(
        'classtrack-session-history.csv',
        sessionHistory.map((item) => ({
          Date: item.date,
          Time: item.time,
          Status: item.status,
          Present: item.present,
          Late: item.late,
          Absent: item.absent,
          'Attendance rate': formatPct(item.rate),
          Notes: item.note || '',
        })),
      )
      toast({ title: 'Session history exported', text: `${sessionHistory.length} sessions downloaded.` })
    }
  }

  return (
    <>
      <PageHeader
        eyebrow="Analytics & Scheduling"
        title="Attendance & session reports"
        subtitle="Institutional attendance analytics, module statistics, student lateness logs, and historical audit sessions."
        actions={
          <>
            <Button icon="download" onClick={exportCurrentReport}>
              Export {activeTab.charAt(0).toUpperCase() + activeTab.slice(1)} CSV
            </Button>
            <Button
              variant="primary"
              icon="fileText"
              onClick={() =>
                toast({
                  type: 'info',
                  title: 'Generating PDF report',
                  text: 'Formatted analytics report downloading in Africa/Casablanca time.',
                })
              }
            >
              Download PDF
            </Button>
          </>
        }
      />

      {/* Tabs navigation */}
      <div className="filter-tabs mb-16" style={{ borderBottom: '1px solid var(--border)', paddingBottom: 10 }}>
        <button
          type="button"
          className={cn('filter-tab', activeTab === 'classes' && 'is-active')}
          onClick={() => setActiveTab('classes')}
        >
          Class attendance percentages
          <span className="filter-tab__count">{filteredClasses.length}</span>
        </button>
        <button
          type="button"
          className={cn('filter-tab', activeTab === 'students' && 'is-active')}
          onClick={() => setActiveTab('students')}
        >
          Student absences & lateness
          <span className="filter-tab__count">{filteredStudents.length}</span>
        </button>
        <button
          type="button"
          className={cn('filter-tab', activeTab === 'modules' && 'is-active')}
          onClick={() => setActiveTab('modules')}
        >
          Module statistics
          <span className="filter-tab__count">{moduleReports.length}</span>
        </button>
        <button
          type="button"
          className={cn('filter-tab', activeTab === 'sessions' && 'is-active')}
          onClick={() => setActiveTab('sessions')}
        >
          Session history
          <span className="filter-tab__count">{sessionHistory.length}</span>
        </button>
      </div>

      <div className="filter-bar mb-20">
        <span className="filter-bar__label">
          <Icon name="filter" size={14} /> Filters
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
          style={{ width: 170 }}
          value={range}
          onChange={(event) => setRange(event.target.value)}
          aria-label="Date range"
        >
          <option value="term">{institution.term}</option>
          <option value="month">Last 30 days</option>
          <option value="week">Last 7 days</option>
        </select>
        <select
          className="select select--sm"
          style={{ width: 190 }}
          value={classFilter}
          onChange={(event) => setClassFilter(event.target.value)}
          aria-label="Class"
        >
          <option value="all">All classes</option>
          {classes.filter((item) => item.status === 'active').map((item) => (
            <option key={item.id} value={item.id}>{item.code} · {item.title}</option>
          ))}
        </select>
        <span className="toolbar__spacer" />
        <span className="row tiny muted" style={{ gap: 5 }}>
          <span className="status-dot" /> Timezone: {institution.timezone}
        </span>
      </div>

      <div className="kpi-strip">
        <div className="kpi-cell">
          <div className="kpi-cell__label">Attendance rate</div>
          <div className="kpi-cell__value">{rate}<span>%</span></div>
          <div className="kpi-cell__foot">
            {trendChange === null ? 'Active term baseline' : `${trendChange > 0 ? '+' : ''}${trendChange} pts across recorded dates`}
          </div>
        </div>
        <div className="kpi-cell">
          <div className="kpi-cell__label">Sessions held</div>
          <div className="kpi-cell__value">{totals.sessions}</div>
          <div className="kpi-cell__foot">{cancelledCount} cancelled sessions preserved</div>
        </div>
        <div className="kpi-cell">
          <div className="kpi-cell__label">Present records</div>
          <div className="kpi-cell__value">{totals.present.toLocaleString()}</div>
          <div className="kpi-cell__foot">{totalRecords ? Math.round((totals.present / totalRecords) * 100) : 0}% of all check-ins</div>
        </div>
        <div className="kpi-cell">
          <div className="kpi-cell__label">Late arrivals</div>
          <div className="kpi-cell__value">{totals.late}</div>
          <div className="kpi-cell__foot">Tracked & recorded</div>
        </div>
        <div className="kpi-cell">
          <div className="kpi-cell__label">Absent records</div>
          <div className="kpi-cell__value">{totals.absent}</div>
          <div className="kpi-cell__foot">{totalRecords ? Math.round((totals.absent / totalRecords) * 100) : 0}% unexcused</div>
        </div>
      </div>

      {/* TAB 1: CLASS ATTENDANCE PERCENTAGES */}
      {activeTab === 'classes' && (
        <>
          <div className="grid grid-2-1 mt-20">
            <section className="card">
              <div className="card__header">
                <div>
                  <h3 className="card__title">Attendance trend</h3>
                  <p className="card__sub">
                    {classFilter === 'all' ? 'All classes' : classes.find((item) => item.id === classFilter)?.code} · {institution.term}
                  </p>
                </div>
                <Badge tone={numericRate !== null && numericRate >= 90 ? 'green' : 'amber'} dot>
                  {numericRate === null ? 'No data' : numericRate >= 90 ? 'Above target' : 'Below target'}
                </Badge>
              </div>
              <div className="card__body" style={{ paddingTop: 12 }}>
                <LineChart points={teacherTrend} height={180} />
              </div>
            </section>

            <section className="card">
              <div className="card__header">
                <div>
                  <h3 className="card__title">Status distribution</h3>
                  <p className="card__sub">Recorded attendance outcomes</p>
                </div>
              </div>
              <div className="card__body" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14 }}>
                <Donut data={teacherDistribution} size={150} thickness={18} centerValue={`${rate}%`} centerLabel="avg rate" />
                <ChartLegend items={teacherDistribution} />
              </div>
            </section>
          </div>

          <section className="card card--flush mt-20">
            <div className="card__header card__header--bordered">
              <div>
                <h3 className="card__title">Class attendance percentages</h3>
                <p className="card__sub">Detailed class statistics with student counts and weighted rates</p>
              </div>
              <Button size="sm" icon="download" onClick={exportCurrentReport}>
                Export table
              </Button>
            </div>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Class</th>
                    <th>Students</th>
                    <th>Sessions</th>
                    <th>Present</th>
                    <th>Late</th>
                    <th>Absent</th>
                    <th>Attendance rate</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredClasses.map((item) => (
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
                      <td><RateCell value={item.rate} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}

      {/* TAB 2: STUDENT ABSENCES & LATENESS */}
      {activeTab === 'students' && (
        <section className="card card--flush mt-20">
          <div className="card__header card__header--bordered">
            <div>
              <h3 className="card__title">Student absences and lateness register</h3>
              <p className="card__sub">Individual attendance records, lateness tracking, and risk classifications</p>
            </div>
            <div className="search-field" style={{ maxWidth: 240 }}>
              <Icon name="search" size={15} />
              <input
                className="input"
                placeholder="Search students…"
                value={studentSearch}
                onChange={(e) => setStudentSearch(e.target.value)}
              />
            </div>
          </div>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Student</th>
                  <th>ID Number</th>
                  <th>Enrolled Class</th>
                  <th>Absences</th>
                  <th>Late arrivals</th>
                  <th>Total sessions</th>
                  <th>Attendance rate</th>
                  <th>Risk flag</th>
                </tr>
              </thead>
              <tbody>
                {filteredStudents.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <div className="row" style={{ gap: 8 }}>
                        <Avatar name={item.name} size="sm" color={item.color} />
                        <div>
                          <div className="cell-strong">{item.name}</div>
                          <div className="cell-muted">{item.email}</div>
                        </div>
                      </div>
                    </td>
                    <td className="mono">{item.number}</td>
                    <td>{item.className}</td>
                    <td>
                      <span className={item.absences > 2 ? 'strong text-red' : ''}>
                        {item.absences}
                      </span>
                    </td>
                    <td>
                      <span className={item.late > 0 ? 'text-amber' : ''}>
                        {item.late}
                      </span>
                    </td>
                    <td>{item.sessions}</td>
                    <td><RateCell value={item.attendance} /></td>
                    <td>
                      <Badge
                        tone={
                          item.risk === 'critical'
                            ? 'red'
                            : item.risk === 'at_risk'
                              ? 'amber'
                              : item.risk === 'watch'
                                ? 'yellow'
                                : 'green'
                        }
                        dot
                      >
                        {item.risk === 'critical' ? 'Critical' : item.risk === 'at_risk' ? 'At Risk' : item.risk === 'watch' ? 'Watch' : 'Healthy'}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* TAB 3: MODULE STATISTICS */}
      {activeTab === 'modules' && (
        <section className="card card--flush mt-20">
          <div className="card__header card__header--bordered">
            <div>
              <h3 className="card__title">Module statistics</h3>
              <p className="card__sub">Curricular module attendance performance, credit weight, and session counts</p>
            </div>
            <Button size="sm" icon="download" onClick={exportCurrentReport}>
              Export modules
            </Button>
          </div>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Module</th>
                  <th>Lead Teacher</th>
                  <th>Credits</th>
                  <th>Planned Hours</th>
                  <th>Classes</th>
                  <th>Completed Sessions</th>
                  <th>Present</th>
                  <th>Late</th>
                  <th>Absent</th>
                  <th>Attendance rate</th>
                </tr>
              </thead>
              <tbody>
                {moduleReports.map((mod) => (
                  <tr key={mod.id}>
                    <td>
                      <div className="cell-strong">{mod.code}</div>
                      <div className="cell-muted">{mod.title}</div>
                    </td>
                    <td>{mod.teacher}</td>
                    <td>{mod.credits} cr</td>
                    <td>{mod.hoursTotal}h</td>
                    <td>{mod.classesCount}</td>
                    <td>{mod.sessionsCount}</td>
                    <td>{mod.present}</td>
                    <td>{mod.late}</td>
                    <td>{mod.absent}</td>
                    <td><RateCell value={mod.rate} /></td>
                  </tr>
                ))}
                {moduleReports.length === 0 && (
                  <tr>
                    <td colSpan={10} style={{ textAlign: 'center', padding: 24 }} className="muted">
                      No module statistics available.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* TAB 4: SESSION HISTORY */}
      {activeTab === 'sessions' && (
        <section className="card card--flush mt-20">
          <div className="card__header card__header--bordered">
            <div>
              <h3 className="card__title">Session history & change audit</h3>
              <p className="card__sub">Preserved historical sessions with completion, cancellation, and rescheduling reasons</p>
            </div>
            <Button size="sm" icon="download" onClick={exportCurrentReport}>
              Export history
            </Button>
          </div>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Date & Time</th>
                  <th>Status</th>
                  <th>Present</th>
                  <th>Late</th>
                  <th>Absent</th>
                  <th>Attendance rate</th>
                  <th>Notes / Cancellation reason</th>
                </tr>
              </thead>
              <tbody>
                {sessionHistory.map((s) => (
                  <tr key={s.id}>
                    <td>
                      <div className="cell-strong">{s.date}</div>
                      <div className="cell-muted">{s.time}</div>
                    </td>
                    <td>
                      <Badge
                        tone={
                          s.status === 'completed'
                            ? 'green'
                            : s.status === 'cancelled'
                              ? 'red'
                              : s.status === 'rescheduled'
                                ? 'purple'
                                : 'blue'
                        }
                      >
                        {s.status}
                      </Badge>
                    </td>
                    <td>{s.present}</td>
                    <td>{s.late}</td>
                    <td>{s.absent}</td>
                    <td><RateCell value={s.rate} /></td>
                    <td>
                      {s.note ? (
                        <span className="small muted">
                          <Icon name="fileText" size={12} className="inline-icon mr-4" />
                          {s.note}
                        </span>
                      ) : (
                        <span className="tiny muted">—</span>
                      )}
                    </td>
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
