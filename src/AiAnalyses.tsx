import { useCallback, useEffect, useState } from 'react'
import { supabase, fmtDate, readCache, writeCache } from './supabase'
import { range } from './ExportZip'
import { TopBar } from './ui'
import type { Profile } from './types'

type Row = { id: string; user_id: string; analyzed_on: string; period_from: string; period_to: string; service: string; title: string | null; shared: boolean; profiles: { nickname: string } | null }
type Full = Row & { body: string }
type Mode = { k: 'list' } | { k: 'detail'; id: string } | { k: 'form'; edit?: Full }
type Draft = { svc: string; other: string; on: string; per: string; from: string; to: string; title: string; body: string; shared: boolean }

const SERVICES = ['ChatGPT', 'Gemini', 'Claude', 'Copilot', '기타']
const PER: [string, string][] = [['7d', '최근 7일'], ['1m', '1개월'], ['3m', '3개월'], ['6m', '6개월'], ['1y', '1년'], ['custom', '직접']]
const MAX = 50000
const label = (r: Row) => r.title?.trim() || `${r.service} 분석`

export default function AiAnalyses({ me, back }: { me: Profile; back: () => void }) {
  const [mode, setMode] = useState<Mode>({ k: 'list' })
  const [tab, setTab] = useState<'mine' | 'family'>('mine')
  const [rows, setRows] = useState<Row[] | null>(null)

  const load = useCallback(async () => {
    const { data } = await supabase.from('ai_analyses')
      .select('id,user_id,analyzed_on,period_from,period_to,service,title,shared,profiles(nickname)')
      .order('analyzed_on', { ascending: false }).order('created_at', { ascending: false }).limit(500)
    setRows((data ?? []) as unknown as Row[])
  }, [])
  useEffect(() => { load() }, [load])

  const goList = () => { setMode({ k: 'list' }); load() }
  const onBack = () => (mode.k === 'list' ? back() : mode.k === 'form' && mode.edit ? setMode({ k: 'detail', id: mode.edit.id }) : setMode({ k: 'list' }))

  if (mode.k === 'form') return <><TopBar title={mode.edit ? '분석 결과 수정' : '분석 결과 저장'} onBack={onBack} /><Form me={me} edit={mode.edit} onSaved={id => { load(); setMode({ k: 'detail', id }) }} /></>
  if (mode.k === 'detail') return <><TopBar title="AI 분석 결과" onBack={onBack} /><Detail me={me} id={mode.id} onEdit={f => setMode({ k: 'form', edit: f })} onDeleted={goList} /></>

  const mine = (rows ?? []).filter(r => r.user_id === me.id), fam = (rows ?? []).filter(r => r.user_id !== me.id)
  const list = tab === 'mine' ? mine : fam
  return (
    <>
      <TopBar title="AI 분석 결과" onBack={onBack} />
      <div className="note">AI가 알려준 분석 결과를 붙여넣어 보관하고, 날짜별로 다시 볼 수 있어요.</div>
      <button className="btn dark" onClick={() => setMode({ k: 'form' })}>＋ 분석 결과 저장하기</button>
      <div className="seg"><button className={tab === 'mine' ? 'on' : ''} onClick={() => setTab('mine')}>내 분석 {mine.length}</button><button className={tab === 'family' ? 'on' : ''} onClick={() => setTab('family')}>가족 분석 {fam.length}</button></div>
      {rows === null && <div className="note">불러오는 중…</div>}
      {rows !== null && list.length === 0 && <div className="empty">{tab === 'mine' ? '아직 저장한 분석 결과가 없어요' : '가족이 공개한 분석 결과가 없어요'}</div>}
      {list.map(r => (
        <button className="aicard" key={r.id} onClick={() => setMode({ k: 'detail', id: r.id })}>
          <div className="row"><b className="t">{label(r)}</b><span className={'badge ' + (r.shared ? 'on' : '')}>{r.user_id !== me.id ? (r.profiles?.nickname ?? '가족') : r.shared ? '가족 공개' : '나만 보기'}</span></div>
          <div className="cap">{r.service} · 분석일 {r.analyzed_on}</div>
          <div className="cap">분석 기간 {r.period_from} ~ {r.period_to}</div>
        </button>
      ))}
    </>
  )
}

