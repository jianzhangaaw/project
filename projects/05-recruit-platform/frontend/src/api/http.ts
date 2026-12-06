import axios from 'axios'
import { ElMessage } from 'element-plus'

import type { Result } from '@/types/api'

const http = axios.create({
  baseURL: '/api',
  timeout: 15000,
})

/**
 * 认证失效统一处理：清会话并带 redirect 回登录页。
 * 用 window.location 而不是 router，避免 http ← store ← router 的循环依赖。
 * 已经在登录页时只清会话、不再跳转。
 */
function handleUnauthorized() {
  localStorage.removeItem('auth')
  const current = window.location.pathname + window.location.search
  if (!window.location.pathname.startsWith('/login')) {
    window.location.href = `/login?redirect=${encodeURIComponent(current)}`
  }
}

http.interceptors.request.use((config) => {
  const raw = localStorage.getItem('auth')
  let token = ''
  try {
    token = raw ? JSON.parse(raw).token : ''
  } catch {
    localStorage.removeItem('auth')
  }
  if (token) {
    config.headers.Authorization = `Bearer ${token}`
  }
  return config
})

http.interceptors.response.use(
  (response) => {
    const body = response.data as Result<unknown>
    if (body && typeof body.code === 'number') {
      if (body.code === 200) {
        return body.data
      }
      if (body.code === 401) {
        handleUnauthorized()
        return Promise.reject(new Error(body.message || '登录已过期'))
      }
      ElMessage.error(body.message || '请求失败')
      return Promise.reject(new Error(body.message || '请求失败'))
    }
    return response.data
  },
  (error) => {
    const status = error.response?.status
    const bodyCode = error.response?.data?.code
    if (status === 401 || bodyCode === 401) {
      handleUnauthorized()
      return Promise.reject(error)
    }
    const message = error.response?.data?.message || error.message || '网络异常'
    ElMessage.error(message)
    return Promise.reject(error)
  },
)

export default http
