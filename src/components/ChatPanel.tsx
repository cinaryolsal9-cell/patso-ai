import { useEffect, useRef, useState, type ChangeEvent, type KeyboardEvent } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import {
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  FileText,
  Link2,
  Paperclip,
  RotateCcw,
  SendHorizontal,
  Square,
  Wrench,
  X,
} from 'lucide-react';
import type {
  AssistantConfig,
  ChatAttachment,
  ChatMessage,
  CitationSource,
  RagChunk,
  RetrievedChunk,
  ToolUsageRecord,
} from '../types';
import { retrieveRelevantChunks } from '../lib/rag';
import { Avatar } from './Avatar';

interface ChatPanelProps {
  assistant: AssistantConfig;
  messages: ChatMessage[];
  ragChunks: RagChunk[];
  threadId?: string | null;
  onMessagesChange: (updater: (prev: ChatMessage[]) => ChatMessage[]) => void;
  onClearChat: () => void;
  onOpenRag?: () => void;
  onActivity?: () => void;
  usageBlocked?: boolean;
  usageBlockedMessage?: string;
  compact?: boolean;
}

function makeId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(reader.error || new Error('Dosya okunamadı.'));
    reader.readAsDataURL(file);
  });
}

function formatTime(ts: number): string {
  return new Intl.DateTimeFormat('tr-TR', { hour: '2-digit', minute: '2-digit' }).format(new Date(ts));
}

