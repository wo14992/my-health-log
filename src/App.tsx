import { useCallback, useEffect, useRef, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase, idToEmail, fmtDate, fmtLabel, addDays, korError, readCache, writeCache, clearCache, estKcalW, effMinutes, weightMsg, type PrevW } from './supabase'
import { MEALS, type Meal, type Nav, type Profile, type View } from './types'
import Food, { MealRows, MealsTab, emptySum, loadMealSum, suggestMeal, type Sum } from './Food'
import Workout from './Workout'
import Stats from './Stats'
import Admin from './Admin'
import { TopBar } from './ui'
import InstallCard from './Install'
import ExportZip, { AdminMailCard } from './ExportZip'
import AiAnalyses from './AiAnalyses'
import { useNewVersion } from './pwa'
import { dirtyCount, clearDirty, saveAllDirty } from './dirty'

const LOCK = '🔒 ! 이 기록은 저만 알고 있을래요!'
const HOME: Nav = { view: 'home', meal: 'breakfast' }

function useWide() {
  const q = '(min-width: 900px)'
  const [w, setW] = useState(() => window.matchMedia(q).matches)
  useEffect(() => {
    const m = window.matchMedia(q); const f = () => setW(m.matches)
    m.addEventListener('change', f); return () => m.removeEventListener('change', f)
  }, [])
  return w
}

