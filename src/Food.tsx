import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase, fmtLabel, addDays, pageAll } from './supabase'
import { TopBar, DateBanner } from './ui'
import { useFavs, norm, dupMsg } from './fav'
import { MEALS, type Meal, type Profile } from './types'

export type SumItem = { name: string; servings: number; kcal: number }
export type Sum = Record<Meal, { names: string[]; items: SumItem[]; n: number; kcal: number; skipped: boolean }>
export const emptySum = (): Sum => ({
  breakfast: { names: [], items: [], n: 0, kcal: 0, skipped: false }, lunch: { names: [], items: [], n: 0, kcal: 0, skipped: false },
  dinner: { names: [], items: [], n: 0, kcal: 0, skipped: false }, snack: { names: [], items: [], n: 0, kcal: 0, skipped: false },
})
type MealRow = { meal_type: Meal; skipped: boolean; meal_items: { name: string; kcal_per_serving: number; servings: number }[] }
export async function loadMealSum(userId: string, date: string): Promise<Sum> {
  const { data } = await supabase.from('meals').select('meal_type,skipped,meal_items(name,kcal_per_serving,servings)').eq('user_id', userId).eq('date', date)
  const s = emptySum()
  for (const r of (data ?? []) as MealRow[]) {
    s[r.meal_type] = { names: r.meal_items.map(i => i.name), items: r.meal_items.map(i => ({ name: i.name, servings: Number(i.servings), kcal: Math.round(Number(i.kcal_per_serving) * Number(i.servings)) })), n: r.meal_items.length, skipped: r.skipped,
      kcal: r.meal_items.reduce((a, i) => a + Number(i.kcal_per_serving) * Number(i.servings), 0) }
  }
  return s
}

// 끼니 카드: 카드의 아무 곳이나 누르면 그 끼니 입력 화면으로 바로 이동 (음식 5개까지 표시)
export function MealCards({ sum, go }: { sum: Sum; go: (m: Meal) => void }) {
  return (
    <div className="grid2">
      {MEALS.map(([k, n, icon]) => {
        const s = sum[k]
        return (
          <button className="meal2" key={k} onClick={() => go(k)} aria-label={n + ' 기록'}>
            <div className="mealtop"><span>{icon} {n}</span><span className="plus">＋</span></div>
            <div className="mealnames">
              {s.n > 0 ? <>{s.names.slice(0, 5).map((x, i) => <div key={i}>{x}</div>)}{s.n > 5 && <div className="more">외 {s.n - 5}개</div>}</>
                : <div className="more">{s.skipped ? '안 먹었어요 ✓' : '기록 전'}</div>}
            </div>
            <div className="mealkcal">{s.n > 0 ? Math.round(s.kcal).toLocaleString() + ' kcal' : ''}</div>
          </button>
        )
      })}
    </div>
  )
}

// 지금 시간대에 맞는 끼니를 추천 (오늘이 아니면 비어 있는 첫 끼니)
export function suggestMeal(isToday: boolean, hour: number, sum: Sum): Meal {
  const order: Meal[] = ['breakfast', 'lunch', 'dinner', 'snack']
  const empty = order.filter(k => sum[k].n === 0 && !sum[k].skipped)
  if (isToday) { const by: Meal = hour < 10 ? 'breakfast' : hour < 15 ? 'lunch' : hour < 17 ? 'snack' : 'dinner'; if (empty.includes(by)) return by }
  return empty[0] ?? 'breakfast'
}

