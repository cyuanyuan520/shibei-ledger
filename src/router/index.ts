import { createRouter, createWebHistory, type RouteRecordRaw } from 'vue-router'
import { ensureRecurringCaughtUp } from '@/lib/recurring-runner'
import { useSessionStore } from '@/stores/session'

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

/**
 * 唯一的门禁。
 * 首次进入时先问一次会话状态（Cookie 是否还有效），
 * 有效就直接进账簿 —— 这就是用户要的「之后记住访问状态，无需反复输入」。
 */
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

  // 会话确认有效、即将放行到数据页之前 —— 这是「第一份数据被读取之前」
  // 唯一可靠的时机。周期补生成必须在这里完成，否则页面会先显示
  // 一批不含新账的数字，再自己跳一下。
  await ensureRecurringCaughtUp()

  return true
})
