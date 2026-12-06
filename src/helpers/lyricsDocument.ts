import { parseLrcLine } from "@/helpers/lrcParser";
import {
  estimateWords,
  estimatedSweepLength,
  karaokeSpans,
  paceLimit,
  paceSpans,
  revealKeys,
  splitWideWord,
  sungEnd,
  type KaraokeSpan,
  type KaraokeWord,
  type RevealKey,
} from "@/helpers/lyricsKaraoke";
import {
  extractParentheticalLanes,
  isRightToLeft,
  type LyricLane,
} from "@/helpers/lyricsLanes";
import type {
  MediaItemLyrics,
  MediaItemLyricsLine,
} from "@/plugins/api/interfaces";

/** One row of the lyrics sheet: a sung line or an instrumental break. */
export interface DisplayLine {
  time: number;
  text: string;
  isBreak: boolean;
  breakEnd?: number;
  end?: number | null;
  words?: KaraokeWord[] | null;
  spans?: KaraokeSpan[];
  keys?: RevealKey[];
  lanes?: LyricLane[];
  /** The line is read from the right, so its fill and alignment mirror. */
  rtl?: boolean;
  /** The timings are estimated from the line, not word-level lyrics. */
  estimated?: boolean;
}

export interface LyricsSource {
  plain?: string | null;
  lrc?: string | null;
  wordLyrics?: MediaItemLyrics[] | null;
  /** The player reports a precise clock, so word timings can drive the fill. */
  accurateTime: boolean;
  /** A podcast transcript is read, not sung, so it gets no musical styling. */
  transcript: boolean;
  /** The reader asked for a fill on line-synced lyrics. */
  estimatedSweep: boolean;
  karaoke: boolean;
}

