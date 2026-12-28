import { useRef, useState, type ChangeEvent } from 'react';
import { Check, Copy, Download, Upload } from 'lucide-react';
import type { AssistantConfig, RagDocument } from '../types';
import { exportAllRagForAssistant } from '../lib/storage';
import {
  TONE_OPTIONS,
  LENGTH_OPTIONS,
  UNKNOWN_REACTION_OPTIONS,
  CRITICISM_REACTION_OPTIONS,
  PROACTIVITY_OPTIONS,
} from '../data/defaults';

interface ExportViewProps {
  assistant: AssistantConfig;
  documents: RagDocument[];
  onImportAssistant: (payload: {
    assistant: AssistantConfig;
    ragDocs?: Array<{ title: string; rawText: string }>;
  }) => Promise<void>;
}

function buildCompiledPromptPreview(assistant: AssistantConfig): string {
  const tone = TONE_OPTIONS.find((t) => t.value === assistant.tone)?.label ?? assistant.tone;
  const len = LENGTH_OPTIONS.find((l) => l.value === assistant.responseLength)?.label ?? assistant.responseLength;
  const unk = UNKNOWN_REACTION_OPTIONS.find((u) => u.value === assistant.personality.reactionToUnknown)?.label;
  const crit = CRITICISM_REACTION_OPTIONS.find((c) => c.value === assistant.personality.reactionToCriticism)?.label;
  const pro = PROACTIVITY_OPTIONS.find((p) => p.value === assistant.personality.proactivity)?.label;

  return [
    `Adı: ${assistant.name}`,
    `Görev Tanımı: ${assistant.tagline}`,
    '',
    'Temel Sistem Talimatı:',
    assistant.systemInstruction,
    '',
    'Kişilik ve Karakter Profili:',
    `- Arketip: ${assistant.personality.archetype || '-'}`,
    `- Uzmanlık Alanları: ${assistant.personality.expertiseAreas.join(', ') || '-'}`,
    `- Konuşma Tonu: ${tone}`,
    `- Yanıt Uzunluğu: ${len}`,
    `- Bilinmeyen Konu Tepkisi: ${unk || '-'}`,
    `- Eleştiri Tepkisi: ${crit || '-'}`,
    `- İnisiyatif Tarzı: ${pro || '-'}`,
    assistant.personality.styleRules.length > 0
      ? `- Davranış Kuralları: ${assistant.personality.styleRules.join(' | ')}`
      : null,
    assistant.personality.boundaries ? `- Sınırlar: ${assistant.personality.boundaries}` : null,
    assistant.personality.examplePhrase ? `- Örnek İfade: "${assistant.personality.examplePhrase}"` : null,
    '',
    'Araçlar ve RAG:',
    `- Web Araması: ${assistant.enableWebSearch ? 'Açık' : 'Kapalı'}`,
    `- URL Okuma: ${assistant.enableUrlContext ? 'Açık' : 'Kapalı'}`,
    `- Hesaplama ve Tarih Araçları: ${assistant.enableTools ? 'Açık' : 'Kapalı'}`,
    `- RAG Bilgi Tabanı: ${assistant.ragSettings.enabled ? 'Açık' : 'Kapalı'} (Top-K: ${assistant.ragSettings.topK}, Parça: ${assistant.ragSettings.chunkSize} krk, Sıkı Kaynak: ${assistant.ragSettings.strictGrounding ? 'Evet' : 'Hayır'})`,
  ]
    .filter((line) => line !== null)
    .join('\n');
}

