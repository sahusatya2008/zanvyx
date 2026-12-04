'use strict';
/* Regression test for the local grounding layer.
 *
 * Run with: node tools/test_reasoning.js
 *
 * Every case below must be answered locally.  Cases marked with `want` also
 * assert that the produced answer contains the expected substring, which
 * catches confidently-wrong retrieval.
 */

const path = require('path');
const { Reasoner } = require('../server/reasoning');

const r = new Reasoner(path.resolve(__dirname, '..', 'datasets', 'knowledge.json'));

const cases = [
  // Greetings / identity
  ['hi', 'Hi'],
  ['heyy', 'Hey'],
  ['hii', 'Hi'],
  ['hui', 'Hi'],
  ['hieee', 'Hi'],
  ['heeyyyy', 'Hey'],
  ['hello', 'Hello'],
  ['Who are you?', 'SatyaAI'],
  ['What is your name?', 'SatyaAI'],
  ['Who am I?', 'person talking to me'],
  ['How are you?', 'working well'],
  ['What can you do?', 'answer'],
  ['Do you use the internet?', 'No'],

  // Countries
  ['What is the capital of Japan?', 'Tokyo'],
  ["What's the capital of France?", 'Paris'],
  ['capital of japan', 'Tokyo'],
  ['Which city is the capital of Brazil?', 'Brasilia'],
  ['Which city serves as the capital of Japan?', 'Tokyo'],
  ['What is the capital of the UK?', 'London'],
  ['Tokyo is the capital of which country?', 'Japan'],
  ['On which continent is Egypt?', 'Africa'],
  ['What continent is Brazil in?', 'South America'],
  ['What currency is used in Japan?', 'yen'],
  ['Name the currency used in the UK.', 'pound'],
  ['What is the capital of the USA?', 'Washington'],
  ['What is the capital of the US?', 'Washington'],
  ['What is the capital of the UAE?', 'Abu Dhabi'],
  ['What is the capital of Britain?', 'London'],
  ['What is the capital of England?', 'London'],
  ['What currency does the UK use?', 'pound'],
  ['What language is spoken in France?', 'French'],
  ['Tell me about Saturn.', 'Saturn'],
  ['what is inside saturn', 'hydrogen'],
  ['What is the capital of the United States?', 'Washington'],

  // Paraphrased questions understood by the intent parser.
  ['I want to know the population of Japan', '125 million'],
  ['could you tell me who discovered gravity', 'newton'],
  ["what's the diameter of Jupiter", '139,820'],
  ['how many people live in Brazil', '216 million'],
  ['could you tell me what the capital city of France is', 'Paris'],
  ['which continent is Japan in', 'Asia'],
  ['what language do they speak in Brazil', 'Portuguese'],
  ['how big is Jupiter', '139,820'],
  ['when did the Berlin Wall fall', '1989'],
  ['what type of element is Tungsten', 'metal'],
  ['compare France and Japan', '551,695'],
  ['what is the difference between weather and climate', 'day-to-day'],
  ['compare Jupiter and Saturn', '139,820'],
  ['what is Jupiter made of', 'hydrogen'],
  ['which planet has the most moons', 'Saturn'],
  ['who discovered penicillin', 'Fleming'],
  ['how can I stay healthy', 'exercise'],
  ['what is quantum gravity', 'quantum'],
  ['what is the area of a circle with radius 3', '28.27'],
  ['what is the hypotenuse of a right triangle with legs 3 and 4', '5 units'],

  // New general knowledge (core subjects, how-tos, direct facts)
  ['what is biology', 'study of living things'],
  ['what is chemistry', 'substances'],
  ['what is physics', 'matter, energy'],
  ['what is mathematics', 'numbers'],
  ['what is logic', 'reasoning'],
  ['what is psychology', 'mind and behavior'],
  ['what is an ssd', 'solid-state drive'],
  ['what is wifi', 'wireless'],
  ['what is cybersecurity', 'digital attacks'],
  ['what is a solar eclipse', 'Moon passes between'],
  ['what causes tides', 'Moon'],
  ['when did the cold war end', '1991'],
  ['when did the titanic sink', '1912'],
  ['what foods have iron', 'lentils'],
  ['how do i boil an egg', '6 minutes'],
  ['how do i change a tire', 'lug nuts'],
  ['how do i save money', 'budget'],
  ['how do i send an email', 'compose'],
  ['who is lionel messi', 'footballer'],
  ['how many players in a soccer team', '11'],
  ['what is the smallest bone in the human body', 'stapes'],
  ['how many chambers does the heart have', 'four'],
  ['how many centimeters in a meter', '100'],
  ['what is a light year', '9.46 trillion'],
  ['who invented the internet', 'TCP/IP'],
  ['who discovered america', '1492'],
  ['what is the difference between a frog and a toad', 'skin'],
  ['what is the sum of angles in a pentagon', '540'],
  ['what is a pentagon', 'five sides'],
  ['what is a building', 'walls'],
  ['what is a table', 'flat top'],
  ['when did the french revolution end', '1799'],
  ['what is a table tennis', 'racket sport'],
  ['what is the largest fish', 'whale shark'],
  // transcript regressions: small talk, sky, trigonometry, square, calculus
  ['heyy buddy', 'Hey'],
  ['what', 'clarify'],
  ['what is sky', 'atmosphere'],
  ['what is cji', 'Chief Justice'],
  ['what actually is elements in trigonometry', 'trigonometric ratios'],
  ['what is 2 square', '4'],
  ['what is 3 square', '9'],
  ['integration of 2x', 'x^2 + C'],
  ['integration of x^2', 'x^3/3'],
  ['integral of 2x', 'x^2 + C'],
  ['integrate x', 'x^2/2'],
  ['derivative of x^2', '2x'],
  ['integrate 1/x', 'ln|x|'],
  ['integral of sin x', 'cannot symbolically integrate'],

  // Planets
  ['What is the largest planet?', 'Jupiter'],
  ['Which planet is the fourth from the Sun?', 'Mars'],
  ['Which planet is known as the red planet?', 'Mars'],
  ['Does Saturn have moons?', 'moons'],
  ['How long does Earth take to orbit the Sun?', '365'],

  // Animals
  ['What does a honey bee eat?', 'nectar'],
  ['What do bees eat?', 'nectar'],
  ['what is nectar', 'sweet liquid'],
  ['what are pollen', 'powder'],
  ['what is wavelengths', 'distance between one crest'],
  ['wat is pollen?', 'powder'],
  ['what is pollin?', 'powder'],
  ['what is wavelngth?', 'distance between one crest'],
  ['define nectar', 'sweet liquid'],
  ['what is the meaning of gravity?', 'force'],
  ['explain photosynthesis simply', 'sunlight'],
  ['what is the diet of a honey bee?', 'nectar'],
  ['how r u', 'working well'],
  ['Where does a honey bee live?', 'habitat'],
  ['What kind of animal is a dolphin?', 'mammal'],
  ['Tell me about the penguin.', 'Penguin'],

  // Science / history / geography / definitions
  ['Why is the sky blue?', 'scatter'],
  ['What is gravity?', 'force'],
  ['What is photosynthesis?', 'plants'],
  ['What was World War II?', '1939'],
  ['What is the largest ocean?', 'Pacific'],
  ['What is the tallest mountain in the world?', 'Everest'],
  ['Which continent is the smallest?', 'Australia'],
  ['What is the boiling point of water?', '100'],
  ["What's the freezing point of water?", '0'],
  ['What is the symbol for Gold?', 'Au'],
  ['What is the atomic number of Carbon?', '6'],

  // Lists
  ['What are the days of the week?', 'Monday'],
  ['List the planets in order from the Sun.', 'Mercury'],

  // Arithmetic
  ['What is 47 + 86?', '133'],
  ['what is 2+2', '4'],
  ['7 * 8', '56'],
  ['What is 91 - 37?', '54'],
  ['What is (12 + 8) * 3?', '60'],
  ['Calculate 144 divided by 12.', '12'],
  ['what is 2^2', '4'],
  ['what is 6^2^2^2', '2821109907456'],
  ['what is 6^infinity', 'infinity'],
  ['what is integrations of sin inverse', 'arcsin'],

  // Expanded concept coverage (health, economics, technology, space, laws)
  ['what is diabetes?', 'blood sugar'],
  ['what is a vaccine?', 'immune system'],
  ['what is inflation?', 'prices'],
  ['what is a rocket?', 'thrust'],
  ['what is a copyright?', 'creative work'],
  ['what is photosynthesis?', 'sunlight'],
  ['what is a neural network?', 'brain'],
  ['what is a monsoon?', 'rain'],
  ['what is a parliament?', 'law-making'],
  ['what is a pension?', 'after they stop working'],

  // Quality regressions: definition questions must not answer a related
  // superlative, and "made of" must not collide with "who made you".
  ['what is water made of?', 'hydrogen'],
  ['what is the sun made of?', 'helium'],
  ['what is a mammal?', 'warm-blooded'],
  ['what is a bird?', 'feathers'],
  ['what is a reptile?', 'cold-blooded'],
  ['what is an insect?', 'six legs'],
  ['what is a fish?', 'gills'],
  ['what is an amphibian?', 'frog'],
  ['what is love?', 'affection'],
  ['what is happiness?', 'joy'],
  ['when did world war 2 end?', '1945'],
  ['when did world war 1 start?', '1914'],
  ['how many moons does earth have?', 'one'],
  ['does saturn have rings?', 'rings'],
  ['what is a base in chemistry?', 'alkaline'],
  ['wht is the capital of india?', 'new delhi'],
  ['good night', 'good night'],

  // Fundamental substances plus measurement questions.
  ['what is water?', 'liquid'],
  ['what is earth?', 'planet'],
  ['what is air?', 'gases'],
  ['what is a honey bee?', 'an insect'],
  ['how tall is mount everest?', '8,849'],
  ['how deep is the pacific ocean?', 'challenger'],
  ['who was albert einstein?', 'relativity'],
  ['who was marie curie?', 'radioactivity'],

  // Additional arithmetic forms computed locally.
  ['what is 9 factorial', '362880'],
  ['9!', '362880'],
  ['what is 15% of 200', '30'],
  ['what is the square root of 144', '12'],
];

