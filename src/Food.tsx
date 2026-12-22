import { useCallback, useEffect, useState } from 'react'
import { supabase, fmtLabel, addDays } from './supabase'
import { MEALS, type Meal, type Profile } from './types'

type FoodRow = { id: string; name: string; serving_label: string; kcal: number; carb_g: number | null; protein_g: number | null; fat_g: number | null; memo: string | null }
type Item = { id: string; food_id: string | null; name: string; kcal_per_serving: number; servings: number }
const num = (s: string) => (s.trim() === '' ? null : Number(s))

export default function Food({ me, date, setDate, meal, setMeal }:
  { me: Profile; date: string; setDate: (d: string) => void; meal: Meal; setMeal: (m: Meal) => void }) {
  const [foods, setFoods] = useState<FoodRow[]>([])
  const [items, setItems] = useState<Item[]>([])
  const [skipped, setSkipped] = useState(false)
  const [mode, setMode] = useState<'list' | 'new' | 'once'>('list')
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')

  const load = useCallback(async () => {
    const [f, m] = await Promise.all([
      supabase.from('foods').select('*').eq('hidden', false).order('name'),
      supabase.from('meals').select('id,skipped,meal_items(id,food_id,name,kcal_per_serving,servings)')
        .eq('user_id', me.id).eq('date', date).eq('meal_type', meal).maybeSingle(),
    ])
    setFoods((f.data ?? []) as FoodRow[])
    const row = m.data as { skipped: boolean; meal_items: Item[] } | null
    setItems(row ? row.meal_items : [])
    setSkipped(row ? row.skipped : false)
  }, [me.id, date, meal])
  useEffect(() => { load() }, [load])

  async function run(fn: () => Promise<{ message: string } | null | void>) {
    setBusy(true); setMsg('')
    const err = await fn()
    if (err) setMsg('저장하지 못했어요: ' + err.message)
    await load(); setBusy(false)
  }
  async function ensureMeal(skip = false) {
    const { data, error } = await supabase.from('meals')
      .upsert({ date, meal_type: meal, skipped: skip }, { onConflict: 'user_id,date,meal_type' }).select('id').single()
    if (error) throw error
    return data.id as string
  }
  const wrap = (fn: () => Promise<unknown>) => run(async () => {
    try { await fn() } catch (e) { return { message: (e as Error).message } }
  })

  const addFood = (f: FoodRow) => wrap(async () => {
    const mid = await ensureMeal()
    const { error } = await supabase.from('meal_items').insert({
      meal_id: mid, food_id: f.id, name: f.name, kcal_per_serving: f.kcal,
      carb_g: f.carb_g, protein_g: f.protein_g, fat_g: f.fat_g, servings: 1,
    })
    if (error) throw error
  })
  const setServ = (it: Item, s: number) => wrap(async () => {
    const r = s <= 0 ? await supabase.from('meal_items').delete().eq('id', it.id)
      : await supabase.from('meal_items').update({ servings: s }).eq('id', it.id)
    if (r.error) throw r.error
  })
  const toggleSkip = () => wrap(async () => { await ensureMeal(!skipped) })
  const copyYesterday = () => wrap(async () => {
    const { data } = await supabase.from('meals').select('meal_items(food_id,name,kcal_per_serving,carb_g,protein_g,fat_g,servings)')
      .eq('user_id', me.id).eq('date', addDays(date, -1)).eq('meal_type', meal).maybeSingle()
    const src = (data as { meal_items: Record<string, unknown>[] } | null)?.meal_items ?? []
    if (src.length === 0) throw new Error('전날 같은 식사의 기록이 없어요')
    const mid = await ensureMeal()
    const { error } = await supabase.from('meal_items').insert(src.map(s => ({ ...s, meal_id: mid })))
    if (error) throw error
  })

  const total = items.reduce((a, i) => a + i.kcal_per_serving * i.servings, 0)
  const list = foods.filter(f => f.name.includes(q.trim()))
  const label = MEALS.find(m => m[0] === meal)![1]

  if (mode !== 'list') return <FoodForm once={mode === 'once'} onCancel={() => setMode('list')} onSaved={async (f, once) => {
    setMode('list')
    if (once) await addFood({ ...f, id: null as unknown as string })
    else await load()
  }} />

  return (
    <>
      <div className="row"><h1>무슨 음식을<br />먹었나요?</h1><button className="btn" onClick={() => setMode('new')}>＋ 직접 등록</button></div>
      <div className="row">
        <button className="btn sm" aria-label="전날" onClick={() => setDate(addDays(date, -1))}>‹</button>
        <h2>{fmtLabel(date)}</h2>
        <button className="btn sm" aria-label="다음날" onClick={() => setDate(addDays(date, 1))}>›</button>
      </div>
      <div className="tabs4">
        {MEALS.map(([k, n]) => <button key={k} className={'btn ' + (meal === k ? 'on' : '')} onClick={() => setMeal(k)}>{n}</button>)}
      </div>

      <div className="card plain">
        <div className="row"><h2>{label}에 담은 음식</h2><b>{Math.round(total)} kcal</b></div>
        {skipped && <div className="note">‘안 먹었어요’로 기록되어 있어요</div>}
        {items.length === 0 && !skipped && <div className="note">아래에서 음식을 눌러 담으세요</div>}
        {items.map(it => (
          <div className="foodrow" key={it.id}>
            <div className="grow"><b>{it.name}</b><div className="note">{Math.round(it.kcal_per_serving * it.servings)} kcal</div></div>
            <button className="btn sm" disabled={busy} aria-label="줄이기" onClick={() => setServ(it, it.servings - 0.5)}>−</button>
            <b className="qty">{it.servings}</b>
            <button className="btn sm" disabled={busy} aria-label="늘리기" onClick={() => setServ(it, it.servings + 0.5)}>＋</button>
            <button className="btn sm" disabled={busy} aria-label="삭제" onClick={() => setServ(it, 0)}>✕</button>
          </div>
        ))}
        <div className="grid2">
          <button className="btn" disabled={busy} onClick={copyYesterday}>전날 복사</button>
          <button className="btn" disabled={busy} onClick={() => setMode('once')}>한 번만 기록</button>
        </div>
        {items.length === 0 && <button className="btn" disabled={busy} onClick={toggleSkip}>{skipped ? '되돌리기' : '안 먹었어요'}</button>}
        <div className="msg">{msg}</div>
      </div>

      <input className="field" aria-label="음식 검색" placeholder="음식명 검색" value={q} onChange={e => setQ(e.target.value)} />
      <div className="note">가족이 함께 쓰는 음식 목록 · ＋ 한 번이면 1인분</div>
      {list.length === 0 && <div className="note">{foods.length === 0 ? '등록된 음식이 없어요. ‘직접 등록’으로 추가하세요.' : '검색 결과가 없어요'}</div>}
      {list.map(f => {
        const it = items.find(i => i.food_id === f.id)
        return (
          <div className="foodrow" key={f.id}>
            <div className="grow"><b>{f.name}</b><div className="note">{f.serving_label} {f.kcal}kcal{f.memo ? ' · ' + f.memo : ''}</div></div>
            {it ? <b className="note">담음 ✓</b> : <button className="btn sm dark" disabled={busy} aria-label={f.name + ' 담기'} onClick={() => addFood(f)}>＋</button>}
          </div>
        )
      })}
    </>
  )
}

