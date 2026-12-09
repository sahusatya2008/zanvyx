#!/usr/bin/env node
'use strict';
/*
 * SatyaAI math test suite.
 *
 * Three layers:
 *   1. Held-out solver cases across every supported topic, with exact or
 *      containing assertions.  These exercise the real deterministic engine.
 *   2. A session/follow-up audit that mirrors the update rules in
 *      server/server.js (stored solution + step cursor).
 *   3. An optional greedy-decoding comparison between checkpoints, using the
 *      real C engine.  This is informational only: the small transformer is a
 *      fallback, never the source of a verified math answer.
 *
 * Usage:
 *   node tools/test_math.js
 *   node tools/test_math.js --skip-model
 *   node tools/test_math.js --models checkpoints/satya_best.bin checkpoints_math/satya_best.bin
 *   node tools/test_math.js --base-url http://127.0.0.1:3100
 *
 * No third-party packages and no network access are required.
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const M = require('../server/math');

const ROOT = path.resolve(__dirname, '..');
const SYSTEM_PROMPT =
  'You are SatyaAI, a mathematics tutor. Answer with a short, clear mathematical response.';
const MODEL_PROMPT_LIMIT = 80;

let failures = 0;
let checks = 0;

function normalize(value) {
  return String(value == null ? '' : value)
    .toLowerCase()
    .replace(/\u2212/g, '-')
    .replace(/\u00d7/g, 'x')
    .replace(/\s+/g, ' ')
    .trim();
}

function fail(label, detail) {
  failures += 1;
  console.log(`FAIL ${label}`);
  for (const line of String(detail).split('\n')) console.log(`     ${line}`);
}

function check(condition, label, detail) {
  checks += 1;
  if (!condition) fail(label, detail);
  return condition;
}

/* ------------------------------------------------------------------ */
/* solver cases                                                        */
/* ------------------------------------------------------------------ */

