
import {
  createRouter,
  createWebHashHistory,
} from 'vue-router'

import { useAuthStore } from '@/stores/auth'

import LoginView from '@/views/LoginView.vue'
import HomeView from '@/views/HomeView.vue'

const router = createRouter({
  history: createWebHashHistory(import.meta.env.BASE_URL),

  routes: [
    {
      path: '/login',
      name: 'login',
      component: LoginView,
    },
    {
      path: '/',
      name: 'home',
      component: HomeView,
      meta: {
        requiresAuth: true,
      },
    },
    {
      path: '/:pathMatch(.*)*',
      redirect: '/',
    },
  ],
})

// 全局路由守卫
router.beforeEach(async (to) => {
  const auth = useAuthStore()

  let allowed = false

  try {
    allowed = await auth.checkAuth()
  } catch (error) {
    console.error('身份验证失败：', error)
  }

  // 未授权用户禁止进入私人页面
  if (to.meta.requiresAuth && !allowed) {
    return { name: 'login' }
  }

  // 已授权用户不需要再次登录
  if (to.name === 'login' && allowed) {
    return { name: 'home' }
  }

  return true
})

export default router
