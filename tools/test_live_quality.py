#!/usr/bin/env python3
"""Fair live quality probe for SatyaAI.

Each case has one essential expected substring (not a bag of possible
synonyms), so a correct answer is not failed for wording differences.
"""
import json
import os
import urllib.request

URL = os.environ.get("SATYA_URL", "http://127.0.0.1:3100/api/chat")


def ask(messages):
    req = urllib.request.Request(
        URL,
        data=json.dumps({"messages": messages}).encode(),
        headers={"Content-Type": "application/json"},
    )
    with urllib.request.urlopen(req, timeout=90) as r:
        return json.load(r)


# (question, essential substring, expected source or None)
CASES = [
    # greetings / identity
    ("hi", "hi", None),
    ("hello", "hello", None),
    ("good morning", "morning", None),
    ("good night", "good night", None),
    ("thanks", "welcome", None),
    ("who are you", "satya", None),
    ("what is your name", "satya", None),
    ("who made you", "built", None),
    ("what can you do", "answer", None),
    ("how are you", "well", None),
    ("do you use the internet", "no", None),
    ("are you chatgpt", "no", None),
    ("who am i", "person", None),
    ("tell me a joke", "bugs", None),

    # core facts
    ("what is the capital of japan", "tokyo", "knowledge"),
    ("what is the capital of france", "paris", "knowledge"),
    ("what is the capital of india", "delhi", "knowledge"),
    ("what is the capital of usa", "washington", "knowledge"),
    ("what is the currency of japan", "yen", "knowledge"),
    ("what language is spoken in france", "french", "knowledge"),
    ("on which continent is egypt", "africa", "knowledge"),
    ("what continent is brazil in", "south america", "knowledge"),
    ("what is the largest planet", "jupiter", "knowledge"),
    ("which planet is the red planet", "mars", "knowledge"),
    ("what is inside saturn", "hydrogen", "knowledge"),
    ("what is the sun", "star", "knowledge"),
    ("what does a honey bee eat", "nectar", "knowledge"),
    ("what is photosynthesis", "sunlight", "knowledge"),
    ("what is dna", "genetic", "knowledge"),
    ("what is gravity", "force", "knowledge"),
    ("what is water made of", "hydrogen", "knowledge"),
    ("what is the sun made of", "helium", "knowledge"),
    ("what is the chemical symbol for gold", "au", "knowledge"),
    ("what is the speed of light", "299", "knowledge"),
    ("what is electricity", "charge", "knowledge"),
    ("what is a wave", "disturbance", "knowledge"),
    ("what is wavelength", "crest", "knowledge"),
    ("who was gandhi", "independence", "knowledge"),
    ("what is democracy", "people", "knowledge"),
    ("when did world war 2 end", "1945", "knowledge"),
    ("when did world war 1 start", "1914", "knowledge"),
    ("what is the largest ocean", "pacific", "knowledge"),
    ("what is the highest mountain", "everest", "knowledge"),
    ("what is a monsoon", "rain", "knowledge"),
    ("what is climate change", "greenhouse", "knowledge"),
    ("what is a variable", "stores", "knowledge"),
    ("what is an algorithm", "step-by-step", "knowledge"),
    ("what is python", "programming", "knowledge"),
    ("what is artificial intelligence", "intelligence", "knowledge"),
    ("what is a neural network", "brain", "knowledge"),
    ("what is the internet", "network", "knowledge"),
    ("what is diabetes", "blood sugar", "knowledge"),
    ("what is a vaccine", "immune", "knowledge"),
    ("what is inflation", "prices", "knowledge"),
    ("what is a mammal", "warm-blooded", "knowledge"),
    ("what is a bird", "feathers", "knowledge"),
    ("what is a reptile", "cold-blooded", "knowledge"),
    ("what is an insect", "six legs", "knowledge"),
    ("what is a fish", "gills", "knowledge"),
    ("what is an amphibian", "frog", "knowledge"),
    ("what is love", "affection", "knowledge"),
    ("what is happiness", "joy", "knowledge"),
    ("what is a base in chemistry", "alkaline", "knowledge"),
    ("how many moons does earth have", "one", "knowledge"),
    ("does saturn have rings", "rings", "knowledge"),

    # arithmetic
    ("what is 2+2", "4", "arithmetic"),
    ("what is 47+86", "133", "arithmetic"),
    ("what is 12*12", "144", "arithmetic"),
    ("what is 100/4", "25", "arithmetic"),
    ("what is 2^10", "1024", "arithmetic"),
    ("what is 9 factorial", "362880", "arithmetic"),  # known gap
    ("if i have 5 apples and buy 3 more how many", "8", "arithmetic"),

    # typos / paraphrases
    ("wat is pollen", "powder", "knowledge"),
    ("what is pollin", "powder", "knowledge"),
    ("what is wavelngth", "crest", "knowledge"),
    ("wht is the capital of india", "delhi", "knowledge"),
    ("define nectar", "sweet", "knowledge"),
    ("explain gravity simply", "force", "knowledge"),
    ("how r u", "well", None),

    # paraphrases understood by the local intent parser
    ("I want to know the population of Japan", "125 million", "knowledge"),
    ("could you tell me who discovered gravity", "newton", "knowledge"),
    ("what's the diameter of Jupiter", "139,820", "knowledge"),
    ("how many people live in Brazil", "216 million", "knowledge"),
    ("when did the Berlin Wall fall", "1989", "knowledge"),
    ("which continent is Japan in", "asia", "knowledge"),
    ("what language do they speak in Brazil", "portuguese", "knowledge"),
    ("what type of element is Tungsten", "metal", "knowledge"),
    ("what is the difference between weather and climate", "day-to-day", "knowledge"),
    ("compare France and Japan", "population", "knowledge"),

    # honest unknowns
    ("what is the capital of narnia", "do not have", "unknown"),
    ("what is the capital of narni", "do not have", "unknown"),
    ("who is the king of narnia", "do not have", "unknown"),
    ("what is the currency of narnias", "do not have", "unknown"),
    ("what is blorptanium", "do not have", "unknown"),
    ("what is the population of xylophonia", "do not have", "unknown"),
    ("who is the president of zorbland", "do not have", "unknown"),

    # fundamental substances / measurement facts
    ("what is water", "liquid", "knowledge"),
    ("what is earth", "planet", "knowledge"),
    ("what is air", "gases", "knowledge"),
    ("what is a honey bee", "an insect", "knowledge"),
    ("how tall is mount everest", "8,849", "knowledge"),
    ("how deep is the pacific ocean", "challenger", "knowledge"),
    ("who was albert einstein", "relativity", "knowledge"),
    ("who was marie curie", "radioactivity", "knowledge"),
    ("how many continents are there", "seven", "knowledge"),
]

