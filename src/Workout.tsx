import { useCallback, useEffect, useState } from 'react'
import { supabase, fmtLabel, estKcalW, effMinutes, pageAll } from './supabase'
import { TopBar, DateBanner } from './ui'
import { useDirty } from './dirty'
import { useFavs, norm, dupMsg } from './fav'
import type { Profile } from './types'

type RT = 'weight_reps' | 'reps' | 'duration' | 'duration_distance'
type Ex = { id: string; name: string; category: string; record_type: RT; met: number | null; memo: string | null; family_fav: boolean }
type SetDb = { set_no: number; weight_kg: number | null; reps: number | null }
type EntryRow = { id: string; exercise_id: string | null; name: string; duration_sec: number | null; distance_m: number | null; workout_sets: SetDb[]; exercises: { met: number | null; record_type: RT } | null }
type SetIn = { kg: string; reps: string }
type Draft = { sets: SetIn[]; dur: string; dist: string }
type Form = { init?: Ex; name?: string }

const CATS = ['가슴', '등', '하체', '어깨', '팔', '코어', '유산소', '기타']
const TYPES: [RT, string][] = [['weight_reps', '중량·횟수'], ['reps', '횟수만'], ['duration', '시간'], ['duration_distance', '시간·거리']]
const typeName = (t: RT) => TYPES.find(x => x[0] === t)![1]
const N = (s: string) => (s.trim() === '' || isNaN(Number(s)) ? null : Number(s))
const clean = (s: string) => s.replace(/[^0-9.]/g, '')
const toSets = (a: SetDb[]): SetIn[] => [...a].sort((x, y) => x.set_no - y.set_no).map(s => ({ kg: s.weight_kg != null ? String(s.weight_kg) : '', reps: s.reps != null ? String(s.reps) : '' }))
const snap = (e: EntryRow): Draft => ({ sets: toSets(e.workout_sets).length ? toSets(e.workout_sets) : [{ kg: '', reps: '' }],
  dur: e.duration_sec ? String(Math.round(e.duration_sec / 60)) : '', dist: e.distance_m ? String(e.distance_m / 1000) : '' })