// 홈 화면 끼니 행: 이름·요약·칼로리를 한 줄로 보여주고, 펼치면 음식 상세. 기록이 없으면 작은 추가 행
export function MealRows({ sum, go }: { sum: Sum; go: (m: Meal) => void }) {
  const [open, setOpen] = useState<Record<string, boolean>>({})
  return (
    <div>
      {MEALS.map(([k, n, icon]) => {
        const s = sum[k]
        if (s.n === 0) return (
          <div className="mrow empty" key={k}>
            <button className="mhead" onClick={() => go(k)} aria-label={n + ' 기록 추가'}><span className="mi">{icon}</span><span className="mn">{n}</span>
              <span className="msum">{s.skipped ? '안 먹었어요 ✓' : <span className="addhint">＋ 기록 추가</span>}</span></button>
          </div>
        )
        const o = !!open[k]
        return (
          <div className="mrow" key={k}>
            <div className="mline">
              <button className="mhead" onClick={() => go(k)} aria-label={n + ' 수정'}><span className="mi">{icon}</span><span className="mn">{n}</span>
                <span className="msum">{s.names.slice(0, 2).join(', ')}{s.n > 2 ? ` 외 ${s.n - 2}개` : ''}</span><span className="mk">{Math.round(s.kcal).toLocaleString()}<small> kcal</small></span></button>
              <button className="exp" aria-expanded={o} aria-label={o ? n + ' 접기' : n + ' 펼치기'} onClick={() => setOpen({ ...open, [k]: !o })}>{o ? '▴' : '▾'}</button>
            </div>
            {o && <div className="mdet">{s.items.map((i, x) => <div className="row" key={x}><span>{i.name} <span className="cap">×{i.servings}</span></span><span className="cap">{i.kcal} kcal</span></div>)}
              <button className="link" onClick={() => go(k)}>이 끼니 수정하기 ›</button></div>}
          </div>
        )
      })}
    </div>
  )
}

export type FoodRow = { id: string; name: string; serving_label: string; kcal: number; carb_g: number | null; protein_g: number | null; fat_g: number | null; sugar_g: number | null; sodium_mg: number | null; memo: string | null; family_fav: boolean }
type Draft = Omit<FoodRow, 'id' | 'family_fav'> & { id: string | null }
type Item = { id: string; food_id: string | null; name: string; kcal_per_serving: number; servings: number }
type Form = { kind: 'new' | 'once' | 'edit'; init?: FoodRow; name?: string }
const nutr = (f: FoodRow) => [f.carb_g != null && `탄 ${f.carb_g}g`, f.protein_g != null && `단 ${f.protein_g}g`, f.fat_g != null && `지 ${f.fat_g}g`, f.sugar_g != null && `당 ${f.sugar_g}g`, f.sodium_mg != null && `나 ${f.sodium_mg}mg`].filter(Boolean).join(' ')
const num = (s: string) => (s.trim() === '' ? null : Number(s))

