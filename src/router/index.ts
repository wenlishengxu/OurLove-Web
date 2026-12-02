import { createRouter, createWebHashHistory } from 'vue-router'
import { useAuthStore } from '@/stores/auth'
import LoginView from '@/views/LoginView.vue'
const router = createRouter({
  history: createWebHashHistory(import.meta.env.BASE_URL),
  scrollBehavior(_to, _from, position) {
    return position || { top: 0 }
  },
  routes: [
    { path: '/login', name: 'login', component: LoginView },
    {
      path: '/',
      component: () => import('@/layouts/SpaceLayout.vue'),
      meta: { requiresAuth: true },
      children: [
        { path: '', name: 'home', component: () => import('@/views/HomeView.vue') },
        { path: 'photos', name: 'photos', component: () => import('@/views/AlbumView.vue') },
        { path: 'diaries', name: 'diaries', component: () => import('@/views/DiaryView.vue') },
        { path: 'garden', name: 'garden', component: () => import('@/views/GardenView.vue') },
        {
          path: 'diaries/new',
          name: 'diary-new',
          component: () => import('@/views/DiaryEditView.vue'),
        },
        {
          path: 'diaries/:id/edit',
          name: 'diary-edit',
          component: () => import('@/views/DiaryEditView.vue'),
        },
        {
          path: 'diaries/:id',
          name: 'diary',
          component: () => import('@/views/DiaryDetailView.vue'),
        },
        { path: 'anniversaries', component: () => import('@/views/CollectionView.vue') },
        { path: 'travels', component: () => import('@/views/CollectionView.vue') },
        { path: 'wishes', component: () => import('@/views/CollectionView.vue') },
        { path: 'timeline', component: () => import('@/views/TimelineView.vue') },
        { path: 'messages', component: () => import('@/views/MessageView.vue') },
        { path: 'settings', component: () => import('@/views/SettingsView.vue') },
      ],
    },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
})
router.beforeEach(async (to) => {
  const auth = useAuthStore()
  let allowed = false
  try {
    allowed = await auth.checkAuth()
  } catch {
    auth.authError = '暂时无法验证访问权限，请检查网络后重试。'
  }
  if (to.meta.requiresAuth && !allowed) return { name: 'login', query: { next: to.fullPath } }
  if (to.name === 'login' && allowed) return '/'
})
export default router
