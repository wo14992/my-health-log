import { useCallback, useEffect, useState } from 'react'
import { supabase, fmtDate, addDays, fmtLabel, pageAll } from './supabase'
import { MEAL_KO } from './Export'
import { TopBar } from './ui'
import type { Meal, Profile } from './types'

type Day = { day: string; weight: number | null; diet_n: number | null; diet_kcal: number | null; workout_n: number | null; workout_min: number | null; workout_kcal: number | null; workout_status: string | null }
type Flags = { weight: boolean; body_comp: boolean; diet_detail: boolean; diet_stats: boolean; workout_detail: boolean; workout_stats: boolean; daily_notes: boolean }
const ALL: Flags = { weight: true, body_comp: true, diet_detail: true, diet_stats: true, workout_detail: true, workout_stats: true, daily_notes: true }
const NONE: Flags = { weight: false, body_comp: false, diet_detail: false, diet_stats: false, workout_detail: false, workout_stats: false, daily_notes: false }
const LOCK = '🔒 ! 이 기록은 저만 알고 있을래요!'
const f1 = (v: number) => Number(v.toFixed(1)).toLocaleString()

type Edit = (kind: 'weight' | 'memo' | 'meal' | 'workout', date: string, meal?: Meal) => void

export default function Stats({ me, back, selDate, setSelDate, onEdit }: { me: Profile; back: () => void; selDate: string; setSelDate: (d: string) => void; onEdit: Edit }) {
  const [members, setMembers] = useState<Profile[]>([me])
  const [target, setTarget] = useState(me.id)
  const [flags, setFlags] = useState<Flags>(ALL)
  const [tab, setTab] = useState<'cal' | 'graph'>('cal')
  const self = target === me.id

  useEffect(() => {
    supabase.from('profiles').select('id,nickname').order('nickname').then(({ data }) => {
      const o = ((data ?? []) as Profile[]).filter(p => p.id !== me.id); setMembers([me, ...o])
    })
  }, [me])
  useEffect(() => {
    if (self) { setFlags(ALL); return }
    setFlags(NONE)
    supabase.from('sharing_settings').select('*').eq('user_id', target).maybeSingle().then(({ data }) => { if (data) setFlags(data as Flags) })
  }, [target, self])

  return (
    <>
      <TopBar title="통계" onBack={back} />
      {members.length > 1 && (
        <div className="chips flat" style={{ padding: 0 }}>
          {members.map(m => <button key={m.id} className={'chip ' + (target === m.id ? 'on' : '')} onClick={() => setTarget(m.id)}>{m.id === me.id ? '나' : m.nickname}</button>)}
        </div>
      )}
      <div className="seg"><button className={tab === 'cal' ? 'on' : ''} onClick={() => setTab('cal')}>달력</button><button className={tab === 'graph' ? 'on' : ''} onClick={() => setTab('graph')}>그래프</button></div>
      {tab === 'cal' ? <CalendarView target={target} flags={flags} self={self} sel={selDate} setSel={setSelDate} onEdit={onEdit} /> : <GraphView target={target} flags={flags} />}
    </>
  )
}

const visW = (f: Flags) => f.weight
const visD = (f: Flags) => f.diet_detail || f.diet_stats
const visK = (f: Flags) => f.workout_detail || f.workout_stats

