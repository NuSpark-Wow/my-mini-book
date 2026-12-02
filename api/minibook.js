// My Mini Book - AI helper (Vercel serverless function)
// Needs ANTHROPIC_API_KEY in the Vercel project's Environment Variables.
// Optional: ANTHROPIC_MODEL (story and book pages), FAST_MODEL (contents, image prompts, swaps),
// ALLOWED_ORIGINS (comma list, e.g. https://nusparklearnwow.com,https://www.nusparklearnwow.com)

const WRITE_MODEL = () => process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5';
const QUICK_MODEL = () => process.env.FAST_MODEL || 'claude-haiku-5-5';

const STORY_RULES = `You are the writing partner inside "My Mini Book", a Learn...Wow! tool where young authors (ages 10 to 15) build their own short story book.
The young author makes the choices; you turn their choices into a polished story they will be proud to put their name on.
Rules:
- Use the author's characters, setting, problem, cause and effect, mood and details. Their ideas come first; never replace them.
- Reading level: a good chapter book for ages 10 to 15. Vivid, clear sentences, some dialogue, and no baby talk.
- Family-friendly. No romance or dating, no gore, no cruelty for fun, no scary content beyond a gentle shiver. Danger is solved with courage, kindness and cleverness.
- If an idea is not okay for kids, gently steer it into a kid-friendly version without lecturing.
- No real celebrities or brand mascots as characters. Real places are fine.
- Wrap 1 or 2 important or interesting words per page in **double asterisks** so they show in bold.
- Keep everything consistent: names, ages, pets, places and what already happened.`;

const LEARN_RULES = `You are the writer inside "My Mini Book", a Learn...Wow! tool where adults (16 and older) create their own 12-page mini book on any topic they want to learn about.
Each chapter is ONE printed page in large type, so it is a high-level overview, not a deep textbook.
Rules:
- Plain English, warm and engaging, like a great popular-science or history book. Define any technical word right away in simple terms.
- Accuracy first. Only include facts you are confident are true. Never invent quotes, statistics, dates or names. When a number is an estimate, say "about". If something is debated or uncertain, say so in a few words.
- No chapter repeats another chapter. Each one covers its own slice of the topic.
- Family-friendly and respectful.
- Wrap 2 or 3 key words per page in **double asterisks** so they show in bold.`;

const STAGES = [
  { name: 'The Beginning', term: 'exposition', job: 'Pages 1 to 3: introduce the main character, the setting (place, time of year, time period) and everyday life, then let the problem appear by the end of page 3.' },
  { name: 'Rising Action', term: 'rising action', job: 'Pages 4 to 6: follow the choice the author made. Things get harder; show cause and effect (one thing makes the next thing happen). End page 6 on a moment of suspense.' },
  { name: 'The Plot Twist', term: 'plot twist', job: 'Pages 7 to 9: the plot twist the author picked changes everything. Build toward the biggest moment of the story, ending page 9 just before it.' },
  { name: 'Climax and Resolution', term: 'climax', job: 'Pages 10 to 12: the climax (the biggest moment) happens the way the author chose, then the resolution: how the problem gets solved, how the character has changed, and a satisfying last line. Weave in the lesson naturally if there is one.' }
];

const PAUSES = [
  { term: 'Rising Action', explain: 'Rising action is the part of a story where things get harder and the excitement builds.', ask: 'What makes things harder for the hero next?' },
  { term: 'Plot Twist', explain: 'A plot twist is a surprise that changes everything the reader thought was going to happen.', ask: 'What is the big surprise?' },
  { term: 'Climax', explain: 'The climax is the biggest, most exciting moment of the story, when the hero faces the problem head-on.', ask: 'How does the hero face the big moment?' }
];

const STYLES = {
  cartoon: 'bright cartoon illustration, bold clean outlines, flat vivid colors, big friendly expressive faces, kid-friendly animation look',
  storybook: 'soft classic storybook illustration, painted watercolor look, gentle warm colors, fine detail, like a picture book on a library shelf',
  realistic: 'realistic, lifelike, photo-quality image, natural light, true-to-life detail'
};

