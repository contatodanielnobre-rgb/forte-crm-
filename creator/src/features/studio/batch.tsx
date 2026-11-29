/* Envio das imagens de treino em lotes: o envio para sozinho no limite (ou no botão Parar), avisa num popup e guarda
   o que ficou de fora para o lote seguinte, depois do treino. */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { toast } from 'sonner'
import { ArrowRight, BrainCircuit, HardDrive, Hourglass, Square, UploadCloud, X } from 'lucide-react'
import { Modal, Spinner } from '@/components/ui'
import { uploadAssets, type UploadEnd, type UploadState } from './data'
import type { AssetKind, StudioAsset } from './types'

/** quantas imagens já estão no lote atual: contam só as enviadas depois do último treino */
export function batchPending(list: { created_at: string }[], trainedAt?: string | null) {
  const since = trainedAt ? Date.parse(trainedAt) : -Infinity
  return list.reduce((n, a) => n + (Date.parse(a.created_at) > since ? 1 : 0), 0)
}

/** o que a pessoa escolheu e não coube fica aqui enquanto a página estiver aberta */
const waiting = new Map<string, File[]>()

export interface BatchNotice extends UploadEnd { max: number; filled: number }
export interface BatchArgs {
  brandId: string; kind: AssetKind; userId: string; files: File[]
  /** tamanho do lote e quantas imagens já estão nele */
  max: number; pending: number
  bytesLeft: number; maxSide?: number; compact?: boolean; known?: StudioAsset[]; tags?: string[]
}

export function useBatchUpload(key: string) {
  const [uploads, setUploads] = useState<UploadState[]>([])
  const [running, setRunning] = useState(false)
  const [stopping, setStopping] = useState(false)
  const [plan, setPlan] = useState({ total: 0, extra: 0 })
  const [notice, setNotice] = useState<BatchNotice | null>(null)
  const [rest, setRest] = useState<File[]>(() => waiting.get(key) ?? [])
  const ctrl = useRef<AbortController | null>(null)
  const lock = useRef(false)
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  useEffect(() => setRest(waiting.get(key) ?? []), [key])

  const keep = (files: File[]) => { if (files.length) waiting.set(key, files); else waiting.delete(key); setRest(files) }

  const send = async (a: BatchArgs): Promise<StudioAsset[]> => {
    if (lock.current) return []
    lock.current = true
    const c = new AbortController(); ctrl.current = c
    const room = Math.max(0, a.max - a.pending)
    const total = Math.min(room, a.files.length)
    // o que já esperava continua na fila (menos o que foi escolhido de novo)
    const mark = (f: File) => `${f.name}|${f.size}`
    const chosen = new Set(a.files.map(mark))
    const before = (waiting.get(key) ?? []).filter((f) => !chosen.has(mark(f)))
    setRunning(true); setStopping(false); setNotice(null); setPlan({ total, extra: a.files.length - total }); setRest([])
    let end: UploadEnd = { sent: 0, failed: 0, left: 0, same: 0, stopped: null }
    let states: UploadState[] = []
    try {
      const created = await uploadAssets(a.brandId, a.files, a.kind, a.userId, { bytesLeft: Math.max(0, a.bytesLeft), refsLeft: room },
        (u) => { states = u; setUploads(u) }, 3, { maxSide: a.maxSide, compact: a.compact, known: a.known, tags: a.tags, signal: c.signal, onEnd: (e) => { end = e } })
      const left = a.files.filter((_, i) => states[i]?.status === 'skipped')
      keep([...before, ...left])
      const filled = a.pending + created.length
      if (end.same) toast.info(`${end.same} imagem(ns) já estavam na pasta e foram puladas.`)
      if (end.stopped === 'user') toast.info(`Envio parado. ${created.length} entraram e ${end.left} ficaram de fora.`)
      else if (end.stopped || (created.length > 0 && filled >= a.max)) {
        if (alive.current) setNotice({ ...end, max: a.max, filled })
        else toast.info('O envio parou no limite do lote. Treine para liberar o próximo.')
      }
      return created
    } finally { lock.current = false; setRunning(false) }
  }

  return {
    uploads, running, stopping, plan, notice, rest, send,
    stop: () => { setStopping(true); ctrl.current?.abort() },
    clear: () => setUploads([]),
    closeNotice: () => setNotice(null),
    dropRest: () => keep([]),
  }
}
export type Batch = ReturnType<typeof useBatchUpload>

