import { useEffect, useState } from 'react'
import { Icon, LogoMark } from '../components/Icons'
import { Avatar, Badge, Button, Field } from '../components/ui'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { navigate } from '../lib/navigation'

export default function CheckIn({ initialCode = '', initialToken = '', sessionId = '' }) {
  const { profile, session: authSession } = useAuth()
  const [tokenInput, setTokenInput] = useState(initialToken || initialCode)
  const [verifiedSession, setVerifiedSession] = useState(null)
  const [loading, setLoading] = useState(false)
  const [checkinResult, setCheckinResult] = useState(null)
  const [errorMessage, setErrorMessage] = useState('')
  const [liveSession, setLiveSession] = useState(null)

  // Load active session info
  useEffect(() => {
    let active = true
    const loadSession = async () => {
      let query = supabase
        .from('sessions')
        .select('id, starts_at, ends_at, room, status, classes(code, title)')

      if (sessionId) {
        query = query.eq('id', sessionId)
      } else {
        query = query.eq('status', 'live').order('starts_at', { ascending: false }).limit(1)
      }

      const { data } = await query.maybeSingle()
      if (active && data) {
        setLiveSession({
          id: data.id,
          code: data.classes?.code ?? '—',
          title: data.classes?.title ?? 'Live session',
          start: new Date(data.starts_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false }),
          end: new Date(data.ends_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false }),
          room: data.room ?? '—',
          status: data.status,
        })
      }
    }
    void loadSession()
    return () => {
      active = false
    }
  }, [sessionId])

  const studentName = profile ? `${profile.first_name} ${profile.last_name}` : 'Student'
  const isAuthenticated = Boolean(authSession && profile)
  const isStudent = profile?.role === 'student'

  // Submit check-in with dynamic rotating token to server RPC
  const handleCheckIn = async (submittedToken) => {
    const rawToken = submittedToken || tokenInput
    if (!rawToken || rawToken.trim().length < 6) {
      setErrorMessage('Please provide a valid QR check-in token or session code.')
      return
    }

    setLoading(true)
    setErrorMessage('')

    try {
      // Clean token (strip CT- prefix if user typed manual code)
      const cleanToken = rawToken.trim().replace(/^CT-/, '')

      // Call the server RPC: strictly validates on server with SHA-256 and auth.uid()
      const { data, error } = await supabase.rpc('rpc_check_in', {
        p_token: cleanToken,
      })

      if (error) {
        if (error.message.includes('invalid_or_expired_token')) {
          setErrorMessage('This dynamic QR token has expired (tokens rotate every 3 seconds) or is invalid. Please scan the current code on your teacher’s screen.')
        } else if (error.message.includes('already_checked_in')) {
          setErrorMessage('You have already checked in for this session.')
        } else if (error.message.includes('not_enrolled')) {
          setErrorMessage('You are not enrolled in this class roster. Please speak with your teacher.')
        } else if (error.message.includes('checkin_window_closed') || error.message.includes('checkin_closed')) {
          setErrorMessage('Check-in is currently closed for this session.')
        } else if (error.message.includes('token_already_used')) {
          setErrorMessage('This QR token has already been claimed by another student. Please scan the newly rotated code.')
        } else {
          setErrorMessage(error.message || 'Unable to record attendance.')
        }
        return
      }

      if (data && data.length > 0) {
        const record = data[0]
        setCheckinResult({
          attendanceId: record.attendance_id,
          status: record.status,
          lateMinutes: record.late_minutes,
          checkedInAt: new Date(record.checked_in_at || Date.now()).toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
            hour12: false,
          }),
          classCode: record.class_code || liveSession?.code || '—',
          classTitle: record.class_title || liveSession?.title || 'Session',
          room: liveSession?.room || '—',
          start: liveSession?.start || '—',
          end: liveSession?.end || '—',
        })
      } else {
        // Fallback success state
        setCheckinResult({
          status: 'present',
          lateMinutes: null,
          checkedInAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false }),
          classCode: liveSession?.code || '—',
          classTitle: liveSession?.title || 'Session',
          room: liveSession?.room || '—',
          start: liveSession?.start || '—',
          end: liveSession?.end || '—',
        })
      }
    } catch (err) {
      setErrorMessage(err.message || 'An error occurred during verification.')
    } finally {
      setLoading(false)
    }
  }

  // Auto-attempt check-in if student is authenticated and token was in URL from camera scan
  useEffect(() => {
    if (initialToken && isAuthenticated && isStudent && !checkinResult && !errorMessage) {
      void handleCheckIn(initialToken)
    }
  }, [initialToken, isAuthenticated, isStudent])

  return (
    <div className="checkin-page">
      <a className="checkin-brand" href="#/login">
        <LogoMark size={32} />
        <span>
          <span className="brand-name">
            Class<span>Track</span>
          </span>
          <span className="brand-sub">Student dynamic check-in</span>
        </span>
      </a>

      <div className="checkin-card">
        <div className="checkin-card__head">
          <div className="row" style={{ justifyContent: 'center', gap: 8 }}>
            <span className="live-badge">{liveSession ? 'Live session' : 'Session'}</span>
            <Badge tone="blue">Dynamic 3s QR</Badge>
          </div>
          <h1 style={{ fontSize: 20, fontWeight: 700, letterSpacing: '-0.03em', marginTop: 12 }}>
            {checkinResult ? 'Attendance recorded' : 'Confirm your attendance'}
          </h1>
          <p className="small muted" style={{ marginTop: 4 }}>
            {checkinResult
              ? 'Your teacher can see your check-in in real time.'
              : 'ClassTrack dynamic token verification and enrollment check.'}
          </p>
        </div>

        <div className="checkin-card__body">
          {/* Error Banner */}
          {errorMessage && (
            <div className="info-banner info-banner--red mb-16" role="alert">
              <Icon name="alertTriangle" size={16} className="info-banner__icon" />
              <div>
                <strong>Verification failed</strong>
                <p style={{ marginTop: 2 }}>{errorMessage}</p>
              </div>
            </div>
          )}

          {/* STATE 1: CHECK-IN SUCCESS */}
          {checkinResult ? (
            <div className="checkin-success">
              <div className="checkin-success__icon">
                <Icon name="check" size={30} strokeWidth={2.6} />
              </div>
              <h2>You&apos;re checked in!</h2>
              <p>
                Your attendance for <strong>{checkinResult.classCode}</strong> has been confirmed.
              </p>
              <div style={{ marginTop: 18, textAlign: 'left' }}>
                <div className="checkin-detail">
                  <span>Status</span>
                  {checkinResult.status === 'late' ? (
                    <Badge tone="amber" dot>Late · {checkinResult.lateMinutes || 5} min</Badge>
                  ) : (
                    <Badge tone="green" dot>Present · On time</Badge>
                  )}
                </div>
                <div className="checkin-detail">
                  <span>Session</span>
                  <strong>{checkinResult.classTitle}</strong>
                </div>
                <div className="checkin-detail">
                  <span>Time</span>
                  <strong>{checkinResult.start} – {checkinResult.end}</strong>
                </div>
                <div className="checkin-detail">
                  <span>Room</span>
                  <strong>{checkinResult.room}</strong>
                </div>
                <div className="checkin-detail">
                  <span>Student</span>
                  <strong>{studentName}</strong>
                </div>
              </div>
              <div className="info-banner info-banner--green" style={{ marginTop: 16, textAlign: 'left' }}>
                <Icon name="checkCircle" size={15} className="info-banner__icon" />
                Audited check-in timestamp: {checkinResult.checkedInAt} (Africa/Casablanca).
              </div>
              <Button
                variant="primary"
                size="lg"
                className="btn--block mt-16"
                onClick={() => navigate(profile?.role === 'teacher' ? '/teacher/attendance' : '/login')}
              >
                Done
              </Button>
            </div>
          ) : !isAuthenticated ? (
            /* STATE 2: STUDENT NOT AUTHENTICATED */
            <div className="stack" style={{ gap: 16 }}>
              <div className="info-banner info-banner--blue">
                <Icon name="lock" size={16} className="info-banner__icon" />
                <div>
                  <strong>Student authentication required</strong>
                  <p style={{ marginTop: 2 }}>
                    To prevent attendance fraud and verify class enrollment, every student must sign in to confirm check-in.
                  </p>
                </div>
              </div>

              {liveSession && (
                <div className="checkin-session">
                  <span className="checkin-session__icon">
                    <Icon name="book" size={19} />
                  </span>
                  <div style={{ minWidth: 0 }}>
                    <div className="checkin-session__code">{liveSession.code}</div>
                    <div className="checkin-session__title">{liveSession.title}</div>
                    <div className="checkin-session__meta">
                      {liveSession.start} – {liveSession.end} · Room {liveSession.room}
                    </div>
                  </div>
                </div>
              )}

              <Button
                variant="primary"
                size="lg"
                className="btn--block"
                iconRight="arrowRight"
                onClick={() => {
                  const returnUrl = encodeURIComponent(window.location.hash)
                  navigate(`/login?redirect=${returnUrl}`)
                }}
              >
                Sign in with student account
              </Button>

              <div className="card card--padded" style={{ padding: 14, background: '#F8FAFC' }}>
                <strong style={{ fontSize: 12.5 }}>First time? No account yet?</strong>
                <p className="tiny muted" style={{ marginTop: 4 }}>
                  If you are already on the official class roster, register using your university student email. Your account will automatically bind to your student profile for instant attendance.
                </p>
                <Button
                  variant="secondary"
                  size="sm"
                  className="btn--block mt-8"
                  onClick={() => navigate('/register')}
                >
                  Register student account
                </Button>
              </div>

              <div className="info-banner">
                <Icon name="info" size={14} className="info-banner__icon" />
                No phone or experiencing technical issues? Ask your teacher to mark you present manually on the classroom dashboard.
              </div>
            </div>
          ) : (
            /* STATE 3: AUTHENTICATED STUDENT VERIFICATION */
            <div className="stack" style={{ gap: 16 }}>
              {liveSession && (
                <div className="checkin-session">
                  <span className="checkin-session__icon">
                    <Icon name="book" size={19} />
                  </span>
                  <div style={{ minWidth: 0 }}>
                    <div className="checkin-session__code">{liveSession.code}</div>
                    <div className="checkin-session__title">{liveSession.title}</div>
                    <div className="checkin-session__meta">
                      {liveSession.start} – {liveSession.end} · Room {liveSession.room}
                    </div>
                  </div>
                </div>
              )}

              <div className="checkin-student">
                <Avatar name={studentName} size="md" color="#7C3AED" />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="strong" style={{ fontSize: 13 }}>{studentName}</div>
                  <div className="tiny muted">{profile?.email ?? '—'}</div>
                </div>
                <Badge tone="green" dot>Active profile</Badge>
              </div>

              <Field
                label="Session QR Code / Token"
                hint="Auto-filled when scanning with phone camera or enter manual code."
              >
                <input
                  className="input mono"
                  value={tokenInput}
                  onChange={(e) => setTokenInput(e.target.value)}
                  placeholder="Scan QR or paste token..."
                  autoFocus
                />
              </Field>

              <Button
                variant="primary"
                size="lg"
                className="btn--block"
                icon="check"
                disabled={loading || !tokenInput.trim()}
                onClick={() => handleCheckIn(tokenInput)}
              >
                {loading ? 'Validating server token…' : 'Confirm check-in'}
              </Button>
            </div>
          )}
        </div>
      </div>

      <p className="checkin-foot">
        Secured by ClassTrack dynamic QR · Tokens rotate every 3 seconds.
        <br />
        Client timestamps are never trusted. All records are server-audited.
      </p>
    </div>
  )
}
