import { CONFIG } from '../config.js';
import {
  BeatVisualType,
  CameraMotion,
  CinemaColorLook,
  CreativeDnaPlan,
  DocumentaryScript,
  DocumentaryTopic,
  MapSpec,
  StatOverlay,
} from '../types.js';

const MOTIONS: CameraMotion[] = ['zoom_in', 'pan_right', 'zoom_out', 'pan_left'];
const VALID_VISUAL_TYPES: BeatVisualType[] = [
  'video_broll',
  'ai_cinema',
  'animated_map',
  'stat_dossier',
  'archival_evidence',
];
const VALID_COLOR_LOOKS: CinemaColorLook[] = [
  'ocean_noir',
  'jungle_emerald',
  'arctic_steel',
  'coldwar_tungsten',
  'cosmos_gold',
  'vintage_sepia',
];

const DANGLING_SPANISH_WORDS = new Set([
  'DE', 'DEL', 'LA', 'EL', 'LOS', 'LAS', 'EN', 'CON', 'POR', 'PARA', 'SIN', 'BAJO', 'SOBRE', 'ENTRE', 'HACIA', 'HASTA', 'UN', 'UNA', 'Y', 'O', 'QUE',
]);

function slugify(input: string): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

function extractJsonObject(raw: string): any {
  const cleaned = raw
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) {
    throw new Error('La respuesta de Gemini no contiene un bloque JSON válido.');
  }
  const slice = cleaned.slice(start, end + 1);
  try {
    return JSON.parse(slice);
  } catch {
    const sanitized = slice
      .replace(/,\s*([}\]])/g, '$1')
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, ' ');
    return JSON.parse(sanitized);
  }
}

function sanitizeMapSpec(raw: any): MapSpec | undefined {
  if (!raw || typeof raw !== 'object' || !raw.from) return undefined;
  const fLat = Number(raw.from.lat);
  const fLon = Number(raw.from.lon);
  if (!Number.isFinite(fLat) || !Number.isFinite(fLon)) return undefined;
  if (Math.abs(fLat) > 85 || Math.abs(fLon) > 180) return undefined;

  const map: MapSpec = {
    title: String(raw.title || 'UBICACIÓN GEOGRÁFICA').trim().slice(0, 48),
    from: {
      name: String(raw.from.name || 'Origen').trim().slice(0, 32),
      lat: fLat,
      lon: fLon,
    },
    distanceLabel: raw.distanceLabel ? String(raw.distanceLabel).trim().slice(0, 24) : undefined,
    dateLabel: raw.dateLabel ? String(raw.dateLabel).trim().slice(0, 34) : undefined,
  };

  if (raw.to) {
    const tLat = Number(raw.to.lat);
    const tLon = Number(raw.to.lon);
    if (Number.isFinite(tLat) && Number.isFinite(tLon) && Math.abs(tLat) <= 85 && Math.abs(tLon) <= 180) {
      map.to = {
        name: String(raw.to.name || 'Destino').trim().slice(0, 32),
        lat: tLat,
        lon: tLon,
      };
    }
  }
  return map;
}

function sanitizeStatOverlay(raw: any): StatOverlay | undefined {
  if (!raw || typeof raw !== 'object' || !raw.value) return undefined;
  const value = String(raw.value).trim().slice(0, 24);
  if (!value) return undefined;
  return {
    eyebrow: raw.eyebrow ? String(raw.eyebrow).trim().slice(0, 38) : 'DATO VERIFICADO',
    value,
    label: String(raw.label || '').trim().slice(0, 64),
    detail: raw.detail ? String(raw.detail).trim().slice(0, 96) : undefined,
  };
}

