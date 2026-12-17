export const questions = [
  {
    label: 'Opening',
    prompt: 'How often does AI give you something you can use?',
    choices: ['Almost always', 'Sometimes', 'Rarely', 'Never', 'I haven’t tried it yet'],
    multiple: false,
    followUp: 'What makes an answer useful to you?',
  },
  {
    label: 'Locksmith demo',
    prompt: 'Which intro would you put on the locksmith’s website?',
    choices: ['The bare-bones version', 'The context-rich version', 'A mix of both', 'Neither'],
    multiple: false,
    followUp: 'What made you choose that version?',
  },
  {
    label: 'Your experiment',
    prompt: 'What changed when you added context?',
    choices: [
      'It sounded more like me', 'It understood my audience', 'It was more specific',
      'I could actually use it', 'It made fewer assumptions', 'It surprised me',
      'It didn’t change much', 'It got worse',
    ],
    multiple: true,
    followUp: 'What detail made the biggest difference?',
  },
  {
    label: 'Closing',
    prompt: 'What will you do differently next time you use AI?',
    choices: [
      'Explain my goal', 'Describe the audience', 'Give an example', 'Name my constraints',
      'Ask AI to check its assumptions', 'Try a second version', 'I’m still figuring it out',
    ],
    multiple: true,
    followUp: 'What’s one thing you’ll try?',
  },
];

export function customQuestion({ prompt, choices, multiple }) {
  if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 96 ||
      typeof multiple !== 'boolean' || !Array.isArray(choices) ||
      choices.length < 2 || choices.length > 8 ||
      choices.some(text => typeof text !== 'string' || !text.trim() || text.length > 38)) return null;

  const options = choices.map(text => text.trim());
  if (new Set(options.map(text => text.toLowerCase())).size !== options.length) return null;
  return {
    label: 'Custom question', prompt: prompt.trim(), choices: options, multiple,
    followUp: 'What led you to that answer?',
  };
}

export function validResponse(question, picks) {
  return Array.isArray(picks) && picks.length > 0 &&
    picks.length <= (question.multiple ? question.choices.length : 1) &&
    picks.every(index => Number.isInteger(index) && index >= 0 && index < question.choices.length) &&
    new Set(picks).size === picks.length;
}
