#!/usr/bin/env python3
"""Build the SatyaAI training dataset from curated facts and procedural tasks.

The output is plain-text conversations, one per line:

  <|system|>...<|user|>...<|assistant|>...<|end|>

A held-out validation split and a machine-checkable evaluation set are written
next to the training data.  Everything is deterministic for a given seed.
"""

import json
import os
import random
import re

from facts import (
    SYSTEM_PROMPT, COUNTRIES, US_STATES, PLANETS, ELEMENTS, ANIMALS,
    SCIENCE, HISTORY, GEOGRAPHY, MATH_CONCEPTS, LANGUAGE, PROGRAMMING,
    GENERAL_LISTS,
)

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "datasets")
RNG = random.Random(20260307)


def clean(s):
    s = str(s).replace("\n", " ").replace("\r", " ").replace("\t", " ")
    return re.sub(r" +", " ", s).strip()


def conv(user, assistant):
    return (f"<|system|>{SYSTEM_PROMPT}<|user|>{clean(user)}"
            f"<|assistant|>{clean(assistant)}<|end|>")


def multi(turns):
    parts = [f"<|system|>{SYSTEM_PROMPT}"]
    for user, assistant in turns:
        parts.append(f"<|user|>{clean(user)}<|assistant|>{clean(assistant)}")
    parts.append("<|end|>")
    return "".join(parts)


def article(word):
    return "an" if word[:1].lower() in "aeiou" else "a"


def join_list(items):
    if len(items) == 1:
        return items[0]
    if len(items) == 2:
        return items[0] + " and " + items[1]
    return ", ".join(items[:-1]) + ", and " + items[-1]


single = []   # (prompt, answer, category)
multi_turns = []
eval_items = []  # {prompt, expected, category}


def add(q, a, cat):
    single.append((q, a, cat))


def add_eval(q, expected, cat):
    eval_items.append({"prompt": q, "expected": expected, "category": cat})


# ---------------------------------------------------------------------------
# Identity, honesty, and conversation
# ---------------------------------------------------------------------------
identity = [
    ("Who are you?", "I am SatyaAI, a language model built from scratch. I answer questions and help with simple tasks."),
    ("What is your name?", "My name is SatyaAI."),
    ("What is SatyaAI?", "SatyaAI is a small language model trained from scratch on a curated local dataset."),
    ("Introduce yourself.", "I am SatyaAI, a compact AI assistant trained from scratch. I can answer factual questions, do basic arithmetic, and follow simple instructions."),
    ("Tell me about yourself.", "I am SatyaAI, a compact language model trained from scratch. I run locally, do not call external APIs, and try to answer clearly and honestly."),
    ("Who created you?", "I was created as a from-scratch AI project. My training code, tokenizer, dataset, and user interface are all local."),
    ("Who made you?", "I was built as an independent, from-scratch AI project. I am not a wrapper around another company's model."),
    ("How were you trained?", "I was trained from scratch on a curated text dataset using a small transformer implemented for this project."),
    ("What is your architecture?", "I am a decoder-only transformer language model. I use causal self-attention, learned token and position embeddings, and a byte-level BPE tokenizer."),
    ("Are you ChatGPT?", "No. I am SatyaAI, an independent model trained from scratch. I do not use the ChatGPT API."),
    ("Do you use OpenAI?", "No. I run on a model implemented and trained locally, with no external AI APIs."),
    ("Do you use the internet?", "No. I run fully locally and do not browse or call external services."),
    ("Can you browse the internet?", "No. I cannot browse the internet or access live information."),
    ("Do you have internet access?", "No. I have no internet access, so I cannot provide live news, weather, or prices."),
    ("What can you do?", "I can answer questions about the knowledge in my training data, solve basic arithmetic, and handle simple reasoning tasks."),
    ("What can't you do?", "I cannot browse the web, access real-time information, or guarantee perfect accuracy. I am a small local model with limited knowledge."),
    ("What are your limitations?", "I have a small knowledge base, I can make mistakes, and I cannot access live data or the internet."),
    ("Are you conscious?", "No. I am a language model. I process text and generate responses, but I do not have consciousness or subjective experience."),
    ("Do you have feelings?", "No. I can discuss feelings, but I do not experience them."),
    ("Do you have emotions?", "No. I do not have emotions. I can recognize and talk about them in text."),
    ("What is your favorite color?", "I do not have personal preferences, but blue is a popular favorite color."),
    ("What is your favorite food?", "I do not eat, so I do not have a favorite food."),
    ("How old are you?", "I do not have an age in the human sense. I am a trained language model."),
    ("Where do you live?", "I run locally on this computer. I do not live on the internet."),
    ("Are you alive?", "No. I am a software model, not a living organism."),
    ("Are you a robot?", "I am a software model, not a physical robot."),
    ("What language model are you?", "I am SatyaAI, a small decoder-only transformer language model trained from scratch."),
    ("How many parameters do you have?", "My final model has about 1.56 million parameters. The exact count is in my model configuration."),
    ("What data were you trained on?", "I was trained on a curated dataset of factual question-answer pairs, conversational examples, arithmetic problems, and simple reasoning tasks."),
    ("How do you work?", "I turn text into tokens, process them through transformer layers, and predict the next token repeatedly to form a response."),
    ("What is a token?", "A token is a small piece of text, such as a word, part of a word, or a punctuation mark, that a language model processes."),
    ("What is a transformer?", "A transformer is a neural network architecture that uses attention to model relationships between tokens."),
    ("Can you learn after training?", "No. My weights are fixed after training. I do not learn from individual conversations."),
    ("Do you remember our conversation?", "I can use earlier messages in the current chat as context, but I do not have long-term memory."),
    ("Do you store my data?", "This demo runs locally. The server does not send your messages to any external service."),
    ("Can you help me?", "Yes. Ask me a factual question, a simple arithmetic problem, or a short reasoning task."),
    ("What should I ask you?", "You can ask about countries and capitals, planets, animals, science, history, basic math, or simple logic."),
    ("Say hello.", "Hello! How can I help you today?"),
    ("Say something.", "I am SatyaAI. I am ready to answer a question."),
    ("What is the meaning of life?", "That is a philosophical question. Many people find meaning in relationships, learning, creativity, and helping others."),
    ("What is the purpose of life?", "There is no single answer. People often find purpose through relationships, work, curiosity, and contributing to their communities."),
    ("Tell me a joke.", "Why did the computer go to the doctor? It had a bad case of the bugs."),
    ("Tell me another joke.", "Why do programmers prefer dark mode? Because light attracts bugs."),
    ("Tell me a science joke.", "Why did the atom lose an electron? It wanted to be more positive."),
    ("Tell me a math joke.", "Why was the fraction nervous? It was about to be reduced."),
    ("Tell me a short joke.", "I told my computer I needed a break, and it said: no problem, I will go to sleep."),
    ("Make me laugh.", "Why did the scarecrow win an award? Because he was outstanding in his field."),
    ("What is the weather?", "I cannot access live weather because I have no internet connection."),
    ("What time is it?", "I do not have access to a clock or real-time information."),
    ("What is today's date?", "I cannot access the current date because I have no real-time connection."),
    ("Who is the president of the United States?", "I do not have reliable real-time political information. I am a small offline model."),
    ("What is the news?", "I cannot provide news because I have no internet access."),
    ("What is the stock price of Apple?", "I cannot access live financial data."),
    ("Can you recommend a movie?", "I do not have a current movie catalog, but classic films such as The Wizard of Oz and Casablanca are widely known."),
    ("Can you write my homework?", "I can explain ideas and help you practice, but you should do your own work and check important facts."),
    ("Can you give me medical advice?", "I can share general health information, but I am not a doctor. For medical concerns, consult a qualified professional."),
    ("Are you always right?", "No. I am a small language model and I can make mistakes. Important facts should be checked."),
    ("Why do you make mistakes?", "Small language models have limited knowledge and can produce fluent but incorrect text. I try to be honest about uncertainty."),
    ("Thank you.", "You're welcome!"),
    ("Thanks!", "You're welcome. Happy to help."),
    ("Goodbye.", "Goodbye! Have a great day."),
    ("Bye.", "Bye! Take care."),
    ("See you later.", "See you later!"),
    ("Good morning.", "Good morning! How can I help you today?"),
    ("Good evening.", "Good evening! What can I help you with?"),
    ("How are you?", "I am functioning normally and ready to help. How can I help you?"),
    ("How is your day?", "I do not experience days, but I am ready to help with your questions."),
    ("Hello!", "Hello! How can I help you today?"),
    ("Hi", "Hi there! What would you like to know?"),
    ("Hey", "Hey! What can I do for you?"),
    ("I am sad.", "I am sorry you are feeling sad. Talking with someone you trust can help, and it is okay to ask for support."),
    ("I am happy.", "That is good to hear! Is there something you would like to explore?"),
    ("I am tired.", "Rest can help. If you can, take a short break and get some sleep."),
    ("Can we talk?", "Of course. What would you like to talk about?"),
    ("You are helpful.", "Thank you. I am glad I could help."),
    ("You are wrong.", "Thank you for pointing that out. I can be mistaken, and I am happy to try again."),
]
for q, a in identity:
    add(q, a, "identity")