// Multi-turn follow-ups use the previous user turn as context.
const multi = [
  [['what is the capital of japan', 'what about france'], 'paris'],
  [['what is 2+2', 'and 3+3'], '6'],
  [['what is the capital of india', 'what is its currency'], 'rupee'],
  [['what is a mammal', 'give an example'], 'dog'],
  [['what is gravity', 'who discovered it'], 'newton'],
  [['what is the capital of france', 'and germany'], 'berlin'],
  [['what is 10*10', 'divide that by 4'], '25'],
  [['what is 10*10', 'multiply that by 2'], '200'],
  [['what is 10*10', 'add 5'], '105'],
  // Population / size-comparison follow-ups.
  [['what is the capital of france', 'how many people live there'], '68 million'],
  [['what is the capital of france', 'what about japan', 'which one is bigger'], 'area'],
  [['what is the capital of australia', 'what about canada', 'which one is bigger'], 'population'],
  // Running arithmetic chain.
  [['what is 12*12', 'divide that by 4', 'and add 7'], '43'],
  [['what is 100/4', 'multiply that by 3', 'subtract 10'], '65'],
  // Importance / example / detail follow-ups.
  [['what is photosynthesis', 'why is it important'], 'oxygen'],
  [['what is photosynthesis', 'why is it important', 'give me an example'], 'leaf'],
  [['what is water', 'why is it important'], 'cell'],
  [['what is a black hole', 'tell me more'], 'event horizon'],
  // Composition / distance follow-ups.
  [['tell me about the sun', 'what is it made of'], 'hydrogen'],
  [['tell me about the sun', 'how far is it from earth'], '150 million'],
  [['what is the moon', 'how far is it from earth'], '384,400'],
  // Differences.
  [['what is a mammal', 'how is it different from a reptile'], 'cold-blooded'],
  [['what is a bird', 'how is it different from a fish'], 'gills'],
  // Inventor follow-ups.
  [['who discovered gravity', 'what did he also invent'], 'telescope'],
  // Attribute follow-ups must not latch onto a wrong same-word fact.
  [['what is the largest planet', 'how many moons does it have'], '95'],
  [['tell me about jupiter', 'how many moons does it have'], '95'],
  // Height / depth follow-ups.
  [['what is the highest mountain', 'how tall is it'], '8,849'],
  [['what is the largest ocean', 'how deep is it'], 'challenger'],
  // Identity follow-up.
  [['what is water', 'what is it'], 'liquid'],
  // Biography / length follow-ups and existential "there" questions.
  [['who was mahatma gandhi', 'what was he known for'], 'non-violent'],
  [['what is the longest river', 'how long is it'], '6,650'],
  [['what is the tallest mountain', 'how many feet is that'], 'feet'],
  [['the town is 100 kilometers away', 'how many miles is that'], '62.14'],
  [['it is 100 degrees Celsius', 'how many fahrenheit is that'], '212'],
  [['what is the largest country', 'how many continents are there'], 'seven continents'],
  // A single named thing cannot be compared; ask which two.
  [['what is jupiter', 'which one is bigger'], 'which two things'],
];

