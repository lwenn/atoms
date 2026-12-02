import { describe, expect, it } from 'vitest';
import {
  guessContentType,
  preparePublishedHtml,
  stripDevInspectorScript,
} from '../src/lib/publish/blob-helpers';

describe('Option B Blob publish helpers', () => {
  it('strips dev-only /atoms-inspector.js script tag from index.html', () => {
    const html = `<!doctype html>
<html>
  <head>
    <script src="/atoms-inspector.js"></script>
    <title>Test App</title>
  </head>
  <body><div id="root"></div></body>
</html>`;

    const stripped = stripDevInspectorScript(html);
    expect(stripped).not.toContain('atoms-inspector.js');
    expect(stripped).toContain('<title>Test App</title>');
  });

  it('strips relative ./atoms-inspector.js script tags with attributes', () => {
    const html = `<head><script defer src="./atoms-inspector.js"></script><meta charset="utf-8" /></head>`;
    expect(stripDevInspectorScript(html)).toBe(
      '<head><meta charset="utf-8" /></head>'
    );
  });

  it('guesses common static web content types accurately', () => {
    expect(guessContentType('index.html')).toBe('text/html; charset=utf-8');
    expect(guessContentType('assets/index-abc.js')).toBe(
      'application/javascript; charset=utf-8'
    );
    expect(guessContentType('assets/index-abc.css')).toBe(
      'text/css; charset=utf-8'
    );
    expect(guessContentType('logo.svg')).toBe('image/svg+xml');
    expect(guessContentType('archive.bin')).toBe('application/octet-stream');
  });

  it('injects Blob base href, storage shim, and strips dev inspector in preparePublishedHtml', () => {
    const raw = `<!doctype html>
<html>
  <head>
    <script src="/atoms-inspector.js"></script>
    <base href="/" />
    <title>Calc</title>
    <script type="module" src="./assets/index.js"></script>
  </head>
  <body><div id="root"></div></body>
</html>`;

    const prepared = preparePublishedHtml(
      raw,
      'https://abc.public.blob.vercel-storage.com/published/proj1/v2/index.html'
    );
    expect(prepared).not.toContain('atoms-inspector.js');
    expect(prepared).not.toContain('<base href="/" />');
    expect(prepared).toContain(
      '<base href="https://abc.public.blob.vercel-storage.com/published/proj1/v2/" />'
    );
    expect(prepared).toContain('window.localStorage');
    expect(prepared).toContain('<title>Calc</title>');
  });
});
