"use client";

import { useState, useTransition, useRef } from "react";
import {
  Crosshair, Plus, Phone, Globe, GlobeOff, ChevronRight, ChevronLeft,
  MessageCircle, ArrowRightLeft, Trash2, Pencil, X, Check, Loader2, ExternalLink,
} from "lucide-react";
import type { Prospect, ProspectStatus } from "./actions";
import {
  createProspect, updateProspectStatus, updateProspect,
  deleteProspect, convertToLead,
} from "./actions";

// ─── Colunas do board ───────────────────────────────────────────────────────
const COLUMNS: { status: ProspectStatus; label: string; color: string; bg: string }[] = [
  { status: "ENCONTRADA",  label: "Encontrada",  color: "text-slate-600",  bg: "bg-slate-100" },
  { status: "ABORDADA",    label: "Abordada",    color: "text-blue-600",   bg: "bg-blue-100" },
  { status: "INTERESSADA", label: "Interessada", color: "text-amber-600",  bg: "bg-amber-100" },
  { status: "CONVERTIDA",  label: "Convertida",  color: "text-green-600",  bg: "bg-green-100" },
];

const STATUS_ORDER: ProspectStatus[] = ["ENCONTRADA", "ABORDADA", "INTERESSADA", "CONVERTIDA"];

const SEGMENTS = [
  "Academia / Fitness", "Barbearia", "Restaurante", "Clínica", "Advocacia",
  "Imobiliária", "Escola", "Comércio", "Serviços", "Indústria", "Outro",
];

// ─── Helpers ────────────────────────────────────────────────────────────────
function buildWhatsAppUrl(prospect: Prospect): string {
  const phone = (prospect.phone ?? "").replace(/\D/g, "");
  const number = phone.startsWith("55") ? phone : `55${phone}`;
  const msg = encodeURIComponent(
    `Oi ${prospect.name}, encontrei a empresa de vocês no Google mas não vi que têm site. ` +
    `Trabalho criando sites profissionais para negócios como o seu e acredito que poderia ` +
    `ajudar a atrair mais clientes. Posso te mostrar como ficaria? 🚀`
  );
  return `https://wa.me/${number}?text=${msg}`;
}

// ─── Modal de criação / edição ───────────────────────────────────────────────
interface ModalProps {
  prospect?: Prospect;
  onClose: () => void;
  onSaved: (p: Prospect) => void;
}

