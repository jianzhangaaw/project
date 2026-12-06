import { defineConfig, devices } from '@playwright/test'

/**
 * 端到端测试：真实浏览器 + 真实后端（H2 e2e profile）+ 前端 preview。
 *
 * 本地默认复用已经启动的 8080/4173 服务，方便调试；CI 里由 webServer 自动拉起。
 * 浏览器优先用系统 Chrome（本机下载 Playwright Chromium 的 CDN 不可达），
 * CI 环境没有系统 Chrome 时通过 `npx playwright install chromium` 安装。
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: 'http://127.0.0.1:4173',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    channel: process.env.CI ? undefined : 'chrome',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
  ],
  webServer: [
    {
      command: 'java -jar ../backend/target/resume-platform-backend-0.0.1-SNAPSHOT.jar --spring.profiles.active=e2e --server.port=8080',
      url: 'http://127.0.0.1:8080/actuator/health',
      reuseExistingServer: true,
      timeout: 180_000,
    },
    {
      command: 'npm run preview -- --port 4173 --strictPort --host 127.0.0.1',
      url: 'http://127.0.0.1:4173',
      reuseExistingServer: true,
      timeout: 60_000,
    },
  ],
})
