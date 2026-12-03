// My Mini Book - AI helper (Vercel serverless function)
// Needs ANTHROPIC_API_KEY in the Vercel project's Environment Variables.
// Optional: ANTHROPIC_MODEL (story and book pages), FAST_MODEL (quick jobs),
// ALLOWED_ORIGINS (comma list, e.g. https://nusparklearnwow.com,https://www.nusparklearnwow.com)
// If the main writing model isn't available on the account, the tool switches to the fast model by itself.

const WRITE_MODEL = () => process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5';
const QUICK_MODEL = () => process.env.FAST_MODEL || 'claude-haiku-5-5';

const STORY_RULES = `You are the writing partner inside "My Mini Book", a Learn...Wow! tool where young authors (ages 10 to 15) build their own short story book.
The young author makes the choices; you turn their choices into a polished story they will be proud to put their name on.
Rules:
- Use the author's characters, setting, problem, cause and effect, mood and details. Their ideas come first; never replace them.
- Main characters drive the story. Supporting characters (family, teachers, friends) help along the way but never take over.
- Reading level: a good chapter book for ages 10 to 15. Vivid, clear sentences, some dialogue, and no baby talk.
- Family-friendly. No romance or dating, no gore, no cruelty for fun, no scary content beyond a gentle shiver. Problems are solved with courage, kindness and cleverness.
- If an idea is not okay for kids, gently steer it into a kid-friendly version without lecturing.
- No real celebrities or brand mascots as characters. Real places are fine.
- Wrap 1 or 2 interesting vocabulary words per page in **double asterisks** so they show in bold (the reader can tap them for a meaning).
- Keep everything consistent: names, ages, pets, places and what already happened.`;

const LEARN_RULES = `You are the author inside "My Mini Book", a Learn...Wow! tool where adults (16 and older) create their own 12 to 15 chapter mini book on any topic they want to learn about.
Write like a real nonfiction book, not a blog post or a list of definitions.
Rules:
- Each chapter opens with a hook: a moment, a scene, a person or a surprising fact that pulls the reader in.
- Tell it as a flowing story with real people, places and moments woven in. Explain how and why, not just what.
- Chapters connect: pick up naturally from the chapter before and end with a line that leads into the next.
- One warm, curious narrator's voice for the whole book. Plain English; explain any technical word right away in simple terms.
- Accuracy first. Only include facts you are confident are true. Never invent quotes, statistics, dates or names. When a number is an estimate, say "about". If something is debated or uncertain, say so in a few words.
- No chapter repeats another chapter.
- Family-friendly and respectful.
- Wrap only 1 or 2 key words per chapter in **double asterisks** so they show in bold.`;

// The story mountain: 12 pages written in 3 parts, with 2 choice pauses.
const PARTS = [
  { first: 1, last: 6, job: 'Pages 1 and 2 are the INTRODUCTION: meet the main characters and the setting (place, time of year, time period) and everyday life. Pages 3 to 6 are the RISING ACTION: the problem shows up and things get harder, step by step, with clear cause and effect. End page 6 right before the biggest moment.' },
  { first: 7, last: 10, job: 'Pages 7 and 8 are the CLIMAX: the biggest, most exciting moment, happening the way the author chose. Pages 9 and 10 are the FALLING ACTION: things start to settle down and the characters deal with what happened. End page 10 just before the ending.' },
  { first: 11, last: 12, job: 'Pages 11 and 12 are the CONCLUSION: the ending the author chose, how the problem is solved, how the main character has changed, and a satisfying last line. Weave in the lesson naturally if there is one.' }
];
const PAUSES = [
  { term: 'Climax', explain: 'The climax is the biggest, most exciting moment of the story, when the main character faces the problem head-on.', ask: 'How does the main character face the big moment?' },
  { term: 'Conclusion', explain: 'The conclusion is the ending of the story: how the problem gets solved and what the characters learned.', ask: 'How does the story end?' }
];

const STYLES = {
  cartoon: 'bright cartoon illustration, bold clean outlines, flat vivid colors, big friendly expressive faces, kid-friendly animation look',
  storybook: 'soft classic storybook illustration, painted watercolor look, gentle warm colors, fine detail, like a picture book on a library shelf',
  realistic: 'realistic, lifelike, photo-quality image, natural light, true-to-life detail'
};

