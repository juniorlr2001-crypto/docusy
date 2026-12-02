import fs from 'fs';
import path from 'path';
import { CONFIG } from '../config.js';
import {
  AccentPalette,
  CreativeDnaPlan,
  MusicVariant,
  NarrativeArchetype,
  ShortCaptionTheme,
  ThumbnailArchetype,
  TopicCategory,
} from '../types.js';

const MEMORY_FILE = path.join(CONFIG.DATA_DIR, 'performance_memory.json');

const CATEGORIES: TopicCategory[] = [
  'supervivencia',
  'ciencia_extrema',
  'errores_historicos',
  'misterios',
];

const NARRATIVE_ARCHETYPES: Record<NarrativeArchetype, string> = {
  countdown_forensic:
    'CUENTA REGRESIVA FORENSE: Arranca en el instante exacto del impacto/desastre y reconstruye minuto a minuto qué falló y cómo se decidió todo en segundos.',
  survival_immersion:
    'INMERSIÓN EN SEGUNDA PERSONA + CASO REAL: Pon al espectador dentro del lugar extremo ("Imagina estar a...", "Tus pulmones...") entrelazado con los protagonistas reales.',
  mystery_investigation:
    'EXPEDIENTE DE PISTAS IMPOSIBLES: Presenta 3 hallazgos reales que contradecían toda lógica y revela al final la explicación científica verificada.',
  domino_effect:
    'EFECTO DOMINÓ OCULTO: Muestra cómo un detalle diminuto e ignorado desató una cadena imparable de consecuencias colosales.',
  scale_paradox:
    'PARADOJA DE ESCALA HUMANA (ESTILO VERITASIUM): Usa comparaciones físicas cotidianas impactantes para que cualquier público sienta la magnitud extrema del fenómeno.',
};

const THUMBNAIL_ARCHETYPES: ThumbnailArchetype[] = [
  'editorial_left',
  'editorial_right',
  'cinema_bottom',
  'forensic_dossier',
];

const ACCENT_PALETTES: AccentPalette[] = [
  'electric_gold',
  'crimson_alert',
  'biolum_cyan',
  'solar_amber',
  'ice_laser',
];

const NARRATOR_VOICES: Array<'Fenrir' | 'Charon' | 'Orus'> = ['Fenrir', 'Charon', 'Orus'];

const MUSIC_VARIANTS: MusicVariant[] = [
  'zimmer_pulse',
  'abyssal_cello',
  'clockwork_thriller',
  'interstellar_organ',
];

const SHORT_THEMES: ShortCaptionTheme[] = ['gold_impact', 'cyan_pulse', 'crimson_alert'];

export interface LiveVideoMetric {
  videoId: string;
  title: string;
  publishedAt: string;
  durationSec: number;
  isShort: boolean;
  views: number;
  likes: number;
  comments: number;
  likeRate: number;
  averageViewDurationSec?: number;
  averageViewPercentage?: number;
  impressions?: number;
  impressionClickThroughRate?: number;
  compositeScore: number;
}

export interface EpisodeLedgerEntry {
  slug: string;
  topicId: string;
  category: TopicCategory;
  narrativeArchetype: NarrativeArchetype;
  thumbnailArchetype: ThumbnailArchetype;
  accentPalette: AccentPalette;
  narratorVoice: string;
  musicVariant: MusicVariant;
  shortCaptionTheme: ShortCaptionTheme;
  youtubeTitle: string;
  shortTitle: string;
  thumbnailHeadline: string;
  thumbnailStatBadge?: string;
  shortWordCount: number;
  shortDurationSec: number;
  documentaryVideoId?: string;
  shortVideoId?: string;
  createdAt: string;
  // Populated automatically on future runs from live YouTube API:
  docuViews?: number;
  docuLikes?: number;
  docuRetentionPct?: number;
  docuCtr?: number;
  shortViews?: number;
  shortLikes?: number;
  shortRetentionPct?: number;
  shortCtr?: number;
  rewardScore?: number;
}

export interface PerformanceMemoryState {
  updatedAt: string;
  channelSubscribers: number;
  liveVideos: LiveVideoMetric[];
  episodes: EpisodeLedgerEntry[];
  recentStockVideoIds: string[];
  recentStatBadges: string[];
}

function defaultMemory(): PerformanceMemoryState {
  return {
    updatedAt: new Date(0).toISOString(),
    channelSubscribers: 0,
    liveVideos: [],
    episodes: [],
    recentStockVideoIds: [],
    recentStatBadges: [],
  };
}

