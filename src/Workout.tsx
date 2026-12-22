import { useCallback, useEffect, useState } from 'react'
import { supabase, fmtLabel, estKcal } from './supabase'
import { TopBar } from './ui'
import type { Profile } from './types'

type RT = 'weight_reps' | 'reps' | 'duration' | 'duration_distance'
type Ex = { id: string; name: string; category: string; record_type: RT; met: number | null; memo: string | null }
type EntryRow = { id: string; exercise_id: string | null; name: string; duration_sec: number | null; distance_m: number | null
  workout_sets: { set_no: number; weight_kg: number | null; reps: number | null }[]; exercises: { met: number | null; record_type: RT } | null }
type SetIn = { kg: string; reps: string }
type Editor = { entryId?: string; exId: string | null; name: string; type: RT; sets: SetIn[]; dur: string; dist: string; prev: string }

const CATS = ['가슴', '등', '하체', '어깨', '팔', '코어', '유산소', '기타']
const TYPES: [RT, string][] = [['weight_reps', '중량·횟수'], ['reps', '횟수만'], ['duration', '시간'], ['duration_distance', '시간·거리']]
const N = (s: string) => (s.trim() === '' || isNaN(Number(s)) ? null : Number(s))
const clean = (s: string) => s.replace(/[^0-9.]/g, '')

export const summarize = (e: EntryRow) => {
  const t = e.exercises?.record_type
  const sets = [...e.workout_sets].sort((a, b) => a.set_no - b.set_no)
  if (t === 'duration_distance' || e.distance_m) return `${e.distance_m ? e.distance_m / 1000 + 'km · ' : ''}${Math.round((e.duration_sec ?? 0) / 60)}분`
  if (t === 'duration') return `${Math.round((e.duration_sec ?? 0) / 60)}분`
  if (sets.some(s => s.weight_kg != null)) return sets.map(s => `${s.weight_kg}×${s.reps}`).join(', ')
  return sets.map(s => `${s.reps}회`).join(', ')
}