export default function Workout({ me, date, back }: { me: Profile; date: string; back: () => void }) {
  const [exs, setExs] = useState<Ex[]>([])
  const [sid, setSid] = useState<string | null>(null)
  const [entries, setEntries] = useState<EntryRow[]>([])
  const [dur, setDur] = useState('')
  const [savedDur, setSavedDur] = useState('')
  const [kg, setKg] = useState<number | null>(null)
  const [rest, setRest] = useState(false)
  const [q, setQ] = useState('')
  const [form, setForm] = useState<Form | null>(null)
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const favs = useFavs('exercise', me.id)

  const load = useCallback(async () => {
    const [e, s, w, d] = await Promise.all([
      pageAll<Ex>((a, b) => supabase.from('exercises').select('*').eq('hidden', false).order('name').order('id').range(a, b)),
      supabase.from('workout_sessions').select('id,duration_min,workout_entries(id,exercise_id,name,duration_sec,distance_m,workout_sets(set_no,weight_kg,reps),exercises(met,record_type))')
        .eq('user_id', me.id).eq('date', date).limit(1).maybeSingle(),
      supabase.from('body_weights').select('weight_kg').eq('user_id', me.id).lte('date', date).order('date', { ascending: false }).limit(1).maybeSingle(),
      supabase.from('workout_days').select('status').eq('user_id', me.id).eq('date', date).maybeSingle(),
    ])
    setExs(e)
    const row = s.data as { id: string; duration_min: number | null; workout_entries: EntryRow[] } | null
    setSid(row?.id ?? null); setEntries(row?.workout_entries ?? []); setDur(row?.duration_min ? String(row.duration_min) : ''); setSavedDur(row?.duration_min ? String(row.duration_min) : '')
    setKg(w.data ? Number(w.data.weight_kg) : null); setRest(d.data?.status === 'rest')
  }, [me.id, date])
  useEffect(() => { load() }, [load])

  async function run(fn: () => Promise<unknown>) {
    setBusy(true); setMsg('')
    try { await fn() } catch (e) { setMsg('저장하지 못했어요: ' + dupMsg((e as Error).message)) }
    await load(); setBusy(false)
  }
  async function ensureSession(minutes?: number | null) {
    if (sid) return sid
    const { data, error } = await supabase.from('workout_sessions').insert({ date, duration_min: minutes ?? null }).select('id').single()
    if (error) throw error
    return data.id as string
  }
  const markDone = async () => { const w = await supabase.from('workout_days').upsert({ date, status: 'done' }, { onConflict: 'user_id,date' }); if (w.error) throw w.error }

  type Prev = { duration_sec: number | null; distance_m: number | null; workout_sets: SetDb[]; workout_sessions: { date: string } }
  const fetchPrev = async (exId: string): Promise<Prev | undefined> => {
    const { data } = await supabase.from('workout_entries')
      .select('duration_sec,distance_m,workout_sets(set_no,weight_kg,reps),workout_sessions!inner(date)')
      .eq('user_id', me.id).eq('exercise_id', exId).lt('workout_sessions.date', date).limit(20)
    return ((data ?? []) as unknown as Prev[]).sort((a, b) => b.workout_sessions.date.localeCompare(a.workout_sessions.date))[0]
  }
  const loadPrev = async (e: EntryRow): Promise<Draft | null> => {
    if (!e.exercise_id) return null
    const p = await fetchPrev(e.exercise_id); if (!p) return null
    const sets = toSets(p.workout_sets)
    return { sets: sets.length ? sets : [{ kg: '', reps: '' }], dur: p.duration_sec ? String(Math.round(p.duration_sec / 60)) : '', dist: p.distance_m ? String(p.distance_m / 1000) : '' }
  }
  // 운동 추가: 이전 기록이 있으면 그대로 채워서 바로 카드로 담김
  const addEx = (x: Ex) => run(async () => {
    if (entries.some(e => e.exercise_id === x.id)) throw new Error('이미 담은 운동이에요')
    const prev = await fetchPrev(x.id)
    const id = await ensureSession()
    const r = await supabase.from('workout_entries').insert({ session_id: id, exercise_id: x.id, name: x.name,
      duration_sec: prev?.duration_sec ?? null, distance_m: prev?.distance_m ?? null }).select('id').single()
    if (r.error) throw r.error
    if (prev?.workout_sets.length) {
      const s = await supabase.from('workout_sets').insert(prev.workout_sets.map(p => ({ entry_id: r.data.id, set_no: p.set_no, weight_kg: p.weight_kg, reps: p.reps })))
      if (s.error) throw s.error
    }
    await markDone(); setQ('')
  })
  const saveEntry = (e: EntryRow, t: RT, d: Draft) => run(async () => {
    const u = await supabase.from('workout_entries').update({ duration_sec: N(d.dur) && N(d.dur)! > 0 ? Math.round(N(d.dur)! * 60) : null,
      distance_m: t === 'duration_distance' && N(d.dist) ? Math.round(N(d.dist)! * 1000) : null }).eq('id', e.id)
    if (u.error) throw u.error
    const del = await supabase.from('workout_sets').delete().eq('entry_id', e.id); if (del.error) throw del.error
    if (t === 'weight_reps' || t === 'reps') {
      const rows = d.sets.filter(s => N(s.reps) !== null || N(s.kg) !== null).map((s, i) => ({ entry_id: e.id, set_no: i + 1, weight_kg: t === 'weight_reps' ? N(s.kg) : null, reps: N(s.reps) }))
      if (rows.length) { const r = await supabase.from('workout_sets').insert(rows); if (r.error) throw r.error }
    }
  })
  const delEntry = (e: EntryRow) => run(async () => {
    const r = await supabase.from('workout_entries').delete().eq('id', e.id); if (r.error) throw r.error
    if (entries.length <= 1 && sid) { await supabase.from('workout_sessions').delete().eq('id', sid); await supabase.from('workout_days').delete().eq('date', date) }
  })
  const saveDur = (v: string) => run(async () => {
    const m = N(v); if (m !== null && m <= 0) return
    if (!sid && m === null) return
    const id = await ensureSession(m)
    const { error } = await supabase.from('workout_sessions').update({ duration_min: m === null ? null : Math.round(m) }).eq('id', id)
    if (error) throw error
  })
  const toggleRest = () => run(async () => {
    const r = rest ? await supabase.from('workout_days').delete().eq('date', date) : await supabase.from('workout_days').upsert({ date, status: 'rest' }, { onConflict: 'user_id,date' })
    if (r.error) throw r.error
  })

  useDirty('dur', !entries.some(e => e.duration_sec && e.duration_sec > 0) && dur !== savedDur, () => saveDur(dur))
  const key = norm(q)
  const results = key ? exs.filter(x => norm(x.name).includes(key)).sort((a, b) => Number(norm(b.name).startsWith(key)) - Number(norm(a.name).startsWith(key))).slice(0, 20) : []
  const exact = exs.some(x => norm(x.name) === key)
  const mine = exs.filter(x => favs.ids.has(x.id)); const fam = exs.filter(x => x.family_fav)

  if (form) return <ExerciseForm form={form} exs={exs} onBack={() => setForm(null)} onSaved={async (x, isNew) => { setForm(null); if (x && isNew) await addEx(x); else await load() }} />

  const hasEntryTime = entries.some(e => e.duration_sec && e.duration_sec > 0)
  const minutes = effMinutes(entries, N(dur))
  const kcal = estKcalW(entries.map(e => ({ met: e.exercises?.met ?? null, sec: e.duration_sec })), minutes, kg)
  const why = entries.length === 0 ? '' : !minutes ? '운동 시간을 입력하면 소모 칼로리가 계산돼요' : kg === null ? '체중을 먼저 기록하면 계산돼요' : entries.some(e => e.exercises?.met == null) ? '강도(MET) 정보가 없는 운동이 있어 계산할 수 없어요' : ''
  const favRow = (x: Ex, k: string) => (
    <div className="prow" key={k + x.id}>
      <button className="rowmain" disabled={busy} onClick={() => addEx(x)}><div className="t">{x.name}</div><div className="cap">{x.category} · {typeName(x.record_type)}</div></button>
      {entries.some(e => e.exercise_id === x.id) && <span className="cap">담음 ✓</span>}
    </div>
  )

  return (
    <>
      <TopBar title="운동 기록" onBack={back} />
      <DateBanner date={date} />
      <div className="searchbox">
        <span className="sico" aria-hidden>🔍</span>
        <input aria-label="운동 검색" placeholder="어떤 운동을 하셨나요?" value={q} onChange={e => setQ(e.target.value)} />
        {q && <button className="clear" aria-label="지우기" onClick={() => setQ('')}>✕</button>}
      </div>
      {key && (
        <div className="panel">
          {results.map(x => (
            <div className="prow" key={x.id}>
              <button className="rowmain" disabled={busy} onClick={() => addEx(x)}><div className="t">{x.name}</div><div className="cap">{x.category} · {typeName(x.record_type)}</div></button>
              <button className="mini ghost" aria-label="내 즐겨찾기" onClick={() => favs.toggle(x.id)}>{favs.ids.has(x.id) ? '★' : '☆'}</button>
              <button className="mini ghost" aria-label="수정" onClick={() => setForm({ init: x })}>✎</button>
            </div>
          ))}
          {!exact && <button className="prow tap addnew" onClick={() => setForm({ name: q.trim() })}>＋ ‘{q.trim()}’ 운동 추가</button>}
        </div>
      )}
      <details className="favs">
        <summary>★ 즐겨찾기 <span className="cap">내 {mine.length} · 가족 {fam.length}</span></summary>
        <div className="panel">
          <div className="sect">내 즐겨찾기</div>
          {mine.length === 0 && <div className="prow cap">검색 결과의 ☆를 누르면 여기에 모여요</div>}
          {mine.map(x => favRow(x, 'm'))}
          <div className="sect">가족 즐겨찾기</div>
          {fam.length === 0 && <div className="prow cap">운동 수정(✎)에서 ‘가족 즐겨찾기’를 켜면 모두 볼 수 있어요</div>}
          {fam.map(x => favRow(x, 'f'))}
        </div>
      </details>

      <div className="sect plainsect">오늘 한 운동 · {entries.length}개</div>
      {entries.length === 0 && <div className="empty">{rest ? '오늘은 쉬는 날로 기록되어 있어요 ✓' : '위 검색창에서 운동을 찾아 담아보세요'}</div>}
      {entries.map(e => <EntryCard key={e.id} e={e} busy={busy} onSave={saveEntry} onDelete={delEntry} onLoadPrev={loadPrev} />)}
      {entries.length === 0 && <div className="pfoot slim"><button className="btn out" disabled={busy} onClick={toggleRest}>{rest ? '휴식 취소' : '오늘은 쉬었어요'}</button></div>}
      {msg && <div className="msg">{msg}</div>}

      <div className="totalbar col">
        <div className="row">
          {hasEntryTime
            ? <span><span className="note">총 운동 시간 </span><span className="kc">{minutes}분</span> <span className="cap">(운동별 합산)</span></span>
            : <label className="row"><span className="note">총 운동 시간</span>
              <input className="inp sm" inputMode="numeric" aria-label="총 운동 시간(분)" value={dur} onChange={e => setDur(clean(e.target.value))} onBlur={() => saveDur(dur)} /><span className="cap">분</span></label>}
          <span className="kc">{kcal !== null ? `약 ${kcal} kcal` : '--'} <span className="cap">(추정)</span></span>
        </div>
        <div className="cap">{why || (hasEntryTime ? '운동별 시간을 모두 합친 값이에요. 소모 칼로리는 추정치예요' : '운동 카드에 시간을 적으면 자동으로 합산돼요. 소모 칼로리는 추정치예요')}</div>
      </div>
    </>
  )
}

