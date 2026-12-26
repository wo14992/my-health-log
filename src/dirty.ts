import { useEffect, useRef } from 'react'

// 저장하지 않은 입력(운동 카드 등)을 등록해 두면, 화면을 떠나기 전에 ‘저장하고 이동’을 물어볼 수 있습니다.
type Saver = () => Promise<void> | void
const reg = new Map<string, Saver>()
export const setDirty = (id: string, saver: Saver | null) => { if (saver) reg.set(id, saver); else reg.delete(id) }
export const dirtyCount = () => reg.size
export const clearDirty = () => reg.clear()
export async function saveAllDirty() { for (const s of [...reg.values()]) await s() }
export function useDirty(id: string, dirty: boolean, save: Saver) {
  const ref = useRef(save); ref.current = save
  useEffect(() => {
    if (dirty) reg.set(id, () => ref.current()); else reg.delete(id)
    return () => { reg.delete(id) }
  }, [id, dirty])
}
