import { useRef, useState, type ChangeEvent } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Database,
  FilePlus2,
  Loader2,
  RefreshCw,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import type { AssistantConfig, RagChunk, RagDocument, RetrievedChunk } from '../types';
import { readKnowledgeFile, retrieveRelevantChunks } from '../lib/rag';

interface KnowledgeRagPanelProps {
  assistant: AssistantConfig;
  documents: RagDocument[];
  chunks: RagChunk[];
  isIndexing: boolean;
  indexStatus: string | null;
  onUpdateSettings: (patch: Partial<AssistantConfig['ragSettings']>) => void;
  onAddDocument: (title: string, rawText: string, sourceType: 'file' | 'manual', fileName?: string) => Promise<void>;
  onDeleteDocument: (docId: string) => Promise<void>;
  onReindexAll: () => Promise<void>;
}

export function KnowledgeRagPanel({
  assistant,
  documents,
  chunks,
  isIndexing,
  indexStatus,
  onUpdateSettings,
  onAddDocument,
  onDeleteDocument,
  onReindexAll,
}: KnowledgeRagPanelProps) {
  const [subTab, setSubTab] = useState<'docs' | 'test' | 'guide'>('docs');
  const [manualTitle, setManualTitle] = useState('');
  const [manualContent, setManualContent] = useState('');
  const [showManualForm, setShowManualForm] = useState(false);
  const [expandedDocId, setExpandedDocId] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const [testQuery, setTestQuery] = useState('');
  const [testing, setTesting] = useState(false);
  const [testResults, setTestResults] = useState<RetrievedChunk[] | null>(null);
  const [testError, setTestError] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const embeddedCount = chunks.filter((c) => Array.isArray(c.embedding) && c.embedding.length > 0).length;
  const vectorDim = chunks.find((c) => c.embedding && c.embedding.length > 0)?.embedding?.length ?? 0;

  const handleFileUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    setUploadError(null);
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;

    for (const file of files) {
      try {
        const { title, rawText } = await readKnowledgeFile(file);
        if (!rawText.trim()) {
          setUploadError(`"${file.name}" dosyası boş görünüyor.`);
          continue;
        }
        await onAddDocument(title, rawText, 'file', file.name);
      } catch (err) {
        setUploadError(err instanceof Error ? err.message : `"${file.name}" okunamadı.`);
      }
    }
  };

  const handleManualSubmit = async () => {
    if (!manualTitle.trim() || !manualContent.trim()) return;
    setUploadError(null);
    try {
      await onAddDocument(manualTitle.trim(), manualContent.trim(), 'manual');
      setManualTitle('');
      setManualContent('');
      setShowManualForm(false);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Not kaydedilemedi.');
    }
  };

  const handleRunTest = async () => {
    const q = testQuery.trim();
    if (!q || testing) return;
    setTesting(true);
    setTestError(null);
    try {
      const res = await retrieveRelevantChunks(q, chunks, {
        ...assistant.ragSettings,
        enabled: true,
      });
      setTestResults(res.results);
      if (res.embeddingError) {
        setTestError(`Anlamsal vektör araması kullanılamadı; kelime tabanlı arama gösteriliyor (${res.embeddingError}).`);
      }
    } catch (err) {
      setTestError(err instanceof Error ? err.message : 'Arama testi başarısız oldu.');
    } finally {
      setTesting(false);
    }
  };

  const addSampleFaq = async () => {
    setUploadError(null);
    await onAddDocument(
      'Örnek Bilgi Notu — Proje Rehberi',
      'Proje Amacı: Bu bilgi notu, RAG (Bilgi Destekli Üretim) sisteminin dokümanlarını nasıl parçalara ayırdığını ve sorularında yalnızca ilgili bölümleri nasıl getirdiğini test etmen için eklendi.\n\nÇalışma Mantığı: Yüklediğin her dosya anlamlı paragraf sınırları korunarak örtüşen parçalara (chunk) bölünür. Ardından her parça gemini-embedding-2 modeliyle sayısal vektöre dönüştürülerek tarayıcının yerel IndexedDB veritabanında saklanır.\n\nSoru Yanıtlama Kuralı: Bir soru sorduğunda sistem hem anlamsal vektör benzerliğini hem de Türkçe kelime eşleşmesini (BM25) birlikte kullanarak en yüksek puanlı bölümleri seçer ve modele kaynak numarasıyla birlikte iletir.',
      'manual'
    );
  };

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6">
      {/* Header Summary Strip */}
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between pb-5 border-b border-[#27272A]">
        <div>
          <h2 className="text-2xl font-semibold tracking-tight text-white">
            Bilgi Tabanı ve RAG Sistemi
          </h2>
          <p className="mt-1 text-sm text-zinc-300">
            {assistant.name} için doküman yükle; dosyalar otomatik parçalanıp vektörleştirilir ve her soruda en ilgili bölümler yanıta eklenir.
          </p>
        </div>

        <div className="flex items-center gap-6 text-sm shrink-0">
          <div>
            <span className="block text-xs text-zinc-400">Doküman</span>
            <span className="font-semibold text-white tabular-nums">{documents.length}</span>
          </div>
          <div className="h-8 w-px bg-[#27272A]" />
          <div>
            <span className="block text-xs text-zinc-400">Bölüm (Chunk)</span>
            <span className="font-semibold text-white tabular-nums">{chunks.length}</span>
          </div>
          <div className="h-8 w-px bg-[#27272A]" />
          <div>
            <span className="block text-xs text-zinc-400">Vektörlenen</span>
            <span className="font-semibold text-white tabular-nums">
              {embeddedCount}
              {vectorDim > 0 ? <span className="text-xs font-normal text-zinc-400"> · {vectorDim}b</span> : null}
            </span>
          </div>
        </div>
      </div>

      {/* Sub-navigation tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-[#18181C] border border-[#27272A] rounded-lg">
          <button
            type="button"
            onClick={() => setSubTab('docs')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              subTab === 'docs' ? 'bg-[#27272A] text-white' : 'text-zinc-400 hover:text-white'
            }`}
          >
            Dokümanlar ve Ayarlar
          </button>
          <button
            type="button"
            onClick={() => setSubTab('test')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              subTab === 'test' ? 'bg-[#27272A] text-white' : 'text-zinc-400 hover:text-white'
            }`}
          >
            Canlı Arama Testi
          </button>
          <button
            type="button"
            onClick={() => setSubTab('guide')}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              subTab === 'guide' ? 'bg-[#27272A] text-white' : 'text-zinc-400 hover:text-white'
            }`}
          >
            Adım Adım RAG Rehberi
          </button>
        </div>

        {(isIndexing || indexStatus) && (
          <div className="inline-flex items-center gap-2 text-xs text-zinc-300">
            {isIndexing && <Loader2 className="h-3.5 w-3.5 animate-spin text-blue-400" />}
            <span>{indexStatus || 'İşleniyor...'}</span>
          </div>
        )}
      </div>

      {subTab === 'docs' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
          {/* Left: Upload & Documents */}
          <div className="lg:col-span-8 space-y-4">
            <div className="bg-[#111114] border border-[#27272A] rounded-xl p-5">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                <div>
                  <h3 className="text-sm font-semibold text-white">Bilgi kaynağı ekle</h3>
                  <p className="text-xs text-zinc-400">
                    Desteklenen dosyalar: `.txt`, `.md`, `.csv`, `.json` (tarayıcında yerel saklanır)
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    accept=".txt,.md,.csv,.json,text/plain,text/markdown,application/json,text/csv"
                    onChange={handleFileUpload}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => setShowManualForm((v) => !v)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-zinc-100 bg-[#18181C] border border-[#3F3F46] hover:bg-[#222228] rounded-lg transition-colors whitespace-nowrap"
                  >
                    <FilePlus2 className="h-3.5 w-3.5" />
                    Not Yaz
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    disabled={isIndexing}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-lg transition-colors disabled:opacity-50 whitespace-nowrap"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    Dosya Yükle
                  </button>
                </div>
              </div>

              {uploadError && (
                <p className="mb-3 text-xs text-red-200 bg-red-950/60 border border-red-800/80 rounded-lg px-3 py-2">
                  {uploadError}
                </p>
              )}

              {showManualForm && (
                <div className="mb-4 pt-4 border-t border-[#27272A] space-y-3">
                  <input
                    type="text"
                    value={manualTitle}
                    onChange={(e) => setManualTitle(e.target.value)}
                    placeholder="Doküman başlığı (ör. Şirket İade Politikası veya Ders Özeti)"
                    className="w-full rounded-lg border border-[#3F3F46] bg-[#18181C] px-3 py-2 text-sm text-white placeholder:text-zinc-400 focus:border-[#3B82F6] focus:outline-none"
                  />
                  <textarea
                    rows={5}
                    value={manualContent}
                    onChange={(e) => setManualContent(e.target.value)}
                    placeholder="Asistanının öğrenmesini istediğin kuralları, bilgileri, ürün detaylarını veya notları buraya yapıştır..."
                    className="w-full rounded-lg border border-[#3F3F46] bg-[#18181C] px-3 py-2 text-sm leading-relaxed text-zinc-100 placeholder:text-zinc-400 focus:border-[#3B82F6] focus:outline-none"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowManualForm(false)}
                      className="px-3 py-1.5 text-xs font-medium text-zinc-300 hover:bg-[#222228] rounded-lg"
                    >
                      İptal
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleManualSubmit()}
                      disabled={isIndexing || !manualTitle.trim() || !manualContent.trim()}
                      className="px-3.5 py-1.5 text-xs font-semibold text-[#09090B] bg-white hover:bg-zinc-200 rounded-lg disabled:opacity-40"
                    >
                      Parçala ve Kaydet
                    </button>
                  </div>
                </div>
              )}

              {documents.length === 0 ? (
                <div className="mt-2 py-10 text-center border border-dashed border-[#3F3F46] rounded-xl bg-[#0D0D10]">
                  <Database className="h-6 w-6 text-zinc-500 mx-auto mb-2.5" />
                  <p className="text-sm font-medium text-zinc-100">Henüz bilgi tabanı dokümanı eklenmedi</p>
                  <p className="text-xs text-zinc-400 mt-1 max-w-md mx-auto">
                    Kendi dosyalarını yükleyebilir, not yazabilir veya RAG akışını hemen görmek için örnek not ekleyebilirsin.
                  </p>
                  <button
                    type="button"
                    onClick={() => void addSampleFaq()}
                    disabled={isIndexing}
                    className="mt-4 px-3.5 py-2 text-xs font-medium text-white bg-[#18181C] border border-[#3F3F46] hover:bg-[#222228] rounded-lg transition-colors"
                  >
                    Örnek Bilgi Notu Ekle
                  </button>
                </div>
              ) : (
                <div className="divide-y divide-[#27272A] border-t border-[#27272A] mt-2">
                  {documents.map((doc) => {
                    const docChunks = chunks.filter((c) => c.docId === doc.id);
                    const isOpen = expandedDocId === doc.id;
                    return (
                      <div key={doc.id} className="py-3.5">
                        <div className="flex items-start justify-between gap-3">
                          <button
                            type="button"
                            onClick={() => setExpandedDocId(isOpen ? null : doc.id)}
                            className="flex-1 text-left min-w-0"
                          >
                            <div className="flex items-center gap-2">
                              <span className="text-sm font-semibold text-white truncate">
                                {doc.title}
                              </span>
                              {isOpen ? (
                                <ChevronUp className="h-3.5 w-3.5 text-zinc-400 shrink-0" />
                              ) : (
                                <ChevronDown className="h-3.5 w-3.5 text-zinc-400 shrink-0" />
                              )}
                            </div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-zinc-400 tabular-nums">
                              <span>{doc.sourceType === 'file' ? doc.fileName || 'Dosya' : 'Elle yazıldı'}</span>
                              <span aria-hidden="true">·</span>
                              <span>{doc.chunkCount} bölüm</span>
                              <span aria-hidden="true">·</span>
                              <span>{doc.embeddedCount} vektörlendi</span>
                              <span aria-hidden="true">·</span>
                              <span>{doc.rawText.length.toLocaleString('tr-TR')} karakter</span>
                            </div>
                          </button>
                          <button
                            type="button"
                            onClick={() => void onDeleteDocument(doc.id)}
                            className="p-1.5 text-zinc-400 hover:text-red-400 rounded-md hover:bg-red-950/50 transition-colors shrink-0"
                            aria-label={`${doc.title} dokümanını sil`}
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>

                        {isOpen && docChunks.length > 0 && (
                          <div className="mt-3 space-y-2">
                            {docChunks.map((chunk) => (
                              <div
                                key={chunk.id}
                                className="p-3 bg-[#0D0D10] border border-[#27272A] rounded-lg text-xs"
                              >
                                <div className="flex items-center justify-between gap-2 text-zinc-400 mb-1 tabular-nums">
                                  <span className="font-medium text-zinc-100">Bölüm {chunk.index + 1}</span>
                                  <span>
                                    {chunk.charCount} karakter
                                    {chunk.embedding?.length
                                      ? ` · ${chunk.embedding.length} boyutlu vektör`
                                      : ' · Yalnızca kelime indeksi'}
                                  </span>
                                </div>
                                <p className="text-zinc-200 leading-relaxed whitespace-pre-wrap">
                                  {chunk.text}
                                </p>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* Right: RAG Pipeline Settings */}
          <div className="lg:col-span-4 bg-[#111114] border border-[#27272A] rounded-xl p-5 space-y-5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">Parçalama ve arama ayarları</h3>
              <button
                type="button"
                onClick={() => void onReindexAll()}
                disabled={isIndexing || documents.length === 0}
                className="inline-flex items-center gap-1 text-xs font-medium text-blue-400 hover:text-blue-300 disabled:opacity-40"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${isIndexing ? 'animate-spin' : ''}`} />
                Yeniden indeksle
              </button>
            </div>

            <div className="space-y-4 text-xs">
              <label className="flex items-start justify-between gap-3 cursor-pointer">
                <div>
                  <span className="block font-medium text-white">RAG sistemini aktif et</span>
                  <span className="block text-zinc-400 mt-0.5">Sohbetlerde dokümanlardan ilgili parçaları getir.</span>
                </div>
                <input
                  type="checkbox"
                  checked={assistant.ragSettings.enabled}
                  onChange={(e) => onUpdateSettings({ enabled: e.target.checked })}
                  className="mt-0.5 h-4 w-4 accent-[#2563EB]"
                />
              </label>

              <label className="flex items-start justify-between gap-3 cursor-pointer">
                <div>
                  <span className="block font-medium text-white">Anlamsal vektör arama</span>
                  <span className="block text-zinc-400 mt-0.5">
                    `gemini-embedding-2` ile anlam benzerliğini kelime eşleşmesiyle birleştirir.
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={assistant.ragSettings.useSemanticEmbeddings}
                  onChange={(e) => onUpdateSettings({ useSemanticEmbeddings: e.target.checked })}
                  className="mt-0.5 h-4 w-4 accent-[#2563EB]"
                />
              </label>

              <label className="flex items-start justify-between gap-3 cursor-pointer">
                <div>
                  <span className="block font-medium text-white">Sıkı kaynak kuralı</span>
                  <span className="block text-zinc-400 mt-0.5">
                    Yalnızca yüklenen dokümanlara dayanır; dış bilgi uydurmaz.
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={assistant.ragSettings.strictGrounding}
                  onChange={(e) => onUpdateSettings({ strictGrounding: e.target.checked })}
                  className="mt-0.5 h-4 w-4 accent-[#2563EB]"
                />
              </label>

              <div className="pt-3 border-t border-[#27272A] space-y-3.5">
                <div>
                  <div className="flex justify-between mb-1">
                    <span className="font-medium text-zinc-200">Parça boyutu (Chunk)</span>
                    <span className="font-mono tabular-nums text-zinc-300">
                      {assistant.ragSettings.chunkSize} krk
                    </span>
                  </div>
                  <input
                    type="range"
                    min={300}
                    max={1400}
                    step={50}
                    value={assistant.ragSettings.chunkSize}
                    onChange={(e) => onUpdateSettings({ chunkSize: Number(e.target.value) })}
                    className="w-full accent-[#2563EB]"
                  />
                </div>

                <div>
                  <div className="flex justify-between mb-1">
                    <span className="font-medium text-zinc-200">Örtüşme (Overlap)</span>
                    <span className="font-mono tabular-nums text-zinc-300">
                      {assistant.ragSettings.chunkOverlap} krk
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={250}
                    step={25}
                    value={assistant.ragSettings.chunkOverlap}
                    onChange={(e) => onUpdateSettings({ chunkOverlap: Number(e.target.value) })}
                    className="w-full accent-[#2563EB]"
                  />
                </div>

                <div>
                  <div className="flex justify-between mb-1">
                    <span className="font-medium text-zinc-200">Getirilecek bölüm (Top-K)</span>
                    <span className="font-mono tabular-nums text-zinc-300">
                      {assistant.ragSettings.topK} adet
                    </span>
                  </div>
                  <input
                    type="range"
                    min={2}
                    max={8}
                    step={1}
                    value={assistant.ragSettings.topK}
                    onChange={(e) => onUpdateSettings({ topK: Number(e.target.value) })}
                    className="w-full accent-[#2563EB]"
                  />
                </div>
              </div>
              <p className="text-[11px] text-zinc-400">
                Parça boyutu veya örtüşme değiştiğinde “Yeniden indeksle” ile mevcut dokümanları güncelleyebilirsin.
              </p>
            </div>
          </div>
        </div>
      )}

      {subTab === 'test' && (
        <div className="bg-[#111114] border border-[#27272A] rounded-xl p-6 space-y-5">
          <div>
            <h3 className="text-sm font-semibold text-white">Canlı RAG arama simülatörü</h3>
            <p className="text-xs text-zinc-400 mt-0.5">
              Asistanına bir soru sorduğunda bilgi tabanından hangi parçaların seçilip prompt bağlamına ekleneceğini gerçek zamanlı incele.
            </p>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              value={testQuery}
              onChange={(e) => setTestQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleRunTest();
                }
              }}
              placeholder="Bilgi tabanında aramak istediğin soruyu yaz..."
              className="flex-1 rounded-lg border border-[#3F3F46] bg-[#18181C] px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-400 focus:border-[#3B82F6] focus:outline-none"
            />
            <button
              type="button"
              onClick={() => void handleRunTest()}
              disabled={testing || !testQuery.trim() || chunks.length === 0}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-white bg-[#2563EB] hover:bg-[#1D4ED8] rounded-lg disabled:bg-[#27272A] disabled:text-zinc-500 whitespace-nowrap"
            >
              {testing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}
              Bölümleri Getir
            </button>
          </div>

          {chunks.length === 0 && (
            <p className="text-xs text-zinc-400">
              Test etmek için önce “Dokümanlar ve Ayarlar” sekmesinden en az bir dosya veya not ekle.
            </p>
          )}

          {testError && (
            <p className="text-xs text-amber-100 bg-amber-950/60 border border-amber-700/80 rounded-lg px-3 py-2">
              {testError}
            </p>
          )}

          {testResults !== null && (
            <div className="space-y-3 pt-2">
              <p className="text-xs font-medium text-zinc-300 tabular-nums">
                {testResults.length > 0
                  ? `${testResults.length} ilgili bölüm bulundu ve sıralandı.`
                  : 'Eşleşen ilgili bölüm bulunamadı. Daha genel anahtar kelimeler deneyebilirsin.'}
              </p>

              {testResults.map((item, idx) => (
                <div
                  key={item.chunkId}
                  className="p-4 bg-[#18181C] border border-[#27272A] rounded-lg space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-white">
                      Kaynak {idx + 1}: {item.docTitle} · Bölüm {item.index + 1}
                    </span>
                    <div className="flex items-center gap-3 font-mono tabular-nums text-[11px] text-zinc-300">
                      {typeof item.semanticScore === 'number' && (
                        <span>Anlamsal: %{Math.round(item.semanticScore * 100)}</span>
                      )}
                      <span>Kelime: %{Math.round(item.lexicalScore * 100)}</span>
                      <span className="font-semibold text-blue-400">
                        Toplam: %{Math.round(item.score * 100)}
                      </span>
                    </div>
                  </div>
                  <p className="text-xs text-zinc-200 leading-relaxed whitespace-pre-wrap">
                    {item.text}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {subTab === 'guide' && (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          {[
            {
              num: '01',
              title: 'Doküman Hazırlama ve Temizleme',
              body: 'Yapay zekanın iyi yanıt vermesi için önce kaynak metinlerin net, başlıklı ve güncel olması gerekir. Uzun belgeleri konulara göre ayırmak, gereksiz tekrarları ve bozuk tabloları temizlemek arama doğruluğunu ciddi ölçüde artırır.',
              metric: `Şu an yüklü: ${documents.length} doküman`,
            },
            {
              num: '02',
              title: 'Anlamlı Parçalama (Chunking)',
              body: 'Yapay zeka tüm kitabı tek seferde okumak yerine metni küçük parçalara ayırır. Önerilen boyut 500–800 karakterdir. Parçalar arasında 80–120 karakterlik örtüşme (overlap) bırakmak, cümle ortasında anlam kopmasını önler.',
              metric: `Mevcut ayar: ${assistant.ragSettings.chunkSize} karakter · ${assistant.ragSettings.chunkOverlap} örtüşme`,
            },
            {
              num: '03',
              title: 'Vektörleştirme ve Hibrit Arama',
              body: 'Her parça gemini-embedding-2 ile sayısal bir vektöre dönüştürülür. Kullanıcı soru sorduğunda hem anlamsal benzerlik (kosinüs) hem de Türkçe kelime eşleşmesi (BM25) birlikte hesaplanarak en alakalı Top-K bölüm seçilir.',
              metric: `Vektörlenen bölüm: ${embeddedCount} / ${chunks.length}`,
            },
            {
              num: '04',
              title: 'Bağlam Enjeksiyonu ve Güvenlik',
              body: 'Seçilen bölümler modele [Kaynak 1], [Kaynak 2] etiketleriyle sistem bağlamı olarak verilir. “Sıkı kaynak kuralı” açıkken asistan yalnızca bu bölümlere dayanır; cevap dokümanda yoksa uydurmak yerine açıkça belirtir.',
              metric: `Sıkı kaynak modu: ${assistant.ragSettings.strictGrounding ? 'Açık' : 'Esnek'}`,
            },
          ].map((step) => (
            <div key={step.num} className="bg-[#111114] border border-[#27272A] rounded-xl p-5 flex flex-col justify-between">
              <div>
                <span className="font-mono text-xs font-medium text-blue-400 tabular-nums">
                  {step.num}. Aşama
                </span>
                <h3 className="mt-1.5 text-base font-semibold text-white">{step.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-zinc-300">{step.body}</p>
              </div>
              <p className="mt-4 pt-3 border-t border-[#27272A] text-xs text-zinc-400 tabular-nums">
                {step.metric}
              </p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
