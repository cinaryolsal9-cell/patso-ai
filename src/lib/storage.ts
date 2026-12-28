import type { AssistantConfig, ConversationThread, RagChunk, RagDocument } from '../types';
import { createDefaultUniversalAssistant } from '../data/defaults';

const ASSISTANTS_KEY = 'zeka_atolyesi_assistants_v2';
const THREADS_KEY = 'zeka_atolyesi_threads_v2';
const DEFAULTS_LITE_MIGRATED_KEY = 'zeka_atolyesi_defaults_lite_v1';
const PATSO_IDENTITY_MIGRATED_KEY = 'zeka_atolyesi_patso_identity_v1';

const DB_NAME = 'zeka_atolyesi_rag_db';
const DB_VERSION = 1;
const STORE_DOCS = 'documents';
const STORE_CHUNKS = 'chunks';

export function loadAssistants(): AssistantConfig[] {
  try {
    const raw = localStorage.getItem(ASSISTANTS_KEY);
    if (!raw) return [createDefaultUniversalAssistant()];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) {
      return [createDefaultUniversalAssistant()];
    }
    let list = parsed as AssistantConfig[];
    let changed = false;

    if (!localStorage.getItem(DEFAULTS_LITE_MIGRATED_KEY)) {
      list = list.map((a) => ({
        ...a,
        enableWebSearch: false,
        ragSettings: {
          ...a.ragSettings,
          enabled: false,
          useSemanticEmbeddings: false,
        },
      }));
      localStorage.setItem(DEFAULTS_LITE_MIGRATED_KEY, '1');
      changed = true;
    }

    if (!localStorage.getItem(PATSO_IDENTITY_MIGRATED_KEY)) {
      const freshPatso = createDefaultUniversalAssistant();
      list = list.map((a) => {
        const lowerName = (a.name || '').trim().toLocaleLowerCase('tr-TR');
        if (a.id === 'universal-default' || lowerName === 'patso' || lowerName === 'evrensel asistan') {
          return {
            ...a,
            name: 'Patso',
            tagline: freshPatso.tagline,
            avatarFallbackLabel: 'PA',
            systemInstruction: freshPatso.systemInstruction,
            greeting: freshPatso.greeting,
            personality: freshPatso.personality,
          };
        }
        return a;
      });
      localStorage.setItem(PATSO_IDENTITY_MIGRATED_KEY, '1');
      changed = true;
    }

    if (changed) {
      localStorage.setItem(ASSISTANTS_KEY, JSON.stringify(list));
    }
    return list;
  } catch {
    return [createDefaultUniversalAssistant()];
  }
}

export function saveAssistants(assistants: AssistantConfig[]): void {
  try {
    localStorage.setItem(ASSISTANTS_KEY, JSON.stringify(assistants));
  } catch {
    // Ignore storage quota issues quietly
  }
}

export function loadThreads(): ConversationThread[] {
  try {
    const raw = localStorage.getItem(THREADS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ConversationThread[]) : [];
  } catch {
    return [];
  }
}

const ACTIVE_THREADS_KEY = 'zeka_atolyesi_active_threads_v1';

export function loadActiveThreadMap(): Record<string, string | null> {
  try {
    const raw = localStorage.getItem(ACTIVE_THREADS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, string | null>) : {};
  } catch {
    return {};
  }
}

export function saveActiveThreadMap(map: Record<string, string | null>): void {
  try {
    localStorage.setItem(ACTIVE_THREADS_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota issues quietly
  }
}

export function saveThreads(threads: ConversationThread[]): void {
  try {
    const sorted = [...threads].sort((a, b) => b.updatedAt - a.updatedAt);
    // Strip large image previewUrl data strings before persisting long histories
    const trimmed = sorted.slice(0, 100).map((t) => ({
      ...t,
      messages: t.messages.slice(-100).map((m) => ({
        ...m,
        attachments: m.attachments?.map((att) => ({
          name: att.name,
          mimeType: att.mimeType,
          kind: att.kind,
        })),
      })),
    }));
    localStorage.setItem(THREADS_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore quota errors
  }
}

/* ---------- IndexedDB for RAG documents & embedding vectors ---------- */

function openRagDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB bu tarayıcıda desteklenmiyor.'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_DOCS)) {
        const docStore = db.createObjectStore(STORE_DOCS, { keyPath: 'id' });
        docStore.createIndex('assistantId', 'assistantId', { unique: false });
      }
      if (!db.objectStoreNames.contains(STORE_CHUNKS)) {
        const chunkStore = db.createObjectStore(STORE_CHUNKS, { keyPath: 'id' });
        chunkStore.createIndex('docId', 'docId', { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('IndexedDB açılamadı.'));
  });
}

export async function loadRagDocuments(assistantId: string): Promise<RagDocument[]> {
  try {
    const db = await openRagDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_DOCS, 'readonly');
      const index = tx.objectStore(STORE_DOCS).index('assistantId');
      const req = index.getAll(assistantId);
      req.onsuccess = () => {
        const list = (req.result as RagDocument[]) || [];
        list.sort((a, b) => b.createdAt - a.createdAt);
        resolve(list);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function loadRagChunksForDocs(docIds: string[]): Promise<RagChunk[]> {
  if (docIds.length === 0) return [];
  try {
    const db = await openRagDb();
    const results: RagChunk[] = [];
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_CHUNKS, 'readonly');
      const index = tx.objectStore(STORE_CHUNKS).index('docId');
      let remaining = docIds.length;
      for (const docId of docIds) {
        const req = index.getAll(docId);
        req.onsuccess = () => {
          const rows = (req.result as RagChunk[]) || [];
          results.push(...rows);
          remaining--;
          if (remaining === 0) resolve();
        };
        req.onerror = () => reject(req.error);
      }
    });
    results.sort((a, b) => (a.docId === b.docId ? a.index - b.index : a.docId.localeCompare(b.docId)));
    return results;
  } catch {
    return [];
  }
}

export async function saveRagDocumentWithChunks(doc: RagDocument, chunks: RagChunk[]): Promise<void> {
  const db = await openRagDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([STORE_DOCS, STORE_CHUNKS], 'readwrite');
    tx.objectStore(STORE_DOCS).put(doc);
    const chunkStore = tx.objectStore(STORE_CHUNKS);
    for (const chunk of chunks) {
      chunkStore.put(chunk);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Bilgi tabanı kaydedilemedi.'));
  });
}

export async function deleteRagDocument(docId: string): Promise<void> {
  const db = await openRagDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([STORE_DOCS, STORE_CHUNKS], 'readwrite');
    tx.objectStore(STORE_DOCS).delete(docId);
    const chunkStore = tx.objectStore(STORE_CHUNKS);
    const index = chunkStore.index('docId');
    const keysReq = index.getAllKeys(docId);
    keysReq.onsuccess = () => {
      const keys = keysReq.result || [];
      for (const key of keys) {
        chunkStore.delete(key);
      }
    };
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Doküman silinemedi.'));
  });
}

export async function deleteAllRagForAssistant(assistantId: string): Promise<void> {
  const docs = await loadRagDocuments(assistantId);
  for (const d of docs) {
    await deleteRagDocument(d.id);
  }
}

export async function exportAllRagForAssistant(
  assistantId: string
): Promise<Array<{ doc: RagDocument; chunks: RagChunk[] }>> {
  const docs = await loadRagDocuments(assistantId);
  const allChunks = await loadRagChunksForDocs(docs.map((d) => d.id));
  return docs.map((doc) => ({
    doc,
    chunks: allChunks.filter((c) => c.docId === doc.id),
  }));
}