function CalendarView({ target, flags, self, sel, setSel, onEdit }: { target: string; flags: Flags; self: boolean; sel: string; setSel: (d: string) => void; onEdit: Edit }) {
  const t = new Date()
  const [ym, setYm] = useState({ y: Number(sel.slice(0, 4)), m: Number(sel.slice(5, 7)) - 1 })
  const [days, setDays] = useState<Record<string, Day>>({})
  const first = new Date(ym.y, ym.m, 1), last = new Date(ym.y, ym.m + 1, 0)

  useEffect(() => {
    supabase.rpc('family_month', { target, d_from: fmtDate(first), d_to: fmtDate(last) }).then(({ data }) => {
      const m: Record<string, Day> = {}; for (const d of (data ?? []) as Day[]) m[d.day] = d; setDays(m)
    })
  }, [target, ym]) // eslint-disable-line react-hooks/exhaustive-deps

  const move = (n: number) => { const d = new Date(ym.y, ym.m + n, 1); setYm({ y: d.getFullYear(), m: d.getMonth() }) }
  const today = fmtDate(t)
  const cells: (string | null)[] = [...Array(first.getDay()).fill(null)]
  for (let i = 1; i <= last.getDate(); i++) cells.push(fmtDate(new Date(ym.y, ym.m, i)))

  return (
    <>
      <div className="row">
        <button className="btn sm" aria-label="이전 달" onClick={() => move(-1)}>‹</button>
        <h2>{ym.y}년 {ym.m + 1}월</h2>
        <button className="btn sm" aria-label="다음 달" onClick={() => move(1)}>›</button>
      </div>
      <div className="panel" style={{ padding: 6 }}>
        <div className="cal">
          {'일월화수목금토'.split('').map(w => <div className="wd" key={w}>{w}</div>)}
          {cells.map((d, i) => {
            if (!d) return <div className="dblank" key={'b' + i} />
            const x = days[d]
            const ic = x ? `${x.workout_n && x.workout_n > 0 || x.workout_status === 'done' ? '🏋️' : x.workout_status === 'rest' ? '😴' : ''}${x.diet_n && x.diet_n > 0 ? '🍽' : ''}` : ''
            const has = !!ic || (x?.weight != null)
            return (
              <button key={d} className={`dcell ${sel === d ? 'sel' : ''} ${d === today ? 'today' : ''} ${has ? 'has' : ''}`} onClick={() => setSel(d)} aria-label={fmtLabel(d)}>
                <span className="dn">{Number(d.slice(8))}</span>
                <span className="ic">{ic}</span>
                <span className="dw">{x?.weight != null ? f1(x.weight) : ''}</span>
                <span className="dk">{x?.diet_kcal != null && x.diet_n ? Math.round(x.diet_kcal) : ''}</span>
              </button>
            )
          })}
        </div>
      </div>
      <div className="cap" style={{ padding: '0 4px' }}>🏋️ 운동 · 😴 쉬는 날 · 🍽 식단 · 아래 숫자는 몸무게(kg)와 섭취 칼로리(kcal)예요. 기록이 없는 날은 비워 두었어요.</div>
      {!self && (!visW(flags) || !visD(flags) || !visK(flags)) && (
        <div className="panel">
          {!visW(flags) && <div className="kv"><span className="k">몸무게</span><span className="v">{LOCK}</span></div>}
          {!visD(flags) && <div className="kv"><span className="k">식단</span><span className="v">{LOCK}</span></div>}
          {!visK(flags) && <div className="kv"><span className="k">운동</span><span className="v">{LOCK}</span></div>}
        </div>
      )}
      <DayDetail key={target + sel} target={target} date={sel} day={days[sel]} flags={flags} self={self} onEdit={onEdit} />
    </>
  )
}

type MealD = { meal_type: string; skipped: boolean; meal_items: { name: string; servings: number; kcal_per_serving: number }[] }
type SesD = { workout_entries: { name: string }[] }