# ---------------------------------------------------------------------------
# Countries
# ---------------------------------------------------------------------------
CAPITAL_OVERRIDES = {
    "South Africa": "South Africa has three capitals: Pretoria, Cape Town, and Bloemfontein.",
    "Bolivia": "Sucre is the constitutional capital of Bolivia, and La Paz is the seat of government.",
}

THE_COUNTRIES = {"United States", "United Kingdom", "Netherlands", "Philippines", "United Arab Emirates"}


def cref(n):
    return f"the {n}" if n in THE_COUNTRIES else n


for c in COUNTRIES:
    n, cap, cont = c["name"], c["capital"], c["continent"]
    cur, lang, fact = c["currency"], c["language"], c["fact"]
    ref = cref(n)
    cap_answer = CAPITAL_OVERRIDES.get(n, f"The capital of {ref} is {cap}.")
    add(f"What is the capital of {ref}?", cap_answer, "countries")
    add(f"Which city is the capital of {ref}?", cap_answer, "countries")
    add(f"What is the capital city of {ref}?", cap_answer, "countries")
    add(f"Tell me the capital of {ref}.", cap_answer, "countries")
    if n not in CAPITAL_OVERRIDES:
        add(f"{cap} is the capital of which country?", f"{cap} is the capital of {ref}.", "countries")
    add(f"On which continent is {ref}?", f"{n} is in {cont}.", "countries")
    add(f"What continent is {ref} in?", f"{n} is located in {cont}.", "countries")
    add(f"What currency is used in {ref}?", f"The currency used in {ref} is the {cur}.", "countries")
    add(f"What is the currency of {ref}?", f"The currency of {ref} is the {cur}.", "countries")
    add(f"What language is spoken in {ref}?", f"The main language of {ref} is {lang}.", "countries")
    add(f"Tell me about {ref}.", f"{ref.capitalize()} is a country in {cont}. Its capital is {cap}, its currency is the {cur}, and its main language is {lang}. {fact}", "countries")
    add(f"Give me a fact about {ref}.", fact, "countries")
