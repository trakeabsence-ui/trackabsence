import { supabase } from '../supabase'
import type { Profile } from '../types'

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const COLORS = ['#2563EB', '#7C3AED', '#0D9488', '#D97706', '#DB2777', '#475569', '#0EA5E9', '#8B5CF6', '#16A34A']
const TINTS = ['#EFF6FF', '#F5F3FF', '#F0FDFA', '#FFFBEB', '#FDF2F8', '#F1F5F9', '#E0F2FE', '#F3E8FF', '#DCFCE7']

export interface AppData {
  institution: any
  currentUser: any
  adminUser: any
  classes: any[]
  students: any[]
  atRiskStudents: any[]
  timetable: any[]
  weekdays: string[]
  currentSession: any
  todaySchedule: any[]
  sessionHistory: any[]
  checkinFeed: any[]
  teacherTrend: any[]
  teacherDistribution: any[]
  weeklyAttendance: any[]
  classReports: any[]
  moduleReports: any[]
  departments: any[]
  teachers: any[]
  liveSessions: any[]
  alerts: any[]
  notifications: any[]
  heatmap: any
  teacherLeaderboard: any[]
  teacherClasses: any[]
  kpis: any
  raw: {
    classes: any[]
    profiles: any[]
    departments: any[]
    sessions: any[]
    attendance: any[]
    students: any[]
    enrollments: any[]
  }
}

function safeNum(value: any, fallback = 0) {
  const n = Number(value)
  return Number.isFinite(n) ? n : fallback
}

function rate(present: number, late: number, absent: number) {
  const total = present + late + absent
  if (!total) return null
  return Math.round(((present + 0.5 * late) / total) * 1000) / 10
}

function initials(first: string, last: string) {
  return `${(first || '')[0] ?? ''}${(last || '')[0] ?? ''}`.toUpperCase()
}

function fmtDate(value: string | null | undefined) {
  if (!value) return '—'
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })
}

function fmtTime(value: string | null | undefined) {
  if (!value) return '—'
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false })
}

function isoDate(value: string) {
  return new Date(value).toISOString().slice(0, 10)
}

function weekdayIndex(value: number) {
  return value >= 1 && value <= 7 ? value - 1 : 0
}

function timeOf(value: string) {
  return value?.slice(0, 5) ?? ''
}

function riskFor(value: string) {
  return value || 'healthy'
}

function trendValue(days: any[], classIds: string[], attendance: any[], sessions: any[]) {
  const sessionsById = new Map(sessions.map((s) => [s.id, s]))
  const allowed = new Set(classIds)
  const byDay = new Map<string, { present: number; late: number; absent: number }>()
  for (const row of attendance) {
    const session = sessionsById.get(row.session_id)
    if (!session || !allowed.has(session.class_id) || session.status !== 'completed') continue
    const key = isoDate(session.starts_at)
    const bucket = byDay.get(key) ?? { present: 0, late: 0, absent: 0 }
    if (row.status === 'present') bucket.present += 1
    else if (row.status === 'late') bucket.late += 1
    else if (row.status === 'absent') bucket.absent += 1
    byDay.set(key, bucket)
  }
  const keys = [...byDay.keys()].sort().slice(-9)
  return keys.map((key) => {
    const b = byDay.get(key)!
    return { label: fmtDate(key).replace(/^[A-Za-z]+, /, ''), value: rate(b.present, b.late, b.absent) ?? 0 }
  })
}