/** How long the intro card may own the sheet at the start of a track. */
const INTRO_CARD_SECONDS = 5;
/** The last seconds before the first line belong to the countdown notes. */
const INTRO_BREAK_LEAD = 5;
/** Seconds of silence after a sung line that count as an instrumental break. */
const MIN_BREAK_DURATION = 5;
/** A line with its own timestamp, used to promote plain text into synced text. */
const LRC_TIMESTAMP = /\[\d+:\d+[.:]?\d*\]/;
/** LRC ID tags such as [ar:Artist], [ti:Title] or [#comment]. */
const LRC_METADATA = /^\[(?:[a-zA-Z#][a-zA-Z0-9_]*:[^\]]*|#[^\]]*)\]\s*$/;
/** An LRC file-wide timing correction in milliseconds. */
const LRC_OFFSET = /^\[offset:([+-]?\d+)\]\s*$/i;

/** Whether a text carries at least one LRC line timestamp. */
export function hasLrcTimestamps(text: string | null | undefined): boolean {
  return !!text && LRC_TIMESTAMP.test(text);
}

/** The word-level document the player can actually follow, if any. */
export function findWordDocument(
  documents: readonly MediaItemLyrics[] | null | undefined,
): MediaItemLyrics | undefined {
  return (
    documents?.find((doc) => (doc.kind ?? "main") === "main") ?? documents?.[0]
  );
}

/** Whether a document carries word timings rather than only line timings. */
export function hasWordTimings(document: MediaItemLyrics | undefined): boolean {
  return !!document?.lines.some((line) => line.words?.length);
}

/** When a line's own words end, leaving out timings beyond the line itself. */
export function lineSungEnd(line: DisplayLine): number {
  let end = sungEnd(line.end ?? null, line.words ?? []);
  for (const lane of line.lanes ?? []) {
    end = Math.max(end, sungEnd(lane.end ?? null, lane.words));
  }
  return end;
}

/**
 * Build the rows the sheet renders from whichever lyrics the track carries.
 *
 * Word-level documents win when the player has a precise clock. Otherwise the
 * LRC text is used, with line-synced lyrics optionally given an estimated fill.
 * A plain text lyric becomes a simple scrollable list.
 */
export function buildDisplayLines(source: LyricsSource): DisplayLine[] {
  const synced = source.lrc || "";
  const plain = source.plain || "";
  const document = findWordDocument(source.wordLyrics);
  const wordLines = document ? buildWordLines(document) : [];
  if (document && source.accurateTime && hasWordTimings(document)) {
    return addIntroBreak(addGapBreaks(wordLines), source);
  }
  // A word document also carries line starts. Use those timings over untimed
  // plain text, and keep showing the text without the fill on players without
  // a precise clock.
  const hasWordLineTimings = !!document?.lines.some(
    (line) =>
      line.start != null ||
      line.words?.some((word) => word.start != null) === true,
  );
  if (
    document &&
    !synced &&
    !hasLrcTimestamps(plain) &&
    (hasWordLineTimings || !plain)
  ) {
    return addIntroBreak(addGapBreaks(wordLines), source).map(stripWordTimings);
  }

  let text = "";
  let isLrc = false;

  if (synced) {
    text = synced;
    isLrc = true;
  } else if (hasLrcTimestamps(plain)) {
    text = plain;
    isLrc = true;
  } else if (plain) {
    text = plain;
  }

  if (isLrc) return addIntroBreak(buildLrcLines(text, source), source);
  if (text) {
    return text
      .split("\n")
      .filter((line) => line.trim())
      .map((line) => ({
        time: 0,
        text: line.trim(),
        isBreak: false,
        rtl: isRightToLeft(line.trim()),
      }))
      .filter((line) => line.text);
  }
  return [];
}

function buildLrcLines(text: string, source: LyricsSource): DisplayLine[] {
  const rawLines = text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  // [offset:] is file-wide metadata, so it applies to every line, even the
  // ones written before the tag itself.
  const offsetMs = rawLines.reduce((offset, line) => {
    const match = LRC_OFFSET.exec(line);
    return match ? Number(match[1]) : offset;
  }, 0);
  const offset = offsetMs / 1000;
  const parsed = rawLines
    .filter((line) => !LRC_METADATA.test(line))
    .map((line) => {
      const parsedLine = parseLrcLine(line);
      // A line with a timestamp gets the offset even when that timestamp is
      // exactly zero; an untimed line in the same file does not.
      const timed = LRC_TIMESTAMP.test(line);
      return {
        time: timed ? Math.max(0, parsedLine.time + offset) : parsedLine.time,
        text: parsedLine.text,
      };
    })
    .sort((left, right) => left.time - right.time);

  // An empty timestamped line is an authored break marker. Keep its own time,
  // so the notes start where the author put them.
  const breakMarkers = new Set(
    parsed
      .filter((line) => !line.text.trim() && line.time > 0)
      .map((line) => line.time),
  );
  const content = parsed.filter((line) => line.text.trim());

  const lines: DisplayLine[] = [];

  content.forEach((line, index) => {
    lines.push({
      time: line.time,
      text: line.text,
      rtl: isRightToLeft(line.text),
      isBreak: false,
    });
    const next = content[index + 1];
    if (!next) return;
    const marker = [...breakMarkers].find(
      (time) => time > line.time && time < next.time,
    );
    if (marker !== undefined && next.time - marker >= MIN_BREAK_DURATION) {
      lines.push({
        time: marker,
        text: "",
        isBreak: true,
        breakEnd: next.time,
      });
    }
  });

  const withBreaks = addGapBreaks(lines);
  // A transcript is read as prose, so "(laughs)" stays inline rather than
  // becoming a backing-vocal lane.
  if (!source.transcript) applyParentheticalLanes(withBreaks);
  applyEstimatedSweep(withBreaks, source);
  return withBreaks;
}

/** Drop the word timings of a document that can only be shown line by line. */
function stripWordTimings(line: DisplayLine): DisplayLine {
  return {
    ...line,
    words: null,
    spans: undefined,
    keys: undefined,
    estimated: undefined,
    lanes: line.lanes?.map((lane) => ({
      ...lane,
      words: [],
      spans: undefined,
      keys: undefined,
    })),
  };
}

/**
 * Build rows from a word-level document. A line without its own word timings
 * still shows, sung by the line clock. Lines of a second agent become backing
 * lanes under the lead line they answer.
 */
function buildWordLines(document: MediaItemLyrics): DisplayLine[] {
  const agents = document.agents ?? [];
  const named = agents.find((agent) => /^(main|lead)$/i.test(agent.role));
  let mainAgentId = named?.id ?? null;
  if (!mainAgentId && agents.length) {
    // No agent names the lead, so the one with the most lines is the lead.
    const counts = new Map<string, number>();
    for (const line of document.lines) {
      if (!line.agent_id) continue;
      counts.set(line.agent_id, (counts.get(line.agent_id) ?? 0) + 1);
    }
    mainAgentId =
      [...counts.entries()].sort((left, right) => right[1] - left[1])[0]?.[0] ??
      null;
  }
  const isLead = (line: MediaItemLyricsLine) =>
    !mainAgentId || !line.agent_id || line.agent_id === mainAgentId;
  const leadSource = document.lines.filter(isLead);
  const backingSource = mainAgentId
    ? document.lines.filter((line) => line.agent_id && !isLead(line))
    : [];

  const lines = leadSource
    .map((line, index) =>
      toDisplayLine(line, leadSource[index + 1]?.start ?? null, !line.agent_id),
    )
    .filter((line): line is DisplayLine => line !== null);

  for (const line of backingSource) {
    const backing = toDisplayLine(line, null, !line.agent_id);
    if (!backing) continue;
    const host =
      [...lines].reverse().find((lead) => lead.time <= backing.time) ??
      lines[0];
    if (!host) {
      lines.push(backing);
      continue;
    }
    host.lanes = host.lanes ?? [];
    host.lanes.push({
      text: backing.text,
      words: backing.words ?? [],
      start: backing.time,
      end: backing.end ?? null,
      position: 0,
      length: backing.text.length,
    });
  }
  lines.sort((left, right) => left.time - right.time);

  const pace = paceLimit(
    lines.flatMap((line) =>
      line.words ? [{ start: line.time, words: line.words }] : [],
    ),
  );
  for (const line of lines) {
    if (line.words?.length) {
      line.spans = paceSpans(
        karaokeSpans(line.time, line.words),
        line.words,
        pace,
      );
      line.keys = revealKeys(line.spans, line.words);
    }
    for (const lane of line.lanes ?? []) {
      if (!lane.words.length) continue;
      const start = lane.start ?? line.time;
      lane.spans = paceSpans(karaokeSpans(start, lane.words), lane.words, pace);
      lane.keys = revealKeys(lane.spans, lane.words);
    }
  }
  return lines;
}

function toDisplayLine(
  line: MediaItemLyricsLine,
  nextLineStart: number | null,
  extractParentheticals: boolean,
): DisplayLine | null {
  const normalized = normalizeWords(line, nextLineStart);
  const text = line.text || normalized.map((word) => word.text).join("");
  // A line with an explicit agent already has its backing vocals as their own
  // line, so its combined fallback text must not be split into lanes again.
  const extracted = extractParentheticals
    ? extractParentheticalLanes(text, normalized)
    : { text, words: normalized, lanes: [] };
  const time = line.start ?? extracted.words[0]?.start ?? null;
  if (time === null || (!extracted.text.trim() && !extracted.words.length)) {
    return null;
  }
  return {
    time,
    end: line.end ?? null,
    text: extracted.text,
    words: extracted.words.length ? extracted.words : null,
    lanes: extracted.lanes,
    rtl: isRightToLeft(extracted.text),
    isBreak: false,
  };
}

// A word without an end lasts until the next word, the line end, or the next
// line when the source does not provide one.
function normalizeWords(
  line: MediaItemLyricsLine,
  nextLineStart: number | null,
): KaraokeWord[] {
  const source = line.words ?? [];
  return source.flatMap((word, index) => {
    const previous = source[index - 1];
    const start =
      word.start ?? previous?.end ?? line.start ?? nextLineStart ?? 0;
    const end =
      word.end ??
      source[index + 1]?.start ??
      line.end ??
      nextLineStart ??
      start + 0.5;
    return splitWideWord({ text: word.text, start, end: Math.max(start, end) });
  });
}

// A song that opens with a long instrumental gets the same countdown notes as
// a break between lines. The card only keeps the first few seconds, and never
// takes the last few before the first line away from the notes.
function addIntroBreak(
  lines: DisplayLine[],
  source: LyricsSource,
): DisplayLine[] {
  const first = lines[0];
  if (source.transcript || !first || first.isBreak) return lines;
  const start = Math.min(
    INTRO_CARD_SECONDS,
    Math.max(0, first.time - INTRO_BREAK_LEAD),
  );
  if (first.time - start < MIN_BREAK_DURATION) return lines;
  return [
    {
      time: start,
      text: "",
      isBreak: true,
      breakEnd: first.time,
    },
    ...lines,
  ];
}

// A gap of five seconds or more after a line has actually been sung is an
// instrumental passage, even if the LRC carries no empty timestamped line for
// it. The gap starts at the last sung word, never at the line's start, so the
// notes do not overlap a held line.
function addGapBreaks(lines: DisplayLine[]): DisplayLine[] {
  const withBreaks: DisplayLine[] = [];
  lines.forEach((line, index) => {
    withBreaks.push(line);
    if (line.isBreak) return;
    const next = lines[index + 1];
    if (!next || next.isBreak) return;
    // Without word timings or an explicit end there is no way to tell a held
    // line from an instrumental gap, so only authored break markers apply.
    const timed = line.words?.length || line.lanes?.length || line.end != null;
    if (!timed) return;
    const end = lineSungEnd(line);
    if (next.time - end < MIN_BREAK_DURATION) return;
    withBreaks.push({
      time: end,
      text: "",
      isBreak: true,
      breakEnd: next.time,
    });
  });
  return withBreaks;
}

// Lyrics often carry a backing vocal in parentheses inside the lead line. Lift
// it out and draw it as a quieter lane instead of letting it read as lead.
function applyParentheticalLanes(lines: DisplayLine[]) {
  for (const line of lines) {
    if (line.isBreak || !line.text.trim()) continue;
    const extracted = extractParentheticalLanes(line.text);
    line.text = extracted.text;
    line.rtl = isRightToLeft(extracted.text);
    if (extracted.lanes.length) line.lanes = extracted.lanes;
  }
}

// Line-synced lyrics carry no word timings. When the reader asks for it, give
// each line a synthetic set of words spread over its own duration, so the same
// sweep can fill it. Nothing here claims word accuracy: the motion is skipped
// and only the fill runs.
function applyEstimatedSweep(lines: DisplayLine[], source: LyricsSource) {
  if (!source.karaoke || !source.estimatedSweep || source.transcript) return;
  lines.forEach((line, index) => {
    if (line.isBreak || !line.text.trim()) return;
    const nextTime = lines[index + 1]?.time;
    const gap = nextTime === undefined ? 0 : nextTime - line.time;
    const duration = estimatedSweepLength(line.text, gap);
    if (duration <= 0) return;
    const end = line.time + duration;
    const words = estimateWords(line.text, line.time, end);
    if (!words.length) return;
    line.words = words;
    line.spans = karaokeSpans(line.time, words);
    line.keys = revealKeys(line.spans, words);
    // Give a parenthetical lane its own share of the line's estimated time,
    // from where the span sat in the text to where it ended. A lane that
    // carries its own time, like a second agent's line, keeps it.
    for (const lane of line.lanes ?? []) {
      if (lane.words.length) continue;
      const total = Math.max(1, lane.length);
      const from = lane.start ?? line.time + (duration * lane.position) / total;
      const to =
        lane.start !== null
          ? (lane.end ?? from + estimatedSweepLength(lane.text, 0))
          : line.time +
            (duration * (lane.position + [...lane.text].length)) / total;
      const laneWords = estimateWords(
        lane.text,
        from,
        Math.max(from + 0.1, Math.min(end, to)),
      );
      if (!laneWords.length) continue;
      lane.words = laneWords;
      lane.start = laneWords[0].start;
      lane.end = laneWords[laneWords.length - 1].end;
      lane.spans = karaokeSpans(lane.start, laneWords);
      lane.keys = revealKeys(lane.spans, laneWords);
    }
    line.end = end;
    line.estimated = true;
  });
}