export default function Food({ me, date, meal, back }: { me: Profile; date: string; meal: Meal; back: () => void }) {
  const [foods, setFoods] = useState<FoodRow[]>([])
  const [items, setItems] = useState<Item[]>([])
  const [skipped, setSkipped] = useState(false)
  const [form, setForm] = useState<Form | null>(null)
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [status, setStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle')
  const lastOp = useRef<null | (() => Promise<unknown>)>(null)
  const topRef = useRef<HTMLDivElement>(null); const pickedRef = useRef<HTMLDivElement>(null)
  const [recent, setRecent] = useState<string[]>([])
  const favs = useFavs('food', me.id)

  const load = useCallback(async () => {
    const [f, m, rc] = await Promise.all([
      pageAll<FoodRow>((a, b) => supabase.from('foods').select('*').eq('hidden', false).order('name').order('id').range(a, b)),
      supabase.from('meals').select('id,skipped,meal_items(id,food_id,name,kcal_per_serving,servings)')
        .eq('user_id', me.id).eq('date', date).eq('meal_type', meal).maybeSingle(),
      supabase.from('meals').select('date,meal_items(food_id)').eq('user_id', me.id).gte('date', addDays(date, -45)).order('date', { ascending: false }).limit(80),
    ])
    const ids: string[] = []
    for (const r of (rc.data ?? []) as { meal_items: { food_id: string | null }[] }[]) for (const i of r.meal_items) if (i.food_id && !ids.includes(i.food_id)) ids.push(i.food_id)
    setRecent(ids.slice(0, 8))
    setFoods(f)
    const row = m.data as { skipped: boolean; meal_items: Item[] } | null
    setItems(row ? row.meal_items : []); setSkipped(row ? row.skipped : false)
  }, [me.id, date, meal])
  useEffect(() => { load() }, [load])

  async function ensureMeal(skip = false) {
    const { data, error } = await supabase.from('meals').upsert({ date, meal_type: meal, skipped: skip }, { onConflict: 'user_id,date,meal_type' }).select('id').single()
    if (error) throw error
    return data.id as string
  }
  // 저장 중 → 저장됨/저장 실패(다시 시도) 상태를 보여줍니다
  async function wrap(fn: () => Promise<unknown>) {
    setBusy(true); setMsg(''); setStatus('saving'); lastOp.current = fn
    try { await fn(); setStatus('saved') } catch (e) { setMsg('저장하지 못했어요: ' + dupMsg((e as Error).message)); setStatus('error') }
    await load(); setBusy(false)
  }
  const retry = () => { if (lastOp.current) wrap(lastOp.current) }
  const addFood = (f: Draft | FoodRow) => wrap(async () => {
    const same = f.id ? items.find(i => i.food_id === f.id) : undefined
    if (same) { const r = await supabase.from('meal_items').update({ servings: same.servings + 1 }).eq('id', same.id); if (r.error) throw r.error; return }
    const mid = await ensureMeal()
    const { error } = await supabase.from('meal_items').insert({ meal_id: mid, food_id: f.id, name: f.name, kcal_per_serving: f.kcal,
      carb_g: f.carb_g, protein_g: f.protein_g, fat_g: f.fat_g, sugar_g: (f as FoodRow).sugar_g ?? null, sodium_mg: (f as FoodRow).sodium_mg ?? null, servings: 1 })
    if (error) throw error
  })
  const setServ = (it: Item, s: number) => wrap(async () => {
    const r = s <= 0 ? await supabase.from('meal_items').delete().eq('id', it.id) : await supabase.from('meal_items').update({ servings: s }).eq('id', it.id)
    if (r.error) throw r.error
  })
  const toggleSkip = () => wrap(async () => { await ensureMeal(!skipped) })
  const copyYesterday = () => wrap(async () => {
    const { data } = await supabase.from('meals').select('meal_items(food_id,name,kcal_per_serving,carb_g,protein_g,fat_g,sugar_g,sodium_mg,servings)')
      .eq('user_id', me.id).eq('date', addDays(date, -1)).eq('meal_type', meal).maybeSingle()
    const src = (data as { meal_items: Record<string, unknown>[] } | null)?.meal_items ?? []
    if (src.length === 0) throw new Error('전날 같은 식사의 기록이 없어요')
    const mid = await ensureMeal()
    const { error } = await supabase.from('meal_items').insert(src.map(s => ({ ...s, meal_id: mid })))
    if (error) throw error
  })

  const total = items.reduce((a, i) => a + i.kcal_per_serving * i.servings, 0)
  const label = MEALS.find(m => m[0] === meal)![1]
  const key = norm(q)
  const results = key ? foods.filter(f => norm(f.name).includes(key)).sort((a, b) => Number(norm(b.name).startsWith(key)) - Number(norm(a.name).startsWith(key))).slice(0, 20) : []
  const exact = foods.some(f => norm(f.name) === key)
  const mine = foods.filter(f => favs.ids.has(f.id)); const fam = foods.filter(f => f.family_fav)

  if (form) return (
    <FoodForm form={form} foods={foods} onBack={() => setForm(null)} onSaved={async (d, once) => {
      setForm(null)
      if (d && (once || form.kind === 'new')) { setQ(''); await addFood(d) } else await load()
    }} />
  )

  const favRow = (f: FoodRow, k: string) => (
    <div className="prow" key={k + f.id}>
      <button className="rowmain" disabled={busy} onClick={() => addFood(f)}><div className="t">{f.name}</div><div className="cap">{f.serving_label} · {f.kcal} kcal</div></button>
      {items.some(i => i.food_id === f.id) && <span className="cap">담음 ✓</span>}
    </div>
  )

  return (
    <>
      <TopBar title={`${label} 기록`} onBack={back} />
      <DateBanner date={date} />

      <div className="searchbox" ref={topRef}>
        <span className="sico" aria-hidden>🔍</span>
        <input aria-label="음식 검색" placeholder="어떤 음식을 드셨나요?" value={q} onChange={e => setQ(e.target.value)} />
        {q && <button className="clear" aria-label="지우기" onClick={() => setQ('')}>✕</button>}
      </div>

      {key && (
        <div className="panel">
          {results.map(f => (
            <div className="prow" key={f.id}>
              <button className="rowmain" disabled={busy} onClick={() => { addFood(f); setQ('') }}><div className="t">{f.name}</div><div className="cap">{f.serving_label} · {f.kcal} kcal{nutr(f) ? ' · ' + nutr(f) : ''}{f.memo ? ' · ' + f.memo : ''}</div></button>
              <button className="mini ghost" aria-label="내 즐겨찾기" onClick={() => favs.toggle(f.id)}>{favs.ids.has(f.id) ? '★' : '☆'}</button>
              <button className="mini ghost" aria-label="수정" onClick={() => setForm({ kind: 'edit', init: f })}>✎</button>
            </div>
          ))}
          {!exact && <button className="prow tap addnew" onClick={() => setForm({ kind: 'new', name: q.trim() })}>＋ ‘{q.trim()}’ 음식 추가</button>}
          <button className="prow tap cap" onClick={() => setForm({ kind: 'once', name: q.trim() })}>칼로리만 적어서 한 번만 기록</button>
        </div>
      )}

      {!key && (
        <>
          <div className="panel">
            <div className="sect">최근 먹은 음식</div>
            {recent.map(id => foods.find(f => f.id === id)).filter((f): f is FoodRow => !!f).slice(0, 6).map(f => favRow(f, 'r'))}
            {recent.length === 0 && <div className="prow cap">최근 기록한 음식이 여기에 나와요</div>}
            <div className="sect">내 즐겨찾기</div>
            {mine.length === 0 && <div className="prow cap">검색 결과의 ☆를 누르면 여기에 모여요</div>}
            {mine.map(f => favRow(f, 'm'))}
          </div>
          <details className="favs">
            <summary>👪 가족 즐겨찾기 <span className="cap">{fam.length}개</span></summary>
            <div className="panel">
              {fam.length === 0 && <div className="prow cap">음식 수정(✎)에서 ‘가족 즐겨찾기’를 켜면 모두 볼 수 있어요</div>}
              {fam.map(f => favRow(f, 'f'))}
            </div>
          </details>
        </>
      )}

      <div className="sect plainsect" ref={pickedRef}>담은 음식 · {items.length}개{items.length > 3 && <button className="link" onClick={() => topRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>음식 더 고르기 ↑</button>}</div>
      {items.length === 0 && <div className="empty">{skipped ? '‘안 먹었어요’로 기록되어 있어요' : '위 검색창에서 음식을 찾아 담아보세요'}</div>}
      {items.map(it => (
        <div className="fcard" key={it.id}>
          <div className="grow"><div className="t">{it.name}</div><div className="cap">{it.servings}인분 · {Math.round(it.kcal_per_serving * it.servings)} kcal</div></div>
          <button className="mini" disabled={busy} aria-label="줄이기" onClick={() => setServ(it, it.servings - 0.5)}>−</button>
          <span className="qty">{it.servings}</span>
          <button className="mini" disabled={busy} aria-label="늘리기" onClick={() => setServ(it, it.servings + 0.5)}>＋</button>
          <button className="mini ghost" disabled={busy} aria-label="삭제" onClick={() => setServ(it, 0)}>✕</button>
        </div>
      ))}
      <div className="pfoot slim">
        <button className="btn out" disabled={busy} onClick={copyYesterday}>전날 복사</button>
        {items.length === 0 && <button className="btn out" disabled={busy} onClick={toggleSkip}>{skipped ? '되돌리기' : '안 먹었어요'}</button>}
      </div>
      {msg && <div className="msg">{msg}</div>}

      <div className="totalbar col">
        <div className="row"><span className="note">{label} · {items.length}개 담음</span><span className="kcalbig">{Math.round(total).toLocaleString()} <span>kcal</span></span></div>
        <div className="row">
          <span className={'sst ' + status} role="status">{status === 'saving' ? '저장 중…' : status === 'saved' ? '✓ 저장됨' : status === 'error' ? <>저장 실패 <button className="link" onClick={retry}>다시 시도</button></> : '바꾸면 자동으로 저장돼요'}</span>
          {items.length > 0 && <button className="link" onClick={() => pickedRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })}>담은 음식 보기 ↓</button>}
        </div>
      </div>
    </>
  )
}