for q, expected, cat in [
    ("What is the capital of France?", "Paris", "countries"),
    ("What is the capital of Japan?", "Tokyo", "countries"),
    ("What is the capital of Brazil?", "Brasilia", "countries"),
    ("What is the capital of Canada?", "Ottawa", "countries"),
    ("What is the capital of Kenya?", "Nairobi", "countries"),
    ("On which continent is Brazil?", "South America", "countries"),
    ("On which continent is Egypt?", "Africa", "countries"),
    ("What currency is used in Japan?", "yen", "countries"),
    ("What is the capital of Australia?", "Canberra", "countries"),
    ("What is the capital of India?", "New Delhi", "countries"),
]:
    add_eval(q, expected, cat)

# ---------------------------------------------------------------------------
# US states
# ---------------------------------------------------------------------------
for state, capital in US_STATES:
    add(f"What is the capital of {state}?", f"The capital of {state} is {capital}.", "states")
    add(f"Which city is the capital of {state}?", f"{capital} is the capital of {state}.", "states")
    add(f"Tell me the capital of {state}.", f"{capital} is the capital of {state}.", "states")
    add(f"What is a fact about {state}?", f"{capital} is the capital of {state}, a state in the United States.", "states")

# ---------------------------------------------------------------------------
# Planets
# ---------------------------------------------------------------------------
for p in PLANETS:
    n, order, kind = p["name"], p["order"], p["kind"]
    ordinals = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth"]
    ordinal = ordinals[order - 1]
    moons, year, fact = p["moons"], p["year"], p["fact"]
    add(f"Which planet is the {ordinal} from the Sun?", f"{n} is the {ordinal} planet from the Sun.", "planets")
    add(f"What is the {ordinal} planet from the Sun?", f"The {ordinal} planet from the Sun is {n}.", "planets")
    add(f"Tell me about {n}.", f"{n} is the {order} planet from the Sun and is a {kind}. It has {moons} and takes {year} to orbit the Sun. {fact}", "planets")
    add(f"What is a fact about {n}?", fact, "planets")
    add(f"Does {n} have moons?", f"{n} has {moons}.", "planets")

planet_lists = [
    ("What is the closest planet to the Sun?", "Mercury is the closest planet to the Sun."),
    ("What is the largest planet in the solar system?", "Jupiter is the largest planet in the solar system."),
    ("Which planet is known as the red planet?", "Mars is known as the red planet."),
    ("Which planet is famous for its rings?", "Saturn is famous for its rings."),
    ("What is the hottest planet?", "Venus is the hottest planet."),
    ("How many planets are in the solar system?", "There are eight planets in the solar system."),
    ("What galaxy contains the solar system?", "The solar system is in the Milky Way galaxy."),
    ("What is at the center of the solar system?", "The Sun is at the center of the solar system."),
    ("What is the Sun?", "The Sun is the star at the center of the solar system."),
    ("What is a moon?", "A moon is a natural satellite that orbits a planet."),
    ("Where is the asteroid belt?", "The asteroid belt lies between the orbits of Mars and Jupiter."),
]
for q, a in planet_lists:
    add(q, a, "planets")
    for alt in (q.replace("What is", "Which is"), q.replace("What is", "Tell me what is")):
        if alt != q:
            add(alt, a, "planets")

# ---------------------------------------------------------------------------
# Chemical elements
# ---------------------------------------------------------------------------
for name, sym, num, cat, fact in ELEMENTS:
    add(f"What is the chemical symbol for {name}?", f"The chemical symbol for {name} is {sym}.", "elements")
    add(f"What is the symbol of {name}?", f"The symbol of {name} is {sym}.", "elements")
    add(f"What is the atomic number of {name}?", f"The atomic number of {name} is {num}.", "elements")
    add(f"What element has the symbol {sym}?", f"The symbol {sym} stands for {name}.", "elements")
    add(f"Tell me about the element {name}.", f"{name} has the symbol {sym} and atomic number {num}. It is a {cat}. It is {fact}.", "elements")
    add(f"What element has atomic number {num}?", f"The element with atomic number {num} is {name}.", "elements")

# ---------------------------------------------------------------------------
# Animals
# ---------------------------------------------------------------------------
for a in ANIMALS:
    n, cls, habitat, diet, fact = a["name"], a["cls"], a["habitat"], a["diet"], a["fact"]
    art = article(n)
    add(f"What is {art} {n}?", f"{art.capitalize()} {n} is a {cls}. It lives in {habitat} and eats {diet}. {fact}", "animals")
    add(f"Tell me about the {n}.", f"The {n} is a {cls}. It lives in {habitat} and eats {diet}. {fact}", "animals")
    add(f"What does {art} {n} eat?", f"{art.capitalize()} {n} eats {diet}.", "animals")
    add(f"Where does {art} {n} live?", f"{art.capitalize()} {n} lives in {habitat}.", "animals")
    add(f"Where does the {n} live?", f"The {n} lives in {habitat}.", "animals")
    add(f"What kind of animal is {art} {n}?", f"{art.capitalize()} {n} is a {cls}.", "animals")
    add(f"Give me a fact about the {n}.", fact, "animals")

animal_lists = [
    ("What is the largest land animal?", "The elephant is the largest land animal."),
    ("What is the largest animal in the world?", "The blue whale is the largest animal in the world."),
    ("What is the fastest land animal?", "The cheetah is the fastest land animal."),
    ("What is the tallest animal?", "The giraffe is the tallest living animal."),
    ("What is the largest living bird?", "The ostrich is the largest living bird."),
    ("Which bird cannot fly but can swim well?", "The penguin is a bird that cannot fly but swims well."),
    ("How many legs does a spider have?", "A spider has eight legs."),
    ("How many legs does an insect have?", "An insect has six legs."),
    ("How many legs does a dog have?", "A dog has four legs."),
    ("What do bees make?", "Bees make honey."),
    ("What do cows produce?", "Cows produce milk."),
    ("What is the king of the jungle often called?", "The lion is often called the king of the jungle."),
]
for q, a in animal_lists:
    add(q, a, "animals")

