import type { Page } from '@playwright/test'
import { prisma } from '../../backend/src/db'
import { createUserSession } from '../../backend/src/services/telegramAuth'
import { emptySyncData } from '../src/utils/srsSyncData'

/** Give an ad-hoc browser inspection a real local session without changing auth code. */
export async function createTestSession(page: Page, isAdmin = false) {
  const telegramId = isAdmin ? '999990000002' : '999990000001'
  const user = await prisma.telegramUser.upsert({
    where: { telegramId },
    create: { telegramId, isAdmin },
    update: { isAdmin, isBanned: false },
  })

  await prisma.userSession.deleteMany({ where: { userId: user.id } })
  const data = JSON.stringify({ ...emptySyncData(), onboardingSeen: true })
  await prisma.learnerProgress.upsert({
    where: { userId: user.id },
    create: { userId: user.id, data },
    update: { data, revision: 0, dailyGoal: 0, dailyDay: null, dailyCount: 0 },
  })

  const token = await createUserSession(user.id)
  await page.context().addCookies([{
    name: 'learner_session',
    value: token,
    url: 'http://127.0.0.1:4173',
    httpOnly: true,
    sameSite: 'Lax',
  }])
}
