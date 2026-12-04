#!/usr/bin/env python3
"""Build the SatyaAI local knowledge index.

The index is a JSON list of ``{"q": ..., "a": ...}`` pairs.  It is used by the
server's grounding layer so factual questions are answered from the curated
data this project ships with instead of being guessed token by token by the
1.5M-parameter neural model.

Two sources are merged:

1. The curated fact tables in ``tools/facts.py``, expanded into many natural
   question phrasings (capital / continent / currency / diet / habitat /
   symbol / definition / lists / ...).
2. Every user/assistant pair already present in the training corpus, which
   covers identity, small talk, science explanations, and arithmetic wording.

Everything is deterministic and 100% local.  No external APIs, no canned
per-question scripts, no third-party libraries.
"""

import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from concepts import CONCEPTS  # noqa: E402
from more_concepts import MORE_CONCEPTS  # noqa: E402
from relations import (  # noqa: E402
    COUNTRY_STATS,
    PLANET_STATS,
    DIFFERENCES,
    add_relations,
)
from general_knowledge import (  # noqa: E402
    EXTRA_DIFFERENCES,
    add_general_knowledge,
)
from facts import (  # noqa: E402
    SYSTEM_PROMPT,
    COUNTRIES,
    US_STATES,
    PLANETS,
    ELEMENTS,
    ANIMALS,
    SCIENCE,
    HISTORY,
    GEOGRAPHY,
    MATH_CONCEPTS,
    LANGUAGE,
    PROGRAMMING,
    GENERAL_LISTS,
)

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "datasets")
OUT = os.path.join(DATA, "knowledge.json")
RELATIONS_OUT = os.path.join(DATA, "relations.json")

THE_COUNTRIES = {
    "United States",
    "United Kingdom",
    "Netherlands",
    "Philippines",
    "United Arab Emirates",
}


def clean(s):
    return re.sub(r" +", " ", str(s).replace("\n", " ")).strip()


def tidy_answer(s):
    s = clean(s)
    # Collapse a doubled terminal period ("Washington, D.C..") but leave a
    # real ellipsis ("...") alone.
    s = re.sub(r"(?<!\.)\.\.$", ".", s)
    if s and s[0].islower():
        s = s[0].upper() + s[1:]
    return s


def end_sentence(s):
    """Add a period only when the text does not already end a sentence.

    Several capital names end in an abbreviation ("Washington, D.C."), so
    blindly appending "." produced "Washington, D.C..".
    """
    s = clean(s)
    if not s:
        return s
    return s if s[-1] in ".!?" else s + "."


def lower_first(s):
    s = clean(s)
    return s[:1].lower() + s[1:] if s else s


def cap_first(s):
    s = clean(s)
    return s[:1].upper() + s[1:] if s else s


def cref(name):
    return f"the {name}" if name in THE_COUNTRIES else name


def article(word):
    return "an" if word[:1].lower() in "aeiou" else "a"


def join_list(items):
    if len(items) == 1:
        return items[0]
    if len(items) == 2:
        return items[0] + " and " + items[1]
    return ", ".join(items[:-1]) + ", and " + items[-1]


ORDINALS = [
    "first",
    "second",
    "third",
    "fourth",
    "fifth",
    "sixth",
    "seventh",
    "eighth",
]

CAPITAL_OVERRIDES = {
    "South Africa": "South Africa has three capitals: Pretoria, Cape Town, and Bloemfontein.",
    "Bolivia": "Sucre is the constitutional capital of Bolivia, and La Paz is the seat of government.",
}


class Index:
    def __init__(self):
        self.entries = []
        self.seen = {}

    def add(self, question, answer, replace=False):
        q = clean(question)
        a = tidy_answer(answer)
        if not q or not a:
            return
        key = q.lower().rstrip("?.!")
        if key in self.seen:
            if replace:
                old = self.seen[key]
                for entry in self.entries:
                    if entry["q"].lower().rstrip("?.!") == key:
                        entry["a"] = a
                        break
                self.seen[key] = a
            return
        self.seen[key] = a
        self.entries.append({"q": q, "a": a})


