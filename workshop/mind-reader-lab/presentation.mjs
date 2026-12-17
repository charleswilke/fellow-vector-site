// Keep page changes under the facilitator's control, including after a refresh.
function pages(text) {
  const result = [];
  const normalized = text.replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n');
  const lines = [];
  let line = '';
  // Budget for line breaks as well as long paragraphs. Keep words intact where possible.
  for (const word of normalized.split(/(\n|[^\S\n]+)/u)) {
    if (word === '\n' || (line && line.length + word.length > 40)) {
      lines.push(line.trimEnd());
      line = '';
    }
    if (word === '\n' || (!line && !word.trim())) continue;
    for (const character of word) {
      if (line.length >= 40) {
        lines.push(line);
        line = '';
      }
      line += character;
    }
  }
  lines.push(line);
  if (lines.length <= 8) return [normalized];
  while (lines.length) {
    const page = lines.splice(0, 8).join('\n').trim();
    if (page) result.push(page);
  }
  return result;
}

export function comparison(entry) {
  const bare = pages(entry.bareOutput);
  const rich = pages(entry.richOutput);
  return {
    mode: 'example',
    id: entry.id,
    taskLabel: entry.taskLabel,
    page: 0,
    pageCount: Math.max(bare.length, rich.length),
    revealed: false,
    hasObservation: Boolean(entry.observation),
    project() {
      return {
        taskLabel: entry.taskLabel,
        bareOutput: bare[this.page] ?? '',
        richOutput: rich[this.page] ?? '',
        page: this.page,
        pageCount: this.pageCount,
        observation: this.revealed ? entry.observation : '',
      };
    },
  };
}
