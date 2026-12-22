import { useCallback, useEffect, useState } from 'react'
import { supabase, fmtLabel, addDays } from './supabase'
import { TopBar } from './ui'
import { MEALS, type Meal, type Profile } from './types'

export type Sum = Record<Meal, { names: string[]; n: number; kcal: number; skipped: boolean }>
export const emptySum = (): Sum => ({
  breakfast: { names: [], n: 0, kcal: 0, skipped: false }, lunch: { names: [], n: 0, kcal: 0, skipped: false },
  dinner: { names: [], n: 0, kcal: 0, skipped: false }, snack: { names: [], n: 0, kcal: 0, skipped: false },
})
type MealRow = { meal_type: Meal; skipped: boolean; meal_items: { name: string; kcal_per_serving: number; servings: number }[] }
export async function loadMealSum(userId: string, date: string): Promise<Sum> {
  const { data } = await supabase.from('meals').select('meal_type,skipped,meal_items(name,kcal_per_serving,servings)')
    .eq('user_id', userId).eq('date', date)
  const s = emptySum()
  for (const r of (data ?? []) as MealRow[]) {
    s[r.meal_type] = { names: r.meal_items.map(i => i.name), n: r.meal_items.length, skipped: r.skipped,
      kcal: r.meal_items.reduce((a, i) => a + Number(i.kcal_per_serving) * Number(i.servings), 0) }
  }
  return s
}

// 끼니 카드: 카드의 아무 곳이나 누르면 그 끼니 입력 화면으로 이동
export function MealCards({ sum, go }: { sum: Sum; go: (m: Meal) => void }) {
  return (
    <div className="grid2">
      {MEALS.map(([k, n, icon]) => {
        const s = sum[k]
        return (
          <button className="meal2" key={k} onClick={() => go(k)} aria-label={n + ' 기록'}>
            <div className="mealtop"><span>{icon} {n}</span><span className="plus">＋</span></div>
            <div className="mealnames">
              {s.n > 0 ? <>{s.names.slice(0, 3).map((x, i) => <div key={i}>{x}</div>)}{s.n > 3 && <div className="more">외 {s.n - 3}개</div>}</>
                : <div className="more">{s.skipped ? '안 먹었어요 ✓' : '기록 전'}</div>}
            </div>
            <div className="mealkcal">{s.n > 0 ? Math.round(s.kcal).toLocaleString() + ' kcal' : ''}</div>
          </button>
        )
      })}
    </div>
  )
}

type FoodRow = { id: string; name: string; serving_label: string; kcal: number; carb_g: number | null; protein_g: number | null; fat_g: number | null; memo: string | null }
type Item = { id: string; food_id: string | null; name: string; kcal_per_serving: number; servings: number }
const num = (s: string) => (s.trim() === '' ? null : Number(s))