def parse_corpus(idx):
    """Add every user/assistant pair from the packed training text."""
    for name in ("train.txt", "val.txt"):
        path = os.path.join(DATA, name)
        if not os.path.exists(path):
            continue
        with open(path, "r", encoding="utf-8") as f:
            for line in f:
                for part in line.split("<|user|>")[1:]:
                    if "<|assistant|>" not in part:
                        continue
                    q, rest = part.split("<|assistant|>", 1)
                    a = rest.split("<|end|>", 1)[0].split("<|user|>", 1)[0]
                    q, a = q.strip(), a.strip()
                    # Numeric word problems belong to the arithmetic evaluator,
                    # not the fact index; keeping them out avoids noisy matches.
                    if q and a and not re.search(r"\d", q):
                        idx.add(q, a)


def add_countries(idx):
    for c in COUNTRIES:
        n, cap, cont = c["name"], c["capital"], c["continent"]
        cur, lang, fact = c["currency"], c["language"], c["fact"]
        ref = cref(n)
        cap_answer = CAPITAL_OVERRIDES.get(n, end_sentence(f"The capital of {ref} is {cap}"))
        for q in (
            f"What is the capital of {ref}?",
            f"What's the capital of {ref}?",
            f"Which city is the capital of {ref}?",
            f"What city is the capital of {ref}?",
            f"What is the capital city of {ref}?",
            f"Tell me the capital of {ref}.",
            f"Name the capital of {ref}.",
        ):
            idx.add(q, cap_answer)
        if n not in CAPITAL_OVERRIDES and len(cap) > 3:
            for q in (
                f"{cap} is the capital of which country?",
                f"Which country has the capital {cap}?",
                f"What country has {cap} as its capital?",
            ):
                idx.add(q, end_sentence(f"{cap} is the capital of {ref}"))
        for q in (
            f"On which continent is {ref}?",
            f"What continent is {ref} in?",
            f"Which continent is {ref} in?",
            f"Where is {ref} located?",
        ):
            idx.add(q, f"{n} is in {cont}.")
        for q in (
            f"What currency is used in {ref}?",
            f"What is the currency of {ref}?",
            f"Which currency is used in {ref}?",
        ):
            idx.add(q, f"The currency used in {ref} is the {cur}.")
        for q in (
            f"What language is spoken in {ref}?",
            f"What is the main language of {ref}?",
            f"Which language is spoken in {ref}?",
        ):
            idx.add(q, f"The main language of {ref} is {lang}.")
        idx.add(
            f"Tell me about {ref}.",
            f"{cap_first(ref)} is a country in {cont}. Its capital is {cap}, "
            f"its currency is the {cur}, and its main language is {lang}. {fact}",
        )
        idx.add(f"Give me a fact about {ref}.", fact)
        idx.add(f"What is {ref} known for?", fact)
        idx.add(f"What is a fact about {ref}?", fact)

    # A few short forms people actually type.
    for name, capital in (
        ("Japan", "Tokyo"),
        ("France", "Paris"),
        ("India", "New Delhi"),
        ("China", "Beijing"),
        ("Brazil", "Brasilia"),
        ("Canada", "Ottawa"),
    ):
        idx.add(f"capital of {name}", f"The capital of {name} is {capital}.")
        idx.add(f"capital of {name.lower()}", f"The capital of {name} is {capital}.")


def add_states(idx):
    for state, capital in US_STATES:
        idx.add(
            f"What is the capital of {state}?",
            f"The capital of {state} is {capital}.",
        )
        idx.add(
            f"Which city is the capital of {state}?",
            f"{capital} is the capital of {state}.",
        )
        idx.add(
            f"Tell me the capital of {state}.",
            f"{capital} is the capital of {state}.",
        )
        idx.add(
            f"What is a fact about {state}?",
            f"{capital} is the capital of {state}, a state in the United States.",
        )