export default function App() {
  const wide = useWide()
  const newVer = useNewVersion()
  // 입력창 밖을 누르거나 Enter(완료)를 누르면 키보드를 닫습니다. 입력 중인 내용은 그대로 유지됩니다.
  useEffect(() => {
    const click = (e: MouseEvent) => {
      const a = document.activeElement as HTMLElement | null
      if (!a || !/^(INPUT|TEXTAREA)$/.test(a.tagName)) return
      if ((e.target as HTMLElement).closest('input,textarea,label,select')) return
      a.blur()
    }
    const key = (e: KeyboardEvent) => { const t = e.target as HTMLElement; if (e.key === 'Enter' && t.tagName === 'INPUT') t.blur() }
    document.addEventListener('click', click); document.addEventListener('keydown', key)
    // 가상 키보드가 열리면 앱 높이를 ‘보이는 영역’에 맞춰, 저장 버튼·합계 줄이 키보드 위에 보이게 합니다
    const vv = window.visualViewport
    const onVv = () => {
      if (!vv) return
      document.documentElement.style.setProperty('--vvh', vv.height + 'px')
      document.documentElement.classList.toggle('kb-open', vv.height < window.innerHeight * 0.78)
      if (vv.height < window.innerHeight * 0.9) window.scrollTo(0, 0)
    }
    const onFocus = (e: FocusEvent) => { const t = e.target as HTMLElement; if (/^(INPUT|TEXTAREA)$/.test(t.tagName)) setTimeout(() => t.scrollIntoView({ block: 'center', behavior: 'smooth' }), 320) }
    const unload = (e: BeforeUnloadEvent) => { if (dirtyCount() > 0) { e.preventDefault(); e.returnValue = '' } }
    vv?.addEventListener('resize', onVv); document.addEventListener('focusin', onFocus); window.addEventListener('beforeunload', unload); onVv()
    return () => {
      document.removeEventListener('click', click); document.removeEventListener('keydown', key)
      vv?.removeEventListener('resize', onVv); document.removeEventListener('focusin', onFocus); window.removeEventListener('beforeunload', unload)
    }
  }, [])
  const [session, setSession] = useState<Session | null>(null)
  const [ready, setReady] = useState(false)
  const [me, setMe] = useState<Profile | null | undefined>(undefined)
  const [date, setDate] = useState(fmtDate(new Date()))
  const [statsDate, setStatsDate] = useState(fmtDate(new Date()))
  const [homeAction, setHomeAction] = useState<'weight' | 'memo' | null>(null)
  // 화면 이동 기록: 이전 버튼과 폰의 뒤로가기가 같은 기록을 따라갑니다
  const stack = useRef<Nav[]>([HOME])
  const [nav, setNav] = useState<Nav>(HOME)

  // 저장하지 않은 입력이 있으면 이동 전에 물어봅니다 (화면 이동·하단 메뉴·이전 버튼·폰 뒤로가기 모두)
  const [leave, setLeave] = useState<{ proceed: () => void } | null>(null)
  const bypass = useRef(false)
  const guard = (proceed: () => void) => { if (dirtyCount() > 0) setLeave({ proceed }); else proceed() }
  useEffect(() => {
    const f = () => {
      if (bypass.current) bypass.current = false
      else if (dirtyCount() > 0) { window.history.pushState({ hl: 1 }, ''); setLeave({ proceed: () => { bypass.current = true; window.history.back() } }); return }
      if (stack.current.length > 1) { stack.current.pop(); setNav(stack.current[stack.current.length - 1]) }
    }
    window.addEventListener('popstate', f); return () => window.removeEventListener('popstate', f)
  }, [])
  const doGo = (view: View, meal?: Meal) => {
    const n = { view, meal: meal ?? nav.meal }
    stack.current.push(n); window.history.pushState({ hl: 1 }, ''); setNav(n)
  }
  const go = (view: View, meal?: Meal) => {
    if (view === nav.view && !meal) return
    guard(() => doGo(view, meal))
  }
  // 통계 달력에서 ‘수정’을 누르면 그 날짜로 이동해 해당 기록 화면을 엽니다
  const editFromStats = (kind: 'weight' | 'memo' | 'meal' | 'workout', d: string, meal?: Meal) => {
    setDate(d)
    if (kind === 'meal') go('food', meal); else if (kind === 'workout') go('workout'); else { setHomeAction(kind); go('home') }
  }
  const back = () => guard(() => { if (stack.current.length > 1) { bypass.current = true; window.history.back() } else setNav(HOME) })

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); setReady(true) })
    const { data } = supabase.auth.onAuthStateChange((e, s) => { if (e === 'SIGNED_OUT') { clearCache(); setMe(undefined); stack.current = [HOME]; setNav(HOME) } setSession(s) })
    return () => data.subscription.unsubscribe()
  }, [])

  const loadMe = useCallback(async () => {
    if (!session) { setMe(undefined); return }
    const c = readCache<Profile>('me')
    if (c && c.id === session.user.id) setMe(c)
    const { data } = await supabase.from('profiles').select('id,nickname').eq('id', session.user.id).maybeSingle()
    setMe(data ?? null); if (data) writeCache('me', data)
  }, [session])
  useEffect(() => { loadMe() }, [loadMe])

  let phone
  if (!ready || (session && me === undefined)) phone = <div className="app center"><h1>MY HEALTH LOG</h1></div>
  else if (!session) phone = <div className="app"><Auth /></div>
  else if (me === null || me === undefined) phone = <div className="app"><Onboarding onDone={loadMe} /></div>
  else {
    const tab = nav.view === 'food' ? 'meals' : nav.view === 'export' || nav.view === 'ai' ? 'settings' : nav.view
    phone = (
      <div className="app">
        <div className="main">
          {nav.view === 'home' && <Home me={me} date={date} setDate={setDate} go={go} action={homeAction} clearAction={() => setHomeAction(null)} />}
          {nav.view === 'stats' && <Stats me={me} back={back} selDate={statsDate} setSelDate={setStatsDate} onEdit={editFromStats} />}
          {nav.view === 'export' && <><TopBar title="기록 내보내기" onBack={back} /><ExportZip me={me} /><button className="btn out" onClick={() => go('ai')}>AI 분석 결과 저장·보기 ›</button></>}
          {nav.view === 'ai' && <AiAnalyses me={me} back={back} />}
          {nav.view === 'workout' && <Workout me={me} date={date} back={back} />}
          {nav.view === 'meals' && <MealsTab me={me} date={date} go={m => go('food', m)} back={back} />}
          {nav.view === 'food' && <Food me={me} date={date} meal={nav.meal} back={back} />}
          {nav.view === 'family' && <Family me={me} back={back} />}
          {nav.view === 'settings' && <Settings me={me} onChange={loadMe} back={back} go={go} />}
        </div>
        {leave && (
          <div className="overlay" role="dialog" aria-label="저장하지 않은 입력">
            <div className="modal">
              <h2>저장하지 않은 입력이 있어요</h2>
              <div className="note">그냥 나가면 입력한 내용이 사라져요.</div>
              <button className="btn dark" onClick={async () => { try { await saveAllDirty() } catch { /* 실패하면 이동하지 않음 */ return } const p = leave.proceed; setLeave(null); p() }}>저장하고 이동</button>
              <button className="btn out" onClick={() => { clearDirty(); const p = leave.proceed; setLeave(null); p() }}>저장하지 않고 이동</button>
              <button className="link" onClick={() => setLeave(null)}>계속 입력하기</button>
            </div>
          </div>
        )}
        {newVer && <div className="upd"><span>새 버전이 있어요</span><button onClick={() => location.reload()}>새로고침</button></div>}
        <div className="nav">
          {([['home', '홈'], ['workout', '운동'], ['meals', '식단'], ['stats', '통계'], ['family', '가족'], ['settings', '설정']] as [View, string][]).map(([t, n]) => (
            <button key={t} className={tab === t ? 'on' : ''} onClick={() => go(t)}>{n}</button>
          ))}
        </div>
      </div>
    )
  }

  if (!wide) return phone
  return (
    <div className="pc">
      <div className="frame">{phone}</div>
      <div className="admin">{me ? <Admin me={me} /> : <div className="note">로그인하면 관리자 메뉴가 보여요</div>}</div>
    </div>
  )
}

