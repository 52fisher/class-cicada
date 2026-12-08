import { createApp } from 'vue'
import { createPinia } from 'pinia'
import router from './router'
import App from './App.vue'
import { loadPinyinLib } from './shared/utils/pinyinSearch'

const splashStart = performance.now()

const app = createApp(App)
app.use(createPinia())
app.use(router)
app.mount('#app')

/** 启动页淡出：至少展示 500ms，避免一闪而过；渲染完成即移除，不拖慢进入 */
function hideSplash() {
  const el = document.getElementById('splash')
  if (!el) return
  el.classList.add('hide')
  window.setTimeout(function() { el.remove() }, 400)
}
window.setTimeout(hideSplash, Math.max(0, 500 - (performance.now() - splashStart)))

// 预加载拼音搜索库（独立 chunk，与首屏渲染并行下载；未就绪时搜索自动回退原文匹配）
loadPinyinLib().catch(function() { /* 静默：拼音搜索降级为原文匹配 */ })