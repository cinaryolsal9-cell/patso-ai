import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Link2, MessageSquare, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import type { ConversationThread } from '../types';

interface ChatHistoryPanelProps {
  assistantName: string;
  threads: ConversationThread[];
  activeThreadId: string | null;
  onSelectThread: (threadId: string) => void;
  onNewChat: () => void;
  onRenameThread: (threadId: string, newTitle: string) => void;
  onDeleteThread: (threadId: string) => void;
  onCloseMobile?: () => void;
}

function formatRelativeTimeTr(timestamp: number): string {
  const diffMs = Date.now() - timestamp;
  const diffMin = Math.floor(diffMs / 60000);
  if (diffMin < 1) return 'Az önce';
  if (diffMin < 60) return `${diffMin} dk önce`;
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `${diffHours} sa önce`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) return 'Dün';
  if (diffDays < 7) return `${diffDays} gün önce`;
  return new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short' }).format(new Date(timestamp));
}

export function ChatHistoryPanel({
  assistantName,
  threads,
  activeThreadId,
  onSelectThread,
  onNewChat,
  onRenameThread,
  onDeleteThread,
  onCloseMobile,
}: ChatHistoryPanelProps) {
  const [query, setQuery] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editValue, setEditValue] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const editInputRef = useRef<HTMLInputElement>(null);

  const handleCopyLink = (threadId: string) => {
    const url = `${window.location.origin}/c/${encodeURIComponent(threadId)}`;
    void navigator.clipboard?.writeText(url).then(() => {
      setCopiedId(threadId);
      window.setTimeout(() => setCopiedId((prev) => (prev === threadId ? null : prev)), 1800);
    }).catch(() => {
      // Ignore clipboard failures quietly
    });
  };

  useEffect(() => {
    if (editingId && editInputRef.current) {
      editInputRef.current.focus();
      editInputRef.current.select();
    }
  }, [editingId]);

  const sortedThreads = useMemo(() => {
    const q = query.trim().toLocaleLowerCase('tr-TR');
    const ordered = [...threads].sort((a, b) => b.updatedAt - a.updatedAt);
    if (!q) return ordered;
    return ordered.filter(
      (t) =>
        t.title.toLocaleLowerCase('tr-TR').includes(q) ||
        t.messages.some((m) => m.text.toLocaleLowerCase('tr-TR').includes(q))
    );
  }, [threads, query]);

  const startRename = (thread: ConversationThread) => {
    setConfirmDeleteId(null);
    setEditingId(thread.id);
    setEditValue(thread.title);
  };

  const cancelRename = () => {
    setEditingId(null);
    setEditValue('');
  };

  const commitRename = () => {
    if (!editingId) return;
    const cleaned = editValue.trim();
    if (cleaned) {
      onRenameThread(editingId, cleaned.slice(0, 80));
    }
    setEditingId(null);
    setEditValue('');
  };

  const handleRequestDelete = (threadId: string) => {
    setEditingId(null);
    setConfirmDeleteId(threadId);
  };

  const handleConfirmDelete = (threadId: string) => {
    setConfirmDeleteId(null);
    onDeleteThread(threadId);
  };

  return (
    <div className="flex h-full flex-col bg-[#111114] border-r border-[#27272A]">
      {/* Panel Header */}
      <div className="p-3.5 border-b border-[#27272A] space-y-2.5 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-xs font-semibold tracking-tight text-white truncate">Sohbet Geçmişi</h2>
            <p className="text-[11px] text-zinc-400 truncate">{assistantName}</p>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={onNewChat}
              className="inline-flex items-center gap-1 rounded-lg bg-[#18181C] border border-[#27272A] px-2.5 py-1.5 text-[11px] font-medium text-white hover:bg-[#222228] hover:border-[#3F3F46] transition-colors whitespace-nowrap"
              title="Yeni sohbet başlat"
            >
              <Plus className="h-3 w-3" />
              Yeni
            </button>
            {onCloseMobile && (
              <button
                type="button"
                onClick={onCloseMobile}
                className="rounded-md p-1 text-zinc-400 hover:bg-[#222228] hover:text-white transition-colors"
                aria-label="Geçmiş panelini kapat"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>

        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Sohbetlerde ara..."
            className="w-full rounded-lg border border-[#27272A] bg-[#18181C] py-1.5 pl-8 pr-2.5 text-xs text-white placeholder:text-zinc-500 focus:border-[#3B82F6] focus:outline-none"
          />
        </div>
      </div>

      {/* Saved Conversations List */}
      <div className="flex-1 overflow-y-auto thin-scroll p-2 space-y-1">
        {sortedThreads.map((thread) => {
          const isActive = thread.id === activeThreadId;
          const isEditing = thread.id === editingId;
          const isConfirmingDelete = thread.id === confirmDeleteId;
          const messageCount = thread.messages.length;

          return (
            <div
              key={thread.id}
              className={`group rounded-lg transition-colors border ${
                isActive
                  ? 'bg-[#172554]/55 border-[#3B82F6]/45 text-white'
                  : 'border-transparent text-zinc-300 hover:bg-[#1A1A20]'
              }`}
            >
              {isEditing ? (
                <div className="flex items-center gap-1 p-1.5">
                  <input
                    ref={editInputRef}
                    type="text"
                    value={editValue}
                    maxLength={80}
                    onChange={(e) => setEditValue(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        commitRename();
                      } else if (e.key === 'Escape') {
                        e.preventDefault();
                        cancelRename();
                      }
                    }}
                    className="min-w-0 flex-1 rounded-md border border-[#3B82F6] bg-[#09090B] px-2 py-1 text-xs text-white focus:outline-none"
                    aria-label="Sohbet başlığını düzenle"
                  />
                  <button
                    type="button"
                    onClick={commitRename}
                    className="rounded-md p-1 text-emerald-400 hover:bg-[#222228] shrink-0"
                    title="Kaydet"
                    aria-label="Yeni adı kaydet"
                  >
                    <Check className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={cancelRename}
                    className="rounded-md p-1 text-zinc-400 hover:bg-[#222228] hover:text-white shrink-0"
                    title="Vazgeç"
                    aria-label="Yeniden adlandırmaktan vazgeç"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ) : isConfirmingDelete ? (
                <div className="flex items-center justify-between gap-2 px-2.5 py-2">
                  <span className="text-[11px] font-medium text-red-200 truncate">Silinsin mi?</span>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleConfirmDelete(thread.id)}
                      className="rounded bg-red-600 px-2 py-0.5 text-[11px] font-medium text-white hover:bg-red-500 transition-colors"
                    >
                      Sil
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(null)}
                      className="rounded bg-[#222228] px-2 py-0.5 text-[11px] text-zinc-300 hover:text-white transition-colors"
                    >
                      İptal
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex items-start justify-between gap-1 px-2.5 py-2">
                  <button
                    type="button"
                    onClick={() => onSelectThread(thread.id)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <MessageSquare
                        className={`h-3.5 w-3.5 shrink-0 ${
                          isActive ? 'text-blue-300' : 'text-zinc-500'
                        }`}
                      />
                      <span
                        className={`block truncate text-xs ${
                          isActive ? 'font-semibold text-white' : 'font-medium text-zinc-200'
                        }`}
                      >
                        {thread.title || 'Adsız Sohbet'}
                      </span>
                    </div>
                    <p className="mt-0.5 pl-5 text-[11px] text-zinc-400 tabular-nums truncate">
                      {formatRelativeTimeTr(thread.updatedAt)} · {messageCount} mesaj
                    </p>
                  </button>

                  <div
                    className={`flex items-center gap-0.5 shrink-0 transition-opacity ${
                      isActive ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 focus-within:opacity-100'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => handleCopyLink(thread.id)}
                      className="rounded p-1 text-zinc-400 hover:bg-[#27272A] hover:text-white transition-colors"
                      title={copiedId === thread.id ? 'Bağlantı kopyalandı' : 'Bağlantıyı kopyala'}
                      aria-label={`${thread.title} sohbetinin bağlantısını kopyala`}
                    >
                      {copiedId === thread.id ? (
                        <Check className="h-3 w-3 text-emerald-400" />
                      ) : (
                        <Link2 className="h-3 w-3" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => startRename(thread)}
                      className="rounded p-1 text-zinc-400 hover:bg-[#27272A] hover:text-white transition-colors"
                      title="Yeniden adlandır"
                      aria-label={`${thread.title} sohbetini yeniden adlandır`}
                    >
                      <Pencil className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRequestDelete(thread.id)}
                      className="rounded p-1 text-zinc-400 hover:bg-[#27272A] hover:text-red-400 transition-colors"
                      title="Sohbeti sil"
                      aria-label={`${thread.title} sohbetini sil`}
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}

        {sortedThreads.length === 0 && (
          <div className="px-3 py-8 text-center">
            <p className="text-xs text-zinc-400">
              {query.trim()
                ? 'Aramayla eşleşen sohbet bulunamadı.'
                : 'Henüz kayıtlı sohbet yok. Mesaj yazdığınızda burada otomatik kaydedilir.'}
            </p>
          </div>
        )}
      </div>

      {/* Footer Summary */}
      <div className="border-t border-[#27272A] bg-[#0D0D10] px-3.5 py-2.5 text-[11px] text-zinc-400 tabular-nums shrink-0">
        {threads.length} kayıtlı konuşma · Otomatik kayıt açık
      </div>
    </div>
  );
}
