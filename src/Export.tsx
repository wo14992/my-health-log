import { useState } from 'react'
import { supabase, fmtDate, addDays, pageAll } from './supabase'
import type { Profile } from './types'

type Day = { day: string; weight: number | null; diet_n: number | null; diet_kcal: number | null; workout_n: number | null; workout_min: number | null; workout_kcal: number | null; workout_status: string | null }
type MealR = { date: string; meal_type: string; skipped: boolean; meal_items: { name: string; servings: number; kcal_per_serving: number; carb_g: number | null; protein_g: number | null; fat_g: number | null }[] }
type SesR = { date: string; duration_min: number | null; workout_entries: { name: string; duration_sec: number | null; distance_m: number | null; exercises: { category: string; met: number | null } | null; workout_sets: { set_no: number; weight_kg: number | null; reps: number | null }[] }[] }
export const MEAL_KO: Record<string, string> = { breakfast: '아침', lunch: '점심', dinner: '저녁', snack: '간식' }
const OPTS: [string, string][] = [['workout', '운동 기록'], ['diet', '식단 기록'], ['comp', '체성분 기록'], ['weight', '몸무게 기록'], ['monthly', '월간 통계'], ['wstats', '운동 통계'], ['dstats', '식단 통계']]
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string))
export const r1 = (v: number) => Math.round(v * 10) / 10

export async function collect(me: Profile, from: string, to: string) {
  const [w, c, meals, ses, daily, prof, nts] = await Promise.all([
    supabase.from('body_weights').select('date,weight_kg').eq('user_id', me.id).gte('date', from).lte('date', to).order('date'),
    supabase.from('body_compositions').select('date,body_fat_pct,muscle_kg').eq('user_id', me.id).gte('date', from).lte('date', to).order('date'),
    pageAll<MealR>((a, b) => supabase.from('meals').select('date,meal_type,skipped,meal_items(name,servings,kcal_per_serving,carb_g,protein_g,fat_g)').eq('user_id', me.id).gte('date', from).lte('date', to).order('date').order('id').range(a, b)),
    pageAll<SesR>((a, b) => supabase.from('workout_sessions').select('date,duration_min,workout_entries(name,duration_sec,distance_m,exercises(category,met),workout_sets(set_no,weight_kg,reps))').eq('user_id', me.id).gte('date', from).lte('date', to).order('date').order('id').range(a, b)),
    supabase.rpc('family_month', { target: me.id, d_from: from, d_to: to }),
    supabase.from('profiles').select('joined_at').eq('id', me.id).maybeSingle(),
    supabase.from('daily_notes').select('date,note').eq('user_id', me.id).gte('date', from).lte('date', to).order('date'),
  ])
  const notes = (nts.data ?? []) as { date: string; note: string }[]
  const todayStr = fmtDate(new Date())
  const days = ((daily.data ?? []) as Day[])
  const weights = (w.data ?? []) as { date: string; weight_kg: number }[]
  const comps = (c.data ?? []) as { date: string; body_fat_pct: number | null; muscle_kg: number | null }[]
  const dmap = new Map(days.map(d => [d.day, d]))

  // 통계 계산: 기록이 없는 날은 0으로 넣지 않고 '기록한 날'만 사용
  const dietDays = days.filter(d => d.diet_n && d.diet_kcal != null)
  const wDays = days.filter(d => d.workout_n || d.workout_status === 'done')
  const freq = new Map<string, { n: number; min: number }>()
  for (const s of ses) for (const e of s.workout_entries) { const f = freq.get(e.name) ?? { n: 0, min: 0 }; f.n++; f.min += (e.duration_sec ?? 0) / 60; freq.set(e.name, f) }
  const months = new Map<string, { workoutDays: number; workoutMin: number; dietDays: number; kcal: number; weights: number[] }>()
  const mo = (d: string) => { const k = d.slice(0, 7); if (!months.has(k)) months.set(k, { workoutDays: 0, workoutMin: 0, dietDays: 0, kcal: 0, weights: [] }); return months.get(k)! }
  for (const d of days) {
    if (d.workout_n || d.workout_status === 'done') { const m = mo(d.day); m.workoutDays++; m.workoutMin += d.workout_min ?? 0 }
    if (d.diet_n && d.diet_kcal != null) { const m = mo(d.day); m.dietDays++; m.kcal += Number(d.diet_kcal) }
    if (d.weight != null) mo(d.day).weights.push(Number(d.weight))
  }
  const skippedDates = new Set(meals.filter(m => m.skipped).map(m => m.date))
  const noDiet: string[] = [], noWeight: string[] = [], noWorkout: string[] = []; let rest = 0
  for (const d of days) {
    if (d.day > todayStr) continue // 아직 오지 않은 날은 ‘누락’으로 세지 않음
    if (!d.diet_n && !skippedDates.has(d.day)) noDiet.push(d.day)
    if (d.weight == null) noWeight.push(d.day)
    if (d.workout_status === 'rest') rest++; else if (!d.workout_n && d.workout_status !== 'done') noWorkout.push(d.day)
  }
  const ws = weights.map(x => Number(x.weight_kg))
  const summary = {
    weight: ws.length ? { count: ws.length, first: ws[0], last: ws[ws.length - 1], change: r1(ws[ws.length - 1] - ws[0]), min: Math.min(...ws), max: Math.max(...ws) } : null,
    diet: { recordedDays: dietDays.length, avgKcalOnRecordedDays: dietDays.length ? Math.round(dietDays.reduce((a, d) => a + Number(d.diet_kcal), 0) / dietDays.length) : null, skippedMeals: meals.filter(m => m.skipped).length },
    workout: { workoutDays: wDays.length, restDays: rest, totalMinutes: days.reduce((a, d) => a + (d.workout_min ?? 0), 0), estimatedKcalTotal: days.reduce((a, d) => a + Number(d.workout_kcal ?? 0), 0) },
    byExercise: [...freq.entries()].map(([name, f]) => ({ name, count: f.n, totalMinutes: Math.round(f.min) })).sort((a, b) => b.count - a.count),
    byMonth: [...months.entries()].sort().map(([month, m]) => ({ month, workoutDays: m.workoutDays, workoutMinutes: m.workoutMin, dietDays: m.dietDays, avgKcal: m.dietDays ? Math.round(m.kcal / m.dietDays) : null, avgWeight: m.weights.length ? r1(m.weights.reduce((a, b) => a + b, 0) / m.weights.length) : null })),
    missing: { dietNotRecordedDays: noDiet.length, weightNotRecordedDays: noWeight.length, workoutNotRecordedDays: noWorkout.length },
  }
  return { user: me.nickname, joinedAt: (prof.data?.joined_at as string | undefined) ?? null, from, to, weights, comps, meals, ses, days, dmap, summary, noDiet, noWeight, noWorkout, notes }
}
export type Data = Awaited<ReturnType<typeof collect>>