function DayDetail({ target, date, day, flags, self, onEdit }: { target: string; date: string; day?: Day; flags: Flags; self: boolean; onEdit: Edit }) {
  const [meals, setMeals] = useState<MealD[]>([]); const [ses, setSes] = useState<SesD | null>(null); const [note, setNote] = useState<string | null>(null)
  useEffect(() => {
    (async () => {
      const [m, s, n] = await Promise.all([
        supabase.from('meals').select('meal_type,skipped,meal_items(name,servings,kcal_per_serving)').eq('user_id', target).eq('date', date),
        supabase.from('workout_sessions').select('workout_entries(name)').eq('user_id', target).eq('date', date).limit(1).maybeSingle(),
        supabase.from('daily_notes').select('note').eq('user_id', target).eq('date', date).maybeSingle(),
      ])
      setMeals((m.data ?? []) as MealD[]); setSes((s.data ?? null) as SesD | null); setNote((n.data?.note as string | undefined) ?? null)
    })()
  }, [target, date])
  const order = ['breakfast', 'lunch', 'dinner', 'snack'] as const
  const dd = flags.diet_detail, wd = flags.workout_detail

  return (
    <div className="panel">
      <div className="phead"><h2>{fmtLabel(date)}</h2>{self && <span className="cap">기록·수정할 수 있어요</span>}</div>
      <div className="kv"><span className="k">몸무게</span><span className="v">{visW(flags) ? (day?.weight != null ? f1(day.weight) + ' kg' : '기록 없음') : LOCK}</span>{self && <button className={'editbtn' + ((day?.weight != null) ? '' : ' primary')} onClick={() => onEdit('weight', date)}>{(day?.weight != null) ? '수정' : '기록'}</button>}</div>
      {self ? order.map(k => {
        const m = meals.find(x => x.meal_type === k); const names = m?.meal_items.map(i => i.name).join(', ')
        const kcal = m ? Math.round(m.meal_items.reduce((a, i) => a + i.kcal_per_serving * i.servings, 0)) : 0
        return <div className="kv" key={k}><span className="k">{MEAL_KO[k]}</span><span className="v">{m?.meal_items.length ? `${names} · ${kcal}kcal` : m?.skipped ? '안 먹었어요' : '기록 없음'}</span><button className={'editbtn' + ((m?.meal_items.length || m?.skipped) ? '' : ' primary')} onClick={() => onEdit('meal', date, k as Meal)}>{(m?.meal_items.length || m?.skipped) ? '수정' : '기록'}</button></div>
      }) : <div className="kv"><span className="k">식단</span><span className="v">
        {dd ? (meals.some(m => m.meal_items.length || m.skipped) ? order.map(k => meals.find(m => m.meal_type === k)).filter(Boolean).map(m => (
          <div key={m!.meal_type}>{MEAL_KO[m!.meal_type]}: {m!.meal_items.length ? m!.meal_items.map(i => i.name).join(', ') + ' · ' + Math.round(m!.meal_items.reduce((a, i) => a + i.kcal_per_serving * i.servings, 0)) + 'kcal' : '안 먹었어요'}</div>
        )) : '기록 없음')
          : visD(flags) ? (day?.diet_n ? `총 ${Math.round(day.diet_kcal ?? 0)} kcal (상세는 비공개)` : '기록 없음') : LOCK}</span></div>}
      <div className="kv"><span className="k">운동</span><span className="v">
        {wd ? (ses && ses.workout_entries.length ? ses.workout_entries.map(e => e.name).join(', ') : day?.workout_status === 'rest' ? '쉬는 날' : '기록 없음')
          : visK(flags) ? (day?.workout_status === 'rest' ? '쉬는 날' : day?.workout_n ? `${day.workout_n}종목 (종류는 비공개)` : '기록 없음') : LOCK}</span>{self && <button className={'editbtn' + ((ses?.workout_entries.length || day?.workout_status) ? '' : ' primary')} onClick={() => onEdit('workout', date)}>{(ses?.workout_entries.length || day?.workout_status) ? '수정' : '기록'}</button>}</div>
      <div className="kv"><span className="k">운동 시간</span><span className="v">
        {visK(flags) ? (day?.workout_min ? <>총 {day.workout_min}분{day.workout_kcal != null && <div className="cap">약 {day.workout_kcal} kcal (추정)</div>}</> : day?.workout_n ? '시간 기록 없음' : day?.workout_status === 'rest' ? '-' : '기록 없음') : LOCK}</span></div>
      <div className="kv"><span className="k">메모</span><span className="v" style={{ whiteSpace: 'pre-wrap' }}>{flags.daily_notes ? (note ?? '기록 없음') : LOCK}</span>{self && <button className={'editbtn' + ((note) ? '' : ' primary')} onClick={() => onEdit('memo', date)}>{(note) ? '수정' : '추가'}</button>}</div>
      {self && <div className="kv"><span className="k" /><span className="cap v">소모 칼로리는 추정치예요</span></div>}
    </div>
  )
}

type Metric = 'weight' | 'fat' | 'muscle' | 'kcal' | 'wmin' | 'wkcal' | 'wcnt' | 'freq'
const METRICS: [Metric, string, string, 'line' | 'bar'][] = [
  ['weight', '몸무게', 'kg', 'line'], ['fat', '체지방률', '%', 'line'], ['muscle', '근육량', 'kg', 'line'], ['kcal', '섭취 칼로리', 'kcal', 'bar'],
  ['wmin', '운동 시간', '분', 'bar'], ['wkcal', '소모 칼로리(추정)', 'kcal', 'bar'], ['wcnt', '운동 횟수', '개', 'bar'], ['freq', '종류별 빈도', '회', 'bar'],
]
const SHORT: Record<string, string> = { wkcal: '소모 칼로리', freq: '종류별 빈도' }
const PERIODS: [string, string, number][] = [['1w', '1주', 7], ['1m', '1개월', 30], ['3m', '3개월', 90], ['6m', '6개월', 180], ['1y', '1년', 365], ['custom', '직접 설정', 0]]

