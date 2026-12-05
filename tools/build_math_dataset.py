#!/usr/bin/env python3
"""Build a mathematics-only instruction corpus for SatyaAI.

Every answer is computed locally by this script (integer arithmetic, exact
fractions, and the standard library's math module).  No external API, package,
or prebuilt model is involved.

Output is the same one-example-per-line chat format used by the C trainer:

    <|system|>...<|user|>...<|assistant|>...<|end|>

Run `tools/pack_corpus.py` afterwards to reuse the existing fixed BPE
tokenizer; changing the tokenizer would invalidate the checkpoint.
"""
from __future__ import annotations

import argparse
import ast
import json
import math
import random
from fractions import Fraction
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SYSTEM = ("You are SatyaAI, a mathematics tutor. "
          "Answer with a short, clear mathematical response.")

EXAMPLES: list[tuple[str, str, str]] = []
SEEN: set[str] = set()
COUNTS: dict[str, int] = {}
DUPLICATE_STREAK = 0


class CorpusExhausted(Exception):
    """Raised when a generator runs out of unique prompts."""


# --------------------------------------------------------------------------
# helpers
# --------------------------------------------------------------------------

def add(category: str, prompt: str, answer: str) -> bool:
    global DUPLICATE_STREAK
    prompt = " ".join(str(prompt).split())
    answer = " ".join(str(answer).split())
    if not prompt or not answer:
        DUPLICATE_STREAK += 1
        if DUPLICATE_STREAK > 20000:
            raise CorpusExhausted(category)
        return False
    key = prompt.lower()
    if key in SEEN:
        DUPLICATE_STREAK += 1
        if DUPLICATE_STREAK > 20000:
            raise CorpusExhausted(category)
        return False
    DUPLICATE_STREAK = 0
    SEEN.add(key)
    EXAMPLES.append((category, prompt, answer))
    COUNTS[category] = COUNTS.get(category, 0) + 1
    return True


def fmt(value) -> str:
    if isinstance(value, Fraction):
        if value.denominator == 1:
            return str(value.numerator)
        return f"{value.numerator}/{value.denominator}"
    if isinstance(value, float):
        if abs(value - round(value)) < 1e-9:
            return str(int(round(value)))
        return f"{value:.6f}".rstrip("0").rstrip(".")
    return str(value)


def fmt2(value: float) -> str:
    if abs(value - round(value)) < 1e-9:
        return str(int(round(value)))
    return f"{value:.2f}"


def money(value) -> str:
    x = float(value)
    if abs(x - round(x)) < 1e-9:
        return f"${int(round(x))}"
    return f"${x:.2f}"


def plural(n, singular: str, plural_form: str | None = None) -> str:
    word = singular if abs(float(n) - 1) < 1e-9 else (plural_form or singular + "s")
    return f"{fmt2(float(n))} {word}"


def ordinal(n: int) -> str:
    if 10 <= n % 100 <= 20:
        suffix = "th"
    else:
        suffix = {1: "st", 2: "nd", 3: "rd"}.get(n % 10, "th")
    return f"{n}{suffix}"


def ask(expr: str, rng: random.Random) -> str:
    return rng.choice([
        f"What is {expr}?",
        f"Calculate {expr}.",
        f"Compute {expr}.",
        f"Evaluate {expr}.",
        f"Work out {expr}.",
    ])


def short_answer(value, rng: random.Random, expr: str | None = None) -> str:
    choices = [
        f"{value}",
        f"{value}.",
        f"The answer is {value}.",
        f"It is {value}.",
    ]
    if expr:
        choices.append(f"{expr} = {value}.")
    return rng.choice(choices)


def eval_arith(expr: str) -> Fraction:
    """Evaluate a generated expression made only of integers and + - * / **."""
    tree = ast.parse(expr, mode="eval")

    def ev(node):
        if isinstance(node, ast.Expression):
            return ev(node.body)
        if isinstance(node, ast.Constant) and isinstance(node.value, int):
            return Fraction(node.value)
        if isinstance(node, ast.UnaryOp) and isinstance(node.op, ast.USub):
            return -ev(node.operand)
        if isinstance(node, ast.UnaryOp) and isinstance(node.op, ast.UAdd):
            return ev(node.operand)
        if isinstance(node, ast.BinOp):
            left = ev(node.left)
            right = ev(node.right)
            if isinstance(node.op, ast.Add):
                return left + right
            if isinstance(node.op, ast.Sub):
                return left - right
            if isinstance(node.op, ast.Mult):
                return left * right
            if isinstance(node.op, ast.Div):
                return left / right
            if isinstance(node.op, ast.Pow):
                return left ** int(right)
        raise ValueError(f"unsupported expression: {expr}")

    return ev(tree)


def linear_term(coefficient: int, variable: str = "x") -> str:
    if coefficient == 1:
        return variable
    if coefficient == -1:
        return f"-{variable}"
    return f"{coefficient}{variable}"


def linear_side(coefficient: int, constant: int, variable: str = "x") -> str:
    if coefficient == 0:
        return str(constant)
    term = linear_term(coefficient, variable)
    if constant == 0:
        return term
    sign = "+" if constant > 0 else "-"
    return f"{term} {sign} {abs(constant)}"


# --------------------------------------------------------------------------
# arithmetic
# --------------------------------------------------------------------------