export const NOTES = ['‘입력’은 사용자가 직접 기록한 값, ‘추정’은 계산한 값이에요. 소모 칼로리는 MET × 체중 × 시간으로 계산한 추정치이며 정확한 측정값이 아니에요.',
  '기록이 없는 날은 0으로 계산하지 않고 제외했어요. 평균은 ‘기록한 날’ 기준이에요.', '이 파일에는 개인 건강정보가 들어 있어요. 외부 AI에 올릴 때 주의하고 안전하게 보관하세요.']

export function toCsv(d: Data, sel: Record<string, boolean>) {
  const rows: unknown[][] = [['날짜', '구분', '분류', '이름', '수량', '무게(kg)', '횟수', '시간(분)', '거리(km)', '값', '단위', '입력/추정']]
  if (sel.weight) d.weights.forEach(x => rows.push([x.date, '몸무게', '', '', '', '', '', '', '', x.weight_kg, 'kg', '입력']))
  if (sel.comp) d.comps.forEach(x => { if (x.body_fat_pct != null) rows.push([x.date, '체성분', '체지방률', '', '', '', '', '', '', x.body_fat_pct, '%', '입력']); if (x.muscle_kg != null) rows.push([x.date, '체성분', '근육량', '', '', '', '', '', '', x.muscle_kg, 'kg', '입력']) })
  if (sel.diet) d.meals.forEach(m => {
    if (m.skipped && !m.meal_items.length) rows.push([m.date, '식단', MEAL_KO[m.meal_type], '(안 먹음)', '', '', '', '', '', '', '', '입력'])
    m.meal_items.forEach(i => rows.push([m.date, '식단', MEAL_KO[m.meal_type], i.name, i.servings, '', '', '', '', Math.round(i.kcal_per_serving * i.servings), 'kcal', '입력값(등록 칼로리×섭취량)']))
  })
  if (sel.workout) d.ses.forEach(s => s.workout_entries.forEach(e => {
    rows.push([s.date, '운동', e.exercises?.category ?? '', e.name, '', '', '', e.duration_sec ? r1(e.duration_sec / 60) : '', e.distance_m ? e.distance_m / 1000 : '', '', '', '입력'])
    e.workout_sets.sort((a, b) => a.set_no - b.set_no).forEach(t => rows.push([s.date, '운동', e.exercises?.category ?? '', e.name, t.set_no, t.weight_kg ?? '', t.reps ?? '', '', '', '', '', '입력']))
  }))
  if (sel.memo !== false) d.notes.forEach(n => rows.push([n.date, '메모', '', '', '', '', '', '', '', n.note, '', '입력']))
  if (sel.dstats) { d.days.forEach(x => { if (x.diet_n && x.diet_kcal != null) rows.push([x.day, '일별 섭취 칼로리', '', '', '', '', '', '', '', Math.round(Number(x.diet_kcal)), 'kcal', '입력 합산']) }); const k = d.summary.diet; rows.push(['', '식단통계', '기록한 날', '', '', '', '', '', '', k.recordedDays, '일', '']); rows.push(['', '식단통계', '일 평균 섭취(기록한 날 기준)', '', '', '', '', '', '', k.avgKcalOnRecordedDays ?? '', 'kcal', '계산']) }
  if (sel.wstats) { d.days.forEach(x => { if (x.workout_min) rows.push([x.day, '일별 운동', '운동시간', '', '', '', '', x.workout_min, '', '', '분', '입력 합산']); if (x.workout_kcal != null) rows.push([x.day, '일별 운동', '소모 칼로리', '', '', '', '', '', '', x.workout_kcal, 'kcal', '추정']) }); d.summary.byExercise.forEach(e => rows.push(['', '운동통계', '종목별', e.name, e.count, '', '', e.totalMinutes, '', '', '', '계산'])) }
  if (sel.monthly) d.summary.byMonth.forEach(m => rows.push([m.month, '월간통계', '', '', '', '', '', m.workoutMinutes, '', `운동 ${m.workoutDays}일 / 식단 ${m.dietDays}일 / 평균 ${m.avgKcal ?? '-'}kcal / 평균체중 ${m.avgWeight ?? '-'}kg`, '', '계산']))
  const q = (v: unknown) => { const s = String(v ?? ''); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s }
  return '\uFEFF' + rows.map(r => r.map(q).join(',')).join('\r\n')
}

