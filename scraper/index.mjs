// film-download/scraper/index.mjs
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const DEFAULT_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0';
const REMOTE_CONFIG_URL =
  'https://raw.githubusercontent.com/nhemchan98/FilmDownload/main/sources.json';
const CONFIG_CACHE_PATH = path.join(os.tmpdir(), 'film-download-sources-cache.json');
const CONFIG_CACHE_TTL_MS = 30 * 60 * 1000;

let TMDB_API_BASE = 'https://db.wecollege.net/3';
let EMBED_BASE = 'https://www.vidy.st';
let IMAGE_PROXY = 'https://wsrv.nl/?url=https://image.tmdb.org/t/p/';
let DEFAULT_REFERER = `${EMBED_BASE}/`;

function sanitizeConfig(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const out = {};
  if (typeof raw.tmdbApiBase === 'string' && raw.tmdbApiBase.startsWith('https://')) {
    out.tmdbApiBase = raw.tmdbApiBase.replace(/\/+$/, '');
  }
  if (typeof raw.embedBase === 'string' && raw.embedBase.startsWith('https://')) {
    out.embedBase = raw.embedBase.replace(/\/+$/, '');
  }
  if (typeof raw.imageProxy === 'string' && raw.imageProxy.startsWith('https://')) {
    out.imageProxy = raw.imageProxy;
  }
  return Object.keys(out).length > 0 ? out : null;
}

function applyConfigValues(cfg) {
  if (!cfg) return;
  if (cfg.tmdbApiBase) TMDB_API_BASE = cfg.tmdbApiBase;
  if (cfg.embedBase) {
    EMBED_BASE = cfg.embedBase;
    DEFAULT_REFERER = `${EMBED_BASE}/`;
  }
  if (cfg.imageProxy) IMAGE_PROXY = cfg.imageProxy;
}

async function applyRemoteConfig() {
  // 1. Fresh cache hit (no network wait)
  try {
    if (fs.existsSync(CONFIG_CACHE_PATH)) {
      const cached = JSON.parse(fs.readFileSync(CONFIG_CACHE_PATH, 'utf8'));
      const valid = sanitizeConfig(cached?.config);
      if (valid) {
        applyConfigValues(valid);
        if (Date.now() - Number(cached?.ts || 0) < CONFIG_CACHE_TTL_MS) {
          return;
        }
      }
    }
  } catch {
    // ignore corrupt cache
  }

  // 2. Refresh from remote sources.json with short timeout
  try {
    const r = await fetch(REMOTE_CONFIG_URL, {
      headers: { 'User-Agent': DEFAULT_UA },
      signal: AbortSignal.timeout(2500),
    });
    if (r.ok) {
      const valid = sanitizeConfig(await r.json());
      if (valid) {
        applyConfigValues(valid);
        try {
          fs.writeFileSync(
            CONFIG_CACHE_PATH,
            JSON.stringify({ ts: Date.now(), config: valid }),
            'utf8'
          );
        } catch {}
        return;
      }
    }
  } catch {
    // offline or not yet pushed — fall back silently
  }

  // 3. Local bundled sources.json fallback
  try {
    const localPath = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'sources.json');
    if (fs.existsSync(localPath)) {
      applyConfigValues(sanitizeConfig(JSON.parse(fs.readFileSync(localPath, 'utf8'))));
    }
  } catch {
    // keep built-in defaults
  }
}

const MOVIE_GENRE_IDS = {
  action: 28,
  adventure: 12,
  animation: 16,
  comedy: 35,
  crime: 80,
  documentary: 99,
  drama: 18,
  family: 10751,
  fantasy: 14,
  history: 36,
  horror: 27,
  music: 10402,
  mystery: 9648,
  romance: 10749,
  'science-fiction': 878,
  'sci-fi': 878,
  thriller: 53,
  war: 10752,
  western: 37,
};

const TV_GENRE_IDS = {
  action: 10759,
  adventure: 10759,
  animation: 16,
  comedy: 35,
  crime: 80,
  documentary: 99,
  drama: 18,
  family: 10751,
  kids: 10762,
  mystery: 9648,
  news: 10763,
  reality: 10764,
  'science-fiction': 10765,
  'sci-fi': 10765,
  fantasy: 10765,
  soap: 10766,
  talk: 10767,
  war: 10768,
  western: 37,
};

