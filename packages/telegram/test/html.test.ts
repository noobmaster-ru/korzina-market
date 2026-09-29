import { describe, expect, it } from 'vitest';
import { checkTelegramHtml, escapeHtml } from '../src/index.ts';

const messages = (source: string) => checkTelegramHtml(source).issues.map((issue) => issue.message);

describe('checkTelegramHtml: разметка Bot API «HTML style»', () => {
  it('принимает все теги Bot API с их атрибутами', () => {
    const source = [
      '<b>ж</b> <strong>ж</strong> <i>к</i> <em>к</em> <u>п</u> <ins>п</ins>',
      '<s>з</s> <strike>з</strike> <del>з</del>',
      '<span class="tg-spoiler">с</span> <tg-spoiler>с</tg-spoiler>',
      '<a href="https://t.me/+abc">ссылка</a> <a href="tg://user?id=1">упоминание</a>',
      '<code>код</code> <pre>блок</pre> <pre><code class="language-ts">ts</code></pre>',
      '<blockquote>цитата</blockquote> <blockquote expandable>под катом</blockquote>',
      '<tg-emoji emoji-id="5368324170671202286">👍</tg-emoji>',
      '<b>жир <i>курсив <u>подчёркнутый</u></i></b>',
    ].join('\n');
    expect(messages(source)).toEqual([]);
  });

  it('длина — текст без тегов с раскрытыми сущностями, как считает Telegram', () => {
    const check = checkTelegramHtml('<b>1 &lt; 2</b> &amp; &quot;3&quot; &#128077; &#x1F44D;');
    expect(check.issues).toEqual([]);
    expect(check.text).toBe('1 < 2 & "3" 👍 👍');
    // UTF-16: 13 знаков и два эмодзи по две единицы, как считает Telegram.
    expect(check.text.length).toBe(17);
  });

  it('неподдержанный тег, атрибут, ссылка и span', () => {
    expect(messages('<p>абзац</p>')).toEqual([
      'тег <p> не поддерживается Telegram',
      'тег <p> не поддерживается Telegram',
    ]);
    expect(messages('<b class="x">ж</b>')).toEqual(['у <b> нет атрибута class']);
    expect(messages('<a>без ссылки</a>')).toEqual(['<a> без href']);
    expect(messages('<a href="ftp://x">x</a>')).toEqual([
      'ссылка «ftp://x» должна начинаться с https:// или tg://',
    ]);
    expect(messages('<a href=https://x>x</a>')).toEqual(['не разобрать атрибуты <a>']);
    expect(messages('<span>x</span>')).toEqual(['<span> допустим только с class="tg-spoiler"']);
    expect(messages('<blockquote expandable="1">x</blockquote>')).toEqual([
      'expandable у <blockquote> пишется без значения',
    ]);
    expect(messages('<tg-emoji>👍</tg-emoji>')).toEqual(['<tg-emoji> без emoji-id']);
  });

  it('вложенность: незакрытые, перепутанные, лишние закрывающие; запреты Telegram', () => {
    expect(messages('<b>жир')).toEqual(['<b> не закрыт']);
    expect(messages('ж</b>')).toEqual(['</b> без открывающего тега']);
    expect(messages('<b><i>x</b></i>')).toEqual([
      '</b> закрывает <i>: теги перепутаны',
      '</i> без открывающего тега',
    ]);
    expect(messages('<code><b>x</b></code>')).toEqual(['внутри <code> разметка не поддерживается']);
    expect(messages('<pre><b>x</b></pre>')).toEqual(['внутри <pre> разметка не поддерживается']);
    expect(messages('<code class="language-js">x</code>')).toEqual([
      'язык (class="language-…") указывается только у <code> внутри <pre>',
    ]);
    expect(messages('<a href="https://a"><a href="https://b">x</a></a>')).toEqual([
      '<a> не может быть внутри другого <a>',
    ]);
  });

  it('«голые» < > & и неподдержанные сущности', () => {
    expect(messages('1 < 2')).toEqual(['символ < пишется как &lt;']);
    expect(messages('2 > 1')).toEqual(['символ > пишется как &gt;']);
    expect(messages('Tom & Jerry')).toEqual(['символ & пишется как &amp;']);
    expect(messages('&nbsp;')).toEqual([
      'сущность &nbsp; не поддерживается: только &lt; &gt; &amp; &quot; и числовые',
    ]);
    expect(messages('<b>1 < 2</b>')).toEqual(['символ < пишется как &lt;']);
  });

  it('позиция ошибки — смещение в исходнике', () => {
    const [issue] = checkTelegramHtml('ok\n<p>').issues;
    expect(issue?.offset).toBe(3);
  });
});

describe('escapeHtml', () => {
  it('подставленное значение остаётся текстом', () => {
    const escaped = escapeHtml('<b>"Tom & Jerry"</b>');
    expect(escaped).toBe('&lt;b&gt;&quot;Tom &amp; Jerry&quot;&lt;/b&gt;');
    expect(checkTelegramHtml(escaped)).toEqual({ issues: [], text: '<b>"Tom & Jerry"</b>' });
  });
});
