import { feedItemSchema } from '../../../../shared/schemas/index.js';

/**
 * BookMyShow row validation. Returns the parsed item or throws a message that
 * names the offending field, so the collection error log is actionable.
 */
export function validateBmsItem(item) {
  const parsed = feedItemSchema.safeParse(item);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new Error(`BookMyShow ${issue.path.join('.') || 'row'}: ${issue.message}`);
  }
  return parsed.data;
}
