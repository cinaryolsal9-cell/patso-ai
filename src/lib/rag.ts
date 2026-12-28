import type { RagChunk, RagDocument, RagSettings, RetrievedChunk } from '../types';

const TURKISH_STOPWORDS = new Set([
  've', 'ile', 'bir', 'bu', 'şu', 'o', 'de', 'da', 'ki', 'mi', 'mı', 'mu', 'mü',
  'için', 'gibi', 'daha', 'çok', 'en', 'ama', 'fakat', 'ancak', 'veya', 'ya',
  'hem', 'her', 'tüm', 'bütün', 'kadar', 'göre', 'sonra', 'önce', 'olan', 'olarak',
  'var', 'yok', 'ne', 'nasıl', 'neden', 'niçin', 'kim', 'hangi', 'ben', 'sen',
  'biz', 'siz', 'onlar', 'benim', 'senin', 'bunun', 'şunun', 'onun', 'birkaç',
]);

/** Normalize Turkish text for reliable lexical tokenization */
export function tokenizeTurkish(text: string): string[] {
  const lowered = text
    .toLocaleLowerCase('tr-TR')
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ');

  const rawTokens = lowered.split(/\s+/).filter((t) => t.length >= 2);
  return rawTokens.filter((t) => !TURKISH_STOPWORDS.has(t));
}

/** Lightweight Turkish prefix stemmer for better morphological matching */
function stemSimple(token: string): string {
  if (token.length <= 4) return token;
  return token.slice(0, Math.max(4, Math.min(token.length, 6)));
}

/** Real sentence/paragraph-aware overlapping document chunker */
export function splitTextIntoChunks(
  rawText: string,
  docId: string,
  docTitle: string,
  chunkSize = 650,
  chunkOverlap = 100
): RagChunk[] {
  const normalized = rawText.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (!normalized) return [];

  const safeSize = Math.max(200, Math.min(2000, chunkSize));
  const safeOverlap = Math.max(0, Math.min(Math.floor(safeSize / 2), chunkOverlap));

  const paragraphs = normalized.split(/\n\n+/).map((p) => p.trim()).filter(Boolean);
  const units: string[] = [];

  for (const para of paragraphs) {
    if (para.length <= safeSize) {
      units.push(para);
    } else {
      // Split oversized paragraph into sentences
      const sentences = para.match(/[^.!?\n]+[.!?\n]*/g) || [para];
      for (const sentence of sentences) {
        const trimmed = sentence.trim();
        if (!trimmed) continue;
        if (trimmed.length <= safeSize) {
          units.push(trimmed);
        } else {
          // Hard window split for very long lines
          for (let i = 0; i < trimmed.length; i += Math.max(100, safeSize - safeOverlap)) {
            units.push(trimmed.slice(i, i + safeSize).trim());
          }
        }
      }
    }
  }

  const chunks: RagChunk[] = [];
  let current = '';
  let index = 0;

  const pushChunk = (text: string) => {
    const clean = text.trim();
    if (!clean) return;
    chunks.push({
      id: `${docId}-c${index}`,
      docId,
      docTitle,
      index,
      text: clean,
      charCount: clean.length,
    });
    index++;
  };

  for (const unit of units) {
    if (!current) {
      current = unit;
      continue;
    }
    if (current.length + unit.length + 2 <= safeSize) {
      current += `\n\n${unit}`;
    } else {
      pushChunk(current);
      if (safeOverlap > 0) {
        const tail = current.slice(-safeOverlap);
        const spaceIdx = tail.indexOf(' ');
        const overlapSlice = spaceIdx > 0 ? tail.slice(spaceIdx + 1) : tail;
        current = `${overlapSlice}\n\n${unit}`;
        if (current.length > safeSize + safeOverlap) {
          current = unit;
        }
      } else {
        current = unit;
      }
    }
  }

  if (current.trim()) {
    pushChunk(current);
  }

  return chunks;
}

/** Cosine similarity between two equal-length numeric vectors */
export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

/** Compute BM25-inspired normalized lexical relevance scores across chunks */
function computeLexicalScores(query: string, chunks: RagChunk[]): number[] {
  const queryTokens = tokenizeTurkish(query);
  if (queryTokens.length === 0 || chunks.length === 0) {
    return chunks.map(() => 0);
  }

  const queryStems = queryTokens.map(stemSimple);
  const tokenizedDocs = chunks.map((c) => {
    const tokens = tokenizeTurkish(`${c.docTitle} ${c.text}`);
    return {
      exact: tokens,
      stems: tokens.map(stemSimple),
      len: Math.max(1, tokens.length),
    };
  });

  const avgLen = tokenizedDocs.reduce((acc, d) => acc + d.len, 0) / tokenizedDocs.length;
  const k1 = 1.5;
  const b = 0.75;
  const N = tokenizedDocs.length;

  const rawScores = tokenizedDocs.map((doc) => {
    let score = 0;
    const seen = new Set<string>();
    for (let i = 0; i < queryStems.length; i++) {
      const qExact = queryTokens[i];
      const qStem = queryStems[i];
      if (seen.has(qStem)) continue;
      seen.add(qStem);

      const exactHits = doc.exact.filter((t) => t === qExact).length;
      const stemHits = doc.stems.filter((t) => t === qStem).length;
      const tf = exactHits * 1.2 + Math.max(0, stemHits - exactHits) * 0.65;
      if (tf === 0) continue;

      const df = tokenizedDocs.filter((d) => d.stems.includes(qStem)).length;
      const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
      const denom = tf + k1 * (1 - b + b * (doc.len / avgLen));
      score += idf * ((tf * (k1 + 1)) / denom);
    }
    return score;
  });

  const maxScore = Math.max(...rawScores, 0);
  if (maxScore === 0) return rawScores;
  return rawScores.map((s) => Math.min(1, s / maxScore));
}