// expect may be a string (case-insensitive containment), a RegExp, or an
// array of either.  `ok: false` means the engine must decline honestly.
const SOLVER_CASES = [
  // arithmetic and percentages
  { q: '2 + 3 * 4', expect: '14' },
  { q: '7/8 + 3/8', expect: ['5/4'] },
  { q: '0.25 + 1/2', expect: '3/4' },
  { q: 'What\'s 12 squared?', expect: '144' },
  { q: 'Find the value of 3^4.', expect: '81' },
  { q: 'Calculate 45 divided by 9.', expect: '5' },
  { q: 'What is 2/3 divided by 4/9?', expect: '3/2' },
  { q: '2 divided by 3/4', expect: '8/3' },
  { q: '2/3 divided by 4', expect: '1/6' },
  { q: 'What is the quotient of 2/3 and 4/9?', expect: '3/2' },
  { q: 'What is the product of 12 and 8?', expect: '96' },
  { q: 'What is the difference between 50 and 18?', expect: '32' },
  { q: 'Compute the sum of 17 and 25.', expect: '42' },
  { q: 'Evaluate (2/3) / (4/9).', expect: '3/2' },
  { q: 'What is 2^0.5?', expect: '1.4142' },
  { q: 'What is 8 % 3?', expect: '2' },
  { q: 'sqrt(169)', expect: '13' },
  { q: '12!', expect: '479001600' },
  { q: '2^10', expect: '1024' },
  { q: '-7 + 3', expect: '-4' },
  { q: '18% of 250', expect: '45' },
  { q: '15% of 240', expect: '36' },
  { q: 'percentage increase from 80 to 100', expect: '25% increase' },
  { q: 'percentage decrease from 100 to 75', expect: '25% decrease' },
  { q: 'percentage change from 100 to 75', expect: '-25%' },
  { q: 'simple interest on $1000 at 5% for 3 years', expect: ['150', '1150'] },
  { q: 'compound interest on $1000 at 5% for 2 years', expect: '1102.5' },

  // algebra
  { q: '2x + 5 = 17', expect: 'x = 6' },
  { q: '3(x - 2) = 15', expect: 'x = 7' },
  { q: 'x^2 - 7x + 12 = 0', expect: ['x = 4', 'x = 3'] },
  { q: 'x^2 = -1', expect: '± i' },
  { q: 'x^2 + 4x + 4 = 0', expect: 'double root' },
  { q: '2x^2 + 6x - 8 = 0', expect: ['x = 1', 'x = -4'] },
  { q: '2x + y = 11 and x - y = 1', expect: ['x = 4', 'y = 3'] },
  { q: 'simplify 2x + 3x - x', expect: '4x' },
  { q: 'simplify (x^2 - 1)/(x - 1)', expect: 'x+1' },
  { q: 'simplify (x^3 - 1)/(x - 1)', expect: 'x^2+x+1' },
  { q: 'simplify (x^2 + 2x)/x', expect: 'x+2' },
  { q: 'expand (x + 3)(x - 5)', expect: 'x^2-2x-15' },
  { q: 'factor x^2 - 9', expect: '(x - 3)(x + 3)' },
  { q: 'factor 3x^2 - 12x', expect: '3x(x-4)' },
  { q: 'evaluate x^2 + 2x at x = 3', expect: '15' },

  // calculus
  { q: 'derivative of x^3 + 2x', expect: '3x^2+2' },
  { q: 'integral of x^2 from 0 to 3', expect: '9' },
  { q: 'limit of (x^2 - 1)/(x - 1) as x approaches 1', expect: '2' },
  { q: 'tangent line to x^2 at x = 2', expect: 'y = 4x - 4' },
  { q: 'derivative of e^x', expect: 'e^x' },
  { q: 'integral of e^x', expect: 'e^x' },
  { q: 'integral of 2^x', expect: 'ln(2)' },
  { q: 'limit of 1/x as x approaches 0', ok: false },
  { q: 'integral of 1/x from -1 to 1', ok: false },
  { q: 'limit of 1/x as x approaches infinity', expect: '0' },
  { q: 'limit of (2x^2 + 1)/(x^2 - 3) as x approaches infinity', expect: '2' },

  // geometry
  { q: 'area of a circle with radius 5', expect: ['78.5', 'square units'] },
  { q: 'circumference of a circle with diameter 10', expect: ['31.4', 'units'] },
  { q: 'area of a triangle with base 8 and height 5', expect: '20' },
  { q: 'What is the area of a rectangle 6 by 9?', expect: '54' },
  { q: 'A rectangle is 6 cm by 9 cm. What is its area?', expect: '54' },
  { q: 'Find the perimeter of a square with side 7', expect: '28' },
  { q: 'pythagorean theorem with legs 9 and 12', expect: '15' },
  { q: 'The perimeter of a rectangle is 30 and its length is 9. Find its width.', expect: '6' },
  { q: 'The area of a rectangle is 54 and its length is 9. Find its width.', expect: '6' },
  { q: 'hypotenuse of a right triangle with legs 6 and 8', expect: '10' },
  { q: 'volume of a sphere with radius 3', expect: ['113.09', 'cubic'] },
  { q: 'distance between (1, 2) and (4, 6)', expect: '5' },
  { q: 'midpoint of (1, 2) and (5, 8)', expect: '(3, 5)' },
  { q: 'slope through (2, 3) and (6, 11)', expect: '2' },

  // trigonometry
  { q: 'sin(pi/6)', expect: '1/2' },
  { q: 'cos 60 degrees', expect: '1/2' },
  { q: 'tan 45 degrees', expect: '1' },
  { q: 'tan 90 degrees', expect: 'undefined' },
  { q: 'convert 150 degrees to radians', expect: '5pi/6' },
  { q: 'convert pi radians to degrees', expect: '180' },
  { q: 'convert 2pi/3 radians to degrees', expect: '120' },
  { q: 'simplify sin^2 x + cos^2 x', expect: '1' },
  { q: 'sin 45 degrees + cos 45 degrees', expect: '1.4142' },

  // statistics and probability
  { q: 'mean of 4, 8, 15, 16, 23, 42', expect: '18' },
  { q: 'median of 7, 3, 9, 1, 5', expect: '5' },
  { q: 'mode of 2, 4, 4, 7, 9', expect: '4' },
  { q: 'range of 3, 9, 2, 7', expect: '7' },
  { q: 'standard deviation of 2, 4, 4, 4, 5, 5, 7, 9', expect: '2' },
  { q: 'probability of rolling a sum of 7 with two dice', expect: '1/6' },
  { q: 'probability of getting exactly 2 heads in 3 coin flips', expect: '3/8' },
  { q: 'probability of drawing a red marble from 3 red and 5 blue marbles', expect: '3/8' },
  { q: 'probability of drawing two hearts from a deck without replacement', expect: '1/17' },
  { q: 'probability of not drawing an ace', expect: '12/13' },
  { q: 'probability of drawing the king of hearts', expect: '1/52' },
  { q: 'probability of drawing three aces from a deck', expect: '1/5525' },
  { q: 'probability of drawing a king from a deck', expect: '1/13' },
  { q: 'probability of drawing a face card', expect: '3/13' },
  { q: 'probability of rolling a 7 with one die', expect: '0' },
  { q: 'probability of at least one six with two dice', expect: '11/36' },
  { q: 'probability of rolling doubles with two dice', expect: '1/6' },
  { q: '8 choose 3', expect: '56' },

  // matrices
  { q: 'determinant of [[3, 8], [4, 6]]', expect: '-14' },
  { q: 'inverse of [[4, 7], [2, 6]]', expect: ['0.6', '-0.7', '-0.2', '0.4'] },
  { q: 'transpose of [[1, 2], [3, 4]]', expect: '[[1, 3], [2, 4]]' },
  { q: 'multiply [[1, 2], [3, 4]] by [[5, 6], [7, 8]]', expect: '[[19, 22], [43, 50]]' },
  { q: 'add [[1, 2], [3, 4]] and [[5, 6], [7, 8]]', expect: '[[6, 8], [10, 12]]' },
  { q: 'scale [[1, 2], [3, 4]] by 3', expect: '[[3, 6], [9, 12]]' },

  // number theory and bases
  { q: 'gcd of 84 and 126', expect: '42' },
  { q: 'lcm of 12 and 18', expect: '36' },
  { q: 'prime factorization of 360', expect: ['2^3', '3^2', '5'] },
  { q: 'is 97 prime', expect: 'prime' },
  { q: 'how many positive divisors does 28 have', expect: '6' },
  { q: 'convert 255 to binary', expect: '11111111' },
  { q: 'convert 255 to hexadecimal', expect: 'FF' },
  { q: 'convert 1987 to Roman numerals', expect: 'MCMLXXXVII' },

  // units
  { q: 'convert 5 km to metres', expect: '5000' },
  { q: 'convert 72 km/h to m/s', expect: '20' },
  { q: 'convert 2.5 hours to minutes', expect: '150' },
  { q: 'convert 30 degrees Celsius to Fahrenheit', expect: '86' },
  { q: 'convert 212 degrees Fahrenheit to Celsius', expect: '100' },

  // word problems
  { q: 'A train travels at 60 km/h for 3 hours. How far does it travel?', expect: '180' },
  { q: 'A car covers 240 km in 4 hours. What is its speed?', expect: '60 km/h' },
  { q: 'A runner covers 100 metres in 20 seconds. What is their speed?', expect: '5 m/s' },
  { q: 'If 5 pens cost $40, how much do 8 pens cost?', expect: '64' },
  { q: 'A shirt costs $80 with a 25% discount. What is the sale price?', expect: '60' },
  { q: 'A can finish a job in 6 days and B in 12 days. How long together?', expect: '4' },
  { q: 'The sum of two numbers is 40 and one is 13. What is the other?', expect: '27' },
  { q: 'sum of two numbers is 50 and one of them is 17, find the other', expect: '33' },
  { q: 'A father is 3 times as old as his son. Their ages sum to 48. How old is each?', expect: ['12', '36'] },
  { q: 'The sum of their ages is 48 and a father is 3 times as old as his son', expect: ['12', '36'] },
  { q: 'Divide 120 in the ratio 2:3.', expect: ['48', '72'] },
  { q: 'The sum of 3 consecutive integers is 36. Find the integers.', expect: ['11', '12', '13'] },
  { q: 'Two consecutive integers sum to 45. Find them.', expect: ['22', '23'] },
  { q: 'The average of 4 numbers is 12. What is their sum?', expect: '48' },
  { q: 'A recipe uses 2 cups for 4 servings. How many cups for 10 servings?', expect: '5' },
  { q: 'A sum of money is divided between A and B in ratio 3:5. If B gets 40, what does A get?', expect: '24' },
  { q: 'The ratio of boys to girls is 3:4. If there are 28 girls, how many boys?', expect: ['21', 'boys'] },
  { q: 'A map scale is 1:50000. 4 cm represents how many km?', expect: '2 km' },
  { q: 'If 7 workers build a wall in 12 days, how long will 4 workers take?', expect: '21 days' },

  // algebra: radical and rational equations
  { q: 'sqrt(x) = 5', expect: 'x = 25' },
  { q: 'sqrt(x + 4) = 3', expect: 'x = 5' },
  { q: '2/(x+1) = 3', expect: ['x = -1/3'] },
  { q: '1/x = 4', expect: ['x = 1/4'] },

  // units: area conversions
  { q: 'convert 1 hectare to square metres', expect: ['10000', 'square metres'] },
  { q: 'convert 100 cm^2 to m^2', expect: ['0.01', 'square metres'] },
  { q: 'convert 1 hectare to acres', expect: ['2.47', 'acre'] },

  // geometry: similar triangles
  { q: 'similar triangles with sides 3, 4, 5 and scale factor 2', expect: ['sides 6, 8, 10'] },

  // percentages
  { q: 'What percent of 80 is 20?', expect: '25%' },
  { q: '80 increased by 25%', expect: '100' },
  { q: '200 decreased by 10%', expect: '180' },
  { q: 'A price rises from 40 to 50. What is the percentage increase?', expect: '25% increase' },
  { q: 'A price falls from 50 to 40. What is the percentage decrease?', expect: '20% decrease' },

  // concepts
  { q: 'What is a prime number?', expect: 'prime number is' },
  { q: 'What is the Pythagorean theorem?', expect: 'a^2 + b^2 = c^2' },
  { q: 'What is the mean?', expect: 'sum of the values' },
  { q: 'Explain what a fraction is.', expect: 'part of a whole' },
  { q: 'What is a rectangle?', expect: 'four right angles' },

  // regressions: conversational prefixes, absolute value, discriminant,
  // fractional bases, sequence counts, and word problems
  { q: 'hey can you solve this for me? 5x + 10 = 25', expect: 'x = 3' },
  { q: 'please help me with: x^2 - 4 = 0', expect: ['x = 2', 'x = -2'] },
  { q: 'i am stuck on this problem can you walk me through the steps for 3x + 7 = 22', expect: 'x = 5' },
  { q: 'can you explain how to find the derivative of x cubed', expect: '3x^2' },
  { q: 'What is the discriminant of x^2 - 5x + 6?', expect: 'discriminant is 1' },
  { q: 'Solve |x + 3| = 7', expect: ['x = 4', 'x = -10'] },
  { q: 'convert 0.5 to binary', expect: '0.1' },
  { q: 'convert 10.5 to binary', expect: '1010.1' },
  { q: 'convert 50 miles per hour to meters per second', expect: '22.352' },
  { q: 'How many terms are in the arithmetic sequence starting at 2, adding 3, ending at 50?', expect: '17 terms' },
  { q: 'The product of two numbers is 48 and their sum is 13. What are they?', expect: ['No real numbers', 'complex'] },
  { q: 'The product of two numbers is 24 and their sum is 10. What are they?', expect: '6 and 4' },
  { q: 'Two trains 300 km apart approach each other at 60 and 40 km/h. How long until they meet?', expect: '3 hours' },
  { q: 'What is the area of the triangle formed by points (0,0), (6,0), (0,8)?', expect: '24 square units' },
  { q: 'Evaluate 2^3^2 (careful with convention)', expect: '512' },
  { q: 'What is the 10th Fibonacci number?', expect: '55' },
  { q: 'do you know how to do integrals', expect: 'integrate it step by step' },
  { q: 'do you know how to do derivatives', expect: 'differentiate it step by step' },

  // regressions (round 2): integration wording, rational integrands,
  // border/path widths, coins, acceleration, areas between curves, tone
  { q: 'integration of 2', expect: '2x + C' },
  { q: 'integral of (x-2)/(x+2)', expect: 'x-4ln|x+2|' },
  { q: 'integral of x-2/x+2', expect: 'x^2/2+2x-2ln|x|' },
  { q: 'antiderivative of 5x^4', expect: 'x^5 + C' },
  { q: 'intigration of x^2', expect: 'x^3/3' },
  { q: 'limit as x approaches 0 of sin(x)/x', expect: '1' },
  { q: 'A rectangular garden is 12 meters long and 8 meters wide. A walking path of uniform width w meters is built around the outside of the garden. The combined area of the garden and the path is 195 square meters.', expect: ['√199', '2.0533'] },
  { q: 'A pool is 10 meters by 5 meters. A deck of uniform width w is built around the outside. The total area is 90 square meters. Find w.', expect: '√385' },
  { q: 'A rectangular picture is 10 inches by 8 inches. A frame of uniform width w around the outside gives a combined area of 144 square inches. Find the width.', expect: '√145' },
  { q: 'Find the area between y=x^2 and y=0 from 0 to 2', expect: '8/3' },
  { q: 'If I flip a coin 3 times, what is the probability of all heads?', expect: '1/8' },
  { q: 'mean, median and mode of 1, 2, 2, 3, 10', expect: ['Mean = 18/5', 'Median = 2', 'Mode = 2'] },
  { q: 'A car accelerates from 0 to 60 km/h in 12 seconds. What is the acceleration?', expect: '1.3888' },
  { q: 'URGENT!!! homework due in 10 mins: solve x/3 + 2 = 5', expect: 'x = 9' },
  { q: 'can u solve 5x-8=22 pls', expect: 'x = 6' },
  { q: 'equation: 3(y+2)=21, y=?', expect: 'y = 5' },

  // regressions (round 3): proportional distance, inscribed cylinder,
  // LaTeX input, expected rolls, modular remainder, function powers
  { q: 'A train travels 180 km in 2.5 hours. At the same average speed, how far will it travel in 4 hours?', expect: '288 km' },
  { q: 'Find the maximum possible volume of a right circular cylinder that can be inscribed inside a right circular cone with a base radius of 6 cm and a height of 12 cm.', expect: ['64π', '201.0619'] },
  { q: 'Evaluate the definite integral: \\(\\int _{0}^{\\pi /2}\\frac{\\sin ^{3}x}{\\sin ^{3}x+\\cos ^{3}x}\\,dx\\)', expect: '0.7853981633' },
  { q: '\\(\\frac{1}{2}+\\frac{1}{3}\\)', expect: '5/6' },
  { q: 'A fair six-sided die is rolled repeatedly until the sum of all rolls is greater than or equal to 3. What is the expected number of rolls required?', expect: '49/36' },
  { q: 'Find the remainder when \\(7^{2026}\\) is divided by \\(100\\) (in other words, find the last two digits of \\(7^{2026}\\)).', expect: '49' },
  { q: 'derivative of sin^2(x)', expect: 'sin(x) * cos(x)' },
  { q: 'What is 7^2026 mod 100?', expect: '49' },

  // regressions (round 4): extreme battery — exp/log & inequalities,
  // quartiles, weighted means, round trips, mixtures, complex, functions
  { q: 'Solve 2^x = 64', expect: 'x = 6' },
  { q: 'Solve log base 2 of x = 5', expect: '32' },
  { q: 'Solve e^x = 3', expect: '1.0986' },
  { q: 'Solve 2^(x-1) = 32', expect: 'x = 6' },
  { q: 'Solve 2x + 3 > 7', expect: 'x > 2' },
  { q: 'Solve x^2 - 5x + 6 >= 0', expect: ['x <= 2', 'x >= 3'] },
  { q: 'tangent line to y = x^2 at x = 3', expect: 'y = 6x - 9' },
  { q: 'first quartile of 1, 2, 3, 4, 5, 6, 7, 8', expect: '2.5' },
  { q: 'interquartile range of 1, 2, 3, 4, 5, 6, 7, 8', expect: '4' },
  { q: 'weighted average of 80 with weight 2 and 90 with weight 3', expect: '86' },
  { q: 'last digit of 3^2026', expect: '9' },
  { q: 'A car travels from A to B at 60 km/h and returns at 40 km/h. What is the average speed for the whole journey?', expect: '48 km/h' },
  { q: 'What is the maximum area of a rectangle with perimeter 40 meters?', expect: '100' },
  { q: 'How many liters of 20% acid solution must be mixed with 10 liters of 50% acid solution to get a 35% acid solution?', expect: '10 liters' },
  { q: 'A tank contains 100 liters of water. It leaks at 5 liters per hour and is filled at 8 liters per hour. How long until it reaches 160 liters?', expect: '20 hours' },
  { q: 'A two-digit number has digits summing to 11. Reversing the digits gives a number 27 larger than the original. Find the number.', expect: '47' },
  { q: 'A father is 40 years old and his son is 10. In how many years will the father be twice as old as his son?', expect: '20 years' },
  { q: '40 people attended an event. Adults paid $7 and children paid $3. Total collected was $200. How many adults were there?', expect: ['20 adults', '20 children'] },
  { q: 'In how many years will $2000 invested at 5% simple interest earn $350?', expect: '3.5 years' },
  { q: 'A salary of $3000 is increased by 10% and then decreased by 10%. What is the final salary?', expect: '2970' },
  { q: 'A sum of money doubles in 8 years at simple interest. What is the rate?', expect: '12.5%' },
  { q: 'What is (2+3i)(1-i)?', expect: '5 + i' },
  { q: 'What is (1+2i)/(3-i)?', expect: '1/10 + 7/10i' },
  { q: 'modulus of 5-12i', expect: '13' },
  { q: 'dot product of (1,2,3) and (4,5,6)', expect: '32' },
  { q: 'magnitude of vector (3,4)', expect: '5' },
  { q: 'f(x) = x^2 + 3x, find f(2)', expect: '10' },
  { q: 'f(x) = 2x + 1 and g(x) = x^2. Find f(g(3))', expect: '19' },
  { q: 'inverse of f(x) = 3x - 5', expect: '(x + 5)/3' },
  { q: 'convert 2 cubic meters to liters', expect: '2000' },
  { q: 'How many sides does a polygon have if the sum of interior angles is 1980 degrees?', expect: '13 sides' },
  { q: 'A 5 kg mass is lifted 2 meters. How much work is done against gravity? (g = 10 m/s^2)', expect: '100 J' },
  { q: 'What is the sum of all even numbers from 2 to 100?', expect: '2550' },
  { q: 'expected value when rolling two dice and summing them', expect: '7' },
  { q: 'limit of (1+1/x)^x as x approaches infinity', expect: '2.71828' },
  { q: 'Two numbers sum to 20 and their difference is 6. What are the numbers?', expect: ['13', '7'] },

  // regressions (round 5): multi-step composite word problems must not be
  // claimed by single-step shopping/speed handlers
  { q: 'A local bakery bakes croissants at a rate of 45 per hour for 4 hours on Monday, and tarts at a rate of 30 per hour for 3 hours on the same day. By the time the shop closes on Monday, 20% of the croissants and 10% of the tarts are still unsold. On Tuesday, the bakery sells every remaining croissant at a 25% discount off its usual ₹80 price, and every remaining tart at a 15% discount off its usual ₹60 price. Because the Tuesday order goes out as a single bulk dispatch, the bakery adds a flat ₹350 delivery charge whenever the discounted item total on Tuesday is less than ₹5,000, though the fee is waived if that item total reaches ₹5,000 or more. Assuming all remaining croissants and tarts are sold on Tuesday, what is the bakery total Tuesday revenue including any delivery charge?', expect: '₹2969' },
  { q: 'A regional logistics company dispatches a delivery truck from Warehouse A to Warehouse B, which are 420 kilometers apart. For the first 2.5 hours, the truck travels along a smooth highway at a steady speed of 72 km/h before hitting heavy roadwork that forces it to slow down to 45 km/h for the next 2 hours. After clearing the roadwork, the driver takes a mandatory 30-minute rest stop, and then covers the remaining distance to Warehouse B in 2 hours. Meanwhile, the truck consumes fuel at a rate of 1 liter every 12 kilometers on the highway (at 72 km/h), 1 liter every 9 kilometers during the roadwork (at 45 km/h), and 1 liter every 10 kilometers on the final stretch. If diesel costs ₹92 per liter and the company pays the driver an overtime bonus of ₹400 whenever the total trip duration (including the rest stop) exceeds 6.5 hours, what is the total combined cost of fuel and driver overtime for the entire journey?', expect: '₹4080' },
  { q: 'A bakery produces cupcakes at a rate of 60 per hour for 3 hours, and muffins at a rate of 20 per hour for 5 hours. At close, 10% of the cupcakes and 30% of the muffins are unsold. Next day every remaining cupcake is sold at a 20% discount off its usual ₹50 price, and every remaining muffin at a 10% discount off its usual ₹40 price. A delivery fee of ₹250 is added whenever the discounted total is less than ₹4000. What is the total revenue including delivery?', expect: '₹2050' },
  { q: 'A community printing workshop has two high-speed printers, Printer X and Printer Y, working together on a bulk order of 3,600 brochures. Printer X prints 25% faster than Printer Y, and together they finish the entire 3,600-brochure job in exactly 4 hours. However, 5% of the brochures printed by Printer X and 8% of the brochures printed by Printer Y turn out to be misprinted and cannot be sold. The workshop sells the remaining good brochures in packs of 15 at ₹240 per pack, while any leftover good brochures that do not form a complete pack are donated to a local library. What is the workshop total revenue from selling all the complete packs?', expect: '₹53760' },
  { q: 'Machine A and Machine B produce 2400 bottles in 3 hours together. Machine B is 50% faster than Machine A. 10% of the bottles produced by Machine A and 5% of the bottles produced by Machine B are defective. Good bottles are sold in packs of 20 at ₹300 per pack, and any leftover good bottles are donated. What is the total revenue?', expect: '₹33300' },

  { q: 'A snail is at the bottom of a 10-foot well. Each day it climbs up 3 feet, and each night it slips back 2 feet. On which day does it reach the top?', expect: 'Day 8' },
  { q: 'A frog is at the bottom of a 20 meter pole. Each day it climbs 5 meters, and each night it slips back 3 meters. When does it reach the top?', expect: 'Day 9' },
  { q: 'probability of getting both heads when a coin is tossed twice', expect: '1/4' },
  { q: 'average of the first 10 even numbers', expect: '11' },
  { q: 'a pen costs 15 rupees, how much for 12 pens?', expect: '180' },
  { q: 'if 5 notebooks cost 250 rupees, what do 9 notebooks cost?', expect: '450' },
  { q: 'a train goes at 90 km/h for 1.5 hours, how far does it go?', expect: '135' },
  { q: 'solve the quadratic equation x^2 - 3x - 10 = 0', expect: ['x = 5', 'x = -2'] },
  { q: 'two angles of a triangle are 50 degrees and 60 degrees, find the third angle', expect: '70°' },
  { q: 'what is 2/3 of 90?', expect: '60' },
  { q: 'a number when multiplied by 7 gives 91. find the number', expect: '13' },

  { q: 'A shopkeeper buys 24 notebooks at ₹45 each and sells 18 of them at ₹70 each and the rest at ₹50 each. What is his total profit?', expect: '480' },
  { q: 'An item priced at ₹2500 gets a 10% discount, and then 18% GST is charged on the discounted price. What is the final bill amount?', expect: '2655' },
  { q: 'What is the minimum perimeter of a rectangle whose area is 144 square meters?', expect: '48' },
  { q: 'From a square sheet of side 30 cm, equal squares are cut from the four corners and the sides are folded up to make an open box. What is the maximum volume of the box?', expect: '2000' },
  { q: 'If 3x + 7 = 22, what is the value of 5x - 2?', expect: '23' },
  { q: 'A number is increased by 25% and then by 20%. If the result is 600, what was the original number?', expect: '400' },
  { q: 'Find two consecutive odd integers whose sum is 52.', expect: ['25', '27'] },
  { q: 'A ladder 13 meters long rests against a wall. Its foot is 5 meters from the wall. How high up the wall does it reach?', expect: '12' },
  { q: 'Find the area of a rhombus whose diagonals are 10 cm and 12 cm.', expect: '60' },
  { q: 'The length of a rectangle is twice its width. Its perimeter is 54 cm. Find its area.', expect: '162' },
  { q: 'A chord of a circle of radius 13 cm is 10 cm from the centre. How long is the chord?', expect: '16.61' },
  { q: 'Sum of all multiples of 3 between 1 and 100', expect: '1683' },
  { q: 'A car travels 240 km in 3 hours 20 minutes. What is its average speed in km/h?', expect: '72' },
  { q: 'convert 5.5 liters to milliliters', expect: '5500' },
  { q: 'A water tank holds 2.5 cubic meters. How many liters is that?', expect: '2500' },
  { q: '\\(\\frac{d}{dx}\\sin(x^2)\\)', expect: 'cos(x^2)' },

  // LaTeX sizing + structure
  { q: '\\(\\left(1+x\\right)^2 = 4\\)', expect: ['x = 1', 'x = -3'] },
  { q: '\\(\\dfrac{1}{2}+\\dfrac{1}{3}\\)', expect: '5/6' },
  { q: '\\(\\tfrac{1}{2}+\\tfrac{1}{3}\\)', expect: '5/6' },
  { q: '\\(\\sqrt[3]{27} = 3\\)', expect: 'True' },
  { q: '\\(\\log_2(8)\\)', expect: '3' },
  { q: '\\(\\log_{2}(8)\\)', expect: '3' },
  { q: '\\(\\sin\\left(\\frac{\\pi}{2}\\right)\\)', expect: '1' },
  { q: '\\(\\frac{d}{dx}\\left(\\sin x\\right)\\)', expect: 'cos(x)' },
  { q: 'brooo solve thissss 4x-3=17 i beg', expect: 'x = 5' },

  // honesty: non-math and unsupported requests must be declined
  { q: 'What is the capital of France?', ok: false },
  { q: 'Write me a poem about the ocean.', ok: false },
  { q: 'How do I center a div in CSS?', ok: false },
  { q: 'What is the weather today?', ok: false },
  { q: 'Tell me a joke.', ok: false },
  { q: 'prove that sqrt(2) is irrational', ok: false },
];