export function loadPerformanceMemory(): PerformanceMemoryState {
  try {
    if (fs.existsSync(MEMORY_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(MEMORY_FILE, 'utf-8'));
      return {
        updatedAt: String(parsed.updatedAt || new Date(0).toISOString()),
        channelSubscribers: Number(parsed.channelSubscribers || 0),
        liveVideos: Array.isArray(parsed.liveVideos) ? parsed.liveVideos : [],
        episodes: Array.isArray(parsed.episodes) ? parsed.episodes : [],
        recentStockVideoIds: Array.isArray(parsed.recentStockVideoIds) ? parsed.recentStockVideoIds.slice(-260) : [],
        recentStatBadges: Array.isArray(parsed.recentStatBadges) ? parsed.recentStatBadges.slice(-14) : [],
      };
    }
  } catch {
    // ignore corrupt state
  }
  return defaultMemory();
}

export function savePerformanceMemory(state: PerformanceMemoryState): void {
  fs.mkdirSync(CONFIG.DATA_DIR, { recursive: true });
  state.recentStockVideoIds = Array.from(new Set(state.recentStockVideoIds)).slice(-260);
  state.recentStatBadges = state.recentStatBadges.filter(Boolean).slice(-14);
  state.episodes = state.episodes.slice(-80);
  state.updatedAt = new Date().toISOString();
  fs.writeFileSync(MEMORY_FILE, JSON.stringify(state, null, 2), 'utf-8');
}

function parseIsoDurationSec(iso: string): number {
  const m = String(iso || '').match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!m) return 0;
  return (parseInt(m[1] || '0', 10) * 3600) + (parseInt(m[2] || '0', 10) * 60) + parseInt(m[3] || '0', 10);
}

async function fetchYouTubeToken(): Promise<string | null> {
  if (!CONFIG.YOUTUBE_CLIENT_ID || !CONFIG.YOUTUBE_CLIENT_SECRET || !CONFIG.YOUTUBE_REFRESH_TOKEN) {
    console.warn('[SelfLearning] Faltan credenciales OAuth de YouTube; no se puede actualizar la telemetría.');
    return null;
  }
  try {
    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: CONFIG.YOUTUBE_CLIENT_ID,
        client_secret: CONFIG.YOUTUBE_CLIENT_SECRET,
        refresh_token: CONFIG.YOUTUBE_REFRESH_TOKEN,
        grant_type: 'refresh_token',
      }),
      signal: AbortSignal.timeout(12_000),
    });
    if (!res.ok) {
      const error: any = await res.json().catch(() => ({}));
      console.warn(`[SelfLearning] OAuth refresh respondió HTTP ${res.status}: ${error?.error || 'error desconocido'}.`);
      return null;
    }
    const data: any = await res.json();
    return data?.access_token || null;
  } catch (err: any) {
    console.warn(`[SelfLearning] Falló OAuth refresh: ${err?.message || err}`);
    return null;
  }
}

interface AudienceMetrics {
  averageViewDurationSec: number;
  averageViewPercentage: number;
  impressions?: number;
  impressionClickThroughRate?: number;
}

