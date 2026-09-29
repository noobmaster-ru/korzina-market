// Разметка текстов документов (`legal_documents.body`, миграция 20260929190000) в HTML страниц
// лендинга: «## » — заголовок раздела, блок из строк «- » — список, остальное — абзац (переносы
// строк внутри абзаца сохраняются). Текст экранируется целиком: HTML в документах не бывает.

export function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function block(lines: readonly string[]): string {
  const [first = ''] = lines;
  if (first.startsWith('## ')) {
    const heading = `<h2>${escapeHtml(first.slice(3).trim())}</h2>`;
    const rest = lines.slice(1);
    return rest.length === 0 ? heading : `${heading}\n${block(rest)}`;
  }
  if (lines.every((line) => line.startsWith('- '))) {
    const items = lines.map((line) => `<li>${escapeHtml(line.slice(2).trim())}</li>`);
    return `<ul>${items.join('')}</ul>`;
  }
  return `<p>${lines.map(escapeHtml).join('<br>')}</p>`;
}

/** Текст документа → HTML: разделы, абзацы, списки. */
export function documentBodyHtml(body: string): string {
  return body
    .replaceAll('\r\n', '\n')
    .split(/\n{2,}/)
    .map((part) => part.split('\n').filter((line) => line.trim() !== ''))
    .filter((lines) => lines.length > 0)
    .map(block)
    .join('\n');
}
