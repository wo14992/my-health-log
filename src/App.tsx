import { useCallback, useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase, idToEmail, fmtDate, fmtLabel, addDays, korError, readCache, writeCache, clearCache } from './supabase'
import { MEALS, type Meal, type Profile } from './types'
import Food from './Food'
import Admin from './Admin'

type View = 'home' | 'food' | 'family' | 'settings'
const LOCK = '🔒 ! 이 기록은 저만 알고 있을래요!'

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
  const [session, setSession] = useState<Session | null>(null)
  const [ready, setReady] = useState(false)
  const [me, setMe] = useState<Profile | null | undefined>(undefined)
  const [view, setView] = useState<View>('home')
  const [date, setDate] = useState(fmtDate(new Date()))
  const [meal, setMeal] = useState<Meal>('breakfast')

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); setReady(true) })
    const { data } = supabase.auth.onAuthStateChange((e, s) => { if (e === 'SIGNED_OUT') { clearCache(); setMe(undefined) } setSession(s) })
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

  const go = (v: View, m?: Meal) => { if (m) setMeal(m); setView(v) }

  let phone
  if (!ready || (session && me === undefined)) phone = <div className="app center"><h1>MY HEALTH LOG</h1></div>
  else if (!session) phone = <div className="app"><Auth /></div>
  else if (me === null || me === undefined) phone = <div className="app"><Onboarding onDone={loadMe} /></div>
  else phone = (
    <div className="app">
      <div className="main">
        {view === 'home' && <Home me={me} date={date} setDate={setDate} go={go} />}
        {view === 'food' && <Food me={me} date={date} setDate={setDate} meal={meal} setMeal={setMeal} />}
        {view === 'family' && <Family me={me} />}
        {view === 'settings' && <Settings me={me} onChange={loadMe} />}
      </div>
      <div className="nav">
        {([['home', '홈'], ['food', '식단'], ['family', '가족'], ['settings', '설정']] as [View, string][]).map(([t, n]) => (
          <button key={t} className={view === t ? 'on' : ''} onClick={() => setView(t)}>{n}</button>
        ))}
      </div>
    </div>
  )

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
      <h2>{fmtLabel(date)} {isToday && <span className="pill">오늘</span>}</h2>
      <button className="btn sm" aria-label="다음날" onClick={() => setDate(addDays(date, 1))}>›</button>
    </div>
  )
}

type Sum = Record<Meal, { n: number; kcal: number; skipped: boolean }>
type MealRow = { meal_type: Meal; skipped: boolean; meal_items: { kcal_per_serving: number; servings: number }[] }
const emptySum = (): Sum => ({ breakfast: { n: 0, kcal: 0, skipped: false }, lunch: { n: 0, kcal: 0, skipped: false }, dinner: { n: 0, kcal: 0, skipped: false }, snack: { n: 0, kcal: 0, skipped: false } })