function Auth() {
  const [mode, setMode] = useState<'login' | 'signup'>('login')
  const [id, setId] = useState(''); const [pw, setPw] = useState('')
  const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false)

  async function submit() {
    setMsg('')
    if (!/^[a-z0-9]{3,20}$/i.test(id.trim())) { setMsg('아이디는 영문·숫자 3~20자로 해주세요'); return }
    if (pw.length < 6) { setMsg('비밀번호는 6자 이상으로 해주세요'); return }
    setBusy(true)
    const email = idToEmail(id)
    if (mode === 'signup') {
      const { data, error } = await supabase.auth.signUp({ email, password: pw })
      if (error) setMsg(korError(error.message))
      else if (!data.session) setMsg('가입은 됐지만 로그인되지 않았어요. Supabase의 Confirm email 설정을 확인해 주세요.')
    } else {
      const { error } = await supabase.auth.signInWithPassword({ email, password: pw })
      if (error) setMsg(korError(error.message))
    }
    setBusy(false)
  }

  return (
    <div className="center">
      <h1>MY HEALTH LOG</h1>
      <div className="tabs">
        <button className={'btn ' + (mode === 'login' ? 'on' : '')} onClick={() => setMode('login')}>로그인</button>
        <button className={'btn ' + (mode === 'signup' ? 'on' : '')} onClick={() => setMode('signup')}>처음 가입</button>
      </div>
      <input className="field" aria-label="아이디" placeholder="아이디 (영문·숫자)" autoCapitalize="none" autoComplete="username" value={id} onChange={e => setId(e.target.value)} />
      <input className="field" aria-label="비밀번호" type="password" placeholder="비밀번호 (6자 이상)" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} value={pw} onChange={e => setPw(e.target.value)} onKeyDown={e => e.key === 'Enter' && submit()} />
      <div className="msg">{msg}</div>
      <button className="btn dark" disabled={busy} onClick={submit}>{mode === 'login' ? '로그인' : '가입하기'}</button>
      {mode === 'signup' && <div className="note">아이디를 잊어버리거나 비밀번호를 잊으면 관리자가 다시 설정해 줘요.</div>}
    </div>
  )
}