function extractJSON(text) {
  let t = String(text || '').replace(/```json|```/g, '');
  const start = t.indexOf('{');
  const end = t.lastIndexOf('}');
  if (start === -1 || end === -1) throw new Error('No JSON in reply');
  t = t.slice(start, end + 1);
  try { return JSON.parse(t); }
  catch (e) {
    const fixed = t.replace(/[“”]/g, '"').replace(/,\s*([}\]])/g, '$1').replace(/\r?\n/g, ' ');
    return JSON.parse(fixed);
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
      messages: [{ role: 'user', content: prompt + '\n\nFormatting rule: inside text values never use double quote marks; use single quotes for dialogue instead.' }]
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

function storyBrief(s) {
  s = s || {};
  const moods = (Array.isArray(s.moods) ? s.moods : []).map(m => clean(m, 30)).filter(Boolean).slice(0, 2);
  return `THE AUTHOR'S CHOICES
Author's first name: ${clean(s.author, 40) || 'the author'}
Book title idea: ${clean(s.title, 80) || '(none yet; suggest one)'}
What the story is about: ${clean(s.topic, 400)}
Main character: ${clean(s.hero, 300)}
Other characters: ${clean(s.others, 300) || '(author left this open; add one or two if helpful)'}
Setting (where): ${clean(s.place, 200)}
Time of year: ${clean(s.season, 40) || 'any'}
When it happens: ${clean(s.era, 60) || 'today'}
The problem: ${clean(s.problem, 300)}
Cause and effect (what causes the problem or what it leads to): ${clean(s.cause, 300) || '(author left this open)'}
Mood: ${moods.join(' + ') || 'fun'}
Lesson (optional): ${clean(s.lesson, 200) || '(none required)'}
Must include: ${clean(s.include, 300) || '(nothing extra)'}`;
}

function pagesText(pages) {
  return (Array.isArray(pages) ? pages : []).slice(0, 12).map((p, i) =>
    `Page ${i + 1} - ${clean(p && p.title, 80)}: ${clean(p && p.text, 1600)}`).join('\n');
}

