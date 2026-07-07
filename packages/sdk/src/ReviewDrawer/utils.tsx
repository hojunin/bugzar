import type { ReactNode } from 'react';

/**
 * Render a Jira ADF doc to readable plain text for the editable Description
 * field — so the preview reflects the ticket's structure (section headings on
 * their own line, numbered / bulleted lists) instead of one run-on paragraph.
 * Headings get a blank line before them as a section separator.
 */
export function adfToText(adf: unknown): string {
  if (!adf || typeof adf !== 'object') return '';
  const root = adf as { content?: unknown[] };
  if (!Array.isArray(root.content)) return '';

  // Concatenate every text node inside an inline/block node (handles links).
  const inline = (node: unknown): string => {
    if (!node || typeof node !== 'object') return '';
    const n = node as { type?: string; text?: string; content?: unknown[] };
    if (n.type === 'text' && typeof n.text === 'string') return n.text;
    if (Array.isArray(n.content)) return n.content.map(inline).join('');
    return '';
  };

  const lines: string[] = [];
  const pushBlank = (): void => {
    if (lines.length && lines[lines.length - 1] !== '') lines.push('');
  };
  const pushItem = (item: unknown, prefix: string): void => {
    const n = item as { content?: unknown[] };
    const text = Array.isArray(n.content) ? n.content.map(inline).join(' ').trim() : '';
    lines.push(`${prefix}${text}`);
  };

  for (const block of root.content) {
    const n = block as { type?: string; content?: unknown[] };
    if (n.type === 'heading') {
      pushBlank();
      lines.push(inline(n));
    } else if (n.type === 'orderedList') {
      (n.content ?? []).forEach((it, i) => pushItem(it, `${i + 1}. `));
    } else if (n.type === 'bulletList') {
      (n.content ?? []).forEach((it) => pushItem(it, '• '));
    } else {
      // paragraph / codeBlock / unknown block — one flattened line.
      const text = inline(n);
      if (text) lines.push(text);
    }
  }
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

export const initials = (name: string): string => (name.trim()[0] ?? '?').toUpperCase();

/** Wrap the (case-insensitive) substring of `text` matching `query` in a <mark>. */
export function highlightMatch(text: string, query: string): ReactNode {
  const q = query.trim();
  if (!q) return text;
  const idx = text.toLowerCase().indexOf(q.toLowerCase());
  if (idx === -1) return text;
  return (
    <>
      {text.slice(0, idx)}
      <mark
        style={{
          background: 'rgba(59, 130, 246, 0.24)',
          color: 'inherit',
          borderRadius: 2,
        }}
      >
        {text.slice(idx, idx + q.length)}
      </mark>
      {text.slice(idx + q.length)}
    </>
  );
}