function stripAnsi(str) {
  return String(str || '').replace(/\x1b\[[0-9;]*m/g, '').trim();
}

async function fetchJson(url) {
  const r = await fetch(url, {
    headers: { 'User-Agent': DEFAULT_UA },
    signal: AbortSignal.timeout(15000),
  });
  if (!r.ok) {
    throw new Error(`API request failed (HTTP ${r.status})`);
  }
  return r.json();
}

function imageUrl(filePath, size = 'w342', quality = 65) {
  if (!filePath) return '';
  return `${IMAGE_PROXY}${size}${filePath}&output=webp&q=${quality}`;
}

async function fetchTitleLogo(type, id) {
  try {
    const r = await fetch(
      `${TMDB_API_BASE}/${type}/${id}/images?include_image_language=en,null`,
      { headers: { 'User-Agent': DEFAULT_UA }, signal: AbortSignal.timeout(3000) }
    );
    if (!r.ok) return '';
    const data = await r.json();
    const logos = Array.isArray(data?.logos) ? data.logos : [];
    if (logos.length === 0) return '';
    const pick = (arr) =>
      arr
        .filter((l) => l && typeof l.file_path === 'string' && !l.file_path.endsWith('.svg'))
        .sort((a, b) => (Number(b.vote_average) || 0) - (Number(a.vote_average) || 0))[0];
    const best =
      pick(logos.filter((l) => l.iso_639_1 === 'en')) ||
      pick(logos.filter((l) => !l.iso_639_1)) ||
      pick(logos);
    return best ? imageUrl(best.file_path, 'w500', 85) : '';
  } catch {
    return '';
  }
}

function mapTmdbCard(item, forcedType) {
  const type = forcedType || item.media_type;
  const title = item.title || item.name || 'Untitled';
  const date = item.release_date || item.first_air_date || '';
  return {
    id: `${type}-${item.id}`,
    title,
    year: date ? date.slice(0, 4) : '',
    rating: item.vote_average ? Number(item.vote_average).toFixed(1) : '',
    poster: imageUrl(item.poster_path, 'w342', 60),
    backdrop: imageUrl(item.backdrop_path, 'w1280', 75),
    overview: item.overview || '',
    mediaType: type,
    url: `${EMBED_BASE}/${type}/${item.id}`,
  };
}

async function cmdHome() {
  const today = new Date().toISOString().slice(0, 10);
  const [trendingData, docsData, docSeriesData, moviesData, seriesData, animeData] = await Promise.all([
    fetchJson(`${TMDB_API_BASE}/trending/all/week?language=en`),
    fetchJson(
      `${TMDB_API_BASE}/discover/movie?language=en&sort_by=popularity.desc&with_genres=99&vote_count.gte=10&release_date.lte=${today}&page=1`
    ),
    fetchJson(
      `${TMDB_API_BASE}/discover/tv?language=en&sort_by=popularity.desc&with_genres=99&vote_count.gte=10&first_air_date.lte=${today}&page=1`
    ),
    fetchJson(
      `${TMDB_API_BASE}/discover/movie?language=en&sort_by=popularity.desc&vote_count.gte=50&release_date.lte=${today}&page=1`
    ),
    fetchJson(
      `${TMDB_API_BASE}/discover/tv?language=en&sort_by=popularity.desc&vote_count.gte=30&first_air_date.lte=${today}&page=1`
    ),
    fetchJson(
      `${TMDB_API_BASE}/discover/tv?language=en&sort_by=popularity.desc&with_genres=16&with_original_language=ja&vote_count.gte=20&first_air_date.lte=${today}&page=1`
    ),
  ]);

  const toCards = (data, forcedType) =>
    (data.results || [])
      .filter((item) => {
        const t = forcedType || item.media_type;
        return (t === 'movie' || t === 'tv') && item.poster_path && item.id;
      })
      .map((item) => mapTmdbCard(item, forcedType));

  const trending = toCards(trendingData);
  const baseFeatured = trending
    .filter((m) => m.backdrop && m.overview)
    .slice(0, 6);
  const chosenFeatured = baseFeatured.length > 0 ? baseFeatured : trending.slice(0, 6);
  const featured = await Promise.all(
    chosenFeatured.map(async (item) => {
      const numericId = item.id.split('-')[1];
      const logo = numericId ? await fetchTitleLogo(item.mediaType, numericId) : '';
      return logo ? { ...item, logo } : item;
    })
  );

  console.log(
    JSON.stringify({
      ok: true,
      featured,
      rows: [
        {
          id: 'trending',
          title: 'Trending This Week',
          moreUrl: '',
          items: trending.slice(0, 18),
        },
        {
          id: 'documentary',
          title: 'Documentaries',
          moreUrl: `${EMBED_BASE}/browse/movie?genres=documentary`,
          items: toCards(docsData, 'movie').slice(0, 18),
        },
        {
          id: 'popular-movies',
          title: 'Popular Movies',
          moreUrl: `${EMBED_BASE}/browse/movie`,
          items: toCards(moviesData, 'movie').slice(0, 18),
        },
        {
          id: 'popular-series',
          title: 'Popular Series',
          moreUrl: `${EMBED_BASE}/browse/tv`,
          items: toCards(seriesData, 'tv').slice(0, 18),
        },
        {
          id: 'anime',
          title: 'Anime',
          moreUrl: `${EMBED_BASE}/browse/tv?genres=animation&lang=ja`,
          items: toCards(animeData, 'tv').slice(0, 18),
        },
        {
          id: 'doc-series',
          title: 'Documentary Series',
          moreUrl: `${EMBED_BASE}/browse/tv?genres=documentary`,
          items: toCards(docSeriesData, 'tv').slice(0, 18),
        },
      ].filter((row) => row.items.length > 0),
    })
  );
}

async function cmdRecommend(mediaType, tmdbId) {
  const type = mediaType === 'tv' ? 'tv' : 'movie';
  const id = String(tmdbId || '').replace(/[^\d]/g, '');
  if (!id) throw new Error('Missing TMDB ID');
  const data = await fetchJson(
    `${TMDB_API_BASE}/${type}/${id}/recommendations?language=en&page=1`
  );
  const movies = (data.results || [])
    .filter((item) => item.poster_path && item.id)
    .slice(0, 18)
    .map((item) => mapTmdbCard(item, item.media_type || type));
  console.log(JSON.stringify({ ok: true, movies }));
}

async function cmdDetails(mediaUrl) {
  const ref = parseMediaRef(mediaUrl);
  if (!ref) {
    throw new Error('Invalid movie or TV URL');
  }
  const { mediaType, tmdbId } = ref;
  const d = await fetchJson(
    `${TMDB_API_BASE}/${mediaType}/${tmdbId}?language=en&append_to_response=credits,videos`
  );
  const title = d.title || d.name || 'Untitled';
  const date = d.release_date || d.first_air_date || '';
  const ratingNum = d.vote_average ? Number(d.vote_average) : 0;
  const cast = (d.credits?.cast || [])
    .slice(0, 18)
    .map((c) => ({
      id: c.id,
      name: c.name || '',
      character: c.character || '',
      profile: imageUrl(c.profile_path, 'w185', 65),
    }));
  const allVideos = (d.videos?.results || []).filter(
    (v) => v.site === 'YouTube' && v.key
  );
  const sortedVideos = [...allVideos].sort((a, b) => {
    const score = (v) =>
      v.type === 'Trailer' ? 0 : v.type === 'Teaser' ? 1 : v.type === 'Clip' ? 2 : 3;
    return score(a) - score(b);
  });
  const videos = sortedVideos.slice(0, 6).map((v) => ({
    key: v.key,
    name: v.name || 'Trailer',
    type: v.type || 'Video',
    official: Boolean(v.official),
  }));

  console.log(
    JSON.stringify({
      ok: true,
      id: `${mediaType}-${d.id || tmdbId}`,
      tmdbId: Number(d.id || tmdbId),
      mediaType,
      title,
      overview: d.overview || '',
      year: date ? date.slice(0, 4) : '',
      rating: ratingNum > 0 ? ratingNum.toFixed(1) : '',
      matchPercent: ratingNum > 0 ? Math.min(99, Math.round(ratingNum * 10)) : 0,
      runtime: d.runtime || (Array.isArray(d.episode_run_time) ? d.episode_run_time[0] : 0) || 0,
      seasonsCount: d.number_of_seasons || 0,
      episodesCount: d.number_of_episodes || 0,
      status: d.status || '',
      homepage:
        typeof d.homepage === 'string' && /^https?:\/\//i.test(d.homepage.trim())
          ? d.homepage.trim()
          : '',
      genres: (d.genres || []).map((g) => g.name).filter(Boolean),
      poster: imageUrl(d.poster_path, 'w342', 75),
      backdrop: imageUrl(d.backdrop_path, 'w1280', 80),
      url: `${EMBED_BASE}/${mediaType}/${tmdbId}`,
      cast,
      videos,
    })
  );
}

function parseMediaRef(rawUrl) {
  const parsed = new URL(rawUrl);
  const pathMatch = parsed.pathname.match(/\/(movie|tv)\/(\d+)(?:\/(\d+)\/(\d+))?/i);
  if (!pathMatch) return null;
  const mediaType = pathMatch[1].toLowerCase();
  const tmdbId = pathMatch[2];
  const season = parsed.searchParams.get('season') || pathMatch[3] || '1';
  const episode = parsed.searchParams.get('episode') || pathMatch[4] || '1';
  return { mediaType, tmdbId, season: Number(season) || 1, episode: Number(episode) || 1 };
}

async function launchBrowser() {
  const candidates = [{ channel: 'msedge' }, { channel: 'chrome' }, {}];
  let lastErr = null;
  for (const opt of candidates) {
    try {
      return await chromium.launch({ ...opt, headless: true });
    } catch (err) {
      lastErr = err;
    }
  }
  throw new Error(
    `Could not launch Microsoft Edge or Google Chrome (${stripAnsi(lastErr?.message || lastErr)}). Please install Edge or Chrome to extract/download streams.`
  );
}

async function cmdBrowse(targetUrl) {
  if (targetUrl.startsWith('search:')) {
    const query = targetUrl.slice('search:'.length).trim();
    const apiUrl = `${TMDB_API_BASE}/search/multi?language=en&page=1&query=${encodeURIComponent(query)}`;
    const data = await fetchJson(apiUrl);
    const movies = (data.results || [])
      .filter((item) => (item.media_type === 'movie' || item.media_type === 'tv') && item.poster_path)
      .map((item) => mapTmdbCard(item));
    console.log(JSON.stringify({ ok: true, movies }));
    return;
  }

  let mediaType = 'movie';
  let genreSlug = '';
  let langCode = '';
  let listName = '';
  let page = 1;
  try {
    const parsed = new URL(targetUrl);
    const m = parsed.pathname.match(/\/browse\/(movie|tv)/i);
    if (m) mediaType = m[1].toLowerCase();
    genreSlug = (parsed.searchParams.get('genres') || parsed.searchParams.get('genre') || '').toLowerCase();
    langCode = (parsed.searchParams.get('lang') || '').toLowerCase().replace(/[^a-z-]/g, '');
    listName = (parsed.searchParams.get('list') || '').toLowerCase();
    const p = Number(parsed.searchParams.get('page') || '1');
    if (Number.isFinite(p) && p >= 1) page = Math.floor(p);
  } catch {
    throw new Error(`Invalid browse URL: ${targetUrl}`);
  }

  let apiUrl = '';
  if (listName === 'upcoming' && !genreSlug && !langCode) {
    apiUrl =
      mediaType === 'tv'
        ? `${TMDB_API_BASE}/tv/on_the_air?language=en&page=${page}`
        : `${TMDB_API_BASE}/movie/upcoming?language=en&page=${page}`;
  } else if (listName === 'top_rated' && !genreSlug && !langCode) {
    apiUrl = `${TMDB_API_BASE}/${mediaType}/top_rated?language=en&page=${page}`;
  } else if (listName === 'now_playing' && !genreSlug && !langCode) {
    apiUrl =
      mediaType === 'tv'
        ? `${TMDB_API_BASE}/tv/airing_today?language=en&page=${page}`
        : `${TMDB_API_BASE}/movie/now_playing?language=en&page=${page}`;
  } else {
    const today = new Date().toISOString().slice(0, 10);
    const genreMap = mediaType === 'tv' ? TV_GENRE_IDS : MOVIE_GENRE_IDS;
    const genreId = /^\d+$/.test(genreSlug) ? genreSlug : genreMap[genreSlug];
    const minVotes =
      listName === 'top_rated'
        ? langCode === 'km'
          ? 5
          : mediaType === 'tv'
          ? 120
          : 250
        : langCode === 'km'
        ? 2
        : langCode === 'th' || langCode === 'zh'
        ? 5
        : genreSlug === 'documentary' || genreId === 99 || genreId === '99'
        ? 10
        : mediaType === 'tv'
        ? 20
        : 30;
    const params = new URLSearchParams({
      language: 'en',
      sort_by: listName === 'top_rated' ? 'vote_average.desc' : 'popularity.desc',
      'vote_count.gte': String(minVotes),
      page: String(page),
    });
    if (listName !== 'upcoming') {
      params.set(mediaType === 'tv' ? 'first_air_date.lte' : 'release_date.lte', today);
    } else {
      params.set(mediaType === 'tv' ? 'first_air_date.gte' : 'release_date.gte', today);
    }
    if (genreId) params.set('with_genres', String(genreId));
    if (langCode) params.set('with_original_language', langCode);

    apiUrl = `${TMDB_API_BASE}/discover/${mediaType}?${params.toString()}`;
  }

  const data = await fetchJson(apiUrl);
  const movies = (data.results || [])
    .filter((item) => item.poster_path && item.id)
    .map((item) => mapTmdbCard(item, mediaType));
  console.log(JSON.stringify({ ok: true, movies }));
}

async function cmdEpisodes(tvUrl, seasonNum) {
  const ref = parseMediaRef(tvUrl);
  if (!ref || ref.mediaType !== 'tv') {
    throw new Error('Invalid TV series URL');
  }
  const season = Number(seasonNum) > 0 ? Math.floor(Number(seasonNum)) : 1;
  const [showData, seasonData] = await Promise.all([
    fetchJson(`${TMDB_API_BASE}/tv/${ref.tmdbId}?language=en`).catch(() => ({})),
    fetchJson(`${TMDB_API_BASE}/tv/${ref.tmdbId}/season/${season}?language=en`),
  ]);

  const episodes = (seasonData.episodes || []).map((ep) => ({
    episode: Number(ep.episode_number),
    title: ep.name || `Episode ${ep.episode_number}`,
    duration: ep.runtime ? `${ep.runtime}m` : '',
  }));

  console.log(
    JSON.stringify({
      ok: true,
      title: showData.name || seasonData.name || '',
      currentSeason: season,
      episodes,
    })
  );
}

async function cmdExtract(movieUrl) {
  const mediaRef = parseMediaRef(movieUrl);
  if (!mediaRef) {
    throw new Error('Invalid movie or TV URL');
  }
  const { mediaType, tmdbId, season, episode } = mediaRef;
  const vidyUrl =
    mediaType === 'tv'
      ? `${EMBED_BASE}/tv/${tmdbId}/${season}/${episode}?autoplay=true`
      : `${EMBED_BASE}/movie/${tmdbId}?autoplay=true`;

  const meta = { title: '', poster: '' };
  const metaPromise = fetchJson(`${TMDB_API_BASE}/${mediaType}/${tmdbId}?language=en`)
    .then((info) => {
      meta.title = info.title || info.name || '';
      if (info.poster_path) {
        meta.poster = imageUrl(info.poster_path, 'w342', 50);
      }
    })
    .catch(() => {
      // metadata lookup is best-effort
    });

  const browser = await launchBrowser();
  let closing = false;
  let upstream500 = false;
  let sourceAttempts = 0;
  let lastSourceTs = 0;
  let context = null;
  let page = null;
  try {
    context = await browser.newContext();
    page = await context.newPage();

    const capturedStreams = [];
    const capturedSubtitles = [];

    const inspectRequest = (req) => {
      if (closing) return;
      const u = req.url();
      const headers = req.headers();
      if ((u.includes('.vtt') || u.includes('.srt')) && !u.includes('thumbs.vtt') && !u.includes('.m3u8')) {
        if (!capturedSubtitles.some((s) => s.url === u)) {
          capturedSubtitles.push({
            url: u,
            referer: headers['referer'] || DEFAULT_REFERER,
          });
        }
      } else if (u.includes('.mp4') && !u.includes('intro.mp4') && !u.includes('youtube')) {
        if (!capturedStreams.some((s) => s.url === u)) {
          capturedStreams.push({
            url: u,
            type: 'mp4',
            referer: headers['referer'] || headers['origin'] || DEFAULT_REFERER,
            userAgent: headers['user-agent'] || DEFAULT_UA,
          });
        }
      }
    };

    context.on('request', inspectRequest);
    context.on('response', async (res) => {
      if (closing) return;
      try {
        const u = res.url();
        if (u.includes('/sources')) {
          sourceAttempts++;
          lastSourceTs = Date.now();
          if (res.status() >= 500) {
            upstream500 = true;
          }
        }
        const ct = (res.headers()['content-type'] || '').toLowerCase();
        const reqHeaders = res.request().headers();
        const ref = reqHeaders['referer'] || reqHeaders['origin'] || DEFAULT_REFERER;
        if (ct.includes('text/vtt') || ct.includes('subrip')) {
          if (!u.includes('thumbs.vtt') && !capturedSubtitles.some((s) => s.url === u)) {
            capturedSubtitles.push({ url: u, referer: ref });
          }
          return;
        }
        if (ct.includes('mpegurl') || ct.includes('x-mpegurl') || u.includes('.m3u8')) {
          const body = await res.text().catch(() => '');
          if (closing) return;
          if (body.trimStart().startsWith('WEBVTT')) {
            if (!u.includes('thumbs.vtt') && !capturedSubtitles.some((s) => s.url === u)) {
              capturedSubtitles.push({ url: u, referer: ref });
            }
            return;
          }
          if (body.includes('#EXTM3U') && !capturedStreams.some((s) => s.url === u)) {
            capturedStreams.push({
              url: u,
              type: 'hls',
              isMaster: body.includes('#EXT-X-STREAM-INF'),
              referer: ref,
              userAgent: reqHeaders['user-agent'] || DEFAULT_UA,
            });
          }
        } else if (
          ct.includes('video/mp4') &&
          !u.includes('intro.mp4') &&
          !u.includes('youtube') &&
          !capturedStreams.some((s) => s.url === u)
        ) {
          capturedStreams.push({
            url: u,
            type: 'mp4',
            referer: ref,
            userAgent: reqHeaders['user-agent'] || DEFAULT_UA,
          });
        }
      } catch {
        // ignore response inspect errors
      }
    });

    await page.goto(vidyUrl, { waitUntil: 'domcontentloaded', timeout: 45000 });
    if (!meta.title) {
      meta.title = await page.title().catch(() => '');
    }

    const startWait = Date.now();
    const maxDeadline = startWait + 45000;
    let deadline = startWait + 30000;
    let clicks = 0;
    while (Date.now() < deadline && capturedStreams.length === 0) {
      await page.waitForTimeout(250);
      const now = Date.now();
      const elapsed = now - startWait;
      // Extend wait while Vidy.st is actively cycling across failing server nodes
      if (lastSourceTs > 0 && now - lastSourceTs < 6000) {
        deadline = Math.min(maxDeadline, Math.max(deadline, now + 8000));
      }
      // Only click to kick off playback if no /sources request has fired yet
      if (sourceAttempts === 0 && ((clicks === 0 && elapsed > 8000) || (clicks === 1 && elapsed > 16000))) {
        clicks++;
        await page.mouse.click(640, 360).catch(() => {});
      }
    }
    if (capturedStreams.length > 0) {
      await page.waitForTimeout(400);
    }
    await Promise.race([metaPromise, new Promise((r) => setTimeout(r, 800))]);

    if (capturedStreams.length === 0) {
      const iframes = await page.evaluate(() =>
        Array.from(document.querySelectorAll('iframe')).map((f) => f.src)
      );
      console.log(
        JSON.stringify({
          ok: false,
          error: upstream500
            ? 'No video source available on server for this title.'
            : 'No stream URL captured. Player may require interaction or returned no source.',
          iframes,
          title: meta.title,
        })
      );
      return;
    }

    // Prefer master m3u8 if present, otherwise first captured stream
    const master =
      capturedStreams.find((s) => s.isMaster && s.type === 'hls') ||
      capturedStreams.find((s) => s.url.includes('master') && s.type === 'hls') ||
      capturedStreams.find((s) => s.type === 'hls') ||
      capturedStreams[0];

    console.log(
      JSON.stringify({
        ok: true,
        title: meta.title,
        poster: meta.poster,
        streamUrl: master.url,
        streamType: master.type,
        referer: master.referer,
        userAgent: master.userAgent,
        subtitles: capturedSubtitles,
        allStreams: capturedStreams,
      })
    );
  } finally {
    closing = true;
    if (context) context.removeAllListeners();
    await Promise.race([
      browser.close().catch(() => {}),
      new Promise((r) => setTimeout(r, 1500)),
    ]);
    process.exit(0);
  }
}

function cmdProxy(port) {
  const shortMap = new Map();
  const reverseMap = new Map();
  let nextId = 1;

  const toShortUrl = (target, referer, ua, isPlaylist = false) => {
    const key = `${target}|${referer}|${ua}`;
    let id = reverseMap.get(key);
    if (!id) {
      id = String(nextId++);
      if (shortMap.size > 20000) {
        const firstId = shortMap.keys().next().value;
        const firstEntry = shortMap.get(firstId);
        if (firstEntry) reverseMap.delete(firstEntry.key);
        shortMap.delete(firstId);
      }
      shortMap.set(id, { target, referer, ua, key });
      reverseMap.set(key, id);
    }
    const ext = isPlaylist || target.includes('.m3u8') ? '.m3u8' : '.ts';
    return `http://127.0.0.1:${port}/s/${id}${ext}`;
  };

  const server = http.createServer(async (req, res) => {
    // Enable CORS for Tauri WebView
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', '*');

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    try {
      const reqUrl = new URL(req.url, `http://127.0.0.1:${port}`);
      if (reqUrl.pathname === '/local') {
        const filePath = reqUrl.searchParams.get('path');
        if (!filePath || !fs.existsSync(filePath)) {
          res.writeHead(404);
          res.end('File not found');
          return;
        }
        const stat = fs.statSync(filePath);
        const total = stat.size;
        const lower = filePath.toLowerCase();
        const mime = lower.endsWith('.jpg') || lower.endsWith('.jpeg')
          ? 'image/jpeg'
          : lower.endsWith('.webp')
          ? 'image/webp'
          : lower.endsWith('.png')
          ? 'image/png'
          : lower.endsWith('.vtt')
          ? 'text/vtt; charset=utf-8'
          : 'video/mp4';
        const range = req.headers.range;
        if (range) {
          const parts = range.replace(/bytes=/, '').split('-');
          const start = parseInt(parts[0], 10);
          const rawEnd = parts[1] ? parseInt(parts[1], 10) : total - 1;
          const end = Math.min(isNaN(rawEnd) ? total - 1 : rawEnd, total - 1);
          if (isNaN(start) || start < 0 || start >= total || end < start) {
            res.writeHead(416, { 'Content-Range': `bytes */${total}` });
            res.end();
            return;
          }
          const chunkSize = end - start + 1;
          res.writeHead(206, {
            'Content-Range': `bytes ${start}-${end}/${total}`,
            'Accept-Ranges': 'bytes',
            'Content-Length': chunkSize,
            'Content-Type': mime,
          });
          if (req.method === 'HEAD') {
            res.end();
            return;
          }
          const stream = fs.createReadStream(filePath, { start, end });
          res.on('close', () => stream.destroy());
          stream.pipe(res);
        } else {
          res.writeHead(200, {
            'Content-Length': total,
            'Accept-Ranges': 'bytes',
            'Content-Type': mime,
          });
          if (req.method === 'HEAD') {
            res.end();
            return;
          }
          const stream = fs.createReadStream(filePath);
          res.on('close', () => stream.destroy());
          stream.pipe(res);
        }
        return;
      }

      let target = reqUrl.searchParams.get('url');
      let referer = reqUrl.searchParams.get('ref') || DEFAULT_REFERER;
      let ua = reqUrl.searchParams.get('ua') || DEFAULT_UA;

      if (reqUrl.pathname.startsWith('/s/')) {
        const id = reqUrl.pathname.slice(3).replace(/\.(m3u8|ts|mp4|m4s|vtt|key)$/i, '');
        const entry = shortMap.get(id);
        if (!entry) {
          res.writeHead(404);
          res.end('Expired short URL');
          return;
        }
        target = entry.target;
        referer = entry.referer;
        ua = entry.ua;
      } else if (reqUrl.pathname !== '/proxy') {
        res.writeHead(404);
        res.end('Not found');
        return;
      }

      if (!target) {
        res.writeHead(400);
        res.end('Missing url param');
        return;
      }

      const fetchHeaders = {
        'User-Agent': ua,
        Referer: referer,
      };
      try {
        fetchHeaders.Origin = new URL(referer).origin;
      } catch {}
      if (req.headers.range) {
        fetchHeaders.Range = req.headers.range;
      }

      let upstream;
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          upstream = await fetch(target, {
            headers: fetchHeaders,
            signal: AbortSignal.timeout(45000),
          });
          if (upstream.ok || attempt === 2) break;
        } catch (err) {
          if (attempt === 2) throw err;
        }
        await new Promise((r) => setTimeout(r, 600));
      }
      const contentType = upstream.headers.get('content-type') || 'application/octet-stream';

      if (target.includes('.m3u8') || contentType.includes('mpegurl')) {
        const text = await upstream.text();
        const isMaster = text.includes('#EXT-X-STREAM-INF');
        const baseUrl = new URL(target);
        const rewritten = text
          .split('\n')
          .map((line) => {
            const trimmed = line.trim();
            if (!trimmed) return line;
            if (trimmed.startsWith('#')) {
              const isMediaPlaylist = trimmed.startsWith('#EXT-X-MEDIA');
              return line.replace(/URI="([^"]+)"/g, (_, uri) => {
                const abs = new URL(uri, baseUrl).toString();
                return `URI="${toShortUrl(abs, referer, ua, isMediaPlaylist)}"`;
              });
            }
            const abs = new URL(trimmed, baseUrl).toString();
            return toShortUrl(abs, referer, ua, isMaster);
          })
          .join('\n');

        res.writeHead(upstream.status, {
          'Content-Type': 'application/vnd.apple.mpegurl',
        });
        res.end(rewritten);
        return;
      }

      const outHeaders = { 'Content-Type': contentType };
      const enc = upstream.headers.get('content-encoding');
      const cl = upstream.headers.get('content-length');
      const cr = upstream.headers.get('content-range');
      if (cl && !enc) outHeaders['Content-Length'] = cl;
      if (cr) outHeaders['Content-Range'] = cr;

      res.writeHead(upstream.status, outHeaders);
      if (upstream.body) {
        const reader = upstream.body.getReader();
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          res.write(value);
        }
      }
      res.end();
    } catch (err) {
      if (!res.headersSent) {
        res.writeHead(502);
        res.end(String(err));
      } else {
        res.destroy();
      }
    }
  });

  server.listen(port, '127.0.0.1', () => {
    console.log(`PROXY_READY:${port}`);
  });

  // Exit immediately if parent app terminates or force-closes the stdin pipe
  process.stdin.resume();
  process.stdin.on('end', () => process.exit(0));
  process.stdin.on('close', () => process.exit(0));
}

