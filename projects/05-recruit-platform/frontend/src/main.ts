import { createApp } from 'vue'
import * as ElementPlusIconsVue from '@element-plus/icons-vue'
import { createPinia } from 'pinia'

import App from './App.vue'
import router from './router'
import './style.css'
// 组件按需注册（见 vite.config.ts 的 ElementPlusResolver），这里只保留一次全局样式。
// 全量 app.use(ElementPlus) 会把整库打进首屏包（约 1.2 MB → 按需后明显下降）。
import 'element-plus/dist/index.css'

const app = createApp(App)

// 图标数量多、按名使用，保留全局注册；组件库本身改为按需。
for (const [key, component] of Object.entries(ElementPlusIconsVue)) {
  app.component(key, component)
}

app.use(createPinia())
app.use(router)
app.mount('#app')