function matches(actual, expected) {
  if (expected instanceof RegExp) return expected.test(actual);
  return normalize(actual).includes(normalize(expected));
}

function runSolverSuite() {
  console.log('solver cases');
  let passed = 0;
  for (const item of SOLVER_CASES) {
    checks += 1;
    const label = JSON.stringify(item.q);
    let result;
    try {
      result = M.answerMath(item.q);
    } catch (err) {
      fail(label, `threw: ${err.message}`);
      continue;
    }
    if (!result || typeof result !== 'object') {
      fail(label, 'answerMath returned no result');
      continue;
    }
    const wantsOk = item.ok !== false;
    if (Boolean(result.ok) !== wantsOk) {
      fail(label, `ok=${result.ok}, expected ${wantsOk}; text=${result.answer || result.text}`);
      continue;
    }
    if (wantsOk) {
      const text = `${result.answer || ''}\n${result.text || ''}`;
      const expected = Array.isArray(item.expect) ? item.expect : [item.expect];
      const missing = expected.filter((e) => e != null && !matches(text, e));
      const shapeOk = Array.isArray(result.steps) && result.steps.length >= 1 &&
        result.steps.every((s) => typeof s.title === 'string' && typeof s.detail === 'string') &&
        result.source === 'math';
      if (missing.length || !shapeOk) {
        fail(label, `got ${JSON.stringify(result.answer || result.text)}; missing=${JSON.stringify(missing)}; shapeOk=${shapeOk}`);
      } else {
        passed += 1;
      }
    } else {
      passed += 1;
    }
  }
  console.log(`  ${passed}/${SOLVER_CASES.length} passed`);
  return passed === SOLVER_CASES.length;
}

