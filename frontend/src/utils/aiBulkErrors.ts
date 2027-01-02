const COMMON_ERRORS: Record<string, string> = {
  MISSING_API_KEY: 'Сначала сохраните API-ключ Gemini в настройках ИИ',
  INVALID_AI_RESPONSE: 'Gemini вернул неполный или некорректный ответ',
  GEMINI_UNAVAILABLE: 'Gemini временно недоступен',
  AI_QUEUE_TIMEOUT: 'Очередь ИИ перегружена. Попробуйте позже.',
  AI_RATE_LIMITED: 'Gemini временно ограничил запросы. Попробуйте позже.',
  AI_RESPONSE_BLOCKED: 'Gemini заблокировал ответ. Проверьте входные данные и повторите задачу.',
  AI_RESPONSE_TRUNCATED: 'Ответ Gemini получился неполным. Уменьшите размер пакета.',
  INVALID_API_KEY: 'Ключ Gemini недействителен',
  GEMINI_REQUEST_FAILED: 'Gemini отклонил запрос. Проверьте настройки профиля ИИ.',
};

const ACTION_ERRORS: Record<'categories' | 'cases' | 'check', Record<string, string>> = {
  categories: {
    MISSING_MODEL: 'Для этого AI-профиля не выбрана модель Gemini',
    AI_TIMEOUT: 'Один из AI-пакетов превысил время ожидания',
  },
  cases: {
    MISSING_MODEL: 'Для этого AI-профиля не выбрана модель Gemini',
    AI_TIMEOUT: 'Один из AI-пакетов превысил время ожидания',
  },
  check: {
    DUPLICATE_WORD: 'ИИ предложил немецкую форму, которая уже есть в словаре. Конфликтующие исправления не применены; проверьте замечания и раздел «Дубликаты».',
    MISSING_MODEL: 'Для проверки слов не выбрана модель Gemini',
    AI_TIMEOUT: 'Проверка слов превысила время ожидания',
  },
};

export function aiBulkErrorMessage(code: string | undefined, action: 'categories' | 'cases' | 'check'): string {
  return ACTION_ERRORS[action][code ?? ''] ?? COMMON_ERRORS[code ?? '']
    ?? (action === 'check'
      ? 'ИИ не смог проверить слова. Подробности доступны в логах ИИ.'
      : 'ИИ не смог завершить обработку. Подробности доступны в логах ИИ.');
}