def add_planets(idx):
    for p in PLANETS:
        n, order, kind = p["name"], p["order"], p["kind"]
        ordinal = ORDINALS[order - 1]
        moons, year, fact = p["moons"], p["year"], p["fact"]
        answer = f"{n} is the {ordinal} planet from the Sun."
        for q in (
            f"Which planet is the {ordinal} from the Sun?",
            f"What is the {ordinal} planet from the Sun?",
            f"Which planet is {ordinal} from the Sun?",
        ):
            idx.add(q, answer)
        idx.add(f"Is {n} a {kind}?", f"Yes, {n} is a {kind}.")
        idx.add(f"What type of planet is {n}?", f"{n} is a {kind}.")
        idx.add(f"Does {n} have moons?", f"{n} has {moons}.")
        idx.add(
            f"How long does {n} take to orbit the Sun?",
            f"{n} takes {year} to orbit the Sun.",
        )
        idx.add(f"What is a fact about {n}?", fact)
        idx.add(
            f"Tell me about {n}.",
            f"{n} is the {ordinal} planet from the Sun and is a {kind}. "
            f"It has {moons} and takes {year} to orbit the Sun. {fact}",
        )

    # Planet list facts that are not attribute rows.
    for q, a in (
        ("What is the closest planet to the Sun?", "Mercury is the closest planet to the Sun."),
        ("Which planet is closest to the Sun?", "Mercury is the closest planet to the Sun."),
        ("What is the largest planet?", "Jupiter is the largest planet in the solar system."),
        ("What is the largest planet in the solar system?", "Jupiter is the largest planet in the solar system."),
        ("Which planet is the largest?", "Jupiter is the largest planet in the solar system."),
        ("Which planet is known as the red planet?", "Mars is known as the red planet."),
        ("What planet is known as the red planet?", "Mars is known as the red planet."),
        ("Which planet is famous for its rings?", "Saturn is famous for its rings."),
        ("What planet is famous for its rings?", "Saturn is famous for its rings."),
        ("What is the hottest planet?", "Venus is the hottest planet."),
        ("Which planet is the hottest?", "Venus is the hottest planet."),
        ("How many planets are in the solar system?", "There are eight planets in the solar system."),
        ("What galaxy contains the solar system?", "The solar system is in the Milky Way galaxy."),
        ("What is at the center of the solar system?", "The Sun is at the center of the solar system."),
        ("What is the Sun?", "The Sun is the star at the center of the solar system."),
        ("What is a moon?", "A moon is a natural satellite that orbits a planet."),
    ):
        idx.add(q, a)


def add_elements(idx):
    for name, sym, number, kind, use in ELEMENTS:
        kind_art = article(kind)
        idx.add(f"What is the symbol for {name}?", f"The symbol for {name} is {sym}.")
        idx.add(f"What is the chemical symbol of {name}?", f"The chemical symbol of {name} is {sym}.")
        idx.add(f"Which element has the symbol {sym}?", f"The symbol {sym} stands for {name}.")
        idx.add(f"What is the atomic number of {name}?", f"The atomic number of {name} is {number}.")
        idx.add(f"What type of element is {name}?", f"{name} is {kind_art} {kind}.")
        idx.add(f"What is {name} used for?", f"{name} is {use}.")
        idx.add(
            f"Tell me about {name}.",
            f"{name} has the symbol {sym} and the atomic number {number}. "
            f"It is {kind_art} {kind} and is {use}.",
        )


def add_animals(idx):
    for a in ANIMALS:
        n, cls, habitat, diet, fact = (
            a["name"],
            a["cls"],
            a["habitat"],
            a["diet"],
            a["fact"],
        )
        art = article(n)
        cls_art = article(cls)
        idx.add(f"What does {art} {n} eat?", f"{cap_first(art)} {n} eats {diet}.")
        idx.add(f"What do {n}s eat?", f"{cap_first(n)}s eat {diet}.")
        idx.add(f"Where does {art} {n} live?", f"{cap_first(art)} {n} lives in {habitat}.")
        idx.add(f"What is the habitat of {art} {n}?", f"{cap_first(art)} {n} lives in {habitat}.")
        idx.add(f"Is {art} {n} a {cls}?", f"Yes, {art} {n} is {cls_art} {cls}.")
        idx.add(f"What kind of animal is {art} {n}?", f"{cap_first(art)} {n} is {cls_art} {cls}.")
        idx.add(f"What type of animal is {art} {n}?", f"{cap_first(art)} {n} is {cls_art} {cls}.")
        idx.add(f"What is a fact about {art} {n}?", fact)
        idx.add(
            f"Tell me about {art} {n}.",
            f"{cap_first(art)} {n} is {cls_art} {cls}. It lives in {habitat} and eats {diet}. {fact}",
        )


