import { ArrowRight } from 'lucide-react';
import type { AssistantTemplate } from '../types';
import { ASSISTANT_TEMPLATES } from '../data/defaults';
import { Avatar } from './Avatar';

interface TemplatesViewProps {
  onUseTemplate: (template: AssistantTemplate) => void;
}

export function TemplatesView({ onUseTemplate }: TemplatesViewProps) {
  return (
    <div className="mx-auto w-full max-w-6xl space-y-6">
      <div className="pb-5 border-b border-[#27272A]">
        <h2 className="text-2xl font-semibold tracking-tight text-white">
          Hazır Yapay Zeka Şablonları
        </h2>
        <p className="mt-1 text-sm text-zinc-300">
          Hızlı başlamak için bir karakter şablonu seç; kopyalanarak asistanlarına eklenir ve tüm ayarlarını özgürce değiştirebilirsin.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
        {ASSISTANT_TEMPLATES.map((tpl) => {
          const capabilities = [
            tpl.config.enableWebSearch ? 'Web Araması' : null,
            tpl.config.enableTools ? 'Hesaplama ve Tarih' : null,
            tpl.config.ragSettings.strictGrounding ? 'Sıkı RAG' : 'RAG',
          ].filter(Boolean) as string[];

          return (
            <div
              key={tpl.id}
              className="flex flex-col justify-between bg-[#111114] border border-[#27272A] rounded-xl p-5 hover:border-[#3F3F46] transition-colors"
            >
              <div>
                <div className="flex items-start gap-3.5 mb-4">
                  <Avatar
                    src={tpl.config.avatarUrl}
                    label={tpl.config.avatarFallbackLabel}
                    alt={tpl.config.name}
                    size="lg"
                  />
                  <div className="min-w-0">
                    <p className="text-[11px] font-medium text-zinc-400">{tpl.category}</p>
                    <h3 className="text-base font-semibold text-white truncate">
                      {tpl.config.name}
                    </h3>
                  </div>
                </div>

                <p className="text-sm text-zinc-300 leading-relaxed">{tpl.config.tagline}</p>

                <p className="mt-3 text-xs text-zinc-400">
                  {tpl.config.personality.archetype}
                  {tpl.config.personality.expertiseAreas.length > 0
                    ? ` · ${tpl.config.personality.expertiseAreas.slice(0, 2).join(', ')}`
                    : ''}
                </p>

                <p className="mt-2 text-xs text-zinc-400">{capabilities.join(' · ')}</p>
              </div>

              <div className="mt-5 pt-4 border-t border-[#27272A]">
                <button
                  type="button"
                  onClick={() => onUseTemplate(tpl)}
                  className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#2563EB] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#1D4ED8] transition-colors"
                >
                  Bu Şablonla Oluştur
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