function GraphView({ target, flags }: { target: string; flags: Flags }) {
  const today = fmtDate(new Date())
  const [metric, setMetric] = useState<Metric>('weight')
  const [per, setPer] = useState('1m')
  const [cFrom, setCFrom] = useState(addDays(today, -30)); const [cTo, setCTo] = useState(today)
  const [days, setDays] = useState<Day[]>([]); const [comps, setComps] = useState<{ date: string; body_fat_pct: number | null; muscle_kg: number | null }[]>([])
  const [freq, setFreq] = useState<[string, number][]>([]); const [msg, setMsg] = useState('')
  const p = PERIODS.find(x => x[0] === per)!
  const from = per === 'custom' ? cFrom : addDays(today, -(p[2] - 1)); const to = per === 'custom' ? cTo : today

  const load = useCallback(async () => {
    setMsg('')
    if (!from || !to || from > to) { setMsg('기간을 다시 확인해 주세요'); return }
    if ((Date.parse(to) - Date.parse(from)) / 86400000 > 400) { setMsg('직접 설정은 최대 400일까지 볼 수 있어요'); return }
    const [d, c, fr] = await Promise.all([
      supabase.rpc('family_month', { target, d_from: from, d_to: to }),
      supabase.from('body_compositions').select('date,body_fat_pct,muscle_kg').eq('user_id', target).gte('date', from).lte('date', to).order('date'),
      pageAll<{ name: string }>((a, b) => supabase.from('workout_entries').select('name,workout_sessions!inner(date)').eq('user_id', target).gte('workout_sessions.date', from).lte('workout_sessions.date', to).order('id').range(a, b)),
    ])
    setDays((d.data ?? []) as Day[]); setComps((c.data ?? []) as typeof comps)
    const m: Record<string, number> = {}; for (const e of fr) m[e.name] = (m[e.name] ?? 0) + 1
    setFreq(Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, 10))
  }, [target, from, to])
  useEffect(() => { load() }, [load])

  const meta = METRICS.find(m => m[0] === metric)!
  const visible = metric === 'weight' ? flags.weight : metric === 'fat' || metric === 'muscle' ? flags.body_comp : metric === 'kcal' ? visD(flags) : metric === 'freq' ? flags.workout_detail : visK(flags)
  const pts: { x: string; y: number }[] =
    metric === 'weight' ? days.filter(d => d.weight != null).map(d => ({ x: d.day, y: Number(d.weight) }))
    : metric === 'fat' ? comps.filter(c => c.body_fat_pct != null).map(c => ({ x: c.date, y: Number(c.body_fat_pct) }))
    : metric === 'muscle' ? comps.filter(c => c.muscle_kg != null).map(c => ({ x: c.date, y: Number(c.muscle_kg) }))
    : metric === 'kcal' ? days.filter(d => d.diet_n && d.diet_kcal != null).map(d => ({ x: d.day, y: Number(d.diet_kcal) }))
    : metric === 'wmin' ? days.filter(d => d.workout_min != null).map(d => ({ x: d.day, y: Number(d.workout_min) }))
    : metric === 'wkcal' ? days.filter(d => d.workout_kcal != null).map(d => ({ x: d.day, y: Number(d.workout_kcal) }))
    : days.filter(d => d.workout_n).map(d => ({ x: d.day, y: Number(d.workout_n) }))
  const ys = pts.map(q => q.y)
  const avg = ys.length ? ys.reduce((a, b) => a + b, 0) / ys.length : 0

  return (
    <>
      <div className="panel">
        <div className="phead"><h2>① 측정 항목</h2><span className="cap">무엇을 확인할까요?</span></div>
        <div className="opt3 m">{METRICS.map(m => <button key={m[0]} className={metric === m[0] ? 'on' : ''} onClick={() => setMetric(m[0])}>{SHORT[m[0]] ?? m[1]}</button>)}</div>
      </div>
      <div className="panel">
        <div className="phead"><h2>② 조회 기간</h2><span className="cap">{per === 'custom' ? `${from.slice(5)} ~ ${to.slice(5)}` : `오늘까지 ${p[1]}`}</span></div>
        <div className="opt3 p">{PERIODS.map(x => <button key={x[0]} className={per === x[0] ? 'on' : ''} onClick={() => setPer(x[0])}>{x[1]}</button>)}</div>
        {per === 'custom' && <div className="dates">
          <input className="inp" type="date" aria-label="시작일" value={cFrom} max={cTo} onChange={e => setCFrom(e.target.value)} /><span>~</span>
          <input className="inp" type="date" aria-label="종료일" value={cTo} max={today} onChange={e => setCTo(e.target.value)} /></div>}
      </div>
      <div className="sect plainsect">③ 통계 그래프 · {meta[1]} · {per === 'custom' ? '직접 설정' : p[1]}</div>
      <div className="panel">
        <div className="phead"><h2>{meta[1]}</h2><span className="cap">{from.slice(5)} ~ {to.slice(5)}</span></div>
        {!visible ? <div className="prow">{LOCK}</div>
          : metric === 'freq' ? (freq.length === 0 ? <div className="prow cap">이 기간에는 기록이 없어요 (0이 아니라 ‘기록 없음’이에요)</div> : freq.map(([n, c]) => (
            <div className="prow" key={n}><span style={{ width: 96 }} className="t">{n}</span><div className="grow"><div className="hbar" style={{ width: `${(c / freq[0][1]) * 100}%` }} /></div><b>{c}회</b></div>))
          )
          : <><div style={{ padding: '8px 8px 0' }}><Chart pts={pts} from={from} to={to} kind={meta[3]} unit={meta[2]} /></div>
            {ys.length > 0 && <div className="stats3">
              <div><span className="cap">{metric === 'weight' || metric === 'fat' || metric === 'muscle' ? '최근' : '평균'}</span><b>{f1(metric === 'weight' || metric === 'fat' || metric === 'muscle' ? ys[ys.length - 1] : avg)}</b></div>
              <div><span className="cap">최저</span><b>{f1(Math.min(...ys))}</b></div><div><span className="cap">최고</span><b>{f1(Math.max(...ys))}</b></div></div>}
            <div className="cap" style={{ padding: '0 16px 12px' }}>{ys.length}일 기록 · 단위 {meta[2]} · 기록하지 않은 날은 0으로 계산하지 않아요{metric === 'wkcal' ? ' · 추정치' : ''}</div></>}
      </div>
      {msg && <div className="msg">{msg}</div>}
    </>
  )
}