def add_definitions(idx, table, template="is"):
    for term, desc in table:
        # Some curated descriptions already start with a linking verb
        # ("is the largest ocean").  Do not produce "The Pacific Ocean is is ...".
        starts_with_verb = bool(re.match(r"^(?:is|are|was|were)\b", clean(desc), re.I))
        if template == "was":
            answer = (f"{cap_first(term)} {lower_first(desc)}." if starts_with_verb
                      else f"{cap_first(term)} was {lower_first(desc)}.")
            questions = (
                f"What was {term}?",
                f"What happened in {term}?",
                f"Tell me about {term}.",
                f"Explain {term}.",
            )
        else:
            answer = (f"{cap_first(term)} {lower_first(desc)}." if starts_with_verb
                      else f"{cap_first(term)} is {lower_first(desc)}.")
            questions = (
                f"What is {term}?",
                f"What's {term}?",
                f"What is the definition of {term}?",
                f"Define {term}.",
                f"Explain {term}.",
                f"Explain {term} simply.",
                f"Tell me about {term}.",
                f"What does {term} mean?",
                f"What is the meaning of {term}?",
                f"Can you explain {term}?",
                f"Give me a simple definition of {term}.",
            )
        for q in questions:
            idx.add(q, answer)


def add_lists(idx):
    for key, items in GENERAL_LISTS.items():
        joined = join_list(items)
        for q in (
            f"What are the {key}?",
            f"List the {key}.",
            f"Name the {key}.",
            f"What are {key}?",
        ):
            idx.add(q, joined)