export default function Workout({ me, date, back }: { me: Profile; date: string; back: () => void }) {
  const [exs, setExs] = useState<Ex[]>([])
  const [sid, setSid] = useState<string | null>(null)
  const [entries, setEntries] = useState<EntryRow[]>([])
  const [dur, setDur] = useState('')
  const [kg, setKg] = useState<number | null>(null)
  const [rest, setRest] = useState(false)
  const [cat, setCat] = useState('전체')
  const [mode, setMode] = useState<'list' | 'edit' | 'new'>('list')
  const [ed, setEd] = useState<Editor | null>(null)
  const [msg, setMsg] = useState('')

  const load = useCallback(async () => {
    const [e, s, w, d] = await Promise.all([
      supabase.from('exercises').select('*').eq('hidden', false).order('name'),
      supabase.from('workout_sessions').select('id,duration_min,workout_entries(id,exercise_id,name,duration_sec,distance_m,workout_sets(set_no,weight_kg,reps),exercises(met,record_type))')
        .eq('user_id', me.id).eq('date', date).limit(1).maybeSingle(),
      supabase.from('body_weights').select('weight_kg').eq('user_id', me.id).lte('date', date).order('date', { ascending: false }).limit(1).maybeSingle(),
      supabase.from('workout_days').select('status').eq('user_id', me.id).eq('date', date).maybeSingle(),
    ])
    setExs((e.data ?? []) as Ex[])
    const row = s.data as { id: string; duration_min: number | null; workout_entries: EntryRow[] } | null
    setSid(row?.id ?? null); setEntries(row?.workout_entries ?? []); setDur(row?.duration_min ? String(row.duration_min) : '')
    setKg(w.data ? Number(w.data.weight_kg) : null); setRest(d.data?.status === 'rest')
  }, [me.id, date])
  useEffect(() => { load() }, [load])

  async function ensureSession(minutes?: number | null) {
    if (sid) return sid
    const { data, error } = await supabase.from('workout_sessions').insert({ date, duration_min: minutes ?? null }).select('id').single()
    if (error) throw error
    return data.id as string
  }
  async function run(fn: () => Promise<void>) {
    setMsg('')
    try { await fn() } catch (e) { setMsg('저장하지 못했어요: ' + (e as Error).message) }
    await load()
  }
  const saveDur = (v: string) => run(async () => {
    const m = N(v); if (m !== null && m <= 0) return
    if (!sid && m === null) return
    const id = await ensureSession(m)
    const { error } = await supabase.from('workout_sessions').update({ duration_min: m === null ? null : Math.round(m) }).eq('id', id)
    if (error) throw error
  })
  const toggleRest = () => run(async () => {
    if (entries.length > 0) throw new Error('운동 기록이 있는 날은 휴식으로 바꿀 수 없어요')
    const r = rest ? await supabase.from('workout_days').delete().eq('date', date)
      : await supabase.from('workout_days').upsert({ date, status: 'rest' }, { onConflict: 'user_id,date' })
    if (r.error) throw r.error
  })

  async function openNew(x: Ex) {
    const { data } = await supabase.from('workout_entries')
      .select('duration_sec,distance_m,workout_sets(set_no,weight_kg,reps),workout_sessions!inner(date)')
      .eq('user_id', me.id).eq('exercise_id', x.id).lt('workout_sessions.date', date).limit(20)
    type Prev = { duration_sec: number | null; distance_m: number | null; workout_sets: { set_no: number; weight_kg: number | null; reps: number | null }[]; workout_sessions: { date: string } }
    const prev = ((data ?? []) as unknown as Prev[]).sort((a, b) => b.workout_sessions.date.localeCompare(a.workout_sessions.date))[0]
    const sets = prev ? [...prev.workout_sets].sort((a, b) => a.set_no - b.set_no).map(s => ({ kg: s.weight_kg != null ? String(s.weight_kg) : '', reps: s.reps != null ? String(s.reps) : '' })) : []
    const pe = prev ? summarize({ id: '', exercise_id: x.id, name: x.name, duration_sec: prev.duration_sec, distance_m: prev.distance_m, workout_sets: prev.workout_sets, exercises: { met: x.met, record_type: x.record_type } }) : ''
    setEd({ exId: x.id, name: x.name, type: x.record_type, sets: sets.length ? sets : [{ kg: '', reps: '' }],
      dur: prev?.duration_sec ? String(Math.round(prev.duration_sec / 60)) : '', dist: prev?.distance_m ? String(prev.distance_m / 1000) : '',
      prev: prev ? `이전 기록(${prev.workout_sessions.date.slice(5)}): ${pe}` : '' })
    setMode('edit')
  }
  function openEdit(e: EntryRow) {
    const type = e.exercises?.record_type ?? (e.distance_m ? 'duration_distance' : e.duration_sec ? 'duration' : 'weight_reps')
    const sets = [...e.workout_sets].sort((a, b) => a.set_no - b.set_no).map(s => ({ kg: s.weight_kg != null ? String(s.weight_kg) : '', reps: s.reps != null ? String(s.reps) : '' }))
    setEd({ entryId: e.id, exId: e.exercise_id, name: e.name, type, sets: sets.length ? sets : [{ kg: '', reps: '' }],
      dur: e.duration_sec ? String(Math.round(e.duration_sec / 60)) : '', dist: e.distance_m ? String(e.distance_m / 1000) : '', prev: '' })
    setMode('edit')
  }
  const saveEntry = () => run(async () => {
    if (!ed) return
    const id = await ensureSession()
    const hasDur = ed.type === 'duration' || ed.type === 'duration_distance'
    const base = { name: ed.name, exercise_id: ed.exId,
      duration_sec: hasDur && N(ed.dur) ? Math.round(N(ed.dur)! * 60) : null,
      distance_m: ed.type === 'duration_distance' && N(ed.dist) ? Math.round(N(ed.dist)! * 1000) : null }
    let eid = ed.entryId
    if (eid) {
      const r = await supabase.from('workout_entries').update(base).eq('id', eid); if (r.error) throw r.error
      const d = await supabase.from('workout_sets').delete().eq('entry_id', eid); if (d.error) throw d.error
    } else {
      const r = await supabase.from('workout_entries').insert({ ...base, session_id: id }).select('id').single()
      if (r.error) throw r.error; eid = r.data.id as string
    }
    if (ed.type === 'weight_reps' || ed.type === 'reps') {
      const rows = ed.sets.filter(s => N(s.reps) !== null).map((s, i) => ({ entry_id: eid, set_no: i + 1, weight_kg: ed.type === 'weight_reps' ? N(s.kg) : null, reps: N(s.reps) }))
      if (rows.length) { const r = await supabase.from('workout_sets').insert(rows); if (r.error) throw r.error }
    }
    const w = await supabase.from('workout_days').upsert({ date, status: 'done' }, { onConflict: 'user_id,date' }); if (w.error) throw w.error
    setMode('list'); setEd(null)
  })
  const delEntry = () => run(async () => {
    if (!ed?.entryId) return
    const r = await supabase.from('workout_entries').delete().eq('id', ed.entryId); if (r.error) throw r.error
    if (entries.length <= 1 && sid) {
      await supabase.from('workout_sessions').delete().eq('id', sid); await supabase.from('workout_days').delete().eq('date', date)
    }
    setMode('list'); setEd(null)
  })

  if (mode === 'new') return <ExerciseForm onBack={() => setMode('list')} onSaved={async () => { setMode('list'); await load() }} />

  if (mode === 'edit' && ed) {
    const upd = (p: Partial<Editor>) => setEd({ ...ed, ...p })
    const setRow = (i: number, p: Partial<SetIn>) => upd({ sets: ed.sets.map((s, j) => (j === i ? { ...s, ...p } : s)) })
    return (
      <>
        <TopBar title={ed.name} onBack={() => { setMode('list'); setEd(null) }} />
        {ed.prev && <div className="panel"><div className="prow cap">{ed.prev}</div></div>}
        <div className="panel">
          <div className="phead"><h2>오늘 기록</h2><span className="cap">숫자를 직접 입력하세요</span></div>
          {(ed.type === 'weight_reps' || ed.type === 'reps') && ed.sets.map((s, i) => (
            <div className="prow" key={i}>
              <span className="setno">{i + 1}세트</span>
              {ed.type === 'weight_reps' && <><input className="inp sm" inputMode="decimal" aria-label={`${i + 1}세트 무게`} value={s.kg} onChange={e => setRow(i, { kg: clean(e.target.value) })} /><span className="cap">kg</span></>}
              <input className="inp sm" inputMode="numeric" aria-label={`${i + 1}세트 횟수`} value={s.reps} onChange={e => setRow(i, { reps: clean(e.target.value) })} /><span className="cap">회</span>
              <span className="grow" />
              <button className="mini ghost" aria-label="세트 삭제" disabled={ed.sets.length === 1} onClick={() => upd({ sets: ed.sets.filter((_, j) => j !== i) })}>✕</button>
            </div>
          ))}
          {(ed.type === 'duration' || ed.type === 'duration_distance') && (
            <div className="prow"><span className="setno">시간</span><input className="inp sm" inputMode="decimal" aria-label="운동 시간(분)" value={ed.dur} onChange={e => upd({ dur: clean(e.target.value) })} /><span className="cap">분</span></div>
          )}
          {ed.type === 'duration_distance' && (
            <div className="prow"><span className="setno">거리</span><input className="inp sm" inputMode="decimal" aria-label="거리(km)" value={ed.dist} onChange={e => upd({ dist: clean(e.target.value) })} /><span className="cap">km</span></div>
          )}
          {(ed.type === 'weight_reps' || ed.type === 'reps') && (
            <div className="pfoot"><button className="btn out" onClick={() => upd({ sets: [...ed.sets, { ...ed.sets[ed.sets.length - 1] }] })}>＋ 세트 추가 (위와 같게)</button></div>
          )}
        </div>
        {msg && <div className="msg">{msg}</div>}
        <button className="btn dark" onClick={saveEntry}>{ed.entryId ? '수정 저장' : '목록에 담기'}</button>
        {ed.entryId && <button className="btn out" onClick={delEntry}>이 운동 삭제</button>}
      </>
    )
  }

  const minutes = N(dur)
  const kcal = estKcal(entries.map(e => e.exercises?.met), minutes, kg)
  const why = entries.length === 0 ? '' : !minutes ? '운동 시간을 입력하면 소모 칼로리가 계산돼요' : kg === null ? '체중을 먼저 기록하면 계산돼요' : entries.some(e => e.exercises?.met == null) ? '운동의 강도(MET) 정보가 없어 계산할 수 없어요' : ''
  const shown = exs.filter(x => cat === '전체' || x.category === cat)

  return (
    <>
      <TopBar title="운동 기록" onBack={back} right={<span className="cap">{fmtLabel(date)}</span>} />
      <div className="panel sum">
        <div className="cap">오늘 운동</div>
        <div className="kcalbig">{minutes ? minutes + '분' : '--'} <span>{kcal !== null ? `· 약 ${kcal} kcal (추정)` : ''}</span></div>
        {why && <div className="cap">{why}</div>}
        <div className="cap">소모 칼로리는 정확한 측정값이 아닌 추정치예요</div>
      </div>

      <div className="panel">
        <div className="phead"><h2>총 운동 시간</h2></div>
        <div className="prow">
          <input className="inp sm" inputMode="numeric" aria-label="총 운동 시간(분)" value={dur} onChange={e => setDur(clean(e.target.value))} onBlur={() => saveDur(dur)} /><span className="cap">분</span>
          <span className="grow" />
          {[20, 30, 40, 60].map(v => <button key={v} className="mini" onClick={() => { setDur(String(v)); saveDur(String(v)) }}>{v}</button>)}
        </div>
      </div>

      <div className="panel">
        <div className="phead"><h2>오늘 한 운동</h2><span className="cap">{entries.length}개</span></div>
        {entries.length === 0 && <div className="prow cap">{rest ? '오늘은 쉬는 날로 기록되어 있어요 ✓' : '아래에서 운동을 골라 담으세요'}</div>}
        {entries.map(e => (
          <button className="prow tap" key={e.id} onClick={() => openEdit(e)}>
            <div className="grow"><div className="t">{e.name}</div><div className="cap">{summarize(e)}</div></div><span className="cap">수정 ›</span>
          </button>
        ))}
        {entries.length === 0 && <div className="pfoot"><button className="btn out" onClick={toggleRest}>{rest ? '휴식 취소' : '오늘은 쉬었어요'}</button></div>}
        {msg && <div className="msg pad">{msg}</div>}
      </div>

      <div className="panel">
        <div className="phead"><h2>운동 고르기</h2><button className="link" onClick={() => setMode('new')}>＋ 새 운동</button></div>
        <div className="chips">{['전체', ...CATS].map(c => <button key={c} className={'chip ' + (cat === c ? 'on' : '')} onClick={() => setCat(c)}>{c}</button>)}</div>
        {shown.length === 0 && <div className="prow cap">{exs.length === 0 ? '등록된 운동이 없어요. ‘새 운동’으로 추가하세요.' : '이 분류의 운동이 없어요'}</div>}
        {shown.map(x => (
          <button className="prow tap" key={x.id} onClick={() => openNew(x)} aria-label={x.name + ' 담기'}>
            <div className="grow"><div className="t">{x.name}</div><div className="cap">{x.category} · {TYPES.find(t => t[0] === x.record_type)![1]}</div></div><span className="mini dark">＋</span>
          </button>
        ))}
      </div>
    </>
  )
}