/** Call backend gemini-embedding-2 endpoint to compute real semantic vectors */
export async function fetchEmbeddings(texts: string[]): Promise<{
  model: string;
  dimensions: number;
  embeddings: number[][];
}> {
  const response = await fetch('/api/ai/embed', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ texts }),
  });
  const data = await response.json();
  if (!response.ok) {
    throw new Error(data?.error || 'Vektörleştirme (embedding) isteği başarısız oldu.');
  }
  return data;
}

/** Hybrid RAG retriever combining gemini-embedding-2 semantic cosine similarity + Turkish BM25 */
export async function retrieveRelevantChunks(
  query: string,
  chunks: RagChunk[],
  settings: RagSettings
): Promise<{ results: RetrievedChunk[]; embeddingError?: string }> {
  const cleanQuery = query.trim();
  if (!cleanQuery || chunks.length === 0 || !settings.enabled) {
    return { results: [] };
  }

  const lexicalScores = computeLexicalScores(cleanQuery, chunks);
  const embeddedChunksCount = chunks.filter((c) => Array.isArray(c.embedding) && c.embedding.length > 0).length;
  let queryVector: number[] | null = null;
  let embeddingError: string | undefined;

  if (settings.useSemanticEmbeddings && embeddedChunksCount > 0) {
    try {
      const embRes = await fetchEmbeddings([cleanQuery]);
      if (embRes.embeddings?.[0]?.length) {
        queryVector = embRes.embeddings[0];
      }
    } catch (err) {
      embeddingError = err instanceof Error ? err.message : 'Anlamsal arama geçici olarak kullanılamadı.';
    }
  }

  const scored: RetrievedChunk[] = chunks.map((chunk, idx) => {
    const lex = lexicalScores[idx] ?? 0;
    const hasVec = queryVector && Array.isArray(chunk.embedding) && chunk.embedding.length === queryVector.length;
    if (hasVec && queryVector && chunk.embedding) {
      const rawCos = cosineSimilarity(queryVector, chunk.embedding);
      // Map cosine similarity (~0.25..0.90 typical) gently into 0..1 while keeping monotonicity
      const sem = Math.max(0, Math.min(1, rawCos));
      const hybrid = sem * 0.72 + lex * 0.28;
      return {
        chunkId: chunk.id,
        docId: chunk.docId,
        docTitle: chunk.docTitle,
        index: chunk.index,
        text: chunk.text,
        score: Number(hybrid.toFixed(4)),
        lexicalScore: Number(lex.toFixed(4)),
        semanticScore: Number(sem.toFixed(4)),
        mode: 'hybrid',
      };
    }

    return {
      chunkId: chunk.id,
      docId: chunk.docId,
      docTitle: chunk.docTitle,
      index: chunk.index,
      text: chunk.text,
      score: Number(lex.toFixed(4)),
      lexicalScore: Number(lex.toFixed(4)),
      mode: 'lexical',
    };
  });

  // Sort by descending relevance score
  scored.sort((a, b) => b.score - a.score);

  const topK = Math.max(1, Math.min(10, settings.topK || 4));
  const minThreshold = queryVector ? 0.25 : 0.08;
  const filtered = scored.filter((item) => item.score >= minThreshold).slice(0, topK);

  return { results: filtered, embeddingError };
}

/** Read text-based files uploaded by the user for RAG ingestion */
export async function readKnowledgeFile(file: File): Promise<{ title: string; rawText: string }> {
  const maxBytes = 4 * 1024 * 1024;
  if (file.size > maxBytes) {
    throw new Error('Bilgi tabanı dosyası en fazla 4 MB olabilir.');
  }

  const text = await file.text();
  const baseTitle = file.name.replace(/\.[^/.]+$/, '').trim() || file.name;

  if (file.name.toLowerCase().endsWith('.json')) {
    try {
      const parsed = JSON.parse(text);
      return {
        title: baseTitle,
        rawText: JSON.stringify(parsed, null, 2),
      };
    } catch {
      return { title: baseTitle, rawText: text };
    }
  }

  return { title: baseTitle, rawText: text };
}

export function buildRagDocumentRecord(
  assistantId: string,
  title: string,
  rawText: string,
  sourceType: 'file' | 'manual',
  settings: RagSettings,
  fileName?: string
): { doc: RagDocument; chunks: RagChunk[] } {
  const now = Date.now();
  const docId = `doc-${now}-${Math.random().toString(36).slice(2, 7)}`;
  const chunks = splitTextIntoChunks(rawText, docId, title, settings.chunkSize, settings.chunkOverlap);
  const doc: RagDocument = {
    id: docId,
    assistantId,
    title: title.trim() || 'Adsız Doküman',
    sourceType,
    fileName,
    rawText,
    chunkCount: chunks.length,
    embeddedCount: 0,
    createdAt: now,
    updatedAt: now,
  };
  return { doc, chunks };
}