function Onboarding({ onDone }: { onDone: () => void }) {
  const [mode, setMode] = useState<'create' | 'join'>('create')
  const [nick, setNick] = useState(''); const [family, setFamily] = useState('우리 가족'); const [code, setCode] = useState('')
  const [msg, setMsg] = useState('')

  async function go() {
    setMsg('')
    if (!nick.trim()) { setMsg('닉네임을 입력해 주세요'); return }
    const { error } = mode === 'create'
      ? await supabase.rpc('create_household', { family_name: family, my_nickname: nick.trim() })
      : await supabase.rpc('join_household', { code, my_nickname: nick.trim() })
    if (error) setMsg(error.message); else onDone()
  }

  return (
    <div className="center">
      <h1>가족 연결</h1>
      <div className="tabs">
        <button className={'btn ' + (mode === 'create' ? 'on' : '')} onClick={() => setMode('create')}>가족 만들기</button>
        <button className={'btn ' + (mode === 'join' ? 'on' : '')} onClick={() => setMode('join')}>초대코드로 참여</button>
      </div>
      <input className="field" aria-label="닉네임" placeholder="내 닉네임" value={nick} onChange={e => setNick(e.target.value)} />
      {mode === 'create'
        ? <input className="field" aria-label="가족 이름" placeholder="가족 이름" value={family} onChange={e => setFamily(e.target.value)} />
        : <input className="field" aria-label="초대코드" placeholder="초대코드" autoCapitalize="characters" value={code} onChange={e => setCode(e.target.value)} />}
      <div className="msg">{msg}</div>
      <button className="btn dark" onClick={go}>시작하기</button>
      <button className="btn" onClick={() => supabase.auth.signOut()}>로그아웃</button>
    </div>
  )
}

function DateBar({ date, setDate }: { date: string; setDate: (d: string) => void }) {
  const isToday = date === fmtDate(new Date())
  return (
    <div className="row">
      <button className="btn sm" aria-label="전날" onClick={() => setDate(addDays(date, -1))}>‹</button>
      <h2>{fmtLabel(date)} {isToday ? <span className="pill">오늘</span> : <button className="pill alt" onClick={() => setDate(fmtDate(new Date()))}>오늘로</button>}</h2>
      <button className="btn sm" aria-label="다음날" onClick={() => setDate(addDays(date, 1))}>›</button>
    </div>
  )
}

// 가족 응원 문구: 관리 일수 = 가입일부터 오늘까지 (접속 횟수가 아니라 가입 데이터 기준)
const daysSince = (iso: string) => {
  const j = new Date(iso), t = new Date()
  const a = new Date(j.getFullYear(), j.getMonth(), j.getDate()), b = new Date(t.getFullYear(), t.getMonth(), t.getDate())
  return Math.round((b.getTime() - a.getTime()) / 86400000) + 1
}
function Cheer() {
  const [m, setM] = useState<{ nickname: string; joined_at: string }[]>(readCache('cheer') ?? [])
  useEffect(() => {
    supabase.from('profiles').select('nickname,joined_at').order('joined_at').then(({ data }) => {
      const list = ((data ?? []) as { nickname: string; joined_at?: string }[]).filter(x => x.joined_at) as { nickname: string; joined_at: string }[]
      setM(list); writeCache('cheer', list)
    })
  }, [])
  if (m.length === 0) return null
  return (
    <div className="cheer">
      {m.map(x => <div key={x.nickname}>🌱 {x.nickname}님은 <b>{daysSince(x.joined_at)}일째</b> 건강관리 중입니다!</div>)}
      {m.length > 1 && <div className="cap">우리 가족 모두 건강관리를 이어가고 있어요. 서로 응원해요!</div>}
    </div>
  )
}

type WEntry = { name: string; min: number | null; sets: { weight_kg: number | null; reps: number | null }[] }
type WSum = { names: string[]; n: number; min: number | null; kcal: number | null; rest: boolean; entries: WEntry[] }
type Snap = { saved: number | null; last: number | null; prev: PrevW | null; sum: Sum; ws: WSum; memo: string | null }
type SessRow = { duration_min: number | null; workout_entries: { name: string; duration_sec: number | null; exercises: { met: number | null } | null; workout_sets: { set_no: number; weight_kg: number | null; reps: number | null }[] }[] }

// 체중 입력: 숫자만, 소수점 첫째 자리까지
const fixWeight = (s: string) => {
  const t = s.replace(/[^0-9.]/g, ''); const i = t.indexOf('.')
  if (i < 0) return t.slice(0, 3)
  return t.slice(0, i).slice(0, 3) + '.' + t.slice(i + 1).replace(/\./g, '').slice(0, 1)
}
const optNum = (s: string) => (s.trim() === '' || isNaN(Number(s)) ? null : Number(s))