function ExerciseForm({ onBack, onSaved }: { onBack: () => void; onSaved: () => void }) {
  const [name, setName] = useState(''); const [cat, setCat] = useState('가슴'); const [type, setType] = useState<RT>('weight_reps')
  const [lvl, setLvl] = useState(1); const [met, setMet] = useState(''); const [memo, setMemo] = useState(''); const [msg, setMsg] = useState('')
  const cardio = cat === '유산소'
  const presets = cardio ? [3.5, 7, 10] : [3, 3.5, 6]
  const pick = (c: string) => { setCat(c); setType(c === '유산소' ? 'duration_distance' : 'weight_reps') }

  async function save() {
    if (!name.trim()) { setMsg('운동명을 입력해 주세요'); return }
    const m = N(met) ?? presets[lvl]
    const { error } = await supabase.from('exercises').insert({ name: name.trim(), category: cat, record_type: type, met: m, memo: memo.trim() || null })
    if (error) setMsg('저장하지 못했어요: ' + error.message); else onSaved()
  }
  return (
    <>
      <TopBar title="새 운동 등록" onBack={onBack} />
      <div className="panel">
        <div className="phead"><h2>기본 정보</h2></div>
        <div className="pbody">
          <label className="lab">운동명<input className="inp" value={name} onChange={e => setName(e.target.value)} /></label>
          <div className="lab">분류<div className="chips flat">{CATS.map(c => <button key={c} className={'chip ' + (cat === c ? 'on' : '')} onClick={() => pick(c)}>{c}</button>)}</div></div>
          <div className="lab">기록 방식<div className="chips flat">{TYPES.map(([k, n]) => <button key={k} className={'chip ' + (type === k ? 'on' : '')} onClick={() => setType(k)}>{n}</button>)}</div></div>
        </div>
      </div>
      <div className="panel">
        <div className="phead"><h2>강도</h2><span className="cap">칼로리 추정에 쓰여요</span></div>
        <div className="pbody">
          <div className="chips flat">{['가볍게', '보통', '힘들게'].map((n, i) => <button key={n} className={'chip ' + (lvl === i && !met ? 'on' : '')} onClick={() => { setLvl(i); setMet('') }}>{n} (MET {presets[i]})</button>)}</div>
          <label className="lab">MET 직접 입력 (선택)<input className="inp" inputMode="decimal" value={met} onChange={e => setMet(clean(e.target.value))} /></label>
          <label className="lab">메모 (가족에게 보여요)<input className="inp" value={memo} onChange={e => setMemo(e.target.value)} /></label>
        </div>
      </div>
      {msg && <div className="msg">{msg}</div>}
      <div className="grid2"><button className="btn out" onClick={onBack}>취소</button><button className="btn dark" onClick={save}>저장</button></div>
    </>
  )
}