async function fetchWithRetry(url, headers, retries = 6) {
  for (let i = 0; i < retries; i++) {
    try {
      const res = await fetch(url, {
        headers,
        signal: AbortSignal.timeout(90000),
      });
      if (res.ok) return await res.text();
      if (i === retries - 1) throw new Error(`HTTP ${res.status} for ${url.slice(0, 80)}`);
    } catch (err) {
      if (i === retries - 1) throw err;
    }
    await new Promise((r) => setTimeout(r, 800 * (i + 1)));
  }
}

async function fetchBufferWithRetry(url, headers, retries = 6) {
  for (let i = 0; i < retries; i++) {
    try {
      const res = await fetch(url, {
        headers,
        signal: AbortSignal.timeout(90000),
      });
      if (!res.ok) {
        if (i === retries - 1) throw new Error(`HTTP ${res.status} for ${url.slice(0, 80)}`);
      } else {
        return Buffer.from(await res.arrayBuffer());
      }
    } catch (err) {
      if (i === retries - 1) throw err;
    }
    await new Promise((r) => setTimeout(r, 800 * (i + 1)));
  }
}

function parseMediaPlaylist(text, baseUrl) {
  let mapUrl = null;
  let hasAes = false;
  const segments = [];
  if (!text || !text.includes('#EXTM3U') || text.trimStart().startsWith('WEBVTT')) {
    return { mapUrl, segments, hasAes };
  }
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('#EXT-X-KEY') && !line.includes('METHOD=NONE')) {
      hasAes = true;
    }
    if (line.startsWith('#EXT-X-MAP')) {
      const m = line.match(/URI="([^"]+)"/);
      if (m) mapUrl = new URL(m[1], baseUrl).toString();
    }
    if (!line.startsWith('#') && !line.includes(' ') && !line.includes('-->') && !/\.(vtt|srt)(\?|$)/i.test(line)) {
      segments.push(new URL(line, baseUrl).toString());
    }
  }
  return { mapUrl, segments, hasAes };
}

