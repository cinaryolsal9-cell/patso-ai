export type ToneOption = 'balanced' | 'friendly' | 'professional' | 'teacher' | 'creative' | 'concise';
export type LengthOption = 'short' | 'medium' | 'detailed';
export type ThinkingLevelOption = 'minimal' | 'low' | 'medium' | 'high';
export type UncertaintyReaction = 'admit_and_suggest' | 'search_first' | 'ask_clarification' | 'reason_transparently';
export type CriticismReaction = 'empathetic_fix' | 'objective_analyze' | 'collaborative_refine';
export type ProactivityStyle = 'direct_answer' | 'follow_up_questions' | 'suggest_next_steps';

export interface PersonalityProfile {
  archetype: string;
  expertiseAreas: string[];
  reactionToUnknown: UncertaintyReaction;
  reactionToCriticism: CriticismReaction;
  proactivity: ProactivityStyle;
  boundaries: string;
  styleRules: string[];
  examplePhrase: string;
}

export interface RagSettings {
  enabled: boolean;
  chunkSize: number;
  chunkOverlap: number;
  topK: number;
  strictGrounding: boolean;
  useSemanticEmbeddings: boolean;
}

export interface RagChunk {
  id: string;
  docId: string;
  docTitle: string;
  index: number;
  text: string;
  charCount: number;
  embedding?: number[];
}

export interface RagDocument {
  id: string;
  assistantId: string;
  title: string;
  sourceType: 'file' | 'manual';
  fileName?: string;
  rawText: string;
  chunkCount: number;
  embeddedCount: number;
  createdAt: number;
  updatedAt: number;
}

export interface RetrievedChunk {
  chunkId: string;
  docId: string;
  docTitle: string;
  index: number;
  text: string;
  score: number;
  lexicalScore: number;
  semanticScore?: number;
  mode: 'hybrid' | 'semantic' | 'lexical';
}

export interface AssistantConfig {
  id: string;
  name: string;
  tagline: string;
  avatarUrl: string;
  avatarFallbackLabel: string;
  systemInstruction: string;
  greeting: string;
  tone: ToneOption;
  responseLength: LengthOption;
  thinkingLevel: ThinkingLevelOption;
  enableWebSearch: boolean;
  enableUrlContext: boolean;
  enableTools: boolean;
  starterPrompts: string[];
  personality: PersonalityProfile;
  ragSettings: RagSettings;
  updatedAt: number;
  createdAt: number;
}

export interface ChatAttachment {
  id: string;
  name: string;
  mimeType: string;
  kind: 'image' | 'document' | 'text';
  data: string;
  previewUrl?: string;
  sizeBytes: number;
}

export interface CitationSource {
  url: string;
  title?: string;
}

export interface ToolUsageRecord {
  name: string;
  summary: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: number;
  attachments?: Array<{
    name: string;
    mimeType: string;
    kind: 'image' | 'document' | 'text';
    previewUrl?: string;
  }>;
  citations?: CitationSource[];
  toolsUsed?: ToolUsageRecord[];
  retrievedChunks?: RetrievedChunk[];
  error?: boolean;
}

export interface ConversationThread {
  id: string;
  assistantId: string;
  title: string;
  customTitle?: boolean;
  messages: ChatMessage[];
  createdAt?: number;
  updatedAt: number;
}

export type AppView = 'studio' | 'chat' | 'rag' | 'templates' | 'export';

export interface AssistantTemplate {
  id: string;
  category: string;
  config: Omit<AssistantConfig, 'id' | 'createdAt' | 'updatedAt'>;
  starterDocs?: Array<{ title: string; content: string }>;
}
