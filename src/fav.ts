import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase'

// 개인 즐겨찾기 (본인만 볼 수 있음). 가족 공용 즐겨찾기는 음식·운동의 family_fav 칸으로 관리합니다.
export function useFavs(kind: 'food' | 'exercise', userId: string) {
  const col = kind === 'food' ? 'food_id' : 'exercise_id'
  const [ids, setIds] = useState<Set<string>>(new Set())
  const load = useCallback(async () => {
    const { data } = await supabase.from('favorites').select(col).eq('user_id', userId).not(col, 'is', null)
    setIds(new Set(((data ?? []) as unknown as Record<string, string>[]).map(r => r[col])))
  }, [col, userId])
  useEffect(() => { load() }, [load])
  const toggle = async (id: string) => {
    if (ids.has(id)) await supabase.from('favorites').delete().eq('user_id', userId).eq(col, id)
    else await supabase.from('favorites').insert(kind === 'food' ? { food_id: id } : { exercise_id: id })
    await load()
  }
  return { ids, toggle }
}
export const norm = (s: string) => s.trim().toLowerCase()
export const dupMsg = (m: string) => (m.includes('duplicate') || m.includes('23505') ? '이미 등록된 항목이에요' : m)