async function downloadSegmentList(urls, headers, outFile, concurrency, tmpDir, prefix, onBytes) {
  let nextIdx = 0;

  async function worker() {
    while (true) {
      const idx = nextIdx++;
      if (idx >= urls.length) break;
      const buf = await fetchBufferWithRetry(urls[idx], headers, 6);
      const segPath = path.join(tmpDir, `${prefix}_${idx}`);
      fs.writeFileSync(segPath, buf);
      onBytes(buf.length, idx);
    }
  }

  const workers = Array.from({ length: Math.min(concurrency, urls.length) }, () => worker());
  await Promise.all(workers);

  const ws = fs.createWriteStream(outFile);
  for (let i = 0; i < urls.length; i++) {
    const segPath = path.join(tmpDir, `${prefix}_${i}`);
    const buf = fs.readFileSync(segPath);
    fs.unlinkSync(segPath);
    if (!ws.write(buf)) {
      await new Promise((r) => ws.once('drain', r));
    }
  }
  await new Promise((r, rej) => {
    ws.on('finish', r);
    ws.on('error', rej);
    ws.end();
  });
}

async function cmdDownload(streamUrl, referer, ua, outPartPath) {
  const headers = {
    'User-Agent': ua || DEFAULT_UA,
    Referer: referer || DEFAULT_REFERER,
  };
  try {
    headers.Origin = new URL(headers.Referer).origin;
  } catch {}

  const ffmpegBin = process.env.FFMPEG_BIN || 'ffmpeg';
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'docfilm-'));
  const fallbackToFfmpeg = () => {
    const hdrs = `Referer: ${headers.Referer}\r\nUser-Agent: ${headers['User-Agent']}\r\n`;
    const ff = spawnSync(
      ffmpegBin,
      [
        '-y',
        '-allowed_extensions',
        'ALL',
        '-allowed_segment_extensions',
        'ALL',
        '-reconnect',
        '1',
        '-reconnect_streamed',
        '1',
        '-reconnect_delay_max',
        '5',
        '-headers',
        hdrs,
        '-i',
        streamUrl,
        '-c',
        'copy',
        '-movflags',
        '+faststart',
        '-f',
        'mp4',
        outPartPath,
      ],
      { encoding: 'utf8' }
    );
    if (ff.status !== 0) {
      throw new Error(`ffmpeg fallback failed: ${(ff.stderr || '').slice(-300)}`);
    }
    console.log(JSON.stringify({ type: 'done' }));
  };

  try {
    if (/\.(mp4|mkv|webm)(\?|$)/i.test(streamUrl)) {
      fallbackToFfmpeg();
      return;
    }

    const masterText = await fetchWithRetry(streamUrl, headers);
    if (!masterText.includes('#EXTM3U')) {
      if (masterText.trimStart().startsWith('WEBVTT')) {
        throw new Error('Captured URL is not a valid HLS playlist (got subtitle/text instead)');
      }
      fallbackToFfmpeg();
      return;
    }

    let videoPlaylistUrl = streamUrl;
    let audioPlaylistUrl = null;
    let videoText = masterText;

    if (masterText.includes('#EXT-X-STREAM-INF')) {
      const lines = masterText.split('\n').map((l) => l.trim());
      let bestBw = -1;
      let bestAudioGroup = null;

      for (let i = 0; i < lines.length; i++) {
        if (lines[i].startsWith('#EXT-X-STREAM-INF')) {
          const bwMatch = lines[i].match(/BANDWIDTH=(\d+)/);
          const audioMatch = lines[i].match(/AUDIO="([^"]+)"/);
          const bw = bwMatch ? Number(bwMatch[1]) : 0;
          const nextUri = lines[i + 1];
          if (nextUri && !nextUri.startsWith('#') && bw > bestBw) {
            bestBw = bw;
            videoPlaylistUrl = new URL(nextUri, streamUrl).toString();
            bestAudioGroup = audioMatch ? audioMatch[1] : null;
          }
        }
      }

      if (bestAudioGroup) {
        const audioLine = lines.find(
          (l) =>
            l.startsWith('#EXT-X-MEDIA') &&
            l.includes('TYPE=AUDIO') &&
            l.includes(`GROUP-ID="${bestAudioGroup}"`) &&
            l.includes('DEFAULT=YES')
        ) || lines.find(
          (l) =>
            l.startsWith('#EXT-X-MEDIA') &&
            l.includes('TYPE=AUDIO') &&
            l.includes(`GROUP-ID="${bestAudioGroup}"`)
        );
        if (audioLine) {
          const uriMatch = audioLine.match(/URI="([^"]+)"/);
          if (uriMatch) {
            audioPlaylistUrl = new URL(uriMatch[1], streamUrl).toString();
          }
        }
      }

      videoText = await fetchWithRetry(videoPlaylistUrl, headers);
    }

    const vParsed = parseMediaPlaylist(videoText, videoPlaylistUrl);
    if (vParsed.hasAes || vParsed.segments.length === 0) {
      fallbackToFfmpeg();
      return;
    }

    const vUrls = vParsed.mapUrl ? [vParsed.mapUrl, ...vParsed.segments] : vParsed.segments;
    let aUrls = [];
    if (audioPlaylistUrl) {
      const aText = await fetchWithRetry(audioPlaylistUrl, headers);
      const aParsed = parseMediaPlaylist(aText, audioPlaylistUrl);
      if (!aParsed.hasAes && aParsed.segments.length > 0) {
        aUrls = aParsed.mapUrl ? [aParsed.mapUrl, ...aParsed.segments] : aParsed.segments;
      }
    }

    const totalCount = vUrls.length + aUrls.length;
    let doneCount = 0;
    let totalBytes = 0;
    const startTime = Date.now();
    let lastEmit = 0;

    const onBytes = (bytes) => {
      doneCount++;
      totalBytes += bytes;
      const now = Date.now();
      if (now - lastEmit > 350 || doneCount === totalCount) {
        lastEmit = now;
        const pct = Math.min(98, (doneCount / totalCount) * 100);
        const mb = (totalBytes / (1024 * 1024)).toFixed(1);
        const elapsedSec = Math.max(0.5, (now - startTime) / 1000);
        const speedMb = (totalBytes / (1024 * 1024) / elapsedSec).toFixed(1);
        console.log(
          JSON.stringify({
            type: 'progress',
            percent: pct,
            timeStr: `${speedMb} MB/s`,
            sizeStr: `${mb} MB (${doneCount}/${totalCount})`,
          })
        );
      }
    };

    const videoFile = path.join(tmpDir, vParsed.mapUrl ? 'video.mp4' : 'video.ts');
    const audioFile = aUrls.length > 0 ? path.join(tmpDir, 'audio.ts') : null;

    await downloadSegmentList(vUrls, headers, videoFile, 4, tmpDir, 'v', onBytes);
    if (audioFile) {
      await downloadSegmentList(aUrls, headers, audioFile, 4, tmpDir, 'a', onBytes);
    }

    console.log(
      JSON.stringify({
        type: 'progress',
        percent: 99,
        timeStr: 'Muxing MP4...',
        sizeStr: `${(totalBytes / (1024 * 1024)).toFixed(1)} MB`,
      })
    );

    const ffArgs = ['-y', '-fflags', '+genpts', '-i', videoFile];
    if (audioFile) ffArgs.push('-i', audioFile);
    ffArgs.push('-c', 'copy', '-movflags', '+faststart', '-f', 'mp4', outPartPath);

    const ff = spawnSync(ffmpegBin, ffArgs, { encoding: 'utf8' });
    if (ff.status !== 0) {
      throw new Error(`ffmpeg mux failed: ${(ff.stderr || '').slice(-300)}`);
    }
    console.log(JSON.stringify({ type: 'done' }));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