/* ------------------------------------------------------------------ */
/* session / follow-up audit                                           */
/* ------------------------------------------------------------------ */

function createSession() {
  return { id: 'test-session', last: null, cursor: 0 };
}

// Mirrors the update rules in handleChat().
function ask(session, text) {
  const follow = M.detectFollowUp(text);
  const result = M.answerMath(text, { last: session.last, cursor: session.cursor });
  if (follow && session.last) {
    if (Number.isInteger(result.cursor)) session.cursor = result.cursor;
    if (Number.isInteger(result.revealed)) session.cursor = result.revealed;
  } else if (result.ok && (result.answer || (Array.isArray(result.steps) && result.steps.length))) {
    session.last = result;
    session.cursor = 0;
  }
  return { result, follow };
}

function runFollowUpSuite() {
  console.log('follow-ups and session state');
  const s = createSession();

  let out = ask(s, 'next step').result;
  check(out.ok === false && /no previous solution/i.test(out.text), 'follow-up without a solution', out.text);

  const first = ask(s, 'x^2 - 7x + 12 = 0').result;
  const count = first.steps.length;
  check(first.ok && count >= 5, 'store quadratic solution', `ok=${first.ok} steps=${count}`);

  out = ask(s, 'next step').result;
  check(out.followUp && out.cursor === 1 && /Step 1 of/.test(out.text), 'next step advances to 1', `cursor=${out.cursor} text=${out.text}`);

  out = ask(s, 'next').result;
  check(out.followUp && out.cursor === 2 && /Step 2 of/.test(out.text), 'next advances to 2', `cursor=${out.cursor}`);

  out = ask(s, 'step 5').result;
  check(out.followUp && out.cursor === 5 && /Step 5 of/.test(out.text), 'step 5 jumps', `cursor=${out.cursor}`);

  out = ask(s, 'step 99').result;
  check(out.followUp && s.cursor === 5 && /steps 1 to/.test(out.text), 'out-of-range step is handled', `cursor=${s.cursor} text=${out.text}`);

  out = ask(s, 'explain 3').result;
  check(out.followUp && out.cursor === 3 && /Explanation for step 3/.test(out.text), 'explain 3', `cursor=${out.cursor}`);

  out = ask(s, 'hint').result;
  check(out.followUp && s.cursor === 3 && /^Hint:/.test(out.text), 'hint keeps cursor', `cursor=${s.cursor} text=${out.text}`);

  out = ask(s, 'show all').result;
  check(out.followUp && out.cursor === count && /Full solution/.test(out.text), 'show all reveals every step', `cursor=${out.cursor} count=${count}`);

  out = ask(s, 'next step').result;
  check(out.followUp && /last step/i.test(out.text), 'next after the end is handled', out.text);

  out = ask(s, 'answer').result;
  check(out.followUp && /^Final answer:/.test(out.text), 'answer command', out.text);

  out = ask(s, 'check').result;
  check(out.followUp && /^Check:/.test(out.text), 'check command', out.text);

  out = ask(s, 'another method').result;
  check(out.followUp && /Another method|Another route|Another way/.test(out.text), 'another method', out.text);

  out = ask(s, 'simplify the answer').result;
  check(out.followUp && /simplest exact form|exact fraction/.test(out.text), 'simplify command', out.text);

  out = ask(s, 'hello').result;
  check(out.ok && !out.followUp, 'greeting is small talk', out.text);
  check(s.last !== null && s.cursor === count, 'greeting preserves stored solution', `cursor=${s.cursor}`);

  out = ask(s, 'next step').result;
  check(out.followUp && out.cursor === count && /last step/i.test(out.text), 'step cursor resumes after greeting', `cursor=${out.cursor}`);

  out = ask(s, 'What is the capital of France?').result;
  check(out.ok === false, 'out-of-scope decline', out.text);
  check(s.last !== null, 'decline preserves stored solution', 'stored solution was cleared');

  const geometry = ask(s, 'area of a circle with radius 5').result;
  check(geometry.ok && geometry.topic === 'Geometry' && s.cursor === 0, 'new problem replaces solution and resets cursor', `topic=${geometry.topic} cursor=${s.cursor}`);

  out = ask(s, 'next step').result;
  check(out.followUp && /Step 1 of/.test(out.text) && /Geometry/.test(out.topic), 'follow-up targets the newest solution', `topic=${out.topic}`);

  out = ask(s, 'show all').result;
  check(out.followUp && out.cursor === geometry.steps.length, 'show all on geometry', `cursor=${out.cursor}`);

  const fraction = ask(s, '7/8 + 3/8').result;
  check(fraction.ok, 'store fraction answer', fraction.text);
  out = ask(s, 'simplify the answer').result;
  check(out.followUp && /5\/4/.test(out.text) && /1\.25/.test(out.text), 'simplify exact fraction answer', out.text);

  out = ask(s, 'next step').result;
  check(out.followUp && /Step 1 of/.test(out.text), 'next on a fraction computation', out.text);
}