export function ExportView({ assistant, documents, onImportAssistant }: ExportViewProps) {
  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [copiedJson, setCopiedJson] = useState(false);
  const [includeRag, setIncludeRag] = useState(true);
  const [importMessage, setImportMessage] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const compiledPrompt = buildCompiledPromptPreview(assistant);

  const buildPayload = async () => {
    const ragEntries = includeRag ? await exportAllRagForAssistant(assistant.id) : [];
    return {
      version: 2,
      exportedAt: new Date().toISOString(),
      assistant,
      ragDocuments: ragEntries.map((entry) => ({
        title: entry.doc.title,
        rawText: entry.doc.rawText,
      })),
    };
  };

  const handleDownload = async () => {
    const payload = await buildPayload();
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const safeName =
      assistant.name
        .toLocaleLowerCase('tr-TR')
        .replace(/[^a-z0-9ğüşıöç]+/gi, '-')
        .replace(/^-|-$/g, '') || 'asistan';
    link.href = url;
    link.download = `${safeName}-yedek.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleCopyJson = async () => {
    const payload = await buildPayload();
    await navigator.clipboard.writeText(JSON.stringify(payload, null, 2));
    setCopiedJson(true);
    setTimeout(() => setCopiedJson(false), 1800);
  };

  const handleCopyPrompt = async () => {
    await navigator.clipboard.writeText(compiledPrompt);
    setCopiedPrompt(true);
    setTimeout(() => setCopiedPrompt(false), 1800);
  };

  const handleImportFile = async (e: ChangeEvent<HTMLInputElement>) => {
    setImportMessage(null);
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const raw = await file.text();
      const parsed = JSON.parse(raw);
      const importedAssistant =
        parsed.assistant || (parsed.name && parsed.systemInstruction ? parsed : null);
      if (!importedAssistant || typeof importedAssistant.name !== 'string') {
        throw new Error('Geçersiz asistan yedek dosyası.');
      }
      const ragDocs = Array.isArray(parsed.ragDocuments) ? parsed.ragDocuments : undefined;
      await onImportAssistant({ assistant: importedAssistant as AssistantConfig, ragDocs });
      setImportMessage({ kind: 'ok', text: `"${importedAssistant.name}" başarıyla içe aktarıldı.` });
    } catch (err) {
      setImportMessage({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Dosya içe aktarılamadı.',
      });
    }
  };

  return (
    <div className="mx-auto w-full max-w-5xl space-y-6">
      <div className="pb-5 border-b border-[#27272A]">
        <h2 className="text-2xl font-semibold tracking-tight text-white">
          Dışa Aktar ve Yedekle
        </h2>
        <p className="mt-1 text-sm text-zinc-300">
          {assistant.name} yapılandırmasını ve bilgi tabanı dokümanlarını JSON olarak indir, yedekle veya başka bir cihaza aktar.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
        <div className="lg:col-span-5 space-y-4">
          <div className="bg-[#111114] border border-[#27272A] rounded-xl p-5 space-y-4">
            <h3 className="text-sm font-semibold text-white">Yedek indir</h3>
            <label className="flex items-start gap-2.5 text-xs text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={includeRag}
                onChange={(e) => setIncludeRag(e.target.checked)}
                className="mt-0.5 h-4 w-4 accent-[#2563EB]"
              />
              <span>
                Bilgi tabanı dokümanlarını dahil et ({documents.length} doküman)
              </span>
            </label>

            <div className="flex flex-col gap-2">
              <button
                type="button"
                onClick={() => void handleDownload()}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#2563EB] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#1D4ED8] transition-colors"
              >
                <Download className="h-3.5 w-3.5" />
                JSON Yedeği İndir
              </button>
              <button
                type="button"
                onClick={() => void handleCopyJson()}
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-[#3F3F46] bg-[#18181C] px-4 py-2.5 text-xs font-medium text-zinc-100 hover:bg-[#222228] transition-colors"
              >
                {copiedJson ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedJson ? 'JSON Kopyalandı' : 'JSON Olarak Kopyala'}
              </button>
            </div>
          </div>

          <div className="bg-[#111114] border border-[#27272A] rounded-xl p-5 space-y-3">
            <h3 className="text-sm font-semibold text-white">Yedekten geri yükle</h3>
            <p className="text-xs text-zinc-400">
              Daha önce indirdiğin bir asistan `.json` dosyasını seçerek yeni asistan olarak ekleyebilirsin.
            </p>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleImportFile}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-white px-4 py-2.5 text-xs font-semibold text-[#09090B] hover:bg-zinc-200 transition-colors"
            >
              <Upload className="h-3.5 w-3.5" />
              JSON Dosyası İçe Aktar
            </button>
            {importMessage && (
              <p
                className={`text-xs px-3 py-2 rounded-lg border ${
                  importMessage.kind === 'ok'
                    ? 'bg-emerald-950/60 border-emerald-800/80 text-emerald-200'
                    : 'bg-red-950/60 border-red-800/80 text-red-200'
                }`}
              >
                {importMessage.text}
              </p>
            )}
          </div>
        </div>

        <div className="lg:col-span-7 bg-[#111114] border border-[#27272A] rounded-xl p-5 flex flex-col">
          <div className="flex items-center justify-between gap-3 mb-3">
            <div>
              <h3 className="text-sm font-semibold text-white">Derlenmiş kişilik ve sistem talimatı</h3>
              <p className="text-xs text-zinc-400">Asistanının tüm karakter ayarlarının okunabilir özeti</p>
            </div>
            <button
              type="button"
              onClick={() => void handleCopyPrompt()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#3F3F46] bg-[#18181C] px-3 py-1.5 text-xs font-medium text-zinc-100 hover:bg-[#222228] whitespace-nowrap"
            >
              {copiedPrompt ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedPrompt ? 'Kopyalandı' : 'Talimatı Kopyala'}
            </button>
          </div>
          <pre className="flex-1 overflow-x-auto rounded-lg bg-[#09090B] border border-[#27272A] p-4 text-xs leading-relaxed text-zinc-100 font-mono whitespace-pre-wrap">
            {compiledPrompt}
          </pre>
        </div>
      </div>
    </div>
  );
}