export function toJson(d: Data, sel: Record<string, boolean>) {
  return JSON.stringify({
    meta: { app: 'MY HEALTH LOG', schema: 2, timezone: '한국 시간(기록한 기기의 날짜 기준)', exportedAt: new Date().toISOString(), user: d.user, joinedAt: d.joinedAt, period: { from: d.from, to: d.to }, notes: NOTES },
    ...(sel.weight && { weights: d.weights }), ...(sel.comp && { bodyComposition: d.comps }),
    ...(sel.diet && { meals: d.meals.map(m => ({ date: m.date, meal: m.meal_type, skipped: m.skipped, items: m.meal_items.map(i => ({ ...i, kcal: Math.round(i.kcal_per_serving * i.servings) })) })) }),
    ...(sel.workout && { workouts: d.ses.map(s => ({ date: s.date, sessionMinutes: s.duration_min, entries: s.workout_entries.map(e => ({ name: e.name, category: e.exercises?.category ?? null, minutes: e.duration_sec ? r1(e.duration_sec / 60) : null, distanceKm: e.distance_m ? e.distance_m / 1000 : null, sets: e.workout_sets })) })) }),
    ...(sel.memo !== false && { dailyNotes: d.notes }),
    ...(sel.monthly && { monthly: d.summary.byMonth }), ...(sel.wstats && { workoutStats: { ...d.summary.workout, byExercise: d.summary.byExercise, dailyEstimates: d.days.filter(x => x.workout_kcal != null).map(x => ({ date: x.day, minutes: x.workout_min, kcalEstimated: x.workout_kcal })) } }),
    ...(sel.dstats && { dietStats: { ...d.summary.diet, dailyKcal: d.days.filter(x => x.diet_n && x.diet_kcal != null).map(x => ({ date: x.day, kcal: Math.round(Number(x.diet_kcal)) })) } }),
    missingDays: { dietNotRecorded: d.noDiet, weightNotRecorded: d.noWeight, workoutNotRecorded: d.noWorkout },
  }, null, 2)
}