async function fetchAudienceMetricsMap(token: string, videoIds: string[]): Promise<Map<string, AudienceMetrics>> {
  const out = new Map<string, AudienceMetrics>();
  if (videoIds.length === 0) return out;

  const endDate = new Date().toISOString().slice(0, 10);
  const startDate = new Date(Date.now() - 90 * 86_400_000).toISOString().slice(0, 10);
  const params = new URLSearchParams({
    ids: 'channel==MINE',
    startDate,
    endDate,
    dimensions: 'video',
    filters: `video==${videoIds.join(',')}`,
    maxResults: '100',
    metrics: 'averageViewDuration,averageViewPercentage',
  });

  try {
    const res = await fetch(`https://youtubeanalytics.googleapis.com/v2/reports?${params}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(12_000),
    });
    if (!res.ok) {
      const scopeHint = res.status === 403 ? ' Reautoriza YouTube con el permiso yt-analytics.readonly.' : '';
      console.warn(`[SelfLearning] Analytics de retención respondió HTTP ${res.status}.${scopeHint}`);
      return out;
    }

    const data: any = await res.json();
    const headers: string[] = (data?.columnHeaders || []).map((column: any) => String(column?.name || ''));
    const videoIndex = headers.indexOf('video');
    const durationIndex = headers.indexOf('averageViewDuration');
    const percentageIndex = headers.indexOf('averageViewPercentage');
    if (videoIndex < 0 || durationIndex < 0 || percentageIndex < 0) return out;

    for (const row of data?.rows || []) {
      const videoId = String(row[videoIndex] || '');
      if (!videoId) continue;
      out.set(videoId, {
        averageViewDurationSec: Number(row[durationIndex] || 0),
        averageViewPercentage: Number(row[percentageIndex] || 0),
      });
    }
  } catch (err: any) {
    console.warn(`[SelfLearning] No se pudieron leer métricas Analytics de retención: ${err?.message || err}`);
  }
  return out;
}

interface ThumbnailReachMetric {
  impressions: number;
  impressionClickThroughRate: number;
}

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;

  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (char === '"') {
        quoted = false;
      } else {
        field += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ',') {
      row.push(field);
      field = '';
    } else if (char === '\n') {
      row.push(field.replace(/\r$/, ''));
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += char;
    }
  }

  if (field || row.length > 0) {
    row.push(field.replace(/\r$/, ''));
    rows.push(row);
  }
  return rows;
}

async function fetchThumbnailReachMetricsMap(
  token: string,
  videoIds: string[]
): Promise<Map<string, ThumbnailReachMetric>> {
  const out = new Map<string, ThumbnailReachMetric>();
  if (videoIds.length === 0) return out;

  try {
    const headers = { Authorization: `Bearer ${token}` };
    const jobs: any[] = [];
    let pageToken = '';
    do {
      const params = new URLSearchParams({ pageSize: '100' });
      if (pageToken) params.set('pageToken', pageToken);
      const res = await fetch(`https://youtubereporting.googleapis.com/v1/jobs?${params}`, {
        headers,
        signal: AbortSignal.timeout(12_000),
      });
      if (!res.ok) {
        console.warn(`[SelfLearning] YouTube Reporting jobs respondió HTTP ${res.status}; revisa que la API esté habilitada en Google Cloud.`);
        return out;
      }
      const data: any = await res.json();
      jobs.push(...(data?.jobs || []));
      pageToken = String(data?.nextPageToken || '');
    } while (pageToken);

    let job = jobs.find((item: any) => item?.reportTypeId === 'channel_reach_basic_a1');
    if (!job) {
      const createRes = await fetch('https://youtubereporting.googleapis.com/v1/jobs', {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          reportTypeId: 'channel_reach_basic_a1',
          name: 'Thumbnail impressions and CTR',
        }),
        signal: AbortSignal.timeout(12_000),
      });
      if (!createRes.ok) {
        console.warn(`[SelfLearning] No se pudo crear el job de CTR de YouTube Reporting (HTTP ${createRes.status}).`);
        return out;
      }
      job = await createRes.json();
      console.log('[SelfLearning] Job de CTR creado; YouTube puede tardar hasta 24 horas en generar el primer reporte.');
    }
    if (!job?.id) return out;

    const startTimeAtOrAfter = new Date(Date.now() - 90 * 86_400_000).toISOString();
    const reports: any[] = [];
    pageToken = '';
    do {
      const params = new URLSearchParams({ pageSize: '100', startTimeAtOrAfter });
      if (pageToken) params.set('pageToken', pageToken);
      const res = await fetch(
        `https://youtubereporting.googleapis.com/v1/jobs/${encodeURIComponent(job.id)}/reports?${params}`,
        { headers, signal: AbortSignal.timeout(12_000) }
      );
      if (!res.ok) {
        console.warn(`[SelfLearning] YouTube Reporting reports respondió HTTP ${res.status}.`);
        return out;
      }
      const data: any = await res.json();
      reports.push(...(data?.reports || []));
      pageToken = String(data?.nextPageToken || '');
    } while (pageToken);

    const videoIdSet = new Set(videoIds);
    for (let offset = 0; offset < reports.length; offset += 5) {
      const batch = reports.slice(offset, offset + 5);
      const reportRows = await Promise.all(batch.map(async report => {
        try {
          const downloadUrl = new URL(String(report?.downloadUrl || ''));
          if (downloadUrl.protocol !== 'https:') return [];
          const res = await fetch(downloadUrl, {
            headers,
            signal: AbortSignal.timeout(20_000),
          });
          if (!res.ok) {
            console.warn(`[SelfLearning] Descarga de reporte CTR respondió HTTP ${res.status}.`);
            return [];
          }
          return parseCsv(await res.text());
        } catch (err: any) {
          console.warn(`[SelfLearning] No se pudo descargar un reporte CTR: ${err?.message || err}`);
          return [];
        }
      }));

      for (const rows of reportRows) {
        if (rows.length < 2) continue;
        const headersRow = rows[0].map(value => value.replace(/^\uFEFF/, '').trim());
        const videoIndex = headersRow.indexOf('video_id');
        const impressionsIndex = headersRow.indexOf('video_thumbnail_impressions');
        const ctrIndex = headersRow.indexOf('video_thumbnail_impressions_ctr');
        if (videoIndex < 0 || impressionsIndex < 0 || ctrIndex < 0) continue;

        for (const row of rows.slice(1)) {
          const videoId = String(row[videoIndex] || '').trim();
          const impressions = Number(row[impressionsIndex]);
          const rawCtr = Number(row[ctrIndex]);
          if (!videoIdSet.has(videoId) || !Number.isFinite(impressions) || impressions <= 0 || !Number.isFinite(rawCtr)) {
            continue;
          }
          const ctr = rawCtr > 1 ? rawCtr / 100 : rawCtr;
          if (ctr < 0 || ctr > 1) continue;
          const current = out.get(videoId) || { impressions: 0, impressionClickThroughRate: 0 };
          const totalImpressions = current.impressions + impressions;
          current.impressionClickThroughRate =
            (current.impressionClickThroughRate * current.impressions + ctr * impressions) / totalImpressions;
          current.impressions = totalImpressions;
          out.set(videoId, current);
        }
      }
    }
  } catch (err: any) {
    console.warn(`[SelfLearning] No se pudieron consultar métricas de CTR de YouTube Reporting: ${err?.message || err}`);
  }
  return out;
}

