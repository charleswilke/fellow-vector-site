import run from './bakery-trials.json' with { type: 'json' };
import { fictionalExample } from './example.mjs';

const { prompt, story, aside, examples, trials } = run;
const trial = id => trials.find(item => item.id === id);
const richPrompt = [prompt, story].join('\n\n');
const closing = id => trial(id).copy.split(/(?<=\.)\s+/).at(-1);
const versionA = closing(17);
const versionB = closing(20);
const endings = [{ label: 'Version A', text: versionA }, { label: 'Version B', text: versionB }];
const votePrompt = 'Which ending would you publish?';
const shared = { label: 'In both prompts', text: [richPrompt, examples].join('\n\n') };
const promptTitle = 'What changed in the prompt?';

function ballot(key, prompt, cards, followUp) {
  return {
    key, label: 'A/B vote', prompt, followUp, multiple: false,
    choices: cards.map(card => card.label),
    excerpts: cards.map(card => card.text),
  };
}

// Count each draft once, including its headline and excluding the chat commentary.
const tally = [false, true].map(bakery => {
  const group = trials.filter(item => item.bakery === bakery);
  const hits = group.filter(item => /\bneighbor(?:s|ly)?\b/i.test(item.copy));
  return {
    label: bakery ? 'With the bakery' : 'Without the bakery',
    count: hits.length,
    total: group.length,
  };
});

// Only the current slide goes to the projector. The facilitator owns the timing,
// including a second click on the prompt comparison before the aside appears.
export const locksmith = [
  {
    name: 'Bare-bones request',
    cue: 'Give the room time to read. Could this be any locksmith in town? What’s missing?',
    slide: {
      title: 'A locksmith in Papillion',
      detail: 'Bare-bones request · Fictional example',
      cards: [{ label: 'Prompt', text: prompt }, { label: 'Homepage', text: fictionalExample.bareOutput }],
    },
  },
  {
    name: 'The rainstorm',
    cue: 'Read the owner’s story first. Open the vote to put both introductions side by side, or take a show of hands.',
    votingCue: 'Which intro would you put on the locksmith’s website? Give everyone time to read both versions.',
    closedCue: 'What swayed the vote? What did the owner know that AI couldn’t have guessed?',
    vote: ballot('intros', 'Which intro would you publish?', [
      { label: 'A · Bare-bones', text: fictionalExample.bareOutput },
      { label: 'B · Rainstorm', text: fictionalExample.richOutput },
    ], 'What made you choose that introduction?'),
    slide: {
      title: 'What if we tell the owner’s story?',
      detail: 'Context-rich request · Fictional example',
      cards: [{ label: 'Prompt', text: richPrompt, mark: story }, { label: 'Homepage', text: fictionalExample.richOutput }],
    },
  },
  {
    name: 'Context matters',
    cue: 'Let that sit. Then say, “Before we move on, I want to show you something else I tried.”',
    slide: { statement: 'Context matters.' },
  },
  {
    name: 'Mystery comparison',
    cue: 'Invite people to vote on their phones or by a show of hands. What feels different? What do you think I asked ChatGPT to change?',
    votingCue: 'Which ending would you publish? Give everyone time to vote before discussing the differences.',
    closedCue: 'Ask what swayed the vote. What do people think changed in the prompt?',
    next: 'Show shared prompt',
    vote: ballot('endings', votePrompt, endings, 'What made you choose that ending?'),
    slide: {
      title: votePrompt,
      detail: 'Two recorded ChatGPT drafts · Final sentences',
      cards: endings,
    },
  },
  {
    name: 'Shared prompt',
    cue: 'Both drafts included the same story and asked for two examples. Give everyone a moment to guess the extra detail.',
    next: 'Reveal bakery',
    slide: { title: promptTitle, cards: [shared, { label: 'Only in B', hidden: true }] },
  },
  {
    name: 'The bakery',
    cue: '“That’s it. I told it about a bakery. I liked the site. Did I ask for a particular voice?”',
    slide: {
      title: promptTitle,
      cards: [shared, { label: 'Only in B · Before the request', text: aside, mark: 'family-owned bakery in Vermont' }],
    },
  },
  {
    name: 'The wording',
    cue: 'Who is the customer in each ending? Could “neighbors” have appeared by chance?',
    slide: {
      title: 'How does the locksmith describe the customer?',
      detail: 'The same two endings · Trials 17 and 20',
      cards: [
        { label: 'A · Without the bakery', text: versionA, mark: 'the Papillion community' },
        { label: 'B · With the bakery', text: versionB, mark: 'my neighbors' },
      ],
    },
  },
  {
    name: 'The tally',
    cue: 'In each group, five prompts asked for examples and five didn’t. We noticed this wording during the test. It’s a small sample. One draft without the bakery used “neighbors” too.',
    slide: {
      title: 'How often did “neighbor” show up?',
      detail: '20 fresh ChatGPT chats · Personalization off',
      tally,
      caption: 'Each draft counted once if it used “neighbor,” “neighbors,” or “neighborly.”',
    },
  },
  {
    name: 'ChatGPT’s explanation',
    cue: 'This is a different trial. ChatGPT volunteered that comment. Did liking a website sound like a request to imitate its tone?',
    slide: {
      title: 'Where did that warmth come from?',
      detail: 'Another draft with the bakery · Trial 10',
      cards: [
        { label: 'From the homepage', text: trial(10).copy.split('\n\n')[2].split('. ').at(-1), mark: 'like a neighbor' },
        { label: 'ChatGPT’s own comment', text: trial(10).comment, mark: 'small-town warmth' },
      ],
    },
  },
  {
    name: 'Discussion',
    cue: 'Did it help? When did we decide being a good neighbor was part of the brand? For your own experiment, what did you add on purpose, what slipped in, and what did AI decide for you?',
    slide: { statement: 'Would you have noticed?' },
  },
];