export function ChatPanel({
  assistant,
  messages,
  ragChunks,
  threadId = null,
  onMessagesChange,
  onClearChat,
  onOpenRag,
  onActivity,
  usageBlocked = false,
  usageBlockedMessage,
  compact = false,
}: ChatPanelProps) {
  const [input, setInput] = useState('');
  const [attachments, setAttachments] = useState<ChatAttachment[]>([]);
  const [isStreaming, setIsStreaming] = useState(false);
  const [attachError, setAttachError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);

  const handleCopyThreadLink = () => {
    if (!threadId) return;
    const url = `${window.location.origin}/c/${encodeURIComponent(threadId)}`;
    void navigator.clipboard?.writeText(url).then(() => {
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 1800);
    }).catch(() => {
      // Ignore clipboard failures quietly
    });
  };
  const [expandedRagIds, setExpandedRagIds] = useState<Record<string, boolean>>({});
  const abortRef = useRef<AbortController | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages, isStreaming]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 1600);
    } catch {
      // Clipboard API may be blocked in restricted contexts
    }
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    setAttachError(null);
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    const added: ChatAttachment[] = [];
    for (const file of files.slice(0, 4)) {
      if (file.size > 10 * 1024 * 1024) {
        setAttachError(`"${file.name}" 10 MB sınırını aşıyor.`);
        continue;
      }

      try {
        if (file.type.startsWith('image/')) {
          const base64 = await fileToBase64(file);
          added.push({
            id: makeId('att'),
            name: file.name,
            mimeType: file.type,
            kind: 'image',
            data: base64,
            previewUrl: `data:${file.type};base64,${base64}`,
            sizeBytes: file.size,
          });
        } else if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
          const base64 = await fileToBase64(file);
          added.push({
            id: makeId('att'),
            name: file.name,
            mimeType: 'application/pdf',
            kind: 'document',
            data: base64,
            sizeBytes: file.size,
          });
        } else {
          const text = await file.text();
          added.push({
            id: makeId('att'),
            name: file.name,
            mimeType: file.type || 'text/plain',
            kind: 'text',
            data: text.slice(0, 30000),
            sizeBytes: file.size,
          });
        }
      } catch {
        setAttachError(`"${file.name}" dosyası okunamadı.`);
      }
    }

    if (added.length > 0) {
      setAttachments((prev) => [...prev, ...added].slice(0, 6));
    }
  };

  const stopStreaming = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setIsStreaming(false);
  };

  const sendMessage = async (overrideText?: string) => {
    if (isStreaming || usageBlocked) return;
    const textToSend = (overrideText ?? input).trim();
    const filesToSend = overrideText ? [] : attachments;
    if (!textToSend && filesToSend.length === 0) return;
    onActivity?.();

    setAttachError(null);
    const userMsg: ChatMessage = {
      id: makeId('u'),
      role: 'user',
      text: textToSend || 'Eklediğim dosyayı inceleyip açıklar mısın?',
      timestamp: Date.now(),
      attachments: filesToSend.map((f) => ({
        name: f.name,
        mimeType: f.mimeType,
        kind: f.kind,
        previewUrl: f.previewUrl,
      })),
    };

    const assistantMsgId = makeId('a');
    const placeholderMsg: ChatMessage = {
      id: assistantMsgId,
      role: 'assistant',
      text: '',
      timestamp: Date.now(),
    };

    const priorHistory = messages
      .filter((m) => !m.error && m.text.trim().length > 0)
      .slice(-20)
      .map((m) => ({ role: m.role, text: m.text }));

    onMessagesChange((prev) => [...prev, userMsg, placeholderMsg]);
    if (!overrideText) {
      setInput('');
      setAttachments([]);
    }
    setIsStreaming(true);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      let retrievedChunks: RetrievedChunk[] = [];
      if (assistant.ragSettings.enabled && ragChunks.length > 0 && textToSend) {
        const ragRes = await retrieveRelevantChunks(textToSend, ragChunks, assistant.ragSettings);
        retrievedChunks = ragRes.results;
        if (retrievedChunks.length > 0) {
          onMessagesChange((prev) =>
            prev.map((m) => (m.id === assistantMsgId ? { ...m, retrievedChunks } : m))
          );
        }
      }

      const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Istanbul';
      const response = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          message: userMsg.text,
          history: priorHistory,
          attachments: filesToSend.map((f) => ({
            name: f.name,
            mimeType: f.mimeType,
            kind: f.kind,
            data: f.data,
          })),
          assistantConfig: {
            name: assistant.name,
            tagline: assistant.tagline,
            systemInstruction: assistant.systemInstruction,
            tone: assistant.tone,
            responseLength: assistant.responseLength,
            thinkingLevel: assistant.thinkingLevel,
            enableWebSearch: assistant.enableWebSearch,
            enableUrlContext: assistant.enableUrlContext,
            enableTools: assistant.enableTools,
            personality: assistant.personality,
            ragSettings: {
              enabled: assistant.ragSettings.enabled,
              strictGrounding: assistant.ragSettings.strictGrounding,
            },
          },
          retrievedChunks: retrievedChunks.map((c) => ({
            docTitle: c.docTitle,
            index: c.index,
            text: c.text,
            score: c.score,
          })),
          timezone,
        }),
      });

      if (!response.ok || !response.body) {
        const errBody = await response.text().catch(() => '');
        throw new Error(
          `Sunucu hatası (HTTP ${response.status})${errBody ? `: ${errBody.slice(0, 400)}` : ''}`
        );
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let accumulated = '';
      let collectedCitations: CitationSource[] = [];
      const collectedTools: ToolUsageRecord[] = [];
      let streamError = '';

      const processSseLine = (line: string) => {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) return;
        const payloadStr = trimmed.slice(5).trim();
        if (!payloadStr) return;

        let payload: Record<string, unknown>;
        try {
          payload = JSON.parse(payloadStr) as Record<string, unknown>;
        } catch {
          return;
        }

        if (payload.type === 'delta' && typeof payload.text === 'string') {
          accumulated += payload.text;
          const snapshot = accumulated;
          onMessagesChange((prev) =>
            prev.map((m) => (m.id === assistantMsgId ? { ...m, text: snapshot } : m))
          );
        } else if (payload.type === 'tool') {
          collectedTools.push({
            name: String(payload.name || 'tool'),
            summary: String(payload.summary || 'Araç çalıştırıldı'),
          });
          const toolsSnap = [...collectedTools];
          onMessagesChange((prev) =>
            prev.map((m) => (m.id === assistantMsgId ? { ...m, toolsUsed: toolsSnap } : m))
          );
        } else if (payload.type === 'citations' && Array.isArray(payload.sources)) {
          collectedCitations = payload.sources as CitationSource[];
          onMessagesChange((prev) =>
            prev.map((m) => (m.id === assistantMsgId ? { ...m, citations: collectedCitations } : m))
          );
        } else if (payload.type === 'error') {
          streamError = String(payload.message || 'Yanıt alınırken bir hata oluştu.');
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';
        for (const line of lines) {
          processSseLine(line);
        }
      }

      buffer += decoder.decode();
      if (buffer.trim()) {
        for (const line of buffer.split('\n')) {
          processSseLine(line);
        }
      }

      if (streamError) {
        const errText = streamError;
        onMessagesChange((prev) =>
          prev.map((m) =>
            m.id === assistantMsgId
              ? { ...m, text: accumulated ? `${accumulated}\n\n${errText}` : errText, error: true }
              : m
          )
        );
      } else if (!accumulated.trim()) {
        onMessagesChange((prev) =>
          prev.map((m) =>
            m.id === assistantMsgId
              ? {
                  ...m,
                  text: 'Sunucu akışı hata kodu göndermeden boş kapandı (alınan metin yok).',
                  error: true,
                }
              : m
          )
        );
      }
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') {
        onMessagesChange((prev) =>
          prev.map((m) =>
            m.id === assistantMsgId && !m.text.trim()
              ? { ...m, text: 'Yanıt kullanıcı tarafından durduruldu.' }
              : m
          )
        );
      } else {
        const message = err instanceof Error ? err.message : 'Beklenmeyen bir hata oluştu.';
        onMessagesChange((prev) =>
          prev.map((m) => (m.id === assistantMsgId ? { ...m, text: message, error: true } : m))
        );
      }
    } finally {
      abortRef.current = null;
      setIsStreaming(false);
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void sendMessage();
    }
  };

  const activeCapabilities = [
    assistant.enableWebSearch ? 'Web Araması' : null,
    assistant.enableUrlContext ? 'URL Okuma' : null,
    assistant.enableTools ? 'Hesaplama ve Tarih' : null,
    assistant.ragSettings.enabled && ragChunks.length > 0
      ? `RAG (${ragChunks.length} bölüm)`
      : null,
  ].filter(Boolean) as string[];

  return (
    <div className="flex h-full min-h-0 flex-col bg-[#111114] border border-[#27272A] rounded-xl overflow-hidden">
      {/* Chat Header */}
      <div className="flex items-center justify-between gap-4 px-5 py-3.5 border-b border-[#27272A] bg-[#111114] shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <Avatar
            src={assistant.avatarUrl}
            label={assistant.avatarFallbackLabel}
            alt={assistant.name}
            size="md"
          />
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-white truncate">{assistant.name}</h3>
            <p className="text-xs text-zinc-400 truncate">
              {activeCapabilities.length > 0
                ? activeCapabilities.join(' · ')
                : assistant.personality.archetype || 'Kişisel Asistan'}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {threadId && messages.length > 0 && (
            <button
              type="button"
              onClick={handleCopyThreadLink}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-zinc-300 bg-[#18181C] border border-[#27272A] hover:text-white hover:bg-[#222228] hover:border-[#3F3F46] rounded-lg transition-colors whitespace-nowrap shrink-0"
              title="Bu sohbetin benzersiz bağlantısını kopyala"
            >
              {copiedLink ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                  <span className="hidden sm:inline text-emerald-300">Kopyalandı</span>
                </>
              ) : (
                <>
                  <Link2 className="h-3.5 w-3.5 text-zinc-400" />
                  <span className="hidden sm:inline">Bağlantı</span>
                </>
              )}
            </button>
          )}
          {onOpenRag && (
            <button
              type="button"
              onClick={onOpenRag}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-zinc-100 bg-[#18181C] border border-[#27272A] hover:bg-[#222228] hover:border-[#3F3F46] rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <BookOpen className="h-3.5 w-3.5 text-zinc-300" />
              Bilgi Tabanı
            </button>
          )}
          {messages.length > 0 && (
            <button
              type="button"
              onClick={onClearChat}
              disabled={isStreaming}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-zinc-300 hover:text-white hover:bg-[#222228] rounded-lg transition-colors disabled:opacity-40 whitespace-nowrap shrink-0"
              title="Mevcut sohbeti kaydedip yeni sohbet başlat"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Yeni Sohbet
            </button>
          )}
        </div>
      </div>

      {/* Message List */}
      <div
        ref={scrollRef}
        className={`flex-1 min-h-0 overflow-y-auto thin-scroll px-5 py-6 bg-[#0D0D10] ${compact ? 'space-y-5' : 'space-y-6'}`}
      >
        {messages.length === 0 ? (
          <div className="mx-auto flex max-w-xl flex-col items-start justify-center py-4">
            <div className="mb-4 flex items-center gap-3">
              <Avatar
                src={assistant.avatarUrl}
                label={assistant.avatarFallbackLabel}
                alt={assistant.name}
                size="lg"
              />
              <div>
                <h4 className="text-base font-semibold text-white">{assistant.name}</h4>
                <p className="text-xs text-zinc-400">
                  {assistant.personality.archetype || 'Kişisel Yapay Zeka'}
                </p>
              </div>
            </div>
            <div className="prose-chat mb-6">
              <ReactMarkdown remarkPlugins={[remarkGfm]}>
                {assistant.greeting || 'Merhaba! Sana nasıl yardımcı olabilirim?'}
              </ReactMarkdown>
            </div>

            {assistant.starterPrompts.filter(Boolean).length > 0 && (
              <div className="w-full">
                <p className="mb-2.5 text-xs font-medium text-zinc-400">Hemen deneyebileceğin sorular</p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {assistant.starterPrompts
                    .filter((s) => s.trim().length > 0)
                    .slice(0, 4)
                    .map((prompt, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => void sendMessage(prompt)}
                        className="text-left px-3.5 py-2.5 text-xs leading-relaxed text-zinc-200 bg-[#18181C] hover:bg-[#222228] border border-[#27272A] hover:border-[#3F3F46] rounded-lg transition-colors"
                      >
                        {prompt}
                      </button>
                    ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          messages.map((msg) => {
            const isUser = msg.role === 'user';
            const ragExpanded = Boolean(expandedRagIds[msg.id]);

            return (
              <div key={msg.id} className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}>
                <div className={`max-w-[88%] ${compact ? 'md:max-w-[86%]' : 'md:max-w-[78%]'}`}>
                  {isUser ? (
                    <div className="bg-[#2563EB] text-white px-4 py-3 rounded-xl text-sm leading-relaxed">
                      {msg.attachments && msg.attachments.length > 0 && (
                        <div className="mb-2.5 flex flex-wrap gap-2">
                          {msg.attachments.map((att, idx) =>
                            att.kind === 'image' && att.previewUrl ? (
                              <img
                                key={idx}
                                src={att.previewUrl}
                                alt={att.name}
                                className="h-20 w-20 rounded-md object-cover border border-white/25"
                              />
                            ) : (
                              <span
                                key={idx}
                                className="inline-flex items-center gap-1.5 text-xs text-white bg-black/20 px-2.5 py-1 rounded-md"
                              >
                                <FileText className="h-3.5 w-3.5" />
                                {att.name}
                              </span>
                            )
                          )}
                        </div>
                      )}
                      <p className="whitespace-pre-wrap break-words">{msg.text}</p>
                    </div>
                  ) : (
                    <div
                      className={`px-4 py-3.5 rounded-xl border ${
                        msg.error
                          ? 'bg-red-950/60 border-red-800/80 text-red-100'
                          : 'bg-[#18181C] border-[#27272A] text-zinc-100'
                      }`}
                    >
                      {msg.toolsUsed && msg.toolsUsed.length > 0 && (
                        <div className="mb-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-400 border-b border-[#27272A] pb-2">
                          <Wrench className="h-3.5 w-3.5 text-zinc-400 shrink-0" />
                          {msg.toolsUsed.map((tool, idx) => (
                            <span key={idx} className="tabular-nums">
                              {tool.summary}
                            </span>
                          ))}
                        </div>
                      )}

                      {msg.text ? (
                        <div className={`prose-chat break-words ${msg.error ? '!text-red-100' : ''}`}>
                          <ReactMarkdown
                            remarkPlugins={[remarkGfm]}
                            components={{
                              a: ({ href, children }) => (
                                <a href={href} target="_blank" rel="noopener noreferrer">
                                  {children}
                                </a>
                              ),
                            }}
                          >
                            {msg.text}
                          </ReactMarkdown>
                        </div>
                      ) : (
                        <p className="text-sm text-zinc-400">Yanıt hazırlanıyor...</p>
                      )}

                      {/* Retrieved RAG Knowledge Chunks Disclosure */}
                      {msg.retrievedChunks && msg.retrievedChunks.length > 0 && (
                        <div className="mt-3 pt-2.5 border-t border-[#27272A]">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedRagIds((prev) => ({ ...prev, [msg.id]: !prev[msg.id] }))
                            }
                            className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-400 hover:text-blue-300 transition-colors"
                          >
                            <BookOpen className="h-3.5 w-3.5" />
                            <span className="tabular-nums">
                              Bilgi tabanından {msg.retrievedChunks.length} bölüm kullanıldı
                            </span>
                            {ragExpanded ? (
                              <ChevronUp className="h-3.5 w-3.5" />
                            ) : (
                              <ChevronDown className="h-3.5 w-3.5" />
                            )}
                          </button>

                          {ragExpanded && (
                            <div className="mt-2.5 space-y-2">
                              {msg.retrievedChunks.map((chunk, i) => (
                                <div
                                  key={chunk.chunkId}
                                  className="p-2.5 bg-[#09090B] border border-[#27272A] rounded-lg text-xs"
                                >
                                  <div className="flex items-center justify-between gap-2 mb-1 text-zinc-400">
                                    <span className="font-medium text-zinc-100">
                                      Kaynak {i + 1}: {chunk.docTitle} · Bölüm {chunk.index + 1}
                                    </span>
                                    <span className="font-mono tabular-nums text-[11px] text-zinc-300">
                                      %{Math.round(chunk.score * 100)} eşleşme
                                    </span>
                                  </div>
                                  <p className="text-zinc-300 leading-relaxed whitespace-pre-wrap line-clamp-4">
                                    {chunk.text}
                                  </p>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}

                      {/* Web Grounding Citations */}
                      {msg.citations && msg.citations.length > 0 && (
                        <div className="mt-3 pt-2.5 border-t border-[#27272A]">
                          <p className="text-[11px] font-medium text-zinc-400 mb-1.5">Web kaynakları</p>
                          <div className="flex flex-wrap gap-x-4 gap-y-1.5">
                            {msg.citations.slice(0, 6).map((source, idx) => {
                              let hostname = source.url;
                              try {
                                hostname = new URL(source.url).hostname.replace(/^www\./, '');
                              } catch {
                                // Keep raw URL
                              }
                              return (
                                <a
                                  key={idx}
                                  href={source.url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 text-xs text-blue-400 hover:text-blue-300 hover:underline"
                                >
                                  <ExternalLink className="h-3 w-3 shrink-0" />
                                  <span className="truncate max-w-[200px]">
                                    {source.title || hostname}
                                  </span>
                                </a>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Message Meta Footer */}
                  <div
                    className={`mt-1.5 flex items-center gap-2.5 text-[11px] text-zinc-400 tabular-nums ${
                      isUser ? 'justify-end' : 'justify-start'
                    }`}
                  >
                    <span>{formatTime(msg.timestamp)}</span>
                    {!isUser && msg.text && (
                      <button
                        type="button"
                        onClick={() => void handleCopy(msg.id, msg.text)}
                        className="inline-flex items-center gap-1 text-zinc-400 hover:text-white transition-colors"
                      >
                        {copiedId === msg.id ? (
                          <>
                            <Check className="h-3 w-3" />
                            Kopyalandı
                          </>
                        ) : (
                          <>
                            <Copy className="h-3 w-3" />
                            Kopyala
                          </>
                        )}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Composer */}
      <div className="border-t border-[#27272A] bg-[#111114] px-4 py-3 shrink-0">
        {attachError && (
          <p className="mb-2 text-xs text-red-300" role="alert">
            {attachError}
          </p>
        )}

        {attachments.length > 0 && (
          <div className="mb-2.5 flex flex-wrap gap-2">
            {attachments.map((att) => (
              <div
                key={att.id}
                className="flex items-center gap-2 px-2.5 py-1.5 bg-[#18181C] border border-[#27272A] rounded-lg text-xs text-zinc-100"
              >
                {att.kind === 'image' && att.previewUrl ? (
                  <img src={att.previewUrl} alt={att.name} className="h-5 w-5 rounded object-cover" />
                ) : (
                  <FileText className="h-3.5 w-3.5 text-zinc-400" />
                )}
                <span className="max-w-[140px] truncate">{att.name}</span>
                <button
                  type="button"
                  onClick={() => setAttachments((prev) => prev.filter((item) => item.id !== att.id))}
                  className="text-zinc-400 hover:text-white"
                  aria-label="Ekli dosyayı kaldır"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}

        {usageBlocked && usageBlockedMessage && (
          <div
            role="status"
            className="mb-2.5 rounded-lg border border-amber-700/80 bg-amber-950/60 px-3 py-2 text-xs text-amber-100"
          >
            {usageBlockedMessage}
          </div>
        )}

        <div className="flex items-end gap-2">
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="image/*,.pdf,.txt,.md,.csv,.json,.js,.ts,.py,.html,.css"
            onChange={handleFileChange}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={isStreaming || usageBlocked}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#3F3F46] bg-[#18181C] text-zinc-200 hover:bg-[#222228] hover:text-white transition-colors disabled:opacity-40"
            title="Görsel, PDF veya metin dosyası ekle"
            aria-label="Dosya ekle"
          >
            <Paperclip className="h-4 w-4" />
          </button>

          <textarea
            ref={textareaRef}
            rows={1}
            value={input}
            disabled={usageBlocked}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={
              usageBlocked
                ? '24 saat içindeki 3 saatlik ücretsiz kullanım süren doldu.'
                : `${assistant.name} ile konuş veya bir soru sor...`
            }
            className="max-h-32 min-h-[40px] flex-1 resize-none rounded-lg border border-[#3F3F46] bg-[#18181C] px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-400 focus:border-[#3B82F6] focus:bg-[#1E1E24] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#3B82F6]/30 disabled:opacity-60"
          />

          {isStreaming ? (
            <button
              type="button"
              onClick={stopStreaming}
              className="flex h-10 shrink-0 items-center gap-1.5 rounded-lg bg-white px-4 text-xs font-semibold text-[#09090B] hover:bg-zinc-200 transition-colors whitespace-nowrap"
            >
              <Square className="h-3.5 w-3.5 fill-current" />
              Durdur
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void sendMessage()}
              disabled={usageBlocked || (!input.trim() && attachments.length === 0)}
              className="flex h-10 shrink-0 items-center gap-1.5 rounded-lg bg-[#2563EB] px-4 text-xs font-semibold text-white hover:bg-[#1D4ED8] transition-colors disabled:bg-[#27272A] disabled:text-zinc-500 whitespace-nowrap"
            >
              <SendHorizontal className="h-3.5 w-3.5" />
              Gönder
            </button>
          )}
        </div>
        <p className="mt-2 text-[11px] text-zinc-400">
          Enter ile gönder · Shift + Enter ile yeni satır · Görsel, PDF, kod veya metin ekleyebilirsin
        </p>
      </div>
    </div>
  );
}
