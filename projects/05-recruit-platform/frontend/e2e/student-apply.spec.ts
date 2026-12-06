import { test, expect } from '@playwright/test'

/**
 * 主链路：学生登录 → 岗位列表 → 岗位详情 → 选择简历 → 投递成功。
 * 数据来自 backend/src/main/resources/db/data-h2.sql（e2e profile）。
 */
test('学生登录后浏览岗位并完成投递', async ({ page }) => {
  await page.goto('/login')

  await page.locator('input[autocomplete="username"]').fill('student01')
  await page.locator('input[autocomplete="current-password"]').fill('Demo@1234')
  await page.locator('.submit').click()

  await expect(page).toHaveURL(/\/student\/jobs/, { timeout: 15_000 })
  await expect(page.getByText('Java 后端开发工程师').first()).toBeVisible()

  await page.getByText('Java 后端开发工程师').first().click()
  await page.getByRole('button', { name: '立即投递' }).first().click()

  await expect(page.getByText('选择简历投递')).toBeVisible()
  await expect(page.getByText('测试简历').first()).toBeVisible()
  await page.getByRole('button', { name: '确认投递' }).click()

  await expect(page.getByText('投递成功，可在我的投递中查看进度')).toBeVisible({ timeout: 15_000 })
})
