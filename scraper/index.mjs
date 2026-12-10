// movy-desktop/scraper/index.mjs
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { chromium } from 'playwright-core';

const DEFAULT_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0';

async function launchBrowser() {
  return chromium.launch({
    channel: 'msedge',
    headless: true,
  });
}

async function cmdBrowse(targetUrl) {
  if (targetUrl.startsWith('search:')) {
    const query = targetUrl.slice('search:'.length).trim();
    const apiUrl = `https://db.wecollege.net/3/search/multi?language=en&page=1&query=${encodeURIComponent(query)}`;
    const r = await fetch(apiUrl, {
      headers: {
        'User-Agent': DEFAULT_UA,
        Origin: 'https://www.movy.sx',
        Referer: 'https://www.movy.sx/',
      },
    });
    const data = await r.json();
    const movies = (data.results || [])
      .filter((item) => (item.media_type === 'movie' || item.media_type === 'tv') && item.poster_path)
      .map((item) => {
        const type = item.media_type;
        const title = item.title || item.name || 'Untitled';
        const date = item.release_date || item.first_air_date || '';
        return {
          id: `${type}-${item.id}`,
          title,
          year: date ? date.slice(0, 4) : '',
          rating: item.vote_average ? Number(item.vote_average).toFixed(1) : '',
          poster: `https://wsrv.nl/?url=https://image.tmdb.org/t/p/w342${item.poster_path}&output=webp&q=50`,
          url: `https://www.movy.sx/${type}/${item.id}`,
        };
      });
    console.log(JSON.stringify({ ok: true, movies }));
    return;
  }

  const browser = await launchBrowser();
  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.waitForTimeout(3000);

    const movies = await page.evaluate(() => {
      const seen = new Set();
      const results = [];
      const anchors = document.querySelectorAll('a[href*="/movie/"], a[href*="/tv/"]');
      for (const a of anchors) {
        const img = a.querySelector('img');
        if (!img) continue;
        const href = a.href;
        if (!href || seen.has(href)) continue;
        seen.add(href);

        const poster = img.src || img.getAttribute('data-src') || '';
        if (!poster) continue;
        const lines = (a.innerText || '')
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean)
          .filter((s) => s.toLowerCase() !== 'recently added');

        const title = lines[0] || img.alt || 'Untitled';
        const metaLine = lines.slice(1).join(' ');
        const yearMatch = metaLine.match(/\b(19\d{2}|20\d{2})\b/);
        const ratingMatch = metaLine.match(/\b(\d\.\d)\b/);
        const idMatch = href.match(/\/(movie|tv)\/(\d+)/);

        results.push({
          id: idMatch ? `${idMatch[1]}-${idMatch[2]}` : href,
          title,
          year: yearMatch ? yearMatch[1] : '',
          rating: ratingMatch ? ratingMatch[1] : '',
          poster,
          url: href,
        });
      }
      return results;
    });

    console.log(JSON.stringify({ ok: true, movies }));
  } finally {
    await browser.close();
  }
}

async function cmdEpisodes(tvUrl, seasonNum) {
  const browser = await launchBrowser();
  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto(tvUrl, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.waitForTimeout(2000);

    if (seasonNum && Number(seasonNum) > 1) {
      const seasonBtn = page.locator('button', { hasText: /^Season\s+\d+/i }).first();
      if (await seasonBtn.count()) {
        await seasonBtn.click({ force: true }).catch(() => {});
        await page.waitForTimeout(400);
        const opt = page.locator('button, [role="option"], [role="menuitem"]', {
          hasText: new RegExp(`^Season\\s+${seasonNum}$`, 'i'),
        }).first();
        if (await opt.count()) {
          await opt.click({ force: true }).catch(() => {});
          await page.waitForTimeout(1500);
        }
      }
    }

    const data = await page.evaluate(() => {
      const h1 = document.querySelector('h1');
      const title = h1 ? h1.innerText.trim() : document.title.replace(/\s*\|\s*Movy.*$/i, '').trim();
      const seasonBtn = Array.from(document.querySelectorAll('button')).find((b) =>
        /^Season\s+\d+/i.test(b.innerText?.trim() || '')
      );
      const currentSeason = seasonBtn ? Number((seasonBtn.innerText.match(/\d+/) || [1])[0]) : 1;

      const episodes = [];
      for (const btn of document.querySelectorAll('button')) {
        const txt = (btn.innerText || '').trim();
        const m = txt.match(/^(.*?)Episode\s+(\d+)\s*·?\s*(.*)$/is);
        if (m) {
          const cleanTitle = m[1].trim().replace(/^\d+\.\d+\s*/, '');
          episodes.push({
            episode: Number(m[2]),
            title: cleanTitle || `Episode ${m[2]}`,
            duration: m[3].trim(),
          });
        }
      }
      return { title, currentSeason, episodes };
    });

    console.log(JSON.stringify({ ok: true, ...data }));
  } finally {
    await browser.close();
  }
}

