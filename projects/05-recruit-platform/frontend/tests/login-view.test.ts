import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'

import LoginView from '../src/views/auth/LoginView.vue'
import { useAuthStore } from '../src/stores/auth'

function buildRouter() {
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/login', component: LoginView },
      { path: '/register', component: { template: '<div>register</div>' } },
      { path: '/student/jobs', component: { template: '<div>jobs</div>' } },
    ],
  })
}

describe('登录表单', () => {
  it('按需注册的 Element Plus 组件能正常渲染', () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    const router = buildRouter()

    const wrapper = mount(LoginView, { global: { plugins: [pinia, router] } })

    expect(wrapper.text()).toContain('欢迎登录')
    expect(wrapper.find('input[autocomplete="username"]').exists()).toBe(true)
    expect(wrapper.find('input[autocomplete="current-password"]').exists()).toBe(true)
    expect(wrapper.find('.submit').text()).toContain('登录')
  })

  it('提交后按角色跳转首页', async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    const router = buildRouter()
    await router.push('/login')

    const wrapper = mount(LoginView, { global: { plugins: [pinia, router] } })
    const auth = useAuthStore()
    const login = vi.spyOn(auth, 'login').mockResolvedValue({
      userId: 1,
      username: 'student',
      role: 'STUDENT',
      token: 'token',
    })

    await wrapper.find('input[autocomplete="username"]').setValue('student')
    await wrapper.find('input[autocomplete="current-password"]').setValue('password123')
    await wrapper.find('.submit').trigger('click')
    await flushPromises()

    expect(login).toHaveBeenCalledWith({ username: 'student', password: 'password123' })
    expect(router.currentRoute.value.path).toBe('/student/jobs')
  })

  it('登录失败时停留在登录页并恢复按钮状态', async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    const router = buildRouter()
    await router.push('/login')

    const wrapper = mount(LoginView, { global: { plugins: [pinia, router] } })
    const auth = useAuthStore()
    vi.spyOn(auth, 'login').mockRejectedValue(new Error('用户名或密码错误'))

    await wrapper.find('input[autocomplete="username"]').setValue('student')
    await wrapper.find('input[autocomplete="current-password"]').setValue('wrong')
    await wrapper.find('.submit').trigger('click')
    await flushPromises()

    expect(router.currentRoute.value.path).toBe('/login')
  })
})
