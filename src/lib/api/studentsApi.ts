import { supabase } from '../supabase'
import { studentImportRowSchema, type StudentImportRow } from '../validation'
import type { Student } from '../types'

export interface ListStudentsParams {
  institutionId: string
  query?: string
  classId?: string | null
  risk?: string | null
  page?: number
  pageSize?: number
}

export interface StudentListResult {
  data: Student[]
  count: number
}

const studentColumns = 'id, institution_id, profile_id, student_number, first_name, last_name, email, phone, program, year_level, risk_level, deleted_at, created_at, updated_at'

export async function listStudents(params: ListStudentsParams): Promise<StudentListResult> {
  const page = Math.max(1, params.page ?? 1)
  const pageSize = Math.max(1, Math.min(50, params.pageSize ?? 10))
  const from = (page - 1) * pageSize

  if (params.classId) {
    let query = supabase
      .from('enrollments')
      .select('class_id, students!inner(id, institution_id, profile_id, student_number, first_name, last_name, email, phone, program, year_level, risk_level, deleted_at, created_at, updated_at)')
      .eq('institution_id', params.institutionId)
      .eq('class_id', params.classId)
      .eq('status', 'active')
      .range(from, from + pageSize - 1)

    if (params.risk && params.risk !== 'all') {
      query = query.eq('students.risk_level', params.risk)
    }

    const { data, error, count } = await query
    if (error) throw new Error(error.message)

    const filtered = (data ?? []).map((row) => row.students).filter(Boolean) as Student[]
    return { data: filtered, count: count ?? 0 }
  }

  let query = supabase
    .from('students')
    .select(studentColumns, { count: 'exact', head: false })
    .eq('institution_id', params.institutionId)
    .range(from, from + pageSize - 1)

  if (params.risk && params.risk !== 'all') {
    query = query.eq('risk_level', params.risk)
  }

  if (params.query) {
    const term = params.query.trim()
    if (term) {
      query = query.or(`first_name.ilike.${term},last_name.ilike.${term},email.ilike.${term},student_number.ilike.${term}`)
    }
  }

  const { data, error, count } = await query
  if (error) throw new Error(error.message)

  return { data: (data ?? []) as Student[], count: count ?? 0 }
}

export async function listStudentsByInstitution(institutionId: string): Promise<Student[]> {
  const { data, error } = await supabase
    .from('students')
    .select('id, institution_id, profile_id, student_number, first_name, last_name, email, phone, program, year_level, risk_level, deleted_at, created_at, updated_at')
    .eq('institution_id', institutionId)
    .order('created_at', { ascending: false })

  if (error) throw new Error(error.message)
  return (data ?? []) as Student[]
}

export interface CandidateStudent {
  student_id: string | null
  profile_id: string | null
  student_number: string
  first_name: string
  last_name: string
  email: string
  program: string
  year_level: number
  already_enrolled: boolean
  current_class_name: string | null
  has_account: boolean
}

export async function searchStudentsToEnroll(
  institutionId: string,
  search: string,
  classId?: string | null
): Promise<CandidateStudent[]> {
  const cleanSearch = search.trim()
  if (!cleanSearch || cleanSearch.length < 2) return []

  const { data, error } = await supabase.rpc('rpc_search_student_to_enroll', {
    p_institution_id: institutionId,
    p_search: cleanSearch,
    p_class_id: classId || null,
  })

  if (!error && data) {
    return data as CandidateStudent[]
  }

  // Fallback direct query if RPC is not yet executed in database
  const { data: studentsData } = await supabase
    .from('students')
    .select('id, profile_id, student_number, first_name, last_name, email, program, year_level, enrollments(class_id, status, classes(title))')
    .eq('institution_id', institutionId)
    .is('deleted_at', null)
    .or(`email.ilike.%${cleanSearch}%,student_number.ilike.%${cleanSearch}%,first_name.ilike.%${cleanSearch}%,last_name.ilike.%${cleanSearch}%`)
    .limit(10)

  if (studentsData) {
    return studentsData.map((s: any) => {
      const activeEnrollment = (s.enrollments ?? []).find((e: any) => e.status === 'active')
      const isEnrolledHere = (s.enrollments ?? []).some((e: any) => e.class_id === classId && e.status === 'active')
      return {
        student_id: s.id,
        profile_id: s.profile_id,
        student_number: s.student_number,
        first_name: s.first_name,
        last_name: s.last_name,
        email: s.email,
        program: s.program,
        year_level: s.year_level,
        already_enrolled: isEnrolledHere,
        current_class_name: activeEnrollment?.classes?.title ?? null,
        has_account: Boolean(s.profile_id),
      }
    })
  }

  return []
}

