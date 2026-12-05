'use strict';
/*
 * Short definitions of core mathematics concepts.
 *
 * These are local, curated definitions used only when a question asks what a
 * mathematical term means.  They are never used to answer a computation.
 */

const DEFINITIONS = {
  "absolute value": "The absolute value of a number is its distance from zero on the number line.",
  "acute angle": "An acute angle measures less than 90 degrees.",
  "area": "Area is the amount of surface a two-dimensional shape covers.",
  "arithmetic sequence": "An arithmetic sequence adds a constant difference to each term.",
  "circle": "A circle is the set of all points at a fixed distance from a center point.",
  "circumference": "The circumference is the distance around a circle, equal to 2\u03c0r.",
  "coefficient": "A coefficient is the number multiplied by a variable in a term.",
  "complementary angles": "Complementary angles add up to 90 degrees.",
  "composite number": "A composite number is a whole number greater than 1 that has more than two positive divisors.",
  "compound interest": "Compound interest is A = P(1 + r/n)^(nt), where interest is added to the principal.",
  "cone": "A cone is a three-dimensional solid with a circular base and a single vertex.",
  "congruent": "Congruent figures have the same size and shape.",
  "constant": "A constant is a fixed value that does not change.",
  "coordinate plane": "The coordinate plane is a grid formed by a horizontal x-axis and a vertical y-axis.",
  "cosine": "In a right triangle, cosine is the ratio of the adjacent side to the hypotenuse.",
  "cube": "A cube is a three-dimensional solid with six square faces.",
  "cube root": "The cube root of a number is a value that, when cubed, gives that number.",
  "cylinder": "A cylinder is a three-dimensional solid with two parallel circular bases.",
  "decimal": "A decimal is a number written with a decimal point to represent parts of a whole.",
  "derivative": "The derivative measures the instantaneous rate of change of a function.",
  "determinant": "The determinant is a number associated with a square matrix that indicates whether the matrix is invertible.",
  "diameter": "The diameter is a straight line through the center of a circle connecting two points on the circle; it is twice the radius.",
  "discriminant": "The discriminant of ax^2 + bx + c = 0 is b^2 - 4ac; it tells how many real roots the equation has.",
  "distance formula": "The distance between (x1, y1) and (x2, y2) is sqrt((x2 - x1)^2 + (y2 - y1)^2).",
  "domain": "The domain of a function is the set of all valid inputs.",
  "equation": "An equation is a mathematical statement that two expressions are equal.",
  "equilateral triangle": "An equilateral triangle has three equal sides and three 60-degree angles.",
  "even number": "An even number is a whole number divisible by 2.",
  "exponent": "An exponent tells how many times a base is multiplied by itself.",
  "expression": "An expression is a combination of numbers, variables, and operations without an equals sign.",
  "factorial": "The factorial n! is the product of all positive integers from 1 to n.",
  "fraction": "A fraction represents part of a whole, written as a numerator over a denominator.",
  "function": "A function is a rule that assigns exactly one output to each input.",
  "geometric sequence": "A geometric sequence multiplies each term by a constant ratio.",
  "hypotenuse": "The hypotenuse is the longest side of a right triangle, opposite the right angle.",
  "inequality": "An inequality compares two expressions using <, >, \u2264, or \u2265.",
  "integer": "An integer is a whole number that can be positive, negative, or zero.",
  "integral": "An integral accumulates quantities; the definite integral gives signed area under a curve.",
  "irrational number": "An irrational number cannot be written as a simple fraction of two integers; its decimal expansion does not terminate or repeat.",
  "isosceles triangle": "An isosceles triangle has at least two equal sides.",
  "limit": "A limit describes the value a function approaches as its input approaches a point.",
  "linear equation": "A linear equation is an equation whose variable has degree 1; its graph is a straight line.",
  "logarithm": "A logarithm answers the question: to what power must the base be raised to get a given number?",
  "matrix": "A matrix is a rectangular array of numbers arranged in rows and columns.",
  "mean": "The mean is the sum of the values divided by the number of values.",
  "median": "The median is the middle value when the data are ordered, or the average of the two middle values.",
  "midpoint": "The midpoint of a segment is the point halfway between its endpoints.",
  "mode": "The mode is the value that appears most often in a data set.",
  "obtuse angle": "An obtuse angle measures more than 90 degrees but less than 180 degrees.",
  "odd number": "An odd number is a whole number that is not divisible by 2.",
  "ordered pair": "An ordered pair (x, y) gives the coordinates of a point on the coordinate plane.",
  "origin": "The origin is the point (0, 0) where the x-axis and y-axis meet.",
  "parabola": "A parabola is the U-shaped curve that is the graph of a quadratic function.",
  "parallelogram": "A parallelogram is a quadrilateral with opposite sides parallel.",
  "percentage": "A percentage is a ratio out of 100.",
  "perimeter": "Perimeter is the distance around a two-dimensional shape.",
  "pi": "Pi is the ratio of a circle's circumference to its diameter, approximately 3.14159.",
  "polygon": "A polygon is a closed plane figure made of straight line segments.",
  "prime number": "A prime number is a whole number greater than 1 with exactly two positive divisors: 1 and itself.",
  "probability": "Probability measures how likely an event is, from 0 (impossible) to 1 (certain).",
  "polynomial": "A polynomial is a sum of terms of the form a x^n, where n is a non-negative integer and a is a number.",
  "proportion": "A proportion is an equation stating that two ratios are equal.",
  "pyramid": "A pyramid is a three-dimensional solid with a polygonal base and triangular faces meeting at a vertex.",
  "pythagorean theorem": "The Pythagorean theorem states that in a right triangle, a^2 + b^2 = c^2, where c is the hypotenuse.",
  "quadratic equation": "A quadratic equation has the form ax^2 + bx + c = 0 with a not zero.",
  "quadrilateral": "A quadrilateral is a polygon with four sides.",
  "radius": "The radius is the distance from the center of a circle to any point on the circle.",
  "range": "The range of a function is the set of all possible outputs.",
  "ratio": "A ratio compares two quantities by division.",
  "rational number": "A rational number can be written as a fraction a/b, where a and b are integers and b is not zero.",
  "real number": "A real number is any number on the number line, including rational and irrational numbers.",
  "rectangle": "A rectangle is a quadrilateral with four right angles.",
  "rhombus": "A rhombus is a parallelogram with four equal sides.",
  "right angle": "A right angle measures exactly 90 degrees.",
  "right triangle": "A right triangle has one 90-degree angle.",
  "scalene triangle": "A scalene triangle has three sides of different lengths.",
  "similar": "Similar figures have the same shape but may differ in size; corresponding angles are equal and side lengths are proportional.",
  "simple interest": "Simple interest is I = P \u00d7 r \u00d7 t, where P is principal, r is the annual rate, and t is time in years.",
  "sine": "In a right triangle, sine is the ratio of the opposite side to the hypotenuse.",
  "slope": "Slope measures the steepness of a line: rise over run, or (y2 - y1)/(x2 - x1).",
  "sphere": "A sphere is the set of all points at a fixed distance from a center point in three dimensions.",
  "square": "A square is a rectangle with four equal sides.",
  "square root": "The square root of a number is a value that, when multiplied by itself, gives that number.",
  "supplementary angles": "Supplementary angles add up to 180 degrees.",
  "tangent": "In a right triangle, tangent is the ratio of the opposite side to the adjacent side.",
  "term": "A term is a single number, variable, or product of numbers and variables in an expression.",
  "trapezoid": "A trapezoid is a quadrilateral with at least one pair of parallel sides.",
  "triangle": "A triangle is a polygon with three sides and three angles.",
  "variable": "A variable is a symbol, usually a letter, that represents an unknown or changing value.",
  "vertical angles": "Vertical angles are opposite angles formed by two intersecting lines; they are equal.",
  "volume": "Volume is the amount of space a three-dimensional object occupies.",
  "y-intercept": "The y-intercept is the point where a graph crosses the y-axis.",
};

