const ACRONYMS = {
  CORS: "cross-origin resource sharing (CORS)",
  BYOK: "bring your own key (BYOK)",
  MCP: "Model Context Protocol (MCP)",
  HOCON: "HOCON config",
  PII: "personal information",
};
const MARKDOWN_LINK = /!?\[([^\]\n]+)\]\((?:<https?:\/\/[^\s<>]+>|https?:\/\/(?:[^\s()<>]|\([^\s()]*\))+)(?:[ \t]+(?:"[^"\n]*"|'[^'\n]*'|\([^)\n]*\)))?[ \t]*\)/gi;

function speakUrl(match) {
  const trailing = match.match(/[.,!?;:)\]}]+$/)?.[0] ?? "";
  const address = match.slice(0, match.length - trailing.length);
  try {
    return `link to ${new URL(address).hostname}${trailing}`;
  } catch {
    return `link${trailing}`;
  }
}

function cleanForSpeech(text) {
  const expanded = new Set();
  return text
    .replace(MARKDOWN_LINK, "$1")
    .replace(/<(https?:\/\/[^\s<>]+)>/gi, "$1")
    .replace(/^[ \t]*>+[ \t]*/gm, "")
    .replace(/^[ \t]*(?:`{3,}|~{3,})[ \t]*[\w.+-]*[ \t]*\r?$/gm, "")
    .replace(/^[ \t]*(?:#{1,6}|[-*+]|\d+[.)])[ \t]+/gm, "")
    .replace(/[`*]+/g, "")
    .replace(/(?<!\w)_{1,3}(?=\S)|(?<=\S)_{1,3}(?!\w)/g, "")
    .replace(/\bhttps?:\/\/[^\s<>"`]+/gi, speakUrl)
    .replace(/\b(?:CORS|BYOK|MCP|HOCON|PII)\b/g, acronym => {
      if (expanded.has(acronym)) return acronym;
      expanded.add(acronym);
      return ACRONYMS[acronym];
    });
}

function spokenSentences(text, wordLimit) {
  const sentences = [];
  for (const clause of text.split(/(?<=[.!?;:])\s+|\r?\n+/)) {
    const words = clause.match(/\S+/g) ?? [];
    for (let offset = 0; offset < words.length; offset += wordLimit) {
      const sentence = words.slice(offset, offset + wordLimit).join(" ");
      sentences.push(/[.!?](?:["')\]]*)$/.test(sentence)
        ? sentence
        : `${sentence.replace(/[,;:]+$/, "")}.`);
    }
  }
  return sentences;
}

export function formatForSpeech(text, options = {}) {
  if (typeof text !== "string" || !text.trim()) {
    return { ok: false, reason: "Text is required for speech formatting.", field: "text" };
  }

  const requestedLimit = Number(options.maxWordsPerSentence ?? 20);
  const wordLimit = Number.isNaN(requestedLimit) ? 20 : Math.floor(Math.min(35, Math.max(8, requestedLimit)));
  const sentences = spokenSentences(cleanForSpeech(text), wordLimit);
  const spokenText = sentences.join(" ");
  const spokenSummary = (sentences.slice(0, 3).join(" ").match(/\S+/g) ?? []).slice(0, 60).join(" ");
  const wordCount = spokenText.match(/\S+/g)?.length ?? 0;
  const syntaxCount = text.match(/https?:\/\/|[`*_#]+|^[ \t]*(?:[-+]|\d+[.)])[ \t]+/gim)?.length ?? 0;
  const cognitiveLoadScore = Math.min(100,
    Math.round(wordCount / 4) + Math.min(30, syntaxCount * 5) + Math.max(0, sentences.length - 8) * 4);

  return {
    ok: true,
    sentences,
    spokenText,
    spokenSummary,
    wordCount,
    estimatedSeconds: Math.max(1, Math.round(wordCount / 2.4)),
    cognitiveLoadScore,
  };
}