/** andamento do envio, com o botão de parar; ao terminar, o resumo e os arquivos com problema */
export function BatchProgress({ batch }: { batch: Batch }) {
  const { uploads, running, stopping, plan } = batch
  if (!uploads.length) return null
  const done = uploads.filter((u) => u.status === 'done').length
  const errors = uploads.filter((u) => u.status === 'error')
  const out = uploads.filter((u) => u.status === 'skipped').length
  const total = Math.max(plan.total, done, 1)
  return (
    <div className="card mt-4 p-4" data-testid="batch-progress" data-running={running}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-sm font-semibold" data-testid="batch-status">
          {running && <Spinner className="h-4 w-4" />}
          {running ? (stopping ? 'Parando…' : `Enviando ${done} de ${total}…`) : `Envio finalizado · ${done} ok${errors.length ? ` · ${errors.length} com erro` : ''}${out ? ` · ${out} não enviados` : ''}`}
        </p>
        {running
          ? <button type="button" className="btn-danger btn-sm" onClick={batch.stop} disabled={stopping} data-testid="batch-stop"><Square className="h-3.5 w-3.5 fill-current" />Parar envio</button>
          : <button type="button" className="btn-ghost btn-sm" onClick={batch.clear}><X className="h-3.5 w-3.5" />Fechar</button>}
      </div>
      {running && <div className="mt-2.5 h-2 overflow-hidden rounded-full bg-zinc-500/20"><div className="h-full rounded-full bg-gradient-to-r from-brand to-brand-light transition-[width] duration-300" style={{ width: `${Math.min(100, (done / total) * 100)}%` }} /></div>}
      {running && plan.extra > 0 && <p className="mt-2 text-xs text-zinc-500">Cabem {plan.total} neste lote. O envio para sozinho ao chegar lá.</p>}
      {errors.length > 0 && <ul className="mt-2.5 max-h-28 space-y-1 overflow-y-auto text-xs text-brand">{errors.map((u) => <li key={u.id} className="truncate"><b>{u.name}</b>: {u.error}</li>)}</ul>}
    </div>
  )
}

/** imagens já escolhidas que esperam o próximo lote */
export function BatchRest({ batch, room, noun, onSend }: { batch: Batch; room: number; noun: string; onSend: (files: File[]) => void }) {
  const n = batch.rest.length
  if (!n || batch.running) return null
  return (
    <div className="card mt-4 flex flex-wrap items-center gap-3 p-4" data-testid="batch-rest">
      <Hourglass className="h-5 w-5 shrink-0 text-brand" />
      <p className="min-w-[200px] flex-1 text-sm"><b>{n} {noun}</b> que você escolheu estão esperando. {room > 0 ? 'O próximo lote está liberado.' : 'Treine este lote para liberar o próximo.'}</p>
      <button type="button" className="btn-ghost btn-sm" onClick={batch.dropRest}>Descartar</button>
      <button type="button" className="btn-brand btn-sm" disabled={room <= 0} onClick={() => onSend(batch.rest)} data-testid="batch-rest-send"><UploadCloud className="h-3.5 w-3.5" />Enviar {room > 0 && n > room ? `as próximas ${room}` : 'agora'}</button>
    </div>
  )
}

const RING = 2 * Math.PI * 52

