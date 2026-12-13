import type { ExtractedPagePayload } from '../ai/types';
import { decodeHtmlEntities } from './html-text-extractor';

/**
 * Checks whether a given URL is a YouTube URL (watch, shorts, embed, youtu.be, etc.)
 */
export function isYouTubeUrl(url?: string): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    const hostname = parsed.hostname.toLowerCase();
    return (
      hostname === 'youtube.com' ||
      hostname.endsWith('.youtube.com') ||
      hostname === 'youtu.be' ||
      hostname.endsWith('.youtu.be') ||
      hostname === 'youtube-nocookie.com' ||
      hostname.endsWith('.youtube-nocookie.com')
    );
  } catch {
    return false;
  }
}

interface YouTubeVideoData {
  title?: string;
  channel?: string;
  category?: string;
  description?: string;
  comments: Array<{
    text: string;
    author?: string;
    upvotes?: number;
  }>;
}

const GENERIC_YOUTUBE_DESCRIPTIONS = [
  'YouTube에서 마음에 드는 동영상과 음악을 감상하고',
  'Enjoy the videos and music you love, upload original content'
];

function isGenericYouTubeDescription(desc?: string): boolean {
  if (!desc) return true;
  const trimmed = desc.trim();
  return GENERIC_YOUTUBE_DESCRIPTIONS.some((g) => trimmed.includes(g));
}

/**
 * Safely extracts a balanced JSON object assigned to a JavaScript variable (e.g. var ytInitialPlayerResponse = {...})
 */
