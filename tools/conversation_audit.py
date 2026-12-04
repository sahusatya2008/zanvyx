#!/usr/bin/env python3
"""Run a realistic multi-topic conversation against a live SatyaAI server.

This is a diagnostic tool, not a pass/fail unit test.  It prints every reply
with its source so we can spot weak or missing knowledge, then summarises the
honest "unknown" replies that are the main candidates for teaching next.

Usage:
    python3 tools/conversation_audit.py
    python3 tools/conversation_audit.py --url http://127.0.0.1:3101/api/chat
"""
from __future__ import annotations

import argparse
import json
import urllib.request

TURNS = [
    # small talk / identity
    "hello",
    "how are you today",
    "what can you do",
    "are you a human",
    "tell me a joke",
    "thanks",
    # countries
    "what is the capital of japan",
    "what is its population",
    "what about brazil",
    "what language do they speak there",
    "which continent is brazil in",
    "what is the currency of brazil",
    "what is the capital of canada",
    "how many people live in canada",
    "what is the capital of kenya",
    "what currency is used in kenya",
    # planets
    "what is the largest planet",
    "what is its diameter",
    "how many moons does it have",
    "how far is it from the sun",
    "what is jupiter made of",
    "which planet has the most moons",
    "which planet is the hottest",
    "what is the smallest planet",
    "how many planets are in the solar system",
    # animals
    "what does a lion eat",
    "where does a penguin live",
    "what kind of animal is a whale",
    "how is a mammal different from a reptile",
    "what does a shark eat",
    "where does a camel live",
    "what kind of animal is a frog",
    "give me an example of a reptile",
    # science
    "what is gravity",
    "who discovered it",
    "what is photosynthesis",
    "why is it important",
    "what is dna",
    "what is an atom",
    "what is electricity",
    "what is a black hole",
    "tell me more about it",
    "what is the speed of light",
    "what is climate change",
    "what is evolution",
    "what is a cell",
    "what is an ecosystem",
    "what is the water cycle",
    "what is a virus",
    "what is a vaccine",
    "why is sleep important",
    "how can i stay healthy",
    "how much water should i drink",
    # history / people
    "who was albert einstein",
    "who was marie curie",
    "what did she discover",
    "when did world war 2 end",
    "when did world war 1 start",
    "who discovered penicillin",
    "who invented the telephone",
    "who was mahatma gandhi",
    "what was he known for",
    "when did the berlin wall fall",
    # geography
    "what is the highest mountain",
    "how tall is it",
    "what is the longest river",
    "how long is it",
    "what is the largest ocean",
    "how deep is it",
    "what is the largest desert",
    "what is the deepest lake",
    "what is the largest country",
    "how many continents are there",
    # maths
    "what is 47+86",
    "what is 12*12",
    "what is 144/12",
    "what is 15% of 80",
    "what is the square root of 169",
    "what is the sum of angles in a triangle",
    "what is the area of a circle with radius 3",
    "what is the area of a rectangle with length 5 and width 4",
    "what is the hypotenuse of a right triangle with legs 3 and 4",
    "what is a prime number",
    # technology
    "what is the internet",
    "what is python",
    "what is javascript",
    "what is an algorithm",
    "what is a database",
    "what is machine learning",
    "what is a neural network",
    "what is an operating system",
    # comparisons
    "what is the difference between weather and climate",
    "what is the difference between mass and weight",
    "compare jupiter and saturn",
    "compare france and japan",
    # paraphrases
    "i want to know the population of india",
    "could you tell me who discovered gravity",
    "what's the diameter of earth",
    "how many people live in mexico",
    "which continent is egypt in",
    "what type of element is gold",
    "what is the habitat of a tiger",
    # honest unknowns
    "what is the capital of narnia",
    "who is the president of zorbland",
]

UNKNOWN_MARKERS = ("do not have", "not in my local knowledge", "not sure")


def ask(url: str, messages: list[dict]) -> dict:
    req = urllib.request.Request(
        url,
        data=json.dumps({"messages": messages}).encode(),
        headers={"Content-Type": "application/json"},
    )
    with urllib.request.urlopen(req, timeout=120) as response:
        return json.load(response)


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--url", default="http://127.0.0.1:3100/api/chat")
    args = parser.parse_args()

    messages: list[dict] = []
    misses = []
    for turn in TURNS:
        messages.append({"role": "user", "content": turn})
        data = ask(args.url, messages)
        text = str(data.get("text", ""))
        source = data.get("source", "?")
        messages.append({"role": "assistant", "content": text})
        flag = ""
        low = text.lower()
        if source == "unknown" or any(marker in low for marker in UNKNOWN_MARKERS):
            flag = "  <-- UNKNOWN"
            misses.append((turn, text))
        print(f"\nQ: {turn}\nA: [{source}] {text}{flag}")

    print(f"\n\n==== {len(TURNS)} turns, {len(misses)} unknown replies ====")
    for turn, text in misses:
        print(f"UNKNOWN: {turn}\n         {text}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