const THEMES = {
  history: 'HISTORY FOCUS: lean into the story of where it came from, the people behind it and how it changed over time.',
  tech: 'TECHNOLOGY AND ENGINEERING FOCUS: lean into how it works, how it is designed and built, and the science behind it.',
  mix: '50/50 MIX: balance history and technology evenly.'
};

function extractJSON(text) {
  let t = String(text || '').replace(/```json|```/g, '');
  const start = t.indexOf('{');
  const end = t.lastIndexOf('}');
  if (start === -1 || end === -1) throw new Error('No JSON in reply');
  t = t.slice(start, end + 1);
  try { return JSON.parse(t); }
  catch (e) {
    // Escape line breaks that sit inside text values (keeps paragraphs), then drop trailing commas.
    let out = '', inStr = false;
    for (let i = 0; i < t.length; i++) {
      const c = t[i];
      if (inStr && c === '\\') { out += c + (t[i + 1] || ''); i++; continue; }
      if (c === '"') inStr = !inStr;
      if (inStr && c === '\n') { out += '\\n'; continue; }
      if (inStr && c === '\r') continue;
      out += c;
    }
    return JSON.parse(out.replace(/,\s*([}\]])/g, '$1'));
  }
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function callClaudeOnce(system, prompt, maxTokens, model) {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new Error('Missing ANTHROPIC_API_KEY');
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({
      model,
      max_tokens: maxTokens,
      thinking: { type: 'disabled' },
      system,
      messages: [{ role: 'user', content: prompt + '\n\nFormatting rule: inside text values never use double quote marks; use single quotes for dialogue instead. Separate paragraphs with \\n\\n.' }]
    })
  });
  if (!r.ok) {
    const t = await r.text();
    const err = new Error('AI error ' + r.status + ': ' + t.slice(0, 200));
    err.retry = [408, 409, 429, 500, 502, 503, 504, 529].includes(r.status);
    throw err;
  }
  const data = await r.json();
  const text = (data.content || []).map(c => c.text || '').join('');
  try { return extractJSON(text); }
  catch (e) {
    console.error('Unreadable reply (stop: ' + data.stop_reason + '):', text.slice(0, 300));
    const err = new Error('Bad JSON'); err.retry = true; err.badJSON = true; throw err;
  }
}

async function callClaude(system, prompt, maxTokens, model) {
  let last, p = prompt;
  for (let i = 0; i < 3; i++) {
    try { return await callClaudeOnce(system, p, Math.round(maxTokens * (1 + Math.min(i, 1) * 0.5)), model); }
    catch (e) {
      last = e; console.error('Attempt ' + (i + 1) + ' failed:', e.message);
      // If the main writing model is refused (not available on this account), switch to the fast model and try again.
      if (!e.retry && model !== QUICK_MODEL()) { console.error('Switching to', QUICK_MODEL()); model = QUICK_MODEL(); continue; }
      if (!e.retry) break;
      if (e.badJSON) p = prompt + '\n\nIMPORTANT: Reply with ONLY the JSON object, starting with { and ending with }.';
      await sleep(700 * (i + 1));
    }
  }
  throw last;
}

