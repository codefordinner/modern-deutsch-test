import { describe, expect, it } from 'vitest';
import { aiBulkErrorMessage } from './aiBulkErrors';

describe('admin AI job errors', () => {
  it('uses a shared message for common failures', () => {
    expect(aiBulkErrorMessage('AI_RATE_LIMITED', 'check'))
      .toBe(aiBulkErrorMessage('AI_RATE_LIMITED', 'categories'));
  });

  it('keeps task-specific diagnostics', () => {
    expect(aiBulkErrorMessage('MISSING_MODEL', 'check')).toContain('проверки слов');
    expect(aiBulkErrorMessage('MISSING_MODEL', 'cases')).toContain('AI-профиля');
    expect(aiBulkErrorMessage('DUPLICATE_WORD', 'check')).toContain('Дубликаты');
  });

  it('does not expose unknown codes', () => {
    expect(aiBulkErrorMessage('INTERNAL_STACK_TRACE', 'check')).not.toContain('INTERNAL_STACK_TRACE');
  });
});
