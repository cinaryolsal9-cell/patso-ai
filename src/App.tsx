import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Clock, Menu, Plus, Search, Trash2, X } from 'lucide-react';
import type {
  AppView,
  AssistantConfig,
  AssistantTemplate,
  ChatMessage,
  ConversationThread,
  RagChunk,
  RagDocument,
} from './types';
import { AVATAR_OPTIONS, DEFAULT_RAG_SETTINGS, createDefaultUniversalAssistant } from './data/defaults';
import { buildRagDocumentRecord, fetchEmbeddings, splitTextIntoChunks } from './lib/rag';
import {
  deleteAllRagForAssistant,
  deleteRagDocument,
  loadAssistants,
  loadRagChunksForDocs,
  loadRagDocuments,
  loadThreads,
  saveAssistants,
  saveRagDocumentWithChunks,
  saveThreads,
} from './lib/storage';
import {
  formatDurationTr,
  formatResetCountdownTr,
  getUsageSnapshot,
  recordActiveSeconds,
  type UsageSnapshot,
} from './lib/usage';
import { Avatar } from './components/Avatar';
import { ChatPanel } from './components/ChatPanel';
import { PersonalityEditor } from './components/PersonalityEditor';
import { KnowledgeRagPanel } from './components/KnowledgeRagPanel';
import { TemplatesView } from './components/TemplatesView';
import { ExportView } from './components/ExportView';

function makeId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

const NAV_ITEMS: Array<{ id: AppView; label: string }> = [
  { id: 'studio', label: 'Atölye' },
  { id: 'chat', label: 'Sohbet' },
  { id: 'rag', label: 'Bilgi Tabanı' },
  { id: 'templates', label: 'Şablonlar' },
  { id: 'export', label: 'Dışa Aktar' },
];