function Chart({ pts, from, to, kind, unit }: { pts: { x: string; y: number }[]; from: string; to: string; kind: 'line' | 'bar'; unit: string }) {
  if (!pts.length) return <div className="empty">이 기간에는 기록이 없어요 (0이 아니라 ‘기록 없음’이에요)</div>
  const W = 330, H = 190, L = 40, R = 8, T = 12, B = 26
  const t0 = Date.parse(from), span = Math.max(1, (Date.parse(to) - t0) / 86400000)
  const ys = pts.map(p => p.y); let lo = Math.min(...ys), hi = Math.max(...ys)
  if (kind === 'bar') lo = 0; else { const pad = hi - lo || 1; lo -= pad * 0.25; hi += pad * 0.25 }
  if (hi === lo) hi = lo + 1
  const X = (d: string) => L + (((Date.parse(d) - t0) / 86400000) / span) * (W - L - R)
  const Y = (v: number) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B)
  const bw = Math.min(14, Math.max(2, ((W - L - R) / (span + 1)) * 0.7))
  return (
    <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${unit} 그래프`}>
      {[lo, (lo + hi) / 2, hi].map((v, i) => <g key={i}><line x1={L} x2={W - R} y1={Y(v)} y2={Y(v)} stroke="#E8EAF0" /><text x={L - 4} y={Y(v) + 4} textAnchor="end" fontSize="10" fill="#6B7385">{f1(v)}</text></g>)}
      {kind === 'bar' ? pts.map(p => <rect key={p.x} x={X(p.x) - bw / 2} y={Y(p.y)} width={bw} height={Math.max(1, H - B - Y(p.y))} rx="2" fill="#4A6B49" />)
        : <><polyline fill="none" stroke="#2457C5" strokeWidth="2.5" strokeLinejoin="round" points={pts.map(p => `${X(p.x)},${Y(p.y)}`).join(' ')} />
          {pts.length <= 60 && pts.map(p => <circle key={p.x} cx={X(p.x)} cy={Y(p.y)} r="3" fill="#2457C5" />)}</>}
      <text x={L} y={H - 6} fontSize="10" fill="#6B7385">{from.slice(5).replace('-', '.')}</text>
      <text x={W - R} y={H - 6} fontSize="10" fill="#6B7385" textAnchor="end">{to.slice(5).replace('-', '.')}</text>
    </svg>
  )
}
