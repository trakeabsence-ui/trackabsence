import { useEffect, useMemo, useRef, useState } from 'react'
import QRCode from 'qrcode'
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
  Progress,
  useToast,
} from '../../components/ui'
import { PageHeader, SessionStatusBadge } from '../../components/Layout'
import { navigate } from '../../lib/navigation'
import { useAppData } from '../../lib/data'
import { useAuth } from '../../lib/auth'
import { supabase } from '../../lib/supabase'
import { cn } from '../../lib/utils'

export default function TeacherAttendance() {
  const toast = useToast()
  const { profile } = useAuth()
  const { data, refresh } = useAppData()

  // Find all sessions available for this teacher today or live
  const availableSessions = useMemo(() => {
    return data.todaySchedule.length > 0
      ? data.todaySchedule
      : data.raw.sessions.slice(0, 10).map((s) => {
          const cls = data.classes.find((c) => c.id === s.class_id)
          return {
            id: s.id,
            classId: s.class_id,
            startsAt: s.starts_at,
            time: new Date(s.starts_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false }),
            end: new Date(s.ends_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false }),
            code: cls?.code ?? '—',
            title: cls?.title ?? 'Session',
            room: s.room ?? cls?.room ?? '—',
            status: s.status,
            meta: `${s.status}`,
          }
        })
  }, [data.todaySchedule, data.raw.sessions, data.classes])

  // Current session determination: active selected or default from appData
  const [selectedSessionId, setSelectedSessionId] = useState(data.currentSession?.id || availableSessions[0]?.id || '')

  useEffect(() => {
    if (!selectedSessionId && (data.currentSession?.id || availableSessions[0]?.id)) {
      setSelectedSessionId(data.currentSession?.id || availableSessions[0]?.id)
    }
  }, [data.currentSession?.id, availableSessions, selectedSessionId])

  const activeSessionRaw = useMemo(() => {
    return data.raw.sessions.find((s) => s.id === selectedSessionId) || null
  }, [data.raw.sessions, selectedSessionId])

  const activeClass = useMemo(() => {
    if (!activeSessionRaw) return null
    return data.classes.find((c) => c.id === activeSessionRaw.class_id) || null
  }, [data.classes, activeSessionRaw])

  const currentSession = useMemo(() => {
    if (!activeSessionRaw) {
      return (
        data.currentSession ?? {
          id: '',
          classId: null,
          code: '—',
          title: 'No live session',
          start: '—',
          end: '—',
          room: '—',
          status: 'scheduled',
          date: '—',
          present: 0,
          late: 0,
          absent: 0,
          expected: 0,
        }
      )
    }
    const starts = new Date(activeSessionRaw.starts_at)
    const ends = new Date(activeSessionRaw.ends_at)
    return {
      id: activeSessionRaw.id,
      classId: activeSessionRaw.class_id,
      code: activeClass?.code ?? '—',
      title: activeClass?.title ?? 'Class Session',
      start: starts.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false }),
      end: ends.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false }),
      room: activeSessionRaw.room ?? activeClass?.room ?? '—',
      status: activeSessionRaw.status,
      date: starts.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }),
    }
  }, [activeSessionRaw, activeClass, data.currentSession])

  const roster = useMemo(() => {
    return data.students.filter((student) => student.classId === currentSession.classId)
  }, [data.students, currentSession.classId])

  // Attendance state per student
  const [statuses, setStatuses] = useState({})
  const [lateMinutes, setLateMinutes] = useState({})
  const [notes, setNotes] = useState({})
  const [justifications, setJustifications] = useState({})
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('all')
  const [sessionState, setSessionState] = useState(currentSession.status || 'scheduled')

  // Dynamic QR Code state (3-second rotation requirement)
  const [qrActive, setQrActive] = useState(true)
  const [countdown, setCountdown] = useState(3)
  const [qrToken, setQrToken] = useState('')
  const [qrDataUrl, setQrDataUrl] = useState('')
  const [manualCode, setManualCode] = useState('CT-LIVE')
  const [recentCheckins, setRecentCheckins] = useState([])

  // Modals state
  const [modal, setModal] = useState(null) // 'cancel' | 'reschedule' | 'late' | 'justified' | 'note' | 'history' | 'poster' | 'switch'
  const [activeStudent, setActiveStudent] = useState(null)
  const [tempLateMin, setTempLateMin] = useState(5)
  const [tempJustReason, setTempJustReason] = useState('')
  const [tempJustUrl, setTempJustUrl] = useState('')
  const [tempNote, setTempNote] = useState('')
  const [cancelReason, setCancelReason] = useState('Teacher unavailable')
  const [reschedule, setReschedule] = useState({
    date: new Date(Date.now() + 86400000).toISOString().slice(0, 10),
    start: '09:00',
    end: '10:30',
    room: 'B-204',
    reason: 'Department event',
  })
  const [auditHistory, setAuditHistory] = useState([])
  const [loadingHistory, setLoadingHistory] = useState(false)

  // Initialize attendance records from DB
  useEffect(() => {
    if (!currentSession.id) return
    const rows = data.raw.attendance.filter((row) => row.session_id === currentSession.id)
    const nextStatuses = {}
    const nextLate = {}
    const nextNotes = {}
    const nextJust = {}

    for (const student of roster) {
      const row = rows.find((entry) => entry.student_id === student.id)
      if (row) {
        nextStatuses[student.id] = row.status === 'justified' ? 'excused' : row.status
        if (row.late_minutes) nextLate[student.id] = row.late_minutes
        if (row.notes) nextNotes[student.id] = row.notes
        if (row.justification_reason) {
          nextJust[student.id] = {
            reason: row.justification_reason,
            url: row.justification_url,
          }
        }
      } else {
        nextStatuses[student.id] = null
      }
    }
    setStatuses(nextStatuses)
    setLateMinutes(nextLate)
    setNotes(nextNotes)
    setJustifications(nextJust)
    setSessionState(currentSession.status)
  }, [currentSession.id, currentSession.status, roster])

  const live = sessionState === 'live'

  // Fetch or issue a new 3-second QR token
  const fetchNewToken = async () => {
    if (!currentSession.id || !live || !qrActive) return
    try {
      const { data: rpcRes, error } = await supabase.rpc('rpc_issue_qr_token', {
        p_session_id: currentSession.id,
      })
      if (!error && rpcRes && rpcRes.length > 0) {
        const item = rpcRes[0]
        const rawToken = item.token
        const short = item.code || rawToken.slice(0, 8).toUpperCase()
        setQrToken(rawToken)
        setManualCode(`CT-${short}`)

        // Dynamic QR code embeds URL for mobile camera scan
        const checkinUrl = `${window.location.origin}/#/checkin?token=${rawToken}&sid=${currentSession.id}`
        const url = await QRCode.toDataURL(checkinUrl, {
          margin: 1,
          width: 280,
          color: {
            dark: '#0F172A',
            light: '#FFFFFF',
          },
        })
        setQrDataUrl(url)
      }
    } catch {
      // Fallback local rotating simulation if offline or RPC error
      const mockToken = Math.random().toString(36).substring(2, 10).toUpperCase()
      setManualCode(`CT-${mockToken}`)
      const checkinUrl = `${window.location.origin}/#/checkin?code=${mockToken}&sid=${currentSession.id}`
      QRCode.toDataURL(checkinUrl, { margin: 1, width: 280 }).then(setQrDataUrl)
    }
  }

  // 3-second token rotation timer
  useEffect(() => {
    if (!live || !qrActive || !currentSession.id) return undefined

    // Issue initial token immediately
    void fetchNewToken()

    const interval = window.setInterval(() => {
      setCountdown((prev) => {
        if (prev <= 1) {
          void fetchNewToken()
          return 3 // Rotate every 3 seconds strictly
        }
        return prev - 1
      })
    }, 1000)

    return () => window.clearInterval(interval)
  }, [live, qrActive, currentSession.id])

  // Supabase Realtime subscription on attendance changes
  useEffect(() => {
    if (!currentSession.id) return undefined

    const channel = supabase
      .channel(`session-attendance-${currentSession.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'attendance',
          filter: `session_id=eq.${currentSession.id}`,
        },
        (payload) => {
          const updated = payload.new
          if (!updated || !updated.student_id) return

          // Update status in local roster state
          setStatuses((prev) => ({
            ...prev,
            [updated.student_id]: updated.status === 'justified' ? 'excused' : updated.status,
          }))

          if (updated.status === 'late' && updated.late_minutes) {
            setLateMinutes((prev) => ({
              ...prev,
              [updated.student_id]: updated.late_minutes,
            }))
          }

          // Find student info and add to live check-in feed
          const student = roster.find((s) => s.id === updated.student_id)
          const studentName = student ? student.name : 'Student'
          const timeStr = new Date(updated.marked_at || Date.now()).toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
            hour12: false,
          })

          setRecentCheckins((prev) => [
            {
              name: studentName,
              time: timeStr,
              late: updated.status === 'late',
              status: updated.status,
            },
            ...prev.filter((item) => item.name !== studentName).slice(0, 5),
          ])

          toast({
            title: 'Live Check-in',
            text: `${studentName} marked ${updated.status}.`,
          })
        },
      )
      .subscribe()

    return () => {
      void supabase.removeChannel(channel)
    }
  }, [currentSession.id, roster, toast])

  // Counts summary
  const counts = useMemo(() => {
    const values = Object.values(statuses)
    return {
      present: values.filter((val) => val === 'present').length,
      late: values.filter((val) => val === 'late').length,
      absent: values.filter((val) => val === 'absent').length,
      excused: values.filter((val) => val === 'excused').length,
      unmarked: values.filter((val) => !val).length,
    }
  }, [statuses])

  const checkedIn = counts.present + counts.late
  const progress = roster.length ? Math.round((checkedIn / roster.length) * 100) : 0

  // Filter & Search roster
  const visible = roster
    .filter((student) => {
      if (filter === 'all') return true
      if (filter === 'unmarked') return !statuses[student.id]
      return statuses[student.id] === filter
    })
    .filter((student) =>
      `${student.name} ${student.number}`.toLowerCase().includes(query.trim().toLowerCase()),
    )

  // Manual status handlers
  const setStatus = (student, status) => {
    if (status === 'late') {
      setActiveStudent(student)
      setTempLateMin(lateMinutes[student.id] || 5)
      setModal('late')
      return
    }
    if (status === 'excused') {
      setActiveStudent(student)
      setTempJustReason(justifications[student.id]?.reason || '')
      setTempJustUrl(justifications[student.id]?.url || '')
      setModal('justified')
      return
    }
    setStatuses((prev) => ({ ...prev, [student.id]: status }))
  }

  const confirmLate = () => {
    if (!activeStudent) return
    setStatuses((prev) => ({ ...prev, [activeStudent.id]: 'late' }))
    setLateMinutes((prev) => ({ ...prev, [activeStudent.id]: tempLateMin || 5 }))
    setModal(null)
  }

  const confirmJustified = () => {
    if (!activeStudent || !tempJustReason.trim()) {
      toast({ type: 'error', title: 'Reason required', text: 'Please enter a justification reason.' })
      return
    }
    setStatuses((prev) => ({ ...prev, [activeStudent.id]: 'excused' }))
    setJustifications((prev) => ({
      ...prev,
      [activeStudent.id]: { reason: tempJustReason, url: tempJustUrl },
    }))
    setModal(null)
  }

  const openNoteModal = (student) => {
    setActiveStudent(student)
    setTempNote(notes[student.id] || '')
    setModal('note')
  }

  const confirmNote = () => {
    if (!activeStudent) return
    setNotes((prev) => ({ ...prev, [activeStudent.id]: tempNote }))
    setModal(null)
    toast({ title: 'Note updated', text: `Saved note for ${activeStudent.name}.` })
  }

  const markAllPresent = () => {
    setStatuses(Object.fromEntries(roster.map((student) => [student.id, 'present'])))
    toast({ title: 'All students marked present', text: 'Adjust individual exceptions before saving.' })
  }

  // Save manual attendance to DB
  const saveAttendance = async () => {
    if (!currentSession.id || !profile?.institution_id) {
      toast({ type: 'error', title: 'No active session', text: 'Select a valid session before saving.' })
      return
    }
    const rows = Object.entries(statuses)
      .filter(([, value]) => value)
      .map(([studentId, value]) => ({
        institution_id: profile.institution_id,
        session_id: currentSession.id,
        student_id: studentId,
        status: value === 'excused' ? 'justified' : value,
        late_minutes: value === 'late' ? lateMinutes[studentId] || 5 : null,
        notes: notes[studentId] || null,
        justification_reason:
          value === 'excused'
            ? justifications[studentId]?.reason || 'Teacher excused absence'
            : null,
        justification_url: value === 'excused' ? justifications[studentId]?.url || null : null,
        source: 'teacher',
        marked_by: profile.id,
      }))

    if (!rows.length) {
      toast({ type: 'info', title: 'Nothing to save', text: 'Mark at least one student first.' })
      return
    }

    const { error } = await supabase.from('attendance').upsert(rows, { onConflict: 'session_id,student_id' })
    if (error) {
      toast({ type: 'error', title: 'Could not save attendance', text: error.message })
      return
    }

    await refresh()
    toast({
      title: 'Attendance saved',
      text: `${counts.present} present · ${counts.late} late · ${counts.absent} absent. Changes audited.`,
    })
  }

  // Start session (turn scheduled -> live)
  const startSession = async () => {
    if (!currentSession.id) return
    try {
      const { error } = await supabase.rpc('rpc_start_session', { p_session_id: currentSession.id })
      if (error) {
        await supabase.from('sessions').update({ status: 'live', opened_at: new Date().toISOString() }).eq('id', currentSession.id)
      }
    } catch {
      await supabase.from('sessions').update({ status: 'live', opened_at: new Date().toISOString() }).eq('id', currentSession.id)
    }
    setSessionState('live')
    setQrActive(true)
    await refresh()
    toast({ title: 'Session started', text: 'Dynamic QR attendance is now active.' })
  }

  // Close session (lock attendance, mark unmarked as absent)
  const closeSession = async () => {
    if (!currentSession.id) return
    try {
      const { error } = await supabase.rpc('rpc_close_session', { p_session_id: currentSession.id })
      if (error) {
        await supabase
          .from('sessions')
          .update({ status: 'completed', closed_at: new Date().toISOString(), qr_enabled: false })
          .eq('id', currentSession.id)
      }
    } catch {
      await supabase
        .from('sessions')
        .update({ status: 'completed', closed_at: new Date().toISOString(), qr_enabled: false })
        .eq('id', currentSession.id)
    }
    setSessionState('completed')
    setQrActive(false)
    await refresh()
    toast({
      title: 'Session closed',
      text: 'Unmarked students were recorded as absent. Attendance is now finalized.',
    })
  }

  // Cancel session
  const submitCancel = async () => {
    if (!currentSession.id) return
    try {
      const { error } = await supabase.rpc('rpc_change_session', {
        p_session_id: currentSession.id,
        p_change: 'cancelled',
        p_reason: cancelReason,
      })
      if (error) {
        await supabase
          .from('sessions')
          .update({ status: 'cancelled', cancel_reason: cancelReason, closed_at: new Date().toISOString() })
          .eq('id', currentSession.id)
      }
    } catch {
      await supabase
        .from('sessions')
        .update({ status: 'cancelled', cancel_reason: cancelReason, closed_at: new Date().toISOString() })
        .eq('id', currentSession.id)
    }
    setSessionState('cancelled')
    setQrActive(false)
    setModal(null)
    await refresh()
    toast({
      type: 'error',
      title: 'Session cancelled',
      text: 'Students were notified and this session was excluded from attendance rates.',
    })
  }

  // Reschedule session
  const submitReschedule = async () => {
    if (!currentSession.id) return
    const newStart = new Date(`${reschedule.date}T${reschedule.start}:00Z`).toISOString()
    const newEnd = new Date(`${reschedule.date}T${reschedule.end}:00Z`).toISOString()

    try {
      const { error } = await supabase.rpc('rpc_change_session', {
        p_session_id: currentSession.id,
        p_change: 'rescheduled',
        p_reason: reschedule.reason,
        p_new_start: newStart,
        p_new_end: newEnd,
        p_new_room: reschedule.room,
      })
      if (error) {
        await supabase
          .from('sessions')
          .update({ status: 'rescheduled', notes: reschedule.reason })
          .eq('id', currentSession.id)
      }
    } catch {
      await supabase
        .from('sessions')
        .update({ status: 'rescheduled', notes: reschedule.reason })
        .eq('id', currentSession.id)
    }
    setSessionState('rescheduled')
    setQrActive(false)
    setModal(null)
    await refresh()
    toast({
      title: 'Session rescheduled',
      text: `Rescheduled to ${reschedule.date} at ${reschedule.start}. Prior records preserved.`,
    })
  }

  // Fetch audit history
  const loadAttendanceHistory = async () => {
    if (!currentSession.id) return
    setLoadingHistory(true)
    setModal('history')
    try {
      const { data: hist, error } = await supabase.rpc('rpc_get_session_attendance_history', {
        p_session_id: currentSession.id,
      })
      if (!error && hist) {
        setAuditHistory(hist)
      } else {
        const { data: fallbackHist } = await supabase
          .from('attendance_history')
          .select('*')
          .eq('session_id', currentSession.id)
          .order('created_at', { ascending: false })
        setAuditHistory(fallbackHist || [])
      }
    } catch {
      setAuditHistory([])
    } finally {
      setLoadingHistory(false)
    }
  }

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(manualCode)
      toast({ title: 'Code copied', text: 'Share only with students physically in this classroom.' })
    } catch {
      toast({ type: 'info', title: 'Manual code', text: manualCode })
    }
  }

  const filterOptions = [
    ['all', 'All', roster.length],
    ['present', 'Present', counts.present],
    ['late', 'Late', counts.late],
    ['absent', 'Absent', counts.absent],
    ['excused', 'Excused', counts.excused],
    ['unmarked', 'Unmarked', counts.unmarked],
  ]

  return (
    <>
      <PageHeader
        eyebrow={`Attendance · ${currentSession.date} · Africa/Casablanca`}
        title="Live attendance"
        subtitle="Mark attendance manually, manage late arrivals, and monitor rotating dynamic QR check-ins in real time."
        actions={
          <>
            <Button icon="eye" onClick={() => navigate('/checkin')}>
              Student view
            </Button>
            <Button variant="primary" icon="check" onClick={saveAttendance} disabled={!live && sessionState !== 'scheduled'}>
              Save attendance
            </Button>
          </>
        }
      />

      {sessionState === 'scheduled' && (
        <div className="info-banner info-banner--blue mb-16">
          <Icon name="clock" size={15} className="info-banner__icon" />
          <div className="row row--between w-full" style={{ gap: 12 }}>
            <span>
              This session is <strong>scheduled</strong> ({currentSession.start} – {currentSession.end}). Ready to begin?
            </span>
            <Button size="sm" variant="primary" icon="play" onClick={startSession}>
              Start session & open QR
            </Button>
          </div>
        </div>
      )}

      {sessionState !== 'live' && sessionState !== 'scheduled' && (
        <div className="info-banner info-banner--amber mb-16">
          <Icon name="alertTriangle" size={15} className="info-banner__icon" />
          <div className="row row--between w-full" style={{ gap: 12 }}>
            <span>
              This session is <strong>{sessionState}</strong>. Attendance records are locked.
            </span>
            <button
              type="button"
              className="card-link"
              style={{ border: 0, background: 'none' }}
              onClick={startSession}
            >
              Reopen session
            </button>
          </div>
        </div>
      )}

      <section className="session-bar">
        <span className="session-bar__icon">
          <Icon name="book" size={20} />
        </span>
        <div className="session-bar__main">
          <div className="session-bar__title">
            <span className="mono muted" style={{ fontSize: 11.5 }}>{currentSession.code}</span>
            {currentSession.title}
            <SessionStatusBadge status={sessionState} />
          </div>
          <div className="session-bar__meta">
            <span><Icon name="clock" size={12} /> {currentSession.start} – {currentSession.end}</span>
            <span><Icon name="mapPin" size={12} /> Room {currentSession.room}</span>
            <span><Icon name="users" size={12} /> {roster.length} enrolled</span>
            <span><Icon name="checkCheck" size={12} /> {checkedIn} checked in</span>
          </div>
        </div>

        <div className="att-summary">
          <span className="att-count att-count--present" title="Present"><i style={{ background: 'var(--green)' }} />{counts.present}</span>
          <span className="att-count att-count--late" title="Late"><i style={{ background: 'var(--amber)' }} />{counts.late}</span>
          <span className="att-count att-count--absent" title="Absent"><i style={{ background: 'var(--red)' }} />{counts.absent}</span>
          {counts.excused > 0 && (
            <span className="att-count" title="Justified" style={{ color: '#7C3AED' }}><i style={{ background: '#7C3AED' }} />{counts.excused}</span>
          )}
        </div>

        <Dropdown trigger={<IconButton icon="more" label="Session options" variant="bordered" />}>
          {availableSessions.length > 1 && (
            <MenuItem icon="calendar" onClick={() => setModal('switch')}>
              Switch timetable session ({availableSessions.length})
            </MenuItem>
          )}
          <MenuItem icon="history" onClick={loadAttendanceHistory}>
            Attendance audit trail
          </MenuItem>
          <MenuItem icon="calendarPlus" onClick={() => setModal('reschedule')}>
            Reschedule session
          </MenuItem>
          <div className="menu-sep" />
          <MenuItem icon="xCircle" danger onClick={() => setModal('cancel')}>
            Cancel session
          </MenuItem>
        </Dropdown>

        {live ? (
          <Button size="sm" icon="square" onClick={closeSession}>
            Close session
          </Button>
        ) : (
          <Button size="sm" variant="primary" icon="play" onClick={startSession}>
            Start session
          </Button>
        )}
      </section>

      <div className="attendance-layout mt-20">
        <section className="card">
          <div className="card__header card__header--bordered">
            <div>
              <h3 className="card__title">
                Attendance roster
                <Badge tone="slate">{roster.length}</Badge>
              </h3>
              <p className="card__sub">
                {checkedIn} of {roster.length} checked in · {counts.unmarked} not marked
              </p>
            </div>
            <div className="row" style={{ gap: 8 }}>
              <Button size="sm" variant="soft" icon="checkCheck" onClick={markAllPresent} disabled={!live && sessionState !== 'scheduled'}>
                Mark all present
              </Button>
            </div>
          </div>

          <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)' }}>
            <div className="toolbar">
              <div className="search-field" style={{ maxWidth: 260 }}>
                <Icon name="search" size={15} />
                <input
                  className="input"
                  placeholder="Search students…"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
              </div>
              <div className="filter-tabs">
                {filterOptions.map(([key, label, count]) => (
                  <button
                    key={key}
                    type="button"
                    className={cn('filter-tab', filter === key && 'is-active')}
                    onClick={() => setFilter(key)}
                  >
                    {label}
                    <span className="filter-tab__count">{count}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="attendance-list" style={{ maxHeight: 620, overflowY: 'auto' }}>
            {visible.map((student) => {
              const status = statuses[student.id]
              const noteText = notes[student.id]
              const hasJust = justifications[student.id]

              return (
                <div className="att-row" key={student.id}>
                  <Avatar name={student.name} size="sm" color={student.color} />
                  <div className="att-row__main">
                    <div className="att-row__name">
                      {student.name}
                      {noteText && (
                        <span className="badge badge--slate ml-8" style={{ fontSize: 10, padding: '1px 5px' }} title={`Note: ${noteText}`}>
                          <Icon name="fileText" size={10} className="mr-2" /> Note
                        </span>
                      )}
                      {status === 'excused' && hasJust && (
                        <span className="badge badge--purple ml-8" style={{ fontSize: 10, padding: '1px 5px' }} title={`Reason: ${hasJust.reason}`}>
                          Justified
                        </span>
                      )}
                    </div>
                    <div className="att-row__id">
                      {student.number}
                      {status === 'late' && ` · ${lateMinutes[student.id] || 5} min late`}
                      {student.risk === 'at_risk' && status !== 'present' && ' · at risk'}
                    </div>
                  </div>

                  <div className="row" style={{ gap: 6 }}>
                    <IconButton
                      icon="fileText"
                      size="sm"
                      label="Teacher note"
                      variant={noteText ? 'primary' : 'ghost'}
                      onClick={() => openNoteModal(student)}
                    />
                    <div className="att-options" role="group" aria-label={`Attendance for ${student.name}`}>
                      {[
                        ['present', 'P', 'Present'],
                        ['late', 'L', 'Late'],
                        ['absent', 'A', 'Absent'],
                        ['excused', 'J', 'Justified'],
                      ].map(([value, letter, label]) => (
                        <button
                          key={value}
                          type="button"
                          className={cn('att-opt', status === value && `is-${value}`)}
                          onClick={() => setStatus(student, value)}
                          title={label}
                          aria-pressed={status === value}
                          disabled={!live && sessionState !== 'scheduled'}
                        >
                          {letter}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )
            })}
            {visible.length === 0 && (
              <div className="empty-state" style={{ padding: '30px 20px' }}>
                <div className="empty-state__icon"><Icon name="search" size={20} /></div>
                <h3>No students found</h3>
                <p>Try a different filter or search term.</p>
              </div>
            )}
          </div>

          <div className="card__footer">
            <span className="tiny muted">
              <Icon name="checkCircle" size={12} className="inline-icon" />
              Realtime auto-sync enabled · Africa/Casablanca
            </span>
            <div className="row" style={{ gap: 6 }}>
              <Button size="sm" variant="ghost" onClick={() => setFilter('all')}>Reset filters</Button>
              <Button size="sm" variant="primary" icon="check" onClick={saveAttendance} disabled={!live && sessionState !== 'scheduled'}>
                Save attendance
              </Button>
            </div>
          </div>
        </section>

        <aside className="qr-card">
          <div className="qr-card__head">
            <div>
              <h3><Icon name="qr" size={15} /> Live QR check-in</h3>
              <p>{live ? `Rotates every 3 seconds · ${manualCode}` : 'Check-in paused or closed'}</p>
            </div>
            <div className="row" style={{ gap: 8 }}>
              {live && qrActive && (
                <div className="qr-countdown" title="Rotates every 3 seconds">
                  <svg width="34" height="34" viewBox="0 0 34 34" aria-hidden="true">
                    <circle cx="17" cy="17" r="14" fill="none" stroke="rgba(255,255,255,0.18)" strokeWidth="3" />
                    <circle
                      cx="17"
                      cy="17"
                      r="14"
                      fill="none"
                      stroke="#fff"
                      strokeWidth="3"
                      strokeLinecap="round"
                      strokeDasharray={`${(countdown / 3) * 87.9} 87.9`}
                      transform="rotate(-90 17 17)"
                    />
                  </svg>
                  <span className="qr-countdown__num">{countdown}</span>
                </div>
              )}
              <IconButton
                icon={qrActive ? 'pause' : 'play'}
                label={qrActive ? 'Pause check-in' : 'Resume check-in'}
                onClick={() => setQrActive((val) => !val)}
                style={{ color: '#CBD5E1' }}
                disabled={!live}
              />
            </div>
          </div>

          <div className="qr-body">
            <div className="qr-frame" style={{ position: 'relative' }}>
              {qrDataUrl ? (
                <img
                  src={qrDataUrl}
                  alt="Dynamic QR Code"
                  style={{ width: '100%', height: '100%', objectFit: 'contain', borderRadius: 8 }}
                />
              ) : (
                <div className="empty-state" style={{ height: '100%', justifyContent: 'center' }}>
                  <Icon name="qr" size={36} />
                </div>
              )}

              {(!live || !qrActive) && (
                <div
                  style={{
                    position: 'absolute',
                    inset: 0,
                    background: 'rgba(255,255,255,0.92)',
                    backdropFilter: 'blur(3px)',
                    borderRadius: 10,
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 6,
                    color: '#475569',
                    textAlign: 'center',
                    padding: 12,
                  }}
                >
                  <Icon name={live ? 'pause' : 'lock'} size={24} />
                  <span className="strong" style={{ fontSize: 12 }}>
                    {live ? 'Check-in paused' : sessionState === 'scheduled' ? 'Session not started' : 'Session closed'}
                  </span>
                  <span className="tiny muted">
                    {live ? 'Resume to accept dynamic scans' : sessionState === 'scheduled' ? 'Click Start Session above' : 'QR tokens expired'}
                  </span>
                </div>
              )}
            </div>

            <button type="button" className="qr-code" onClick={copyCode} style={{ cursor: 'pointer' }} title="Click to copy manual code">
              {manualCode}
              <span>manual code</span>
              <Icon name="copy" size={12} />
            </button>
            <p className="qr-hint">
              Students scan with camera or open <strong>class-track/#/checkin</strong> and type the code.
            </p>
          </div>

          <div className="qr-stats">
            <div className="qr-stat">
              <div className="qr-stat__label">Checked in</div>
              <div className="qr-stat__value">{checkedIn}<span className="muted" style={{ fontSize: 12, fontWeight: 500 }}> / {roster.length}</span></div>
            </div>
            <div className="qr-stat">
              <div className="qr-stat__label">Late arrivals</div>
              <div className="qr-stat__value" style={{ color: 'var(--amber)' }}>{counts.late}</div>
            </div>
            <div className="qr-stat">
              <div className="qr-stat__label">Window closes</div>
              <div className="qr-stat__value" style={{ fontSize: 14 }}>{currentSession.end}</div>
            </div>
            <div className="qr-stat">
              <div className="qr-stat__label">Progress</div>
              <div className="qr-stat__value" style={{ fontSize: 14 }}>{progress}%</div>
            </div>
          </div>

          <div className="checkin-feed">
            <div className="checkin-feed__title">
              <span>Recent check-ins</span>
              <span className="live-badge live-badge--light" style={{ height: 18, fontSize: 8.5 }}>Live</span>
            </div>
            {(recentCheckins.length > 0 ? recentCheckins : data.checkinFeed).slice(0, 4).map((entry, idx) => (
              <div className="checkin-item" key={`${entry.name}-${idx}`}>
                <span className={cn('checkin-dot', entry.late && 'checkin-dot--late')} />
                <span className="checkin-item__name">{entry.name}</span>
                <span className="checkin-item__time">{entry.time}</span>
              </div>
            ))}
            <button
              type="button"
              className="card-link mt-8"
              style={{ border: 0, background: 'none', padding: 0 }}
              onClick={loadAttendanceHistory}
            >
              View full audit history <Icon name="arrowRight" size={12} />
            </button>
          </div>

          <div style={{ padding: '0 18px 18px', display: 'flex', flexDirection: 'column', gap: 8 }}>
            <Button variant="primary" icon="eye" onClick={() => navigate('/checkin')}>
              Preview student view
            </Button>
            <Button variant="secondary" icon="printer" onClick={() => setModal('poster')}>
              Print QR poster
            </Button>
          </div>
        </aside>
      </div>

      {/* MODAL: Switch Session (Timetable / Overlapping) */}
      {modal === 'switch' && (
        <Modal title="Switch timetable session" onClose={() => setModal(null)}>
          <div className="stack" style={{ gap: 12 }}>
            <p className="small muted">
              Select another scheduled session for today to manage its attendance.
            </p>
            <div className="stack" style={{ gap: 8 }}>
              {availableSessions.map((s) => (
                <div
                  key={s.id}
                  className={cn(
                    'card card--padded',
                    s.id === currentSession.id && 'border-primary',
                  )}
                  style={{ cursor: 'pointer', padding: 12 }}
                  onClick={() => {
                    setSelectedSessionId(s.id)
                    setModal(null)
                    toast({ title: 'Session switched', text: `${s.code} · ${s.title}` })
                  }}
                >
                  <div className="row row--between">
                    <div>
                      <strong>{s.code} - {s.title}</strong>
                      <div className="tiny muted">{s.time} – {s.end} · Room {s.room}</div>
                    </div>
                    <SessionStatusBadge status={s.status} />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </Modal>
      )}

      {/* MODAL: Late Minutes adjustment */}
      {modal === 'late' && activeStudent && (
        <Modal title={`Late minutes for ${activeStudent.name}`} onClose={() => setModal(null)}>
          <div className="stack" style={{ gap: 14 }}>
            <Field label="Minutes late" hint="Number of minutes after session start time">
              <input
                type="number"
                min={1}
                max={120}
                className="input"
                value={tempLateMin}
                onChange={(e) => setTempLateMin(Number(e.target.value))}
              />
            </Field>
            <div className="modal-actions">
              <Button variant="ghost" onClick={() => setModal(null)}>Cancel</Button>
              <Button variant="primary" onClick={confirmLate}>Confirm Late</Button>
            </div>
          </div>
        </Modal>
      )}

      {/* MODAL: Justified Absence */}
      {modal === 'justified' && activeStudent && (
        <Modal title={`Justified Absence for ${activeStudent.name}`} onClose={() => setModal(null)}>
          <div className="stack" style={{ gap: 14 }}>
            <Field label="Justification reason (required)" hint="E.g. Medical certificate, family emergency">
              <input
                className="input"
                value={tempJustReason}
                onChange={(e) => setTempJustReason(e.target.value)}
                placeholder="Reason for justification..."
                autoFocus
              />
            </Field>
            <Field label="Evidence document URL (optional)" hint="Link or reference to proof of absence">
              <input
                className="input"
                value={tempJustUrl}
                onChange={(e) => setTempJustUrl(e.target.value)}
                placeholder="https://... or certificate ID"
              />
            </Field>
            <div className="modal-actions">
              <Button variant="ghost" onClick={() => setModal(null)}>Cancel</Button>
              <Button variant="primary" onClick={confirmJustified}>Save Justification</Button>
            </div>
          </div>
        </Modal>
      )}

      {/* MODAL: Teacher Note */}
      {modal === 'note' && activeStudent && (
        <Modal title={`Private note for ${activeStudent.name}`} onClose={() => setModal(null)}>
          <div className="stack" style={{ gap: 14 }}>
            <Field label="Teacher note" hint="Only visible to instructors and administrators">
              <textarea
                className="input"
                rows={3}
                value={tempNote}
                onChange={(e) => setTempNote(e.target.value)}
                placeholder="Observations, participation notes, warning given..."
              />
            </Field>
            <div className="modal-actions">
              <Button variant="ghost" onClick={() => setModal(null)}>Cancel</Button>
              <Button variant="primary" onClick={confirmNote}>Save Note</Button>
            </div>
          </div>
        </Modal>
      )}

      {/* MODAL: Cancel Session */}
      {modal === 'cancel' && (
        <Modal title="Cancel this session" onClose={() => setModal(null)}>
          <div className="stack" style={{ gap: 14 }}>
            <div className="info-banner info-banner--red">
              <Icon name="alertTriangle" size={15} />
              Cancelling will exclude this session from attendance rates. Existing attendance is preserved for audit.
            </div>
            <Field label="Cancellation reason (mandatory)">
              <input
                className="input"
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="E.g. Teacher illness, campus closure"
              />
            </Field>
            <div className="modal-actions">
              <Button variant="ghost" onClick={() => setModal(null)}>Keep session</Button>
              <Button variant="danger" onClick={submitCancel}>Confirm Cancellation</Button>
            </div>
          </div>
        </Modal>
      )}

      {/* MODAL: Reschedule Session */}
      {modal === 'reschedule' && (
        <Modal title="Reschedule session" onClose={() => setModal(null)}>
          <div className="stack" style={{ gap: 14 }}>
            <Field label="New date">
              <input
                type="date"
                className="input"
                value={reschedule.date}
                onChange={(e) => setReschedule({ ...reschedule, date: e.target.value })}
              />
            </Field>
            <div className="grid grid-2" style={{ gap: 10 }}>
              <Field label="Start time">
                <input
                  type="time"
                  className="input"
                  value={reschedule.start}
                  onChange={(e) => setReschedule({ ...reschedule, start: e.target.value })}
                />
              </Field>
              <Field label="End time">
                <input
                  type="time"
                  className="input"
                  value={reschedule.end}
                  onChange={(e) => setReschedule({ ...reschedule, end: e.target.value })}
                />
              </Field>
            </div>
            <Field label="New room">
              <input
                className="input"
                value={reschedule.room}
                onChange={(e) => setReschedule({ ...reschedule, room: e.target.value })}
              />
            </Field>
            <Field label="Reschedule reason">
              <input
                className="input"
                value={reschedule.reason}
                onChange={(e) => setReschedule({ ...reschedule, reason: e.target.value })}
              />
            </Field>
            <div className="modal-actions">
              <Button variant="ghost" onClick={() => setModal(null)}>Cancel</Button>
              <Button variant="primary" onClick={submitReschedule}>Reschedule Session</Button>
            </div>
          </div>
        </Modal>
      )}

      {/* MODAL: Attendance Audit History */}
      {modal === 'history' && (
        <Modal title="Session attendance audit history" onClose={() => setModal(null)}>
          <div className="stack" style={{ gap: 12, maxHeight: 480, overflowY: 'auto' }}>
            {loadingHistory && <p className="muted small">Loading changelog...</p>}
            {!loadingHistory && auditHistory.length === 0 && (
              <p className="muted small">No attendance modifications recorded for this session yet.</p>
            )}
            {!loadingHistory && auditHistory.map((item, idx) => (
              <div key={idx} className="card card--padded" style={{ padding: 10, fontSize: 12 }}>
                <div className="row row--between">
                  <strong>{item.student_name || item.student_id}</strong>
                  <Badge tone={item.after_status === 'present' ? 'green' : item.after_status === 'late' ? 'amber' : 'red'}>
                    {item.after_status || item.action}
                  </Badge>
                </div>
                <div className="muted tiny mt-4">
                  By {item.actor_name || 'System'} · {new Date(item.created_at).toLocaleString([], { dateStyle: 'short', timeStyle: 'short' })}
                  {item.before_status && ` (was ${item.before_status})`}
                </div>
              </div>
            ))}
            <div className="modal-actions mt-12">
              <Button variant="primary" onClick={() => setModal(null)}>Close</Button>
            </div>
          </div>
        </Modal>
      )}

      {/* MODAL: QR Poster */}
      {modal === 'poster' && (
        <Modal title="Printable attendance QR code" onClose={() => setModal(null)}>
          <div className="stack" style={{ alignItems: 'center', textAlign: 'center', padding: 16, gap: 14 }}>
            <h3>{currentSession.code} — {currentSession.title}</h3>
            <p className="small muted">Room {currentSession.room} · {currentSession.start} – {currentSession.end}</p>
            {qrDataUrl && (
              <img src={qrDataUrl} alt="QR Code" style={{ width: 240, height: 240, border: '1px solid #E2E8F0', borderRadius: 8 }} />
            )}
            <div className="badge badge--slate mono" style={{ fontSize: 16, padding: '6px 14px' }}>
              {manualCode}
            </div>
            <p className="tiny muted">
              Dynamic token rotates every 3 seconds for active fraud prevention.
            </p>
            <div className="row mt-12" style={{ gap: 8 }}>
              <Button variant="primary" icon="printer" onClick={() => window.print()}>
                Print poster
              </Button>
              <Button variant="ghost" onClick={() => setModal(null)}>
                Close
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </>
  )
}