function Detail({ me, id, onEdit, onDeleted }: { me: Profile; id: string; onEdit: (f: Full) => void; onDeleted: () => void }) {
  const [r, setR] = useState<Full | null>(null)
  const [msg, setMsg] = useState(''); const [confirm, setConfirm] = useState(false)
  const load = useCallback(async () => {
    const { data } = await supabase.from('ai_analyses').select('*,profiles(nickname)').eq('id', id).maybeSingle()
    setR(data as unknown as Full | null)
  }, [id])
  useEffect(() => { load() }, [load])
  if (!r) return <div className="note">불러오는 중…</div>
  const own = r.user_id === me.id
  const copy = async () => { try { await navigator.clipboard.writeText(r.body); setMsg('본문을 복사했어요') } catch { setMsg('복사하지 못했어요. 글을 길게 눌러 복사해 주세요') } }
  async function toggle() {
    const { error } = await supabase.from('ai_analyses').update({ shared: !r!.shared }).eq('id', id)
    if (error) setMsg('바꾸지 못했어요: ' + error.message); else { setMsg(''); load() }
  }
  async function del() {
    const { error } = await supabase.from('ai_analyses').delete().eq('id', id)
    if (error) setMsg('삭제하지 못했어요: ' + error.message); else onDeleted()
  }
  return (
    <>
      <div className="panel">
        <div className="phead"><h2>{label(r)}</h2></div>
        <div className="kv"><span className="k">AI 서비스</span><span className="v">{r.service}</span></div>
        <div className="kv"><span className="k">분석일</span><span className="v">{r.analyzed_on}</span></div>
        <div className="kv"><span className="k">분석 기간</span><span className="v">{r.period_from} ~ {r.period_to}</span></div>
        <div className="kv"><span className="k">{own ? '공개' : '작성자'}</span><span className="v">{own ? (r.shared ? '가족에게 공개 중' : '나만 보기') : (r.profiles?.nickname ?? '가족')}</span></div>
      </div>
      <div className="panel">
        <div className="phead"><h2>분석 원문</h2><button className="link" onClick={copy}>복사</button></div>
        <div className="pre">{r.body}</div>
      </div>
      {msg && <div className="msg" style={{ color: '#2457C5' }}>{msg}</div>}
      {own && (
        <>
          <label className="toggle panelrow"><span>가족에게 공개 <span className="cap">끄면 나만 볼 수 있어요</span></span><input type="checkbox" checked={r.shared} onChange={toggle} /></label>
          <div className="grid2"><button className="btn out" onClick={() => onEdit(r)}>수정</button>
            {confirm ? <button className="btn dark" onClick={del}>정말 삭제</button> : <button className="btn out" onClick={() => setConfirm(true)}>삭제</button>}</div>
        </>
      )}
    </>
  )
}