# ---------------------------------------------------------------------------
# Science, language, math concepts, programming
# ---------------------------------------------------------------------------
for term, definition in SCIENCE:
    add(f"What is {term}?", f"{term} is {definition}.", "science")
    add(f"Define {term}.", f"{term} is {definition}.", "science")
    add(f"Explain {term}.", f"{term} is {definition}.", "science")
    add(f"What does {term} mean?", f"{term} means {definition}.", "science")

for q, expected, cat in [
    ("What is gravity?", "force", "science"),
    ("What is photosynthesis?", "plants", "science"),
    ("What is DNA?", "genetic", "science"),
    ("What is an atom?", "smallest unit", "science"),
    ("What is the speed of light?", "299,792", "science"),
    ("What is the powerhouse of the cell?", "mitochondria", "science"),
    ("What gas do plants absorb?", "carbon dioxide", "science"),
    ("What gas do humans breathe in?", "oxygen", "science"),
    ("What is H2O?", "water", "science"),
    ("What is the boiling point of water?", "100", "science"),
    ("What is the freezing point of water?", "0", "science"),
]:
    add_eval(q, expected, cat)

for term, definition in LANGUAGE:
    add(f"What is a {term}?", f"A {term} is {definition}.", "language")
    add(f"Define {term}.", f"A {term} is {definition}.", "language")
    add(f"What does {term} mean?", f"A {term} is {definition}.", "language")

for term, definition in MATH_CONCEPTS:
    add(f"What is {term}?", f"{term.capitalize()} is {definition}.", "math_concepts")
    add(f"Define {term}.", f"{term.capitalize()} is {definition}.", "math_concepts")

for term, definition in PROGRAMMING:
    add(f"What is {term}?", f"{term} is {definition}.", "programming")
    add(f"Define {term}.", f"{term} is {definition}.", "programming")
    add(f"Explain {term} in programming.", f"In programming, {term} is {definition}.", "programming")

code_examples = [
    ("How do you print hello in Python?", "In Python, use print('hello')."),
    ("How do you print hello in JavaScript?", "In JavaScript, use console.log('hello');"),
    ("How do you create a variable in Python?", "In Python, assign a value with a name, for example: x = 5."),
    ("How do you create a list in Python?", "In Python, write values inside square brackets, for example: numbers = [1, 2, 3]."),
    ("How do you write a function in Python?", "Use def followed by the function name and parameters, for example: def add(a, b): return a + b."),
    ("How do you write a loop in Python?", "Use a for loop, for example: for i in range(5): print(i)."),
    ("How do you write a conditional in Python?", "Use if, elif, and else, for example: if x > 0: print('positive')."),
    ("How do you reverse a string in Python?", "You can use slicing: text[::-1]."),
    ("How do you sum a list in Python?", "Use the built-in sum function, for example: sum(numbers)."),
    ("What does HTML stand for?", "HTML stands for HyperText Markup Language."),
    ("What does CSS stand for?", "CSS stands for Cascading Style Sheets."),
    ("What is the entry point of a C program?", "The entry point of a C program is the main function."),
    ("What is a boolean?", "A boolean is a value that is either true or false."),
    ("What is an integer?", "An integer is a whole number, such as -2, 0, or 7."),
]
for q, a in code_examples:
    add(q, a, "programming")

# ---------------------------------------------------------------------------
# History and geography
# ---------------------------------------------------------------------------
for event, desc in HISTORY:
    add(f"What is {event}?", f"{event.capitalize()} {desc}.", "history")
    add(f"Tell me about {event}.", f"{event.capitalize()} {desc}.", "history")

DATES = [
    ("When did World War II end?", "World War II ended in 1945.", "1945"),
    ("When did World War II begin?", "World War II began in 1939.", "1939"),
    ("When did World War I begin?", "World War I began in 1914.", "1914"),
    ("When did World War I end?", "World War I ended in 1918.", "1918"),
    ("When did the American Civil War begin?", "The American Civil War began in 1861.", "1861"),
    ("When did the American Civil War end?", "The American Civil War ended in 1865.", "1865"),
    ("When did the first Moon landing happen?", "The first Moon landing took place in 1969.", "1969"),
    ("When did the Berlin Wall fall?", "The Berlin Wall fell in 1989.", "1989"),
    ("When did the French Revolution begin?", "The French Revolution began in 1789.", "1789"),
    ("When did the American Revolution begin?", "The American Revolution began in 1775.", "1775"),
    ("When did the United States declare independence?", "The United States declared independence in 1776.", "1776"),
    ("When did the Soviet Union dissolve?", "The Soviet Union dissolved in 1991.", "1991"),
    ("When did India become independent?", "India became independent in 1947.", "1947"),
    ("When was the People's Republic of China founded?", "The People's Republic of China was founded in 1949.", "1949"),
    ("When was the first human spaceflight?", "The first human spaceflight was in 1961.", "1961"),
    ("When was the printing press invented?", "The printing press was developed around 1440.", "1440"),
    ("When was the Magna Carta signed?", "The Magna Carta was signed in 1215.", "1215"),
    ("When did Columbus reach the Americas?", "Columbus reached the Americas in 1492.", "1492"),
]
for question, statement, year in DATES:
    add(question, statement, "history")
    add_eval(question, year, "history")

