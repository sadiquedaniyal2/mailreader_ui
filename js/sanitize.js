// ─────────────────────────────────────────────────────────────
//  Safe rendering of HTML email bodies.
//
//  Three layers, so one mistake never becomes an exploit:
//   1. An allow-list sanitizer (below) removes scripts, event
//      handlers, forms, frames and dangerous URLs.
//   2. The result is shown in an <iframe sandbox> WITHOUT
//      allow-scripts, so nothing inside can run code.
//   3. A Content-Security-Policy inside the frame blocks every
//      network request except images the reader chose to show.
// ─────────────────────────────────────────────────────────────

const DROP = new Set(['script', 'noscript', 'iframe', 'frame', 'frameset', 'object', 'embed', 'applet', 'template', 'link', 'meta', 'base', 'svg', 'math', 'video', 'audio', 'source', 'track', 'canvas', 'input', 'button', 'select', 'textarea', 'option', 'optgroup', 'portal', 'dialog', 'title', 'head']);
const KEEP = new Set(['a', 'abbr', 'address', 'article', 'aside', 'b', 'bdi', 'bdo', 'big', 'blockquote', 'br', 'caption', 'center', 'cite', 'code', 'col', 'colgroup', 'dd', 'del', 'details', 'dfn', 'div', 'dl', 'dt', 'em', 'figcaption', 'figure', 'font', 'footer', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hr', 'i', 'img', 'ins', 'kbd', 'li', 'main', 'mark', 'nav', 'ol', 'p', 'pre', 'q', 's', 'samp', 'section', 'small', 'span', 'strike', 'strong', 'style', 'sub', 'summary', 'sup', 'table', 'tbody', 'td', 'tfoot', 'th', 'thead', 'time', 'tr', 'tt', 'u', 'ul', 'var', 'wbr', 'label', 'fieldset', 'legend']);
const ATTRS = new Set(['href', 'src', 'alt', 'title', 'width', 'height', 'align', 'valign', 'bgcolor', 'color', 'face', 'size', 'border', 'cellpadding', 'cellspacing', 'colspan', 'rowspan', 'style', 'class', 'dir', 'lang', 'start', 'type', 'datetime', 'background', 'span', 'nowrap', 'id']);

const REMOTE = /^\s*(https?:)?\/\//i;
const SAFE_IMG_DATA = /^data:image\/(png|gif|jpe?g|webp|bmp);base64,[a-z0-9+/=\s]+$/i;

function cleanUrl(value, kind, opts, stats) {
  const v = String(value).replace(/[\u0000-\u001F\u007F\s]+/g, '').trim();
  if (kind === 'href') {
    if (/^(https?:|mailto:|tel:)/i.test(v)) return v;
    if (/^#[\w-]*$/.test(v)) return v;
    return null;
  }
  // src / background
  if (SAFE_IMG_DATA.test(value)) return value;
  if (/^cid:/i.test(v)) return opts.cid?.(v.slice(4)) || null;
  if (REMOTE.test(v) && /^(https?:)?\/\//i.test(v)) {
    if (opts.showImages) return v.startsWith('//') ? 'https:' + v : v;
    stats.blocked++;
    return null;
  }
  return null;
}

function cleanCss(css, opts, stats) {
  let out = String(css)
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/@import[^;]*;?/gi, '')
    .replace(/expression\s*\(/gi, 'x(')
    .replace(/(-moz-binding|behavior)\s*:[^;}]*/gi, '')
    .replace(/javascript:/gi, '');
  out = out.replace(/url\(\s*(['"]?)(.*?)\1\s*\)/gi, (whole, _q, u) => {
    if (SAFE_IMG_DATA.test(u)) return whole;
    if (REMOTE.test(u)) {
      if (opts.showImages) return `url("${u.replace(/"/g, '')}")`;
      stats.blocked++;
      return 'none';
    }
    return 'none';
  });
  return out;
}

/**
 * Sanitize an HTML string.
 * @param {string} html
 * @param {{showImages?: boolean, cid?: (id:string)=>string|null}} opts
 * @returns {{ html: string, styles: string, blockedImages: number }}
 */
export function sanitizeEmail(html, opts = {}) {
  const stats = { blocked: 0 };
  const doc = new DOMParser().parseFromString(String(html || ''), 'text/html');
  const styles = [];

  // Collect <style> from anywhere (head included) before dropping head.
  doc.querySelectorAll('style').forEach((s) => { styles.push(cleanCss(s.textContent, opts, stats)); s.remove(); });

  const walk = (node) => {
    for (const child of [...node.childNodes]) {
      if (child.nodeType === 8) { child.remove(); continue; } // comments
      if (child.nodeType !== 1) continue;
      const tag = child.localName;
      if (DROP.has(tag)) { child.remove(); continue; }
      if (!KEEP.has(tag)) {
        // Unknown or unwanted wrapper (form, custom tags…): keep its text and children.
        walk(child);
        child.replaceWith(...child.childNodes);
        continue;
      }
      for (const attr of [...child.attributes]) {
        const name = attr.name.toLowerCase();
        if (!ATTRS.has(name)) { child.removeAttribute(attr.name); continue; }
        if (name === 'href' || name === 'src' || name === 'background') {
          const safe = cleanUrl(attr.value, name === 'href' ? 'href' : 'src', opts, stats);
          if (safe) child.setAttribute(name, safe); else child.removeAttribute(attr.name);
        } else if (name === 'style') {
          child.setAttribute('style', cleanCss(attr.value, opts, stats));
        } else if (name === 'id') {
          child.setAttribute('id', 'm-' + attr.value.replace(/[^\w-]/g, ''));
        }
      }
      if (tag === 'a') {
        child.setAttribute('target', '_blank');
        child.setAttribute('rel', 'noopener noreferrer nofollow');
      }
      if (tag === 'img' && !child.getAttribute('src')) {
        child.setAttribute('data-blocked', '');
      }
      walk(child);
    }
  };
  walk(doc.body);

  return { html: doc.body.innerHTML, styles: styles.join('\n'), blockedImages: stats.blocked };
}

/** Build the complete document for the sandboxed iframe. */
export function buildFrameDoc({ html, styles }, { showImages = false } = {}) {
  const img = showImages ? 'data: blob: https: http:' : 'data: blob:';
  const csp = `default-src 'none'; style-src 'unsafe-inline'; img-src ${img}; font-src data:${showImages ? ' https:' : ''}; form-action 'none'`;
  return '<!doctype html><html><meta charset="utf-8">'
    + `<meta http-equiv="Content-Security-Policy" content="${csp}">`
    + '<meta name="referrer" content="no-referrer">'
    + '<style>html{color-scheme:light}body{margin:0;padding:20px;font:15px/1.55 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Arial,sans-serif;color:#1a1a1a;background:#fff;overflow-wrap:anywhere}'
    + 'img{max-width:100%;height:auto}table{max-width:100%!important}pre{white-space:pre-wrap}'
    + 'img[data-blocked]{display:inline-block;min-width:24px;min-height:24px;background:repeating-linear-gradient(45deg,#f2f2f2 0 6px,#e8e8e8 6px 12px);border-radius:4px}'
    + '*{position:static!important}</style>'
    + `<style>${styles.replace(/<\/style/gi, '')}</style>`
    + `<body>${html}</body></html>`;
}

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

/** Escape plain text and turn bare http(s) links into safe anchors. */
export function linkify(text) {
  return esc(text).replace(/\bhttps?:\/\/[^\s<>"']+[^\s<>"'.,;:!?)]/g, (url) =>
    `<a href="${url}" target="_blank" rel="noopener noreferrer nofollow">${url}</a>`);
}
