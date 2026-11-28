import { z } from 'zod'

export const moduleSchema = z.object({
  institution_id: z.string().uuid(),
  term_id: z.string().uuid(),
  department_id: z.string().uuid().optional().nullable(),
  owner_teacher_id: z.string().uuid(),
  code: z.string().trim().min(2, 'Module code must be at least 2 characters').max(20),
  title: z.string().trim().min(2, 'Module title must be at least 2 characters').max(120),
  description: z.string().trim().max(500).optional().nullable(),
  color: z.string().regex(/^#[0-9A-Fa-f]{6}$/, 'Color must be a hex value').default('#2563EB'),
  is_archived: z.boolean().default(false),
})

export const classSchema = z.object({
  institution_id: z.string().uuid(),
  term_id: z.string().uuid(),
  teacher_id: z.string().uuid(),
  department_id: z.string().uuid().optional().nullable(),
  code: z.string().trim().min(2, 'Class code must be at least 2 characters').max(20),
  title: z.string().trim().min(2, 'Class title must be at least 2 characters').max(140),
  description: z.string().trim().max(500).optional().nullable(),
  room: z.string().trim().max(20).optional().nullable(),
  color: z.string().regex(/^#[0-9A-Fa-f]{6}$/, 'Color must be a hex value').default('#2563EB'),
  expected_students: z.number().int().min(0).default(0),
  is_archived: z.boolean().default(false),
})

export const studentImportRowSchema = z.object({
  first_name: z.string().trim().min(1, 'First name is required').max(80),
  last_name: z.string().trim().min(1, 'Last name is required').max(80),
  email: z.string().trim().toLowerCase().email('A valid institutional email is required').max(254),
  student_number: z.string().trim().max(30).optional(),
  program: z.string().trim().min(2, 'Program is required').max(120),
  year_level: z.coerce.number().int().min(1).max(8).default(1),
})

export type ModuleInput = z.infer<typeof moduleSchema>
export type ClassInput = z.infer<typeof classSchema>
export type StudentImportRow = z.infer<typeof studentImportRowSchema>