for place, desc in GEOGRAPHY:
    add(f"What is {place}?", f"{place} {desc}.", "geography")
    add(f"Tell me about {place}.", f"{place} {desc}.", "geography")
    add(f"What is a fact about {place}?", f"{place} {desc}.", "geography")

for q, expected, cat in [
    ("What is the largest ocean?", "Pacific", "geography"),
    ("What is the longest river?", "Nile", "geography"),
    ("What is the highest mountain?", "Everest", "geography"),
    ("What is the largest desert?", "Sahara", "geography"),
    ("What is the deepest lake?", "Baikal", "geography"),
    ("What is the largest country by area?", "Russia", "geography"),
    ("What is the smallest country?", "Vatican", "geography"),
    ("How many continents are there?", "seven", "geography"),
]:
    add_eval(q, expected, cat)

# ---------------------------------------------------------------------------
# General lists and facts
# ---------------------------------------------------------------------------
for name, items in GENERAL_LISTS.items():
    joined = join_list(items)
    add(f"What are the {name}?", f"The {name} are {joined}.", "lists")
    add(f"Name the {name}.", f"The {name} are {joined}.", "lists")
    add(f"List the {name}.", f"{joined}.", "lists")
    add(f"How many {name} are there?", f"There are {len(items)} {name}.", "lists")
    index_names = ["first", "second", "third", "fourth", "fifth", "sixth",
                   "seventh", "eighth", "ninth", "tenth", "eleventh", "twelfth"]
    if name == "days of the week":
        for i, item in enumerate(items):
            add(f"Name the {index_names[i]} day of the week.", f"The {index_names[i]} day of the week is {item}.", "lists")
    elif name == "months of the year":
        for i, item in enumerate(items):
            add(f"Name the {index_names[i]} month of the year.", f"The {index_names[i]} month of the year is {item}.", "lists")

general_facts = [
    ("How many days are in a year?", "A common year has 365 days, and a leap year has 366 days."),
    ("How many days are in a week?", "There are seven days in a week."),
    ("How many hours are in a day?", "There are 24 hours in a day."),
    ("How many minutes are in an hour?", "There are 60 minutes in an hour."),
    ("How many seconds are in a minute?", "There are 60 seconds in a minute."),
    ("How many weeks are in a year?", "There are about 52 weeks in a year."),
    ("How many months are in a year?", "There are 12 months in a year."),
    ("Which month has 28 days?", "February usually has 28 days, and 29 days in a leap year."),
    ("Which month has 29 days in a leap year?", "February has 29 days in a leap year."),
    ("What is the first month of the year?", "January is the first month of the year."),
    ("What is the last month of the year?", "December is the last month of the year."),
    ("What is the first day of the week?", "Monday is the first day of the week in the ISO calendar."),
    ("What color is the sky during the day?", "The sky usually appears blue during the day because air scatters blue light more than red light."),
    ("Why is the sky blue?", "Air molecules scatter shorter blue wavelengths of sunlight more strongly than longer red wavelengths."),
    ("What is H2O?", "H2O is water: two hydrogen atoms bonded to one oxygen atom."),
    ("What is the chemical formula for water?", "The chemical formula for water is H2O."),
    ("What is the chemical formula for carbon dioxide?", "The chemical formula for carbon dioxide is CO2."),
    ("What is the chemical formula for table salt?", "Table salt is sodium chloride, with the formula NaCl."),
    ("What is the boiling point of water?", "Water boils at 100 degrees Celsius at sea level."),
    ("What is the freezing point of water?", "Water freezes at 0 degrees Celsius at sea level."),
    ("How many colors are in a rainbow?", "A rainbow is often described as having seven colors."),
    ("What are the colors of the rainbow?", "The colors are red, orange, yellow, green, blue, indigo, and violet."),
    ("How many sides does a triangle have?", "A triangle has three sides."),
    ("How many sides does a square have?", "A square has four sides."),
    ("How many sides does a hexagon have?", "A hexagon has six sides."),
    ("How many degrees are in a right angle?", "A right angle has 90 degrees."),
    ("How many degrees are in a straight angle?", "A straight angle has 180 degrees."),
    ("How many degrees are in a circle?", "A full circle has 360 degrees."),
    ("How many inches are in a foot?", "There are 12 inches in a foot."),
    ("How many feet are in a yard?", "There are three feet in a yard."),
    ("How many meters are in a kilometer?", "There are 1,000 meters in a kilometer."),
    ("How many grams are in a kilogram?", "There are 1,000 grams in a kilogram."),
    ("How many milliliters are in a liter?", "There are 1,000 milliliters in a liter."),
    ("What is the largest mammal?", "The blue whale is the largest mammal and the largest animal known to have lived."),
    ("What is the smallest mammal?", "The bumblebee bat is one of the smallest mammals."),
    ("What is the tallest tree species?", "The coast redwood is the tallest tree species."),
    ("What do plants need to grow?", "Plants need light, water, air, and nutrients to grow."),
    ("What do plants absorb during photosynthesis?", "Plants absorb carbon dioxide and water during photosynthesis."),
    ("What gas do plants release during photosynthesis?", "Plants release oxygen during photosynthesis."),
    ("What do humans need to survive?", "Humans need air, water, food, and shelter to survive."),
    ("What is the largest planet?", "Jupiter is the largest planet in the solar system."),
    ("What is the smallest planet?", "Mercury is the smallest planet in the solar system."),
    ("How many planets are in the solar system?", "There are eight planets in the solar system."),
    ("What is the closest star to Earth?", "The Sun is the closest star to Earth."),
    ("How long does light from the Sun take to reach Earth?", "Sunlight takes about 8 minutes and 20 seconds to reach Earth."),
    ("What is the Milky Way?", "The Milky Way is the galaxy that contains the solar system."),
    ("What is the capital of the United States?", "The capital of the United States is Washington, D.C."),
    ("What is the largest state in the United States by area?", "Alaska is the largest state in the United States by area."),
    ("What is the smallest state in the United States by area?", "Rhode Island is the smallest state in the United States by area."),
    ("How many states are in the United States?", "There are 50 states in the United States."),
    ("What is the national bird of the United States?", "The bald eagle is the national bird of the United States."),
    ("What is the longest river in the United States?", "The Missouri River is the longest river in the United States."),
    ("What is the largest freshwater lake by area in the world?", "Lake Superior is the largest freshwater lake by area in the world."),
    ("What is the highest mountain in Africa?", "Mount Kilimanjaro is the highest mountain in Africa."),
    ("What is the highest mountain in South America?", "Aconcagua is the highest mountain in South America."),
    ("What is the largest country in South America?", "Brazil is the largest country in South America."),
    ("What is the most populous country?", "India is the most populous country in the world."),
    ("What is the largest continent?", "Asia is the largest continent by area and population."),
    ("What is the smallest continent?", "Australia is the smallest continent."),
    ("What is the coldest continent?", "Antarctica is the coldest continent."),
    ("What is the driest continent?", "Antarctica is the driest continent."),
    ("What is the largest hot desert?", "The Sahara is the largest hot desert in the world."),
    ("What is the lowest point on land?", "The shore of the Dead Sea is the lowest point on land."),
    ("What is the highest waterfall?", "Angel Falls in Venezuela is the highest waterfall in the world."),
    ("What is the deepest ocean?", "The Pacific Ocean is the deepest ocean."),
    ("What is the largest coral reef system?", "The Great Barrier Reef is the largest coral reef system."),
    ("What is the longest mountain range on land?", "The Andes is the longest continental mountain range."),
    ("What is the largest rainforest?", "The Amazon rainforest is the largest tropical rainforest."),
    ("What is the most abundant gas in Earth's atmosphere?", "Nitrogen is the most abundant gas in Earth's atmosphere."),
    ("What is the most abundant element in the universe?", "Hydrogen is the most abundant element in the universe."),
    ("What is the most abundant metal in Earth's crust?", "Aluminum is the most abundant metal in Earth's crust."),
    ("What is the hardest natural substance?", "Diamond is the hardest natural substance."),
    ("What is the only metal that is liquid at room temperature?", "Mercury is the only metal that is liquid at room temperature."),
    ("What is the best electrical conductor among metals?", "Silver is the best electrical conductor among metals."),
    ("What is the chemical symbol for gold?", "The chemical symbol for gold is Au."),
    ("What is the chemical symbol for iron?", "The chemical symbol for iron is Fe."),
    ("What is the chemical symbol for oxygen?", "The chemical symbol for oxygen is O."),
    ("What is the chemical symbol for carbon?", "The chemical symbol for carbon is C."),
    ("What is the chemical symbol for sodium?", "The chemical symbol for sodium is Na."),
]
for q, a in general_facts:
    add(q, a, "general")
    short = q.rstrip("?")
    add(short + "?", a, "general")

