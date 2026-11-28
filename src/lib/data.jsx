import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { useAuth } from './auth'
import { loadAppData } from './api/appData'
import { Button } from '../components/ui'

const DataContext = createContext(null)

export function DataProvider({ children }) {
  const { profile } = useAuth()
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    if (!profile?.institution_id) {
      setData(null)
      setLoading(false)
      return
    }
    setLoading(true)
    setError('')
    try {
      const next = await loadAppData(profile)
      setData(next)
    } catch (loadError) {
      setError(loadError?.message || 'Unable to load your workspace data.')
    } finally {
      setLoading(false)
    }
  }, [profile?.id, profile?.institution_id, profile?.role])

  useEffect(() => {
    void load()
  }, [load])

  if (loading) {
    return (
      <div className="auth" role="status">
        <main className="auth__main">
          <p className="auth-form__sub">Loading your workspace…</p>
        </main>
      </div>
    )
  }

  if (error) {
    return (
      <div className="auth">
        <main className="auth__main">
          <div className="auth-form">
            <h2 className="auth-form__title">We could not load your data</h2>
            <p className="auth-form__sub" role="alert">{error}</p>
            <Button variant="primary" className="btn--block" style={{ marginTop: 16 }} onClick={() => void load()}>
              Try again
            </Button>
          </div>
        </main>
      </div>
    )
  }

  return <DataContext.Provider value={{ data, loading, error, refresh: load }}>{children}</DataContext.Provider>
}

export function useAppData() {
  const context = useContext(DataContext)
  if (!context) throw new Error('useAppData must be used inside DataProvider')
  return context
}
