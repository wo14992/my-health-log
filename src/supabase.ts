import { createClient } from '@supabase/supabase-js'

// 아래 두 값은 웹사이트에 공개되어도 되는 값입니다. (secret 키는 절대 넣지 않습니다)
const URL = 'https://izgbpasufqwffwdawarl.supabase.co'
const PUBLISHABLE_KEY = 'sb_publishable__z0W9bEi3m8JHYfDK1BAuQ_Iu57KDe1'

export const supabase = createClient(URL, PUBLISHABLE_KEY)

// 아이디를 내부용 이메일로 바꿔서 로그인합니다. (화면에는 아이디만 보입니다)
export const idToEmail = (id: string) => `${id.trim().toLowerCase()}@healthlog-app.com`

export const fmtDate = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

export const korError = (m: string) =>
  m.includes('Invalid login') ? '아이디 또는 비밀번호가 틀렸어요'
  : m.includes('already registered') ? '이미 있는 아이디예요'
  : m.includes('at least') ? '비밀번호는 6자 이상으로 해주세요'
  : m

const WD = ['일', '월', '화', '수', '목', '금', '토']
export const fmtLabel = (date: string) => {
  const d = new Date(date + 'T00:00:00')
  return `${date.slice(5, 7)}.${date.slice(8, 10)} (${WD[d.getDay()]})`
}
export const addDays = (date: string, n: number) => {
  const d = new Date(date + 'T00:00:00'); d.setDate(d.getDate() + n); return fmtDate(d)
}

// 마지막으로 본 내용을 폰에 저장해 두었다가, 서버 응답을 기다리는 동안 먼저 보여줍니다.
export const readCache = <T,>(k: string): T | undefined => {
  try { const v = localStorage.getItem('hl_' + k); return v ? (JSON.parse(v) as T) : undefined } catch { return undefined }
}
export const writeCache = (k: string, v: unknown) => { try { localStorage.setItem('hl_' + k, JSON.stringify(v)) } catch { /* 무시 */ } }
export const clearCache = () => {
  try { Object.keys(localStorage).filter(k => k.startsWith('hl_')).forEach(k => localStorage.removeItem(k)) } catch { /* 무시 */ }
}

// 운동 소모 칼로리 추정: 평균 MET × 체중(kg) × 시간(h). 정보가 부족하면 null (임의 수치를 만들지 않음)
export const estKcal = (mets: (number | null | undefined)[], min: number | null | undefined, kg: number | null | undefined) => {
  const m = mets.filter((x): x is number => typeof x === 'number')
  if (!m.length || !min || !kg) return null
  return Math.round((m.reduce((a, b) => a + b, 0) / m.length) * kg * (min / 60))
}

// 체중 변화 안내: 저장된 이전 날짜의 기록과 비교 (같은 날짜 수정은 이전 날짜 기록 기준)
export type PrevW = { w: number; date: string }
export function weightMsg(cur: number, prev: PrevW | null, date: string): string {
  if (!prev) return '첫 체중 기록을 완료했어요! 🎉'
  const gap = Math.max(1, Math.round((Date.parse(date) - Date.parse(prev.date)) / 86400000))
  const base = gap === 1 ? '어제' : `${gap}일 전`
  const t = Math.round(cur * 10) - Math.round(prev.w * 10) // 0.1kg 단위 정수로 계산해 소수점 오차 방지
  const kg = Number((Math.abs(t) / 10).toFixed(1))
  const pick = (a: string[]) => a[Number(date.slice(-2)) % a.length]
  if (t < 0) return pick([`${base}보다 ${kg}kg 가벼워졌어요!`, `${base}보다 ${kg}kg 줄었어요! 꾸준히 기록하고 있네요.`, `꾸준히 기록하고 있네요! ${base}보다 ${kg}kg 감소했어요.`])
  if (t > 0) return pick([`${base}보다 ${kg}kg 늘었어요. 변화도 기록의 일부예요!`, `오늘은 ${base}보다 조금 무거워졌네요. 꾸준히 관리해 봐요!`])
  return pick([`${gap === 1 ? '어제와' : base + '과'} 동일해요! 안정적으로 기록을 이어가고 있어요!`])
}

// 하루 총 운동 시간: 운동별 시간이 있으면 합산, 없으면 기존 '총 운동 시간'을 사용 (이전 기록 보호)
export const effMinutes = (es: { duration_sec: number | null }[], sessionMin: number | null | undefined) => {
  const t = es.filter(e => e.duration_sec && e.duration_sec > 0)
  return t.length ? Math.round(t.reduce((a, e) => a + (e.duration_sec as number), 0) / 60) : (sessionMin ?? null)
}
export const estKcalW = (es: { met: number | null; sec: number | null }[], min: number | null, kg: number | null | undefined) => {
  if (!min || !kg) return null
  const m = es.filter(e => e.met != null); if (!m.length) return null
  const w = m.filter(e => e.sec && e.sec > 0)
  const met = w.length ? w.reduce((a, e) => a + (e.met as number) * (e.sec as number), 0) / w.reduce((a, e) => a + (e.sec as number), 0)
    : m.reduce((a, e) => a + (e.met as number), 0) / m.length
  return Math.round(met * kg * (min / 60))
}

// Supabase는 한 번에 최대 1,000행만 돌려주므로, 많은 기록을 읽을 때는 나눠서 모두 가져옵니다.
export async function pageAll<T>(q: (from: number, to: number) => PromiseLike<{ data: unknown }>): Promise<T[]> {
  const out: T[] = []
  for (let i = 0; ; i += 1000) { const { data } = await q(i, i + 999); const r = (data ?? []) as T[]; out.push(...r); if (r.length < 1000) break }
  return out
}