function Home({ me, date, setDate, go, action, clearAction }: { me: Profile; date: string; setDate: (d: string) => void; go: (v: View, m?: Meal) => void; action: 'weight' | 'memo' | null; clearAction: () => void }) {
  const act = useRef(action)
  const key = `home6:${me.id}:${date}`
  const blank: Snap = { saved: null, last: null, prev: null, sum: emptySum(), ws: { names: [], n: 0, min: null, kcal: null, rest: false, entries: [] }, memo: null }
  const [s, setS] = useState<Snap>(readCache<Snap>(key) ?? blank)
  const [open, setOpen] = useState(false)
  const [txt, setTxt] = useState(''); const [bf, setBf] = useState(''); const [mm, setMm] = useState('')
  const [msg, setMsg] = useState('')
  const [memoOpen, setMemoOpen] = useState(false); const [memoTxt, setMemoTxt] = useState(''); const [memoMsg, setMemoMsg] = useState('')
  const [wOpen, setWOpen] = useState(false)

  const load = useCallback(async () => {
    const [wr, pr, sum, ses, day, nt] = await Promise.all([
      supabase.from('body_weights').select('date,weight_kg').eq('user_id', me.id).lte('date', date).order('date', { ascending: false }).limit(1).maybeSingle(),
      supabase.from('body_weights').select('date,weight_kg').eq('user_id', me.id).lt('date', date).order('date', { ascending: false }).limit(1).maybeSingle(),
      loadMealSum(me.id, date),
      supabase.from('workout_sessions').select('duration_min,workout_entries(name,duration_sec,exercises(met),workout_sets(set_no,weight_kg,reps))').eq('user_id', me.id).eq('date', date).limit(1).maybeSingle(),
      supabase.from('workout_days').select('status').eq('user_id', me.id).eq('date', date).maybeSingle(),
      supabase.from('daily_notes').select('note').eq('user_id', me.id).eq('date', date).maybeSingle(),
    ])
    const last = wr.data ? Number(wr.data.weight_kg) : null
    const r = ses.data as unknown as SessRow | null
    const es = r?.workout_entries ?? []
    const mins = effMinutes(es, r?.duration_min)
    const ws: WSum = { names: es.map(e => e.name), n: es.length, min: mins,
      kcal: estKcalW(es.map(e => ({ met: e.exercises?.met ?? null, sec: e.duration_sec })), mins, last), rest: day.data?.status === 'rest',
      entries: es.map(e => ({ name: e.name, min: e.duration_sec ? Math.round(e.duration_sec / 60) : null, sets: [...e.workout_sets].sort((a, b) => a.set_no - b.set_no).map(t => ({ weight_kg: t.weight_kg, reps: t.reps })) })) }
    const prev: PrevW | null = pr.data ? { w: Number(pr.data.weight_kg), date: pr.data.date as string } : null
    const snap: Snap = { saved: wr.data && wr.data.date === date ? last : null, last, prev, sum, ws, memo: (nt.data?.note as string | undefined) ?? null }
    setS(snap); writeCache(key, snap)
    if (act.current === 'weight') { act.current = null; openSheet(snap) } else if (act.current === 'memo') { act.current = null; openMemo(snap) }
  }, [me.id, date, key]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (action) clearAction() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { setS(readCache<Snap>(key) ?? blank); load() }, [key]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { load() }, [load])

  async function openSheet(sn: Snap = s) {
    setMsg(''); setTxt((sn.saved ?? sn.last)?.toFixed(1) ?? ''); setBf(''); setMm(''); setOpen(true)
    const { data } = await supabase.from('body_compositions').select('body_fat_pct,muscle_kg').eq('user_id', me.id).eq('date', date).maybeSingle()
    if (data) { setBf(data.body_fat_pct != null ? String(data.body_fat_pct) : ''); setMm(data.muscle_kg != null ? String(data.muscle_kg) : '') }
  }
  async function save() {
    const v = Number(txt)
    if (!txt || isNaN(v) || v < 20 || v > 300) { setMsg('체중을 20~300 사이 숫자로 입력해 주세요'); return }
    const { error } = await supabase.from('body_weights').upsert({ date, weight_kg: Math.round(v * 10) / 10 }, { onConflict: 'user_id,date' })
    if (error) { setMsg('저장하지 못했어요: ' + error.message); return }
    if (bf.trim() !== '' || mm.trim() !== '') {
      const c = await supabase.from('body_compositions').upsert({ date, body_fat_pct: optNum(bf), muscle_kg: optNum(mm) }, { onConflict: 'user_id,date' })
      if (c.error) { setMsg('체성분을 저장하지 못했어요: ' + c.error.message); return }
    }
    setOpen(false); load()
  }
  function openMemo(sn: Snap = s) { setMemoMsg(''); setMemoTxt(sn.memo ?? ''); setMemoOpen(true) }
  async function saveMemo() {
    const t = memoTxt.trim()
    const r = t === '' ? await supabase.from('daily_notes').delete().eq('date', date)
      : await supabase.from('daily_notes').upsert({ date, note: t }, { onConflict: 'user_id,date' })
    if (r.error) { setMemoMsg('저장하지 못했어요: ' + r.error.message); return }
    setMemoOpen(false); load()
  }
  const dayKcal = Math.round(MEALS.reduce((a, [k]) => a + s.sum[k].kcal, 0))
  const ws = s.ws
  const isToday = date === fmtDate(new Date())
  const sug = suggestMeal(isToday, new Date().getHours(), s.sum)
  const sugName = MEALS.find(m => m[0] === sug)![1]
  const dash = (v: string | number | null) => (v === null || v === '' ? '–' : v)

  return (
    <>
      <div className="row"><b>MY HEALTH LOG</b><span className="cap">{me.nickname}</span></div>
      <DateBar date={date} setDate={setDate} />

      <div className="sumbar" aria-label="오늘 기록 요약">
        <div><span className="cap">섭취</span><b>{dayKcal > 0 ? dayKcal.toLocaleString() : '–'}</b><small>kcal</small></div>
        <div><span className="cap">운동</span><b>{dash(ws.min)}</b><small>분</small></div>
        <div><span className="cap">체중</span><b>{dash(s.saved)}</b><small>kg</small></div>
        <div><span className="cap">메모</span><b>{s.memo ? '✓' : '–'}</b></div>
      </div>
      <div className="quick">
        <button className="btn dark" onClick={() => go('food', sug)}>＋ {sugName} 기록</button>
        <button className="btn dark alt" onClick={() => go('workout')}>＋ 운동 기록</button>
      </div>

      <div className="hpanel meal">
        <div className="phead"><h2>🍽 식단</h2><span className="t">{dayKcal.toLocaleString()} kcal</span></div>
        <MealRows sum={s.sum} go={m => go('food', m)} />
      </div>

      <div className="hpanel work">
        <div className="phead"><h2>🏋️ 운동</h2><span className="cap">{ws.min ? `${ws.min}분` : ''}{ws.kcal !== null ? ` · 약 ${ws.kcal} kcal(추정)` : ''}</span></div>
        {ws.n === 0 ? (
          <button className="mhead solo" onClick={() => go('workout')}>
            <span className="msum">{ws.rest ? '오늘은 쉬었어요 ✓' : <span className="addhint">＋ 운동 기록 추가</span>}</span></button>
        ) : (
          <>
            <button className="mhead solo" onClick={() => setWOpen(!wOpen)} aria-expanded={wOpen}>
              <span className="msum" style={{ color: 'inherit', fontSize: 14 }}>{ws.entries.map(e => `${e.name}${e.sets.length ? ` ${e.sets.length}세트` : ''}${e.min ? ` ${e.min}분` : ''}`).join(' · ')}</span><span className="exp2">{wOpen ? '▴' : '▾'}</span></button>
            {wOpen && <div className="mdet" style={{ paddingLeft: 16 }}>{ws.entries.map((e, i) => (
              <div key={i}><b>{e.name}</b>{e.min ? <span className="cap"> · {e.min}분</span> : null}
                {e.sets.length > 0 && <div className="cap">{e.sets.map((t, j) => `${j + 1}세트 ${t.weight_kg != null ? t.weight_kg + 'kg×' : ''}${t.reps ?? '-'}회`).join(' / ')}</div>}</div>))}
              <button className="link" onClick={() => go('workout')}>운동 기록 수정하기 ›</button></div>}
          </>
        )}
      </div>

      <div className="hpanel wt">
        <div className="row hrow">
          <div><span className="cap">⚖️ 체중</span> <b className="t">{s.saved !== null ? `${s.saved} kg` : '기록 전'}</b></div>
          <button className="editbtn" onClick={() => openSheet()}>{s.saved === null ? '기록' : '수정'}</button>
        </div>
        {s.saved !== null && <div className="cap hmsg">{weightMsg(s.saved, s.prev, date)}</div>}
      </div>
      <div className="hpanel memo">
        <div className="row hrow">
          <div className="grow"><span className="cap">📝 메모</span> <span className="note memo-prev1">{s.memo ?? '컨디션이나 특이사항을 남겨 보세요'}</span></div>
          <button className="editbtn" onClick={() => openMemo()}>{s.memo ? '수정' : '추가'}</button>
        </div>
      </div>
      <Cheer />
      {memoOpen && (
        <div className="sheet" role="dialog" aria-label="메모">
          <div className="row"><button className="back" onClick={() => setMemoOpen(false)}>‹ 이전</button><h2>{fmtLabel(date)} 메모</h2><button className="link strong" onClick={saveMemo}>저장</button></div>
          <textarea className="ta" autoFocus maxLength={2000} aria-label="메모 내용" placeholder="오늘의 컨디션, 수면, 특이사항 등" value={memoTxt} onChange={e => setMemoTxt(e.target.value)} />
          <div className="cap">{memoTxt.length}/2000 · 설정에서 ‘메모’ 공개를 켠 경우에만 가족에게 보여요</div>
          <div className="msg">{memoMsg}</div>
          <div className="grid2">{s.memo ? <button className="btn out" onClick={() => { setMemoTxt(''); }}>내용 지우기</button> : <span />}<button className="btn dark" onClick={saveMemo}>{memoTxt.trim() === '' && s.memo ? '삭제하고 닫기' : '저장'}</button></div>
        </div>
      )}
      {open && (
        <div className="sheet" role="dialog" aria-label="체중 입력">
          <div className="row"><button className="back" onClick={() => setOpen(false)}>‹ 이전</button><h2>체중 입력</h2><button className="link strong" onClick={save}>완료</button></div>
          <div className="wrap"><input className="wbig" autoFocus inputMode="decimal" aria-label="체중(kg)" placeholder="00.0" value={txt}
            onChange={e => setTxt(fixWeight(e.target.value))} onKeyDown={e => e.key === 'Enter' && save()} /><span className="kg">kg</span></div>
          <div className="cap center-t">소수점 첫째 자리까지 입력해요 (예: 82.7)</div>
          <details><summary className="cap" style={{ minHeight: 40, display: 'flex', alignItems: 'center' }}>체지방률·근육량 (선택)</summary>
            <div className="grid2" style={{ marginTop: 6 }}>
              <label className="lab">체지방률 (%)<input className="inp" inputMode="decimal" value={bf} onChange={e => setBf(fixWeight(e.target.value))} /></label>
              <label className="lab">근육량 (kg)<input className="inp" inputMode="decimal" value={mm} onChange={e => setMm(fixWeight(e.target.value))} /></label>
            </div></details>
          <div className="msg">{msg}</div>
          <button className="btn dark" onClick={save}>완료</button>
        </div>
      )}
    </>
  )
}