# Common single-fact questions that do not fall out of the attribute tables.
EXTRAS = [
    (("What is the largest ocean?", "Which ocean is the largest?", "What is the biggest ocean?"),
     "The Pacific Ocean is the largest and deepest ocean on Earth."),
    (("What is the deepest ocean?",), "The Pacific Ocean is the largest and deepest ocean on Earth."),
    (("What is the largest desert?", "What is the biggest hot desert?"),
     "The Sahara is the largest hot desert in the world."),
    (("What is the longest river?", "Which river is the longest?"),
     "The Nile is often considered the longest river in the world."),
    (("What is the highest mountain?", "What is the tallest mountain?",
      "What is the highest mountain above sea level?",
      "What is the highest mountain in the world?",
      "What is the tallest mountain in the world?"),
     "Mount Everest is the highest mountain above sea level, at 8,849 meters."),
    (("What is the largest country?", "What is the biggest country by area?",
      "What is the largest country by area?", "Which country is the largest by area?"),
     "Russia is the largest country in the world by area."),
    (("What is the smallest country?", "What is the smallest country in the world?"),
     "Vatican City is the smallest country in the world by area."),
    (("What is the largest continent?",), "Asia is the largest continent by area and population."),
    (("What is the smallest continent?",), "Australia is the smallest continent and is also a country."),
    (("What is the coldest continent?",), "Antarctica is the coldest continent and is covered by ice."),
    (("What is the largest rainforest?", "What is the biggest rainforest?"),
     "The Amazon rainforest is the largest tropical rainforest in the world."),
    (("What is the largest coral reef?", "What is the biggest coral reef?"),
     "The Great Barrier Reef is the largest coral reef system in the world."),
    (("What is the deepest lake?",), "Lake Baikal is the deepest lake in the world."),
    (("What is the largest freshwater lake?",), "Lake Superior is the largest freshwater lake by area in the world."),
    (("What is the highest waterfall?",), "Angel Falls is the highest waterfall in the world."),
    (("What is the lowest point on land?",), "The Dead Sea is the lowest point on land."),
    (("What is the largest animal?", "What is the biggest animal?"),
     "The blue whale is the largest animal known to have ever lived."),
    (("What is the largest land animal?",), "Elephants are the largest land animals and use their trunks for many tasks."),
    (("What is the fastest land animal?",), "Cheetahs are the fastest land animals and can sprint at about 100 kilometers per hour."),
    (("What is the tallest animal?",), "Giraffes are the tallest living animals and can reach leaves high in trees."),
    (("What is the largest bird?",), "The ostrich is the largest living bird and can run very fast."),
    (("What is the only mammal that can fly?", "Which mammal can fly?"),
     "Bats are the only mammals capable of true flight."),
    (("How many continents are there?", "How many continents are on Earth?"),
     "There are seven continents: Africa, Antarctica, Asia, Europe, North America, Oceania, and South America."),
    (("How many oceans are there?",), "There are five oceans: the Pacific, Atlantic, Indian, Southern, and Arctic oceans."),
    (("How many days are in a year?",), "A normal year has 365 days, and a leap year has 366 days."),
    (("How many hours are in a day?",), "There are 24 hours in a day."),
    (("How many minutes are in an hour?",), "There are 60 minutes in an hour."),
    (("How many seconds are in a minute?",), "There are 60 seconds in a minute."),
    (("What is the speed of light?",), "The speed of light is about 299,792 kilometers per second in a vacuum."),
    (("What is the boiling point of water?", "At what temperature does water boil?"),
     "Water boils at 100 degrees Celsius at sea level."),
    (("What is the freezing point of water?", "At what temperature does water freeze?"),
     "Water freezes at 0 degrees Celsius at sea level."),
    (("What is the chemical formula for water?", "What is the formula of water?"),
     "The chemical formula for water is H2O."),
    (("What is H2O?",), "H2O is the chemical formula for water."),
    (("What color is the sky?",), "The sky appears blue during the day."),
    (("Why is the sky blue?",),
     "Air molecules scatter shorter blue wavelengths of sunlight more strongly than longer red wavelengths."),
    (("What is the capital of the world?",), "There is no official capital of the world."),
    (("What is the largest planet?", "Which planet is the largest?"),
     "Jupiter is the largest planet in the solar system."),
    (("What is the smallest planet?", "Which planet is the smallest?"),
     "Mercury is the smallest planet and the closest to the Sun."),
    (("What is the closest planet to Earth?",), "Venus is the closest planet to Earth."),
    (("What is the hottest planet?", "Which planet is the hottest?"),
     "Venus is the hottest planet because of its thick carbon dioxide atmosphere."),
    (("What is the coldest planet?",), "Neptune is the farthest planet from the Sun and has extremely strong winds."),
    (("What is the largest moon?",), "Ganymede, a moon of Jupiter, is the largest moon in the solar system."),
    (("What is the Sun?",), "The Sun is the star at the center of the solar system."),
    (("What is a star?",), "A star is a glowing ball of gas held together by gravity."),
    (("What is a planet?",), "A planet is a large object that orbits a star and has cleared its orbit."),
    (("What is a moon?",), "A moon is a natural satellite that orbits a planet."),
    (("What is the meaning of life?",),
     "That is a philosophical question. Many people find meaning in relationships, learning, creativity, and helping others."),
    (("Who invented the telephone?",), "Alexander Graham Bell is credited with inventing the telephone in 1876."),
    (("Who invented the light bulb?",), "Thomas Edison developed a practical incandescent light bulb in 1879."),
    (("Who painted the Mona Lisa?",), "Leonardo da Vinci painted the Mona Lisa."),
    (("Who wrote Romeo and Juliet?",), "William Shakespeare wrote Romeo and Juliet."),
    (("What is the largest mammal?",), "The blue whale is the largest animal known to have ever lived."),
    (("What is the hardest natural substance?",), "Diamond is the hardest naturally occurring substance."),
    (("What is the most abundant gas in the atmosphere?",),
     "Nitrogen is the most abundant gas in Earth's atmosphere."),
    (("What is the most common element in the universe?",),
     "Hydrogen is the lightest element and the most common element in the universe."),
    (("What is the powerhouse of the cell?", "Which organelle is the powerhouse of the cell?"),
     "The mitochondria is the powerhouse of the cell."),
    (("What gas do plants absorb?", "What gas do plants take in?", "What do plants absorb?"),
     "Plants absorb carbon dioxide from the air during photosynthesis."),
    (("What gas do humans breathe in?", "What gas do we breathe in?", "What gas do humans breathe?"),
     "Humans breathe in oxygen and breathe out carbon dioxide."),
    (("What gas do humans breathe out?", "What gas do we exhale?"),
     "Humans breathe out carbon dioxide."),
    (("What is the largest country by area?", "Which country is the largest by area?"),
     "Russia is the largest country in the world by area."),
    (("How many continents are there?", "How many continents are on Earth?"),
     "There are seven continents: Africa, Antarctica, Asia, Europe, North America, Oceania, and South America."),
    (("How many oceans are there?",),
     "There are five oceans: the Pacific, Atlantic, Indian, Southern, and Arctic oceans."),
    (("What is inside Saturn?", "What is Saturn made of?", "What is the inside of Saturn like?",
      "What is inside saturn?"),
     "Saturn is mostly hydrogen and helium surrounding a dense core of rock, ice, and heavier elements. Its outer layers are gas, so Saturn has no solid surface to stand on."),
    (("Who am I?", "Who are you talking to?", "Do you know who I am?"),
     "I do not know your name because everything runs locally in this chat. You are the person talking to me right now, and I am SatyaAI, an assistant built from scratch."),
    (("How are you?", "How are you doing?", "How do you feel?"),
     "I am working well, thanks! I run entirely on this device, so I am ready to answer questions or do arithmetic."),
    (("What is the integral of arcsin?", "What is the integral of sin inverse?",
      "Integrate sin inverse.", "What is the integration of sin inverse?",
      "Integrate arcsin x.", "What is integral of sin^-1 x?"),
     "The integral of arcsin(x) is x·arcsin(x) + sqrt(1 − x²) + C."),

    # Composition questions.  Without these, "what is water made of" used to
    # collide with "who made you" and return an answer about SatyaAI itself.
    (("What is water made of?", "What is water composed of?"),
     "Water is made of hydrogen and oxygen; one water molecule is H2O, with two hydrogen atoms and one oxygen atom."),
    (("What is the sun made of?", "What is the Sun made of?"),
     "The Sun is made mostly of hydrogen and helium."),
    (("What is air made of?",),
     "Air is mostly nitrogen and oxygen, with small amounts of other gases such as argon and carbon dioxide."),
    (("What is the moon made of?", "What is the Moon made of?"),
     "The Moon is made of rock and dust. Its surface is a layer of broken rock called regolith."),
    (("What is Earth made of?",),
     "Earth is made of rock and metal: a solid inner core, a liquid outer core, a rocky mantle, and a thin crust."),
    (("What is a base in chemistry?", "What is a chemical base?"),
     "A base is a substance with a pH above 7 that can accept hydrogen ions. Bases are also called alkaline."),

    # Basic counts and astronomy facts that people ask directly.
    (("How many moons does Earth have?", "How many moons does the Earth have?",
      "Does Earth have one moon?"),
     "Earth has one natural satellite, the Moon."),
    (("Does Saturn have rings?", "Does Saturn have a ring system?"),
     "Yes, Saturn is famous for its rings, which are made mostly of ice and rock."),
    (("Who discovered gravity?", "Who discovered the law of gravity?"),
     "Isaac Newton is credited with discovering the law of universal gravitation."),
    (("What did Isaac Newton invent?", "What did Newton invent?",
      "What else did Isaac Newton invent?", "What did he invent?"),
     "Isaac Newton built the first practical reflecting telescope and co-developed calculus."),

    # A few widely asked people, so "who was X?" and "what did he discover?"
    # follow-ups resolve instead of failing.
    (("Who was Albert Einstein?", "Who is Albert Einstein?"),
     "Albert Einstein was a physicist best known for the theory of relativity and the equation E = mc^2."),
    (("What did Albert Einstein discover?", "What did Einstein discover?",
      "What is Albert Einstein known for?"),
     "Albert Einstein developed the theory of relativity and explained the photoelectric effect."),
    (("Who was Marie Curie?", "Who is Marie Curie?"),
     "Marie Curie was a physicist and chemist known for her work on radioactivity and for winning two Nobel Prizes."),
    (("What did Marie Curie discover?",),
     "Marie Curie discovered the elements polonium and radium and studied radioactivity."),
    (("Who was Charles Darwin?", "Who is Charles Darwin?"),
     "Charles Darwin was a naturalist best known for the theory of evolution by natural selection."),
    (("Who was Nikola Tesla?", "Who is Nikola Tesla?"),
     "Nikola Tesla was an inventor and engineer known for his work on alternating current (AC) electrical systems."),
    (("Who was Galileo?", "Who was Galileo Galilei?"),
     "Galileo Galilei was an astronomer who improved the telescope and supported the heliocentric model of the solar system."),
    (("Who was Stephen Hawking?", "Who is Stephen Hawking?"),
     "Stephen Hawking was a physicist known for his work on black holes and cosmology."),

    # Measurements that are common follow-ups to superlatives.
    (("How tall is Mount Everest?", "How high is Mount Everest?",
      "How tall is Everest?"),
     "Mount Everest is 8,849 meters (29,032 feet) high above sea level."),
    (("How deep is the Pacific Ocean?", "How deep is the Pacific?",
      "What is the depth of the Pacific Ocean?"),
     "The Pacific Ocean has an average depth of about 4,000 meters; its deepest point, Challenger Deep, is about 10,935 meters down."),
    (("How deep is the Atlantic Ocean?", "What is the depth of the Atlantic Ocean?"),
     "The Atlantic Ocean has an average depth of about 3,646 meters."),
    (("How deep is the Indian Ocean?", "What is the depth of the Indian Ocean?"),
     "The Indian Ocean has an average depth of about 3,741 meters."),

    # World history dates.
    (("When did World War 2 end?", "When did World War II end?",
      "When did the Second World War end?"),
     "World War II ended in 1945."),
    (("When did World War 2 start?", "When did World War II start?"),
     "World War II started in 1939."),
    (("When did World War 1 start?", "When did World War I start?"),
     "World War I started in 1914."),
    (("When did World War 1 end?", "When did World War I end?"),
     "World War I ended in 1918."),

    # Follow-up examples for common categories.
    (("What is an example of a mammal?", "Give me an example of a mammal."),
     "A dog is a mammal. Other examples include cats, whales, and humans."),
    (("What is an example of a bird?", "Give me an example of a bird."),
     "An owl is a bird. Other examples include eagles, sparrows, and penguins."),
    (("What is an example of a reptile?", "Give me an example of a reptile."),
     "A crocodile is a reptile. Other examples include snakes, lizards, and turtles."),
    (("What is an example of an insect?", "Give me an example of an insect."),
     "A butterfly is an insect. Other examples include bees, ants, and beetles."),
    (("What is an example of a fish?", "Give me an example of a fish."),
     "A salmon is a fish. Other examples include sharks, tuna, and goldfish."),
    (("What is an example of an amphibian?", "Give me an example of an amphibian."),
     "A frog is an amphibian. Other examples include toads and salamanders."),

    # Small talk that users actually type.
    (("Good night", "Goodnight", "Night"),
     "Good night! I will be here whenever you want to ask something else."),
    (("Good morning",),
     "Good morning! What would you like to know today?"),
    (("Thanks for the help", "Thanks for your help", "Thank you for the help",
      "Thank you for your help", "Thanks a lot", "Thanks so much"),
     "You're welcome! I'm glad I could help. Ask me another question whenever you like."),
]


