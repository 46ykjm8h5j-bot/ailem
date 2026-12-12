import { z } from "zod";
export const uuid = z.string().uuid();
export const categories = [
  "sport",
  "school",
  "family",
  "health",
  "home",
  "celebration",
  "work",
  "other",
] as const;
export const kinds = ["weekly", "household", "travel", "celebration", "custom"] as const;
export const recurrenceSchema = z
  .object({
    freq: z.enum(["daily", "weekly", "monthly", "yearly"]),
    interval: z.number().int().min(1).max(365),
    by_weekday: z.array(z.number().int().min(0).max(6)).min(1).max(7).optional(),
    until: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional(),
  })
  .strict();
const text = z.string().trim().min(1).max(120);
const event = z
  .object({
    title: text,
    description: z.string().max(4000),
    location_text: z.string().max(240),
    category: z.enum(categories),
    starts_at: z.string().datetime({ offset: true }),
    ends_at: z.string().datetime({ offset: true }),
    all_day: z.boolean(),
    timezone: z.string().min(1).max(100),
    visibility: z.enum(["private", "family", "selected"]),
    recurrence: recurrenceSchema.nullable(),
    followup_enabled: z.boolean(),
    participants: z.array(uuid).max(200).optional(),
  })
  .strict()
  .refine((v) => Date.parse(v.ends_at) >= Date.parse(v.starts_at));
const task = z
  .object({
    title: text,
    notes: z.string().max(4000),
    assigned_member_id: uuid.nullable(),
    due_at: z.string().datetime({ offset: true }).nullable(),
    visibility: z.enum(["private", "family"]),
    linked_event_id: uuid.nullable(),
  })
  .strict();
const list = z.object({ name: text, kind: z.enum(kinds) }).strict();
const item = z
  .object({
    list_id: uuid.optional(),
    name: text,
    quantity: z.string().max(120),
    note: z.string().max(1000),
    category: z.string().max(80),
    assigned_member_id: uuid.nullable(),
  })
  .strict();
export const actionSchemas = {
  event_create: event,
  event_edit: event,
  event_delete: z.object({}).strict(),
  event_rsvp: z.object({ response: z.enum(["accepted", "declined", "maybe"]) }).strict(),
  event_skip: z
    .object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), value: z.boolean() })
    .strict(),
  event_complete: z
    .object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), value: z.boolean() })
    .strict(),
  task_create: task,
  task_edit: task,
  task_status: z.object({ value: z.boolean() }).strict(),
  task_delete: z.object({}).strict(),
  list_create: list,
  list_edit: list,
  list_archive: z.object({ value: z.boolean() }).strict(),
  list_delete: z.object({}).strict(),
  item_create: item.refine((v) => Boolean(v.list_id)),
  item_edit: item,
  item_check: z.object({ value: z.boolean() }).strict(),
  item_delete: z.object({}).strict(),
  item_reorder: z.object({ order: z.array(uuid).min(1).max(500) }).strict(),
};
export type Action = keyof typeof actionSchemas;
