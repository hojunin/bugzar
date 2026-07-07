import { describe, expect, it } from 'vitest';
import { adfToText } from '../ReviewDrawer/utils';

// Mirrors the backend `jsonToBugAdf` shape (요약/사전조건/수행절차/…) so the
// editable preview reflects the real ticket structure.
const bugAdf = {
  type: 'doc',
  version: 1,
  content: [
    { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: '요약' }] },
    { type: 'paragraph', content: [{ type: 'text', text: '상품등록 > 구매 수량제한 탭 > 유효성 체크됨' }] },
    { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: '사전조건' }] },
    {
      type: 'bulletList',
      content: [
        {
          type: 'listItem',
          content: [{ type: 'paragraph', content: [{ type: 'text', text: 'https://admin.test/create' }] }],
        },
      ],
    },
    { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: '수행절차' }] },
    {
      type: 'orderedList',
      content: [
        { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: '탭 이동' }] }] },
        { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: '설정 안 함 체크' }] }] },
      ],
    },
    { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: '첨부' }] },
    {
      type: 'bulletList',
      content: [
        {
          type: 'listItem',
          content: [
            {
              type: 'paragraph',
              content: [
                { type: 'text', text: 'Replay: ' },
                { type: 'text', text: 'https://r/abc', marks: [{ type: 'link', attrs: { href: 'https://r/abc' } }] },
              ],
            },
          ],
        },
      ],
    },
  ],
};

describe('adfToText', () => {
  it('renders headings on their own line with numbered / bulleted lists', () => {
    expect(adfToText(bugAdf)).toBe(
      [
        '요약',
        '상품등록 > 구매 수량제한 탭 > 유효성 체크됨',
        '',
        '사전조건',
        '• https://admin.test/create',
        '',
        '수행절차',
        '1. 탭 이동',
        '2. 설정 안 함 체크',
        '',
        '첨부',
        '• Replay: https://r/abc',
      ].join('\n'),
    );
  });

  it('does not emit a leading blank line before the first heading', () => {
    expect(adfToText(bugAdf).startsWith('요약')).toBe(true);
  });

  it('flattens link text (label is shown, not the ADF node)', () => {
    expect(adfToText(bugAdf)).toContain('Replay: https://r/abc');
  });

  it('returns empty string for missing / non-doc input', () => {
    expect(adfToText(null)).toBe('');
    expect(adfToText(undefined)).toBe('');
    expect(adfToText({})).toBe('');
    expect(adfToText('nope')).toBe('');
  });
});