/**
 * $0 Closed-Loop Telemetry Sync:
 * Reads live YouTube views, engagement, retention and thumbnail CTR to guide future episodes.
 * and updates reward scores in `data/performance_memory.json` so every run learns from real audience behavior.
 */
export async function syncLiveChannelTelemetry(): Promise<PerformanceMemoryState> {
  const memory = loadPerformanceMemory();
  const token = await fetchYouTubeToken();
  if (!token) {
    console.warn('[SelfLearning] No se pudieron consultar métricas: falta o no es válido el OAuth de YouTube.');
    return memory;
  }

  try {
    const chRes = await fetch(
      'https://www.googleapis.com/youtube/v3/channels?part=statistics,contentDetails&mine=true',
      { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10_000) }
    );
    if (!chRes.ok) {
      console.warn(`[SelfLearning] YouTube channels API respondió HTTP ${chRes.status}.`);
      return memory;
    }
    const chData: any = await chRes.json();
    const ch = chData?.items?.[0];
    if (!ch) return memory;

    memory.channelSubscribers = Number(ch?.statistics?.subscriberCount || memory.channelSubscribers || 0);
    const uploadsId = ch?.contentDetails?.relatedPlaylists?.uploads;
    if (!uploadsId) return memory;

    const plRes = await fetch(
      `https://www.googleapis.com/youtube/v3/playlistItems?part=contentDetails&playlistId=${encodeURIComponent(uploadsId)}&maxResults=45`,
      { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10_000) }
    );
    if (!plRes.ok) {
      console.warn(`[SelfLearning] YouTube uploads API respondió HTTP ${plRes.status}.`);
      return memory;
    }
    const plData: any = await plRes.json();
    const videoIds: string[] = (plData?.items || [])
      .map((it: any) => String(it?.contentDetails?.videoId || ''))
      .filter(Boolean);

    if (videoIds.length === 0) return memory;

    const vRes = await fetch(
      `https://www.googleapis.com/youtube/v3/videos?part=snippet,statistics,contentDetails&id=${videoIds.join(',')}`,
      { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(12_000) }
    );
    if (!vRes.ok) {
      console.warn(`[SelfLearning] YouTube videos API respondió HTTP ${vRes.status}.`);
      return memory;
    }
    const [videoData, audienceMetrics, thumbnailReachMetrics] = await Promise.all([
      vRes.json(),
      fetchAudienceMetricsMap(token, videoIds),
      fetchThumbnailReachMetricsMap(token, videoIds),
    ]);
    const vData: any = videoData;
    const previousMetrics = new Map(memory.liveVideos.map(video => [video.videoId, video]));
    const now = Date.now();

    const liveVideos: LiveVideoMetric[] = [];
    for (const v of vData?.items || []) {
      const durSec = parseIsoDurationSec(v?.contentDetails?.duration || '');
      const title = String(v?.snippet?.title || '').trim();
      const isShort = durSec <= 95 || /#shorts/i.test(title);
      const views = parseInt(v?.statistics?.viewCount || '0', 10) || 0;
      const likes = parseInt(v?.statistics?.likeCount || '0', 10) || 0;
      const comments = parseInt(v?.statistics?.commentCount || '0', 10) || 0;
      const publishedAt = String(v?.snippet?.publishedAt || '');
      const ageHours = Math.max(1, (now - new Date(publishedAt).getTime()) / 3_600_000);
      const likeRate = views > 0 ? likes / views : 0;
      const commentRate = views > 0 ? comments / views : 0;
      const audience = audienceMetrics.get(String(v.id));
      const reach = thumbnailReachMetrics.get(String(v.id));
      const previous = previousMetrics.get(String(v.id));
      const impressions = reach?.impressions ?? previous?.impressions;
      const impressionClickThroughRate =
        reach?.impressionClickThroughRate ?? previous?.impressionClickThroughRate;
      const hasMatureRetention = typeof audience?.averageViewPercentage === 'number' && views >= 50;
      const hasMatureCtr =
        typeof impressionClickThroughRate === 'number' && (impressions || 0) >= 100;

      // Engagement-weighted velocity score (rewards both breakout reach and high viewer satisfaction)
      const engagementBoost = 1 + Math.min(2.8, likeRate * 36 + commentRate * 85);
      const retentionTarget = isShort ? 100 : 75;
      const retentionBoost = hasMatureRetention
        ? Math.max(0.45, Math.min(1.6, (audience?.averageViewPercentage || 0) / retentionTarget))
        : 1;
      const ctrBoost = hasMatureCtr
        ? Math.max(0.65, Math.min(1.35, (impressionClickThroughRate || 0) / 0.06))
        : 1;
      const freshnessBoost = ageHours >= 2 && ageHours <= 20 ? 1.3 : 1.0;
      const compositeScore = Number((views * engagementBoost * retentionBoost * ctrBoost * freshnessBoost).toFixed(1));

      liveVideos.push({
        videoId: String(v.id),
        title,
        publishedAt,
        durationSec: durSec,
        isShort,
        views,
        likes,
        comments,
        likeRate: Number(likeRate.toFixed(4)),
        averageViewDurationSec: audience?.averageViewDurationSec,
        averageViewPercentage: audience?.averageViewPercentage,
        impressions,
        impressionClickThroughRate,
        compositeScore,
      });
    }

    memory.liveVideos = liveVideos;

    // Backfill reward scores onto tracked episodes
    const byId = new Map(liveVideos.map(v => [v.videoId, v]));
    for (const ep of memory.episodes) {
      const docu = ep.documentaryVideoId ? byId.get(ep.documentaryVideoId) : undefined;
      const sh = ep.shortVideoId ? byId.get(ep.shortVideoId) : undefined;
      if (docu) {
        ep.docuViews = docu.views;
        ep.docuLikes = docu.likes;
        ep.docuRetentionPct = docu.averageViewPercentage;
        ep.docuCtr = docu.impressionClickThroughRate;
      }
      if (sh) {
        ep.shortViews = sh.views;
        ep.shortLikes = sh.likes;
        ep.shortRetentionPct = sh.averageViewPercentage;
        ep.shortCtr = sh.impressionClickThroughRate;
      }
      if (docu || sh) {
        // Long-form views are weighted 8x vs Short views so the bandit optimizes BOTH 16:9 clicks & Short loops
        ep.rewardScore = Number(((docu?.compositeScore || 0) * 8 + (sh?.compositeScore || 0)).toFixed(1));
      }
    }

    savePerformanceMemory(memory);
    console.log(
      `[SelfLearning] 🧠 Telemetría sincronizada (${liveVideos.length} videos en vivo · ${memory.channelSubscribers} subs).`
    );
    for (const video of liveVideos) {
      const title = video.title.replace(/\s+/g, ' ').slice(0, 100) || '(sin título)';
      const retentionTarget = video.isShort ? 100 : 75;
      const retention = typeof video.averageViewPercentage === 'number'
        ? `${video.averageViewPercentage.toFixed(1)}% / ${retentionTarget}% (${video.averageViewPercentage >= retentionTarget ? 'meta cumplida' : 'meta pendiente'}${video.views < 50 ? ', muestra pequeña' : ''})`
        : video.views < 50
          ? `pendiente de muestra (${video.views}/50 vistas)`
          : 'sin datos de Analytics';
      const ctr = typeof video.impressionClickThroughRate === 'number'
        ? `${(video.impressionClickThroughRate * 100).toFixed(1)}% (${video.impressions || 0} impresiones${(video.impressions || 0) < 100 ? ', muestra pequeña' : ''})`
        : 'sin datos de Reporting API';
      console.log(
        `[SelfLearning] 📊 ${title} [${video.videoId}] · ${video.views} vistas · retención ${retention} · CTR ${ctr}.`
      );
    }
  } catch (err: any) {
    console.warn(`[SelfLearning] ⚠️ No se pudo sincronizar telemetría en vivo: ${err?.message || err}`);
  }

  return memory;
}