let pass = 0;
let fail = 0;
for (const [q, want] of cases) {
  const out = r.resolve(q);
  const ok = out && (!want || out.text.toLowerCase().includes(want.toLowerCase()));
  if (ok) {
    pass++;
    console.log(`PASS  ${q}\n      [${out.source}] ${out.text.slice(0, 110)}`);
  } else {
    fail++;
    console.log(`FAIL  ${q}\n      got: ${out ? `[${out.source}] ${out.text}` : 'model fallback'}`);
  }
}

// Negative cases: retrieval must not invent an answer for nonsense.
const negatives = [
  'florble glim wander',
  'xyzzy plugh',
  'What is the capital of Narnia?',
  'What is the capital?',
  'Who is the king of Narnia?',
  'What is the currency of Narnia?',

  // Near-miss unknown entities: fuzzy repair must NOT collapse an unknown
  // name onto a different real word (regression for "narni" -> "pari").
  'What is the capital of Narni?',
  'What is Narni?',
  'What is the capital of Narnias?',
  'What is the currency of Narnias?',
  'Who is the president of Zorbland?',
  'What is the population of Xylophonia?',
  'What is the population of Narnia?',
  'Who discovered the flooble?',
  'What is the diameter of Jupiterland?',
  'What is the capital of Wakanda?',
  'What is flibbertigibbet?',
  'What is the diet of a glorp?',
  'What is blorptanium?',
  'Tell me about quixarion',
];
for (const q of negatives) {
  const out = r.resolve(q);
  if (out) {
    fail++;
    console.log(`FAIL (should not ground) ${q} -> [${out.source}] ${out.text}`);
  } else {
    pass++;
    console.log(`PASS  (correctly ungrounded) ${q}`);
  }
}

for (const [turns, want] of multi) {
  const messages = [];
  let out = null;
  for (const t of turns) {
    messages.push({ role: 'user', content: t });
    out = r.resolveChat(messages);
    messages.push({ role: 'assistant', content: out ? out.text : '' });
  }
  const ok = out && out.text.toLowerCase().includes(want.toLowerCase());
  if (ok) {
    pass++;
    console.log(`PASS  ${turns.join(' >> ')}\n      [${out.source}] ${out.text.slice(0, 110)}`);
  } else {
    fail++;
    console.log(`FAIL  ${turns.join(' >> ')}\n      want '${want}', got: ${out ? `[${out.source}] ${out.text}` : 'model fallback'}`);
  }
}

console.log(`\n${pass} passed, ${fail} failed (${cases.length + negatives.length + multi.length} checks)`);
process.exit(fail ? 1 : 0);