function Home({ me, date, setDate, go }: { me: Profile; date: string; setDate: (d: string) => void; go: (v: View, m?: Meal) => void }) {
  const key = `home:${me.id}:${date}`
  const c = readCache<{ saved: number | null; w: number; sum: Sum }>(key)
  const [saved, setSaved] = useState<number | null>(c ? c.saved : null)
  const [w, setW] = useState(c ? c.w : 60)
  const [sum, setSum] = useState<Sum>(c ? c.sum : emptySum())
  const [open, setOpen] = useState(false)
  const [msg, setMsg] = useState('')

  const load = useCallback(async () => {
    const [wr, mr] = await Promise.all([
      supabase.from('body_weights').select('date,weight_kg').eq('user_id', me.id).lte('date', date)
        .order('date', { ascending: false }).limit(1).maybeSingle(),
      supabase.from('meals').select('meal_type,skipped,meal_items(kcal_per_serving,servings)').eq('user_id', me.id).eq('date', date),
    ])
    const s = emptySum()
    for (const r of (mr.data ?? []) as MealRow[]) {
      s[r.meal_type] = { n: r.meal_items.length, skipped: r.skipped, kcal: r.meal_items.reduce((a, i) => a + Number(i.kcal_per_serving) * Number(i.servings), 0) }
    }
    const sv = wr.data && wr.data.date === date ? Number(wr.data.weight_kg) : null
    const ww = wr.data ? Number(wr.data.weight_kg) : 60
    setSaved(sv); setW(ww); setSum(s); writeCache(key, { saved: sv, w: ww, sum: s })
  }, [me.id, date, key])

  useEffect(() => {
    const cc = readCache<{ saved: number | null; w: number; sum: Sum }>(key)
    if (cc) { setSaved(cc.saved); setW(cc.w); setSum(cc.sum) } else { setSaved(null); setSum(emptySum()) }
    load()
  }, [key, load])

  const add = (v: number) => setW(x => Math.max(1, Math.round((x + v) * 10) / 10))
  async function save() {
    setMsg('')
    const { error } = await supabase.from('body_weights').upsert({ date, weight_kg: w }, { onConflict: 'user_id,date' })
    if (error) setMsg('저장하지 못했어요: ' + error.message); else { setOpen(false); load() }
  }
  async function skip(m: Meal) {
    await supabase.from('meals').upsert({ date, meal_type: m, skipped: !sum[m].skipped }, { onConflict: 'user_id,date,meal_type' })
    load()
  }
  const dayKcal = Math.round(MEALS.reduce((a, [k]) => a + sum[k].kcal, 0))

  return (
    <>
      <div className="row"><b>MY HEALTH LOG</b><span className="note">{me.nickname}</span></div>
      <DateBar date={date} setDate={setDate} />
      <div className="card navy">
        <div className="row"><h2>먹었어요</h2><b>{dayKcal} kcal</b></div>
        <div className="grid2">
          {MEALS.map(([k, n, icon]) => (
            <div className="meal2" key={k}>
              <button className="mealtop" onClick={() => go('food', k)} aria-label={n + ' 기록'}><span>{icon} {n}</span><span className="plus">＋</span></button>
              <div className="mealsum">{sum[k].n > 0 ? `${Math.round(sum[k].kcal)} kcal` : sum[k].skipped ? '안 먹었어요 ✓' : '기록 전'}</div>
              {sum[k].n === 0 && <button className="skip" onClick={() => skip(k)}>{sum[k].skipped ? '되돌리기' : '안 먹었어요'}</button>}
            </div>
          ))}
        </div>
      </div>
      <div className="card peach">
        <div className="row"><h2>나의 체중</h2><span className="big">{saved ?? '--'} kg</span></div>
        <button className="btn white" onClick={() => { setMsg(''); setOpen(true) }}>{saved === null ? '기록하기' : '수정하기'}</button>
      </div>
      <div className="card green">
        <div className="row"><h2>나의 운동</h2><span className="big">0 kcal</span></div>
        <div className="note" style={{ color: '#DDEBDD' }}>운동 기록은 다음 단계에서 열려요</div>
      </div>
      {open && (
        <div className="sheet" role="dialog" aria-label="체중 입력">
          <div className="row"><h2>체중 입력</h2><button className="btn sm" onClick={() => setOpen(false)}>✕</button></div>
          <div className="huge">{w.toFixed(1)} kg</div>
          <div className="grid4">
            {[-1, -0.1, 0.1, 1].map(v => <button key={v} className="btn" onClick={() => add(v)}>{v > 0 ? '+' : '−'}{Math.abs(v)}</button>)}
          </div>
          <div className="msg">{msg}</div>
          <button className="btn dark" onClick={save}>완료</button>
        </div>
      )}
    </>
  )
}

function Family({ me }: { me: Profile }) {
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
      <h1>가족</h1>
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
  ['workout_detail', '운동 상세'], ['workout_stats', '운동 통계'], ['profile_info', '기본정보'],
]

function Settings({ me, onChange }: { me: Profile; onChange: () => void }) {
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
      <h1>설정</h1>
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