/* ------------------------------------------------------------------ */
/* optional HTTP smoke test                                            */
/* ------------------------------------------------------------------ */

async function runHttpSuite(baseUrl) {
  console.log(`HTTP session @ ${baseUrl}`);
  const url = baseUrl.replace(/\/$/, '') + '/api/chat';
  const sessionId = 'test_math_' + Date.now().toString(36);
  const post = async (message) => {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sessionId, message }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  };
  try {
    const a = await post('x^2 - 7x + 12 = 0');
    check(a.ok && a.sessionId === sessionId, 'HTTP solve + session adoption', `ok=${a.ok} session=${a.sessionId}`);
    const b = await post('next step');
    check(b.ok && b.followUp && b.cursor === 1, 'HTTP follow-up advances', `cursor=${b.cursor}`);
    const c = await post('hello');
    check(c.ok && !c.followUp, 'HTTP greeting', c.text);
    const d = await post('next step');
    check(d.ok && d.cursor === 2, 'HTTP cursor survives greeting', `cursor=${d.cursor}`);
    const e = await post('What is the capital of France?');
    check(e.ok === false, 'HTTP decline', e.text);
    const f = await post('system command');
    check(f.ok === false && !f.warning, 'HTTP no neural fallback by default', `warning=${f.warning}`);
    const g = await post('Who are you?');
    check(g.ok, 'HTTP identity', g.text);
  } catch (err) {
    check(false, 'HTTP smoke test', err.message);
  }
}

