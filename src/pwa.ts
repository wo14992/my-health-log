import { useEffect, useState } from 'react'

type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }> }
let deferred: InstallEvent | null = null
const subs = new Set<() => void>()
const notify = () => subs.forEach(f => f())

// 앱 시작 때 한 번 실행: 설치 가능 신호를 붙잡아 두고, 서비스워커를 등록합니다.
export function initPwa() {
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferred = e as InstallEvent; notify() })
  window.addEventListener('appinstalled', () => { deferred = null; notify() })
  if ('serviceWorker' in navigator && import.meta.env.PROD) {
    window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => { /* 실패해도 앱은 그대로 동작 */ }) })
  }
}

export const isStandalone = () =>
  window.matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true

export function usePwa() {
  const [, tick] = useState(0)
  useEffect(() => { const f = () => tick(n => n + 1); subs.add(f); return () => { subs.delete(f) } }, [])
  return {
    canPrompt: deferred !== null,
    standalone: isStandalone(),
    install: async () => { if (!deferred) return; const d = deferred; await d.prompt(); await d.userChoice; deferred = null; notify() },
  }
}

// 새 버전이 배포되었는지 확인합니다. (열려 있는 앱이 옛 화면을 계속 보여주는 문제 방지)
export function useNewVersion() {
  const [ready, setReady] = useState(false)
  useEffect(() => {
    const cur = Array.from(document.scripts).map(s => s.src).find(s => /\/assets\/index-[\w-]+\.js/.test(s))
    if (!cur) return
    const name = cur.slice(cur.lastIndexOf('/assets/'))
    let last = 0
    const check = async () => {
      if (Date.now() - last < 5 * 60 * 1000) return
      last = Date.now()
      try {
        const html = await (await fetch('/', { cache: 'no-store' })).text()
        const m = html.match(/\/assets\/index-[\w-]+\.js/)
        if (m && m[0] !== name) setReady(true)
      } catch { /* 오프라인이면 무시 */ }
    }
    const vis = () => { if (document.visibilityState === 'visible') check() }
    document.addEventListener('visibilitychange', vis); check()
    return () => document.removeEventListener('visibilitychange', vis)
  }, [])
  return ready
}

// 기기·브라우저 종류 판별 (설치 안내 문구 선택용)
export function platform() {
  const ua = navigator.userAgent
  const ios = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  return {
    inApp: /KAKAOTALK|NAVER\(inapp|DaumApps|FBAN|FBAV|Instagram|Line\//i.test(ua),
    ios, android: /Android/.test(ua), firefox: /Firefox|FxiOS/.test(ua),
    samsung: /SamsungBrowser/.test(ua),
  }
}