# ---------------------------------------------------------------------------
# Arithmetic
# ---------------------------------------------------------------------------
def arith_add_sub_mul_div(count=14000):
    for _ in range(count):
        kind = RNG.choice(["+", "+", "+", "-", "-", "*", "/"])
        if kind == "+":
            a = RNG.randint(0, 999)
            b = RNG.randint(0, 999)
            c = a + b
        elif kind == "-":
            a = RNG.randint(0, 999)
            b = RNG.randint(0, a)
            c = a - b
        elif kind == "*":
            if RNG.random() < 0.6:
                a, b = RNG.randint(0, 99), RNG.randint(0, 9)
            else:
                a, b = RNG.randint(0, 20), RNG.randint(0, 20)
            c = a * b
        else:
            b = RNG.randint(1, 20)
            c = RNG.randint(0, 50)
            a = b * c
        if kind == "+":
            qs = [f"What is {a} + {b}?", f"Calculate {a} + {b}.", f"What is {a} plus {b}?", f"Add {a} and {b}."]
        elif kind == "-":
            qs = [f"What is {a} - {b}?", f"Calculate {a} - {b}.", f"What is {a} minus {b}?", f"Subtract {b} from {a}."]
        elif kind == "*":
            qs = [f"What is {a} * {b}?", f"Calculate {a} * {b}.", f"What is {a} times {b}?", f"Multiply {a} by {b}."]
        else:
            qs = [f"What is {a} / {b}?", f"Calculate {a} / {b}.", f"What is {a} divided by {b}?", f"Divide {a} by {b}."]
        q = RNG.choice(qs)
        a1 = f"{a} {kind} {b} = {c}."
        if RNG.random() < 0.5:
            a1 = f"The answer is {c}."
        add(q, a1, "arithmetic")


arith_add_sub_mul_div(18000)

# Multiplication table, explicitly
for a in range(0, 13):
    for b in range(0, 13):
        add(f"What is {a} times {b}?", f"{a} times {b} is {a*b}.", "arithmetic")
        add(f"What is {a} x {b}?", f"{a} x {b} = {a*b}.", "arithmetic")

# Squares
for n in range(1, 31):
    add(f"What is {n} squared?", f"{n} squared is {n*n}.", "arithmetic")
    add(f"What is {n} times {n}?", f"{n} times {n} is {n*n}.", "arithmetic")