function EntryCard({ e, busy, onSave, onDelete, onLoadPrev }: { e: EntryRow; busy: boolean; onSave: (e: EntryRow, t: RT, d: Draft) => Promise<void> | void; onDelete: (e: EntryRow) => void; onLoadPrev: (e: EntryRow) => Promise<Draft | null> }) {
  const t: RT = e.exercises?.record_type ?? (e.distance_m ? 'duration_distance' : e.duration_sec ? 'duration' : 'weight_reps')
  const init = snap(e)
  const sets = t === 'weight_reps' || t === 'reps'
  const hasData = e.workout_sets.length > 0 || !!e.duration_sec || !!e.distance_m
  const [d, setD] = useState<Draft>(init)
  const [open, setOpen] = useState(!hasData)          // 막 담은 운동은 펼쳐서, 기록이 있는 운동은 접어서 보여줌
  const [note, setNote] = useState('')
  const dirty = JSON.stringify(d) !== JSON.stringify(init)
  useDirty('entry:' + e.id, dirty, () => onSave(e, t, d))
  const setRow = (i: number, p: Partial<SetIn>) => setD({ ...d, sets: d.sets.map((s, j) => (j === i ? { ...s, ...p } : s)) })
  const filled = init.sets.filter(s => s.reps || s.kg).length
  const summary = [sets ? (filled ? `${filled}세트` : '') : (init.dist ? `${init.dist}km` : ''), init.dur ? `${init.dur}분` : ''].filter(Boolean).join(' · ') || '기록 전'
  async function prev() {
    const p = await onLoadPrev(e)
    if (!p) { setNote('이전에 같은 운동을 기록한 적이 없어요'); return }
    setD(p); setNote('지난 기록을 불러왔어요. 확인 후 저장하세요'); setOpen(true)
  }
  const expanded = open || dirty
  return (
    <div className={'ecard' + (dirty ? ' dirty' : '')}>
      <div className="row">
        <button className="ehead" aria-expanded={expanded} onClick={() => setOpen(!open)}>
          <span className="t">{e.name}</span><span className="cap">{expanded ? typeName(t) : summary}</span></button>
        <span className="cap">{dirty ? '저장 전' : hasData ? '저장됨 ✓' : ''}</span>
        <button className="exp" aria-label={expanded ? '접기' : '펼치기'} onClick={() => setOpen(!open)}>{expanded ? '▴' : '▾'}</button>
      </div>
      {expanded && <>
        {sets && d.sets.map((s, i) => (
          <div className="srow" key={i}>
            <span className="setno">{i + 1}세트</span>
            {t === 'weight_reps' && <><input className="inp sm" inputMode="decimal" aria-label={`${i + 1}세트 무게`} placeholder="무게" value={s.kg} onChange={ev => setRow(i, { kg: clean(ev.target.value) })} /><span className="cap">kg</span></>}
            <input className="inp sm" inputMode="numeric" aria-label={`${i + 1}세트 횟수`} placeholder="횟수" value={s.reps} onChange={ev => setRow(i, { reps: clean(ev.target.value) })} /><span className="cap">회</span>
            <span className="grow" />
            <button className="mini ghost" aria-label={`${i + 1}세트 삭제`} disabled={d.sets.length === 1} onClick={() => setD({ ...d, sets: d.sets.filter((_, j) => j !== i) })}>✕</button>
          </div>
        ))}
        {sets && <div className="srow"><span className="setno">시간</span><input className="inp sm" inputMode="decimal" aria-label={`${e.name} 운동 시간(분)`} placeholder="선택" value={d.dur} onChange={ev => setD({ ...d, dur: clean(ev.target.value) })} /><span className="cap">분 (선택)</span></div>}
        {!sets && <div className="srow"><span className="setno">시간</span><input className="inp sm" inputMode="decimal" aria-label="시간(분)" value={d.dur} onChange={ev => setD({ ...d, dur: clean(ev.target.value) })} /><span className="cap">분</span></div>}
        {t === 'duration_distance' && <div className="srow"><span className="setno">거리</span><input className="inp sm" inputMode="decimal" aria-label="거리(km)" value={d.dist} onChange={ev => setD({ ...d, dist: clean(ev.target.value) })} /><span className="cap">km</span></div>}
        {note && <div className="cap">{note}</div>}
        <div className="row">
          <div className="srow">
            {sets && <button className="btn out" onClick={() => setD({ ...d, sets: [...d.sets, { ...d.sets[d.sets.length - 1] }] })}>＋ 세트</button>}
            <button className="btn out" onClick={prev}>지난 기록</button>
          </div>
          <button className={'btn ' + (dirty ? 'dark' : 'out')} disabled={!dirty || busy} onClick={() => onSave(e, t, d)}>{dirty ? '저장' : '저장됨 ✓'}</button>
        </div>
        <button className="link danger" disabled={busy} onClick={() => onDelete(e)}>이 운동 삭제</button>
      </>}
    </div>
  )
}

