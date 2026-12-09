import { createRouter, createWebHistory, type RouteRecordRaw } from 'vue-router'
import AppShell from '@/components/AppShell.vue'
import { isChunkLoadError, recoverFromChunkError } from '@/lib/chunk-recovery'
import { localDb } from '@/lib/offline-db'
import { syncOffline } from '@/lib/offline'
import { useSessionStore } from '@/stores/session'
import LedgerView from '@/views/LedgerView.vue'
import OverviewView from '@/views/OverviewView.vue'
import SettingsView from '@/views/SettingsView.vue'
import StatsView from '@/views/StatsView.vue'
import UnlockView from '@/views/UnlockView.vue'

/**
 * 4 个主导航页面与外壳静态引入：PWA 预缓存本就拉取全量资源，
 * 避免后台 Service Worker 更新清理旧缓存时，已打开页面切页触发失效分包报错。
 */
const routes: RouteRecordRaw[] = [
  {
    path: '/unlock',
    name: 'unlock',
    component: UnlockView,
    meta: { public: true },
  },
  {
    path: '/',
    component: AppShell,
    children: [
      {
        path: '',
        name: 'overview',
        component: OverviewView,
      },
      {
        path: 'ledger',
        name: 'ledger',
        component: LedgerView,
      },
      {
        path: 'stats',
        name: 'stats',
        component: StatsView,
      },
      {
        path: 'settings',
        name: 'settings',
        component: SettingsView,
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

  if (!await localDb.meta.get('ready')) {
    // 设置页展示运行状态与退出入口，不应被首次离线同步阻塞。
    if (to.name === 'settings') void syncOffline()
    else await syncOffline()
  }

  return true
})

router.onError((error, to) => {
  if (isChunkLoadError(error)) {
    recoverFromChunkError(to.fullPath)
  }
})