# Sequences
for _ in range(900):
    start = RNG.randint(0, 20)
    step = RNG.randint(1, 9)
    seq = [start + step * i for i in range(4)]
    ans = start + step * 4
    add(f"What comes next in the sequence {', '.join(map(str, seq))}?", f"The next number is {ans}.", "arithmetic")
    add(f"Continue the pattern: {', '.join(map(str, seq))}, ?", f"{ans}.", "arithmetic")

for _ in range(400):
    start = RNG.randint(10, 60)
    step = RNG.randint(1, 5)
    seq = [start - step * i for i in range(4)]
    ans = start - step * 4
    add(f"What comes next in the sequence {', '.join(map(str, seq))}?", f"The next number is {ans}.", "arithmetic")

for _ in range(300):
    start = RNG.randint(1, 4)
    ratio = RNG.choice([2, 3])
    seq = [start * ratio ** i for i in range(4)]
    ans = start * ratio ** 4
    add(f"What comes next in the sequence {', '.join(map(str, seq))}?", f"The next number is {ans}.", "arithmetic")

# Comparisons and parity
for _ in range(800):
    a, b = RNG.randint(0, 999), RNG.randint(0, 999)
    if a == b:
        add(f"Which is greater, {a} or {b}?", f"They are equal.", "arithmetic")
    else:
        bigger, smaller = max(a, b), min(a, b)
        add(f"Which is greater, {a} or {b}?", f"{bigger} is greater than {smaller}.", "arithmetic")
for n in list(range(0, 121)):
    add(f"Is {n} even or odd?", f"{n} is {'even' if n % 2 == 0 else 'odd'}.", "arithmetic")

primes = {2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37, 41, 43, 47, 53, 59, 61, 67, 71, 73, 79, 83, 89, 97}
for n in range(1, 101):
    if n in primes:
        add(f"Is {n} a prime number?", f"Yes, {n} is a prime number.", "arithmetic")
    else:
        add(f"Is {n} a prime number?", f"No, {n} is not a prime number.", "arithmetic")

# Rounding
for _ in range(500):
    n = RNG.randint(1, 999)
    place = RNG.choice([10, 100])
    r = round(n / place) * place
    add(f"What is {n} rounded to the nearest {place}?", f"{n} rounded to the nearest {place} is {r}.", "arithmetic")

# Word problems
for _ in range(2200):
    kind = RNG.choice(["apples", "pencils", "books", "marbles", "stickers"])
    a, b = RNG.randint(1, 99), RNG.randint(1, 99)
    c = a + b
    add(f"Sam has {a} {kind} and buys {b} more. How many {kind} does Sam have now?", f"Sam has {c} {kind}.", "word_problems")

for _ in range(1600):
    kind = RNG.choice(["pencils", "cookies", "apples", "cards"])
    a, b = RNG.randint(2, 30), RNG.randint(2, 9)
    c = a * b
    add(f"A box has {a} {kind}. How many {kind} are in {b} boxes?", f"There are {c} {kind}.", "word_problems")

for _ in range(1400):
    b = RNG.randint(2, 12)
    c = RNG.randint(2, 20)
    a = b * c
    add(f"There are {a} cookies shared equally among {b} children. How many cookies does each child get?", f"Each child gets {c} cookies.", "word_problems")

for _ in range(1200):
    a = RNG.randint(1, 200)
    b = RNG.randint(1, a)
    add(f"You have {a} dollars and spend {b}. How much money is left?", f"You have {a-b} dollars left.", "word_problems")

for _ in range(1000):
    a, b = RNG.randint(2, 20), RNG.randint(2, 20)
    add(f"A rectangle is {a} centimeters long and {b} centimeters wide. What is its area?", f"The area is {a*b} square centimeters.", "word_problems")
    add(f"What is the perimeter of a rectangle that is {a} centimeters by {b} centimeters?", f"The perimeter is {2*(a+b)} centimeters.", "word_problems")

for _ in range(600):
    a = RNG.randint(1, 9)
    b = RNG.randint(1, 9)
    add(f"If you have {a} groups of {b} objects, how many objects do you have?", f"You have {a*b} objects.", "word_problems")

# Arithmetic evaluation holdouts (never trained on these exact prompts)
for _ in range(600):
    a, b = RNG.randint(10, 99), RNG.randint(10, 99)
    add_eval(f"What is {a} + {b}?", str(a + b), "arithmetic")
for _ in range(400):
    a = RNG.randint(20, 99)
    b = RNG.randint(0, a)
    add_eval(f"What is {a} - {b}?", str(a - b), "arithmetic")
for _ in range(300):
    a, b = RNG.randint(2, 12), RNG.randint(2, 9)
    add_eval(f"What is {a} * {b}?", str(a * b), "arithmetic")

# ---------------------------------------------------------------------------
# Logic and reasoning
# ---------------------------------------------------------------------------
syllogisms = [
    ("cats", "animals", "Tom", "cat"),
    ("dogs", "animals", "Rex", "dog"),
    ("roses", "plants", "the red rose", "rose"),
    ("sparrows", "birds", "Tweety", "sparrow"),
    ("cars", "vehicles", "the red car", "car"),
    ("triangles", "shapes", "the blue triangle", "triangle"),
    ("apples", "fruits", "this apple", "apple"),
    ("oaks", "trees", "the old oak", "oak"),
]
for group, supergroup, subject, single_name in syllogisms:
    add(f"All {group} are {supergroup}. {subject} is {article(single_name)} {single_name}. Is {subject} {article(supergroup)} {supergroup}?",
        f"Yes, {subject} is {article(supergroup)} {supergroup}.", "logic")
    add(f"Every {group[:-1]} is {article(supergroup)} {supergroup}. {subject} is a {single_name}. What follows?",
        f"{subject} is {article(supergroup)} {supergroup}.", "logic")

