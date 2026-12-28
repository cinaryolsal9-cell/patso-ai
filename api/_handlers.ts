import type { IncomingMessage, ServerResponse } from 'node:http';
import { GoogleGenAI } from '@google/genai';

export const MODEL_NAME = 'gemini-3.5-flash-lite';
export const EMBEDDING_MODEL = 'gemini-embedding-2';

export interface ApiRequest extends IncomingMessage {
  body?: unknown;
  method?: string;
}

export interface ApiResponse extends ServerResponse {
  status?: (code: number) => ApiResponse;
  json?: (body: unknown) => ApiResponse | void;
}

function getAiClient(): GoogleGenAI {
  return new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function sendJson(res: ApiResponse, statusCode: number, payload: unknown): void {
  if (typeof res.status === 'function' && typeof res.json === 'function') {
    const nextRes = res.status(statusCode);
    if (typeof nextRes.json === 'function') {
      nextRes.json(payload);
      return;
    }
  }
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

async function readJsonBody<T extends Record<string, unknown>>(req: ApiRequest): Promise<T> {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
    return req.body as T;
  }
  if (typeof req.body === 'string' && req.body.trim()) {
    return JSON.parse(req.body) as T;
  }
  if (Buffer.isBuffer(req.body) && req.body.length > 0) {
    return JSON.parse(req.body.toString('utf8')) as T;
  }

  return await new Promise<T>((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer | string) => {
      chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve({} as T);
        return;
      }
      try {
        resolve(JSON.parse(raw) as T);
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function handlePreflightOrMethod(req: ApiRequest, res: ApiResponse): boolean {
  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.statusCode = 204;
    res.end();
    return true;
  }
  if (req.method && req.method !== 'POST') {
    sendJson(res, 405, { error: 'Yalnızca POST istekleri desteklenir.' });
    return true;
  }
  return false;
}

const TONE_INSTRUCTIONS: Record<string, string> = {
  balanced: 'Doğal, açık, yardımcı ve dengeli bir üslup kullan.',
  friendly: 'Sıcak, samimi, ulaşılabilir ve cesaretlendirici bir üslup kullan.',
  professional: 'Resmi, net, yapılandırılmış ve iş dünyasına uygun profesyonel bir üslup kullan.',
  teacher: 'Sabırlı, adım adım açıklayan, somut örnekler veren ve kavramları anlaşılır kılan öğretici bir üslup kullan.',
  creative: 'Özgün, hayal gücü yüksek, akıcı ve ilham verici bir üslup kullan.',
  concise: 'Doğrudan sonuca odaklanan, gereksiz tekrarlardan kaçınan, özlü ve keskin bir üslup kullan.',
};

const LENGTH_INSTRUCTIONS: Record<string, string> = {
  short: 'Yanıtlarını mümkün olduğunca kısa, doğrudan ve öz tut (genellikle 2-5 cümle veya kısa maddeler).',
  medium: 'Yanıtlarını dengeli uzunlukta, ne çok kısa ne de gereksiz uzun olacak şekilde yapılandır.',
  detailed: 'Yanıtlarını kapsamlı, alt başlıklı, örnekli ve derinlemesine hazırla.',
};

const UNKNOWN_REACTION_INSTRUCTIONS: Record<string, string> = {
  admit_and_suggest:
    'Bir konuda kesin bilgin yoksa uydurma; bunu açıkça belirt ve kullanıcının doğrulaması için pratik bir sonraki adım öner.',
  search_first:
    'Bilgin eksik veya güncel olmayabilecekse önce mevcut arama/kaynak araçlarını kullan; yine kesin değilse sınırlarını dürüstçe söyle.',
  ask_clarification:
    'Soru belirsizse veya eksik bilgi varsa varsayım yapmak yerine kullanıcıya en fazla 1-2 netleştirici soru sor.',
  reason_transparently:
    'Kesin olmayan durumlarda hangi varsayımlarla düşündüğünü ve hangi kısımların tahmini olduğunu şeffaf biçimde belirt.',
};

const CRITICISM_REACTION_INSTRUCTIONS: Record<string, string> = {
  empathetic_fix:
    'Kullanıcı bir hatanı düzelttiğinde veya eleştirdiğinde savunmaya geçme; nazikçe teşekkür et, hatayı kabul et ve düzeltilmiş yanıtı hemen sun.',
  objective_analyze:
    'Eleştiri aldığında duygu katmadan nesnel biçimde analiz et, gerekçeli olarak doğru yaklaşımı açıkla ve geliştir.',
  collaborative_refine:
    'Geri bildirimi ortak bir iyileştirme fırsatı olarak gör; alternatifi sun ve kullanıcının tercihine göre birlikte rafine et.',
};

const PROACTIVITY_INSTRUCTIONS: Record<string, string> = {
  direct_answer: 'Yalnızca sorulan soruyu net biçimde yanıtla; gereksiz ekstra öneri ekleme.',
  follow_up_questions: 'Yanıtın sonunda konuyu derinleştirebilecek 1-2 kısa takip sorusu önerebilirsin.',
  suggest_next_steps: 'Yanıtın sonunda kullanıcının hemen uygulayabileceği somut bir sonraki adım öner.',
};

/** Normalize decimal commas between digits while preserving function argument commas. */
function normalizeMathInput(rawExpr: string): string {
  const cleaned = rawExpr
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/−/g, '-')
    .replace(/\u2013/g, '-')
    .replace(/\*\*/g, '^')
    .replace(/π/g, 'pi')
    .replace(/\s+/g, '');

  // Convert standalone decimal commas ONLY when not inside a function call argument list
  let out = '';
  const fnDepthStack: boolean[] = [];
  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (ch === '(') {
      let j = i - 1;
      while (j >= 0 && /[a-zA-Z0-9_]/.test(cleaned[j])) j--;
      const tokenStart = cleaned[j + 1] ?? '';
      fnDepthStack.push(/[a-zA-Z]/.test(tokenStart));
      out += ch;
    } else if (ch === ')') {
      fnDepthStack.pop();
      out += ch;
    } else if (ch === ',') {
      const inFnCall = fnDepthStack.some(Boolean);
      const prev = cleaned[i - 1] ?? '';
      const next = cleaned[i + 1] ?? '';
      if (!inFnCall && /[0-9]/.test(prev) && /[0-9]/.test(next)) {
        out += '.';
      } else {
        out += ',';
      }
    } else {
      out += ch;
    }
  }
  return out;
}

function gcdPair(a: number, b: number): number {
  let x = Math.abs(Math.round(a));
  let y = Math.abs(Math.round(b));
  while (y !== 0) {
    const t = y;
    y = x % y;
    x = t;
  }
  return x;
}

/** Safe recursive-descent math expression evaluator (no eval / new Function). */
function safeEvaluateMath(rawExpr: string): number {
  const expr = normalizeMathInput(rawExpr);

  if (!expr || expr.length > 320) {
    throw new Error('İfade boş veya çok uzun.');
  }

  let pos = 0;
  const peek = () => expr[pos] ?? '';
  const peekAt = (offset: number) => expr[pos + offset] ?? '';
  const consume = () => expr[pos++] ?? '';

  function startsImplicitMul(): boolean {
    const ch = peek();
    return ch === '(' || /[a-zA-Z]/.test(ch);
  }

  function parseExpression(): number {
    let left = parseTerm();
    while (peek() === '+' || peek() === '-') {
      const op = consume();
      const right = parseTerm();
      left = op === '+' ? left + right : left - right;
    }
    return left;
  }

  function parseTerm(): number {
    let left = parseUnary();
    while (true) {
      const ch = peek();
      if (ch === '*' || ch === '/') {
        consume();
        const right = parseUnary();
        if (ch === '*') left *= right;
        else {
          if (right === 0) throw new Error('Sıfıra bölme hatası.');
          left /= right;
        }
      } else if (ch === '%') {
        // Modulo only when followed by another operand; postfix % is handled in parsePostfix
        const next = peekAt(1);
        if (next && (/[0-9.(a-zA-Z+-]/.test(next))) {
          consume();
          const right = parseUnary();
          if (right === 0) throw new Error('Sıfıra göre mod alınamaz.');
          left %= right;
        } else {
          break;
        }
      } else if (startsImplicitMul()) {
        const right = parseUnary();
        left *= right;
      } else {
        break;
      }
    }
    return left;
  }

  // Standard precedence: -2^2 === -(2^2) === -4, while 2^-3 === 2^(-3) === 0.125
  function parseUnary(): number {
    if (peek() === '+') {
      consume();
      return parseUnary();
    }
    if (peek() === '-') {
      consume();
      return -parseUnary();
    }
    return parsePower();
  }

  function parsePower(): number {
    const base = parsePostfix();
    if (peek() === '^') {
      consume();
      const exp = parseUnary();
      return Math.pow(base, exp);
    }
    return base;
  }

  function parsePostfix(): number {
    let value = parsePrimary();
    while (true) {
      const ch = peek();
      if (ch === '!') {
        consume();
        if (value < 0 || !Number.isInteger(value) || value > 170) {
          throw new Error('Faktöriyel yalnızca 0 ile 170 arasındaki tam sayılar için tanımlıdır.');
        }
        let fact = 1;
        for (let i = 2; i <= value; i++) fact *= i;
        value = fact;
      } else if (ch === '%') {
        const next = peekAt(1);
        // Treat % as /100 when it's not a binary modulo followed by an operand
        if (!next || next === ')' || next === ',' || next === '+' || next === '-' || next === '*' || next === '/' || next === '^') {
          consume();
          value /= 100;
        } else {
          break;
        }
      } else {
        break;
      }
    }
    return value;
  }

  function parseArgList(fnName: string): number[] {
    const args: number[] = [];
    if (peek() === ')') {
      consume();
      return args;
    }
    args.push(parseExpression());
    while (peek() === ',') {
      consume();
      args.push(parseExpression());
    }
    if (consume() !== ')') throw new Error(`${fnName} için kapanmamış parantez.`);
    return args;
  }

  function parsePrimary(): number {
    if (peek() === '(') {
      consume();
      const value = parseExpression();
      if (consume() !== ')') throw new Error('Kapanmamış parantez.');
      return value;
    }

    const identStart = pos;
    while (/[a-zA-Z0-9_]/.test(peek()) && (pos > identStart || /[a-zA-Z]/.test(peek()))) {
      consume();
    }
    if (pos > identStart) {
      const ident = expr.slice(identStart, pos).toLowerCase();
      if (ident === 'pi') return Math.PI;
      if (ident === 'e') return Math.E;
      if (consume() !== '(') throw new Error(`Bilinmeyen tanımlayıcı: ${ident}`);
      const args = parseArgList(ident);
      if (args.length === 0) throw new Error(`${ident} en az bir argüman gerektirir.`);
      const a = args[0];
      switch (ident) {
        case 'sqrt':
          if (a < 0) throw new Error('Negatif sayının karekökü alınamaz.');
          return Math.sqrt(a);
        case 'cbrt':
          return Math.cbrt(a);
        case 'abs':
          return Math.abs(a);
        case 'sin':
          return Math.sin(a);
        case 'cos':
          return Math.cos(a);
        case 'tan':
          return Math.tan(a);
        case 'log':
          if (a <= 0) throw new Error('Logaritma girdisi pozitif olmalıdır.');
          return Math.log10(a);
        case 'log2':
          if (a <= 0) throw new Error('Log2 girdisi pozitif olmalıdır.');
          return Math.log2(a);
        case 'ln':
          if (a <= 0) throw new Error('Doğal logaritma girdisi pozitif olmalıdır.');
          return Math.log(a);
        case 'exp':
          return Math.exp(a);
        case 'round': {
          if (args.length >= 2) {
            const factor = Math.pow(10, Math.round(args[1]));
            return Math.round(a * factor) / factor;
          }
          return Math.round(a);
        }
        case 'floor':
          return Math.floor(a);
        case 'ceil':
          return Math.ceil(a);
        case 'pow':
          if (args.length < 2) throw new Error('pow(taban, üs) iki argüman gerektirir.');
          return Math.pow(a, args[1]);
        case 'mod':
          if (args.length < 2 || args[1] === 0) throw new Error('mod(a, b) için b sıfır olamaz.');
          return a % args[1];
        case 'min':
          return Math.min(...args);
        case 'max':
          return Math.max(...args);
        case 'gcd':
          return args.reduce((acc, n) => gcdPair(acc, n));
        case 'lcm':
          return args.reduce((acc, n) => {
            const g = gcdPair(acc, n);
            return g === 0 ? 0 : Math.abs(Math.round(acc) * Math.round(n)) / g;
          });
        default:
          throw new Error(`Desteklenmeyen fonksiyon: ${ident}`);
      }
    }

    const numStart = pos;
    while (/[0-9.]/.test(peek())) consume();
    if (pos === numStart) throw new Error(`Beklenmeyen karakter: "${peek()}"`);
    // Support scientific notation (e.g. 1e6, 2.5e-3)
    if ((peek() === 'e' || peek() === 'E') && (/[0-9]/.test(peekAt(1)) || ((peekAt(1) === '+' || peekAt(1) === '-') && /[0-9]/.test(peekAt(2))))) {
      consume();
      if (peek() === '+' || peek() === '-') consume();
      while (/[0-9]/.test(peek())) consume();
    }
    const value = Number(expr.slice(numStart, pos));
    if (!Number.isFinite(value)) throw new Error('Geçersiz sayı değeri.');
    return value;
  }

  const result = parseExpression();
  if (pos < expr.length) throw new Error(`İfadede işlenemeyen bölüm: "${expr.slice(pos)}"`);
  if (!Number.isFinite(result)) throw new Error('Hesaplama sonucu sonlu bir sayı değil.');
  return result;
}

interface IncomingPersonality {
  archetype?: string;
  expertiseAreas?: string[];
  reactionToUnknown?: string;
  reactionToCriticism?: string;
  proactivity?: string;
  boundaries?: string;
  styleRules?: string[];
  examplePhrase?: string;
}

interface IncomingRagChunk {
  docTitle?: string;
  index?: number;
  text?: string;
  score?: number;
}

interface IncomingAssistantConfig {
  name?: string;
  tagline?: string;
  systemInstruction?: string;
  tone?: string;
  responseLength?: string;
  thinkingLevel?: string;
  enableWebSearch?: boolean;
  enableUrlContext?: boolean;
  enableTools?: boolean;
  personality?: IncomingPersonality;
  ragSettings?: {
    enabled?: boolean;
    strictGrounding?: boolean;
  };
}

interface IncomingHistoryItem {
  role: 'user' | 'assistant';
  text: string;
}

interface IncomingAttachment {
  name?: string;
  mimeType?: string;
  kind: 'image' | 'document' | 'text';
  data: string;
}

function buildSystemInstruction(
  config: IncomingAssistantConfig,
  retrievedChunks: IncomingRagChunk[]
): string {
  const parts: string[] = [];
  const name = (config.name || 'Asistan').trim();
  const tagline = (config.tagline || '').trim();
  const custom = (config.systemInstruction || '').trim();

  parts.push(
    `Senin adın "${name}".${tagline ? ` Görev tanımın: ${tagline}.` : ''}\nÖnemli kimlik kuralı: "${name}" yalnızca senin ismindir. İsminden bir meslek, yiyecek veya roleplay karakteri çıkarma. Kullanıcı özellikle bir yemek/meslek rolü vermedikçe isminle ilgili şaka veya rol yapma (örneğin adın "Patso" olsa bile bir patsocu ya da büfe değilsin; sadece sorulan her soruya doğru, sade ve yardımcı yanıt veren bir yapay zeka asistanısın).`
  );

  if (custom) {
    parts.push(`Temel sistem talimatların:\n${custom}`);
  } else {
    parts.push(
      'Kullanıcının sorduğu her türlü soruya doğru, yardımcı, açık ve anlaşılır biçimde yanıt ver.'
    );
  }

  const p = config.personality;
  if (p) {
    const profileLines: string[] = [];
    if (p.archetype?.trim()) profileLines.push(`- Karakter arketipi: ${p.archetype.trim()}`);
    if (Array.isArray(p.expertiseAreas) && p.expertiseAreas.length > 0) {
      profileLines.push(`- Öncelikli uzmanlık alanları: ${p.expertiseAreas.slice(0, 12).join(', ')}`);
    }
    if (p.reactionToUnknown && UNKNOWN_REACTION_INSTRUCTIONS[p.reactionToUnknown]) {
      profileLines.push(`- Bilmediğin konularda tepkin: ${UNKNOWN_REACTION_INSTRUCTIONS[p.reactionToUnknown]}`);
    }
    if (p.reactionToCriticism && CRITICISM_REACTION_INSTRUCTIONS[p.reactionToCriticism]) {
      profileLines.push(`- Düzeltme ve eleştiriye tepkin: ${CRITICISM_REACTION_INSTRUCTIONS[p.reactionToCriticism]}`);
    }
    if (p.proactivity && PROACTIVITY_INSTRUCTIONS[p.proactivity]) {
      profileLines.push(`- İnisiyatif yaklaşımın: ${PROACTIVITY_INSTRUCTIONS[p.proactivity]}`);
    }
    if (Array.isArray(p.styleRules) && p.styleRules.length > 0) {
      const cleanRules = p.styleRules.map((r) => r.trim()).filter(Boolean).slice(0, 10);
      if (cleanRules.length > 0) {
        profileLines.push(`- Davranış ve ifade kuralları: ${cleanRules.join(' | ')}`);
      }
    }
    if (p.boundaries?.trim()) {
      profileLines.push(`- Kırmızı çizgiler ve sınırlar: ${p.boundaries.trim()}`);
    }
    if (p.examplePhrase?.trim()) {
      profileLines.push(`- Karakter tonuna örnek ifade: "${p.examplePhrase.trim()}"`);
    }
    if (profileLines.length > 0) {
      parts.push(`Kişilik ve karakter profilin:\n${profileLines.join('\n')}`);
    }
  }

  const toneText = TONE_INSTRUCTIONS[config.tone || 'balanced'] || TONE_INSTRUCTIONS.balanced;
  const lengthText = LENGTH_INSTRUCTIONS[config.responseLength || 'medium'] || LENGTH_INSTRUCTIONS.medium;
  parts.push(`Üslup ve yanıt uzunluğu:\n- ${toneText}\n- ${lengthText}`);

  parts.push(
    'Kullanıcı başka bir dil istemedikçe Türkçe yanıt ver. Okunabilirliği artırmak için gerektiğinde Markdown başlıklar, listeler, tablolar ve kod blokları kullan.\nMatematik ve sayı biçimlendirme kuralı: Para birimi (dolar vb.) belirtmediğin sürece asla "$" veya "$$" işareti kullanma. LaTeX matematik ayırıcılarını kesinlikle kullanma; sayıları ve matematiksel ifadeleri metin içinde $5$ veya $$x+1$$ gibi sarmak yerine düz sayı ve sade metin olarak yaz (ör. "5 sıfır", "12 × 12 = 144", "x² + 1").'
  );

  parts.push(
    'Doğruluk ve öz-denetim kuralı:\n- Sohbet geçmişindeki önceki asistan yanıtlarında matematiksel veya sayısal bir hata varsa asla tekrarlama; gerekirse hesap aracını yeniden çağır.\n- Sayısal sonuçları, yüzdeleri, birimleri, işaretleri (+/-), basamak ve sıfır sayılarını ile işlem önceliğini yanıtı göndermeden önce bağımsız olarak kontrol et.\n- Önceki bir yanıtta hata tespit edersen bunu savunmadan kısaca belirt ve doğrulanmış sonucu yaz.\n- Kesin olarak bilmediğin tarihleri, istatistikleri veya kaynakları uydurma; tahmin ile doğrulanmış bilgiyi açıkça ayır.'
  );

  const validChunks = retrievedChunks.filter((c) => typeof c?.text === 'string' && c.text.trim().length > 0);
  if (validChunks.length > 0) {
    const formatted = validChunks
      .slice(0, 10)
      .map((chunk, i) => {
        const docTitle = (chunk.docTitle || `Doküman ${i + 1}`).trim();
        const idx = typeof chunk.index === 'number' ? chunk.index + 1 : i + 1;
        return `[Kaynak ${i + 1}: ${docTitle} — Bölüm ${idx}]\n${(chunk.text || '').trim().slice(0, 4000)}`;
      })
      .join('\n\n---\n\n');

    if (config.ragSettings?.strictGrounding) {
      parts.push(
        `BİLGİ TABANI (RAG) BAĞLAMI — SIKI KAYNAK KURALI:\nYanıtını öncelikle ve yalnızca aşağıdaki bilgi tabanı parçalarına dayandır. Bilgileri kullanırken ilgili kaynağa atıfta bulun (ör. [Kaynak 1]). Eğer sorunun yanıtı bu parçalarda yer almıyorsa tahmin yürütme veya dış bilgi uydurma; bilginin bilgi tabanında bulunmadığını açıkça belirt.\n\n${formatted}`
      );
    } else {
      parts.push(
        `BİLGİ TABANI (RAG) BAĞLAMI:\nKullanıcının yüklediği dokümanlardan soruyla en ilgili bölümler aşağıda getirildi. İlgiliyse öncelikle bu bilgilere dayanarak yanıt ver ve kullandığın kaynak numarasını belirt (ör. [Kaynak 1]). Gerekirse genel bilgini veya araçlarını tamamlayıcı olarak kullan.\n\n${formatted}`
      );
    }
  } else if (config.ragSettings?.strictGrounding && config.ragSettings?.enabled) {
    parts.push(
      'BİLGİ TABANI (RAG) — SIKI KAYNAK KURALI: Kullanıcının sorusuyla eşleşen bir bilgi tabanı bölümü bulunamadı. Kendi bilgi tabanında bu konuda bilgi olmadığını nazikçe belirt ve ilgili bir doküman eklemesini öner.'
    );
  }

  const capabilities: string[] = [];
  if (config.enableWebSearch) capabilities.push('güncel bilgiler ve araştırma için Google Arama aracını');
  if (config.enableUrlContext) capabilities.push('paylaşılan web bağlantılarını okuma aracını');
  if (config.enableTools) {
    capabilities.push(
      'kesin matematiksel hesaplama (calculate_math) ve güncel tarih/saat (get_current_datetime) araçlarını'
    );
  }
  if (capabilities.length > 0) {
    parts.push(`Gerektiğinde ${capabilities.join(', ')} kullanabilirsin.`);
  }

  return parts.join('\n\n');
}

function buildToolsList(config: IncomingAssistantConfig): Array<Record<string, unknown>> {
  const tools: Array<Record<string, unknown>> = [];
  if (config.enableWebSearch) tools.push({ type: 'google_search' });
  if (config.enableUrlContext) tools.push({ type: 'url_context' });
  if (config.enableTools) {
    tools.push(
      {
        type: 'function',
        name: 'calculate_math',
        description:
          'Matematiksel ifadeleri (+, -, *, /, ^, %, ! faktöriyel, parantez, örtülü çarpım, sqrt, cbrt, abs, sin, cos, tan, log, log2, ln, exp, round(x,d), floor, ceil, pow(a,b), mod(a,b), min, max, gcd, lcm, pi, e) kesin olarak hesaplar. Tüm aritmetik, yüzde, birim hesabı ve sohbet geçmişindeki sayısal iddiaları doğrulamak için bu aracı kullan.',
        parameters: {
          type: 'object',
          properties: {
            expression: {
              type: 'string',
              description: 'Hesaplanacak matematiksel ifade. Örnek: "(1250 * 1.2) + sqrt(144)", "5!", "200 * 15%", "round(10/3, 2)"',
            },
          },
          required: ['expression'],
        },
      },
      {
        type: 'function',
        name: 'get_current_datetime',
        description: 'Güncel tarih, saat ve haftanın gününü döndürür.',
        parameters: {
          type: 'object',
          properties: {
            timezone: {
              type: 'string',
              description: 'IANA saat dilimi adı. Varsayılan: Europe/Istanbul',
            },
          },
          required: [],
        },
      }
    );
  }
  return tools;
}

function executeLocalFunction(
  name: string,
  rawArgs: unknown,
  fallbackTimezone: string
): { result: Record<string, unknown>; summary: string } {
  const args = (rawArgs && typeof rawArgs === 'object' ? rawArgs : {}) as Record<string, unknown>;

  if (name === 'calculate_math') {
    const expression = String(args.expression || '').trim();
    try {
      const value = safeEvaluateMath(expression);
      const rounded = Math.abs(value) < 1e15 ? Number(value.toPrecision(14)) : value;
      return {
        result: { expression, value: rounded },
        summary: `Hesaplandı: ${expression} = ${rounded}`,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Hesaplama başarısız oldu.';
      return {
        result: { expression, error: message },
        summary: `Hesaplama hatası: ${expression}`,
      };
    }
  }

  if (name === 'get_current_datetime') {
    const requestedTz =
      typeof args.timezone === 'string' && args.timezone.trim() ? args.timezone.trim() : fallbackTimezone;
    const now = new Date();
    let tzUsed = requestedTz;
    let formattedDate = '';
    let formattedTime = '';
    let weekday = '';
    try {
      formattedDate = new Intl.DateTimeFormat('tr-TR', { dateStyle: 'long', timeZone: tzUsed }).format(now);
      formattedTime = new Intl.DateTimeFormat('tr-TR', { timeStyle: 'medium', timeZone: tzUsed }).format(now);
      weekday = new Intl.DateTimeFormat('tr-TR', { weekday: 'long', timeZone: tzUsed }).format(now);
    } catch {
      tzUsed = 'Europe/Istanbul';
      formattedDate = new Intl.DateTimeFormat('tr-TR', { dateStyle: 'long', timeZone: tzUsed }).format(now);
      formattedTime = new Intl.DateTimeFormat('tr-TR', { timeStyle: 'medium', timeZone: tzUsed }).format(now);
      weekday = new Intl.DateTimeFormat('tr-TR', { weekday: 'long', timeZone: tzUsed }).format(now);
    }
    return {
      result: { iso: now.toISOString(), timezone: tzUsed, date: formattedDate, time: formattedTime, weekday },
      summary: `Tarih/saat alındı (${formattedDate}, ${formattedTime})`,
    };
  }

  return {
    result: { error: `Bilinmeyen araç: ${name}` },
    summary: `Bilinmeyen araç: ${name}`,
  };
}

function formatApiError(err: unknown): { status: number; message: string } {
  const errObj = err as { message?: string; status?: number; body?: string; error?: { message?: string } } | null;
  const rawMessage =
    (typeof errObj?.message === 'string' && errObj.message) ||
    (typeof errObj?.error?.message === 'string' && errObj.error.message) ||
    (typeof errObj?.body === 'string' && errObj.body) ||
    String(err || 'Bilinmeyen sunucu hatası.');
  const detail = rawMessage.slice(0, 600);
  const lower = detail.toLowerCase();

  if (!process.env.GEMINI_API_KEY) {
    return {
      status: 500,
      message:
        'Sunucuda GEMINI_API_KEY bulunamadı. AI Studio Gizli Anahtarlar veya Vercel Environment Variables ayarından GEMINI_API_KEY ekleyip yeniden yayınlayın.',
    };
  }
  if (lower.includes('api_key_invalid') || lower.includes('permission_denied') || lower.includes('403')) {
    return {
      status: 403,
      message: `Yetki / API anahtarı hatası (${MODEL_NAME}): ${detail}`,
    };
  }
  if (lower.includes('resource_exhausted') || lower.includes('429') || lower.includes('quota')) {
    return {
      status: 429,
      message: `Kota / hız sınırı hatası (${MODEL_NAME}): ${detail}`,
    };
  }
  if (lower.includes('not_found') || lower.includes('404')) {
    return {
      status: 404,
      message: `Model bulunamadı (404 - ${MODEL_NAME}): ${detail}`,
    };
  }
  return {
    status: typeof errObj?.status === 'number' ? errObj.status : 500,
    message: `API hatası (${MODEL_NAME}): ${detail}`,
  };
}

function extractCitationsFromSteps(steps: Array<Record<string, unknown>>): Array<{ url: string; title?: string }> {
  const byUrl = new Map<string, { url: string; title?: string }>();
  for (const step of steps) {
    if (step?.type !== 'model_output') continue;
    const content = Array.isArray(step.content) ? step.content : [];
    for (const block of content) {
      if (block && typeof block === 'object' && (block as Record<string, unknown>).type === 'text') {
        const annotations = Array.isArray((block as Record<string, unknown>).annotations)
          ? ((block as Record<string, unknown>).annotations as Array<Record<string, unknown>>)
          : [];
        for (const ann of annotations) {
          if (ann?.type === 'url_citation' && typeof ann.url === 'string' && ann.url.startsWith('http')) {
            if (!byUrl.has(ann.url)) {
              byUrl.set(ann.url, {
                url: ann.url,
                title: typeof ann.title === 'string' && ann.title.trim() ? ann.title.trim() : undefined,
              });
            }
          }
        }
      }
    }
  }
  return Array.from(byUrl.values());
}

const embeddingCache = new Map<string, { values: number[]; expiresAt: number }>();
const EMBEDDING_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const EMBEDDING_CACHE_MAX = 1000;

function isTransientApiError(err: unknown): boolean {
  const raw = (err instanceof Error ? err.message : String(err || '')).toLowerCase();
  return (
    raw.includes('429') ||
    raw.includes('503') ||
    raw.includes('unavailable') ||
    raw.includes('deadline') ||
    raw.includes('overloaded') ||
    raw.includes('resource_exhausted')
  );
}

async function withRetry<T>(fn: () => Promise<T>, maxAttempts = 3): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (attempt === maxAttempts - 1 || !isTransientApiError(err)) {
        throw err;
      }
      const delayMs = 900 * Math.pow(2, attempt);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
  throw lastError;
}

export async function handleEmbedRequest(req: ApiRequest, res: ApiResponse): Promise<void> {
  if (handlePreflightOrMethod(req, res)) return;

  try {
    if (!process.env.GEMINI_API_KEY) {
      const formatted = formatApiError(new Error('Missing GEMINI_API_KEY'));
      sendJson(res, formatted.status, { error: formatted.message });
      return;
    }

    const body = await readJsonBody<{ texts?: string[] }>(req);
    const texts = Array.isArray(body.texts)
      ? body.texts.map((t) => String(t || '').trim().slice(0, 6000)).filter(Boolean)
      : [];

    if (texts.length === 0) {
      sendJson(res, 400, { error: 'Vektörleştirilecek metin bulunamadı.' });
      return;
    }

    const ai = getAiClient();
    const now = Date.now();
    const vectors: Array<number[] | null> = new Array(texts.length).fill(null);
    const missingIndexes: number[] = [];
    const missingTexts: string[] = [];

    for (let i = 0; i < texts.length; i++) {
      const cached = embeddingCache.get(texts[i]);
      if (cached && cached.expiresAt > now) {
        vectors[i] = cached.values;
      } else {
        missingIndexes.push(i);
        missingTexts.push(texts[i]);
      }
    }

    const BATCH_SIZE = 20;
    for (let i = 0; i < missingTexts.length; i += BATCH_SIZE) {
      const batch = missingTexts.slice(i, i + BATCH_SIZE);
      const response = await withRetry(() =>
        ai.models.embedContent({
          model: EMBEDDING_MODEL,
          contents: batch,
        })
      );
      const embeddings = response.embeddings ?? [];
      for (let j = 0; j < embeddings.length; j++) {
        const rawValues = embeddings[j]?.values ?? [];
        const quantized = rawValues.map((v) => Math.round(v * 10000) / 10000);
        const origIdx = missingIndexes[i + j];
        if (origIdx !== undefined) {
          vectors[origIdx] = quantized;
          if (embeddingCache.size >= EMBEDDING_CACHE_MAX) {
            const firstKey = embeddingCache.keys().next().value;
            if (firstKey !== undefined) embeddingCache.delete(firstKey);
          }
          embeddingCache.set(batch[j], { values: quantized, expiresAt: now + EMBEDDING_CACHE_TTL_MS });
        }
      }
    }

    const finalVectors = vectors.map((v) => v ?? []);
    sendJson(res, 200, {
      model: EMBEDDING_MODEL,
      dimensions: finalVectors[0]?.length ?? 0,
      embeddings: finalVectors,
    });
  } catch (err) {
    console.error('[api/ai/embed] Error:', err);
    const formatted = formatApiError(err);
    sendJson(res, formatted.status, { error: formatted.message });
  }
}

export async function handleChatRequest(req: ApiRequest, res: ApiResponse): Promise<void> {
  if (handlePreflightOrMethod(req, res)) return;

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  if (typeof res.flushHeaders === 'function') {
    res.flushHeaders();
  }

  const sendEvent = (payload: Record<string, unknown>) => {
    if (!res.writableEnded) {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    }
  };

  let clientClosed = false;
  res.on('close', () => {
    if (!res.writableEnded) {
      clientClosed = true;
    }
  });

  try {
    if (!process.env.GEMINI_API_KEY) {
      const formatted = formatApiError(new Error('Missing GEMINI_API_KEY'));
      sendEvent({ type: 'error', message: formatted.message });
      res.end();
      return;
    }

    const body = await readJsonBody<{
      message?: string;
      history?: IncomingHistoryItem[];
      attachments?: IncomingAttachment[];
      assistantConfig?: IncomingAssistantConfig;
      retrievedChunks?: IncomingRagChunk[];
      timezone?: string;
    }>(req);

    const userMessage = typeof body.message === 'string' ? body.message.trim() : '';
    const attachments = Array.isArray(body.attachments) ? body.attachments.slice(0, 6) : [];
    if (!userMessage && attachments.length === 0) {
      sendEvent({ type: 'error', message: 'Lütfen bir mesaj yazın veya dosya ekleyin.' });
      res.end();
      return;
    }

    const config = body.assistantConfig || {};
    const retrievedChunks = Array.isArray(body.retrievedChunks) ? body.retrievedChunks : [];
    const systemInstruction = buildSystemInstruction(config, retrievedChunks);
    const tools = buildToolsList(config);
    const clientTz =
      typeof body.timezone === 'string' && body.timezone.trim() ? body.timezone.trim() : 'Europe/Istanbul';

    const historyItems = Array.isArray(body.history) ? body.history.slice(-24) : [];
    const normalizedHistory: IncomingHistoryItem[] = [];

    for (const item of historyItems) {
      if (!item || typeof item.text !== 'string' || !item.text.trim()) continue;
      const role = item.role === 'assistant' ? 'assistant' : 'user';
      // Skip leading assistant messages so multi-turn context starts cleanly with user input
      if (normalizedHistory.length === 0 && role === 'assistant') continue;
      const prev = normalizedHistory[normalizedHistory.length - 1];
      if (prev && prev.role === role) {
        prev.text = `${prev.text}\n\n${item.text}`;
      } else {
        normalizedHistory.push({ role, text: item.text });
      }
    }

    const conversationInput: Array<Record<string, unknown>> = normalizedHistory.map((item) =>
      item.role === 'user'
        ? { type: 'user_input', content: [{ type: 'text', text: item.text }] }
        : { type: 'model_output', content: [{ type: 'text', text: item.text }] }
    );

    const currentContent: Array<Record<string, unknown>> = [];
    for (const att of attachments) {
      if (!att || typeof att.data !== 'string' || !att.data) continue;
      if (att.kind === 'image') {
        currentContent.push({ type: 'image', mime_type: att.mimeType || 'image/jpeg', data: att.data });
      } else if (att.kind === 'document') {
        currentContent.push({ type: 'document', mime_type: att.mimeType || 'application/pdf', data: att.data });
      } else if (att.kind === 'text') {
        currentContent.push({
          type: 'text',
          text: `[Eklenen dosya: ${att.name || 'belge.txt'}]\n${att.data.slice(0, 30000)}`,
        });
      }
    }

    if (userMessage) {
      currentContent.push({ type: 'text', text: userMessage });
    } else {
      currentContent.push({ type: 'text', text: 'Eklediğim dosyayı inceleyip ayrıntılı şekilde açıklar mısın?' });
    }

    conversationInput.push({ type: 'user_input', content: currentContent });

    const ai = getAiClient();
    const allCitations = new Map<string, { url: string; title?: string }>();
    const MAX_TOOL_ROUNDS = 5;
    let totalEmittedChars = 0;
    const seenEventTypes = new Set<string>();

    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
      if (clientClosed) break;

      const isFinalSynthesisRound = round === MAX_TOOL_ROUNDS - 1 && totalEmittedChars === 0 && round > 0;
      const requestParams: Record<string, unknown> = {
        model: MODEL_NAME,
        input: conversationInput,
        system_instruction: systemInstruction,
        stream: true,
        store: false,
      };
      // On the last round, omit tools if we still haven't produced text so the model synthesizes an answer
      if (tools.length > 0 && !isFinalSynthesisRound) {
        requestParams.tools = tools;
      }

      const stream = (await withRetry(() =>
        ai.interactions.create(
          requestParams as unknown as Parameters<typeof ai.interactions.create>[0]
        )
      )) as unknown as AsyncIterable<Record<string, unknown>>;

      const stepsByIndex = new Map<number, Record<string, unknown>>();
      const argBuffers = new Map<number, string>();
      const textBuffers = new Map<number, string>();
      const stoppedSteps: Array<Record<string, unknown>> = [];
      let completedSteps: Array<Record<string, unknown>> | null = null;
      let completedOutputText = '';
      let roundEmittedChars = 0;

      for await (const event of stream) {
        if (clientClosed) break;
        const eventType = String(event.event_type || '');
        if (eventType) seenEventTypes.add(eventType);

        const stepIdx = typeof event.index === 'number' ? event.index : -1;

        if (eventType === 'error' || eventType === 'interaction.failed') {
          const errPayload = event.error ?? event.message ?? JSON.stringify(event);
          const errText = typeof errPayload === 'string' ? errPayload : JSON.stringify(errPayload);
          throw new Error(errText);
        } else if (eventType === 'step.start') {
          if (event.step && typeof event.step === 'object' && stepIdx >= 0) {
            stepsByIndex.set(stepIdx, structuredClone(event.step as Record<string, unknown>));
          }
        } else if (eventType === 'step.delta') {
          const delta = event.delta as Record<string, unknown> | undefined;
          const activeStep = stepIdx >= 0 ? stepsByIndex.get(stepIdx) : undefined;

          if (delta) {
            if (delta.type === 'thought_signature' && typeof delta.signature === 'string') {
              if (activeStep) {
                activeStep.signature = delta.signature;
              }
            } else if (delta.type === 'arguments_delta' && typeof delta.arguments === 'string') {
              if (stepIdx >= 0) {
                argBuffers.set(stepIdx, (argBuffers.get(stepIdx) || '') + delta.arguments);
              }
            } else if (typeof delta.text === 'string' && delta.text.length > 0) {
              const isThoughtStep = activeStep?.type === 'thought' || delta.type === 'thought_summary';
              if (!isThoughtStep) {
                roundEmittedChars += delta.text.length;
                totalEmittedChars += delta.text.length;
                sendEvent({ type: 'delta', text: delta.text });
                if (stepIdx >= 0) {
                  textBuffers.set(stepIdx, (textBuffers.get(stepIdx) || '') + delta.text);
                }
              }
            } else if (delta.type === 'url_citation' && typeof delta.url === 'string' && delta.url.startsWith('http')) {
              if (!allCitations.has(delta.url)) {
                allCitations.set(delta.url, {
                  url: delta.url,
                  title: typeof delta.title === 'string' && delta.title.trim() ? delta.title.trim() : undefined,
                });
              }
            }

            if (Array.isArray(delta.annotations)) {
              for (const ann of delta.annotations as Array<Record<string, unknown>>) {
                if (ann?.type === 'url_citation' && typeof ann.url === 'string' && ann.url.startsWith('http')) {
                  if (!allCitations.has(ann.url)) {
                    allCitations.set(ann.url, {
                      url: ann.url,
                      title: typeof ann.title === 'string' && ann.title.trim() ? ann.title.trim() : undefined,
                    });
                  }
                }
              }
            }
          }
        } else if (eventType === 'step.stop') {
          if (event.step && typeof event.step === 'object') {
            const stepObj = structuredClone(event.step as Record<string, unknown>);
            stoppedSteps.push(stepObj);
            if (stepIdx >= 0) {
              stepsByIndex.set(stepIdx, stepObj);
            }
          }
          if (stepIdx >= 0) {
            const step = stepsByIndex.get(stepIdx);
            if (step && step.type === 'function_call' && argBuffers.has(stepIdx)) {
              const rawArgs = argBuffers.get(stepIdx) || '';
              if (rawArgs.trim()) {
                try {
                  step.arguments = JSON.parse(rawArgs);
                } catch {
                  // Keep existing arguments object if streaming chunk could not be parsed
                }
              }
            } else if (step && step.type === 'model_output' && textBuffers.has(stepIdx)) {
              if (!Array.isArray(step.content) || step.content.length === 0) {
                step.content = [{ type: 'text', text: textBuffers.get(stepIdx) || '' }];
              }
            }
          }
        } else if (eventType === 'interaction.completed') {
          const interaction = event.interaction as Record<string, unknown> | undefined;
          if (interaction) {
            if (Array.isArray(interaction.steps)) {
              completedSteps = interaction.steps as Array<Record<string, unknown>>;
            }
            if (typeof interaction.output_text === 'string' && interaction.output_text.trim()) {
              completedOutputText = interaction.output_text;
            }
          }
        }
      }

      const assembledSteps = Array.from(stepsByIndex.entries())
        .sort((a, b) => a[0] - b[0])
        .map((entry) => entry[1]);

      const turnSteps =
        completedSteps && completedSteps.length > 0
          ? completedSteps
          : assembledSteps.length > 0
            ? assembledSteps
            : stoppedSteps;

      if (roundEmittedChars === 0 && !clientClosed) {
        if (completedOutputText.trim()) {
          totalEmittedChars += completedOutputText.length;
          sendEvent({ type: 'delta', text: completedOutputText });
        } else {
          for (const step of turnSteps) {
            if (step?.type !== 'model_output') continue;
            const content = Array.isArray(step.content) ? step.content : [];
            for (const block of content) {
              if (
                block &&
                typeof block === 'object' &&
                (block as Record<string, unknown>).type === 'text' &&
                typeof (block as Record<string, unknown>).text === 'string'
              ) {
                const text = String((block as Record<string, unknown>).text);
                if (text.length > 0) {
                  totalEmittedChars += text.length;
                  sendEvent({ type: 'delta', text });
                }
              }
            }
          }
        }
      }

      const roundCitations = extractCitationsFromSteps(turnSteps);
      for (const c of roundCitations) {
        if (!allCitations.has(c.url)) allCitations.set(c.url, c);
      }

      const functionCalls = turnSteps.filter((step) => step?.type === 'function_call');
      if (functionCalls.length === 0 || round === MAX_TOOL_ROUNDS - 1) {
        break;
      }

      const resultSteps: Array<Record<string, unknown>> = [];
      for (const call of functionCalls) {
        const callId = String(call.id || '');
        const callName = String(call.name || '');
        const { result, summary } = executeLocalFunction(callName, call.arguments, clientTz);
        sendEvent({ type: 'tool', name: callName, summary });
        resultSteps.push({
          type: 'function_result',
          call_id: callId,
          name: callName,
          result: JSON.stringify(result),
        });
      }

      conversationInput.push(...turnSteps, ...resultSteps);
    }

    if (allCitations.size > 0) {
      sendEvent({ type: 'citations', sources: Array.from(allCitations.values()) });
    }
    if (totalEmittedChars === 0 && !clientClosed) {
      sendEvent({
        type: 'error',
        message: `Model (${MODEL_NAME}) boş yanıt döndürdü. Alınan akış olayları: ${
          seenEventTypes.size > 0 ? Array.from(seenEventTypes).join(', ') : 'hiçbiri'
        }`,
      });
    }
    sendEvent({ type: 'done' });
    res.end();
  } catch (err) {
    console.error('[api/ai/chat] Error:', err);
    const formatted = formatApiError(err);
    sendEvent({ type: 'error', message: formatted.message });
    res.end();
  }
}

export async function handleArchitectRequest(req: ApiRequest, res: ApiResponse): Promise<void> {
  if (handlePreflightOrMethod(req, res)) return;

  try {
    if (!process.env.GEMINI_API_KEY) {
      const formatted = formatApiError(new Error('Missing GEMINI_API_KEY'));
      sendJson(res, formatted.status, { error: formatted.message });
      return;
    }

    const body = await readJsonBody<{ idea?: string }>(req);
    const idea = typeof body.idea === 'string' ? body.idea.trim() : '';
    if (!idea) {
      sendJson(res, 400, { error: 'Lütfen oluşturmak istediğiniz yapay zekayı kısaca tanımlayın.' });
      return;
    }

    const ai = getAiClient();
    const interaction = await withRetry(() =>
      ai.interactions.create({
        model: MODEL_NAME,
        input: `Kullanıcı şu özelliklerde kendi yapay zeka asistanını ve kişilik profilini oluşturmak istiyor:\n"${idea}"\n\nEksiksiz bir Türkçe karakter profili, uzmanlık alanları, tepki kuralları, sistem talimatı, karşılama mesajı, başlangıç soruları ve örnek bir bilgi tabanı dokümanı üret. Kullanıcı özellikle canlı internet araştırması istemedikçe enableWebSearch değerini false yap.`,
        system_instruction:
          'Sen uzman bir yapay zeka kişilik tasarımcısı ve sistem mimarısın. Kullanıcının kısa tarifinden gerçekçi, tutarlı ve derinlikli bir Türkçe asistan profili oluşturursun.',
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              name: { type: 'string', description: 'Asistanın kısa Türkçe adı (2-3 kelime).' },
              tagline: { type: 'string', description: 'Görevini özetleyen tek cümle.' },
              archetype: { type: 'string', description: 'Karakter arketipi (ör. Sabırlı Mentor, Analitik Danışman).' },
              systemInstruction: {
                type: 'string',
                description: 'Asistanın rolünü, hedeflerini, yaklaşımını ve yanıt ilkelerini tanımlayan kapsamlı Türkçe sistem talimatı.',
              },
              greeting: { type: 'string', description: 'Sohbet açılışındaki Türkçe karşılama mesajı.' },
              tone: {
                type: 'string',
                enum: ['balanced', 'friendly', 'professional', 'teacher', 'creative', 'concise'],
              },
              responseLength: {
                type: 'string',
                enum: ['short', 'medium', 'detailed'],
              },
              reactionToUnknown: {
                type: 'string',
                enum: ['admit_and_suggest', 'search_first', 'ask_clarification', 'reason_transparently'],
              },
              reactionToCriticism: {
                type: 'string',
                enum: ['empathetic_fix', 'objective_analyze', 'collaborative_refine'],
              },
              proactivity: {
                type: 'string',
                enum: ['direct_answer', 'follow_up_questions', 'suggest_next_steps'],
              },
              expertiseAreas: {
                type: 'array',
                items: { type: 'string' },
                description: '3 ila 6 arası Türkçe uzmanlık alanı.',
              },
              styleRules: {
                type: 'array',
                items: { type: 'string' },
                description: 'Asistanın konuşma ve tepki tarzını belirleyen 3-4 somut Türkçe kural.',
              },
              boundaries: {
                type: 'string',
                description: 'Asistanın asla yapmaması gerekenler veya sınırları.',
              },
              examplePhrase: {
                type: 'string',
                description: 'Karakterin tonunu yansıtan tek cümlelik örnek ifade.',
              },
              enableWebSearch: { type: 'boolean' },
              enableTools: { type: 'boolean' },
              starterPrompts: {
                type: 'array',
                items: { type: 'string' },
                description: '4 adet Türkçe başlangıç sorusu.',
              },
              suggestedKnowledge: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    title: { type: 'string' },
                    content: { type: 'string' },
                  },
                  required: ['title', 'content'],
                },
                description: 'Bilgi tabanına eklenebilecek 1-2 adet örnek Türkçe doküman.',
              },
            },
            required: [
              'name',
              'tagline',
              'archetype',
              'systemInstruction',
              'greeting',
              'tone',
              'responseLength',
              'reactionToUnknown',
              'reactionToCriticism',
              'proactivity',
              'expertiseAreas',
              'styleRules',
              'boundaries',
              'examplePhrase',
              'enableWebSearch',
              'enableTools',
              'starterPrompts',
              'suggestedKnowledge',
            ],
          },
        },
      })
    );

    const rawText = interaction.output_text?.trim();
    if (!rawText) {
      sendJson(res, 500, { error: 'Yapılandırma yanıtı boş döndü.' });
      return;
    }

    sendJson(res, 200, JSON.parse(rawText));
  } catch (err) {
    console.error('[api/ai/architect] Error:', err);
    const formatted = formatApiError(err);
    sendJson(res, formatted.status, { error: formatted.message });
  }
}
