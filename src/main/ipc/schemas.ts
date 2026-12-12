import { z } from 'zod'

/**
 * 所有跨进程入参在主进程侧再校验一次。
 * 渲染进程的 TS 类型只是开发期约束，不能当作运行时防护。
 */

const taskStatusSchema = z.enum(['inbox', 'today', 'week', 'done', 'dropped'])
const prioritySchema = z.union([z.literal(0), z.literal(1), z.literal(2)])

const tagListSchema = z
  .array(z.string().trim().min(1, '标签不能为空').max(24, '标签过长'))
  .max(8, '标签数量过多')

const titleSchema = z.string().trim().min(1, '任务标题不能为空').max(200, '任务标题过长')
const noteSchema = z.string().max(5000, '备注过长').nullable()
const estimateSchema = z.number().int().min(1).max(1440).nullable()
const dueDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, '日期格式应为 YYYY-MM-DD')
  .nullable()

export const taskQuerySchema = z.object({
  statuses: z.array(taskStatusSchema).max(5).optional(),
  search: z.string().max(200).optional(),
  limit: z.number().int().min(1).max(500).optional()
})

export const taskCreateSchema = z.object({
  title: titleSchema,
  note: noteSchema.optional(),
  status: taskStatusSchema.optional(),
  priority: prioritySchema.optional(),
  estimateMin: estimateSchema.optional(),
  dueDate: dueDateSchema.optional(),
  tags: tagListSchema.optional()
})

export const taskPatchSchema = z
  .object({
    title: titleSchema.optional(),
    note: noteSchema.optional(),
    status: taskStatusSchema.optional(),
    priority: prioritySchema.optional(),
    estimateMin: estimateSchema.optional(),
    dueDate: dueDateSchema.optional(),
    tags: tagListSchema.optional()
  })
  .refine((patch) => Object.keys(patch).length > 0, '更新内容不能为空')

export const idSchema = z.string().uuid('非法的任务 ID')
export const taskStatusSchemaOnly = taskStatusSchema

export const updatePayloadSchema = z.object({ id: idSchema, patch: taskPatchSchema })
export const statusPayloadSchema = z.object({ id: idSchema, status: taskStatusSchema })
export const idPayloadSchema = z.object({ id: idSchema })

/* ------------------------------------------------------------------ *
 * 专注
 * ------------------------------------------------------------------ */

const recordIdSchema = z.string().uuid('非法的记录 ID')
const focusPresetSchema = z.union([z.literal(25), z.literal(45), z.literal(90)])
const interruptReasonSchema = z.enum(['person', 'task', 'distraction'])

export const focusStartSchema = z.object({
  taskId: recordIdSchema.nullable().optional(),
  plannedMin: focusPresetSchema
})

export const focusFinishSchema = z.object({
  sessionId: recordIdSchema,
  // 上限 600 分钟：再长也不可能是一轮专注，多半是前端计时器出错
  durationMin: z.number().int().min(0).max(600),
  interruptions: z.number().int().min(0).max(200),
  interruptReason: interruptReasonSchema.nullable().optional(),
  completed: z.boolean()
})

export const focusDiscardSchema = z.object({ sessionId: recordIdSchema })

/* ------------------------------------------------------------------ *
 * 复盘
 * ------------------------------------------------------------------ */

// 用字面量联合而不是 number().int()：解析结果直接就是 Energy，服务层无需再断言
const energySchema = z.union([
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(4),
  z.literal(5)
])
const moodSchema = z.enum(['calm', 'steady', 'energized', 'tired', 'stuck'])
const reviewTextSchema = z.string().trim().max(4000, '单个回答不能超过 4000 字')

export const reviewSaveSchema = z.object({
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, '日期格式应为 YYYY-MM-DD')
    .optional(),
  done: reviewTextSchema,
  blockers: reviewTextSchema,
  tomorrow: reviewTextSchema,
  summary: reviewTextSchema,
  energy: energySchema,
  mood: moodSchema.nullable()
})

/* ------------------------------------------------------------------ *
 * 笔记
 * ------------------------------------------------------------------ */

const noteTitleSchema = z.string().trim().min(1, '笔记标题不能为空').max(120, '标题过长')
const noteContentSchema = z.string().max(200000, '正文过长')
const noteIdSchema = z.string().uuid('非法的笔记 ID')

export const noteQuerySchema = z.object({
  search: z.string().max(120).optional(),
  limit: z.number().int().min(1).max(500).optional()
})

export const noteCreateSchema = z.object({
  title: noteTitleSchema,
  content: noteContentSchema.optional()
})

export const notePatchSchema = z
  .object({
    title: noteTitleSchema.optional(),
    content: noteContentSchema.optional()
  })
  .refine((patch) => Object.keys(patch).length > 0, '更新内容不能为空')

export const noteSaveSchema = z.object({ id: noteIdSchema, patch: notePatchSchema })
export const noteIdPayloadSchema = z.object({ id: noteIdSchema })
export const noteSearchSchema = z.object({ keyword: z.string().trim().max(120) })

/* ------------------------------------------------------------------ *
 * 周报与导出
 * ------------------------------------------------------------------ */

const periodSchema = z.string().regex(/^\d{4}-W\d{2}$/, '周报周期格式应为 YYYY-Www')

export const reportPeriodSchema = z.object({ period: periodSchema.optional() })

export const reportGenerateSchema = z.object({ period: periodSchema.optional() })

export const reportSaveSchema = z.object({
  period: periodSchema,
  bodyMd: z.string().max(200000, '周报正文过长')
})

export const exportRunSchema = z.object({
  range: z.enum(['day', 'week']),
  formats: z.array(z.enum(['png', 'pdf', 'md'])).min(1, '至少选择一种格式').max(3),
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, '日期格式应为 YYYY-MM-DD')
    .optional(),
  period: periodSchema.optional()
})

export const openFolderSchema = z.object({ folder: z.string().min(1).max(1024) })