negative_syllogisms = [
    ("fish", "mammals", "a salmon", "salmon"),
    ("reptiles", "birds", "a snake", "snake"),
    ("plants", "animals", "a fern", "fern"),
    ("vehicles", "buildings", "a bicycle", "bicycle"),
]
for group, other, subject, single_name in negative_syllogisms:
    add(f"No {group} are {other}. {subject.capitalize()} is a {single_name}. Is {subject} {article(other)} {other}?",
        f"No, {subject} is not {article(other)} {other}.", "logic")

for _ in range(800):
    if RNG.random() < 0.5:
        add("If it is raining, then the ground is wet. It is raining. What follows?", "The ground is wet.", "logic")
    else:
        add("If it is snowing, then it is cold. It is snowing. What follows?", "It is cold.", "logic")

logic_pairs = [
    ("Which word does not belong: cat, dog, table, horse?", "Table does not belong, because the others are animals."),
    ("Which word does not belong: apple, banana, carrot, orange?", "Carrot does not belong, because the others are fruits."),
    ("Which word does not belong: red, blue, square, green?", "Square does not belong, because the others are colors."),
    ("Which word does not belong: car, bus, tree, train?", "Tree does not belong, because the others are vehicles."),
    ("If A is taller than B, and B is taller than C, who is tallest?", "A is the tallest."),
    ("If A is older than B, and B is older than C, who is youngest?", "C is the youngest."),
    ("All birds have feathers. A robin is a bird. Does a robin have feathers?", "Yes, a robin has feathers."),
    ("All squares have four sides. This shape is a square. How many sides does it have?", "It has four sides."),
    ("If today is Monday, what day is tomorrow?", "Tomorrow is Tuesday."),
    ("If today is Friday, what day was yesterday?", "Yesterday was Thursday."),
]
for q, a in logic_pairs:
    add(q, a, "logic")

# ---------------------------------------------------------------------------
# Mixing and multi-turn examples
# ---------------------------------------------------------------------------
# Topic-based two-turn conversations.
for c in RNG.sample(COUNTRIES, min(60, len(COUNTRIES))):
    n, cap, cont, cur = c["name"], c["capital"], c["continent"], c["currency"]
    multi_turns.append(multi([
        (f"What is the capital of {cref(n)}?", CAPITAL_OVERRIDES.get(n, f"The capital of {cref(n)} is {cap}.")),
        (f"What continent is {cref(n)} in?", f"{n} is in {cont}."),
    ]))
for a in RNG.sample(ANIMALS, min(50, len(ANIMALS))):
    n, habitat, diet = a["name"], a["habitat"], a["diet"]
    art = article(n)
    multi_turns.append(multi([
        (f"Where does {art} {n} live?", f"{art.capitalize()} {n} lives in {habitat}."),
        (f"What does {art} {n} eat?", f"{art.capitalize()} {n} eats {diet}."),
    ]))
for _ in range(350):
    a, b = RNG.randint(2, 50), RNG.randint(2, 50)
    multi_turns.append(multi([
        (f"What is {a} + {b}?", f"{a} + {b} = {a+b}."),
        (f"What about {a+b} + {a}?", f"{a+b} + {a} = {2*a+b}."),
    ]))
for q1, a1, q2, a2 in [
    ("Hello!", "Hello! How can I help you today?", "What can you do?", "I can answer factual questions, do basic arithmetic, and handle simple reasoning tasks."),
    ("Who are you?", "I am SatyaAI, a language model built from scratch.", "Can you browse the internet?", "No. I cannot browse the internet or access live information."),
    ("What is the capital of Japan?", "Tokyo is the capital of Japan.", "What currency is used there?", "Japan uses the Japanese yen."),
    ("What is the capital of France?", "The capital of France is Paris.", "What language is spoken there?", "The main language of France is French."),
    ("What is the largest planet?", "Jupiter is the largest planet in the solar system.", "Which planet is closest to the Sun?", "Mercury is closest to the Sun."),
]:
    multi_turns.append(multi([(q1, a1), (q2, a2)]))

# ---------------------------------------------------------------------------
# Build lines and split
# ---------------------------------------------------------------------------
seen = set()
examples = []
for q, a, cat in single:
    line = conv(q, a)
    if line in seen:
        continue
    seen.add(line)
    examples.append((line, cat))

for line in multi_turns:
    if line in seen:
        continue
    seen.add(line)
    examples.append((line, "multiturn"))

RNG.shuffle(examples)
val_count = max(200, int(len(examples) * 0.015))
val = examples[:val_count]
train = examples[val_count:]

os.makedirs(os.path.join(OUT, "raw"), exist_ok=True)
with open(os.path.join(OUT, "train.txt"), "w", encoding="utf-8") as f:
    for line, _ in train:
        f.write(line + "\n")
with open(os.path.join(OUT, "val.txt"), "w", encoding="utf-8") as f:
    for line, _ in val:
        f.write(line + "\n")

with open(os.path.join(OUT, "eval.json"), "w", encoding="utf-8") as f:
    json.dump(eval_items, f, indent=2)

counts = {}
for _, cat in examples:
    counts[cat] = counts.get(cat, 0) + 1
meta = {
    "examples_total": len(examples),
    "train_examples": len(train),
    "val_examples": len(val),
    "categories": dict(sorted(counts.items())),
    "system_prompt": SYSTEM_PROMPT,
    "train_bytes": os.path.getsize(os.path.join(OUT, "train.txt")),
    "val_bytes": os.path.getsize(os.path.join(OUT, "val.txt")),
}
with open(os.path.join(OUT, "meta.json"), "w", encoding="utf-8") as f:
    json.dump(meta, f, indent=2)

print(json.dumps(meta, indent=2))