export default function App() {
  const [assistants, setAssistants] = useState<AssistantConfig[]>(() => loadAssistants());
  const [activeId, setActiveId] = useState<string>(() => loadAssistants()[0]?.id || 'universal-default');
  const [threads, setThreads] = useState<ConversationThread[]>(() => loadThreads());
  const [view, setView] = useState<AppView>('studio');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // RAG state scoped to the active assistant (persisted in IndexedDB)
  const [ragDocs, setRagDocs] = useState<RagDocument[]>([]);
  const [ragChunks, setRagChunks] = useState<RagChunk[]>([]);
  const [isIndexing, setIsIndexing] = useState(false);
  const [indexStatus, setIndexStatus] = useState<string | null>(null);

  // Rolling 24-hour / 3-hour free active usage allowance
  const [usage, setUsage] = useState<UsageSnapshot>(() => getUsageSnapshot());
  const lastActivityRef = useRef<number>(Date.now());

  const markActivity = useCallback(() => {
    lastActivityRef.current = Date.now();
  }, []);

  useEffect(() => {
    const events = ['pointerdown', 'keydown', 'scroll', 'touchstart'] as const;
    events.forEach((ev) => window.addEventListener(ev, markActivity, { passive: true }));
    return () => {
      events.forEach((ev) => window.removeEventListener(ev, markActivity));
    };
  }, [markActivity]);

  useEffect(() => {
    if (!sidebarOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSidebarOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [sidebarOpen]);

  useEffect(() => {
    const TICK_SECONDS = 5;
    const timer = window.setInterval(() => {
      if (document.hidden) return;
      const idleMs = Date.now() - lastActivityRef.current;
      // Count only active usage (interacted within the last 2 minutes)
      if (idleMs <= 2 * 60 * 1000) {
        setUsage(recordActiveSeconds(TICK_SECONDS));
      } else {
        setUsage(getUsageSnapshot());
      }
    }, TICK_SECONDS * 1000);
    return () => window.clearInterval(timer);
  }, []);

  const usageBlockedMessage = usage.isExhausted
    ? `24 saatlik penceredeki 3 saatlik ücretsiz kullanım süren doldu. ${formatResetCountdownTr(
        usage.nextResetMs
      )} içinde yeni süre açılacak. Bu sırada asistanlarını düzenlemeye, geçmişini okumaya ve yedek almaya devam edebilirsin.`
    : undefined;

  const activeAssistant = useMemo(
    () => assistants.find((a) => a.id === activeId) || assistants[0],
    [assistants, activeId]
  );

  // Persist assistants & threads in localStorage
  useEffect(() => {
    saveAssistants(assistants);
  }, [assistants]);

  useEffect(() => {
    saveThreads(threads);
  }, [threads]);

  // Load RAG documents & chunks from IndexedDB whenever active assistant changes
  const refreshRagForAssistant = useCallback(async (assistantId: string) => {
    const docs = await loadRagDocuments(assistantId);
    const chunks = await loadRagChunksForDocs(docs.map((d) => d.id));
    setRagDocs(docs);
    setRagChunks(chunks);
  }, []);

  useEffect(() => {
    if (activeAssistant?.id) {
      void refreshRagForAssistant(activeAssistant.id);
    }
  }, [activeAssistant?.id, refreshRagForAssistant]);

  const activeThread = useMemo(() => {
    return threads.find((t) => t.assistantId === activeAssistant.id);
  }, [threads, activeAssistant.id]);

  const activeMessages = activeThread?.messages ?? [];

  const handleUpdateAssistant = (patch: Partial<AssistantConfig>) => {
    setAssistants((prev) =>
      prev.map((a) =>
        a.id === activeAssistant.id ? { ...a, ...patch, updatedAt: Date.now() } : a
      )
    );
  };

  const handleMessagesChange = (updater: (prev: ChatMessage[]) => ChatMessage[]) => {
    const targetId = activeAssistant.id;
    setThreads((prev) => {
      const existing = prev.find((t) => t.assistantId === targetId);
      const nextMessages = updater(existing?.messages ?? []);
      const firstUser = nextMessages.find((m) => m.role === 'user');
      const title = firstUser ? firstUser.text.slice(0, 48) : 'Yeni Sohbet';
      const updatedThread: ConversationThread = {
        id: existing?.id ?? makeId('thread'),
        assistantId: targetId,
        title,
        messages: nextMessages,
        updatedAt: Date.now(),
      };
      if (existing) {
        return prev.map((t) => (t.id === existing.id ? updatedThread : t));
      }
      return [updatedThread, ...prev];
    });
  };

  const handleClearChat = () => {
    const targetId = activeAssistant.id;
    setThreads((prev) => prev.filter((t) => t.assistantId !== targetId));
  };

  const handleAddDocument = useCallback(
    async (
      assistantId: string,
      settings: AssistantConfig['ragSettings'],
      title: string,
      rawText: string,
      sourceType: 'file' | 'manual',
      fileName?: string
    ) => {
      setIsIndexing(true);
      setIndexStatus(`"${title}" parçalanıyor...`);
      try {
        const { doc, chunks } = buildRagDocumentRecord(
          assistantId,
          title,
          rawText,
          sourceType,
          settings,
          fileName
        );

        let enrichedChunks = chunks;
        let embeddedCount = 0;

        if (settings.useSemanticEmbeddings && chunks.length > 0) {
          setIndexStatus(`${chunks.length} bölüm vektörleştiriliyor...`);
          try {
            const emb = await fetchEmbeddings(chunks.map((c) => c.text));
            enrichedChunks = chunks.map((chunk, i) => ({
              ...chunk,
              embedding: emb.embeddings[i],
            }));
            embeddedCount = enrichedChunks.filter((c) => Array.isArray(c.embedding) && c.embedding.length > 0).length;
            setIndexStatus(`Kaydedildi · ${chunks.length} bölüm, ${embeddedCount} vektör (${emb.dimensions}b).`);
          } catch (err) {
            const msg = err instanceof Error ? err.message : 'Vektör servisi yanıt vermedi.';
            setIndexStatus(`Kelime indeksiyle kaydedildi (${msg})`);
          }
        } else {
          setIndexStatus(`Kaydedildi · ${chunks.length} bölüm (kelime indeksi).`);
        }

        const finalDoc: RagDocument = { ...doc, embeddedCount };
        await saveRagDocumentWithChunks(finalDoc, enrichedChunks);
        if (assistantId === activeId) {
          await refreshRagForAssistant(assistantId);
        }
      } finally {
        setIsIndexing(false);
        setTimeout(() => setIndexStatus(null), 5000);
      }
    },
    [activeId, refreshRagForAssistant]
  );

  const handleDeleteDocument = async (docId: string) => {
    await deleteRagDocument(docId);
    await refreshRagForAssistant(activeAssistant.id);
    setIndexStatus('Doküman bilgi tabanından kaldırıldı.');
    setTimeout(() => setIndexStatus(null), 2500);
  };

  const handleReindexAll = async () => {
    if (ragDocs.length === 0) return;
    setIsIndexing(true);
    try {
      for (const doc of ragDocs) {
        setIndexStatus(`"${doc.title}" yeniden indeksleniyor...`);
        const newChunks = splitTextIntoChunks(
          doc.rawText,
          doc.id,
          doc.title,
          activeAssistant.ragSettings.chunkSize,
          activeAssistant.ragSettings.chunkOverlap
        );

        let enriched = newChunks;
        let embeddedCount = 0;
        if (activeAssistant.ragSettings.useSemanticEmbeddings && newChunks.length > 0) {
          try {
            const emb = await fetchEmbeddings(newChunks.map((c) => c.text));
            enriched = newChunks.map((c, i) => ({ ...c, embedding: emb.embeddings[i] }));
            embeddedCount = enriched.filter((c) => c.embedding && c.embedding.length > 0).length;
          } catch {
            // Retain lexical chunks if embedding service fails
          }
        }
        await deleteRagDocument(doc.id);
        await saveRagDocumentWithChunks(
          {
            ...doc,
            chunkCount: enriched.length,
            embeddedCount,
            updatedAt: Date.now(),
          },
          enriched
        );
      }
      await refreshRagForAssistant(activeAssistant.id);
      setIndexStatus('Tüm dokümanlar güncel ayarlarla yeniden indekslendi.');
    } finally {
      setIsIndexing(false);
      setTimeout(() => setIndexStatus(null), 4000);
    }
  };

  const handleCreateNewAssistant = () => {
    const now = Date.now();
    const base = createDefaultUniversalAssistant();
    const count = assistants.length + 1;
    const avatarPick = AVATAR_OPTIONS[(count - 1) % AVATAR_OPTIONS.length];
    const newAssistant: AssistantConfig = {
      ...base,
      id: makeId('asst'),
      name: `Yeni Asistan ${count}`,
      tagline: 'Kendi belirlediğin kişilik ve bilgi tabanıyla çalışan özel yapay zekan',
      avatarUrl: avatarPick.url,
      avatarFallbackLabel: `A${count}`,
      createdAt: now,
      updatedAt: now,
    };
    setAssistants((prev) => [newAssistant, ...prev]);
    setActiveId(newAssistant.id);
    setView('studio');
    setSidebarOpen(false);
  };

  const handleDeleteAssistant = async (id: string) => {
    if (assistants.length <= 1) return;
    await deleteAllRagForAssistant(id);
    setThreads((prev) => prev.filter((t) => t.assistantId !== id));
    setAssistants((prev) => {
      const next = prev.filter((a) => a.id !== id);
      if (activeId === id && next[0]) {
        setActiveId(next[0].id);
      }
      return next;
    });
  };

  const handleUseTemplate = async (template: AssistantTemplate) => {
    const now = Date.now();
    const newId = makeId('asst');
    const created: AssistantConfig = {
      ...template.config,
      id: newId,
      createdAt: now,
      updatedAt: now,
    };
    setAssistants((prev) => [created, ...prev]);
    setActiveId(newId);
    setView(template.starterDocs?.length ? 'rag' : 'studio');

    if (template.starterDocs && template.starterDocs.length > 0) {
      for (const sd of template.starterDocs) {
        await handleAddDocument(newId, created.ragSettings, sd.title, sd.content, 'manual');
      }
      await refreshRagForAssistant(newId);
    }
  };

  const handleImportAssistant = async ({
    assistant: imported,
    ragDocs: importedDocs,
  }: {
    assistant: AssistantConfig;
    ragDocs?: Array<{ title: string; rawText: string }>;
  }) => {
    const now = Date.now();
    const newId = makeId('asst');
    const fallback = createDefaultUniversalAssistant();
    const merged: AssistantConfig = {
      ...fallback,
      ...imported,
      id: newId,
      personality: { ...fallback.personality, ...(imported.personality || {}) },
      ragSettings: { ...DEFAULT_RAG_SETTINGS, ...(imported.ragSettings || {}) },
      createdAt: now,
      updatedAt: now,
    };
    setAssistants((prev) => [merged, ...prev]);
    setActiveId(newId);
    if (importedDocs && importedDocs.length > 0) {
      for (const d of importedDocs) {
        if (d.title && d.rawText) {
          await handleAddDocument(newId, merged.ragSettings, d.title, d.rawText, 'manual');
        }
      }
      await refreshRagForAssistant(newId);
    }
  };

  const filteredAssistants = useMemo(() => {
    const q = searchQuery.trim().toLocaleLowerCase('tr-TR');
    if (!q) return assistants;
    return assistants.filter(
      (a) =>
        a.name.toLocaleLowerCase('tr-TR').includes(q) ||
        a.tagline.toLocaleLowerCase('tr-TR').includes(q) ||
        a.personality.archetype.toLocaleLowerCase('tr-TR').includes(q)
    );
  }, [assistants, searchQuery]);

  const sidebarContent = (
    <div className="flex h-full flex-col bg-[#111114] border-r border-[#27272A]">
      <div className="p-4 border-b border-[#27272A]">
        <div className="flex items-center justify-between mb-3">
          <span className="text-sm font-semibold text-white">Asistanlarım</span>
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            className="rounded-md p-1 text-zinc-400 hover:bg-[#222228] hover:text-white transition-colors"
            aria-label="Menüyü kapat"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Asistan ara..."
            className="w-full rounded-lg border border-[#3F3F46] bg-[#18181C] py-2 pl-8 pr-3 text-xs text-white placeholder:text-zinc-400 focus:border-[#3B82F6] focus:bg-[#18181C] focus:outline-none"
          />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto thin-scroll p-2.5 space-y-1">
        {filteredAssistants.map((item) => {
          const isActive = item.id === activeAssistant.id;
          return (
            <div
              key={item.id}
              className={`group flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 transition-colors ${
                isActive ? 'bg-[#172554]/60 text-white' : 'text-zinc-300 hover:bg-[#1E1E24]'
              }`}
            >
              <button
                type="button"
                onClick={() => {
                  setActiveId(item.id);
                  setSidebarOpen(false);
                }}
                className="flex flex-1 items-center gap-2.5 text-left min-w-0"
              >
                <Avatar src={item.avatarUrl} label={item.avatarFallbackLabel} alt={item.name} size="sm" />
                <div className="min-w-0">
                  <span
                    className={`block text-xs truncate ${
                      isActive ? 'font-semibold text-blue-200' : 'font-medium text-zinc-100'
                    }`}
                  >
                    {item.name}
                  </span>
                  <span className="block text-[11px] text-zinc-400 truncate">
                    {item.personality.archetype || item.tagline}
                  </span>
                </div>
              </button>
              {assistants.length > 1 && (
                <button
                  type="button"
                  onClick={() => void handleDeleteAssistant(item.id)}
                  className="opacity-0 group-hover:opacity-100 focus:opacity-100 p-1 text-zinc-400 hover:text-red-400 rounded transition-opacity shrink-0"
                  title="Asistanı sil"
                  aria-label={`${item.name} asistanını sil`}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          );
        })}

        {filteredAssistants.length === 0 && (
          <p className="px-3 py-6 text-center text-xs text-zinc-400">Eşleşen asistan bulunamadı.</p>
        )}
      </div>

      <div className="p-3.5 border-t border-[#27272A] space-y-2.5 bg-[#0D0D10]">
        <div>
          <div className="flex items-center justify-between text-[11px] mb-1.5">
            <span className="inline-flex items-center gap-1 font-medium text-zinc-200">
              <Clock className="h-3 w-3 text-zinc-400" />
              Ücretsiz süre (24 saat)
            </span>
            <span className="font-mono tabular-nums text-white font-medium">
              {formatDurationTr(usage.remainingSeconds)}
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#27272A]">
            <div
              className={`h-full transition-all duration-300 ${
                usage.isExhausted ? 'bg-amber-500' : 'bg-[#3B82F6]'
              }`}
              style={{ width: `${Math.max(2, 100 - usage.percentUsed)}%` }}
            />
          </div>
          <p className="mt-1 text-[11px] text-zinc-400 tabular-nums">
            {usage.isExhausted
              ? `Yenileme: ${formatResetCountdownTr(usage.nextResetMs)} sonra`
              : `Toplam hak: 3 saat · Aktif kullanımda sayılır`}
          </p>
        </div>
        <div className="pt-2 border-t border-[#27272A] text-[11px] text-zinc-400 tabular-nums">
          {assistants.length} kayıtlı asistan · Yerel hafızada
        </div>
      </div>
    </div>
  );

  return (
    <div className="flex h-screen flex-col bg-[#09090B] text-[#FAFAFA] overflow-hidden">
      {/* Top Bar Contract: Zone 1 Brand | Zone 2 5 Nav Links | Zone 3 1 Primary CTA */}
      <header className="flex h-16 shrink-0 items-center justify-between gap-8 border-b border-[#27272A] bg-[#111114] px-5 lg:px-6 z-20">
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => setSidebarOpen((open) => !open)}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#27272A] bg-[#18181C] text-zinc-200 hover:border-[#3F3F46] hover:bg-[#222228] hover:text-white transition-colors"
            aria-label={sidebarOpen ? 'Menüyü kapat' : 'Asistanlar ve süre menüsünü aç'}
            aria-expanded={sidebarOpen}
            title="Asistanlar ve ücretsiz süre"
          >
            <Menu className="h-4 w-4" />
          </button>
          <a
            href="#studio"
            onClick={(e) => {
              e.preventDefault();
              setView('studio');
            }}
            className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0"
          >
            Zekâ Atölyesi
          </a>
        </div>

        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-zinc-400 overflow-x-auto">
          {NAV_ITEMS.map((item) => {
            const active = view === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setView(item.id)}
                className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'border-[#3B82F6] text-white'
                    : 'border-transparent text-zinc-400 hover:text-white'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={handleCreateNewAssistant}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#2563EB] px-4 py-2 text-xs font-medium text-white hover:bg-[#1D4ED8] transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="h-3.5 w-3.5" />
            Yeni Asistan
          </button>
        </div>
      </header>

      {/* Mobile View Switcher */}
      <div className="flex md:hidden items-center gap-1 overflow-x-auto border-b border-[#27272A] bg-[#111114] px-3 py-2 shrink-0">
        {NAV_ITEMS.map((item) => {
          const active = view === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setView(item.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
                active ? 'bg-white text-[#09090B]' : 'text-zinc-400 hover:bg-[#222228] hover:text-white'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      {/* Main Workspace Area */}
      <div className="flex flex-1 min-h-0 overflow-hidden relative">
        {/* Collapsible Left Drawer (opened via 3-line menu button) */}
        {sidebarOpen && (
          <div className="fixed inset-0 z-40 flex">
            <div
              className="fixed inset-0 bg-black/65 backdrop-blur-[1px]"
              onClick={() => setSidebarOpen(false)}
              aria-hidden="true"
            />
            <aside className="relative z-50 w-[280px] max-w-[85vw] h-full shadow-2xl">
              {sidebarContent}
            </aside>
          </div>
        )}

        {/* Viewport Content */}
        <main className="flex-1 min-w-0 min-h-0 overflow-y-auto thin-scroll p-4 lg:p-6">
          {view === 'studio' && (
            <div className="grid h-full min-h-[640px] grid-cols-1 gap-5 xl:grid-cols-12 items-stretch">
              <div className="xl:col-span-6 min-h-0 flex flex-col">
                <PersonalityEditor
                  assistant={activeAssistant}
                  onUpdate={handleUpdateAssistant}
                  onCreateSuggestedDocs={async (docs) => {
                    for (const d of docs) {
                      if (d.title && d.content) {
                        await handleAddDocument(
                          activeAssistant.id,
                          activeAssistant.ragSettings,
                          d.title,
                          d.content,
                          'manual'
                        );
                      }
                    }
                  }}
                />
              </div>
              <div className="xl:col-span-6 min-h-0 flex flex-col">
                <ChatPanel
                  assistant={activeAssistant}
                  messages={activeMessages}
                  ragChunks={ragChunks}
                  onMessagesChange={handleMessagesChange}
                  onClearChat={handleClearChat}
                  onOpenRag={() => setView('rag')}
                  onActivity={markActivity}
                  usageBlocked={usage.isExhausted}
                  usageBlockedMessage={usageBlockedMessage}
                  compact
                />
              </div>
            </div>
          )}

          {view === 'chat' && (
            <div className="mx-auto flex h-full min-h-[580px] max-w-4xl flex-col">
              <ChatPanel
                assistant={activeAssistant}
                messages={activeMessages}
                ragChunks={ragChunks}
                onMessagesChange={handleMessagesChange}
                onClearChat={handleClearChat}
                onOpenRag={() => setView('rag')}
                onActivity={markActivity}
                usageBlocked={usage.isExhausted}
                usageBlockedMessage={usageBlockedMessage}
              />
            </div>
          )}

          {view === 'rag' && (
            <KnowledgeRagPanel
              assistant={activeAssistant}
              documents={ragDocs}
              chunks={ragChunks}
              isIndexing={isIndexing}
              indexStatus={indexStatus}
              onUpdateSettings={(patch) =>
                handleUpdateAssistant({
                  ragSettings: { ...activeAssistant.ragSettings, ...patch },
                })
              }
              onAddDocument={async (title, rawText, sourceType, fileName) => {
                await handleAddDocument(
                  activeAssistant.id,
                  activeAssistant.ragSettings,
                  title,
                  rawText,
                  sourceType,
                  fileName
                );
              }}
              onDeleteDocument={handleDeleteDocument}
              onReindexAll={handleReindexAll}
            />
          )}

          {view === 'templates' && <TemplatesView onUseTemplate={handleUseTemplate} />}

          {view === 'export' && (
            <ExportView
              assistant={activeAssistant}
              documents={ragDocs}
              onImportAssistant={handleImportAssistant}
            />
          )}
        </main>
      </div>
    </div>
  );
}