export async function loadAppData(profile: Profile): Promise<AppData> {
  const institutionId = profile.institution_id

  const [
    institutionRes,
    termsRes,
    departmentsRes,
    profilesRes,
    classesRes,
    classAttendanceRes,
    rulesRes,
    studentAttendanceRes,
    enrollmentsRes,
    sessionsRes,
    attendanceRes,
    notificationsRes,
    privateRes,
    teacherPerfRes,
    summaryRes,
    modulesRes,
    classModulesRes,
  ] = await Promise.all([
    supabase.from('institutions').select('*').eq('id', institutionId).maybeSingle(),
    supabase.from('terms').select('id, name, is_active, starts_on, ends_on').eq('institution_id', institutionId),
    supabase.from('departments').select('id, name, code').eq('institution_id', institutionId),
    supabase
      .from('profiles')
      .select('id, institution_id, role, first_name, last_name, email, title, department_id, status, last_active_at, created_at, avatar_url')
      .eq('institution_id', institutionId)
      .is('deleted_at', null),
    supabase.from('classes').select('*').eq('institution_id', institutionId).is('deleted_at', null),
    supabase.from('v_class_attendance').select('*').eq('institution_id', institutionId),
    supabase
      .from('schedule_rules')
      .select('id, class_id, weekday, starts_at_time, ends_at_time, room, is_active')
      .eq('institution_id', institutionId)
      .eq('is_active', true),
    supabase.from('v_student_attendance').select('*').eq('institution_id', institutionId),
    supabase
      .from('enrollments')
      .select('class_id, student_id, status')
      .eq('institution_id', institutionId)
      .eq('status', 'active')
      .is('deleted_at', null),
    supabase
      .from('sessions')
      .select('id, class_id, class_module_id, teacher_id, starts_at, ends_at, room, status, qr_enabled, opened_at, closed_at, cancel_reason, notes')
      .eq('institution_id', institutionId)
      .order('starts_at', { ascending: false })
      .limit(500),
    supabase
      .from('attendance')
      .select('id, session_id, student_id, status, late_minutes, notes, justification_reason, justification_url, source, marked_by, marked_at')
      .eq('institution_id', institutionId)
      .order('marked_at', { ascending: false })
      .limit(2000),
    supabase
      .from('notifications')
      .select('id, kind, title, body, link, read_at, created_at')
      .eq('user_id', profile.id)
      .order('created_at', { ascending: false })
      .limit(20),
    supabase.from('teacher_private_details').select('*').eq('teacher_id', profile.id).maybeSingle(),
    supabase.from('v_teacher_performance').select('*').eq('institution_id', institutionId),
    supabase.from('v_institution_summary').select('*').eq('institution_id', institutionId).maybeSingle(),
    supabase.from('modules').select('*').eq('institution_id', institutionId).is('deleted_at', null),
    supabase.from('class_modules').select('*').eq('institution_id', institutionId),
  ])

  const queryResults = [
    ['institution', institutionRes],
    ['terms', termsRes],
    ['departments', departmentsRes],
    ['profiles', profilesRes],
    ['classes', classesRes],
    ['class attendance', classAttendanceRes],
    ['schedule rules', rulesRes],
    ['student attendance', studentAttendanceRes],
    ['enrollments', enrollmentsRes],
    ['sessions', sessionsRes],
    ['attendance', attendanceRes],
    ['notifications', notificationsRes],
    ['private teacher details', privateRes],
    ['teacher performance', teacherPerfRes],
    ['institution summary', summaryRes],
  ] as const
  for (const [resource, result] of queryResults) {
    if (result.error) {
      throw new Error(`Unable to load ${resource}: ${result.error.message}`)
    }
  }

  if (!institutionRes.data) {
    throw new Error('The institution assigned to this profile could not be found.')
  }

  const institutionRow = institutionRes.data
  const terms = termsRes.data ?? []
  const activeTerm = terms.find((t: any) => t.is_active) ?? terms[0] ?? null
  const departments = departmentsRes.data ?? []
  const profiles = profilesRes.data ?? []
  const classesRaw = classesRes.data ?? []
  const classAttendance = classAttendanceRes.data ?? []
  const rules = rulesRes.data ?? []
  const studentAttendance = studentAttendanceRes.data ?? []
  const enrollments = enrollmentsRes.data ?? []
  const sessions = sessionsRes.data ?? []
  const attendance = attendanceRes.data ?? []
  const notifications = notificationsRes.data ?? []
  const privateDetails = privateRes.data ?? {}
  const teacherPerf = teacherPerfRes.data ?? []
  const summary = summaryRes.data ?? {}

  const profileById = new Map(profiles.map((p: any) => [p.id, p]))
  const deptById = new Map(departments.map((d: any) => [d.id, d]))
  const classById = new Map(classesRaw.map((c: any) => [c.id, c]))
  const classAttendanceById = new Map(classAttendance.map((c: any) => [c.class_id, c]))
  const enrollmentByStudent = new Map(enrollments.map((e: any) => [e.student_id, e]))

  const isTeacher = profile.role === 'teacher'
  const visibleClasses = classesRaw
  const visibleClassIds = new Set(visibleClasses.map((c: any) => c.id))

  const classes = visibleClasses.map((c: any, index: number) => {
    const stat = classAttendanceById.get(c.id) ?? {}
    const teacher = profileById.get(c.teacher_id) as any
    const dept = c.department_id ? deptById.get(c.department_id) as any : null
    const classRules = rules.filter((r: any) => r.class_id === c.id)
    const days = classRules.map((r: any) => DAYS[weekdayIndex(r.weekday)])
    const schedule = classRules
      .map((r: any) => `${DAYS[weekdayIndex(r.weekday)]} ${timeOf(r.starts_at_time)}–${timeOf(r.ends_at_time)}`)
      .join(' · ')
    const color = c.color || COLORS[index % COLORS.length]
    const next = sessions
      .filter((s: any) => s.class_id === c.id && ['scheduled', 'live'].includes(s.status))
      .sort((a: any, b: any) => new Date(a.starts_at).getTime() - new Date(b.starts_at).getTime())[0]
    return {
      id: c.id,
      code: c.code,
      title: c.title,
      description: c.description ?? '',
      teacher: teacher ? `${teacher.first_name} ${teacher.last_name}` : '—',
      teacherId: c.teacher_id,
      department: dept?.name ?? '—',
      term: activeTerm?.name ?? '—',
      room: c.room ?? '—',
      days,
      schedule: schedule || 'No schedule configured',
      time: classRules[0] ? timeOf(classRules[0].starts_at_time) : '—',
      students: safeNum(stat.students),
      sessions: safeNum(stat.sessions_held),
      attendance: safeNum(stat.attendance_rate),
      nextSession: next ? `${fmtDate(next.starts_at)} · ${fmtTime(next.starts_at)}` : 'Not scheduled',
      color,
      tint: TINTS[index % TINTS.length],
      status: c.is_archived ? 'archived' : 'active',
    }
  })

  const students = studentAttendance
    .filter((s: any) => {
      if (!isTeacher) return true
      const enrollment = enrollmentByStudent.get(s.student_id) as any
      return enrollment ? visibleClassIds.has(enrollment.class_id) : true
    })
    .map((s: any, index: number) => {
      const enrollment = enrollmentByStudent.get(s.student_id) as any
      const cls = enrollment ? classById.get(enrollment.class_id) as any : null
      const color = cls?.color || COLORS[index % COLORS.length]
      return {
        id: s.student_id,
        number: s.student_number,
        firstName: s.first_name,
        lastName: s.last_name,
        name: `${s.first_name} ${s.last_name}`,
        email: s.email,
        classId: enrollment?.class_id ?? null,
        classCode: cls?.code ?? '—',
        className: cls?.title ?? 'Unassigned',
        program: s.program,
        year: s.year_level,
        attendance: safeNum(s.attendance_rate),
        absences: safeNum(s.absent_count),
        late: safeNum(s.late_count),
        sessions: safeNum(s.records),
        risk: riskFor(s.risk_level),
        lastSeen: s.updated_at ? fmtDate(s.updated_at) : '—',
        phone: s.phone ?? '—',
        color,
      }
    })

  const atRiskStudents = students
    .filter((s) => s.risk === 'at_risk' || s.risk === 'critical')
    .sort((a, b) => a.attendance - b.attendance)

  const rulesTimetable = rules
    .filter((r: any) => visibleClassIds.has(r.class_id))
    .map((r: any) => {
      const cls = classById.get(r.class_id) as any
      const color = cls?.color || COLORS[0]
      return {
        id: r.id,
        classId: r.class_id,
        day: DAYS[weekdayIndex(r.weekday)],
        start: timeOf(r.starts_at_time),
        end: timeOf(r.ends_at_time),
        room: r.room ?? cls?.room ?? '—',
        code: cls?.code ?? '—',
        title: cls?.title ?? '—',
        color,
        tint: TINTS[0],
      }
    })

  const visibleSessions = sessions.filter((s: any) => visibleClassIds.has(s.class_id))
  const ruleKeys = new Set(rulesTimetable.map((r: any) => `${r.classId}-${r.day}-${r.start}`))
  const sessionEntries: any[] = []
  for (const s of visibleSessions) {
    const sDate = new Date(s.starts_at)
    const day = DAYS[weekdayIndex(sDate.getDay() === 0 ? 7 : sDate.getDay())]
    const start = fmtTime(s.starts_at)
    const end = fmtTime(s.ends_at)
    const key = `${s.class_id}-${day}-${start}`
    if (!ruleKeys.has(key)) {
      ruleKeys.add(key)
      const cls = classById.get(s.class_id) as any
      sessionEntries.push({
        id: s.id,
        classId: s.class_id,
        day,
        start,
        end,
        room: s.room ?? cls?.room ?? '—',
        code: cls?.code ?? '—',
        title: cls?.title ?? '—',
        color: cls?.color || COLORS[0],
        tint: TINTS[0],
      })
    }
  }

  const timetable = [...rulesTimetable, ...sessionEntries]
  const sessionById = new Map(visibleSessions.map((s: any) => [s.id, s]))
  const attendanceBySession = new Map<string, any[]>()
  for (const row of attendance) {
    if (!sessionById.has(row.session_id)) continue
    const list = attendanceBySession.get(row.session_id) ?? []
    list.push(row)
    attendanceBySession.set(row.session_id, list)
  }

  const countsFor = (sessionId: string) => {
    const rows = attendanceBySession.get(sessionId) ?? []
    return {
      present: rows.filter((r) => r.status === 'present').length,
      late: rows.filter((r) => r.status === 'late').length,
      absent: rows.filter((r) => r.status === 'absent').length,
      justified: rows.filter((r) => r.status === 'justified').length,
    }
  }

  const now = Date.now()
  const todayKey = isoDate(new Date().toISOString())
  const live = visibleSessions.find((s: any) => s.status === 'live')
  const nextUpcoming = visibleSessions
    .filter((s: any) => s.status === 'scheduled' && new Date(s.starts_at).getTime() >= now)
    .sort((a: any, b: any) => new Date(a.starts_at).getTime() - new Date(b.starts_at).getTime())[0]
  const featured = live ?? nextUpcoming ?? null
  const featuredClass = featured ? classById.get(featured.class_id) as any : null
  const featuredCounts = featured ? countsFor(featured.id) : { present: 0, late: 0, absent: 0, justified: 0 }
  const expected = featured
    ? enrollments.filter((e: any) => e.class_id === featured.class_id).length
    : 0

  const currentSession = featured
    ? {
        id: featured.id,
        classId: featured.class_id,
        code: featuredClass?.code ?? '—',
        title: featuredClass?.title ?? '—',
        date: fmtDate(featured.starts_at),
        start: fmtTime(featured.starts_at),
        end: fmtTime(featured.ends_at),
        room: featured.room ?? featuredClass?.room ?? '—',
        status: featured.status,
        present: featuredCounts.present,
        late: featuredCounts.late,
        absent: featuredCounts.absent,
        expected,
        elapsed: '',
        remaining: '',
        qrToken: '',
        qrRotation: 0,
      }
    : null

  const todaySchedule = visibleSessions
    .filter((s: any) => isoDate(s.starts_at) === todayKey)
    .sort((a: any, b: any) => new Date(a.starts_at).getTime() - new Date(b.starts_at).getTime())
    .map((s: any) => {
      const cls = classById.get(s.class_id) as any
      const counts = countsFor(s.id)
      return {
        id: s.id,
        startsAt: s.starts_at,
        time: fmtTime(s.starts_at),
        end: fmtTime(s.ends_at),
        code: cls?.code ?? '—',
        title: cls?.title ?? '—',
        room: s.room ?? cls?.room ?? '—',
        status: s.status,
        meta: `${counts.present + counts.late} / ${enrollments.filter((e: any) => e.class_id === s.class_id).length} checked in`,
      }
    })

  const sessionHistory = visibleSessions
    .filter((s: any) => ['completed', 'cancelled', 'rescheduled'].includes(s.status))
    .slice(0, 20)
    .map((s: any) => {
      const counts = countsFor(s.id)
      return {
        id: s.id,
        classId: s.class_id,
        date: fmtDate(s.starts_at),
        time: `${fmtTime(s.starts_at)} – ${fmtTime(s.ends_at)}`,
        present: counts.present,
        late: counts.late,
        absent: counts.absent,
        rate: rate(counts.present, counts.late, counts.absent),
        status: s.status,
        note: s.cancel_reason ?? s.notes ?? undefined,
      }
    })

  const studentById = new Map(studentAttendance.map((s: any) => [s.student_id, s]))
  const checkinFeed = featured
    ? (attendanceBySession.get(featured.id) ?? [])
        .slice(0, 6)
        .map((row) => {
          const student = studentById.get(row.student_id) as any
          return {
            name: student ? `${student.first_name} ${student.last_name}` : 'Student',
            time: fmtTime(row.marked_at),
            late: row.status === 'late',
          }
        })
    : []

  const classIdsForTrend = isTeacher ? [...visibleClassIds] : classesRaw.map((c: any) => c.id)
  const teacherTrend = trendValue([], classIdsForTrend, attendance, sessions)

  const accessibleClassStats = classAttendance.filter((item: any) => visibleClassIds.has(item.class_id))
  const recordCounts = accessibleClassStats.reduce(
    (totals: any, item: any) => ({
      records: totals.records + safeNum(item.records),
      present: totals.present + safeNum(item.present_count),
      late: totals.late + safeNum(item.late_count),
      absent: totals.absent + safeNum(item.absent_count),
      justified: totals.justified + safeNum(item.justified_count),
    }),
    { records: 0, present: 0, late: 0, absent: 0, justified: 0 },
  )
  const distributionRows = attendance.filter((row: any) => {
    const session = sessionById.get(row.session_id)
    return Boolean(session)
  })
  const totalRecords = recordCounts.records
  const teacherDistribution = [
    { label: 'Present', value: totalRecords ? Math.round((recordCounts.present / totalRecords) * 100) : 0, color: '#2563EB' },
    { label: 'Late', value: totalRecords ? Math.round((recordCounts.late / totalRecords) * 100) : 0, color: '#D97706' },
    { label: 'Absent', value: totalRecords ? Math.round((recordCounts.absent / totalRecords) * 100) : 0, color: '#DC2626' },
    { label: 'Excused', value: totalRecords ? Math.round((recordCounts.justified / totalRecords) * 100) : 0, color: '#7C3AED' },
  ]

  const currentDate = new Date()
  const monday = new Date(currentDate)
  monday.setHours(0, 0, 0, 0)
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7))
  const nextMonday = new Date(monday)
  nextMonday.setDate(monday.getDate() + 7)
  const weeklyAttendance = DAYS.slice(0, 5).map((day) => {
    const dayRows = distributionRows.filter((row: any) => {
      const session = sessionById.get(row.session_id)
      if (!session) return false
      const sessionDate = new Date(session.starts_at)
      const weekDay = DAYS[weekdayIndex(sessionDate.getDay() === 0 ? 7 : sessionDate.getDay())]
      return sessionDate >= monday && sessionDate < nextMonday && weekDay === day
    })
    return {
      label: day,
      present: dayRows.filter((r) => r.status === 'present').length,
      late: dayRows.filter((r) => r.status === 'late').length,
      absent: dayRows.filter((r) => r.status === 'absent').length,
    }
  })

  const classReports = classes.map((c) => {
    const stat = classAttendanceById.get(c.id) ?? {}
    return {
      classId: c.id,
      code: c.code,
      title: c.title,
      students: c.students,
      sessions: c.sessions,
      present: safeNum(stat.present_count),
      late: safeNum(stat.late_count),
      absent: safeNum(stat.absent_count),
      rate: c.attendance,
    }
  })

  const modulesRaw = modulesRes.data ?? []
  const classModulesRaw = classModulesRes.data ?? []

  const moduleReports = modulesRaw.map((mod: any) => {
    const cmList = classModulesRaw.filter((cm: any) => cm.module_id === mod.id)
    const cmIds = new Set(cmList.map((cm: any) => cm.id))
    const modSessions = sessions.filter((s: any) => cmIds.has(s.class_module_id))
    const completedSessions = modSessions.filter((s: any) => s.status === 'completed')
    const completedIds = new Set(completedSessions.map((s: any) => s.id))
    const modAttendance = attendance.filter((a: any) => completedIds.has(a.session_id))
    const present = modAttendance.filter((a: any) => a.status === 'present').length
    const late = modAttendance.filter((a: any) => a.status === 'late').length
    const absent = modAttendance.filter((a: any) => a.status === 'absent').length
    const totalRecords = present + late + absent
    const attRate = totalRecords > 0 ? Math.round(((present + late * 0.5) / totalRecords) * 1000) / 10 : null
    const teacher = profileById.get(mod.owner_teacher_id) as any
    return {
      id: mod.id,
      code: mod.code,
      title: mod.title,
      description: mod.description,
      credits: mod.credits ?? 0,
      hoursTotal: mod.hours_total ?? 0,
      teacher: teacher ? `${teacher.first_name} ${teacher.last_name}` : '—',
      classesCount: cmList.length,
      sessionsCount: completedSessions.length,
      present,
      late,
      absent,
      rate: attRate,
    }
  })

  const departmentsAgg = departments.map((d: any, index: number) => {
    const deptClasses = classAttendance.filter((c: any) => c.department_id === d.id)
    const present = deptClasses.reduce((sum: number, c: any) => sum + safeNum(c.present_count), 0)
    const late = deptClasses.reduce((sum: number, c: any) => sum + safeNum(c.late_count), 0)
    const absent = deptClasses.reduce((sum: number, c: any) => sum + safeNum(c.absent_count), 0)
    return {
      id: d.id,
      name: d.name,
      code: d.code,
      rate: rate(present, late, absent) ?? 0,
      students: deptClasses.reduce((sum: number, c: any) => sum + safeNum(c.students), 0),
      classes: deptClasses.length,
      color: COLORS[index % COLORS.length],
    }
  })

  const performanceByTeacher = new Map(teacherPerf.map((teacher: any) => [teacher.teacher_id, teacher]))
  const teachers = profiles
    .filter((profile: any) => profile.role === 'teacher')
    .map((profile: any, index: number) => {
      const performance = performanceByTeacher.get(profile.id) as any
      const dept = profile.department_id ? (deptById.get(profile.department_id) as any)?.name : null
      const attendanceRate = safeNum(performance?.attendance_rate)
      return {
        id: profile.id,
        name: `${profile.first_name} ${profile.last_name}`,
        initials: initials(profile.first_name, profile.last_name),
        email: profile.email,
        department: dept ?? '—',
        title: profile.title ?? '—',
        classes: safeNum(performance?.classes),
        students: safeNum(performance?.students),
        rate: performance?.attendance_rate == null ? null : attendanceRate,
        lastActive: profile.last_active_at ? fmtDate(profile.last_active_at) : '—',
        status: profile.status === 'suspended'
          ? 'leave'
          : profile.status === 'invited'
            ? 'invited'
            : performance?.attendance_rate != null && attendanceRate < 80
              ? 'watch'
              : 'active',
        color: COLORS[index % COLORS.length],
      }
    })

  const liveSessions = sessions
    .filter((s: any) => s.status === 'live')
    .map((s: any) => {
      const cls = classById.get(s.class_id) as any
      const teacher = profileById.get(s.teacher_id) as any
      const counts = countsFor(s.id)
      return {
        id: s.id,
        code: cls?.code ?? '—',
        title: cls?.title ?? '—',
        teacher: teacher ? `${teacher.first_name} ${teacher.last_name}` : '—',
        initials: teacher ? initials(teacher.first_name, teacher.last_name) : '—',
        time: `${fmtTime(s.starts_at)} – ${fmtTime(s.ends_at)}`,
        room: s.room ?? cls?.room ?? '—',
        checked: counts.present + counts.late,
        expected: enrollments.filter((e: any) => e.class_id === s.class_id).length,
        qr: Boolean(s.qr_enabled),
        department: cls?.department_id ? (deptById.get(cls.department_id) as any)?.name ?? '—' : '—',
      }
    })

  const notificationsList = notifications.map((n: any) => ({
    id: n.id,
    type: n.kind,
    title: n.title,
    text: n.body ?? '',
    time: fmtDate(n.created_at),
    unread: !n.read_at,
    link: n.link,
  }))

  const alerts = notificationsList.slice(0, 6).map((n: any) => ({
    id: n.id,
    severity: ['risk', 'attendance'].includes(n.type) ? 'high' : n.type === 'import' ? 'medium' : 'low',
    title: n.title,
    text: n.text,
    time: n.time,
    unread: n.unread,
  }))

  const slots = ['08:00', '10:00', '12:00', '14:00', '16:00', '18:00']
  const heatmap = {
    slots,
    days: DAYS.slice(0, 5),
    values: slots.map((slot) =>
      DAYS.slice(0, 5).map((day) => {
        const dayRows = distributionRows.filter((row: any) => {
          const session = sessionById.get(row.session_id)
          if (!session) return false
          const d = new Date(session.starts_at)
          const isoDay = d.getDay() === 0 ? 7 : d.getDay()
          if (DAYS[weekdayIndex(isoDay)] !== day) return false
          const hour = d.getHours()
          return hour >= Number(slot.slice(0, 2)) && hour < Number(slot.slice(0, 2)) + 2
        })
        return (
          rate(
            dayRows.filter((r) => r.status === 'present').length,
            dayRows.filter((r) => r.status === 'late').length,
            dayRows.filter((r) => r.status === 'absent').length,
          ) ?? 0
        )
      }),
    ),
  }

  const teacherLeaderboard = [...teachers]
    .filter((t) => t.status === 'active' && t.rate !== null)
    .sort((a, b) => b.rate - a.rate)
    .slice(0, 5)

  const kpis = {
    teacherStudents: students.length,
    teacherAvg: (() => {
      const withAttendance = students.filter((student) => student.sessions > 0)
      return withAttendance.length
        ? Math.round((withAttendance.reduce((sum, student) => sum + student.attendance, 0) / withAttendance.length) * 10) / 10
        : null
    })(),
    sessionsWeek: visibleSessions.filter((s: any) => {
      const d = new Date(s.starts_at)
      return d.getTime() <= now && now - d.getTime() < 7 * 24 * 60 * 60 * 1000
    }).length,
    atRisk: atRiskStudents.length,
    attendanceRecords: recordCounts.records,
    teacherAttendanceRate: rate(recordCounts.present, recordCounts.late, recordCounts.absent),
    adminStudents: safeNum(summary.students),
    adminTeachers: safeNum(summary.teachers),
    adminActiveTeachers: profiles.filter((p: any) => p.role === 'teacher' && p.status === 'active').length,
    adminClasses: safeNum(summary.classes),
    adminRate: summary.attendance_rate == null ? null : safeNum(summary.attendance_rate),
    liveNow: liveSessions.length,
    checkinsToday: distributionRows.filter((row: any) => {
      const session = sessionById.get(row.session_id)
      return session && isoDate(session.starts_at) === todayKey
    }).length,
  }

  const institution = {
    id: institutionRow.id,
    name: institutionRow.name ?? 'Institution',
    short: institutionRow.name ?? 'Institution',
    faculty: 'Academic institution',
    term: activeTerm?.name ?? '—',
    termStart: activeTerm?.starts_on ?? null,
    termEnd: activeTerm?.ends_on ?? null,
    timezone: institutionRow.timezone ?? 'Africa/Casablanca',
    students: safeNum(summary.students),
    teachers: safeNum(summary.teachers),
    classes: safeNum(summary.classes),
    attendanceRate: summary.attendance_rate == null ? null : safeNum(summary.attendance_rate),
    riskWarningPct: safeNum(institutionRow.risk_warning_pct, 75),
    qrTokenTtlSeconds: safeNum(institutionRow.qr_token_ttl_seconds, 4),
    checkinOpensMinutesBefore: safeNum(institutionRow.checkin_opens_minutes_before, 10),
  }

  const currentUser = {
    id: profile.id,
    name: `${profile.first_name} ${profile.last_name}`,
    firstName: profile.first_name,
    lastName: profile.last_name,
    initials: initials(profile.first_name, profile.last_name),
    title: profile.title ?? '—',
    departmentId: profile.department_id ?? '',
    department: profile.department_id ? (deptById.get(profile.department_id) as any)?.name ?? '—' : '—',
    email: profile.email,
    phone: privateDetails.phone ?? '—',
    office: privateDetails.office ?? '—',
    joined: profile.created_at ? fmtDate(profile.created_at) : '—',
    employeeId: privateDetails.employee_no ?? '—',
    bio: privateDetails.bio ?? '',
    color: COLORS[0],
  }

  return {
    institution,
    currentUser,
    adminUser: currentUser,
    classes,
    students,
    atRiskStudents,
    timetable,
    weekdays: DAYS.slice(0, 5),
    currentSession,
    todaySchedule,
    sessionHistory,
    checkinFeed,
    teacherTrend,
    teacherDistribution,
    weeklyAttendance,
    classReports,
    moduleReports,
    departments: departmentsAgg,
    teachers,
    liveSessions,
    alerts,
    notifications: notificationsList,
    heatmap,
    teacherLeaderboard,
    teacherClasses: classes.filter((c) => c.status === 'active'),
    kpis,
    raw: {
      classes: classesRaw,
      profiles,
      departments,
      sessions,
      attendance,
      students: studentAttendance,
      enrollments,
    },
  }
}