function extractJsonAssignment(html: string, varName: string): any {
  const idx = html.indexOf(varName);
  if (idx === -1) return null;
  const startBrace = html.indexOf('{', idx + varName.length);
  if (startBrace === -1) return null;

  let depth = 0;
  let inString = false;
  let quoteChar = '';
  let escape = false;

  for (let i = startBrace; i < html.length; i++) {
    const char = html[i];
    if (escape) {
      escape = false;
      continue;
    }
    if (char === '\\') {
      escape = true;
      continue;
    }
    if (inString) {
      if (char === quoteChar) inString = false;
      continue;
    }
    if (char === '"' || char === "'") {
      inString = true;
      quoteChar = char;
      continue;
    }
    if (char === '{') {
      depth++;
    } else if (char === '}') {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(html.slice(startBrace, i + 1));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

/**
 * Extracts rich YouTube content (metadata, description, category, and comments)
 * from an HTML string without requiring DOM APIs (Safe for Service Worker and Node).
 */
export function extractYouTubeFromHtml(html: string, fallbackUrl: string = ''): ExtractedPagePayload | null {
  if (!html || !html.trim()) return null;

  const data: YouTubeVideoData = {
    comments: []
  };

  let hasYouTubeSignal = isYouTubeUrl(fallbackUrl) || html.includes('ytInitialPlayerResponse') || html.includes('ytInitialData');

  // 1. Extract from application/ld+json scripts
  const ldJsonRegex = /<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let ldMatch: RegExpExecArray | null;
  while ((ldMatch = ldJsonRegex.exec(html)) !== null) {
    const rawContent = ldMatch[1]?.trim();
    if (!rawContent) continue;
    try {
      const parsed = JSON.parse(rawContent);
      const objects = Array.isArray(parsed) ? parsed : [parsed];
      for (const obj of objects) {
        if (!obj || typeof obj !== 'object') continue;
        const type = obj['@type'];
        if (type === 'VideoObject' || (Array.isArray(type) && type.includes('VideoObject'))) {
          hasYouTubeSignal = true;
          if (obj.name && !data.title) {
            data.title = decodeHtmlEntities(String(obj.name)).trim();
          }
          if (obj.description && !data.description && !isGenericYouTubeDescription(obj.description)) {
            data.description = decodeHtmlEntities(String(obj.description)).trim();
          }
          if (obj.author?.name && !data.channel) {
            data.channel = decodeHtmlEntities(String(obj.author.name)).trim();
          }
          if (obj.genre && !data.category) {
            data.category = decodeHtmlEntities(String(obj.genre)).trim();
          }

          // Process comments (pinned/top-voted comments often carry the substantive detail)
          if (Array.isArray(obj.comment)) {
            for (const c of obj.comment) {
              const text = c?.text || c?.commentText;
              if (text && typeof text === 'string' && text.trim()) {
                const commentText = decodeHtmlEntities(text).trim();
                const authorName = c.author?.name ? decodeHtmlEntities(String(c.author.name)).trim() : undefined;
                const upvotes = typeof c.upvoteCount === 'number' ? c.upvoteCount : undefined;
                data.comments.push({ text: commentText, author: authorName, upvotes });
              }
            }
          }
        }
      }
    } catch {
      // Malformed LD+JSON snippet — ignore safely
    }
  }

  // 2. Extract from ytInitialPlayerResponse using balanced JSON parsing
  const playerObj = extractJsonAssignment(html, 'ytInitialPlayerResponse');
  if (playerObj && typeof playerObj === 'object') {
    hasYouTubeSignal = true;
    const videoDetails = playerObj?.videoDetails;
    if (videoDetails) {
      if (videoDetails.title && !data.title) {
        data.title = decodeHtmlEntities(String(videoDetails.title)).trim();
      }
      if (videoDetails.author && !data.channel) {
        data.channel = decodeHtmlEntities(String(videoDetails.author)).trim();
      }
      if (videoDetails.shortDescription && !data.description && !isGenericYouTubeDescription(videoDetails.shortDescription)) {
        data.description = decodeHtmlEntities(String(videoDetails.shortDescription)).trim();
      }
    }
    const category = playerObj?.microformat?.playerMicroformatRenderer?.category;
    if (category && !data.category) {
      data.category = decodeHtmlEntities(String(category)).trim();
    }
  }

  // 3. Fallbacks from meta tags if we know this is a YouTube page
  if (hasYouTubeSignal) {
    if (!data.category) {
      const genreMatch = html.match(/<meta[^>]+itemprop=["']genre["'][^>]+content=["']([^"']+)["']/i);
      if (genreMatch && genreMatch[1]) {
        data.category = decodeHtmlEntities(genreMatch[1]).trim();
      }
    }

    if (!data.title) {
      const titleMatch = html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i);
      if (titleMatch && titleMatch[1]) {
        const rawTitle = decodeHtmlEntities(titleMatch[1]).replace(/\s+/g, ' ').trim();
        data.title = rawTitle.replace(/\s*-\s*YouTube$/i, '').trim();
      }
    }
  }

  // If no YouTube signal was detected or no substantive information extracted, return null
  if (!hasYouTubeSignal || (!data.title && data.comments.length === 0 && !data.description)) {
    return null;
  }

  // 4. Assemble high-signal structured text
  const sections: string[] = [];

  if (data.title) {
    sections.push(`[동영상 제목] ${data.title}`);
  }

  const metaLine: string[] = [];
  if (data.channel) metaLine.push(`[채널] ${data.channel}`);
  if (data.category) metaLine.push(`[카테고리] ${data.category}`);
  if (metaLine.length > 0) {
    sections.push(metaLine.join(' | '));
  }

  if (data.description && !isGenericYouTubeDescription(data.description)) {
    sections.push(`[설명 / 상세 내용]\n${data.description}`);
  }

  if (data.comments.length > 0) {
    const commentsBlock = data.comments
      .map((c) => {
        const header = c.author ? `[주요 내용 / 댓글 (${c.author})]` : '[주요 내용 / 레시피 댓글]';
        return `${header}\n${c.text}`;
      })
      .join('\n\n');
    sections.push(commentsBlock);
  }

  const structuredText = sections.join('\n\n').trim();
  if (!structuredText) {
    return null;
  }

  const title = data.title || 'YouTube Video';
  const metaDescription = data.description || (data.comments[0]?.text.slice(0, 150) ?? '');

  return {
    title,
    url: fallbackUrl,
    metaDescription,
    content: structuredText,
    textContent: structuredText,
    extractionType: 'basic'
  };
}

/**
 * Extracts rich YouTube content from live DOM (for content script execution in browser tab).
 */
export function extractYouTubeFromDom(doc: Document, fallbackUrl: string = ''): ExtractedPagePayload | null {
  if (!doc) return null;

  // 1. Try extracting from in-DOM application/ld+json scripts
  const scripts = Array.from(doc.querySelectorAll('script[type="application/ld+json"]'));
  for (const script of scripts) {
    const content = script.textContent?.trim();
    if (!content) continue;
    try {
      const parsed = JSON.parse(content);
      const objects = Array.isArray(parsed) ? parsed : [parsed];
      for (const obj of objects) {
        if (obj && (obj['@type'] === 'VideoObject' || (Array.isArray(obj['@type']) && obj['@type'].includes('VideoObject')))) {
          const htmlSnippet = script.outerHTML;
          const extracted = extractYouTubeFromHtml(htmlSnippet, fallbackUrl);
          if (extracted) {
            const domTitle =
              doc.querySelector('h1.ytd-watch-metadata yt-formatted-string, yt-shorts-video-title-view-model, #title h1')?.textContent?.trim() ||
              doc.title.replace(/\s*-\s*YouTube$/i, '').trim();
            if (domTitle && extracted.title === 'YouTube Video') {
              extracted.title = domTitle;
            }
            return extracted;
          }
        }
      }
    } catch {
      // Ignore JSON parse errors
    }
  }

  // 2. Fallback: Parse whole DOM outerHTML
  const html = doc.documentElement?.outerHTML || '';
  if (html) {
    return extractYouTubeFromHtml(html, fallbackUrl);
  }

  return null;
}

/**
 * Extracts the canonical video id from any YouTube URL form (watch, shorts, embed, live, youtu.be).
 */
export function getYouTubeVideoId(url?: string): string | undefined {
  if (!url) return undefined;
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    const isYouTube =
      host === 'youtu.be' ||
      host.endsWith('.youtu.be') ||
      host === 'youtube.com' ||
      host.endsWith('.youtube.com') ||
      host === 'youtube-nocookie.com' ||
      host.endsWith('.youtube-nocookie.com');
    if (!isYouTube) return undefined;

    if (host.endsWith('youtu.be')) {
      const id = parsed.pathname.split('/').filter(Boolean)[0];
      return id || undefined;
    }

    const v = parsed.searchParams.get('v');
    if (v) return v;

    const pathMatch = parsed.pathname.match(/^\/(?:shorts|embed|live|v)\/([A-Za-z0-9_-]{6,})/);
    return pathMatch ? pathMatch[1] : undefined;
  } catch {
    return undefined;
  }
}

/**
 * True when both URLs address the same YouTube video despite different URL forms.
 *
 * Needed because the live-tab trigger in `BookmarkManager` compares the bookmarked node against the
 * active tab: a `youtube.com/shorts/<id>` tab and a `watch?v=<id>` bookmark are the same video but
 * compare unequal under the generic `normalizeUrl`, which silently disabled the live-tab branches
 * (auto-archive, AI analysis) for Shorts. Deliberately NOT folded into `normalizeUrl`: that function
 * feeds `generateDeterministicSyncId`, and changing it would reissue every existing `syncId`.
 */
export function isSameYouTubeVideo(urlA?: string, urlB?: string): boolean {
  const idA = getYouTubeVideoId(urlA);
  if (!idA) return false;
  return idA === getYouTubeVideoId(urlB);
}