function FoodForm({ once, onCancel, onSaved }: { once: boolean; onCancel: () => void; onSaved: (f: FoodRow, once: boolean) => void }) {
  const [name, setName] = useState(''); const [kcal, setKcal] = useState(''); const [label, setLabel] = useState('1인분')
  const [carb, setCarb] = useState(''); const [pro, setPro] = useState(''); const [fat, setFat] = useState(''); const [memo, setMemo] = useState('')
  const [msg, setMsg] = useState('')

  async function save() {
    if (!once && !name.trim()) { setMsg('음식명을 입력해 주세요'); return }
    if (kcal.trim() === '' || isNaN(Number(kcal)) || Number(kcal) < 0) { setMsg('칼로리를 숫자로 입력해 주세요'); return }
    const row = { name: name.trim() || '직접 입력', serving_label: label.trim() || '1인분', kcal: Number(kcal),
      carb_g: num(carb), protein_g: num(pro), fat_g: num(fat), memo: memo.trim() || null }
    if (once) { onSaved({ id: '', ...row }, true); return }
    const { error } = await supabase.from('foods').insert(row)
    if (error) setMsg('저장하지 못했어요: ' + error.message); else onSaved({ id: '', ...row }, false)
  }
  const field = (l: string, v: string, s: (x: string) => void, dec = false) =>
    <label className="lab">{l}<input className="field" inputMode={dec ? 'decimal' : undefined} value={v} onChange={e => s(e.target.value)} /></label>

  return (
    <>
      <h1>{once ? '한 번만 기록' : '음식 등록'}</h1>
      <div className="card plain">
        {field(once ? '음식명 (선택)' : '음식명', name, setName)}
        {field('칼로리 (kcal)', kcal, setKcal, true)}
        {!once && field('기준 단위', label, setLabel)}
        {!once && <details><summary className="note">탄수화물·단백질·지방·메모 (선택)</summary>
          <div className="stack">{field('탄수화물 g', carb, setCarb, true)}{field('단백질 g', pro, setPro, true)}{field('지방 g', fat, setFat, true)}{field('메모 (가족에게 보여요)', memo, setMemo)}</div></details>}
        <div className="msg">{msg}</div>
        <div className="grid2"><button className="btn" onClick={onCancel}>취소</button><button className="btn dark" onClick={save}>저장</button></div>
      </div>
    </>
  )
}
