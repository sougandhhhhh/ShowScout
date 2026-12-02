import { feedItemSchema } from '../../../../shared/schemas/index.js';

/** District row validation; mirrors the BMS contract but reports its own platform. */
export function validateDistrictItem(item) {
  const parsed = feedItemSchema.safeParse(item);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new Error(`District ${issue.path.join('.') || 'row'}: ${issue.message}`);
  }
  return parsed.data;
}