function Form({ me, edit, onSaved }: { me: Profile; edit?: Full; onSaved: (id: string) => void }) {
  void me
  const r0 = range('1m')
  const draft = edit ? undefined : readCache<Draft>('aidraft')
  const blank: Draft = { svc: 'ChatGPT', other: '', on: fmtDate(new Date()), per: '1m', from: r0.from, to: r0.to, title: '', body: '', shared: false }
  const init: Draft = edit ? {
    svc: SERVICES.includes(edit.service) ? edit.service : '기타', other: SERVICES.includes(edit.service) ? '' : edit.service, on: edit.analyzed_on,
    per: 'custom', from: edit.period_from, to: edit.period_to, title: edit.title ?? '', body: edit.body, shared: edit.shared,
  } : draft ?? blank
  const [d, setD] = useState<Draft>(init)
  const [showDraft, setShowDraft] = useState(!!draft)
  const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false)
  const set = (p: Partial<Draft>) => { const n = { ...d, ...p }; setD(n); if (!edit) writeCache('aidraft', n) }

  const pickPer = (k: string) => { if (k === 'custom') set({ per: k }); else { const r = range(k); set({ per: k, from: r.from, to: r.to }) } }
  async function paste() {
    try { const t = await navigator.clipboard.readText(); if (t) set({ body: t.slice(0, MAX) }); else setMsg('복사된 내용이 없어요') }
    catch { setMsg('붙여넣기 권한이 없어요. 아래 칸을 길게 눌러 직접 붙여넣어 주세요') }
  }
  async function save() {
    setMsg('')
    const service = (d.svc === '기타' ? d.other : d.svc).trim()
    if (!service) { setMsg('AI 서비스 이름을 입력해 주세요'); return }
    if (!d.body.trim()) { setMsg('분석 원문을 붙여넣어 주세요'); return }
    if (d.body.length > MAX) { setMsg(`원문이 너무 길어요 (최대 ${MAX.toLocaleString()}자)`); return }
    if (!d.from || !d.to || d.to < d.from) { setMsg('분석 기간을 다시 확인해 주세요'); return }
    if (!d.on) { setMsg('분석 날짜를 선택해 주세요'); return }
    setBusy(true)
    const row = { analyzed_on: d.on, period_from: d.from, period_to: d.to, service, title: d.title.trim() || null, body: d.body, shared: d.shared }
    const q = edit ? supabase.from('ai_analyses').update(row).eq('id', edit.id).select('id').single() : supabase.from('ai_analyses').insert(row).select('id').single()
    const { data, error } = await q
    setBusy(false)
    if (error) { setMsg('저장하지 못했어요: ' + error.message); return }
    if (!edit) writeCache('aidraft', null)
    onSaved(data.id as string)
  }
  return (
    <>
      {showDraft && !edit && <div className="note">작성하던 내용을 불러왔어요. <button className="link" onClick={() => { writeCache('aidraft', null); setD(blank); setShowDraft(false) }}>지우고 새로 쓰기</button></div>}
      <div className="panel">
        <div className="phead"><h2>① AI 서비스</h2></div>
        <div className="chips">{SERVICES.map(s => <button key={s} className={'chip ' + (d.svc === s ? 'on' : '')} onClick={() => set({ svc: s })}>{s}</button>)}</div>
        {d.svc === '기타' && <div className="pbody"><input className="inp" aria-label="AI 서비스 이름" placeholder="서비스 이름" value={d.other} onChange={e => set({ other: e.target.value })} /></div>}
      </div>
      <div className="panel">
        <div className="phead"><h2>② 분석 날짜·기간</h2></div>
        <div className="pbody">
          <label className="lab">분석 날짜<input className="inp" type="date" max={fmtDate(new Date())} value={d.on} onChange={e => set({ on: e.target.value })} /></label>
          <div className="lab">분석한 기록 기간<div className="chips flat">{PER.map(([k, n]) => <button key={k} className={'chip ' + (d.per === k ? 'on' : '')} onClick={() => pickPer(k)}>{n}</button>)}</div></div>
          <div className="dates" style={{ padding: 0 }}><input className="inp" type="date" aria-label="기간 시작" value={d.from} max={d.to} onChange={e => set({ from: e.target.value, per: 'custom' })} /><span>~</span><input className="inp" type="date" aria-label="기간 끝" value={d.to} min={d.from} onChange={e => set({ to: e.target.value, per: 'custom' })} /></div>
          <label className="lab">제목 (선택)<input className="inp" maxLength={80} placeholder={`${d.svc === '기타' ? 'AI' : d.svc} 분석`} value={d.title} onChange={e => set({ title: e.target.value })} /></label>
        </div>
      </div>
      <div className="panel">
        <div className="phead"><h2>③ 분석 원문</h2><button className="link" onClick={paste}>클립보드에서 붙여넣기</button></div>
        <div className="pbody"><textarea className="ta tall" aria-label="분석 원문" placeholder="AI가 알려준 분석 결과를 여기에 붙여넣어 주세요" value={d.body} maxLength={MAX} onChange={e => set({ body: e.target.value })} />
          <div className="cap">{d.body.length.toLocaleString()} / {MAX.toLocaleString()}자 · 글자 그대로 저장돼요</div></div>
      </div>
      <label className="toggle panelrow"><span>가족에게 공개 <span className="cap">기본은 나만 보기예요</span></span><input type="checkbox" checked={d.shared} onChange={e => set({ shared: e.target.checked })} /></label>
      {msg && <div className="msg">{msg}</div>}
      <button className="btn dark" disabled={busy} onClick={save}>{busy ? '저장 중…' : edit ? '수정 저장' : '저장'}</button>
    </>
  )
}
