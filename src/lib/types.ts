export type UserRole = 'teacher' | 'admin' | 'student'

export interface Profile {
  id: string
  institution_id: string
  role: UserRole
  first_name: string
  last_name: string
  email: string
  title?: string | null
  department_id?: string | null
  avatar_url?: string | null
  status: string
  last_active_at?: string | null
  created_at?: string
  updated_at?: string
  deleted_at?: string | null
}

export interface Student {
  id: string
  institution_id: string
  profile_id?: string | null
  student_number: string
  first_name: string
  last_name: string
  email: string
  phone?: string | null
  program: string
  year_level: number
  risk_level: string
  deleted_at?: string | null
  created_at?: string
  updated_at?: string
}

export interface ClassItem {
  id: string
  institution_id: string
  term_id: string
  teacher_id: string
  department_id?: string | null
  code: string
  title: string
  description?: string | null
  room?: string | null
  color?: string | null
  expected_students?: number | null
  is_archived?: boolean | null
  deleted_at?: string | null
  created_at?: string
  updated_at?: string
}

export interface ModuleItem {
  id: string
  institution_id: string
  term_id: string
  department_id?: string | null
  owner_teacher_id: string
  code: string
  title: string
  description?: string | null
  color?: string | null
  is_archived?: boolean | null
  deleted_at?: string | null
  created_at?: string
  updated_at?: string
}

export type ImportRowStatus = 'valid' | 'warning' | 'error'

export interface ImportRow {
  rowNumber: number
  first_name: string
  last_name: string
  email: string
  student_number: string
  program: string
  year_level: number
  status: ImportRowStatus
  issues: string[]
}
