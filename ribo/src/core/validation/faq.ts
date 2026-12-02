import type { ContentSchema } from './index.js'
import { ValidationError, requiredText } from './helpers.js'

function parse(input: Record<string, string>, mode: 'create' | 'update'): Record<string, unknown> {
  const problems: string[] = []
  const out: Record<string, unknown> = {}
  const has = (k: string) => mode === 'create' || k in input
  if (has('question')) out.question = requiredText(input.question, 'question', problems)
  if (has('answer')) out.answer = requiredText(input.answer, 'answer', problems)
  if (problems.length) throw new ValidationError(problems)
  return out
}

export const faqItems: ContentSchema = {
  table: 'faq_items',
  label: 'FAQ entry',
  labelPlural: 'FAQ entries',
  formFields: [
    { key: 'question', label: 'Question', required: true, maxLength: 200 },
    { key: 'answer', label: 'Answer', required: true, paragraph: true, maxLength: 1500 },
  ],
  parse,
  rowLabel: (r) => String(r.question),
  columns: ['question', 'answer', 'published'],
  hasPublished: true,
  hasSortOrder: true,
}