export async function enrollExistingStudent(params: {
  institutionId: string
  classId: string
  studentId?: string | null
  profileId?: string | null
}): Promise<any> {
  const { data, error } = await supabase.rpc('rpc_enroll_existing_student', {
    p_institution_id: params.institutionId,
    p_class_id: params.classId,
    p_student_id: params.studentId || null,
    p_profile_id: params.profileId || null,
  })

  if (!error && data) return data
  if (error && !error.message.includes('function') && !error.message.includes('does not exist')) {
    throw new Error(error.message)
  }

  // Fallback direct enrollment
  let studentId = params.studentId
  if (!studentId && params.profileId) {
    const { data: profile } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', params.profileId)
      .single()

    if (!profile) throw new Error('Student profile not found')

    const { data: newSt, error: stErr } = await supabase
      .from('students')
      .insert({
        institution_id: params.institutionId,
        profile_id: params.profileId,
        student_number: `STU-${params.profileId.slice(0, 8)}`,
        first_name: profile.first_name,
        last_name: profile.last_name,
        email: profile.email,
        program: 'BSc',
        year_level: 1,
      })
      .select('id')
      .single()

    if (stErr) throw new Error(stErr.message)
    studentId = newSt.id
  }

  if (!studentId) throw new Error('Student identifier is required')

  // Drop previous active enrollments for this student (at most 1 active class rule)
  await supabase
    .from('enrollments')
    .update({ status: 'dropped' })
    .eq('student_id', studentId)
    .eq('status', 'active')

  const { data: enrollment, error: enrollErr } = await supabase
    .from('enrollments')
    .upsert(
      {
        institution_id: params.institutionId,
        class_id: params.classId,
        student_id: studentId,
        status: 'active',
      },
      { onConflict: 'class_id,student_id' }
    )
    .select()
    .single()

  if (enrollErr) throw new Error(enrollErr.message)
  return enrollment
}

export async function createStudent(input: {
  institutionId: string
  firstName: string
  lastName: string
  email: string
  studentNumber?: string
  program: string
  yearLevel: number
  classId?: string | null
}): Promise<Student> {
  const parsed = studentImportRowSchema.parse({
    first_name: input.firstName,
    last_name: input.lastName,
    email: input.email,
    student_number: input.studentNumber,
    program: input.program,
    year_level: input.yearLevel,
  })

  if (!input.classId) {
    throw new Error('Please select a class to enroll the student in.')
  }

  // 1. Try RPC first
  const { data: rpcData, error: rpcErr } = await supabase.rpc('rpc_create_new_student', {
    p_institution_id: input.institutionId,
    p_class_id: input.classId,
    p_first_name: parsed.first_name,
    p_last_name: parsed.last_name,
    p_email: parsed.email,
    p_student_number: parsed.student_number || null,
    p_program: parsed.program,
    p_year_level: parsed.year_level,
  })

  if (!rpcErr && rpcData) {
    return rpcData as Student
  }

  if (rpcErr && !rpcErr.message.includes('function') && !rpcErr.message.includes('does not exist')) {
    throw new Error(rpcErr.message)
  }

  // 2. Direct fallback
  // RULE: Check if email is already used by teacher or administrator
  const { data: existingProfile } = await supabase
    .from('profiles')
    .select('role')
    .eq('institution_id', input.institutionId)
    .ilike('email', parsed.email)
    .maybeSingle()

  if (existingProfile && ['teacher', 'admin'].includes(existingProfile.role)) {
    throw new Error('This email belongs to a teacher or administrator and cannot be registered as a student.')
  }

  const { data: existingStudent } = await supabase
    .from('students')
    .select('id')
    .eq('institution_id', input.institutionId)
    .ilike('email', parsed.email)
    .maybeSingle()

  if (existingStudent) {
    throw new Error('A student record with this email already exists. Please use "Add Existing Student" to enroll them.')
  }

  const studentNumber = input.studentNumber || `STU-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`

  const student = await supabase
    .from('students')
    .insert({
      institution_id: input.institutionId,
      profile_id: null,
      student_number: studentNumber,
      first_name: parsed.first_name,
      last_name: parsed.last_name,
      email: parsed.email,
      program: parsed.program,
      year_level: parsed.year_level,
    })
    .select()
    .maybeSingle()

  if (student.error) throw new Error(student.error.message)
  if (!student.data) throw new Error('Student could not be created.')

  const enrollment = await supabase.from('enrollments').insert({
    institution_id: input.institutionId,
    class_id: input.classId,
    student_id: student.data.id,
    status: 'active',
  })

  if (enrollment.error) throw new Error(enrollment.error.message)

  return student.data as Student
}

export async function commitStudentImport(input: {
  institutionId: string
  classId?: string | null
  rows: StudentImportRow[]
}): Promise<Student[]> {
  const parsedRows = input.rows.map((row) => studentImportRowSchema.parse(row))
  const inserted = await supabase.from('students').insert(
    parsedRows.map((row) => ({
      institution_id: input.institutionId,
      student_number: row.student_number || `NB-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`,
      first_name: row.first_name,
      last_name: row.last_name,
      email: row.email,
      program: row.program,
      year_level: row.year_level,
    })),
  )

  if (inserted.error) throw new Error(inserted.error.message)

  if (input.classId && parsedRows.length > 0) {
    const studentIds = inserted.data?.map((row) => row.id).filter(Boolean) ?? []
    const enrollments = await supabase.from('enrollments').insert(
      studentIds.map((studentId) => ({
        institution_id: input.institutionId,
        class_id: input.classId,
        student_id: studentId,
        status: 'active',
      })),
    )
    if (enrollments.error) throw new Error(enrollments.error.message)
  }

  return (inserted.data ?? []) as Student[]
}