def gen_arithmetic(rng: random.Random, target: int) -> None:
    made = 0
    while made < target:
        kind = rng.randrange(12)
        if kind == 0:
            a, b = rng.randint(2, 999), rng.randint(2, 999)
            expr = f"{a} + {b}"
            answer = eval_arith(expr)
        elif kind == 1:
            a, b = rng.randint(100, 1200), rng.randint(2, 900)
            expr = f"{a} - {b}"
            answer = eval_arith(expr)
        elif kind == 2:
            a, b = rng.randint(2, 99), rng.randint(2, 99)
            expr = f"{a} * {b}"
            answer = eval_arith(expr)
        elif kind == 3:
            b = rng.randint(2, 40)
            q = rng.randint(2, 60)
            expr = f"{b * q} / {b}"
            answer = eval_arith(expr)
        elif kind == 4:
            a = rng.randint(2, 99)
            expr = f"{a} / {rng.randint(2, 20)}"
            answer = eval_arith(expr)
        elif kind == 5:
            a, b, c = rng.randint(2, 30), rng.randint(2, 20), rng.randint(2, 12)
            expr = f"{a} + {b} * {c}"
            answer = eval_arith(expr)
        elif kind == 6:
            a, b, c = rng.randint(2, 20), rng.randint(2, 20), rng.randint(2, 12)
            expr = f"({a} + {b}) * {c}"
            answer = eval_arith(expr)
        elif kind == 7:
            a, b = rng.randint(2, 20), rng.randint(2, 10)
            expr = f"{a} ** {b}"
            answer = eval_arith(expr)
        elif kind == 8:
            n = rng.randint(2, 30)
            answer = Fraction(n * n)
            add("arithmetic", rng.choice([
                f"What is the square root of {n * n}?",
                f"Find the square root of {n * n}.",
                f"sqrt({n * n}) = ?",
            ]), short_answer(answer, rng))
            made += 1
            continue
        elif kind == 9:
            n = rng.randint(2, 10)
            answer = Fraction(math.factorial(n))
            add("arithmetic", rng.choice([
                f"What is {n} factorial?",
                f"Evaluate {n}!.",
                f"Compute {n}!",
            ]), short_answer(answer, rng))
            made += 1
            continue
        elif kind == 10:
            p = rng.choice([5, 10, 15, 20, 25, 30, 40, 50, 60, 75, 80, 90])
            n = rng.choice([20, 40, 60, 80, 120, 160, 200, 240, 320, 400, 500])
            expr = f"{p}% of {n}"
            answer = Fraction(p * n, 100)
            add("arithmetic", rng.choice([
                f"What is {p}% of {n}?",
                f"Find {p}% of {n}.",
                f"Calculate {p} percent of {n}.",
            ]), short_answer(fmt(answer), rng, expr))
            made += 1
            continue
        elif kind == 11:
            d1 = rng.randint(2, 12)
            d2 = rng.randint(2, 12)
            n1 = rng.randint(1, d1 * 3)
            n2 = rng.randint(1, d2 * 3)
            expr = f"({n1}/{d1}) + ({n2}/{d2})"
            answer = Fraction(n1, d1) + Fraction(n2, d2)
            add("arithmetic", rng.choice([
                f"What is {n1}/{d1} + {n2}/{d2}?",
                f"Calculate {n1}/{d1} plus {n2}/{d2}.",
                f"Add the fractions {n1}/{d1} and {n2}/{d2}.",
            ]), short_answer(fmt(answer), rng))
            made += 1
            continue

        prompt = ask(expr, rng)
        if add("arithmetic", prompt, short_answer(fmt(answer), rng, expr)):
            made += 1

    # English-language arithmetic paraphrases.
    made = 0
    while made < max(400, target // 6):
        a, b = rng.randint(2, 90), rng.randint(2, 90)
        mode = rng.randrange(5)
        if mode == 0:
            prompt = rng.choice([f"Add {a} and {b}.", f"What is {a} plus {b}?", f"Find the sum of {a} and {b}."])
            answer = Fraction(a + b)
        elif mode == 1:
            hi, lo = max(a, b), min(a, b)
            prompt = rng.choice([f"Subtract {lo} from {hi}.", f"What is {hi} minus {lo}?"])
            answer = Fraction(hi - lo)
        elif mode == 2:
            prompt = rng.choice([f"Multiply {a} by {b}.", f"What is {a} times {b}?", f"Find the product of {a} and {b}."])
            answer = Fraction(a * b)
        elif mode == 3:
            b = rng.randint(2, 20)
            q = rng.randint(2, 30)
            prompt = rng.choice([f"Divide {b * q} by {b}.", f"What is {b * q} divided by {b}?"])
            answer = Fraction(q)
        else:
            n = rng.randint(3, 20)
            prompt = rng.choice([f"What is {n} squared?", f"Find {n} squared.", f"Evaluate {n}^2."])
            answer = Fraction(n * n)
        if add("arithmetic", prompt, short_answer(fmt(answer), rng)):
            made += 1


# --------------------------------------------------------------------------
# algebra
# --------------------------------------------------------------------------

def gen_algebra(rng: random.Random, target: int) -> None:
    made = 0
    while made < target:
        kind = rng.randrange(10)
        if kind == 0:
            x = rng.randint(-12, 12)
            a = rng.choice([2, 3, 4, 5, 6, 7, 8, 9])
            b = rng.randint(-25, 25)
            c = a * x + b
            prompt = f"Solve {linear_side(a, b)} = {c} for x."
            if rng.random() < 0.35:
                answer = f"Subtract {b} from both sides to get {a}x = {c - b}, so x = {x}."
            else:
                answer = f"x = {x}."
        elif kind == 1:
            x = rng.randint(-10, 10)
            a = rng.choice([2, 3, 4, 5])
            b = rng.randint(-8, 8)
            c = a * (x + b)
            prompt = f"Solve {a}(x {'+' if b >= 0 else '-'} {abs(b)}) = {c}."
            answer = f"Divide both sides by {a}: x {'+' if b >= 0 else '-'} {abs(b)} = {x + b}, so x = {x}."
        elif kind == 2:
            x = rng.randint(-8, 8)
            a = rng.randint(2, 8)
            c = rng.randint(2, 6)
            while c == a:
                c = rng.randint(2, 6)
            b = rng.randint(-10, 10)
            d = (a - c) * x + b
            prompt = f"Solve {linear_side(a, b)} = {linear_side(c, d)}."
            answer = f"Move the x terms to one side and the numbers to the other, giving x = {x}."
        elif kind == 3:
            a = rng.randint(2, 10)
            b = rng.randint(-20, 20)
            x = rng.randint(-10, 10)
            c = Fraction(x, a) + b
            if c.denominator != 1:
                continue
            prompt = f"Solve x/{a} {'+' if b >= 0 else '-'} {abs(b)} = {int(c)}."
            answer = f"x/{a} = {int(c) - b}, so x = {x}."
        elif kind == 4:
            r1 = rng.randint(-9, 9)
            r2 = rng.randint(-9, 9)
            b = -(r1 + r2)
            c = r1 * r2
            lhs = "x^2"
            if b:
                lhs += f" {'+' if b > 0 else '-'} {abs(b)}x"
            if c:
                lhs += f" {'+' if c > 0 else '-'} {abs(c)}"
            prompt = rng.choice([f"Solve {lhs} = 0.", f"Find the roots of {lhs} = 0."])
            if r1 == r2:
                answer = f"x = {r1} (a repeated root)."
            else:
                answer = f"x = {r1} or x = {r2}."
        elif kind == 5:
            a = rng.choice([2, 3, 4])
            r1 = rng.randint(-6, 6)
            r2 = rng.randint(-6, 6)
            b = a * (-(r1 + r2))
            c = a * r1 * r2
            lhs = f"{a}x^2"
            if b:
                lhs += f" {'+' if b > 0 else '-'} {abs(b)}x"
            if c:
                lhs += f" {'+' if c > 0 else '-'} {abs(c)}"
            prompt = f"Solve {lhs} = 0."
            answer = f"Divide by {a} and factor: x = {r1} or x = {r2}."
        elif kind == 6:
            r1 = rng.randint(-8, 8)
            r2 = rng.randint(-8, 8)
            b = -(r1 + r2)
            c = r1 * r2
            expr = "x^2"
            if b:
                expr += f" {'+' if b > 0 else '-'} {abs(b)}x"
            if c:
                expr += f" {'+' if c > 0 else '-'} {abs(c)}"
            prompt = rng.choice([f"Factor {expr}.", f"Factorise {expr}."])
            f1 = f"(x {'+' if -r1 >= 0 else '-'} {abs(r1)})"
            f2 = f"(x {'+' if -r2 >= 0 else '-'} {abs(r2)})"
            answer = f"{f1}{f2}" if r1 != r2 else f"{f1}^2"
        elif kind == 7:
            a = rng.randint(1, 8)
            b = rng.randint(1, 8)
            c = a + b
            d = a * b
            prompt = rng.choice([
                f"Expand (x + {a})(x + {b}).",
                f"Multiply (x + {a}) by (x + {b}).",
            ])
            answer = f"x^2 + {c}x + {d}"
        elif kind == 8:
            a, b, c = rng.randint(2, 7), rng.randint(-9, 9), rng.randint(-9, 9)
            x = rng.randint(-6, 6)
            expr = f"{a}x^2 {'+' if b >= 0 else '-'} {abs(b)}x {'+' if c >= 0 else '-'} {abs(c)}"
            value = a * x * x + b * x + c
            prompt = rng.choice([f"Evaluate {expr} at x = {x}.", f"Find the value of {expr} when x = {x}."])
            answer = f"Substitute x = {x}: {value}."
        else:
            x = rng.randint(-9, 9)
            y = rng.randint(-9, 9)
            while x == 0 or y == 0:
                x = rng.randint(-9, 9)
                y = rng.randint(-9, 9)
            a, b = rng.randint(1, 5), rng.randint(1, 5)
            c, d = rng.randint(1, 5), rng.randint(-5, 5)
            if a * d - b * c == 0:
                continue
            e = a * x + b * y
            f = c * x + d * y
            prompt = f"Solve the system {linear_side(a, b)} = {e} and {linear_side(c, d)} = {f}."
            answer = f"x = {x}, y = {y}."

        if add("algebra", prompt, answer):
            made += 1

    # Sequences.
    made = 0
    while made < max(500, target // 5):
        mode = rng.randrange(4)
        if mode == 0:
            a, d, n = rng.randint(1, 20), rng.randint(2, 12), rng.randint(3, 8)
            terms = [a + d * i for i in range(n)]
            prompt = f"Find the next term in the sequence {', '.join(map(str, terms))}."
            answer = f"{a + d * n}."
        elif mode == 1:
            a, d, n = rng.randint(1, 20), rng.randint(2, 12), rng.randint(5, 25)
            prompt = f"What is the {ordinal(n)} term of the arithmetic sequence starting at {a} with common difference {d}?"
            answer = f"{a + d * (n - 1)}."
        elif mode == 2:
            a, r, n = rng.randint(1, 6), rng.randint(2, 4), rng.randint(3, 6)
            terms = [a * r ** i for i in range(n)]
            prompt = f"Find the next term in the sequence {', '.join(map(str, terms))}."
            answer = f"{a * r ** n}."
        else:
            a, d, n = rng.randint(1, 10), rng.randint(1, 8), rng.randint(5, 30)
            total = n * (2 * a + (n - 1) * d) // 2
            prompt = f"What is the sum of the first {n} terms of the sequence {a}, {a + d}, {a + 2 * d}, ...?"
            answer = f"{total}."
        if add("algebra", prompt, answer):
            made += 1


# --------------------------------------------------------------------------
# word problems
# --------------------------------------------------------------------------

NAMES = ["Sam", "Maya", "Arjun", "Lena", "Noah", "Priya", "Omar", "Elena", "Kai", "Zara"]
ITEMS = [
    ("pen", "pens"), ("book", "books"), ("apple", "apples"), ("notebook", "notebooks"),
    ("pencil", "pencils"), ("ticket", "tickets"), ("toy", "toys"), ("orange", "oranges"),
]


def gen_word(rng: random.Random, target: int) -> None:
    made = 0
    while made < target:
        kind = rng.randrange(14)
        name = rng.choice(NAMES)
        item_s, item_p = rng.choice(ITEMS)

        if kind == 0:
            speed = rng.randint(20, 120)
            hours = rng.randint(2, 9)
            dist = speed * hours
            prompt = rng.choice([
                f"A train travels at {speed} km/h for {hours} hours. How far does it travel?",
                f"A car travels at {speed} km/h for {hours} hours. What distance does it cover?",
            ])
            answer = f"It travels {plural(dist, 'kilometre')}."
        elif kind == 1:
            speed = rng.randint(20, 100)
            hours = rng.randint(2, 8)
            dist = speed * hours
            prompt = f"A car travels {dist} km in {hours} hours. What is its average speed?"
            answer = f"{speed} km/h."
        elif kind == 2:
            speed = rng.randint(20, 100)
            hours = rng.randint(2, 8)
            dist = speed * hours
            prompt = f"A train travels {dist} km at {speed} km/h. How long does the journey take?"
            answer = f"{plural(hours, 'hour')}."
        elif kind == 3:
            qty = rng.randint(2, 12)
            price = rng.randint(2, 15)
            total = qty * price
            prompt = f"{name} buys {qty} {item_p} at ${price} each. What is the total cost?"
            answer = f"The total cost is {money(total)}."
        elif kind == 4:
            q1 = rng.randint(2, 10)
            unit = rng.randint(2, 12)
            q2 = rng.randint(3, 20)
            c1 = q1 * unit
            total = q2 * unit
            prompt = f"If {q1} {item_p} cost ${c1}, how much do {q2} {item_p} cost?"
            answer = f"They cost {money(total)}."
        elif kind == 5:
            price = rng.choice([20, 30, 40, 50, 60, 80, 100, 120, 150, 200])
            pct = rng.choice([10, 15, 20, 25, 30, 40, 50])
            sale = price * (100 - pct) / 100
            prompt = rng.choice([
                f"A shirt costs ${price} with a {pct}% discount. What is the sale price?",
                f"A ${price} jacket is {pct}% off. What is the sale price?",
            ])
            answer = f"The sale price is {money(sale)}."
        elif kind == 6:
            a = rng.randint(8, 40)
            b = rng.randint(8, 40)
            total = a + b
            prompt = f"The sum of two numbers is {total} and one is {a}. What is the other number?"
            answer = f"The other number is {b}."
        elif kind == 7:
            start = rng.randint(1, 20)
            n = rng.choice([3, 4, 5])
            total = n * start + n * (n - 1) // 2
            nums = [start + i for i in range(n)]
            prompt = f"The sum of {n} consecutive integers is {total}. Find the integers."
            answer = f"They are {', '.join(map(str, nums))}."
        elif kind == 8:
            son = rng.randint(6, 18)
            k = rng.choice([2, 3, 4])
            father = k * son
            total = father + son
            prompt = f"A father is {k} times as old as his son. The sum of their ages is {total}. How old is each?"
            answer = f"The son is {son} and the father is {father}."
        elif kind == 9:
            younger = rng.randint(5, 20)
            diff = rng.randint(2, 12)
            older = younger + diff
            total = younger + older
            prompt = f"A is {diff} years older than B. The sum of their ages is {total}. Find their ages."
            answer = f"B is {younger} and A is {older}."
        elif kind == 10:
            a, b = rng.choice([(6, 12), (4, 12), (8, 24), (10, 15), (12, 6), (9, 18), (5, 20)])
            together = Fraction(a * b, a + b)
            prompt = f"A can finish a job in {a} days and B can finish it in {b} days. How long will they take working together?"
            answer = f"{fmt(together)} days."
        elif kind == 11:
            v1, p1 = rng.choice([(2, 20), (3, 30), (4, 40), (5, 10)])
            v2, p2 = rng.choice([(3, 50), (2, 60), (4, 70), (5, 80)])
            concentration = (v1 * p1 + v2 * p2) / (v1 + v2)
            prompt = f"Mix {v1} litres of a {p1}% solution with {v2} litres of a {p2}% solution. What is the concentration of the mixture?"
            answer = f"{fmt2(concentration)}%."
        elif kind == 12:
            parts = rng.choice([(2, 3), (3, 2), (1, 4), (4, 1), (2, 5), (5, 3)])
            total = (parts[0] + parts[1]) * rng.randint(4, 12)
            a = total * parts[0] // (parts[0] + parts[1])
            b = total - a
            prompt = f"Divide {total} in the ratio {parts[0]}:{parts[1]}. What are the two parts?"
            answer = f"The parts are {a} and {b}."
        else:
            adults = rng.randint(10, 80)
            children = rng.randint(10, 80)
            adult_price = rng.choice([8, 10, 12, 15])
            child_price = rng.choice([4, 5, 6, 8])
            while child_price == adult_price:
                child_price = rng.choice([4, 5, 6, 8])
            total_tickets = adults + children
            revenue = adults * adult_price + children * child_price
            prompt = (f"Tickets cost ${adult_price} for adults and ${child_price} for children. "
                      f"{total_tickets} tickets were sold for a total of ${revenue}. "
                      f"How many adult and child tickets were sold?")
            answer = f"{adults} adult and {children} child tickets."

        if add("word_problems", prompt, answer):
            made += 1


# --------------------------------------------------------------------------
# geometry
# --------------------------------------------------------------------------

def gen_geometry(rng: random.Random, target: int) -> None:
    made = 0
    while made < target:
        kind = rng.randrange(12)
        if kind == 0:
            r = rng.randint(1, 25)
            area = math.pi * r * r
            prompt = rng.choice([f"Find the area of a circle with radius {r}.", f"What is the area of a circle of radius {r}?"])
            answer = f"The area is approximately {fmt2(area)} square units."
        elif kind == 1:
            r = rng.randint(1, 25)
            circumference = 2 * math.pi * r
            prompt = rng.choice([f"Find the circumference of a circle with radius {r}.", f"What is the circumference of a circle of radius {r}?"])
            answer = f"The circumference is approximately {fmt2(circumference)} units."
        elif kind == 2:
            d = rng.choice([2, 4, 6, 8, 10, 12, 14, 16, 20])
            area = math.pi * (d / 2) ** 2
            prompt = f"Find the area of a circle with diameter {d}."
            answer = f"The area is approximately {fmt2(area)} square units."
        elif kind == 3:
            l, w = rng.randint(2, 40), rng.randint(2, 40)
            area = l * w
            prompt = rng.choice([f"Find the area of a rectangle with length {l} and width {w}.", f"A rectangle is {l} cm by {w} cm. What is its area?"])
            answer = f"The area is {area} square units."
        elif kind == 4:
            l, w = rng.randint(2, 40), rng.randint(2, 40)
            perimeter = 2 * (l + w)
            prompt = f"Find the perimeter of a rectangle with length {l} and width {w}."
            answer = f"The perimeter is {perimeter} units."
        elif kind == 5:
            b, h = rng.randint(2, 30), rng.randint(2, 30)
            area = Fraction(b * h, 2)
            prompt = f"Find the area of a triangle with base {b} and height {h}."
            answer = f"The area is {fmt(area)} square units."
        elif kind == 6:
            a, b = rng.choice([(3, 4), (5, 12), (6, 8), (8, 15), (7, 24), (9, 12), (12, 16)])
            c = math.isqrt(a * a + b * b)
            prompt = rng.choice([f"Find the hypotenuse of a right triangle with legs {a} and {b}.", f"A right triangle has legs {a} and {b}. How long is the hypotenuse?"])
            answer = f"The hypotenuse is {c} units."
        elif kind == 7:
            side = rng.randint(2, 20)
            volume = side ** 3
            surface = 6 * side * side
            if rng.random() < 0.5:
                prompt = f"Find the volume of a cube with side length {side}."
                answer = f"The volume is {volume} cubic units."
            else:
                prompt = f"Find the surface area of a cube with side length {side}."
                answer = f"The surface area is {surface} square units."
        elif kind == 8:
            r = rng.randint(1, 10)
            volume = 4 / 3 * math.pi * r ** 3
            prompt = f"Find the volume of a sphere with radius {r}."
            answer = f"The volume is approximately {fmt2(volume)} cubic units."
        elif kind == 9:
            r = rng.randint(1, 10)
            h = rng.randint(2, 20)
            volume = math.pi * r * r * h
            prompt = f"Find the volume of a cylinder with radius {r} and height {h}."
            answer = f"The volume is approximately {fmt2(volume)} cubic units."
        elif kind == 10:
            x1, y1 = rng.randint(-8, 8), rng.randint(-8, 8)
            x2, y2 = rng.randint(-8, 8), rng.randint(-8, 8)
            while (x1, y1) == (x2, y2):
                x2, y2 = rng.randint(-8, 8), rng.randint(-8, 8)
            mode = rng.randrange(3)
            if mode == 0:
                distance = math.hypot(x2 - x1, y2 - y1)
                prompt = f"Find the distance between ({x1}, {y1}) and ({x2}, {y2})."
                answer = f"The distance is {fmt2(distance)} units."
            elif mode == 1:
                mx, my = Fraction(x1 + x2, 2), Fraction(y1 + y2, 2)
                prompt = f"Find the midpoint of the segment from ({x1}, {y1}) to ({x2}, {y2})."
                answer = f"The midpoint is ({fmt(mx)}, {fmt(my)})."
            else:
                if x2 == x1:
                    continue
                slope = Fraction(y2 - y1, x2 - x1)
                prompt = f"Find the slope of the line through ({x1}, {y1}) and ({x2}, {y2})."
                answer = f"The slope is {fmt(slope)}."
        else:
            n = rng.randint(3, 12)
            names = {3: "triangle", 4: "quadrilateral", 5: "pentagon", 6: "hexagon", 7: "heptagon",
                     8: "octagon", 9: "nonagon", 10: "decagon", 11: "hendecagon", 12: "dodecagon"}
            if rng.random() < 0.5:
                total = (n - 2) * 180
                prompt = f"What is the sum of the interior angles of a {names[n]}?"
                answer = f"The sum is {total} degrees."
            else:
                each = Fraction((n - 2) * 180, n)
                prompt = f"What is each interior angle of a regular {names[n]}?"
                answer = f"Each interior angle is {fmt(each)} degrees."

        if add("geometry", prompt, answer):
            made += 1


# --------------------------------------------------------------------------
# trigonometry
# --------------------------------------------------------------------------

TRIG_TABLE = {
    0: {"sin": "0", "cos": "1", "tan": "0"},
    30: {"sin": "1/2", "cos": "sqrt(3)/2", "tan": "sqrt(3)/3"},
    45: {"sin": "sqrt(2)/2", "cos": "sqrt(2)/2", "tan": "1"},
    60: {"sin": "sqrt(3)/2", "cos": "1/2", "tan": "sqrt(3)"},
    90: {"sin": "1", "cos": "0", "tan": "undefined"},
    120: {"sin": "sqrt(3)/2", "cos": "-1/2", "tan": "-sqrt(3)"},
    135: {"sin": "sqrt(2)/2", "cos": "-sqrt(2)/2", "tan": "-1"},
    150: {"sin": "1/2", "cos": "-sqrt(3)/2", "tan": "-sqrt(3)/3"},
    180: {"sin": "0", "cos": "-1", "tan": "0"},
    210: {"sin": "-1/2", "cos": "-sqrt(3)/2", "tan": "sqrt(3)/3"},
    225: {"sin": "-sqrt(2)/2", "cos": "-sqrt(2)/2", "tan": "1"},
    240: {"sin": "-sqrt(3)/2", "cos": "-1/2", "tan": "sqrt(3)"},
    270: {"sin": "-1", "cos": "0", "tan": "undefined"},
    300: {"sin": "-sqrt(3)/2", "cos": "1/2", "tan": "-sqrt(3)"},
    315: {"sin": "-sqrt(2)/2", "cos": "sqrt(2)/2", "tan": "-1"},
    330: {"sin": "-1/2", "cos": "sqrt(3)/2", "tan": "-sqrt(3)/3"},
    360: {"sin": "0", "cos": "1", "tan": "0"},
}

RADIAN_ANGLES = {
    30: "pi/6", 45: "pi/4", 60: "pi/3", 90: "pi/2",
    120: "2pi/3", 135: "3pi/4", 150: "5pi/6", 180: "pi",
    210: "7pi/6", 225: "5pi/4", 240: "4pi/3", 270: "3pi/2",
    300: "5pi/3", 315: "7pi/4", 330: "11pi/6", 360: "2pi",
}

TRIG_IDENTITIES = [
    ("Simplify sin^2 x + cos^2 x.", "sin^2 x + cos^2 x = 1."),
    ("Simplify 1 - sin^2 x.", "1 - sin^2 x = cos^2 x."),
    ("Simplify 1 - cos^2 x.", "1 - cos^2 x = sin^2 x."),
    ("What is tan x in terms of sine and cosine?", "tan x = sin x / cos x."),
    ("What is the Pythagorean identity for sine and cosine?", "sin^2 x + cos^2 x = 1."),
    ("State the double-angle identity for sin 2x.", "sin 2x = 2 sin x cos x."),
    ("State the double-angle identity for cos 2x.", "cos 2x = cos^2 x - sin^2 x."),
    ("State the sine addition formula.", "sin(A + B) = sin A cos B + cos A sin B."),
    ("State the cosine addition formula.", "cos(A + B) = cos A cos B - sin A sin B."),
    ("What is the reciprocal of sin x?", "The reciprocal of sin x is csc x = 1/sin x."),
    ("What is the reciprocal of cos x?", "The reciprocal of cos x is sec x = 1/cos x."),
    ("What is the reciprocal of tan x?", "The reciprocal of tan x is cot x = 1/tan x."),
]

SIN_RATIONAL = [
    ("sin 0°", Fraction(0)), ("sin 30°", Fraction(1, 2)), ("sin 90°", Fraction(1)),
    ("sin 150°", Fraction(1, 2)), ("sin 180°", Fraction(0)), ("sin 210°", Fraction(-1, 2)),
    ("sin 270°", Fraction(-1)), ("sin 330°", Fraction(-1, 2)), ("sin 360°", Fraction(0)),
]

COS_RATIONAL = [
    ("cos 0°", Fraction(1)), ("cos 60°", Fraction(1, 2)), ("cos 90°", Fraction(0)),
    ("cos 120°", Fraction(-1, 2)), ("cos 180°", Fraction(-1)), ("cos 240°", Fraction(-1, 2)),
    ("cos 270°", Fraction(0)), ("cos 300°", Fraction(1, 2)), ("cos 360°", Fraction(1)),
]


def gen_trig(rng: random.Random, target: int) -> None:
    made = 0
    while made < target:
        kind = rng.randrange(9)
        if kind in (0, 1):
            fn = rng.choice(["sin", "cos", "tan"])
            angle = rng.choice(list(TRIG_TABLE))
            value = TRIG_TABLE[angle][fn]
            if value == "undefined":
                continue
            if kind == 0:
                prompt = rng.choice([
                    f"What is {fn} {angle} degrees?",
                    f"Find {fn}({angle}°).",
                    f"Evaluate {fn} of {angle} degrees.",
                ])
            else:
                rad = RADIAN_ANGLES.get(angle)
                if not rad:
                    continue
                prompt = f"What is {fn}({rad})?"
            answer = f"{value}."
        elif kind == 2:
            deg = rng.choice(list(RADIAN_ANGLES))
            rad = RADIAN_ANGLES[deg]
            if rng.random() < 0.5:
                prompt = f"Convert {deg} degrees to radians."
                answer = f"{rad} radians."
            else:
                prompt = f"Convert {rad} radians to degrees."
                answer = f"{deg} degrees."
        elif kind == 3:
            fn, angle = rng.choice([
                ("sin", 30), ("sin", 45), ("sin", 60), ("cos", 30),
                ("cos", 45), ("cos", 60), ("tan", 30), ("tan", 45), ("tan", 60),
            ])
            value = TRIG_TABLE[angle][fn]
            prompt = rng.choice([
                f"If {fn} x = {value}, what is x in degrees for an acute angle?",
                f"Find the acute angle whose {fn} is {value}.",
            ])
            answer = f"{angle} degrees."
        elif kind == 4:
            prompt, answer = rng.choice(TRIG_IDENTITIES)
        elif kind == 5:
            prompt = rng.choice([
                "What is the sine rule?",
                "State the law of sines.",
            ])
            answer = "a/sin A = b/sin B = c/sin C."
        elif kind == 6:
            angle = rng.randint(1, 89)
            fn = rng.choice(["sin", "cos", "tan"])
            value = round(getattr(math, fn)(math.radians(angle)), 4)
            prompt = rng.choice([
                f"What is {fn} {angle}°? Give the value to four decimal places.",
                f"Find {fn}({angle}°) to four decimal places.",
            ])
            answer = f"{value:.4f}."
        elif kind == 7:
            hyp = rng.choice([4, 6, 8, 10, 12, 20, 30, 40])
            rise = rng.choice([2, 3, 4, 5, 6, 8, 10, 12])
            mode = rng.randrange(4)
            if mode == 0:
                prompt = f"In a right triangle, the hypotenuse is {hyp} and one angle is 30°. Find the side opposite that angle."
                answer = f"The opposite side is {hyp // 2}."
            elif mode == 1:
                prompt = f"In a right triangle, the side adjacent to a 60° angle is {rise}. Find the hypotenuse."
                answer = f"The hypotenuse is {rise * 2}."
            elif mode == 2:
                prompt = f"A ladder leans at 30° to the ground and reaches a height of {rise} metres. How long is the ladder?"
                answer = f"The ladder is {rise * 2} metres long."
            else:
                prompt = f"A ramp of length {hyp} metres makes a 30° angle with the ground. How high does it rise?"
                answer = f"It rises {hyp // 2} metres."
        else:
            left, lv = rng.choice(SIN_RATIONAL)
            right, rv = rng.choice(COS_RATIONAL)
            if rng.random() < 0.5:
                prompt = f"Evaluate {left} + {right}."
                answer = f"{fmt(lv + rv)}."
            else:
                prompt = f"Evaluate {left} - {right}."
                answer = f"{fmt(lv - rv)}."

        if add("trigonometry", prompt, answer):
            made += 1


# --------------------------------------------------------------------------
# statistics, probability, combinatorics
# --------------------------------------------------------------------------

def gen_stats_prob(rng: random.Random, target: int) -> None:
    made = 0
    while made < target:
        kind = rng.randrange(12)
        if kind == 0:
            n = rng.randint(5, 9)
            values = [rng.randint(1, 50) for _ in range(n)]
            total = sum(values)
            # Make the mean an integer or a clean half.
            values[0] += (n - total % n) % n
            total = sum(values)
            mean = Fraction(total, n)
            prompt = rng.choice([f"Find the mean of {', '.join(map(str, values))}.", f"What is the average of {', '.join(map(str, values))}?"])
            answer = f"The mean is {fmt(mean)}."
        elif kind == 1:
            n = rng.randint(5, 9)
            values = [rng.randint(1, 40) for _ in range(n)]
            ordered = sorted(values)
            median = Fraction(ordered[n // 2]) if n % 2 else Fraction(ordered[n // 2 - 1] + ordered[n // 2], 2)
            prompt = f"Find the median of {', '.join(map(str, values))}."
            answer = f"The median is {fmt(median)}."
        elif kind == 2:
            base = [rng.randint(1, 20) for _ in range(4)]
            mode = rng.randint(1, 20)
            values = base + [mode, mode]
            rng.shuffle(values)
            prompt = f"Find the mode of {', '.join(map(str, values))}."
            answer = f"The mode is {mode}."
        elif kind == 3:
            values = [rng.randint(1, 60) for _ in range(rng.randint(5, 9))]
            prompt = f"Find the range of {', '.join(map(str, values))}."
            answer = f"The range is {max(values) - min(values)}."
        elif kind == 4:
            values = [rng.randint(1, 12) for _ in range(rng.randint(4, 7))]
            mean = sum(values) / len(values)
            variance = sum((v - mean) ** 2 for v in values) / len(values)
            prompt = f"Find the population standard deviation of {', '.join(map(str, values))}."
            answer = f"It is approximately {fmt2(math.sqrt(variance))}."
        elif kind == 5:
            total = rng.randint(2, 12)
            count = sum(1 for a in range(1, 7) for b in range(1, 7) if a + b == total)
            prompt = f"What is the probability of rolling a sum of {total} with two dice?"
            answer = f"{Fraction(count, 36)}."
        elif kind == 6:
            red, blue = rng.randint(2, 12), rng.randint(2, 12)
            prompt = f"A bag has {red} red marbles and {blue} blue marbles. What is the probability of drawing a red marble?"
            answer = f"{Fraction(red, red + blue)}."
        elif kind == 7:
            heads = rng.randint(1, 3)
            flips = 3
            count = math.comb(flips, heads)
            prompt = f"What is the probability of getting exactly {heads} heads in {flips} fair coin flips?"
            answer = f"{Fraction(count, 2 ** flips)}."
        elif kind == 8:
            n = rng.randint(5, 12)
            k = rng.randint(2, min(5, n - 1))
            prompt = rng.choice([f"How many ways are there to choose {k} items from {n}?", f"What is {n} choose {k}?"])
            answer = f"{math.comb(n, k)}."
        elif kind == 9:
            n = rng.randint(4, 8)
            k = rng.randint(2, min(4, n))
            prompt = f"How many ways can {k} of {n} people be arranged in order?"
            answer = f"{math.perm(n, k)}."
        elif kind == 10:
            prompt = "What is the expected value of one roll of a fair six-sided die?"
            answer = "3.5."
        else:
            prompt = rng.choice([
                "What is the probability of drawing a heart from a standard deck of cards?",
                "What is the probability of drawing an ace from a standard deck?",
                "What is the probability of drawing a red card from a standard deck?",
            ])
            answer = {
                "heart": "1/4.",
                "ace": "1/13.",
                "red": "1/2.",
            }[("heart" if "heart" in prompt else "ace" if "ace" in prompt else "red")]

        if add("statistics_probability", prompt, answer):
            made += 1


# --------------------------------------------------------------------------
# matrices
# --------------------------------------------------------------------------

def mat_str(m: list[list]) -> str:
    return "[" + ", ".join("[" + ", ".join(fmt(x) for x in row) + "]" for row in m) + "]"


def gen_matrices(rng: random.Random, target: int) -> None:
    made = 0
    while made < target:
        kind = rng.randrange(6)
        a, b, c, d = (rng.randint(-6, 6) for _ in range(4))
        det = a * d - b * c
        if kind == 0 and det != 0:
            prompt = f"Find the determinant of [[{a}, {b}], [{c}, {d}]]."
            answer = f"The determinant is {det}."
        elif kind == 1 and det != 0:
            inv = [[Fraction(d, det), Fraction(-b, det)], [Fraction(-c, det), Fraction(a, det)]]
            prompt = f"Find the inverse of [[{a}, {b}], [{c}, {d}]]."
            answer = f"The inverse is {mat_str(inv)}."
        elif kind == 2:
            prompt = f"Find the transpose of [[{a}, {b}], [{c}, {d}]]."
            answer = f"The transpose is {mat_str([[a, c], [b, d]])}."
        elif kind == 3:
            e, f, g, h = (rng.randint(-5, 5) for _ in range(4))
            product = [[a * e + b * g, a * f + b * h], [c * e + d * g, c * f + d * h]]
            prompt = f"Multiply [[{a}, {b}], [{c}, {d}]] by [[{e}, {f}], [{g}, {h}]]."
            answer = f"The product is {mat_str(product)}."
        elif kind == 4:
            e, f, g, h = (rng.randint(-5, 5) for _ in range(4))
            total = [[a + e, b + f], [c + g, d + h]]
            prompt = f"Add [[{a}, {b}], [{c}, {d}]] and [[{e}, {f}], [{g}, {h}]]."
            answer = f"The sum is {mat_str(total)}."
        else:
            k = rng.randint(-4, 4)
            prompt = f"Multiply the matrix [[{a}, {b}], [{c}, {d}]] by the scalar {k}."
            answer = f"The result is {mat_str([[k * a, k * b], [k * c, k * d]])}."
        if add("matrices", prompt, answer):
            made += 1


# --------------------------------------------------------------------------
# number theory, bases, percentages, ratios
# --------------------------------------------------------------------------

def is_prime(n: int) -> bool:
    if n < 2:
        return False
    if n % 2 == 0:
        return n == 2
    p = 3
    while p * p <= n:
        if n % p == 0:
            return False
        p += 2
    return True


def prime_factors(n: int) -> list[int]:
    factors = []
    p = 2
    while p * p <= n:
        while n % p == 0:
            factors.append(p)
            n //= p
        p += 1
    if n > 1:
        factors.append(n)
    return factors


def to_roman(n: int) -> str:
    table = [
        (1000, "M"), (900, "CM"), (500, "D"), (400, "CD"), (100, "C"),
        (90, "XC"), (50, "L"), (40, "XL"), (10, "X"), (9, "IX"),
        (5, "V"), (4, "IV"), (1, "I"),
    ]
    out = []
    for value, numeral in table:
        while n >= value:
            out.append(numeral)
            n -= value
    return "".join(out)


def gen_number_misc(rng: random.Random, target: int) -> None:
    made = 0
    while made < target:
        kind = rng.randrange(14)
        if kind == 0:
            a, b = rng.randint(2, 200), rng.randint(2, 200)
            prompt = rng.choice([f"Find the GCD of {a} and {b}.", f"What is the greatest common divisor of {a} and {b}?"])
            answer = f"{math.gcd(a, b)}."
        elif kind == 1:
            a, b = rng.randint(2, 40), rng.randint(2, 40)
            prompt = rng.choice([f"Find the LCM of {a} and {b}.", f"What is the least common multiple of {a} and {b}?"])
            answer = f"{math.lcm(a, b)}."
        elif kind == 2:
            n = rng.randint(10, 300)
            prompt = f"Is {n} prime?"
            answer = f"{'Yes' if is_prime(n) else 'No'}."
        elif kind == 3:
            n = rng.randint(12, 600)
            factors = prime_factors(n)
            expression = " × ".join(map(str, factors))
            prompt = rng.choice([f"Find the prime factorization of {n}.", f"Write {n} as a product of primes."])
            answer = f"{n} = {expression}."
        elif kind == 4:
            n = rng.randint(12, 200)
            divisors = [d for d in range(1, n + 1) if n % d == 0]
            prompt = f"How many positive divisors does {n} have?"
            answer = f"It has {len(divisors)} divisors."
        elif kind == 5:
            n = rng.randint(1, 3999)
            prompt = f"Convert {n} to Roman numerals."
            answer = f"{to_roman(n)}."
        elif kind == 6:
            n = rng.randint(5, 511)
            prompt = rng.choice([f"Convert {n} to binary.", f"Write {n} in base 2."])
            answer = f"{bin(n)[2:]}."
        elif kind == 7:
            n = rng.randint(5, 1000)
            prompt = f"Convert {n} to hexadecimal."
            answer = f"{n:X}."
        elif kind == 8:
            bits = rng.choice(["1010", "1111", "1001", "11001", "101101", "111000", "1000001"])
            n = int(bits, 2)
            prompt = f"Convert {bits} binary to decimal."
            answer = f"{n}."
        elif kind == 9:
            n = rng.randint(10, 5000)
            prompt = f"Convert {n} to octal."
            answer = f"{n:o}."
        elif kind == 10:
            total = rng.choice([60, 80, 100, 120, 150, 180, 240, 300])
            parts = rng.choice([(2, 3), (3, 2), (1, 4), (4, 1), (2, 5), (5, 3)])
            a = total * parts[0] // sum(parts)
            b = total - a
            prompt = f"Divide {total} in the ratio {parts[0]}:{parts[1]}."
            answer = f"The parts are {a} and {b}."
        elif kind == 11:
            pct = rng.choice([5, 10, 12, 15, 20, 25, 30, 40, 50, 75])
            n = rng.choice([40, 60, 80, 120, 160, 200, 240, 300, 400, 500])
            prompt = f"What is {pct}% of {n}?"
            answer = f"{fmt(Fraction(pct * n, 100))}."
        elif kind == 12:
            a = rng.choice([20, 25, 40, 50, 60, 80, 100, 120, 150, 200])
            b = a + rng.choice([5, 10, 15, 20, 25, 30, 50])
            change = Fraction((b - a) * 100, a)
            prompt = f"What is the percentage increase from {a} to {b}?"
            answer = f"{fmt(change)}%."
        else:
            n = rng.randint(2, 20)
            prompt = f"What is the absolute value of {-n}?"
            answer = f"{n}."

        if add("number_misc", prompt, answer):
            made += 1


# --------------------------------------------------------------------------
# math concepts
# --------------------------------------------------------------------------

CONCEPTS = {
    "pi": "Pi is the ratio of a circle's circumference to its diameter, approximately 3.14159.",
    "prime number": "A prime number is a whole number greater than 1 with exactly two positive divisors: 1 and itself.",
    "composite number": "A composite number is a whole number greater than 1 that has more than two positive divisors.",
    "even number": "An even number is a whole number divisible by 2.",
    "odd number": "An odd number is a whole number that is not divisible by 2.",
    "integer": "An integer is a whole number that can be positive, negative, or zero.",
    "rational number": "A rational number can be written as a fraction a/b, where a and b are integers and b is not zero.",
    "irrational number": "An irrational number cannot be written as a simple fraction of two integers; its decimal expansion does not terminate or repeat.",
    "real number": "A real number is any number on the number line, including rational and irrational numbers.",
    "fraction": "A fraction represents part of a whole, written as a numerator over a denominator.",
    "decimal": "A decimal is a number written with a decimal point to represent parts of a whole.",
    "percentage": "A percentage is a ratio out of 100.",
    "ratio": "A ratio compares two quantities by division.",
    "proportion": "A proportion is an equation stating that two ratios are equal.",
    "polynomial": "A polynomial is a sum of terms of the form a x^n, where n is a non-negative integer and a is a number.",
    "variable": "A variable is a symbol, usually a letter, that represents an unknown or changing value.",
    "coefficient": "A coefficient is the number multiplied by a variable in a term.",
    "constant": "A constant is a fixed value that does not change.",
    "term": "A term is a single number, variable, or product of numbers and variables in an expression.",
    "expression": "An expression is a combination of numbers, variables, and operations without an equals sign.",
    "equation": "An equation is a mathematical statement that two expressions are equal.",
    "inequality": "An inequality compares two expressions using <, >, ≤, or ≥.",
    "linear equation": "A linear equation is an equation whose variable has degree 1; its graph is a straight line.",
    "quadratic equation": "A quadratic equation has the form ax^2 + bx + c = 0 with a not zero.",
    "parabola": "A parabola is the U-shaped curve that is the graph of a quadratic function.",
    "discriminant": "The discriminant of ax^2 + bx + c = 0 is b^2 - 4ac; it tells how many real roots the equation has.",
    "function": "A function is a rule that assigns exactly one output to each input.",
    "domain": "The domain of a function is the set of all valid inputs.",
    "range": "The range of a function is the set of all possible outputs.",
    "slope": "Slope measures the steepness of a line: rise over run, or (y2 - y1)/(x2 - x1).",
    "y-intercept": "The y-intercept is the point where a graph crosses the y-axis.",
    "exponent": "An exponent tells how many times a base is multiplied by itself.",
    "logarithm": "A logarithm answers the question: to what power must the base be raised to get a given number?",
    "factorial": "The factorial n! is the product of all positive integers from 1 to n.",
    "absolute value": "The absolute value of a number is its distance from zero on the number line.",
    "square root": "The square root of a number is a value that, when multiplied by itself, gives that number.",
    "cube root": "The cube root of a number is a value that, when cubed, gives that number.",
    "mean": "The mean is the sum of the values divided by the number of values.",
    "median": "The median is the middle value when the data are ordered, or the average of the two middle values.",
    "mode": "The mode is the value that appears most often in a data set.",
    "probability": "Probability measures how likely an event is, from 0 (impossible) to 1 (certain).",
    "matrix": "A matrix is a rectangular array of numbers arranged in rows and columns.",
    "determinant": "The determinant is a number associated with a square matrix that indicates whether the matrix is invertible.",
    "derivative": "The derivative measures the instantaneous rate of change of a function.",
    "integral": "An integral accumulates quantities; the definite integral gives signed area under a curve.",
    "limit": "A limit describes the value a function approaches as its input approaches a point.",
    "sine": "In a right triangle, sine is the ratio of the opposite side to the hypotenuse.",
    "cosine": "In a right triangle, cosine is the ratio of the adjacent side to the hypotenuse.",
    "tangent": "In a right triangle, tangent is the ratio of the opposite side to the adjacent side.",
    "pythagorean theorem": "The Pythagorean theorem states that in a right triangle, a^2 + b^2 = c^2, where c is the hypotenuse.",
    "hypotenuse": "The hypotenuse is the longest side of a right triangle, opposite the right angle.",
    "radius": "The radius is the distance from the center of a circle to any point on the circle.",
    "diameter": "The diameter is a straight line through the center of a circle connecting two points on the circle; it is twice the radius.",
    "circumference": "The circumference is the distance around a circle, equal to 2πr.",
    "area": "Area is the amount of surface a two-dimensional shape covers.",
    "perimeter": "Perimeter is the distance around a two-dimensional shape.",
    "volume": "Volume is the amount of space a three-dimensional object occupies.",
    "polygon": "A polygon is a closed plane figure made of straight line segments.",
    "triangle": "A triangle is a polygon with three sides and three angles.",
    "equilateral triangle": "An equilateral triangle has three equal sides and three 60-degree angles.",
    "isosceles triangle": "An isosceles triangle has at least two equal sides.",
    "scalene triangle": "A scalene triangle has three sides of different lengths.",
    "right triangle": "A right triangle has one 90-degree angle.",
    "quadrilateral": "A quadrilateral is a polygon with four sides.",
    "rectangle": "A rectangle is a quadrilateral with four right angles.",
    "square": "A square is a rectangle with four equal sides.",
    "parallelogram": "A parallelogram is a quadrilateral with opposite sides parallel.",
    "trapezoid": "A trapezoid is a quadrilateral with at least one pair of parallel sides.",
    "rhombus": "A rhombus is a parallelogram with four equal sides.",
    "circle": "A circle is the set of all points at a fixed distance from a center point.",
    "cube": "A cube is a three-dimensional solid with six square faces.",
    "sphere": "A sphere is the set of all points at a fixed distance from a center point in three dimensions.",
    "cylinder": "A cylinder is a three-dimensional solid with two parallel circular bases.",
    "cone": "A cone is a three-dimensional solid with a circular base and a single vertex.",
    "pyramid": "A pyramid is a three-dimensional solid with a polygonal base and triangular faces meeting at a vertex.",
    "acute angle": "An acute angle measures less than 90 degrees.",
    "obtuse angle": "An obtuse angle measures more than 90 degrees but less than 180 degrees.",
    "right angle": "A right angle measures exactly 90 degrees.",
    "complementary angles": "Complementary angles add up to 90 degrees.",
    "supplementary angles": "Supplementary angles add up to 180 degrees.",
    "vertical angles": "Vertical angles are opposite angles formed by two intersecting lines; they are equal.",
    "congruent": "Congruent figures have the same size and shape.",
    "similar": "Similar figures have the same shape but may differ in size; corresponding angles are equal and side lengths are proportional.",
    "coordinate plane": "The coordinate plane is a grid formed by a horizontal x-axis and a vertical y-axis.",
    "ordered pair": "An ordered pair (x, y) gives the coordinates of a point on the coordinate plane.",
    "origin": "The origin is the point (0, 0) where the x-axis and y-axis meet.",
    "midpoint": "The midpoint of a segment is the point halfway between its endpoints.",
    "distance formula": "The distance between (x1, y1) and (x2, y2) is sqrt((x2 - x1)^2 + (y2 - y1)^2).",
    "arithmetic sequence": "An arithmetic sequence adds a constant difference to each term.",
    "geometric sequence": "A geometric sequence multiplies each term by a constant ratio.",
    "simple interest": "Simple interest is I = P × r × t, where P is principal, r is the annual rate, and t is time in years.",
    "compound interest": "Compound interest is A = P(1 + r/n)^(nt), where interest is added to the principal.",
}


def gen_concepts(rng: random.Random, target: int) -> None:
    items = list(CONCEPTS.items())
    made = 0
    while made < target:
        name, definition = rng.choice(items)
        templates = [
            f"What is {name}?",
            f"Define {name}.",
            f"Explain what {name} is.",
            f"What does {name} mean?",
            f"Give a short definition of {name}.",
        ]
        prompt = rng.choice(templates)
        if add("concepts", prompt, definition):
            made += 1


# --------------------------------------------------------------------------
# conversation and scope
# --------------------------------------------------------------------------

def gen_conversation(rng: random.Random, target: int) -> None:
    greetings = [
        "Hi! I'm SatyaAI, a local mathematics tutor. Send me an expression, equation, geometry problem, or word problem.",
        "Hello! Ask me a math question and I will solve it step by step.",
        "Hi there. I am SatyaAI, your local math tutor.",
        "Hello! I solve mathematics locally, with no cloud API. What would you like to work on?",
    ]
    thanks = [
        "You're welcome. Send another math problem whenever you're ready.",
        "Glad it helped. Ask another math question any time.",
        "You're welcome. I'm here for the next problem.",
        "Happy to help. What else would you like to solve?",
    ]
    identity = [
        "I'm SatyaAI, a mathematics-only tutor running on this machine. My math answers come from a deterministic local solver; a small experimental transformer is available only as an optional fallback.",
        "I am SatyaAI, a local math tutor. I use exact symbolic and numeric solvers, not a cloud API.",
        "I'm SatyaAI, a mathematics tutor built from scratch and running locally. Ask me an equation, a geometry problem, or a word problem.",
    ]
    help_text = (
        "I can help with arithmetic, algebra and equations, systems of equations, "
        "calculus, geometry, trigonometry, statistics, probability, matrices, "
        "percentages, ratios, number theory, unit conversion, and math word problems. "
        "Ask for \"next step\" after a solution to walk through it."
    )
    decline = [
        "I'm a mathematics tutor in this build, so general knowledge, coding, and writing requests are outside my scope. Ask me a math question.",
        "That is outside mathematics, so I can't help with it here. I can solve arithmetic, algebra, geometry, calculus, statistics, and word problems.",
        "I only handle mathematics in this build. Send an expression, equation, or math word problem and I'll solve it.",
        "I can't answer that one: this build is limited to mathematics. Try an equation, a geometry question, or a word problem.",
    ]
    example_answers = [
        "Try: solve 2x + 5 = 17, find the area of a circle with radius 4, or evaluate the integral of x^2.",
        "Send something like x^2 - 5x + 6 = 0, sin(pi/6), or a train speed word problem.",
        "Try evaluating 18% of 250, solving a system of two equations, or finding the mean of a list of numbers.",
    ]

    greeting_prompts = [
        "hi", "hello", "hey", "hi there", "hello there", "good morning",
        "good afternoon", "good evening", "namaste", "hey SatyaAI",
        "hello SatyaAI", "hi, are you there?", "yo", "greetings", "morning!",
    ]
    thanks_prompts = [
        "thanks", "thank you", "great", "nice", "perfect", "got it",
        "that helped", "much appreciated", "cheers", "awesome", "brilliant",
    ]
    identity_prompts = [
        "who are you?", "what is SatyaAI?", "what are you?", "tell me about yourself.",
        "are you a real AI?", "where do your answers come from?", "are you running locally?",
        "what model are you?",
    ]
    help_prompts = [
        "help", "what can you do?", "what topics do you support?", "how do you work?",
        "show me what you can solve.", "what kind of math can you do?",
        "give me your capabilities.", "what should I ask you?",
    ]
    example_prompts = [
        "What is a math problem you can solve?",
        "Give me an example problem.",
        "Show me a sample question.",
        "What is a good problem to try?",
        "Give me something to solve.",
    ]

    countries = [
        "France", "Japan", "Brazil", "Canada", "Egypt", "India", "Kenya", "Mexico",
        "Norway", "Peru", "Spain", "Thailand", "Turkey", "Vietnam", "Australia",
        "Germany", "Italy", "Morocco", "Nepal", "Portugal",
    ]
    coding_tasks = [
        "center a div in CSS", "reverse a list in Python", "read a file in JavaScript",
        "sort a dictionary by value", "write a SQL join", "create a React component",
        "fix a merge conflict in Git", "deploy a Node server", "parse JSON in Go",
        "write a regular expression for an email", "use async await in Rust",
        "style a button with flexbox",
    ]
    writing_topics = [
        "the ocean", "autumn", "a mountain village", "the night sky", "a train journey",
        "friendship", "the first snowfall", "a quiet library",
    ]
    science_questions = [
        "What is photosynthesis?", "How do vaccines work?", "What is a black hole?",
        "Why is the sky blue?", "How does electricity flow?", "What is DNA?",
        "How do muscles grow?", "What causes earthquakes?", "What is an atom?",
        "How do plants absorb water?",
    ]
    history_questions = [
        "Who was Julius Caesar?", "When did World War II end?", "What caused the French Revolution?",
        "Who built the Taj Mahal?", "What was the Silk Road?", "When was the printing press invented?",
        "Who was Ada Lovelace?", "What happened in 1066?",
    ]
    advice_questions = [
        "How do I sleep better?", "What should I eat for breakfast?",
        "How can I learn faster?", "How do I start running?",
        "What is a good morning routine?", "How do I stay focused?",
        "How do I improve my writing?", "What should I read next?",
    ]

    decline_prompts = []
    for country in countries:
        decline_prompts += [
            f"What is the capital of {country}?",
            f"Please tell me the capital of {country}.",
            f"Can you tell me the capital of {country}?",
        ]
    for task in coding_tasks:
        decline_prompts += [f"How do I {task}?", f"Show me how to {task}."]
    for topic in writing_topics:
        decline_prompts += [f"Write a poem about {topic}.", f"Write a short story about {topic}."]
    decline_prompts += science_questions + history_questions + advice_questions
    decline_prompts += [
        "Tell me a joke.", "Write me a poem.", "What is the tallest mountain?",
        "Who wrote Hamlet?", "Recommend a movie.", "What is the weather today?",
        "Translate hello into French.", "Summarize this article for me.",
        "What is the best programming language?", "Give me a recipe for pasta.",
    ]

    made = 0
    while made < target:
        kind = rng.randrange(7)
        if kind == 0:
            prompt = rng.choice(greeting_prompts)
            answer = rng.choice(greetings)
        elif kind == 1:
            prompt = rng.choice(thanks_prompts)
            answer = rng.choice(thanks)
        elif kind == 2:
            prompt = rng.choice(identity_prompts)
            answer = rng.choice(identity)
        elif kind == 3:
            prompt = rng.choice(help_prompts)
            answer = help_text
        elif kind == 4:
            prompt = rng.choice(decline_prompts)
            answer = rng.choice(decline)
        elif kind == 5:
            prompt = rng.choice(example_prompts)
            answer = rng.choice(example_answers)
        else:
            prompt = rng.choice([
                "Can you solve equations?",
                "Do you do calculus?",
                "Can you help with geometry?",
                "Can you explain your steps?",
            ])
            answer = rng.choice([
                "Yes. Send an equation and I will solve it and show the steps.",
                "Yes. I handle derivatives, integrals, and limits with local solvers.",
                "Yes. Ask about circles, triangles, areas, volumes, or coordinates.",
                "Yes. After a solution, ask for the next step, a hint, or an explanation.",
            ])
        if add("conversation", prompt, answer):
            made += 1


# --------------------------------------------------------------------------
# main
# --------------------------------------------------------------------------

def main() -> int:
    global DUPLICATE_STREAK

    parser = argparse.ArgumentParser()
    parser.add_argument("--out", default=str(ROOT / "datasets_math"))
    parser.add_argument("--seed", type=int, default=20261205)
    parser.add_argument("--scale", type=float, default=1.0)
    args = parser.parse_args()

    rng = random.Random(args.seed)
    scale = max(0.01, args.scale)
    targets = {
        "arithmetic": int(10000 * scale),
        "algebra": int(7000 * scale),
        "word_problems": int(8000 * scale),
        "geometry": int(4000 * scale),
        "trigonometry": int(2500 * scale),
        "statistics_probability": int(3500 * scale),
        "matrices": int(1500 * scale),
        "number_misc": int(4000 * scale),
        "concepts": int(1500 * scale),
        "conversation": int(1000 * scale),
    }

    generators = [
        ("arithmetic", gen_arithmetic, targets["arithmetic"]),
        ("algebra", gen_algebra, targets["algebra"]),
        ("word_problems", gen_word, targets["word_problems"]),
        ("geometry", gen_geometry, targets["geometry"]),
        ("trigonometry", gen_trig, targets["trigonometry"]),
        ("statistics_probability", gen_stats_prob, targets["statistics_probability"]),
        ("matrices", gen_matrices, targets["matrices"]),
        ("number_misc", gen_number_misc, targets["number_misc"]),
        ("concepts", gen_concepts, targets["concepts"]),
        ("conversation", gen_conversation, targets["conversation"]),
    ]
    for label, generator, target in generators:
        DUPLICATE_STREAK = 0
        before = len(EXAMPLES)
        try:
            generator(rng, target)
        except CorpusExhausted:
            print(f"  note: {label} prompt pool exhausted at {len(EXAMPLES) - before:,} examples")
        produced = len(EXAMPLES) - before
        if produced < target:
            print(f"  note: {label} produced {produced:,} of {target:,} requested")

    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)

    rows = list(EXAMPLES)
    rng.shuffle(rows)
    val_count = max(200, int(len(rows) * 0.03))
    val = rows[:val_count]
    train = rows[val_count:]

    def line(row):
        _, prompt, answer = row
        return f"<|system|>{SYSTEM}<|user|>{prompt}<|assistant|>{answer}<|end|>"

    (out / "train.txt").write_text("\n".join(line(row) for row in train) + "\n", encoding="utf-8")
    (out / "val.txt").write_text("\n".join(line(row) for row in val) + "\n", encoding="utf-8")

    meta = {
        "examples_total": len(rows),
        "train_examples": len(train),
        "val_examples": len(val),
        "categories": COUNTS,
        "system_prompt": SYSTEM,
        "train_bytes": (out / "train.txt").stat().st_size,
        "val_bytes": (out / "val.txt").stat().st_size,
        "seed": args.seed,
        "scale": scale,
    }
    (out / "meta.json").write_text(json.dumps(meta, indent=2) + "\n", encoding="utf-8")

    print(f"examples: {len(rows):,} ({len(train):,} train / {len(val):,} val)")
    for category, count in sorted(COUNTS.items()):
        print(f"  {category:24s} {count:6,d}")
    print(f"written to {out}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