def add_extras(idx):
    for questions, answer in EXTRAS:
        for q in questions:
            idx.add(q, answer, replace=True)


def main():
    idx = Index()
    # Curated conversational/identity pairs from the training corpus first.
    parse_corpus(idx)
    add_countries(idx)
    add_states(idx)
    add_planets(idx)
    add_elements(idx)
    add_animals(idx)
    add_definitions(idx, SCIENCE, "is")
    add_definitions(idx, MATH_CONCEPTS, "is")
    add_definitions(idx, CONCEPTS, "is")
    add_definitions(idx, MORE_CONCEPTS, "is")
    add_definitions(idx, LANGUAGE, "is")
    add_definitions(idx, PROGRAMMING, "is")
    add_definitions(idx, GEOGRAPHY, "is")
    add_definitions(idx, HISTORY, "was")
    add_lists(idx)
    add_relations(idx)
    add_extras(idx)
    add_general_knowledge(idx)

    with open(OUT, "w", encoding="utf-8") as f:
        json.dump(idx.entries, f, ensure_ascii=False, indent=1)
    print(f"wrote {OUT} ({len(idx.entries)} grounded QA pairs)")

    # Structured data used by the runtime for size comparisons ("which one is
    # bigger?") that cannot be reduced to a single stored answer.
    differences = {f"{a}|{b}": answer for a, b, answer in DIFFERENCES}
    differences.update({f"{b}|{a}": answer for a, b, answer in DIFFERENCES})
    for a, b, answer in EXTRA_DIFFERENCES:
        differences[f"{a}|{b}"] = answer
        differences[f"{b}|{a}"] = answer
    relations = {
        "countries": COUNTRY_STATS,
        "planets": PLANET_STATS,
        "differences": differences,
    }
    with open(RELATIONS_OUT, "w", encoding="utf-8") as f:
        json.dump(relations, f, ensure_ascii=False, indent=1)
    print(f"wrote {RELATIONS_OUT} ({len(COUNTRY_STATS)} countries, {len(PLANET_STATS)} planets)")


if __name__ == "__main__":
    main()