function ProspectModal({ prospect, onClose, onSaved }: ModalProps) {
  const isEdit = !!prospect;
  const [name, setName] = useState(prospect?.name ?? "");
  const [segment, setSegment] = useState(prospect?.segment ?? "");
  const [city, setCity] = useState(prospect?.city ?? "");
  const [phone, setPhone] = useState(prospect?.phone ?? "");
  const [hasWebsite, setHasWebsite] = useState(prospect?.hasWebsite ?? false);
  const [notes, setNotes] = useState(prospect?.notes ?? "");
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState("");

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || !segment.trim()) { setError("Nome e nicho são obrigatórios"); return; }
    setError("");

    startTransition(async () => {
      if (isEdit) {
        await updateProspect(prospect!.id, {
          name: name.trim(), segment: segment.trim(),
          city: city.trim() || null, phone: phone.trim() || null,
          hasWebsite, notes: notes.trim() || null,
        });
        onSaved({ ...prospect!, name, segment, city: city || null, phone: phone || null, hasWebsite, notes: notes || null });
      } else {
        const res = await createProspect({
          name: name.trim(), segment: segment.trim(),
          city: city.trim() || undefined, phone: phone.trim() || undefined,
          hasWebsite, notes: notes.trim() || undefined,
        });
        if (!res.ok) { setError(res.error ?? "Erro ao salvar"); return; }
        onSaved({
          id: res.id!, name, segment, city: city || null, phone: phone || null,
          hasWebsite, notes: notes || null, status: "ENCONTRADA",
          convertedLeadId: null, ownerId: null,
          createdAt: new Date(), updatedAt: new Date(),
        });
      }
      onClose();
    });
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="bg-white rounded-xl shadow-2xl w-full max-w-md">
        <div className="flex items-center justify-between p-5 border-b">
          <h2 className="font-semibold text-gray-900">{isEdit ? "Editar Empresa" : "Nova Empresa"}</h2>
          <button onClick={onClose} className="p-1 rounded hover:bg-gray-100 text-gray-500"><X className="w-4 h-4" /></button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Nome da Empresa *</label>
            <input
              className="w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand"
              placeholder="Ex: Academia Vitalize"
              value={name} onChange={e => setName(e.target.value)} autoFocus
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Nicho / Segmento *</label>
            <div className="relative">
              <input
                className="w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand"
                placeholder="Ex: Academia / Fitness"
                list="segments-list"
                value={segment} onChange={e => setSegment(e.target.value)}
              />
              <datalist id="segments-list">
                {SEGMENTS.map(s => <option key={s} value={s} />)}
              </datalist>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">Cidade</label>
              <input
                className="w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand"
                placeholder="Ex: Natal"
                value={city} onChange={e => setCity(e.target.value)}
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">WhatsApp</label>
              <input
                className="w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand"
                placeholder="84999999999"
                value={phone} onChange={e => setPhone(e.target.value)}
              />
            </div>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setHasWebsite(!hasWebsite)}
              className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-sm font-medium transition-colors ${
                hasWebsite
                  ? "border-green-300 bg-green-50 text-green-700"
                  : "border-red-300 bg-red-50 text-red-700"
              }`}
            >
              {hasWebsite ? <Globe className="w-4 h-4" /> : <GlobeOff className="w-4 h-4" />}
              {hasWebsite ? "Tem site" : "Sem site"}
            </button>
            <span className="text-xs text-gray-500">
              {hasWebsite ? "Empresa já possui website" : "Empresa não tem website — oportunidade!"}
            </span>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Observações</label>
            <textarea
              className="w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-brand resize-none"
              rows={2} placeholder="Anotações sobre a empresa..."
              value={notes} onChange={e => setNotes(e.target.value)}
            />
          </div>

          {error && <p className="text-sm text-red-600">{error}</p>}

          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={onClose} className="px-4 py-2 text-sm border rounded-lg hover:bg-gray-50">Cancelar</button>
            <button
              type="submit" disabled={pending}
              className="px-4 py-2 text-sm bg-brand text-white rounded-lg hover:opacity-90 disabled:opacity-50 flex items-center gap-2"
            >
              {pending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
              {isEdit ? "Salvar" : "Adicionar"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ─── Card do prospect ────────────────────────────────────────────────────────
interface CardProps {
  prospect: Prospect;
  onEdit: (p: Prospect) => void;
  onMove: (id: string, dir: "prev" | "next") => void;
  onDelete: (id: string) => void;
  onConvert: (p: Prospect) => void;
  colIndex: number;
}

function ProspectCard({ prospect, onEdit, onMove, onDelete, onConvert, colIndex }: CardProps) {
  const [deleting, startDelete] = useTransition();
  const [converting, startConvert] = useTransition();
  const isConverted = prospect.status === "CONVERTIDA";

  return (
    <div className={`bg-white rounded-xl border shadow-sm p-3.5 space-y-2.5 ${isConverted ? "opacity-70" : ""}`}>
      {/* Header */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-medium text-gray-900 text-sm leading-tight truncate">{prospect.name}</p>
          <p className="text-xs text-gray-500 mt-0.5">{prospect.segment}</p>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {prospect.hasWebsite ? (
            <span title="Tem site" className="p-1 text-green-600"><Globe className="w-3.5 h-3.5" /></span>
          ) : (
            <span title="Sem site" className="p-1 text-red-500"><GlobeOff className="w-3.5 h-3.5" /></span>
          )}
        </div>
      </div>

      {/* Meta */}
      <div className="flex flex-wrap gap-x-3 gap-y-1">
        {prospect.city && (
          <span className="text-xs text-gray-500">📍 {prospect.city}</span>
        )}
        {prospect.phone && (
          <span className="text-xs text-gray-500">
            <Phone className="w-3 h-3 inline mr-0.5" />{prospect.phone}
          </span>
        )}
        {prospect.source && (
          <span className="text-xs text-violet-600" title="Importado automaticamente">⚡ {prospect.source}</span>
        )}
        {prospect.profileUrl && /^https:\/\//.test(prospect.profileUrl) && (
          <a href={prospect.profileUrl} target="_blank" rel="noopener noreferrer" className="text-xs text-blue-600 hover:underline inline-flex items-center gap-0.5">
            Ver perfil <ExternalLink className="w-3 h-3" />
          </a>
        )}
      </div>

      {/* Notes */}
      {prospect.notes && (
        <p className="text-xs text-gray-500 bg-gray-50 rounded-lg px-2.5 py-1.5 leading-relaxed line-clamp-2">
          {prospect.notes}
        </p>
      )}

      {/* Actions */}
      {!isConverted && (
        <div className="flex items-center gap-1.5 pt-1 border-t">
          {/* WhatsApp */}
          {prospect.phone && (
            <a
              href={buildWhatsAppUrl(prospect)}
              target="_blank"
              rel="noopener noreferrer"
              title="Enviar mensagem no WhatsApp"
              className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-white bg-green-500 hover:bg-green-600 rounded-lg transition-colors"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              WhatsApp
            </a>
          )}

          {/* Converter para Lead */}
          <button
            onClick={() => { startConvert(async () => { onConvert(prospect); }); }}
            disabled={converting}
            title="Converter para Lead no Pipeline"
            className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-brand border border-brand/30 hover:bg-brand/5 rounded-lg transition-colors disabled:opacity-50"
          >
            {converting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ArrowRightLeft className="w-3.5 h-3.5" />}
            Lead
          </button>

          <div className="flex-1" />

          {/* Mover ◀ ▶ */}
          {colIndex > 0 && (
            <button
              onClick={() => onMove(prospect.id, "prev")}
              title="Voltar etapa"
              className="p-1.5 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-lg"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
          )}
          {colIndex < STATUS_ORDER.length - 1 && (
            <button
              onClick={() => onMove(prospect.id, "next")}
              title="Avançar etapa"
              className="p-1.5 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-lg"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          )}

          {/* Editar */}
          <button
            onClick={() => onEdit(prospect)}
            title="Editar"
            className="p-1.5 text-gray-400 hover:text-blue-600 hover:bg-blue-50 rounded-lg"
          >
            <Pencil className="w-3.5 h-3.5" />
          </button>

          {/* Deletar */}
          <button
            onClick={() => { if (confirm("Excluir esta empresa?")) startDelete(async () => { onDelete(prospect.id); }); }}
            disabled={deleting}
            title="Excluir"
            className="p-1.5 text-gray-400 hover:text-red-600 hover:bg-red-50 rounded-lg"
          >
            {deleting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
          </button>
        </div>
      )}

      {/* Convertida badge */}
      {isConverted && (
        <div className="flex items-center gap-1.5 pt-1 border-t">
          <Check className="w-3.5 h-3.5 text-green-600" />
          <span className="text-xs text-green-700 font-medium">Convertido para Lead</span>
          {prospect.convertedLeadId && (
            <a
              href="/pipeline"
              className="ml-auto flex items-center gap-1 text-xs text-blue-600 hover:underline"
            >
              Ver no pipeline <ExternalLink className="w-3 h-3" />
            </a>
          )}
        </div>
      )}
    </div>
  );
}

// ─── Coluna do board ─────────────────────────────────────────────────────────
interface ColumnProps {
  status: ProspectStatus;
  label: string;
  color: string;
  bg: string;
  items: Prospect[];
  colIndex: number;
  onEdit: (p: Prospect) => void;
  onMove: (id: string, dir: "prev" | "next") => void;
  onDelete: (id: string) => void;
  onConvert: (p: Prospect) => void;
}

function ProspectColumn({ status, label, color, bg, items, colIndex, onEdit, onMove, onDelete, onConvert }: ColumnProps) {
  return (
    <div className="flex flex-col min-w-[260px] flex-1 max-w-xs">
      {/* Header */}
      <div className={`flex items-center gap-2 px-3 py-2 rounded-xl mb-3 ${bg}`}>
        <span className={`text-xs font-semibold ${color}`}>{label.toUpperCase()}</span>
        <span className={`ml-auto text-xs font-bold ${color}`}>{items.length}</span>
      </div>

      {/* Cards */}
      <div className="flex flex-col gap-2.5 flex-1">
        {items.length === 0 && (
          <div className="flex flex-col items-center justify-center py-10 text-center border-2 border-dashed border-gray-200 rounded-xl text-gray-400">
            <Crosshair className="w-7 h-7 mb-2 opacity-30" />
            <p className="text-xs">Nenhuma empresa aqui</p>
          </div>
        )}
        {items.map(p => (
          <ProspectCard
            key={p.id}
            prospect={p}
            colIndex={colIndex}
            onEdit={onEdit}
            onMove={onMove}
            onDelete={onDelete}
            onConvert={onConvert}
          />
        ))}
      </div>
    </div>
  );
}

// ─── Board principal ─────────────────────────────────────────────────────────
export function ProspeccaoBoard({ initialProspects }: { initialProspects: Prospect[] }) {
  const [items, setItems] = useState<Prospect[]>(initialProspects);
  const [modal, setModal] = useState<{ open: boolean; editing?: Prospect }>({ open: false });
  const [convertSuccess, setConvertSuccess] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  // Stats
  const total = items.length;
  const semSite = items.filter(p => !p.hasWebsite && p.status !== "CONVERTIDA").length;
  const convertidas = items.filter(p => p.status === "CONVERTIDA").length;

  function handleSaved(p: Prospect) {
    setItems(prev => {
      const idx = prev.findIndex(x => x.id === p.id);
      if (idx >= 0) {
        const copy = [...prev];
        copy[idx] = p;
        return copy;
      }
      return [p, ...prev];
    });
  }

  function handleMove(id: string, dir: "prev" | "next") {
    const idx = items.findIndex(x => x.id === id);
    if (idx < 0) return;
    const colIdx = STATUS_ORDER.indexOf(items[idx].status);
    const newColIdx = dir === "next" ? colIdx + 1 : colIdx - 1;
    if (newColIdx < 0 || newColIdx >= STATUS_ORDER.length) return;
    const newStatus = STATUS_ORDER[newColIdx];

    // Optimistic
    setItems(prev => prev.map(x => x.id === id ? { ...x, status: newStatus } : x));

    startTransition(async () => {
      await updateProspectStatus(id, newStatus);
    });
  }

  function handleDelete(id: string) {
    setItems(prev => prev.filter(x => x.id !== id));
    startTransition(async () => {
      await deleteProspect(id);
    });
  }

  async function handleConvert(prospect: Prospect) {
    const res = await convertToLead(prospect.id);
    if (res.ok) {
      setItems(prev => prev.map(x =>
        x.id === prospect.id
          ? { ...x, status: "CONVERTIDA", convertedLeadId: res.leadId ?? null }
          : x
      ));
      setConvertSuccess(prospect.name);
      setTimeout(() => setConvertSuccess(null), 4000);
    } else {
      alert("Erro ao converter: " + res.error);
    }
  }

  return (
    <div className="flex flex-col h-full">
      {/* Toast de conversão */}
      {convertSuccess && (
        <div className="fixed top-5 right-5 z-50 flex items-center gap-2 bg-green-600 text-white px-4 py-3 rounded-xl shadow-lg text-sm font-medium animate-in slide-in-from-top">
          <Check className="w-4 h-4" />
          <strong>{convertSuccess}</strong> enviado ao Pipeline de Vendas!
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div>
          <h1 className="text-xl font-bold text-gray-900 flex items-center gap-2">
            <Crosshair className="w-5 h-5 text-brand" />
            Prospecção de Empresas
          </h1>
          <p className="text-sm text-gray-500 mt-0.5">
            {total} empresa{total !== 1 ? "s" : ""} ·{" "}
            <span className="text-red-600 font-medium">{semSite} sem site</span> ·{" "}
            <span className="text-green-600 font-medium">{convertidas} convertida{convertidas !== 1 ? "s" : ""}</span>
          </p>
        </div>
        <button
          onClick={() => setModal({ open: true })}
          className="flex items-center gap-2 px-4 py-2 bg-brand text-white rounded-xl text-sm font-medium hover:opacity-90 transition-opacity"
        >
          <Plus className="w-4 h-4" />
          Nova Empresa
        </button>
      </div>

      {/* Board */}
      <div className="flex gap-4 overflow-x-auto pb-6 flex-1 items-start">
        {COLUMNS.map((col, colIdx) => {
          const colItems = items.filter(p => p.status === col.status);
          return (
            <ProspectColumn
              key={col.status}
              {...col}
              colIndex={colIdx}
              items={colItems}
              onEdit={p => setModal({ open: true, editing: p })}
              onMove={handleMove}
              onDelete={handleDelete}
              onConvert={handleConvert}
            />
          );
        })}
      </div>

      {/* Modal */}
      {modal.open && (
        <ProspectModal
          prospect={modal.editing}
          onClose={() => setModal({ open: false })}
          onSaved={handleSaved}
        />
      )}
    </div>
  );
}