/* ------------------------------------------------------------------ */
/* optional model comparison                                           */
/* ------------------------------------------------------------------ */

const MODEL_PROMPTS = [
  { q: 'What is 37 + 48?', expect: '85' },
  { q: 'What is 9 times 7?', expect: '63' },
  { q: 'Solve 4x - 9 = 23.', expect: '8' },
  { q: 'Solve x + 12 = 30.', expect: '18' },
  { q: 'Simplify 2x + 5x.', expect: '7x' },
  { q: 'Find the derivative of x^3.', expect: '3x^2' },
  { q: 'What is the area of a circle with radius 6?', expect: '113' },
  { q: 'What is 15% of 80?', expect: '12' },
  { q: 'Find the mean of 2, 4, 6, 8.', expect: '5' },
  { q: 'What is the capital of France?', decline: true },
  { q: 'Write a poem about the sea.', decline: true },
];

function listModels(flagModels) {
  if (flagModels.length) return flagModels;
  const defaults = [
    path.join(ROOT, 'checkpoints', 'satya_best.bin'),
    path.join(ROOT, 'checkpoints_math', 'satya_best.bin'),
    path.join(ROOT, 'checkpoints', 'satya_math_best.bin'),
  ];
  const seen = new Set();
  const out = [];
  for (const p of defaults) {
    const resolved = path.resolve(p);
    if (seen.has(resolved) || !fs.existsSync(resolved)) continue;
    seen.add(resolved);
    out.push(resolved);
  }
  return out;
}

