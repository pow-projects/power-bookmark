import { describe, it, expect } from 'vitest';
import {
  isYouTubeUrl,
  extractYouTubeFromHtml,
  extractYouTubeFromDom
} from '../../src/lib/archive/youtube-extractor';
import { extractPagePayloadFromHtml } from '../../src/lib/archive/html-text-extractor';

describe('youtube-extractor (YouTube 쇼츠 및 영상 콘텐츠 추출기)', () => {
  describe('isYouTubeUrl', () => {
    it('다양한 YouTube URL 포맷을 정확히 식별한다', () => {
      expect(isYouTubeUrl('https://www.youtube.com/watch?v=NdrPaZOlXoQ')).toBe(true);
      expect(isYouTubeUrl('https://www.youtube.com/shorts/NdrPaZOlXoQ')).toBe(true);
      expect(isYouTubeUrl('https://youtu.be/NdrPaZOlXoQ')).toBe(true);
      expect(isYouTubeUrl('https://m.youtube.com/watch?v=abc')).toBe(true);
      expect(isYouTubeUrl('https://www.youtube-nocookie.com/embed/NdrPaZOlXoQ')).toBe(true);
    });

    it('YouTube가 아닌 일반 웹페이지 URL을 배제한다', () => {
      expect(isYouTubeUrl('https://example.com')).toBe(false);
      expect(isYouTubeUrl('https://notyoutube.com/watch?v=123')).toBe(false);
      expect(isYouTubeUrl('')).toBe(false);
      expect(isYouTubeUrl(undefined)).toBe(false);
      expect(isYouTubeUrl('invalid-url')).toBe(false);
    });
  });

  describe('extractYouTubeFromHtml', () => {
    it('application/ld+json (VideoObject 및 댓글) 포함 시 메타데이터와 댓글 내용을 추출한다', () => {
      const html = `
        <!DOCTYPE html>
        <html>
          <head>
            <title>원팬 기사식당 돼지불백 - YouTube</title>
            <script type="application/ld+json">
              {
                "@context": "https://schema.org",
                "@type": "VideoObject",
                "name": "원팬 기사식당 돼지불백",
                "description": "기사식당 스타일 원팬 돼지불백 레시피",
                "uploadDate": "2024-05-01",
                "comment": [
                  {
                    "@type": "Comment",
                    "text": "돼지 앞다리살 600g\\n진간장 5\\n설탕 3",
                    "author": {
                      "@type": "Person",
                      "name": "고기남자"
                    },
                    "upvoteCount": 240
                  }
                ]
              }
            </script>
          </head>
          <body>
            <div>Normal body content</div>
          </body>
        </html>
      `;

      const payload = extractYouTubeFromHtml(html, 'https://www.youtube.com/watch?v=NdrPaZOlXoQ');
      expect(payload).not.toBeNull();
      expect(payload?.title).toBe('원팬 기사식당 돼지불백');
      expect(payload?.textContent).toContain('돼지 앞다리살 600g');
      expect(payload?.textContent).toContain('앞다리살');
      expect(payload?.textContent).toContain('진간장');
      expect(payload?.textContent).toContain('설탕 3');
      expect(payload?.textContent).toContain('고기남자');
    });

    it('ytInitialPlayerResponse의 videoDetails 및 microformat 카테고리를 추출한다', () => {
      const html = `
        <!DOCTYPE html>
        <html>
          <head>
            <title>원팬 기사식당 돼지불백 - YouTube</title>
          </head>
          <body>
            <script>
              var ytInitialPlayerResponse = {
                "videoDetails": {
                  "title": "원팬 기사식당 돼지불백",
                  "author": "고기남자",
                  "shortDescription": "원팬 기사식당 돼지불백 레시피입니다. 간단하고 맛있게 만들 수 있습니다."
                },
                "microformat": {
                  "playerMicroformatRenderer": {
                    "category": "Howto & Style"
                  }
                }
              };
            </script>
          </body>
        </html>
      `;

      const payload = extractYouTubeFromHtml(html, 'https://www.youtube.com/watch?v=NdrPaZOlXoQ');
      expect(payload).not.toBeNull();
      expect(payload?.title).toBe('원팬 기사식당 돼지불백');
      expect(payload?.textContent).toContain('원팬 기사식당 돼지불백');
      expect(payload?.textContent).toContain('고기남자');
      expect(payload?.textContent).toContain('Howto & Style');
    });

    it('손상된 JSON이나 빈 문자열, YouTube 메타데이터가 없는 경우 에러 없이 null을 반환한다', () => {
      expect(extractYouTubeFromHtml('')).toBeNull();
      expect(extractYouTubeFromHtml('   ')).toBeNull();

      const malformedLdJson = `
        <html>
          <head>
            <script type="application/ld+json">
              { invalid json syntax here ...
            </script>
          </head>
        </html>
      `;
      expect(extractYouTubeFromHtml(malformedLdJson)).toBeNull();

      const nonYouTubeHtml = `
        <html>
          <head><title>General Page</title></head>
          <body><p>No video information here</p></body>
        </html>
      `;
      expect(extractYouTubeFromHtml(nonYouTubeHtml)).toBeNull();
    });
  });

  describe('extractYouTubeFromDom', () => {
    it('jsdom 환경에서 application/ld+json 스크립트 엘리먼트로부터 추출을 성공적으로 수행한다', () => {
      const doc = document.implementation.createHTMLDocument('YouTube Title');
      const script = doc.createElement('script');
      script.type = 'application/ld+json';
      script.textContent = JSON.stringify({
        '@context': 'https://schema.org',
        '@type': 'VideoObject',
        name: '원팬 기사식당 돼지불백',
        description: '초간단 돼지불백',
        comment: [
          {
            text: '돼지 앞다리살 600g\n진간장 5\n설탕 3',
            author: { name: '고기남자' }
          }
        ]
      });
      doc.head.appendChild(script);

      const payload = extractYouTubeFromDom(doc, 'https://www.youtube.com/watch?v=NdrPaZOlXoQ');
      expect(payload).not.toBeNull();
      expect(payload?.title).toBe('원팬 기사식당 돼지불백');
      expect(payload?.textContent).toContain('앞다리살');
      expect(payload?.textContent).toContain('진간장');
    });
  });

  describe('extractPagePayloadFromHtml과의 연동', () => {
    it('YouTube URL과 ld+json이 전달되면 댓글 내용이 포함된 YouTube payload를 반환한다', () => {
      const html = `
        <html>
          <head>
            <title>원팬 기사식당 돼지불백 - YouTube</title>
            <script type="application/ld+json">
              {
                "@type": "VideoObject",
                "name": "원팬 기사식당 돼지불백",
                "comment": [
                  {
                    "text": "돼지 앞다리살 600g\\n진간장 5\\n설탕 3",
                    "author": { "name": "고기남자" }
                  }
                ]
              }
            </script>
          </head>
          <body><p>Fallback body</p></body>
        </html>
      `;

      const payload = extractPagePayloadFromHtml(
        html,
        'https://www.youtube.com/watch?v=NdrPaZOlXoQ',
        'Fallback Title'
      );

      expect(payload.title).toBe('원팬 기사식당 돼지불백');
      expect(payload.textContent).toContain('앞다리살');
      expect(payload.textContent).toContain('진간장');
      expect(payload.content).toBe(payload.textContent);
    });

    it('일반 웹페이지 URL인 경우 기존의 일반 HTML 텍스트 추출 로직으로 정상 동작한다', () => {
      const html = `
        <html>
          <head>
            <title>My Blog Post</title>
            <meta name="description" content="A great programming blog post">
          </head>
          <body>
            <h1>Hello World</h1>
            <p>This is standard web content without YouTube features.</p>
          </body>
        </html>
      `;

      const payload = extractPagePayloadFromHtml(
        html,
        'https://myblog.com/posts/1',
        'Fallback Title'
      );

      expect(payload.title).toBe('My Blog Post');
      expect(payload.metaDescription).toBe('A great programming blog post');
      expect(payload.textContent).toContain('Hello World');
      expect(payload.textContent).toContain('This is standard web content');
    });
  });
});