function FoodForm({ form, foods, onBack, onSaved }: { form: Form; foods: FoodRow[]; onBack: () => void; onSaved: (d: Draft | null, once: boolean) => void }) {
  const once = form.kind === 'once'; const init = form.init
  const [name, setName] = useState(init?.name ?? form.name ?? ''); const [kcal, setKcal] = useState(init ? String(init.kcal) : '')
  const [label, setLabel] = useState(init?.serving_label ?? '1인분')
  const [carb, setCarb] = useState(init?.carb_g != null ? String(init.carb_g) : ''); const [pro, setPro] = useState(init?.protein_g != null ? String(init.protein_g) : '')
  const [fat, setFat] = useState(init?.fat_g != null ? String(init.fat_g) : ''); const [sug, setSug] = useState(init?.sugar_g != null ? String(init.sugar_g) : ''); const [sod, setSod] = useState(init?.sodium_mg != null ? String(init.sodium_mg) : ''); const [memo, setMemo] = useState(init?.memo ?? '')
  const [fam, setFam] = useState(init?.family_fav ?? false); const [msg, setMsg] = useState('')

  async function save() {
    if (!once && !name.trim()) { setMsg('음식명을 입력해 주세요'); return }
    if (kcal.trim() === '' || isNaN(Number(kcal)) || Number(kcal) < 0) { setMsg('칼로리(숫자)만 입력하면 저장할 수 있어요'); return }
    const row = { name: name.trim() || '직접 입력', serving_label: label.trim() || '1인분', kcal: Number(kcal), carb_g: num(carb), protein_g: num(pro), fat_g: num(fat), sugar_g: num(sug), sodium_mg: num(sod), memo: memo.trim() || null }
    if (once) { onSaved({ id: null, ...row }, true); return }
    if (foods.some(f => f.id !== init?.id && norm(f.name) === norm(row.name) && norm(f.serving_label) === norm(row.serving_label))) { setMsg('이미 등록된 음식이에요: ' + row.name); return }
    const r = init ? await supabase.from('foods').update({ ...row, family_fav: fam }).eq('id', init.id).select('id').single()
      : await supabase.from('foods').insert({ ...row, family_fav: fam }).select('id').single()
    if (r.error) setMsg('저장하지 못했어요: ' + dupMsg(r.error.message)); else onSaved({ id: r.data.id as string, ...row }, false)
  }
  async function hide() {
    if (!init) return
    const { error } = await supabase.from('foods').update({ hidden: true }).eq('id', init.id)
    if (error) setMsg(error.message); else onSaved(null, false)
  }
  const field = (l: string, v: string, s: (x: string) => void, dec = false) =>
    <label className="lab">{l}<input className="inp" inputMode={dec ? 'decimal' : undefined} value={v} onChange={e => s(e.target.value)} /></label>

  return (
    <>
      <TopBar title={once ? '한 번만 기록' : init ? '음식 수정' : '음식 추가'} onBack={onBack} />
      {!once && !init && <div className="note">저장하면 가족 모두가 검색해서 쓸 수 있는 공용 음식 목록에 등록돼요.</div>}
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
          <div className="phead"><h2>영양성분·메모</h2><span className="cap">모두 선택 입력</span></div>
          <div className="pbody">
            {field('탄수화물 (g)', carb, setCarb, true)}{field('단백질 (g)', pro, setPro, true)}{field('지방 (g)', fat, setFat, true)}{field('당류 (g)', sug, setSug, true)}{field('나트륨 (mg)', sod, setSod, true)}
            {field('메모 (가족에게 보여요)', memo, setMemo)}
            <label className="toggle"><span>가족 즐겨찾기에 올리기</span><input type="checkbox" checked={fam} onChange={e => setFam(e.target.checked)} /></label>
          </div>
        </div>
      )}
      {msg && <div className="msg">{msg}</div>}
      <div className="grid2"><button className="btn out" onClick={onBack}>취소</button><button className="btn dark" onClick={save}>{once || init ? '저장' : '저장하고 담기'}</button></div>
      {init && <button className="btn out" onClick={hide}>공용 목록에서 숨기기</button>}
    </>
  )
}