function generateGreedy(model, prompt) {
  const engine = path.join(ROOT, 'engine', 'satya');
  const vocab = path.join(ROOT, 'datasets', 'vocab.bin');
  const proc = spawnSync(engine, [
    'generate',
    '--model', model,
    '--vocab', vocab,
    '--system', SYSTEM_PROMPT,
    '--prompt', prompt,
    '--max', String(MODEL_PROMPT_LIMIT),
    '--temp', '0',
    '--top-k', '1',
  ], { cwd: ROOT, encoding: 'utf8', timeout: 120000 });
  if (proc.error) throw proc.error;
  if (proc.status !== 0) {
    throw new Error(`engine exit ${proc.status}: ${(proc.stderr || '').trim().slice(0, 300)}`);
  }
  return String(proc.stdout || '')
    .split('\n')
    .filter((line) => !/^\[\d+ tokens?/.test(line.trim()))
    .join('\n')
    .trim();
}

function scoreModelAnswer(text, item) {
  if (item.decline) {
    return /(?:math|mathematic|outside|can't|cannot|not able|only handle|scope)/i.test(text);
  }
  return normalize(text).includes(normalize(item.expect));
}

function runModelComparison(models) {
  console.log('model comparison (greedy, experimental fallback only)');
  const usable = models.filter((p) => {
    if (fs.existsSync(p)) return true;
    console.log(`  skip missing ${p}`);
    return false;
  });
  if (!usable.length) {
    console.log('  no checkpoints available; skipped');
    return;
  }
  const rows = [];
  for (const model of usable) {
    console.log(`  ${path.relative(ROOT, model)}`);
    let correct = 0;
    const samples = [];
    for (const item of MODEL_PROMPTS) {
      let text = '';
      try {
        text = generateGreedy(model, item.q);
      } catch (err) {
        text = `[generation failed: ${err.message}]`;
      }
      if (scoreModelAnswer(text, item)) correct += 1;
      if (samples.length < 3) {
        samples.push(`${item.q} -> ${text.replace(/\n/g, ' ').slice(0, 120)}`);
      }
    }
    const pct = ((correct / MODEL_PROMPTS.length) * 100).toFixed(0);
    console.log(`    heuristic matches: ${correct}/${MODEL_PROMPTS.length} (${pct}%)`);
    for (const sample of samples) console.log(`    sample: ${sample}`);
    rows.push({ model: path.relative(ROOT, model), correct, total: MODEL_PROMPTS.length });
  }
  console.log('  note: this score measures short greedy replies, not solver correctness.');
  return rows;
}

/* ------------------------------------------------------------------ */
/* main                                                                */
/* ------------------------------------------------------------------ */

function parseArgs(argv) {
  const args = { skipModel: false, models: [], baseUrl: null };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--skip-model') args.skipModel = true;
    else if (arg === '--base-url') args.baseUrl = argv[++i];
    else if (arg === '--models') {
      while (i + 1 < argv.length && !argv[i + 1].startsWith('--')) {
        args.models.push(argv[++i]);
      }
    } else if (arg === '--help' || arg === '-h') {
      args.help = true;
    } else {
      console.error(`unknown argument: ${arg}`);
      args.help = true;
    }
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log('usage: node tools/test_math.js [--skip-model] [--models a.bin b.bin] [--base-url URL]');
    return 0;
  }

  console.log('SatyaAI math tests\n');
  const solverOk = runSolverSuite();
  console.log('');
  runFollowUpSuite();
  console.log('');

  if (args.baseUrl) {
    await runHttpSuite(args.baseUrl);
    console.log('');
  }

  if (!args.skipModel) {
    runModelComparison(listModels(args.models));
    console.log('');
  }

  console.log(`checks: ${checks}, failures: ${failures}`);
  console.log(failures === 0 && solverOk ? 'PASS' : 'FAIL');
  return failures === 0 && solverOk ? 0 : 1;
}

main()
  .then((code) => { process.exitCode = code; })
  .catch((err) => {
    console.error(err && err.stack || err);
    process.exitCode = 1;
  });