/**
 * Multi-Armed Bandit + Strict Anti-Factory Rotation Selector:
 * - Never repeats any of the `cooldownRecent` items used in the immediately preceding episodes.
 * - Combines empirical average reward + UCB1 exploration bonus so untested styles get explored
 *   and proven high-retention styles get favored over time.
 */
function pickAdaptiveVariant<T extends string>(
  allVariants: T[],
  recentUsed: T[],
  episodes: EpisodeLedgerEntry[],
  extractor: (ep: EpisodeLedgerEntry) => T | undefined,
  cooldownCount: number
): T {
  const forbidden = new Set(recentUsed.slice(-cooldownCount));
  const eligible = allVariants.filter(v => !forbidden.has(v));
  const pool = eligible.length > 0 ? eligible : allVariants;

  const scoredEps = episodes.filter(e => typeof e.rewardScore === 'number' && (e.rewardScore || 0) > 0);
  if (scoredEps.length < 3) {
    // Deterministic least-recently-used rotation during cold start
    for (const candidate of pool) {
      if (!recentUsed.includes(candidate)) return candidate;
    }
    return pool[episodes.length % pool.length];
  }

  const globalMean =
    scoredEps.reduce((acc, e) => acc + (e.rewardScore || 0), 0) / Math.max(1, scoredEps.length) || 1;
  const totalN = scoredEps.length;

  let best = pool[0];
  let bestUcb = -Infinity;

  for (const candidate of pool) {
    const matches = scoredEps.filter(e => extractor(e) === candidate);
    if (matches.length === 0) {
      // High exploration bonus for untried creative variants
      const ucb = 1.65;
      if (ucb > bestUcb) {
        bestUcb = ucb;
        best = candidate;
      }
      continue;
    }
    const avgNorm =
      matches.reduce((acc, e) => acc + (e.rewardScore || 0), 0) / matches.length / globalMean;
    const exploration = 0.42 * Math.sqrt(Math.log(totalN + 1) / matches.length);
    const ucb = avgNorm + exploration;
    if (ucb > bestUcb) {
      bestUcb = ucb;
      best = candidate;
    }
  }

  return best;
}