const [, , cmd, arg, arg2, arg3, arg4] = process.argv;
if (cmd !== 'proxy' && cmd !== 'download') {
  await applyRemoteConfig();
}
if (cmd === 'home') {
  try {
    await cmdHome();
  } catch (err) {
    console.log(JSON.stringify({ ok: false, error: stripAnsi(err?.message || err) }));
  }
} else if (cmd === 'recommend') {
  try {
    await cmdRecommend(arg, arg2);
  } catch (err) {
    console.log(JSON.stringify({ ok: false, error: stripAnsi(err?.message || err) }));
  }
} else if (cmd === 'details') {
  if (!arg) {
    console.log(JSON.stringify({ ok: false, error: 'Missing media URL' }));
    process.exit(0);
  }
  try {
    await cmdDetails(arg);
  } catch (err) {
    console.log(JSON.stringify({ ok: false, error: stripAnsi(err?.message || err) }));
  }
} else if (cmd === 'browse') {
  try {
    await cmdBrowse(arg || `${EMBED_BASE}/browse/movie?genres=documentary`);
  } catch (err) {
    console.log(JSON.stringify({ ok: false, error: stripAnsi(err?.message || err) }));
  }
} else if (cmd === 'episodes') {
  if (!arg) {
    console.log(JSON.stringify({ ok: false, error: 'Missing TV URL' }));
    process.exit(0);
  }
  try {
    await cmdEpisodes(arg, arg2);
  } catch (err) {
    console.log(JSON.stringify({ ok: false, error: stripAnsi(err?.message || err) }));
  }
} else if (cmd === 'extract') {
  if (!arg) {
    console.log(JSON.stringify({ ok: false, error: 'Missing movie URL' }));
    process.exit(0);
  }
  try {
    await cmdExtract(arg);
  } catch (err) {
    console.log(JSON.stringify({ ok: false, error: stripAnsi(err?.message || err) }));
  }
} else if (cmd === 'download') {
  if (!arg || !arg4) {
    console.error('Usage: node index.mjs download <streamUrl> <referer> <ua> <outPartPath>');
    process.exit(1);
  }
  try {
    await cmdDownload(arg, arg2, arg3, arg4);
  } catch (err) {
    console.error(`DL_ERROR: ${err?.message || err}`);
    process.exit(1);
  }
} else if (cmd === 'proxy') {
  cmdProxy(Number(arg) || 18765);
} else {
  console.error('Usage: node index.mjs <browse|episodes|extract|download|proxy> <arg>');
  process.exit(1);
}
