import { supabase } from '../supabase'
import { classSchema, moduleSchema } from '../validation'
import type { ClassItem, ModuleItem } from '../types'

export async function createModule(input: unknown): Promise<ModuleItem> {
  const parsed = moduleSchema.parse(input)
  const { data, error } = await supabase
    .from('modules')
    .insert({
      institution_id: parsed.institution_id,
      term_id: parsed.term_id,
      department_id: parsed.department_id,
      owner_teacher_id: parsed.owner_teacher_id,
      code: parsed.code,
      title: parsed.title,
      description: parsed.description,
      color: parsed.color,
      is_archived: parsed.is_archived,
    })
    .select()
    .maybeSingle()

  if (error) throw new Error(error.message)
  if (!data) throw new Error('Module could not be created or read back.')

  return data as ModuleItem
}

export async function createClass(input: unknown): Promise<ClassItem> {
  const parsed = classSchema.parse(input)
  const { data, error } = await supabase
    .from('classes')
    .insert({
      institution_id: parsed.institution_id,
      term_id: parsed.term_id,
      teacher_id: parsed.teacher_id,
      department_id: parsed.department_id,
      code: parsed.code,
      title: parsed.title,
      description: parsed.description,
      room: parsed.room,
      color: parsed.color,
      expected_students: parsed.expected_students,
      is_archived: parsed.is_archived,
    })
    .select()
    .maybeSingle()

  if (error) throw new Error(error.message)
  if (!data) {
    // Fallback: in case RETURNING was not returned, fetch the created row directly
    const { data: created, error: fetchError } = await supabase
      .from('classes')
      .select('*')
      .eq('institution_id', parsed.institution_id)
      .eq('term_id', parsed.term_id)
      .eq('code', parsed.code)
      .maybeSingle()

    if (created) return created as ClassItem
    throw new Error(fetchError ? fetchError.message : 'Class could not be created.')
  }

  return data as ClassItem
}

export async function getActiveTerm(institutionId: string) {
  // 1. Try to find an explicit active term
  const { data: activeTerm } = await supabase
    .from('terms')
    .select('id, institution_id, name, starts_on, ends_on, is_active')
    .eq('institution_id', institutionId)
    .eq('is_active', true)
    .maybeSingle()

  if (activeTerm) return activeTerm

  // 2. Graceful fallback: find the most recent term for this institution
  const { data: latestTerm } = await supabase
    .from('terms')
    .select('id, institution_id, name, starts_on, ends_on, is_active')
    .eq('institution_id', institutionId)
    .order('starts_on', { ascending: false })
    .limit(1)
    .maybeSingle()

  if (latestTerm) return latestTerm

  // 3. Auto-provision an active term via RPC so teacher/admin is never blocked
  try {
    const { data: rpcTerm, error: rpcError } = await supabase.rpc('rpc_ensure_active_term', {
      p_institution_id: institutionId,
    })
    if (!rpcError && rpcTerm) {
      return rpcTerm
    }
  } catch {
    // Continue to direct insert fallback
  }

  // 4. Direct insert fallback
  const now = new Date()
  const year = now.getFullYear()
  const startsOn = `${year}-09-01`
  const endsOn = `${year + 1}-01-31`

  const { data: newTerm, error: insertError } = await supabase
    .from('terms')
    .insert({
      institution_id: institutionId,
      name: `Semester 1 (${year}–${year + 1})`,
      starts_on: startsOn,
      ends_on: endsOn,
      is_active: true,
    })
    .select()
    .maybeSingle()

  if (!insertError && newTerm) {
    return newTerm
  }

  throw new Error('No academic term found for this institution. Please run the provided SQL in Supabase SQL Editor.')
}

export async function listClasses(institutionId: string): Promise<ClassItem[]> {
  const { data, error } = await supabase
    .from('classes')
    .select('id, institution_id, term_id, teacher_id, department_id, code, title, description, room, color, expected_students, is_archived, deleted_at, created_at, updated_at')
    .eq('institution_id', institutionId)
    .order('created_at', { ascending: false })

  if (error) throw new Error(error.message)
  return (data ?? []) as ClassItem[]
}

export async function assignModuleToClass(classId: string, moduleId: string): Promise<void> {
  const { data: classRow, error: classError } = await supabase
    .from('classes')
    .select('id, institution_id')
    .eq('id', classId)
    .maybeSingle()

  if (classError) throw new Error(classError.message)
  if (!classRow) throw new Error('Class could not be found')

  const { error } = await supabase.from('class_modules').insert({
    institution_id: classRow.institution_id,
    class_id: classId,
    module_id: moduleId,
  })

  if (error) throw new Error(error.message)
}