/** o popup: chegou no limite (ou o espaço acabou) */
export function BatchDialog({ notice: n, onClose, noun, onTrain, trainHint, fixed, steps }: {
  notice: BatchNotice | null; onClose: () => void; noun: string; onTrain?: () => void; trainHint?: ReactNode
  /** limite que não se libera treinando (máximo da ferramenta) */
  fixed?: { title: string; text: string }; steps?: [string, string]
}) {
  const [draw, setDraw] = useState(false)
  useEffect(() => { setDraw(false); if (!n) return; const t = setTimeout(() => setDraw(true), 60); return () => clearTimeout(t) }, [n])
  if (!n) return null
  const storage = n.stopped === 'storage'
  const pct = storage ? 1 : Math.min(1, n.filled / n.max)
  const [one, two] = steps ?? ['Treinar este lote', `Subir os próximos ${n.max}`]
  return (
    <Modal open onClose={onClose} size="sm" title={storage ? 'O espaço desta pasta encheu' : fixed?.title ?? 'Você chegou no limite deste lote'}
      footer={<>
        <button type="button" className={onTrain && !storage ? 'btn-outline' : 'btn-brand'} onClick={onClose} data-testid="batch-ok">Entendi</button>
        {onTrain && !storage && <button type="button" className="btn-brand" onClick={() => { onClose(); onTrain() }} data-testid="batch-train"><BrainCircuit className="h-4 w-4" />Treinar agora</button>}
      </>}>
      <div className="flex flex-col items-center text-center" data-testid="batch-dialog">
        <div className="relative mb-4 h-36 w-36">
          <span className="absolute inset-3 animate-pulse rounded-full bg-brand/20 blur-2xl" aria-hidden />
          <svg viewBox="0 0 120 120" className="relative h-full w-full -rotate-90 text-brand" aria-hidden>
            <circle cx="60" cy="60" r="52" fill="none" stroke="currentColor" strokeWidth="10" opacity=".16" />
            <circle cx="60" cy="60" r="52" fill="none" stroke="currentColor" strokeWidth="10" strokeLinecap="round" strokeDasharray={RING} strokeDashoffset={RING * (1 - (draw ? pct : 0))} style={{ transition: 'stroke-dashoffset 900ms cubic-bezier(.22,1,.36,1)' }} />
          </svg>
          <span className="absolute inset-0 flex flex-col items-center justify-center">
            {storage ? <HardDrive className="h-10 w-10 text-brand" /> : <><b className="font-display text-3xl font-bold leading-none">{Math.min(n.filled, n.max)}</b><span className="mt-1 text-xs text-zinc-500">de {n.max}</span></>}
          </span>
        </div>
        <p className="text-[15px] font-semibold" data-testid="batch-text">
          {n.sent > 0 ? `O envio parou sozinho: entraram ${n.sent} ${noun}` : storage ? 'Não há espaço para mais imagens' : 'Este lote já está cheio, então nada novo foi enviado'}
          {n.left > 0 ? ` e ${n.left} ficaram de fora.` : '.'}
        </p>
        {storage ? <p className="mt-2 text-sm text-zinc-500">Apague as imagens que você não usa mais para liberar espaço e envie de novo.</p> : fixed ? <p className="mt-2 text-sm text-zinc-500">{fixed.text}</p> : (
          <>
            <p className="mt-2 text-sm text-zinc-500">Você pode subir <b>{n.max} por vez</b>. {trainHint ?? 'Treine a IA com este lote primeiro e depois suba os próximos.'}</p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2 text-xs font-semibold">
              <span className="rounded-full bg-brand px-3 py-1.5 text-white">1. {one}</span>
              <ArrowRight className="h-3.5 w-3.5 text-zinc-500" />
              <span className="rounded-full border border-zinc-500/30 px-3 py-1.5">2. {two}</span>
            </div>
            {n.left > 0 && <p className="mt-3 text-xs text-zinc-500">As que ficaram de fora esperam aqui na tela. Depois do treino é só tocar em Enviar.</p>}
          </>
        )}
      </div>
    </Modal>
  )
}