async function cmdExtract(movieUrl) {
  const parsed = new URL(movieUrl);
  const reqSeason = parsed.searchParams.get('season');
  const reqEpisode = parsed.searchParams.get('episode');
  parsed.searchParams.delete('season');
  parsed.searchParams.delete('episode');
  const cleanUrl = parsed.toString();

  const browser = await launchBrowser();
  let closing = false;
  let upstream500 = false;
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
            referer: headers['referer'] || 'https://www.movy.sx/',
          });
        }
      } else if (u.includes('.mp4') && !u.includes('intro.mp4') && !u.includes('youtube')) {
        if (!capturedStreams.some((s) => s.url === u)) {
          capturedStreams.push({
            url: u,
            type: 'mp4',
            referer: headers['referer'] || headers['origin'] || 'https://www.movy.sx/',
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
        if (u.includes('/sources') && res.status() >= 500) {
          upstream500 = true;
        }
        const ct = (res.headers()['content-type'] || '').toLowerCase();
        const reqHeaders = res.request().headers();
        const ref = reqHeaders['referer'] || reqHeaders['origin'] || 'https://www.movy.sx/';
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

    await page.goto(cleanUrl, { waitUntil: 'domcontentloaded', timeout: 45000 });
    const playBtn = page.getByRole('button', { name: /^play$/i }).first();
    await playBtn.waitFor({ state: 'visible', timeout: 10000 }).catch(() => {});
    await page.waitForTimeout(1500);

    if (reqSeason && Number(reqSeason) > 1) {
      const seasonBtn = page.locator('button', { hasText: /^Season\s+\d+/i }).first();
      if (await seasonBtn.count()) {
        await seasonBtn.click({ force: true }).catch(() => {});
        await page.waitForTimeout(400);
        const opt = page.locator('button, [role="option"], [role="menuitem"]', {
          hasText: new RegExp(`^Season\\s+${reqSeason}$`, 'i'),
        }).first();
        if (await opt.count()) {
          await opt.click({ force: true }).catch(() => {});
          await page.waitForTimeout(1500);
        }
      }
    }

    if (reqEpisode) {
      const epBtn = page.locator('button', {
        hasText: new RegExp(`Episode\\s+${reqEpisode}\\b`, 'i'),
      }).first();
      if (await epBtn.count()) {
        await epBtn.click({ force: true }).catch(() => {});
        await page.waitForTimeout(800);
      }
    }

    const meta = await page.evaluate(() => {
      const h1 = document.querySelector('h1');
      const img = document.querySelector('img[src*="tmdb"], img[src*="/img/"]');
      return {
        title: h1 ? h1.innerText.trim() : document.title.replace(/\s*\|\s*Movy.*$/i, '').trim(),
        poster: img ? img.src : '',
      };
    });

    // Click the Play button
    if (await playBtn.count()) {
      const isDisabled = await playBtn.isDisabled().catch(() => false);
      if (isDisabled) {
        console.log(
          JSON.stringify({
            ok: false,
            error: 'This title is not playable yet (Play button is disabled / unreleased).',
            title: meta.title,
          })
        );
        return;
      }
      await playBtn.click({ force: true });
    }

    // Wait up to 22 seconds for a stream URL to appear (retry Play click if needed)
    const deadline = Date.now() + 22000;
    let retries = 0;
    while (Date.now() < deadline && capturedStreams.length === 0) {
      await page.waitForTimeout(500);
      const elapsed = 22000 - (deadline - Date.now());
      if (retries === 0 && elapsed > 3500) {
        retries = 1;
        if (await playBtn.count()) {
          await playBtn.click({ force: true }).catch(() => {});
        }
      } else if (retries === 1 && elapsed > 7500) {
        retries = 2;
        if (await playBtn.count()) {
          await playBtn.click({ force: true }).catch(() => {});
        }
      } else if (retries === 2 && elapsed > 12000) {
        retries = 3;
        await page.mouse.click(640, 360).catch(() => {});
      }
    }
    // Give brief window for master vs variant or subtitles
    if (capturedStreams.length > 0) {
      const hasMaster = capturedStreams.some((s) => s.url.includes('master') && s.type === 'hls');
      await page.waitForTimeout(hasMaster ? 500 : 1200);
    }

    if (capturedStreams.length === 0) {
      const mMatch = cleanUrl.match(/\/(movie|tv)\/(\d+)/i);
      if (mMatch) {
        const mediaType = mMatch[1].toLowerCase();
        const tmdbId = mMatch[2];
        const vidyUrl =
          mediaType === 'tv'
            ? `https://www.vidy.st/tv/${tmdbId}/${reqSeason || 1}/${reqEpisode || 1}?autoplay=true`
            : `https://www.vidy.st/movie/${tmdbId}?autoplay=true`;
        try {
          await page.goto(vidyUrl, { waitUntil: 'domcontentloaded', timeout: 35000 });
          const vDeadline = Date.now() + 16000;
          let vClicks = 0;
          while (Date.now() < vDeadline && capturedStreams.length === 0) {
            await page.waitForTimeout(500);
            const elapsed = 16000 - (vDeadline - Date.now());
            if ((vClicks === 0 && elapsed > 2500) || (vClicks === 1 && elapsed > 6500)) {
              vClicks++;
              await page.mouse.click(640, 360).catch(() => {});
            }
          }
          if (capturedStreams.length > 0) {
            await page.waitForTimeout(1200);
          }
        } catch {
          // ignore fallback navigation errors
        }
      }
    }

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
      let referer = reqUrl.searchParams.get('ref') || 'https://www.movy.sx/';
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
    Referer: referer || 'https://www.movy.sx/',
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
if (cmd === 'browse') {
  await cmdBrowse(arg || 'https://www.movy.sx/browse/movie?genres=documentary');
} else if (cmd === 'episodes') {
  if (!arg) {
    console.error(JSON.stringify({ ok: false, error: 'Missing TV URL' }));
    process.exit(1);
  }
  await cmdEpisodes(arg, arg2);
} else if (cmd === 'extract') {
  if (!arg) {
    console.error(JSON.stringify({ ok: false, error: 'Missing movie URL' }));
    process.exit(1);
  }
  await cmdExtract(arg);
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
