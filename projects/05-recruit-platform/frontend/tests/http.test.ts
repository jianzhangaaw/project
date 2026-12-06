import { beforeEach, describe, expect, it } from 'vitest'

import http from '../src/api/http'

function respondWith(data: unknown, status = 200) {
  http.defaults.adapter = async (config) => ({
    data,
    status,
    statusText: 'OK',
    headers: {},
    config,
  })
}

describe('http 认证失效处理', () => {
  beforeEach(() => {
    localStorage.clear()
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { pathname: '/student/jobs', search: '?page=1', href: '' },
    })
  })

  it('业务 code=401 时清理会话并带 redirect 回登录页', async () => {
    localStorage.setItem('auth', JSON.stringify({ token: 't', role: 'STUDENT' }))
    respondWith({ code: 401, message: '未登录或登录已过期', data: null })

    await expect(http.get('/student/profiles/me')).rejects.toThrow()

    expect(localStorage.getItem('auth')).toBeNull()
    expect(window.location.href).toBe('/login?redirect=%2Fstudent%2Fjobs%3Fpage%3D1')
  })

  it('HTTP 401 时同样清理会话', async () => {
    localStorage.setItem('auth', JSON.stringify({ token: 't', role: 'STUDENT' }))
    respondWith({ code: 401, message: 'expired' }, 401)

    await expect(http.get('/student/profiles/me')).rejects.toBeTruthy()

    expect(localStorage.getItem('auth')).toBeNull()
    expect(window.location.href).toContain('/login?redirect=')
  })

  it('普通业务错误不会清会话', async () => {
    localStorage.setItem('auth', JSON.stringify({ token: 't', role: 'STUDENT' }))
    respondWith({ code: 403, message: '无访问权限', data: null })

    await expect(http.get('/student/profiles/me')).rejects.toThrow()

    expect(localStorage.getItem('auth')).not.toBeNull()
    expect(window.location.href).toBe('')
  })

  it('成功响应返回 data 而不是整个 Result', async () => {
    respondWith({ code: 200, message: 'success', data: { id: 1 } })
    await expect(http.get('/student/profiles/me')).resolves.toEqual({ id: 1 })
  })
})
