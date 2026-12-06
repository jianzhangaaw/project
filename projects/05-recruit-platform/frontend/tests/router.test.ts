import { describe, expect, it } from 'vitest'

import { resolveNavigation, type NavigationTarget } from '../src/router/index'

function target(path: string, options: { public?: boolean; roles?: string[] } = {}): NavigationTarget {
  return {
    fullPath: path,
    meta: options.public ? { public: true } : {},
    matched: options.roles ? [{ meta: { roles: options.roles } }] : [{ meta: {} }],
  }
}

describe('路由权限守卫', () => {
  it('未登录访问受保护页面时回登录页并保留 redirect', () => {
    expect(resolveNavigation({ isLoggedIn: false, role: '' }, target('/student/resumes'))).toEqual({
      path: '/login',
      query: { redirect: '/student/resumes' },
    })
  })

  it('学生访问管理员页面时回到学生首页', () => {
    expect(
      resolveNavigation({ isLoggedIn: true, role: 'STUDENT' }, target('/admin/reviews', { roles: ['ADMIN'] })),
    ).toBe('/student/jobs')
  })

  it('管理员访问管理员页面放行', () => {
    expect(
      resolveNavigation({ isLoggedIn: true, role: 'ADMIN' }, target('/admin/reviews', { roles: ['ADMIN'] })),
    ).toBe(true)
  })

  it('已登录访问登录页时回到角色首页', () => {
    expect(resolveNavigation({ isLoggedIn: true, role: 'COMPANY' }, target('/login', { public: true }))).toBe(
      '/company/dashboard',
    )
  })

  it('游客可以访问公开页', () => {
    expect(resolveNavigation({ isLoggedIn: false, role: '' }, target('/login', { public: true }))).toBe(true)
  })
})