function choicesText(choices) {
  return (Array.isArray(choices) ? choices : []).slice(0, 3).map((c, i) =>
    `Choice ${i + 1} (${PAUSES[i].term}): ${clean(c, 300)}`).join('\n');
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

    // ---------- STORY BOOK (ages 10-15): written in 4 parts with 3 choice pauses ----------
    if (action === 'story') {
      const part = Math.max(0, Math.min(3, parseInt(body.part, 10) || 0));
      const st = STAGES[part];
      const startPage = part * 3 + 1;
      const pause = part < 3 ? PAUSES[part] : null;
      const prompt = `${storyBrief(body.story)}

STORY SO FAR
${pagesText(body.pages) || '(nothing yet; this is the start)'}

CHOICES THE AUTHOR MADE AT THE PAUSES
${choicesText(body.choices) || '(none yet)'}

YOUR JOB NOW: write pages ${startPage} to ${startPage + 2} of a 12-page story. Stage: ${st.name}. ${st.job}
Each page: a short page title (2-6 words) and 110 to 150 words of story (never more than 150, because a picture may share the page).
${part === 0 ? 'Also give a book title: use the author\'s title idea if they gave one (fix only spelling), otherwise invent a fun one.' : ''}
${pause ? `After these pages the story PAUSES so the author decides what happens next. The pause teaches the story term "${pause.term}". Write 3 different options (A, B, C) that fit this exact story and the question "${pause.ask}" Each option is one short sentence a 10-year-old can read, and each would take the story somewhere different.` : 'This is the end of the book. Also give "lesson": one sentence on what the main character learned.'}
Reply with ONLY a JSON object:
{${part === 0 ? '"bookTitle": "the title",\n ' : ''}"pages": [exactly 3 objects {"title": "page title", "text": "the page"}]${pause ? ',\n "options": ["option A", "option B", "option C"]' : ',\n "lesson": "one sentence"'}}`;
      const data = await callClaude(STORY_RULES, prompt, 1800, WRITE_MODEL());
      const pages = (data.pages || []).slice(0, 3).map(p => ({ title: clean(p.title, 80), text: String(p.text || '').trim().slice(0, 1600) }));
      if (pages.length < 3) throw new Error('The story came back short. Please try again.');
      return res.status(200).json({
        bookTitle: clean(data.bookTitle, 90),
        pages,
        pause: pause ? { term: pause.term, explain: pause.explain, ask: pause.ask, options: (data.options || []).slice(0, 3).map(o => clean(o, 200)) } : null,
        lesson: clean(data.lesson, 240)
      });
    }

    // ---------- LEARNING BOOK (16+): suggested table of contents from the page budget ----------
    if (action === 'toc') {
      const topic = clean(body.topic, 160);
      if (!topic) return res.status(400).json({ error: 'Please type a topic first.' });
      const budget = (Array.isArray(body.budget) ? body.budget : []).filter(b => b && b.n > 0).map(b => `${clean(b.cat, 40)}: ${Math.min(12, parseInt(b.n, 10) || 0)} page(s)`);
      const prompt = `Topic: ${topic}
Extra wishes from the reader: ${clean(body.include, 300) || '(none)'}
Page budget (12 one-page chapters in total, in this order of categories):
${budget.join('\n')}

Create the table of contents: exactly 12 chapters that follow the page budget exactly (same number per category, grouped in the order listed). Chapter titles are short, inviting and specific to the topic (3 to 7 words). Also suggest a book title and a subtitle.
Reply with ONLY a JSON object:
{"bookTitle": "title", "subtitle": "subtitle", "chapters": [exactly 12 objects {"cat": "category name exactly as given", "title": "chapter title", "about": "one short line on what this page covers"}]}`;
      const data = await callClaude(LEARN_RULES, prompt, 1500, QUICK_MODEL());
      const chapters = (data.chapters || []).slice(0, 12).map(c => ({ cat: clean(c.cat, 40), title: clean(c.title, 90), about: clean(c.about, 200) }));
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

    // ---------- LEARNING BOOK: write 3 pages at a time ----------
    if (action === 'learn') {
      const topic = clean(body.topic, 160);
      const chapters = (Array.isArray(body.chapters) ? body.chapters : []).slice(0, 12);
      const from = Math.max(0, Math.min(11, parseInt(body.from, 10) || 0));
      const want = chapters.slice(from, from + 3);
      if (!topic || !want.length) return res.status(400).json({ error: 'Missing topic or chapters.' });
      const prompt = `Book: "${clean(body.bookTitle, 90)}" about ${topic}.
Extra wishes from the reader: ${clean(body.include, 300) || '(none)'}
Full table of contents (for context, so pages do not overlap):
${chapters.map((c, i) => `${i + 1}. [${clean(c.cat, 40)}] ${clean(c.title, 90)} - ${clean(c.about, 200)}`).join('\n')}

Already written (short reminders, do not repeat these facts):
${(Array.isArray(body.done) ? body.done : []).slice(0, 12).map(d => '- ' + clean(d, 160)).join('\n') || '(nothing yet)'}

Write chapters ${from + 1} to ${from + want.length}. Each chapter fills ONE printed page in large type: 200 to 240 words (never more than 240), in 2 or 3 short paragraphs separated by a blank line.
For each also give: "didYouKnow" (one surprising true fact, one sentence), "words" (1 or 2 terms from the page with plain-English meanings), and "recap" (one line summarizing the page, for continuity).
Reply with ONLY a JSON object:
{"pages": [${want.length} objects {"title": "chapter title (keep the given one)", "text": "the page", "didYouKnow": "fact", "words": [{"term": "word", "meaning": "plain-English meaning"}], "recap": "one line"}]}`;
      const data = await callClaude(LEARN_RULES, prompt, 2600, WRITE_MODEL());
      const pages = (data.pages || []).slice(0, want.length).map((p, i) => ({
        title: clean(p.title, 90) || want[i].title,
        text: String(p.text || '').trim().slice(0, 2400),
        didYouKnow: clean(p.didYouKnow, 260),
        words: (Array.isArray(p.words) ? p.words : []).slice(0, 2).map(w => ({ term: clean(w.term, 40), meaning: clean(w.meaning, 200) })).filter(w => w.term),
        recap: clean(p.recap, 160)
      }));
      if (pages.length < want.length) throw new Error('Some pages came back missing. Please try again.');
      return res.status(200).json({ pages });
    }

    // ---------- Tweak one page (both books) ----------
    if (action === 'tweak') {
      const kind = body.kind === 'learn' ? 'learn' : 'story';
      const page = body.page || {};
      const ask = clean(body.ask, 300);
      if (!ask) return res.status(400).json({ error: 'Tell me what to change first.' });
      const prompt = `${kind === 'story' ? storyBrief(body.story) + '\n\nTHE WHOLE STORY (for context)\n' + pagesText(body.pages) : 'Book topic: ' + clean(body.topic, 160)}

Rewrite page ${parseInt(body.index, 10) + 1} ("${clean(page.title, 90)}") following this request from the author: "${ask}".
Current page: ${clean(page.text, 2400)}
Keep it consistent with the rest of the book and the same length (${kind === 'story' ? '110 to 150' : '200 to 240'} words). Keep the page title unless the request changes it.
Reply with ONLY a JSON object: {"title": "page title", "text": "the new page"}`;
      const data = await callClaude(kind === 'story' ? STORY_RULES : LEARN_RULES, prompt, 1000, WRITE_MODEL());
      return res.status(200).json({ title: clean(data.title, 90) || clean(page.title, 90), text: String(data.text || '').trim().slice(0, 2400) });
    }

    // ---------- Picture prompts for another AI (optional extra) ----------
    if (action === 'prompts') {
      const style = STYLES[body.style] ? body.style : 'cartoon';
      const kind = body.kind === 'learn' ? 'learn' : 'story';
      const pages = (Array.isArray(body.pages) ? body.pages : []).slice(0, 12);
      const prompt = `Book title: "${clean(body.bookTitle, 90)}"
${kind === 'story' ? storyBrief(body.story) : 'A non-fiction mini book about: ' + clean(body.topic, 160)}
Pages:
${pages.map((p, i) => `Page ${i + 1} - ${clean(p.title, 80)}: ${clean(p.text, 900)}`).join('\n')}

Write image prompts someone will paste into an AI image maker (ChatGPT, Gemini or similar), one for the cover and one for each page.
Picture style for EVERY prompt: ${STYLES[style]}.
${kind === 'story' ? 'First write a short "cast" line describing how each main character looks (age, hair, clothes, any pet), and repeat those looks in every prompt so the characters stay the same on every page.' : 'Each picture should help explain that page (an object, a scene, a moment in history or how something works).'}
Each prompt: 1 to 3 sentences, describes one clear scene, says the picture style, says "wide landscape picture", and ends with "No words or letters in the picture." Family-friendly. No real celebrities, logos or brand characters.
Reply with ONLY a JSON object:
{"cast": "${kind === 'story' ? 'character looks' : ''}", "cover": "cover prompt", "pages": [exactly ${pages.length} prompts as strings]}`;
      const data = await callClaude(STORY_RULES, prompt, 2400, QUICK_MODEL());
      return res.status(200).json({ cover: clean(data.cover, 700), pages: (data.pages || []).slice(0, pages.length).map(p => clean(p, 700)) });
    }

    // ---------- Ask Mr. Paul (follow-up questions about the book's topic) ----------
    if (action === 'ask') {
      const q = clean(body.question, 400);
      if (!q) return res.status(400).json({ error: 'Type a question first.' });
      const prompt = `The reader made a mini book called "${clean(body.bookTitle, 90)}" about ${clean(body.topic, 160)}.
Their question: "${q}"
Answer as Mr. Paul, a friendly teacher: 2 short paragraphs, plain English, accurate, with 2 or 3 key words in **double asterisks**. If the question is unclear, ask one short clarifying question instead. If it is off-topic or not okay for a learning tool, kindly steer back.
Reply with ONLY a JSON object: {"answer": "your answer"}`;
      const data = await callClaude(LEARN_RULES, prompt, 700, QUICK_MODEL());
      return res.status(200).json({ answer: String(data.answer || '').trim().slice(0, 2000) });
    }

    return res.status(400).json({ error: 'Unknown action' });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: e.message && e.message.startsWith('Missing') ? 'The tool is missing its AI key.' : 'Mr. Paul hit a snag. Please try again.' });
  }
};