export default function Food({ me, date, meal, back }: { me: Profile; date: string; meal: Meal; back: () => void }) {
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
    setItems(row ? row.meal_items : []); setSkipped(row ? row.skipped : false)
  }, [me.id, date, meal])
  useEffect(() => { load() }, [load])

  async function ensureMeal(skip = false) {
    const { data, error } = await supabase.from('meals')
      .upsert({ date, meal_type: meal, skipped: skip }, { onConflict: 'user_id,date,meal_type' }).select('id').single()
    if (error) throw error
    return data.id as string
  }
  async function wrap(fn: () => Promise<unknown>) {
    setBusy(true); setMsg('')
    try { await fn() } catch (e) { setMsg('저장하지 못했어요: ' + (e as Error).message) }
    await load(); setBusy(false)
  }
  const addFood = (f: Omit<FoodRow, 'id'> & { id: string | null }) => wrap(async () => {
    const mid = await ensureMeal()
    const { error } = await supabase.from('meal_items').insert({
      meal_id: mid, food_id: f.id, name: f.name, kcal_per_serving: f.kcal,
      carb_g: f.carb_g, protein_g: f.protein_g, fat_g: f.fat_g, servings: 1 })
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

  if (mode !== 'list') return (
    <FoodForm once={mode === 'once'} onBack={() => setMode('list')} onSaved={async (f, once) => {
      setMode('list'); if (once) await addFood({ ...f, id: null }); else await load()
    }} />
  )

  return (
    <>
      <TopBar title={`${label} 기록`} onBack={back} right={<span className="cap">{fmtLabel(date)}</span>} />
      <div className="panel sum">
        <div className="cap">{label} 합계</div>
        <div className="kcalbig">{Math.round(total).toLocaleString()} <span>kcal</span></div>
        {skipped && <div className="cap">‘안 먹었어요’로 기록되어 있어요</div>}
      </div>

      <div className="panel">
        <div className="phead"><h2>담은 음식</h2><span className="cap">{items.length}개</span></div>
        {items.length === 0 && <div className="prow cap">아래 목록에서 음식을 눌러 담으세요</div>}
        {items.map(it => (
          <div className="prow" key={it.id}>
            <div className="grow"><div className="t">{it.name}</div><div className="cap">{it.servings}인분 · {Math.round(it.kcal_per_serving * it.servings)} kcal</div></div>
            <button className="mini" disabled={busy} aria-label="줄이기" onClick={() => setServ(it, it.servings - 0.5)}>−</button>
            <span className="qty">{it.servings}</span>
            <button className="mini" disabled={busy} aria-label="늘리기" onClick={() => setServ(it, it.servings + 0.5)}>＋</button>
            <button className="mini ghost" disabled={busy} aria-label="삭제" onClick={() => setServ(it, 0)}>✕</button>
          </div>
        ))}
        <div className="pfoot">
          <button className="btn out" disabled={busy} onClick={copyYesterday}>전날 복사</button>
          <button className="btn out" disabled={busy} onClick={() => setMode('once')}>한 번만 기록</button>
          {items.length === 0 && <button className="btn out" disabled={busy} onClick={toggleSkip}>{skipped ? '되돌리기' : '안 먹었어요'}</button>}
        </div>
        {msg && <div className="msg pad">{msg}</div>}
      </div>

      <div className="panel">
        <div className="phead"><h2>음식 고르기</h2><button className="link" onClick={() => setMode('new')}>＋ 직접 등록</button></div>
        <div className="prow"><input className="search" aria-label="음식 검색" placeholder="음식명 검색" value={q} onChange={e => setQ(e.target.value)} /></div>
        {list.length === 0 && <div className="prow cap">{foods.length === 0 ? '등록된 음식이 없어요. ‘직접 등록’으로 추가하세요.' : '검색 결과가 없어요'}</div>}
        {list.map(f => {
          const it = items.find(i => i.food_id === f.id)
          return (
            <div className="prow" key={f.id}>
              <div className="grow"><div className="t">{f.name}</div><div className="cap">{f.serving_label} · {f.kcal} kcal{f.memo ? ' · ' + f.memo : ''}</div></div>
              {it ? <span className="cap">담음 ✓</span> : <button className="mini dark" disabled={busy} aria-label={f.name + ' 담기'} onClick={() => addFood(f)}>＋</button>}
            </div>
          )
        })}
      </div>
    </>
  )
}

function FoodForm({ once, init, onBack, onSaved }: {
  once?: boolean; init?: FoodRow; onBack: () => void; onSaved: (f: Omit<FoodRow, 'id'> & { id: string | null }, once: boolean) => void }) {
  const [name, setName] = useState(init?.name ?? ''); const [kcal, setKcal] = useState(init ? String(init.kcal) : '')
  const [label, setLabel] = useState(init?.serving_label ?? '1인분')
  const [carb, setCarb] = useState(init?.carb_g != null ? String(init.carb_g) : ''); const [pro, setPro] = useState(init?.protein_g != null ? String(init.protein_g) : '')
  const [fat, setFat] = useState(init?.fat_g != null ? String(init.fat_g) : ''); const [memo, setMemo] = useState(init?.memo ?? '')
  const [msg, setMsg] = useState('')

  async function save() {
    if (!once && !name.trim()) { setMsg('음식명을 입력해 주세요'); return }
    if (kcal.trim() === '' || isNaN(Number(kcal)) || Number(kcal) < 0) { setMsg('칼로리를 숫자로 입력해 주세요'); return }
    const row = { name: name.trim() || '직접 입력', serving_label: label.trim() || '1인분', kcal: Number(kcal),
      carb_g: num(carb), protein_g: num(pro), fat_g: num(fat), memo: memo.trim() || null }
    if (once) { onSaved({ id: null, ...row }, true); return }
    const { error } = init ? await supabase.from('foods').update(row).eq('id', init.id) : await supabase.from('foods').insert(row)
    if (error) setMsg('저장하지 못했어요: ' + error.message); else onSaved({ id: init?.id ?? null, ...row }, false)
  }
  async function hide() {
    if (!init) return
    const { error } = await supabase.from('foods').update({ hidden: true }).eq('id', init.id)
    if (error) setMsg(error.message); else onSaved(init, false)
  }
  const field = (l: string, v: string, s: (x: string) => void, dec = false) =>
    <label className="lab">{l}<input className="inp" inputMode={dec ? 'decimal' : undefined} value={v} onChange={e => s(e.target.value)} /></label>

  return (
    <>
      <TopBar title={once ? '한 번만 기록' : init ? '음식 수정' : '음식 등록'} onBack={onBack} />
      <div className="panel">
        <div className="phead"><h2>기본 정보</h2></div>
        <div className="pbody">
          {field(once ? '음식명 (선택)' : '음식명', name, setName)}
          {field('칼로리 (kcal)', kcal, setKcal, true)}
          {!once && field('기준 단위', label, setLabel)}
        </div>
      </div>
      {!once && (
        <div className="panel">
          <div className="phead"><h2>영양성분·메모</h2><span className="cap">선택</span></div>
          <div className="pbody">
            {field('탄수화물 (g)', carb, setCarb, true)}{field('단백질 (g)', pro, setPro, true)}{field('지방 (g)', fat, setFat, true)}
            {field('메모 (가족에게 보여요)', memo, setMemo)}
          </div>
        </div>
      )}
      {msg && <div className="msg">{msg}</div>}
      <div className="grid2"><button className="btn out" onClick={onBack}>취소</button><button className="btn dark" onClick={save}>저장</button></div>
      {init && <button className="btn out" onClick={hide}>목록에서 숨기기</button>}
    </>
  )
}

// 식단 탭: 끼니 고르기 + 가족 음식 목록 관리
export function MealsTab({ me, date, go, back }: { me: Profile; date: string; go: (m: Meal) => void; back: () => void }) {
  const [sum, setSum] = useState<Sum>(emptySum())
  const [foods, setFoods] = useState<FoodRow[]>([])
  const [edit, setEdit] = useState<FoodRow | 'new' | null>(null)
  const load = useCallback(async () => {
    const [s, f] = await Promise.all([loadMealSum(me.id, date), supabase.from('foods').select('*').eq('hidden', false).order('name')])
    setSum(s); setFoods((f.data ?? []) as FoodRow[])
  }, [me.id, date])
  useEffect(() => { load() }, [load])
  const day = Math.round(MEALS.reduce((a, [k]) => a + sum[k].kcal, 0))

  if (edit) return <FoodForm init={edit === 'new' ? undefined : edit} onBack={() => setEdit(null)} onSaved={() => { setEdit(null); load() }} />
  return (
    <>
      <TopBar title="식단" onBack={back} right={<span className="cap">{fmtLabel(date)}</span>} />
      <div className="card navy">
        <div className="row"><h2>먹었어요</h2><span className="t">{day.toLocaleString()} kcal</span></div>
        <MealCards sum={sum} go={go} />
      </div>
      <div className="panel">
        <div className="phead"><h2>가족 음식 목록</h2><button className="link" onClick={() => setEdit('new')}>＋ 직접 등록</button></div>
        {foods.length === 0 && <div className="prow cap">등록된 음식이 없어요</div>}
        {foods.map(f => (
          <div className="prow" key={f.id}>
            <div className="grow"><div className="t">{f.name}</div><div className="cap">{f.serving_label} · {f.kcal} kcal</div></div>
            <button className="link" onClick={() => setEdit(f)}>수정</button>
          </div>
        ))}
      </div>
    </>
  )
}