function Family({ me, back }: { me: Profile; back: () => void }) {
  type Member = Profile & { weightShared: boolean; weight: number | null }
  const [members, setMembers] = useState<Member[] | null>(null)
  const date = fmtDate(new Date())

  useEffect(() => {
    (async () => {
      const { data: ps } = await supabase.from('profiles').select('id,nickname').neq('id', me.id)
      const { data: ss } = await supabase.from('sharing_settings').select('user_id,weight')
      const list: Member[] = []
      for (const p of ps ?? []) {
        const shared = !!ss?.find(s => s.user_id === p.id)?.weight
        let weight: number | null = null
        if (shared) {
          const { data } = await supabase.from('body_weights').select('weight_kg').eq('user_id', p.id).eq('date', date).maybeSingle()
          weight = data ? Number(data.weight_kg) : null
        }
        list.push({ ...p, weightShared: shared, weight })
      }
      setMembers(list)
    })()
  }, [me.id, date])

  return (
    <>
      <TopBar title="가족" onBack={back} />
      {members === null && <div className="note">불러오는 중…</div>}
      {members?.length === 0 && <div className="note">아직 다른 가족이 없어요. 설정에서 초대코드를 만들어 보내세요.</div>}
      {members?.map(m => (
        <div className="card plain" key={m.id}>
          <div className="row"><h2>{m.nickname}</h2><span className="note">오늘</span></div>
          <div className="row"><span>몸무게</span>
            {m.weightShared ? <b>{m.weight === null ? '기록 없음' : m.weight + ' kg'}</b> : <span className="lock">{LOCK}</span>}
          </div>
        </div>
      ))}
    </>
  )
}

