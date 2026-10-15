import { createRouter, createWebHistory, type RouteRecordRaw } from 'vue-router'
import { ensureRecurringCaughtUp } from '@/lib/recurring-runner'
import { useSessionStore } from '@/stores/session'
import { localDb } from '@/lib/offline-db'
import { syncOffline } from '@/lib/offline'

const routes: RouteRecordRaw[] = [
  {
    path: '/unlock',
    name: 'unlock',
    component: () => import('@/views/UnlockView.vue'),
    meta: { public: true },
  },
  {
    path: '/',
    component: () => import('@/components/AppShell.vue'),
    children: [
      {
        path: '',
        name: 'overview',
        component: () => import('@/views/OverviewView.vue'),
      },
      {
        path: 'ledger',
        name: 'ledger',
        component: () => import('@/views/LedgerView.vue'),
      },
      {
        path: 'stats',
        name: 'stats',
        component: () => import('@/views/StatsView.vue'),
      },
      {
        path: 'settings',
        name: 'settings',
        component: () => import('@/views/SettingsView.vue'),
      },
    ],
  },
  {
    path: '/:pathMatch(.*)*',
    redirect: { name: 'overview' },
  },
]

export const router = createRouter({
  history: createWebHistory(),
  routes,
  scrollBehavior(_to, _from, savedPosition) {
    return savedPosition ?? { top: 0 }
  },
})

/** 路由放行前检查会话，未登录时转到访问密钥页。 */
router.beforeEach(async (to) => {
  const session = useSessionStore()

  if (session.status === 'unknown') {
    await session.refresh()
  }

  if (to.meta.public) {
    // 已登录还去密钥页没有意义，直接送回账簿
    if (session.authenticated && to.name === 'unlock') return { name: 'overview' }
    return true
  }

  if (!session.authenticated) {
    return { name: 'unlock', query: to.fullPath === '/' ? {} : { next: to.fullPath } }
  }

  // 页面读取数据前完成周期补记，避免首次展示遗漏新账目。
  await ensureRecurringCaughtUp()
  if (!await localDb.meta.get('ready')) await syncOffline()

  return true
})