/**
 * Learns the optimal Short word count target from live duration performance on YouTube.
 */
function computeOptimalShortWordBounds(liveVideos: LiveVideoMetric[]): { minWords: number; maxWords: number } {
  const matureShorts = liveVideos.filter(
    v => v.isShort && v.durationSec >= 16 && v.durationSec <= 85 && v.views >= 50
  );
  if (matureShorts.length < 4) {
    return { minWords: 50, maxWords: 62 }; // ~18-22s high-loop sweet spot (>=100% retention)
  }

  const buckets = [
    { minSec: 16, maxSec: 25, minWords: 50, maxWords: 62, scores: [] as number[] },
    { minSec: 26, maxSec: 34, minWords: 62, maxWords: 72, scores: [] as number[] },
    { minSec: 35, maxSec: 90, minWords: 74, maxWords: 88, scores: [] as number[] },
  ];

  for (const s of matureShorts) {
    const b = buckets.find(bk => s.durationSec >= bk.minSec && s.durationSec <= bk.maxSec);
    if (b) b.scores.push(s.compositeScore);
  }

  // Prefer crisp 18-23s loop unless a longer bucket beats it by >20%
  let bestBucket = buckets[0];
  let bestAvg = buckets[0].scores.length
    ? (buckets[0].scores.reduce((a, c) => a + c, 0) / buckets[0].scores.length) * 1.15
    : 1200;

  for (const b of buckets.slice(1)) {
    if (b.scores.length >= 2) {
      const avg = b.scores.reduce((a, c) => a + c, 0) / b.scores.length;
      if (avg > bestAvg * 1.2) {
        bestAvg = avg;
        bestBucket = b;
      }
    }
  }

  return { minWords: bestBucket.minWords, maxWords: bestBucket.maxWords };
}