export function toPdfHtml(d: Data, sel: Record<string, boolean>) {
  const S = d.summary
  const tbl = (head: string[], rows: unknown[][]) => `<table><tr>${head.map(h => `<th>${esc(h)}</th>`).join('')}</tr>${rows.map(r => `<tr>${r.map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</table>`
  const h: string[] = []
  h.push(`<h1>건강 기록 보고서</h1><p class="note">MY HEALTH LOG · 생성일 ${esc(new Date().toLocaleString('ko-KR'))}</p>`)
  h.push(`<h2>1. 기본 정보</h2>${tbl(['항목', '내용'], [['닉네임', d.user], ['관리 시작일(가입일)', d.joinedAt ? d.joinedAt.slice(0, 10) : '-'], ['분석 기간', `${d.from} ~ ${d.to}`]])}`)
  if (sel.workout || sel.wstats) h.push(`<h2>2. 운동 요약</h2><p>운동 기록 ${S.workout.workoutDays}일 · 쉬는 날 ${S.workout.restDays}일 · 총 운동 시간 ${S.workout.totalMinutes}분 · 소모 칼로리 합계 약 ${S.workout.estimatedKcalTotal} kcal <b>(추정)</b></p>${S.byExercise.length ? tbl(['운동', '횟수', '총 시간(분)'], S.byExercise.map(e => [e.name, e.count, e.totalMinutes || '-'])) : '<p class="note">이 기간의 운동 기록이 없어요.</p>'}`)
  if (sel.workout) h.push(`<h3>운동 상세</h3>${d.ses.length ? tbl(['날짜', '운동', '기록'], d.ses.flatMap(s => s.workout_entries.map(e => [s.date, e.name, e.workout_sets.length ? e.workout_sets.sort((a, b) => a.set_no - b.set_no).map(t => (t.weight_kg != null ? `${t.weight_kg}kg×${t.reps ?? '-'}` : `${t.reps}회`)).join(', ') : `${e.duration_sec ? r1(e.duration_sec / 60) + '분' : '-'}${e.distance_m ? ' · ' + e.distance_m / 1000 + 'km' : ''}`]))) : '<p class="note">기록 없음</p>'}`)
  if (sel.diet || sel.dstats) h.push(`<h2>3. 식단 요약</h2><p>식단 기록 ${S.diet.recordedDays}일 · 기록한 날 평균 ${S.diet.avgKcalOnRecordedDays ?? '-'} kcal · 안 먹음 ${S.diet.skippedMeals}끼</p>`)
  if (sel.diet) h.push(`<h3>식단 상세</h3>${d.meals.length ? tbl(['날짜', '끼니', '음식', 'kcal'], d.meals.flatMap(m => m.skipped && !m.meal_items.length ? [[m.date, MEAL_KO[m.meal_type], '(안 먹음)', '-']] : m.meal_items.map(i => [m.date, MEAL_KO[m.meal_type], `${i.name} ×${i.servings}`, Math.round(i.kcal_per_serving * i.servings)]))) : '<p class="note">기록 없음</p>'}`)
  if (sel.weight) h.push(`<h2>4. 몸무게 변화</h2>${S.weight ? `<p>첫 기록 ${S.weight.first}kg → 마지막 ${S.weight.last}kg (변화 ${S.weight.change > 0 ? '+' : ''}${S.weight.change}kg) · 최저 ${S.weight.min}kg · 최고 ${S.weight.max}kg · ${S.weight.count}회 기록</p>${tbl(['날짜', '몸무게(kg)'], d.weights.map(x => [x.date, x.weight_kg]))}` : '<p class="note">기록 없음</p>'}`)
  if (sel.comp) h.push(`<h2>5. 체성분 변화</h2>${d.comps.length ? tbl(['날짜', '체지방률(%)', '근육량(kg)'], d.comps.map(x => [x.date, x.body_fat_pct ?? '-', x.muscle_kg ?? '-'])) : '<p class="note">기록 없음</p>'}`)
  if (sel.monthly) h.push(`<h2>6. 월간 패턴</h2>${tbl(['월', '운동한 날', '운동 시간(분)', '식단 기록일', '평균 섭취(kcal)', '평균 체중(kg)'], S.byMonth.map(m => [m.month, m.workoutDays, m.workoutMinutes, m.dietDays, m.avgKcal ?? '-', m.avgWeight ?? '-']))}`)
  if (sel.dstats) h.push(`<h2>7. 일별 섭취 칼로리</h2>${tbl(['날짜', '섭취(kcal)'], d.days.filter(x => x.diet_n && x.diet_kcal != null).map(x => [x.day, Math.round(Number(x.diet_kcal))]))}`)
  if (sel.wstats) h.push(`<h2>8. 운동 소모 칼로리 (추정)</h2>${tbl(['날짜', '운동 시간(분)', '소모(kcal) 추정'], d.days.filter(x => x.workout_kcal != null).map(x => [x.day, x.workout_min ?? '-', x.workout_kcal]))}`)
  h.push(`<h2>9. 기록 누락·참고</h2><p>식단 미기록 ${S.missing.dietNotRecordedDays}일 · 몸무게 미기록 ${S.missing.weightNotRecordedDays}일 · 운동 미기록 ${S.missing.workoutNotRecordedDays}일 (쉬는 날 ${S.workout.restDays}일은 제외)</p><ul>${NOTES.map(n => `<li>${esc(n)}</li>`).join('')}</ul>`)
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>MY HEALTH LOG 보고서</title><style>body{font-family:'Malgun Gothic','Apple SD Gothic Neo',sans-serif;font-size:12px;color:#1E2A4A;margin:24px}h1{font-size:22px}h2{font-size:15px;margin:20px 0 6px;border-bottom:2px solid #1E2A4A;padding-bottom:3px}h3{font-size:13px}table{border-collapse:collapse;width:100%;margin:6px 0}th,td{border:1px solid #ccd;padding:4px 6px;text-align:left}th{background:#eef1f7}.note{color:#667}@media print{h2{page-break-after:avoid}tr{page-break-inside:avoid}}</style></head><body>${h.join('')}</body></html>`
}

const download = (name: string, text: string, type: string) => {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click()
}

export default function Export({ me }: { me: Profile }) {
  const today = fmtDate(new Date())
  const [from, setFrom] = useState(addDays(today, -29)); const [to, setTo] = useState(today)
  const [sel, setSel] = useState<Record<string, boolean>>(Object.fromEntries(OPTS.map(([k]) => [k, true])))
  const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false)

  async function go(kind: 'pdf' | 'csv' | 'json') {
    setMsg('')
    if (!from || !to || from > to) { setMsg('기간을 다시 확인해 주세요'); return }
    if ((Date.parse(to) - Date.parse(from)) / 86400000 > 400) { setMsg('한 번에 최대 400일까지 내보낼 수 있어요'); return }
    if (!OPTS.some(([k]) => sel[k])) { setMsg('내보낼 항목을 하나 이상 선택해 주세요'); return }
    const win = kind === 'pdf' ? window.open('', '_blank') : null
    setBusy(true)
    try {
      const d = await collect(me, from, to); const tag = `${me.nickname}_${from}_${to}`
      if (kind === 'csv') download(`my-health-log_${tag}.csv`, toCsv(d, sel), 'text/csv;charset=utf-8')
      else if (kind === 'json') download(`my-health-log_${tag}.json`, toJson(d, sel), 'application/json')
      else if (win) { win.document.write(toPdfHtml(d, sel)); win.document.close(); win.focus(); setTimeout(() => win.print(), 500); setMsg('인쇄 창에서 ‘PDF로 저장’을 선택하세요.') }
      else setMsg('팝업이 차단되었어요. 팝업을 허용한 뒤 다시 눌러 주세요.')
      if (kind !== 'pdf') setMsg('내려받았어요. 개인 건강정보가 들어 있으니 안전하게 보관하세요.')
    } catch (e) { win?.close(); setMsg('내보내지 못했어요: ' + (e as Error).message) }
    setBusy(false)
  }
  return (
    <div className="card plain">
      <h2>개별 형식 내보내기 (PDF·CSV·JSON)</h2>
      <div className="note">내 기록만 내보내요. 파일을 GPT·Gemini 등에 올려 개인 트레이너처럼 분석받을 수 있어요.</div>
      <div className="row"><label className="lab" style={{ flex: 1 }}>시작일<input className="inp" type="date" value={from} max={to} onChange={e => setFrom(e.target.value)} /></label>
        <label className="lab" style={{ flex: 1 }}>종료일<input className="inp" type="date" value={to} max={today} onChange={e => setTo(e.target.value)} /></label></div>
      <div className="grid2">{OPTS.map(([k, n]) => <label className="toggle" key={k}><span>{n}</span><input type="checkbox" checked={sel[k]} onChange={e => setSel({ ...sel, [k]: e.target.checked })} /></label>)}</div>
      <div className="grid3"><button className="btn dark" disabled={busy} onClick={() => go('pdf')}>PDF</button><button className="btn dark" disabled={busy} onClick={() => go('csv')}>CSV</button><button className="btn dark" disabled={busy} onClick={() => go('json')}>JSON</button></div>
      <div className="note">⚠ 파일에는 개인 건강정보가 들어 있어요. 입력한 값과 추정값은 구분해 표시하고, 기록이 없는 항목은 채우지 않아요.</div>
      <div className="msg" style={{ color: '#2457C5' }}>{msg}</div>
    </div>
  )
}
