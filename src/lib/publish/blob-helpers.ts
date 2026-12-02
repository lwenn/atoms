const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
};

export function guessContentType(filePath: string): string {
  const lower = filePath.toLowerCase();
  const dotIdx = lower.lastIndexOf('.');
  if (dotIdx === -1) return 'application/octet-stream';
  const ext = lower.slice(dotIdx);
  return CONTENT_TYPES[ext] ?? 'application/octet-stream';
}

export function stripDevInspectorScript(html: string): string {
  return html
    .replace(
      /<script\b[^>]*\bsrc\s*=\s*["']\.?\/atoms-inspector\.js["'][^>]*>\s*<\/script>\s*/gi,
      ''
    )
    .trimStart();
}

const OPAQUE_STORAGE_SHIM = `<script>(function(){function s(){var m=Object.create(null);return{getItem:function(k){return Object.prototype.hasOwnProperty.call(m,k)?m[k]:null;},setItem:function(k,v){m[String(k)]=String(v);},removeItem:function(k){delete m[String(k)];},clear:function(){m=Object.create(null);},key:function(i){return Object.keys(m)[i]||null;},get length(){return Object.keys(m).length;}};}try{void window.localStorage.length;}catch(_){try{Object.defineProperty(window,"localStorage",{value:s(),configurable:true});}catch(__){}}try{void window.sessionStorage.length;}catch(_){try{Object.defineProperty(window,"sessionStorage",{value:s(),configurable:true});}catch(__){}}})();</script>`;

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Prepares published Blob index.html for inline iframe serving:
 * - Strips dev-only atoms-inspector script
 * - Removes any existing <base> and injects <base href=".../vN/"> pointing to Blob CDN directory
 * - Injects an in-memory localStorage/sessionStorage shim for opaque-origin sandboxed iframes
 */
export function preparePublishedHtml(
  rawHtml: string,
  publishedUrl: string
): string {
  const cleaned = stripDevInspectorScript(rawHtml).replace(
    /<base\b[^>]*>\s*/gi,
    ''
  );
  const baseHref = publishedUrl.replace(/[^/]+(\?.*)?$/, '');
  const injection = `\n    <base href="${escapeHtmlAttr(baseHref)}" />\n    ${OPAQUE_STORAGE_SHIM}`;

  if (/<head\b[^>]*>/i.test(cleaned)) {
    return cleaned.replace(/<head\b[^>]*>/i, (match) => `${match}${injection}`);
  }
  return `<head>${injection}\n</head>${cleaned}`;
}