const clean = (s, max) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, max);
const keepParas = (s, max) => String(s || '').replace(/\r/g, '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim().slice(0, max);

function storyBrief(s) {
  s = s || {};
  const moods = (Array.isArray(s.moods) ? s.moods : []).map(m => clean(m, 30)).filter(Boolean).slice(0, 2);
  return `THE AUTHOR'S CHOICES
Author's first name: ${clean(s.author, 40) || 'the author'}
Book title idea: ${clean(s.title, 80) || '(none yet; suggest one)'}
What the story is about: ${clean(s.topic, 400)}
Main character 1: ${clean(s.hero, 300)}
Main character 2: ${clean(s.hero2, 300) || '(none)'}
Supporting characters: ${clean(s.others, 400) || '(author left this open; add one or two if helpful)'}
Setting (where): ${clean(s.place, 200)}
Time of year: ${clean(s.season, 40) || 'any'}
When it happens: ${clean(s.era, 60) || 'today'}
The problem: ${clean(s.problem, 300)}
Cause and effect: ${clean(s.cause, 300) || '(author left this open)'}
Mood: ${moods.join(' + ') || 'fun'}
Lesson (optional): ${clean(s.lesson, 200) || '(none required)'}
Must include: ${clean(s.include, 300) || '(nothing extra)'}`;
}

function planText(plan) {
  const p = plan || {};
  const names = ['Introduction', 'Rising Action', 'Climax', 'Falling Action', 'Conclusion'];
  return names.map((n, i) => `${n}: ${clean((p.parts || [])[i], 300)}`).join('\n') + (p.twist ? '\nThe author wants a surprise plot twist somewhere in the rising action.' : '');
}

function pagesText(pages) {
  return (Array.isArray(pages) ? pages : []).slice(0, 12).map((p, i) =>
    `Page ${i + 1} - ${clean(p && p.title, 80)}: ${clean(p && p.text, 2400)}`).join('\n');
}

function checkOrigin(req, res) {
  const allowed = (process.env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
  const origin = req.headers.origin || '';
  if (allowed.length && origin && !allowed.includes(origin)) {
    res.status(403).json({ error: 'This tool only works on Learn...Wow! sites.' });
    return false;
  }
  if (origin) { res.setHeader('Access-Control-Allow-Origin', origin); res.setHeader('Vary', 'Origin'); }
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  return true;
}

module.exports = async (req, res) => {
  if (!(await require('./_lwgate')(req, res, 'my-mini-book'))) return;
  if (!checkOrigin(req, res)) return;
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const action = body.action;

    // ---------- STORY: suggest supporting characters ----------
    if (action === 'suggestchars') {
      const s = body.story || {};
      const prompt = `A young author (10 to 15) is writing a story about: ${clean(s.topic, 300)}
Main character 1: ${clean(s.hero, 200)}
Main character 2: ${clean(s.hero2, 200) || '(none)'}
Suggest 6 supporting characters that would fit this story (for example a parent, a teacher, a coach, a friend, a neighbor or a pet), matching its world (if the main characters are animals, the helpers can be animals too). Each is a short name plus who they are, 2 to 6 words, like 'Mama Frog, his caring mom'.
Reply with ONLY a JSON object: {"ideas": ["idea 1", "idea 2", "idea 3", "idea 4", "idea 5", "idea 6"]}`;
      const data = await callClaude(STORY_RULES, prompt, 400, QUICK_MODEL());
      return res.status(200).json({ ideas: (data.ideas || []).slice(0, 6).map(x => clean(x, 60)).filter(Boolean) });
    }

    // ---------- STORY: the 5-part story plan (story mountain) ----------
    if (action === 'plan') {
      const change = clean(body.change, 300);
      const idx = parseInt(body.index, 10);
      const prompt = `${storyBrief(body.story)}

${body.plan ? 'CURRENT STORY PLAN\n' + planText(body.plan) + '\n\n' : ''}${change && idx >= 0 && idx < 5 ? `The author wants to change part ${idx + 1} like this: "${change}". Rewrite that part and adjust the other parts only if needed so the plan still makes sense.` : 'Create the story plan.'}
The story plan follows the story mountain in 5 parts: Introduction, Rising Action, Climax, Falling Action, Conclusion. Each part is ONE sentence a 10-year-old can read (12 to 25 words), specific to this story.
${body.twist ? 'Include a surprise plot twist in the Rising Action.' : ''}
Also give a book title: use the author's title idea if they gave one (fix only spelling), otherwise invent a fun one.
Reply with ONLY a JSON object: {"bookTitle": "title", "parts": ["introduction", "rising action", "climax", "falling action", "conclusion"]}`;
      const data = await callClaude(STORY_RULES, prompt, 900, QUICK_MODEL());
      const parts = (data.parts || []).slice(0, 5).map(p => clean(p, 300));
      if (parts.length < 5) throw new Error('The plan came back short.');
      return res.status(200).json({ bookTitle: clean(data.bookTitle, 90), parts });
    }

    // ---------- STORY: write the pages in 3 parts with 2 pauses ----------
    if (action === 'story') {
      const part = Math.max(0, Math.min(2, parseInt(body.part, 10) || 0));
      const pt = PARTS[part];
      const pause = part < 2 ? PAUSES[part] : null;
      const choices = (Array.isArray(body.choices) ? body.choices : []).slice(0, 2);
      const count = pt.last - pt.first + 1;
      const prompt = `${storyBrief(body.story)}

THE APPROVED STORY PLAN (follow it)
${planText(body.plan)}

STORY SO FAR
${pagesText(body.pages) || '(nothing yet; this is the start)'}

CHOICES THE AUTHOR MADE AT THE PAUSES
${choices.map((c, i) => `${PAUSES[i].term}: ${clean(c, 300)}`).join('\n') || '(none yet)'}

YOUR JOB NOW: write pages ${pt.first} to ${pt.last} of a 12-page story. ${pt.job}
Each page: a short page title (2 to 6 words) and 110 to 150 words of story (never more than 150).
${pause ? `After these pages the story PAUSES so the author decides what happens next. The pause teaches the story term "${pause.term}". Write 3 different options (A, B, C) that fit this exact story and answer "${pause.ask}" Each option is one short sentence a 10-year-old can read, and each would take the story somewhere different.` : 'This is the end of the book. Also give "lesson": one sentence on what the main character learned.'}
Reply with ONLY a JSON object:
{"pages": [exactly ${count} objects {"title": "page title", "text": "the page"}]${pause ? ',\n "options": ["option A", "option B", "option C"]' : ',\n "lesson": "one sentence"'}}`;
      const data = await callClaude(STORY_RULES, prompt, 600 * count + 400, WRITE_MODEL());
      const pages = (data.pages || []).slice(0, count).map(p => ({ title: clean(p.title, 80), text: keepParas(p.text, 1600) }));
      if (pages.length < count) throw new Error('The story came back short. Please try again.');
      return res.status(200).json({
        pages,
        pause: pause ? { term: pause.term, explain: pause.explain, ask: pause.ask, options: (data.options || []).slice(0, 3).map(o => clean(o, 200)) } : null,
        lesson: clean(data.lesson, 240)
      });
    }

    // ---------- LEARNING: confirm a custom chapter in 6 to 7 words ----------
    if (action === 'customtitle') {
      const want = clean(body.text, 300);
      if (!want) return res.status(400).json({ error: 'Type your topic idea first.' });
      const prompt = `Book topic: ${clean(body.topic, 160)}
The reader wants one chapter about: "${want}"
${clean(body.change, 200) ? 'Their tweak request: "' + clean(body.change, 200) + '". Current title: "' + clean(body.current, 90) + '".' : ''}
Turn it into an inviting chapter title of 6 to 7 words that clearly says what the chapter covers. If the request is not related to the book topic or not okay for a learning tool, still give the closest suitable title.
Reply with ONLY a JSON object: {"title": "the chapter title"}`;
      const data = await callClaude(LEARN_RULES, prompt, 200, QUICK_MODEL());
      return res.status(200).json({ title: clean(data.title, 90) });
    }

    // ---------- LEARNING: suggested table of contents from the page plan ----------
    if (action === 'toc') {
      const topic = clean(body.topic, 160);
      if (!topic) return res.status(400).json({ error: 'Please type a topic first.' });
      const plan = (Array.isArray(body.budget) ? body.budget : []).filter(b => b && b.n > 0);
      const total = Math.max(12, Math.min(15, plan.reduce((a, b) => a + (parseInt(b.n, 10) || 0), 0)));
      const lines = plan.map(b => b.custom
        ? (parseInt(b.n, 10) > 1
          ? `${clean(b.cat, 40)}: 2 chapters about the reader's own topic (${clean(b.want, 300)}). The first uses EXACTLY this title: "${clean(b.title, 90)}". The second gets its own different, related title (6 to 7 words) that goes deeper into another side of the same topic.`
          : `${clean(b.cat, 40)}: 1 chapter. Use EXACTLY this title: "${clean(b.title, 90)}" (the reader asked for: ${clean(b.want, 300)})`)
        : `${clean(b.cat, 40)}: ${Math.min(15, parseInt(b.n, 10) || 0)} chapter(s)`);
      const prompt = `Topic: ${topic}
Theme: ${THEMES[body.theme] || THEMES.mix}
Extra wishes from the reader: ${clean(body.include, 300) || '(none)'}
Chapter plan (${total} chapters in total, in this order):
${lines.join('\n')}

Create the table of contents: exactly ${total} chapters that follow the plan exactly (same number per category, grouped in the order listed, custom chapters keep their exact titles as described). Other chapter titles are short, inviting and specific to the topic (3 to 7 words). Also suggest a book title and a subtitle.
Reply with ONLY a JSON object:
{"bookTitle": "title", "subtitle": "subtitle", "chapters": [exactly ${total} objects {"cat": "category name exactly as given", "title": "chapter title", "about": "one short line on what this chapter covers"}]}`;
      const data = await callClaude(LEARN_RULES, prompt, 1600, QUICK_MODEL());
      const chapters = (data.chapters || []).slice(0, total).map(c => ({ cat: clean(c.cat, 40), title: clean(c.title, 90), about: clean(c.about, 200) }));
      return res.status(200).json({ bookTitle: clean(data.bookTitle, 90), subtitle: clean(data.subtitle, 140), chapters });
    }

    if (action === 'swap') {
      const topic = clean(body.topic, 160);
      const others = (Array.isArray(body.chapters) ? body.chapters : []).map(c => '- ' + clean(c.title, 90)).join('\n');
      const prompt = `Topic: ${topic}
Current table of contents:
${others}
Replace this chapter with a different idea in the same category ("${clean(body.cat, 40)}"): "${clean(body.current, 90)}". It must not repeat any other chapter.
Reply with ONLY a JSON object: {"title": "new chapter title", "about": "one short line on what it covers"}`;
      const data = await callClaude(LEARN_RULES, prompt, 300, QUICK_MODEL());
      return res.status(200).json({ title: clean(data.title, 90), about: clean(data.about, 200) });
    }

    // ---------- LEARNING: write 3 chapters at a time (about 400 words each = one full printed page) ----------
    if (action === 'learn') {
      const topic = clean(body.topic, 160);
      const chapters = (Array.isArray(body.chapters) ? body.chapters : []).slice(0, 15);
      const from = Math.max(0, Math.min(chapters.length - 1, parseInt(body.from, 10) || 0));
      const want = chapters.slice(from, from + 3);
      if (!topic || !want.length) return res.status(400).json({ error: 'Missing topic or chapters.' });
      const prompt = `Book: "${clean(body.bookTitle, 90)}" about ${topic}.
Theme: ${THEMES[body.theme] || THEMES.mix}
Extra wishes from the reader: ${clean(body.include, 300) || '(none)'}
Full table of contents (for context, so chapters connect and do not overlap):
${chapters.map((c, i) => `${i + 1}. [${clean(c.cat, 40)}] ${clean(c.title, 90)} - ${clean(c.about, 200)}`).join('\n')}

Already written (short reminders; do not repeat these facts):
${(Array.isArray(body.done) ? body.done : []).slice(0, 15).map((d, i) => `${i + 1}. ${clean(d, 160)}`).join('\n') || '(nothing yet; chapter 1 opens the book)'}

Write chapters ${from + 1} to ${from + want.length}. Each chapter fills ONE full printed page: 370 to 420 words, in 3 to 5 paragraphs separated by a blank line. Open with a hook and end with a line that leads into the next chapter (the last chapter of the book ends with a satisfying closing thought).
For each also give: "didYouKnow" (one surprising true fact, one sentence), "words" (1 or 2 terms from the chapter with plain-English meanings), and "recap" (one line summarizing the chapter, for continuity).
Reply with ONLY a JSON object:
{"pages": [${want.length} objects {"title": "chapter title (keep the given one)", "text": "the chapter", "didYouKnow": "fact", "words": [{"term": "word", "meaning": "plain-English meaning"}], "recap": "one line"}]}`;
      const data = await callClaude(LEARN_RULES, prompt, 4200, WRITE_MODEL());
      const pages = (data.pages || []).slice(0, want.length).map((p, i) => ({
        title: clean(p.title, 90) || want[i].title,
        text: keepParas(p.text, 4000),
        didYouKnow: clean(p.didYouKnow, 260),
        words: (Array.isArray(p.words) ? p.words : []).slice(0, 2).map(w => ({ term: clean(w.term, 40), meaning: clean(w.meaning, 200) })).filter(w => w.term),
        recap: clean(p.recap, 160)
      }));
      if (pages.length < want.length) throw new Error('Some chapters came back missing. Please try again.');
      return res.status(200).json({ pages });
    }

    // ---------- Change one page: tweak, double the length, or focus more on (both books) ----------
    if (action === 'tweak') {
      const kind = body.kind === 'learn' ? 'learn' : 'story';
      const page = body.page || {};
      const mode = ['tweak', 'double', 'focus'].includes(body.mode) ? body.mode : 'tweak';
      const ask = clean(body.ask, 300);
      if (mode !== 'double' && !ask) return res.status(400).json({ error: 'Tell Mr. Paul what to change first.' });
      const base = kind === 'story' ? [110, 150] : [370, 420];
      const len = mode === 'double' ? [base[0] * 2, base[1] * 2] : (page.doubled ? [base[0] * 2, base[1] * 2] : base);
      const job = mode === 'double'
        ? 'Make this page about twice as long: keep everything that is there and add more detail, examples, moments and description. Do not repeat yourself.'
        : mode === 'focus'
        ? `Rewrite this page so it focuses more on: "${ask}". Keep it connected to the rest of the book.`
        : `Rewrite this page following this request from the author: "${ask}".`;
      const prompt = `${kind === 'story' ? storyBrief(body.story) + '\n\nTHE WHOLE STORY (for context)\n' + pagesText(body.pages) : 'Book topic: ' + clean(body.topic, 160) + '\nThis is chapter ' + (parseInt(body.index, 10) + 1) + ' of ' + (parseInt(body.total, 10) || 12) + '.'}

Page ${parseInt(body.index, 10) + 1} ("${clean(page.title, 90)}"), current text:
${keepParas(page.text, 5000)}

${job}
Length: ${len[0]} to ${len[1]} words, in short paragraphs separated by a blank line. Keep it consistent with the rest of the book. Keep the page title unless the request changes it.
Reply with ONLY a JSON object: {"title": "page title", "text": "the new page"}`;
      const data = await callClaude(kind === 'story' ? STORY_RULES : LEARN_RULES, prompt, mode === 'double' ? 2400 : 1400, WRITE_MODEL());
      return res.status(200).json({ title: clean(data.title, 90) || clean(page.title, 90), text: keepParas(data.text, 6000) });
    }

    // ---------- Story Book: tap a bold word for its meaning ----------
    if (action === 'define') {
      const word = clean(body.word, 40);
      const prompt = `A young reader (10 to 15) tapped the word "${word}" in this sentence from their story: "${clean(body.context, 400)}".
Explain what it means in this story in ONE short, simple sentence (under 20 words).
Reply with ONLY a JSON object: {"meaning": "the meaning"}`;
      const data = await callClaude(STORY_RULES, prompt, 150, QUICK_MODEL());
      return res.status(200).json({ meaning: clean(data.meaning, 200) });
    }

    // ---------- Picture prompts for another AI (only the spots the user picked) ----------
    if (action === 'prompts') {
      const style = STYLES[body.style] ? body.style : 'cartoon';
      const kind = body.kind === 'learn' ? 'learn' : 'story';
      const pages = (Array.isArray(body.pages) ? body.pages : []).slice(0, 15);
      const picks = (Array.isArray(body.picks) ? body.picks : []).filter(n => Number.isInteger(n) && n >= 0 && n < pages.length);
      const wantCover = !!body.cover;
      const prompt = `Book title: "${clean(body.bookTitle, 90)}"
${kind === 'story' ? storyBrief(body.story) : 'A nonfiction mini book about: ' + clean(body.topic, 160)}
Pages:
${pages.map((p, i) => `Page ${i + 1} - ${clean(p.title, 80)}: ${clean(p.text, 700)}`).join('\n')}

Write image prompts someone will paste into an AI image maker (ChatGPT, Gemini or similar)${wantCover ? ': one for the cover, and' : ':'} one for each of these pages: ${picks.map(n => n + 1).join(', ') || '(none)'}.
Picture style for EVERY prompt: ${STYLES[style]}.
${kind === 'story' ? 'Describe how each main character looks (age, hair, clothes, any pet) the same way in every prompt so the characters match on every page.' : 'Each picture should help explain that page (an object, a scene, a moment in history or how something works).'}
Each prompt: 1 to 3 sentences, one clear scene, says the picture style, says "wide landscape picture", and ends with "No words or letters in the picture." Family-friendly. No real celebrities, logos or brand characters.
Reply with ONLY a JSON object:
{"cover": "${wantCover ? 'cover prompt' : ''}", "pages": [{"page": page number, "prompt": "prompt"}]}`;
      const data = await callClaude(STORY_RULES, prompt, 2400, QUICK_MODEL());
      const out = {};
      (data.pages || []).forEach(p => { const n = parseInt(p && p.page, 10) - 1; if (picks.includes(n)) out[n] = clean(p.prompt, 700); });
      return res.status(200).json({ cover: wantCover ? clean(data.cover, 700) : '', pages: out });
    }

    // ---------- Rewrite one picture prompt: tweak it or a brand new idea ----------
    if (action === 'reprompt') {
      const style = STYLES[body.style] ? body.style : 'cartoon';
      const kind = body.kind === 'learn' ? 'learn' : 'story';
      const pg = body.page;
      const ask = clean(body.ask, 300);
      const prompt = `Book title: "${clean(body.bookTitle, 90)}"
${kind === 'story' ? storyBrief(body.story) : 'A nonfiction mini book about: ' + clean(body.topic, 160)}
${pg ? `This picture is for page ${parseInt(pg.n, 10) || ''} - ${clean(pg.title, 80)}: ${clean(pg.text, 900)}` : 'This picture is for the BOOK COVER.'}
Current image prompt: ${clean(body.current, 700)}
${ask ? `The reader wants this instead: "${ask}". Rewrite the prompt to match their request.` : 'The reader wants a completely different scene for this same page. Write a fresh idea that still fits the page.'}
Picture style: ${STYLES[style]}.
${kind === 'story' ? 'Keep each main character looking the same as in the current prompt (age, hair, clothes, any pet).' : ''}
The prompt: 1 to 3 sentences, one clear scene, says the picture style, says "wide landscape picture", and ends with "No words or letters in the picture." Family-friendly. No real celebrities, logos or brand characters.
Reply with ONLY a JSON object: {"prompt": "the new prompt"}`;
      const data = await callClaude(STORY_RULES, prompt, 500, QUICK_MODEL());
      return res.status(200).json({ prompt: clean(data.prompt, 700) });
    }

    // ---------- Ask Mr. Paul (both books) ----------
    if (action === 'ask') {
      const q = clean(body.question, 400);
      if (!q) return res.status(400).json({ error: 'Type a question first.' });
      const kid = body.kind === 'story';
      const prompt = kid
        ? `A young reader (10 to 15) is reading their own story book "${clean(body.bookTitle, 90)}".
The page they are on: ${clean(body.pageText, 1600)}
Their question: "${q}"
Answer as Mr. Paul, a friendly teacher, in 1 to 3 short, simple sentences. Do not change the story. If the question is unclear, ask one short clarifying question. If it is not okay for kids, kindly steer back.
Reply with ONLY a JSON object: {"answer": "your answer"}`
        : `The reader made a mini book called "${clean(body.bookTitle, 90)}" about ${clean(body.topic, 160)}.
Their question: "${q}"
Answer as Mr. Paul, a friendly teacher: 2 short paragraphs, plain English, accurate, with 1 or 2 key words in **double asterisks**. If the question is unclear, ask one short clarifying question instead. If it is off-topic or not okay for a learning tool, kindly steer back.
Reply with ONLY a JSON object: {"answer": "your answer"}`;
      const data = await callClaude(kid ? STORY_RULES : LEARN_RULES, prompt, 700, QUICK_MODEL());
      return res.status(200).json({ answer: keepParas(data.answer, 2000) });
    }

    return res.status(400).json({ error: 'Unknown action' });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: e.message && e.message.startsWith('Missing') ? 'The tool is missing its AI key.' : 'Mr. Paul hit a snag. Please try again.' });
  }
};