/**
 * Generates the Self-Learning + Anti-Factory Creative DNA Plan for the next episode.
 */
export function buildSelfLearningCreativePlan(
  memory: PerformanceMemoryState,
  lastHistoryCategory?: TopicCategory
): CreativeDnaPlan {
  const eps = memory.episodes;

  const recentCats = [
    ...eps.map(e => e.category),
    ...(lastHistoryCategory ? [lastHistoryCategory] : []),
  ];
  const recommendedCategory = pickAdaptiveVariant(
    CATEGORIES,
    recentCats,
    eps,
    e => e.category,
    1
  );

  const narrativeArchetype = pickAdaptiveVariant(
    Object.keys(NARRATIVE_ARCHETYPES) as NarrativeArchetype[],
    eps.map(e => e.narrativeArchetype),
    eps,
    e => e.narrativeArchetype,
    2
  );

  const thumbnailArchetype = pickAdaptiveVariant(
    THUMBNAIL_ARCHETYPES,
    eps.map(e => e.thumbnailArchetype),
    eps,
    e => e.thumbnailArchetype,
    2
  );

  const accentPalette = pickAdaptiveVariant(
    ACCENT_PALETTES,
    eps.map(e => e.accentPalette),
    eps,
    e => e.accentPalette,
    2
  );

  const narratorVoice = pickAdaptiveVariant(
    NARRATOR_VOICES,
    eps.map(e => e.narratorVoice as 'Fenrir' | 'Charon' | 'Orus'),
    eps,
    e => e.narratorVoice as 'Fenrir' | 'Charon' | 'Orus',
    1
  );

  const musicVariant = pickAdaptiveVariant(
    MUSIC_VARIANTS,
    eps.map(e => e.musicVariant),
    eps,
    e => e.musicVariant,
    2
  );

  const shortCaptionTheme = pickAdaptiveVariant(
    SHORT_THEMES,
    eps.map(e => e.shortCaptionTheme),
    eps,
    e => e.shortCaptionTheme,
    1
  );

  const { minWords, maxWords } = computeOptimalShortWordBounds(memory.liveVideos);

  // Extract real winning vs stalling titles from live YouTube telemetry
  const now = Date.now();
  const matureVideos = memory.liveVideos.filter(
    v => now - new Date(v.publishedAt).getTime() > 3.5 * 3_600_000
  );
  const matureShorts = [...matureVideos.filter(v => v.isShort)].sort(
    (a, b) => b.compositeScore - a.compositeScore
  );
  const matureLongs = [...matureVideos.filter(v => !v.isShort)].sort(
    (a, b) => b.compositeScore - a.compositeScore
  );

  const topShorts = matureShorts.slice(0, 3);
  const weakShorts = matureShorts.slice(-2).filter(v => v.views < 600);
  const topLongs = matureLongs.slice(0, 3).filter(v => v.views > 15);
  const weakLongs = matureLongs.slice(-2).filter(v => v.views <= 15);

  const lines: string[] = [];
  if (topShorts.length > 0 || topLongs.length > 0) {
    lines.push('DATOS REALES APRENDIDOS DE NUESTRO CANAL DE YOUTUBE (OPTIMIZACIÓN AUTOMÁTICA):');
    if (topShorts.length > 0) {
      lines.push(
        `- Shorts con MAYOR retención y alcance real: ${topShorts
          .map(s => {
            const retention = typeof s.averageViewPercentage === 'number'
              ? `, ${s.averageViewPercentage.toFixed(1)}% retención`
              : '';
            return `"${s.title.replace(/\s*#shorts/i, '')}" (${s.views} vistas, ${(s.likeRate * 100).toFixed(1)}% likes, ${s.durationSec}s${retention})`;
          })
          .join(' | ')}.`
      );
    }
    if (topLongs.length > 0) {
      lines.push(
        `- Documentales 16:9 con MÁS clics reales: ${topLongs
          .map(l => {
            const retention = typeof l.averageViewPercentage === 'number'
              ? `, ${l.averageViewPercentage.toFixed(1)}% retención`
              : '';
            const ctr = typeof l.impressionClickThroughRate === 'number'
              ? `, ${(l.impressionClickThroughRate * 100).toFixed(1)}% CTR`
              : '';
            return `"${l.title}" (${l.views} vistas${retention}${ctr})`;
          })
          .join(' | ')}.`
      );
    }
    if (weakShorts.length > 0 || weakLongs.length > 0) {
      const weakSample = [...weakLongs, ...weakShorts]
        .slice(0, 3)
        .map(w => `"${w.title.replace(/\s*#shorts/i, '')}" (${w.views} vistas)`)
        .join(' | ');
      lines.push(
        `- Títulos que FRENARON el alcance en público frío (EVITAR su tono académico/lento o falta de urgencia humana): ${weakSample}.`
      );
    }
    const lowCtrLongs = matureLongs
      .filter(l => typeof l.impressionClickThroughRate === 'number' && (l.impressions || 0) >= 300 && (l.impressionClickThroughRate || 0) < 0.02)
      .slice(0, 3);
    if (lowCtrLongs.length > 0) {
      lines.push(
        `- Títulos 16:9 con CTR BAJO (<2% en impresiones reales — PROHIBIDO repetir ese estilo con spoiler o vago): ${lowCtrLongs
          .map(l => `"${l.title}" (${((l.impressionClickThroughRate || 0) * 100).toFixed(1)}% CTR en ${l.impressions} imp)`)
          .join(' | ')}.`
      );
    }
    lines.push(
      '- LECCIÓN ACTIVA: Todo título y primer segundo DEBE conectar con una emoción o peligro humano universal comprensible al instante por cualquier persona, con cifras concretas y <= 58 caracteres en el título 16:9 para no truncarse en celular.'
    );
    lines.push(
      '- OBJETIVOS DE CALIDAD (metas, no garantías): optimizar documentales hacia ≥75% de retención media y Shorts hacia ≥100% (repeticiones pueden elevar el promedio); usar el CTR real con muestras suficientes para ajustar tema, título y miniatura, sin sacrificar claridad ni exactitud.'
    );
  }

  const forbiddenStatBadges = Array.from(
    new Set([
      ...memory.recentStatBadges.slice(-10),
      ...eps.slice(-8).map(e => e.thumbnailStatBadge || '').filter(Boolean),
    ])
  );

  const forbiddenOpeningPhrases = eps
    .slice(-6)
    .map(e => e.youtubeTitle.split(/\s+/).slice(0, 3).join(' '))
    .filter(Boolean);

  console.log(
    `[SelfLearning] 🎲 ADN Creativo Anti-Fábrica -> Formato=${narrativeArchetype} | Miniatura=${thumbnailArchetype} (${accentPalette}) | Voz=${narratorVoice} | Música=${musicVariant} | Short=${minWords}-${maxWords} palabras`
  );

  return {
    recommendedCategory,
    narrativeArchetype,
    narrativeInstructionEs: NARRATIVE_ARCHETYPES[narrativeArchetype],
    thumbnailArchetype,
    accentPalette,
    narratorVoice,
    musicVariant,
    shortCaptionTheme,
    targetShortMinWords: minWords,
    targetShortMaxWords: maxWords,
    forbiddenStatBadges,
    forbiddenOpeningPhrases,
    learningBriefEs: lines.join('\n'),
  };
}

export function recordCompletedEpisodeInMemory(params: {
  memory: PerformanceMemoryState;
  entry: EpisodeLedgerEntry;
  usedStockVideoIds: string[];
}): void {
  const { memory, entry, usedStockVideoIds } = params;
  const idx = memory.episodes.findIndex(e => e.slug === entry.slug);
  if (idx >= 0) {
    memory.episodes[idx] = { ...memory.episodes[idx], ...entry };
  } else {
    memory.episodes.push(entry);
  }
  if (entry.thumbnailStatBadge) {
    memory.recentStatBadges.push(entry.thumbnailStatBadge.toUpperCase().trim());
  }
  memory.recentStockVideoIds.push(...usedStockVideoIds);
  savePerformanceMemory(memory);
}
