import { useState } from 'react';
import { Loader2, Plus, Wand2, X } from 'lucide-react';
import type { AssistantConfig } from '../types';
import {
  ARCHETYPE_PRESETS,
  AVATAR_OPTIONS,
  CRITICISM_REACTION_OPTIONS,
  EXPERTISE_PRESETS,
  LENGTH_OPTIONS,
  PROACTIVITY_OPTIONS,
  THINKING_OPTIONS,
  TONE_OPTIONS,
  UNKNOWN_REACTION_OPTIONS,
} from '../data/defaults';
import { Avatar } from './Avatar';

interface PersonalityEditorProps {
  assistant: AssistantConfig;
  onUpdate: (patch: Partial<AssistantConfig>) => void;
  onCreateSuggestedDocs?: (docs: Array<{ title: string; content: string }>) => Promise<void>;
}

export function PersonalityEditor({
  assistant,
  onUpdate,
  onCreateSuggestedDocs,
}: PersonalityEditorProps) {
  const [section, setSection] = useState<'identity' | 'personality' | 'capabilities'>('identity');
  const [ideaInput, setIdeaInput] = useState('');
  const [generating, setGenerating] = useState(false);
  const [genError, setGenError] = useState<string | null>(null);
  const [genSuccess, setGenSuccess] = useState<string | null>(null);
  const [newExpertise, setNewExpertise] = useState('');
  const [newRule, setNewRule] = useState('');

  const p = assistant.personality;

  const updatePersonality = (patch: Partial<AssistantConfig['personality']>) => {
    onUpdate({
      personality: { ...assistant.personality, ...patch },
    });
  };

  const handleGenerateProfile = async () => {
    const idea = ideaInput.trim();
    if (!idea || generating) return;
    setGenerating(true);
    setGenError(null);
    setGenSuccess(null);

    try {
      const response = await fetch('/api/ai/architect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idea }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data?.error || 'Kişilik profili oluşturulamadı.');
      }

      const initials = String(data.name || assistant.name)
        .split(/\s+/)
        .map((w) => w[0] || '')
        .join('')
        .slice(0, 2)
        .toUpperCase();

      onUpdate({
        name: data.name || assistant.name,
        tagline: data.tagline || assistant.tagline,
        avatarFallbackLabel: initials || assistant.avatarFallbackLabel,
        systemInstruction: data.systemInstruction || assistant.systemInstruction,
        greeting: data.greeting || assistant.greeting,
        tone: data.tone || assistant.tone,
        responseLength: data.responseLength || assistant.responseLength,
        enableWebSearch: typeof data.enableWebSearch === 'boolean' ? data.enableWebSearch : assistant.enableWebSearch,
        enableTools: typeof data.enableTools === 'boolean' ? data.enableTools : assistant.enableTools,
        starterPrompts:
          Array.isArray(data.starterPrompts) && data.starterPrompts.length > 0
            ? data.starterPrompts.slice(0, 4)
            : assistant.starterPrompts,
        personality: {
          archetype: data.archetype || p.archetype,
          expertiseAreas: Array.isArray(data.expertiseAreas) ? data.expertiseAreas.slice(0, 8) : p.expertiseAreas,
          reactionToUnknown: data.reactionToUnknown || p.reactionToUnknown,
          reactionToCriticism: data.reactionToCriticism || p.reactionToCriticism,
          proactivity: data.proactivity || p.proactivity,
          boundaries: data.boundaries || p.boundaries,
          styleRules: Array.isArray(data.styleRules) ? data.styleRules.slice(0, 6) : p.styleRules,
          examplePhrase: data.examplePhrase || p.examplePhrase,
        },
      });

      if (
        onCreateSuggestedDocs &&
        Array.isArray(data.suggestedKnowledge) &&
        data.suggestedKnowledge.length > 0
      ) {
        await onCreateSuggestedDocs(data.suggestedKnowledge);
      }

      setGenSuccess(
        'Karakter profili, tepki kuralları, uzmanlık alanları ve örnek bilgi notları oluşturuldu.'
      );
      setIdeaInput('');
    } catch (err) {
      setGenError(err instanceof Error ? err.message : 'Profil oluşturma başarısız oldu.');
    } finally {
      setGenerating(false);
    }
  };

  const toggleExpertise = (area: string) => {
    const exists = p.expertiseAreas.includes(area);
    updatePersonality({
      expertiseAreas: exists
        ? p.expertiseAreas.filter((item) => item !== area)
        : [...p.expertiseAreas, area].slice(0, 12),
    });
  };

  const addCustomExpertise = () => {
    const trimmed = newExpertise.trim();
    if (!trimmed) return;
    if (!p.expertiseAreas.includes(trimmed)) {
      updatePersonality({ expertiseAreas: [...p.expertiseAreas, trimmed].slice(0, 12) });
    }
    setNewExpertise('');
  };

  const addStyleRule = () => {
    const trimmed = newRule.trim();
    if (!trimmed) return;
    updatePersonality({ styleRules: [...p.styleRules, trimmed].slice(0, 8) });
    setNewRule('');
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-white border border-slate-200 rounded-xl overflow-hidden">
      {/* Segmented Section Tabs */}
      <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-5 py-3 shrink-0">
        <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto">
          <button
            type="button"
            onClick={() => setSection('identity')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              section === 'identity'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Kimlik ve Talimat
          </button>
          <button
            type="button"
            onClick={() => setSection('personality')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              section === 'personality'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Kişilik ve Tepkiler
          </button>
          <button
            type="button"
            onClick={() => setSection('capabilities')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              section === 'capabilities'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Yetenekler ve Araçlar
          </button>
        </div>
      </div>

      {/* Scrollable Editor Body */}
      <div className="flex-1 min-h-0 overflow-y-auto thin-scroll px-5 py-5 space-y-6">
        {/* Quick Architect Wizard */}
        <div className="p-4 bg-[#F6F8FA] border border-slate-200/80 rounded-xl">
          <label className="block text-xs font-semibold text-slate-900 mb-1">
            Tek cümleden yapay zeka karakteri oluştur
          </label>
          <p className="text-xs text-slate-500 mb-3">
            Nasıl bir asistan hayal ettiğini yaz; tonunu, tepki biçimini, uzmanlıklarını ve sistem talimatını otomatik hazırlayalım.
          </p>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              value={ideaInput}
              onChange={(e) => setIdeaInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleGenerateProfile();
                }
              }}
              placeholder="Örn: Lise öğrencilerine fizik anlatan esprili ama sabırlı bir öğretmen"
              className="flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#1D4ED8] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8]/20"
            />
            <button
              type="button"
              onClick={() => void handleGenerateProfile()}
              disabled={generating || !ideaInput.trim()}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#0F172A] px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 transition-colors disabled:bg-slate-300 disabled:text-slate-600 whitespace-nowrap shrink-0"
            >
              {generating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Wand2 className="h-3.5 w-3.5" />}
              {generating ? 'Hazırlanıyor...' : 'Profili Hazırla'}
            </button>
          </div>
          {genError && <p className="mt-2 text-xs text-red-700">{genError}</p>}
          {genSuccess && <p className="mt-2 text-xs text-emerald-700">{genSuccess}</p>}
        </div>

        {section === 'identity' && (
          <div className="space-y-5">
            {/* Avatar selection */}
            <div>
              <label className="block text-xs font-semibold text-slate-800 mb-2">Görsel simge</label>
              <div className="flex flex-wrap items-center gap-3">
                {AVATAR_OPTIONS.map((option) => {
                  const selected = assistant.avatarUrl === option.url;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      onClick={() => onUpdate({ avatarUrl: option.url })}
                      className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 transition-colors ${
                        selected
                          ? 'border-[#1D4ED8] bg-blue-50/50 text-slate-900'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <Avatar src={option.url} label={option.label} alt={option.label} size="sm" />
                      <span className="text-xs font-medium">{option.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-slate-800 mb-1.5">Asistan adı</label>
                <input
                  type="text"
                  value={assistant.name}
                  onChange={(e) => {
                    const name = e.target.value;
                    const initials = name
                      .split(/\s+/)
                      .map((w) => w[0] || '')
                      .join('')
                      .slice(0, 2)
                      .toUpperCase();
                    onUpdate({ name, avatarFallbackLabel: initials || 'YZ' });
                  }}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#1D4ED8] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8]/20"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-800 mb-1.5">Kısa görev tanımı</label>
                <input
                  type="text"
                  value={assistant.tagline}
                  onChange={(e) => onUpdate({ tagline: e.target.value })}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#1D4ED8] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8]/20"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-800 mb-1">
                Temel sistem talimatı
              </label>
              <p className="text-xs text-slate-500 mb-1.5">
                Yapay zekanın kim olduğunu, nasıl düşünmesi gerektiğini ve ana görevlerini tarif et.
              </p>
              <textarea
                rows={5}
                value={assistant.systemInstruction}
                onChange={(e) => onUpdate({ systemInstruction: e.target.value })}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm leading-relaxed text-slate-900 focus:border-[#1D4ED8] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8]/20"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-800 mb-1.5">
                Sohbet açılış mesajı
              </label>
              <textarea
                rows={2}
                value={assistant.greeting}
                onChange={(e) => onUpdate({ greeting: e.target.value })}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm leading-relaxed text-slate-900 focus:border-[#1D4ED8] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1D4ED8]/20"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-800 mb-1.5">
                Başlangıç soruları (sohbette tek tıkla denemek için)
              </label>
              <div className="space-y-2">
                {assistant.starterPrompts.slice(0, 4).map((prompt, idx) => (
                  <input
                    key={idx}
                    type="text"
                    value={prompt}
                    placeholder={`Örnek soru ${idx + 1}`}
                    onChange={(e) => {
                      const next = [...assistant.starterPrompts];
                      next[idx] = e.target.value;
                      onUpdate({ starterPrompts: next });
                    }}
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-[#1D4ED8] focus:outline-none"
                  />
                ))}
              </div>
            </div>
          </div>
        )}

        {section === 'personality' && (
          <div className="space-y-6">
            {/* Archetype */}
            <div>
              <label className="block text-xs font-semibold text-slate-800 mb-1.5">Karakter arketipi</label>
              <input
                type="text"
                value={p.archetype}
                onChange={(e) => updatePersonality({ archetype: e.target.value })}
                placeholder="Örn: Sabırlı Mentor, Stratejik Danışman"
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 focus:border-[#1D4ED8] focus:outline-none mb-2"
              />
              <div className="flex flex-wrap gap-1.5">
                {ARCHETYPE_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => updatePersonality({ archetype: preset })}
                    className={`px-2.5 py-1 text-xs rounded-md border transition-colors ${
                      p.archetype === preset
                        ? 'border-[#1D4ED8] bg-blue-50 text-[#1D4ED8] font-medium'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>

            {/* Tone & Length */}
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-slate-800 mb-2">Konuşma tonu</label>
                <div className="space-y-1.5">
                  {TONE_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => onUpdate({ tone: opt.value })}
                      className={`w-full text-left px-3 py-2 rounded-lg border transition-colors ${
                        assistant.tone === opt.value
                          ? 'border-[#1D4ED8] bg-blue-50/60'
                          : 'border-slate-200 bg-white hover:bg-slate-50'
                      }`}
                    >
                      <span className="block text-xs font-semibold text-slate-900">{opt.label}</span>
                      <span className="block text-[11px] text-slate-500">{opt.desc}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-5">
                <div>
                  <label className="block text-xs font-semibold text-slate-800 mb-2">Yanıt uzunluğu</label>
                  <div className="space-y-1.5">
                    {LENGTH_OPTIONS.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => onUpdate({ responseLength: opt.value })}
                        className={`w-full text-left px-3 py-2 rounded-lg border transition-colors ${
                          assistant.responseLength === opt.value
                            ? 'border-[#1D4ED8] bg-blue-50/60'
                            : 'border-slate-200 bg-white hover:bg-slate-50'
                        }`}
                      >
                        <span className="block text-xs font-semibold text-slate-900">{opt.label}</span>
                        <span className="block text-[11px] text-slate-500">{opt.desc}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-800 mb-1.5">
                    Karakter tonuna örnek cümle
                  </label>
                  <input
                    type="text"
                    value={p.examplePhrase}
                    onChange={(e) => updatePersonality({ examplePhrase: e.target.value })}
                    placeholder="Örn: Bunu adım adım çözelim..."
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
                  />
                </div>
              </div>
            </div>

            {/* Expertise Areas */}
            <div className="pt-4 border-t border-slate-200">
              <label className="block text-xs font-semibold text-slate-800 mb-1">Uzmanlık alanları</label>
              <p className="text-xs text-slate-500 mb-3">
                Asistanın öncelik vereceği ve derinlemesine yanıt üreteceği alanları seç veya kendi alanını ekle.
              </p>

              <div className="flex flex-wrap gap-1.5 mb-3">
                {EXPERTISE_PRESETS.map((area) => {
                  const active = p.expertiseAreas.includes(area);
                  return (
                    <button
                      key={area}
                      type="button"
                      onClick={() => toggleExpertise(area)}
                      className={`px-2.5 py-1.5 text-xs rounded-md border transition-colors ${
                        active
                          ? 'border-[#0F172A] bg-[#0F172A] text-white font-medium'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {area}
                    </button>
                  );
                })}
                {p.expertiseAreas
                  .filter((area) => !EXPERTISE_PRESETS.includes(area))
                  .map((area) => (
                    <button
                      key={area}
                      type="button"
                      onClick={() => toggleExpertise(area)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs rounded-md border border-[#1D4ED8] bg-blue-50 text-[#1D4ED8] font-medium"
                    >
                      {area}
                      <X className="h-3 w-3" />
                    </button>
                  ))}
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  value={newExpertise}
                  onChange={(e) => setNewExpertise(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addCustomExpertise();
                    }
                  }}
                  placeholder="Özel uzmanlık alanı ekle (ör. E-ticaret SEO)"
                  className="flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={addCustomExpertise}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Ekle
                </button>
              </div>
            </div>

            {/* Reaction Matrix */}
            <div className="pt-4 border-t border-slate-200 space-y-4">
              <div>
                <h4 className="text-xs font-semibold text-slate-800">Tepki ve davranış kuralları</h4>
                <p className="text-xs text-slate-500">
                  Zorlayıcı durumlarda karakterinin nasıl davranacağını belirle.
                </p>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Bir şeyi bilmediğinde veya emin olmadığında:
                </label>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {UNKNOWN_REACTION_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => updatePersonality({ reactionToUnknown: opt.value })}
                      className={`text-left px-3 py-2 rounded-lg border transition-colors ${
                        p.reactionToUnknown === opt.value
                          ? 'border-[#1D4ED8] bg-blue-50/60'
                          : 'border-slate-200 bg-white hover:bg-slate-50'
                      }`}
                    >
                      <span className="block text-xs font-semibold text-slate-900">{opt.label}</span>
                      <span className="block text-[11px] text-slate-500">{opt.desc}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Hatasını düzelttiğinde veya eleştirdiğinde:
                </label>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {CRITICISM_REACTION_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => updatePersonality({ reactionToCriticism: opt.value })}
                      className={`text-left px-3 py-2 rounded-lg border transition-colors ${
                        p.reactionToCriticism === opt.value
                          ? 'border-[#1D4ED8] bg-blue-50/60'
                          : 'border-slate-200 bg-white hover:bg-slate-50'
                      }`}
                    >
                      <span className="block text-xs font-semibold text-slate-900">{opt.label}</span>
                      <span className="block text-[11px] text-slate-500">{opt.desc}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Yanıt sonu inisiyatif yaklaşımı:
                </label>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {PROACTIVITY_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => updatePersonality({ proactivity: opt.value })}
                      className={`text-left px-3 py-2 rounded-lg border transition-colors ${
                        p.proactivity === opt.value
                          ? 'border-[#1D4ED8] bg-blue-50/60'
                          : 'border-slate-200 bg-white hover:bg-slate-50'
                      }`}
                    >
                      <span className="block text-xs font-semibold text-slate-900">{opt.label}</span>
                      <span className="block text-[11px] text-slate-500">{opt.desc}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Style rules & Boundaries */}
            <div className="pt-4 border-t border-slate-200 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-800 mb-1.5">
                  Özel davranış kuralları
                </label>
                <div className="space-y-1.5 mb-2">
                  {p.styleRules.map((rule, idx) => (
                    <div
                      key={idx}
                      className="flex items-center justify-between gap-2 px-3 py-2 bg-[#F8FAFC] border border-slate-200 rounded-lg text-xs text-slate-700"
                    >
                      <span>{rule}</span>
                      <button
                        type="button"
                        onClick={() =>
                          updatePersonality({ styleRules: p.styleRules.filter((_, i) => i !== idx) })
                        }
                        className="text-slate-400 hover:text-red-600 shrink-0"
                        aria-label="Kuralı sil"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newRule}
                    onChange={(e) => setNewRule(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        addStyleRule();
                      }
                    }}
                    placeholder="Örn: Karmaşık konularda önce kısa bir özet ver."
                    className="flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={addStyleRule}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 whitespace-nowrap"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Ekle
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-800 mb-1.5">
                  Sınırlar ve kırmızı çizgiler
                </label>
                <textarea
                  rows={2}
                  value={p.boundaries}
                  onChange={(e) => updatePersonality({ boundaries: e.target.value })}
                  placeholder="Asistanın kaçınması gereken davranışları veya konuları yaz..."
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs leading-relaxed text-slate-900 focus:border-[#1D4ED8] focus:outline-none"
                />
              </div>
            </div>
          </div>
        )}

        {section === 'capabilities' && (
          <div className="space-y-6">
            <div>
              <h4 className="text-xs font-semibold text-slate-800 mb-1">Düşünme derinliği</h4>
              <p className="text-xs text-slate-500 mb-3">
                Basit sorular için düşük, kodlama ve karmaşık analizler için yüksek derinlik seçebilirsin.
              </p>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {THINKING_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => onUpdate({ thinkingLevel: opt.value })}
                    className={`text-left px-3 py-2.5 rounded-lg border transition-colors ${
                      assistant.thinkingLevel === opt.value
                        ? 'border-[#1D4ED8] bg-blue-50/60'
                        : 'border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <span className="block text-xs font-semibold text-slate-900">{opt.label}</span>
                    <span className="block text-[11px] text-slate-500 mt-0.5">{opt.desc}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="pt-4 border-t border-slate-200 space-y-3">
              <h4 className="text-xs font-semibold text-slate-800">Aktif araçlar ve bağlam kaynakları</h4>

              {[
                {
                  key: 'enableWebSearch' as const,
                  title: 'Canlı Web Araması',
                  desc: 'Güncel haber, fiyat, bilim ve genel araştırma sorularında kaynak göstererek arama yapar.',
                  checked: assistant.enableWebSearch,
                },
                {
                  key: 'enableUrlContext' as const,
                  title: 'Web Bağlantısı (URL) Okuma',
                  desc: 'Sohbette paylaşılan web sayfalarının içeriğini okuyup özetler ve analiz eder.',
                  checked: assistant.enableUrlContext,
                },
                {
                  key: 'enableTools' as const,
                  title: 'Hesaplama ve Tarih/Saat Araçları',
                  desc: 'Matematiksel ifadeleri kesin hesaplar ve güncel tarih/saat bilgisini doğrudan alır.',
                  checked: assistant.enableTools,
                },
              ].map((item) => (
                <label
                  key={item.key}
                  className="flex items-start justify-between gap-4 p-3.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 cursor-pointer transition-colors"
                >
                  <div>
                    <span className="block text-sm font-medium text-slate-900">{item.title}</span>
                    <span className="block text-xs text-slate-500 mt-0.5">{item.desc}</span>
                  </div>
                  <input
                    type="checkbox"
                    checked={item.checked}
                    onChange={(e) => onUpdate({ [item.key]: e.target.checked })}
                    className="mt-1 h-4 w-4 accent-[#1D4ED8] rounded"
                  />
                </label>
              ))}
            </div>

            <div className="pt-4 border-t border-slate-200">
              <h4 className="text-xs font-semibold text-slate-800 mb-2">Bilgi Tabanı (RAG) çalışma modu</h4>
              <label className="flex items-start justify-between gap-4 p-3.5 rounded-lg border border-slate-200 bg-white cursor-pointer mb-2.5">
                <div>
                  <span className="block text-sm font-medium text-slate-900">
                    Bilgi tabanından otomatik bilgi getir
                  </span>
                  <span className="block text-xs text-slate-500 mt-0.5">
                    Her soruda yüklenen dokümanlardan en ilgili bölümleri seçip yanıta bağlam olarak ekler.
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={assistant.ragSettings.enabled}
                  onChange={(e) =>
                    onUpdate({
                      ragSettings: { ...assistant.ragSettings, enabled: e.target.checked },
                    })
                  }
                  className="mt-1 h-4 w-4 accent-[#1D4ED8] rounded"
                />
              </label>

              <label className="flex items-start justify-between gap-4 p-3.5 rounded-lg border border-slate-200 bg-white cursor-pointer">
                <div>
                  <span className="block text-sm font-medium text-slate-900">
                    Yalnızca dokümanlara dayan (Sıkı Kaynak Modu)
                  </span>
                  <span className="block text-xs text-slate-500 mt-0.5">
                    Bilgi tabanında olmayan konularda tahmin yürütmez; bilginin dokümanlarda olmadığını belirtir.
                  </span>
                </div>
                <input
                  type="checkbox"
                  checked={assistant.ragSettings.strictGrounding}
                  onChange={(e) =>
                    onUpdate({
                      ragSettings: { ...assistant.ragSettings, strictGrounding: e.target.checked },
                    })
                  }
                  className="mt-1 h-4 w-4 accent-[#1D4ED8] rounded"
                />
              </label>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