// 식단 탭: 끼니 고르기 + 즐겨찾기(접힘)
export function MealsTab({ me, date, go, back }: { me: Profile; date: string; go: (m: Meal) => void; back: () => void }) {
  const [sum, setSum] = useState<Sum>(emptySum())
  const [foods, setFoods] = useState<FoodRow[]>([])
  const favs = useFavs('food', me.id)
  const load = useCallback(async () => {
    const [s, f] = await Promise.all([loadMealSum(me.id, date), pageAll<FoodRow>((a, b) => supabase.from('foods').select('*').eq('hidden', false).order('name').order('id').range(a, b))])
    setSum(s); setFoods(f)
  }, [me.id, date])
  useEffect(() => { load() }, [load])
  const day = Math.round(MEALS.reduce((a, [k]) => a + sum[k].kcal, 0))
  const mine = foods.filter(f => favs.ids.has(f.id)); const fam = foods.filter(f => f.family_fav)
  const row = (f: FoodRow, k: string, un: () => void) => (
    <div className="prow" key={k + f.id}><div className="grow"><div className="t">{f.name}</div><div className="cap">{f.serving_label} · {f.kcal} kcal</div></div><button className="link" onClick={un}>해제</button></div>
  )
  return (
    <>
      <TopBar title="식단" onBack={back} />
      <DateBanner date={date} />
      <div className="card navy">
        <div className="row"><h2>먹었어요</h2><span className="t">{day.toLocaleString()} kcal</span></div>
        <MealCards sum={sum} go={go} />
      </div>
      <details className="favs" open>
        <summary>★ 즐겨찾기 <span className="cap">내 {mine.length} · 가족 {fam.length}</span></summary>
        <div className="panel">
          <div className="sect">내 즐겨찾기</div>
          {mine.length === 0 && <div className="prow cap">식단 입력 화면에서 검색 후 ☆를 누르면 모여요</div>}
          {mine.map(f => row(f, 'm', () => favs.toggle(f.id)))}
          <div className="sect">가족 즐겨찾기</div>
          {fam.length === 0 && <div className="prow cap">음식 수정(✎)에서 ‘가족 즐겨찾기’를 켜세요</div>}
          {fam.map(f => row(f, 'f', async () => { await supabase.from('foods').update({ family_fav: false }).eq('id', f.id); load() }))}
        </div>
      </details>
    </>
  )
}
