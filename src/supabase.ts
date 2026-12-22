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