function ExerciseForm({ form, exs, onBack, onSaved }: { form: Form; exs: Ex[]; onBack: () => void; onSaved: (x: Ex | null, isNew: boolean) => void }) {
  const init = form.init
  const [name, setName] = useState(init?.name ?? form.name ?? ''); const [cat, setCat] = useState(init?.category ?? '기타')
  const [type, setType] = useState<RT>(init?.record_type ?? 'weight_reps')
  const [met, setMet] = useState(init?.met != null ? String(init.met) : ''); const [lvl, setLvl] = useState(1)
  const [memo, setMemo] = useState(init?.memo ?? ''); const [fam, setFam] = useState(init?.family_fav ?? false); const [msg, setMsg] = useState('')
  const cardio = cat === '유산소'
  const presets = cardio ? [3.5, 7, 10] : [3, 3.5, 6]
  const pick = (c: string) => { setCat(c); if (!init) setType(c === '유산소' ? 'duration_distance' : 'weight_reps') }

  async function save() {
    if (!name.trim()) { setMsg('운동명을 입력해 주세요'); return }
    if (exs.some(x => x.id !== init?.id && norm(x.name) === norm(name))) { setMsg('이미 등록된 운동이에요: ' + name.trim()); return }
    const row = { name: name.trim(), category: cat, record_type: type, met: N(met) ?? (lvl >= 0 ? presets[lvl] : null), memo: memo.trim() || null, family_fav: fam }
    const r = init ? await supabase.from('exercises').update(row).eq('id', init.id).select('*').single() : await supabase.from('exercises').insert(row).select('*').single()
    if (r.error) setMsg('저장하지 못했어요: ' + dupMsg(r.error.message)); else onSaved(r.data as Ex, !init)
  }
  async function hide() {
    if (!init) return
    const { error } = await supabase.from('exercises').update({ hidden: true }).eq('id', init.id)
    if (error) setMsg(error.message); else onSaved(null, false)
  }
  return (
    <>
      <TopBar title={init ? '운동 수정' : '운동 추가'} onBack={onBack} />
      {!init && <div className="note">저장하면 가족 모두가 검색해서 쓸 수 있는 공용 운동 목록에 등록돼요.</div>}
      <div className="panel">
        <div className="phead"><h2>기본 정보</h2></div>
        <div className="pbody">
          <label className="lab">운동명<input className="inp" value={name} onChange={e => setName(e.target.value)} /></label>
          <div className="lab">분류<div className="chips flat">{CATS.map(c => <button key={c} className={'chip ' + (cat === c ? 'on' : '')} onClick={() => pick(c)}>{c}</button>)}</div></div>
          <div className="lab">기록 방식<div className="chips flat">{TYPES.map(([k, n]) => <button key={k} className={'chip ' + (type === k ? 'on' : '')} onClick={() => setType(k)}>{n}</button>)}</div></div>
          {type === 'weight_reps' && /푸쉬업|푸시업|풀업|턱걸이|딥스|플랭크|런지|버피|크런치|싯업|레그레이즈|마운틴|점핑잭/.test(name) && (
            <div className="note">맨몸 운동이라면 무게 칸이 필요 없어요. <button className="link" onClick={() => setType(/플랭크/.test(name) ? 'duration' : 'reps')}>{/플랭크/.test(name) ? '‘시간’으로 바꾸기' : '‘횟수만’으로 바꾸기'}</button></div>
          )}
        </div>
      </div>
      <div className="panel">
        <div className="phead"><h2>강도·메모</h2><span className="cap">모두 선택 입력</span></div>
        <div className="pbody">
          {!init && <div className="chips flat"><button className={'chip ' + (lvl < 0 && !met ? 'on' : '')} onClick={() => { setLvl(-1); setMet('') }}>선택 안 함</button>{['가볍게', '보통', '힘들게'].map((n, i) => <button key={n} className={'chip ' + (lvl === i && !met ? 'on' : '')} onClick={() => { setLvl(i); setMet('') }}>{n} (MET {presets[i]})</button>)}</div>}
          <label className="lab">MET {init ? '' : '직접 입력 (선택)'}<input className="inp" inputMode="decimal" value={met} onChange={e => setMet(clean(e.target.value))} /></label>
          <label className="lab">메모 (가족에게 보여요)<input className="inp" value={memo} onChange={e => setMemo(e.target.value)} /></label>
          <label className="toggle"><span>가족 즐겨찾기에 올리기</span><input type="checkbox" checked={fam} onChange={e => setFam(e.target.checked)} /></label>
        </div>
      </div>
      {msg && <div className="msg">{msg}</div>}
      <div className="grid2"><button className="btn out" onClick={onBack}>취소</button><button className="btn dark" onClick={save}>{init ? '저장' : '저장하고 담기'}</button></div>
      {init && <button className="btn out" onClick={hide}>공용 목록에서 숨기기</button>}
    </>
  )
}