function sanitizeThumbnailHeadline(rawHeadline: string, fallback = 'CASO IMPOSIBLE'): string {
  const cleaned = String(rawHeadline || '')
    .toUpperCase()
    .replace(/[¿?¡!"'.,:;()[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return fallback;

  const words = cleaned.split(' ').slice(0, 4);
  while (words.length > 1 && DANGLING_SPANISH_WORDS.has(words[words.length - 1])) {
    words.pop();
  }
  const joined = words.join(' ').slice(0, 20).trim();
  const finalWords = joined.split(' ');
  while (finalWords.length > 1 && DANGLING_SPANISH_WORDS.has(finalWords[finalWords.length - 1])) {
    finalWords.pop();
  }
  const res = finalWords.join(' ').trim();
  return res.length >= 4 ? res : fallback;
}

function sanitizeMobileTitle(rawTitle: string, fallback: string): string {
  let title = String(rawTitle || fallback).replace(/\s+/g, ' ').trim();
  // If title has an essay colon and exceeds 60 chars, keep the stronger half if self-contained or trim cleanly
  if (title.length > 64 && title.includes(':')) {
    const [left, right] = title.split(':').map(s => s.trim());
    if (left.length >= 28 && left.length <= 62) {
      title = left;
    } else if (right && right.length >= 28 && right.length <= 62) {
      title = right;
    }
  }
  return title.slice(0, 72).trim();
}

async function callGeminiJson<T = any>(prompt: string, validate?: (raw: any) => T): Promise<T> {
  if (!CONFIG.GEMINI_API_KEY) {
    throw new Error('Falta DOCU_GEMINI_API_KEY (o GEMINI_API_KEY) en .env para redactar el guion documental.');
  }

  const models = [
    'gemini-3.5-flash',
    'gemini-3.6-flash',
    'gemini-3.7-flash',
    'gemini-3.8-flash',
    'gemini-2.5-flash',
    'gemini-flash-latest',
    'gemini-3.5-flash-lite',
    'gemini-3.1-flash-lite',
    'gemini-2.5-flash-lite',
    'gemini-flash-lite-latest',
  ];
  let lastError = '';

  for (let round = 1; round <= 4; round++) {
    if (round > 1) {
      const waitSec = round * 12;
      console.log(`[ScriptEngine] ⏳ Reintentando ronda ${round}/4 tras ${waitSec}s de espera...`);
      await new Promise(r => setTimeout(r, waitSec * 1000));
    }

    for (const model of models) {
      try {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(CONFIG.GEMINI_API_KEY)}`;
        const res = await fetch(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
            generationConfig: {
              temperature: 0.76,
              maxOutputTokens: 32768,
              responseMimeType: 'application/json',
            },
          }),
          signal: AbortSignal.timeout(90_000),
        });

        if (!res.ok) {
          const errText = await res.text().catch(() => '');
          lastError = `${model} HTTP ${res.status}: ${errText.slice(0, 260)}`;
          console.warn(`[ScriptEngine] ⚠️ ${lastError}`);
          if (res.status === 429 || res.status === 503) {
            await new Promise(r => setTimeout(r, 8000));
          }
          continue;
        }

        const data: any = await res.json();
        const text = data?.candidates?.[0]?.content?.parts
          ?.map((p: any) => p?.text || '')
          .join('')
          .trim();

        if (!text) {
          lastError = `${model} devolvió respuesta vacía.`;
          continue;
        }

        const parsed = extractJsonObject(text);
        const result = validate ? validate(parsed) : (parsed as T);
        console.log(`[ScriptEngine] ✅ Guion + storyboard IMAX v2.5 generado con ${model} (${text.length} chars).`);
        return result;
      } catch (err: any) {
        lastError = `${model}: ${err?.message || err}`;
        console.warn(`[ScriptEngine] ⚠️ ${lastError}`);
      }
    }
  }

  throw new Error(`No se pudo generar el guion con Gemini: ${lastError}`);
}

export async function generateDocumentaryScript(
  topic: DocumentaryTopic,
  options: { quickMode?: boolean; creativePlan?: CreativeDnaPlan } = {}
): Promise<DocumentaryScript> {
  const isQuick = Boolean(options.quickMode);
  const plan = options.creativePlan;
  const chapterCount = isQuick ? 2 : 5;
  const beatsPerChapter = isQuick ? 6 : 14;
  const wordsPerChapter = isQuick ? '75 a 95' : '170 a 200';
  const totalTargetWords = isQuick
    ? '160 a 190 palabras (~1 min)'
    : '850 a 1,000 palabras (5.8 a 6.7 minutos de ritmo implacable y cero relleno)';

  const shortMinW = plan?.targetShortMinWords || 50;
  const shortMaxW = plan?.targetShortMaxWords || 62;

  const factsBlock = topic.verifiedFacts
    ? topic.verifiedFacts.slice(0, 4200)
    : 'Usa únicamente hechos históricos y científicos ampliamente verificados y reconocidos. No inventes cifras falsas ni nombres ficticios.';

  const narrativeBlock = plan
    ? `\nESTRUCTURA NARRATIVA ROTATIVA DE ESTE EPISODIO (ANTI-EFECTO FÁBRICA):\n- Arquetipo asignado: ${plan.narrativeInstructionEs}\n- PROHIBIDO empezar títulos igual que episodios recientes: ${plan.forbiddenOpeningPhrases.join(' | ') || 'ninguno'}.\n- PROHIBIDO repetir cualquiera de estos badges de esquina ya usados: ${plan.forbiddenStatBadges.join(', ') || 'ninguno'}.`
    : '';

  const learningBlock = plan?.learningBriefEs ? `\n${plan.learningBriefEs}\n` : '';

  const thumbCompositionCue =
    plan?.thumbnailArchetype === 'editorial_right'
      ? 'el sujeto focal hiperrealista iluminado DEBE estar ubicado limpiamente en el LADO IZQUIERDO del encuadre (tercio izquierdo), dejando el LADO DERECHO con atmósfera oscura limpia para el texto'
      : plan?.thumbnailArchetype === 'cinema_bottom'
        ? 'el sujeto focal hiperrealista iluminado DEBE ocupar el CENTRO SUPERIOR del encuadre con gran escala cinematográfica, dejando el TERCIO INFERIOR más oscuro para el titular'
        : 'el sujeto focal hiperrealista y bien iluminado DEBE estar ubicado limpiamente en el LADO DERECHO del encuadre (tercio derecho), dejando el LADO IZQUIERDO oscuro y limpio para el texto';

  const prompt = `Eres director creativo y guionista jefe de documentales virales cinematográficos (estilo Lemmino / Fern / Veritasium / National Geographic IMAX) en español latinoamericano neutro, diseñados para ENGANCHAR A TODO TIPO DE PÚBLICO (incluso gente que no sabe nada de historia o ciencia) desde el segundo 0.0.

TEMA VERIFICADO:
- Título semilla: ${topic.titleSeed}
- Enfoque: ${topic.angle}
- Categoría: ${topic.category}
- Atmósfera visual base: ${topic.visualTheme}
${narrativeBlock}
${learningBlock}
DOSSIER DE HECHOS REALES (Wikipedia):
${factsBlock}

REGLAS ESTRICTAS DE RETENCIÓN Y ANTI-MONOTONÍA:
1. Extensión 16:9: ${totalTargetWords}, dividido en exactamente ${chapterCount} capítulos de ${wordsPerChapter} palabras cada uno (sin asteriscos, sin markdown, sin relleno poético repetitivo).
2. SEGUNDO 0.0 + OPEN LOOP ACUMULATIVO (RETENCIÓN >=75%): PROHIBIDO empezar con fechas secas ("El 10 de agosto de 1628...") o nombres desconocidos sin contexto. La PRIMERA ORACIÓN debe lanzar una situación humana, física o sensorial inmediata que cualquiera entienda y no pueda ignorar. En los primeros 15 segundos abre una incógnita central sin respuesta ("lo que ocurrió en el último minuto contradice toda lógica...") que NO se resuelve hasta el capítulo final. Además, el capítulo 3 debe abrir con un giro de re-enganche ("Pero aquí es donde todos cometieron el error...") para evitar caídas a mitad del video.
3. VOZ HUMANA Y HECHOS: evita frases de plantilla, repeticiones de ganchos, adjetivos grandilocuentes y transiciones previsibles. Alterna frases cortas y largas; usa detalles concretos del dossier y no inventes citas, cifras ni pensamientos de personas reales.
4. Cada capítulo (excepto el último) cierra con un giro revelador ("micro-cliffhanger") que obligue a escuchar el siguiente acto. El último capítulo entrega la verdad científica/histórica verificada + una pregunta debatible A vs B.
5. "youtubeTitle" (EMPAQUETADO MÓVIL DE ALTO CTR >=5% — CERO SPOILERS):
   - Máximo 54 caracteres ideales (tope absoluto 60) para verse COMPLETO en móvil.
   - PROHIBIDO dar el spoiler/desenlace en el título ("Sin Salida", "y sobrevivió", "se negó a") y PROHIBIDO repetir literalmente las palabras de "thumbnailHeadline".
   - Debe crear una brecha de curiosidad clara + escala humana/peligro concreto que complemente la miniatura.
6. Storyboard visual dinámico (${beatsPerChapter} planos por capítulo = ${chapterCount * beatsPerChapter} cortes rápidos cada ~5.2 segundos):
   - Elige el "colorLook": "ocean_noir" | "jungle_emerald" | "arctic_steel" | "coldwar_tungsten" | "cosmos_gold" | "vintage_sepia".
   - Cada plano DEBE incluir "spokenBeatEs": un fragmento textual exacto de la narración de ese capítulo, en el mismo orden. La unión de los beats debe reproducir exactamente toda la narración, sin omisiones, adiciones ni repeticiones.
   - "videoSearchQueries" debe nombrar objetos, acciones y lugares concretos de SU "spokenBeatEs" (2-3 términos específicos en inglés); PROHIBIDO usar consultas de atmósfera genérica, playas, oficinas o gente sonriendo.
   - Prioriza metraje documental real ("video_broll", 80-85% del episodio). Reserva "ai_cinema" SOLO para objetos, naves, lugares o fenómenos no filmables (máx 6-8 planos). PROHIBIDO en "visualPromptEn" pedir primeros planos de rostros, ojos, labios, piel o manos humanas (la IA los deforma y parecen de plástico); en escenas humanas describe planos amplios, siluetas, objetos, instrumentos o vistas desde atrás.
   - Máximo 1 o 2 planos "stat_dossier" EN TODO EL EPISODIO (NO uno por capítulo, para no repetir tarjetas) solo para la cifra más impactante ("statOverlay": { "eyebrow", "value", "label", "detail" }). Exactitud total: jamás confundas "24,000 millones de km" con "24,000 km".
   - Incluye al menos 2 capítulos con "archival_evidence" cuando existan registros reales; NO uses "animated_map" (usa tomas aéreas/oceánicas o recreaciones documentales reales en su lugar).
7. "bridgeShort" (DISEÑO VIRAL DE BUCLE PERFECTO >=100% RETENCIÓN — 18 A 23 SEGUNDOS):
   - "narrationEs": ESTRICTAMENTE ENTRE ${shortMinW} Y ${shortMaxW} PALABRAS (ni una más).
   - "shortBeats": exactamente 6 escenas claras y respirables (~4-5 segundos cada una, SIN cortes frenéticos); cada una contiene "spokenBeatEs" (una frase completa de aprox. ${Math.floor(shortMinW / 6)}-${Math.ceil(shortMaxW / 6)} palabras exactas de "narrationEs"), "visualType" ("video_broll" | "ai_cinema", NUNCA "animated_map"), "visualPromptEn" LITERAL que ilustre exactamente lo que dice SU "spokenBeatEs" (sin primeros planos de rostros ni piel humana) y 2 búsquedas concretas en inglés que representen ESE objeto o acción exacta. La unión de los 6 textos debe ser EXACTAMENTE igual a "narrationEs".
   - Segundos 0-2: Frase inicial explosiva y universal para frenar el dedo al instante (sin fechas aburridas).
   - Segundos 2-19: 4 datos o giros rápidos llenos de tensión humana y cifras reales.
   - Últimos 2 segundos (LOOP CIRCULAR SIN PAUSA): PROHIBIDO despedirse, prohibido decir "Mira el documental completo" o "Suscríbete". Termina con una cláusula inconclusa ("...justo un segundo antes de que...", "...y por eso si...") que encaje gramaticalmente directo con la primera palabra del segundo 0:00.
   - "pinnedComment": Pregunta corta y polémica A vs B para desatar comentarios en el Short + mención natural al título del documental largo en el canal.
   - No inventes visuales de relleno; si una frase no tiene una toma de archivo plausible, escribe un prompt específico para una recreación IA documental.
8. MINIATURA 16:9 DE ALTO IMPACTO MÓVIL:
   - "thumbnailHeadline": 2 o 3 PALABRAS COMPLETAS EN ESPAÑOL EN MAYÚSCULAS (máx 15 caracteres en total, ej. "HUNDIDO EN 20M", "NADIE VOLVIÓ", "SECRETO BAJO HIELO", "FALLO MORTAL"). PROHIBIDO dejar frases cortadas a la mitad como "11KM BAJO" o terminar en preposición ("DE", "BAJO", "EN"). PROHIBIDO equivocarse en escalas numéricas.
   - "thumbnailStatBadge": dato corto único y verificado (máx 11 caracteres, ej. "-30°C REAL", "24 MIL M KM", "1,300 TON", "72 SEG").
   - "thumbnailPromptEn": escena hiperrealista 70mm EN INGLÉS MUY BIEN ILUMINADA (alto contraste, luz dramática clara sobre el sujeto para verse nítido en pantallas de celular con poco brillo, NUNCA siluetas negras oscuras): ${thumbCompositionCue}. SIN texto, SIN letras.

DEVUELVE EXCLUSIVAMENTE UN OBJETO JSON VÁLIDO CON ESTA ESTRUCTURA:
{
  "colorLook": "ocean_noir | jungle_emerald | arctic_steel | coldwar_tungsten | cosmos_gold | vintage_sepia",
  "visualStyleGuideEn": "string",
  "youtubeTitle": "string (<= 58 chars ideal, directo y magnético para todo público)",
  "thumbnailHeadline": "string (2-3 palabras completas en mayúsculas)",
  "thumbnailSubBadge": "string (máx 20 chars)",
  "thumbnailStatBadge": "string (máx 11 chars, único)",
  "thumbnailPromptEn": "string (bien iluminado, alto contraste, sin texto)",
  "primaryMapSpec": {
    "title": "string",
    "from": { "name": "string", "lat": 0, "lon": 0 },
    "to": { "name": "string", "lat": 0, "lon": 0 },
    "distanceLabel": "string",
    "dateLabel": "string"
  },
  "youtubeDescriptionIntro": "string (2 párrafos cortos y atrapantes)",
  "youtubeTags": ["12 tags en español"],
  "pinnedComment": "string (pregunta A vs B para debate en comentarios)",
  "chapters": [
    {
      "chapterNumber": 1,
      "chapterTitle": "string",
      "chapterDate": "string",
      "chapterLocation": "string",
      "narrationEs": "string",
      "scenes": [
        {
          "sceneNumber": 1,
          "spokenBeatEs": "Fragmento literal de la narración mostrado en este plano",
          "visualType": "video_broll | ai_cinema | animated_map | stat_dossier | archival_evidence",
          "visualPromptEn": "string",
          "videoSearchQueries": ["q1", "q2", "q3"],
          "pexelsFallbackQuery": "string",
          "cameraMotion": "zoom_in | zoom_out | pan_left | pan_right",
          "subtitleCue": "string",
          "locationStamp": "string opcional",
          "keyQuoteEs": "string opcional",
          "statOverlay": { "eyebrow": "string", "value": "string", "label": "string", "detail": "string" },
          "mapSpec": { "title": "string", "from": { "name": "string", "lat": 0, "lon": 0 }, "to": { "name": "string", "lat": 0, "lon": 0 }, "distanceLabel": "string", "dateLabel": "string" }
        }
      ]
    }
  ],
  "bridgeShort": {
    "hookTitle": "string (máx 30 chars)",
    "narrationEs": "string (${shortMinW}-${shortMaxW} palabras exactas, loop circular sin despedida)",
    "shortBeats": [
      {
        "spokenBeatEs": "frase exacta de narrationEs; distribuye el total de palabras en exactamente 6 escenas completas y bien acompasadas",
        "visualType": "video_broll | ai_cinema",
        "visualPromptEn": "Representación documental literal y concreta de ESTE spokenBeatEs (sin close-up de rostros humanos)",
        "videoSearchQueries": ["búsqueda concreta literal 1", "búsqueda concreta literal 2"]
      }
    ],
    "visualPromptsEn": ["p1", "p2", "p3"],
    "videoSearchQueries": ["q1", "q2", "q3", "q4", "q5", "q6", "q7", "q8", "q9", "q10", "q11", "q12", "q13", "q14", "q15"],
    "pexelsFallbackQueries": ["q1", "q2", "q3", "q4"],
    "youtubeTitle": "string (máx 65 chars, incluye #Shorts)",
    "youtubeDescription": "string",
    "pinnedComment": "string (pregunta rápida A vs B para comentarios del Short)",
    "hashtags": ["#Documental", "#HistoriaReal", "#Misterio", "#Curiosidades", "#Shorts"]
  }
}`;

  const normalizeScript = (raw: any): DocumentaryScript => {
  if (!Array.isArray(raw?.chapters) || raw.chapters.length < chapterCount) {
    throw new Error(
      `Gemini devolvió ${Array.isArray(raw?.chapters) ? raw.chapters.length : 0}/${chapterCount} capítulos válidos en el guion.`
    );
  }

  const primaryMapSpec = sanitizeMapSpec(raw.primaryMapSpec);
  let globalScene = 1;
  let mapsAssigned = 0;

  const normalizedChapters = raw.chapters.slice(0, chapterCount).map((ch: any, chIdx: number) => {
    const rawScenes = Array.isArray(ch.scenes) && ch.scenes.length > 0 ? ch.scenes : [];
    const scenes = [];

    for (let s = 0; s < beatsPerChapter; s++) {
      const src = rawScenes[s] || rawScenes[s % Math.max(1, rawScenes.length)] || {};
      let vType: BeatVisualType = VALID_VISUAL_TYPES.includes(src.visualType)
        ? src.visualType
        : s === 0
          ? 'ai_cinema'
          : s === 4
            ? 'stat_dossier'
            : 'video_broll';

      const parsedMap = sanitizeMapSpec(src.mapSpec);
      const parsedStat = sanitizeStatOverlay(src.statOverlay);

      let finalMapSpec = parsedMap;
      if (vType === 'animated_map') {
        if (!finalMapSpec && primaryMapSpec && mapsAssigned < 2) {
          finalMapSpec = primaryMapSpec;
        }
        if (!finalMapSpec) {
          vType = 'video_broll';
        } else {
          mapsAssigned++;
        }
      }

      if (vType === 'stat_dossier' && !parsedStat) {
        vType = 'video_broll';
      }

      const rawQueries: string[] = Array.isArray(src.videoSearchQueries)
        ? src.videoSearchQueries.map((q: any) => String(q).trim()).filter(Boolean)
        : [];
      const fallbackQ = String(src.pexelsFallbackQuery || rawQueries[0] || '').trim();
      const visualPromptEn = String(
        src.visualPromptEn ||
            `${topic.visualTheme}, natural documentary still photography, physically plausible composition, authentic available light, restrained color grading, subtle film grain, no text, no watermark`
      ).trim();
      const videoSearchQueries = rawQueries.length > 0
        ? rawQueries.slice(0, 3)
        : [fallbackQ || topic.visualTheme.split(/[\s,]+/).filter(w => w.length > 3).slice(0, 2).join(' ') || 'historical documentary'];
      const spokenBeatEs = String(src.spokenBeatEs || '')
        .replace(/\[[^\]]*\]/g, '')
        .replace(/\*\*|\*|##|#/g, '')
        .replace(/\s+/g, ' ')
        .trim();

      const motion: CameraMotion = MOTIONS.includes(src.cameraMotion)
        ? src.cameraMotion
        : MOTIONS[(globalScene - 1) % MOTIONS.length];

      scenes.push({
        sceneNumber: globalScene++,
        visualType: vType === 'animated_map' ? 'video_broll' : vType,
        spokenBeatEs,
        visualPromptEn,
        videoSearchQueries,
        pexelsFallbackQuery: fallbackQ || videoSearchQueries[0],
        cameraMotion: motion,
        subtitleCue: String(src.subtitleCue || ch.chapterTitle || '').trim().slice(0, 80),
        locationStamp: src.locationStamp ? String(src.locationStamp).trim().slice(0, 50) : undefined,
        keyQuoteEs: src.keyQuoteEs ? String(src.keyQuoteEs).trim().slice(0, 88) : undefined,
        statOverlay: vType === 'stat_dossier' ? parsedStat : undefined,
        mapSpec: undefined,
        weight: 1 / beatsPerChapter,
      });
    }

    const spokenParts = scenes.map(scene => scene.spokenBeatEs).filter(Boolean);
    let cleanNarration = String(ch.narrationEs || spokenParts.join(' ') || '')
      .replace(/\[[^\]]*\]/g, '')
      .replace(/\*\*|\*|##|#/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    const normalizeForMatch = (text: string) => text
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
    const normalizedNarration = normalizeForMatch(cleanNarration);
    const normalizedSceneNarration = normalizeForMatch(spokenParts.join(' '));
    if (
      spokenParts.length !== scenes.length ||
      !normalizedSceneNarration ||
      normalizedSceneNarration !== normalizedNarration
    ) {
      const narrationWords = cleanNarration.split(/\s+/).filter(Boolean);
      if (narrationWords.length < scenes.length) {
        throw new Error(`El capítulo ${chIdx + 1} no tiene suficiente narración para sincronizar sus escenas.`);
      }

      const beatWeights = scenes.map(scene => Math.max(1, scene.spokenBeatEs.split(/\s+/).filter(Boolean).length));
      const totalBeatWeight = beatWeights.reduce((total, weight) => total + weight, 0);
      let wordOffset = 0;
      let cumulativeWeight = 0;
      for (let sceneIndex = 0; sceneIndex < scenes.length; sceneIndex++) {
        cumulativeWeight += beatWeights[sceneIndex];
        const remainingScenes = scenes.length - sceneIndex - 1;
        const proportionalEnd = Math.round((cumulativeWeight / totalBeatWeight) * narrationWords.length);
        const wordEnd = sceneIndex === scenes.length - 1
          ? narrationWords.length
          : Math.min(
              narrationWords.length - remainingScenes,
              Math.max(wordOffset + 1, proportionalEnd)
            );
        scenes[sceneIndex].spokenBeatEs = narrationWords.slice(wordOffset, wordEnd).join(' ');
        wordOffset = wordEnd;
      }
      console.warn(
        `[ScriptEngine] Los fragmentos narrados del capítulo ${chIdx + 1} no coincidían exactamente; se redistribuyó la narración original en orden entre las escenas.`
      );
    }
    cleanNarration = scenes.map(scene => scene.spokenBeatEs).join(' ').replace(/\s+/g, ' ').trim();
    const totalSceneWords = scenes.reduce(
      (total, scene) => total + scene.spokenBeatEs.split(/\s+/).filter(Boolean).length,
      0
    ) || 1;
    for (const scene of scenes) {
      scene.weight = Number(
        (scene.spokenBeatEs.split(/\s+/).filter(Boolean).length / totalSceneWords).toFixed(4)
      );
    }

    return {
      chapterNumber: chIdx + 1,
      chapterTitle: String(ch.chapterTitle || `Acto ${chIdx + 1}`).trim(),
      chapterDate: ch.chapterDate ? String(ch.chapterDate).trim().slice(0, 28) : undefined,
      chapterLocation: ch.chapterLocation ? String(ch.chapterLocation).trim().slice(0, 36) : undefined,
      narrationEs: cleanNarration,
      scenes,
    };
  });

  const rawShort = raw.bridgeShort || {};
  const rawShortBeats: any[] = Array.isArray(rawShort.shortBeats) ? rawShort.shortBeats : [];
  const shortQueryFallbacks: string[] = [
    ...(Array.isArray(rawShort.videoSearchQueries) ? rawShort.videoSearchQueries : []),
    ...(Array.isArray(rawShort.pexelsFallbackQueries) ? rawShort.pexelsFallbackQueries : []),
    ...normalizedChapters.flatMap((c: any) => c.scenes.map((sc: any) => sc.videoSearchQueries?.[0])),
  ]
    .map((query: any) => String(query || '').trim())
    .filter(Boolean);
  const shortPromptFallbacks: string[] = [
    ...(Array.isArray(rawShort.visualPromptsEn) ? rawShort.visualPromptsEn : []),
    ...normalizedChapters.flatMap((c: any) => c.scenes.map((sc: any) => sc.visualPromptEn)),
  ]
    .map((p: any) => String(p || '').trim())
    .filter(Boolean);

  const shortBeats = rawShortBeats.slice(0, 6).map((beat: any, index: number) => {
    const videoSearchQueries = Array.isArray(beat?.videoSearchQueries)
      ? beat.videoSearchQueries.map((query: any) => String(query).trim()).filter(Boolean).slice(0, 3)
      : [];
    if (videoSearchQueries.length === 0) {
      const fb = shortQueryFallbacks[index % Math.max(1, shortQueryFallbacks.length)];
      if (fb) videoSearchQueries.push(fb);
    }
    const visualPromptEn =
      String(beat?.visualPromptEn || '').trim() ||
      shortPromptFallbacks[index % Math.max(1, shortPromptFallbacks.length)] ||
      `${topic.visualTheme}, natural documentary still photography, no text, no watermark`;

    return {
      spokenBeatEs: String(beat?.spokenBeatEs || '')
        .replace(/\[[^\]]*\]/g, '')
        .replace(/\*\*|\*/g, '')
        .replace(/\s+/g, ' ')
        .trim(),
      visualType: (['video_broll', 'ai_cinema'].includes(beat?.visualType)
        ? beat.visualType
        : 'video_broll') as 'video_broll' | 'ai_cinema',
      visualPromptEn,
      videoSearchQueries,
      mapSpec: sanitizeMapSpec(beat?.mapSpec) || undefined,
    };
  });

  const cleanShortNarration = (text: string) => text
    .replace(/\[[^\]]*\]/g, '')
    .replace(/\*\*|\*|##|#/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const rawShortNarration = cleanShortNarration(String(rawShort.narrationEs || ''));

  while (shortBeats.length < 6) {
    if (shortBeats.length >= 3) {
      let splitIdx = 0;
      let maxWords = -1;
      for (let i = 0; i < shortBeats.length; i++) {
        const wc = shortBeats[i].spokenBeatEs.split(/\s+/).filter(Boolean).length;
        if (wc > maxWords) {
          maxWords = wc;
          splitIdx = i;
        }
      }
      const target = shortBeats[splitIdx];
      const words = target.spokenBeatEs.split(/\s+/).filter(Boolean);
      const mid = Math.max(1, Math.floor(words.length / 2));
      const firstHalf = { ...target, spokenBeatEs: words.slice(0, mid).join(' ') };
      const secondHalf = {
        ...target,
        spokenBeatEs: words.slice(mid).join(' '),
        videoSearchQueries: [...target.videoSearchQueries],
      };
      shortBeats.splice(splitIdx, 1, firstHalf, secondHalf);
    } else {
      const idx = shortBeats.length;
      shortBeats.push({
        spokenBeatEs: '',
        visualType: 'video_broll',
        visualPromptEn:
          shortPromptFallbacks[idx % Math.max(1, shortPromptFallbacks.length)] ||
          `${topic.visualTheme}, natural documentary still photography, no text, no watermark`,
        videoSearchQueries: [
          shortQueryFallbacks[idx % Math.max(1, shortQueryFallbacks.length)] || 'historical archive footage',
        ],
        mapSpec: undefined,
      });
    }
  }

  const beatShortNarration = shortBeats.map(beat => beat.spokenBeatEs).filter(Boolean).join(' ').trim();
  const rawShortWordCount = rawShortNarration.split(/\s+/).filter(Boolean).length;
  const beatShortWordCount = beatShortNarration.split(/\s+/).filter(Boolean).length;
  const safeMinW = Math.max(32, shortMinW - 20);
  const safeMaxW = Math.min(105, shortMaxW + 25);
  const shortNarrationSource = rawShortWordCount >= shortMinW && rawShortWordCount <= shortMaxW
    ? rawShortNarration
    : beatShortWordCount >= shortMinW && beatShortWordCount <= shortMaxW
      ? beatShortNarration
      : rawShortWordCount >= safeMinW && rawShortWordCount <= safeMaxW
        ? rawShortNarration
        : beatShortWordCount >= safeMinW && beatShortWordCount <= safeMaxW
          ? beatShortNarration
          : rawShortNarration || beatShortNarration;
  const sourceShortWords = shortNarrationSource.split(/\s+/).filter(Boolean);
  const normalizeShortText = (text: string) => text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  const sourceShortWordCount = sourceShortWords.length;
  const shortNarrationMatchesBeats =
    normalizeShortText(beatShortNarration) === normalizeShortText(shortNarrationSource) &&
    shortBeats.every(b => b.spokenBeatEs.length > 0);

  if (!shortNarrationMatchesBeats && sourceShortWordCount >= 6) {
    const beatWeights = shortBeats.map(beat => Math.max(1, beat.spokenBeatEs.split(/\s+/).filter(Boolean).length));
    const totalBeatWeight = beatWeights.reduce((total, weight) => total + weight, 0);
    let wordOffset = 0;
    let cumulativeWeight = 0;

    for (let beatIndex = 0; beatIndex < shortBeats.length; beatIndex++) {
      cumulativeWeight += beatWeights[beatIndex];
      const remainingBeats = shortBeats.length - beatIndex - 1;
      const proportionalEnd = Math.round((cumulativeWeight / totalBeatWeight) * sourceShortWordCount);
      const wordEnd = beatIndex === shortBeats.length - 1
        ? sourceShortWordCount
        : Math.min(
            sourceShortWordCount - remainingBeats,
            Math.max(wordOffset + 1, proportionalEnd)
          );
      shortBeats[beatIndex].spokenBeatEs = sourceShortWords.slice(wordOffset, wordEnd).join(' ');
      wordOffset = wordEnd;
    }

    console.warn(
      '[ScriptEngine] Los fragmentos del Short no coincidían con su narración; se redistribuyó el texto original en orden entre los 6 visuales específicos.'
    );
  }

  const shortWordCount = shortBeats.reduce(
    (total, beat) => total + beat.spokenBeatEs.split(/\s+/).filter(Boolean).length,
    0
  );
  if (
    shortBeats.length !== 6 ||
    shortBeats.some(beat => !beat.spokenBeatEs || !beat.visualPromptEn || beat.videoSearchQueries.length === 0) ||
    shortWordCount < safeMinW ||
    shortWordCount > safeMaxW
  ) {
    throw new Error(
      `El Short no devolvió 6 beats visuales sincronizados válidos (${shortBeats.length}/6, ${shortWordCount} palabras, rango seguro ${safeMinW}-${safeMaxW}).`
    );
  }
  if (shortWordCount < shortMinW || shortWordCount > shortMaxW) {
    console.warn(
      `[ScriptEngine] ⚠️ Short con ${shortWordCount} palabras (objetivo ideal ${shortMinW}-${shortMaxW}); continuando dentro del rango seguro (${safeMinW}-${safeMaxW}).`
    );
  }
  const shortNarration = shortBeats.map(beat => beat.spokenBeatEs).join(' ');
  const shortPrompts = shortBeats.map(beat => beat.visualPromptEn);
  const shortVidQueries = shortBeats.flatMap(beat => beat.videoSearchQueries);
  const shortPexels = shortVidQueries.slice(0, 8);

  const slug = `${slugify(topic.id)}-${new Date().toISOString().slice(0, 10)}`;
  const colorLook: CinemaColorLook = VALID_COLOR_LOOKS.includes(raw.colorLook)
    ? raw.colorLook
    : topic.mood === 'awe'
      ? 'cosmos_gold'
      : topic.mood === 'tension'
        ? 'coldwar_tungsten'
        : topic.mood === 'mystery'
          ? 'vintage_sepia'
          : 'ocean_noir';

  const cleanYoutubeTitle = sanitizeMobileTitle(raw.youtubeTitle, topic.titleSeed);
  const cleanHeadline = sanitizeThumbnailHeadline(raw.thumbnailHeadline, 'CASO IMPOSIBLE');

  let cleanStatBadge = raw.thumbnailStatBadge
    ? String(raw.thumbnailStatBadge).trim().toUpperCase().slice(0, 14)
    : undefined;
  if (cleanStatBadge && plan?.forbiddenStatBadges?.includes(cleanStatBadge)) {
    cleanStatBadge = undefined;
  }

  return {
    visualAlignmentVersion: 2,
    topicId: topic.id,
    slug,
    category: topic.category,
    mood: topic.mood,
    colorLook,
    creativeDna: plan
      ? {
          narrativeArchetype: plan.narrativeArchetype,
          thumbnailArchetype: plan.thumbnailArchetype,
          accentPalette: plan.accentPalette,
          narratorVoice: plan.narratorVoice,
          musicVariant: plan.musicVariant,
          shortCaptionTheme: plan.shortCaptionTheme,
        }
      : undefined,
    visualStyleGuideEn: String(
      raw.visualStyleGuideEn ||
        `${topic.visualTheme}, authentic documentary photography, natural available light, restrained color grading, subtle film grain, physically plausible details, no text, no watermarks`
    ).trim(),
    youtubeTitle: cleanYoutubeTitle,
    thumbnailHeadline: cleanHeadline,
    thumbnailSubBadge: String(raw.thumbnailSubBadge || 'EXPEDIENTE REAL').trim().toUpperCase().slice(0, 22),
    thumbnailStatBadge: cleanStatBadge,
    thumbnailPromptEn: String(raw.thumbnailPromptEn || topic.visualTheme).trim(),
    primaryMapSpec,
    youtubeDescriptionIntro: String(raw.youtubeDescriptionIntro || topic.angle).trim(),
    youtubeTags: Array.isArray(raw.youtubeTags) && raw.youtubeTags.length > 0
      ? raw.youtubeTags.map((t: any) => String(t).trim()).filter(Boolean).slice(0, 15)
      : ['documental', 'historia real', 'misterios', 'supervivencia', 'ciencia'],
    pinnedComment: String(raw.pinnedComment || '¿Qué habrías hecho tú en los primeros segundos? Te leemos abajo.').trim(),
    chapters: normalizedChapters,
    bridgeShort: {
      hookTitle: String(rawShort.hookTitle || cleanHeadline).trim().slice(0, 32),
      narrationEs: shortNarration,
      shortBeats,
      visualPromptsEn: shortPrompts,
      videoSearchQueries: shortVidQueries,
      pexelsFallbackQueries: shortPexels,
      mapSpec: sanitizeMapSpec(rawShort.mapSpec) || primaryMapSpec,
      youtubeTitle: String(rawShort.youtubeTitle || `${cleanYoutubeTitle.slice(0, 56)} #Shorts`).trim().slice(0, 85),
      youtubeDescription: String(
        rawShort.youtubeDescription ||
          `Historia completa en el canal @${CONFIG.CHANNEL_NAME}: "${cleanYoutubeTitle}".`
      ).trim(),
      pinnedComment: String(
        rawShort.pinnedComment ||
          `¿Qué crees que pasó realmente? 👇 Mira el documental completo "${cleanYoutubeTitle}" en el canal @${CONFIG.CHANNEL_NAME}`
      ).trim(),
      hashtags: Array.isArray(rawShort.hashtags) && rawShort.hashtags.length > 0
        ? rawShort.hashtags.slice(0, 5).map((h: any) => String(h).trim())
        : ['#Documental', '#HistoriaReal', '#Supervivencia', '#Misterio', '#Shorts'],
    },
  };
  };

  return await callGeminiJson(prompt, normalizeScript);
}