MULTI = [
    (["what is the capital of japan", "what about france"], "paris"),
    (["what is 2+2", "and 3+3"], "6"),
    (["what is the capital of india", "what is its currency"], "rupee"),
    (["what is a mammal", "give an example"], "dog"),
    (["what is gravity", "who discovered it"], "newton"),
    (["what is the capital of france", "and germany"], "berlin"),
    (["what is 10*10", "divide that by 4"], "25"),
    (["what is 10*10", "add 5"], "105"),
    (["what is the capital of france", "how many people live there"], "68 million"),
    (["what is the capital of france", "what about japan", "which one is bigger"], "area"),
    (["what is 12*12", "divide that by 4", "and add 7"], "43"),
    (["what is photosynthesis", "why is it important"], "oxygen"),
    (["what is photosynthesis", "why is it important", "give me an example"], "leaf"),
    (["tell me about the sun", "what is it made of"], "hydrogen"),
    (["tell me about the sun", "how far is it from earth"], "150 million"),
    (["what is a mammal", "how is it different from a reptile"], "cold-blooded"),
    (["what is a bird", "how is it different from a fish"], "gills"),
    (["who discovered gravity", "what did he also invent"], "telescope"),
    (["what is the largest planet", "how many moons does it have"], "95"),
    (["what is a black hole", "tell me more"], "event horizon"),
    (["what is the highest mountain", "how tall is it"], "8,849"),
    (["what is the largest ocean", "how deep is it"], "challenger"),
    (["what is water", "what is it"], "liquid"),
    (["what is jupiter", "which one is bigger"], "which two things"),
    (["what is the population of japan", "what about brazil"], "216 million"),
    (["tell me about jupiter", "what is its diameter"], "139,820"),
    (["what is the capital of france", "what language do they speak there"], "french"),
    (["who was mahatma gandhi", "what was he known for"], "non-violent"),
    (["what is the longest river", "how long is it"], "6,650"),
]


def main():
    failures = []
    for q, want, src in CASES:
        d = ask([{"role": "user", "content": q}])
        text = d.get("text", "")
        got = d.get("source", "?")
        if want.lower() not in text.lower() or (src and got != src):
            failures.append((q, f"[{got}] {text}", f"want '{want}' / {src}"))
    print(f"single-turn: {len(CASES) - len(failures)}/{len(CASES)} passed")
    for q, text, why in failures:
        print(f"  FAIL {q}\n       -> {text}\n       !! {why}")

    mf = []
    for turns, want in MULTI:
        msgs = []
        for t in turns:
            msgs.append({"role": "user", "content": t})
            d = ask(msgs)
            msgs.append({"role": "assistant", "content": d.get("text", "")})
        text = msgs[-1]["content"]
        if want.lower() not in text.lower():
            mf.append((turns, f"[{d.get('source')}] {text}", f"want '{want}'"))
    print(f"\nmulti-turn: {len(MULTI) - len(mf)}/{len(MULTI)} passed")
    for turns, text, why in mf:
        print(f"  FAIL {' >> '.join(turns)}\n       -> {text}\n       !! {why}")
    print(f"\nTOTAL failures: {len(failures) + len(mf)}")


if __name__ == "__main__":
    main()