const FLAGS: [string, string][] = [
  ['weight', '몸무게'], ['body_comp', '체성분'], ['diet_detail', '식단 상세'], ['diet_stats', '식단 통계'],
  ['workout_detail', '운동 상세'], ['workout_stats', '운동 통계'], ['profile_info', '기본정보'], ['daily_notes', '메모'],
]

function Settings({ me, onChange, back, go }: { me: Profile; onChange: () => void; back: () => void; go: (v: View) => void }) {
  const [flags, setFlags] = useState<Record<string, boolean> | null>(null)
  const [nick, setNick] = useState(me.nickname)
  const [code, setCode] = useState(''); const [msg, setMsg] = useState('')

  useEffect(() => {
    supabase.from('sharing_settings').select('*').eq('user_id', me.id).maybeSingle().then(({ data }) => setFlags(data ?? {}))
  }, [me.id])

  async function toggle(k: string, v: boolean) {
    setFlags(f => ({ ...f, [k]: v }))
    const { error } = await supabase.from('sharing_settings').update({ [k]: v }).eq('user_id', me.id)
    if (error) { setMsg(error.message); setFlags(f => ({ ...f, [k]: !v })) }
  }
  async function saveNick() {
    const { error } = await supabase.from('profiles').update({ nickname: nick.trim() }).eq('id', me.id)
    setMsg(error ? error.message : '저장했어요'); onChange()
  }
  async function invite() {
    const { data, error } = await supabase.rpc('create_invite')
    if (error) setMsg(error.message); else { setCode(data as string); setMsg('') }
  }

  return (
    <>
      <TopBar title="설정" onBack={back} />
      <InstallCard />
      <div className="card plain">
        <h2>기록 내보내기</h2>
        <div className="note">식단·운동·체중·메모를 ZIP 파일로 만들어 메일로 보내요. PC에서 AI에게 분석을 맡길 때 쓰는 파일이에요.</div>
        <button className="btn dark" onClick={() => go('export')}>AI 분석용 기록 내보내기</button>
      </div>
      <div className="card plain">
        <h2>AI 분석 결과</h2>
        <div className="note">AI가 알려준 분석 결과를 붙여넣어 저장하고, 날짜별로 다시 볼 수 있어요. 가족에게 공개할지는 결과마다 고를 수 있어요.</div>
        <button className="btn dark" onClick={() => go('ai')}>AI 분석 결과 보기·저장</button>
      </div>
      <AdminMailCard me={me} />
      <div className="card plain">
        <h2>닉네임</h2>
        <div className="row"><input className="field" aria-label="닉네임" value={nick} onChange={e => setNick(e.target.value)} /><button className="btn sm" onClick={saveNick}>저장</button></div>
      </div>
      <div className="card plain">
        <h2>가족에게 공개 (기본은 비공개)</h2>
        {FLAGS.map(([k, n]) => (
          <label className="toggle" key={k}><span>{n}</span>
            <input type="checkbox" checked={!!flags?.[k]} disabled={!flags} onChange={e => toggle(k, e.target.checked)} />
          </label>
        ))}
      </div>
      <div className="card plain">
        <h2>가족 초대</h2>
        <button className="btn" onClick={invite}>초대코드 만들기 (3일, 1회용)</button>
        {code && <div className="huge">{code}</div>}
      </div>
      <div className="msg">{msg}</div>
      <button className="btn" onClick={() => supabase.auth.signOut()}>로그아웃</button>
    </>
  )
}