function clean(value) {
  return String(value == null ? '' : value)
    .toLowerCase()
    .replace(/[?!.]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function lookup(raw) {
  const text = clean(raw);
  if (!text) return null;
  const patterns = [
    /^(?:what|who)\s+(?:is|are)\s+(?:(?:an|a|the)\s+)?(.+)$/,
    /^(?:define|describe)\s+(?:(?:an|a|the)\s+)?(.+)$/,
    /^what\s+does\s+(?:(?:an|a|the)\s+)?(.+?)\s+mean$/,
    /^what\s+is\s+the\s+definition\s+of\s+(?:(?:an|a|the)\s+)?(.+)$/,
    /^(?:give|provide)\s+(?:me\s+)?(?:a\s+)?(?:short\s+)?definition\s+of\s+(?:(?:an|a|the)\s+)?(.+)$/,
    /^(?:explain|tell\s+me\s+about)\s+(?:what\s+)?(?:(?:an|a|the)\s+)?(.+?)(?:\s+is|\s+means)?$/,
  ];
  let term = null;
  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match && match[1]) { term = clean(match[1]); break; }
  }
  if (!term) return null;
  term = term.replace(/^(?:an|a|the)\s+/, '').replace(/\s+(?:in math|in mathematics)$/, '').trim();
  if (DEFINITIONS[term]) return { term, definition: DEFINITIONS[term] };
  if (term.endsWith('s') && DEFINITIONS[term.slice(0, -1)]) {
    const singular = term.slice(0, -1);
    return { term: singular, definition: DEFINITIONS[singular] };
  }
  return null;
}

module.exports = { lookup, DEFINITIONS };
